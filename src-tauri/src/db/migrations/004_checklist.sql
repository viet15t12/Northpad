-- Migration 004: Phân hệ Checklist công việc (Hôm nay / Ngày mai / Kho chứa / Lịch sử)

CREATE TABLE IF NOT EXISTS checklist_tasks (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  title              TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  note               TEXT    NOT NULL DEFAULT '',
  plan_date          TEXT,                       -- 'YYYY-MM-DD' (local); NULL = Kho chứa
  hint_date          TEXT,                       -- gợi ý ngày cho việc trong Kho chứa
  status             TEXT    NOT NULL DEFAULT 'todo'
                     CHECK (status IN ('todo','done','dropped')),
  position           REAL    NOT NULL DEFAULT 0, -- thứ tự trong vùng (số thực để chèn giữa)
  rollover_count     INTEGER NOT NULL DEFAULT 0,

  -- hẹn giờ nhắc
  remind_time        TEXT CHECK (remind_time IS NULL
                          OR remind_time GLOB '[0-1][0-9]:[0-5][0-9]'
                          OR remind_time GLOB '2[0-3]:[0-5][0-9]'),
  remind_lead_min    INTEGER NOT NULL DEFAULT 0 CHECK (remind_lead_min BETWEEN 0 AND 1440),
  fire_at            TEXT,                       -- 'YYYY-MM-DD HH:MM' local; dẫn xuất, NULL = không nhắc
  snoozed_until      TEXT,                       -- 'YYYY-MM-DD HH:MM' local
  snooze_count       INTEGER NOT NULL DEFAULT 0,
  reminder_fired_at  TEXT,                       -- thời điểm đã phát nhắc (NULL = chưa)

  created_at         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  completed_at       TEXT
);

CREATE INDEX IF NOT EXISTS idx_cl_plan   ON checklist_tasks (plan_date, status, position);
CREATE INDEX IF NOT EXISTS idx_cl_status ON checklist_tasks (status, completed_at);
CREATE INDEX IF NOT EXISTS idx_cl_fire
  ON checklist_tasks (COALESCE(snoozed_until, fire_at))
  WHERE status = 'todo' AND fire_at IS NOT NULL AND reminder_fired_at IS NULL;

CREATE TABLE IF NOT EXISTS checklist_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO checklist_settings (key, value) VALUES
  ('daily_limit', '7'),
  ('default_lead_min', '0'),
  ('missed_window_hours', '6'),
  ('evening_snooze_time', '19:00'),
  ('review_remind_time', ''),
  ('on_close', 'tray'),
  ('autostart', '0');

