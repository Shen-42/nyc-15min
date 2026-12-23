// How many blocks (100 m squares) of a borough have nothing of each category
// within 15 minutes, from its grid file, for Gap finder's "Compare boroughs".
// In its own file because fetch-grid.mjs runs as soon as it's imported.

export function gapCounts(file) {
  const counts = { blocks: file.meta.outside_park_count };
  for (const [category, gap] of Object.entries(file.gaps)) counts[category] = gap.cells;
  return counts;
}
