"""Sanity check for the downloaded data, used by the monthly refresh job (card 8).

    python scripts/check_data.py --snapshot before.json   # save today's counts
    python scripts/check_data.py --compare before.json    # after rebuilding

--compare fails (exit code 1) if any count shrank by more than MAX_DROP, or
fell below its floor. A sharp drop usually means a download came back
incomplete, and committing it would quietly break the live site.
It also fails if a river or bay mapped as an area is gone or lost that much of
it. One big bay covers a large share of the city's water, and no count shows
that it's missing. The Hudson, the East River, and Jamaica Bay are mapped only
as a line or a point, so for those it fails if the name is gone.
It writes a results table to the GitHub Actions run summary.
"""

import argparse
import json
import os
import sys
from collections import Counter
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"

# A count may shrink by at most this share between refreshes.
MAX_DROP = 0.15

# Hard floors, whatever the previous counts were.
FLOORS = {
    "graph nodes": 300_000,  # about 344,000 for the five boroughs (Nov 2026)
    "graph segments": 450_000,  # about 532,000
    "subway stations": 350,  # the city has 472 stations; OpenStreetMap maps most as one
    "lakes and ponds": 30,
    "grid cells": 60_000,  # about 71,000 squares of 100 m on land, near a street
}

# Named water smaller than this can go: renaming a cove in a park shouldn't
# stop the refresh.
MIN_WATER_KM2 = 0.1
# About 111 km per degree of latitude and 84 km per degree of longitude in New York.
KM2_PER_SQ_DEGREE = 111 * 84

# Big waters without an outline, only a line or a label point. They must be
# there, whatever was there before.
MUST_BE_NAMED = ["Hudson River", "East River", "Jamaica Bay"]

LABELS = {
    "grocery": "groceries",
    "pharmacy": "pharmacies",
    "clinic": "doctors and clinics",
    "park": "parks",
    "school": "schools",
    "subway": "subway stations",
}


def current_counts():
    import numpy as np

    with np.load(DATA / "walk_graph.npz") as graph:
        node_count, edge_count = len(graph["ids"]), len(graph["edge_a"])
    water = json.loads((DATA / "water.json").read_text())
    places = json.loads((DATA / "amenities.json").read_text())
    by_category = Counter(p["category"] for p in places)
    counts = {
        "graph nodes": node_count,
        "graph segments": edge_count,
        "lakes and ponds": len(water),
    }
    for category, label in LABELS.items():
        counts[label] = by_category[category]
    grid_files = sorted(DATA.glob("grid-*.json"))  # one per borough (card 15)
    if grid_files:
        counts["grid cells"] = sum(json.loads(f.read_text())["meta"]["cell_count"] for f in grid_files)
    ramps_file = DATA / "ramps.json"
    if ramps_file.exists():
        meta = json.loads(ramps_file.read_text())["meta"]
        counts["curb ramps"] = meta["ramps"]
    return counts


def named_water():
    """{name: km²} of the rivers, bays, and straits mapped as areas, which the
    site names a click on the water after."""
    from shapely.geometry import shape

    sizes = Counter()
    for item in json.loads((DATA / "waterways.json").read_text()):
        if item["kind"] == "area":
            sizes[item["name"]] += shape(item["geometry"]).area * KM2_PER_SQ_DEGREE
    return dict(sizes)


def missing_names():
    """The waters in MUST_BE_NAMED that the site no longer knows."""
    names = {item["name"] for item in json.loads((DATA / "waterways.json").read_text())}
    return [name for name in MUST_BE_NAMED if name not in names]


def write_summary(lines):
    print("\n".join(lines))
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as f:
            f.write("\n".join(lines) + "\n")


def compare(before, water_before):
    after = current_counts()
    problems = []
    lines = ["## Data refresh check", "", "| Data | Before | After | Change | |", "| --- | ---: | ---: | ---: | --- |"]
    for name, new in after.items():
        old = before.get(name)
        change = f"{(new - old) / old:+.1%}" if old else "new"
        ok = True
        if old and new < old * (1 - MAX_DROP):
            problems.append(f"{name} dropped from {old} to {new}")
            ok = False
        if name in FLOORS and new < FLOORS[name]:
            problems.append(f"{name} is {new}, below the floor of {FLOORS[name]}")
            ok = False
        lines.append(f"| {name} | {old if old is not None else '–'} | {new} | {change} | {'ok' if ok else 'FAILED'} |")

    water = named_water()
    shrunk = [name for name, km2 in water_before.items()
              if km2 >= MIN_WATER_KM2 and water.get(name, 0) < km2 * (1 - MAX_DROP)]
    for name in shrunk:
        problems.append(f"{name} went from {water_before[name]:.1f} to {water.get(name, 0):.1f} km²")
    change = f"{len(water) - len(water_before):+}"
    lines.append(f"| named water areas | {len(water_before)} | {len(water)} | {change} | {'FAILED' if shrunk else 'ok'} |")

    missing = missing_names()
    for name in missing:
        problems.append(f"{name} is missing")
    there, state = len(MUST_BE_NAMED) - len(missing), "FAILED" if missing else "ok"
    lines.append(f"| {', '.join(MUST_BE_NAMED)} | {len(MUST_BE_NAMED)} | {there} | {-len(missing):+} | {state} |")

    lines.append("")
    if problems:
        lines.append("**Not committed.** " + "; ".join(problems) + ".")
    else:
        lines.append("All counts look normal.")
    write_summary(lines)
    return not problems


def main():
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--snapshot", help="save the current counts to this file")
    group.add_argument("--compare", help="compare the current counts with this saved file")
    args = parser.parse_args()

    if args.snapshot:
        Path(args.snapshot).write_text(json.dumps({"counts": current_counts(), "water": named_water()}, indent=2))
        print(f"Saved counts to {args.snapshot}")
        return
    before = json.loads(Path(args.compare).read_text())
    ok = compare(before["counts"], before["water"])
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
