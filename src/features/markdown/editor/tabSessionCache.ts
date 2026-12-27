// Bộ nhớ phiên theo từng `tab.id` cho phân hệ Markdown:
// - Lưu `EditorState` (giữ nguyên con trỏ, vùng chọn, fold và undo/redo history riêng biệt từng tab)
// - Lưu vị trí cuộn của Editor (`editorScrollTop`) và Preview (`previewScrollTop`)
// - Tự dọn khi đóng tab / gỡ repo / nạp lại workspace để tránh rò rỉ bộ nhớ.

import { Transaction, type EditorState, type Extension, type StateEffect } from "@codemirror/state";

export interface TabEditorSession {
  state: EditorState;
  scrollTop: number;
  scrollSnapshot?: StateEffect<unknown> | null;
  hadFocus?: boolean;
}

const editorSessions = new Map<string, TabEditorSession>();
const previewScrollPositions = new Map<string, number>();

export function saveTabEditorSession(
  tabId: string,
  state: EditorState,
  scrollTop: number,
  scrollSnapshot: StateEffect<unknown> | null = null,
  hadFocus = false,
): void {
  editorSessions.set(tabId, {
    state,
    scrollTop: Math.max(0, scrollTop),
    scrollSnapshot,
    hadFocus,
  });
}

export function getTabEditorSession(tabId: string): TabEditorSession | null {
  return editorSessions.get(tabId) ?? null;
}

export function saveTabPreviewScrollTop(tabId: string, scrollTop: number): void {
  previewScrollPositions.set(tabId, Math.max(0, scrollTop));
}

export function getTabPreviewScrollTop(tabId: string): number {
  return previewScrollPositions.get(tabId) ?? 0;
}

export function clearTabSession(tabId: string): void {
  editorSessions.delete(tabId);
  previewScrollPositions.delete(tabId);
}

export function clearTabSessions(tabIds: Iterable<string>): void {
  for (const id of tabIds) {
    clearTabSession(id);
  }
}

export function pruneTabSessions(validTabIds: Iterable<string>): void {
  const keep = new Set(validTabIds);
  for (const id of Array.from(editorSessions.keys())) {
    if (!keep.has(id)) editorSessions.delete(id);
  }
  for (const id of Array.from(previewScrollPositions.keys())) {
    if (!keep.has(id)) previewScrollPositions.delete(id);
  }
}

export function clearAllTabSessions(): void {
  editorSessions.clear();
  previewScrollPositions.clear();
}

/**
 * Khôi phục `EditorState` từ cache cho một lần mount/chuyển tab mới:
 * - Luôn reconfigure các Compartment (đặc biệt `runtimeCompartment`) để không giữ callback/ref cũ.
 * - Nếu nội dung ngoài đĩa đã thay đổi trong lúc tab không active, đồng bộ `doc` với
 *   `Transaction.addToHistory.of(false)` để KHÔNG đưa thay đổi bên ngoài vào undo history.
 */
export function restoreEditorStateFromSession(args: {
  cachedState: EditorState;
  latestContent: string;
  reconfigureEffects: StateEffect<unknown>[];
  externalAnnotation?: ReturnType<typeof Transaction.addToHistory.of>;
  extraAnnotations?: ReturnType<typeof Transaction.addToHistory.of>[];
}): EditorState {
  const { cachedState, latestContent, reconfigureEffects, extraAnnotations = [] } = args;
  const currentDoc = cachedState.doc.toString();

  if (currentDoc !== latestContent) {
    const tr = cachedState.update({
      changes: { from: 0, to: currentDoc.length, insert: latestContent },
      effects: reconfigureEffects,
      annotations: [Transaction.addToHistory.of(false), ...extraAnnotations],
    });
    return tr.state;
  }

  if (reconfigureEffects.length === 0) {
    return cachedState;
  }

  return cachedState.update({ effects: reconfigureEffects }).state;
}

/** Tạo transaction đồng bộ nội dung bên ngoài mà không ghi vào lịch sử undo/redo. */
export function buildExternalSyncTransactionSpec(args: {
  currentDocLength: number;
  nextContent: string;
  extraAnnotations?: readonly ReturnType<typeof Transaction.addToHistory.of>[];
}) {
  return {
    changes: { from: 0, to: args.currentDocLength, insert: args.nextContent },
    annotations: [
      Transaction.addToHistory.of(false),
      ...(args.extraAnnotations ?? []),
    ],
  };
}

export type RuntimeExtensionsFactory = () => Extension;
