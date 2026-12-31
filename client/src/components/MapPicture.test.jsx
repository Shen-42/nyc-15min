import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MapPicture, { pointAt } from "./MapPicture";

const PHONE = { left: 0, top: 0, width: 390, height: 664 };
const DESKTOP = { left: 400, top: 0, width: 950, height: 940 };

let box; // where the picture is on the page
let onPick;
beforeEach(() => {
  box = PHONE;
  onPick = vi.fn();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => box);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.head.replaceChildren();
});

const show = (loading = false) => render(<MapPicture onPick={onPick} loading={loading} />);
const image = () => screen.getByRole("img", { name: "Map of New York City, centered on Manhattan" });
const press = (x, y, more) => fireEvent.mouseDown(image(), { clientX: x, clientY: y, ...more });
const release = (x, y, more) => fireEvent.mouseUp(window, { clientX: x, clientY: y, ...more });
const expectPoint = (point, [lat, lng]) => {
  expect(point[0]).toBeCloseTo(lat, 5);
  expect(point[1]).toBeCloseTo(lng, 5);
};

it.each([
  [0, 0, [40.7831, -73.9712]],
  [100, -100, [40.7961, -73.95403]],
  [-200, 150, [40.7636, -74.00553]],
])("knows the place %i px right of and %i px below the middle", (x, y, point) => {
  expectPoint(pointAt(x, y), point);
});

it.each([
  ["a phone", PHONE, [175, 412], [40.7727, -73.97463]],
  ["a desktop", DESKTOP, [975, 370], [40.7961, -73.95403]],
])("picks the spot that's tapped on %s, once", (_, size, [x, y], point) => {
  box = size;
  show();
  press(x, y);
  expect(onPick).not.toHaveBeenCalled();
  release(x, y);
  release(x, y);
  expect(onPick).toHaveBeenCalledTimes(1);
  expectPoint(onPick.mock.calls[0][0], point);
});

it("picks nothing after a drag, or with another button or Ctrl", () => {
  show();
  press(175, 412);
  release(178, 412);
  press(175, 412, { button: 2 });
  release(175, 412, { button: 2 });
  press(175, 412, { ctrlKey: true });
  release(175, 412, { ctrlKey: true });
  expect(onPick).not.toHaveBeenCalled();
});

it("still picks the spot when the picture goes during the tap", () => {
  const { unmount } = show();
  press(175, 412);
  unmount();
  release(176, 412);
  expect(onPick).toHaveBeenCalledTimes(1);
});

it("credits OpenMapTiles and OpenStreetMap", () => {
  show();
  const tiles = screen.getByRole("link", { name: "OpenMapTiles" });
  const data = screen.getByRole("link", { name: "OpenStreetMap contributors" });
  expect(tiles.getAttribute("href")).toBe("https://openmaptiles.org/");
  expect(data.getAttribute("href")).toBe("https://www.openstreetmap.org/copyright");
  expect(data.parentElement.textContent).toBe("© OpenMapTiles © OpenStreetMap contributors");
});

it("offers AVIF first, and WebP to browsers without it", () => {
  show();
  const sources = [...image().parentElement.querySelectorAll("source")].map((s) => [
    Boolean(s.media),
    s.type,
    s.srcset,
  ]);
  expect(sources).toEqual([
    [true, "image/avif", expect.stringMatching(/map-phone\.avif 2x$/)],
    [true, "", expect.stringMatching(/map-phone\.webp 2x$/)],
    [false, "image/avif", expect.stringMatching(/map-desktop\.avif 1x, .*map-desktop-2x\.avif 2x$/)],
  ]);
  expect(image().getAttribute("src")).toMatch(/map-desktop\.webp$/);
});

it("fetches the map's scripts once the picture has loaded, and ignores a failure", async () => {
  const arrayBuffer = vi.fn(async () => new ArrayBuffer(0));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (address) => {
      if (address === "/worker.mjs") throw new TypeError("offline");
      return { arrayBuffer };
    }),
  );
  show();
  fireEvent.load(image());
  expect(fetch).not.toHaveBeenCalled(); // the page names none, as in development

  for (const content of ["/map.js", "/worker.mjs"]) {
    document.head.append(Object.assign(document.createElement("meta"), { name: "map-script", content }));
  }
  fireEvent.load(image());
  expect(fetch.mock.calls).toEqual([
    ["/map.js", { priority: "low" }],
    ["/worker.mjs", { priority: "low" }],
  ]);
  await new Promise((done) => setTimeout(done)); // an unhandled failure would fail the run
  expect(arrayBuffer).toHaveBeenCalledTimes(1);
});

it("says that the map is loading only while it is", () => {
  const { rerender } = show();
  expect(screen.queryByText("Loading the map…")).toBeNull();
  rerender(<MapPicture onPick={onPick} loading />);
  expect(screen.getByText("Loading the map…")).toBeTruthy();
});
