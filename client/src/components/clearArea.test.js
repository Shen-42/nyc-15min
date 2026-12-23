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
      <div class="map"></div>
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
  expect(sheetOffsets(document.querySelector(".panel"))).toEqual({ open: 0, peek: 444, hidden: 636 });
});

it("keeps to the open position in the stylesheet, and above an iPhone's home bar", () => {
  const panel = document.querySelector(".panel");
  panel.style.scrollPaddingBottom = "92px";
  panel.style.setProperty("--safe-bottom", "34px");
  expect(sheetOffsets(panel)).toEqual({ open: 92, peek: 410, hidden: 602 });
  sized(document.querySelector(".panel__peek"), { offsetHeight: 640 });
  expect(sheetOffsets(panel).peek).toBe(92);
});

it("leaves all of the hidden handle's label on screen with large text", () => {
  const handle = document.querySelector(".sheet-handle");
  handle.innerHTML = '<span class="sheet-handle__label"></span>';
  sized(handle.firstChild, { offsetTop: 32, offsetHeight: 42 });
  expect(sheetOffsets(document.querySelector(".panel")).hidden).toBe(602);
});

it("leaves the title out of the peek position when it's there only because the sheet is open", () => {
  const panel = document.querySelector(".panel");
  const peek = document.querySelector(".panel__peek");
  peek.innerHTML = '<div class="panel__header--open"></div><div></div>';
  sized(peek.lastChild, { offsetTop: 40 });
  sized(peek.firstChild, { offsetTop: 0 });
  panel.classList.add("panel--open");
  expect(sheetOffsets(panel).peek).toBe(484);
  panel.classList.remove("panel--open"); // out of the flow, so already not counted
  expect(sheetOffsets(panel).peek).toBe(444);
});

it("leaves out the lines under the score that large text keeps for the open sheet", () => {
  const panel = document.querySelector(".panel");
  const peek = document.querySelector(".panel__peek");
  peek.innerHTML = '<p></p><p class="score-summary__note"></p><p class="score-summary__note"></p>';
  [...peek.children].forEach((p, i) => sized(p, { offsetTop: i * 50, offsetHeight: 40 }));
  panel.classList.add("panel--open");
  expect(sheetOffsets(panel).peek).toBe(444); // at the usual size, they show at peek too
  for (const note of peek.querySelectorAll(".score-summary__note")) note.style.setProperty("--open-only", "1");
  expect(sheetOffsets(panel).peek).toBe(544);
});

it("leaves out what the toolbar and the sheet cover on phones", () => {
  expect(clearArea(map, "peek")).toEqual({ top: 124, bottom: 236, left: 0, right: 0 });
  expect(clearArea(map, "hidden")).toEqual({ top: 124, bottom: 44, left: 0, right: 0 });
});

it("says there's no room with the sheet open", () => {
  expect(clearArea(map, "open")).toBe(null);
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
