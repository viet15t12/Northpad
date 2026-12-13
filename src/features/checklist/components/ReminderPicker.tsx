import { useState } from "react";
import { AlarmClock, Clock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChecklistTask, SetReminderInput, SnoozeInput } from "../types";

interface ReminderPickerProps {
  task: ChecklistTask;
  onSetReminder: (input: SetReminderInput) => Promise<boolean>;
  onSnooze?: (input: SnoozeInput) => Promise<boolean>;
}

const LEAD_OPTIONS = [0, 5, 10, 15, 30, 60];

export function ReminderPicker({ task, onSetReminder, onSnooze }: ReminderPickerProps) {
  const [time, setTime] = useState(task.remind_time ?? "");
  const [leadMin, setLeadMin] = useState<number>(task.remind_lead_min ?? 0);
  const [saving, setSaving] = useState(false);

  const canSnooze = Boolean(
    onSnooze && task.status === "todo" && task.plan_date !== null && task.remind_time !== null,
  );
  const snoozeMaxed = task.snooze_count >= 5;

  const handleSave = async () => {
    setSaving(true);
    await onSetReminder({
      id: task.id,
      remind_time: time.trim() ? time.trim() : null,
      remind_lead_min: leadMin,
    });
    setSaving(false);
  };

  const handleClear = async () => {
    setSaving(true);
    const ok = await onSetReminder({
      id: task.id,
      remind_time: null,
      remind_lead_min: 0,
    });
    if (ok) {
      setTime("");
      setLeadMin(0);
    }
    setSaving(false);
  };

  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 text-muted-foreground">
          <AlarmClock className="h-3.5 w-3.5" />
          Giờ nhắc:
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="rounded border bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
          />
        </label>

        <label className="inline-flex items-center gap-1.5 text-muted-foreground">
          Nhắc trước:
          <select
            value={leadMin}
            onChange={(e) => setLeadMin(Number(e.target.value))}
            className="rounded border bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
          >
            {LEAD_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m === 0 ? "Đúng giờ" : `${m} phút`}
              </option>
            ))}
          </select>
        </label>

        <Button
          type="button"
          size="sm"
          className="h-7 px-2.5 text-xs"
          disabled={saving || !time.trim()}
          onClick={() => void handleSave()}
        >
          Đặt nhắc
        </Button>

        {task.remind_time && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs text-muted-foreground"
            disabled={saving}
            onClick={() => void handleClear()}
          >
            <X className="mr-0.5 h-3 w-3" />
            Xoá nhắc
          </Button>
        )}
      </div>

      {canSnooze && onSnooze && (
        <div className="flex flex-wrap items-center gap-1.5 border-t pt-2">
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <Clock className="h-3 w-3" />
            Hoãn:
          </span>
          {snoozeMaxed ? (
            <span className="text-muted-foreground">Đã đạt tối đa 5 lần hoãn</span>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-6 px-2 text-xs"
                onClick={() => void onSnooze({ id: task.id, minutes: 10 })}
              >
                +10 phút
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-6 px-2 text-xs"
                onClick={() => void onSnooze({ id: task.id, minutes: 60 })}
              >
                +1 giờ
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-6 px-2 text-xs"
                onClick={() => void onSnooze({ id: task.id, until: "evening" })}
              >
                Tối nay
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

