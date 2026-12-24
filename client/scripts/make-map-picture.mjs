// Draws the still pictures of the map that the home page opens with
// (docs/designs/still-map.md): src/assets/map-phone.webp, map-desktop.webp and
// map-desktop-2x.webp.
// Run from the client folder, after server/scripts/get_data.py has
// downloaded the map data. It needs Google Chrome, which turns the drawing
// into a WebP (CHROME says where, if not in the usual place on a Mac):
//     node scripts/make-map-picture.mjs
//
// Everything in them comes from data this project already has: the land, the
// city's outline, and OpenStreetMap's water, parks, and streets. Nothing
// comes from the base map's provider. The pictures are committed; run this
// again only to change how they look or to catch up with new data.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SERVER = new URL("../../server/", import.meta.url);
const OUT = new URL("../src/assets/", import.meta.url);
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

// The same view as the live map's first one (CityMap.jsx, data/city.js).
const CENTER = [40.7831, -73.9712];
const ZOOM = 12;
const WORLD = 512 * 2 ** ZOOM; // MapLibre's world is 512 px wide at zoom 0

// In pixels at this zoom (about 13 m): streets shorter than the first are left
// out, and those longer than the second are drawn as avenues.
const MIN_STREET = 14;
const AVENUE = 200;
// Points of the street network this close become one, and a line that turns
// more sharply than this (in radians) ends.
const MERGE = 1.7;
const MAX_TURN = 0.6;

// width and height are CSS pixels, and scale is image pixels to each. Phones
// have sharp screens; other screens may not, and get a smaller file.
const PICTURES = [
  { file: "map-phone.webp", width: 480, height: 960, scale: 2, quality: 0.5 },
  { file: "map-desktop.webp", width: 2200, height: 1440, scale: 1, quality: 0.4 },
  { file: "map-desktop-2x.webp", width: 2200, height: 1440, scale: 2, quality: 0.25 },
];

const MAX_WIDTH = 2200;
const MAX_HEIGHT = 1440;

const COLORS = { water: "#a9cbdc", land: "#f6f2ea", park: "#cfe3bd", street: "#ffffff", avenue: "#fbe3a6", outside: "#c3c5c3", edge: "#8f9594", text: "#4a5262" };

const NAMES = [
  ["Upper West Side", 40.787, -73.9754], ["Upper East Side", 40.7736, -73.9566], ["Harlem", 40.8116, -73.9465],
  ["Midtown", 40.7549, -73.984], ["Chelsea", 40.7465, -74.0014], ["East Village", 40.7265, -73.9815],
  ["Tribeca", 40.7163, -74.0086], ["Washington Heights", 40.8417, -73.9394], ["Astoria", 40.7644, -73.9235],
  ["Long Island City", 40.7447, -73.9485], ["Sunnyside", 40.7433, -73.9196], ["Greenpoint", 40.7304, -73.9515],
  ["Williamsburg", 40.7081, -73.9571], ["Mott Haven", 40.8091, -73.9229], ["Jackson Heights", 40.7557, -73.8831],
  ["Brooklyn Heights", 40.696, -73.9933], ["Bushwick", 40.6944, -73.9213], ["Fordham", 40.8593, -73.8985],
  ["Hunts Point", 40.8126, -73.884], ["Flushing", 40.7654, -73.8174], ["Forest Hills", 40.7196, -73.8448],
];

// ---- Reading the data ----

const json = (path) => JSON.parse(readFileSync(new URL(path, SERVER)));

// The arrays in a NumPy .npz file, which is a zip of uncompressed .npy files.
function readNpz(path) {
  const zip = readFileSync(new URL(path, SERVER));
  const arrays = {};
  const end = zip.lastIndexOf("PK\x05\x06");
  let entry = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    const nameLength = zip.readUInt16LE(entry + 28);
    const name = zip.toString("utf8", entry + 46, entry + 46 + nameLength).replace(".npy", "");
    const local = zip.readUInt32LE(entry + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const npy = zip.subarray(start, start + zip.readUInt32LE(entry + 20));
    const header = 10 + npy.readUInt16LE(8);
    const type = npy.toString("latin1", 10, header).match(/'descr': '<(\w)/)[1];
    const data = npy.buffer.slice(npy.byteOffset + header, npy.byteOffset + npy.length);
    if (type === "f") arrays[name] = new Float64Array(data);
    if (type === "i" && npy.includes("<i4")) arrays[name] = new Int32Array(data);
    entry += 46 + nameLength + zip.readUInt16LE(entry + 30) + zip.readUInt16LE(entry + 32);
  }
  return arrays;
}

// ---- Drawing ----

const mercator = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
// [lat, lng] to CSS pixels right of and below the picture's middle.
const project = ([lat, lng]) => [
  ((lng - CENTER[1]) / 360) * WORLD,
  ((mercator(CENTER[0]) - mercator(lat)) / (2 * Math.PI)) * WORLD,
];

// Fewer points for the same line: none moves by more than tolerance pixels.
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points.at(-1)];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.hypot(dx, dy);
  let far = 0;
  let farthest = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = [points[i][0] - a[0], points[i][1] - a[1]];
    const off = length ? Math.abs(x * dy - y * dx) / length : Math.hypot(x, y);
    if (off > farthest) [far, farthest] = [i, off];
  }
  if (farthest <= tolerance) return [a, b];
  return [...simplify(points.slice(0, far + 1), tolerance).slice(0, -1), ...simplify(points.slice(far), tolerance)];
}

