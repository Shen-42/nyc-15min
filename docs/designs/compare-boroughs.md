# Compare boroughs in Gap finder

*   **Author:** Kevin Chen
*   **Status:** Built, for review
*   **Date:** 2026-12-23

## Overview

Gap finder says how many blocks in one borough have, say, no pharmacy within a 15-minute walk. This adds a "Compare boroughs" link there. It opens a table with the share of such blocks in each borough and in the whole city, for any of the six categories. The build copies the counts from the grid files into the small index file that Gap finder already loads.

## The Problem

A student or reporter asking "which borough has the most blocks without a pharmacy?" has to move the map to each borough, write down five sentences such as "2,493 of 8,071 blocks in Bronx have no pharmacy", and divide, because every borough has a different total. The only table that puts them side by side is in the docs on GitHub, as counts, for three of the six categories.

In the grid built on December 2, 2026, the share of blocks with no grocery store in reach runs from 0.3% in Manhattan to 43.2% on Staten Island.

## Goals

*   From Gap finder, one tap shows all five boroughs and the city for the chosen category, and a menu there switches category.
*   Every number equals a separate count from the raw grid files.
*   Under 1 KB more to download, compressed, for the page and Gap finder together.
*   The dialog says what a block is, what is left out, and when the blocks were counted.

## Non-Goals

*   Anything about who lives there. The site has no such data.
*   Neighborhoods, which need boundaries the site doesn't have, or blocks missing several categories, which need an arbitrary line.
*   Wheelchair or time-of-day versions. The grid was built for walking at any time.
*   A link that opens the table, or a download of it.

## Behavior

**The link.** "Compare boroughs" is a text button under the Gap finder's sentences, in the row that also holds Share when no spot is chosen. It shows once the borough's numbers do. It is not on the Score map. If the counts are missing, it isn't there.

**The dialog** is the site's usual one, titled "Compare boroughs". It has the panel's "Show gaps for" menu, then, for pharmacies:

> **Blocks with no pharmacy within a 15-minute walk**
>
> | Borough | Share | Blocks with none |
> | --- | ---: | ---: |
> | Manhattan | 0.4% | 21 of 4,667 |
> | Brooklyn | 17.0% | 2,546 of 14,949 |
> | Queens | 26.2% | 5,627 of 21,462 |
> | Bronx | 30.9% | 2,493 of 8,071 |
> | Staten Island | 38.6% | 3,800 of 9,847 |
> | New York City | 24.6% | 14,487 of 58,996 |
>
> A block here is a square 100 meters on a side. These are shares of land, not of residents. Parks, airports, and other places where nobody lives are left out.
>
> Walking only. Opening hours are ignored. OpenStreetMap misses some places, so some of these blocks may have one. Counted December 2, 2026.

*   Boroughs keep the order of the "Go to…" menu, so a row stays put when the category changes.
*   Shares have one decimal. "0%" is only for none at all; anything above it but below 0.1% reads "Under 0.1%" (parks in Manhattan: 1 of 4,667).
*   The city's share is all its blocks with none over all its blocks, not an average of the five.

**Phone and desktop** are the same. The table fits a 320 px screen without scrolling sideways.

**States.** While the borough loads, "Loading…" shows, as now, without the link. If loading fails, the message with "Try again" shows, as now. The dialog itself loads nothing.

**Links and back button.** The dialog isn't in the address, like the site's other dialogs. Its menu changes the map and the address behind it, as the panel's menu does. Back closes it.

**Accessibility.** A real table with a caption, column headers and row headers. The browser keeps focus in the dialog, Escape closes it, and focus returns to the link. No color or motion carries meaning.

## Risks and Limits

*   **"43% of blocks" can be read as "43% of residents".** The note says it isn't.
*   **One share per borough hides differences inside it.** The map shows them.
*   **OpenStreetMap may cover some boroughs better than others**, and its data can be older than the count. The note says places are missing.
*   **If a release lacks a borough's grid,** the build leaves the counts out and the link doesn't show, so the city's total is never partial.
*   **The phone's sheet at peek** is one line taller when a spot is chosen. Swiping it down shows the map.

## Alternatives Considered

*   **All six categories in one table** (30 numbers). Too wide for a phone. The menu reaches all six.
*   **Loading all five grid files in the browser.** Same numbers, about 859 KB compressed.
*   **The table in the panel instead of a dialog.** It would cover the map on a phone.
*   **Only updating the table in the docs.** Few visitors see it.
*   **Sorting by share.** Reads as a ranking, and rows would jump between categories.

## Decisions for Kevin

1.  **The docs' own table** is from November 2026, so its numbers differ from the site's. Default: leave it, since it says so. Alternative: replace it with a pointer to "Compare boroughs".

--------------------------------------------------------------------------------

## Detailed Implementation Plan

In this order:

1.  **`client/scripts/gap-counts.mjs`** (create): `gapCounts(file)` returns `{ blocks: outside_park_count, grocery: cells, … }`, and `allGapCounts` returns all five boroughs' or nothing.
2.  **`client/scripts/fetch-grid.mjs`**: after the loop, read every saved file once and set `index.gaps = { built, boroughs: { [slug]: counts } }`.
3.  **`client/src/data/useGrid.js`**, **`App.jsx`**: return `gapCounts` (or null) and pass it on.
4.  **`client/src/components/GapCategory.jsx`** (create): the menu, moved out of `LayerInfo.jsx` unchanged. **`BoroughGaps.jsx`** (create): the dialog. It returns null without counts, sums the city, and formats the date in UTC, or New York would see the day before.
5.  **`LayerInfo.jsx`**: the link, before Share. **`ResultsPanel.jsx`**: the open state, and `BoroughGaps` next to the other dialogs. Inside `LayerInfo` it would be in the part of the sheet that a finger drags, and couldn't scroll.
6.  **`client/src/styles/panel.css`**: a `gaps-table` class beside `usage`, which the admin table shares, and rules for narrow screens.
7.  **`docs/how-it-works.md`, `docs/development.md`, `README.md`**: one sentence each.

### Tests

*   `gap-counts.test.mjs`: the counts, and none unless all five are there.
*   `App.test.jsx`: the five boroughs and the city, the date, closing on Back, "Under 0.1%", "0%", the menu, closing; no link on the Score map or without counts.

### Pass/fail checks

*   A separate Python count of the raw squares equals all 35 counts and 7 city sums.
*   Building twice gives the same `index.json`.
*   At 320, 390 and 1440 px, and at 390 px with 24 px text, nothing scrolls sideways. With 32 px text the table does, by 32 px.
*   Script, styles and `index.json` grow by under 1 KB, compressed.
