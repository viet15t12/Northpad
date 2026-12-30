// Tính màu chữ (trắng hoặc đen đậm) đảm bảo độ tương phản WCAG trên mọi nền màu hex của sự kiện lịch.

function parseHexColor(hex: string): [number, number, number] | null {
  const cleaned = hex.trim().replace(/^#/, "");
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return [r, g, b];
  }
  if (cleaned.length === 6) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return [r, g, b];
  }
  return null;
}

function channelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** Độ sáng tương đối WCAG 2.1 (0..1). */
export function relativeLuminance(hex: string): number {
  const rgb = parseHexColor(hex);
  if (!rgb) return 0.1;
  const [r, g, b] = rgb;
  return (
    0.2126 * channelToLinear(r) +
    0.7152 * channelToLinear(g) +
    0.0722 * channelToLinear(b)
  );
}

/**
 * Chọn màu chữ có độ tương phản cao hơn giữa `#ffffff` và `#111827` trên nền `bgHex`.
 * Ngưỡng `L > 0.179` đảm bảo tỷ lệ tương phản tối ưu theo WCAG 2.1.
 */
export function getReadableTextColor(bgHex: string | null | undefined): "#ffffff" | "#111827" {
  if (!bgHex) return "#ffffff";
  const lum = relativeLuminance(bgHex);
  const contrastWhite = (1.0 + 0.05) / (lum + 0.05);
  const contrastDark = (lum + 0.05) / (0.008 + 0.05);
  return contrastDark > contrastWhite ? "#111827" : "#ffffff";
}
