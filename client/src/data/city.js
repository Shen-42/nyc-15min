// Map settings, the boroughs' boxes, and the city's outline (card 15). The
// boroughs' own outlines are large and seldom needed: see land.js.

// The city's legal boundary, which runs through the water (made by
// server/scripts/make_city_outline.py from OpenStreetMap). The grey mask is
// cut along it, so rivers and bays inside the city aren't greyed out.
import outline from "./city-outline.json";

// The map opens on Manhattan.
export const CITY_CENTER = [40.7831, -73.9712];
// MapLibre's zoom level for that first view. The live map and the still
// picture shown before it (MapPicture.jsx) both open with these two. After
// changing either, change the copy in scripts/make-map-picture.mjs too and run
// it again, or the picture shows a different place from the one a tap picks.
export const CITY_ZOOM = 12;

// The map can't be panned past this box around the city: [south-west, north-east].
// It's wider than the city by half a screen at the lowest zoom, so that any
// spot in the city can be in the middle of the map, or of the part above a
// phone's sheet. Otherwise a shared link to southern Staten Island would open
// somewhere else.
export const CITY_BOUNDS = [
  [40.1, -74.65],
  [41.32, -73.3],
];

// The whole world. The mask is this with the city's outline cut out, so
// everything outside the city is grey however far the map is zoomed out.
export const OUTER_RING = [
  [-85, -180],
  [-85, 180],
  [85, 180],
  [85, -180],
];

// A borough's name inside a sentence.
export const inSentence = (name) => (name === "Bronx" ? "the Bronx" : name);

// The boroughs in the order the picker lists them. slug names their grid files.
// bounds is the box around the main piece of land, for the picker to fly to.
// allBounds is around every piece, for deciding which grid files the view
// needs. Both come from boroughs.json; city.test.js fails if they're out of date.
export const BOROUGHS = [
  {
    name: "Manhattan",
    slug: "manhattan",
    bounds: [
      [40.699774, -74.019343],
      [40.877621, -73.910426],
    ],
    allBounds: [
      [40.682917, -74.04773],
      [40.879038, -73.906651],
    ],
  },
  {
    name: "Brooklyn",
    slug: "brooklyn",
    bounds: [
      [40.56953, -74.041895],
      [40.739127, -73.855685],
    ],
    allBounds: [
      [40.56953, -74.041895],
      [40.739127, -73.833041],
    ],
  },
  {
    name: "Queens",
    slug: "queens",
    bounds: [
      [40.607611, -73.96262],
      [40.801011, -73.70002],
    ],
    allBounds: [
      [40.54182, -73.96262],
      [40.801011, -73.70002],
    ],
  },
  {
    name: "Bronx",
    slug: "bronx",
    bounds: [
      [40.796626, -73.933606],
      [40.915533, -73.783056],
    ],
    allBounds: [
      [40.785357, -73.933606],
      [40.915533, -73.765332],
    ],
  },
  {
    name: "Staten Island",
    slug: "staten-island",
    bounds: [
      [40.496125, -74.255591],
      [40.648926, -74.05223],
    ],
    allBounds: [
      [40.496125, -74.255591],
      [40.648926, -74.049236],
    ],
  },
];

// The city's outline, water included, for the grey mask outside it.
export const CITY_OUTLINE = outline.rings;

// Ray casting: draw a line from the point going east and count how many
// polygon edges it crosses. An odd count means the point is inside.
export function isInsidePolygon([lat, lng], polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [latI, lngI] = polygon[i];
    const [latJ, lngJ] = polygon[j];
    const crossesLat = latI > lat !== latJ > lat;
    if (crossesLat) {
      const lngAtLat = lngI + ((lat - latI) / (latJ - latI)) * (lngJ - lngI);
      if (lng < lngAtLat) inside = !inside;
    }
  }
  return inside;
}

// Inside the city's limits, which run through the rivers and bays: on land,
// or in the water the city takes in. A click in the water is still sent to
// the server, which says which river or bay it is.
export function isInCityLimits(point) {
  return CITY_OUTLINE.some((ring) => isInsidePolygon(point, ring));
}

// Do two [[south, west], [north, east]] boxes overlap?
/** @type {(a: number[][], b: number[][]) => boolean} */
export function boxesOverlap([[s1, w1], [n1, e1]], [[s2, w2], [n2, e2]]) {
  return s1 <= n2 && s2 <= n1 && w1 <= e2 && w2 <= e1;
}
