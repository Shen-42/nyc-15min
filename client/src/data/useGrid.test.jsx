import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useGrid } from "./useGrid";

// The map is over Newark, where no borough is in view. The closest is Staten Island.
const NEWARK = {
  bounds: [
    [40.72, -74.2],
    [40.75, -74.14],
  ],
  center: [40.735, -74.17],
};
const GRID = {
  meta: { borough: "Staten Island", categories: [], origin: [40.5, -74.2], step: [0.001, 0.002] },
  cells: [],
  gaps: {},
  parks: [],
  water: [],
};
let works;
const askedFor = (file) => fetch.mock.calls.filter(([url]) => String(url).includes(file)).length;

beforeEach(() => {
  works = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      if (String(url).includes("index.json"))
        return new Response(JSON.stringify({ files: { "staten-island": "si.json", queens: "queens.json" } }));
      return works ? new Response(JSON.stringify(GRID)) : new Response("", { status: 503 });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = () => act(() => new Promise((done) => setTimeout(done, 50)));

it("loads the borough it names when the map is over a place outside the city", async () => {
  // The borough isn't known until the boroughs' outlines have loaded.
  const { result, rerender } = renderHook(({ borough }) => useGrid("heat", NEWARK, borough), {
    initialProps: { borough: null },
  });
  await settle();
  rerender({ borough: "Staten Island" });
  await settle();
  expect(result.current.boroughGrid?.meta.borough).toBe("Staten Island");
  expect(askedFor("queens.json")).toBe(0);
});

it("asks for that borough once when it can't be loaded, and again with Try again", async () => {
  works = false;
  const { result } = renderHook(() => useGrid("heat", NEWARK, "Staten Island"));
  await settle();
  expect(result.current.gridError?.text).toBeTruthy();
  expect(askedFor("si.json")).toBe(1);

  works = true;
  await act(async () => result.current.gridError.retry());
  await settle();
  expect(result.current.boroughGrid?.meta.borough).toBe("Staten Island");
  expect(result.current.gridError).toBeNull();
});
