# UI and UX refinement

*   **Author:** Kevin Chen
*   **Status:** Approved, with the default for each decision
*   **Date:** 2026-12-23

--------------------------------------------------------------------------------

## Overview

nyc15min.com shows what is within a 15-minute walk of any spot in New York City, and scores the spot out of 100. This document proposes ten changes to the React client in `client/src`. They fix places where the page shows something untrue, hides the answer, fails without saying so, or is hard to use by keyboard or touch. The layout, the scoring and the server stay as they are.

"Desktop" below includes the 768 px tablet, unless tablet is named. Terms:

*   **Panel:** the column (or, under 768 px, the bottom sheet) that holds the address box, the score and the settings. Its **title** is the page's `h1`, "NYC 15-Minute City Explorer".
*   **Sheet positions:** on phones the panel is *open* (everything), at *peek* (title, address box and score, or the first-screen text before there is a score) or *hidden* (handle only).
*   **Views:** Your walk (one spot), Score map (every block colored by score) and Gap finder (blocks with no place of a chosen category, and a ★ at the best spot for a new one).
*   **Map buttons:** the three view buttons and the "Go to…" borough menu over the top of the map (`MapView.jsx`).
*   **Needs:** how much each category counts, set by presets such as Parent or Student, plus how the visitor gets around: walking or wheelchair (**wheelchair mode**). **Settings** are the needs and the opening time.
*   **"Using:" line:** the line under the score that names any setting that isn't the default.
*   **Search:** any request for a spot's score, whether from the address box, a map click, a saved place or a link.
*   **Refused spot:** a park, water or a place outside the city. The panel shows a message, and a small note appears on the map at the spot.

## The Problem

The site was checked at 390 x 844 (phone), 768 x 1024 (tablet) and 1440 x 900 (desktop) in Chromium. Searching, opening a category, sharing, reloading and going back all worked. These cases did not:

*   After a dropped connection, the last spot's score stays on screen as if it belonged to the new spot. After a map click, the address box still names the last address.
*   After a refused spot, keyboard focus goes to the note's small ✕, not to the button that helps.
*   Longer place names, some of them ordinary, push the walking time off the row.
*   The first screen doesn't say what a 15-minute city is or that spots get a score.
*   On phones, "Go to…" moves the map to a borough that is then hidden under the sheet.
*   If the base map can't load, the map stays blank with no message. If the browser can't draw maps, the message suggests a reload that can't work.
*   In wheelchair mode, the Score map still shows walking scores, unlabeled, and a rank can read "Better than 100% of NYC".
*   One outage shows two error messages, and a rate limit is given as "852 seconds".
*   Markers change size gradually even with reduced motion on, the sheet's handle has a contrast of 1.4:1, and some targets are under 44 px.

## Goals

*   A score is never shown as if it belonged to another spot or other settings. While a new search runs, the old score stays, faded, as today. A picked address leaves the box when another spot is chosen.
*   When a search, the server or the whole base map fails, the page says so once and says what still works.
*   When a button that has keyboard focus disappears in the flows of Changes 2 and 6, focus moves to something useful, not to the bare page.
*   The first screen, the borough jumps, the walking times and the labels can be read and trusted at all three sizes.
*   Each change passes its check below, `npm test` and `npm run build` pass, and any one change can be reverted without the others.

## Non-Goals

*   A redesign, new views, new settings or new data.
*   Any change to the server, the API, the scoring formula or the default weights.
*   New dependencies, dark mode, gradients or decorative motion.
*   Problems that only a real phone, Safari, Firefox or a screen reader can show. None of those was used.

## Changes

Ordered by the author's judgment of benefit to visitors against effort. Paths are under `client/src/` unless they start with `docs/`. "The docs" means `docs/how-it-works.md`. Screenshots are in the local folder `.egm/evidence/`, which is not in the repository; its `README.md` lists the spot, view, settings and size of each.

All ten were tried together in a throwaway copy of the client. "Tried" below means seen there, in Chromium, against the local API.

### Change 1: The score, its settings and the address belong to the chosen spot

*   **Evidence:** `08-dropped-second-search_desktop.png`, `02-map-click_desktop.png`; `App.jsx:332-338`; `components/AddressSearch.jsx:21`; `components/ResultsPanel.jsx:77`.
*   **Problem, on phone and desktop:**
    *   If the connection drops during a second search, the first spot's score, list and markers stay, while the page's URL and Share link already name the new spot. A server error (503) clears them; a dropped connection or timeout doesn't.
    *   After a failed search, or while a second search is still running, changing a setting can remove the error and bring no score, or show the old spot's score as the new one's. After a park click, it removes the "Use the nearest street" button.
    *   If a change of needs can't be scored, the "Using:" line names the new needs beside the old score.
    *   After a map click, the address box still shows the address searched before.
*   **Proposed behavior, phone and desktop:**
    *   A search that gets no answer clears the old result, as a server error already does. The message and **Try again** stay. This includes switching between walking and wheelchair, which is also a full search.
    *   When a setting changes and the latest search has no score yet, the spot is searched in full as soon as the server answers. Until then the search's own message stays, with its button, and the old score stays faded.
    *   The "Using:" line and the opening time in the list come from the settings the score was made with.
    *   The address box empties when the chosen spot is no longer the one picked in it. Text that was typed or edited, but not picked, stays.
