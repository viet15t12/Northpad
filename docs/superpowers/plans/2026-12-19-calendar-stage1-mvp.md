# Calendar Stage 1 – MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the offline-first Google Calendar-style **Lịch (Calendar)** module (Stage 1 – MVP) inside Northpad with SQLite storage, RFC 5545 recurrence, shared `checklist-reminderd` notifications, `.ics` import/export, and a custom React 19 + Tailwind v4 UI.

**Architecture:** Rust owns all durable state and domain logic (`src-tauri/src/calendar/` + migration `005_calendar.sql` + shared `checklist-core`/`checklist-reminderd` fire queue) using existing workspace crates (`rusqlite`, `chrono`, `serde`, `uuid`) with zero new external network crate downloads. React 19 + Tailwind v4 + Zustand (`src/features/calendar/`) renders the custom 3-region layout (Header `h-16`, Sidebar `w-64` + Mini Calendar, Day/Week/Month/Agenda views) using Northpad CSS theme tokens, Pointer Events for drag/resize, and a 20-step undo/redo stack.

**Tech Stack:** Tauri 2, Rust (`rusqlite`, `chrono`, `serde`, `uuid`), SQLite (WAL + FTS5), `checklist-reminderd` sidecar, React 19, TypeScript, Tailwind CSS v4, `lucide-react`, Zustand.

