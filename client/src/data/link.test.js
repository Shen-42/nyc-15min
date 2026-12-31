import { describe, expect, it } from "vitest";
import { pageAddress, readLink, shareLink } from "./link";
import { DEFAULT_WEIGHTS, PRESETS } from "./profiles";

const retiree = PRESETS.find((p) => p.id === "retiree").weights;
const BASE = "https://example.test/";
const query = (link) => new URL(link).search;
const screen = {
  point: [40.7282, -73.7949],
  view: "gaps",
  gap: "pharmacy",
  map: { center: [40.5801, -74.15], zoom: 11.25 },
  weights: retiree,
  hour: 21,
  weekday: "Tuesday",
  mode: "walk",
};

describe("A spot that isn't on Earth", () => {
  it("is left out, since the map can't be drawn there", () => {
    expect(readLink("?lat=500&lng=-74").point).toBeNull();
    expect(readLink("?lat=-90.1&lng=-74").point).toBeNull();
    expect(readLink("?lat=0&lng=0").point).toEqual([0, 0]);
  });
});

describe("Share links", () => {
  it("bring back everything on the sender's screen", () => {
    const { weights, mode, hour, weekday, ...place } = screen;
    expect(readLink(query(shareLink(BASE, screen)))).toEqual({
      ...place,
      shared: { weights, mode, hour, weekday },
      damaged: false,
    });
  });

  it("work without a spot, a time, or a map position", () => {
    const link = shareLink(BASE, { ...screen, point: null, map: null, hour: null, weekday: null, view: "heat" });
    expect(readLink(query(link))).toMatchObject({ point: null, view: "heat", map: null, damaged: false });
    expect(readLink(query(link)).shared.hour).toBe(null);
  });

  it("use only characters that chat apps and mail don't escape", () => {
    expect(query(shareLink(BASE, screen))).toMatch(/^\?[\w.=&-]+$/);
  });

  it("leave wheelchair mode out unless asked to include it", () => {
    const sender = { ...screen, mode: "wheelchair" };
    expect(shareLink(BASE, sender)).not.toMatch(/wheelchair|mode/);
    expect(shareLink(BASE, sender)).toBe(shareLink(BASE, screen)); // nothing else gives it away
    expect(readLink(query(shareLink(BASE, sender, { includeWheelchair: true }))).shared.mode).toBe("wheelchair");
    expect(shareLink(BASE, screen, { includeWheelchair: true })).not.toContain("mode");
  });
});

describe("links without settings", () => {
  it("reads the links people already have", () => {
    expect(readLink("?lat=40.72820&lng=-73.79490")).toEqual({
      point: [40.7282, -73.7949],
      view: "walk",
      gap: null,
      map: null,
      shared: null,
      damaged: false,
    });
  });

  it("ignores settings that come without a version", () => {
    expect(readLink("?lat=40.7&lng=-73.9&needs=grocery0&mode=wheelchair&at=tue-21").shared).toBe(null);
  });
});

describe("damaged links", () => {
  it("drop each bad place value by itself", () => {
    expect(readLink("?lat=x&lng=-73.9&view=nope&gap=bar&map=1_2_3")).toMatchObject({
      point: null,
      view: "walk",
      gap: null,
      map: null,
    });
    for (const map of ["40.7_-73.9", "40.7_-73.9_9", "40.7_-73.9_18", "_-73.9_12", "40.7_-73.9_x", ""]) {
      expect(readLink(`?map=${map}`).map).toBe(null);
    }
  });

  it("use the default for a setting that can't be read, and say so", () => {
    const good = "grocery3-subway2-pharmacy3-clinic3-park2-school0";
    const read = (rest) => readLink(`?${rest}`);
    expect(read(`v=2&needs=${good}`)).toMatchObject({ damaged: false, shared: { weights: retiree } });
    expect(read("v=2")).toMatchObject({ damaged: true, shared: { weights: DEFAULT_WEIGHTS, mode: "walk" } });
    expect(read("v=2&needs=grocery9-subway3-pharmacy1-clinic1-park1-school1")).toMatchObject({
      damaged: true,
      shared: { weights: { grocery: 3, subway: 3 } },
    });
    expect(read("v=2&needs=grocery0-subway0-pharmacy0-clinic0-park0-school0")).toMatchObject({
      damaged: true,
      shared: { weights: DEFAULT_WEIGHTS },
    });
    for (const at of ["tue-24", "xyz-3", "tue", "tue-", ""]) {
      expect(read(`v=2&needs=${good}&at=${at}`)).toMatchObject({
        damaged: true,
        shared: { hour: null, weekday: null },
      });
    }
    expect(read(`v=2&needs=${good}&mode=wheelch`)).toMatchObject({ damaged: true, shared: { mode: "walk" } });
    expect(read(`v=&needs=${good}`)).toMatchObject({ damaged: true, shared: { weights: retiree } });
  });
});

describe("the address bar", () => {
  const at = (search, hash = "") => ({ pathname: "/", search, hash });

  it("holds the spot, view, category, and map position, never settings", () => {
    const address = pageAddress(at("?v=2&needs=grocery3&at=tue-21&mode=wheelchair"), screen, { keepOthers: true });
    expect(address).toBe("/?lat=40.72820&lng=-73.79490&view=gaps&gap=pharmacy&map=40.58010_-74.15000_11.25");
  });

  it("is empty when there's nothing to say", () => {
    expect(pageAddress(at(""), { point: null, view: "walk", gap: "grocery", map: null })).toBe("/");
  });

  it("keeps a sign-in email's parts only when asked", () => {
    const place = { point: null, view: "heat", gap: "grocery", map: null };
    const from = at("?code=abc", "#access_token=xyz");
    expect(pageAddress(from, place, { keepOthers: true })).toBe("/?view=heat&code=abc#access_token=xyz");
    expect(pageAddress(from, place)).toBe("/?view=heat");
  });
});
