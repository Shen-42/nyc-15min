"""Walking areas shared through Redis (card 15).

Drawing the shaded area is the slowest part of a search. main.py keeps
recent areas in memory, but that memory is lost every time the free API
sleeps. With REDIS_URL set (on Render: the free Key Value instance, which
stays up while the API sleeps), finished areas are also saved there, so a
spot someone searched yesterday is answered without redrawing it.

The free Key Value instance has 25 MB, shared with the rate-limit counts.
An area is gzipped to a few KB, and Redis drops the least recently used
ones when it fills up (render.yaml sets maxmemoryPolicy: allkeys-lru).

Each key includes a fingerprint of every file an area is drawn from (see
fingerprint), so after a data refresh that changes any of them, old areas
are never served; they expire on their own after EXPIRE_DAYS.

If Redis can't be reached, the area is just drawn again: a broken cache
shouldn't slow down or break searches.
"""

import gzip
import hashlib
import json
import time

EXPIRE_DAYS = 30
# Print a Redis failure at most this often, so a Redis outage doesn't flood the log.
WARN_EVERY_S = 60


class SharedCache:
    def __init__(self, client, version):
        self.client = client
        self.version = version
        self.hits = 0
        self.misses = 0
        self._last_warning = None  # when the last Redis failure was printed

    def _key(self, key):
        return f"area:{self.version}:{key}"

    def get(self, key):
        """The saved area, or None if there isn't one, it's damaged, or Redis
        is down. The area is then drawn again, and saved over a damaged one."""
        try:
            raw = self.client.get(self._key(key))
        except Exception as err:
            self._warn(err)
            return None
        if raw is None:
            self.misses += 1
            return None
        try:
            area = json.loads(gzip.decompress(raw))
            if area["type"] not in ("Polygon", "MultiPolygon") or not isinstance(area["coordinates"], list):
                raise ValueError(f"not an area: {area['type']}")
        except Exception as err:  # gzip, zlib, and json each raise their own kinds
            print(f"Damaged area in the shared cache, drawing it again: {key}: {type(err).__name__}: {err}")
            self.misses += 1
            return None
        self.hits += 1
        return area

    def set(self, key, value):
        try:
            data = gzip.compress(json.dumps(value, separators=(",", ":")).encode())
            self.client.set(self._key(key), data, ex=EXPIRE_DAYS * 24 * 3600)
        except Exception as err:
            self._warn(err)

    def _warn(self, err):
        # time.monotonic() counts from when the machine started, which can be
        # under a minute ago on a fresh server, so the first failure is always printed.
        now = time.monotonic()
        if self._last_warning is None or now - self._last_warning >= WARN_EVERY_S:
            self._last_warning = now
            print(f"Shared area cache unavailable, drawing areas again: {err}")


def fingerprint(paths):
    """A short hash of the files' contents, skipping any that don't exist.
    Changes whenever any of them does."""
    digest = hashlib.sha256()
    for path in paths:
        if path.exists():
            with open(path, "rb") as f:
                for block in iter(lambda: f.read(1 << 20), b""):
                    digest.update(block)
    return digest.hexdigest()[:12]


def make_shared_cache(client, version):
    """A SharedCache given a Redis client, otherwise None (local development, tests)."""
    if client is None:
        return None
    print("Walking areas are also cached in Redis")
    return SharedCache(client, version)