*   **Copy:** none.
*   **Accessibility:** the box is emptied without moving focus.
*   **Files:** `App.jsx`, `components/AddressSearch.jsx`, `components/ResultsPanel.jsx`.
*   **Tests:** `App.test.jsx`, ten: a dropped second search leaves no score and shows **Try again**; changing a preset after a failed search brings a score; changing it after a refusal keeps the button; changing it after a dropped search, then pressing **Try again**, still shows a refusal; changing it during a second search brings that spot's places; a failed change of needs keeps the old score without "Using: Student"; choosing another spot empties a picked address; typed text stays; new settings are named once they have a score; an update that failed while a search was running is tried again.
*   **An update that fails while a search is running:** it is tried once more when that search brings a score. If it fails again, the usual message and **Try again** show.
*   **Pass/fail check:** search "120 Broadway", pick the first suggestion, click another street: the box is empty. Go offline, click a third street: no score is shown. Go online, press **Try again**: a score shows. Tried.

### Change 2: Focus lands on the way forward

*   **Evidence:** measured at all three sizes. `03-park_phone.png`; `components/CityMap.jsx:291`; `components/ResultsPanel.jsx:140`; `App.jsx:389-390`.
*   **Problem, on phone and desktop:** the docs (item 12) say focus moves to a message's **Try again**, and the code does the same for "Use the nearest street". After a refused spot, though, the map note takes focus for its ✕. After "Use the nearest street", "Use my location" or the note's ✕ is pressed, the button disappears and focus falls to the page.
*   **Proposed behavior, phone and desktop:** the map note no longer takes focus. Pressing any button in a panel message, or "Use my location", moves focus to the panel's title, as "Use mine" on shared settings already does. Closing the note moves focus to the map. If the same problem comes back, the new message's button takes focus again.
*   **Copy:** none.
*   **Accessibility:** this is WCAG 2.4.3 (focus order). The note stays reachable by Tab and its ✕ keeps its name.
*   **Files:** `components/CityMap.jsx`, `components/ResultsPanel.jsx`, `App.jsx`, `docs/how-it-works.md`.
*   **Tests:** `App.test.jsx`, two: focus after "Use the nearest street", and focus after **Try again** fails the same way. The note needs a real map, so it is checked by hand.
*   **Pass/fail check:** open `?lat=40.77200&lng=-73.97500` (Central Park): focus is on "Use the nearest street". Press Enter: focus is on the title. Tried, also with "Use my location" and the note's ✕.

### Change 3: Walking times stay readable

*   **Evidence:** `03-strong_desktop.png` ("Harvey Milk High School · 2 …"), `03-strong_tablet.png`, `05-wheelchair-open_phone.png`, `09-long-names_phone.png`; `components/CategoryRow.jsx:36-39`; `styles/panel.css:129-134`.
*   **Problem:** the name and the time are cut as one string, so a long name removes the time. It happened at 1440 and 768 px with ordinary names, and at 390 px with a time of day picked, which adds "(hours unknown)" to some names.
*   **Proposed behavior, phone and desktop:** still one line per category. The name is cut with "…"; the time never is. The row under the score on phones (`SelectedRow.jsx`) already works this way, so both share one rule. "(hours unknown)" stays with the name and can be cut; opening the row shows it in full.
*   **Copy:** unchanged ("Groceries H Mart · 6 min").
*   **Values:** 4 px (`--space-1`) between label, name and time. The time uses `--color-muted` and `--text-sm`, like the name.
*   **Accessibility:** the row's name for screen readers and its hover title are unchanged.
*   **Files:** `components/CategoryRow.jsx`, `styles/panel.css`, `docs/how-it-works.md`.
*   **Tests:** `App.test.jsx`, one: the row's accessible name holds the full place name and "2 min", and the time is in its own element.
*   **Pass/fail check:** at Astor Place (`?lat=40.72998&lng=-73.99130`), all six times are whole at 390, 768 and 1440 px. Tried, also with a 76-letter name.

### Change 4: The first screen says what you'll get

*   **Evidence:** `01-first-visit_phone.png`, `01-first-visit_desktop.png`, `06-score-map_phone.png`; `components/ResultsPanel.jsx:178-180`.
*   **Problem:** the only explanation is "Pick a spot on the map to see what's within a 15-minute walk." It names neither the idea, nor the places, nor the score. "About this map" explains the idea but is out of sight on phones. The same line repeats under the Score map and Gap finder boxes, which have their own text.
*   **Proposed behavior, phone and desktop:** new text in Your walk before the first search. No such line in the other two views.
*   **Copy:** "In a 15-minute city, groceries, transit, a pharmacy, a doctor, a park, and a school are all within a 15-minute walk. Search an address or pick a spot to see its score out of 100."
*   **Values:** four lines instead of two at 390 px. Before a search, the sheet at peek covers 48 px more of the map in Your walk and 56 px less in Gap finder.
*   **Accessibility:** the text stays in the panel's status region, in `--color-muted` on white (6.2:1).
*   **Files:** `components/ResultsPanel.jsx`.
*   **Tests:** `App.test.jsx`, one: the first screen contains "score out of 100"; with `?view=heat` it doesn't.
*   **Pass/fail check:** open the page with no spot: the text shows whole at 390 x 844 without moving the sheet. Switch to Score map: it's gone. Tried.

### Change 5: "Go to…" centers the borough above the phone sheet

