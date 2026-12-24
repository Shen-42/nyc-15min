# Start WebGL in a worker before the map

*   **Author:** Kevin Chen
*   **Status:** Drafted overnight, waiting for Kevin's approval
*   **Date:** 2026-12-24

## Overview

nyc15min.com shows what is within a 15-minute walk of any spot in New York City. Beside the map is a panel with the address search, the settings, and a score out of 100 for the chosen spot. Another view, Score map, colors every block by its score. The map is drawn in the browser by MapLibre, a map library, with map data from Stadia Maps.

In a browser that draws WebGL without a graphics card, nyc15min.com freezes for a moment while its map starts: the page can't react to a tap or a key. This proposes doing the slowest single part of that start in a background worker, so the page freezes for less time on phone-sized screens. The map looks the same. On the laptop used for testing, a graphics card made the change unnoticeable.

Most visitors probably have one. How many don't is unknown, and probably few: see [Who gains](#who-gains). The change is mainly for speed tests such as PageSpeed Insights, which probably run without one. Its cost is that, with software WebGL, the map takes its first click up to about a quarter of a second later.

Terms:

*   **Main thread:** the one thread that runs the page's script and reacts to taps and typing. While it waits, the page is frozen.
*   **Worker:** a script the browser runs in the background, off the main thread.
*   **WebGL context:** what a page must get from the browser before it can draw a map with WebGL. The browser's separate **GPU process** creates it.
*   **Software WebGL:** WebGL drawn by the processor because there is no usable graphics card. Here it is SwiftShader, Chrome's own.
*   **TBT (Total Blocking Time):** Lighthouse's measure of freezing during load: for each task over 50 ms, the time beyond 50 ms, added up.

## The Problem

On December 24, 2026, PageSpeed Insights scored the site 74 on mobile and 64 on desktop, with a TBT of 1,240 and 1,720 ms. Its other timings earned full or nearly full points, except Speed Index on desktop.

Local traces of commit a0b510d, taken without the CPU slowdown used for the timings below, show where the time goes with software WebGL. Of the time in tasks over 50 ms, about 80% is the main thread waiting for the GPU process: 610 of 747 ms on desktop and 1,188 of 1,485 ms on mobile (one trace each).

The largest wait is a single call. When MapLibre creates the map, it asks for a WebGL context. The GPU process is busy: it is still starting, and it is painting the page's first frame in software. In the Lighthouse runs below, the median wait was 0.2 to 0.8 seconds on a fast laptop. Labels, icons and map layers come later and play no part in that wait.

With a graphics card, the same call took about 20 ms on the same laptop.

This cause is shown on the laptop and only inferred for PageSpeed. The two don't match in one way: PageSpeed files most of the blocking under "Other", and local runs file most of it under script, because the waits happen inside a script's call. Whether PageSpeed's machines lack a graphics card is not confirmed either.

### Who gains

With its graphics card switched off, ordinary Chrome 159 on the test laptop offers no WebGL at all. Such a visitor sees "This browser can't draw the map", before and after this change. The Chromium project has [said it is removing](https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md) the automatic switch to software WebGL. So the visitors who gain are those on phone-sized screens whose browser still draws WebGL in software. Which browsers do, on Windows or other than Chrome, was not tested.

### Baseline

Lighthouse 13, Chrome 159, Apple M2, software WebGL, 4x CPU slowdown, pixel ratio 2. The slowdown and pixel ratio were raised on desktop because, with Lighthouse's defaults, this laptop gave a desktop TBT of only 208 ms. Even so, the setup did not pass a check, set beforehand, for resembling PageSpeed: that "Other" be the largest part. Median (lowest to highest) of 5 runs in each of four rounds:

| | Round 1 | Round 2 | Round 3 | Round 4 |
| --- | --- | --- | --- | --- |
| Mobile TBT, ms | 3,833 (3,508-4,765) | 2,897 (2,806-3,918) | 2,855 (2,059-3,507) | 2,850 (2,585-3,560) |
| Desktop TBT, ms | 3,766 (2,927-4,117) | 2,668 (2,312-3,473) | 2,586 (2,091-2,756) | 2,474 (2,432-2,807) |

