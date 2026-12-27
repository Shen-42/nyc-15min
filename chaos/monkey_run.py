"""A monkey run with steady traffic, and a verdict.

    python3 chaos/monkey_run.py --seed 15 --duration 900

Starts a sandbox and monkey.py, and asks for something every 0.4 s, as a
browser would. Passes if there were no unhandled 500s, nobody with a good token
was told to sign in again, no answer took over 15 s while the API was up, and
/api/health came back within 60 s of each API restart.
"""

import argparse
import json
import random
import subprocess
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone

from experiments import HOME, RESULTS
from sandbox import HERE, Sandbox, Spots, require_local_docker

EVERY_S = 0.4


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--seed", type=int, default=15)
    parser.add_argument("--duration", type=float, default=900)
    parser.add_argument("--save", default="monkey")
    args = parser.parse_args()
    require_local_docker()
    RESULTS.mkdir(exist_ok=True)
    box = Sandbox("nyc15min-chaos-monkey")
    try:
        verdict = run(box.up(), args)
    finally:
        box.down()
    raise SystemExit(0 if verdict else 1)


def run(box, args):
    print("sealed:", "; ".join(box.isolation), flush=True)
    rng = random.Random(args.seed)
    spots = Spots(box, seed=args.seed).take(60)
    token = box.token()
    log = open(RESULTS / f"{args.save}-monkey.log", "w+")
    monkey = subprocess.Popen(
        [sys.executable, "-u", str(HERE / "monkey.py"), "--seed", str(args.seed), "--duration", str(args.duration), "--project", box.project],
        stdout=log, stderr=subprocess.STDOUT,
    )
    asked, saved, end = [], [], time.time() + args.duration
    while time.time() < end or monkey.poll() is None:
        kind = rng.choices(["health", "places", "area", "me", "saved", "save", "remove"], [2, 4, 4, 2, 2, 1, 1])[0]
        spot = rng.choice(spots)
        if kind in ("places", "area"):
            sent = box.send_api("GET", f"/api/{kind}?{spot}", keep=200)
        elif kind == "health":
            sent = box.send_api("GET", "/api/health", timeout=20)
        elif kind == "me":
            sent = box.send_api("GET", "/api/me", token)
        elif kind == "saved" or (kind == "remove" and not saved):
            sent = box.send_api("GET", "/api/saved-places", token, keep=10**6)
        elif kind == "save":
            sent = box.send_api("POST", "/api/saved-places", token, json={**HOME, "name": f"Spot {len(asked)}"})
        else:
            sent = box.send_api("DELETE", f"/api/saved-places/{saved.pop()}", token)
        asked.append((time.time(), kind, sent))
        for _, k, done in asked[-60:]:
            if k == "save" and done.done() and done.result()["status"] == 201 and not getattr(done, "seen", False):
                done.seen = True
                saved.append(json.loads(done.result()["body"])["id"])
        time.sleep(EVERY_S)
    answers = [(at, kind, sent.result(120)) for at, kind, sent in asked]
    log.seek(0)
    actions = [line.split(" ", 1) for line in log.read().splitlines()]
    actions = [(datetime.fromisoformat(at).timestamp(), what) for at, what in actions]
    return judge(box, args, actions, answers)


def judge(box, args, actions, answers):
    by_kind = defaultdict(Counter)
    for _, kind, a in answers:
        by_kind[kind][a["status"]] += 1
    for kind, statuses in sorted(by_kind.items()):
        print(f"  {kind:7} {dict(statuses)}")
    print("  kills:", dict(Counter(what.split()[1] for _, what in actions if what.startswith("kill"))))

    crashes = box.logs().count("Unexpected error ")
    status_500 = sum(a["status"] == 500 for *_, a in answers)
    signed_out = sum(a["status"] == 401 for *_, a in answers)
    # The health check that first answers after each restart of the API.
    starts = [at for at, what in actions if what.startswith("start api")]
    good = sorted(at + a["ms"] / 1000 for at, kind, a in answers if a["status"] == 200)
    waits = [next((g - s for g in good if g > s), None) for s in starts]
    # While the API is up, only accounts may fail, and only as a 503.
    down, dead_since = [], None
    for at, what in actions:
        if what == "kill api":
            dead_since = at
        elif what.startswith("start api"):
            down.append((dead_since - 0.5, at + next(w for w, s in zip(waits, starts) if s == at) + 0.5))
    up = [(at, kind, a) for at, kind, a in answers if not any(d < at + a["ms"] / 1000 and at < u for d, u in down)]
    # A request sent just as the API's container dies isn't refused: the
    # computer keeps trying to connect until it's back. That's 20 s for 13 s
    # dead, whatever the API does, so those are left out here too.
    slowest = max(up, key=lambda x: x[2]["ms"])
    searches = [a for _, kind, a in up if kind in ("health", "places", "area")]
    failed_searches = [a for a in searches if a["status"] != 200]
    results = {
        "no unhandled 500s": (crashes == 0 and status_500 == 0, f"{status_500} answers, {crashes} in the log"),
        "no wrongful sign-outs (401 for a good token)": (signed_out == 0, signed_out),
        "healthy within 60 s of every API restart": (all(w is not None and w < 60 for w in waits), f"{[w and round(w, 1) for w in waits]} s"),
        "searches never fail while the API is up": (not failed_searches, f"{len(failed_searches)} of {len(searches)} failed {Counter(a['status'] for a in failed_searches)}"),
        "searches answer within 3 s while the API is up": (max(a["ms"] for a in searches) < 3000, f"slowest {max(a['ms'] for a in searches):.0f} ms"),
        "nothing takes over 15 s while the API is up": (slowest[2]["ms"] < 15_000, f"{slowest[1]} {slowest[2]['ms']:.0f} ms"),
    }
    print("  slowest:")
    for at, kind, a in sorted(answers, key=lambda x: -x[2]["ms"])[:5]:
        print(f"    {datetime.fromtimestamp(at, timezone.utc):%H:%M:%S} {kind} {a['status']} in {a['ms']:.0f} ms {a['body'][:90] if a['status'] != 200 else ''}")
    for name, (ok, saw) in results.items():
        print(f"{'pass' if ok else 'FAIL'}  {name}: {saw}")
    (RESULTS / f"{args.save}-api.log").write_text(box.logs())
    (RESULTS / f"{args.save}.json").write_text(json.dumps({k: {"ok": bool(ok), "saw": str(saw)} for k, (ok, saw) in results.items()}, indent=1))
    return all(ok for ok, _ in results.values())


if __name__ == "__main__":
    main()
