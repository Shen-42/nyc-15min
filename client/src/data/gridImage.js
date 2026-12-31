// Turns the city grid (cards 12 and 15) into one smooth image for the map.
//
// Each grid cell is a point with a value (a score, or 1/0 for a gap). The
// value at any spot on the image is a weighted average of the nearby points,
// with weights that fall off smoothly with distance (a Gaussian, sigma in
// grid cells). Dividing by the summed weights ("normalized convolution")
// keeps edges and small holes from fading toward zero: a small park is filled
// in by its neighbors. The image is then cut to the shoreline so nothing
// spills into the rivers, and any "blank" outlines (lakes, and for the gap
// finder, parks) are cut out of it.
//
// Only the part of the city around the view is drawn (card 15): the whole
// city at full detail would be a canvas of tens of millions of pixels. Zoomed
// out, each grid square gets fewer pixels, which can't be told apart at that zoom.
//
// With fill on (the score map), cells with no value, the parks, are colored
// from the blocks around them: where the normal smoothing has no data, a much
// wider one takes over, so even the middle of Central Park gets a color that
// blends with its edges instead of a hole.

// Image pixels per grid square, at most. The browser smooths it further when zooming in.
const MAX_PIXELS_PER_CELL = 6;
// The most pixels an image may have, so drawing stays quick zoomed out.
const MAX_PIXELS = 2_500_000;
// The wide smoothing that fills parks on the score map, in grid cells. Five
// cells (500 m) reaches the middle of Central Park, 800 m across.
const FILL_SIGMA = 5;
// How many colors the scale from the lowest to the highest value is cut into.
const COLOR_STEPS = 4096;

// The map stretches an image evenly in Web Mercator, not in latitude, so
// image rows are placed by Mercator y.
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const latFromMercY = (y) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;

export function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function gaussianKernel(sigma) {
  const radius = Math.ceil(3 * sigma);
  const weights = [];
  for (let i = -radius; i <= radius; i++) weights.push(Math.exp(-(i * i) / (2 * sigma * sigma)));
  const sum = weights.reduce((a, b) => a + b, 0);
  return { radius, weights: weights.map((w) => w / sum) };
}

// A Gaussian blur, done as two 1-D passes (across, then down). Both passes add
// the two sides of the kernel together, since they have the same weights.
function blur(source, cols, rows, { radius, weights }) {
  const across = new Float32Array(source.length);
  const line = new Float32Array(cols + 2 * radius); // one row, with zeros past both ends
  for (let y = 0; y < rows; y++) {
    line.set(source.subarray(y * cols, (y + 1) * cols), radius);
    for (let x = 0; x < cols; x++) {
      const at = x + radius;
      let sum = line[at] * weights[radius];
      for (let i = 1; i <= radius; i++) sum += (line[at - i] + line[at + i]) * weights[radius + i];
      across[y * cols + x] = sum;
    }
  }
  // Down, a whole row at a time, so memory is read in order.
  const out = new Float32Array(source.length);
  const none = new Float32Array(cols); // the rows past the top and bottom
  const row = (y) => (y >= 0 && y < rows ? across.subarray(y * cols, (y + 1) * cols) : none);
  for (let y = 0; y < rows; y++) {
    const sums = out.subarray(y * cols, (y + 1) * cols);
    const middle = row(y);
    for (let x = 0; x < cols; x++) sums[x] = middle[x] * weights[radius];
    for (let i = 1; i <= radius; i++) {
      const above = row(y - i),
        below = row(y + i),
        weight = weights[radius + i];
      for (let x = 0; x < cols; x++) sums[x] += (above[x] + below[x]) * weight;
    }
  }
  return out;
}

// One row of a field at a fractional row gy, blended from the rows on either side.
function blendRows(field, cols, rows, gy, out) {
  const y0 = Math.max(0, Math.min(rows - 2, Math.floor(gy)));
  const ty = Math.min(1, Math.max(0, gy - y0));
  const i = y0 * cols;
  for (let x = 0; x < cols; x++) out[x] = field[i + x] * (1 - ty) + field[i + cols + x] * ty;
}

// colorFor for every step from low to high, worked out once, not for each of up
// to 2.5 million pixels. rgba holds each color as one number, ready to write as a pixel.
function colorTable(colorFor, low, high) {
  const bytes = new Uint8ClampedArray(COLOR_STEPS * 4);
  const alpha = new Float32Array(COLOR_STEPS);
  for (let k = 0; k < COLOR_STEPS; k++) {
    const color = colorFor(low + ((high - low) * k) / (COLOR_STEPS - 1));
    if (!color) continue; // stays clear
    alpha[k] = color[3];
    bytes.set([color[0], color[1], color[2], Math.round(color[3] * 255)], k * 4);
  }
  return { rgba: new Uint32Array(bytes.buffer), alpha, perValue: high > low ? (COLOR_STEPS - 1) / (high - low) : 0 };
}

