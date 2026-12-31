// @vitest-environment node
// Builds the site and checks what a crawler gets: the files themselves,
// without running any JavaScript.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { build } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";

const SITE = "https://www.nyc15min.com/";
const dist = mkdtempSync(join(tmpdir(), "nyc-15min-site-"));
const read = (file) => readFileSync(join(dist, file), "utf8");
const page = (file) => new JSDOM(read(file)).window.document;
const pages = () => readdirSync(dist).filter((file) => file.endsWith(".html"));
const text = (element) => element.textContent.replace(/\s+/g, " ");
const addressOf = (file) => SITE + (file === "index.html" ? "" : file);

beforeAll(async () => {
  await build({
    root: fileURLToPath(new URL("..", import.meta.url)),
    logLevel: "error",
    build: { outDir: dist, emptyOutDir: true },
  });
}, 60_000);
afterAll(() => rmSync(dist, { recursive: true }));

it("gives every page a title, a description, and its own address as canonical", () => {
  expect(pages()).toContain("index.html");
  for (const file of pages()) {
    const { head } = page(file);
    expect(head.querySelector("title").textContent, file).not.toBe("");
    expect(head.querySelector('meta[name="description"]')?.content, file).toBeTruthy();
    expect(
      [...head.querySelectorAll('link[rel="canonical"]')].map((link) => link.href),
      file,
    ).toEqual([addressOf(file)]);
  }
});

it("lists exactly the pages there are in the sitemap that robots.txt names", () => {
  expect(read("robots.txt")).toContain(`Sitemap: ${SITE}sitemap.xml`);
  const listed = [...read("sitemap.xml").matchAll(/<loc>(.*?)<\/loc>/g)].map(([, address]) => address);
  expect(listed.sort()).toEqual(pages().map(addressOf).sort());
});

it("has the preview picture that the home page names", () => {
  const image = page("index.html").querySelector('meta[property="og:image"]').content;
  expect(readdirSync(dist)).toContain(image.replace(SITE, ""));
});

