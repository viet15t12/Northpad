use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant};

use checklist_core::current_rss_kb;
use checklist_core::db::{
    mark_done, now_local, open_low_ram, recompute_all_fire_at, snooze_cal_fire, snooze_task,
};
use checklist_core::notify::{linux, send_notification, NotifyAction, NotifyPayload};
use checklist_core::scheduler::{
    compute_sleep_duration, is_clock_jump, process_missed_catchup, process_tick, SchedulerAction,
};
use checklist_core::format_dt;
use chrono::{Duration as ChronoDuration, NaiveDateTime};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{UnixListener, UnixStream};
use tokio::sync::{broadcast, Mutex, Notify};

#[derive(Debug, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum IpcRequest {
    Ping,
    Status,
    Wake,
    Subscribe,
    Pause { minutes: i64 },
    Quit,
}

#[derive(Debug, Serialize)]
struct IpcResponse {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pid: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    rss_kb: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    next_due: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    paused_until: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}

fn main() {
    let args: Vec<String> = std::env::args().collect();

    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("failed to build current-thread tokio runtime");

    let code = rt.block_on(async move {
        let sub = args.get(1).map(|s| s.as_str()).unwrap_or("help");
        match sub {
            "daemon" => run_daemon(&args[2..]).await,
            "ipc-send" => run_ipc_send(&args[2..]).await,
            "probe-notify" => run_probe_notify().await,
            "test-notify" => run_test_notify(&args[2..]).await,
            "stress-db" => run_stress_db(&args[2..]),
            _ => {
                eprintln!(
                    "Usage:\n  checklist-reminderd daemon --db <path> --sock <path> [--app-bin <path>]\n  checklist-reminderd ipc-send --sock <path> <ping|status|wake|pause:<min>|quit>\n  checklist-reminderd probe-notify\n  checklist-reminderd test-notify [--wait <secs>]\n  checklist-reminderd stress-db --db <path> --ops <n> --worker <id>"
                );
                0
            }
        }
    });

    std::process::exit(code);
}

fn flag_value(args: &[String], name: &str) -> Option<String> {
    args.windows(2)
        .find(|w| w[0] == name)
        .map(|w| w[1].clone())
}

fn launch_host_app_calendar(app_bin: Option<&Path>) {
    let bin = app_bin
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("e-sach"));
    let mut cmd = Command::new(bin);
    cmd.arg("--open-calendar");
    let _ = cmd.spawn();
}

fn launch_host_app(app_bin: Option<&Path>, task_id: i64) {
    let bin = app_bin
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("e-sach"));
    let mut cmd = Command::new(bin);
    cmd.arg("--open-checklist");
    if task_id > 0 {
        cmd.arg("--task").arg(task_id.to_string());
    }
    let _ = cmd.spawn();
}

