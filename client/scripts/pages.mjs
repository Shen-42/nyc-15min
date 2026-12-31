// The pages that can be read without JavaScript: how-it-works.html and
// borough-gaps.html, and the findings in index.html. Vite writes them with each
// build (vite.config.js). Every figure about the city comes from the grid data
// (public/grid/index.json, made by fetch-grid.mjs), so a new month's data
// changes them all.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CATEGORIES } from "../src/data/categories.js";
import { formatDay, formatShare } from "../src/data/format.js";
import { DEFAULT_WEIGHTS } from "../src/data/profiles.js";

const SITE = "https://www.nyc15min.com/";
const NAME = "NYC 15-Minute City Explorer";

const BOROUGHS = [
  { slug: "manhattan", name: "Manhattan" },
  { slug: "brooklyn", name: "Brooklyn" },
  { slug: "queens", name: "Queens" },
  { slug: "bronx", name: "The Bronx" },
  { slug: "staten-island", name: "Staten Island" },
];

// How many of the nearest places of each kind count, as in server/scoring.py.
const PLACES_COUNTED = { grocery: 5, subway: 3, pharmacy: 3, clinic: 2, park: 2, school: 2 };

const number = (n) => n.toLocaleString("en-US");

// The boroughs' rows, and the whole city's.
function countRows(gaps) {
  const rows = BOROUGHS.map(({ name, slug }) => ({ name, ...gaps.boroughs[slug] }));
  const total = (key) => rows.reduce((sum, row) => sum + row[key], 0);
  const city = { name: "New York City", blocks: total("blocks") };
  for (const { id } of CATEGORIES) city[id] = total(id);
  return { rows, city };
}

const shareOf = (row, id) => `${formatShare(row[id], row.blocks)} (${number(row[id])} of ${number(row.blocks)})`;

// "Staten Island has the largest share of blocks with no park ...".
function finding({ rows, city }, { id, one }) {
  const sorted = [...rows].sort((a, b) => b[id] / b.blocks - a[id] / a.blocks);
  const [most, least] = [sorted[0], sorted.at(-1)];
  return `${most.name} has the largest share of blocks with no ${one} within a 15-minute walk: ${shareOf(most, id)}.
        ${least.name} has the smallest: ${shareOf(least, id).toLowerCase()}. Across the city it is ${shareOf(city, id).toLowerCase()}.`;
}

function findings(gaps) {
  const counts = countRows(gaps);
  return `${CATEGORIES.slice(0, 2)
    .map((category) => `<p>${finding(counts, category)}</p>`)
    .join("\n        ")}
        <p>
          A block here is a square 100 meters on a side. Blocks mostly in parks, cemeteries, golf courses, nature
          areas, airports, or prisons are left out, and so are a few islands, such as Governors Island. These are shares of land, not of residents. OpenStreetMap misses some places, so some of these blocks may have one. Counted ${formatDay(gaps.built)}.
        </p>`;
}

function table(caption, { rows, city }, cell) {
  return `<div class="table" role="region" aria-label="${caption}" tabindex="0">
        <table>
          <caption>${caption}</caption>
          <thead>
            <tr><th scope="col">Borough</th>${CATEGORIES.map((c) => `<th scope="col">${c.label}</th>`).join("")}</tr>
          </thead>
          <tbody>
            ${[...rows, city]
              .map(
                (row) =>
                  `<tr><th scope="row">${row.name}</th>${CATEGORIES.map((c) => `<td>${cell(row, c.id)}</td>`).join("")}</tr>`,
              )
              .join("\n            ")}
          </tbody>
        </table>
      </div>`;
}