// Safari got lookbehind in 16.4. Before that, one in the main script keeps all of it from running.
it("has nothing in its main script that iOS 15 can't read", () => {
  const main = page("index.html").querySelector('script[type="module"]').src.split("/").pop();
  const style = readdirSync(join(dist, "assets")).find((file) => /^index-.*\.css$/.test(file));
  expect(read(`assets/${main}`)).not.toMatch(/\(\?<[=!]/);
  expect(read(`assets/${style}`)).not.toMatch(/@media[^{]*[<>]=?/); // (width >= 768px)
});

// Counted here from every square in the grid files, not from the totals that
// the pages are made from. A square is 9 numbers: column, row, six scores, and
// flags. Flag k is set when kind k is out of reach, and flag 6 in a park.
function countSquares() {
  const { files } = JSON.parse(read("grid/index.json"));
  const boroughs = Object.values(files).map((path) => {
    const { meta, cells } = JSON.parse(read(`grid/${path}`));
    const flags = cells.filter((_, i) => i % 9 === 8).filter((flag) => !(flag & 64));
    return {
      built: meta.built,
      name: meta.borough === "Bronx" ? "The Bronx" : meta.borough,
      blocks: flags.length,
      none: meta.categories.map((_, k) => flags.filter((flag) => flag & (1 << k)).length),
    };
  });
  const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);
  const none = boroughs[0].none.map((_, k) => sum(boroughs.map((b) => b.none[k])));
  return { boroughs, city: { name: "New York City", blocks: sum(boroughs.map((b) => b.blocks)), none } };
}

const comma = (n) => n.toLocaleString("en-US");
const percent = (part, whole) =>
  part && part / whole < 0.001 ? "Under 0.1%" : part ? `${((100 * part) / whole).toFixed(1)}%` : "0%";
const longDay = (day) => new Date(`${day}T12:00`).toLocaleDateString("en-US", { dateStyle: "long" });

it("shows each borough's shares and counts as they are in the grid data", () => {
  const { boroughs, city } = countSquares();
  const gaps = page("borough-gaps.html");
  const rows = (table) =>
    Object.fromEntries(
      [...table.querySelectorAll("tbody tr")].map((row) => [text(row.cells[0]), [...row.cells].slice(1).map(text)]),
    );
  const [shares, counts] = [...gaps.querySelectorAll("table")].map(rows);
  const all = [...boroughs, city];
  expect(shares).toEqual(Object.fromEntries(all.map((b) => [b.name, b.none.map((n) => percent(n, b.blocks))])));
  expect(counts).toEqual(Object.fromEntries(all.map((b) => [b.name, b.none.map(comma)])));
  for (const b of all) expect(text(gaps.body)).toContain(`${b.name} ${comma(b.blocks)}`);
  expect(text(page("how-it-works.html").body)).toContain(`${comma(city.blocks)} squares are left`);
});

it("says which borough has the most and least out of reach, and when that was counted", () => {
  const { boroughs, city } = countSquares();
  const kinds = ["grocery store", "subway station", "pharmacy", "doctor or clinic", "park", "school"];
  const said = (file, k) => {
    const share = (b) => `${percent(b.none[k], b.blocks)} (${comma(b.none[k])} of ${comma(b.blocks)})`;
    const sorted = boroughs.toSorted((a, b) => a.none[k] / a.blocks - b.none[k] / b.blocks);
    const [least, most] = [sorted[0], sorted.at(-1)];
    expect(text(page(file).body), file).toContain(
      `${most.name} has the largest share of blocks with no ${kinds[k]} within a 15-minute walk: ${share(most)}. ` +
        `${least.name} has the smallest: ${share(least).toLowerCase()}. Across the city it is ${share(city).toLowerCase()}.`,
    );
  };
  kinds.forEach((_, k) => said("borough-gaps.html", k));
  said("index.html", 0);
  said("index.html", 1);
  for (const file of ["index.html", "how-it-works.html", "borough-gaps.html"])
    expect(text(page(file).body), file).toContain(longDay(boroughs[0].built));
});

it("gives the weights and the places counted that the server scores with", () => {
  const scoring = readFileSync(new URL("../../server/scoring.py", import.meta.url), "utf8");
  const settings = [...scoring.matchAll(/"weight": (\d), "depth": \[(.*?)\]/g)].map(([, weight, depth]) => [
    weight,
    `${depth.split(",").length}`,
  ]);
  expect(settings).toHaveLength(6);
  const rows = [...page("how-it-works.html").querySelectorAll("tbody tr")];
  expect(rows.map((row) => [...row.cells].slice(1).map(text))).toEqual(settings);
});

it("describes each page to search engines with only what the page shows", () => {
  const described = (file) => JSON.parse(page(file).querySelector('script[type="application/ld+json"]').textContent);
  const types = { "index.html": "WebSite", "how-it-works.html": "WebPage", "borough-gaps.html": "Dataset" };
  for (const [file, type] of Object.entries(types)) {
    const { "@type": actual, name, url } = described(file);
    expect(actual, file).toBe(type);
    expect(url, file).toBe(addressOf(file));
    expect(text(page(file).body), file).toContain(name);
  }

  const dataset = described("borough-gaps.html");
  expect(dataset.description.length).toBeGreaterThan(50); // Google's minimum
  expect(text(page("borough-gaps.html").body)).toContain(dataset.description);
  expect(dataset.dateModified).toBe(countSquares().boroughs[0].built);
  const shown = [...page("borough-gaps.html").querySelectorAll("a")].map((link) => link.getAttribute("href"));
  expect(shown).toContain(dataset.license);
  expect(dataset.distribution).toHaveLength(6);
  for (const { contentUrl } of dataset.distribution) {
    expect(shown).toContain(contentUrl.replace(SITE, "/"));
    expect(() => JSON.parse(read(contentUrl.replace(SITE, "")))).not.toThrow();
  }
});

it("links only to pages and files there are", () => {
  for (const file of pages())
    for (const link of page(file).querySelectorAll('a[href^="/"]')) {
      const path = link.getAttribute("href").replace(/\?.*/, "").slice(1) || "index.html";
      expect(() => read(path), `${file} links to ${path}`).not.toThrow();
    }
});
