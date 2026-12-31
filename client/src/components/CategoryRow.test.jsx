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

it("lists closed places by name and time, as the server sends them", () => {
  const closed = [
    { name: "Duane Reade", minutes: 4.4 },
    { name: null, minutes: 0.2 },
  ];
  render(
    <CategoryRow
      category={CATEGORY_BY_ID.pharmacy}
      result={{ score: 0, count: 0, closed_count: 2, nearest: [], closed }}
      places={[]}
      selection={{ category: "pharmacy", place: null }}
      hourLabel="3 am"
    />,
  );
  expect(
    screen
      .getAllByRole("listitem")
      .slice(1)
      .map((item) => item.textContent),
  ).toEqual(["Duane Reade, 4 min", "A pharmacy, 1 min"]);
});

it.each([
  [0.3, "1 min"],
  [5.6, "6 min"],
])("gives a nearest place %s minutes away as %s", (minutes, shown) => {
  expect(rowWith([{ ...place(1, "open"), minutes }])).toContain(`Place 1 · ${shown}`);
});
