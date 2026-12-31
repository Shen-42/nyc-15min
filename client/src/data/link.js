import { CATEGORIES } from "./categories";
import { CITY_BOUNDS } from "./city";
import { DEFAULT_WEIGHTS, hasAnyWeight } from "./profiles";
import { WEEKDAYS } from "./time";

// The page's address and the links made with Share.
//
// Both can hold the spot (lat, lng), the view, the gap finder's category, and
// the map's position. Only a Share link also holds settings: the needs, the
// time filter, and, if the sender ticked the box, wheelchair mode. A Share
// link starts with v=2. A link without it, such as one from before v=2 or one
// copied from the address bar, holds no settings, so it opens with the
// visitor's own.
const VERSION = "2";
const OWN_PARTS = ["v", "lat", "lng", "view", "gap", "map", "needs", "at", "mode"];
export const MIN_ZOOM = 10;
export const MAX_ZOOM = 17;

const isCategory = (id) => CATEGORIES.some((c) => c.id === id);

// Reads an address's query. Each value is checked by itself, and one that's
// missing or damaged is left out. shared is the link's settings
// ({ weights, mode, hour, weekday }), or null for a link without any. damaged
// is true if some of the settings couldn't be read.
export function readLink(search) {
  const params = new URLSearchParams(search);
  const lat = Number.parseFloat(params.get("lat"));
  const lng = Number.parseFloat(params.get("lng"));
  const view = ["heat", "gaps"].includes(params.get("view")) ? params.get("view") : "walk";
  return {
    point: Math.abs(lat) <= 90 && Number.isFinite(lng) ? [lat, lng] : null,
    view,
    gap: isCategory(params.get("gap")) ? params.get("gap") : null,
    map: readMap(params.get("map")),
    ...(params.has("v") ? readSettings(params) : { shared: null, damaged: false }),
  };
}

function readMap(text) {
  const [lat, lng, zoom] = (text ?? "").split("_").map((n) => (n === "" ? NaN : Number(n)));
  const [[south, west], [north, east]] = CITY_BOUNDS;
  const valid = lat >= south && lat <= north && lng >= west && lng <= east && zoom >= MIN_ZOOM && zoom <= MAX_ZOOM;
  return valid ? { center: [lat, lng], zoom } : null;
}

function readSettings(params) {
  let damaged = params.get("v") !== VERSION;

  const found = Object.fromEntries(
    (params.get("needs") ?? "").split("-").map((part) => [part.slice(0, -1), part.slice(-1)]),
  );
  let weights = {};
  for (const [id, fallback] of Object.entries(DEFAULT_WEIGHTS)) {
    const valid = /^[0-3]$/.test(found[id] ?? "");
    if (!valid) damaged = true;
    weights[id] = valid ? Number(found[id]) : fallback;
  }
  if (!hasAnyWeight(weights)) {
    weights = DEFAULT_WEIGHTS;
    damaged = true;
  }

  let hour = null;
  let weekday = null;
  if (params.has("at")) {
    const [day, h] = params.get("at").split("-");
    const name = WEEKDAYS.find((w) => shortDay(w) === day);
    if (name && /^\d{1,2}$/.test(h ?? "") && Number(h) <= 23) {
      hour = Number(h);
      weekday = name;
    } else damaged = true;
  }

  const wheelchair = params.get("mode") === "wheelchair";
  if (params.has("mode") && !wheelchair) damaged = true;
  return { shared: { weights, mode: wheelchair ? "wheelchair" : "walk", hour, weekday }, damaged };
}

const shortDay = (weekday) => weekday.slice(0, 3).toLowerCase();

// The parts that say what's on screen, for the address and for Share links.
// Five decimals is about a meter: short links, and the same spot. The values
// use only characters that need no escaping.
/** @param {{ point?: number[], view?: string, gap?: string, map?: any }} place */
function placeParts({ point, view, gap, map }) {
  const parts = [];
  if (point) parts.push(["lat", point[0].toFixed(5)], ["lng", point[1].toFixed(5)]);
  if (view !== "walk") parts.push(["view", view]);
  if (view === "gaps") parts.push(["gap", gap]);
  if (map) parts.push(["map", `${map.center[0].toFixed(5)}_${map.center[1].toFixed(5)}_${map.zoom.toFixed(2)}`]);
  return parts;
}

// What the address bar should say for { point, view, gap, map }. It never
// holds settings. With keepOthers, parameters and a fragment that aren't
// this file's stay: Supabase's emails put theirs in the address and read
// them after the page has opened.
export function pageAddress(location, place, { keepOthers = false } = {}) {
  const others = keepOthers
    ? [...new URLSearchParams(location.search)].filter(([name]) => !OWN_PARTS.includes(name))
    : [];
  const query = new URLSearchParams([...placeParts(place), ...others]).toString();
  return location.pathname + (query && `?${query}`) + (keepOthers ? location.hash : "");
}

// A link that opens with the sender's settings. It holds wheelchair mode only
// if asked to: using a wheelchair is private, so the sender chooses each time.
export function shareLink(base, { weights, hour, weekday, mode, ...place }, { includeWheelchair = false } = {}) {
  const parts = [["v", VERSION], ...placeParts(place)];
  parts.push([
    "needs",
    Object.keys(DEFAULT_WEIGHTS)
      .map((id) => `${id}${weights[id]}`)
      .join("-"),
  ]);
  if (hour !== null) parts.push(["at", `${shortDay(weekday)}-${hour}`]);
  if (includeWheelchair && mode === "wheelchair") parts.push(["mode", "wheelchair"]);
  return `${base}?${new URLSearchParams(parts)}`;
}