*   **Evidence:** `06-gap-staten-island_phone.png`; `components/CityMap.jsx:214-222` and `:342-343`.
*   **Problem:** the jump fits the borough to the whole map, although the sheet covers the bottom of it. In Gap finder, most of Staten Island and its ★ are hidden. After picking Queens, the panel is titled "Gap finder: Bronx", because it names the borough in the middle of the uncovered part.
*   **Proposed behavior, phone:** the borough's middle goes to the middle of the part between the map buttons and the sheet at peek, at a zoom that fits the borough there if the map allows it. The sheet itself doesn't move. If it is open, the borough is centered for when it's lowered. A borough picked before the map has loaded is placed the same way, and stays centered while the sheet grows, also when a score is already showing.
*   **Proposed behavior, desktop and tablet:** nothing covers the bottom of the map, but the borough now also clears the map buttons at the top.
*   **Copy:** none.
*   **Accessibility:** with reduced motion the map still jumps instead of flying (MapLibre does this).
*   **Limit:** the map's smallest zoom is 10, and at that zoom only the Bronx fits whole in the space Gap finder leaves on a 390 x 844 phone. The others are centered and cut at the edges. For groceries, the first category, Staten Island's ★ is in view, and Manhattan's and one of Queens' are under or near the map buttons. See "Decisions for Kevin", 5.
*   **Files:** `components/CityMap.jsx`, `docs/how-it-works.md`.
*   **Tests:** none new; the jump needs a real map. `components/clearArea.test.js` covers the space it uses.
*   **Pass/fail check:** at 390 x 844 in Gap finder, each of the five boroughs in "Go to…" gives a panel with its own name, and Staten Island's ★ for groceries is above the sheet. Tried in 25 cases: five boroughs, each with no spot, with a score, in wheelchair mode, with the sheet hidden, and picked before the map loaded.

### Change 6: A base map that can't load says so

*   **Evidence:** `08-tiles-failed_desktop.png`, `08-tiles-failed-first-visit_phone.png`, `08-tiles-failed-score-map_desktop.png`, `08-no-webgl_phone.png`; `components/CityMap.jsx:373`; `components/ErrorBoundary.jsx:3-7`.
*   **Problem, on phone and desktop:** the base map comes from Stadia Maps in two parts: a style, then map tiles. If the style can't be fetched, the map stays blank, clicks do nothing and the Score map says "Loading…" for good. If only the tiles hang, clicks do nothing either. If the browser has no WebGL 2, the message says to reload, which brings the same message back.
*   **Proposed behavior, phone and desktop:**
    *   The style can't be fetched, or doesn't answer in 30 seconds: the existing "The map couldn't load" message takes the map's place, with its **Reload the page** button.
    *   The tiles fail or hang: clicks, the walking area and the markers work on a plain background.
    *   No WebGL 2: a new message without a button.
    *   Whenever there is no map, including a failed download or a crash: the map buttons are hidden, the panel stays on Your walk, "Go to Manhattan" isn't offered, and opening a category doesn't lower the phone sheet. The URL and Share keep the view that was picked, so a reload, or someone whose map works, gets it. Search, the score and the list keep working.
*   **Copy, no WebGL 2:** title "This browser can't draw the map". Text "Search still works. To see the map, turn on hardware acceleration in the browser's settings, or use another browser."
*   **Copy, "Use my location" outside the city:** "You're outside NYC. Search an address or pick a spot in the city." It said "on the map", and there may be none.
*   **Accessibility:** the message uses the existing `role="alert"`. If a map button had focus when it went away, focus moves to **Reload the page**. The no WebGL 2 message has no button, and appears while the page is loading, so it doesn't take focus.
*   **Limits:** if only the tiles fail, no message explains the missing streets. With no map, two texts still offer to "pick a spot", and if address suggestions fail too, the box still says "You can still click the map."
*   **Files:** `App.jsx`, `components/CityMap.jsx`, `components/ErrorBoundary.jsx`, `docs/how-it-works.md`.
*   **Tests:** `components/ErrorBoundary.test.jsx`, one: an error named `GPUInitializationError` shows the new title and no button, and `onError` is called once. `App.loading.test.jsx`, two: when the map can't be downloaded at `?view=heat`, the map buttons and the Score map box are gone and the URL still has `view=heat`; a link to New Jersey loses "Go to Manhattan" when the map then fails.
*   **Pass/fail check:** block `tiles.stadiamaps.com` and load the page: the message shows. Start Chromium with `--disable-gpu --disable-webgl --disable-webgl2 --disable-software-rasterizer`: the new message shows, and a link to a spot still gives a score. Tried, also with focus on a map button, and with tiles that hang and a style that hangs (message at about 30 s).

### Change 7: Labels say what they measure

*   **Evidence:** `06-heat-wheelchair_desktop.png`, `03-strong_phone.png`; `components/LayerInfo.jsx:31`; `data/format.js:4`; `components/BoroughPicker.jsx:26-30`.
*   **Problem, on phone and desktop:** the Score map is always for walking at any time of day, but its box says "based on your needs", which include wheelchair mode. A wheelchair user can read walking scores as their own. In wheelchair mode, places are also listed as "2 min walk". At Astor Place the rank says "Better than 100% of NYC", which can't be true of a spot in NYC.
*   **Proposed behavior, phone and desktop:** the Score map's text always says what it measures. Times read "2 min" everywhere, as the category rows already do. A rank never says more than 99%. Gap finder's text stays: it doesn't mention needs, and it already says "within a 15-minute walk".
*   **Copy, Score map:** "How walkable each block is, weighted by your needs. Always on foot, not by wheelchair, at any time of day. Pick a street to see its score."
*   **Privacy:** the text is the same for everyone, so it says nothing about the visitor. URLs and Share links don't change.
*   **Accessibility:** plain text in the box.
*   **Files:** `components/LayerInfo.jsx`, `components/BoroughPicker.jsx`, `components/SelectedRow.jsx` (a comment), `data/format.js`.
*   **Tests:** new `data/format.test.js` and `components/BoroughPicker.test.js`, one each. In `App.test.jsx`, the expected names that end in "min walk" now end in "min".
*   **Pass/fail check:** open Score map: the text shows. At Astor Place the rank says "99% of NYC". Tried.

