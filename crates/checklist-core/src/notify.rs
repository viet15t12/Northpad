use crate::ChecklistResult;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NotifyAction {
    Done(i64),
    Snooze10(i64),
    Open(i64),
    Closed,
}

#[derive(Debug, Clone)]
pub struct NotifyPayload {
    pub task_id: i64,
    pub summary: String,
    pub body: String,
    pub with_actions: bool,
}

#[cfg(target_os = "linux")]
pub mod linux {
    use std::collections::HashMap;
    use std::time::Duration;

    use futures_core::Stream;
    use zbus::zvariant::Value;
    use zbus::Connection;

    use super::{NotifyAction, NotifyPayload};
    use crate::{ChecklistError, ChecklistResult};

    #[zbus::proxy(
        interface = "org.freedesktop.Notifications",
        default_service = "org.freedesktop.Notifications",
        default_path = "/org/freedesktop/Notifications"
    )]
    trait Notifications {
        fn get_capabilities(&self) -> zbus::Result<Vec<String>>;

        fn get_server_information(&self) -> zbus::Result<(String, String, String, String)>;

        #[allow(clippy::too_many_arguments)]
        fn notify(
            &self,
            app_name: &str,
            replaces_id: u32,
            app_icon: &str,
            summary: &str,
            body: &str,
            actions: &[&str],
            hints: HashMap<&str, Value<'_>>,
            expire_timeout: i32,
        ) -> zbus::Result<u32>;

        #[zbus(signal)]
        fn action_invoked(&self, id: u32, action_key: String) -> zbus::Result<()>;

        #[zbus(signal)]
        fn notification_closed(&self, id: u32, reason: u32) -> zbus::Result<()>;
    }

    pub async fn probe_server() -> ChecklistResult<(String, Vec<String>)> {
        let conn = Connection::session()
            .await
            .map_err(|e| ChecklistError::Notify(format!("D-Bus session error: {e}")))?;
        let proxy = NotificationsProxy::new(&conn)
            .await
            .map_err(|e| ChecklistError::Notify(e.to_string()))?;
        let (name, vendor, version, spec_ver) = proxy
            .get_server_information()
            .await
            .map_err(|e| ChecklistError::Notify(e.to_string()))?;
        let caps = proxy
            .get_capabilities()
            .await
            .map_err(|e| ChecklistError::Notify(e.to_string()))?;
        Ok((format!("{name} ({vendor} {version}, spec {spec_ver})"), caps))
    }

    /// Send a native FreeDesktop notification over async D-Bus (`zbus`) and optionally wait
    /// for ActionInvoked / NotificationClosed without spawning any blocking OS thread.
    pub async fn send_and_wait(
        payload: &NotifyPayload,
        wait_timeout: Duration,
    ) -> ChecklistResult<(u32, Option<NotifyAction>)> {
        let conn = Connection::session()
            .await
            .map_err(|e| ChecklistError::Notify(format!("D-Bus session error: {e}")))?;
        let proxy = NotificationsProxy::new(&conn)
            .await
            .map_err(|e| ChecklistError::Notify(e.to_string()))?;

        let mut action_stream = proxy
            .receive_action_invoked()
            .await
            .map_err(|e| ChecklistError::Notify(e.to_string()))?;
        let mut closed_stream = proxy
            .receive_notification_closed()
            .await
            .map_err(|e| ChecklistError::Notify(e.to_string()))?;

        let actions: Vec<&str> = if payload.with_actions {
            vec![
                "default",
                "Mở",
                "done",
                "Xong",
                "snooze10",
                "Hoãn 10 phút",
            ]
        } else {
            vec!["default", "Mở"]
        };

        let mut hints: HashMap<&str, Value<'_>> = HashMap::new();
        hints.insert("urgency", Value::U8(1)); // normal

        let notif_id = proxy
            .notify(
                "Northpad Checklist",
                0,
                "alarm-symbolic",
                &payload.summary,
                &payload.body,
                &actions,
                hints,
                -1,
            )
            .await
            .map_err(|e| ChecklistError::Notify(e.to_string()))?;

        if wait_timeout.is_zero() {
            return Ok((notif_id, None));
        }

        let task_id = payload.task_id;
        let result = tokio::time::timeout(wait_timeout, async {
            loop {
                tokio::select! {
                    Some(sig) = async {
                        use std::future::poll_fn;
                        use std::pin::Pin;
                        poll_fn(|cx| Pin::new(&mut action_stream).poll_next(cx)).await
                    } => {
                        if let Ok(args) = sig.args() {
                            if args.id == notif_id {
                                return match args.action_key.as_str() {
                                    "done" => Some(NotifyAction::Done(task_id)),
                                    "snooze10" => Some(NotifyAction::Snooze10(task_id)),
                                    _ => Some(NotifyAction::Open(task_id)),
                                };
                            }
                        }
                    }
                    Some(sig) = async {
                        use std::future::poll_fn;
                        use std::pin::Pin;
                        poll_fn(|cx| Pin::new(&mut closed_stream).poll_next(cx)).await
                    } => {
                        if let Ok(args) = sig.args() {
                            if args.id == notif_id {
                                return Some(NotifyAction::Closed);
                            }
                        }
                    }
                }
            }
        })
        .await;

        Ok((notif_id, result.ok().flatten()))
    }
}

#[cfg(not(target_os = "linux"))]
pub mod linux {
    use std::time::Duration;

    use super::{NotifyAction, NotifyPayload};
    use crate::{ChecklistError, ChecklistResult};

    pub async fn probe_server() -> ChecklistResult<(String, Vec<String>)> {
        Err(ChecklistError::Notify("Non-Linux platform".into()))
    }

    pub async fn send_and_wait(
        _payload: &NotifyPayload,
        _wait_timeout: Duration,
    ) -> ChecklistResult<(u32, Option<NotifyAction>)> {
        Err(ChecklistError::Notify("Non-Linux platform".into()))
    }
}

pub async fn send_notification(
    payload: &NotifyPayload,
    wait_timeout: std::time::Duration,
) -> ChecklistResult<(u32, Option<NotifyAction>)> {
    linux::send_and_wait(payload, wait_timeout).await
}

