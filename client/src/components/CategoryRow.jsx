import { formatMinutes } from "../data/format";
import { useMediaQuery } from "../hooks";
import Icon from "./Icon";
import { listedPlaces, placeKey } from "../data/nearest";

// hourLabel: "9 pm" when a time is chosen (card 10), otherwise null.
// selection: what's picked, { category, place }, or null (App.jsx).
// onShowGaps: opens the gap finder for a category, or undefined when it can't
// answer for this score (by wheelchair, or at a chosen time).
export default function CategoryRow({ category, result, places, selection, onSelect, hourLabel, onShowGaps }) {
  const selected = selection?.category === category.id;
  const nearest = result?.nearest ?? [];
  const listed = listedPlaces(places, category.id, nearest.length);
  const closed = result?.closed ?? [];
  const closedCount = result?.closed_count ?? 0;
  const openCount = result?.count ?? 0;
  // The count includes places whose hours aren't known.
  const someUnknown = places.some((p) => p.category === category.id && p.status === "unknown");
  const first = nearest[0];
  // On phones a tap shows the places on the map, not below the row.
  const expands = !useMediaQuery("(max-width: 767px)");
  const counted = result?.counted !== false;
  // One line: "H Mart · 6 min". The full list opens with the row.
  const time = first && `· ${Math.max(1, Math.round(first.minutes))} min`;
  const detail = first
    ? placeName(first, category)
    : hourLabel && closedCount
      ? "None open within 15 min"
      : "None within 15 min";

  return (
    <li>
      <button
        type="button"
        className={`row category-row cat-${category.id}${counted ? "" : " category-row--off"}`}
        aria-pressed={selected}
        onClick={() => onSelect(selected ? null : { category: category.id, place: null })}
      >
        <span className="glyph" aria-hidden="true">
          {category.glyph}
        </span>
        {/* Label and nearest place on one line; a long name is cut with "…"
            (the title shows it whole on hover). */}
        <span className="category-row__text" title={[`${category.label}: ${detail}`, time].filter(Boolean).join(" ")}>
          <span className="category-row__line">
            <span className="category-row__label">{category.label}</span>{" "}
            <span className="category-row__detail">{detail}</span>{" "}
            {time && <span className="category-row__time">{time}</span>}
          </span>
          {hourLabel && closedCount > 0 && (
            <span className="category-row__open">
              {openCount} of {openCount + closedCount} open{someUnknown && " or unknown"} at {hourLabel}
            </span>
          )}
        </span>
        {counted ? (
          <span className="category-row__score">
            {result?.score ?? 0}
            <span className="visually-hidden"> out of 100</span>
          </span>
        ) : (
          <span className="category-row__off">Off</span>
        )}
        {expands && <Icon name="chevron" />}
      </button>

      {selected && !first && onShowGaps && (
        <div className="nearest">
          <p>We found no {category.one} within a 15-minute walk, but OpenStreetMap misses some.</p>
          <button type="button" className="button" onClick={() => onShowGaps(category.id)}>
            Show other areas with no {category.one} nearby
          </button>
        </div>
      )}

      {selected && (listed.length > 0 || closed.length > 0) && (
        <div className="nearest">
          {listed.length > 0 && (
            <ol className="nearest-list" aria-label={`Nearest ${category.label.toLowerCase()}`}>
              {listed.map((p) => {
                const chosen = selection.place === placeKey(p);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="row"
                      aria-pressed={chosen}
                      onClick={() => onSelect({ category: category.id, place: chosen ? null : placeKey(p) })}
                    >
                      {placeName(p, category)}, {formatMinutes(p.minutes)}
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          {closed.length > 0 && (
            <>
              <p className="nearest-list__heading">Closed at {hourLabel}</p>
              <ul className="nearest-list">
                {closed.map((p, i) => (
                  <li key={i}>
                    {placeName({ ...p, status: null }, category)}, {formatMinutes(p.minutes)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </li>
  );
}

// "Duane Reade (hours unknown)" when a time is chosen and OpenStreetMap
// has no hours for the place. With no name listed, what it is: "A pharmacy".
export function placeName(place, category) {
  const name = place.name ?? `A ${category.one}`;
  return place.status === "unknown" ? `${name} (hours unknown)` : name;
}
