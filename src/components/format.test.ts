import { describe, expect, it } from "vitest";

import { formatBytes, formatDay, plural } from "./format";

describe("display formats", () => {
  it("shows exactly as much of a date as is known", () => {
    expect(formatDay("2026-09-14", "en-GB")).toBe("14 Sept 2026");
    expect(formatDay("2026-09", "en-GB")).toBe("September 2026");
    expect(formatDay("2026", "en-GB")).toBe("2026");
  });

  it("does not shift a calendar date by the reader's time zone", () => {
    expect(formatDay("2026-01-01", "en-US")).toBe("Jan 1, 2026");
  });

  it("returns nothing for something that is not a date", () => {
    expect(formatDay(null, "en-US")).toBeNull();
    expect(formatDay("2026-13-40", "en-US")).toBeNull();
    expect(formatDay("soon", "en-US")).toBeNull();
  });

  it("counts things", () => {
    expect(plural(1, "game")).toBe("1 game");
    expect(plural(0, "game")).toBe("0 games");
    expect(plural(2, "miss", "misses")).toBe("2 misses");
  });

  it("rounds storage sizes to what a reader can use", () => {
    expect(formatBytes(0)).toBe("0 KB");
    expect(formatBytes(300)).toBe("1 KB");
    expect(formatBytes(95_303)).toBe("94 KB");
    expect(formatBytes(48 * 1024 * 1024)).toBe("48 MB");
    expect(formatBytes(1.26 * 1024 * 1024)).toBe("1.3 MB");
  });
});
