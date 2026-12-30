import { CATEGORY_BY_ID } from "../data/categories";
import { inSentence } from "../data/city";
import { HEAT_GRADIENT, HEAT_LEGEND } from "../data/grid";
import GapCategory from "./GapCategory";

// The heading and legend for the score map and gap finder (card 12). Shown
// at the top of the panel while one of them is on. It describes the borough
// at the middle of the map (card 15); the buttons on the map switch views
// and move between boroughs.
export default function LayerInfo({
  view,
  grid,
  borough,
  boroughGrid,
  gridError,
  gapCategory,
  onGapCategory,
  titleRef,
  children,
}) {
  const title = view === "heat" ? "Score map" : "Gap finder";

  return (
    <section className="layer" aria-labelledby="layer-title">
      <h2 id="layer-title" ref={titleRef} className="layer__title" tabIndex={-1}>
        {borough ? `${title}: ${borough}` : title}
      </h2>

      {/* A failure to load shows with the panel's other messages (card 14). */}
      {!boroughGrid && !gridError && <p className="hint">Loading{borough && ` ${inSentence(borough)}`}…</p>}

      {grid && view === "heat" && (
        <>
          {/* A gradient bar with numbers under it and words at both ends, so
              the colors never have to be told apart alone. */}
          <figure className="legend">
            <div className="legend__bar" style={{ "--gradient": HEAT_GRADIENT }} aria-hidden="true" />
            <div className="legend__ticks" aria-hidden="true">
              {HEAT_LEGEND.ticks.map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
            <figcaption className="legend__ends">
              <span>
                <span className="visually-hidden">Dark purple, 0: </span>
                {HEAT_LEGEND.low}
              </span>
              <span>
                <span className="visually-hidden">Yellow, 100: </span>
                {HEAT_LEGEND.high}
              </span>
            </figcaption>
          </figure>
          <p className="layer__text">Always on foot, not by wheelchair, at any time of day.</p>
        </>
      )}

      {boroughGrid && view === "gaps" && (
        <GapText grid={boroughGrid} borough={borough} categoryId={gapCategory} onCategory={onGapCategory} />
      )}
      {children}
    </section>
  );
}

function GapText({ grid, borough, categoryId, onCategory }) {
  const category = CATEGORY_BY_ID[categoryId];
  const gap = grid.gaps[categoryId];
  const total = grid.meta.outside_park_count ?? grid.meta.cell_count;

  return (
    <>
      <GapCategory value={categoryId} onChange={onCategory} />
      {gap.cells === 0 ? (
        <p className="layer__text">
          Every part of {inSentence(borough)} has a {category.one} within a 15-minute walk.
        </p>
      ) : (
        <p className="layer__text">
          <strong>
            {gap.cells.toLocaleString()} of {total.toLocaleString()}
          </strong>{" "}
          blocks in {inSentence(borough)} have no {category.one} within a 15-minute walk. They're shaded on the map.
        </p>
      )}
    </>
  );
}

// The rest of the explanation, and "Compare boroughs". Right under LayerInfo
// or, on phones, at the top of what the open sheet adds.
export function LayerMore({ view, borough, boroughGrid, gapCategory, onCompare }) {
  if (!boroughGrid) return null;
  if (view === "heat")
    return (
      <p className="layer__text">
        How walkable each block is, weighted by your needs. Pick a street to see its score.
      </p>
    );
  const { best } = boroughGrid.gaps[gapCategory];
  const where = best && (best.near ? `near ${best.near}` : `at ${best.lat.toFixed(4)}, ${best.lng.toFixed(4)}`);
  return (
    <>
      {best && (
        <p className="layer__text">
          The best spot for a new {CATEGORY_BY_ID[gapCategory].one} in {inSentence(borough)} (★) is {where}. It would reach{" "}
          <strong>{best.fixes.toLocaleString()}</strong> blocks that have none.
        </p>
      )}
      {onCompare && (
        <button type="button" className="button" onClick={onCompare}>
          Compare boroughs
        </button>
      )}
    </>
  );
}
