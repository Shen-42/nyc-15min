import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useGrid } from "./useGrid";
import { useLand } from "./useLand";

// The site was updated while the page was open, and the map data's files have new names.
const NYC = {
  bounds: [
    [40.4, -74.3],
    [41, -73.6],
  ],
  center: [40.7, -73.9],
};
const GRID = {
  meta: { borough: "Queens", categories: [], origin: [40.5, -74], step: [0.001, 0.002] },
  cells: [],
  gaps: {},
  parks: [],
  water: [],
};
let queens; // the name of Queens' file

beforeEach(() => {
  queens = "old.json";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      if (url.includes("index.json")) {
        const index = JSON.stringify({ files: { queens } });
        queens = "new.json";
        return new Response(index);
      }
      return url.includes("new.json") ? new Response(JSON.stringify(GRID)) : new Response("", { status: 404 });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = () => act(() => new Promise((done) => setTimeout(done, 50)));

it("finds a borough's grid under its new name with Try again", async () => {
  const { result } = renderHook(() => useGrid("heat", NYC, "Queens"));
  await settle();
  expect(result.current.gridError.text).toContain("404");
  await act(async () => result.current.gridError.retry());
  await settle();
  expect(result.current.boroughGrid?.meta.borough).toBe("Queens");
  expect(result.current.gridError).toBeNull();
});

it("says to reload when the boroughs' outlines are gone, which trying again can't fix", async () => {
  const { result } = renderHook(() => useLand(true));
  await settle();
  expect(result.current.landError.text).toMatch(/Reload the page/);
  expect(result.current.landError.retry).toBeUndefined();
});
