import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { atQuery, nycNow } from "./time";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("means today in New York without a weekday", () => {
  vi.setSystemTime(new Date("2026-12-30T03:00:00Z")); // 10 pm on Tuesday the 29th in New York
  expect(nycNow().weekday).toBe("Tuesday");
  expect(atQuery(21)).toBe("2026-12-29T21:00");
});

it("finds the next such weekday, today included", () => {
  vi.setSystemTime(new Date("2026-12-30T03:00:00Z"));
  expect(atQuery(9, "Tuesday")).toBe("2026-12-29T09:00");
  expect(atQuery(9, "Wednesday")).toBe("2026-12-30T09:00");
  expect(atQuery(9, "Monday")).toBe("2027-01-04T09:00"); // into the next year
});

it("isn't thrown off by the clocks changing", () => {
  vi.setSystemTime(new Date("2026-10-31T16:00:00Z")); // Saturday; clocks go back on Sunday
  expect(atQuery(0, "Monday")).toBe("2026-11-02T00:00");
});
