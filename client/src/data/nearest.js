// How many places of each category get a full marker on the map: the ones
// the panel lists as nearest. The rest are small dots, so a dense block reads
// as "these are the closest" rather than a pile of circles. Selecting a
// category in the panel brings all of its markers to full size (map.css).
const FULL_MARKERS_PER_CATEGORY = 3;

// The nearest few places in each category, as a set of keys (placeKey).
export function nearestPlaces(places, perCategory = FULL_MARKERS_PER_CATEGORY) {
  const counts = {};
  const nearest = new Set();
  for (const place of [...places].sort((a, b) => a.minutes - b.minutes)) {
    counts[place.category] = (counts[place.category] ?? 0) + 1;
    if (counts[place.category] <= perCategory) nearest.add(placeKey(place));
  }
  return nearest;
}

// "category:id". One OpenStreetMap place can be in two categories.
export const placeKey = (place) => `${place.category}:${place.id}`;

// The places a category's row lists: its nearest open ones, in the order the
// server scores them (score_walk in server/scoring.py). count is how many the
// server listed. Unlike the server's list, these have a spot on the map.
export function listedPlaces(places, category, count) {
  return places
    .filter((place) => place.category === category && place.status !== "closed")
    .sort((a, b) => a.minutes - b.minutes)
    .slice(0, count);
}
