//! Vietnamese Lunar Calendar conversion (Ho Ngoc Duc algorithm, UTC+7)
//! and built-in Vietnamese Holidays generator.

use std::f64::consts::PI;

use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::calendar::db::now_unix;
use crate::error::AppResult;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LunarDate {
    pub day: u32,
    pub month: u32,
    pub year: i32,
    pub is_leap: bool,
}

fn jd_from_date(dd: i32, mm: i32, yy: i32) -> i32 {
    let a = (14 - mm) / 12;
    let y = yy + 4800 - a;
    let m = mm + 12 * a - 3;
    let mut jd = dd + (153 * m + 2) / 5 + 365 * y + y / 4 - y / 100 + y / 400 - 32045;
    if jd < 2299161 {
        jd = dd + (153 * m + 2) / 5 + 365 * y + y / 4 - 32083;
    }
    jd
}

fn jd_to_date(jd: i32) -> (i32, u32, u32) {
    let (b, c) = if jd > 2299160 {
        let a = jd + 32044;
        let b = (4 * a + 3) / 146097;
        let c = a - (b * 146097) / 4;
        (b, c)
    } else {
        (0, jd + 32082)
    };
    let d = (4 * c + 3) / 1461;
    let e = c - (1461 * d) / 4;
    let m = (5 * e + 2) / 153;
    let day = (e - (153 * m + 2) / 5 + 1) as u32;
    let month = (m + 3 - 12 * (m / 10)) as u32;
    let year = b * 100 + d - 4800 + m / 10;
    (year, month, day)
}

fn new_moon(k: i32) -> f64 {
    let kf = k as f64;
    let t = kf / 1236.85;
    let t2 = t * t;
    let t3 = t2 * t;
    let dr = PI / 180.0;
    let mut jd1 = 2415020.75933 + 29.53058868 * kf + 0.0001178 * t2 - 0.000000155 * t3;
    jd1 += 0.00033 * ((166.56 + 132.87 * t - 0.009173 * t2) * dr).sin();
    let m = 359.2242 + 29.10535608 * kf - 0.0000333 * t2 - 0.00000347 * t3;
    let mpr = 306.0253 + 385.81691806 * kf + 0.0107306 * t2 + 0.00001236 * t3;
    let f = 21.2964 + 390.67050646 * kf - 0.0016528 * t2 - 0.00000239 * t3;
    let mut c1 = (0.1734 - 0.000393 * t) * (m * dr).sin() + 0.0021 * (2.0 * dr * m).sin();
    c1 = c1 - 0.4068 * (mpr * dr).sin() + 0.0161 * (dr * 2.0 * mpr).sin();
    c1 -= 0.0004 * (dr * 3.0 * mpr).sin();
    c1 = c1 + 0.0104 * (dr * 2.0 * f).sin() - 0.0051 * (dr * (m + mpr)).sin();
    c1 = c1 - 0.0074 * (dr * (m - mpr)).sin() + 0.0004 * (dr * (2.0 * f + m)).sin();
    c1 = c1 - 0.0004 * (dr * (2.0 * f - m)).sin() - 0.0006 * (dr * (2.0 * f + mpr)).sin();
    c1 = c1 + 0.0010 * (dr * (2.0 * f - mpr)).sin() + 0.0005 * (dr * (2.0 * mpr + m)).sin();
    let deltat = if t < -11.0 {
        0.001 + 0.000839 * t + 0.0002261 * t2 - 0.00000845 * t3 - 0.000000081 * t * t3
    } else {
        -0.000278 + 0.000265 * t + 0.000262 * t2
    };
    jd1 + c1 - deltat
}

fn sun_longitude(jdn: f64) -> f64 {
    let t = (jdn - 2451545.0) / 36525.0;
    let t2 = t * t;
    let dr = PI / 180.0;
    let m = 357.52910 + 35999.05030 * t - 0.0001559 * t2 - 0.00000048 * t * t2;
    let l0 = 280.46645 + 36000.76983 * t + 0.0003032 * t2;
    let mut dl = (1.914600 - 0.004817 * t - 0.000014 * t2) * (dr * m).sin();
    dl += (0.019993 - 0.000101 * t) * (dr * 2.0 * m).sin() + 0.000290 * (dr * 3.0 * m).sin();
    let mut l = (l0 + dl) * dr;
    l -= PI * 2.0 * (l / (PI * 2.0)).floor();
    l
}

fn get_sun_longitude(day_number: i32, tz: f64) -> i32 {
    (sun_longitude(day_number as f64 - 0.5 - tz / 24.0) / PI * 6.0).floor() as i32
}

fn get_new_moon_day(k: i32, tz: f64) -> i32 {
    (new_moon(k) + 0.5 + tz / 24.0).floor() as i32
}

