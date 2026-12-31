import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CATEGORY_BY_ID } from "../data/categories";
import CategoryRow from "./CategoryRow";

beforeEach(() =>
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const place = (id, status, category = "pharmacy") => ({ id, category, name: `Place ${id}`, minutes: id, status });
const rowWith = (places) => {
  const result = { score: 45, count: 2, closed_count: 1, nearest: places.slice(0, 2), closed: [] };
  render(
    <ul>
      <CategoryRow
        category={CATEGORY_BY_ID.pharmacy}
        result={result}
        places={places}
        selection={null}
        hourLabel="3 am"
      />
    </ul>,
  );
  return screen.getByRole("button").textContent;
};

it("says when the open count includes places whose hours aren't known", () => {
  expect(rowWith([place(1, "open"), place(2, "unknown"), place(3, "closed")])).toContain(
    "2 of 3 open or unknown at 3 am",
  );
});

it("says only open when every place's hours are known", () => {
  const places = [place(1, "open"), place(2, "open"), place(3, "closed"), place(4, "unknown", "grocery")];
  expect(rowWith(places)).toContain("2 of 3 open at 3 am");
});
