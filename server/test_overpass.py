"""Tests for scripts/overpass.py: what happens when an Overpass server fails.

Two made-up servers stand in for the real ones, and a made-up osmnx for
OSMnx, which GitHub doesn't install for the tests."""

import importlib
import json
import sys
import types
from pathlib import Path

import pytest

SCRIPTS = str(Path(__file__).parent / "scripts")
GOOD = (200, {"elements": []})
REMARK = (200, {"elements": [], "remark": "runtime error: Query timed out"})
BUSY = (504, None)


class InsufficientResponseError(ValueError):
    """Has the name of OSMnx's error for "nothing matched"."""


class Answer:
    def __init__(self, url, status, body):
        self.url, self.status_code, self.body = url, status, body
        self.ok, self.reason = status < 400, "made up"
        self.is_redirect = status in (307, 308)

    def json(self):
        if self.body is None:
            raise ValueError("not JSON")
        return self.body


class City:
    """Downloads pieces as OSMnx does: skips the saved ones, and shows each
    answer to the hook in settings.requests_kwargs first."""

    def __init__(self, settings):
        self.settings = settings
        self.answers = {"a": [], "b": []}  # what each server says next; GOOD once it runs out
        self.asked = []
        self.waits = []
        self.now = 1000.0
        self.piece_s = 0  # how long a good answer takes

    def sleep(self, seconds):
        self.waits.append(seconds)
        self.now += seconds

    def fetch(self, pieces):
        for piece in range(pieces):
            file = Path(self.settings.cache_folder) / f"{piece}.json"
            if file.exists():
                continue
            server = self.settings.overpass_url.split("/")[2]
            self.asked.append((server, piece))
            answer = self.answers[server].pop(0) if self.answers[server] else GOOD
            if isinstance(answer, Exception):
                raise answer
            response = Answer(self.settings.overpass_url + "/interpreter", *answer)
            self.settings.requests_kwargs["hooks"]["response"](response, timeout=300)
            if not response.ok:
                pytest.fail("OSMnx got a busy answer, and would wait 55 s")
            file.write_text(json.dumps(response.json()))
            self.now += self.piece_s
        return "the city"


@pytest.fixture
def overpass(monkeypatch):
    fake = types.ModuleType("osmnx")
    fake.settings = types.SimpleNamespace()
    fake._http = types.SimpleNamespace(_check_cache=lambda key: None)
    monkeypatch.setitem(sys.modules, "osmnx", fake)
    monkeypatch.delitem(sys.modules, "overpass", raising=False)
    monkeypatch.syspath_prepend(SCRIPTS)
    monkeypatch.setenv("OVERPASS_URLS", "https://a/api,https://b/api")
    module = importlib.import_module("overpass")
    yield module
    # The next test, or file, gets its own with its own osmnx.
    sys.modules.pop("overpass", None)


@pytest.fixture
def city(overpass, monkeypatch, tmp_path):
    overpass.configure()
    overpass.ox.settings.cache_folder = str(tmp_path)
    city = City(overpass.ox.settings)
    monkeypatch.setattr(overpass, "time", types.SimpleNamespace(sleep=city.sleep, monotonic=lambda: city.now))
    return city


@pytest.mark.parametrize("status", [429, 502, 504])
def test_busy_server_hands_over_to_the_next_at_once(overpass, city, status, capsys):
    city.answers["a"] = [(status, None)]
    assert overpass.download("x", lambda: city.fetch(1)) == "the city"
    assert city.asked == [("a", 0), ("b", 0)]
    assert sum(city.waits) == 0
    assert "Try 2 of 20 now." in capsys.readouterr().out


# The first 0 in each list of waits is before the first try.


def test_wait_starts_once_both_failed_and_grows(overpass, city):
    city.answers = {"a": [BUSY] * 6, "b": [BUSY] * 6}
    overpass.download("x", lambda: city.fetch(1))
    assert city.waits == [0, 0, 30, 0, 60, 0, 120, 0, 240, 0, 300, 0, 300]


def test_one_server_alone_waits_from_the_first_failure(overpass, city, monkeypatch):
    monkeypatch.setenv("OVERPASS_URLS", "https://a/api")
    city.answers["a"] = [BUSY] * 3
    overpass.download("x", lambda: city.fetch(1))
    assert city.waits == [0, 30, 60, 120]


def test_wait_starts_again_after_a_new_piece(overpass, city):
    city.piece_s = 40
    city.answers = {"a": [BUSY, BUSY, GOOD, BUSY, GOOD], "b": [BUSY, BUSY, BUSY]}
    overpass.download("x", lambda: city.fetch(2))
    assert city.asked == [(s, 0) for s in "ababa"] + [("a", 1), ("b", 1), ("a", 1)]
    assert city.waits == [0, 0, 30, 0, 60, 0, 30]


def test_server_that_just_failed_is_left_alone(overpass, city):
    # A new piece doesn't shorten the 30 s, nor does the next download.
    city.piece_s = 10
    city.answers = {"a": [BUSY, BUSY], "b": [GOOD, BUSY]}
    overpass.download("x", lambda: city.fetch(2))
    assert city.asked == [("a", 0), ("b", 0), ("b", 1), ("a", 1), ("b", 1)]
    assert city.waits == [0, 0, 20, 10]
    overpass.download("y", lambda: city.fetch(3))
    assert city.waits[4:] == [10]


def test_gives_up_only_after_failures_in_a_row(overpass, city):
    # One more failure than RETRIES, with a piece saved halfway.
    city.answers = {"a": [BUSY] * 5 + [GOOD] + [BUSY] * 6, "b": [BUSY] * 10}
    assert overpass.download("x", lambda: city.fetch(2)) == "the city"
    assert len(city.waits) == 1 + overpass.RETRIES + 1

    city.answers = {"a": [BUSY] * 50, "b": [BUSY] * 50}
    city.asked.clear()
    with pytest.raises(overpass.BadAnswer, match="504"):
        overpass.download("x", lambda: city.fetch(3))
    assert len(city.asked) == overpass.RETRIES


def test_answer_with_a_remark_is_asked_for_again(overpass, city, capsys):
    city.answers["a"] = [GOOD, REMARK]
    overpass.download("x", lambda: city.fetch(2))
    assert city.asked == [("a", 0), ("a", 1), ("b", 1)]
    assert "Query timed out" in capsys.readouterr().out


def test_answer_that_is_not_json_is_asked_for_again(overpass, city):
    city.answers["a"] = [(200, None)]
    overpass.download("x", lambda: city.fetch(1))
    assert city.asked == [("a", 0), ("b", 0)]


def test_nothing_matched_is_not_retried(overpass, city):
    city.answers["a"] = [InsufficientResponseError()]
    with pytest.raises(InsufficientResponseError):
        overpass.download("x", lambda: city.fetch(1))
    assert len(city.asked) == 1


def test_other_sites_answers_are_left_to_osmnx(overpass):
    overpass.check_answer(Answer("https://nominatim.openstreetmap.org/search?q=Queens", 429, None))


def test_redirect_is_left_to_requests(overpass):
    overpass.check_answer(Answer("https://a/api/interpreter", 308, None))


def test_log_names_the_server_without_its_key(overpass, city, monkeypatch, capsys):
    monkeypatch.setenv("OVERPASS_URLS", "https://a/SECRET/api,https://b/api")
    city.answers["a"] = [ConnectionError("https://a/SECRET/api refused")]
    overpass.download("x", lambda: city.fetch(1))
    printed = capsys.readouterr().out
    assert "a failed (ConnectionError)" in printed
    assert "SECRET" not in printed
