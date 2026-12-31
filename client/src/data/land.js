// The land of the five boroughs (card 15): which borough a spot is in, and
// the shoreline that the score map is cut to. Only the score map and gap
// finder need it, so it's downloaded when one of them first opens.
//
// boroughs.json holds each borough's land as [latitude, longitude] outlines,
// one per piece of land, cut to the shoreline. It's a copy of
// server/geo/boroughs.json, made by server/scripts/make_boroughs.py from the
// NYC Department of City Planning's borough boundaries. If you change one,
// copy it over, and update the boxes in city.js.
//
// It's fetched as data and not imported as code: some browsers remember a
// script that failed to download, and then trying again never works.
import { BOROUGHS, isInsidePolygon } from "./city";
import { FILE_TIMEOUT_MS, readFile } from "./grid";
import url from "./boroughs.json?url";

export async function loadLand() {
  const res = await fetch(url, { signal: AbortSignal.timeout(FILE_TIMEOUT_MS) });
  // Its name changes when the site is updated, and this page only knows the old one.
  if (res.status === 404)
    throw Object.assign(new Error("The map data has been updated. Reload the page to see it."), { reload: true });
  if (!res.ok) throw new Error(`The map data couldn't be loaded (${res.status}).`);
  return readFile(res, landFrom);
}

// { boroughs: [{ name, rings }], polygons: every ring }
export function landFrom({ boroughs }) {
  const list = Object.entries(boroughs).map(([name, rings]) => ({ name, rings }));
  return { boroughs: list, polygons: list.flatMap((b) => b.rings) };
}

// The name of the borough a point is in, or null for water and anywhere outside the city.
export function boroughAt(point, land) {
  return land.boroughs.find((b) => b.rings.some((ring) => isInsidePolygon(point, ring)))?.name ?? null;
}

// The same, or for water and anywhere outside, the borough whose box is closest.
export function boroughNear(point, land) {
  const gap = (x, low, high) => Math.max(low - x, 0, x - high);
  /** @type {(borough: { allBounds: number[][] }) => number} */
  const distance = ({ allBounds: [[s, w], [n, e]] }) => Math.hypot(gap(point[0], s, n), 0.76 * gap(point[1], w, e));
  return boroughAt(point, land) ?? [...BOROUGHS].sort((a, b) => distance(a) - distance(b))[0].name;
}
