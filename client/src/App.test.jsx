import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { pointAt } from "./components/MapPicture";
import land from "./data/boroughs.json";
import { DEFAULT_WEIGHTS, PRESETS } from "./data/profiles";

// The map needs a graphics card, so a mock stands in for it. It keeps the
// props it was last given, for tests to read and to call.
const map = vi.hoisted(() => ({ props: null }));
vi.mock("./components/CityMap", () => ({
  default: (props) => {
    map.props = props;
    return null;
  },
}));

// Signed out, unless a test sets a session.
const account = vi.hoisted(() => ({ current: null }));
vi.mock("./account/useAccount", () => ({ useAccount: () => account.current }));

const weightsOf = (id) => PRESETS.find((p) => p.id === id).weights;
const RETIREE = "grocery3-subway2-pharmacy3-clinic3-park2-school0";
const STUDENT = "grocery:3,subway:3,pharmacy:1,clinic:1,park:2,school:0";
const SPOT = "lat=40.72820&lng=-73.79490";

const json = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body });
const score = () => ({
  score: 45,
  rank: null,
  proximity_minutes: 5,
  categories: Object.keys(DEFAULT_WEIGHTS).map((category) => ({
    category,
    score: 45,
    counted: true,
    nearest: listNearest(category),
  })),
});

let amenities; // the places in reach
let listNearest; // what the score lists for a category
let requests; // every address asked for, in order
let writes; // everything put in localStorage while the page was open
const placesRequests = () => requests.filter((url) => url.includes("/api/places"));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T17:00:00Z")); // noon on a Wednesday in New York
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  map.props = null;
  requests = [];
  amenities = [];
  listNearest = () => [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      requests.push(String(url));
      if (url.includes("/api/places")) return json({ amenities, score: score(), mode: "walk", borough: "Queens" });
      if (url.includes("/api/area")) return json({ area: { type: "Polygon", coordinates: [] } });
      if (url.includes("boroughs")) return json(land);
      return json({ files: {} });
    }),
  );
  localStorage.clear();
  writes = [];
  account.current = {
    enabled: false,
    session: null,
    notice: null,
    authFetch: vi.fn(),
    setNotice() {},
    endRecovery() {},
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete navigator.clipboard; // jsdom has none
  window.history.replaceState(null, "", "/");
});

const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(address) {
  if (address) window.history.replaceState(null, "", address);
  render(<App />);
  await wait(0);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation((key, value) => writes.push([key, value]));
}

// A first action, which starts the live map on the home page.
const moveMouse = async () => {
  fireEvent.pointerMove(document.body);
  await wait(0);
  expect(map.props).not.toBeNull();
};

const press = async (name) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await wait(1000);
};
const notice = () => screen.queryByText(/^Showing shared settings/)?.textContent;
const own = (weights, mode = "walk") => {
  localStorage.setItem("nyc15min.weights", JSON.stringify(weights));
  localStorage.setItem("nyc15min.mode", mode);
};
const back = async () => {
  await act(async () => {
    const popped = new Promise((done) => window.addEventListener("popstate", done, { once: true }));
    window.history.back();
    await vi.advanceTimersByTimeAsync(20); // jsdom goes back after a timer
    await popped;
  });
  await wait(1000);
};
const moveMap = (center, zoom) =>
  act(async () =>
    map.props.onViewChange({
      bounds: [
        [40.5, -74.2],
        [40.6, -74.1],
      ],
      center,
      zoom,
      first: false,
    }),
  );

const mapClick = async (point) => {
  await act(async () => map.props.onMapClick(point));
  await wait(1000);
};
// Answers some requests differently; undefined leaves a request as it was.
const answer = (other) => {
  const usual = fetch.getMockImplementation();
  fetch.mockImplementation(async (url) => (await other(String(url))) ?? usual(url));
};
const failure = (status, body, headers) => ({
  ok: false,
  status,
  headers: new Headers(headers),
  json: async () => body,
});
const failPlaces = () => answer((url) => (url.includes("/api/places") ? failure(503, {}) : undefined));
const inPark = () => failure(422, { detail: "That's in Central Park." }, { "X-Suggest": "nearest-street" });
const oldScore = () => screen.queryByText(/^Score 45 out of 100/);

describe("a shared link's settings", () => {
  const link = `/?v=2&${SPOT}&view=gaps&gap=pharmacy&map=40.58010_-74.15000_11.25&needs=${RETIREE}&at=tue-21`;

  it("are used in place of the visitor's own, with the sender's view and map position", async () => {
    own(weightsOf("student"));
    await open(link);
    expect(placesRequests()).toHaveLength(1);
    expect(placesRequests()[0]).toContain("weights=grocery:3,subway:2,pharmacy:3,clinic:3,park:2,school:0");
    expect(placesRequests()[0]).toContain("at=2026-12-29T21:00"); // next Tuesday
    expect(map.props).toMatchObject({ view: "gaps", gapCategory: "pharmacy" });
    expect(map.props.start.map).toEqual({ center: [40.5801, -74.15], zoom: 11.25 });
    expect(notice()).toBe("Showing shared settings.");
  });

  it("name the same borough for both when the middle of the map is on water", async () => {
    const water = [40.6643, -74.1539]; // Newark Bay, closest to Staten Island
    await open(`/?${SPOT}&view=gaps`);
    await moveMap([40.7282, -73.7949], 12); // Queens
    await moveMap(water, 10.18);
    const sender = screen.getByRole("heading", { name: /^Gap finder: / }).textContent;
    cleanup();
    await open("/?v=2&view=gaps&map=40.66430_-74.15390_10.18");
    expect(screen.getByRole("heading", { name: /^Gap finder: / }).textContent).toBe(sender);
  });

  it("are never saved to the browser, even when changed", async () => {
    own(weightsOf("student"));
    await open(link);
    await press("Parent");
    await press("Wheelchair");
    await press("Any time");
    expect(placesRequests().at(-1)).toContain("mode=wheelchair&weights=grocery:3,subway:2,pharmacy:2");
    expect(notice()).toBe("Showing shared settings, with your changes.");
    expect(writes).toEqual([]);
    expect(JSON.parse(localStorage.getItem("nyc15min.weights"))).toEqual(weightsOf("student"));
    expect(localStorage.getItem("nyc15min.mode")).toBe("walk");
  });

  it("are never saved to the account, and don't give way to its profile", async () => {
    const profile = { weights: weightsOf("student"), mode: "walk", version: 4 };
    const authFetch = vi.fn(async (path) => json(path.includes("profile") ? { profile } : { places: [] }));
    account.current = { ...account.current, session: { user: { id: "u1" } }, authFetch };
    await open(link);
    await wait(2000);
    expect(placesRequests()).toHaveLength(1);
    expect(notice()).toBe("Showing shared settings.");
    await press("Parent");
    await press("Wheelchair");
    await wait(2000);
    expect(authFetch.mock.calls.map(([, options]) => options?.method).filter(Boolean)).toEqual([]);

    await press("Use mine");
    await wait(2000);
    expect(placesRequests().at(-1)).toContain(STUDENT); // the profile that arrived meanwhile
    expect(authFetch.mock.calls.map(([, options]) => options?.method).filter(Boolean)).toEqual([]);
  });

  it("give way to the visitor's own with Use mine, in one search", async () => {
    own(weightsOf("student"), "wheelchair");
    await open(link);
    requests = [];
    await press("Use mine");
    expect(placesRequests()).toHaveLength(1);
    expect(placesRequests()[0]).toContain(`mode=wheelchair&weights=${STUDENT}`);
    expect(placesRequests()[0]).not.toContain("&at=");
    expect(notice()).toBeUndefined();
    expect(document.activeElement.tagName).toBe("H1");
    await press("Parent"); // from now on, changes are the visitor's own
    expect(writes).toEqual([["nyc15min.weights", JSON.stringify(weightsOf("parent"))]]);
  });

  it("leave the address at once but survive a reload, also after a new spot", async () => {
    await open(`${link}&mode=wheelchair`);
    expect(window.location.search).toBe(`?${SPOT}&view=gaps&gap=pharmacy&map=40.58010_-74.15000_11.25`);
    await act(async () => map.props.onMapClick([40.7, -73.9]));
    await wait(1000);
    expect(window.location.search).toMatch(/^\?lat=40\.70000&lng=-73\.90000/);
    expect(window.location.search).not.toMatch(/needs|mode|wheelchair|[?&]at=|[?&]v=/);

    cleanup();
    requests = [];
    await open(); // a reload: same address, same history entry
    expect(notice()).toBe("Showing shared settings.");
    expect(placesRequests()[0]).toContain(
      "lat=40.7&lng=-73.9&minutes=15&mode=wheelchair&weights=grocery:3,subway:2,pharmacy:3",
    );
  });

  it("stay gone after Use mine, also when going back to an older entry", async () => {
    await open(link);
    await act(async () => map.props.onMapClick([40.7, -73.9]));
    await wait(1000);
    await press("Use mine");
    expect(window.history.state).toBe(null);
    await back();
    expect(window.location.search).toContain(SPOT);
    expect(window.history.state).toBe(null);
    expect(notice()).toBeUndefined();
  });

  it("say when part of the link couldn't be read", async () => {
    await open(`/?v=2&${SPOT}&needs=${RETIREE}&mode=wheelch`);
    expect(notice()).toBe("Showing shared settings. Part of this link couldn't be read, so the score may differ.");
  });
});

