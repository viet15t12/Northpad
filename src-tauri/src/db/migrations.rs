use rusqlite::Connection;

use crate::error::AppResult;

struct Migration {
    version: u32,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        sql: include_str!("migrations/001_init.sql"),
    },
    Migration {
        version: 2,
        sql: include_str!("migrations/002_categories.sql"),
    },
    Migration {
        version: 4,
        sql: include_str!("migrations/004_checklist.sql"),
    },
    Migration {
        version: 5,
        sql: include_str!("migrations/005_calendar.sql"),
    },
    Migration {
        version: 6,
        sql: include_str!("migrations/006_book_favorites.sql"),
    },
];

pub const LATEST_SCHEMA_VERSION: u32 = 6;

pub fn run_migrations(conn: &mut Connection) -> AppResult<u32> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS app_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );",
    )?;

    let current_version: u32 = conn
        .query_row(
            "SELECT value FROM app_meta WHERE key = 'schema_version'",
            [],
            |row| row.get::<_, String>(0),
        )
        .ok()
        .and_then(|v| v.parse::<u32>().ok())
        .unwrap_or(0);

    for migration in MIGRATIONS {
        if migration.version > current_version {
            let tx = conn.transaction()?;
            tx.execute_batch(migration.sql)?;
            tx.execute(
                "INSERT INTO app_meta (key, value) VALUES ('schema_version', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [migration.version.to_string()],
            )?;
            tx.commit()?;
        }
    }

    Ok(LATEST_SCHEMA_VERSION)
}