### Change 8: One message per problem, in minutes

*   **Evidence:** `08-api-down-search_phone.png`, `08-rate-limited_desktop.png`; `components/ResultsPanel.jsx:151-159`; `errors.js:4-6`.
*   **Problem, on phone and desktop:** when the server is down, a search shows two red messages, each with **Try again**. If only the first check of the server failed, "Can't connect" also stays beside a later answer such as "That's in Central Park". A visitor who is blocked for searching too much reads "Too many requests. Try again in 852 seconds."
*   **Proposed behavior, phone and desktop:** the general "Can't connect" message is hidden while a search is running, while a search's own error offers **Try again**, and after a search gets any answer that isn't a server error, even if the first check fails later. For a wait over a minute, the message gives minutes.
*   **Copy:** "Too many requests. Try again in about 15 minutes." The number is the `Retry-After` header in seconds, divided by 60 and rounded up. With a shorter wait, or no such header, the server's text stays. Account forms use the same function, so the wording has to fit them too.
*   **Trade-off:** the better place for this text is the server, which is out of scope, so the client replaces it.
*   **Accessibility:** one alert is announced instead of two, and none returns while a retry runs.
*   **Files:** `App.jsx`, `errors.js`.
*   **Tests:** `errors.test.js`, one: waits of 852 and 30 seconds, and no header. `App.test.jsx`, three: with every request rejected, a search shows one **Try again**, and no alert shows while it is tried again; a refusal after a failed first check shows only the refusal; a first check that fails after a search was answered shows nothing.
*   **Pass/fail check:** stop the API and open a link to a spot: one red message. Start the API and press **Try again**: the score shows and no message is left. Tried.

### Change 9: Reduced motion covers markers, and the sheet's handle is visible

*   **Evidence:** `styles/map.css:244-246`; `styles/panel.css:98`; measured with reduced motion on.
*   **Problem:** markers still change size gradually with reduced motion on, against the docs. The sheet's handle bar is 1.4:1 against white, under the 3:1 that WCAG 1.4.11 asks for, and it is the only sign that the sheet moves.
*   **Proposed behavior, phone:** both are fixed. **Desktop:** the marker fix only; there is no handle.
*   **Copy:** none.
*   **Values:** the handle bar uses `--color-muted` (6.2:1).
*   **Accessibility:** the marker transition runs only with `prefers-reduced-motion: no-preference`.
*   **Files:** `styles/panel.css`, `styles/map.css`.
*   **Tests:** none; jsdom doesn't apply these styles.
*   **Pass/fail check:** with reduced motion on, `.place-marker .glyph` has a transition of 0 s. The handle bar's color is `#5a6172`. Tried.

### Change 10: Bigger targets

*   **Evidence:** measured: "Use my location" and "About this map" 21 px tall, zoom buttons 29 x 29, the map note's ✕ 19 x 22.
*   **Problem:** the docs say "Buttons and rows are at least 44 px tall". These four are not, and neither are the five under "Not changed".
*   **Proposed behavior, all sizes:** the two links get an unseen 44 px tall area to tap, as the "?" already has a larger one. Nothing on screen moves. The ✕ becomes 44 x 44.
*   **Proposed behavior, touch screens from 768 px:** zoom buttons are 44 x 44. With a mouse they stay 29 x 29. Phones have no zoom buttons.
*   **Copy:** none.
*   **Values:** `--tap-target` (44 px). The note's right padding grows from 24 to 44 px, so its text clears the ✕.
*   **Accessibility:** the area over "Use my location" ends below the address box. On phones it covers the top 7 px of the text under it, as wide as the link; that text can't be pressed.
*   **Not changed:** Share, Save spot, phone Sign in and the handle are 32 px tall. The "?" is 18 px with a larger unseen area, still under 44 px. A comment in `styles/panel.css` (line 607) gives the reason for Save spot. See "Decisions for Kevin", 8.
*   **Files:** `styles/panel.css`, `styles/map.css`.
*   **Tests:** none; jsdom has no layout.
*   **Pass/fail check:** with touch emulation at 768 px, `document.elementFromPoint` finds each link over 44 px of height, and zoom buttons measure 44 x 44. The ✕ measures 44 x 44 at 390 and 1440 px. Tried.

## What stays the same

*   The scoring formula, default weights, six categories, data sources, API and server.
*   The three views, and searching without an account.
*   Wheelchair mode's privacy rules in URLs and Share links.
*   Atkinson Hyperlegible, category colors and letters, the viridis score map and the neutral look.
*   Contrast, keyboard and screen reader support, and reduced motion, except where a change above improves them.
*   MapLibre in its own download, and the free hosting plan.
*   Choices explained in the docs, such as the three sheet positions and small dots for farther places.

## Critical User Journeys (CUJs)

### CUJ 1: A second search with a bad connection

*   **Given**: a score is showing for one spot.
*   **When**: the visitor clicks another street and the connection drops.
*   **Then**: the old score is gone, one message says the server can't be reached, and **Try again** has focus.

### CUJ 2: A keyboard user picks a park

*   **Given**: the visitor opens a spot in Central Park.
*   **When**: the message appears and they press Enter.
*   **Then**: the nearest street is searched, and focus is on the panel's title. Tab goes on through the address box to the new score's links.

