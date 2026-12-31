import { readFileSync } from "node:fs";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CityMap from "./CityMap";
import ErrorBoundary from "./ErrorBoundary";

// MapLibre needs a graphics card, so a map that only passes events on stands in for it.
const fake = vi.hoisted(() => ({ map: null }));
vi.mock("maplibre-gl", async () => {
  const { EventEmitter } = await import("node:events");
  const nothing = () =>
    new Proxy(() => {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : nothing()), apply: nothing });
  class FakeMap extends EventEmitter {
    constructor() {
      super();
      fake.map = this;
      return new Proxy(this, { get: (map, key) => (key in map ? map[key] : nothing()) });
    }
  }
  class Part {}
  return {
    Map: FakeMap,
    AttributionControl: Part,
    NavigationControl: Part,
    Popup: Part,
    Marker: Part,
    LngLatBounds: Part,
    setWorkerUrl() {},
  };
});

// jsdom has no layout to measure.
vi.mock("./clearArea", () => ({ clearArea: () => null, clearMiddle: () => [0, 0] }));

// What MapLibre says, from its own file, so that an update that rewords it fails here.
const [WORKER_FAILED] = readFileSync("node_modules/maplibre-gl/dist/maplibre-gl.mjs", "utf8").match(
  /Worker failed to load[^`"']*/,
);

const send = (type, event) => act(async () => fake.map.emit(type, event));
const fails = (text) => send("error", { error: new Error(text) });

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  render(
    <ErrorBoundary name="map">
      <CityMap places={[]} onMapClick={() => {}} />
    </ErrorBoundary>,
  );
  await send("style.load");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("says the map couldn't load when its worker fails after the style is here", async () => {
  await fails(WORKER_FAILED);
  expect(screen.getByRole("alert").textContent).toContain("The map couldn't load");
});

it("keeps the map when a tile fails, or its worker once it has worked", async () => {
  await fails("AJAXError: 503");
  expect(screen.queryByRole("alert")).toBeNull();
  await send("load");
  await fails(WORKER_FAILED);
  expect(screen.queryByRole("alert")).toBeNull();
});
