from collections import Counter
from pathlib import Path

import numpy as np
import pytest

from amenities import CATEGORIES, PlaceIndex, load_amenities
from graph import WalkGraph

DATA = Path(__file__).parent / "data"
AMENITIES_FILE = DATA / "amenities.json"
GRAPH_FILE = DATA / "walk_graph.npz"
needs_data = pytest.mark.skipif(
    not (AMENITIES_FILE.exists() and GRAPH_FILE.exists()),
    reason="run scripts/build_graph.py and scripts/build_amenities.py first",
)


def place(id, category, nodes):
    return {"id": id, "category": category, "name": None, "lat": 0, "lng": 0, "nodes": nodes}


def test_places_listed_twice_load_once(tmp_path):
    """Card 15: a place on the line between two download pieces came back
    twice, and its two map markers had the same key."""
    import json

    path = tmp_path / "amenities.json"
    path.write_text(json.dumps([place("way/1", "park", [1]), place("way/1", "park", [1]), place("way/1", "school", [1])]))
    assert [(p["category"], p["id"]) for p in load_amenities(path)] == [("park", "way/1"), ("school", "way/1")]


def test_unreached_places_are_left_out():
    places = [place("a", "grocery", [1]), place("b", "grocery", [9])]
    reached = PlaceIndex(places).reachable({1: 2.0, 2: 5.0})
    assert [p["id"] for p in reached] == ["a"]


def test_a_park_counts_from_its_nearest_node():
    # A park with three paths inside. You reach its closest one in 3 minutes.
    reached = PlaceIndex([place("p", "park", [5, 6, 7])]).reachable({5: 9.0, 6: 3.0, 8: 1.0})
    assert reached[0]["minutes"] == 3.0


def test_offset_is_added_and_closest_comes_first():
    places = [place("far", "school", [2]), place("near", "pharmacy", [1])]
    reached = PlaceIndex(places).reachable({1: 1.0, 2: 4.0}, offset=0.5)
    assert [(p["id"], p["minutes"]) for p in reached] == [("near", 1.5), ("far", 4.5)]


def test_an_empty_walk_or_no_places_reaches_nothing():
    assert PlaceIndex([place("a", "grocery", [1])]).reachable({}) == []
    assert PlaceIndex([]).reachable({1: 2.0}) == []
    assert PlaceIndex([place("a", "grocery", [])]).reachable({1: 2.0}) == []


def search_walk_for_places(places, times, offset):
    """How PlaceIndex.reachable worked before it kept its nodes sorted: look up
    every place's nodes in the walk's."""
    node = np.array([n for p in places for n in p["nodes"]])
    owner = np.repeat(np.arange(len(places)), [len(p["nodes"]) for p in places])
    reached, minutes = np.array(list(times)), np.array(list(times.values()))
    order = np.argsort(reached)
    reached, minutes = reached[order], minutes[order]
    at = np.minimum(np.searchsorted(reached, node), len(reached) - 1)
    hit = reached[at] == node
    best = np.full(len(places), np.inf)
    np.minimum.at(best, owner[hit], minutes[at[hit]])
    found = [
        {k: places[i][k] for k in ("id", "category", "name", "lat", "lng")} | {"minutes": round(float(best[i]) + offset, 1)}
        for i in np.flatnonzero(np.isfinite(best)).tolist()
    ]
    return sorted(found, key=lambda p: p["minutes"])


def test_same_list_as_the_lookup_it_replaced():
    """On a 6 x 6 grid of streets, a minute or two per block: 40 places with 1
    to 5 nodes each, so nodes are shared and many places tie."""
    import random

    rng = random.Random(1)
    ids = rng.sample(range(1000), 36)  # not in order along the streets
    edges = [[ids[i], ids[i + 1], rng.choice([80, 160])] for i in range(36) if i % 6 < 5]
    edges += [[ids[i], ids[i + 6], rng.choice([80, 160])] for i in range(30)]
    graph = WalkGraph([[n, 40.75, -73.99] for n in ids], edges)
    # 1000 and up aren't on the graph, so no walk reaches them.
    places = [place(f"p{i}", "park", rng.choices([*ids, 1000, 1001], k=rng.randint(1, 5))) for i in range(40)]
    index = PlaceIndex(places)
    for start in ids:
        for budget in (0, 2, 4, 15):
            times = graph.reachable_within(start, budget)
            assert index.reachable(times, 0.4) == search_walk_for_places(places, times, 0.4)


@pytest.fixture(scope="module")
def data():
    return WalkGraph.from_file(GRAPH_FILE), load_amenities(AMENITIES_FILE)


@needs_data
def test_every_category_has_places(data):
    _, amenities = data
    counts = Counter(a["category"] for a in amenities)
    for category in CATEGORIES:
        assert counts[category] > 10, f"only {counts[category]} {category} places"
    # Manhattan has about 150 subway stations and the city 472. Allow for how
    # OSM splits big complexes, and for either data set (card 15).
    assert 80 <= counts["subway"] <= 700


@needs_data
def test_times_square_reaches_every_category(data):
    graph, amenities = data
    start, _ = graph.nearest_node(40.7580, -73.9855)
    reached = PlaceIndex(amenities).reachable(graph.reachable_within(start, 15))
    found = {p["category"] for p in reached}
    assert found == set(CATEGORIES), f"missing: {set(CATEGORIES) - found}"


@needs_data
def test_central_park_is_right_across_fifth_avenue(data):
    graph, amenities = data
    start, _ = graph.nearest_node(40.7724, -73.9653)  # 5th Ave and 72nd St
    reached = PlaceIndex(amenities).reachable(graph.reachable_within(start, 15))
    central_park = [p for p in reached if p["name"] == "Central Park"]
    assert central_park and central_park[0]["minutes"] < 3


@needs_data
def test_index_matches_checking_every_place_on_real_searches(data):
    """PlaceIndex (card 15) gives the same answer as the plain loop it replaced."""
    import random

    from amenities import PlaceIndex

    graph, amenities = data
    index = PlaceIndex(amenities)
    random.seed(4)
    for _ in range(25):
        start = graph.ids[random.randrange(len(graph))].item()
        times = graph.reachable_within(start, 15)
        expected = []
        for place in amenities:
            best = min((times[n] for n in place["nodes"] if n in times), default=None)
            if best is not None:
                expected.append({k: place[k] for k in ("id", "category", "name", "lat", "lng")} | {"minutes": round(best + 0.4, 1)})
        expected.sort(key=lambda p: p["minutes"])
        assert index.reachable(times, 0.4) == expected
