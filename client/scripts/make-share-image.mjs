// Makes public/share-image.jpg, the preview that chat apps and social sites
// show for a link to the site: the score map over the still picture of the map
// (make-map-picture.mjs), which are both free to reuse with the credit shown.
// Not a screenshot of the live map, whose provider allows stored images only
// with a paid plan.
//
// Run from the client folder, on a Mac, after bun run dev or bun run build has fetched the grid:
//     node scripts/make-share-image.mjs
// It needs Google Chrome (CHROME says where, if not in the usual place). The
// picture is committed. Run this again to catch up with new data.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const out = fileURLToPath(new URL("../public/share-image.jpg", import.meta.url));
const temporary = mkdtempSync(join(tmpdir(), "share-image-"));
const png = join(temporary, "share-image.png");

const server = await createServer({ server: { port: 5199, strictPort: true } });
await server.listen();
// Not execFileSync, which would stop the server from answering.
await new Promise((resolve, reject) => {
  const args = [
    "--headless=new",
    "--no-first-run",
    `--user-data-dir=${temporary}/profile`,
    "--window-size=1200,630",
    "--hide-scrollbars",
    "--virtual-time-budget=20000",
    `--screenshot=${png}`,
  ];
  spawn(CHROME, [...args, "http://localhost:5199/scripts/share-image.html"], { stdio: "ignore" })
    .on("error", reject)
    .on("exit", resolve);
});
await server.close();
execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "82", png, "--out", out], { stdio: "ignore" });
rmSync(temporary, { recursive: true, force: true });
