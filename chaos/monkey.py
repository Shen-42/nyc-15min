"""Kills a random container at random intervals and starts it again after a
delay, like Netflix's Chaos Monkey but for one Docker network.

    python3 chaos/monkey.py --seed 15 --duration 900 --targets api,redis,supabase

It only touches containers labelled chaos=nyc15min, and won't start unless
Docker is on this computer. Every action is printed with its time (UTC). It
starts what it kills itself: Docker's restart policies leave containers
stopped by `docker kill` alone. The same seed makes the same choices.
"""

import argparse
import random
import time
from datetime import datetime, timezone

from sandbox import docker, require_local_docker

LABEL = "chaos=nyc15min"


def log(text):
    print(f"{datetime.now(timezone.utc).isoformat(timespec='milliseconds')} {text}", flush=True)


def find_targets(project, services):
    """{service: container id}, from labelled containers only."""
    found = {}
    for service in services:
        ids = docker(
            "ps", "-aq", "--filter", f"label={LABEL}", "--filter", f"label=com.docker.compose.project={project}",
            "--filter", f"label=com.docker.compose.service={service}",
        ).split()
        if len(ids) != 1:
            raise SystemExit(f"Refusing to start: {len(ids)} containers labelled {LABEL} for {service!r} in {project!r}, not 1.")
        found[service] = ids[0]
    return found


def plan(seed, duration, services, gap, delay):
    """[(seconds from the start, service, seconds until it's started again)]"""
    rng = random.Random(seed)
    actions, at = [], rng.uniform(*gap)
    while True:
        service, down = rng.choice(services), rng.uniform(*delay)
        if at + down > duration:
            return actions
        actions.append((at, service, down))
        at += down + rng.uniform(*gap)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--seed", type=int, required=True)
    parser.add_argument("--duration", type=float, default=900, help="seconds")
    parser.add_argument("--targets", default="api,redis,supabase")
    parser.add_argument("--project", default="nyc15min-chaos")
    parser.add_argument("--gap", default="15,45", help="seconds between one restart and the next kill, low,high")
    parser.add_argument("--delay", default="2,15", help="seconds a container stays dead, low,high")
    args = parser.parse_args()

    require_local_docker()
    services = args.targets.split(",")
    targets = find_targets(args.project, services)
    gap, delay = ([float(x) for x in pair.split(",")] for pair in (args.gap, args.delay))
    actions = plan(args.seed, args.duration, services, gap, delay)
    log(f"start seed={args.seed} duration={args.duration:.0f}s targets={args.targets} kills={len(actions)}")
    start = time.monotonic()
    dead = None
    try:
        for at, service, down in actions:
            time.sleep(max(0, start + at - time.monotonic()))
            docker("kill", targets[service])
            dead = service
            log(f"kill {service}")
            time.sleep(down)
            docker("start", targets[service])
            dead = None
            log(f"start {service} after {down:.1f}s")
        time.sleep(max(0, start + args.duration - time.monotonic()))
    finally:
        if dead:  # stopped by hand in between
            docker("start", targets[dead])
            log(f"start {dead}")
    log("end")


if __name__ == "__main__":
    main()