function isInsidePolygon([x, y], ring) {
  return ring.reduce((inside, [ax, ay], i) => {
    const [bx, by] = ring.at(i - 1);
    return ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !inside : inside;
  }, false);
}

// The part of a closed shape inside the box: cut along one side at a time.
function clip(ring, [left, top, right, bottom]) {
  const sides = [[0, left, 1], [0, right, -1], [1, top, 1], [1, bottom, -1]];
  return sides.reduce((points, [axis, at, sign]) => {
    const inside = (p) => (p[axis] - at) * sign >= 0;
    return points.flatMap((p, i) => {
      const before = points.at(i - 1);
      if (inside(p) === inside(before)) return inside(p) ? [p] : [];
      const t = (at - before[axis]) / (p[axis] - before[axis]);
      const cut = [before[0] + t * (p[0] - before[0]), before[1] + t * (p[1] - before[1])];
      return inside(p) ? [cut, p] : [cut];
    });
  }, ring);
}

// A path in half pixels, each point relative to the last.
function path(lines, closed) {
  let at = [0, 0];
  let d = "";
  for (const line of lines) {
    const points = line.map(([x, y]) => [Math.round(x * 2), Math.round(y * 2)]);
    const steps = [];
    let last = at;
    points.forEach((p, i) => {
      const step = [p[0] - last[0], p[1] - last[1]];
      if (i && !step[0] && !step[1]) return;
      steps.push(step);
      last = p;
    });
    if (steps.length < (closed ? 3 : 2)) continue;
    d += "m" + steps.map(([x, y]) => `${x}${y < 0 ? "" : " "}${y}`).join(" ") + (closed ? "z" : "");
    at = closed ? points[0] : last;
  }
  return d;
}

// Streets, from the walking network. In much of the city that has a line for
// each sidewalk, which at this zoom are a pixel or so apart, so points closer
// than MERGE become one. The rest is joined end to end, going as straight as
// possible, into lines as long as they go.
function readStreets(parks) {
  const graph = readNpz("data/walk_graph.npz");
  const raw = Array.from(graph.lat, (lat, i) => project([lat, graph.lng[i]]));
  const groups = [];
  const cells = new Map();
  const key = (x, y) => `${Math.floor(x / MERGE)},${Math.floor(y / MERGE)}`;
  const groupOf = raw.map(([x, y]) => {
    if (Math.abs(x) > MAX_WIDTH / 2 + 50 || Math.abs(y) > MAX_HEIGHT / 2 + 50) return -1;
    for (const dx of [-MERGE, 0, MERGE])
      for (const dy of [-MERGE, 0, MERGE])
        for (const g of cells.get(key(x + dx, y + dy)) ?? [])
          if (Math.hypot(groups[g].x / groups[g].n - x, groups[g].y / groups[g].n - y) < MERGE) {
            groups[g] = { x: groups[g].x + x, y: groups[g].y + y, n: groups[g].n + 1 };
            return g;
          }
    const k = key(x, y);
    cells.set(k, [...(cells.get(k) ?? []), groups.length]);
    return groups.push({ x, y, n: 1 }) - 1;
  });
  const at = groups.map(({ x, y, n }) => [x / n, y / n]);
  const beside = at.map(() => new Set());
  const boxed = parks.map((ring) => ({ ring, box: [0, 1].flatMap((i) => [Math.min(...ring.map((p) => p[i])), Math.max(...ring.map((p) => p[i]))]) }));
  const inPark = (p) => boxed.some(({ ring, box: [l, r, t, b] }) => p[0] > l && p[0] < r && p[1] > t && p[1] < b && isInsidePolygon(p, ring));
  graph.edge_a.forEach((a, i) => {
    const [from, to] = [groupOf[a], groupOf[graph.edge_b[i]]];
    if (from < 0 || to < 0 || from === to) return;
    if (inPark([(at[from][0] + at[to][0]) / 2, (at[from][1] + at[to][1]) / 2])) return;
    beside[from].add(to);
    beside[to].add(from);
  });
  const lines = [];
  const walk = (from) => {
    const line = [from];
    for (;;) {
      const here = line.at(-1);
      const [hx, hy] = at[here];
      const [px, py] = line.length > 1 ? at[line.at(-2)] : at[here];
      const turn = (n) => Math.abs(Math.atan2((hx - px) * (at[n][1] - hy) - (hy - py) * (at[n][0] - hx), (hx - px) * (at[n][0] - hx) + (hy - py) * (at[n][1] - hy)));
      const to = [...beside[here]].map((n) => [turn(n), n]).sort((a, b) => a[0] - b[0])[0];
      if (!to || to[0] > MAX_TURN) break;
      beside[here].delete(to[1]);
      beside[to[1]].delete(here);
      line.push(to[1]);
    }
    if (line.length > 1) lines.push(line.map((n) => at[n]));
    return line.length > 1;
  };
  // From the ends first, so a street isn't started in its middle.
  for (const ends of [1, 3, 2, 4, 5]) beside.forEach((others, n) => { if (others.size === ends) walk(n); });
  beside.forEach((others, n) => { while (others.size && walk(n)); });
  return lines;
}

