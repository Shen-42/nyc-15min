import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { sitePages } from "./scripts/pages.mjs";

// Names the live map's two scripts, its code and its worker, in the built page,
// so that MapPicture.jsx can fetch them ahead. Their names change with each
// build. In development there is no bundle, and nothing is named.
const mapScripts = {
  name: "map-scripts",
  transformIndexHtml: (html, { bundle = {} }) =>
    Object.keys(bundle)
      .filter((file) => /\/(CityMap-[^/]+\.js|maplibre-gl-worker-[^/]+\.mjs)$/.test(file))
      .map((file) => ({ tag: "meta", attrs: { name: "map-script", content: `/${file}` }, injectTo: "head" })),
};

// Tests of code that changes the browser's own objects for good, as the page
// needs it to. These can't share a page with other tests.
const OWN_PAGE = ["src/translated.test.jsx", "src/oldBrowsers.test.js"];

// During development, requests to /api go to the FastAPI server on port 8000.
// This avoids CORS setup while both run on your machine.
export default defineConfig({
  plugins: [react(), mapScripts, sitePages],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8000",
    },
  },
  // iPhones that stop at iOS 15, and browsers of about that age. Vite converts
  // syntax and CSS for them, but not regular expressions.
  build: { target: ["chrome103", "safari15.4", "firefox100"] },
  // Tests (bun run test) run in Node with jsdom standing in for the browser.
  // The files share one page, since making one for each took most of the time.
  // src/testSetup.js puts it back after each test. They run in random order,
  // so that a test that only passes after another one shows up.
  test: {
    sequence: { shuffle: true },
    projects: [
      {
        extends: true,
        test: {
          name: "shared page",
          environment: "jsdom",
          isolate: false,
          setupFiles: "src/testSetup.js",
          include: ["src/**/*.test.{js,jsx}"],
          exclude: OWN_PAGE,
        },
      },
      { extends: true, test: { name: "own page", environment: "jsdom", include: OWN_PAGE } },
      { extends: true, test: { name: "build", environment: "node", include: ["scripts/*.test.mjs"] } },
    ],
  },
});
