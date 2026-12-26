"""Runs in the driver container and sends requests for sandbox.py, which is
outside the network and can't. One JSON request per line in, one answer per
line out, in whatever order they finish."""

import json
import ssl
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import httpx

# What a browser sends. Without it server/traffic.py takes the traffic for a bot's.
BROWSER = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    "Accept-Language": "en-US,en;q=0.9",
}
out = threading.Lock()
# Made once: making it takes 20 ms, more than most of the API's answers.
TLS = ssl.create_default_context()


def fetch(method, url, headers=None, json=None, timeout=90, keep=4000):
    start = time.perf_counter()
    answer = {"at": time.time()}
    try:
        res = httpx.request(method, url, headers={**BROWSER, **(headers or {})}, json=json, timeout=timeout, verify=TLS)
        answer.update(status=res.status_code, body=res.text[:keep], headers=dict(res.headers))
    except Exception as err:  # the kind of failure is the answer
        answer.update(status=0, body=f"{type(err).__name__}: {err}", headers={})
    answer["ms"] = round((time.perf_counter() - start) * 1000, 1)
    return answer


def handle(line):
    request = json.loads(line)
    answer = fetch(**request["fetch"])
    with out:
        print(json.dumps({"id": request["id"], **answer}), flush=True)


if __name__ == "__main__":
    with ThreadPoolExecutor(120) as pool:
        for line in sys.stdin:
            pool.submit(handle, line)
