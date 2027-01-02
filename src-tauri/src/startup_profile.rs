use std::time::Instant;

pub struct StartupProfileState {
    pub enabled: bool,
    pub auto_exit: bool,
    pub start: Instant,
}

impl StartupProfileState {
    pub fn from_env() -> Self {
        let enabled = std::env::var("NORTHPAD_STARTUP_PROFILE")
            .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
            .unwrap_or(false);
        let auto_exit = enabled
            && std::env::var("NORTHPAD_STARTUP_AUTO_EXIT")
                .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
                .unwrap_or(false);
        Self {
            enabled,
            auto_exit,
            start: Instant::now(),
        }
    }

    pub fn elapsed_ms(&self) -> f64 {
        self.start.elapsed().as_secs_f64() * 1000.0
    }

    pub fn log_step(&self, step: &str, step_start: Instant) {
        if !self.enabled {
            return;
        }
        let dur_ms = step_start.elapsed().as_secs_f64() * 1000.0;
        let at_ms = self.elapsed_ms();
        eprintln!(
            "[startup-profile] RUST step={} duration_ms={:.2} elapsed_ms={:.2}",
            step, dur_ms, at_ms
        );
    }
}

#[tauri::command]
pub fn startup_profile_ping(state: tauri::State<'_, StartupProfileState>) -> Option<f64> {
    if !state.enabled {
        return None;
    }
    Some(state.elapsed_ms())
}

#[tauri::command]
pub fn startup_profile_report(
    app: tauri::AppHandle,
    state: tauri::State<'_, StartupProfileState>,
    payload: String,
) {
    if !state.enabled {
        return;
    }
    eprintln!(
        "[startup-profile] FRONTEND elapsed_ms={:.2} payload={}",
        state.elapsed_ms(),
        payload
    );
    if state.auto_exit {
        app.exit(0);
    }
}
