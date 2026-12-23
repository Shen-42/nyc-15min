# Compare two spots

*   **Author:** Kevin Chen
*   **Status:** Built, for review
*   **Date:** 2026-12-23

## Overview

After looking at two or more spots, a visitor can open "Compare with a recent spot" under the list of categories. A dialog puts the two spots side by side: the score, and for each of the six categories the minutes to the nearest place and the category's score, with the same settings for both.

## The Problem

Someone choosing between two apartments has to search the first, remember or write down a score and six times, search the second, and compare by hand. If they changed Needs or the time in between, the two scores use different settings, and they have to notice that the "Using" line changed.

The browser already keeps the last five spots looked at (`client/src/data/recent.js`), and one `/api/places` request returns everything the table needs.

## Goals

*   Two spots side by side in one tap, with the settings of the score on screen used for both.
*   One request for each comparison asked for, and none before.
*   The main result, the map, the address, history and the recent list stay as they were.

## Non-Goals

*   Three or more spots, or both shaded areas on the map.
*   A link to a comparison. It would need two spots in the address.
*   Saved places in the menu. They could be added later.
*   Naming a winner. What matters depends on the visitor.

## How It Works

**The link**, "Compare with a recent spot", comes after the category list. It shows when there is a score and at least one other recent spot. It is disabled while a search runs. On a phone it is in the part of the panel that shows when the sheet is fully open.

**The dialog** is the site's usual one, titled "Compare spots". For Grand Central, after the Brooklyn Museum (default settings, December 2026 data):

> This spot: **Near Grand Central–42nd Street, Manhattan**
>
> Compare with [Brooklyn Museum ▾]
>
> | | This spot | Other spot |
> | --- | ---: | ---: |
> | **Score** | 81 | 63 |
> | Groceries | 6 min · 59 | 7 min · 39 |
> | Subway | 2 min · 100 | 4 min · 66 |
> | … | | |
>
> Each row has the minutes on foot to the nearest place, then a score out of 100 that also counts the next few places.
>
> "None" means none within 15 minutes in OpenStreetMap, which misses some places. Its data is refreshed every month.

*   The menu lists the other recent spots, newest first, and starts at the newest. Map clicks are named after the nearest station, so names can repeat; the second gets "(2)". A spot from a shared link has no name, so "This spot" is left out.
*   Settings that aren't the defaults are named as in the panel: "Using: Parent needs · Open at 9 pm on Tuesday".
*   In wheelchair mode the first note says "by wheelchair". With a time chosen, the second begins: "Places with unknown hours are counted. 'None' means none open within 15 minutes…"
*   A category that is "Not needed" shows "Off" for its score, as in the panel.
*   The other spot is asked for with the exact request behind the score on screen, with only the position changed. So both have the same needs, mode, day and hour, even if the tab was left open past midnight.

### States

| State | What shows |
| --- | --- |
| Loading | "This spot" is filled in at once. The other column says "…", and a line says "Finding what's nearby…". |
| Errors | The panel's own messages and rule: "Try again" when offline, timed out, or a server error; no button for a refused spot (422) or too many searches (429) |
| Another spot picked, or the dialog closed, while waiting | The old answer is ignored |
| Back, while the dialog is open | The dialog closes |

### Accessibility

The native dialog keeps focus inside, Escape closes it, and focus then returns to the link. The table has headers and a hidden caption. When the answer arrives, a hidden status line says "Other spot: 63 out of 100." "Try again" moves focus to the menu.

### Privacy

Recent spots stay in the browser, as now. The comparison sends the API the position and settings, as any search does.

## Risks & Mitigations

*   **It uses the visitor's search limit** (30 a minute). Opening the dialog, picking another spot, or "Try again" sends one request.
*   **A first-time visitor won't see it** until a second spot. A spot opened from a shared link isn't kept in the recent list, so it doesn't count.
*   **A shop missing from OpenStreetMap looks like a difference between the spots.** The note says places are missing.

## Alternatives Considered

*   **Save every result with the recent spots** and make no request. They would have other settings, and go stale.
*   **A second address box in the dialog.** Searching the other spot first does the same, with one search box.

## Decisions for Kevin

1.  **Where the link goes.** Default: after the category list, so the answer comes first. Alternative: next to Share, where more people see it but the row gets crowded on a phone.

----------

## Detailed Implementation Plan

1.  **`client/src/data/recent.js`**: export `samePlace(a, b)`, now inside `addRecent`. `loadRecent` also drops entries without a numeric position.
2.  **`client/src/App.jsx`**: keep the query behind each score in `result.asked`, and its day in `result.used`, from both a search and a re-score.
3.  **`client/src/components/CompareSpots.jsx`** (create): the dialog. Its position comes from `result.asked`, not the selected spot, which changes before the score does. The request goes through `apiFetch`, with errors from `errors.js` shown by `Message.jsx`. The effect depends on the address asked for and a retry count, and its cleanup makes a late answer ignored. Cells use `score.categories[]` and `formatMinutes`.
4.  **`client/src/components/ResultsPanel.jsx`**: the link in `panel-more`; the dialog beside "How the score works", because `panel-more` is inert when a phone's sheet isn't open.
5.  **`client/src/styles/panel.css`**: `spots-table`, beside the admin table's `usage`, and rules for narrow screens.
6.  **`docs/how-it-works.md`**, **`README.md`**: one sentence each.

### Tests (`client/src/App.test.jsx`, with `showModal` and `close` stubbed)

*   No link after the first spot; a link after the second.
*   Opening it sends one request, equal to the search's except for the position, and fills both columns.
*   The main score, map, address and stored recent list don't change.
*   Repeated names are numbered. "None" and "Off" show. Back closes the dialog.
*   503 offers "Try again", which works; 429 doesn't; a late answer is ignored.
*   A damaged recent entry is dropped (`recent.test.js`).

### Pass/fail checks

*   For three pairs of landmarks, every cell equals the API's answer after rounding.
*   At 320, 390 and 1440 px, and at 390 px with 24 px text, nothing scrolls sideways. With 32 px text the table does, by 36 px.
*   Under 2 KB more to download, compressed.
