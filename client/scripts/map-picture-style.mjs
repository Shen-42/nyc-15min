// The look of the still pictures: the open OSM Bright style, adjusted until it
// looks like the live map's first view. The adjustments were made by looking at
// the live map, not from its style file, tiles, icons or fonts, which are its
// provider's.
//
// OSM Bright (https://github.com/openmaptiles/osm-bright-gl-style) is
// Copyright (c) 2024 MapTiler.com & OpenMapTiles contributors and (c) 2014
// Mapbox. Its code is under the BSD 3-Clause License and its design under
// CC BY 4.0; both are in osm-bright-LICENSE.md. Changed here: the
// fonts and sizes of names, which names and road numbers show, and where.

// Names in the data that the live map leaves out at this zoom. With a kind or a
// longitude where another place has the same name.
const HIDDEN = new Set([
  "East Newark",
  "Wallington",
  "Clifton Border Hills",
  "Bergen Square",
  "India Square",
  "North End",
  "Little Ferry",
  "Newport",
  "Colgate Center",
  "Lincoln Harbor",
  "Liggett Terrace",
  "Colonels Row",
  "Battery Park City",
  "South Battery",
  "Nolan Park",
  "Financial District",
  "Tribeca",
  "Hudson Heights hamlet",
  "Seaport",
  "Civic Center",
  "Columbia Street Waterfront District",
  "Hudson Yards",
  "University Village",
  "Koreatown -74.00",
  "Koreatown -73.97",
  "Washington Square Village",
  "Cobble Hill",
  "Greenwich Village",
  "Chinatown",
  "Two Bridges",
  "Hell's Kitchen",
  "Union Square",
  "Flatiron District",
  "Grantwood",
  "Lower East Side",
  "Theater District",
  "Midtown South",
  "Rose Hill",
  "Columbus Circle",
  "Murray Hill -73.98",
  "Midtown East",
  "Turtle Bay",
  "Clinton Hill",
  "Coytesville",
  "Roosevelt Island neighbourhood",
  "Hamilton Heights",
  "Ravenswood",
  "University Heights",
  "Kingsbridge",
  "Kew Gardens",
  "Fresh Pond",
  "Kingsbridge Heights",
  "Fresh Pond Junction",
  "East Tremont",
  "Lambert Houses",
  "Norwood",
  "Bronxdale",
  "Williamsbridge",
  "Silverpointe Estates",
  "Flushing Chinatown",
  "South Richmond Hill",
  "Country Club",
  "Eastchester Bay",
  "Park of Edgewater",
  "City Island suburb",
  "Addisleigh Park",
]);

export const isShown = ({ name, class: kind }, [lng]) =>
  kind !== "quarter" && ![name, `${name} ${kind}`, `${name} ${lng.toFixed(2)}`].some((n) => HIDDEN.has(n));

