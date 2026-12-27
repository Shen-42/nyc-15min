"""Every experiment: what should happen, the fault, what did happen, and
whether it mended itself.

    python3 chaos/experiments.py                      all of them
    python3 chaos/experiments.py redis-hangs jwks-down
    python3 chaos/experiments.py --group browser --repeat 2

Each group gets a sandbox of its own, and the groups run at the same time.
Results are printed, and saved in chaos/results/ with the API's log.
"""

import argparse
import gzip
import json
import os
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from sandbox import HERE, Sandbox, Spots, docker, require_local_docker

# Set to test images built from another commit at the same time.
TAG = os.environ.get("CHAOS_TAG", "")
RESULTS = HERE / "results"
EXPERIMENTS = []
WEIGHTS = {"grocery": 3, "pharmacy": 2, "clinic": 2, "park": 2, "school": 1, "subway": 2}
HOME = {"name": "Home", "lat": 40.7831, "lng": -73.9712}
DATA_FILES = ["walk_graph.npz", "amenities.json", "parks.json", "water.json", "waterways.json", "ramps.json", "grid-bronx.json"]


def experiment(group, name, expected, fresh=False):
    """fresh: start the API again first, so it has nothing cached."""

    def add(run):
        EXPERIMENTS.append({"group": group, "name": name, "expected": expected, "run": run, "fresh": fresh})
        return run

    return add


class Watch:
    """Collects what an experiment saw."""

    def __init__(self):
        self.checks = []

    def __call__(self, what, ok, saw):
        self.checks.append({"what": what, "ok": bool(ok), "saw": str(saw)[:400]})


def brief(answer):
    return f"{answer['status']} in {answer['ms']:.0f} ms {answer['body'][:110]}"


def detail(answer):
    try:
        return json.loads(answer["body"]).get("detail")
    except ValueError:
        return None


def is_plain_503(answer):
    return answer["status"] == 503 and isinstance(detail(answer), str)


def search(box, see, spots, most_ms, label="search"):
    """A search nobody made before: both requests answer, soon enough."""
    for spot in spots:
        for route in ("places", "area"):
            answer = box.get(f"/api/{route}?{spot}")
            see(f"{label}: /api/{route} answers 200 within {most_ms} ms", answer["status"] == 200 and answer["ms"] < most_ms, brief({**answer, "body": answer["body"] if answer["status"] != 200 else ""}))


# ---- API ----


@experiment("api", "api-killed-idle", "Nobody can search while it's down; it answers again within 60 s of starting")
def _(box, spots, see):
    box.kill("api")
    see("down while dead", box.get("/api/health", timeout=3)["status"] == 0, "no answer")
    box.start("api")
    took = box.wait_healthy()
    see("healthy within 60 s of starting", took is not None, f"{took} s")
    search(box, see, spots.take(1), 1500, "after")


@experiment("api", "api-killed-mid-request", "The request fails at once instead of hanging, and works when repeated")
def _(box, spots, see):
    paths = [f"/api/area?{s}" for s in spots.take(12)]
    sent = [box.send_api("GET", p) for p in paths]
    time.sleep(0.25)
    box.kill("api")
    answers = [f.result(100) for f in sent]
    cut = [a for a in answers if a["status"] == 0]
    see("cut requests end within 5 s", cut and all(a["ms"] < 5000 for a in cut), f"{len(cut)} of {len(answers)} cut, slowest {max(a['ms'] for a in answers):.0f} ms")
    box.start("api")
    see("healthy within 60 s", (took := box.wait_healthy()) is not None, f"{took} s")
    again = [box.get(p) for p in paths]
    see("every one works when repeated", all(a["status"] == 200 for a in again), Counter(a["status"] for a in again))


@experiment("api", "api-killed-starting", "A start that's cut short leaves nothing behind that stops the next one")
def _(box, spots, see):
    for pause in (0.3, 1.0, 2.0):
        box.kill("api") if docker("inspect", "-f", "{{.State.Running}}", box.name("api")) == "true" else None
        box.start("api")
        time.sleep(pause)
        box.kill("api")
    box.start("api")
    see("healthy within 60 s", (took := box.wait_healthy()) is not None, f"{took} s")
    search(box, see, spots.take(1), 1500, "after")


