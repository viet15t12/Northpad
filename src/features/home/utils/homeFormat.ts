// Hàm định dạng thuần cho Trang chủ (lời chào, ngày, thời gian tương đối) — tách riêng để dễ kiểm thử.

export function getGreeting(hour: number = new Date().getHours()): string {
  if (hour < 12) return "Chào buổi sáng";
  if (hour < 18) return "Chào buổi chiều";
  return "Chào buổi tối";
}

export function formatTodayVi(date: Date = new Date()): string {
  try {
    const formatted = new Intl.DateTimeFormat("vi-VN", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return date.toLocaleDateString("vi-VN");
  }
}

/** `ts` có thể là giây (Unix) hoặc mili-giây; tự nhận biết theo độ lớn. */
export function formatRelativeTime(ts: number, now: number = Date.now()): string {
  const ms = ts < 1e12 ? ts * 1000 : ts;
  const diffSec = Math.max(0, Math.floor((now - ms) / 1000));
  if (diffSec < 60) return "Vừa xong";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Hôm qua";
  if (days < 7) return `${days} ngày trước`;
  return new Date(ms).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}
