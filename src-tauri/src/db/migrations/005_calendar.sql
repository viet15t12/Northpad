-- 005_calendar.sql: Offline-first Calendar module (spec-calendar.md v1.0)

CREATE TABLE IF NOT EXISTS cal_calendars (
  id                   INTEGER PRIMARY KEY,
  name                 TEXT NOT NULL,
  description          TEXT,
  type                 TEXT NOT NULL DEFAULT 'personal',
                       -- personal | shift | study | imported | subscribed | holiday | lunar | google
  color                TEXT NOT NULL,
  tzid                 TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  visible              INTEGER NOT NULL DEFAULT 1,
  read_only            INTEGER NOT NULL DEFAULT 0,
  source_url           TEXT,
  refresh_min          INTEGER,
  default_reminder_min INTEGER,
  sort_order           INTEGER NOT NULL DEFAULT 0,
  external_id          TEXT,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cal_events (
  id             INTEGER PRIMARY KEY,
  calendar_id    INTEGER NOT NULL REFERENCES cal_calendars(id) ON DELETE CASCADE,
  uid            TEXT NOT NULL,
  kind           TEXT NOT NULL DEFAULT 'event',
                 -- event | task | ooo | focus | workloc
  title          TEXT NOT NULL,
  description    TEXT,
  location       TEXT,
  meet_url       TEXT,
  all_day        INTEGER NOT NULL DEFAULT 0,
  tzid           TEXT,
  start_utc      INTEGER,
  end_utc        INTEGER,
  start_local    TEXT,
  end_local      TEXT,
  start_date     TEXT,
  end_date       TEXT,
  rrule          TEXT,
  exdates        TEXT,
  parent_id      INTEGER REFERENCES cal_events(id) ON DELETE CASCADE,
  original_start TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'confirmed',
  busy           INTEGER NOT NULL DEFAULT 1,
  visibility     TEXT NOT NULL DEFAULT 'default',
  color          TEXT,
  done           INTEGER,
  due_date       TEXT,
  raw_ical       TEXT,
  sequence       INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  deleted_at     INTEGER,
  UNIQUE(calendar_id, uid, original_start)
);

CREATE INDEX IF NOT EXISTS idx_cal_events_range ON cal_events(start_utc, end_utc);
CREATE INDEX IF NOT EXISTS idx_cal_events_cal   ON cal_events(calendar_id);
CREATE INDEX IF NOT EXISTS idx_cal_events_date  ON cal_events(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_cal_events_parent ON cal_events(parent_id);

CREATE TABLE IF NOT EXISTS cal_reminders (
  id             INTEGER PRIMARY KEY,
  event_id       INTEGER NOT NULL REFERENCES cal_events(id) ON DELETE CASCADE,
  minutes_before INTEGER NOT NULL,
  method         TEXT NOT NULL DEFAULT 'notification'
);

CREATE TABLE IF NOT EXISTS cal_fire_queue (
  id               INTEGER PRIMARY KEY,
  event_id         INTEGER NOT NULL REFERENCES cal_events(id) ON DELETE CASCADE,
  occurrence_start TEXT NOT NULL,
  fire_at_utc      INTEGER NOT NULL,
  snoozed_until    INTEGER,
  fired            INTEGER NOT NULL DEFAULT 0,
  UNIQUE(event_id, occurrence_start, fire_at_utc)
);
CREATE INDEX IF NOT EXISTS idx_cal_fire ON cal_fire_queue(fired, fire_at_utc);

CREATE TABLE IF NOT EXISTS cal_attendees (
  id       INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES cal_events(id) ON DELETE CASCADE,
  email    TEXT NOT NULL,
  name     TEXT,
  role     TEXT NOT NULL DEFAULT 'required',
  rsvp     TEXT NOT NULL DEFAULT 'needs-action'
);

CREATE TABLE IF NOT EXISTS cal_attachments (
  id       INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES cal_events(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  path     TEXT NOT NULL,
  mime     TEXT
);

CREATE TABLE IF NOT EXISTS cal_tags (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE,
  color TEXT
);

CREATE TABLE IF NOT EXISTS cal_event_tags (
  event_id INTEGER NOT NULL REFERENCES cal_events(id) ON DELETE CASCADE,
  tag_id   INTEGER NOT NULL REFERENCES cal_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, tag_id)
);

CREATE TABLE IF NOT EXISTS cal_links (
  event_id INTEGER NOT NULL REFERENCES cal_events(id) ON DELETE CASCADE,
  module   TEXT NOT NULL,
  ref_id   TEXT NOT NULL,
  PRIMARY KEY (event_id, module, ref_id)
);

CREATE TABLE IF NOT EXISTS cal_shift_templates (
  id           INTEGER PRIMARY KEY,
  calendar_id  INTEGER NOT NULL REFERENCES cal_calendars(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  start_time   TEXT,
  end_time     TEXT,
  color        TEXT,
  weight       REAL DEFAULT 1.0,
  reminder_min INTEGER
);

CREATE TABLE IF NOT EXISTS cal_shift_patterns (
  id          INTEGER PRIMARY KEY,
  calendar_id INTEGER NOT NULL REFERENCES cal_calendars(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  cycle_json  TEXT NOT NULL,
  start_date  TEXT NOT NULL,
  end_date    TEXT
);

CREATE TABLE IF NOT EXISTS cal_terms (
  id          INTEGER PRIMARY KEY,
  calendar_id INTEGER NOT NULL REFERENCES cal_calendars(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  start_date  TEXT NOT NULL,
  end_date    TEXT NOT NULL,
  breaks_json TEXT
);

CREATE TABLE IF NOT EXISTS cal_courses (
  id      INTEGER PRIMARY KEY,
  term_id INTEGER NOT NULL REFERENCES cal_terms(id) ON DELETE CASCADE,
  code    TEXT,
  name    TEXT NOT NULL,
  teacher TEXT,
  room    TEXT,
  color   TEXT
);

CREATE TABLE IF NOT EXISTS cal_period_map (
  period     INTEGER PRIMARY KEY,
  start_time TEXT NOT NULL,
  end_time   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cal_settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE VIRTUAL TABLE IF NOT EXISTS cal_events_fts USING fts5(
  title,
  description,
  location,
  content='cal_events',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS cal_events_ai AFTER INSERT ON cal_events BEGIN
  INSERT INTO cal_events_fts(rowid, title, description, location)
  VALUES (new.id, new.title, COALESCE(new.description, ''), COALESCE(new.location, ''));
END;

CREATE TRIGGER IF NOT EXISTS cal_events_ad AFTER DELETE ON cal_events BEGIN
  INSERT INTO cal_events_fts(cal_events_fts, rowid, title, description, location)
  VALUES ('delete', old.id, old.title, COALESCE(old.description, ''), COALESCE(old.location, ''));
END;

CREATE TRIGGER IF NOT EXISTS cal_events_au AFTER UPDATE ON cal_events BEGIN
  INSERT INTO cal_events_fts(cal_events_fts, rowid, title, description, location)
  VALUES ('delete', old.id, old.title, COALESCE(old.description, ''), COALESCE(old.location, ''));
  INSERT INTO cal_events_fts(rowid, title, description, location)
  VALUES (new.id, new.title, COALESCE(new.description, ''), COALESCE(new.location, ''));
END;

CREATE TABLE IF NOT EXISTS cal_sync_accounts (
  id         INTEGER PRIMARY KEY,
  provider   TEXT NOT NULL,
  email      TEXT,
  sync_token TEXT,
  last_sync  INTEGER
);
