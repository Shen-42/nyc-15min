// How many blocks (100 m squares) of a borough have nothing of each category
// within 15 minutes, from its grid file, for Gap finder's "Compare boroughs".
// Not in fetch-grid.mjs, because that runs as soon as it's imported.

export function gapCounts(file) {
  const counts = { blocks: file.meta.outside_park_count };
  for (const [category, gap] of Object.entries(file.gaps)) counts[category] = gap.cells;
  return counts;
}

// { built, boroughs: { [slug]: counts } } from { [slug]: grid file }, or
// undefined unless all five are there, so the city's total is never partial.
export function allGapCounts(files) {
  const boroughs = Object.entries(files);
  if (boroughs.length !== 5) return undefined;
  return {
    built: boroughs[0][1].meta.built,
    boroughs: Object.fromEntries(boroughs.map(([slug, file]) => [slug, gapCounts(file)])),
  };
}