fn get_lunar_month11(yy: i32, tz: f64) -> i32 {
    let off = (jd_from_date(31, 12, yy) - 2415021) as f64;
    let k = (off / 29.530588853).floor() as i32;
    let mut nm = get_new_moon_day(k, tz);
    let sun_long = get_sun_longitude(nm, tz);
    if sun_long >= 9 {
        nm = get_new_moon_day(k - 1, tz);
    }
    nm
}

fn get_leap_month_offset(a11: i32, tz: f64) -> i32 {
    let k = ((a11 as f64 - 2415021.076998695) / 29.530588853 + 0.5).floor() as i32;
    let mut i = 1;
    let mut arc = get_sun_longitude(get_new_moon_day(k + i, tz), tz);
    loop {
        let last = arc;
        i += 1;
        arc = get_sun_longitude(get_new_moon_day(k + i, tz), tz);
        if arc == last || i >= 14 {
            break;
        }
    }
    i - 1
}

/// Convert Gregorian date to Vietnamese Lunar date (UTC+7).
pub fn solar_to_lunar(year: i32, month: u32, day: u32) -> LunarDate {
    let tz = 7.0;
    let day_number = jd_from_date(day as i32, month as i32, year);
    let k = ((day_number as f64 - 2415021.076998695) / 29.530588853).floor() as i32;
    let mut month_start = get_new_moon_day(k + 1, tz);
    if month_start > day_number {
        month_start = get_new_moon_day(k, tz);
    }
    let mut a11 = get_lunar_month11(year, tz);
    let mut b11 = a11;
    let lunar_year = if a11 >= month_start {
        a11 = get_lunar_month11(year - 1, tz);
        year
    } else {
        b11 = get_lunar_month11(year + 1, tz);
        year + 1
    };
    let lunar_day = (day_number - month_start + 1) as u32;
    let diff = ((month_start - a11) as f64 / 29.0).floor() as i32;
    let mut lunar_leap = false;
    let mut lunar_month = diff + 11;
    if b11 - a11 > 365 {
        let leap_month_diff = get_leap_month_offset(a11, tz);
        if diff >= leap_month_diff {
            lunar_month = diff + 10;
            if diff == leap_month_diff {
                lunar_leap = true;
            }
        }
    }
    if lunar_month > 12 {
        lunar_month -= 12;
    }
    let adjusted_year = if lunar_month >= 11 && diff < 4 {
        lunar_year - 1
    } else {
        lunar_year
    };
    LunarDate {
        day: lunar_day,
        month: lunar_month as u32,
        year: adjusted_year,
        is_leap: lunar_leap,
    }
}

/// Convert Vietnamese Lunar date to Gregorian date (UTC+7).
pub fn lunar_to_solar(
    lunar_year: i32,
    lunar_month: u32,
    lunar_day: u32,
    is_leap: bool,
) -> Option<NaiveDate> {
    let tz = 7.0;
    let (a11, b11) = if lunar_month < 11 {
        (
            get_lunar_month11(lunar_year - 1, tz),
            get_lunar_month11(lunar_year, tz),
        )
    } else {
        (
            get_lunar_month11(lunar_year, tz),
            get_lunar_month11(lunar_year + 1, tz),
        )
    };
    let k = (0.5 + (a11 as f64 - 2415021.076998695) / 29.530588853).floor() as i32;
    let mut off = lunar_month as i32 - 11;
    if off < 0 {
        off += 12;
    }
    if b11 - a11 > 365 {
        let leap_off = get_leap_month_offset(a11, tz);
        let mut leap_month = leap_off - 2;
        if leap_month < 0 {
            leap_month += 12;
        }
        if is_leap && lunar_month as i32 != leap_month {
            return None;
        } else if is_leap || off >= leap_off {
            off += 1;
        }
    }
    let month_start = get_new_moon_day(k + off, tz);
    let (y, m, d) = jd_to_date(month_start + lunar_day as i32 - 1);
    NaiveDate::from_ymd_opt(y, m, d)
}

