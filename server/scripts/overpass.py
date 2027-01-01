"""Shared Overpass setup for the download scripts: server choice, retries,
and the five boroughs to download.

Public Overpass servers are often busy and answer 429, 502 or 504, asking
callers to retry with exponential backoff. download() does that: after a
failure it asks the next server, at once unless that one failed a moment ago
too. Each server is left alone for 30 s after it failed, then for 1, 2, 4,
and 5 minutes as all of them keep failing, and for 30 s again once a new
piece was saved. It gives up after RETRIES failures in a row without one.

A server that runs out of time or memory answers 200 with a "remark" and
only part of the data. That counts as a failure too (check_answer()).

The whole city is too big for one request (card 15), so OSMnx splits each
area into pieces of at most MAX_PIECE_M2 and requests them one by one. A
retry only requests the pieces not yet saved in ./cache.

Which servers, in order:
- OVERPASS_URLS: a comma-separated list, if set. The refresh job sets it from
  a GitHub secret, e.g. a NextGIS server with a free key (no request limits):
      https://overpass.nextgis.com/YOUR_KEY/api,https://overpass-api.de/api
- OVERPASS_URL: one server, if set (handy when the defaults are blocked):
      OVERPASS_URL=https://overpass.kumi.systems/api python scripts/build_water.py
- Otherwise SERVERS below. The OpenStreetMap wiki lists public instances:
  https://wiki.openstreetmap.org/wiki/Overpass_API
"""

import math
import os
import time
from itertools import count
from pathlib import Path

import osmnx as ox

# overpass-api.de is the main public server (often at capacity). VK Maps runs
# a free global mirror with no stated limits. Private.coffee, used before,
# stopped answering in 2026.
SERVERS = ["https://overpass-api.de/api", "https://maps.mail.ru/osm/tools/overpass/api"]
# Each try re-requests only the pieces not yet cached, so tries are cheap.
# Only failures in a row without a new piece count: on Jan 1, one download
# of 40 pieces got 19 busy answers and a refused connection.
RETRIES = 20
# OSMnx's default is 2,500 km², which puts a whole borough in one request.
# Requests that big time out on busy servers; 50 km² ones finish.
MAX_PIECE_M2 = 50_000_000
# For downloads with small answers: 8 or 9 pieces for the whole city.
LIGHT_PIECE_M2 = 500_000_000

# The boroughs as OpenStreetMap knows them, water included, so the bridges
# between them are inside the area and come with the walking graph.
BOROUGHS = {
    "Manhattan": "Manhattan, New York, USA",
    "Brooklyn": "Brooklyn, New York, USA",
    "Queens": "Queens, New York, USA",
    "Bronx": "The Bronx, New York, USA",
    "Staten Island": "Staten Island, New York, USA",
}
FIRST_WAIT_S = 30
MAX_WAIT_S = 300
failed_at = {}  # when each server last failed, kept from one download to the next


def configure():
    ox.settings.log_console = True
    # Saves each raw response in ./cache, so a rerun skips finished downloads.
    ox.settings.use_cache = True
    # Skip OSMnx's "how busy are you?" check before each request: busy servers
    # sometimes never answer it. download() handles busy servers instead.
    ox.settings.overpass_rate_limit = False
    # Give each request up to 5 minutes.
    ox.settings.requests_timeout = 300
    ox.settings.max_query_area_size = MAX_PIECE_M2
    # Look at each answer before OSMnx does.
    ox.settings.requests_kwargs = {"hooks": {"response": check_answer}}
    share_cache_across_servers(servers())


class BadAnswer(Exception):
    """An Overpass server answered, but without the data."""


def check_answer(response, *args, **kwargs):
    """Raise if an Overpass answer isn't the whole data, so download() retries it.

    Left alone, OSMnx waits 55 s after a busy answer (429, 502, 504) and asks
    the same server again, with no limit. An answer with a "remark" it logs
    and uses, and the piece is missing from the map."""
    if not response.url.endswith("/interpreter"):
        return  # not Overpass: OSMnx looks up the boroughs with these settings too
    if response.is_redirect:
        return  # requests follows it, and the real answer comes here next
    if not response.ok:
        raise BadAnswer(f"{response.status_code} {response.reason}")
    answer = response.json()
    if "remark" in answer:
        raise BadAnswer(f"remark: {answer['remark']}")


def share_cache_across_servers(server_list):
    """OSMnx names each cached response after the full request address,
    server included, so a piece saved from one server is downloaded again
    when the next try goes to another. Look for it under every server's name."""
    from osmnx import _http

    check = getattr(_http._check_cache, "original", _http._check_cache)

    def check_every_server(key):
        current = ox.settings.overpass_url.rstrip("/")
        if key.startswith(current + "/"):
            for server in server_list:
                found = check(server.rstrip("/") + key[len(current):])
                if found is not None:
                    return found
        return check(key)

    check_every_server.original = check
    _http._check_cache = check_every_server


def borough_area(name):
    """A borough's outline from OpenStreetMap (water included), as a shapely shape."""
    return ox.geocode_to_gdf(BOROUGHS[name]).geometry.iloc[0]


def servers():
    listed = [u.strip() for u in os.environ.get("OVERPASS_URLS", "").split(",") if u.strip()]
    if listed:
        return listed
    chosen = os.environ.get("OVERPASS_URL")
    return [chosen] if chosen else SERVERS


def saved_pieces():
    return len(list(Path(ox.settings.cache_folder).glob("*.json")))


def wait_for(server, rest_s):
    """Seconds until rest_s have passed since this server last failed."""
    return math.ceil(max(0, failed_at.get(server, -math.inf) + rest_s - time.monotonic()))


def download(label, fetch, piece_m2=None):
    """Run fetch() (an OSMnx download), moving to the next server when one fails.

    piece_m2: split the area into pieces of at most this size instead of
    MAX_PIECE_M2. Small answers (the coastline, river names) can come in a
    few big pieces: on Nov 9 the coastline took over an hour in 50 km²
    pieces, most of it waiting out "busy" answers between pieces."""
    if piece_m2:
        before = ox.settings.max_query_area_size
        ox.settings.max_query_area_size = piece_m2
        try:
            return download(label, fetch)
        finally:
            ox.settings.max_query_area_size = before
    choices = servers()
    saved = saved_pieces()
    failures = 0  # in a row, without a new piece
    time.sleep(wait_for(choices[0], FIRST_WAIT_S))
    for turn in count():
        server = ox.settings.overpass_url = choices[turn % len(choices)]
        try:
            return fetch()
        except Exception as err:
            # "Nothing matched" is an answer, not a server failure.
            if type(err).__name__ == "InsufficientResponseError":
                raise
            before, saved = saved, saved_pieces()
            failures = 1 if saved > before else failures + 1
            if failures == RETRIES:
                raise
            failed_at[server] = time.monotonic()
            rounds = failures // len(choices)  # times every server has failed
            rest_s = min(FIRST_WAIT_S * 2**max(rounds - 1, 0), MAX_WAIT_S)
            wait = wait_for(choices[(turn + 1) % len(choices)], rest_s)
            host = server.split("/")[2]  # host only: the path may hold a key
            # Other errors' text can hold the whole address.
            reason = err if isinstance(err, BadAnswer) else type(err).__name__
            print(f"{label}: {host} failed ({reason}). "
                  f"Try {failures + 1} of {RETRIES} {f'in {wait} s' if wait else 'now'}.")
            time.sleep(wait)
