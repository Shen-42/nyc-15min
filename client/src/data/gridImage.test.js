import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gridImage } from "./gridImage";

const META = { origin: [40.5, -74.2], step: [0.001, 0.001] };
const SIZE = 40;
const VIEW = { south: 40.5, west: -74.2, north: 40.54, east: -74.16 };
const LAND = [
  [
    [40.5, -74.2],
    [40.54, -74.2],
    [40.54, -74.16],
    [40.5, -74.16],
  ],
];

// A square of the city, 40 by 40 grid squares, each with the value valueAt(col, row).
function city(valueAt) {
  const cells = [];
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) cells.push([0, 0, valueAt(col, row), 0, col, row]);
  }
  return cells;
}

// jsdom has no canvas. This one keeps the pixels put on it, before the cut to the shoreline.
let drawn;
beforeEach(() => {
  const ctx = {
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: (image) => (drawn = image),
  };
  for (const name of ["beginPath", "moveTo", "lineTo", "closePath", "clip", "drawImage", "fill"]) ctx[name] = () => {};
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx);
});
afterEach(() => vi.restoreAllMocks());

function draw(valueAt, options) {
  const image = gridImage({
    cells: city(valueAt),
    meta: META,
    view: VIEW,
    land: LAND,
    valueFor: (cell) => cell[2],
    colorFor: (value) => [value, 0, 200, 1],
    sigma: 1.2,
    ...options,
  });
  const [[south, west], [north, east]] = image.bounds;
  // [r, g, b, alpha] at the middle of a grid square. Latitude is close enough to even over 4 km.
  return (col, row) => {
    const x = Math.floor(((-74.2 + (col + 0.5) * 0.001 - west) / (east - west)) * drawn.width);
    const y = Math.floor(((north - (40.5 + (row + 0.5) * 0.001)) / (north - south)) * drawn.height);
    return [...drawn.data.slice((y * drawn.width + x) * 4, (y * drawn.width + x) * 4 + 4)];
  };
}

describe("the score map's image", () => {
  it.each([true, false])("keeps an even score's color, up to the edge (fill: %s)", (fill) => {
    const at = draw(() => 80, { fill });
    expect(at(20, 20)).toEqual([80, 0, 200, 255]);
    expect(at(0, 20)).toEqual([80, 0, 200, 255]);
  });

  it("blends evenly between two sides, with north at the top", () => {
    const at = draw((col, row) => (row < 20 ? 0 : 100), { fill: true });
    expect(at(20, 5)[0]).toBe(0);
    expect(at(20, 35)[0]).toBe(100);
    const [below, above] = [at(20, 19)[0], at(20, 20)[0]];
    expect(below).toBeGreaterThan(20);
    expect(above).toBeLessThan(80);
    expect(Math.abs(below + above - 100)).toBeLessThanOrEqual(6);
  });

  it("fills a park from the blocks around it, or leaves it clear", () => {
    const park = (col, row) => (Math.hypot(col - 20, row - 20) < 7 ? null : 60);
    expect(draw(park, { fill: true })(20, 20)).toEqual([60, 0, 200, 255]);
    expect(draw(park, { fill: false })(20, 20)[3]).toBe(0);
  });

  it("leaves a value with no color clear, and fades by the color's alpha", () => {
    const colorFor = (value) => (value < 0.1 ? null : [184, 74, 0, 0.5]);
    const at = draw((col) => (col < 20 ? 0 : 1), { colorFor });
    expect(at(5, 20)[3]).toBe(0);
    expect(at(35, 20)).toEqual([184, 74, 0, 128]);
  });
});
