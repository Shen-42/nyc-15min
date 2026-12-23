import { expect, it } from "vitest";
import { gapCounts } from "./gap-counts.mjs";

it("counts the blocks outside parks, and those with none of each category", () => {
  const file = {
    meta: { cell_count: 12, outside_park_count: 9 },
    gaps: { grocery: { cells: 4, best: null }, park: { cells: 0, best: null } },
  };
  expect(gapCounts(file)).toEqual({ blocks: 9, grocery: 4, park: 0 });
});
