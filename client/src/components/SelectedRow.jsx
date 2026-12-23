import { CATEGORY_BY_ID } from "../data/categories";
import { formatMinutes } from "../data/format";
import { listedPlaces, placeKey } from "../data/nearest";
import { placeName } from "./CategoryRow";
import Icon from "./Icon";

// On phones, what's picked, under the score: "Groceries · nearest 4 min"
// or "Eataly · 4 min", with a button to clear it. Nothing when nothing
// is picked, or when the category has nothing in reach to show on the map.
export default function SelectedRow({ ref, selection, places, onClear }) {
  if (!selection) return null;
  const category = CATEGORY_BY_ID[selection.category];
  const chosen = places.find((place) => placeKey(place) === selection.place);
  const [nearest] = listedPlaces(places, category.id, 1);
  if (!nearest) return null;
  const name = chosen ? placeName(chosen, category) : category.label;
  const detail = chosen ? formatMinutes(chosen.minutes) : `nearest ${formatMinutes(nearest.minutes)}`;

  return (
    <div
      ref={ref}
      className={`selected-row cat-${category.id}`}
      role="group"
      tabIndex={-1}
      aria-label={`On the map: ${name}, ${detail}`}
    >
      <span className="glyph" aria-hidden="true">
        {category.glyph}
      </span>
      <span className="selected-row__text">
        <span className="category-row__label">{name}</span>
        <span className="category-row__detail">· {detail}</span>
      </span>
      <button type="button" className="icon-button" aria-label={`Clear ${name}`} onClick={onClear}>
        <Icon name="close" />
      </button>
    </div>
  );
}