@experiment("api", "api-20-areas-at-once", "All 20 answer, memory stays under 512 MB, and /api/health still answers within 5 s", fresh=True)
def _(box, spots, see):
    sent = [box.send_api("GET", f"/api/area?{s}") for s in spots.take(20)]
    health = []
    while not all(f.done() for f in sent):
        health.append(box.get("/api/health"))
        time.sleep(0.1)
    answers = [f.result() for f in sent]
    see("all 200", all(a["status"] == 200 for a in answers), f"{dict(Counter(a['status'] for a in answers))}, slowest {max(a['ms'] for a in answers):.0f} ms")
    see("health answers within 5 s", all(a["status"] == 200 and a["ms"] < 5000 for a in health), f"{len(health)} checks, slowest {max(a['ms'] for a in health):.0f} ms")
    peak = int(docker("exec", box.name("api"), "cat", "/sys/fs/cgroup/memory.peak")) / 2**20
    see("under 512 MB, never killed", peak < 512 and docker("inspect", "-f", "{{.State.OOMKilled}}", box.name("api")) == "false", f"peak {peak:.0f} MB")


def one_off(box, name, command, cpus="1"):
    """The API again, next to the sandbox's own, with a different start."""
    full = f"{box.project}-oneoff-{name}"
    docker("rm", "-f", full, check=False)
    docker(
        "run", "-d", "--name", full, "--network", f"{box.project}_sandbox", "--label", "chaos=nyc15min", "--memory", "512m",
        "--memory-swap", "512m", "--cpus", cpus, "-e", "REDIS_URL=redis://toxiproxy:6379", "-e", "RATE_LIMIT_PER_MINUTE=100000",
        f"nyc15min-chaos-api:{TAG or 'latest'}", "sh", "-c", f"{command}; exec uvicorn main:app --host 0.0.0.0 --port 8000",
    )
    return full


def wait_for(box, host, seconds):
    start = time.monotonic()
    while time.monotonic() - start < seconds:
        answer = box.fetch("GET", f"http://{host}:8000/api/health", timeout=10)
        if answer["status"] == 200:
            return time.monotonic() - start, answer
        if docker("inspect", "-f", "{{.State.Running}}", host) == "false":
            return None, answer
        time.sleep(0.3)
    return None, answer


def damaged_data(command, says):
    def run(box, spots, see):
        spot = spots.next()

        def one(file):
            host = one_off(box, file.split(".")[0].replace("_", "-"), command.format(file=f"data/{file}"))
            try:
                took, health = wait_for(box, host, 60)
                if took is None:
                    log = subprocess_logs(host).strip().splitlines()
                    return see(f"{file}: starts", False, f"exited: {log[-1] if log else 'no log'}")
                log = subprocess_logs(host)
                places = box.fetch("GET", f"http://{host}:8000/api/places?{spot}")
                want = 503 if file == "walk_graph.npz" else 200
                see(f"{file}: starts, searches answer {want}", places["status"] == want, f"health {health['body'][:90]}, places {places['status']}")
                if want == 503:
                    see("the visitor isn't told to run a script", "python" not in places["body"], detail(places))
                see(f"{file}: the log names the file", file.split("-")[0].split(".")[0] in log and says in log.lower(), [line for line in log.splitlines() if says in line.lower()][:2])
            finally:
                docker("rm", "-f", host)

        with ThreadPoolExecutor(4) as pool:
            list(pool.map(one, DATA_FILES))

    return run


def subprocess_logs(host):
    import subprocess

    done = subprocess.run(["docker", "logs", host], capture_output=True, text=True)
    return done.stdout + done.stderr