describe("Focus", () => {
  it("moves to the title when a message's button goes", async () => {
    await open("/");
    await moveMouse();
    let refuse = true;
    answer((url) => {
      if (url.includes("/api/nearest-street")) {
        refuse = false;
        return json({ lat: 40.7, lng: -73.9 });
      }
      return refuse && url.includes("/api/places") ? inPark() : undefined;
    });
    await mapClick([40.772, -73.975]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Use the nearest street" }));
    await press("Use the nearest street");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });

  it("returns to Try again when trying again fails the same way", async () => {
    await open("/?" + SPOT);
    await wait(1000);
    failPlaces();
    await press("Student");
    await press("Try again");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Try again" }));
  });

  describe("while an address is typed", () => {
    const tryAgain = () => screen.queryByRole("button", { name: "Try again" });
    const box = () => screen.getByRole("combobox", { name: /^Search/ });
    const pick = async () => {
      fireEvent.mouseDown(screen.getByRole("option", { name: /120 Broadway/ }));
      await wait(0);
    };
    // The first request for path fails when the function it returns is called.
    const failLater = (path) => {
      let fail;
      answer((url) => (url.includes(path) ? new Promise((_, reject) => (fail = reject)) : undefined));
      return async () => {
        fail(new TypeError("Failed to fetch"));
        await wait(0);
        expect(tryAgain()).not.toBeNull();
      };
    };
    beforeEach(() =>
      localStorage.setItem(
        "nyc15min.recentSpots",
        JSON.stringify([{ lat: 40.7081, lng: -74.0109, label: "120 Broadway" }]),
      ),
    );

    it("stays in the box when the server can't be reached", async () => {
      const fail = failLater("/api/health");
      await open("/");
      await act(async () => box().focus());
      fireEvent.change(box(), { target: { value: "35" } });
      await fail();
      expect(document.activeElement).toBe(box());
    });

    it("stays in the box when the search before it fails", async () => {
      const fail = failLater("/api/places");
      await open("/");
      await act(async () => box().focus());
      await pick();
      fireEvent.change(box(), { target: { value: "35" } });
      await fail();
      expect(document.activeElement).toBe(box());
    });

    it("still moves to Try again when the picked address fails", async () => {
      const fail = failLater("/api/places");
      await open("/");
      await act(async () => box().focus());
      await pick();
      await fail();
      expect(document.activeElement).toBe(tryAgain());
    });
  });
});

describe("Landmarks", () => {
  it("have the map and its buttons in the page's one main part", async () => {
    await open();
    expect(screen.getByRole("main").contains(screen.getByRole("button", { name: "Score map" }))).toBe(true);
  });
});

describe("Share after midnight", () => {
  it("names the day the score on screen is for", async () => {
    const copied = [];
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (t) => copied.push(t) },
      configurable: true,
    });
    vi.setSystemTime(new Date("2026-12-24T04:58:00Z")); // 11:58 pm on Wednesday in New York
    await open("/?" + SPOT);
    await press("Now");
    vi.setSystemTime(new Date("2026-12-24T05:03:00Z")); // Thursday
    await press("Share");
    expect(copied[0]).toContain("at=wed-23");
  });
});

describe("Use my location", () => {
  // Asks for a location that hasn't arrived yet.
  const ask = async () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition }, configurable: true });
    await open("/");
    await moveMouse();
    await press(/Use my location/);
    const [found, failed] = getCurrentPosition.mock.calls[0];
    return { found, failed };
  };
  afterEach(() => delete navigator.geolocation);

  it("doesn't leave a spot picked while it was looking", async () => {
    const { found } = await ask();
    await mapClick([40.7282, -73.7949]);
    await act(async () => found({ coords: { latitude: 40.7484, longitude: -73.9857 } }));
    await wait(1000);
    expect(map.props.selectedPoint).toEqual([40.7282, -73.7949]);
  });

  it("doesn't report a failure over a newer spot's score", async () => {
    const { failed } = await ask();
    await mapClick([40.7282, -73.7949]);
    await act(async () => failed({ code: 3, PERMISSION_DENIED: 1 }));
    expect(screen.queryByText(/Couldn't find your location/)).toBeNull();
  });
});

describe("Use the nearest street", () => {
  // Opens with a click in a park whose nearest street isn't known yet.
  const ask = async () => {
    let settle;
    await open("/");
    await moveMouse();
    answer((url) => (url.includes("/api/nearest-street") ? new Promise((done) => (settle = done)) : undefined));
    answer((url) => (url.includes("/api/places?lat=40.772&") ? inPark() : undefined));
    await mapClick([40.772, -73.975]);
    await press("Use the nearest street");
    return settle;
  };

  it("doesn't leave a spot picked while it was looking", async () => {
    const settle = await ask();
    await mapClick([40.7282, -73.7949]);
    settle(json({ lat: 40.7, lng: -73.9 }));
    await wait(1000);
    expect(map.props.selectedPoint).toEqual([40.7282, -73.7949]);
    expect(oldScore()).toBeTruthy();
  });

  it("doesn't report a failure over a newer spot's score", async () => {
    const settle = await ask();
    await mapClick([40.7282, -73.7949]);
    settle(failure(404, { detail: "No street nearby." }));
    await wait(1000);
    expect(screen.queryByText("No street nearby.")).toBeNull();
  });
});

