import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_WEIGHTS } from "./data/profiles";

vi.mock("./components/CityMap", () => ({ default: () => null }));
vi.mock("./account/useAccount", () => ({
  useAccount: () => ({
    enabled: false,
    session: null,
    notice: null,
    authFetch: vi.fn(),
    setNotice() {},
    endRecovery() {},
  }),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let points; // the score the server gives
const json = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body });
const score = (time) => ({
  score: points,
  rank: time ? null : { name: "Queens", borough: points, city: points }, // only at any time
  proximity_minutes: 5,
  categories: Object.keys(DEFAULT_WEIGHTS).map((category) => ({ category, score: points, counted: true, nearest: [] })),
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      if (url.includes("/api/places"))
        return json({ amenities: [], score: score(url.includes("&at=")), mode: "walk", borough: "Queens" });
      if (url.includes("/api/area")) return json({ area: { type: "Polygon", coordinates: [] } });
      return new Promise(() => {}); // the grids never arrive
    }),
  );
  window.history.replaceState(null, "", "/?lat=40.72820&lng=-73.79490");
  document.body.innerHTML = '<div id="root"></div>';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
const press = async (name) => {
  fireEvent.click(screen.getByText(name));
  await wait(1000);
};

// As Google Translate does: each piece of text gives way to a <font>, now and as text appears.
function translate() {
  const wrap = (text) => {
    if (!text.data.trim() || text.parentElement?.closest("font")) return;
    const font = document.createElement("font");
    font.textContent = text.data;
    text.replaceWith(font);
  };
  const wrapAll = (node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const texts = node.nodeType === Node.TEXT_NODE ? [node] : [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    texts.forEach(wrap);
  };
  wrapAll(document.body);
  new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach(wrapAll))).observe(document.body, {
    childList: true,
    subtree: true,
  });
}

it("keeps working, with the right numbers, on a page the browser has translated", async () => {
  points = 45;
  await act(() => import("./main.jsx"));
  await wait(1000);
  await act(async () => translate());
  const shown = () => document.querySelector(".score-summary").textContent;
  expect(shown()).toContain("45/100");

  points = 80;
  await press("Now");
  expect(screen.queryByText("The panel stopped working")).toBeNull();
  expect(shown()).toContain("80/100");
  expect(document.querySelector(".category-row__score").textContent).toBe("80 out of 100");

  await press("Any time");
  expect(shown()).toContain("Better than 80% of Queens");
  await press("Score map");
  await press("Your walk");
  expect(screen.queryByText("The panel stopped working")).toBeNull();
  expect(shown()).toContain("80/100");
}, 20_000); // the first import takes a while