experiment("data", "data-missing", "The API starts without the file, does what doesn't need it, and the log names it")(damaged_data("rm {file}", "no "))
experiment("data", "data-truncated", "As with a missing file: a damaged one doesn't take the whole API down")(damaged_data("truncate -s 50000 {file}", "couldn't read"))


@experiment("data", "cold-start-tenth-cpu", "Healthy within the 70 s the site waits for, at Render's 0.1 CPU")
def _(box, spots, see):
    host = one_off(box, "cold", "true", cpus="0.1")
    took, _ = wait_for(box, host, 180)
    log = [line for line in subprocess_logs(host).splitlines() if "Memory used" in line]
    docker("rm", "-f", host)
    see("healthy within 70 s", took is not None and took < 70, f"{took and round(took)} s; {log[:1]}")


# ---- Redis ----


def redis_outage(break_it, mend_it, most_ms=1000):
    def run(box, spots, see):
        before, during, after = spots.take(1), spots.take(4), spots.take(2)
        search(box, see, before, most_ms, "before")
        break_it(box)
        search(box, see, during[:1], 2 * most_ms, "first search")
        search(box, see, during[1:], most_ms, "later searches")
        mend_it(box)
        # Back in use: an area drawn now is in Redis within a minute.
        start = time.monotonic()
        while time.monotonic() - start < 60:
            box.get(f"/api/area?{spots.next()}")
            if "area:" in docker("exec", box.name("redis"), "redis-cli", "keys", "area:*"):
                break
            time.sleep(1)
        used = "area:" in docker("exec", box.name("redis"), "redis-cli", "keys", "area:*")
        see("Redis is used again within 60 s", used, f"{time.monotonic() - start:.0f} s")
        search(box, see, after, most_ms, "after")

    return run


def flush(box):
    docker("exec", box.name("redis"), "redis-cli", "flushall")


def stop_then(do):
    return lambda box: (flush(box), do(box))


SLOW = "Searches work without it, at most 1 s slower for the first and hardly slower after; it's used again within 60 s"
experiment("redis", "redis-killed", SLOW)(redis_outage(lambda b: b.kill("redis"), lambda b: b.start("redis")))
experiment("redis", "redis-refuses", SLOW)(redis_outage(stop_then(lambda b: b.refuse("redis")), lambda b: b.refuse("redis", False)))
experiment("redis", "redis-hangs", SLOW)(redis_outage(stop_then(lambda b: b.toxic("redis", "timeout", timeout=0)), lambda b: b.mend()))
experiment("redis", "redis-resets", SLOW)(redis_outage(stop_then(lambda b: b.toxic("redis", "reset_peer", timeout=0)), lambda b: b.mend()))
experiment("redis", "redis-cut-short", SLOW)(redis_outage(stop_then(lambda b: b.toxic("redis", "limit_data", bytes=3)), lambda b: b.mend()))


@experiment("redis", "redis-slow", "300 ms a call: searches still answer, within 2 s")
def _(box, spots, see):
    later = spots.take(3)
    box.toxic("redis", "latency", latency=300)
    search(box, see, later, 2000)


@experiment("redis", "redis-trickles", "1 KB/s: searches still answer, within 2 s")
def _(box, spots, see):
    seen, later = spots.take(1), spots.take(2)
    search(box, see, seen, 1500, "before")
    box.toxic("redis", "bandwidth", rate=1)
    search(box, see, later, 2000)


@experiment("redis", "redis-full", "With 25 MB used up, the oldest keys go and searches keep working")
def _(box, spots, see):
    docker("exec", box.name("redis"), "redis-cli", "eval", "for i=1,40000 do redis.call('set','fill:'..i,string.rep('x',1000)) end", "0")
    memory = docker("exec", box.name("redis"), "redis-cli", "info", "stats")
    evicted = next(line for line in memory.splitlines() if line.startswith("evicted_keys"))
    see("it was full", int(evicted.split(":")[1]) > 0, evicted.strip())
    search(box, see, spots.take(2), 1000)
    see("areas are still saved", docker("exec", box.name("redis"), "redis-cli", "keys", "area:*"), "area keys present")
    flush(box)