### CUJ 3: Finding gaps on a phone

*   **Given**: Gap finder is on, at 390 x 844, with or without a score showing.
*   **When**: the visitor picks "Go to… Staten Island".
*   **Then**: the panel is titled "Gap finder: Staten Island", and the middle of the island is in the middle of the uncovered map.

## Technical Plan (Architecture)

All changes are inside the existing components. No new component, hook, token or dependency is added. Numbers in the diagram are changes; 8 is in `App.jsx` and `errors.js`, and 9 and 10 are only CSS.

```text
App.jsx  (state, requests; keeps the settings each result was made with (1))
 ├─ ResultsPanel     ← used (1); buttons in messages move focus to the title (2)
 │   ├─ AddressSearch  ← point (1)
 │   ├─ CategoryRow    time in its own element (3)
 │   └─ LayerInfo      text (7)
 ├─ MapView          map buttons; not drawn when mapFailed (6)
 └─ ErrorBoundary    ← onError (6); picks the message by the error's name
     └─ CityMap      note and focus (2); showBounds (5); throws if the style can't load (6)
```

*   **Settings of a result.** `result.mode` already holds how the visitor got around when the score was made. `result.used` does the same for all the settings.
*   **The address box** remembers the spot it last picked and forgets it when the text is edited. `App` doesn't need to know what the box says.
*   **A changed setting** still sends the light request that updates a score. Only if its answer finds no score from the latest search does the client search in full.
*   **Borough jumps** use the same middle (`clearMiddle`) that decides which borough the panel names. MapLibre's own `fitBounds` was tried first. When a borough doesn't fit at the smallest zoom, it puts the middle somewhere else, and the panel named the wrong borough.
*   **Map failure** has one owner. `CityMap` turns a failed style into a thrown error, so it takes the same path as a failed download: `ErrorBoundary` picks the message and tells `App` through `onError`. `App` keeps one flag, `mapFailed`.

## Alternatives Considered

### Alternative A: Redesign the first screen and the phone sheet

*   **Pros**: could show a sample result and leave more room for the map.
*   **Cons**: changes a layout that returning visitors know, and undoes choices the docs explain.
*   **Reason for Rejection**: it is a redesign, which is a non-goal. Change 4 covers the missing explanation with two sentences.

### Alternative B: Name the new spot in the address box after a map click

*   **Pros**: the visitor sees what they clicked.
*   **Cons**: our server returns no address for a point. The city's address service, which already gives the suggestions, can look one up, but that is another request per click and sends it the spot.
*   **Reason for Rejection**: an empty box makes no false claim, and needs no request.

### Alternative C: Try the base map again automatically

*   **Pros**: a short outage would fix itself.
*   **Cons**: needs a second loading path, and sends more requests to a free tile service that is already failing.
*   **Reason for Rejection**: the message with a reload button already exists. One timer, with no extra requests, is enough to notice a style that hangs.

### Alternative D: Turn off the Score map in wheelchair mode

*   **Pros**: no walking score could be mistaken for a wheelchair one.
*   **Cons**: removes a view from people it still informs.
*   **Reason for Rejection**: saying what the map measures is enough, and takes nothing away.

## Rejected ideas

| Idea | Why not |
| --- | --- |
| Duration and easing tokens | A handful of short transitions, already consistent |
| Colors or shrinking for pressed buttons | No pressed style exists, but browsers show their own tap highlight. Whether more is needed can only be judged on a real phone |
| Counting the score up, fading in the score map, staggering rows | People are reading the data; motion delays it |
| A springier sheet or a drawer curve | Taste, until someone tests it on a phone |
| A taller stand-in for the score | The layout shift it causes (Cumulative Layout Shift) is at most 0.035, under the 0.1 limit |
| Merging near-duplicate suggestions ("120 B'way", "120 Broadway") | They come from the city's data; guessing which to hide could hide a real address |
| Arrows on category rows | The rows already highlight and open; six arrows add clutter for a small gain |
| Closing dialogs by clicking outside | Close and Escape work, and a stray click could lose a half-filled form |
| `theme-color`, `viewport-fit`, pull-to-refresh settings | Can't be judged without a real phone |
| Bigger letters in phone markers | The docs chose small markers for dense blocks, and the list repeats each letter |
| Moving the "?" to one fixed place | The docs explain where it sits, and no evidence shows that it hurts |

## Risks and Limits

*   **Clearing the box too eagerly (Change 1).** Only text that came from a picked suggestion is cleared. If this misfires, revert Change 1; nothing is stored.
*   **A false "map couldn't load" (Change 6).** Only an error or 30 seconds of silence before the style has loaded counts. On a connection that slow, the visitor loses the map until a reload; search keeps working.
*   **Drawing before the tiles arrive (Change 6).** The score map's colors can show briefly before the streets do. The end state is the same.
*   **More searches (Change 1).** Changing a setting after a failed search can send one full search, which counts toward the rate limit.
*   **Privacy and security.** No new kinds of request, storage or URL parameters.
*   **Performance.** No new downloads or libraries.
*   Changes 1, 5, 6, 8 and 10 list limits of their own.
*   **Not tested:** see "Non-Goals". The Verification Plan lists what to check on a real phone.

## Decisions for Kevin

The default is used unless Kevin, who also owns the site, chooses otherwise.

