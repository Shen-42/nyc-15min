import { expect, it } from "vitest";
import { allGapCounts, gapCounts } from "./gap-counts.mjs";

const file = {
  meta: { built: "2026-12-02", cell_count: 12, outside_park_count: 9 },
  gaps: { grocery: { cells: 4, best: null }, park: { cells: 0, best: null } },
};

it("counts the blocks outside parks, and those with none of each category", () => {
  expect(gapCounts(file)).toEqual({ blocks: 9, grocery: 4, park: 0 });
});

it("needs all five boroughs", () => {
  const four = { manhattan: file, bronx: file, brooklyn: file, queens: file };
  expect(allGapCounts(four)).toBeUndefined();
  const all = allGapCounts({ ...four, "staten-island": file });
  expect(all.built).toBe("2026-12-02");
  expect(all.boroughs["staten-island"]).toEqual({ blocks: 9, grocery: 4, park: 0 });
});