def bad_value(value, fresh_value=True):
    def run(box, spots, see):
        spot = spots.next()
        flush(box)
        good = box.get(f"/api/area?{spot}", keep=10**7)
        key = docker("exec", box.name("redis"), "redis-cli", "keys", "area:*").splitlines()[0]
        docker("exec", "-i", box.name("redis"), "sh", "-c", f"printf '{''.join(f'\\{b:03o}' for b in value)}' | redis-cli -x set '{key}'")
        box.restart()  # so the answer comes from Redis, not from memory
        for turn in ("first", "second"):
            answer = box.get(f"/api/area?{spot}", keep=10**7)
            see(f"{turn} time: the real area, drawn again", answer["status"] == 200 and answer["body"] == good["body"], brief(answer))
        size = int(docker("exec", box.name("redis"), "redis-cli", "strlen", key))
        see("the bad value was replaced", size != len(value), f"{size} bytes, was {len(value)}")

    return run


BAD = "The area is drawn again and saved over the bad value"
experiment("redis", "redis-corrupt-value", BAD)(bad_value(b"not gzip"))
experiment("redis", "redis-half-a-value", BAD)(bad_value(gzip.compress(b'{"type":"Polygon","coordinates":[]}' * 9)[:30]))
experiment("redis", "redis-not-an-area", BAD)(bad_value(gzip.compress(b'"hello"')))


@experiment("redis", "redis-emptied", "Restarted with nothing in it: areas are drawn again, and saved again")
def _(box, spots, see):
    spot = spots.next()
    box.get(f"/api/area?{spot}")
    box.kill("redis")
    box.start("redis")
    time.sleep(1)
    search(box, see, [spot, spots.next()], 1000)
    see("saved again", docker("exec", box.name("redis"), "redis-cli", "keys", "area:*"), "area keys present")


@experiment("redis", "redis-hangs-admin", "The admin page says so or shows zeros, within 2 s")
def _(box, spots, see):
    admin = box.token("admin@example.com")
    box.toxic("redis", "timeout", timeout=0)
    answer = box.get("/api/admin/usage", admin)
    see("usage answers within 2 s", answer["status"] == 200 and answer["ms"] < 2000, brief(answer))


@experiment("redis", "redis-hangs-many-visitors", "30 visitors at once don't hold up /api/health", fresh=True)
def _(box, spots, see):
    during = spots.take(30)
    box.toxic("redis", "timeout", timeout=0)
    sent = [box.send_api("GET", f"/api/places?{s}") for s in during]
    health = [box.get("/api/health") for _ in range(10)]
    answers = [f.result(100) for f in sent]
    see("all answer 200 within 5 s", all(a["status"] == 200 and a["ms"] < 5000 for a in answers), f"{dict(Counter(a['status'] for a in answers))}, slowest {max(a['ms'] for a in answers):.0f} ms")
    see("health within 1 s", max(a["ms"] for a in health) < 1000, f"slowest {max(a['ms'] for a in health):.0f} ms")


@experiment("redis", "rate-limit", "With RATE_LIMIT_PER_MINUTE at 30, the 31st search is a 429 with Retry-After")
def _(box, spots, see):
    host = one_off(box, "limit", "export RATE_LIMIT_PER_MINUTE=30")
    try:
        wait_for(box, host, 60)
        time.sleep(60 - time.time() % 60 + 0.5)  # a window of its own
        spot = spots.next()
        answers = [box.fetch("GET", f"http://{host}:8000/api/places?{spot}") for _ in range(31)]
        see("30 pass, then 429", [a["status"] for a in answers] == [200] * 30 + [429], dict(Counter(a["status"] for a in answers)))
        see("it says how long to wait", "retry-after" in answers[-1]["headers"], detail(answers[-1]))
    finally:
        docker("rm", "-f", host)


# ---- Supabase ----


def works(box, see, token, label):
    me, places = box.get("/api/me", token), box.get("/api/saved-places", token)
    see(f"{label}: signed in, places load", (me["status"], places["status"]) == (200, 200), f"me {me['status']}, saved-places {places['status']}")