1.  **First screen.** Default: the two sentences in Change 4. Alternatives: add a "See an example" link that opens Astor Place, or a sample score.
2.  **Address box after a map click.** Default: empty it. Alternative: ask the city's address service for the nearest address (Alternative B).
3.  **"2 min" instead of "2 min walk"**, for everyone. Alternative: keep "walk" outside wheelchair mode, which means passing the mode through five components.
4.  **The score scrolls away while settings change** (`05-settings-open_phone.png`, `05-wheelchair_desktop.png`). Default: leave it. Alternative: a one-line score that stays at the top, a larger layout change than any here.
5.  **Boroughs that don't fit on phones in Gap finder.** Default: center them. Alternatives: a smaller minimum zoom, moving to the ★ instead of the borough, or keeping the borough and panning just enough to show the ★.
6.  **A category with nothing in reach** (`04-category-empty_phone.png`). Tapping it highlights the row and opens nothing. Default: leave it, since the row already says "None within 15 min". Alternative: a link from there to Gap finder for that category. It suits the site's purpose but is a new feature.
7.  **Zoom buttons with a mouse.** Default: keep 29 px. Alternative: 44 px everywhere, as the docs' wording suggests.
8.  **Other targets under 44 px:** Share, Save spot, phone Sign in, the handle and the "?". Default: leave them. The docs say all buttons are at least 44 px, so the alternatives are to make these bigger or to note the exceptions there.
9.  **Very large browser text.** With the browser's default text size at 24 px, the tablet panel clips 29 px of the score's text; at 32 px, the desktop panel clips 118 px. Zooming the page to 200% clips nothing. Default: leave it for a fix of its own.
10. **Tiles that fail.** Default: no message, since everything else works. Alternative: one line in the panel saying the streets can't be drawn.
11. **The length of this document.** A reviewer suggested moving values, files and tests out of each change, since the plan repeats them. Default: keep them, as you asked for them.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

One slice per change, with the same number, in this order, each in its own commit. Slice 0 adds shared test helpers and is never reverted. Paths are under `client/`, except `docs/how-it-works.md`, which is at the repository root.

*   Run `npm test` and `npm run build` in `client/` after each slice.
*   Change an existing assertion only where this document changes the text it checks (slice 7).
*   Put each slice's tests in `src/App.test.jsx` where its section says. Tests from different slices placed next to each other would cause a conflict when one slice is reverted.
*   Commit messages carry no co-author lines.

A working version of the code and tests, without the docs, is in the local file `.egm/prototype.patch`. It applies to `main` at 8a3876f with `git apply --directory=client`, passes 105 tests and builds. Reverting any one of the ten slices from it left the tests and the build passing.

### Slice 0: Test helpers

#### `src/App.test.jsx` (Modify)

Add before `describe("a shared link's settings")`:

*   `mapClick(point)`: calls `map.props.onMapClick(point)` inside `act`, then waits 1000 ms.
*   `answer(other)`: replaces `fetch` with one that returns `other(url)`, or the usual answer when that is undefined.
*   `failure(status, body, headers)`: an answer that isn't ok.
*   `failPlaces()`: uses `answer` to give `/api/places` a 503.
*   `inPark()`: the 422 the server gives for a park, with `X-Suggest: nearest-street`.
*   `oldScore()`: the element whose text starts with "Score 45 out of 100", or null.

### Slice 1: The score, its settings and the address belong to the chosen spot

#### `src/App.jsx` (Modify)

*   In `findWalkingArea`, in the `catch` block, call `setResult(null)` right before `setMessage`.
*   Add `resultRef`, updated on every render like `settingsRef`, and placed right before it.
*   In `rescore`, add `const hasScore = () => resultRef.current?.id === searchId`, using its existing `searchId` and the `id` each result already has. False means that the latest search failed or is still running. Then:
    *   call `setStatus("loading")` at the start, and `setStatus("done")` at the end, only if `hasScore()`;
    *   if the request throws, pass the error on only if `hasScore()`; otherwise return;
    *   on `!res.ok`, return if there is no score, before the message is touched;
    *   in both of these cases, note the search's id in a new ref, `missedRescore`. When that search brings a score, `findWalkingArea` starts `rescore` again;
    *   on success with no score, call `findWalkingArea(point)` and return, before `setMessage(null)`.
*   Leave the `catch` block of `rescore` as it is; slice 2 edits it.
*   In `findWalkingArea` and in `rescore`, read `const used = settingsRef.current` before the request, and store it in the result as `used`.
*   Define `const used = result?.used ?? settings` near `openPlaces`. Pass `used` to `ResultsPanel`, and build `timeLabel` from `used.hour` and `used.weekday`.

#### `src/components/ResultsPanel.jsx` (Modify)

*   Accept `used`. The "Using:" line takes its preset from `used.weights`, and `hourLabel` its hour from `used.hour`.
*   Pass `point={selectedPoint}` to `AddressSearch`.

#### `src/components/AddressSearch.jsx` (Modify)

*   Add a prop `point`: the chosen spot as `[lat, lng]`, or null.
*   Add a ref `pickedPoint`, null at first. `pick(result)` sets it to `String([result.lat, result.lng])`. The input's `onChange` sets it to null.
*   Add an effect on `point`. If `pickedPoint` is null or equals `String(point)`, do nothing. Otherwise set it to null and the text to "".

#### `src/App.test.jsx` (Modify)

*   Before `describe("an old link, with only a spot")`, add the ten tests in Change 1. For an address, `answer` a URL containing `geosearch` with a GeoJSON feature shaped like `ADDRESS` in `App.loading.test.jsx`.

#### `docs/how-it-works.md` (Modify)