// Road numbers, in the kinds of the style's icons: the number, and how many
// pixels right of and below the middle of the picture it is.
const SHIELDS = {
  road: [
    ["CR 618", -1068, -681],
    ["CR 697", -1069, 206.5],
    ["CR 507", -1016, 233],
    ["CR 622", -994.5, -528.5],
    ["CR 601", -939.5, -652],
    ["CR 507", -871.5, -342.5],
    ["CR 120", -840, -523],
    ["CR 67", -775.5, -674.5],
    ["CR 55", -637.5, -506.5],
    ["CR 681", -418.5, 116],
    ["CR 39", -286, -531],
    ["CR 29", -67, -414],
  ],
  "us-highway": [
    ["1", -982, 433.5],
    ["1", -802, 372],
    ["46", -582, -713],
    ["1", -525, 269.5],
    ["1", -447, 141.5],
    ["1", -395.5, 40],
    ["1", -332.5, -65.5],
    ["46", -286.5, -499],
    ["1", -130, -465],
    ["1", -17.5, -579],
    ["9W", 75, -655],
    ["1", 630.5, -631.5],
  ],
  "us-interstate": [
    ["95", -1058, 597],
    ["280", -992.5, 302],
    ["78", -933, 644.5],
    ["95", -890.5, 381],
    ["95", -875.5, 282],
    ["95", -791.5, 102.5],
    ["95", -693, 198.5],
    ["95", -591.5, -149.5],
    ["78", -544.5, 602],
    ["80", -524, -700.5],
    ["95", -508.5, 47.5],
    ["95", -431.5, -264.5],
    ["95", -342.5, -210.5],
    ["95", -289.5, -400.5],
    ["278", 96, 546.5],
    ["87", 233.5, -349.5],
    ["278", 248, 422],
    ["87", 284.5, -177],
    ["95", 294, -476],
    ["87", 317, -578.5],
    ["495", 369.5, 424],
    ["87", 371.5, -670.5],
    ["278", 403, -208],
    ["95", 421, -470],
    ["278", 426, 319],
    ["495", 556, 403.5],
    ["278", 559.5, -315],
    ["95", 604, -402],
    ["495", 739.5, 326],
    ["678", 766.5, 157],
    ["678", 783.5, 346],
    ["495", 881, 327],
    ["678", 901, 617.5],
    ["295", 1065.5, -27],
    ["495", 1075, 323.5],
  ],
  "us-state": [
    ["21", -1089, 101],
    ["3", -1087, -428],
    ["7", -1063, -9.5],
    ["21", -971, -262.5],
    ["3", -916, -324],
    ["21", -894, -408.5],
    ["17", -864, -186.5],
    ["17", -760, -279.5],
    ["3", -751, -212.5],
    ["7", -749, 273],
    ["440", -693, 455],
    ["7", -624.5, 334],
    ["3", -611.5, -182],
    ["17", -565.5, -580],
    ["3", -422, 63],
    ["495", -359.5, 78.5],
    ["FDR", -262.5, 616.5],
    ["9A", -214.5, 245],
    ["93", -168, -535.5],
    ["FDR", -120.5, 563.5],
    ["93", -78, -712],
    ["9A", -64, -50.5],
    ["4", -20.5, -624.5],
    ["9A", 125.5, -399.5],
    ["FDR", 131.5, 106],
    ["HRD", 214.5, -233.5],
    ["9A", 253, -704],
    ["25", 382, 318],
    ["GCP", 403, 119],
    ["JR", 564.5, 663.5],
    ["BR", 566, -394.5],
    ["25", 571, 374],
    ["BR", 577, -592],
    ["BR", 579.5, -694.5],
    ["Pe", 619.5, -568],
    ["GCP", 700.5, 252],
    ["JR", 725, 577],
    ["Pe", 735, -576.5],
    ["HR", 774.5, -391.5],
    ["GCP", 776, 434],
    ["HR", 822, -582],
    ["HR", 888, -683.5],
    ["25", 898, 583.5],
    ["GCP", 906, 516],
    ["CI", 908, -35],
    ["25", 1094, 196],
  ],
};

// River names, and the lines they run along, in the same pixels.
const RIVERS = [
  [
    "Hudson River",
    [
      [-13, -236],
      [75, -432],
    ],
  ],
  [
    "Hudson River",
    [
      [-291.5, 357.5],
      [-237.5, 137.5],
    ],
  ],
  [
    "Passaic River",
    [
      [-865, -744],
      [-846, -714],
      [-836, -683],
      [-827, -653],
      [-813, -628],
    ],
  ],
  [
    "Passaic River",
    [
      [-1022, 376],
      [-1008, 351],
      [-987, 330],
      [-959, 319],
      [-932, 317],
    ],
  ],
];

// Small parks and cemeteries that the live map leaves out, by their ids in the tiles.
const HIDDEN_LAND = [281027722, 419148652, 961717962, 7962716692, 8890199812, 12763624182];

const HIDDEN_LAYERS = /^(highway-shield|building|landcover-sand|water-name)/;

const FONTS = {
  "Noto Sans Regular": ["Roboto Regular", "400-normal"],
  "Noto Sans Bold": ["Roboto Medium", "500-normal"],
  "Noto Sans Italic": ["Roboto Italic", "400-italic"],
};

const scaled = (size, by) =>
  typeof size === "number" ? size * by : { ...size, stops: size.stops.map(([zoom, s]) => [zoom, s * by]) };

