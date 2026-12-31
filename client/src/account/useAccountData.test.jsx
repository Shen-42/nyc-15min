import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadWeights, PRESETS, saveWeights } from "../data/profiles";
import SavedPlaces from "./SavedPlaces";
import { useAccountData } from "./useAccountData";

const weightsOf = (id) => PRESETS.find((p) => p.id === id).weights;
const HOME = { id: "p1", name: "Home", lat: 40.7, lng: -73.9, created_at: "2026-12-01" };

let server; // what the account holds: { places, profile }
let fail; // fail(path, method) returns a Response to answer with instead, or undefined

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const authFetch = vi.fn(async (path, { method = "GET", body } = {}) => {
  const failure = fail(path, method);
  if (failure) return failure;
  if (path === "/api/saved-places") return json({ places: server.places });
  if (method === "GET") return json({ profile: server.profile });
  return save(JSON.parse(body));
});
function save({ weights, mode, version }, account = server) {
  if (version !== (account.profile?.version ?? 0)) return json({ profile: account.profile }, 409);
  account.profile = { weights, mode, version: version + 1, updated_at: "x" };
  return json({ profile: account.profile });
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  server = { places: [HOME], profile: { weights: weightsOf("parent"), mode: "walk", version: 1 } };
  fail = () => undefined;
  authFetch.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open({ weights: start = weightsOf("student"), userId: signedIn = "u1" } = {}) {
  const hook = renderHook(() => {
    const [weights, setWeights] = useState(start);
    const [mode, setMode] = useState("walk");
    const [notice, setNotice] = useState(null);
    const [userId, setUserId] = useState(signedIn);
    const account = { session: { user: { id: userId } }, authFetch, setNotice };
    return {
      weights,
      setWeights,
      notice,
      setUserId,
      ...useAccountData({ account, weights, mode, setWeights, setMode }),
    };
  });
  await wait(0);
  return hook.result;
}

describe("while saved places can't be loaded (F09 in chaos/FAULTS.md)", () => {
  it.each([
    ["Supabase is down", () => json({ detail: "Saving isn't available right now." }, 503)],
    ["the answer is garbage", () => new Response("<html>")],
    ["the answer has no places", () => json({})],
  ])("says so when %s, and loads them once it's back", async (_, answer) => {
    fail = answer;
    const data = await open();
    expect(data.current.placesError).toBe(true);
    fail = () => undefined;
    await wait(30_000);
    expect(data.current.placesError).toBe(false);
    expect(data.current.places).toEqual([HOME]);
    expect(data.current.weights).toEqual(weightsOf("parent"));
    const asked = authFetch.mock.calls.length;
    await wait(120_000);
    expect(authFetch.mock.calls.length).toBe(asked); // and stops asking
  });

  it("waits as long as the server asks after too many requests", async () => {
    const tooMany = { status: 429, headers: { "Retry-After": "50" } };
    fail = () => new Response('{"detail":"Too many searches."}', tooMany);
    const data = await open();
    expect(data.current.placesError).toBe(true);
    const asked = authFetch.mock.calls.length;
    fail = () => undefined;
    await wait(49_000);
    expect(authFetch.mock.calls.length).toBe(asked);
    await wait(2000);
    expect(data.current.places).toEqual([HOME]);
    expect(data.current.weights).toEqual(weightsOf("parent"));
  });

  it("keeps needs chosen in the meantime, and saves them", async () => {
    fail = () => json({}, 503);
    const data = await open();
    act(() => data.current.setWeights(weightsOf("retiree")));
    fail = () => undefined;
    await wait(30_000);
    await wait(1000); // the save, once the page has caught up
    expect(data.current.weights).toEqual(weightsOf("retiree"));
    expect(server.profile.weights).toEqual(weightsOf("retiree"));
  });

  it("doesn't say that nothing is saved", () => {
    render(<SavedPlaces places={[]} failed onGo={() => {}} onRemove={() => {}} />);
    expect(screen.queryByText(/Nothing saved yet/)).toBeNull();
    expect(screen.getByText(/Couldn't load your saved places/)).toBeTruthy();
  });
});

describe("while needs can't be saved (F19 in chaos/FAULTS.md)", () => {
  it.each([
    ["Supabase is down", () => json({ detail: "Saving isn't available right now." }, 503)],
    ["the server can't be reached", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("says so when %s, and saves them once it's back", async (_, answer) => {
    const data = await open();
    fail = (path, method) => (method === "PUT" ? answer() : undefined);
    act(() => data.current.setWeights(weightsOf("retiree")));
    await wait(1000);
    expect(data.current.notice.text).toMatch(/Couldn't save your needs/);
    await wait(20_000);
    expect(data.current.notice.text).toMatch(/Couldn't save your needs/);
    fail = () => undefined;
    await wait(20_000);
    await wait(1000);
    expect(server.profile.weights).toEqual(weightsOf("retiree"));
    expect(data.current.notice).toBeNull();
  });

  it("waits as long as the server asks after too many requests", async () => {
    const data = await open();
    const tooMany = { status: 429, headers: { "Retry-After": "50" } };
    fail = (path, method) => (method === "PUT" ? new Response('{"detail":"Too many searches."}', tooMany) : undefined);
    act(() => data.current.setWeights(weightsOf("retiree")));
    await wait(1000);
    expect(data.current.notice?.text).toMatch(/Couldn't save your needs/);
    fail = () => undefined;
    await wait(48_000);
    expect(server.profile.weights).toEqual(weightsOf("parent"));
    await wait(3000);
    await wait(1000);
    expect(server.profile.weights).toEqual(weightsOf("retiree"));
    expect(data.current.notice).toBeNull();
  });

  it("shows another device's needs, though the same as a save the server refused", async () => {
    const data = await open();
    fail = (path, method) => (method === "PUT" ? json({}, 429) : undefined);
    act(() => data.current.setWeights(weightsOf("student")));
    await wait(1000);
    fail = () => undefined;
    server.profile = { weights: weightsOf("student"), mode: "walk", version: 2, updated_at: "x" };
    act(() => data.current.setWeights(weightsOf("retiree")));
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("student"));
    expect(data.current.notice.text).toMatch(/another tab/);
  });

  it("doesn't repeat a save the server refused", async () => {
    const data = await open();
    fail = (path, method) => (method === "PUT" ? json({ detail: "Pick at least one kind of place." }, 422) : undefined);
    act(() => data.current.setWeights(weightsOf("retiree")));
    await wait(1000);
    const asked = authFetch.mock.calls.length;
    await wait(60_000);
    expect(authFetch.mock.calls.length).toBe(asked);
    expect(data.current.notice).toBeNull();
  });
});

describe("when needs were saved but the answer was lost (F20 in chaos/FAULTS.md)", () => {
  const lose = (path, method) => {
    if (method !== "PUT") return undefined;
    save(JSON.parse(authFetch.mock.lastCall[1].body));
    return json({ detail: "Saving isn't available right now." }, 503);
  };

  it("saves the next change, instead of undoing it", async () => {
    const data = await open();
    fail = lose;
    act(() => data.current.setWeights(weightsOf("retiree")));
    await wait(1000);
    fail = () => undefined;
    act(() => data.current.setWeights(weightsOf("student")));
    await wait(1000);
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("student"));
    expect(server.profile.weights).toEqual(weightsOf("student"));
    expect(data.current.notice).toBeNull();
  });

  it("saves a change back to what was there before", async () => {
    const data = await open();
    fail = lose;
    act(() => data.current.setWeights(weightsOf("retiree")));
    await wait(1000);
    fail = () => undefined;
    act(() => data.current.setWeights(weightsOf("parent")));
    await wait(1000);
    await wait(1000);
    expect(server.profile.weights).toEqual(weightsOf("parent"));
    expect(data.current.weights).toEqual(weightsOf("parent"));
    expect(data.current.notice).toBeNull();
  });

  it("still shows a change from another tab", async () => {
    const data = await open();
    server.profile = { weights: weightsOf("student"), mode: "wheelchair", version: 2, updated_at: "x" };
    act(() => data.current.setWeights(weightsOf("retiree")));
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("student"));
    expect(data.current.notice.text).toMatch(/another tab/);
    await wait(5000);
    expect(server.profile.version).toBe(2); // and doesn't save it again
  });

  it("takes trying the same change again as saved", async () => {
    const data = await open();
    fail = lose;
    act(() => data.current.setWeights(weightsOf("retiree")));
    await wait(1000);
    fail = () => undefined;
    await wait(20_000);
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("retiree"));
    expect(server.profile.version).toBe(2);
    expect(data.current.notice).toBeNull();
  });
});

const slowly = (path, method) => {
  if (method !== "PUT") return undefined;
  const { body } = authFetch.mock.lastCall[1];
  const account = server;
  return new Promise((resolve) => setTimeout(resolve, 2000)).then(() => save(JSON.parse(body), account));
};

describe("while a save takes 2 seconds", () => {
  it.each(["retiree", "parent"])("keeps a second change made meanwhile, to %s", async (second) => {
    const data = await open();
    fail = slowly;
    act(() => data.current.setWeights(weightsOf("student")));
    await wait(1200);
    act(() => data.current.setWeights(weightsOf(second)));
    await wait(6000);
    expect(data.current.weights).toEqual(weightsOf(second));
    expect(server.profile.weights).toEqual(weightsOf(second));
    expect(data.current.notice).toBeNull();
  });

  it("ignores its answer once someone else has signed in", async () => {
    const data = await open();
    fail = slowly;
    act(() => data.current.setWeights(weightsOf("student")));
    await wait(1000);
    server.profile = { ...server.profile, version: 5 }; // changed on another device, so the save is refused
    server = { places: [], profile: { weights: weightsOf("retiree"), mode: "walk", version: 1 } };
    act(() => data.current.setUserId("u2"));
    await wait(5000);
    expect(data.current.weights).toEqual(weightsOf("retiree"));
    expect(server.profile.weights).toEqual(weightsOf("retiree"));
    expect(data.current.notice).toBeNull();
  });
});

describe("when another tab or device saved the same needs first", () => {
  const theirs = (id, version) => ({ weights: weightsOf(id), mode: "walk", version, updated_at: "x" });

  it("says nothing, as when a new account is confirmed with the sign-up tab still open", async () => {
    server.profile = null;
    const data = await open();
    server.profile = theirs("student", 1);
    await wait(1000);
    expect(authFetch.mock.lastCall[1]?.method).toBe("PUT");
    expect(data.current.notice).toBeNull();
    act(() => data.current.setWeights(weightsOf("retiree")));
    await wait(1000);
    expect(server.profile).toMatchObject({ weights: weightsOf("retiree"), version: 2 });
    expect(data.current.notice).toBeNull();
  });

  it.each(["student", "retiree"])("keeps a change made before the answer, when they saved %s", async (saved) => {
    const data = await open();
    let answer;
    fail = (path, method) => (method === "PUT" ? new Promise((resolve) => (answer = resolve)) : undefined);
    act(() => data.current.setWeights(weightsOf("student")));
    await wait(1000);
    act(() => data.current.setWeights(weightsOf("retiree")));
    fail = () => undefined;
    server.profile = theirs(saved, 2);
    answer(json({ profile: server.profile }, 409));
    await wait(3000);
    expect(data.current.weights).toEqual(weightsOf("retiree"));
    expect(server.profile.weights).toEqual(weightsOf("retiree"));
    expect(data.current.notice).toBeNull();
  });
});

describe("when the page is reloaded before a change is saved", () => {
  // The app keeps the needs in the browser (App.jsx), and starts from them.
  function change(data, id) {
    act(() => data.current.setWeights(weightsOf(id)));
    saveWeights(weightsOf(id));
  }
  async function reload(userId) {
    cleanup();
    return open({ weights: loadWeights(), userId });
  }

  it("saves the change", async () => {
    change(await open(), "retiree");
    await wait(400);
    const data = await reload();
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("retiree"));
    expect(server.profile.weights).toEqual(weightsOf("retiree"));
    expect(data.current.notice).toBeNull();
  });

  it("saves a change that couldn't be saved before", async () => {
    const before = await open();
    fail = (path, method) => (method === "PUT" ? json({}, 503) : undefined);
    change(before, "retiree");
    await wait(1000);
    fail = () => undefined;
    const data = await reload();
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("retiree"));
    expect(server.profile.weights).toEqual(weightsOf("retiree"));
  });

  it.each([400, 1500, 2500])("saves the second of two changes, %i ms after it, on a slow connection", async (ms) => {
    const before = await open();
    fail = slowly;
    change(before, "student");
    await wait(1200);
    change(before, "retiree");
    await wait(ms);
    const data = await reload();
    for (let i = 0; i < 9; i++) await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("retiree"));
    expect(server.profile.weights).toEqual(weightsOf("retiree"));
    expect(data.current.notice).toBeNull();
  });

  it("shows the needs another device saved since, and says so", async () => {
    change(await open(), "retiree");
    server.profile = { weights: weightsOf("student"), mode: "walk", version: 2, updated_at: "x" };
    const data = await reload();
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("student"));
    expect(server.profile.version).toBe(2);
    expect(data.current.notice.text).toMatch(/another tab/);
  });

  // Student wasn't saved here. The person then saved it on their phone.
  it.each([
    ["the server refused", 429, 2],
    ["failed here, long ago", 503, 4],
  ])("shows newer needs from another device, though the same as a save that %s", async (_, status, version) => {
    const before = await open();
    fail = (path, method) => (method === "PUT" ? json({}, status) : undefined);
    change(before, "student");
    await wait(1000);
    change(before, "retiree");
    fail = () => undefined;
    server.profile = { weights: weightsOf("student"), mode: "walk", version, updated_at: "x" };
    const data = await reload();
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("student"));
    expect(server.profile.version).toBe(version);
    expect(data.current.notice.text).toMatch(/another tab/);
  });

  it("loads the saved needs, not this browser's, once the change is saved", async () => {
    change(await open(), "retiree");
    await wait(1000);
    server.profile = { weights: weightsOf("student"), mode: "walk", version: 3, updated_at: "x" };
    const data = await reload();
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("student"));
    expect(server.profile.version).toBe(3);
    expect(data.current.notice).toBeNull();
  });

  it("doesn't save it to someone else's account", async () => {
    change(await open(), "retiree");
    server = { places: [], profile: { weights: weightsOf("student"), mode: "walk", version: 1 } };
    const data = await reload("u2");
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("student"));
    expect(server.profile).toMatchObject({ weights: weightsOf("student"), version: 1 });
  });

  it("doesn't save someone else's needs to the account the change was made in", async () => {
    change(await open(), "retiree");
    saveWeights(weightsOf("student")); // someone else's, on the same computer
    const data = await reload();
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("parent"));
    expect(server.profile).toMatchObject({ weights: weightsOf("parent"), version: 1 });
  });
});