def heals(box, see, token):
    start = time.monotonic()
    while time.monotonic() - start < 60:
        if box.get("/api/me", token)["status"] == 200 and box.get("/api/saved-places", token)["status"] == 200:
            break
        time.sleep(1)
    works(box, see, token, f"mended, after {time.monotonic() - start:.0f} s")


def store_outage(break_it, most_ms=12_000):
    """The tables fail, the keys are already known."""

    def run(box, spots, see):
        token, spot = box.token(), spots.next()
        box.wipe()
        works(box, see, token, "before")
        break_it(box)
        me = box.get("/api/me", token)
        see("still signed in", me["status"] == 200, brief(me))
        for method, path, body in (
            ("GET", "/api/saved-places", None),
            ("GET", "/api/profile", None),
            ("POST", "/api/saved-places", HOME),
            ("PUT", "/api/profile", {"weights": WEIGHTS, "mode": "walk", "version": 0}),
            ("PUT", "/api/profile", {"weights": WEIGHTS, "mode": "walk", "version": 3}),
            ("DELETE", "/api/saved-places/00000000-0000-4000-8000-0000000000ff", None),
            ("DELETE", "/api/account", None),
        ):
            answer = box.api(method, path, token, json=body)
            see(f"{method} {path}: a plain 503", is_plain_503(answer) and answer["ms"] < most_ms, brief(answer))
        search(box, see, [spot], 1500, "searching meanwhile")
        box.mend()
        heals(box, see, token)
        # A request can still get through when only its answer is lost, so an
        # account that said "try again" may be gone. Nothing else may be left.
        see("nothing was half-written", not any(v for k, v in box.rows().items() if k != "deleted"), {k: len(v) for k, v in box.rows().items()})

    return run


STORE = "Saving and loading answer 503 with a plain message, nobody is signed out, and searches don't notice"
experiment("supabase", "supabase-down", STORE)(store_outage(lambda b: b.refuse("supabase")))
experiment("supabase", "supabase-500", STORE)(store_outage(lambda b: (b.supabase("/rest", status=500), b.supabase("/auth", status=500))))
experiment("supabase", "supabase-429", STORE)(store_outage(lambda b: (b.supabase("/rest", status=429), b.supabase("/auth/v1/admin", status=429))))
experiment("supabase", "supabase-bad-json", STORE)(store_outage(lambda b: (b.supabase("/rest", status=200, body="<html>Bad gateway"), b.supabase("/auth/v1/admin", status=500))))
experiment("supabase", "supabase-wrong-json", STORE)(store_outage(lambda b: (b.supabase("/rest", status=200, body='{"message": "maintenance"}'), b.supabase("/auth/v1/admin", status=500))))
experiment("supabase2", "supabase-409-everywhere", STORE)(store_outage(lambda b: (b.supabase("/rest/v1/saved_places", status=409), b.supabase("/rest/v1/profiles", method="GET", status=409), b.supabase("/rest/v1/profiles", status=500), b.supabase("/auth/v1/admin", status=409))))
experiment("supabase2", "supabase-hangs", STORE)(store_outage(lambda b: b.toxic("supabase", "timeout", timeout=0)))
experiment("supabase2", "supabase-cut-short", STORE)(store_outage(lambda b: b.toxic("supabase", "limit_data", bytes=20)))


@experiment("supabase2", "supabase-hangs-many", "60 requests stuck on Supabase don't hold up searches or /api/health", fresh=True)
def _(box, spots, see):
    token, spot = box.token(), spots.next()
    works(box, see, token, "before")
    box.toxic("supabase", "timeout", timeout=0)
    stuck = [box.send_api("GET", "/api/saved-places", token) for _ in range(60)]
    time.sleep(0.5)
    health = box.get("/api/health")
    see("health within 5 s, as Render needs", health["status"] == 200 and health["ms"] < 5000, brief(health))
    search(box, see, [spot], 2000, "searching meanwhile")
    answers = [f.result(120) for f in stuck]
    see("the stuck ones end as 503 within 15 s", all(is_plain_503(a) and a["ms"] < 15_000 for a in answers), f"{dict(Counter(a['status'] for a in answers))}, slowest {max(a['ms'] for a in answers):.0f} ms")
    box.mend()
    heals(box, see, token)