describe("wheelchair mode", () => {
  const WARNING = "This score is for walking, not wheelchair access.";

  it("isn't used for a link without it, and the notice says so whatever else changes", async () => {
    own(DEFAULT_WEIGHTS, "wheelchair");
    await open(`/?v=2&${SPOT}&needs=${RETIREE}`);
    expect(placesRequests()[0]).not.toContain("wheelchair");
    expect(notice()).toBe(`Showing shared settings. ${WARNING}`);
    await press("Parent");
    expect(notice()).toBe(`Showing shared settings, with your changes. ${WARNING}`);
    await press("Wheelchair");
    expect(notice()).toBe("Showing shared settings, with your changes.");
  });

  it("is noticed when it arrives with the account's profile", async () => {
    const profile = { weights: DEFAULT_WEIGHTS, mode: "wheelchair", version: 1 };
    const authFetch = async (path) => json(path.includes("profile") ? { profile } : { places: [] });
    account.current = { ...account.current, session: { user: { id: "u1" } }, authFetch };
    await open(`/?v=2&${SPOT}&needs=${RETIREE}`);
    await wait(1000);
    expect(notice()).toContain(WARNING);
  });

  it("stays out of the address bar", async () => {
    await open(`/?${SPOT}`);
    await press("Wheelchair");
    await act(async () => map.props.onMapClick([40.7, -73.9]));
    await moveMap([40.7, -73.9], 14);
    await wait(1000);
    expect(window.location.href).not.toMatch(/wheelchair|mode/);
    expect(window.history.state).toBe(null);
  });

  it("is in a link only if its box is ticked", async () => {
    const copied = [];
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (t) => copied.push(t) },
      configurable: true,
    });
    own(weightsOf("retiree"), "wheelchair");
    await open(`/?${SPOT}`);
    await press("Share");
    await press("Copy link");
    await wait(3000);
    await press("Share");
    fireEvent.click(screen.getByRole("checkbox", { name: "Include wheelchair mode" }));
    await press("Copy link");
    expect(copied[0]).toContain(`?v=2&${SPOT}`);
    expect(copied[0]).toContain(`needs=${RETIREE}`);
    expect(copied[0]).not.toMatch(/wheelchair|mode/);
    expect(copied[1]).toBe(`${copied[0]}&mode=wheelchair`);
  });
});

describe("What is on screen", () => {
  const ADDRESS = {
    features: [
      {
        geometry: { type: "Point", coordinates: [-73.9442, 40.6782] },
        properties: { label: "1 Main Street, Brooklyn, NY, USA" },
      },
    ],
  };
  const box = () => screen.getByRole("combobox", { name: /address/i });
  const pickAddress = async () => {
    answer((url) => (url.includes("geosearch") ? json(ADDRESS) : undefined));
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "1 Main Street" } });
    await wait(1000);
    fireEvent.mouseDown(screen.getByRole("option", { name: /1 Main Street/ }));
    await wait(1000);
  };

  it("drops the old score when a search gets no answer", async () => {
    await open("/?" + SPOT);
    await wait(1000);
    expect(oldScore()).toBeTruthy();

    answer((url) => {
      if (url.includes("/api/places")) throw new TypeError("offline");
    });
    await mapClick([40.7, -73.9]);
    expect(oldScore()).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("searches in full when a setting changes after a failed search", async () => {
    const usual = fetch.getMockImplementation();
    failPlaces();
    await open("/?" + SPOT);
    await wait(1000);
    expect(oldScore()).toBeNull();

    fetch.mockImplementation(usual);
    await press("Student");
    expect(oldScore()).toBeTruthy();
  });

  it("keeps a refusal and its button when a setting changes", async () => {
    answer((url) => (url.includes("/api/places") ? inPark() : undefined));
    await open("/?" + SPOT);
    await wait(1000);
    await press("Student");
    expect(screen.getByRole("button", { name: "Use the nearest street" })).toBeTruthy();
  });

  it("shows a refusal after a failed search, a change of needs and Try again", async () => {
    failPlaces();
    await open("/?" + SPOT);
    await wait(1000);
    await press("Student");
    await wait(1000);

    answer((url) => (url.includes("/api/places") ? inPark() : undefined));
    await press("Try again");
    await wait(1000);
    expect(screen.getByRole("button", { name: "Use the nearest street" })).toBeTruthy();
  });

  it("uses a setting changed while a search is running", async () => {
    await open("/?" + SPOT);
    await wait(1000);
    let first = true;
    answer((url) => {
      if (!first || !url.includes("/api/places")) return undefined;
      first = false;
      return new Promise(() => {}); // the second search never gets its answer
    });
    listNearest = () => [{ name: "A place near the new spot", minutes: 2 }];
    await mapClick([40.7, -73.9]);
    await press("Student");
    await wait(1000);
    expect(screen.getByText(/^Using: Student/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Groceries A place near the new spot/ })).toBeTruthy();
  });

  it("names the settings the score was made with", async () => {
    await open("/?" + SPOT);
    await wait(1000);
    failPlaces();
    await press("Student");
    expect(oldScore()).toBeTruthy();
    expect(screen.queryByText(/^Using: Student/)).toBeNull();
  });

  it("names new settings once they have a score", async () => {
    await open("/?v=2&" + SPOT + "&at=tue-21");
    await wait(1000);
    expect(screen.getByText("Using: Open at 9 pm on Tuesday")).toBeTruthy();
    await press("Student");
    expect(screen.getByText("Using: Student needs · Open at 9 pm on Tuesday")).toBeTruthy();
  });

  it("tries a failed change of needs again once the search it interrupted has a score", async () => {
    await open("/");
    await moveMouse();
    await wait(1000);
    let finish;
    let calls = 0;
    answer((url) => {
      if (!url.includes("/api/places")) return undefined;
      calls += 1;
      if (calls === 1) return new Promise((done) => (finish = done));
      return calls === 2 ? failure(503, {}) : undefined;
    });
    await mapClick([40.7, -73.9]);
    await press("Student");
    await act(async () => finish(json({ amenities, score: score(), mode: "walk", borough: "Queens" })));
    await wait(1000);
    expect(calls).toBe(3);
    expect(screen.getByText("Using: Student needs")).toBeTruthy();
  });

  it("empties the address box when another spot is chosen", async () => {
    await open("/");
    await pickAddress();
    expect(box().value).toContain("1 Main Street");
    await mapClick([40.7, -73.9]);
    expect(box().value).toBe("");
  });

  it("keeps text that was typed, not picked", async () => {
    await open("/");
    await pickAddress();
    fireEvent.change(box(), { target: { value: "2 Main" } });
    await mapClick([40.7, -73.9]);
    expect(box().value).toBe("2 Main");
  });
});