describe("when a change here is older than another device's", () => {
  const theirs = (id, version) => ({ weights: weightsOf(id), mode: "walk", version, updated_at: "x" });
  const puts = () => authFetch.mock.calls.filter(([, init]) => init?.method === "PUT").length;

  it("doesn't save a change that waited for a refused one", async () => {
    const data = await open();
    fail = slowly;
    act(() => data.current.setWeights(weightsOf("retiree")));
    await wait(1000);
    act(() => data.current.setWeights(weightsOf("default")));
    server.profile = theirs("student", 2);
    await wait(6000);
    expect(data.current.weights).toEqual(weightsOf("student"));
    expect(server.profile).toMatchObject({ weights: weightsOf("student"), version: 2 });
    expect(puts()).toBe(1);
    expect(data.current.notice.text).toMatch(/another tab/);
  });

  it("doesn't take needs saved twice since for a save made here", async () => {
    const data = await open();
    fail = (path, method) => (method === "PUT" ? json({}, 503) : undefined);
    act(() => data.current.setWeights(weightsOf("student")));
    await wait(1000);
    act(() => data.current.setWeights(weightsOf("retiree")));
    await wait(1000);
    fail = () => undefined;
    server.profile = theirs("student", 4);
    await wait(20_000);
    await wait(1000);
    expect(data.current.weights).toEqual(weightsOf("student"));
    expect(server.profile.version).toBe(4);
    expect(data.current.notice.text).toMatch(/another tab/);
  });
});

it("keeps a change whose save is refused after signing out and in again", async () => {
  const data = await open();
  let refuse, load;
  fail = (path, method) => {
    if (method === "PUT") return new Promise((resolve) => (refuse = () => resolve(json({}, 429))));
    if (path === "/api/profile")
      return new Promise((resolve) => (load = () => resolve(json({ profile: server.profile }))));
  };
  act(() => data.current.setWeights(weightsOf("retiree")));
  await wait(1000);
  act(() => data.current.setUserId(undefined));
  act(() => data.current.setUserId("u1"));
  await act(async () => refuse());
  fail = () => undefined;
  await act(async () => load());
  await wait(3000);
  expect(data.current.weights).toEqual(weightsOf("retiree"));
  expect(server.profile.weights).toEqual(weightsOf("retiree"));
  expect(data.current.notice).toBeNull();
});
