import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import LayerInfo, { LayerMore } from "./LayerInfo";

afterEach(cleanup);

const gridWith = (cells, best = null) => ({ meta: { outside_park_count: 8071 }, gaps: { school: { cells, best } } });
const show = (borough, boroughGrid) =>
  render(
    <LayerInfo view="gaps" borough={borough} boroughGrid={boroughGrid} gapCategory="school">
      <LayerMore view="gaps" borough={borough} boroughGrid={boroughGrid} gapCategory="school" />
    </LayerInfo>,
  ).container.textContent;

it("says the Bronx in sentences, and Bronx in the heading", () => {
  const text = show("Bronx", gridWith(351, { near: "Broadway & West 230th Street", fixes: 40 }));
  expect(text).toContain("blocks in the Bronx have no school");
  expect(text).toContain("The best spot for a new school in the Bronx (★)");
  expect(screen.getByRole("heading").textContent).toBe("Gap finder: Bronx");
  cleanup();
  expect(show("Bronx", gridWith(0))).toContain("Every part of the Bronx has a school");
  cleanup();
  expect(show("Bronx", null)).toContain("Loading the Bronx…");
});

it("leaves the other boroughs' names as they are", () => {
  expect(show("Queens", gridWith(351))).toContain("blocks in Queens have no school");
});