*   Item 7: after "Changing a setting re-requests only the score, not the shaded area", add that it searches in full if the last search brought no score.

### Slice 2: Focus lands on the way forward

#### `src/components/CityMap.jsx` (Modify)

*   In `Note`, add `focusAfterOpen: false` to the `Popup` options. In its `close` handler, if `document.activeElement` is the body, focus `map.getCanvas()` with `preventScroll: true`.

#### `src/components/ResultsPanel.jsx` (Modify)

*   On `<div className="messages">`, add an `onClick` that calls `titleRef.current?.focus()` when `event.target.closest("button")` finds one. It runs after the button's own handler.
*   `Starters` draws "Use my location". Give it an `onUseLocation` that calls the `onUseLocation` prop of `ResultsPanel`, then focuses the title.

#### `src/App.jsx` (Modify)

*   Add `tryRescoreAgain`, right before `rescore`, which calls `setMessage(null)` and then `rescore()`. Use it as the `retry` of both error messages in `rescore`. `Message` only takes focus when it appears or its text changes, so the old one has to go first.

#### `src/App.test.jsx` (Modify)

*   Before `describe("wheelchair mode")`, add the two tests in Change 2. Refuse only the first `/api/places` request, with status 422 and the header `X-Suggest: nearest-street`; answer `/api/nearest-street` with a point.

#### `docs/how-it-works.md` (Modify)

*   Item 12: after "keyboard focus moves to it", add that pressing a message's button moves focus to the panel's title.

### Slice 3: Walking times stay readable

#### `src/components/CategoryRow.jsx` (Modify)

*   `detail` becomes the place's name, or the existing "None…" text. `time` is `· N min` when there is a nearest place.
*   After the detail's `span`, add `{" "}` and, if there is a time, `<span className="category-row__time">`. The space keeps the name and time apart for screen readers. The `title` joins the detail and time. The rounding is a copy of the one in this file; `formatMinutes` only returns the same text after slice 7.

#### `src/styles/panel.css` (Modify)

*   Replace the `.category-row__line` rule, and the two rules for `.selected-row__text` further down with their comment, by:
    *   `.category-row__line, .selected-row__text`: `display: flex; gap: var(--space-1); align-items: baseline; white-space: nowrap`.
    *   `.category-row__line .category-row__detail, .selected-row__text .category-row__label`: `overflow: hidden; text-overflow: ellipsis`. The category's label in the list is not here, so it is never cut.
*   `.category-row__time` shares the color and size of `.category-row__detail`, with `flex: none`.

#### `src/App.test.jsx` (Modify)

*   Before `describe("picking a category or place in the panel")`, add the test in Change 3, with `listNearest` returning a named place 2 minutes away.

#### `docs/how-it-works.md` (Modify)

*   "Each category is one line…": after "a long name is cut off with '…'", add "but never the walking time".

### Slice 4: The first screen says what you'll get

#### `src/components/ResultsPanel.jsx` (Modify)

*   Show the intro only when `view === "walk"`, with the copy in Change 4.

#### `src/App.test.jsx` (Modify)

*   Before `describe("the page's address")`, add the test in Change 4.

### Slice 5: "Go to…" centers the borough above the phone sheet

#### `src/components/CityMap.jsx` (Modify)

*   Give `showPosition` a third parameter, `duration = 0`, passed to `easeTo`, and update its comment, which says "at once".
*   Add `showBounds(map, corners, duration = 0)` below it. It asks `map.cameraForBounds` for the zoom that fits, with padding `areaPadding(map, "peek") ?? FIT_PADDING`. (`areaPadding` already returns null when less than 120 px is clear.) Then it calls `showPosition` with `{ center: [lat, lng], zoom }`, the middle of the bounds and `Math.max(fit?.zoom ?? MIN_ZOOM, MIN_ZOOM)`, and returns that object.
*   `FitTo` calls `showBounds(map, target.bounds, 600)` instead of `fitBounds`.
*   In the effect that creates the map, remove the `bounds` and `fitBoundsOptions` options. After `if (start.map) showPosition(…)`, add `else if (start.bounds) pinned.current = showBounds(m, start.bounds)`. `Restore` already puts a pinned position back in the middle each time the sheet grows.
*   `FitArea` leaves a pinned borough alone for the walking area that was already there when the map was made (`skipKey`).

#### `docs/how-it-works.md` (Modify)

*   "The map opens on Manhattan…": add that on phones "Go to…" centers the borough above the sheet.

### Slice 6: A base map that can't load says so

#### `src/components/CityMap.jsx` (Modify)

*   Add `STYLE_TIMEOUT_MS = 30_000` and state `failed`, false at first.
*   In the effect that creates the map, replace `m.on("load", …)` with `m.once("style.load", …)`. The `load` event also waits for tiles.
*   Before it, start a timer of `STYLE_TIMEOUT_MS` that sets `failed`. Clear it when the style loads and in the effect's cleanup.
*   Add an `error` listener that logs with `console.error` (MapLibre stops logging once there is a listener) and sets `failed` if the style hasn't loaded. Keep that in a local `let styled = false`, set to true in the `style.load` handler. Don't use `map.isStyleLoaded()`, which is also false while tiles load.
*   After all hooks, if `failed`, throw an `Error` whose `name` is `MapDownloadError`.

#### `src/components/ErrorBoundary.jsx` (Modify)

*   Add `noWebGL` to `FALLBACK` with the copy in Change 6 and `reload: false`. Show the button unless `reload` is false.
*   Choose the entry by the error's name: `MapDownloadError` gives `mapDownload`, `GPUInitializationError` (MapLibre's name for a missing WebGL 2) gives `noWebGL`, anything else gives the boundary's `name`.
*   Call `this.props.onError?.()` in `componentDidCatch`.

