import { useCallback, useEffect, useState } from "react";
import { checklistApi } from "../api";
import {
  parseChecklistError,
  type AddTaskInput,
  type ChecklistErrorPayload,
  type ChecklistSummary,
  type ChecklistTask,
  type DataTabKind,
  type TabData,
} from "../types";

export function useChecklistSummary() {
  const [summary, setSummary] = useState<ChecklistSummary | null>(null);

  const refreshSummary = useCallback(async () => {
    try {
      const s = await checklistApi.getSummary();
      setSummary(s);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    void refreshSummary();
  }, [refreshSummary]);

  return { summary, refreshSummary };
}

export function useChecklistTab(tab: DataTabKind, onMutate?: () => void) {
  const [data, setData] = useState<TabData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ChecklistErrorPayload | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await checklistApi.getTab(tab);
      setData(next);
      setError(null);
    } catch (err) {
      setError(parseChecklistError(err));
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  const addTask = useCallback(
    async (input: Omit<AddTaskInput, "target">, overrideTarget?: DataTabKind): Promise<ChecklistTask | null> => {
      try {
        setError(null);
        const created = await checklistApi.addTask({
          ...input,
          target: overrideTarget ?? tab,
        });
        await load();
        onMutate?.();
        return created;
      } catch (err) {
        setError(parseChecklistError(err));
        return null;
      }
    },
    [tab, load, onMutate],
  );

  const toggleDone = useCallback(
    async (task: ChecklistTask) => {
      const nextDone = task.status !== "done";
      setData((prev) =>
        prev
          ? {
              ...prev,
              tasks: prev.tasks.map((t) =>
                t.id === task.id ? { ...t, status: nextDone ? "done" : "todo" } : t,
              ),
            }
          : prev,
      );
      try {
        await checklistApi.setDone(task.id, nextDone);
        await load();
        onMutate?.();
      } catch (err) {
        setError(parseChecklistError(err));
        await load();
      }
    },
    [load, onMutate],
  );

  const updateTitle = useCallback(
    async (id: number, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      try {
        setError(null);
        await checklistApi.updateTask({ id, title: trimmed });
        await load();
      } catch (err) {
        setError(parseChecklistError(err));
      }
    },
    [load],
  );

  const deleteTask = useCallback(
    async (id: number) => {
      setData((prev) =>
        prev
          ? { ...prev, tasks: prev.tasks.filter((t) => t.id !== id), total: Math.max(0, prev.total - 1) }
          : prev,
      );
      try {
        await checklistApi.deleteTask(id);
        await load();
        onMutate?.();
      } catch (err) {
        setError(parseChecklistError(err));
        await load();
      }
    },
    [load, onMutate],
  );

  return {
    data,
    loading,
    error,
    clearError: () => setError(null),
    reload: load,
    addTask,
    toggleDone,
    updateTitle,
    deleteTask,
  };
}

