"""Starts, breaks, and mends one copy of the sandbox. Standard library only."""

import itertools
import json
import os
import random
import subprocess
import threading
import time
from concurrent.futures import Future
from pathlib import Path

HERE = Path(__file__).parent
API, SITE = "http://api:8000", "http://site"
SUPABASE, TOXIPROXY = "http://supabase:9000", "http://toxiproxy:8474"


def docker(*args, check=True, **kwargs):
    done = subprocess.run(["docker", *args], capture_output=True, text=True, **kwargs)
    if check and done.returncode:
        raise RuntimeError(f"docker {' '.join(args)}: {done.stderr.strip()}")
    return done.stdout.strip()


def require_local_docker():
    """Refuses a Docker that isn't on this computer."""
    host = os.environ.get("DOCKER_HOST", "")
    if not host:
        host = docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}")
    if not host.startswith(("unix://", "npipe://")):
        raise SystemExit(f"Refusing to run: Docker is at {host}, not on this computer.")


class Sandbox:
    def __init__(self, project="nyc15min-chaos", **env):
        self.project = project
        self.env = {**os.environ, **{k: str(v) for k, v in env.items()}}
        self.waiting = {}
        self.ids = itertools.count()
        self.agent = None

    # ---- Containers ----

    def compose(self, *args, check=True):
        return docker("compose", "-p", self.project, "-f", str(HERE / "docker-compose.yml"), *args, check=check, env=self.env)

    def name(self, service):
        return f"{self.project}-{service}-1"

    def up(self):
        self.compose("up", "-d", "--no-build")
        self.agent = subprocess.Popen(
            ["docker", "exec", "-i", self.name("driver"), "python3", "agent.py"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env=self.env,
        )
        threading.Thread(target=self._listen, daemon=True).start()
        self.wait_healthy()
        self.prove_isolated()
        return self

    def down(self):
        if self.agent:
            self.agent.kill()
        self.compose("down", "-v", "-t", "1", check=False)

    def kill(self, service):
        docker("kill", self.name(service))

    def start(self, service):
        docker("start", self.name(service))

    def restart(self, service="api"):
        """A new process, with nothing cached."""
        docker("restart", "-t", "1", self.name(service))
        if service == "api":
            self.wait_healthy()

    def logs(self, service="api", since=None):
        extra = ["--since", str(since)] if since else []
        done = subprocess.run(["docker", "logs", *extra, self.name(service)], capture_output=True, text=True)
        return done.stdout + done.stderr

    def prove_isolated(self):
        """The API can reach its neighbors, and nothing outside."""
        code = (
            "import socket\n"
            "def reach(host, port):\n"
            "    try: socket.create_connection((host, port), 3).close(); return 'reached'\n"
            "    except OSError as err: return f'{type(err).__name__}: {err}'\n"
            "print('toxiproxy', reach('toxiproxy', 9999))\n"
            "for host, port in (('1.1.1.1', 443), ('8.8.8.8', 53), ('example.com', 443)): print(host, reach(host, port))\n"
        )
        lines = docker("exec", self.name("api"), "python", "-c", code).splitlines()
        if not lines[0].endswith("reached") or any(line.endswith("reached") for line in lines[1:]):
            raise SystemExit(f"Refusing to go on: the network isn't sealed.\n{lines}")
        self.isolation = lines

    # ---- Requests, sent from inside ----

    def _listen(self):
        for line in self.agent.stdout:
            answer = json.loads(line)
            self.waiting.pop(answer.pop("id")).set_result(answer)

    def send(self, method, url, **kwargs):
        """Starts a request and returns a Future for the answer."""
        number, future = next(self.ids), Future()
        self.waiting[number] = future
        self.agent.stdin.write(json.dumps({"id": number, "fetch": {"method": method, "url": url, **kwargs}}) + "\n")
        self.agent.stdin.flush()
        return future

    def fetch(self, method, url, **kwargs):
        return self.send(method, url, **kwargs).result(kwargs.get("timeout", 90) + 30)

    def get(self, path, token=None, **kwargs):
        return self.api("GET", path, token, **kwargs)

    def api(self, method, path, token=None, **kwargs):
        return self.send_api(method, path, token, **kwargs).result(120)

    def send_api(self, method, path, token=None, **kwargs):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        return self.send(method, API + path, headers=headers, **kwargs)

    def wait_healthy(self, seconds=60):
        """Seconds until /api/health answers, or None if it doesn't in time."""
        start = time.monotonic()
        while time.monotonic() - start < seconds:
            if self.fetch("GET", f"{API}/api/health", timeout=5)["status"] == 200:
                return round(time.monotonic() - start, 1)
            time.sleep(0.3)
        return None

    # ---- Faults ----

    def _control(self, method, url, **kwargs):
        """Sets or clears a fault, and makes sure that it took: a fault that
        was never there looks just like a site that withstood it. (Toxiproxy
        turns away anything that calls itself a browser.)"""
        answer = self.fetch(method, url, headers={"User-Agent": "chaos"}, **kwargs)
        if answer["status"] not in (200, 204):
            raise RuntimeError(f"{method} {url}: {answer['status']} {answer['body']}")

    def toxic(self, proxy, kind, **attributes):
        """A toxic on the answers coming back through a proxy."""
        self._control("POST", f"{TOXIPROXY}/proxies/{proxy}/toxics", json={"type": kind, "attributes": attributes})

    def refuse(self, proxy, refuse=True):
        self._control("POST", f"{TOXIPROXY}/proxies/{proxy}", json={"enabled": not refuse})

    def supabase(self, path, **fault):
        self._control("POST", f"{SUPABASE}/_chaos", json={"path": path, **fault})

    def mend(self):
        self._control("POST", f"{TOXIPROXY}/reset")
        self._control("DELETE", f"{SUPABASE}/_chaos")

    def token(self, email="alice@example.com", **kwargs):
        return json.loads(self.fetch("POST", f"{SUPABASE}/_chaos/token", json={"email": email, **kwargs})["body"])["access_token"]

    def rows(self):
        return json.loads(self.fetch("GET", f"{SUPABASE}/_chaos/rows", keep=10**7)["body"])

    def wipe(self):
        self._control("POST", f"{SUPABASE}/_chaos/wipe")


class Spots:
    """Street corners nobody has asked for yet, so nothing about them is
    cached. Random points in Manhattan, each moved to the nearest corner that a
    search accepts. Ask for them before the fault, not during it."""

    def __init__(self, box, seed=15):
        self.box, self.random, self.seen = box, random.Random(seed), set()

    def next(self):
        while True:
            lat, lng = self.random.uniform(40.72, 40.80), self.random.uniform(-74.00, -73.94)
            answer = self.box.get(f"/api/nearest-street?lat={lat:.6f}&lng={lng:.6f}")
            if answer["status"] != 200:
                continue
            street = json.loads(answer["body"])
            spot = f"lat={street['lat']:.6f}&lng={street['lng']:.6f}&minutes=15"
            if spot not in self.seen:
                self.seen.add(spot)
                return spot

    def take(self, n):
        return [self.next() for _ in range(n)]