// The first and last column and row with any squares, worked out once per
// set of cells (a new set comes when a borough's grid loads).
const edgeCache = new WeakMap();
function gridEdges(cells) {
  let edges = edgeCache.get(cells);
  if (!edges) {
    edges = { c0: Infinity, c1: -Infinity, r0: Infinity, r1: -Infinity };
    for (const cell of cells) {
      if (cell[4] < edges.c0) edges.c0 = cell[4];
      if (cell[4] > edges.c1) edges.c1 = cell[4];
      if (cell[5] < edges.r0) edges.r0 = cell[5];
      if (cell[5] > edges.r1) edges.r1 = cell[5];
    }
    edgeCache.set(cells, edges);
  }
  return edges;
}

// Returns { canvas, bounds } for the map (GridLayer.jsx), or null if no squares are in view.
//   cells: [lat, lng, scores, flags, col, row] (see grid.js); meta: the grid's meta.
//   view: { south, west, north, east }, the part of the map to draw.
//   valueFor(cell): a number, or null for "no data here" (parks).
//   colorFor(value): [r, g, b, alpha 0-1], or null to leave the spot clear.
//   sigma: how far the smoothing reaches, in grid squares.
//   land: outlines to keep, as [[lat, lng], ...]; blank: outlines to cut out.
//   fill: color squares with no value from their surroundings (see above).
export function gridImage({ cells, meta, view, valueFor, colorFor, sigma, land, blank = [], fill = false }) {
  const [originLat, originLng] = meta.origin;
  const [stepLat, stepLng] = meta.step;

  // The squares in view, plus a margin so the fade at the edges isn't cut off.
  const kernel = gaussianKernel(sigma);
  const wide = gaussianKernel(FILL_SIGMA);
  const pad = (fill ? wide : kernel).radius + 1;
  // Never past the grid's own edges: zoomed out, the area asked for runs far
  // into New Jersey and the ocean, which would only make empty work.
  const edges = gridEdges(cells);
  const c0 = Math.max(edges.c0, Math.floor((view.west - originLng) / stepLng)) - pad;
  const c1 = Math.min(edges.c1, Math.ceil((view.east - originLng) / stepLng)) + pad;
  const r0 = Math.max(edges.r0, Math.floor((view.south - originLat) / stepLat)) - pad;
  const r1 = Math.min(edges.r1, Math.ceil((view.north - originLat) / stepLat)) + pad;
  if (c1 < c0 || r1 < r0) return null;
  const cols = c1 - c0 + 1;
  const rows = r1 - r0 + 1;
  const inView = cells.filter((cell) => cell[4] >= c0 && cell[4] <= c1 && cell[5] >= r0 && cell[5] <= r1);
  if (!inView.length) return null;
  // The center of square (c0, r0), where the arrays below start.
  const lat0 = originLat + (r0 + 0.5) * stepLat;
  const lng0 = originLng + (c0 + 0.5) * stepLng;
  const pixelsPerCell = Math.max(1, Math.min(MAX_PIXELS_PER_CELL, Math.floor(Math.sqrt(MAX_PIXELS / (cols * rows)))));

  // Row 0 is the south edge here. isLand marks every grid cell; hasData
  // only those with a value, so parks (no value) can be told from water.
  const values = new Float32Array(cols * rows);
  const hasData = new Float32Array(cols * rows);
  const isLand = new Float32Array(cols * rows);
  let low = Infinity,
    high = -Infinity;
  for (const cell of inView) {
    const x = cell[4] - c0;
    const y = cell[5] - r0;
    isLand[y * cols + x] = 1;
    const value = valueFor(cell);
    if (value === null) continue;
    values[y * cols + x] = value;
    hasData[y * cols + x] = 1;
    if (value < low) low = value;
    if (value > high) high = value;
  }
  const valueSum = blur(values, cols, rows, kernel);
  const weightSum = blur(hasData, cols, rows, kernel);
  const landSum = fill ? null : blur(isLand, cols, rows, kernel);
  const wideValueSum = fill ? blur(values, cols, rows, wide) : null;
  const wideWeightSum = fill ? blur(hasData, cols, rows, wide) : null;

  const south = lat0,
    north = lat0 + (rows - 1) * stepLat;
  const west = lng0,
    east = lng0 + (cols - 1) * stepLng;
  const width = (cols - 1) * pixelsPerCell;
  const height = (rows - 1) * pixelsPerCell;
  const yNorth = mercY(north),
    ySouth = mercY(south);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(width, height);
  const pixels = new Uint32Array(image.data.buffer);
  // Every pixel's value is an average of the squares' values, so none is outside low to high.
  const { rgba, alpha, perValue } = colorTable(colorFor, low, high);
  const weightRow = new Float64Array(cols);
  const valueRow = new Float64Array(cols);
  const landRow = new Float64Array(cols);
  const wideWeightRow = new Float64Array(cols);
  const wideValueRow = new Float64Array(cols);
  for (let py = 0; py < height; py++) {
    const lat = latFromMercY(yNorth - ((py + 0.5) / height) * (yNorth - ySouth));
    const gy = (lat - lat0) / stepLat;
    blendRows(weightSum, cols, rows, gy, weightRow);
    blendRows(valueSum, cols, rows, gy, valueRow);
    if (fill) {
      blendRows(wideWeightSum, cols, rows, gy, wideWeightRow);
      blendRows(wideValueSum, cols, rows, gy, wideValueRow);
    } else {
      blendRows(landSum, cols, rows, gy, landRow);
    }
    // Between two columns every field runs in a straight line, so a pixel is
    // its start plus a share of its rise.
    for (let x = 0; x < cols - 1; x++) {
      const weight0 = weightRow[x],
        weightRise = weightRow[x + 1] - weight0;
      const value0 = valueRow[x],
        valueRise = valueRow[x + 1] - value0;
      const at = py * width + x * pixelsPerCell;
      if (fill) {
        const wideWeight0 = wideWeightRow[x],
          wideWeightRise = wideWeightRow[x + 1] - wideWeight0;
        if (wideWeight0 < 1e-4 && wideWeight0 + wideWeightRise < 1e-4) continue;
        const wideValue0 = wideValueRow[x],
          wideValueRise = wideValueRow[x + 1] - wideValue0;
        for (let k = 0; k < pixelsPerCell; k++) {
          const tx = (k + 0.5) / pixelsPerCell;
          const weight = weight0 + weightRise * tx;
          // Blend from the normal smoothing to the wide one as data runs out.
          const t = weight >= 0.3 ? 1 : smoothstep(0.05, 0.3, weight);
          let value = t > 0 ? (t * (value0 + valueRise * tx)) / weight : 0;
          if (t < 1) {
            const wideWeight = wideWeight0 + wideWeightRise * tx;
            if (wideWeight < 1e-4) continue;
            value += ((1 - t) * (wideValue0 + wideValueRise * tx)) / wideWeight;
          }
          pixels[at + k] = rgba[Math.round((value - low) * perValue)];
        }
      } else {
        if (weight0 < 0.05 && weight0 + weightRise < 0.05) continue;
        for (let k = 0; k < pixelsPerCell; k++) {
          const tx = (k + 0.5) / pixelsPerCell;
          const weight = weight0 + weightRise * tx;
          if (weight < 0.05) continue;
          const step = Math.round(((value0 + valueRise * tx) / weight - low) * perValue);
          if (!alpha[step]) continue;
          // Full color everywhere people live, right up to the shoreline (the
          // image is cut to it below). Only where most nearby land is park
          // (cells with no value), such as a highway strip running through a
          // park, does the color drop out.
          const land = landRow[x] + (landRow[x + 1] - landRow[x]) * tx;
          pixels[at + k] = rgba[step];
          image.data[(at + k) * 4 + 3] = Math.round(smoothstep(0.25, 0.4, weight / land) * alpha[step] * 255);
        }
      }
    }
  }
  ctx.putImageData(image, 0, 0);

  // Cut to the shoreline: draw the land outlines as a clipping path, then
  // the image through it. Then erase the parks and lakes.
  const clipped = document.createElement("canvas");
  clipped.width = width;
  clipped.height = height;
  const clipCtx = clipped.getContext("2d");
  // Only outlines whose bounding box overlaps the image; the city has
  // thousands. (Checking for a corner inside the image isn't enough: zoomed
  // into the middle of Queens, none of its outline's corners are in view.)
  const near = (ring) => {
    let s = Infinity,
      n = -Infinity,
      w = Infinity,
      e = -Infinity;
    for (const [lat, lng] of ring) {
      if (lat < s) s = lat;
      if (lat > n) n = lat;
      if (lng < w) w = lng;
      if (lng > e) e = lng;
    }
    return s <= north && n >= south && w <= east && e >= west;
  };
  const trace = (rings) => {
    clipCtx.beginPath();
    for (const ring of rings.filter(near)) {
      ring.forEach(([lat, lng], k) => {
        const x = ((lng - west) / (east - west)) * width;
        const y = ((yNorth - mercY(lat)) / (yNorth - ySouth)) * height;
        if (k === 0) clipCtx.moveTo(x, y);
        else clipCtx.lineTo(x, y);
      });
      // No closePath: clip and fill close each ring themselves, and in Chrome
      // each call takes longer the more is already on the path.
    }
  };
  trace(land);
  clipCtx.clip();
  clipCtx.drawImage(canvas, 0, 0);
  if (blank.length) {
    clipCtx.globalCompositeOperation = "destination-out"; // drawing erases
    trace(blank);
    clipCtx.fill("nonzero");
  }

  // The canvas itself, not a PNG of it: encoding and decoding a PNG of up
  // to 2.5 million pixels took longer than drawing it.
  return {
    canvas: clipped,
    bounds: [
      [south, west],
      [north, east],
    ],
  };
}