// places and outside are GeoJSON. toLngLat turns pixels from the middle into a
// position. origin is where the tiles and fonts are served.
export function pictureStyle(bright, { origin, places, outside, toLngLat }) {
  const { version, layers } = structuredClone(bright);
  const layer = (id) => layers.find((l) => l.id === id);
  for (const { layout } of layers) {
    if (!layout?.["text-font"]) continue;
    layout["text-font"] = layout["text-font"].map((font) => FONTS[font][0]);
    layout["text-size"] = scaled(layout["text-size"], 0.96);
  }

  // Parks and water from the tiles for the next zoom, which have small ones. The
  // waves stay, as they'd be twice the size.
  for (const l of layers) {
    if (["landcover", "park", "water"].includes(l["source-layer"]) && l.id !== "water-pattern") l.source = "finer";
  }

  for (const id of ["landcover-grass", "landuse-cemetery"])
    layer(id).filter = ["all", layer(id).filter, ["!in", "$id", ...HIDDEN_LAND]];
  layer("landuse-residential").filter = ["==", "class", "residential"];

  // Nature reserves, which the open style leaves out.
  const reserve = { source: "openmaptiles", "source-layer": "park", filter: ["==", "class", "nature_reserve"] };
  layers.splice(layers.indexOf(layer("landcover-grass-park")), 0, {
    ...reserve,
    id: "reserve",
    type: "fill",
    paint: { "fill-color": "#d8e8c8", "fill-opacity": 0.2 },
  });
  layers.splice(layers.indexOf(layer("water-offset")), 0, {
    ...reserve,
    id: "reserve-edge",
    type: "line",
    paint: { "line-color": "#95c477", "line-width": 1, "line-dasharray": [4, 3] },
  });

  // Ramps, about as wide as the streets they lead to.
  for (const l of layers.filter(({ id }) => /^(highway|bridge)-(motorway-)?link/.test(id))) {
    l.minzoom = 11;
    l.paint["line-width"] = l.id.endsWith("casing") ? 5 : 3.4;
  }

  // Names. All of the ones chosen show, so none depends on what fits.
  const NAME = "{name:latin}";
  const always = { "text-allow-overlap": true, "icon-allow-overlap": true };
  for (const id of ["place-other", "place-village", "place-town", "place-city", "place-city-capital"]) {
    const { layout } = layer(id);
    layer(id).source = "places";
    delete layer(id)["source-layer"];
    Object.assign(layout, always, { "text-field": NAME, "text-line-height": 1.58, "text-offset": [0, -0.17] });
  }

  layer("place-other").layout["text-max-width"] = 9.2;
  for (const id of ["place-city", "place-city-capital"]) layer(id).layout["text-font"] = ["Roboto Medium"];

  Object.assign(layer("waterway-name"), { source: "rivers", minzoom: 0, filter: ["has", "name"] });
  delete layer("waterway-name")["source-layer"];
  Object.assign(layer("waterway-name").layout, always, {
    "text-field": "{name}",
    "symbol-placement": "line-center",
    "text-max-angle": 90,
  });

  // Road numbers.
  const shields = Object.entries(SHIELDS).flatMap(([kind, list]) =>
    list.map(([ref, ...at]) => ({
      type: "Feature",
      properties: { ref, icon: `${kind}_${ref.length}` },
      geometry: { type: "Point", coordinates: toLngLat(at) },
    })),
  );
  const rivers = RIVERS.map(([name, line]) => ({
    type: "Feature",
    properties: { name },
    geometry: { type: "LineString", coordinates: line.map(toLngLat) },
  }));
  const kept = layers.filter((l) => !HIDDEN_LAYERS.test(l.id));
  kept.splice(
    kept.findIndex((l) => l.id === "airport-label-major"),
    0,
    {
      id: "shields",
      type: "symbol",
      source: "shields",
      layout: {
        ...always,
        "icon-image": "{icon}",
        "text-field": "{ref}",
        "text-font": ["Roboto Medium"],
        "text-size": 9.75,
        "text-offset": [0, -0.15],
      },
      paint: { "icon-translate": [0, 0.5], "text-translate": [0, 0.5] },
    },
  );

  // The same as in CityMap.jsx.
  kept.push(
    { id: "outside", type: "fill", source: "outside", paint: { "fill-color": "#333", "fill-opacity": 0.35 } },
    { id: "outside-edge", type: "line", source: "outside", paint: { "line-color": "#666", "line-width": 1 } },
  );
  return {
    version,
    "font-faces": Object.fromEntries(
      Object.values(FONTS).map(([name, file]) => [name, `${origin}/fonts/roboto-latin-${file}.woff2`]),
    ),
    sources: {
      openmaptiles: { type: "vector", tiles: [`${origin}/tiles/{z}/{x}/{y}`], minzoom: 11, maxzoom: 14 },
      finer: { type: "vector", tiles: [`${origin}/tiles/{z}/{x}/{y}`], minzoom: 11, maxzoom: 14 },
      places: { type: "geojson", data: places },
      rivers: { type: "geojson", data: { type: "FeatureCollection", features: rivers } },
      shields: { type: "geojson", data: { type: "FeatureCollection", features: shields } },
      outside: { type: "geojson", data: outside },
    },
    layers: kept,
  };
}
