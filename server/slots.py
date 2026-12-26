"""A limit on how many requests may wait on one outside service at once.

Each request here holds one of the server's 40 threads until it's done. When
Supabase hangs, everyone who is signed in would take one and wait, until none
were left for searches, which don't need Supabase. With a limit, most threads
stay free, and the requests over it are told to try again.
"""

import threading
from contextlib import contextmanager

# Far more than a working Supabase needs: it answers in about 0.1 s.
MOST = 10
# How long to wait for a slot, for a moment when many people arrive at once.
WAIT_S = 0.5


class Busy(Exception):
    """Every slot is taken."""


class Slots:
    def __init__(self, most=MOST, wait_s=WAIT_S):
        self.free = threading.BoundedSemaphore(most)
        self.wait_s = wait_s

    @contextmanager
    def slot(self):
        if not self.free.acquire(timeout=self.wait_s):
            raise Busy("Too many requests are waiting already")
        try:
            yield
        finally:
            self.free.release()
