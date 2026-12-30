import { describe, expect, it } from "vitest";
import { formatRelativeTime, getGreeting } from "@/features/home/utils/homeFormat";

describe("getGreeting", () => {
  it("switches greeting at 12:00 and 18:00 boundaries", () => {
    expect(getGreeting(0)).toBe("Chào buổi sáng");
    expect(getGreeting(11)).toBe("Chào buổi sáng");
    expect(getGreeting(12)).toBe("Chào buổi chiều");
    expect(getGreeting(17)).toBe("Chào buổi chiều");
    expect(getGreeting(18)).toBe("Chào buổi tối");
    expect(getGreeting(23)).toBe("Chào buổi tối");
  });
});

describe("formatRelativeTime", () => {
  const NOW = 1_800_000_000_000;

  it("formats minutes, hours and days relative to now (millisecond timestamps)", () => {
    expect(formatRelativeTime(NOW - 10_000, NOW)).toBe("Vừa xong");
    expect(formatRelativeTime(NOW - 5 * 60_000, NOW)).toBe("5 phút trước");
    expect(formatRelativeTime(NOW - 3 * 3_600_000, NOW)).toBe("3 giờ trước");
    expect(formatRelativeTime(NOW - 30 * 3_600_000, NOW)).toBe("Hôm qua");
    expect(formatRelativeTime(NOW - 3 * 86_400_000, NOW)).toBe("3 ngày trước");
  });

  it("accepts second-based Unix timestamps", () => {
    const nowSec = Math.floor(NOW / 1000);
    expect(formatRelativeTime(nowSec - 120, NOW)).toBe("2 phút trước");
  });

  it("never returns negative values for future timestamps", () => {
    expect(formatRelativeTime(NOW + 60_000, NOW)).toBe("Vừa xong");
  });
});
