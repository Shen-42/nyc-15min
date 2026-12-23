# From "None within 15 min" to Gap finder

*   **Author:** Kevin Chen
*   **Status:** Built, for review
*   **Date:** 2026-12-23

## Overview

When a spot has, say, no pharmacy in reach, its row says "None within 15 min" and tapping it shows nothing more. This adds a sentence and a button there that opens Gap finder for the same category, with the map around the spot.

## The Problem

A category with nothing in reach shows a gap in access, but the row leads nowhere. Tapping it highlights it and opens nothing. Gap finder can answer the next question, "is it just here?", but a visitor has to know it exists, open it, and pick the category again.

In the grid built on December 2, 2026, 46.2% of the city's blocks (100 m squares) where people live have no subway station within a 15-minute walk, and 24.6% have no pharmacy. [`ui-ux-refinement.md`](ui-ux-refinement.md) (decision 6) left the row as it was and named this link as the alternative, a new feature. This proposes it.

## Goals

*   Two taps, the row and its button, from an empty category to the map of blocks that have none of it.
*   No new control in the panel until a visitor taps an empty row.

## Non-Goals

*   A link for wheelchair mode or a chosen time. Gap finder is for walking at any time, so it would answer a different question.
*   Suggesting the nearest one beyond 15 minutes. The API doesn't return it.

## How It Works

For walking at any time, tapping an empty row opens it, as a row with places does:

> We found no pharmacy within a 15-minute walk, but OpenStreetMap misses some.
>
> [Show other areas with no pharmacy nearby]

The button switches to Gap finder with that category. The map moves so the spot is in the middle, at one fixed zoom that shows a few kilometers around it on a phone. Gap finder now keeps the spot's black dot, so a visitor can tell whether it is in a shaded area. The panel says how many of the borough's blocks have none.

*   **Phone:** the sheet moves to its middle position (peek), so the map and the Gap finder text both show. The spot stays in the middle of the visible map while the sheet grows.
*   **Focus** moves to the Gap finder heading, because the button is gone.
*   **The names** are the ones Gap finder uses: grocery store, subway station, pharmacy, doctor or clinic, park, school.

### States

| State | What shows |
| --- | --- |
| Walking, any time, none in reach | The sentence and the button |
| Wheelchair, a time chosen, no map, or a new score on its way | As before |
| Borough data still loading, or failed | Gap finder's own "Loading…" and error with "Try again" |

### Back button and shared links

Like the map's view buttons, this one adds no step to the browser's history. "Your walk" returns to the spot's walk; Back goes to whatever came before the spot. The address holds the view and category, so Share works as before.

## Risks & Mitigations

*   **OpenStreetMap may be missing the place.** The sentence says so.
*   **The API and the grid can disagree at the edge of a gap,** because the grid starts each walk from the middle of a square, and the shading is smoothed. The spot can then be just outside it. The button says "other areas", so it stays true.
*   **Some visitors will press Back to undo the button,** and leave the spot. The view buttons have the same limit.
*   **On a 320 px phone the sheet leaves a strip of map,** as Gap finder does now with a spot chosen. Swiping it down shows the rest.
*   **"Best spot for a new one" can be far away,** off the screen. That is how Gap finder works today.

## Alternatives Considered

*   **Always show the button under an empty row.** Spots far from the center have several empty rows, which would add several buttons to the list.
*   **Make the row itself open Gap finder.** Every other row opens in place, so this one would behave differently.
*   **Leave the map where it is.** If the visitor has moved it, the spot is off screen and the panel can name another borough.
*   **Zoom out to the borough.** "Go to…" already does that.

## Decisions for Kevin

1.  **The dot in Gap finder.** Default: it shows whenever a spot is chosen, also from the map's own button. Alternative: hide it, as before.

----------

## Detailed Implementation Plan

Steps 1 to 5 with the tests, then 6. Run `npm test` and `npm run build` in `client/` after 5.

1.  **`client/src/App.jsx`**: `showGaps(category)` sets the category, the view, the sheet (`peek`, since it was open) and `restoreTo`, which already keeps a position in the middle as the sheet grows. Pass it as `onShowGaps`, or `undefined` when `mapFailed`.
2.  **`client/src/components/CategoryRow.jsx`**: when selected, with no places, and given `onShowGaps`, show the sentence and button in the `.nearest` wrapper.
3.  **`client/src/components/ResultsPanel.jsx`**: pass `onShowGaps` on only for a finished score with `result.mode` "walk" and `used.hour` null. Focus the heading with a counter and layout effect, as `focusRow` does.
4.  **`client/src/components/LayerInfo.jsx`**: `tabIndex={-1}` and a ref on the heading. **`CityMap.jsx`**: the dot in every view but the score map.
5.  **`client/src/styles/panel.css`**: `nearest--none`, for spacing and a button label that can wrap.
6.  **`docs/how-it-works.md`**: one sentence.

### Tests

*   `App.test.jsx`: the button opens Gap finder with that category, centered on the spot, focuses the heading, and sets a phone's sheet to peek. No button for wheelchair, a chosen time, a category with places, or while a score loads.
*   `App.loading.test.jsx`: no button after the map fails.

### Pass/fail checks

*   At 320, 390 and 1440 px, the button wraps and is at least 44 px tall, and the dot is visible afterwards.
*   For five spots inside gaps, picked from the raw grid files, the API finds none in reach and the map shades the spot.