const lengthOf = (line) => line.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0);
const areaOf = (ring) => Math.abs(ring.reduce((sum, p, i) => sum + ring.at(i - 1)[0] * p[1] - p[0] * ring.at(i - 1)[1], 0)) / 2;

const land = Object.values(json("geo/boroughs.json").boroughs).flat();
const outline = json("geo/city-outline.json").rings;
const parks = json("data/parks.json").filter((p) => !["prison", "airport"].includes(p.kind)).flatMap((p) => p.rings);
const lakes = json("data/water.json")
  .flatMap((w) => (w.geometry.type === "Polygon" ? [w.geometry.coordinates] : w.geometry.coordinates))
  .map((polygon) => polygon[0].map(([lng, lat]) => [lat, lng]));
const streets = readStreets(parks.map((ring) => ring.map(project)));

// Not left as an SVG: painting this many lines kept the page busy for up to 3 seconds.
function toWebp(svg, { width, height, scale, quality }) {
  const page = join(tmpdir(), "map-picture.html");
  const source = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  writeFileSync(
    page,
    `<!doctype html><body><script>
      const image = new Image();
      image.onload = () => {
        const canvas = Object.assign(document.createElement("canvas"), { width: ${width * scale}, height: ${height * scale} });
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        document.body.textContent = canvas.toDataURL("image/webp", ${quality});
      };
      image.src = "${source}";
    </script>`
  );
  const args = ["--headless=new", "--disable-gpu", "--virtual-time-budget=20000", "--dump-dom", `file://${page}`];
  const dom = execFileSync(CHROME, args, { maxBuffer: 1e9, stdio: ["ignore", "pipe", "ignore"] }).toString();
  rmSync(page);
  return Buffer.from(dom.match(/data:image\/webp;base64,([^<]+)/)[1], "base64");
}

for (const { file, width, height, scale, quality } of PICTURES) {
  const [w, h] = [width / 2, height / 2];
  const box = [-w - 4, -h - 4, w + 4, h + 4];
  const shapes = (rings, tolerance, minArea) =>
    rings.map((r) => simplify(clip(r.map(project), box), tolerance)).filter((r) => r.length > 2 && areaOf(r) >= minArea);
  const inBox = ([x, y]) => x > box[0] && x < box[2] && y > box[1] && y < box[3];
  const lines = (minimum, maximum) =>
    streets
      .filter((l) => l.some(inBox) && lengthOf(l) >= minimum && lengthOf(l) < maximum)
      .map((l) => simplify(l.slice(Math.max(0, l.findIndex(inBox) - 1), l.findLastIndex(inBox) + 2), 0.9));
  const c = COLORS;
  const labels = NAMES.map(([name, ...point]) => [name, project(point)])
    .filter(([, [x, y]]) => Math.abs(x) < w - 50 && Math.abs(y) < h - 10)
    .map(([name, [x, y]]) => `<text x="${Math.round(x * 2)}" y="${Math.round(y * 2)}">${name}</text>`)
    .join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${-width} ${-height} ${width * 2} ${height * 2}">` +
    `<path fill="${c.water}" d="M${-width}${-height}h${width * 2}v${height * 2}h${-width * 2}z"/>` +
    `<path fill="${c.land}" d="${path(shapes(land, 0.5, 2), true)}"/>` +
    `<path fill="${c.park}" d="${path(shapes(parks, 0.5, 12), true)}"/>` +
    `<path fill="${c.water}" d="${path(shapes(lakes, 0.5, 6), true)}"/>` +
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path stroke="${c.street}" stroke-width="2" d="${path(lines(MIN_STREET, AVENUE), false)}"/>` +
    `<path stroke="${c.avenue}" stroke-width="4" d="${path(lines(AVENUE, Infinity), false)}"/></g>` +
    `<path fill="${c.outside}" stroke="${c.edge}" stroke-width="2" fill-rule="evenodd" d="M${-width - 20}${-height - 20}h${width * 2 + 40}v${height * 2 + 40}h${-width * 2 - 40}zm${width + 20} ${height + 20}${path(shapes(outline, 0.5, 0), true)}"/>` +
    `<g fill="${c.text}" stroke="#fff" stroke-width="5" stroke-linejoin="round" paint-order="stroke" text-anchor="middle" font-family="system-ui,sans-serif" font-size="25">${labels}</g></svg>\n`;
  mkdirSync(OUT, { recursive: true });
  const webp = toWebp(svg, { width, height, scale, quality });
  writeFileSync(new URL(file, OUT), webp);
  console.log(file, `${Math.round(webp.length / 1024)} KiB`);
}
