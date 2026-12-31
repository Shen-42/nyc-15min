import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import land from "./data/boroughs.json";

// The map's code arrives, or fails to, when a test says so. Mocked afresh for
// each test (below), because App.jsx keeps the download once it has started.
const map = { arrive: null, fail: null, props: null };
vi.mock("./account/useAccount", () => ({
  useAccount: () => ({ enabled: false, session: null, notice: null, authFetch() {}, setNotice() {}, endRecovery() {} }),
}));

const json = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body });
const score = { score: 72, rank: null, proximity_minutes: 5, categories: [] };
const ADDRESS = {
  features: [
    {
      geometry: { type: "Point", coordinates: [-73.9442, 40.6782] },
      properties: { label: "1 Main Street, Brooklyn, NY, USA", name: "1 Main Street" },
    },
  ],
};
let landWorks;

beforeEach(() => {
  vi.resetModules();
  const download = new Promise((resolve, reject) => {
    map.fail = () => reject(new Error("offline"));
    map.arrive = () => resolve({ default: (props) => ((map.props = props), (<p>The map</p>)) });
  });
  vi.doMock("./components/CityMap", () => download);
  landWorks = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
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
    vi.fn(async (address) => {
      const url = String(address);
      if (url.includes("geosearch")) return json(ADDRESS);
      if (url.includes("/api/places")) return json({ amenities: [], score, mode: "walk", borough: "Brooklyn" });
      if (url.includes("/api/area")) return json({ area: { type: "Polygon", coordinates: [] } });
      if (url.includes("boroughs")) return landWorks ? json(land) : { ok: false, status: 503 };
      return json({ files: { brooklyn: "x.json" } });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

async function open() {
  const { default: App } = await import("./App");
  render(<App />);
}
const scoreShown = () => screen.findByText(/^Score 72 out of 100/);
const mapArrives = async () => {
  map.arrive();
  await screen.findByText("The map");
};
const settle = () => act(() => new Promise((done) => setTimeout(done, 50)));
const showsAt = (center) =>
  act(async () => map.props.onViewChange({ bounds: [center, center], center, zoom: 13, first: false }));

it("finds an address and shows its score while the map is still downloading", async () => {
  await open();
  fireEvent.change(screen.getByRole("combobox", { name: /address/i }), { target: { value: "1 Main Street" } });
  fireEvent.mouseDown(await screen.findByRole("option", { name: /1 Main Street/ }));
  await scoreShown();
  expect(screen.queryByText("The map")).toBeNull();

  await mapArrives();
  expect(map.props.start.point).toEqual([40.6782, -73.9442]); // it opens at the address
});

it("keeps search working when the map can't be downloaded", async () => {
  window.history.replaceState(null, "", "/?lat=40.67820&lng=-73.94420");
  await open();
  map.fail();
  expect((await screen.findByRole("alert")).textContent).toContain("The map couldn't load");
  await scoreShown();
  expect(screen.getByRole("combobox", { name: /address/i })).toBeTruthy();
});

it.each([
  ["a link to a spot", "/?lat=40.67820&lng=-73.94420"],
  ["the home page", "/"],
])("says so when the map's code never arrives on %s", async (_, address) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    window.history.replaceState(null, "", address);
    await open();
    fireEvent.pointerMove(document.body);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getAllByText("Loading the map…")).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText(/The map is taking a long time to load/)).toBeTruthy();
    map.arrive();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("The map")).toBeTruthy(); // late is still fine
  } finally {
    vi.useRealTimers();
  }
});

it("offers the gap finder for a category with nothing in reach, unless there's no map", async () => {
  window.history.replaceState(null, "", "/?lat=40.67820&lng=-73.94420");
  await open();
  await scoreShown();
  fireEvent.click(screen.getByRole("button", { name: /^Pharmacies/ }));
  expect(screen.getByRole("button", { name: "Show other areas with no pharmacy nearby" })).toBeTruthy();
  map.fail();
  await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: "Show other areas with no pharmacy nearby" })).toBeNull();
});

