// Draws the still pictures of the map that the home page opens with
// (docs/designs/still-map.md), in src/assets. They look like the live map's
// first view, but nothing in them comes from its provider, whose terms allow
// stored images only with a paid plan: the tiles are made here from
// OpenStreetMap's data, and the style is the open OSM Bright, adjusted in
// map-picture-style.mjs.
//
// Run from the client folder, on a Mac with an Apple chip, after bun install:
//     node scripts/make-map-picture.mjs
// It needs Google Chrome (CHROME says where, if not in the usual place), and
// cwebp (brew install webp). It downloads about 1.7 GB the first time, to
// node_modules/.cache, which git ignores. While trying things, --out=<folder>
// writes the pictures somewhere else, --png saves them uncompressed instead,
// which is much faster, and --only=map-phone makes just that one.
//
// The pictures are committed; run this again only to change how they look or
// to catch up with new data. For new data, delete nyc.mbtiles and
// downloads/NewYork.osm.pbf in that cache folder first.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
// Both come with MapLibre.
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { isShown, pictureStyle } from "./map-picture-style.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const option = (name) =>
  process.argv.find((a) => a.startsWith(`--${name}`))?.split("=")[1] ?? (process.argv.includes(`--${name}`) || null);
const CACHE = here("../node_modules/.cache/map-picture");
const OUT = resolve(option("out") ?? here("../src/assets"));
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

// The same view as the live map's first one (CityMap.jsx, data/city.js).
const CENTER = [40.7831, -73.9712];
const ZOOM = 12;

// width and height are CSS pixels, and scale is image pixels to each. Phones
// have sharp screens; other screens may not, and get a smaller file. avif and
// webp are the quality of each, out of 100; WebP is for browsers without AVIF, and
// at the sharp desktop size it would smear, so they get the ordinary one.
const PICTURES = [
  { name: "map-phone", width: 480, height: 960, scale: 2, avif: 58, webp: 39 },
  { name: "map-desktop", width: 2200, height: 1440, scale: 1, avif: 50, webp: 46 },
  { name: "map-desktop-2x", width: 2200, height: 1440, scale: 2, avif: 39 },
];

// ---- What it's made from, all under open licenses (see the design) ----

const PLANETILER = "https://github.com/onthegomap/planetiler/releases/download/v0.11.2/planetiler_darwin_arm64.tar.gz";
const PLANETILER_SHA256 = "941df3419485964480fb0e7f6899da4cac45cdae106c104e48e13589be1bc60e";
const LIBAVIF = "https://github.com/AOMediaCodec/libavif/releases/download/v1.4.2/macOS-artifacts.zip";
const LIBAVIF_SHA256 = "41f9a3db7b7697aa4f9c83d5e07a1b2e00f28f23676d3f27698eef766689a6b6";
const ROBOTO = "https://registry.npmjs.org/@fontsource/roboto/-/roboto-5.3.1.tgz";
const ROBOTO_SHA256 = "d46077283a3cb59a489a1693d073c872b9a2dfb67ae4b0d8c996ab225d3677dd";
// New York and New Jersey around it. The site keeps only the newest file, so
// this can't be pinned; the script says which one it used.
const OSM_DATA = "https://download.bbbike.org/osm/bbbike/NewYork/NewYork.osm.pbf";
const BOUNDS = "-74.36,40.48,-73.67,40.96";
const BRIGHT =
  "https://raw.githubusercontent.com/openmaptiles/osm-bright-gl-style/563b249f7ae71528b1f1e327cb9c019d0dda4c50";
const ICONS = [
  "airport_11",
  "wave",
  "road_5",
  "road_6",
  "us-highway_1",
  "us-highway_2",
  "us-interstate_2",
  "us-interstate_3",
  "us-state_1",
  "us-state_2",
  "us-state_3",
];

const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const run = (command, args) => execFileSync(command, args, { stdio: ["ignore", "ignore", "inherit"], cwd: CACHE });

function download(url, file, hash) {
  const path = join(CACHE, file);
  if (!existsSync(path)) {
    console.log("Downloading", url);
    run("curl", ["-sSfLR", "--create-dirs", "-o", `${path}.part`, url]);
    renameSync(`${path}.part`, path);
  }
  if (hash && sha256(path) !== hash) throw new Error(`${path} isn't the file expected from ${url}`);
  return path;
}

