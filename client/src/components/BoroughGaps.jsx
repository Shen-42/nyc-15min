import Dialog from "../account/Dialog";
import { CATEGORY_BY_ID } from "../data/categories";
import { BOROUGHS } from "../data/city";
import GapCategory from "./GapCategory";

// "Compare boroughs", from the gap finder: for one category, the share of
// each borough's blocks with none in reach. The counts come with the site
// (client/scripts/gap-counts.mjs): { built, boroughs: { [slug]: { blocks, [category] } } }.
export default function BoroughGaps({ open, onClose, counts, categoryId, onCategory }) {
  if (!counts) return null;
  const rows = BOROUGHS.map((b) => ({
    name: b.name,
    gaps: counts.boroughs[b.slug][categoryId],
    blocks: counts.boroughs[b.slug].blocks,
  }));
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  const city = { name: "New York City", gaps: sum("gaps"), blocks: sum("blocks") };
  // The day is the same everywhere: without UTC, New York would show the day before.
  const built = new Date(counts.built).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });

  return (
    <Dialog open={open} onClose={onClose} title="Compare boroughs">
      <div className="dialog__body">
        <GapCategory value={categoryId} onChange={onCategory} />
        <table className="usage gaps-table">
          <caption>Blocks with no {CATEGORY_BY_ID[categoryId].one} within a 15-minute walk</caption>
          <thead>
            <tr>
              <th scope="col">Borough</th>
              <th scope="col">Share</th>
              <th scope="col">Blocks with none</th>
            </tr>
          </thead>
          <tbody>
            {[...rows, city].map((row) => (
              <tr key={row.name}>
                <th scope="row">{row.name}</th>
                <td>{share(row.gaps, row.blocks)}</td>
                <td>
                  {row.gaps.toLocaleString()} of {row.blocks.toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="field__hint">
          A block here is a square 100 meters on a side. These are shares of land, not of residents. Parks, airports,
          and other places where nobody lives are left out.
        </p>
        <p className="field__hint">
          Walking only. Opening hours are ignored. OpenStreetMap misses some places, so some of these blocks may have
          one. Counted {built}.
        </p>
      </div>
    </Dialog>
  );
}

// "26.2%". "0%" is only for none at all.
function share(gaps, blocks) {
  const percent = (100 * gaps) / blocks;
  if (gaps === 0) return "0%";
  return percent < 0.1 ? "Under 0.1%" : `${percent.toFixed(1)}%`;
}
