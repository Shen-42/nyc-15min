import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearArea, clearMiddle, sheetOffsets } from "./clearArea";

// jsdom does no layout, so every size is given.
const sized = (el, sizes) => {
  for (const [name, value] of Object.entries(sizes)) Object.defineProperty(el, name, { value, configurable: true });
};

let map;
let phone;
beforeEach(() => {
  phone = true;
  vi.stubGlobal("matchMedia", () => ({ matches: phone }));
  document.body.innerHTML = `
    <div class="app" style="--toolbar-space: 124px">
      <aside class="panel"><button class="sheet-handle"></button><div class="panel__peek"></div></aside>
      <div class="map"><div class="maplibregl-ctrl-top-left"></div></div>
    </div>`;
  const container = document.querySelector(".map");
  sized(container, { clientWidth: 375, clientHeight: 812 });
  sized(document.querySelector(".panel"), { clientHeight: 680 });
  sized(document.querySelector(".sheet-handle"), { offsetHeight: 28 });
  sized(document.querySelector(".panel__peek"), { offsetHeight: 200 });
  map = { getContainer: () => container };
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

it("works out where the sheet rests from the heights of its parts", () => {
  expect(sheetOffsets(document.querySelector(".panel"))).toEqual({ open: 0, peek: 444, hidden: 652 });
});

it("leaves out what the toolbar and the sheet cover on phones", () => {
  expect(clearArea(map, "peek")).toEqual({ top: 124, bottom: 236, left: 0, right: 0 });
  expect(clearArea(map, "hidden")).toEqual({ top: 124, bottom: 28, left: 0, right: 0 });
});

it("says there's no room with the sheet open", () => {
  expect(clearArea(map, "open")).toBe(null);
});

it("leaves out the key under the toolbar", () => {
  document.querySelector(".maplibregl-ctrl-top-left").getBoundingClientRect = () => ({ bottom: 160 });
  expect(clearArea(map, "peek").top).toBe(160);
});

it("counts only the toolbar on wide screens, where the panel is beside the map", () => {
  phone = false;
  expect(clearArea(map, "open")).toEqual({ top: 124, bottom: 0, left: 0, right: 0 });
});

it("finds the middle of the clear part, or of the map when nothing is clear", () => {
  expect(clearMiddle(map)).toEqual([187.5, (124 + 812 - 236) / 2]);
  sized(document.querySelector(".panel__peek"), { offsetHeight: 640 });
  expect(clearMiddle(map)).toEqual([187.5, 130]); // a strip 12 px high
  document.querySelector(".app").style.setProperty("--toolbar-space", "140px");
  expect(clearMiddle(map)).toEqual([187.5, 406]);
});
