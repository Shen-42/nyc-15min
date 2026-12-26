"""A Redis client that leaves Redis alone for a few seconds after it fails.

A Redis that accepts connections but never answers costs 0.5 s a call (the
timeout in main.py), and a search makes several. Everything that uses Redis
can do without it, so after one failure the calls that follow fail at once,
until it's time for one of them to try again.

While Redis is left alone the rate limit lets everyone through, as it does
whenever Redis is down (rate_limit.py). That's why the pause is short.
"""

import time

PAUSE_S = 5


class RedisPaused(Exception):
    """Redis failed a moment ago, so it wasn't asked."""


class PausingRedis:
    """Just the calls this API makes: get, set, hgetall, and pipelines."""

    def __init__(self, client, failures, clock=time.monotonic):
        """failures: the exceptions that mean Redis can't be reached, rather
        than that it refused one command."""
        self.client = client
        self.failures = failures
        self.clock = clock
        self.retry_at = None  # set while Redis is failing

    def _run(self, call, *args, **kwargs):
        retry_at = self.retry_at  # read once: another request may clear it
        if retry_at is not None:
            if self.clock() < retry_at:
                raise RedisPaused("Redis failed a moment ago")
            # This call tries again. The others don't wait for it.
            self.retry_at = self.clock() + PAUSE_S
        try:
            result = call(*args, **kwargs)
        except self.failures:
            self.retry_at = self.clock() + PAUSE_S
            raise
        self.retry_at = None
        return result

    def get(self, key):
        return self._run(self.client.get, key)

    def set(self, key, value, ex=None):
        return self._run(self.client.set, key, value, ex=ex)

    def hgetall(self, key):
        return self._run(self.client.hgetall, key)

    def pipeline(self):
        pipe = self.client.pipeline()
        send = pipe.execute
        pipe.execute = lambda: self._run(send)
        return pipe