mkdirSync(CACHE, { recursive: true });
const style = JSON.parse(readFileSync(download(`${BRIGHT}/style.json`, "style/style.json")));
for (const icon of ICONS) download(`${BRIGHT}/icons/${icon}.svg`, `style/${icon}.svg`);
const roboto = download(ROBOTO, "downloads/roboto-5.3.1.tgz", ROBOTO_SHA256);
if (!existsSync(join(CACHE, "roboto/package"))) {
  mkdirSync(join(CACHE, "roboto"), { recursive: true });
  run("tar", ["xzf", roboto, "-C", "roboto"]);
}
const libavif = download(LIBAVIF, "downloads/libavif-mac.zip", LIBAVIF_SHA256);
if (!existsSync(join(CACHE, "libavif/avifenc"))) run("unzip", ["-oq", libavif, "-d", "libavif"]);
if (!existsSync(join(CACHE, "nyc.mbtiles"))) {
  const planetiler = download(PLANETILER, "downloads/planetiler_darwin_arm64.tar.gz", PLANETILER_SHA256);
  mkdirSync(join(CACHE, "planetiler"), { recursive: true });
  run("tar", ["xzf", planetiler, "-C", "planetiler"]);
  const data = download(OSM_DATA, "downloads/NewYork.osm.pbf");
  console.log("Making the tiles from", data, sha256(data), statSync(data).mtime.toISOString());
  run("./planetiler/planetiler", [
    "-Xmx3g",
    "--download",
    "--download-dir=downloads",
    `--osm-path=${data}`,
    `--bounds=${BOUNDS}`,
    "--minzoom=11",
    "--maxzoom=14",
    "--output=part.mbtiles",
    "--force",
  ]);
  renameSync(join(CACHE, "part.mbtiles"), join(CACHE, "nyc.mbtiles"));
}

// ---- Drawing it with MapLibre, in Chrome ----

const lngLat = ([lat, lng]) => [lng, lat];
const outline = JSON.parse(readFileSync(here("../src/data/city-outline.json"))).rings;
// The same as in CityMap.jsx: everything outside the city, greyed out.
const WORLD = [
  [-85, -180],
  [-85, 180],
  [85, 180],
  [85, -180],
];
const outside = {
  type: "Feature",
  properties: {},
  geometry: { type: "Polygon", coordinates: [WORLD, ...outline].map((ring) => ring.map(lngLat)) },
};

const mercator = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
// Pixels right of and below the picture's middle, to a position.
const toLngLat = ([x, y]) => {
  const world = 512 * 2 ** ZOOM;
  const north = mercator(CENTER[0]) - (y / world) * 2 * Math.PI;
  return [CENTER[1] + (x / world) * 360, ((2 * Math.atan(Math.exp(north)) - Math.PI / 2) * 180) / Math.PI];
};

const tiles = new DatabaseSync(join(CACHE, "nyc.mbtiles"), { readOnly: true });
const readTile = tiles.prepare("select tile_data from tiles where zoom_level = ? and tile_column = ? and tile_row = ?");

// The names, from the tiles for zoom 14: those for 12 have no neighborhoods.
function readPlaces() {
  const places = new Map();
  for (const { x, row, data } of tiles
    .prepare("select tile_column x, tile_row row, tile_data data from tiles where zoom_level = 14")
    .all()) {
    const layer = new VectorTile(new PbfReader(gunzipSync(data))).layers.place;
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const place = layer.feature(i).toGeoJSON(x, 2 ** 14 - 1 - row, 14);
      // Near a tile's edge, a place is in both tiles.
      if (isShown(place.properties, place.geometry.coordinates))
        places.set(JSON.stringify([place.properties.name, place.geometry.coordinates.map((c) => c.toFixed(3))]), place);
    }
  }
  return { type: "FeatureCollection", features: [...places.values()] };
}

const drawPage = ({ width, height, scale }) => `<!doctype html>
<link rel="stylesheet" href="/maplibre/maplibre-gl.css">
<body style="margin:0"><div id="map" style="width:${width}px;height:${height}px"></div>
<script type="module">
  import { Map, setWorkerUrl } from "/maplibre/maplibre-gl.mjs";
  setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
  const fail = (e) => fetch("/failed", { method: "POST", body: String(e?.error?.message ?? e?.message ?? e) });
  addEventListener("error", fail);
  addEventListener("unhandledrejection", (e) => fail(e.reason));
  const { style, icons } = await (await fetch("/style.json")).json();
  // The icons, at the picture's own sharpness.
  const images = {};
  for (const [name, svg] of Object.entries(icons)) {
    const image = new Image();
    image.src = "data:image/svg+xml;base64," + btoa(svg);
    await image.decode();
    const canvas = new OffscreenCanvas(Math.round(image.width * ${scale}), Math.round(image.height * ${scale}));
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    images[name] = context.getImageData(0, 0, canvas.width, canvas.height);
  }
  const map = new Map({
    container: "map", style: { ...style, sources: {}, layers: [] }, center: ${JSON.stringify(lngLat(CENTER))}, zoom: ${ZOOM}, pixelRatio: ${scale},
    maxCanvasSize: [8192, 8192], canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    interactive: false, attributionControl: false, fadeDuration: 0,
  });
  map.on("error", fail);
  map.once("load", () => {
    for (const [id, image] of Object.entries(images)) map.addImage(id, image, { pixelRatio: ${scale} });
    for (const [id, source] of Object.entries(style.sources)) map.addSource(id, source);
    // Half the size makes it use the tiles for the next zoom.
    map.getSource("finer").tileSize = 256;
    for (const layer of style.layers) map.addLayer(layer);
    map.once("idle", () => map.getCanvas().toBlob((png) => fetch("/picture", { method: "POST", body: png })));
  });
</script>`;

