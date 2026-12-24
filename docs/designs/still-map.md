# A still picture of the map until the visitor does something

*   **Author:** Kevin Chen
*   **Status:** Built and live since December 24, 2026 ([#89](https://github.com/Shen-42/nyc-15min/pull/89)). The picture was redrawn the same day to look like the live map, and Kevin approved it. "The Picture" describes the new one.
*   **Date:** 2026-12-24
*   **Reviews:** Kevin decided to skip the review of the concept, because the prototype had answered whether the idea works. This document was reviewed twice by readers with no part in writing it.

## Overview

nyc15min.com scores any spot in New York City out of 100 for what's within a 15-minute walk of it. A panel beside the map (on phones, a sheet over its lower part) has the address box and the results. The map shows one of three views: your walk from a spot, the Score map (the score of every block) or the Gap finder (blocks with no pharmacy, say, in reach).

The home page draws a live map as soon as it opens. That drawing holds the page's main thread (the one that also answers taps and typing) and is what PageSpeed Insights takes points off for. This design shows a still picture of the same view instead, and starts the live map at the visitor's first action: a mouse move, touch, key press or scroll. A tap on the picture picks a spot, as a click on the live map does.

## The Problem

PageSpeed Insights (Google's test page, which opens a site on a slow simulated phone and on a desktop, neither with a graphics card) was run five times per device on www.nyc15min.com on December 24, 2026:

| | Mobile, median (range) | Desktop, median (range) |
| --- | --- | --- |
| Score out of 100 | 69 (68 to 72) | 66 (64 to 68) |
| Total Blocking Time | 2,144 ms (1,480 to 2,631) | 1,909 ms (1,073 to 2,728) |
| Speed Index | 4,641 ms (4,397 to 5,165) | 2,044 ms (1,922 to 2,607) |
| First text, and largest item | 902 ms (902 to 904) | 244 ms (242 to 248) |
| Layout shift | 0 | 0 |

Total Blocking Time (TBT) adds up how long the page couldn't respond while loading. Speed Index is how soon the visible page fills in, and layout shift is how much things jump. The first text and the largest item appear in under a second, and nothing on the page moves, so blocking and the slow map are what's left to fix. A prototype of this design, measured the same way at a temporary address, scored 100 in all five mobile runs and all five desktop runs, with no blocking. (It didn't yet fetch the map's worker script ahead or have the "Loading the map…" line, both described below. The build with the first picture, which was much smaller, and the one with today's are measured under "What the New Picture Costs".) The map's code (MapLibre) draws with WebGL, the browser's way to use the graphics card, and on a machine without a graphics card the main thread waits while software does that work.

On a computer with a graphics card the wait should be short, so many visitors will notice little. Without one, the gain is real for someone who starts early: in a local test with software drawing and a slowed processor, tapping the address box and typing one second after opening got its slowest answer after 1,008 to 1,088 ms today and 352 to 688 ms with the prototype (three runs each). For someone who waits until today's map has loaded, it's a loss: the map's start now comes with their first action. The same test ten seconds after opening gave 264 ms today and 296 to 432 ms with the prototype.

## Goals

*   A median score on PageSpeed Insights of 90 or more on mobile and 95 or more on desktop.
*   The largest item appears within 800 ms on desktop (median; 244 ms today, and a picture makes it later), and within today's range on phones (904 ms at most).
*   Nothing jumps when the live map takes the picture's place, unless the visitor has asked for another place, or tapped so near an edge that the map moves to fit the walk, as today.
*   No ordinary tap is lost, and a tap means the same place as on the live map.
*   Everything works as today once the live map has started.

## Non-Goals

*   Making the live map itself start or draw faster.
*   Different behavior for tests, browsers or devices. Every visitor gets the same page.
*   A picture for links that open at a spot, a map position, Score map or Gap finder.

## How It Works

### From page load to a live map

1.  The page opens. In the map's place is a picture of the live map's first view: the same middle (`CITY_CENTER`), zoom (12) and scale. The panel, the view buttons and "Go to…" work as before. The map's code isn't downloaded yet.
2.  When the picture has loaded, the page downloads the map's two scripts at low priority, for the browser to keep, without running them: its code, and the worker that reads its tiles (the squares of map data) beside the main thread. They aren't fetched sooner, because on a simulated slow 4G connection that delayed the picture from 1.9 seconds after opening to 3.5. It's done with `fetch`, not `<link rel="prefetch">`, which Safari doesn't support as far as is known. In Chrome both took the same time.
3.  The visitor does something. The live map starts behind the picture, once and for good. No timer starts it. After one second of waiting, "Loading the map…" shows under the view buttons, because the picture can't be moved. Quick starts never show it.
4.  When the live map has drawn its first view (MapLibre's `load` event), the picture fades out. Tiles that fail count as done. If a tile never answers, the picture goes 30 seconds after the style (the file that says how to draw the map) has loaded, so the visitor isn't kept from the map for good. That is as long as the site already waits for the style.

### What starts the live map

| What happens | What the visitor sees |
| --- | --- |
| The first pointer move, press, touch, click, wheel turn, scroll, key press or focus, anywhere on the page | The picture, until the live map has drawn |
| Something that needs the map: a spot from a search, a saved or recent place or Use my location; a borough; a view button; the back button | The same. Usually one of the actions above came first |
| The page's web address has a spot, a map position, Score map or Gap finder | No picture. The live map starts at once, as today |

A link with only shared settings and no spot, position or view shows the picture.

### A tap on the picture

The picture is never scaled, and its middle is always the middle of the map's box. So the distance from the middle to the tap, in pixels, gives the latitude and longitude, with the same projection as the live map (Web Mercator; at zoom 12 MapLibre's world is 512 × 2¹² pixels wide). The spot goes to the function that handles a click on the live map, so everything after that is the same, including "That's outside NYC".

*   It counts when the button or finger is released, if that is less than 3 pixels from where it went down. That is MapLibre's own limit for a click.
*   The release is listened for on the whole window, because the live map can take the picture's place while the button is down.
*   A tap can't count twice. In Chrome, a mouse button or finger held down while the live map took over scored once.
*   A visitor may ask for another place (a borough, a saved place, the back button) and then tap while the picture still shows the first view. The tap means the place in the picture. The live map, perhaps already moved behind it, is then sent to the tapped spot, as for a saved place: centered and closer in. A view button doesn't move the map, so a tap after one is an ordinary tap.
*   Two taps on two places ask for two scores, and the last one shows, as on the live map.
*   A drag, a pinch or a wheel turn on the picture starts the live map and does nothing else. The live map doesn't move by it.

### When something fails

The picture is inside the same error boundary (the React wrapper that shows a message when something in it fails) as the live map. When the map fails, the message takes the place of both, and the panel goes on working.

| What fails | What shows |
| --- | --- |
| The map's code can't be downloaded | "The map couldn't load", with Reload, as today |
| The base map's style fails, or hasn't come after the site's 30-second limit | The same message. Until then the picture stays, where today there is a blank box |
| The browser has no WebGL 2 | "This browser can't draw the map", as today, but at the first action instead of on opening |
| Tiles fail | The picture goes, and the live map shows what it has, as today |
| Tiles or the map's code are slow | The picture stays, for tiles at most 30 seconds after the style |
| The picture can't be downloaded | A blank box in the land color with the picture's text. Taps on it still count. The live map starts as usual, but its scripts aren't fetched ahead |

### Screen readers and keyboards

The picture has the text "Map of New York City, centered on Manhattan". The first key press, Tab included, starts the live map, so its canvas and zoom buttons are in the tab order as they are today, as soon as its code has run.

## The Picture

The first version was a simplified drawing with white streets and about 20 names. When the live map took its place, colors, names and lines all changed. The new one is drawn to look the same, so that the change is hard to see.

*   **Nothing in it comes from Stadia,** the base map's provider, whose terms allow stored images only with a paid plan. No tile, style file, icon, font or screenshot of theirs is used or stored in the repository.
*   **It's drawn by the same software from the same open sources.** Stadia's map is based on OSM Bright, an open style for tiles in the OpenMapTiles layout, filled with OpenStreetMap's data. The script `client/scripts/make-map-picture.mjs` makes such tiles itself with Planetiler, from an extract of OpenStreetMap, and draws them with MapLibre in headless Chrome. It adds the site's own grey outside the city.
*   **Some things were set by eye, by looking at the live map:** where the 105 road signs and the four river names are, which place names are left out, the size and spacing of the names, and six small parks and cemeteries that the live map doesn't show. They are lists in `client/scripts/map-picture-style.mjs`.
*   **What still differs:** where the dashes of dashed lines fall, a few hairlines, some specks of blue (pools) in Queens, and slightly softer lines on ordinary desktop screens.
*   **Two sizes, five files.** Phones up to 480 px wide and 960 px tall get 480 × 960 CSS pixels (layout units; a sharp screen uses several real pixels for each), at double resolution. Everything else gets 2200 × 1440 CSS pixels, at normal or, on sharp screens, double resolution. On a map larger than that, the land color fills the rest.

    | | AVIF | WebP, for browsers without AVIF | First version (WebP) |
    | --- | --- | --- | --- |
    | Phone | 148 KiB | 149 KiB | 57 KiB |
    | Desktop | 283 KiB | 292 KiB | 54 KiB |
    | Desktop, sharp screen | 399 KiB | the ordinary desktop file | 146 KiB |

*   **AVIF first.** At these sizes WebP smears the thin colored lines. The AVIF files keep color at full resolution (4:4:4), because at half of it the orange lines turned olive.
*   **Not SVG.** As SVG, the many street lines of the first version took the main thread 788 ms on desktop and 2,905 ms on mobile to paint in a local test, with no map code running.
*   **Credit:** "© OpenMapTiles © OpenStreetMap contributors", each with its link, in the corner where the live map has its own credit. The live map's credit, with Stadia's, returns with it.
*   **The credit has a solid background, and its links are underlined only on hover,** as MapLibre's are. This matters for speed. Without a graphics card, each new kind of drawing takes the browser's graphics process about 40 ms to set up, and the first paint waits for it. With an underline and a see-through background, local mobile tests had 266 to 502 ms of blocking; without them, 0 to 13 ms.
*   **It fades out over 150 ms** once the live map has drawn, which hides the small differences. With reduced motion it goes at once. Taps go to the live map from the start of the fade.

### What the New Picture Costs

It's a larger download, so it appears later on slow connections. Both versions were measured on December 24, 2026, five runs each: PageSpeed Insights at a temporary address, and simulated slow 4G (1.6 Mbps, 150 ms round trips) on a Mac with a graphics card, with a screen of 390 × 664. Medians, with ranges:

| | First version | New picture |
| --- | --- | --- |
| PageSpeed score, mobile | 100 (99 to 100) | 100 (all five) |
| PageSpeed score, desktop | 100 | 100 (all five) |
| Largest item, mobile | 902 ms (902 to 903) | 903 ms (902 to 1,357) |
| Largest item, desktop | 413 ms (402 to 422) | 582 ms (582 to 583) |
| Blocking, mobile | 0 ms (0 to 114) | 0 ms (0 to 1) |
| Slow 4G: the picture has loaded, after opening | 1.80 s (1.77 to 1.83) | 2.25 s (2.24 to 2.37) |
| Slow 4G: from a touch once the map's scripts are there to a drawn live map | 3.81 s (3.79 to 3.82) | 3.80 s (3.77 to 3.95) |
| Slow 4G: from a touch as soon as the picture shows to a drawn live map | 6.01 s (5.99 to 6.16) | 6.02 s (5.99 to 6.13) |

The touch itself takes as long as before. But the picture, and the map's scripts that are fetched after it, come about 0.45 seconds later. The slow 4G picture times are from ten runs each. The fade adds 0.15 seconds after the live map has drawn, but the map can already be used then.

### Licenses

All of these allow a stored picture on a public site.

| What | License | What it asks for |
| --- | --- | --- |
| [OpenStreetMap](https://www.openstreetmap.org/copyright)'s data, from [BBBike](https://download.bbbike.org/osm/bbbike/NewYork/) | ODbL | The credit on the picture |
| [OpenMapTiles](https://openmaptiles.org/) layout of the tiles | BSD 3-Clause (code), CC BY 4.0 (design) | A visible credit with a link, on the picture |
| [OSM Bright](https://github.com/openmaptiles/osm-bright-gl-style), style and icons | BSD 3-Clause (code), CC BY 4.0 (design) | The license text, in `client/scripts/osm-bright-LICENSE.md`; a credit for the design, in About; a note that it was changed, in `map-picture-style.mjs` and in About |
| [Roboto](https://fonts.google.com/specimen/Roboto), the names' font | SIL Open Font License 1.1 | Nothing for a picture; the font isn't in the repository |
| [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/), which Planetiler downloads | Public domain | Nothing |
| [Planetiler](https://github.com/onthegomap/planetiler), which makes the tiles | Apache 2.0 | Nothing for its output; it isn't in the repository |
| Lake center lines that Planetiler downloads ([osm-lakelines](https://github.com/acalcutt/osm-lakelines)) | MIT | Nothing for a picture; not in the repository |

## What Visitors Lose

*   **A wait at the first action.** The live map starts then, not on opening. On a simulated slow 4G connection (1.6 Mbps, 150 ms round trips, the speed PageSpeed gives a phone), today's map has drawn 7.3 seconds after opening (median of five runs). With the prototype and its smaller picture, on a Mac with a graphics card (medians of three to five runs; see "What the New Picture Costs" for today's):
    *   A touch once the map's scripts are there: 3.8 seconds from the touch (3.8 to 4.4). They were there about 4.4 seconds after opening.
    *   A touch as soon as the picture shows, 1.8 seconds after opening: 6.0 seconds from the touch. In all, that is about half a second later than today.
    *   Someone who first acts after today's map would have loaded waits about 3.8 seconds where today they wait for nothing.
    *   Both waits are over this plan's own limit of 3 seconds. If the finished build is too, its pull request stays a draft until Kevin accepts the wait (decision 2).
*   **A busy moment at the first action, without a graphics card.** The main thread is held then instead of on opening. If the first action is a tap on the address box, the first letters can show late (see "The Problem" for how late). PageSpeed doesn't see this.
*   **Zooming and dragging until the live map has drawn.** They do nothing during that wait and have to be repeated. Today the map can be used as soon as its style has loaded, before its tiles.
*   **What's drawn on the map until then.** After a tap or a search the panel works at once, but the ring at the spot, the walk area and the markers come with the live map. After a search the picture goes on showing Manhattan.
*   **About 460 KB of data,** for the map's scripts, when a visitor never touches the page. Today that visitor downloads them too, and the map's tiles as well.
*   **The zoom buttons until then,** on wide screens. The picture doesn't show them.

## Risks & Mitigations

*   **The score measures a page nobody has touched.** PageSpeed doesn't move or tap, so it never sees the live map's cost. Visitors still pay that cost, later, and only if they do something. The score alone doesn't show that they are better off.
*   **On desktop, the largest item appears later:** at a median of 582 ms with the new picture (421 ms with the prototype), against 244 ms with the live map on opening. A live map isn't counted as an item, but a picture is, and it can't arrive before the page's script. Google calls anything up to 2,500 ms good. On phones the number doesn't change.
*   **Local tests may not predict PageSpeed.** They were wrong about pull request #87 (see "Alternatives Considered"). Only PageSpeed's own results decide whether this ships.
*   **The picture can go out of date.** If Stadia changes its style or data, the change to the live map shows more, but nothing breaks. If `CITY_CENTER` or the first zoom changes, the picture must be made again, or it shows a different place from the one a tap picks. A comment beside both constants says so. New streets matter little at this zoom. The tiles can't be made exactly the same again, because BBBike keeps only its newest extract. The script prints the date and SHA-256 of the one it used; the committed pictures are from the one of December 19, 2026 (`2d8dc184…`).
*   **A finger or button held down while the live map takes over.** In Chrome the spot is still scored, once. A long press is not a tap, as today.
*   **Keyboard focus on the picture's credit link is lost when the picture goes.** The live map's credit is in the same corner.
*   **Taps are tested in Chrome only.** On phones they rest on the browser sending `mousedown` and `mouseup` after a touch, which is standard. Safari on iPhones can hold those back when a touch changes the page, and the first touch does start the map. No iPhone was at hand. **Kevin should try the first tap on a real iPhone before merging.**

**To undo it:** revert the pull request. Nothing is stored in the browser, the server or the page's address.

## Alternatives Considered

*   **Do less work while the map starts ([#87](https://github.com/Shen-42/nyc-15min/pull/87)).** It started MapLibre's worker and a graphics check early. It was reverted on December 24, 2026 ([#88](https://github.com/Shen-42/nyc-15min/pull/88)): mobile scored 74 before (one run) and 66, 68 and 70 after; desktop scored 64 before and 66 after (one run each), with no drop in blocking.
*   **Start the live map from a timer, or when the page is idle.** The same blocking then lands a few seconds later, inside PageSpeed's window or on a visitor's first tap.
*   **Start it only on a tap on the picture.** A visitor who moves the mouse toward the map would wait longer for it than needed.
*   **A still image or tile from Stadia.** Ruled out by their terms (see "The Picture").
*   **Fetch the map's style ahead too.** It would save perhaps half a second at the first touch, not enough to get under 3 seconds. It would also send Stadia a request for every visitor who never uses the map. Not measured.
*   **Announce the desktop picture in the page's HTML** (`<link rel="preload">`), so the browser finds it before the script does. The largest item then came at 322 to 365 ms in three PageSpeed runs. But the HTML can't tell which address it was opened with, so links to a spot would download a picture they never show.
*   **Run the map's code ahead, not only fetch it.** Calling the page's own `import()` once the picture has loaded would need no build plugin. But it runs MapLibre's code on every visit, which this design is meant to avoid. Not measured.
*   **SVG, drawn by the browser.** Sharp at any size, but slow to paint (see "The Picture").
*   **Listen for `click` on the picture.** The browser sends no click if the live map takes over between press and release, so slow taps were lost in a test.
*   **Leave it as it is.** On devices with a graphics card the page probably responds well already (not measured). This is the strongest argument against the change; the score and the slowest devices are the argument for it.

## Decisions for Kevin

1.  **A tile that never answers.** Default: the picture goes 30 seconds after the style. This is the one exception to the rule that it stays until the live map has drawn. Alternative: a shorter limit, which shows a half-drawn map on slow connections.
2.  **The wait at the first action.** Default: the pull request is a draft if the wait is over 3 seconds, until Kevin accepts it. On slow 4G the prototype's map appears about 3.8 seconds after the first touch, or 6 if the touch comes as soon as the picture shows. That early touch ends about 7.8 seconds after opening, against 7.3 today.
3.  **"Loading the map…"** Default: shown after a second of waiting. Alternative: leave it out, and the picture gives no sign that it can't be moved yet.
4.  **A real iPhone.** Before merging, Kevin should try the first tap on one (see "Risks & Mitigations").

----------

## Detailed Implementation Plan

Steps 1 to 8 in order, except that the tests (7) come last. `npm test` and `npm run build` in `client/` pass after steps 4, 5 and 7. Step 5 includes the one-line change to eight existing tests, listed under "Tests". Nothing outside `client/` and `docs/designs/` changes, there is no new package, and `render.yaml`'s Content-Security-Policy stays as it is: the pictures and the scripts fetched ahead come from the site itself (`img-src 'self'`, `connect-src 'self'`).

**The pictures** are made by `client/scripts/make-map-picture.mjs`, with the look in `client/scripts/map-picture-style.mjs`: `map-phone.avif`, `map-phone.webp`, `map-desktop.avif`, `map-desktop.webp` and `map-desktop-2x.avif` in `client/src/assets/`. It runs on a Mac with an Apple chip, and needs Chrome and `cwebp`. The rest it downloads (about 1.7 GB, into a folder git ignores), checking the tools and the font against the SHA-256 written in the script.

1.  **`client/src/data/city.js`**: add `export const CITY_ZOOM = 12;` after `CITY_CENTER`, with a comment that the live map and its picture both open with these two, and that changing either means running `scripts/make-map-picture.mjs` again, which has its own copy.

2.  **`client/src/components/MapPicture.jsx`** (create): three props, `onPick(point)`, `loading` and `leaving`.
    *   Export `pointAt(x, y)`: the `[lat, lng]` that is x pixels right of and y pixels below the picture's middle. `WORLD = 512 * 2 ** CITY_ZOOM`. Longitude is `CITY_CENTER[1] + (x / WORLD) * 360`. For latitude, take `ln(tan(π/4 + lat/2))` of the center, subtract `(y / WORLD) * 2π`, and invert it: `2 * atan(exp(value)) - π/2`, in degrees.
    *   Import the five files from `../assets/` and use the imported addresses.
    *   Render `<div class="map-picture">`, with the class `map-picture--leaving` too when `leaving`, holding a `<picture>` and a credit. Its three `<source>`s are, in order: the phone's AVIF and the phone's WebP, both with `media="(max-width: 480px) and (max-height: 960px)"` and "2x", and the desktop's AVIF, "map-desktop 1x, map-desktop-2x 2x". The two AVIF ones have `type="image/avif"`. The `<img class="map-picture__image">` has the desktop's WebP as its `src`, `alt="Map of New York City, centered on Manhattan"` and `draggable="false"`.
    *   The credit is `<p class="map-picture__credit">© <a href="https://openmaptiles.org/">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a></p>`. After it, when `loading`, comes `<p class="map-picture__status">Loading the map…</p>`.
    *   On the image's `mousedown`, with the main button and without Ctrl (a Ctrl-click is a right-click on a Mac; elsewhere it's ignored too): measure the outer box, then add a one-time `mouseup` listener to `window`. On release, if the pointer moved less than 3 px (`Math.hypot`), call `onPick(pointAt(x, y))`, where x and y are the release's `clientX` and `clientY` minus those of the box's middle. Browsers send these two events for a tap on a touch screen too.

3.  **`client/src/styles/map.css`**: add at the end.
    *   `.map-picture`: `position: absolute`, `inset: 0`, `z-index: 4` (over MapLibre's controls at 3, under the toolbar at 1000), background `#f8f4f0` (the picture's land color).
    *   `.map-picture--leaving`: `opacity: 0` and `pointer-events: none`, and, only with `prefers-reduced-motion: no-preference`, `transition: opacity 150ms linear`.
    *   `.map-picture__image`: `display: block`, `width` and `height` 100%, `object-fit: none` (its default position is the middle), `touch-action: none` (a pinch is for the map, not the page), `user-select: none`.
    *   `.map-picture__credit`: where and how large the live map's credit is: `position: absolute`, `top: var(--map-top)`, `right: 0`, `height` and `line-height` `var(--credit-height)`, `margin: 0`, `padding: 0 5px`, `font-size: 11px`, and a solid background `#fbf9f5`. Its link has `color: inherit` and `text-decoration: none`, with an underline on hover. A comment says why it's solid and not underlined (see "The Picture"). On phones it's 10px, like the live map's: in the existing `@media (max-width: 767px)` block, add the selector `.map-wrap .map-picture__credit` to the rule for `.map-wrap .maplibregl-ctrl-attrib`. The two classes make it win over the later 11px.
    *   `.map-picture__status`: `position: absolute`, `top: calc(var(--toolbar-space, 0px) + var(--space-2))` (just below the toolbar, however many rows it has: `MapView.jsx` measures `--toolbar-space`, and the zoom buttons use it too), `left: 50%`, `transform: translateX(-50%)`, `margin: 0`, `pointer-events: none`, `font-size: var(--text-sm)`, and the padding, corner, background and shadow of `.maplibregl-ctrl.map-key`. It's hidden for its first second by `animation: map-picture-status 0s 1s backwards`, whose keyframes have only `from { visibility: hidden; }`.

4.  **`client/src/components/CityMap.jsx`**: use `CITY_ZOOM` for the 12. Add a prop `onDrawn`, by default a function that does nothing. Call it once at MapLibre's `load` event. In the `style.load` handler, also start a timer that calls it after the existing `STYLE_TIMEOUT_MS` (30 seconds), and clear that timer in the effect's cleanup. A second call does no harm, because it sets a state that is already set. No unit test covers this step, as `CityMap` needs a real browser and has no test file; the checks in Chrome below do.

5.  **`client/src/App.jsx`**:
    *   What's there now: `opened` is what the address said when the page opened (`point`, `map`, `view`). `position` is the map position in the address, first `opened.map`, later where the visitor moved the map to. `pickedView` is the chosen view. `flyTo`, `fitTo` and `restoreTo` are moves asked of the map, each with a `key` (the time). `start`, passed to `CityMap` when it's created, is the latest of those three, or `opened`.
    *   A list, `FIRST_ACTS`: `pointermove`, `pointerdown`, `touchstart`, `click`, `wheel`, `scroll`, `keydown`, `focusin`.
    *   State `mapStarted`, at first false. While rendering, if it's false and any of these is set, set it to true: `selectedPoint`, `opened.point`, `position`, `pickedView !== "walk"`, `flyTo`, `fitTo`, `restoreTo`. So a link starts the map on the first render, with no paint in between.
    *   An effect that depends on `mapStarted`: while it's false, listen on `window` for each of `FIRST_ACTS`, with `{ capture: true, passive: true }`, and set `mapStarted` to true. Its cleanup removes them all.
    *   State `pictured`, at first true only if the address has no spot, no map position and the view "walk" (`opened.point`, `opened.map`, `opened.view`). `onDrawn` sets it to "leaving", unless it's false already, and an effect sets it to false 150 ms later (`PICTURE_FADE_MS`). Nothing sets it back.
    *   Inside the map's `ErrorBoundary`: render `CityMap` in its `Suspense` only when `mapStarted`, with `onDrawn`. After the `Suspense`, render `<MapPicture onPick={handlePictureClick} loading={mapStarted} leaving={pictured === "leaving"} />` when `pictured`. Before `mapStarted`, the `Suspense` is empty and the picture fills the box.
    *   `handlePictureClick(point)`: if none of `restoreTo`, `flyTo` and `fitTo` is set, call `handleMapClick(point, { map: null })` (null: the new address starts without a map position). Otherwise set `fitTo` to null, because `CityMap` runs it after `flyTo` when both wait for the map's style, and call the existing `goToPlace({ lat, lng })` with the point, which sets `flyTo` and calls `handleMapClick`. `restoreTo` can stay, because `CityMap` runs it before `flyTo`. It works whether or not the live map has been created: as the latest request it's the `start` of a map not yet created, and `FlyTo` moves one that is.
    *   The `lazy` import of `CityMap` moves its `import()` inside the function passed to `lazy`, so that the download starts when the map is first rendered, not when `App.jsx` is loaded. Its error handling stays. The constant `mapCode` and its empty `catch` go. The comments above it, and the one at the `Suspense`, say when the download now starts.

6.  **Loading the files.**
    *   **`client/vite.config.js`**: a small plugin whose `transformIndexHtml` finds two files in the bundle by name, `CityMap-….js` and `maplibre-gl-worker-….mjs`, and adds a `<meta name="map-script" content="/…">` to the head for each. In development there is no bundle, so it adds nothing. A file it doesn't find is left out: the map then only starts later, and the check below that both are named would show it.
    *   **`client/src/components/MapPicture.jsx`**: at the image's `load` event, for each such `meta`, call `fetch(address, { priority: "low" })`, read the answer to its end with `arrayBuffer()`, and ignore a failure. The files are cached for a year (`render.yaml`), so the `import()` and the worker then use the kept copy, and so does a second `load` event, which turning a phone can cause.

7.  **Tests**, as listed next.

8.  **`client/src/components/About.jsx`**: a paragraph under "Where the data comes from" that credits OpenStreetMap, OpenMapTiles and, for the picture's look, OSM Bright and its authors, with links to the last two and to CC BY 4.0. Their license asks for this somewhere easy to reach from the map.

### Tests

New file, **`client/src/components/MapPicture.test.jsx`**. `getBoundingClientRect` is stubbed with the box's size and place:

*   `pointAt` gives, to 5 decimals: (0, 0) → 40.78310, -73.97120; (100, -100) → 40.79610, -73.95403; (-200, 150) → 40.76360, -74.00553.
*   A press and release on the picture picks the right spot, once, at phone size (box 390 × 664 at 0, 0; tap at 175, 412 → 40.77270, -73.97463) and desktop size (box 950 × 940 at 400, 0; tap at 975, 370 → 40.79610, -73.95403).
*   Moving 3 px or more, another button, or Ctrl picks nothing.
*   A release after the picture has been taken off the page still picks the spot.
*   The credit's two links and the picture's text are there.
*   AVIF is offered before WebP, at both sizes.
*   The image's `load` event calls `fetch` with low priority for each `map-script` meta in the page, and not at all without one. A failed one is ignored.
*   "Loading the map…" is there only with `loading`.

Added to **`client/src/App.test.jsx`**, where a mock stands in for `CityMap` and `map.props` is null until it's rendered:

*   The home page shows the picture and doesn't render the live map, also after a minute with no action.
*   Each of `FIRST_ACTS` starts it (one test per event, sent to `document.body`).
*   The back button starts it with no event from `FIRST_ACTS` (only `popstate`), which tests the state checks in step 5. A borough picked from "Go to…" (only `change`) does too.
*   A link with a spot, with `map=`, with `view=heat` and with `view=gaps` renders the live map at once with no picture. A link with only shared settings shows the picture.
*   A tap on the picture asks for the score of that spot once, and passes it to the live map as `selectedPoint`. A click outside the city says so.
*   After a borough is picked from "Go to…", a tap on the picture gives the live map a null `fitTo` and a `flyTo` with the tapped point, also when `onDrawn` was called between the press and the release. A tap with none of the three moves set gives no `flyTo`. A tap after the back button gives a `flyTo` whose `key` is greater than that of `restoreTo` (the test moves the clock on between the two).
*   The picture stays while the live map loads, fades when it calls `onDrawn`, is gone 150 ms later, and doesn't come back when `onDrawn` is called again or the view changes.

Added to **`client/src/App.loading.test.jsx`**, whose existing tests pass unchanged: after a first action on the home page, each failure replaces the picture with its message and leaves the address box working: the code can't be downloaded; the map throws `MapDownloadError` (the style); the map throws `GPUInitializationError` (no WebGL).

Changed: eight tests in **`client/src/App.test.jsx`** open the home page and then use the live map with no action first. Each gets one line after it opens the page, a helper `moveMouse()` that sends a `pointermove` to `document.body` and waits for the map's mock. No check in them changes. Each is listed by its `describe` block and its name:

1.  Focus: "moves to the title when a message's button goes"
2.  What is on screen: "tries a failed change of needs again once the search it interrupted has a score"
3.  Compare with a recent spot: "needs a second spot, and asks for the first one as the score on screen was asked for"
4.  Compare with a recent spot: "numbers names that repeat, and says Off for a category that isn't needed"
5.  Compare with a recent spot: "offers to try again when that could help"
6.  Compare with a recent spot: "ignores a late answer for a spot no longer picked, and closes with Back"
7.  the page's address: "finishes the entry being left when a spot is picked"
8.  The sheet on a phone: "keeps the title for screen readers, in sight only with the sheet open"

Tests 4 to 6 share the helper `twoSpots`, so the line goes there once.

### Pass/fail checks

For whoever reviews the build, not part of the steps above. PageSpeed needs a public address: a temporary one, with a build that has no Stadia key.

*   PageSpeed Insights, five runs per device on the finished build: median mobile score of 90 or more, median desktop score of 95 or more, largest item at 800 ms or less on desktop (median) and 904 ms or less on mobile (median).
*   The time from the first touch, once the map's scripts are there, until the live map has drawn and the picture is gone, five times on simulated slow 4G (1.6 Mbps, 150 ms round trips), and the same for a touch as soon as the picture shows, beside the live map's loading time today. If the median of either touch is over 3 seconds, the pull request is a draft.
*   In Chrome at 390 × 664 and 1350 × 940, with the real base map: a tap on the picture and the same click on the live map are less than 10 m apart; the picture gives way with no blank frame and no layout shift; each row of the failure table behaves as it says.
*   With software drawing and the processor slowed four times, three runs each: the median of the slowest answers to a tap on the address box and typing, one second after opening, is no slower than today's. The same ten seconds after opening is reported beside today's, with no limit.
*   A borough picked, then a tap on the picture, both before and after the live map has been created behind it: the live map shows the tapped spot in its middle.
*   The built page names both of the map's scripts, and the browser downloads each once.
*   No Stadia address in the picture files or the scripts.
*   Coastlines, highways and Central Park are in the same place, to the pixel, before and after the live map takes over, at both sizes on normal and sharp screens. A tap during the fade scores its spot once.
*   Not covered: a real iPhone or Android phone, and Safari. The pull request says so, and asks Kevin to try the first tap on a real iPhone before merging.
*   At 320 px wide, where the toolbar has two rows, "Loading the map…" is in full view below it.
*   After the merge: five PageSpeed runs per device on the live site. If a median misses its limit above, revert.

