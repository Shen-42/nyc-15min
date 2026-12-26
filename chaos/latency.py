"""p50 and p95 of the main routes with nothing broken, cached and uncached.

    python3 chaos/latency.py [--save results/before.json]

One request at a time, on a sandbox of its own. "uncached" asks for corners
nobody asked for before; "cached" asks for one of those again.
"""

import argparse
import json
import statistics
from pathlib import Path

from sandbox import Sandbox, Spots, require_local_docker


def percentiles(times):
    cuts = statistics.quantiles(times, n=100, method="inclusive")
    return {"n": len(times), "p50": round(cuts[49], 1), "p95": round(cuts[94], 1)}


def measure(box, n):
    spots = Spots(box, seed=7)
    for _ in range(20):  # warm up the interpreter and the connections
        box.get(f"/api/area?{spots.next()}")
        box.get(f"/api/places?{spots.next()}")
    results = {}

    def time_all(name, paths):
        answers = [box.get(path, keep=0) for path in paths]
        assert all(a["status"] == 200 for a in answers), [a for a in answers if a["status"] != 200][:3]
        results[name] = percentiles([a["ms"] for a in answers])

    time_all("/api/health", ["/api/health"] * n)
    for route in ("/api/places", "/api/area"):
        paths = [f"{route}?{spots.next()}" for _ in range(n)]
        time_all(f"{route} uncached", paths)
        time_all(f"{route} cached", paths)
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--save")
    parser.add_argument("-n", type=int, default=150)
    args = parser.parse_args()
    require_local_docker()
    box = Sandbox("nyc15min-chaos-latency")
    try:
        results = measure(box.up(), args.n)
    finally:
        box.down()
    for name, r in results.items():
        print(f"{name:24} n={r['n']}  p50 {r['p50']:7.1f} ms  p95 {r['p95']:7.1f} ms")
    if args.save:
        Path(args.save).parent.mkdir(exist_ok=True)
        Path(args.save).write_text(json.dumps(results, indent=2))
