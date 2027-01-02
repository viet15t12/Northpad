import { describe, expect, it, vi } from "vitest";
import { ReadingHistory } from "@/features/reader/engine/readingHistory";

describe("ReadingHistory", () => {
  it("tracks back/forward navigation and truncates forward stack on new push", () => {
    const history = new ReadingHistory();
    const onChange = vi.fn();
    const unsub = history.subscribe(onChange);

    expect(history.canGoBack).toBe(false);
    expect(history.canGoForward).toBe(false);

    history.push("epubcfi(/6/2!/4/2)");
    history.push("ch3.xhtml");
    history.push("ch5.xhtml");
    expect(history.canGoBack).toBe(true);
    expect(history.canGoForward).toBe(false);

    expect(history.back()).toBe("ch3.xhtml");
    expect(history.canGoForward).toBe(true);
    expect(history.back()).toBe("epubcfi(/6/2!/4/2)");
    expect(history.canGoBack).toBe(false);
    expect(history.back()).toBeNull();

    expect(history.forward()).toBe("ch3.xhtml");

    // Pushing a new target discards ch5.xhtml
    history.push("ch8.xhtml");
    expect(history.canGoForward).toBe(false);
    expect(history.forward()).toBeNull();

    // replaceCurrent updates current slot without pushing a new entry
    history.replaceCurrent("epubcfi(/6/18!/4/4)");
    expect(history.back()).toBe("ch3.xhtml");
    expect(history.forward()).toBe("epubcfi(/6/18!/4/4)");

    history.clear();
    expect(history.canGoBack).toBe(false);
    expect(history.canGoForward).toBe(false);
    expect(onChange).toHaveBeenCalled();

    unsub();
  });
});
