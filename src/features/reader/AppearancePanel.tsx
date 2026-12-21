import {
  AlignJustify,
  AlignLeft,
  BookOpen,
  Check,
  FileText,
  Minus,
  Plus,
  ScrollText,
  Sparkles,
  X,
} from "lucide-react";
import { ReaderPopover } from "@/features/reader/ReaderPopover";
import {
  READER_LIMITS,
  type ReaderFontFamily,
  type ReaderLayoutMode,
  type ReaderSettings,
  type ReaderTheme,
} from "@/features/reader/readerSettings";
import {
  READER_FONTS,
  READER_THEMES,
  type ReaderThemePalette,
} from "@/features/reader/readerStyles";

export interface AppearancePanelProps {
  settings: ReaderSettings;
  palette: ReaderThemePalette;
  onChange: (patch: Partial<ReaderSettings>) => void;
  onClose: () => void;
  returnFocusTo?: HTMLElement | null;
}

interface StepperProps {
  label: string;
  valueText: string;
  onDec: () => void;
  onInc: () => void;
  decDisabled: boolean;
  incDisabled: boolean;
  palette: ReaderThemePalette;
  decLabel?: string;
  incLabel?: string;
  decContent?: React.ReactNode;
  incContent?: React.ReactNode;
}

function Stepper({
  label,
  valueText,
  onDec,
  onInc,
  decDisabled,
  incDisabled,
  palette,
  decLabel,
  incLabel,
  decContent,
  incContent,
}: StepperProps) {
  const hoverBtn = palette.colorScheme === "dark" ? "hover:bg-white/10" : "hover:bg-black/5";
  return (
    <div className="flex items-center justify-between gap-3">
      <span style={{ color: palette.muted }} className="text-xs font-medium">
        {label}
      </span>
      <div
        role="group"
        aria-label={label}
        className="flex items-center gap-1.5"
      >
        <button
          type="button"
          aria-label={decLabel ?? `Giảm ${label.toLowerCase()}`}
          disabled={decDisabled}
          onClick={onDec}
          style={{ borderColor: palette.border }}
          className={`flex h-7 w-8 items-center justify-center rounded-lg border transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${hoverBtn}`}
        >
          {decContent ?? <Minus className="h-3.5 w-3.5" />}
        </button>
        <span
          aria-live="polite"
          className="min-w-12 text-center text-xs font-medium tabular-nums"
        >
          {valueText}
        </span>
        <button
          type="button"
          aria-label={incLabel ?? `Tăng ${label.toLowerCase()}`}
          disabled={incDisabled}
          onClick={onInc}
          style={{ borderColor: palette.border }}
          className={`flex h-7 w-8 items-center justify-center rounded-lg border transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${hoverBtn}`}
        >
          {incContent ?? <Plus className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}

const LAYOUT_OPTIONS: Array<{
  mode: ReaderLayoutMode;
  label: string;
  Icon: typeof Sparkles;
}> = [
  { mode: "auto", label: "Tự động", Icon: Sparkles },
  { mode: "double", label: "2 trang", Icon: BookOpen },
  { mode: "single", label: "1 trang", Icon: FileText },
  { mode: "scrolled", label: "Cuộn", Icon: ScrollText },
];

const WIDTH_PRESETS: Array<{ label: string; value: number }> = [
  { label: "Vừa", value: 960 },
  { label: "Rộng", value: 1280 },
  { label: "Rất rộng", value: 1520 },
  { label: "Toàn bộ", value: 0 },
];

export function AppearancePanel({
  settings,
  palette,
  onChange,
  onClose,
  returnFocusTo,
}: AppearancePanelProps) {
  const [minFontSize, maxFontSize] = READER_LIMITS.fontSize;
  const [minLineHeight, maxLineHeight] = READER_LIMITS.lineHeight;
  const [minLetterSpacing, maxLetterSpacing] = READER_LIMITS.letterSpacing;
  const isBookDark = palette.colorScheme === "dark";
  const hoverBtn = isBookDark ? "hover:bg-white/10" : "hover:bg-black/5";
  const hoverRow = isBookDark ? "hover:bg-white/5" : "hover:bg-black/5";

  const activeCardStyle = (active: boolean): React.CSSProperties =>
    active
      ? {
          backgroundColor: palette.accentSoft,
          borderColor: palette.accent,
          color: palette.accent,
        }
      : {
          borderColor: palette.border,
          color: palette.fg,
        };

  return (
    <ReaderPopover
      label="Tùy chọn hiển thị"
      onClose={onClose}
      returnFocusTo={returnFocusTo}
      palette={palette}
      className="flex w-84 max-h-[80vh] flex-col overflow-hidden"
    >
      {/* Sticky header */}
      <div
        style={{ borderColor: palette.border }}
        className="flex shrink-0 items-center justify-between border-b px-4 py-3"
      >
        <span className="text-sm font-semibold">Tùy chọn hiển thị</span>
        <button
          type="button"
          aria-label="Đóng tùy chọn hiển thị"
          onClick={onClose}
          style={{ color: palette.muted }}
          className={`rounded-lg p-1.5 transition-colors ${hoverBtn}`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {/* 1. Chủ đề */}
        <section className="space-y-2">
          <h3 style={{ color: palette.muted }} className="text-xs font-medium">
            Chủ đề
          </h3>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(READER_THEMES) as ReaderTheme[]).map((key) => {
              const t = READER_THEMES[key];
              const active = settings.theme === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ theme: key })}
                  style={{
                    backgroundColor: t.bg,
                    color: t.fg,
                    borderColor: active ? palette.accent : t.border,
                    boxShadow: active ? `0 0 0 1px ${palette.accent}` : undefined,
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-2.5 text-xs font-medium transition-all ${
                    active ? "opacity-100" : "opacity-85 hover:opacity-100"
                  }`}
                >
                  <span className="text-sm font-semibold leading-none">Aa</span>
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Phông chữ */}
        <section className="space-y-2">
          <h3 style={{ color: palette.muted }} className="text-xs font-medium">
            Phông chữ
          </h3>
          <div
            role="radiogroup"
            aria-label="Phông chữ"
            style={{ borderColor: palette.border }}
            className="divide-y overflow-hidden rounded-xl border"
          >
            {(Object.keys(READER_FONTS) as ReaderFontFamily[]).map((key) => {
              const font = READER_FONTS[key];
              const active = settings.fontFamily === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChange({ fontFamily: key })}
                  style={{
                    borderColor: palette.border,
                    backgroundColor: active ? palette.accentSoft : undefined,
                    color: active ? palette.accent : palette.fg,
                  }}
                  className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors ${hoverRow}`}
                >
                  <span
                    style={{ fontFamily: font.stack || "inherit" }}
                    className={active ? "font-semibold" : "font-normal"}
                  >
                    {font.label}
                  </span>
                  {active && <Check className="h-4 w-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        </section>

        {/* 3–5. Typography Steppers */}
        <section className="space-y-3">
          {/* 3. Cỡ chữ */}
          <Stepper
            label="Cỡ chữ"
            valueText={`${settings.fontSize}px`}
            decLabel="Giảm cỡ chữ"
            incLabel="Tăng cỡ chữ"
            decContent={<span className="text-[11px] font-semibold leading-none">T</span>}
            incContent={<span className="text-base font-semibold leading-none">T</span>}
            decDisabled={settings.fontSize <= minFontSize}
            incDisabled={settings.fontSize >= maxFontSize}
            onDec={() =>
              onChange({ fontSize: Math.max(minFontSize, settings.fontSize - 1) })
            }
            onInc={() =>
              onChange({ fontSize: Math.min(maxFontSize, settings.fontSize + 1) })
            }
            palette={palette}
          />

          {/* 4. Chiều cao dòng */}
          <Stepper
            label="Chiều cao dòng"
            valueText={settings.lineHeight.toFixed(2)}
            decLabel="Giảm chiều cao dòng"
            incLabel="Tăng chiều cao dòng"
            decDisabled={settings.lineHeight <= minLineHeight + 1e-6}
            incDisabled={settings.lineHeight >= maxLineHeight - 1e-6}
            onDec={() =>
              onChange({
                lineHeight: Math.max(
                  minLineHeight,
                  Number((settings.lineHeight - 0.05).toFixed(2)),
                ),
              })
            }
            onInc={() =>
              onChange({
                lineHeight: Math.min(
                  maxLineHeight,
                  Number((settings.lineHeight + 0.05).toFixed(2)),
                ),
              })
            }
            palette={palette}
          />

          {/* 5. Giãn cách ký tự */}
          <Stepper
            label="Giãn cách ký tự"
            valueText={`${settings.letterSpacing}`}
            decLabel="Giảm giãn cách ký tự"
            incLabel="Tăng giãn cách ký tự"
            decDisabled={settings.letterSpacing <= minLetterSpacing}
            incDisabled={settings.letterSpacing >= maxLetterSpacing}
            onDec={() =>
              onChange({
                letterSpacing: Math.max(minLetterSpacing, settings.letterSpacing - 1),
              })
            }
            onInc={() =>
              onChange({
                letterSpacing: Math.min(maxLetterSpacing, settings.letterSpacing + 1),
              })
            }
            palette={palette}
          />
        </section>

        {/* 6. Căn lề */}
        <section className="space-y-2">
          <h3 style={{ color: palette.muted }} className="text-xs font-medium">
            Căn lề
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: "left", label: "Căn trái", Icon: AlignLeft },
                { value: "justify", label: "Căn đều", Icon: AlignJustify },
              ] as const
            ).map(({ value, label, Icon }) => {
              const active = settings.textAlign === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ textAlign: value })}
                  style={activeCardStyle(active)}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${hoverRow}`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 7. Bố cục trang */}
        <section className="space-y-2">
          <h3 style={{ color: palette.muted }} className="text-xs font-medium">
            Bố cục trang
          </h3>
          <div className="grid grid-cols-4 gap-1.5">
            {LAYOUT_OPTIONS.map(({ mode, label, Icon }) => {
              const active = settings.layoutMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ layoutMode: mode })}
                  style={activeCardStyle(active)}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2.5 text-[11px] font-medium transition-colors ${hoverRow}`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="leading-tight">{label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 8. Độ rộng vùng đọc */}
        <section className="space-y-2.5">
          <Stepper
            label="Độ rộng vùng đọc"
            valueText={settings.maxWidth === 0 ? "100%" : `${settings.maxWidth}px`}
            decLabel="Thu hẹp vùng đọc"
            incLabel="Mở rộng vùng đọc"
            decDisabled={settings.maxWidth !== 0 && settings.maxWidth <= 560}
            incDisabled={settings.maxWidth === 0}
            onDec={() =>
              onChange({
                maxWidth:
                  settings.maxWidth === 0
                    ? 1440
                    : Math.max(560, settings.maxWidth - 80),
              })
            }
            onInc={() =>
              onChange({
                maxWidth:
                  settings.maxWidth === 0
                    ? 0
                    : settings.maxWidth >= 1600
                      ? 0
                      : settings.maxWidth + 80,
              })
            }
            palette={palette}
          />
          <div className="grid grid-cols-4 gap-1.5">
            {WIDTH_PRESETS.map((preset) => {
              const active = settings.maxWidth === preset.value;
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ maxWidth: preset.value })}
                  style={activeCardStyle(active)}
                  className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-medium transition-colors ${hoverRow}`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </ReaderPopover>
  );
}