describe("an old link, with only a spot", () => {
  it("opens with the visitor's own needs and wheelchair mode, and no notice", async () => {
    own(weightsOf("student"), "wheelchair");
    await open(`/?${SPOT}`);
    expect(placesRequests()).toHaveLength(1);
    expect(placesRequests()[0]).toContain(`lat=40.7282&lng=-73.7949&minutes=15&mode=wheelchair&weights=${STUDENT}`);
    expect(placesRequests()[0]).not.toContain("&at=");
    expect(map.props).toMatchObject({ view: "walk", start: { point: [40.7282, -73.7949], map: null } });
    expect(notice()).toBeUndefined();
    await press("Parent");
    expect(writes).toContainEqual(["nyc15min.weights", JSON.stringify(weightsOf("parent"))]);
  });
});

describe("Compare boroughs", () => {
  const boroughs = {
    manhattan: { blocks: 4667, grocery: 16, pharmacy: 21, park: 1 },
    brooklyn: { blocks: 14949, grocery: 1084, pharmacy: 2546, park: 196 },
    queens: { blocks: 21462, grocery: 3107, pharmacy: 5627, park: 632 },
    bronx: { blocks: 8071, grocery: 1864, pharmacy: 2493, park: 0 },
    "staten-island": { blocks: 9847, grocery: 4254, pharmacy: 3800, park: 818 },
  };
  const borough = {
    meta: {
      origin: [40.5, -74.2],
      step: [0.0009, 0.0012],
      categories: ["grocery", "pharmacy", "park"],
      outside_park_count: 9847,
    },
    cells: [],
    gaps: {
      grocery: { cells: 4254, best: null },
      pharmacy: { cells: 3800, best: null },
      park: { cells: 818, best: null },
    },
    parks: [],
    water: [],
  };
  const grids = (gaps) =>
    answer((url) => {
      if (url.includes("index.json")) return json({ files: { "staten-island": "files/si.json" }, gaps });
      if (url.includes("si.json")) return json(borough);
    });
  const overStatenIsland = async (address) => {
    await open(address);
    await moveMap([40.58, -74.15], 11);
    await wait(1000);
  };
  const rows = () =>
    [...screen.getByRole("table").querySelectorAll("tbody tr")].map((tr) =>
      [...tr.children].map((td) => td.textContent),
    );

  // jsdom doesn't open dialogs.
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });
  afterEach(() => {
    delete HTMLDialogElement.prototype.showModal;
    delete HTMLDialogElement.prototype.close;
  });

  it("shows every borough's share and the city's, for the category picked there", async () => {
    grids({ built: "2026-12-02", boroughs });
    await overStatenIsland("/?view=gaps&gap=pharmacy");
    await press("Compare boroughs");
    expect(screen.getByRole("table", { name: "Blocks with no pharmacy within a 15-minute walk" })).toBeTruthy();
    expect(rows()).toEqual([
      ["Manhattan", "0.4%", "21 of 4,667"],
      ["Brooklyn", "17.0%", "2,546 of 14,949"],
      ["Queens", "26.2%", "5,627 of 21,462"],
      ["Bronx", "30.9%", "2,493 of 8,071"],
      ["Staten Island", "38.6%", "3,800 of 9,847"],
      ["New York City", "24.6%", "14,487 of 58,996"],
    ]);
    expect(screen.getByText(/Counted December 2, 2026\.$/)).toBeTruthy();

    const menu = screen.getByRole("dialog").querySelector("select");
    fireEvent.change(menu, { target: { value: "park" } });
    await wait(0);
    expect(rows()[0]).toEqual(["Manhattan", "Under 0.1%", "1 of 4,667"]);
    expect(rows()[3]).toEqual(["Bronx", "0%", "0 of 8,071"]);
    expect(map.props.gapCategory).toBe("park");

    await press("Close");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("closes when Back leaves the gap finder", async () => {
    grids({ built: "2026-12-02", boroughs });
    await open(`/?${SPOT}`);
    await mapClick([40.58, -74.15]);
    await press("Gap finder");
    await moveMap([40.58, -74.15], 11);
    await wait(1000);
    await press("Compare boroughs");
    expect(screen.getByRole("table")).toBeTruthy();
    await back();
    expect(map.props.view).toBe("walk");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("is only on the gap finder, and only when the counts are there", async () => {
    grids({ built: "2026-12-02", boroughs });
    await overStatenIsland("/?view=heat");
    expect(screen.getByRole("heading", { name: /^Score map/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Compare boroughs" })).toBeNull();
    cleanup();
    grids(undefined);
    await overStatenIsland("/?view=gaps&gap=pharmacy");
    expect(screen.getByText(/3,800 of 9,847/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Compare boroughs" })).toBeNull();
  });
});

describe("The first screen", () => {
  it("explains the score, in your walk only", async () => {
    await open("/");
    expect(screen.getByText(/score out of 100/)).toBeTruthy();
    cleanup();
    await open("/?view=heat");
    expect(screen.queryByText(/score out of 100/)).toBeNull();
  });
});

describe("Compare with a recent spot", () => {
  const LINK = "Compare with a recent spot";
  const table = () =>
    [...screen.getByRole("table").querySelectorAll("tbody tr")].map((tr) =>
      [...tr.children].map((td) => td.textContent),
    );
  const other = () => table()[0][2];
  const compare = () => placesRequests().slice(2); // after the two searches
  const twoSpots = async () => {
    await open();
    await moveMouse();
    await mapClick([40.75, -73.98]);
    await mapClick([40.76, -73.97]);
  };

  // jsdom doesn't open dialogs.
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });
  afterEach(() => {
    delete HTMLDialogElement.prototype.showModal;
    delete HTMLDialogElement.prototype.close;
  });

  it("needs a second spot, and asks for the first one as the score on screen was asked for", async () => {
    own(weightsOf("student"));
    await open();
    await moveMouse();
    await mapClick([40.75, -73.98]);
    expect(screen.queryByRole("button", { name: LINK })).toBeNull();
    await mapClick([40.76, -73.97]);
    await press("Now");
    const before = { address: window.location.href, stored: writes.length, props: map.props.places };
    const last = placesRequests().at(-1);
    const count = placesRequests().length;
    vi.setSystemTime(new Date("2026-12-24T17:00:00Z")); // the next day
    listNearest = (category) => (category === "park" ? [] : [{ name: "A place", minutes: 6.4, status: null }]);
    await press("Score map"); // draws the panel again
    await press("Your walk");
    before.address = window.location.href;
    await press(LINK);

    expect(placesRequests()).toHaveLength(count + 1);
    const [was, now] = [last, placesRequests().at(-1)].map((url) => new URLSearchParams(url.split("?")[1]));
    expect(now.get("lat")).toBe("40.75");
    expect(now.get("lng")).toBe("-73.98");
    for (const key of ["minutes", "weights", "at"]) expect(now.get(key)).toBe(was.get(key));
    expect(table().slice(0, 2)).toEqual([
      ["Score", "45", "45"],
      ["Groceries", "None · 45", "6\u00a0min · 45"],
    ]);
    expect(screen.getByText("Other spot: 45 out of 100.")).toBeTruthy();
    expect(screen.getAllByText(/^Using: Student needs · Open at 12 pm on Wednesday$/)).toHaveLength(2);
    expect({ address: window.location.href, stored: writes.length, props: map.props.places }).toEqual(before);
  });

  it("numbers names that repeat, and says Off for a category that isn't needed", async () => {
    const usual = score;
    answer((url) => {
      if (!url.includes("/api/places")) return undefined;
      const off = usual();
      off.categories.at(-1).counted = false;
      return json({ amenities: [], score: off, mode: "walk", borough: "Queens" });
    });
    await twoSpots();
    await press(LINK);
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector("p").textContent).toBe("This spot: A spot in Queens");
    expect(dialog.querySelector("select").textContent).toBe("A spot in Queens (2)");
    expect(table().at(-1)).toEqual(["Schools", "None · Off", "None · Off"]);
  });

  it("offers to try again when that could help", async () => {
    await twoSpots();
    const usual = fetch.getMockImplementation();
    failPlaces();
    await press(LINK);
    expect(other()).toBe("…");
    fetch.mockImplementation(usual);
    await press("Try again");
    expect(other()).toBe("45");
    expect(document.activeElement).toBe(screen.getByRole("dialog").querySelector("select"));
    await press("Close");

    answer((url) => (url.includes("/api/places") ? failure(429, { detail: "Too many searches." }) : undefined));
    await press(LINK);
    expect(screen.getByText("Too many searches.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(oldScore()).toBeTruthy();
  });

  it("ignores a late answer for a spot no longer picked, and closes with Back", async () => {
    await twoSpots();
    await mapClick([40.77, -73.96]);
    let late;
    answer((url) => {
      if (!url.includes("lat=40.76&")) return undefined;
      return new Promise((done) => (late = () => done(json({ score: { ...score(), score: 99 } }))));
    });
    await press(LINK);
    fireEvent.change(screen.getByRole("dialog").querySelector("select"), { target: { value: "1" } });
    await wait(0);
    expect(other()).toBe("45");
    late();
    await wait(0);
    expect(other()).toBe("45");
    expect(compare().at(-1)).toContain("lat=40.75&");
    await back();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("the page's address", () => {
  it("follows the view and the map, once they've settled", async () => {
    await open("/?code=abc");
    await press("Gap finder");
    await moveMap([40.85, -73.88], 13);
    expect(window.location.search).not.toContain("map=");
    await wait(300);
    expect(window.location.search).toBe("?view=gaps&gap=grocery&map=40.85000_-73.88000_13.00&code=abc");
  });

  it("keeps the message for a click outside the city, also right after a setting changed", async () => {
    await open("/?" + SPOT);
    await wait(1000);
    fireEvent.click(screen.getByRole("button", { name: "Student" }));
    await mapClick([40.704, -74.055]);
    expect(screen.getByRole("button", { name: "Go to Manhattan" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("finishes the entry being left when a spot is picked", async () => {
    await open("/");
    await moveMouse();
    await moveMap([40.85, -73.88], 13);
    await act(async () => map.props.onMapClick([40.7, -73.9]));
    await wait(1000);
    await back();
    expect(window.location.search).toBe("?map=40.85000_-73.88000_13.00");
    expect(map.props.restore).toMatchObject({ map: { center: [40.85, -73.88], zoom: 13 }, point: null });
    expect(map.props.selectedPoint).toBe(null);
  });

  it("doesn't put a late move on the entry gone back to", async () => {
    await open(`/?${SPOT}&view=gaps&gap=park&map=40.85000_-73.88000_13.00`);
    await act(async () => map.props.onMapClick([40.7, -73.9]));
    await wait(1000);
    await moveMap([40.6, -74.0], 15);
    await back();
    expect(window.location.search).toBe(`?${SPOT}&view=gaps&gap=park&map=40.85000_-73.88000_13.00`);
    expect(map.props).toMatchObject({ view: "gaps", gapCategory: "park", selectedPoint: [40.7282, -73.7949] });
  });

  it("goes back to the spot that was left by a click outside the city", async () => {
    await open("/?" + SPOT);
    await wait(1000);
    await mapClick([40.704, -74.055]);
    expect(window.location.search).toBe("");
    await back();
    expect(window.location.search).toBe("?" + SPOT);
    expect(map.props.selectedPoint).toEqual([40.7282, -73.7949]);
    expect(oldScore()).toBeTruthy();
  });

  it("takes an email link's sign-in along to a spot picked before it's read, and leaves no copy", async () => {
    await open("/#access_token=xyz&type=recovery");
    await moveMouse();
    await act(async () => map.props.onMapClick([40.7, -73.9]));
    await wait(1000);
    expect(window.location.search).toContain("lat=40.70000");
    expect(window.location.hash).toBe("#access_token=xyz&type=recovery");
    await back();
    expect(window.location.hash).toBe("");
  });

  it("takes a refused spot's note off the map when going back", async () => {
    await open("/");
    await moveMouse();
    answer((url) => (url.includes("/api/places") ? inPark() : undefined));
    await mapClick([40.772, -73.975]);
    expect(map.props.note).toMatchObject({ text: "That's in Central Park." });
    await back();
    expect(map.props.note).toBeNull();
  });
});

describe("A category row", () => {
  it("keeps the minutes apart from the name, so a long name can't cut them off", async () => {
    listNearest = () => [{ name: "A long name for a shop", minutes: 2 }];
    await open("/?" + SPOT);
    await wait(1000);
    const row = screen.getByRole("button", { name: /^Groceries A long name for a shop · 2 min/ });
    expect(row.querySelector(".category-row__time").textContent).toBe("· 2 min");
  });
});

describe("a category with nothing in reach", () => {
  const BUTTON = "Show other areas with no pharmacy nearby";
  const row = () => press(/^Pharmacies/);
  const button = () => screen.queryByRole("button", { name: BUTTON });

  it("leads to the gap finder for it, around the spot", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} })); // a phone
    await open(`/?${SPOT}`);
    await wait(500); // taps right after a swipe, or the start, are ignored
    await press("Open settings and categories");
    expect(map.props.sheet).toBe("open");
    await row();
    expect(
      screen.getByText("We found no pharmacy within a 15-minute walk, but OpenStreetMap misses some."),
    ).toBeTruthy();
    await press(BUTTON);
    expect(map.props).toMatchObject({ view: "gaps", gapCategory: "pharmacy", sheet: "peek" });
    expect(map.props.restore.map.center).toEqual([40.7282, -73.7949]);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /^Gap finder/ }));
  });

  it("has no button with places in reach, or while a new score loads", async () => {
    await open(`/?${SPOT}`);
    await row();
    expect(button()).toBeTruthy();
    answer((url) => (url.includes("/api/places") ? new Promise(() => {}) : undefined));
    await press("Parent");
    expect(screen.getByRole("button", { name: /^Pharmacies/ }).getAttribute("aria-pressed")).toBe("true");
    expect(button()).toBeNull();
    cleanup();
    listNearest = () => [{ name: "A place", minutes: 5, status: null }];
    fetch.mockImplementation(async (url) =>
      json(
        url.includes("/api/places") ? { amenities, score: score(), mode: "walk", borough: "Queens" } : { files: {} },
      ),
    );
    await open(`/?${SPOT}`);
    await row();
    expect(button()).toBeNull();
  });

  it("has no button by wheelchair or at a chosen time, which the gap finder can't show", async () => {
    await open(`/?${SPOT}`);
    await row();
    await press("Now");
    expect(button()).toBeNull();
    await press("Any time");
    expect(button()).toBeTruthy();
    answer((url) =>
      url.includes("/api/places") ? json({ amenities, score: score(), mode: "wheelchair" }) : undefined,
    );
    await press("Wheelchair");
    expect(button()).toBeNull();
  });
});

describe("picking a category or place in the panel", () => {
  const place = (id, category, name, minutes) => ({ id, category, name, minutes, lat: 40.73, lng: -73.79 });
  const row = () => screen.queryByRole("group", { name: /^On the map: / });
  const panel = () => screen.getByRole("complementary").className;
  const openSheet = () => press("Open settings and categories");
  const onPhone = () =>
    vi.stubGlobal("matchMedia", (query) => ({
      matches: query.includes("max-width: 767px"),
      addEventListener() {},
      removeEventListener() {},
    }));

  beforeEach(() => {
    amenities = [
      place(1, "grocery", "Eataly", 4),
      place(2, "grocery", "Met Fresh", 7),
      place(1, "pharmacy", "Eataly", 4), // one place, two categories
    ];
    listNearest = (category) => amenities.filter((p) => p.category === category);
  });

  it("moves the sheet to peek on a phone, says what's picked, and moves focus there", async () => {
    onPhone();
    await open(`/?${SPOT}`);
    await wait(500); // the handle ignores taps right after a swipe
    await openSheet();
    expect(panel()).toContain("panel--open");
    await press(/Groceries/);
    expect(panel()).toContain("panel--peek");
    expect(row().getAttribute("aria-label")).toBe("On the map: Groceries, nearest 4 min");
    expect(document.activeElement).toBe(row());
    expect(map.props.selection).toEqual({ category: "grocery", place: null });

    await openSheet();
    await press("Met Fresh, 7 min");
    expect(panel()).toContain("panel--peek");
    expect(row().getAttribute("aria-label")).toBe("On the map: Met Fresh, 7 min");
    expect(document.activeElement).toBe(row());
    expect(map.props.selection).toEqual({ category: "grocery", place: "grocery:2" });

    await press("Clear Met Fresh");
    expect(row()).toBeNull();
    expect(map.props.selection).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open settings and categories" }));
  });

  it("leaves the sheet alone when a category is put back, or has nothing in reach", async () => {
    onPhone();
    await open(`/?${SPOT}`);
    await wait(500); // the handle ignores taps right after a swipe
    await openSheet();
    await press(/Schools/);
    expect(panel()).toContain("panel--open");
    expect(row()).toBeNull();
    await press(/Groceries Eataly/);
    await openSheet();
    await press(/Groceries Eataly/);
    expect(panel()).toContain("panel--open");
    expect(map.props.selection).toBeNull();
  });

  it("lists places as buttons on a wide screen, with no row and no change of focus", async () => {
    await open(`/?${SPOT}`);
    await press(/Groceries/);
    const button = screen.getByRole("button", { name: "Met Fresh, 7 min" });
    button.focus();
    await press("Met Fresh, 7 min");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(button);
    expect(row()).toBeNull();
    await press("Met Fresh, 7 min"); // again: back to the category
    expect(map.props.selection).toEqual({ category: "grocery", place: null });
  });

  it("falls back to the category when the place is no longer open or in reach", async () => {
    await open(`/?${SPOT}`);
    await press(/Groceries/);
    await press("Met Fresh, 7 min");
    amenities = amenities.filter((p) => p.id !== 2);
    await press("Parent"); // scores again
    expect(map.props.selection).toEqual({ category: "grocery", place: null });
  });

  it("goes to Your walk from another view, and is cleared by leaving it or by a new spot", async () => {
    await open(`/?${SPOT}&view=heat`);
    await press(/Groceries/);
    expect(map.props).toMatchObject({ view: "walk", selection: { category: "grocery" } });
    await press("Gap finder");
    expect(map.props.selection).toBeNull();
    await press("Your walk");
    await press(/Groceries/);
    await act(async () => map.props.onMapClick([40.7291, -73.7951]));
    await wait(0);
    expect(map.props.selection).toBeNull();
  });
});

// The sheet is measured, and jsdom measures everything as 0, so the heights
// are given: the panel 600 px tall, and the part that shows at peek.
describe("Swiping the sheet on a phone", () => {
  const phone = (peek) => {
    vi.stubGlobal("matchMedia", (query) => ({
      matches: query === "(max-width: 767px)",
      addEventListener() {},
      removeEventListener() {},
    }));
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function () {
      return this.className === "panel__peek" ? peek : 32;
    });
    HTMLElement.prototype.setPointerCapture = () => {};
  };
  afterEach(() => delete HTMLElement.prototype.setPointerCapture);

  const swipe = async (dy, from = ".panel__top") => {
    const top = document.querySelector(from);
    fireEvent.pointerDown(top, { clientY: 400, pointerId: 1 });
    fireEvent.pointerMove(top, { clientY: 400 + dy, pointerId: 1 });
    fireEvent.pointerUp(top, { clientY: 400 + dy, pointerId: 1 });
    await wait(1000);
  };
  const position = () => document.querySelector(".panel").className.match(/panel--(open|peek|hidden)/)[1];

  it("goes up and down one position at a time, and stays open on another swipe up", async () => {
    phone(200);
    await open("/?" + SPOT);
    expect(position()).toBe("peek");
    expect(document.querySelector(".panel--full")).toBeNull();
    await swipe(-300);
    expect(position()).toBe("open");
    await swipe(-100);
    expect(position()).toBe("open");
    await swipe(300);
    expect(position()).toBe("peek");
    await swipe(200);
    expect(position()).toBe("hidden");
    await swipe(100);
    expect(position()).toBe("hidden");
  });

  it("stays where it was when the finger comes back to where it started", async () => {
    phone(200);
    await open("/?" + SPOT);
    const top = document.querySelector(".panel__top");
    fireEvent.pointerDown(top, { clientY: 400, pointerId: 1 });
    fireEvent.pointerMove(top, { clientY: 340, pointerId: 1 });
    fireEvent.pointerMove(top, { clientY: 400, pointerId: 1 });
    fireEvent.pointerUp(top, { clientY: 400, pointerId: 1 });
    expect(position()).toBe("peek");
    expect(document.querySelector(".panel--dragging")).toBeNull();
  });

  it("opens from peek when large text already fills the sheet", async () => {
    phone(700);
    await open("/?" + SPOT);
    expect(position()).toBe("peek");
    await swipe(-100);
    expect(position()).toBe("open");
  });

  it("scrolls the top part, and moves by the handle only, when that part fills the open sheet", async () => {
    phone(500);
    await open("/?" + SPOT);
    await swipe(-100);
    expect(document.querySelector(".panel--open.panel--full")).toBeTruthy();
    await swipe(300, ".score-summary");
    expect(position()).toBe("open");
    await swipe(60, ".sheet-handle");
    expect(position()).toBe("peek");
  });

  const dragging = () => document.querySelector(".panel--dragging") !== null;
  const finger = (type, pointerId, clientY) =>
    fireEvent[type](document.querySelector(".panel__top"), { pointerId, clientY, isPrimary: pointerId === 1 });

  it.each(["pointerUp", "pointerCancel"])("follows the first finger when a second one ends with %s", async (end) => {
    phone(200);
    await open("/?" + SPOT);
    finger("pointerDown", 1, 400);
    finger("pointerMove", 1, 340);
    const offset = () => document.querySelector(".panel").style.getPropertyValue("--sheet-offset");
    const dragged = offset();
    finger("pointerDown", 2, 420);
    finger("pointerMove", 2, 500);
    finger(end, 2, 500);
    expect(offset()).toBe(dragged);
    finger("pointerUp", 1, 340);
    expect(dragging()).toBe(false);
    expect(position()).toBe("open");
  });

  it("goes back when the first finger is cancelled with a second one down", async () => {
    phone(200);
    await open("/?" + SPOT);
    finger("pointerDown", 1, 400);
    finger("pointerMove", 1, 340);
    finger("pointerDown", 2, 420);
    finger("pointerCancel", 1, 340);
    finger("pointerUp", 2, 420);
    expect(dragging()).toBe(false);
    expect(position()).toBe("peek");
  });

  it("lets go when the phone is turned to the wide layout during a swipe", async () => {
    phone(200);
    let narrow = true;
    const listeners = new Set();
    vi.stubGlobal("matchMedia", (query) => ({
      get matches() {
        return narrow && query === "(max-width: 767px)";
      },
      addEventListener: (_, listener) => listeners.add(listener),
      removeEventListener: (_, listener) => listeners.delete(listener),
    }));
    const turn = (to) =>
      act(async () => {
        narrow = to;
        listeners.forEach((listener) => listener());
      });
    await open("/?" + SPOT);
    finger("pointerDown", 1, 400);
    finger("pointerMove", 1, 340);
    expect(dragging()).toBe(true);
    await turn(false);
    finger("pointerUp", 1, 340);
    await turn(true);
    expect(dragging()).toBe(false);
  });
});

describe("The sheet on a phone", () => {
  let phone;
  beforeEach(() => {
    phone = true;
    vi.stubGlobal("matchMedia", (query) => ({
      matches: phone && query === "(max-width: 767px)",
      addEventListener() {},
      removeEventListener() {},
    }));
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function () {
      return this.className === "panel__peek" ? 200 : 24;
    });
  });
  const panel = () => document.querySelector(".panel");
  const offset = () => panel().style.getPropertyValue("--sheet-offset");
  const box = () => screen.getByRole("combobox", { name: /^Search/ });
  const title = () => screen.getByRole("heading", { level: 1, name: "NYC 15-Minute City Explorer" });

  it("opens and closes with the Details button, apart from the handle", async () => {
    await open("/?" + SPOT);
    const details = screen.getByRole("button", { name: "Details" });
    expect(details.closest(".sheet-handle")).toBeNull();
    expect(details.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById(details.getAttribute("aria-controls")).hasAttribute("inert")).toBe(true);
    await press("Details");
    expect(panel().className).toContain("panel--open");
    expect(details.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("panel-more").hasAttribute("inert")).toBe(false);
    await press("Details");
    expect(panel().className).toContain("panel--peek");
  });

  it("calls the button Settings before there's a score", async () => {
    await open("/");
    expect(screen.queryByRole("button", { name: "Details" })).toBeNull();
    await press("Settings");
    expect(panel().className).toContain("panel--open");
  });

  it("keeps the title for screen readers, in sight only with the sheet open", async () => {
    await open("/");
    await moveMouse();
    const header = () => title().closest(".panel__header").className;
    expect(header()).toBe("panel__header");
    await mapClick([40.7282, -73.7949]);
    expect(header()).toContain("panel__header--open");
    await press("Details");
    expect(title()).toBeTruthy();
  });

  it("moves focus to Details when the title is out of sight", async () => {
    await open(`/?v=2&${SPOT}&needs=${RETIREE}`);
    await press("Use mine");
    expect(document.activeElement.textContent).toBe("Details");
  });

  it("moves up while the address box is in use, and back after", async () => {
    await open("/?" + SPOT);
    const peek = offset();
    expect(peek).not.toBe("0px");
    await act(async () => box().focus());
    expect(offset()).toBe("0px");
    await press("Cancel");
    expect(offset()).toBe(peek);
    expect(document.activeElement).not.toBe(box());
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    await act(async () => box().focus());
    await act(async () => screen.getByRole("button", { name: "Share" }).focus());
    expect(offset()).toBe(peek);
  });

  it("opens with Details, and goes back with the handle, while the address box is in use", async () => {
    await open("/?" + SPOT);
    const peek = offset();
    await act(async () => box().focus());
    fireEvent.click(screen.getByRole("button", { name: "Details" })); // focus stays, as on an iPhone
    expect(panel().className).toContain("panel--open");
    expect(panel().className).not.toContain("panel--searching");
    await press("Details");
    await act(async () => box().focus());
    const handle = document.querySelector(".sheet-handle");
    // Elsewhere, pressing a button would end the search and move the button
    // away before the click, so the box has to keep the focus until then.
    for (const button of [handle, ...document.querySelectorAll(".panel__peek .actions button")]) {
      expect(fireEvent.mouseDown(button)).toBe(false);
    }
    fireEvent.click(handle);
    expect(offset()).toBe(peek);
  });

  it("doesn't leave the focus on a title that goes out of sight", async () => {
    await open("/");
    await act(async () => title().focus());
    await mapClick([40.7282, -73.7949]);
    expect(document.activeElement.textContent).toBe("Details");
  });

  it("goes back down once an address is picked", async () => {
    localStorage.setItem(
      "nyc15min.recentSpots",
      JSON.stringify([{ lat: 40.7081, lng: -74.0109, label: "120 Broadway" }]),
    );
    await open("/");
    await act(async () => box().focus());
    expect(offset()).toBe("0px");
    fireEvent.mouseDown(screen.getByRole("option", { name: /120 Broadway/ }));
    await wait(1000);
    expect(offset()).not.toBe("0px");
    expect(document.activeElement).not.toBe(box());
  });

  it("stays put for a search on a wide screen", async () => {
    phone = false;
    await open("/?" + SPOT);
    await act(async () => box().focus());
    expect(panel().className).toBe("panel");
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("says what the shading is in the sheet, which covers the map's own label", async () => {
    await open("/?" + SPOT);
    expect(document.getElementById("panel-more").textContent).toContain("Shaded: 15-minute walk");
    cleanup();
    phone = false;
    await open("/?" + SPOT);
    expect(screen.queryByText("Shaded: 15-minute walk")).toBeNull(); // the map says it
  });
});

describe("With the server down", () => {
  it("doesn't blame the connection once the server has answered", async () => {
    answer((url) => {
      if (url.includes("/health")) throw new TypeError("offline");
      return url.includes("/api/places") ? inPark() : undefined;
    });
    await open("/");
    await wait(1000);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    await mapClick([40.772, -73.975]);
    expect(screen.queryByText(/Can't connect/)).toBeNull();
    expect(screen.getByText("That's in Central Park.")).toBeTruthy();
  });

  it("ignores a first check that fails after a search was answered", async () => {
    let fail;
    answer((url) => (url.includes("/health") ? new Promise((_, no) => (fail = no)) : undefined));
    await open("/?" + SPOT);
    await wait(1000);
    expect(oldScore()).toBeTruthy();
    await act(async () => fail(new TypeError("offline")));
    await wait(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows one message, also while trying again", async () => {
    fetch.mockImplementation(async () => {
      throw new TypeError("offline");
    });
    await open("/?" + SPOT);
    await wait(1000);
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);

    fetch.mockImplementation(() => new Promise(() => {}));
    await press("Try again");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("The still picture of the map", () => {
  const picture = () => screen.queryByRole("img", { name: "Map of New York City, centered on Manhattan" });
  const pickBorough = (name) =>
    fireEvent.change(screen.getByRole("combobox", { name: "Go to a borough" }), { target: { value: name } });
  // jsdom has no layout, so the picture's middle is at 0, 0.
  const hold = (x, y) => fireEvent.mouseDown(picture(), { clientX: x, clientY: y });
  const release = async (x, y) => {
    fireEvent.mouseUp(window, { clientX: x, clientY: y });
    await wait(1000);
  };
  const tap = async (x, y) => {
    hold(x, y);
    await release(x, y);
  };

  it("is all there is on the home page until the visitor does something", async () => {
    await open("/");
    expect(picture()).toBeTruthy();
    expect(map.props).toBeNull();
    await wait(60_000);
    expect(picture()).toBeTruthy();
    expect(map.props).toBeNull();
  });

  it.each(["pointermove", "pointerdown", "touchstart", "click", "wheel", "scroll", "keydown", "focusin"])(
    "starts the live map on %s",
    async (type) => {
      await open("/");
      expect(map.props).toBeNull();
      fireEvent(document.body, new Event(type, { bubbles: true }));
      await wait(0);
      expect(map.props).not.toBeNull();
    },
  );

  it("starts the live map on Back", async () => {
    window.history.replaceState(null, "", "/");
    window.history.pushState(null, "", "/");
    await open();
    expect(map.props).toBeNull();
    await back();
    expect(map.props.restore).toMatchObject({ map: null, point: null });
  });

  it("starts the live map when a borough is picked", async () => {
    await open("/");
    pickBorough("Queens");
    await wait(0);
    expect(map.props.start).toBe(map.props.fitTo);
    expect(map.props.fitTo.bounds).toBeTruthy();
  });

  it.each([`/?${SPOT}`, "/?map=40.85000_-73.88000_13.00", "/?view=heat", "/?view=gaps"])(
    "isn't there for %s, which starts the live map at once",
    async (address) => {
      await open(address);
      expect(picture()).toBeNull();
      expect(map.props).not.toBeNull();
    },
  );

  it("is there for a link with only shared settings", async () => {
    await open(`/?v=2&needs=${RETIREE}`);
    expect(notice()).toBe("Showing shared settings.");
    expect(picture()).toBeTruthy();
    expect(map.props).toBeNull();
  });

  it("scores the spot that's tapped, once", async () => {
    await open("/");
    await tap(100, -100);
    const point = pointAt(100, -100);
    expect(placesRequests()).toHaveLength(1);
    expect(placesRequests()[0]).toContain(`lat=${point[0]}&lng=${point[1]}&`);
    expect(map.props).toMatchObject({ selectedPoint: point, restore: null, flyTo: null, fitTo: null });
  });

  it("says so when the tap is outside the city", async () => {
    await open("/");
    await tap(-1000, 0); // New Jersey
    expect(screen.getByText(/outside NYC/)).toBeTruthy();
    expect(placesRequests()).toHaveLength(0);
  });

  it("sends the live map to the tapped spot after a borough was picked", async () => {
    await open("/");
    pickBorough("Queens");
    await wait(1000);
    await tap(100, -100);
    expect(map.props.fitTo).toBeNull();
    expect(map.props.flyTo.point).toEqual(pointAt(100, -100));
  });

  it("does the same when the live map takes over during the tap", async () => {
    await open("/");
    pickBorough("Queens");
    await wait(1000);
    hold(100, -100);
    await act(async () => map.props.onDrawn());
    await wait(150);
    expect(picture()).toBeNull();
    await release(100, -100);
    expect(map.props.fitTo).toBeNull();
    expect(map.props.flyTo.point).toEqual(pointAt(100, -100));
    expect(placesRequests()).toHaveLength(1);
  });

  it("sends the live map to the tapped spot after Back", async () => {
    window.history.replaceState(null, "", "/");
    window.history.pushState(null, "", "/");
    await open();
    await back(); // and a second goes by
    await tap(100, -100);
    expect(map.props.flyTo.point).toEqual(pointAt(100, -100));
    expect(map.props.flyTo.key).toBeGreaterThan(map.props.restore.key);
  });

  it("stays while the live map loads, and goes for good once that has drawn", async () => {
    await open("/");
    await moveMouse();
    await wait(5000);
    expect(picture()).toBeTruthy();
    await act(async () => map.props.onDrawn());
    // Fading out, with taps going to the live map (map.css).
    expect(picture().closest(".map-picture--leaving")).toBeTruthy();
    await wait(150);
    expect(picture()).toBeNull();
    await act(async () => map.props.onDrawn()); // it may say so twice
    expect(picture()).toBeNull();
    await press("Score map");
    await press("Your walk");
    expect(picture()).toBeNull();
  });
});

describe("an answer that can't be read (F10 in chaos/FAULTS.md)", () => {
  it("offers to try again, and the panel keeps working", async () => {
    answer((url) => (url.includes("/api/places") ? json({}) : undefined));
    await open(`/?${SPOT}`);
    await wait(1000);
    expect(screen.queryByText("The panel stopped working")).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/our side/);
    answer((url) =>
      url.includes("/api/places") ? json({ amenities, score: score(), mode: "walk", borough: "Queens" }) : undefined,
    );
    await press("Try again");
    expect(oldScore()).not.toBeNull();
  });
});

describe("the server is down when the page opens (F16 in chaos/FAULTS.md)", () => {
  it("says so until it's back, without asking to try again", async () => {
    let up = false;
    answer((url) => {
      if (url.includes("/api/health") && !up) throw new TypeError("Failed to fetch");
    });
    const checks = () => requests.filter((url) => url.includes("/api/health")).length;
    await open("/");
    expect(screen.queryByText(/Can't connect/)).not.toBeNull();
    await wait(20_000);
    expect(screen.queryByText(/Can't connect/)).not.toBeNull();
    up = true;
    await wait(20_000);
    expect(screen.queryByText(/Can't connect/)).toBeNull();
    const asked = checks();
    await wait(120_000);
    expect(checks()).toBe(asked); // it doesn't keep the free server awake
  });
});
