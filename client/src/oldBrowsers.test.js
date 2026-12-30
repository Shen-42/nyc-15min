import { afterEach, expect, it, vi } from "vitest";

const own = AbortSignal.timeout;
afterEach(() => {
  AbortSignal.timeout = own;
  vi.useRealTimers();
});

it("gives AbortSignal.timeout to a browser without it", async () => {
  vi.useFakeTimers();
  delete AbortSignal.timeout;
  await import("./oldBrowsers");
  const signal = AbortSignal.timeout(1000);
  vi.advanceTimersByTime(999);
  expect(signal.aborted).toBe(false);
  vi.advanceTimersByTime(1);
  expect(signal.reason.name).toBe("TimeoutError");
});
