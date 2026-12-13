use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use checklist_core::current_rss_kb;
use checklist_core::db::{mark_done, now_local, open_low_ram, recompute_all_fire_at, snooze_task};
use checklist_core::notify::{linux, send_notification, NotifyAction, NotifyPayload};
use checklist_core::scheduler::{
    compute_sleep_duration, is_clock_jump, process_missed_catchup, process_tick, SchedulerAction,
};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{UnixListener, UnixStream};
use tokio::sync::{broadcast, Notify};

#[derive(Debug, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum IpcRequest {
    Ping,
    Status,
    Wake,
    Quit,
}

#[derive(Debug, Serialize)]
struct IpcResponse {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    rss_kb: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    next_due: Option<String>,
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
                    "Usage:\n  checklist-reminderd daemon --db <path> --sock <path>\n  checklist-reminderd ipc-send --sock <path> <ping|status|wake|quit>\n  checklist-reminderd probe-notify\n  checklist-reminderd test-notify [--wait <secs>]\n  checklist-reminderd stress-db --db <path> --ops <n> --worker <id>"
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

async fn run_daemon(args: &[String]) -> i32 {
    let db_path = PathBuf::from(
        flag_value(args, "--db").unwrap_or_else(|| "/tmp/esach-m0.sqlite".to_string()),
    );
    let sock_path = PathBuf::from(
        flag_value(args, "--sock").unwrap_or_else(|| "/tmp/esach-m0.sock".to_string()),
    );

    // Single-instance check via Unix domain socket
    if sock_path.exists() {
        if UnixStream::connect(&sock_path).await.is_ok() {
            eprintln!("Another checklist-reminderd instance is already running on {}", sock_path.display());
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
    let (events_tx, _) = broadcast::channel::<String>(16);

    // Recompute fire_at on startup (in case timezone/clock changed) and catch up missed reminders
    let _ = recompute_all_fire_at(&mut conn);
    if let Ok(Some(action)) = process_missed_catchup(&mut conn, now_local()) {
        handle_scheduler_action(&mut conn, action, &events_tx).await;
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

    let ipc_task = tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = shutdown_ipc.notified() => break,
                res = listener.accept() => {
                    let Ok((stream, _)) = res else { continue };
                    let wake_c = wake_ipc.clone();
                    let shutdown_c = shutdown_ipc.clone();
                    let db_c = db_path_ipc.clone();
                    tokio::spawn(async move {
                        let (r, mut w) = stream.into_split();
                        let mut lines = BufReader::new(r).lines();
                        while let Ok(Some(line)) = lines.next_line().await {
                            let resp = match serde_json::from_str::<IpcRequest>(&line) {
                                Ok(IpcRequest::Ping) => IpcResponse {
                                    ok: true,
                                    rss_kb: current_rss_kb(),
                                    next_due: None,
                                    message: Some("pong".into()),
                                },
                                Ok(IpcRequest::Status) => {
                                    let next_due = open_low_ram(&db_c)
                                        .ok()
                                        .and_then(|c| compute_sleep_duration(&c, now_local()).ok())
                                        .and_then(|(_, label)| label);
                                    IpcResponse {
                                        ok: true,
                                        rss_kb: current_rss_kb(),
                                        next_due,
                                        message: None,
                                    }
                                }
                                Ok(IpcRequest::Wake) => {
                                    wake_c.notify_one();
                                    IpcResponse {
                                        ok: true,
                                        rss_kb: current_rss_kb(),
                                        next_due: None,
                                        message: Some("woken".into()),
                                    }
                                }
                                Ok(IpcRequest::Quit) => {
                                    let r = IpcResponse {
                                        ok: true,
                                        rss_kb: current_rss_kb(),
                                        next_due: None,
                                        message: Some("quitting".into()),
                                    };
                                    if let Ok(s) = serde_json::to_string(&r) {
                                        let _ = w.write_all(format!("{s}\n").as_bytes()).await;
                                    }
                                    shutdown_c.notify_waiters();
                                    break;
                                }
                                Err(e) => IpcResponse {
                                    ok: false,
                                    rss_kb: None,
                                    next_due: None,
                                    message: Some(e.to_string()),
                                },
                            };
                            if let Ok(s) = serde_json::to_string(&resp) {
                                if w.write_all(format!("{s}\n").as_bytes()).await.is_err() {
                                    break;
                                }
                            }
                        }
                    });
                }
            }
        }
    });

    // Single-task scheduler loop with capped sleep + wall-clock jump check
    loop {
        let now = now_local();
        let (sleep_dur, _label) = match compute_sleep_duration(&conn, now) {
            Ok(v) => v,
            Err(_) => (Duration::from_secs(60), None),
        };

        let before_wall = now;
        tokio::select! {
            _ = shutdown.notified() => break,
            _ = tokio::signal::ctrl_c() => {
                shutdown.notify_waiters();
                break;
            }
            _ = wake.notified() => {
                // Recompute immediately on DB change
            }
            _ = tokio::time::sleep(sleep_dur) => {
                let after_wall = now_local();
                let elapsed = after_wall.signed_duration_since(before_wall);
                if is_clock_jump(sleep_dur, elapsed) {
                    if let Ok(Some(action)) = process_missed_catchup(&mut conn, after_wall) {
                        handle_scheduler_action(&mut conn, action, &events_tx).await;
                    }
                } else if let Ok(actions) = process_tick(&mut conn, after_wall) {
                    for action in actions {
                        handle_scheduler_action(&mut conn, action, &events_tx).await;
                    }
                }
            }
        }
    }

    let _ = ipc_task.await;
    let _ = std::fs::remove_file(&sock_path);
    0
}

async fn handle_scheduler_action(
    conn: &mut rusqlite::Connection,
    action: SchedulerAction,
    events_tx: &broadcast::Sender<String>,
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
                        NotifyAction::Open(_) | NotifyAction::Closed => {}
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
                let _ = send_notification(&payload, Duration::ZERO).await;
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
            let _ = send_notification(&payload, Duration::ZERO).await;
        }
        SchedulerAction::FireReview { today_todo_count } => {
            let payload = NotifyPayload {
                task_id: 0,
                summary: format!("Còn {today_todo_count} việc chưa xong hôm nay – rà soát?"),
                body: "Nhấp để mở tab Hôm nay".into(),
                with_actions: false,
            };
            let _ = send_notification(&payload, Duration::ZERO).await;
        }
    }
}

async fn run_ipc_send(args: &[String]) -> i32 {
    let sock_path = PathBuf::from(
        flag_value(args, "--sock").unwrap_or_else(|| "/tmp/esach-m0.sock".to_string()),
    );
    let cmd = args.last().map(|s| s.as_str()).unwrap_or("ping");
    let json = format!(r#"{{"cmd":"{cmd}"}}"#);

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