#### `src/App.jsx` (Modify)

*   Rename the view's state value to `pickedView`. Add state `mapFailed`, and `const view = mapFailed ? "walk" : pickedView`. Use `pickedView` in `place` and in the dependencies of the effect that writes the URL.
*   Draw `MapView` only when `mapFailed` is false. Give the map's `ErrorBoundary` an `onError` that sets `mapFailed`.
*   Add an effect on `mapFailed`: if it's true and `document.activeElement` is the body, focus the first button in `.map-wrap`.
*   When `mapFailed`: picking a category doesn't call `setSheet("peek")`.
*   Give the "Go to Manhattan" action `needsMap: true`. Rename the message's state value to `lastMessage`, and next to `view` define `message` as `lastMessage` without its `action` when `mapFailed` and the action needs the map. This is decided on each render, because the message can be older than the failure.
*   Change the "You're outside NYC" text as in Change 6.

#### `src/components/ErrorBoundary.test.jsx`, `src/App.loading.test.jsx` (Modify)

*   Add the tests in Change 6 at the end of each file.

#### `docs/how-it-works.md` (Modify)

*   Item 12, "Searching works before the map has downloaded…": the message also appears when the base map can't be fetched; a browser that can't draw the map gets its own message; the map buttons are hidden while there is no map.

### Slice 7: Labels say what they measure

#### `src/components/LayerInfo.jsx` (Modify)

*   Replace the Score map's text with the copy in Change 7.

#### `src/data/format.js` (Modify), `src/data/format.test.js` (Create)

*   `formatMinutes` returns `N min`. Update its comment, and the examples in the comment at the top of `src/components/SelectedRow.jsx`. Test 4.2 ("4 min") and 0.2 ("1 min").

#### `src/components/BoroughPicker.jsx` (Modify), `src/components/BoroughPicker.test.js` (Create)

*   In `rankText`, show each percentage as `Math.min(percent, 99)`. Test a rank with a borough and one without, both at 100% of the city.

#### `src/App.test.jsx` (Modify)

*   In existing expectations, change "min walk" at the end of a name to "min".

### Slice 8: One message per problem, in minutes

#### `src/App.jsx` (Modify)

*   Pass `serverDown={serverDown && status !== "loading" && !message?.retry}` to `ResultsPanel`.
*   In `findWalkingArea`, at the top of `if (!res.ok)`, call `serverAnswered()` when `res.status < 500`, and also when a score arrives. It counts the answer and calls `setServerDown(false)`. `checkHealth` ignores its own failure if a search was answered after it started.

#### `src/errors.js` (Modify), `src/errors.test.js` (Modify)

*   The server already lets the browser read `Retry-After` (`server/main.py:292`). At the start of `errorText`, for status 429, read `Retry-After` as a number. If it's over 60, return the copy in Change 8 with `Math.ceil(seconds / 60)`. Add the test in Change 8 at the end of the file.

#### `src/App.test.jsx` (Modify)

*   At the end of the file, add the three tests in Change 8.

### Slice 9: Reduced motion covers markers, and the sheet's handle is visible

#### `src/styles/map.css` (Modify)

*   Put the `.place-marker .glyph` transition (lines 244 to 246) inside `@media (prefers-reduced-motion: no-preference)`.

#### `src/styles/panel.css` (Modify)

*   `.sheet-handle__bar`: `background: var(--color-muted)`.

### Slice 10: Bigger targets

#### `src/styles/panel.css` (Modify)

*   At the end: `.starters__location` and `.panel__about` get `position: relative`, and an `::after` with `content: ""; position: absolute; inset: -8px 0 -15px`. The links are 21 px tall, so the area is 44 px.

#### `src/styles/map.css` (Modify)

*   At the end:
    *   `.map-note .maplibregl-popup-content`: `min-height: var(--tap-target); padding-right: var(--tap-target)`.
    *   `.map-note .maplibregl-popup-close-button`: width and height `var(--tap-target)`.
    *   Inside `@media (pointer: coarse)`, `.map-wrap .maplibregl-ctrl-group button`: width and height `var(--tap-target)`.

### Verification Plan

*   **Test counts:** 85 before any change, 105 after slice 10.
*   **By hand:** each change's pass/fail check in Chromium at 390 x 844 (touch emulation) and 1440 x 900 (mouse), with the API and site started as `docs/development.md` says. Also at 768 x 1024 with touch for Changes 3 and 10, by keyboard for Changes 1, 2, 6 and 8, and with reduced motion on for Changes 5 and 9.
*   **Failures by hand:** block a host or go offline in the browser's developer tools (Network tab). For Change 8, stop the API.
*   **Screenshots:** for each change that names one, retake it with the spot, view, settings and size in `.egm/evidence/README.md`. Changes 9 and 10 are measured instead.
*   **Revert check:** `git revert` of any one of slices 1 to 10, with the others in place, leaves tests and the build passing.
*   **On a real phone and tablet, for Kevin before merging.** The first three should pass; the rest are notes for later.
    *   The sheet's handle is easy to see, and drags as before.
    *   With the keyboard up, address suggestions can be read and tapped.
    *   On a tablet, the zoom buttons work at the first tap.
    *   Does a pressed button give enough of a sign without a color of its own? If not, that is a new change.
    *   With VoiceOver or TalkBack, are the messages in Changes 2, 6 and 8 read once?
