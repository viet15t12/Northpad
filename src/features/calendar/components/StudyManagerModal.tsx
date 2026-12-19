import { useEffect, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { calendarApi } from "../api";
import { useCalendarStore } from "../store/useCalendarStore";
import {
  CALENDAR_COLORS,
  type CalCourse,
  type CalTerm,
  type PeriodSlot,
} from "../types";
import { toDateStr } from "../utils/dateUtils";

interface StudyManagerModalProps {
  onClose: () => void;
}

export function StudyManagerModal({ onClose }: StudyManagerModalProps) {
  const calendars = useCalendarStore((s) => s.calendars);
  const bootstrap = useCalendarStore((s) => s.bootstrap);
  const refreshRange = useCalendarStore((s) => s.refreshRange);
  const showToast = useCalendarStore((s) => s.showToast);

  const studyCals = calendars.filter((c) => c.type === "study");
  const [calendarId, setCalendarId] = useState<number>(
    studyCals[0]?.id ?? calendars[0]?.id ?? 1,
  );
  const [tab, setTab] = useState<"terms" | "courses" | "periods">("terms");

  const [terms, setTerms] = useState<CalTerm[]>([]);
  const [activeTermId, setActiveTermId] = useState<number | null>(null);
  const [courses, setCourses] = useState<CalCourse[]>([]);
  const [periods, setPeriods] = useState<PeriodSlot[]>([]);

  // New term
  const [termName, setTermName] = useState("");
  const [termStart, setTermStart] = useState(() => toDateStr(new Date()));
  const [termEnd, setTermEnd] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 4);
    return toDateStr(d);
  });

  // New course + session
  const [courseCode, setCourseCode] = useState("");
  const [courseName, setCourseName] = useState("");
  const [courseTeacher, setCourseTeacher] = useState("");
  const [courseRoom, setCourseRoom] = useState("");
  const [courseColor, setCourseColor] = useState(CALENDAR_COLORS[0].hex);
  const [weekday, setWeekday] = useState(1);
  const [startPeriod, setStartPeriod] = useState(1);
  const [endPeriod, setEndPeriod] = useState(3);

  const loadTerms = async (cid: number) => {
    const list = await calendarApi.listTerms(cid);
    setTerms(list);
    if (list.length > 0 && !activeTermId) {
      setActiveTermId(list[0].id);
    }
  };

  useEffect(() => {
    void loadTerms(calendarId);
    void calendarApi.getPeriodMap().then(setPeriods);
  }, [calendarId]);

  useEffect(() => {
    if (activeTermId) {
      void calendarApi.listCourses(activeTermId).then(setCourses);
    } else {
      setCourses([]);
    }
  }, [activeTermId]);

  const ensureStudyCalendar = async () => {
    const created = await calendarApi.upsertCalendar({
      name: "Lịch học",
      type: "study",
      color: "#3f51b5",
      defaultReminderMin: 15,
    });
    await bootstrap();
    setCalendarId(created.id);
    showToast("Đã tạo lịch Học tập");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold text-foreground">
            Quản lý Lịch học & Thời khoá biểu
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between border-b border-border bg-muted/20 px-5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <select
              value={calendarId}
              onChange={(e) => setCalendarId(Number(e.target.value))}
              className="rounded border border-input bg-background px-2 py-1"
            >
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {studyCals.length === 0 && (
              <button
                type="button"
                onClick={() => void ensureStudyCalendar()}
                className="text-blue-500 hover:underline"
              >
                + Tạo lịch học riêng
              </button>
            )}
          </div>

          <div className="flex gap-1">
            {(
              [
                { id: "terms", label: "Học kỳ" },
                { id: "courses", label: "Môn & TKB" },
                { id: "periods", label: "Bảng tiết" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  tab === t.id
                    ? "bg-[#1a73e8] text-white"
                    : "text-muted-foreground hover:bg-accent"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {tab === "terms" && (
            <>
              <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-4">
                <input
                  type="text"
                  placeholder="Tên học kỳ (VD: HK1 2026-2027)"
                  value={termName}
                  onChange={(e) => setTermName(e.target.value)}
                  className="rounded border border-input bg-background px-2 py-1"
                />
                <input
                  type="date"
                  value={termStart}
                  onChange={(e) => setTermStart(e.target.value)}
                  className="rounded border border-input bg-background px-2 py-1"
                />
                <input
                  type="date"
                  value={termEnd}
                  onChange={(e) => setTermEnd(e.target.value)}
                  className="rounded border border-input bg-background px-2 py-1"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!termName.trim()) return;
                    const created = await calendarApi.upsertTerm({
                      calendarId,
                      name: termName.trim(),
                      startDate: termStart,
                      endDate: termEnd,
                    });
                    setTermName("");
                    setActiveTermId(created.id);
                    await loadTerms(calendarId);
                  }}
                  className="flex items-center justify-center gap-1 rounded bg-[#1a73e8] px-3 py-1 font-medium text-white hover:bg-[#1557b0]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tạo học kỳ
                </button>
              </div>

              <div className="divide-y divide-border rounded-lg border border-border">
                {terms.length === 0 ? (
                  <div className="p-4 text-center text-muted-foreground">
                    Chưa có học kỳ nào.
                  </div>
                ) : (
                  terms.map((t) => (
                    <div
                      key={t.id}
                      className={`flex items-center justify-between px-3 py-2 ${
                        activeTermId === t.id ? "bg-accent/60" : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTermId(t.id);
                          setTab("courses");
                        }}
                        className="text-left"
                      >
                        <div className="font-medium text-foreground">
                          {t.name}
                        </div>
                        <div className="text-muted-foreground">
                          {t.startDate} → {t.endDate}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await calendarApi.deleteTerm(t.id);
                          if (activeTermId === t.id) setActiveTermId(null);
                          await loadTerms(calendarId);
                        }}
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {tab === "courses" && (
            <>
              {!activeTermId ? (
                <div className="rounded-lg border border-border p-4 text-center text-muted-foreground">
                  Vui lòng tạo hoặc chọn một Học kỳ trước.
                </div>
              ) : (
                <>
                  <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <input
                        type="text"
                        placeholder="Mã môn (VD: CS101)"
                        value={courseCode}
                        onChange={(e) => setCourseCode(e.target.value)}
                        className="rounded border border-input bg-background px-2 py-1"
                      />
                      <input
                        type="text"
                        placeholder="Tên môn học"
                        value={courseName}
                        onChange={(e) => setCourseName(e.target.value)}
                        className="col-span-2 rounded border border-input bg-background px-2 py-1"
                      />
                      <input
                        type="color"
                        value={courseColor}
                        onChange={(e) => setCourseColor(e.target.value)}
                        className="h-7 w-full rounded border border-input bg-background"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                      <input
                        type="text"
                        placeholder="Giảng viên"
                        value={courseTeacher}
                        onChange={(e) => setCourseTeacher(e.target.value)}
                        className="rounded border border-input bg-background px-2 py-1"
                      />
                      <input
                        type="text"
                        placeholder="Phòng học"
                        value={courseRoom}
                        onChange={(e) => setCourseRoom(e.target.value)}
                        className="rounded border border-input bg-background px-2 py-1"
                      />
                      <select
                        value={weekday}
                        onChange={(e) => setWeekday(Number(e.target.value))}
                        className="rounded border border-input bg-background px-2 py-1"
                      >
                        <option value={1}>Thứ 2</option>
                        <option value={2}>Thứ 3</option>
                        <option value={3}>Thứ 4</option>
                        <option value={4}>Thứ 5</option>
                        <option value={5}>Thứ 6</option>
                        <option value={6}>Thứ 7</option>
                        <option value={7}>Chủ nhật</option>
                      </select>
                      <div className="flex items-center gap-1">
                        <span className="text-muted-foreground">Tiết</span>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          value={startPeriod}
                          onChange={(e) =>
                            setStartPeriod(Number(e.target.value) || 1)
                          }
                          className="w-12 rounded border border-input bg-background px-1 py-1 text-center"
                        />
                        <span>–</span>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          value={endPeriod}
                          onChange={(e) =>
                            setEndPeriod(Number(e.target.value) || 1)
                          }
                          className="w-12 rounded border border-input bg-background px-1 py-1 text-center"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!courseName.trim()) return;
                          const created = await calendarApi.upsertCourse({
                            termId: activeTermId,
                            code: courseCode.trim() || null,
                            name: courseName.trim(),
                            teacher: courseTeacher.trim() || null,
                            room: courseRoom.trim() || null,
                            color: courseColor,
                          });
                          await calendarApi.generateCourses(activeTermId, [
                            {
                              courseId: created.id,
                              weekday,
                              startPeriod,
                              endPeriod,
                              room: courseRoom.trim() || null,
                            },
                          ]);
                          setCourseCode("");
                          setCourseName("");
                          setCourses(await calendarApi.listCourses(activeTermId));
                          await refreshRange();
                          showToast(`Đã thêm môn "${created.name}" vào TKB`);
                        }}
                        className="rounded bg-[#1a73e8] px-2 py-1 font-medium text-white hover:bg-[#1557b0]"
                      >
                        Thêm & Sinh TKB
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-border rounded-lg border border-border">
                    {courses.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between px-3 py-2"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="h-3 w-3 rounded-full"
                            style={{ backgroundColor: c.color || "#3f51b5" }}
                          />
                          <span className="font-medium text-foreground">
                            {c.code ? `[${c.code}] ` : ""}
                            {c.name}
                          </span>
                          {c.room && (
                            <span className="text-muted-foreground">
                              · {c.room}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await calendarApi.deleteCourse(c.id);
                            setCourses(
                              await calendarApi.listCourses(activeTermId),
                            );
                          }}
                          className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
          )}

          {tab === "periods" && (
            <div className="space-y-3">
              <div className="divide-y divide-border rounded-lg border border-border">
                {periods.map((p, idx) => (
                  <div
                    key={p.period}
                    className="flex items-center justify-between px-3 py-1.5"
                  >
                    <span className="font-medium text-foreground">
                      Tiết {p.period}
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        value={p.startTime}
                        onChange={(e) =>
                          setPeriods((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, startTime: e.target.value }
                                : item,
                            ),
                          )
                        }
                        className="rounded border border-input bg-background px-1.5 py-0.5"
                      />
                      <span>–</span>
                      <input
                        type="time"
                        value={p.endTime}
                        onChange={(e) =>
                          setPeriods((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, endTime: e.target.value }
                                : item,
                            ),
                          )
                        }
                        className="rounded border border-input bg-background px-1.5 py-0.5"
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    await calendarApi.savePeriodMap(periods);
                    showToast("Đã lưu bảng quy đổi tiết học");
                  }}
                  className="rounded bg-[#1a73e8] px-4 py-1.5 font-medium text-white hover:bg-[#1557b0]"
                >
                  Lưu bảng tiết
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
