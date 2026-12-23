# Readable at any text size

*   **Author:** Kevin Chen
*   **Status:** Built, for review
*   **Date:** 2026-12-23

## Overview

Some people set a larger default text size in their browser. On nyc15min.com that cut off the score's text, laid walking times over scores and, on a short phone, put the categories out of a finger's reach. This change lets the panel's text wrap, lets the sheet scroll there, fixes a swipe up that closed the open sheet, and gives four short controls a 44 px area to tap. At the usual text size nothing moves. It takes up decision 8 (tap targets under 44 px) and decision 9 (score text cut off at 200% text) of [the UI refinement](ui-ux-refinement.md).

## The Problem

The panel shows, from top to bottom: the title and address box; the score, a one-line verdict, the rank and Share; a row per category ("Groceries Wegmans · 1 min 96"); and the Open and Needs settings. On phones it is a sheet over the map. At "peek", its usual position, only the part down to Share shows.

The text grows with the browser's text size, but the panel's width is fixed: 360 or 400 px from 768 px up, the screen on phones. Measured in Chromium, usual size 16 px:

| Screen | Text size | What went wrong |
| --- | --- | --- |
| 1440 x 900 | 32 px | The verdict ran 117 px past the panel, and six times covered scores |
| 768 x 1024 | 24 px | The verdict ran 28 px past the panel |
| 390 x 844 | 32 px | Five times covered scores |
| All three | 24 px | "None within 15 min" was cut short |
| 390 x 667 | 32 px | A finger could not scroll the open sheet. The part that moves the sheet instead of scrolling filled all of it. With a spot chosen in Gap finder, this happened at 16 px too |

Of 100 combinations of screen, text size and content, 43 had cut-off or overlapping text or menus.

A swipe up on the open sheet also closed it to peek at every text size, and hid it where peek already filled the sheet: the code read the direction from the sheet, which had stopped at its top, not from the finger.

Page zoom can satisfy WCAG 1.4.4, and was not tested.

## Goals

*   At 320, 390, 768 and 1440 px wide with 16, 18, 20, 24 and 32 px text, no text or menu in the panel is cut off by its edge or covers another, and "None within 15 min" is whole.
*   With 16 px text, every element in the panel keeps its place and size.
*   A finger can reach the categories at 320 x 568, 390 x 667, 390 x 844 and 430 x 932 with 16 to 32 px text, also in Gap finder.
*   Share, Save spot, the phone's Sign in and the sheet's handle answer taps over 44 px of height, also at peek.

## Non-Goals

*   The map's buttons, the address box's placeholder, dialogs, and the "?" (Decision 1).
*   A wider panel.

## Behavior

**When the panel is narrow for its text** (under 17.9 times the text size), by a CSS container query:

*   A category's label, name and time wrap like a sentence, and the time stays whole. The picked row on phones wraps too.
*   The score's number sits above its text. On phones this starts at 15 times the text size, since side by side is shorter until then.
*   Each menu goes under its label, and the buttons of the two small forms ("Name this spot", and Share in wheelchair mode) wrap.

| Text size | 320 px | 390 px | 768 px | 1440 px |
| --- | --- | --- | --- | --- |
| 16 px | as today | as today | as today | as today |
| 18 px | wraps | as today | wraps | as today |
| 20 px and up | wraps | wraps | wraps | wraps |

**Always:** "Change" moves to a second line if it doesn't fit. At 16 px it always fits.

**When the sheet's top part leaves under 88 px below it:** that part of the open sheet scrolls too, and only the handle moves the sheet. **A swipe up** never lowers the sheet.

**Tap areas** are unseen, like the ones in [#81](https://github.com/Shen-42/nyc-15min/pull/81). Share and Save spot reach 12 px up, over the end of the line above, because at peek the sheet ends right under them. The handle reaches down, Sign in both ways.

Copy, links, reading order, focus and motion are unchanged.

## Risks and Limits

*   **Not tried on a real phone.** Text size was set in Chromium; phone browsers may handle theirs differently.
*   **A tap area could take a neighbor's taps.** "?" stays on top. Where it sits above the end of Share, Share has 28 px there. Above Sign in, and with the sheet hidden, the handle has 32.
*   **A 320 px window with a scrollbar** wraps at 16 px.
*   **Browsers without container queries** (before Chrome 105, Safari 16, Firefox 110) keep the old layout.

## Alternatives Considered

*   **A wider panel for larger text.** It doesn't help phones, so wrapping is needed anyway.
*   **A media query on the screen's width.** It would miss large text on a wide screen.
*   **Always one column.** Costs map space.

## Decisions for Kevin

1.  **The "?" stays 27 px tall to tap** (WCAG 2.5.8 asks for 24). At 44 px, taps on the verdict would open a dialog. Default: leave it and correct the docs.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Two commits: layout and sheet, then tap areas.

*   **`client/src/styles/panel.css`**, at the end: `container-type: inline-size` on `.panel__peek` and `.panel__more`, which hold everything in the panel; the rules above in `@container` blocks; an `::after` tap area for each control, with the "?" on top.
*   **`client/src/components/ResultsPanel.jsx`**, `useSheet`: add `panel--full` when `offsets.peek` is under 88, and then drag an open sheet by the handle only. In `onPointerUp`, take the direction from the finger; with no position left above, open.
*   **`client/src/styles/layout.css`**: `touch-action: pan-y` on `.panel--open.panel--full .panel__top` and `none` on `.sheet-handle`.
*   **`client/src/App.test.jsx`**: swipes through all positions, peek as tall as the sheet, and when the top part scrolls.
*   **`docs/how-it-works.md`**: the category-row and 44 px bullets.

### Verification

`npm test` and `npm run build`. jsdom has no layout, so the rest was measured with Playwright outside the repo, with `Page.setFontSizes`, at `40.72998,-73.99130` (Astor Place) and `40.75,-73.75` (nothing in reach for two categories):

*   100 combinations: 4 widths, 5 text sizes, and a high score, a low score, a picked category, open menus and Gap finder. Main fails 43, this none.
*   At 16 px, position and size of every panel element against main, also at 320 px: no difference.
*   `elementFromPoint` for tap areas, at peek and open.
*   Touch swipes on five screens, and the room left to scroll on 32.