// data is the page's schema.org description. It repeats only what the page shows.
function page({ file, title, description, data, body }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
    <meta name="description" content="${description}" />
    <link rel="canonical" href="${SITE}${file}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${NAME}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:url" content="${SITE}${file}" />
    <meta property="og:image" content="${SITE}share-image.jpg" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", ...data, url: SITE + file })}</script>
    <style>
      body {
        margin: 0;
        padding: 24px 16px 48px;
        background: #ffffff;
        color: #1f2430;
        font: 16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      }
      main { max-width: 680px; margin: 0 auto; }
      h1 { font-size: 1.6rem; line-height: 1.25; margin: 0 0 4px; }
      h2 { font-size: 1.15rem; margin: 28px 0 6px; }
      p, ul, ol { margin: 0 0 10px; }
      li { margin-bottom: 4px; }
      .muted { color: #5a6172; }
      a { color: #0067a5; }
      .table { overflow-x: auto; margin: 16px 0; }
      table { border-collapse: collapse; font-size: 0.9rem; font-variant-numeric: tabular-nums; }
      caption { text-align: left; font-weight: 700; padding-bottom: 6px; }
      th, td { padding: 6px 10px 6px 0; border-bottom: 1px solid #d9dce3; text-align: right; white-space: nowrap; }
      th:first-child { text-align: left; }
    </style>
  </head>
  <body>
    <main>
      <p><a href="/">← Back to the map</a></p>
      ${body}
    </main>
  </body>
</html>
`;
}

const DATASET = {
  name: "Places within a 15-minute walk in New York City, by 100-meter square",
  description:
    "For every 100-meter square of New York City near a street or path, except on a few islands, such as Governors Island: a score for each of six kinds of places within a 15-minute walk (groceries, subway stations, pharmacies, doctors, parks, and schools), and which kinds are out of reach.",
};
const ODBL = "https://opendatacommons.org/licenses/odbl/";

function boroughGaps({ gaps, files }) {
  const counts = countRows(gaps);
  const day = formatDay(gaps.built);
  return page({
    file: "borough-gaps.html",
    title: "NYC Walkability by Borough: Groceries, Subway, and Parks",
    description: `How much of each New York City borough has no grocery store, subway station, pharmacy, doctor, park, or school within a 15-minute walk. Counted ${day}.`,
    data: {
      "@type": "Dataset",
      ...DATASET,
      dateModified: gaps.built,
      spatialCoverage: "New York City",
      license: ODBL,
      isAccessibleForFree: true,
      distribution: ["index.json", ...BOROUGHS.map(({ slug }) => files[slug])].map((path) => ({
        "@type": "DataDownload",
        encodingFormat: "application/json",
        contentUrl: `${SITE}grid/${path}`,
      })),
    },
    body: `<h1>What each borough is missing within a 15-minute walk</h1>
      <p class="muted">Counted ${day} from OpenStreetMap data. The count is redone every month.</p>
      <p>${finding(counts, CATEGORIES[0])}</p>
      <p>
        A block here is a square 100 meters on a side. Blocks mostly in parks, cemeteries, golf courses,
        nature areas, airports, or prisons are left out, and so are a few islands, such as Governors Island. <strong>These are shares of land, not of residents.</strong> A block with a tower counts the
        same as a block with one house.
      </p>
      ${table("Share of blocks with none within a 15-minute walk", counts, (row, id) => formatShare(row[id], row.blocks))}
      ${table("Number of blocks with none within a 15-minute walk", counts, (row, id) => number(row[id]))}
      <p>Blocks counted: ${[...counts.rows, counts.city].map((row) => `${row.name} ${number(row.blocks)}`).join(", ")}.</p>
      ${CATEGORIES.map(
        (category) => `<h2>No ${category.one} within a 15-minute walk</h2>
      <p>
        ${finding(counts, category)}
        <a href="/?view=gaps&amp;gap=${category.id}">See where on the map: no ${category.one} in reach</a>.
      </p>`,
      ).join("\n      ")}

      <h2>What these numbers can't tell you</h2>
      <ul>
        <li>OpenStreetMap misses some shops and clinics, so some of these blocks may have one.</li>
        <li>They count what is within a 15-minute walk at 3 mph on flat ground. They don't cover buses, bikes, or cars.</li>
        <li>Opening hours, prices, and quality are ignored.</li>
        <li>Industrial land is counted, so on some of these blocks few people live, or none.</li>
        <li>Subway stations include the Staten Island Railway.</li>
      </ul>
      <p><a href="/how-it-works.html">How the walk and the score are worked out</a></p>

      <h2>Get the data</h2>
      <p><strong>${DATASET.name}</strong></p>
      <p>${DATASET.description} Made ${day}.</p>
      <p>
        <a href="/grid/index.json">The counts on this page</a> are one JSON file. The squares are in a file for each
        borough: ${BOROUGHS.map(({ name, slug }) => `<a href="/grid/${files[slug]}">${name}</a>`).join(", ")}.
      </p>
      <p>
        The files are free to use under the <a href="${ODBL}">Open Database License</a>. They are built from data ©
        <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>. The last few versions are in
        the project's <a href="https://github.com/Shen-42/nyc-15min/releases">GitHub releases</a>.
      </p>`,
  });
}

function howItWorks({ gaps }) {
  const { city } = countRows(gaps);
  return page({
    file: "how-it-works.html",
    title: "How the NYC 15-Minute City Score Works",
    description:
      "How this free map works out what you can walk to in 15 minutes from almost any New York City address, how it scores the spot out of 100, where the data comes from, and what it can't tell you.",
    data: { "@type": "WebPage", name: "How the map and the score work" },
    body: `<h1>How the map and the score work</h1>
      <p>
        The ${NAME} is a free map of what you can walk to in New York. Click a spot in the five boroughs, or search an
        address. The map shades everywhere you can walk in 15 minutes. It lists the groceries, subway stations,
        pharmacies, doctors, parks, and schools inside that area, and gives the spot a score out of 100.
      </p>
      <p>
        A 15-minute city is one where all of these are within a 15-minute walk. The idea comes from Carlos Moreno, a
        professor at the Sorbonne, and Paris took it up in 2020.
      </p>

      <h2>How the walk is worked out</h2>
      <p>
        The map follows real streets and paths, not a circle on the map. From the nearest street point, it spreads out
        along every street at 80 meters a minute, about 3 mph, and stops at 15 minutes.
      </p>

      <h2>How the score is worked out</h2>
      <ol>
        <li>Each nearby place earns points for how close it is. It gets full points within a 3-minute walk, about half at 8 minutes, and almost none at 15.</li>
        <li>Each kind of place gets a score from its nearest few. The nearest counts most.</li>
        <li>The score is the average of the six kinds, by weight. It runs from 0 to 100.</li>
      </ol>
      <div class="table" role="region" aria-label="What counts toward the score" tabindex="0">
        <table>
          <caption>What counts toward the score</caption>
          <thead><tr><th scope="col">Kind of place</th><th scope="col">Weight</th><th scope="col">Nearest places counted</th></tr></thead>
          <tbody>
            ${CATEGORIES.map(({ id, label }) => `<tr><th scope="row">${label}</th><td>${DEFAULT_WEIGHTS[id]}</td><td>${PLACES_COUNTED[id]}</td></tr>`).join("\n            ")}
          </tbody>
        </table>
      </div>
      <p>
        These weights are the defaults. You can change how much each kind matters, or leave it out. You can also count
        only the places open at a given hour. Subway stations and schools always count, and so do places with no listed
        hours.
      </p>

      <h2>Wheelchair mode</h2>
      <p>
        Wheelchair mode moves at 48 meters a minute. Each corner with no curb ramp nearby adds 3 minutes, which is an
        estimate of the detour and not a measured value.
      </p>

      <h2>The whole city</h2>
      <p>
        The same walk is run from every 100-meter square near a street or path, except on a few islands, such as
        Governors Island.
        In the data of ${formatDay(gaps.built)}, ${number(city.blocks)} squares are left once those mostly in parks,
        cemeteries, golf courses, nature areas, airports, or prisons are taken out.
        <a href="/borough-gaps.html">See how the five boroughs compare</a>.
      </p>

      <h2>Where the data comes from</h2>
      <ul>
        <li>Streets, paths, places, and opening hours: <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, refreshed every month.</li>
        <li>Curb ramps: NYC DOT's <a href="https://data.cityofnewyork.us/d/ufzp-rrqu">Pedestrian Ramp Locations</a>.</li>
        <li>Address search: NYC Planning's GeoSearch.</li>
        <li>How points fall with distance: Yang et al. (2023), "Walkability Measurement of 15-Minute Community Life Circle in Shanghai," <i>Land</i> 12(1).</li>
        <li>Counting several places of each kind, and weighting groceries highest: Walk Score's published method. The other weights are this project's own choices.</li>
        <li>Wheelchair speed: Cooper et al. (2011) and Tolerico et al. (2007), via the <a href="https://scireproject.com/evidence/wheeled-mobility-and-seating-equipment/manual-wheelchairs/wheelchair-use/wheelchair-usage/">SCIRE Project</a>.</li>
      </ul>

      <h2>What it can't tell you</h2>
      <ul>
        <li>OpenStreetMap misses some shops and clinics, and many places have no opening hours listed.</li>
        <li>The walk assumes a steady pace on flat ground, with no waits at crossings.</li>
        <li>It doesn't know about prices, quality, or whether a place is accessible inside.</li>
        <li>Scores are estimates. Check before you rely on them.</li>
      </ul>
      <p>
        The <a href="https://github.com/Shen-42/nyc-15min/blob/main/docs/how-it-works.md">full method</a> and the
        <a href="https://github.com/Shen-42/nyc-15min">source code</a> are on GitHub.
        See also <a href="/privacy.html">privacy and terms</a>.
      </p>`,
  });
}

let root;
const readGrid = () => JSON.parse(readFileSync(join(root, "public/grid/index.json"), "utf8"));
const pages = { "how-it-works.html": howItWorks, "borough-gaps.html": boroughGaps };

export const sitePages = {
  name: "site-pages",
  configResolved(config) {
    root = config.root;
  },
  transformIndexHtml: (html) => html.replace("<!-- FINDINGS -->", () => findings(readGrid().gaps)),
  generateBundle() {
    for (const [fileName, make] of Object.entries(pages))
      this.emitFile({ type: "asset", fileName, source: make(readGrid()) });
  },
  // In development there is no build, so they're made when asked for.
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const make = pages[req.url.slice(1)];
      if (!make) return next();
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(make(readGrid()));
    });
  },
};
