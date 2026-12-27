// Bảo vệ đóng cửa sổ Tauri (`onCloseRequested`) khi còn tab Markdown chưa lưu:
// - Flush ngay nội dung đang gõ dở từ trình soạn thảo hiện tại (nếu đang mở)
// - Chờ lưu xong toàn bộ tab `isDirty` (kể cả khi phân hệ Markdown đang ẩn)
// - Nếu có bất kỳ tab nào lưu lỗi (xung đột mtime / lỗi đĩa) -> KHÔNG đóng app và báo lỗi rõ.

export interface DirtyTabLike {
  id: string;
  title: string;
  isDirty: boolean;
  isImage: boolean;
}

export interface CloseRequestedEventLike {
  preventDefault: () => void;
}

export interface AppCloseGuardDeps {
  flushActiveEditor: () => void;
  getTabs: () => readonly DirtyTabLike[];
  saveTab: (tabId: string) => Promise<boolean>;
  onSaveError: (message: string) => void;
  closeWindow: () => Promise<void>;
}

let activeEditorFlusher: (() => void) | null = null;

export function registerActiveEditorFlusher(fn: (() => void) | null): void {
  activeEditorFlusher = fn;
}

export function flushActiveMarkdownEditor(): void {
  activeEditorFlusher?.();
}

export function createAppCloseHandler(deps: AppCloseGuardDeps) {
  let closingInProgress = false;
  let allowImmediateClose = false;

  return async (event: CloseRequestedEventLike): Promise<boolean> => {
    if (allowImmediateClose) {
      return true;
    }
    if (closingInProgress) {
      event.preventDefault();
      return false;
    }

    deps.flushActiveEditor();
    const dirtyTabs = deps.getTabs().filter((t) => t.isDirty && !t.isImage);
    if (dirtyTabs.length === 0) {
      return true;
    }

    // Chặn đóng ngay lập tức (đồng bộ trước khi await) để chờ lưu xong mọi tab dirty
    event.preventDefault();
    closingInProgress = true;

    try {
      const failedTitles: string[] = [];
      for (const tab of dirtyTabs) {
        try {
          const ok = await deps.saveTab(tab.id);
          if (!ok) {
            failedTitles.push(tab.title);
          }
        } catch {
          failedTitles.push(tab.title);
        }
      }

      if (failedTitles.length > 0) {
        deps.onSaveError(
          `Không thể đóng ứng dụng vì lưu thất bại: ${failedTitles.join(", ")}. Hãy kiểm tra xung đột hoặc quyền ghi đĩa.`,
        );
        return false;
      }

      allowImmediateClose = true;
      await deps.closeWindow();
      return true;
    } finally {
      closingInProgress = false;
    }
  };
}
