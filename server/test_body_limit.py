"""Tests for the limit on what a request may send (body_limit.py)."""

import asyncio

from fastapi.testclient import TestClient

import main

BROWSER = {"User-Agent": "Mozilla/5.0 (Macintosh) Chrome/140.0", "Accept-Language": "en-US,en;q=0.9"}


def test_a_large_body_is_refused_before_the_sign_in_check():
    res = TestClient(main.app, headers=BROWSER).post("/api/saved-places", content=b"[" + b"[]," * 100_000 + b"[]]")
    assert res.status_code == 413
    assert res.json()["detail"] == "That request is too large."
    assert res.headers["X-Content-Type-Options"] == "nosniff"


def test_an_endless_body_without_a_length_is_cut_off():
    reads, sent = [], []

    async def receive():
        reads.append(1)
        assert len(reads) < 100, "kept reading"
        return {"type": "http.request", "body": b" " * 8_000, "more_body": True}

    async def send(message):
        sent.append(message)

    scope = {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http",
        "path": "/api/saved-places", "raw_path": b"/api/saved-places", "query_string": b"", "root_path": "",
        "headers": [(b"content-type", b"application/json")], "client": ("127.0.0.1", 5000), "server": ("127.0.0.1", 8000),
    }
    asyncio.run(main.app(scope, receive, send))
    assert sent[0]["status"] == 413


def test_a_normal_body_gets_through():
    # 503: accounts are off in this test, which the route says itself.
    res = TestClient(main.app, headers=BROWSER).post("/api/saved-places", json={"name": "Home", "lat": 40.78, "lng": -73.97})
    assert res.status_code == 503
