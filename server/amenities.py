"""Places people walk to (groceries, pharmacies, clinics, parks, schools,
subway stations), and which of them a walk reaches."""

import json
from pathlib import Path

import numpy as np

CATEGORIES = ["grocery", "pharmacy", "clinic", "park", "school", "subway"]


def load_amenities(path):
    """The places in amenities.json, each (category, id) once. Files built
    before card 15's fix list about 160 places twice, which drew two map
    markers with the same key that the site then failed to remove."""
    seen = set()
    places = []
    for place in json.loads(Path(path).read_text()):
        key = (place["category"], place["id"])
        if key not in seen:
            seen.add(key)
            places.append(place)
    return places


class PlaceIndex:
    """Every place's graph nodes in two flat arrays, sorted by node, so a
    walk's reach is looked up in them all at once in NumPy (card 15). With the
    whole city's places, checking them one by one in Python took too long."""

    def __init__(self, amenities):
        self.amenities = amenities
        sizes = [len(p["nodes"]) for p in amenities]
        node = np.fromiter((n for p in amenities for n in p["nodes"]), dtype=np.int64, count=sum(sizes))
        order = np.argsort(node)
        self.node = node[order]
        self.owner = np.repeat(np.arange(len(amenities)), sizes)[order]  # which place each node belongs to

    def reachable(self, times, offset=0.0):
        """Every place the walk reaches, closest first.

        times: {node_id: minutes} from WalkGraph.reachable_within.
        offset: minutes to add to every time (the walk from the click to the first node).

        A place counts as reached if any of its nodes is reached, and its time is
        the shortest one. A park can have hundreds of nodes along its paths; the
        nearest entrance is what matters.
        """
        if not times or not len(self.node):
            return []
        reached = np.fromiter(times.keys(), dtype=np.int64, count=len(times))
        minutes = np.fromiter(times.values(), dtype=np.float64, count=len(times))
        # A node can belong to several places: reached node i's are at positions
        # first[i] to first[i] + count[i] of the sorted arrays.
        first = np.searchsorted(self.node, reached)
        count = np.searchsorted(self.node, reached, side="right") - first
        at = np.repeat(first - (np.cumsum(count) - count), count) + np.arange(count.sum())
        best = np.full(len(self.amenities), np.inf)
        np.minimum.at(best, self.owner[at], np.repeat(minutes, count))

        found = []
        for i in np.flatnonzero(np.isfinite(best)).tolist():
            place = self.amenities[i]
            found.append({
                "id": place["id"],
                "category": place["category"],
                "name": place["name"],
                "lat": place["lat"],
                "lng": place["lng"],
                "minutes": round(float(best[i]) + offset, 1),
            })
        found.sort(key=lambda p: p["minutes"])  # stable: ties keep the file's order
        return found