it("offers to try again when the boroughs' outlines can't be downloaded, and keeps the map", async () => {
  landWorks = false;
  window.history.replaceState(null, "", "/?view=heat");
  await open();
  await mapArrives();
  await showsAt([40.6782, -73.9442]);
  expect(screen.getByRole("heading", { name: "Score map" })).toBeTruthy(); // no guess at the borough
  await showsAt([40.68, -73.95]); // moving the map doesn't hide the message
  expect(screen.getByRole("alert").textContent).toContain("couldn't be loaded");
  expect(screen.getByText("The map")).toBeTruthy();

  landWorks = true;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await settle();
  expect(screen.getByRole("heading", { name: "Score map: Brooklyn" })).toBeTruthy();
});

it("tries everything that failed again with one press", async () => {
  const online = fetch.getMockImplementation();
  fetch.mockImplementation(async (url) => {
    if (/boroughs|index\.json/.test(url)) throw new TypeError("Failed to fetch");
    return online(url);
  });
  window.history.replaceState(null, "", "/?view=heat");
  await open();
  await mapArrives();
  await showsAt([40.6782, -73.9442]);
  await settle();
  const asked = (file) => fetch.mock.calls.filter(([url]) => String(url).includes(file)).length;
  const before = asked("index.json");

  fetch.mockImplementation(online);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await settle();
  expect(asked("index.json")).toBe(before + 1);
  expect(screen.queryByText(/Can't reach the server/)).toBeNull();
});

it("names the closest borough when the middle of the map is on water", async () => {
  window.history.replaceState(null, "", "/?view=heat");
  await open();
  await mapArrives();
  await showsAt([40.55, -74.02]); // off Coney Island
  await settle();
  expect(screen.getByRole("heading", { name: "Score map: Brooklyn" })).toBeTruthy();
});

it("hides the map's buttons when there is no map, and keeps the view in the address", async () => {
  window.history.replaceState(null, "", "/?view=heat");
  await open();
  map.fail();
  await screen.findByRole("alert");
  await act(() => new Promise((done) => setTimeout(done, 400)));
  expect(screen.queryByRole("group", { name: "Map view" })).toBeNull();
  expect(screen.queryByRole("heading", { name: /Score map/ })).toBeNull();
  expect(window.location.search).toContain("view=heat");
});

it("stops offering Manhattan on the map once there is no map", async () => {
  window.history.replaceState(null, "", "/?lat=40.70400&lng=-74.05500");
  await open();
  expect(await screen.findByRole("button", { name: "Go to Manhattan" })).toBeTruthy();
  map.fail();
  await screen.findByText("The map couldn't load");
  expect(screen.queryByRole("button", { name: "Go to Manhattan" })).toBeNull();
  expect(screen.getByText(/outside NYC/)).toBeTruthy();
});

const named = (name) => Object.assign(new Error("no map"), { name });

it.each([
  ["its code can't be downloaded", null, "The map couldn't load"],
  ["the base map's style can't be loaded", named("MapDownloadError"), "The map couldn't load"],
  ["the browser has no WebGL 2", named("GPUInitializationError"), "This browser can't draw the map"],
])("puts a message in the picture's place after a first action when %s", async (_, thrown, message) => {
  if (thrown) {
    const Broken = () => {
      throw thrown;
    };
    vi.doMock("./components/CityMap", () => ({ default: Broken }));
  }
  await open();
  const picture = () => screen.queryByRole("img", { name: /^Map of New York City/ });
  await settle();
  expect(picture()).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();

  fireEvent.pointerMove(document.body);
  await settle();
  if (!thrown) map.fail();
  expect((await screen.findByRole("alert")).textContent).toContain(message);
  expect(picture()).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: /address/i }), { target: { value: "1 Main Street" } });
  fireEvent.mouseDown(await screen.findByRole("option", { name: /1 Main Street/ }));
  await scoreShown();
});
