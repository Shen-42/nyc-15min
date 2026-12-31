import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useGrid } from "./useGrid";
import { useLand } from "./useLand";

// F21 in chaos/FAULTS.md: map data that never arrived left the map empty, with no message.
const NYC = {
  bounds: [
    [40.4, -74.3],
    [41, -73.6],
  ],
  center: [40.7, -73.9],
};
let hung; // part of the address of the file that never arrives

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("signal timed out", "TimeoutError")), ms);
    return controller.signal;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, { signal } = {}) => {
      if (String(url).includes(hung))
        return new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
      return new Response(JSON.stringify({ files: { queens: "queens.json" } }));
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ["the grid's index", "index.json", () => useGrid("heat", NYC, "Queens").gridError],
  ["a borough's grid", "queens.json", () => useGrid("heat", NYC, "Queens").gridError],
  ["the boroughs' land", "boroughs", () => useLand(true).landError],
])("says so when %s never arrives", async (_, file, useError) => {
  hung = file;
  const { result } = renderHook(useError);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(result.current).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(31_000));
  expect(result.current.text).toMatch(/took too long/);
  expect(result.current.text).not.toMatch(/waking up/); // these files don't come from the API
  const asked = fetch.mock.calls.length;
  await act(async () => result.current.retry());
  expect(fetch.mock.calls.length).toBeGreaterThan(asked);
});

it("forgets an index that never arrived once a later one has", async () => {
  hung = "index.json";
  const { result, rerender } = renderHook(({ mapView }) => useGrid("heat", mapView, "Queens"), {
    initialProps: { mapView: NYC },
  });
  await act(() => vi.advanceTimersByTimeAsync(1000));
  hung = "nothing";
  const grid = {
    meta: { borough: "Queens", categories: [], origin: [40, -74], step: [1, 1] },
    cells: [],
    gaps: {},
    parks: [],
    water: [],
  };
  const answer = fetch.getMockImplementation();
  fetch.mockImplementation((url, options) =>
    String(url).includes("queens.json") ? new Response(JSON.stringify(grid)) : answer(url, options),
  );
  rerender({ mapView: { ...NYC } }); // the map moved
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(result.current.boroughGrid).not.toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(31_000));
  expect(result.current.gridError).toBeNull();
});
