import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { ImportResult } from "@/features/library/api";
import { isTauriRuntime } from "@/lib/api";

interface UseFileImportDropOptions {
  importPaths: (paths: string[]) => Promise<ImportResult | null>;
  onImported: (result: ImportResult) => void;
  disabled?: boolean;
}

export function useFileImportDrop({
  importPaths,
  onImported,
  disabled = false,
}: UseFileImportDropOptions) {
  const [isDragging, setIsDragging] = useState(false);
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  useEffect(() => {
    if (disabled) setIsDragging(false);
  }, [disabled]);

  // Listen for native Tauri drag-and-drop of .epub files or folders
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    void getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (disposed || disabledRef.current) {
          setIsDragging(false);
          return;
        }
        if (event.payload.type === "over") {
          setIsDragging(true);
        } else if (event.payload.type === "drop") {
          setIsDragging(false);
          const paths = event.payload.paths;
          if (paths.length > 0) {
            const res = await importPaths(paths);
            if (!disposed && res) onImported(res);
          }
        } else {
          setIsDragging(false);
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [importPaths, onImported]);

  return { isDragging };
}