def keys_outage(break_it, most_ms=12_000):
    """The API has just started, so it has to fetch the keys, and can't."""

    def run(box, spots, see):
        token, spot = box.token(), spots.next()
        break_it(box)
        answer = box.get("/api/me", token)
        see("a valid token gets a plain 503, not a 401 or a pass", is_plain_503(answer) and answer["ms"] < most_ms, brief(answer))
        see("a made-up token still gets a 401", (a := box.get("/api/me", "not.a.token"))["status"] == 401, brief(a))
        search(box, see, [spot], 1500, "searching meanwhile")
        box.mend()
        heals(box, see, token)

    return run


KEYS = "It can't tell whether a token is good, so it answers 503: not 401, which signs people out, and not a pass"
experiment("keys", "jwks-down", KEYS, fresh=True)(keys_outage(lambda b: b.refuse("supabase")))
experiment("keys", "jwks-500", KEYS, fresh=True)(keys_outage(lambda b: b.supabase("/auth/v1/.well-known", status=500)))
experiment("keys", "jwks-bad-json", KEYS, fresh=True)(keys_outage(lambda b: b.supabase("/auth/v1/.well-known", status=200, body="<html>")))
experiment("keys", "jwks-empty", KEYS, fresh=True)(keys_outage(lambda b: b.supabase("/auth/v1/.well-known", status=200, body='{"keys": []}')))
experiment("keys", "jwks-cut-short", KEYS, fresh=True)(keys_outage(lambda b: b.toxic("supabase", "limit_data", bytes=20)))
experiment("keys", "jwks-resets", KEYS, fresh=True)(keys_outage(lambda b: b.toxic("supabase", "reset_peer", timeout=0)))
experiment("keys", "jwks-hangs", KEYS + ", within 12 s", fresh=True)(keys_outage(lambda b: b.supabase("/auth/v1/.well-known", hang=60)))


@experiment("keys", "jwks-hangs-many", "50 sign-in checks stuck on the keys don't hold up searches or /api/health", fresh=True)
def _(box, spots, see):
    token, spot = box.token(), spots.next()
    box.supabase("/auth/v1/.well-known", hang=60)
    stuck = [box.send_api("GET", "/api/me", token) for _ in range(50)]
    time.sleep(0.5)
    health = box.get("/api/health")
    see("health within 5 s", health["status"] == 200 and health["ms"] < 5000, brief(health))
    search(box, see, [spot], 2000, "searching meanwhile")
    answers = [f.result(120) for f in stuck]
    see("the stuck ones end as 503 within 15 s", all(is_plain_503(a) and a["ms"] < 15_000 for a in answers), f"{dict(Counter(a['status'] for a in answers))}, slowest {max(a['ms'] for a in answers):.0f} ms")


@experiment("keys", "old-tokens", "HS256 tokens: an outage is a 503, a token Supabase refuses is a 401")
def _(box, spots, see):
    token = box.token(alg="HS256")
    works(box, see, token, "before")
    for name, fault in {
        "500": {"status": 500}, "429": {"status": 429}, "bad JSON": {"status": 200, "body": "<html>"}, "wrong JSON": {"status": 200, "body": "[]"},
    }.items():
        box.supabase("/auth/v1/user", **fault)
        answer = box.get("/api/me", token)
        see(f"{name}: a plain 503", is_plain_503(answer), brief(answer))
        box.mend()
    box.refuse("supabase")
    see("down: a plain 503", is_plain_503(a := box.get("/api/me", token)), brief(a))
    box.mend()
    for status in (401, 403):
        box.supabase("/auth/v1/user", status=status)
        see(f"{status}: a 401", (a := box.get("/api/me", token))["status"] == 401, brief(a))
        box.mend()
    heals(box, see, token)