**Spec:** [spec-calendar.md](file:///home/viet15t12/work/01_project/e-sach/spec-calendar.md) (v1.0)

## Global Constraints

- **Offline-first & zero extra network crates:** Reuse `chrono`, `rusqlite`, `serde`, `uuid` already in `Cargo.lock`; no FullCalendar or external calendar UI library.
- **SQLite schema:** Migration `005_calendar.sql` with `cal_*` table prefix, `original_start TEXT NOT NULL DEFAULT ''` for SQLite `UNIQUE(calendar_id, uid, original_start)` correctness, and FTS5 `cal_events_fts` (`unicode61 remove_diacritics 2`).
- **No materialization of recurring series:** Store RFC 5545 `rrule` on master row; expand occurrences dynamically in Rust for `[from - 31d, to + 31d]` and overlay `parent_id` exception rows + `exdates`.
- **Shared reminder sidecar:** Extend `crates/checklist-core` and `crates/checklist-reminderd` to read `cal_fire_queue` alongside Checklist tasks; never spawn a second daemon.
- **Theme & global listeners:** Use Northpad CSS variables (`bg-background`, `bg-card`, `border-border`, `text-foreground`, `text-muted-foreground`, etc.) so both light and dark modes work; single-letter shortcuts only fire when `activeSection === "calendar"` and focus is not in an input/textarea/contentEditable; coordinate with `src/App.tsx` global `contextmenu`/`keydown` listeners.
- **Frequent commits:** Commit after every completed, verified task using conventional commit messages (`feat(calendar): ...`).

## Review Focus

1. **Duplicate `.ics` import with `original_start = ''`:** Importing the same `.ics` file twice with `skip` / `overwrite` / `keep_both` must not create duplicate master rows or violate `UNIQUE(calendar_id, uid, original_start)`. (Pinned in Task 3)
2. **Month-end & leap-year recurrence (`FREQ=MONTHLY;BYMONTHDAY=31`, `FREQ=YEARLY` on Feb 29):** Expanding across shorter months must never panic or drift the anchor day. (Pinned in Task 2)
3. **Editing `"following"` on a recurring series with existing exceptions:** Cutting the master `UNTIL` and creating a new series must preserve earlier occurrences and not duplicate the split occurrence. (Pinned in Task 2)
4. **Sidecar coexistence with Checklist tasks:** `checklist-reminderd` sleeping for a Calendar reminder in `cal_fire_queue` must still wake up on time for an earlier Checklist task (and vice versa) and report `has_pending_background_work = true` when only Calendar reminders exist. (Pinned in Task 4)
5. **Overlapping & multi-day events layout:** 3+ overlapping timed events must partition into non-overlapping columns without NaN/zero widths, and multi-day all-day events (`end_date` exclusive per RFC 5545) must not spill onto an extra day. (Pinned in Task 7)

---

### Task 1: SQLite Migration `005_calendar.sql`, Calendar Models & Core CRUD

**Files:**
- Create: `src-tauri/src/db/migrations/005_calendar.sql`
- Modify: `src-tauri/src/db/migrations.rs`
- Create: `src-tauri/src/calendar/mod.rs`
- Create: `src-tauri/src/calendar/models.rs`
- Create: `src-tauri/src/calendar/db.rs`
- Modify: `src-tauri/Cargo.toml` (add `chrono = "0.4"` from workspace lockfile)
- Modify: `src-tauri/src/lib.rs` (declare `pub mod calendar;`)

**Interfaces:**
- Consumes: `crate::db::Database`, `crate::error::{AppError, AppResult}`
- Produces:
  - Migration `005_calendar.sql` (`LATEST_SCHEMA_VERSION = 5`) creating all `cal_*` tables and FTS5 sync triggers.
  - Structs: `CalCalendar`, `CalEvent`, `CalReminder`, `CalOccurrence`, `CalSettingsMap`, `UpsertCalendarInput`, `UpsertEventInput`, `EventScope` (`This | Following | All`), `SearchFilter`.
  - Functions in `calendar::db`: `ensure_default_calendar`, `list_calendars`, `upsert_calendar`, `delete_calendar`, `get_event`, `upsert_event_raw`, `soft_delete_event`, `restore_event`, `list_trash`, `purge_trash`, `list_reminders`, `replace_reminders`, `search_events`, `get_settings`, `set_setting`.

- [ ] **Step 1: Add `chrono = "0.4"` to `src-tauri/Cargo.toml` and create `005_calendar.sql`**

Create `src-tauri/src/db/migrations/005_calendar.sql` with the exact schema from `spec-calendar.md` Section 18 (`cal_calendars`, `cal_events` with `original_start TEXT NOT NULL DEFAULT ''`, `cal_reminders`, `cal_fire_queue`, `cal_attendees`, `cal_attachments`, `cal_tags`, `cal_event_tags`, `cal_links`, `cal_shift_templates`, `cal_shift_patterns`, `cal_terms`, `cal_courses`, `cal_period_map`, `cal_settings`, `cal_events_fts` + insert/update/delete triggers, `cal_sync_accounts`). Register version `5` in `src-tauri/src/db/migrations.rs`.

- [ ] **Step 2: Write failing unit tests in `src-tauri/src/calendar/db.rs`**

```rust
#[cfg(test)]
mod tests {
    // test_migration_and_default_calendar: opens in-memory DB, verifies ensure_default_calendar creates 1 personal calendar idempotently
    // test_calendar_crud_and_cascade: create, update, toggle visibility, delete cascades events
    // test_event_crud_and_fts_vietnamese_search: insert event titled "Họp nhóm tuần", search "hop nhom" matches via cal_events_fts
    // test_soft_delete_and_trash_restore: soft delete hides from queries, restore brings it back, purge deletes permanently
}
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cargo test -p e-sach calendar::db`
Expected: FAIL (module/functions not implemented yet).

- [ ] **Step 4: Implement `src-tauri/src/calendar/mod.rs`, `models.rs`, `db.rs`**

Implement all models with `#[serde(rename_all = "camelCase")]` and SQLite CRUD functions using transactions where multiple tables (`cal_events` + `cal_reminders`) are touched.

- [ ] **Step 5: Run tests to verify they pass**

Run: `cargo test -p e-sach calendar::db`
Expected: PASS (4/4 tests green).

- [ ] **Step 6: Commit**

```bash
git add src-tauri/Cargo.toml src-tauri/src/db/migrations.rs src-tauri/src/db/migrations/005_calendar.sql src-tauri/src/calendar/ src-tauri/src/lib.rs
git commit -m "feat(calendar): add SQLite migration 005_calendar and core CRUD"
```

---

### Task 2: RFC 5545 RRULE Expansion, Recurrence Scopes & Timezone Utilities

**Files:**
- Create: `src-tauri/src/calendar/rrule.rs`
- Create: `src-tauri/src/calendar/recurrence.rs`
- Modify: `src-tauri/src/calendar/mod.rs`

**Interfaces:**
- Consumes: `calendar::models::{CalEvent, CalOccurrence, EventScope}`, `calendar::db`
- Produces:
  - `rrule::parse_rrule(rule: &str) -> AppResult<ParsedRRule>`
  - `rrule::expand_event_occurrences(event: &CalEvent, exceptions: &[CalEvent], range_start_utc: i64, range_end_utc: i64) -> Vec<CalOccurrence>`
  - `rrule::tz_offset_seconds(tzid: &str, local_dt: chrono::NaiveDateTime) -> i32`
  - `recurrence::query_range(conn: &Connection, from_utc: i64, to_utc: i64, calendar_ids: &[i64]) -> AppResult<Vec<CalOccurrence>>`
  - `recurrence::upsert_event_with_scope(conn: &mut Connection, input: UpsertEventInput, scope: EventScope, occurrence_start: Option<&str>) -> AppResult<CalEvent>`
  - `recurrence::move_event_with_scope(conn: &mut Connection, id: i64, new_start_utc: Option<i64>, new_end_utc: Option<i64>, new_start_local: Option<&str>, new_end_local: Option<&str>, new_start_date: Option<&str>, new_end_date: Option<&str>, scope: EventScope, occurrence_start: Option<&str>) -> AppResult<CalEvent>`
  - `recurrence::delete_event_with_scope(conn: &mut Connection, id: i64, scope: EventScope, occurrence_start: Option<&str>) -> AppResult<()>`

- [ ] **Step 1: Write failing unit tests in `rrule.rs` and `recurrence.rs`**

Cover:
- `test_daily_weekly_byday_count_until`: `FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=5`
- `test_monthly_bymonthday_31_and_nth_byday`: `FREQ=MONTHLY;BYMONTHDAY=31` (skips Feb/Apr without panicking or drifting) and `FREQ=MONTHLY;BYDAY=-1FR` (last Friday)
- `test_yearly_leap_day`: `FREQ=YEARLY` anchored on `2024-02-29`
- `test_exdate_and_exception_override`: master row with `exdates` + child row with `parent_id` & `original_start`
- `test_scope_this_following_all_edit_and_delete`: editing `this` creates exception + adds `exdate`; editing `following` sets `UNTIL` on old master and inserts new master without duplicating split occurrence; deleting `all` soft-deletes master + exceptions.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p e-sach calendar::rrule calendar::recurrence`
Expected: FAIL.

- [ ] **Step 3: Implement `rrule.rs` and `recurrence.rs`**

Use `chrono::NaiveDate` / `NaiveDateTime` for wall-clock recurrence stepping, then map each occurrence to UTC via `tz_offset_seconds` (supporting `Asia/Ho_Chi_Minh` +7, `UTC`, common IANA zones, and `Local` system offset). Support `all_day` multi-day ranges where `end_date` is exclusive.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p e-sach calendar::rrule calendar::recurrence`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/calendar/
git commit -m "feat(calendar): add RFC 5545 RRULE engine and recurrence scope operations"
```

---

### Task 3: `.ics` Import (2-Step Preview & Commit) and Export

**Files:**
- Create: `src-tauri/src/calendar/ics.rs`
- Modify: `src-tauri/src/calendar/mod.rs`

**Interfaces:**
- Consumes: `calendar::models::*`, `calendar::db::*`
- Produces:
  - Structs: `IcsPreviewSession`, `IcsPreviewEvent`, `IcsImportOptions` (`calendar_id`, `new_calendar_name`, `duplicate_policy: Skip | Overwrite | KeepBoth`, `selected_indices`), `IcsImportReport` (`imported`, `skipped`, `errors`), `IcsExportScope` (`Event(i64) | Calendar(i64) | Range { calendar_ids, from_utc, to_utc }`).
  - Functions: `parse_ics(content: &str) -> (Vec<IcsPreviewEvent>, Vec<String>)`, `commit_ics_import(conn: &mut Connection, events: &[IcsPreviewEvent], options: &IcsImportOptions) -> AppResult<IcsImportReport>`, `export_ics(conn: &Connection, scope: &IcsExportScope) -> AppResult<String>`.

- [ ] **Step 1: Write failing unit tests in `ics.rs`**

Cover:
- `test_parse_ics_unfolding_and_vevent_fields`: folded lines (`\r\n `), `DTSTART`/`DTEND` (UTC `Z`, `TZID=...`, `VALUE=DATE`), `RRULE`, `EXDATE`, `RECURRENCE-ID`, `VALARM` (`-PT15M`), `SUMMARY`, `DESCRIPTION`, `LOCATION`, `URL`, `raw_ical` preservation.
- `test_export_and_reimport_roundtrip`: export calendar to `.ics`, re-import into fresh calendar, verify titles, dates, `rrule`, reminders match.
- `test_duplicate_policies_skip_overwrite_keep_both`: import same `.ics` twice with each policy; verify `skip` skips matching `(calendar_id, uid, original_start='')`, `overwrite` updates existing row, `keep_both` generates a new UID.
- `test_malformed_ics_does_not_panic`: invalid date line records error entry and continues parsing valid `VEVENT`s.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p e-sach calendar::ics`
Expected: FAIL.

- [ ] **Step 3: Implement `src-tauri/src/calendar/ics.rs`**

Enforce max file size guard (10 MB) on path reads, single SQLite transaction for `commit_ics_import`, RFC 5545 text escaping (`\,`, `\;`, `\n`) and 75-octet line folding on export.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p e-sach calendar::ics`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/calendar/
git commit -m "feat(calendar): add RFC 5545 ICS two-step import and export"
```

---

### Task 4: Calendar Reminder Queue & Shared `checklist-reminderd` Integration

**Files:**
- Create: `src-tauri/src/calendar/reminders.rs`
- Modify: `crates/checklist-core/src/db.rs`
- Modify: `crates/checklist-core/src/scheduler.rs`
- Modify: `crates/checklist-reminderd/src/main.rs`
- Modify: `src-tauri/src/lib.rs` (rebuild calendar fire queue on startup)

**Interfaces:**
- Consumes: `calendar::recurrence::query_range`, `calendar::db::list_reminders`, `checklist_core::notify`
- Produces:
  - `calendar::reminders::rebuild_fire_queue(conn: &mut Connection, now_utc: i64) -> AppResult<usize>` (populates `cal_fire_queue` for `[now_utc - 60, now_utc + 48h]`, preserving existing `fired = 1` or `snoozed_until` entries).
  - `calendar::reminders::snooze_fire_item(conn: &Connection, fire_id: i64, minutes: i64) -> AppResult<()>`
  - In `checklist-core`: `DueCalReminder`, `next_due_cal_reminder`, `due_cal_reminders_up_to`, `mark_cal_fire_fired`, `snooze_cal_fire`, updated `has_pending_background_work` (checks both Checklist tasks and `cal_fire_queue` if table exists), updated `compute_sleep_duration` and `process_tick` (`SchedulerAction::FireCalendar(Vec<DueCalReminder>)`).

- [ ] **Step 1: Write failing tests in `src-tauri/src/calendar/reminders.rs` and `crates/checklist-core/src/scheduler.rs`**

Cover:
- `test_rebuild_fire_queue_48h_window_and_idempotency`: recurring event with 10-min reminder populates upcoming occurrences in 48h, re-running preserves `fired = 1`.
- `test_scheduler_coexistence_checklist_and_calendar`: in `checklist-core`, create both a Checklist task and a `cal_fire_queue` entry; verify `compute_sleep_duration` picks the earlier one, `has_pending_background_work` is true when only `cal_fire_queue` has work, and `process_tick` returns `FireCalendar`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p e-sach calendar::reminders && cargo test -p checklist-core`
Expected: FAIL.

- [ ] **Step 3: Implement `reminders.rs` and extend `checklist-core` + `checklist-reminderd`**

Guard SQL queries in `checklist-core` when `cal_fire_queue` table doesn't exist yet (for older DBs/unit tests that only run checklist migrations). In `checklist-reminderd/src/main.rs`, handle `SchedulerAction::FireCalendar` by sending OS notification with Snooze (10m) / Dismiss / Open actions (launching host app with `--open-calendar`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p e-sach calendar::reminders && cargo test -p checklist-core`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/calendar/ crates/checklist-core/ crates/checklist-reminderd/ src-tauri/src/lib.rs
git commit -m "feat(calendar): add 48h fire queue and integrate with checklist-reminderd sidecar"
```

---

### Task 5: Tauri Commands, Frontend API, Zustand Store & App Navigation

**Files:**
- Create: `src-tauri/src/commands/calendar.rs`
- Modify: `src-tauri/src/commands/mod.rs`
- Modify: `src-tauri/src/lib.rs` (register all `cal_*` commands + `IcsSessionStore` state + `--open-calendar` launch intent)
- Create: `src/features/calendar/types.ts`
- Create: `src/features/calendar/api.ts`
- Create: `src/features/calendar/store/useCalendarStore.ts`
- Modify: `src/store/useAppStore.ts` (add `"calendar"` to `NavSection`)
- Modify: `src/App.tsx` (add `{ id: "calendar", label: "Lịch", icon: Calendar }` + lazy-load `CalendarWorkspace`)

**Interfaces:**
- Consumes: `calendar::db`, `calendar::recurrence`, `calendar::ics`, `calendar::reminders`, `ChecklistSidecar`
- Produces:
  - Tauri commands: `cal_list_calendars`, `cal_upsert_calendar`, `cal_delete_calendar`, `cal_query_range`, `cal_get_event`, `cal_upsert_event`, `cal_move_event`, `cal_delete_event`, `cal_search`, `cal_import_preview`, `cal_import_commit`, `cal_export_ics`, `cal_get_settings`, `cal_set_setting`, `cal_trash_list`, `cal_trash_restore`, `cal_trash_purge`, `cal_rebuild_fire_queue`.
  - `calendarApi` typed wrapper in `src/features/calendar/api.ts`.
  - `useCalendarStore` with state (`calendars`, `occurrences`, `viewMode`, `anchorDate`, `hourHeight`, `sidebarOpen`, `searchQuery`, `searchResults`, `settings`, `undoStack`, `redoStack`, `toast`) and actions (`bootstrap`, `refreshRange`, `navigate`, `goToday`, `setViewMode`, `toggleCalendar`, `upsertCalendar`, `deleteCalendar`, `upsertEvent`, `moveEvent`, `deleteEvent`, `undo`, `redo`, `search`, `updateSetting`).

- [ ] **Step 1: Implement `src-tauri/src/commands/calendar.rs` and register in `lib.rs`**

Each mutating command (`cal_upsert_event`, `cal_move_event`, `cal_delete_event`, `cal_import_commit`, `cal_delete_calendar`) rebuilds `cal_fire_queue` and calls `sidecar.wake_or_spawn(has_work)`.

- [ ] **Step 2: Create `types.ts`, `api.ts`, and `useCalendarStore.ts`**

Include a 20-step undo/redo stack for event create/edit/move/delete plus a 10-second undo toast on delete.

- [ ] **Step 3: Wire `"calendar"` into `useAppStore.ts` and `App.tsx`**

Create a minimal placeholder `src/features/calendar/CalendarWorkspace.tsx` if needed so TypeScript compiles cleanly, then build out the shell in Task 6.

- [ ] **Step 4: Verify Rust & TypeScript compile**

Run: `cargo check --workspace && npm run typecheck`
Expected: PASS with 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/commands/ src-tauri/src/lib.rs src/features/calendar/ src/store/useAppStore.ts src/App.tsx
git commit -m "feat(calendar): expose Tauri commands, frontend store with undo/redo, and app nav"
```

---

### Task 6: Calendar Shell, Header, Left Sidebar, Mini Calendar & Calendar Manager

**Files:**
- Create/Update: `src/features/calendar/CalendarWorkspace.tsx`
- Create: `src/features/calendar/components/CalendarHeader.tsx`
- Create: `src/features/calendar/components/CalendarSidebar.tsx`
- Create: `src/features/calendar/components/MiniCalendar.tsx`
- Create: `src/features/calendar/components/CalendarFormModal.tsx`
- Create: `src/features/calendar/utils/dateUtils.ts`

**Interfaces:**
- Consumes: `useCalendarStore`, `calendarApi`, `dateUtils`
- Produces:
  - 3-region shell matching `spec-calendar.md` Section 3 (`h-16` header with menu toggle, current-day icon + "Lịch", "Hôm nay", `‹ ›`, clickable month/year title, search toggle, shortcuts `?`, settings gear, view switcher `Ngày|Tuần|Tháng|Lịch biểu`; `w-64` collapsible sidebar with `+ Tạo` pill button, 7-column `MiniCalendar` with independent month navigation & week highlight, collapsible "Lịch của tôi" and "Lịch khác" lists with colored checkboxes and hover `⋮` menu: Chỉ hiển thị lịch này / Đổi màu / Cài đặt lịch / Xuất .ics / Xoá lịch).
  - Northpad CSS theme tokens (`bg-background`, `bg-card`, `border-border`, `text-foreground`, `text-muted-foreground`, `hover:bg-accent`).

- [ ] **Step 1: Implement `dateUtils.ts`**

Pure date helpers: `startOfWeek`, `endOfWeek`, `getMonthGridDays` (6×7 cells), `formatMonthYearVi`, `formatTime`, `toLocalIso`, `toDateStr`, `parseDateStr`, `addDays`, `isSameDay`, `isToday`.

- [ ] **Step 2: Implement `MiniCalendar.tsx`, `CalendarHeader.tsx`, `CalendarSidebar.tsx`, `CalendarFormModal.tsx`, and `CalendarWorkspace.tsx`**

Include Google Calendar 12-color palette + custom hex color picker in `CalendarFormModal.tsx`, and delete confirmation dialog showing calendar name.

- [ ] **Step 3: Verify typecheck and Vite build**

Run: `npm run typecheck && npm run build`
Expected: PASS with 0 errors.

- [ ] **Step 4: Commit**

```bash
git add src/features/calendar/
git commit -m "feat(calendar): build 3-region shell, header, mini calendar, and calendar manager"
```

---

### Task 7: Day/Week Time Grid, Month Grid, Agenda View & Drag/Resize Interactions

**Files:**
- Create: `src/features/calendar/utils/overlapLayout.ts`
- Create: `src/features/calendar/views/TimeGridView.tsx`
- Create: `src/features/calendar/views/MonthView.tsx`
- Create: `src/features/calendar/views/AgendaView.tsx`
- Modify: `src/features/calendar/CalendarWorkspace.tsx`

**Interfaces:**
- Consumes: `useCalendarStore`, `dateUtils`
- Produces:
  - `computeOverlapColumns(events)` returning `{ event, colIndex, colCount, topPx, heightPx }` (handles 0-duration minimum height and 3+ concurrent overlaps cleanly).
  - `segmentMultiDayEvents(events, weekDays)` returning horizontal spanning bar segments respecting exclusive `end_date`.
  - `TimeGridView` (used for both `day` and `week` views): `w-16` hour axis with primary + optional secondary timezone label, `all_day` top strip, `h-12` (48px default, Ctrl+wheel zoomable 32–96px) hourly grid, red current-time line with dot, auto-scroll to current time on mount, click/drag empty slot to quick-create, Pointer Events drag-to-move (snap 15m / configurable, hold `Ctrl` to duplicate), drag top/bottom edge to resize, optimistic visual preview during drag.
  - `MonthView`: 5–6 week grid, multi-day spanning bars, max N visible events per cell + `"+n nữa"` popover.
  - `AgendaView`: chronological grouped list by day showing only days with events.

- [ ] **Step 1: Implement `overlapLayout.ts` and verify with a quick Node/TS check**

Ensure overlapping clusters assign non-overlapping columns (`colIndex < colCount`, `colCount >= 1`), and all-day events with `start_date = 2026-12-19`, `end_date = 2026-12-21` span exactly 2 columns (Dec 19 and Dec 20).

- [ ] **Step 2: Implement `TimeGridView.tsx`, `MonthView.tsx`, `AgendaView.tsx` and wire into `CalendarWorkspace.tsx`**

Wire callbacks `onQuickCreate(slot)`, `onSelectEvent(occ, anchorEl)`, `onEditEvent(occ)`, `onContextMenuEvent(occ, pos)`, `onMoveEvent(occ, nextRange, duplicate)` so Task 8's modals plug in cleanly.

- [ ] **Step 3: Verify typecheck and build**

Run: `npm run typecheck && npm run build`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/features/calendar/
git commit -m "feat(calendar): add Day/Week time grid with drag-resize, Month view, and Agenda view"
```

---

### Task 8: Popovers, Full Event Editor, Recurrence UI, ICS Import/Export, Search, Settings & Shortcuts

**Files:**
- Create: `src/features/calendar/components/EventQuickPopover.tsx`
- Create: `src/features/calendar/components/EventViewPopover.tsx`
- Create: `src/features/calendar/components/EventDetailModal.tsx`
- Create: `src/features/calendar/components/RecurrenceModal.tsx`
- Create: `src/features/calendar/components/RecurrenceScopeDialog.tsx`
- Create: `src/features/calendar/components/EventContextMenu.tsx`
- Create: `src/features/calendar/components/IcsImportModal.tsx`
- Create: `src/features/calendar/components/CalendarSearchView.tsx`
- Create: `src/features/calendar/components/CalendarSettingsModal.tsx`
- Create: `src/features/calendar/components/ShortcutsModal.tsx`
- Create: `src/features/calendar/hooks/useCalendarShortcuts.ts`
- Modify: `src/features/calendar/CalendarWorkspace.tsx`

**Interfaces:**
- Consumes: `useCalendarStore`, `calendarApi`, `@tauri-apps/plugin-dialog` (`open` / `save` for `.ics` files)
- Produces:
  - Quick-create popover (title, date/time, all-day, calendar picker, Save, "Tuỳ chọn khác").
  - Quick-view popover on single click (title, time, calendar, location, meet link, reminders, Edit / Delete / Duplicate buttons); double-click opens `EventDetailModal`.
  - Full `EventDetailModal` (all Stage 1 fields: title, start/end, all-day, timezone, recurrence presets + custom `RecurrenceModal`, location, meet link, multiple reminders, calendar & custom color, busy/free, visibility, description).
  - `RecurrenceScopeDialog` ("Chỉ sự kiện này" / "Sự kiện này và các sự kiện sau" / "Tất cả sự kiện") triggered on edit, drag/resize, or delete of any recurring occurrence.
  - `EventContextMenu` (Sửa, Nhân bản, Xoá, Đổi màu, Chuyển lịch, Xuất `.ics`).
  - `IcsImportModal` (2-step preview + duplicate policy + target calendar + report; also supports drag-and-drop `.ics` onto `CalendarWorkspace`).
  - `CalendarSearchView` (FTS5 search results list, click jumps to event date).
  - `CalendarSettingsModal` (week start Monday/Sunday, 24h/12h, default duration, default reminder, snap minutes, primary/secondary timezone, hide weekends, dim past events, trash management).
  - `useCalendarShortcuts` implementing Section 17 (`C`, `T`, `J`/`K`/`←`/`→`, `D`/`1`, `W`/`2`, `M`/`3`, `A`/`6`, `/`, `Delete`, `Enter`, `Esc`, `S`, `Ctrl+Z`, `Ctrl+Shift+Z`, `?`), strictly guarded to active Calendar section and non-input focus.

- [ ] **Step 1: Implement quick popovers, full editor, recurrence modal & scope dialog, and context menu**

- [ ] **Step 2: Implement ICS import/export modal (including drag-drop `.ics`), search view, settings modal, shortcuts hook & help modal**

- [ ] **Step 3: Wire everything in `CalendarWorkspace.tsx` and run full verification**

Run:
```bash
cargo test --workspace
npm run typecheck
npm run build
```
Expected: All Rust workspace tests PASS, TypeScript typecheck PASS, Vite production build PASS.

- [ ] **Step 4: Commit**

```bash
git add src/features/calendar/
git commit -m "feat(calendar): add event editor, recurrence UI, ICS import/export, search, settings, and shortcuts"
```
