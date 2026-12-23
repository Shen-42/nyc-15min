# Cleaner controls

*   **Author:** Kevin Chen
*   **Status:** Built, for review
*   **Date:** 2026-12-23

## Overview

The site scores any spot in New York out of 100 by what's a short walk away, in six categories such as groceries. It has three views: Your walk (one spot's score, with the area within 15 minutes shaded on the map), Score map (every block's score) and Gap finder (blocks with no subway, park and so on nearby).

This design gives it one set of control styles, one left edge on the map and one in the panel, and a phone layout that shows more map. What it does doesn't change.

## The Problem

The results are in a panel beside the map. On phones the panel is a sheet over the map with three positions: *open*, *peek* (the score) and *hidden* (the handle). Measured on the current site:

*   On a 390x664 screen, about what an iPhone's Safari leaves, 254 px of the map is clear at peek (38%), 71 px in Score map and 8 px in Gap finder. The map's buttons take two rows.
*   The same job has several looks: three "pick one" styles, three link styles, four ways to open something.
*   The map's toolbar starts 12 px from the edge, its zoom buttons and label 10 px.
*   Nothing changes when pressed. The panel's lower items have uneven gaps.
*   The only thing in sight that opens the sheet is a handle with no words.

## Goals

*   At 390x664 at peek, with a score, nothing picked and no message: one row of controls on the map, the score in sight, and at least 350 px of clear map in Your walk, 270 in Score map and 260 in Gap finder. A prototype has 370, 288 and 274.
*   Every job has one style in every state. Text contrast is at least 4.5:1, a box's outline or an icon 3:1, and tap areas 44 px, except the circled "?" after the score, which opens "How is this scored?" (Decision 1).
*   Everything on the map starts at 12 px. Everything in the panel starts at one edge.
*   Nothing takes more than one extra tap, and a labeled button leads to all that moved.
*   The stylesheets get shorter than today's 2,117 lines.

## Non-Goals

New capabilities, category or score map colors, fonts or dependencies; dark mode. The only new buttons are Details (Settings before a score) and Cancel.

## Behavior

### Controls

Text is 16 px, except 12 px for "Go to" on phones, under its pin. Corners are 8 px on controls, 16 px on the sheet and dialogs. Only what floats has a shadow.

| Control | Use it for | Look |
| --- | --- | --- |
| Primary button | The one main action of a form | 44 px tall, 16 px side padding, dark fill, white text |
| Secondary button | Other actions: Details, Share, Save spot, Compare, Use my location | The same, with a light grey fill. In a message, white. In a row, equal widths |
| Quiet button | A small action beside something else: Sign in, Cancel, Remove | 44 px tall, 8 px side padding, no fill |
| Icon button | Close and clear | 44 x 44 px, a drawn ✕ with an accessible name |
| Pick one | 2 to 4 choices, all in sight: views, opening hours, walking or wheelchair, presets | A grey bar (white on the map) with 3 px of padding; the picked choice is dark |
| Menu | One of many | Native, 44 px, white, 1 px border at 3.4:1, a drawn arrow |
| Disclosure row | A setting that opens below its row: Opening hours, Needs, Customize, Saved places | 48 px, bold name, its value in grey and a chevron at the right, a line below |
| Category or place row | Pick it, on the map too | 48 or 44 px, no fill until hovered or picked |
| Text link | A link in text: About this map | Underlined, with an unseen 44 px tap area |

The address box looks like a menu with no arrow. Delete buttons are primary, in red.

| State | Grey or unfilled controls | Dark controls |
| --- | --- | --- |
| Default | `#eef0f4`, or none | `#1f2430`, white text |
| Hover (mouse only) | `#e2e5eb`; a text link's underline thickens | `#3a4150` |
| Pressed | `#d3d7df`, within 120 ms | `#505868` |
| Selected | Rows: `#eef0f4` and bold | The picked choice is dark |
| Loading (the only disabled state) | Muted text, 5.4:1 ("Finding you…") | `#5a6172`, white text |

Pressed buttons also shrink 2%, unless motion is reduced. Focus is a 3 px dark outline, 2 px away.

### Spacing

8 px inside a group, 16 px between groups (12 px in the phone's sheet at peek), 24 px between sections. A row's text is on the edge, and its grey reaches 8 px past it. The panel's edge is 16 px, or 24 px from 1280 px up.

### Phone, up to 767 px

**On the map**, one row: the three views at equal widths, then "Go to", a pin over the words, which opens the same menu of boroughs. At 320 px or with large text, "Go to" takes a second row and the views' names wrap. The label for the shaded area, "Shaded: 15-minute walk", moves into the open sheet.

**The sheet at peek**, from the top: the handle, the address box, the score, the picked category or place if any, then **Details** and **Share**. "Details" has a chevron and is apart from the handle. It opens the same sheet as a swipe up; then its chevron points up, and it closes the sheet. Before the first score, in Your walk, it's called "Settings", beside "Use my location".

**The open sheet** adds the title and Sign in at the top, and below the score: Save spot (where the site has accounts) and Compare (with another recent spot), the shading's label, the categories, the settings and About.

Before a score the title and Sign in show at peek too. After one, the title is out of sight there but remains the page's `h1` for screen readers. Focus that would go to it goes to Details.

**Score map and Gap finder** show their name, their legend or count, and a smaller score at peek. Details and Share are there with or without a score. The longer explanation and Compare boroughs are under Details.

**Search.** When the address box gets focus, the sheet moves up to 8 px from the top. The third suggestion then ends 217 px down; an iPhone's keyboard starts near 410 px on a 390x844 phone and 290 px on an SE (estimated). Suggestions past the fourth scroll. Picking an address, a new "Cancel" button, or leaving the box puts the sheet back. With reduced motion it jumps.

| Position | The sheet's top edge | How to get there |
| --- | --- | --- |
| Search (new) | 8 px from the top, over the map's buttons | Focus the address box |
| Open | 15% down, or 8 px under the map's buttons if that's lower | From peek: Details, the handle, or a swipe up |
| Peek | Where its buttons end 8 px above the home bar | From open: Details, the handle, or a swipe down. From hidden: the handle, a swipe up, or the map |
| Hidden | 44 px above the home bar: the handle, over the words "Show the score" | From peek: a swipe down |

With large text, the grey lines under the score show only in the open sheet. When what shows at peek fills the sheet (large text, a short screen), Details and Share stick to the screen's bottom, the open sheet scrolls whole, and dragging works only on the handle.

**Safari.** Heights use `dvh`, so the positions are measured again when its bars show or hide. The page reaches under the home bar (`viewport-fit=cover`), and safe-area insets keep controls clear of it. The keyboard covers the page without resizing it; if Safari also scrolls the page, it is scrolled back.

### Desktop and tablet

The panel keeps its place and width. Under the score is one row: Share, Save spot, Compare (named "Compare with a recent spot" for screen readers). A category row, which opens a list of its nearest places, gets a chevron. The zoom buttons grow from 29 to 44 px. Below 900 px, "Go to" looks as on phones.

### Loading and messages

While a new search runs, the old score turns grey, still readable, instead of fading. Messages keep their words and place.

## Risks and Limits

*   **Not tried on a real iPhone.** The keyboard's height and Safari's own scrolling are assumptions. Go through the pull request's checklist before merging. If scrolling back fights Safari, that one effect can go.
*   **Every control changes at once.** Reverting the pull request restores the old site.
*   In Your walk at 390x664, a picked place leaves 314 px of clear map and a message 290 px.

## Alternatives Considered

*   **The old layout, tidied.** Rejected by author: 276 px of clear map, against 254 today.
*   **Tabs along the bottom, with search on the map.** Rejected by author: its extra map came from a shorter sheet, as here, and it moved more controls.
*   **Two pull requests, styles then phone layout.** The old phone layout would need restyling just to be replaced.
*   **Search on its own full screen.** It needs a second search box to keep in step.

## Open Decisions

1.  **The "?" grows from 27 to about 46 px to tap**, less where a button is right below it, and is 20 px across. Default: keep.
2.  **No chevron on phone category rows**: there a tap shows the places on the map. Default: keep.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

After this change:

```text
App.jsx ── view, sheet position, areaLabel ("15-minute walk")
 ├─ MapView ── .map-toolbar (views, BoroughPicker) ── measures --toolbar-space
 ├─ CityMap ── AreaKey (the shading's label, from 768 px up), fits to clearArea(map, sheet)
 └─ ResultsPanel ── useSheet(position, onChange, searching)
     ├─ .panel__top   handle; .panel__peek: title, address box, messages, LayerInfo, score, buttons
     └─ .panel__more  on phones: LayerMore, Save spot and Compare, the label; then categories, settings, About
clearArea.js ── sheetOffsets(panel), used by useSheet and CityMap
```

Paths are under `client/src/`. One commit per slice on `design/cleaner-controls`, then the review fixes; each passes `npm test` and `npm run build`.

**1. Tokens.** `styles/tokens.css`, `styles/base.css`.

| Token | Value |
| --- | --- |
| New: `--color-control` | `#858b99` |
| New: `--color-fill`, `-hover`, `-press` | `#eef0f4`, `#e2e5eb`, `#d3d7df` (replace `--color-surface-sunk` and `--color-hover`, which go in commit 4) |
| New: `--color-ink-hover`, `-press` | `#3a4150`, `#505868` |
| New: `--color-danger-hover`, `-press` | `#7f1013`, `#5e0b0e` |
| New: `--map-edge`, `--panel-edge` | 12 px; 16 px, 24 px from 1280 px up |
| New: `--radius-lg`; changed: `--radius-sm` | 16 px; 8 px |
| New: `--shadow-float`, `-sheet`, `-dialog` | `0 1px 4px`, `0 -2px 12px`, `0 8px 32px`, in dark at 18 to 30% |
| New: `--press`, `--slide` | 120 ms ease-out; 300 ms `cubic-bezier(0.32, 0.72, 0, 1)` |
| New: `--safe-bottom` | `env(safe-area-inset-bottom, 0px)` |

**2. Controls.** Create `styles/controls.css` (the controls' default and selected looks, messages, dialogs) and `components/Icon.jsx` (chevron, close, pin). Import the first in `main.jsx` before `panel.css`. Delete from `panel.css` and `map.css` what nothing uses any more. Rename classes in `components/`: `About`, `AddressSearch`, `BoroughGaps`, `BoroughPicker`, `CategoryRow`, `CompareSpots`, `GapCategory`, `LayerInfo`, `MapView`, `Message`, `NeedsProfile`, `ResultsPanel`, `SelectedRow`, `ShareButton`, `SharedNotice`, `Starters`, `TimeOfDay`; and in `account/`: `AccountDialog`, `AdminPanel`, `AuthDialog`, `Dialog`, `Field`, `SavedPlaces`, `SaveSpot`. Classes not listed here keep their names.

| New | Replaces |
| --- | --- |
| `.button` | `.button--link` on Share, Save spot and Compare boroughs; `.link-button` on Use my location and Compare; `.message__retry` |
| `.button--quiet` | `.button--link` in the sign-in dialog, `.saved-list__remove`, the title row's Sign in |
| `.button--expands` (a label and a chevron) | New, for Details |
| `.icon-button` | `.dialog__close`, `.selected-row__clear`, the look of `.search__clear` |
| `.pick`, `.pick__option` | `.segmented*`, `.time__button*`, `.needs__preset*` |
| `.menu` | `.map-select`, `.needs__select` |
| `.disclosure`, `__summary`, `__value`, `__body` | `.needs`, `.needs__summary`, `__current`, `__body`, `__change`, `__more*` |
| `.text-link` | `.panel__about`, saved places' names |
| `.choice` | `.needs__row`, `.needs__label` |
| `.hint` | `.needs__note`, `.field__hint` |
| `.dialog__heading` | `.about__heading`, `.account__heading` |

**3. Desktop panel.**

*   `styles/panel.css`: rewritten, with one rule per element instead of later overrides. `styles/map.css`: one edge.
*   `components/ResultsPanel.jsx`: one `.actions` row under the score (Share, Save spot, Compare); a form that one opens goes under the row. The "?" follows the rank, or the "Using" line, or "How is this scored?".
*   `components/LayerInfo.jsx`: keeps the heading, the legend with its "on foot" note, and Gap finder's menu and count. `LayerMore` gets the rest: how to read the score map, Gap finder's best spot, and Compare boroughs.
*   `components/CategoryRow.jsx`: a chevron from 768 px up.

**4. Phone layout.**

*   `styles/layout.css`: the sheet is as tall as the screen less 8 px, and slides down to its position. `--sheet-top` is the open position. The part of the open sheet below the screen (`--sheet-top` less 8 px) is its `scroll-padding-bottom`, so that a focused control scrolls into sight, and is added to the bottom padding, so that the last item can be scrolled to.
*   `components/clearArea.js`, `sheetOffsets`, in px of slide:
    *   `open` = the computed `scroll-padding-bottom`, or 0. The rule is then only in the stylesheet.
    *   `peek` = height − handle − peek's height − 8 − safe area, but not above `open`. Peek's height leaves out the title when it shows only because the sheet is open.
    *   `hidden` = height − the largest of the handle, its label's bottom edge and 44 − safe area.
    *   The label's position is no longer read.
*   `components/ResultsPanel.jsx`:
    *   Details: `aria-expanded`, `aria-controls="panel-more"`, and one name ("Details" or "Settings"), so it's never confused with the handle.
    *   `searching` is a state here. While it's true the slide is 0, whatever `position` is; `position` doesn't change, so ending the search goes back to it.
    *   The part at peek fills the sheet when `peek − open` is under 88, and not while searching. A drag is kept between `open` (0 while searching) and `hidden`. A drag that starts while the sheet slides goes on from where the sheet is; today it jumps to where the slide would have ended.
    *   While searching, on `visualViewport`'s `resize` and `scroll`, `window.scrollTo(0, 0)` if its `offsetTop` is over 0 and the page isn't zoomed. Removed when the search ends.
*   `components/AddressSearch.jsx`: `searching` and `onSearching`.

    | Event | Search | Text | Focus |
    | --- | --- | --- | --- |
    | The box gets focus | starts | – | the box |
    | ✕ | goes on | cleared | stays in the box |
    | Escape | goes on | closes the list, then clears | stays |
    | Cancel (phones only) | ends | kept | leaves the box |
    | An address is picked | ends | the address | leaves the box on phones |
    | Focus leaves the box, its ✕ and Cancel | ends | kept | – |

*   `components/BoroughPicker.jsx`, `styles/map.css`: under 900 px, the pin and "Go to" are drawn, and the native menu lies over them, unseen. `styles/panel.css`: the score is 44 px on phones, 24 px under a legend.
*   `App.jsx`: pass `areaLabel` to the panel too. `components/CityMap.jsx`: no `AreaKey` on phones. `client/index.html`: `viewport-fit=cover`.
*   Tests: `App.test.jsx`, `components/clearArea.test.js`.

**5. States.** `styles/controls.css`: hover, pressed, loading. `styles/panel.css`: the old score in grey during a search.

**6. Docs.** `docs/how-it-works.md`: steps 7 and 12, and "Design and accessibility". `docs/development.md`: the stylesheet list. This spec.

### Verification Plan

*   **Tests expected to change:** three in `clearArea.test.js`. In two the hidden strip is 44 px instead of the handle's 28. One is about the label on the phone's map, which is no longer there.
*   **New tests**, in `App.test.jsx`: Details opens, closes and is named; the `h1` is always there; focus goes to Details when the title is out of sight; the sheet moves up for a search, and back after a pick, Cancel and leaving; the label is in the open sheet on phones only. In `clearArea.test.js`: `sheetOffsets` with an open position, a title and a safe area.
*   **By script** (Playwright, run locally and not committed), at 390x664, 390x844, 375x553, 768x1024 and 1440x900:
    *   States: a first visit, a score, each sheet position, a picked category and place, Opening hours and Needs open, wheelchair mode, Score map, Gap finder, both compare dialogs, the other dialogs, a search, an error, a spot turned away (in a park), and no map.
    *   Checks: nothing past an edge, cut off or overlapping; equal left edges; 44 px tap areas; the last item can be scrolled to; the clear map in Goals.
    *   Again with 32 px text, by keyboard, and with reduced motion. The sheet's slide is interrupted and reversed at 30% and 70%.
*   The CSS line count in Goals, and MapLibre still a separate download.
*   **On a real iPhone, before merging:** the box and three suggestions show above the keyboard; the page doesn't jump when it opens or closes; the buttons clear the home bar; the sheet settles when Safari's bars hide.
