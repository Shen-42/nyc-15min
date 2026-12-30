import { CATEGORY_BY_ID } from "../data/categories";
import { formatMinutes } from "../data/format";
import { nearestPlaces, placeKey } from "../data/nearest";
import MapMarker from "./MapMarker";

// A marker per place: full or small, with or without a "?" badge for places
// whose opening hours aren't listed (card 10). The marker is HTML, so it
// reuses the same .glyph style as the panel.
function markerHtml(category, unknownHours) {
  const badge = unknownHours ? '<span class="hours-unknown">?</span>' : "";
  return `<span class="glyph">${category.glyph}</span>${badge}`;
}

// chosen: the key of the place picked in the panel, or null. It gets the
// biggest marker, and its name stays up.
export default function PlaceMarkers({ places, chosen }) {
  const nearest = nearestPlaces(places);
  return places.map((place) => {
    const key = placeKey(place);
    const minor = !nearest.has(key);
    const category = CATEGORY_BY_ID[place.category];
    const unknown = place.status === "unknown";
    return (
      <MapMarker
        // One OpenStreetMap place can be in two categories (a grocery that is
        // also a pharmacy). With the id alone, React mixes up the two markers
        // and leaves one on the map after the walk moves.
        key={key}
        position={[place.lat, place.lng]}
        className={`place-marker cat-${category.id}${minor ? " place-marker--minor" : ""}${key === chosen ? " place-marker--chosen" : ""}`}
        html={markerHtml(category, unknown)}
        size={22}
        // The nearest ones sit on top of the small dots.
        onTop={!minor || key === chosen}
        tooltipStays={key === chosen}
        tooltip={`${place.name ?? `A ${category.one}`}, ${formatMinutes(place.minutes)}${unknown ? ", hours unknown" : ""}`}
      />
    );
  });
}