/// Expand a `LUNAR:MM-DD` rule into solar `NaiveDate`s overlapping `[from_year..=to_year]`.
pub fn expand_lunar_yearly(rule: &str, from_year: i32, to_year: i32) -> Vec<NaiveDate> {
    let Some(rest) = rule.trim().strip_prefix("LUNAR:") else {
        return Vec::new();
    };
    let Some((m_str, d_str)) = rest.split_once('-') else {
        return Vec::new();
    };
    let (Ok(lm), Ok(ld)) = (m_str.parse::<u32>(), d_str.parse::<u32>()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for y in (from_year - 1)..=(to_year + 1) {
        if let Some(d) = lunar_to_solar(y, lm, ld, false) {
            if d.year() >= from_year && d.year() <= to_year {
                out.push(d);
            }
        }
    }
    out.sort();
    out.dedup();
    out
}

/// Seed built-in "Ngày lễ Việt Nam" calendar (enabled by default in "Lịch khác") if missing.
pub fn ensure_vn_holidays_calendar(conn: &Connection) -> AppResult<()> {
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM cal_calendars WHERE type = 'holiday'",
        [],
        |r| r.get(0),
    )?;
    if exists > 0 {
        return Ok(());
    }

    let now = now_unix();
    conn.execute(
        "INSERT INTO cal_calendars
         (name, description, type, color, tzid, visible, read_only, default_reminder_min, sort_order, created_at, updated_at)
         VALUES ('Ngày lễ Việt Nam', 'Các ngày lễ dương lịch và âm lịch Việt Nam', 'holiday', '#0b8043', 'Asia/Ho_Chi_Minh', 1, 1, NULL, 90, ?1, ?1)",
        [now],
    )?;
    let cal_id = conn.last_insert_rowid();

    let fixed_holidays = [
        ("vn-new-year", "Tết Dương lịch", 1u32, 1u32),
        ("vn-reunification", "Ngày Giải phóng miền Nam", 4, 30),
        ("vn-labor", "Ngày Quốc tế Lao động", 5, 1),
        ("vn-national", "Ngày Quốc khánh", 9, 2),
    ];

    for (slug, title, m, d) in fixed_holidays {
        let start = NaiveDate::from_ymd_opt(2025, m, d).unwrap();
        let end = start + Duration::days(1);
        conn.execute(
            "INSERT OR IGNORE INTO cal_events
             (calendar_id, uid, kind, title, all_day, tzid, start_date, end_date, rrule, original_start, status, busy, visibility, sequence, created_at, updated_at)
             VALUES (?1, ?2, 'event', ?3, 1, 'Asia/Ho_Chi_Minh', ?4, ?5, 'FREQ=YEARLY', '', 'confirmed', 0, 'public', 0, ?6, ?6)",
            params![
                cal_id,
                format!("{slug}@northpad.vn"),
                title,
                start.format("%Y-%m-%d").to_string(),
                end.format("%Y-%m-%d").to_string(),
                now
            ],
        )?;
    }

    // Lunar recurring holidays (Tết Nguyên Đán mùng 1–3, Giỗ Tổ Hùng Vương 10/3 AL)
    let lunar_holidays = [
        ("vn-tet-1", "Tết Nguyên Đán (Mùng 1)", "LUNAR:01-01"),
        ("vn-tet-2", "Tết Nguyên Đán (Mùng 2)", "LUNAR:01-02"),
        ("vn-tet-3", "Tết Nguyên Đán (Mùng 3)", "LUNAR:01-03"),
        ("vn-hung-kings", "Giỗ Tổ Hùng Vương (10/3 ÂL)", "LUNAR:03-10"),
    ];

    for (slug, title, lunar_rule) in lunar_holidays {
        let anchor = expand_lunar_yearly(lunar_rule, 2025, 2025)
            .into_iter()
            .next()
            .unwrap_or_else(|| NaiveDate::from_ymd_opt(2025, 1, 29).unwrap());
        let end = anchor + Duration::days(1);
        conn.execute(
            "INSERT OR IGNORE INTO cal_events
             (calendar_id, uid, kind, title, all_day, tzid, start_date, end_date, rrule, original_start, status, busy, visibility, sequence, created_at, updated_at)
             VALUES (?1, ?2, 'event', ?3, 1, 'Asia/Ho_Chi_Minh', ?4, ?5, ?6, '', 'confirmed', 0, 'public', 0, ?7, ?7)",
            params![
                cal_id,
                format!("{slug}@northpad.vn"),
                title,
                anchor.format("%Y-%m-%d").to_string(),
                end.format("%Y-%m-%d").to_string(),
                lunar_rule,
                now
            ],
        )?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    #[test]
    fn test_solar_lunar_known_tet_dates() {
        // Tet 2025: Jan 29, 2025 -> 1/1/2025 Lunar
        let l2025 = solar_to_lunar(2025, 1, 29);
        assert_eq!((l2025.year, l2025.month, l2025.day), (2025, 1, 1));
        assert_eq!(
            lunar_to_solar(2025, 1, 1, false),
            NaiveDate::from_ymd_opt(2025, 1, 29)
        );

        // Tet 2026: Feb 17, 2026 -> 1/1/2026 Lunar
        let l2026 = solar_to_lunar(2026, 2, 17);
        assert_eq!((l2026.year, l2026.month, l2026.day), (2026, 1, 1));
        assert_eq!(
            lunar_to_solar(2026, 1, 1, false),
            NaiveDate::from_ymd_opt(2026, 2, 17)
        );
    }

    #[test]
    fn test_seed_vn_holidays_idempotent() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock_conn_pub().unwrap();
        ensure_vn_holidays_calendar(&conn).unwrap();
        ensure_vn_holidays_calendar(&conn).unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM cal_calendars WHERE type = 'holiday'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }
}
