import { describe, expect, it } from "vitest";
import {
  averageSeconds,
  elapsedSeconds,
  formatElapsedDuration,
} from "./process-timing";

describe("process timing", () => {
  it("calculates elapsed time and keeps unfinished stages running to now", () => {
    const now = Date.parse("2026-01-03T00:00:00Z");
    expect(elapsedSeconds("2026-01-01T00:00:00Z", "2026-01-02T01:02:00Z", now)).toBe(90120);
    expect(elapsedSeconds("2026-01-02T00:00:00Z", null, now)).toBe(86400);
    expect(elapsedSeconds(null, null, now)).toBeNull();
  });

  it("averages completed stages and formats duration for display", () => {
    expect(averageSeconds([60, 120, 180])).toBe(120);
    expect(averageSeconds([])).toBeNull();
    expect(formatElapsedDuration(90120)).toBe("1 d · 1 h · 2 min");
  });
});