const icons = Object.fromEntries(ICONS.map((name) => [name, readFileSync(join(CACHE, `style/${name}.svg`), "utf8")]));
const places = readPlaces();
const TYPES = { mjs: "text/javascript", css: "text/css", woff2: "font/woff2", json: "application/json" };

function draw(picture) {
  return new Promise((drawn, reject) => {
    const profile = mkdtempSync(join(tmpdir(), "map-picture-"));
    let chrome;
    const server = createServer((req, res) => {
      const { pathname } = new URL(req.url, "http://localhost");
      const [, folder, ...rest] = pathname.split("/");
      const send = (body, type, headers) => res.writeHead(200, { "Content-Type": type, ...headers }).end(body);
      if (req.method === "POST") {
        const parts = [];
        req
          .on("data", (part) => parts.push(part))
          .on("end", () => {
            res.end();
            const body = Buffer.concat(parts);
            done(folder === "picture" ? null : new Error(body.toString()), body);
          });
      } else if (pathname === "/") send(drawPage(picture), "text/html");
      else if (pathname === "/style.json") {
        const origin = `http://127.0.0.1:${server.address().port}`;
        send(JSON.stringify({ style: pictureStyle(style, { origin, places, outside, toLngLat }), icons }), TYPES.json);
      } else if (folder === "tiles") {
        const [z, x, y] = rest.map((n) => parseInt(n));
        const tile = readTile.get(z, x, 2 ** z - 1 - y);
        if (tile) send(tile.tile_data, "application/x-protobuf", { "Content-Encoding": "gzip" });
        else res.writeHead(204).end();
      } else if (folder === "maplibre")
        send(readFileSync(here(`../node_modules/maplibre-gl/dist/${rest[0]}`)), TYPES[rest[0].split(".").pop()]);
      else if (folder === "fonts") send(readFileSync(join(CACHE, `roboto/package/files/${rest[0]}`)), TYPES.woff2);
      else res.writeHead(404).end();
    });
    const timer = setTimeout(() => done(new Error("Chrome drew nothing in 20 seconds")), 20_000);
    function done(error, png) {
      clearTimeout(timer);
      server.close();
      chrome.once("exit", () => rmSync(profile, { recursive: true, force: true, maxRetries: 5 }));
      chrome.kill();
      if (error) reject(error);
      else drawn(png);
    }
    server.listen(0, "127.0.0.1", () => {
      const args = [
        "--headless=new",
        "--no-first-run",
        `--user-data-dir=${profile}`,
        `--window-size=${picture.width},${picture.height}`,
      ];
      chrome = spawn(CHROME, [...args, `http://127.0.0.1:${server.address().port}/`], { stdio: "ignore" });
    });
  });
}

// ---- Saving it ----

const only = option("only");
mkdirSync(OUT, { recursive: true });
for (const picture of PICTURES.filter((p) => !only || p.name === only)) {
  const png = join(CACHE, `${picture.name}.png`);
  writeFileSync(png, await draw(picture));
  if (option("png")) {
    copyFileSync(png, join(OUT, `${picture.name}.png`));
    continue;
  }
  const files = [join(OUT, `${picture.name}.avif`)];
  // 444 keeps color at full resolution, without which thin orange lines go olive.
  run("./libavif/avifenc", [
    "-s",
    "1",
    "-y",
    "444",
    "-d",
    "8",
    "-a",
    "tune=iq",
    "-q",
    `${picture.avif}`,
    png,
    files[0],
  ]);
  if (picture.webp) {
    files.push(join(OUT, `${picture.name}.webp`));
    run("cwebp", ["-quiet", "-m", "6", "-sharp_yuv", "-q", `${picture.webp}`, png, "-o", files[1]]);
  }
  console.log(files.map((f) => `${f} ${Math.round(statSync(f).size / 1024)} KiB`).join("\n"));
}
