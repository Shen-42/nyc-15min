"""Shared Overpass setup for the download scripts: server choice, retries,
and the five boroughs to download.

Public Overpass servers are often busy and answer 502 "at capacity", asking
callers to retry with exponential backoff. download() does that: it retries
a request up to RETRIES times, waiting 30 s, then 1, 2, 4, and 5 minutes,
and rotates through the servers.

The whole city is too big for one request (card 15), so OSMnx splits each
area into pieces of at most MAX_PIECE_M2 (bigger for places and for small
answers, see below) and requests them one by one. A retry only requests the
pieces not yet saved in ./cache.

Which servers, in order:
- OVERPASS_URLS: a comma-separated list, if set. The refresh job sets it from
  a GitHub secret, e.g. a NextGIS server with a free key (no request limits):
      https://overpass.nextgis.com/YOUR_KEY/api,https://overpass-api.de/api
- OVERPASS_URL: one server, if set (handy when the defaults are blocked):
      OVERPASS_URL=https://overpass.kumi.systems/api python scripts/build_water.py
- Otherwise SERVERS below. The OpenStreetMap wiki lists public instances:
  https://wiki.openstreetmap.org/wiki/Overpass_API
"""

import os
import time

import osmnx as ox

# overpass-api.de is the main public server (often at capacity). VK Maps runs
# a free global mirror with no stated limits. Private.coffee, used before,
# stopped answering in 2026.
SERVERS = ["https://overpass-api.de/api", "https://maps.mail.ru/osm/tools/overpass/api"]
# Each try re-requests only the pieces not yet cached, so tries are cheap.
# With the whole city, a few pieces fail on most runs.
RETRIES = 20
# OSMnx's default is 2,500 km², which puts a whole borough in one request.
# Requests that big time out on busy servers; 50 km² ones finish.
MAX_PIECE_M2 = 50_000_000
# For places and lakes: 15 pieces for the whole city, not 40. Their answers
# are smaller than the streets' but take the server longer (16 s against 11,
# the medians from maps.mail.ru on Jan 1), so not LIGHT_PIECE_M2.
PLACES_PIECE_M2 = 150_000_000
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
    share_cache_across_servers(servers())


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


def download(label, fetch, piece_m2=None):
    """Run fetch() (an OSMnx download), retrying with growing waits if the server fails.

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
    for attempt in range(RETRIES):
        ox.settings.overpass_url = choices[attempt % len(choices)]
        try:
            return fetch()
        except Exception as err:
            # "Nothing matched" is an answer, not a server failure.
            if type(err).__name__ == "InsufficientResponseError":
                raise
            if attempt == RETRIES - 1:
                raise
            wait = min(FIRST_WAIT_S * 2**attempt, MAX_WAIT_S)
            host = ox.settings.overpass_url.split("/")[2]  # host only: the path may hold a key
            print(f"{label}: {host} failed ({type(err).__name__}). "
                  f"Try {attempt + 2} of {RETRIES} in {wait} s.")
            time.sleep(wait)