With the laptop's own graphics card and Lighthouse's default settings, TBT was 0 ms on desktop and 67 ms (62-82) on mobile.

## Goals

*   With software WebGL, mobile TBT falls by more than the baseline's own run-to-run range.
*   TBT and the paint timings get no worse on desktop, or with a graphics card on either device.
*   The map looks the same, and every existing failure message still appears. Both are checked in a browser after building.
*   A click before the map is ready is no more likely to be lost than today. This is met with a graphics card and **not met** with software WebGL: see [the cost](#the-cost-with-software-webgl-the-map-is-ready-later).
*   The change can be undone by reverting one commit.

## Non-Goals

*   A promised PageSpeed score. PageSpeed's machines are not this laptop, and the local setup only resembles them.
*   A map that is drawn sooner. The GPU process does the same work as before.
*   Changes to the map's layers, labels, icons, colors or sharpness.

## How It Works

As soon as the page's script runs, it starts two things side by side, where today it starts only the first:

1.  The download of the map's code, as now.
2.  A tiny worker that asks for a WebGL context of its own, throws it away and reports back. This wakes the GPU process while the main thread is free.

The map is created when both are done. By then the GPU process is awake, so MapLibre's own request returns quickly.

```
page's script runs
  |-- download the map's code ------------.
  |-- worker: ask for a WebGL context ----+--> create the map --> style arrives --> map takes clicks
  '-- panel: search, settings, server check work throughout
```

The worker's code is a line of text inside the page's script, started from a `blob:` address. The site's Content-Security-Policy already allows workers from `blob:`, so it doesn't change.

### From page load to a ready map

| Moment | What the visitor sees and can do |
| --- | --- |
| Script runs | The panel works. The map's place is blank, as now. |
| Code and worker's answer both in | The map is created and asks Stadia for its style, as now. |
| Style arrives | The map takes clicks, and tiles, labels and icons fill in, as now. |

A click, a shared link or a switch to Score map before the map is ready behaves as it does today. A click on the blank map does nothing. A link's spot is searched at once by the panel, and the map opens there, or at the position the link gives. The chosen view is kept, and drawn once the map and the city's data are in.

### When something fails

| Failure | What happens |
| --- | --- |
| The browser has no workers, or refuses this one | The map is created without waiting, as today. |
| The worker can't get a WebGL context (older browsers) | It answers anyway, and the map is created at once. |
| The worker never answers | 5 seconds after the worker was started, the map is created anyway. |
| The browser can't do WebGL at all | The worker reports that, MapLibre then fails as today, and "This browser can't draw the map" shows. |
| The map's code can't be downloaded | "The map couldn't load" shows at once, without waiting for the worker. |
| Stadia's style can't be loaded | "The map couldn't load" shows, as today. The 30-second limit on the style starts when the map is created. |

## Measured Effect

A prototype was compared with the baseline in the same four rounds, the two taking turns so that changes on the laptop affected both:

| | Round 1 | Round 2 | Round 3 | Round 4 |
| --- | --- | --- | --- | --- |
| Mobile TBT, ms | 2,038 (1,029-4,073) | 1,389 (970-1,615) | 995 (858-1,104) | 1,016 (982-1,186) |
| Change | -1,795 | -1,508 | -1,860 | -1,834 |
| Baseline's range | 1,257 | 1,112 | 1,448 | 975 |
| Desktop TBT, ms | 2,775 (2,304-3,078) | 2,209 (1,563-3,288) | 2,326 (1,804-2,448) | 2,336 (1,803-2,456) |
| Change | -991 | -459 | -260 | -138 |
| Baseline's range | 1,190 | 1,161 | 665 | 375 |

*   **Mobile:** the gain is larger than the baseline's range every time. In round 1 the prototype's own runs varied more than the gain; in rounds 2 to 4 its slowest run beat the baseline's fastest.
*   **Desktop:** lower every time, but never by more than the range. No desktop gain is claimed.
*   **With a graphics card:** TBT 0 ms on desktop and 68 ms (64-90) on mobile, against 0 and 75 (66-94) for a baseline measured just before.
*   First Contentful Paint, Largest Contentful Paint and layout shift did not change. Speed Index, a measure of how fast the page fills in, stayed within the range or improved.
*   **These are not real seconds.** Lighthouse multiplies the measured waits by the CPU slowdown, here 4. Measured directly, the wait taken off the main thread is about 0.7 to 0.8 seconds on mobile and 0.2 to 0.4 seconds on desktop. The shorter wait may be why desktop's gain is lost in the variation between runs.

The finished change was then measured against the original in two more rounds of 5 runs each, the two taking turns:

| TBT, ms | Original | Finished change |
| --- | --- | --- |
| Mobile, round 1 | 2,981 (2,714-3,365) | 1,033 (891-1,472) |
| Mobile, round 2 | 3,528 (2,986-3,585) | 1,120 (891-1,577) |
| Desktop, round 1 | 2,543 (2,224-3,165) | 1,957 (1,782-2,187) |
| Desktop, round 2 | 2,507 (2,152-3,214) | 2,108 (1,875-2,518) |
| Mobile, graphics card | 72 (68-75) | 64 (60-74) |
| Desktop, graphics card | 0 | 0 |

The wait is moved, not removed. It now happens in the worker, where it doesn't freeze the page.

Some freezing remains. In one trace per device, the largest parts were Chrome shutting down the page before this one, 113 to 447 ms, which isn't the site's work; MapLibre's first drawing programs (shaders), 54 to 207 ms; and unpacking the sheet of map icons, 21 to 206 ms.

### The cost: with software WebGL, the map is ready later

Time until the map can take a click, median (lowest to highest), in ms. These are plain page loads at 390 x 844 in a browser that was already running:

| | Loads | Today | With the worker |
| --- | --- | --- | --- |
| Graphics card, 4G-like connection | 7 | 769 (765-777) | 772 (746-775) |
| The same, processor slowed 6 times | 9 | 968 (962-973) | 967 (959-979) |
| Graphics card, files cached | 7 | 374 (345-377) | 371 (367-377) |
| The same, processor slowed 6 times | 9 | 455 (450-459) | 453 (450-455) |
| Software WebGL, files cached | 20 | 378 (363-401) | 431 (355-578) |
| | 16 | 388 (360-416) | 424 (362-589) |
| Software WebGL, 4G-like connection | 12 | 1,870 (1,383-2,146) | 2,141 (1,623-2,278) |
| | 14 | 1,988 (1,591-2,539) | 2,157 (1,640-2,383) |

The Lighthouse runs, which start the browser from cold with software WebGL, agree: the map was ready 65 to 150 ms later on mobile in all four rounds. On desktop it was 112, 131 and 20 ms later in three rounds and 178 ms sooner in one.

The finished change, 15 loads of each build: with software WebGL 386 ms became 438 with files cached, and 2,014 became 2,164 on the 4G-like connection. With a graphics card nothing changed, except that one load of 15 on that connection took 1,255 ms, for a reason not found. It didn't happen again in 20 more loads.

*   **With a graphics card** there is no difference, also with a slow processor. A slow graphics card, a real phone, Safari and Firefox were not tested. A browser whose worker answers slowly would hold the map back, for 5 seconds at most.
*   **With software WebGL** the map is later. A first test of only 7 loads pointed the other way (366 against 379 ms cached, 1,869 against 2,036 ms on 4G); the longer tests and the Lighthouse runs don't. A click on the blank map is then more likely to come too early and be lost.
*   **With files cached and the browser already running** there is no freeze to remove: MapLibre's own request took 24 ms. Those visits pay the delay and gain nothing. The gain comes when the GPU process is still starting.

## Risks & Mitigations

*   **Only Chrome on a fast laptop was measured.** Safari, Firefox and real phones were not. If a browser can't do this in a worker, the map starts as it does today.
*   **A second WebGL context, briefly, on every visit.** The worker is stopped as soon as it answers, which frees it.
*   **On a much slower computer the worker could need more than 5 seconds.** The map then starts anyway, and the page can freeze as it does today, after a longer wait. The slowest answer measured came 2,246 ms after the page began to load, on a fast laptop. A shorter limit would make this more likely.
*   **The code looks pointless.** A comment gives the reason and what was measured.
*   **The security policy's comment is out of date.** In `render.yaml`, which holds the Content-Security-Policy, it says MapLibre starts its worker from `blob:`. The site now gives MapLibre a file instead. If someone removed `blob:` as unused, this change would stop working, and the map would start as it does today. Correcting the comment is a follow-up, since this change touches only the client.

## Alternatives Considered

Each was measured with software WebGL unless it says otherwise. Not waiting, removing or delaying icons, a pixel ratio of 1, removing the shading and the early style request were compared by taking turns with the baseline. The rest were measured one after another, which is good enough to rule something out.

*   **Start the worker but don't wait for it.** Simpler, but no gain: 2,990 ms on mobile against 2,855 in round 3.
*   **Remove the labels.** No gain beyond the range. Labels are not the cause.
*   **Remove the icons.** A further gain in one round and not in the next. Visitors would lose station, shop and route icons.
*   **Add labels or icons once the map has settled.** Worse on both devices.
*   **Draw the map less sharply.** A pixel ratio of 1.5 gave no gain beyond the range. A ratio of 1, tried on top of the worker in one alternating round, took mobile TBT from 2,038 to 534 ms. It was rejected for its look: it blurs every label for visitors with sharp screens, who mostly have a graphics card and no freeze.
*   **Remove the grey shading outside the city.** On top of the worker, in the same round, 2,038 to 651 ms on mobile. It was rejected because the shading shows where the site works, and Score map is drawn just below that layer.
*   **Create the map after the page's first paint, load its code with higher priority, or drop the label fade.** No gain beyond the range.
*   **Ask Stadia for the style during the wait.** No clear gain: 410 against 424 ms with files cached, and 2,154 against 2,157 on 4G.
*   **Start the worker from `index.html`, before the main script.** Not tested. It could win back part of the delay on 4G, at the cost of one more request and a second place to maintain.
*   **Skip the wait when the files are cached.** Not tested. It would spare return visits a delay that gains them nothing. But the wait would then run only on first visits, the only kind a speed test makes, which comes close to treating the test differently from visitors. The delay it saves is the smaller one, 35 to 55 ms.
*   **A still picture until the visitor touches the map.** TBT was 0 to 31 ms, but the live map should start on its own.

## Decisions for Kevin

1.  **Is this worth having?** The goal about early clicks is not met with software WebGL. The map then takes clicks about 35 to 55 ms later with files cached (the slowest loads about 175 ms later, and 430 ms in the first test), and 170 to 270 ms later on a first 4G visit.
    *   **Default:** make an exception, because phone-sized screens with software WebGL freeze for about 0.7 to 0.8 seconds less while the map starts from cold. Speed tests gain most. Few visitors are likely to. Desktop has no proven gain, and its map was also ready later in three of four Lighthouse rounds.
    *   **Alternative:** don't merge this.

----------

## Detailed Implementation Plan

One step, one commit. Run `npm test` and `npm run build` in `client/` after it.

### Step 1: Wake the GPU process in a worker

1.  **`client/src/gpuReady.js`** (new): exports one function, `gpuReady()`. It returns a promise that always resolves, with no value, and never rejects.
    *   Inside one `try`: make a `Blob` of type `text/javascript` holding the worker's code, an object URL for it, and a `Worker` from that URL. If any of this throws, resolve at once, and revoke the URL if it was made.
    *   The worker's code asks a 1 by 1 `OffscreenCanvas` for a `webgl2` context inside a `try` with an empty `catch`, then posts a message in every case. An `error` event is left for a worker that can't start.
    *   Resolve on the first of: a message, an `error` event, or 5,000 ms after the call. Then clear the timer, terminate the worker and revoke the URL.
    *   A comment says why this exists: without a graphics card, the first request for a WebGL context waits for the browser's GPU process, and here that wait doesn't freeze the page; mobile TBT fell by about 1,500 to 1,900 ms when measured that way. It names this document.
    *   It doesn't import maplibre-gl, because the panel's code must not.
2.  **`client/src/App.jsx`**: `mapCode` becomes the map's download joined with `gpuReady()`, resolving to the downloaded module. The download keeps its own `catch`, which turns a failure into `MapDownloadError`, so only a failed download rejects `mapCode`. The join rejects as soon as the download does. The two lines after it stay, and now act on the joined promise: the empty `mapCode.catch`, which stops the browser from logging a failure that the page already shows, and the `lazy` line, which turns the module into the `CityMap` component. The comment above gains a sentence about the wait.

Besides the tests below, no other file changes.

### Tests

*   **`client/src/gpuReady.test.js`** (new), with stand-ins for `Worker`, `URL.createObjectURL` and `URL.revokeObjectURL`, which jsdom lacks: resolves on a message; resolves on an error; resolves when `Worker` is missing; resolves when creating the worker throws, with the URL revoked; with a silent worker, is still waiting just before 5 seconds and resolves at 5 seconds. After a message, an error and the limit, the worker is terminated and the URL revoked. The worker's own code is also run with a stand-in `OffscreenCanvas`: it asks for `webgl2` and answers once, whether it gets a context, gets none, or has no `OffscreenCanvas`.
*   **`client/src/App.loading.test.jsx`**, two new tests with the same stand-ins, set before `App` is imported (`open()` already imports it afresh for each test). Before a test ends, its worker answers, so no timer outlives the stand-ins. With a worker that hasn't answered, the map still isn't shown 50 ms after its code arrives (the file's `settle()`), and is shown after the answer. With a worker that hasn't answered, a failed download still shows "The map couldn't load". The existing tests stay as they are: jsdom has no `Worker`, so the map doesn't wait there.

### Benchmark

Any static server will do for the comparison, as long as both builds use the same one. Build the commit before this one in a second copy of the repository (`git worktree add`, then `npm ci`), and use port 4174 for it in both commands below. From `client/` in each copy, with a Stadia key in `.env.local`, build and serve:

```
npm run build && npx vite preview --port 4173
```

In another terminal, once per run:

```
npx lighthouse@13 http://localhost:4173 --only-categories=performance \
  --throttling.cpuSlowdownMultiplier=4 \
  --screenEmulation.width=412 --screenEmulation.height=823 --screenEmulation.deviceScaleFactor=2 \
  --chrome-flags="--headless=new --use-angle=swiftshader --enable-unsafe-swiftshader"
```

For desktop, add `--preset=desktop`, with a width of 1350 and a height of 940. Do 5 runs of each build, taking turns, one at a time. Leave out runs in which Stadia answers 401 or 429. Reports contain the Stadia key, so don't commit them.

### Pass/fail checks

"Range" is the highest minus the lowest of the baseline's 5 runs.

*   **Expected on mobile:** the median TBT falls by more than the range, to about 1,000 to 2,000 ms.
*   **No worse:** the medians of desktop TBT, and of FCP, LCP and CLS on both, are not above the baseline's highest run.
*   **With a graphics card:** the same rule for TBT, FCP, LCP and CLS, for both builds at Lighthouse's default settings: the same command without the `--throttling`, `--screenEmulation` and SwiftShader options.
*   **When clicks work:** in throwaway copies of both builds, add a `performance.mark` just before `setMap(m)` in `CityMap.jsx`, and load each 15 times, taking turns. With a graphics card, the median is not above the slowest load of the build before. With software WebGL, it is at most 60 ms later with files cached and 300 ms later on a 4G-like connection.
*   **Look:** side by side with the build before this one, at 390 x 664 and 1350 x 940: the default view, a street-level view (zoom 16) and Score map show the same layers, labels, icons and colors.
*   **Failure messages,** each with the panel still working: with WebGL switched off (`--disable-gpu`), "This browser can't draw the map"; with the `CityMap` file blocked, "The map couldn't load"; with Stadia's style blocked, "The map couldn't load".
*   **The site's own security policy:** served with the Content-Security-Policy from `render.yaml`, the worker answers. With `blob:` taken out of `worker-src`, the map still appears.

If any of these fails, don't keep the change.

### Before merging and after deploying

Run PageSpeed Insights five times per device before merging, and five times after deploying. There is only one run of each now. Mobile decides: if its median TBT hasn't fallen by more than the range of the five runs before, the freeze there has another cause, so revert. Also revert if desktop's median is above the highest of its five runs before.

### How to undo it

Revert the commit. Nothing is stored, and no other code depends on it.
