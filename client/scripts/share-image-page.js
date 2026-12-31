// Draws the score map over the still picture in share-image.html, with the
// site's own code and default weights.
import "@fontsource/atkinson-hyperlegible/400.css";
import "@fontsource/atkinson-hyperlegible/700.css";
import "../src/styles/tokens.css";
import "../src/styles/base.css";
import { BOROUGHS, CITY_CENTER, CITY_ZOOM } from "../src/data/city";
import {
  HEAT_LEGEND,
  cellScore,
  combineGrids,
  heatColor,
  inPark,
  loadBoroughGrid,
  loadGridIndex,
} from "../src/data/grid";
import { gridImage } from "../src/data/gridImage";
import { loadLand } from "../src/data/land";
import { DEFAULT_WEIGHTS } from "../src/data/profiles";

const { files } = await loadGridIndex();
const grids = await Promise.all(BOROUGHS.map(({ slug }) => loadBoroughGrid(files[slug])));
const { cells, meta, water } = combineGrids(grids);
const land = await loadLand();
const { canvas, bounds } = gridImage({
  cells,
  meta,
  view: { south: 40.6, west: -74.2, north: 40.95, east: -73.75 },
  valueFor: (cell) => (inPark(cell, meta.categories) ? null : cellScore(cell, meta.categories, DEFAULT_WEIGHTS)),
  colorFor: (score) => [...heatColor(score), 1],
  sigma: 1.2,
  land: land.polygons,
  blank: water,
  fill: true,
});

// Where a position is in the picture, in pixels (Web Mercator).
const world = 512 * 2 ** CITY_ZOOM;
const mercator = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const x = (lng) => 1100 + ((lng - CITY_CENTER[1]) / 360) * world;
const y = (lat) => 720 - ((mercator(lat) - mercator(CITY_CENTER[0])) / (2 * Math.PI)) * world;
const [[south, west], [north, east]] = bounds;
Object.assign(canvas.style, {
  left: `${x(west)}px`,
  top: `${y(north)}px`,
  width: `${x(east) - x(west)}px`,
  height: `${y(south) - y(north)}px`,
});
document.querySelector(".map").append(canvas);

const stops = HEAT_LEGEND.ticks.map((tick) => `rgb(${heatColor(tick)}) ${tick}%`);
document.querySelector(".scale").style.background = `linear-gradient(to right, ${stops})`;
document.getElementById("low").textContent = HEAT_LEGEND.low;
document.getElementById("high").textContent = HEAT_LEGEND.high;
