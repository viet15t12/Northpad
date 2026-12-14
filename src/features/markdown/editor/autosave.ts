// Logic Auto-save theo từng file (Vault/Link mặc định bật 1500 ms; Repo mặc định tắt,
// nhớ lâu dài theo repo_id + rel_path, tạm dừng khi có xung đột sửa ngoài) — P1.

export const DEFAULT_AUTOSAVE_DEBOUNCE_MS = 1500;

export interface AutosaveControllerOptions {
  debounceMs?: number;
  onSave: () => Promise<void>;
}

export function createAutosaveScheduler(options: AutosaveControllerOptions) {
  const debounceMs = options.debounceMs ?? DEFAULT_AUTOSAVE_DEBOUNCE_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let paused = false;

  return {
    schedule() {
      if (paused) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (!paused) {
          void options.onSave();
        }
      }, debounceMs);
    },
    pause() {
      paused = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
    resume() {
      paused = false;
    },
    cancel() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

