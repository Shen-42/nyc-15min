import { CATEGORY_BY_ID } from "../data/categories";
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
  onCompare,
  share,
  titleRef,
}) {
  const title = view === "heat" ? "Score map" : "Gap finder";
  const compare = onCompare && boroughGrid && view === "gaps";

  return (
    <section className="layer" aria-labelledby="layer-title">
      <h2 id="layer-title" ref={titleRef} className="layer__title" tabIndex={-1}>
        {borough ? `${title}: ${borough}` : title}
      </h2>

      {/* A failure to load shows with the panel's other messages (card 14). */}
      {!boroughGrid && !gridError && <p className="needs__note">Loading{borough && ` ${borough}`}…</p>}

      {grid && view === "heat" && (
        <>
          <p className="layer__text">
            How walkable each block is, weighted by your needs. Always on foot, not by wheelchair, at any time of day.
            Pick a street to see its score.
          </p>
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
        </>
      )}

      {boroughGrid && view === "gaps" && (
        <GapText grid={boroughGrid} borough={borough} categoryId={gapCategory} onCategory={onGapCategory} />
      )}
      {/* With no spot there's no score, so Share goes here instead of under it. */}
      {(compare || share) && (
        <div className="score-actions">
          {compare && (
            <button type="button" className="button button--link" onClick={onCompare}>
              Compare boroughs
            </button>
          )}
          {share}
        </div>
      )}
    </section>
  );
}

function GapText({ grid, borough, categoryId, onCategory }) {
  const category = CATEGORY_BY_ID[categoryId];
  const gap = grid.gaps[categoryId];
  const total = grid.meta.outside_park_count ?? grid.meta.cell_count;
  const best = gap.best;
  const where = best && (best.near ? `near ${best.near}` : `at ${best.lat.toFixed(4)}, ${best.lng.toFixed(4)}`);

  return (
    <>
      <GapCategory value={categoryId} onChange={onCategory} />

      {gap.cells === 0 ? (
        <p className="layer__text">
          Every part of {borough} has a {category.one} within a 15-minute walk.
        </p>
      ) : (
        <>
          <p className="layer__text">
            <strong>
              {gap.cells.toLocaleString()} of {total.toLocaleString()}
            </strong>{" "}
            blocks in {borough} have no {category.one} within a 15-minute walk. They're shaded on the map.
          </p>
          {best && (
            <p className="layer__text">
              The best spot for a new one (★) is {where}. It would reach{" "}
              <strong>{best.fixes.toLocaleString()}</strong> blocks that have none.
            </p>
          )}
        </>
      )}
    </>
  );
}