# ---- Supabase does the write, then the connection dies ----


@experiment("supabase", "lost-answer-save-place", "Saved once, however often the visitor presses Save again")
def _(box, spots, see):
    token = box.token()
    box.wipe()
    place = {**HOME, "id": "11111111-1111-4111-8111-111111111111"}  # as the site sends it
    box.supabase("/rest/v1/saved_places", method="POST", drop_after=True)
    first = box.api("POST", "/api/saved-places", token, json=place)
    box.mend()
    second = box.api("POST", "/api/saved-places", token, json=place)
    saved = box.rows()["saved_places"]
    see("one copy", len(saved) == 1 and second["status"] == 201, f"answers {first['status']}, {second['status']}; {len(saved)} rows")


@experiment("supabase", "lost-answer-remove-place", "Gone, and removing it again says so")
def _(box, spots, see):
    token = box.token()
    box.wipe()
    place = json.loads(box.api("POST", "/api/saved-places", token, json=HOME)["body"])
    box.supabase("/rest/v1/saved_places", method="DELETE", drop_after=True)
    first = box.api("DELETE", f"/api/saved-places/{place['id']}", token)
    box.mend()
    second = box.api("DELETE", f"/api/saved-places/{place['id']}", token)
    see("no 500s, and it's gone", first["status"] == 503 and second["status"] == 404 and not box.rows()["saved_places"], f"answers {first['status']}, {second['status']}")


@experiment("supabase", "lost-answer-delete-account", "Deleting again finishes the job instead of failing for good")
def _(box, spots, see):
    token = box.token("bob@example.com")
    box.wipe()
    box.supabase("/auth/v1/admin", drop_after=True)
    first = box.api("DELETE", "/api/account", token)
    box.mend()
    second = box.api("DELETE", "/api/account", token)
    see("the second try succeeds", (first["status"], second["status"]) == (503, 204), f"answers {first['status']}, {second['status']}; deleted {len(box.rows()['deleted'])}")
    box.wipe()


# ---- Browser: the scenarios are in browser.py ----

BROWSER = {
    "api-down": "The panel says the server can't be reached, then notices by itself when it's back",
    "api-down-search": "The search says it failed and offers Try again, which works once the API is back",
    "api-slow": "After 3 s it says the server is starting up, and the answer still shows",
    "api-garbage": "It says the server's answer was no good, not that the connection is down",
    "area-garbage": "The score stays; the area says it couldn't be drawn; the map keeps working",
    "geosearch-down": "The search box says address search isn't working; the map still does",
    "geosearch-hangs": "Within 15 s the search box says address search isn't working",
    "geosearch-garbage": "The search box says address search isn't working, and never crashes the panel",
    "stadia-style-down": "The map says it couldn't load; searching by address still works",
    "stadia-tiles-down": "Clicks and the walking area still work on a blank map",
    "stadia-hangs": "Within 35 s the map gives up; searching works meanwhile",
    "grid-file-down": "The score map says so, and Try again loads it",
    "grid-hangs": "Within 35 s the score map says it couldn't load",
    "outline-hangs": "The same for the boroughs' outlines, which the score map also needs",
    "admin-refresh-api-down": "The admin's button says the refresh couldn't be started",
    "grid-garbage": "The score map says so in words, not a parser's error",
    "script-map-fails": "The map says it couldn't load; searching by address still works",
    "script-signin-fails": "The sign-in dialog says so, and trying again works",
    "offline-mid-search": "It says to check the connection, and Try again works once back online",
    "reversed-answers": "The last click wins, whatever order the answers come in",
    "signin-down": "The sign-in dialog says it can't reach the sign-in service",
    "signin-hangs": "Within 35 s the sign-in dialog says so, instead of Please wait… for good",
    "signed-in-keys-down": "An outage of the keys never signs anyone out",
    "signed-in-auth-down": "A refused token while sign-in is down never signs anyone out",
    "signed-in-places-down": "Saved places say they couldn't load, not that nothing is saved, and load once it's back",
    "signed-in-reload-auth-down": "An expired session is picked up again once sign-in is back, without signing in",
    "signed-in-needs-lost-answer": "A change to the needs isn't undone, or blamed on another tab, because an answer was lost",
    "signed-in-needs-not-saved": "The visitor is told when their needs couldn't be saved, and they're saved once it's back",
    "signed-in-sign-out-auth-down": "Sign out signs this browser out even while sign-in is down",
    "signed-in-really-expired": "A session that really ended does sign out, and says why",
}


