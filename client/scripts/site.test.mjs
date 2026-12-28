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
const addressOf = (file) => SITE + (file === "index.html" ? "" : file);

beforeAll(async () => {
  await build({ root: fileURLToPath(new URL("..", import.meta.url)), logLevel: "error", build: { outDir: dist, emptyOutDir: true } });
}, 60_000);
afterAll(() => rmSync(dist, { recursive: true }));

it("gives every page a title, a description, and its own address as canonical", () => {
  expect(pages()).toContain("index.html");
  for (const file of pages()) {
    const { head } = page(file);
    expect(head.querySelector("title").textContent, file).not.toBe("");
    expect(head.querySelector('meta[name="description"]')?.content, file).toBeTruthy();
    expect([...head.querySelectorAll('link[rel="canonical"]')].map((link) => link.href), file).toEqual([addressOf(file)]);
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