async fn run_daemon(args: &[String]) -> i32 {
    let db_path = PathBuf::from(
        flag_value(args, "--db").unwrap_or_else(|| "/tmp/esach-m0.sqlite".to_string()),
    );
    let sock_path = PathBuf::from(
        flag_value(args, "--sock").unwrap_or_else(|| "/tmp/esach-m0.sock".to_string()),
    );
    let app_bin = flag_value(args, "--app-bin").map(PathBuf::from);

    if let Some(parent) = sock_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    // Single-instance check via Unix domain socket
    if sock_path.exists() {
        if UnixStream::connect(&sock_path).await.is_ok() {
            eprintln!(
                "Another checklist-reminderd instance is already running on {}",
                sock_path.display()
            );
            return 2;
        }
        let _ = std::fs::remove_file(&sock_path);
    }

    let listener = match UnixListener::bind(&sock_path) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("Failed to bind socket {}: {e}", sock_path.display());
            return 1;
        }
    };

    // Restrict socket permissions to owner only (0600) on Unix
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&sock_path, std::fs::Permissions::from_mode(0o600));
    }

    let mut conn = match open_low_ram(&db_path) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("Failed to open DB {}: {e}", db_path.display());
            let _ = std::fs::remove_file(&sock_path);
            return 1;
        }
    };

    let wake = Arc::new(Notify::new());
    let shutdown = Arc::new(Notify::new());
    let paused_until: Arc<Mutex<Option<NaiveDateTime>>> = Arc::new(Mutex::new(None));
    let (events_tx, _) = broadcast::channel::<String>(32);

    // Recompute fire_at on startup (in case timezone/clock changed) and catch up missed reminders
    let _ = recompute_all_fire_at(&mut conn);
    if let Ok(Some(action)) = process_missed_catchup(&mut conn, now_local()) {
        handle_scheduler_action(&mut conn, action, &events_tx, app_bin.as_deref()).await;
    }

    let rss = current_rss_kb().unwrap_or(0);
    println!(
        "READY pid={} rss_kb={} ({:.2} MB) sock={}",
        std::process::id(),
        rss,
        rss as f64 / 1024.0,
        sock_path.display()
    );

    let db_path_ipc = db_path.clone();
    let wake_ipc = wake.clone();
    let shutdown_ipc = shutdown.clone();
    let paused_ipc = paused_until.clone();
    let events_ipc = events_tx.clone();

    let ipc_task = tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = shutdown_ipc.notified() => break,
                res = listener.accept() => {
                    let Ok((stream, _)) = res else { continue };
                    let wake_c = wake_ipc.clone();
                    let shutdown_c = shutdown_ipc.clone();
                    let db_c = db_path_ipc.clone();
                    let paused_c = paused_ipc.clone();
                    let events_c = events_ipc.clone();

                    tokio::spawn(async move {
                        let (r, mut w) = stream.into_split();
                        let mut lines = BufReader::new(r).lines();
                        while let Ok(Some(line)) = lines.next_line().await {
                            let req = serde_json::from_str::<IpcRequest>(&line);
                            match req {
                                Ok(IpcRequest::Subscribe) => {
                                    let ack = IpcResponse {
                                        ok: true,
                                        pid: Some(std::process::id()),
                                        rss_kb: current_rss_kb(),
                                        next_due: None,
                                        paused_until: None,
                                        message: Some("subscribed".into()),
                                    };
                                    if let Ok(s) = serde_json::to_string(&ack) {
                                        if w.write_all(format!("{s}\n").as_bytes()).await.is_err() {
                                            break;
                                        }
                                    }
                                    let mut rx = events_c.subscribe();
                                    loop {
                                        tokio::select! {
                                            _ = shutdown_c.notified() => break,
                                            ev = rx.recv() => {
                                                match ev {
                                                    Ok(msg) => {
                                                        if w.write_all(format!("{msg}\n").as_bytes()).await.is_err() {
                                                            break;
                                                        }
                                                    }
                                                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                                                    Err(broadcast::error::RecvError::Closed) => break,
                                                }
                                            }
                                        }
                                    }
                                    break;
                                }
                                Ok(IpcRequest::Ping) => {
                                    let resp = IpcResponse {
                                        ok: true,
                                        pid: Some(std::process::id()),
                                        rss_kb: current_rss_kb(),
                                        next_due: None,
                                        paused_until: None,
                                        message: Some("pong".into()),
                                    };
                                    if write_json_line(&mut w, &resp).await.is_err() {
                                        break;
                                    }
                                }
                                Ok(IpcRequest::Status) => {
                                    let next_due = open_low_ram(&db_c)
                                        .ok()
                                        .and_then(|c| compute_sleep_duration(&c, now_local()).ok())
                                        .and_then(|(_, label)| label);
                                    let paused = {
                                        let guard = paused_c.lock().await;
                                        guard
                                            .filter(|dt| *dt > now_local())
                                            .map(format_dt)
                                    };
                                    let resp = IpcResponse {
                                        ok: true,
                                        pid: Some(std::process::id()),
                                        rss_kb: current_rss_kb(),
                                        next_due,
                                        paused_until: paused,
                                        message: None,
                                    };
                                    if write_json_line(&mut w, &resp).await.is_err() {
                                        break;
                                    }
                                }
                                Ok(IpcRequest::Wake) => {
                                    wake_c.notify_one();
                                    let resp = IpcResponse {
                                        ok: true,
                                        pid: Some(std::process::id()),
                                        rss_kb: current_rss_kb(),
                                        next_due: None,
                                        paused_until: None,
                                        message: Some("woken".into()),
                                    };
                                    if write_json_line(&mut w, &resp).await.is_err() {
                                        break;
                                    }
                                }
                                Ok(IpcRequest::Pause { minutes }) => {
                                    let until_opt = if minutes <= 0 {
                                        *paused_c.lock().await = None;
                                        None
                                    } else {
                                        let dt = now_local() + ChronoDuration::minutes(minutes.min(1440));
                                        *paused_c.lock().await = Some(dt);
                                        Some(format_dt(dt))
                                    };
                                    wake_c.notify_one();
                                    let resp = IpcResponse {
                                        ok: true,
                                        pid: Some(std::process::id()),
                                        rss_kb: current_rss_kb(),
                                        next_due: None,
                                        paused_until: until_opt,
                                        message: Some("paused".into()),
                                    };
                                    if write_json_line(&mut w, &resp).await.is_err() {
                                        break;
                                    }
                                }
                                Ok(IpcRequest::Quit) => {
                                    let resp = IpcResponse {
                                        ok: true,
                                        pid: Some(std::process::id()),
                                        rss_kb: current_rss_kb(),
                                        next_due: None,
                                        paused_until: None,
                                        message: Some("quitting".into()),
                                    };
                                    let _ = write_json_line(&mut w, &resp).await;
                                    shutdown_c.notify_waiters();
                                    break;
                                }
                                Err(e) => {
                                    let resp = IpcResponse {
                                        ok: false,
                                        pid: None,
                                        rss_kb: None,
                                        next_due: None,
                                        paused_until: None,
                                        message: Some(e.to_string()),
                                    };
                                    if write_json_line(&mut w, &resp).await.is_err() {
                                        break;
                                    }
                                }
                            }
                        }
                    });
                }
            }
        }
    });

    // Single-task scheduler loop with capped sleep + wall-clock jump + day-change event
    let mut last_date = now_local().date();
    loop {
        let now = now_local();
        if now.date() != last_date {
            last_date = now.date();
            let _ = events_tx.send(r#"{"event":"day-changed"}"#.into());
        }

        let pause_target = *paused_until.lock().await;
        let sleep_dur = if let Some(pt) = pause_target {
            if pt > now {
                let secs = pt.signed_duration_since(now).num_seconds().max(1) as u64;
                Duration::from_secs(secs).min(Duration::from_secs(5 * 60))
            } else {
                *paused_until.lock().await = None;
                compute_sleep_duration(&conn, now)
                    .map(|(d, _)| d)
                    .unwrap_or(Duration::from_secs(60))
            }
        } else {
            compute_sleep_duration(&conn, now)
                .map(|(d, _)| d)
                .unwrap_or(Duration::from_secs(60))
        };

        let before_wall = now;
        tokio::select! {
            _ = shutdown.notified() => break,
            _ = tokio::signal::ctrl_c() => {
                shutdown.notify_waiters();
                break;
            }
            _ = wake.notified() => {
                // Recompute immediately on DB/pause change
            }
            _ = tokio::time::sleep(sleep_dur) => {
                let after_wall = now_local();
                if after_wall.date() != last_date {
                    last_date = after_wall.date();
                    let _ = events_tx.send(r#"{"event":"day-changed"}"#.into());
                }
                if let Some(pt) = *paused_until.lock().await {
                    if pt > after_wall {
                        continue;
                    }
                    *paused_until.lock().await = None;
                }
                let elapsed = after_wall.signed_duration_since(before_wall);
                if is_clock_jump(sleep_dur, elapsed) {
                    let _ = recompute_all_fire_at(&mut conn);
                    if let Ok(Some(action)) = process_missed_catchup(&mut conn, after_wall) {
                        handle_scheduler_action(&mut conn, action, &events_tx, app_bin.as_deref()).await;
                    }
                } else if let Ok(actions) = process_tick(&mut conn, after_wall) {
                    for action in actions {
                        handle_scheduler_action(&mut conn, action, &events_tx, app_bin.as_deref()).await;
                    }
                }
            }
        }
    }

    let _ = ipc_task.await;
    let _ = std::fs::remove_file(&sock_path);
    0
}

async fn write_json_line(
    w: &mut tokio::net::unix::OwnedWriteHalf,
    resp: &IpcResponse,
) -> std::io::Result<()> {
    let s = serde_json::to_string(resp).unwrap_or_else(|_| r#"{"ok":false}"#.into());
    w.write_all(format!("{s}\n").as_bytes()).await
}

async fn handle_scheduler_action(
    conn: &mut rusqlite::Connection,
    action: SchedulerAction,
    events_tx: &broadcast::Sender<String>,
    app_bin: Option<&Path>,
) {
    match action {
        SchedulerAction::FireTasks(tasks) => {
            if tasks.len() == 1 {
                let t = &tasks[0];
                let payload = NotifyPayload {
                    task_id: t.id,
                    summary: t.title.clone(),
                    body: format!(
                        "{} · {}",
                        t.remind_time.as_deref().unwrap_or(""),
                        t.note.lines().next().unwrap_or("")
                    ),
                    with_actions: true,
                };
                let _ = events_tx.send(format!(r#"{{"event":"fired","id":{}}}"#, t.id));
                let _ = events_tx.send(r#"{"event":"changed"}"#.into());
                if let Ok((_, Some(act))) =
                    send_notification(&payload, Duration::from_secs(30)).await
                {
                    match act {
                        NotifyAction::Done(id) => {
                            let _ = mark_done(conn, id);
                            let _ = events_tx.send(r#"{"event":"changed"}"#.into());
                        }
                        NotifyAction::Snooze10(id) => {
                            let _ = snooze_task(conn, id, 10, now_local());
                            let _ = events_tx.send(r#"{"event":"changed"}"#.into());
                        }
                        NotifyAction::Open(id) => {
                            launch_host_app(app_bin, id);
                        }
                        NotifyAction::Closed => {}
                    }
                }
            } else {
                let names: Vec<&str> = tasks.iter().take(3).map(|t| t.title.as_str()).collect();
                let payload = NotifyPayload {
                    task_id: tasks[0].id,
                    summary: format!("{} việc đến giờ nhắc", tasks.len()),
                    body: names.join(", "),
                    with_actions: false,
                };
                let _ = events_tx.send(r#"{"event":"changed"}"#.into());
                if let Ok((_, Some(NotifyAction::Open(id)))) =
                    send_notification(&payload, Duration::from_secs(15)).await
                {
                    launch_host_app(app_bin, id);
                }
            }
        }
        SchedulerAction::FireMissedBatch(tasks) => {
            let names: Vec<&str> = tasks.iter().take(3).map(|t| t.title.as_str()).collect();
            let payload = NotifyPayload {
                task_id: tasks[0].id,
                summary: format!("Bạn lỡ {} nhắc nhở", tasks.len()),
                body: names.join(", "),
                with_actions: false,
            };
            let _ = events_tx.send(r#"{"event":"changed"}"#.into());
            if let Ok((_, Some(NotifyAction::Open(id)))) =
                send_notification(&payload, Duration::from_secs(15)).await
            {
                launch_host_app(app_bin, id);
            }
        }
        SchedulerAction::FireCalendar(items) => {
            if items.len() == 1 {
                let c = &items[0];
                let body = match &c.location {
                    Some(loc) if !loc.is_empty() => format!("{} · {loc}", c.occurrence_start),
                    _ => c.occurrence_start.clone(),
                };
                let payload = NotifyPayload {
                    task_id: c.fire_id,
                    summary: format!("Lịch: {}", c.title),
                    body,
                    with_actions: true,
                };
                let _ = events_tx.send(r#"{"event":"calendar_fired"}"#.into());
                if let Ok((_, Some(act))) =
                    send_notification(&payload, Duration::from_secs(30)).await
                {
                    match act {
                        NotifyAction::Snooze10(fire_id) => {
                            let now_utc = chrono::Utc::now().timestamp();
                            let _ = snooze_cal_fire(conn, fire_id, 10, now_utc);
                        }
                        NotifyAction::Open(_) => {
                            launch_host_app_calendar(app_bin);
                        }
                        NotifyAction::Done(_) | NotifyAction::Closed => {}
                    }
                }
            } else {
                let names: Vec<&str> = items.iter().take(3).map(|c| c.title.as_str()).collect();
                let payload = NotifyPayload {
                    task_id: 0,
                    summary: format!("{} sự kiện lịch sắp diễn ra", items.len()),
                    body: names.join(", "),
                    with_actions: false,
                };
                let _ = events_tx.send(r#"{"event":"calendar_fired"}"#.into());
                if let Ok((_, Some(NotifyAction::Open(_)))) =
                    send_notification(&payload, Duration::from_secs(15)).await
                {
                    launch_host_app_calendar(app_bin);
                }
            }
        }
        SchedulerAction::FireReview { today_todo_count } => {
            let payload = NotifyPayload {
                task_id: 0,
                summary: format!("Còn {today_todo_count} việc chưa xong hôm nay – rà soát?"),
                body: "Nhấp để mở tab Hôm nay".into(),
                with_actions: false,
            };
            if let Ok((_, Some(NotifyAction::Open(_)))) =
                send_notification(&payload, Duration::from_secs(15)).await
            {
                launch_host_app(app_bin, 0);
            }
        }
    }
}

async fn run_ipc_send(args: &[String]) -> i32 {
    let sock_path = PathBuf::from(
        flag_value(args, "--sock").unwrap_or_else(|| "/tmp/esach-m0.sock".to_string()),
    );
    let cmd = args.last().map(|s| s.as_str()).unwrap_or("ping");
    let json = if let Some(mins_str) = cmd.strip_prefix("pause:") {
        let mins: i64 = mins_str.parse().unwrap_or(30);
        format!(r#"{{"cmd":"pause","minutes":{mins}}}"#)
    } else {
        format!(r#"{{"cmd":"{cmd}"}}"#)
    };

    let stream = match UnixStream::connect(&sock_path).await {
        Ok(s) => s,
        Err(e) => {
            eprintln!("Connect failed: {e}");
            return 1;
        }
    };
    let (r, mut w) = stream.into_split();
    if let Err(e) = w.write_all(format!("{json}\n").as_bytes()).await {
        eprintln!("Write failed: {e}");
        return 1;
    }
    let mut lines = BufReader::new(r).lines();
    match lines.next_line().await {
        Ok(Some(line)) => {
            println!("{line}");
            0
        }
        Ok(None) => {
            eprintln!("Connection closed without response");
            1
        }
        Err(e) => {
            eprintln!("Read failed: {e}");
            1
        }
    }
}

async fn run_probe_notify() -> i32 {
    match linux::probe_server().await {
        Ok((info, caps)) => {
            println!("Notification server: {info}");
            println!("Capabilities: {}", caps.join(", "));
            println!(
                "Supports actions: {}",
                caps.iter().any(|c| c == "actions")
            );
            0
        }
        Err(e) => {
            eprintln!("Probe failed: {e}");
            1
        }
    }
}

async fn run_test_notify(args: &[String]) -> i32 {
    let wait_secs: u64 = flag_value(args, "--wait")
        .and_then(|v| v.parse().ok())
        .unwrap_or(5);
    let payload = NotifyPayload {
        task_id: 42,
        summary: "M0 Spike – Họp nhóm".into(),
        body: "Hôm nay · 14:30 (Kiểm chứng nút Xong / Hoãn 10 phút)".into(),
        with_actions: true,
    };
    match send_notification(&payload, Duration::from_secs(wait_secs)).await {
        Ok((id, action)) => {
            let rss = current_rss_kb().unwrap_or(0);
            println!(
                "Sent notif_id={id}, action={action:?}, rss_kb={rss} ({:.2} MB)",
                rss as f64 / 1024.0
            );
            0
        }
        Err(e) => {
            eprintln!("Send failed: {e}");
            1
        }
    }
}

fn run_stress_db(args: &[String]) -> i32 {
    let db_path = Path::new(
        flag_value(args, "--db")
            .unwrap_or_else(|| "/tmp/esach-m0-stress.sqlite".to_string())
            .as_str(),
    )
    .to_path_buf();
    let ops: usize = flag_value(args, "--ops")
        .and_then(|v| v.parse().ok())
        .unwrap_or(100);
    let worker = flag_value(args, "--worker").unwrap_or_else(|| "w1".to_string());

    let mut conn = match open_low_ram(&db_path) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("[{worker}] open_low_ram failed: {e}");
            return 1;
        }
    };

    let mut max_ms = 0.0_f64;
    let mut busy_errors = 0usize;
    let start_all = Instant::now();

    for i in 0..ops {
        let t0 = Instant::now();
        let res = (|| -> rusqlite::Result<()> {
            let tx = conn.transaction()?;
            tx.execute(
                "INSERT INTO checklist_tasks (title, plan_date, remind_time, fire_at)
                 VALUES (?1, '2026-12-14', '23:59', '2026-12-14 23:59')",
                [format!("{worker}-task-{i}")],
            )?;
            tx.commit()?;
            Ok(())
        })();
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        if ms > max_ms {
            max_ms = ms;
        }
        if let Err(e) = res {
            busy_errors += 1;
            eprintln!("[{worker}] op {i} failed: {e}");
        }
    }

    let total_ms = start_all.elapsed().as_secs_f64() * 1000.0;
    let rss = current_rss_kb().unwrap_or(0);
    println!(
        "[{worker}] ops={ops} busy_errors={busy_errors} total_ms={total_ms:.1} avg_ms={:.2} max_ms={max_ms:.2} rss_kb={rss} ({:.2} MB)",
        total_ms / ops as f64,
        rss as f64 / 1024.0
    );
    if busy_errors > 0 { 1 } else { 0 }
}