def in_browser(name):
    def run(box, spots, see):
        box.wipe()
        done = docker("exec", box.name("driver"), "python3", "browser.py", name, timeout=170)
        for check in json.loads(done.splitlines()[-1]):
            see(**check)

    return run


for number, (scenario, wanted) in enumerate(BROWSER.items()):
    # Five sandboxes share these: a browser scenario mostly waits.
    experiment(f"browser{number % 5 + 1}", scenario, wanted, fresh=scenario.startswith(("signed-in", "admin")))(in_browser(scenario))


# ---- Running them ----

printing = threading.Lock()


def run_group(group, chosen, repeat):
    results = []
    box = Sandbox(f"nyc15min-chaos-{TAG}{group}")
    try:
        box.up()
        with printing:
            print(f"[{group}] sealed: {'; '.join(box.isolation)}", flush=True)
        spots = Spots(box)
        for turn in range(repeat):
            for e in chosen:
                box.mend()
                if e["fresh"]:
                    box.restart()
                see, started = Watch(), time.time()
                try:
                    e["run"](box, spots, see)
                except Exception as err:
                    see("the experiment ran", False, f"{type(err).__name__}: {err}")
                for service in ("redis", "supabase", "api"):  # whatever a failed experiment left dead
                    docker("start", box.name(service))
                time.sleep(0.5)
                box.mend()
                back = box.wait_healthy()
                see("the API is healthy within 60 s of the end", back is not None, f"{back} s")
                crashes = box.logs(since=int(started)).count("Unexpected error ")
                see("no unhandled 500s", crashes == 0, f"{crashes} in the log")
                results.append({"name": e["name"], "group": group, "expected": e["expected"], "turn": turn + 1, "ok": all(c["ok"] for c in see.checks), "checks": see.checks})
                show(results[-1])
        (RESULTS / f"{group}.log").write_text(box.logs())
    finally:
        box.down()
    return results


def show(result):
    with printing:
        print(f"{'pass' if result['ok'] else 'FAIL'}  {result['name']} (turn {result['turn']})", flush=True)
        for check in result["checks"]:
            if not check["ok"]:
                print(f"        {check['what']}\n          saw: {check['saw']}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", nargs="*")
    parser.add_argument("--group", help="every group starting with this")
    parser.add_argument("--repeat", type=int, default=1)
    parser.add_argument("--save", default="experiments", help="the name of the file in results/")
    args = parser.parse_args()
    require_local_docker()
    if unknown := set(args.names) - {e["name"] for e in EXPERIMENTS}:
        raise SystemExit(f"No such experiment: {', '.join(unknown)}")
    RESULTS.mkdir(exist_ok=True)
    groups = {}
    for e in EXPERIMENTS:
        if (not args.names or e["name"] in args.names) and (not args.group or e["group"].startswith(args.group)):
            groups.setdefault(e["group"], []).append(e)
    with ThreadPoolExecutor(11) as pool:
        results = [r for done in pool.map(lambda g: run_group(*g, args.repeat), groups.items()) for r in done]
    (RESULTS / f"{args.save}.json").write_text(json.dumps(results, indent=1))
    failed = sorted({r["name"] for r in results if not r["ok"]})
    print(f"\n{len(results)} runs, {len({r['name'] for r in results})} experiments, {len(failed)} with something wrong: {', '.join(failed) or 'none'}")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
