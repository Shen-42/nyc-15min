import { useEffect, useMemo, useRef, useState } from "react";
import { mapDataText } from "../errors";
import { BOROUGHS, boxesOverlap } from "./city";
import { combineGrids, loadBoroughGrid, loadGridIndex } from "./grid";

// The city grid (cards 12 and 15), one file per borough, loaded for the
// boroughs in view, and the one described, once the score map or gap finder
// opens. Each file is 70 to 250 KB compressed, and is loaded once.
//   view: "walk", "heat", or "gaps". Nothing loads on "walk".
//   mapView: the part of the city in view ({ bounds, center }), or null.
//   borough: the borough the score map and gap finder describe.
// Returns every loaded borough's grid combined, the borough's own grid, and
// { text, retry } if loading failed. gapCounts is every borough's gaps in
// numbers, from the index, or null.
export function useGrid(view, mapView, borough) {
  // gridIndex says which file holds each borough; grids holds the loaded ones by slug.
  const [gridIndex, setGridIndex] = useState(null);
  const [grids, setGrids] = useState({});
  const loadingGrids = useRef(new Set());
  const [gridError, setGridError] = useState(null);
  // Bumped by "Try again" to load the grid again after a failure.
  const [gridAttempt, setGridAttempt] = useState(0);

  useEffect(() => {
    if (view === "walk" || !mapView) return;
    setGridError(null);
    const fail = (err) => setGridError({ text: mapDataText(err) });
    if (!gridIndex) {
      // Each move of the map asks again, and only the latest may report a failure.
      let latest = true;
      loadGridIndex().then(setGridIndex, (err) => latest && fail(err));
      return () => {
        latest = false;
      };
    }
    if (!Object.keys(gridIndex.files ?? {}).length) {
      setGridError({ text: "This map isn't available yet." });
      return;
    }
    for (const b of BOROUGHS) {
      const path = gridIndex.files?.[b.slug];
      if (!path || grids[b.slug] || loadingGrids.current.has(b.slug)) continue;
      if (b.name !== borough && !boxesOverlap(b.allBounds, mapView.bounds)) continue;
      loadingGrids.current.add(b.slug);
      loadBoroughGrid(path)
        .then((g) => setGrids((loaded) => ({ ...loaded, [b.slug]: g })), fail)
        .finally(() => loadingGrids.current.delete(b.slug));
    }
  }, [view, mapView, borough, gridIndex, grids, gridAttempt]);

  // Reads the index again too: the files may have new names since.
  function retry() {
    setGridIndex(null);
    setGridAttempt((n) => n + 1);
  }

  const grid = useMemo(() => combineGrids(grids), [grids]);
  const boroughGrid = grids[BOROUGHS.find((b) => b.name === borough)?.slug] ?? null;
  return {
    grid,
    boroughGrid,
    gapCounts: gridIndex?.gaps ?? null,
    gridError: gridError && { ...gridError, retry },
  };
}
