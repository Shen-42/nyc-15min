"""Tests for accounts, roles, and their edge cases (card 13).

Tokens are signed with a key made here, standing in for Supabase's, and data
is kept in memory, so these run without a Supabase project.
"""

import http.client
import inspect
import io
import json
import time
import uuid

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

import accounts
import auth as auth_module
import main
from auth import AuthUnavailable, SupabaseAuth
from scoring import CATEGORY_SETTINGS
from slots import Slots
from store import MAX_PLACES, MemoryStore

URL = "https://test.supabase.co"
KEY = ec.generate_private_key(ec.SECP256R1())
STRANGER_KEY = ec.generate_private_key(ec.SECP256R1())
ALICE, BOB, ADMIN = (str(uuid.uuid4()) for _ in range(3))
WEIGHTS = {c: s["weight"] for c, s in CATEGORY_SETTINGS.items()}
HOME = {"name": "Home", "lat": 40.7831, "lng": -73.9712}


def token(user, key=KEY, expires_in=3600, issuer=f"{URL}/auth/v1", kid=None, made_in=0):
    claims = {
        "sub": user,
        "email": f"{user[:6]}@example.com",
        "aud": "authenticated",
        "role": "authenticated",
        "iss": issuer,
        "iat": int(time.time()) + made_in,
        "exp": int(time.time()) + expires_in,
    }
    return jwt.encode(claims, key, algorithm="ES256", headers={"kid": kid} if kid else None)


# A bare TestClient looks like a bot (traffic.py).
BROWSER = {"User-Agent": "Mozilla/5.0 (Macintosh) Chrome/140.0", "Accept-Language": "en-US,en;q=0.9"}


def signed_in(user, **kwargs):
    return {"Authorization": f"Bearer {token(user, **kwargs)}"}


@pytest.fixture
def client(monkeypatch):
    store = MemoryStore()
    monkeypatch.setattr(accounts, "auth", SupabaseAuth(URL, "unused", key_for=lambda t: KEY.public_key()))
    monkeypatch.setattr(accounts, "store", store)
    monkeypatch.setattr(accounts, "admin_ids", {ADMIN})
    monkeypatch.setattr(accounts, "rate_check", None)
    monkeypatch.setitem(accounts.github, "token", None)
    c = TestClient(main.app, headers=BROWSER)  # without "with": skips loading the map data
    c.store = store
    return c


# ---- Signing in ----


def test_no_token_is_refused(client):
    res = client.get("/api/saved-places")
    assert res.status_code == 401 and res.json()["detail"] == "Sign in to continue."


def test_token_signed_by_someone_else_is_refused(client):
    assert client.get("/api/me", headers=signed_in(ALICE, key=STRANGER_KEY)).status_code == 401


def test_token_for_another_project_is_refused(client):
    headers = signed_in(ALICE, issuer="https://other.supabase.co/auth/v1")
    assert client.get("/api/me", headers=headers).status_code == 401


def test_a_new_sign_in_works_when_supabases_clock_is_a_few_seconds_ahead(client):
    assert client.get("/api/me", headers={"Authorization": f"Bearer {token(ALICE, made_in=5)}"}).status_code == 200
    # But not a token from far in the future.
    assert client.get("/api/me", headers={"Authorization": f"Bearer {token(ALICE, made_in=600)}"}).status_code == 401


def test_session_that_expired_mid_visit_says_so(client):
    res = client.post("/api/saved-places", json=HOME, headers=signed_in(ALICE, expires_in=-60))
    assert res.status_code == 401 and "expired" in res.json()["detail"]
    assert client.store.places == {}


def test_garbage_token_is_refused(client):
    assert client.get("/api/me", headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401


def test_accounts_off_without_supabase(client, monkeypatch):
    monkeypatch.setattr(accounts, "auth", None)
    assert client.get("/api/me", headers=signed_in(ALICE)).status_code == 503


# ---- Saved places ----


def test_save_list_and_remove_a_place(client):
    added = client.post("/api/saved-places", json=HOME, headers=signed_in(ALICE))
    assert added.status_code == 201 and added.json()["name"] == "Home"
    listed = client.get("/api/saved-places", headers=signed_in(ALICE)).json()["places"]
    assert [p["name"] for p in listed] == ["Home"]
    removed = client.delete(f"/api/saved-places/{added.json()['id']}", headers=signed_in(ALICE))
    assert removed.status_code == 204
    assert client.get("/api/saved-places", headers=signed_in(ALICE)).json()["places"] == []


def test_places_anywhere_in_the_five_boroughs_can_be_saved(client):
    """Card 15: the box was still Manhattan's, so these were refused."""
    for name, lat, lng in [("Tottenville", 40.5089, -74.2366), ("Glen Oaks", 40.7465, -73.7120)]:
        res = client.post("/api/saved-places", json={"name": name, "lat": lat, "lng": lng}, headers=signed_in(ALICE))
        assert res.status_code == 201, res.json()


def test_users_only_see_and_remove_their_own_places(client):
    place = client.post("/api/saved-places", json=HOME, headers=signed_in(ALICE)).json()
    assert client.get("/api/saved-places", headers=signed_in(BOB)).json()["places"] == []
    assert client.delete(f"/api/saved-places/{place['id']}", headers=signed_in(BOB)).status_code == 404
    assert place["id"] in client.store.places  # still there


@pytest.mark.parametrize(
    "body",
    [
        {**HOME, "name": "   "},  # blank
        {**HOME, "name": "x" * 61},  # too long
        {**HOME, "name": "Home \ud83d"},  # half an emoji
        {**HOME, "lat": 41.5},  # far outside NYC
    ],
)
def test_bad_places_are_refused_with_a_message(client, body):
    # json.dumps, since the client's own encoder refuses half an emoji
    headers = {**signed_in(ALICE), "Content-Type": "application/json"}
    res = client.post("/api/saved-places", content=json.dumps(body), headers=headers)
    assert res.status_code == 422 and isinstance(res.json()["detail"], str)


def test_half_an_emoji_as_the_mode_is_refused_with_a_message(client):
    body = json.dumps({"weights": dict.fromkeys(CATEGORY_SETTINGS, 1), "mode": "\ud83d"})
    headers = {**signed_in(ALICE), "Content-Type": "application/json"}
    res = client.put("/api/profile", content=body, headers=headers)
    assert res.status_code == 422 and isinstance(res.json()["detail"], str)


def test_place_limit(client):
    for i in range(MAX_PLACES):
        client.store.add_place(ALICE, f"Spot {i}", 40.78, -73.97)
    res = client.post("/api/saved-places", json=HOME, headers=signed_in(ALICE))
    assert res.status_code == 422 and str(MAX_PLACES) in res.json()["detail"]


def test_saving_a_place_twice_with_the_same_id_keeps_one(client):
    """F13 in chaos/FAULTS.md. Also when it was the last one that fit."""
    for i in range(MAX_PLACES - 1):
        client.store.add_place(ALICE, f"Spot {i}", 40.78, -73.97)
    body = {**HOME, "id": str(uuid.uuid4())}
    first, second = (client.post("/api/saved-places", json=body, headers=signed_in(ALICE)) for _ in range(2))
    assert first.status_code == second.status_code == 201 and first.json() == second.json()
    assert first.json()["id"] == body["id"]
    assert len(client.store.list_places(ALICE)) == MAX_PLACES
    assert client.post("/api/saved-places", json={**HOME, "id": "nope"}, headers=signed_in(ALICE)).status_code == 422


def test_removing_a_made_up_id_is_a_404(client):
    assert client.delete("/api/saved-places/not-an-id", headers=signed_in(ALICE)).status_code == 404


# ---- Needs profile ----


def test_profile_round_trip(client):
    assert client.get("/api/profile", headers=signed_in(ALICE)).json()["profile"] is None
    saved = client.put("/api/profile", json={"weights": WEIGHTS, "mode": "wheelchair", "version": 0}, headers=signed_in(ALICE))
    assert saved.status_code == 200 and saved.json()["profile"]["version"] == 1
    loaded = client.get("/api/profile", headers=signed_in(ALICE)).json()["profile"]
    assert loaded["mode"] == "wheelchair" and loaded["weights"] == WEIGHTS


def test_two_tabs_editing_the_same_profile(client):
    # Both tabs loaded version 1. Tab A saves first; tab B's save is refused
    # with the latest profile, instead of silently overwriting A's change.
    client.put("/api/profile", json={"weights": WEIGHTS, "version": 0}, headers=signed_in(ALICE))
    tab_a = client.put("/api/profile", json={"weights": {**WEIGHTS, "park": 3}, "version": 1}, headers=signed_in(ALICE))
    assert tab_a.status_code == 200 and tab_a.json()["profile"]["version"] == 2
    tab_b = client.put("/api/profile", json={"weights": {**WEIGHTS, "school": 0}, "version": 1}, headers=signed_in(ALICE))
    assert tab_b.status_code == 409
    assert tab_b.json()["profile"]["weights"]["park"] == 3


def test_bad_profiles_are_refused(client):
    for weights in ({**WEIGHTS, "bakery": 1}, {**WEIGHTS, "park": 7}, {c: 0 for c in WEIGHTS}):
        res = client.put("/api/profile", json={"weights": weights, "version": 0}, headers=signed_in(ALICE))
        assert res.status_code == 422 and isinstance(res.json()["detail"], str)


# ---- Deleting an account ----


def test_deleting_an_account_removes_all_its_data(client):
    client.post("/api/saved-places", json=HOME, headers=signed_in(ALICE))
    client.put("/api/profile", json={"weights": WEIGHTS, "version": 0}, headers=signed_in(ALICE))
    bob_place = client.post("/api/saved-places", json=HOME, headers=signed_in(BOB)).json()
    assert client.delete("/api/account", headers=signed_in(ALICE)).status_code == 204
    assert client.store.deleted_users == [ALICE]
    assert client.store.get_profile(ALICE) is None
    assert client.store.list_places(ALICE) == []
    assert bob_place["id"] in client.store.places  # other people's data stays


# ---- Roles ----


def test_me_reports_the_role(client):
    assert client.get("/api/me", headers=signed_in(ALICE)).json()["role"] == "user"
    assert client.get("/api/me", headers=signed_in(ADMIN)).json()["role"] == "admin"


@pytest.mark.parametrize("method, path", [("GET", "/api/admin/usage"), ("POST", "/api/admin/refresh")])
def test_admin_routes_are_refused_to_users(client, method, path):
    assert client.request(method, path, headers=signed_in(ALICE)).status_code == 403
    assert client.request(method, path).status_code == 401


def test_admin_sees_usage(client):
    res = client.get("/api/admin/usage", headers=signed_in(ADMIN))
    assert res.status_code == 200 and set(res.json()["totals"]) == {"profiles", "saved_places"}


def test_admin_refresh_needs_a_token_on_the_server(client):
    assert client.post("/api/admin/refresh", headers=signed_in(ADMIN)).status_code == 503


def test_admin_refresh_starts_the_workflow(client, monkeypatch):
    calls = []

    def fake_post(url, **kwargs):
        calls.append(url)
        return httpx.Response(204)

    monkeypatch.setitem(accounts.github, "token", "test-token")
    monkeypatch.setattr(accounts.httpx, "post", fake_post)
    res = client.post("/api/admin/refresh", headers=signed_in(ADMIN))
    assert res.status_code == 200 and res.json()["started"]
    assert calls == ["https://api.github.com/repos/Shen-42/nyc-15min/actions/workflows/refresh-data.yml/dispatches"]


def test_made_up_tokens_are_rate_limited_by_address(client, monkeypatch):
    """Security audit: only signed-in users were counted, so made-up tokens
    could be sent without limit."""
    monkeypatch.setattr(accounts, "rate_check", main.check_rate_limit)
    monkeypatch.setattr(accounts, "ip_of", main.client_ip)
    main.rate_limiter.counter.clear()
    garbage = {"Authorization": "Bearer not-a-jwt"}
    for _ in range(main.SEARCHES_PER_MINUTE):
        assert client.get("/api/me", headers=garbage).status_code == 401
    assert client.get("/api/me", headers=garbage).status_code == 429
    main.rate_limiter.counter.clear()


# ---- Supabase in trouble (chaos/FAULTS.md) ----


def busy(client, monkeypatch, name):
    """Every slot for one kind of call to Supabase is taken by a call that hangs."""
    slots = Slots(most=1, wait_s=0.01)
    monkeypatch.setattr(accounts, name, slots)
    return slots.slot()


def test_health_never_waits_for_a_free_thread():
    """F01: requests stuck on Supabase took every thread, and Render restarts
    an API whose health check doesn't answer."""
    assert inspect.iscoroutinefunction(main.health)


@pytest.mark.parametrize("name, path", [("auth_slots", "/api/me"), ("store_slots", "/api/saved-places")])
def test_only_so_many_requests_wait_on_supabase(client, monkeypatch, name, path):
    """F01: the rest are told to try again at once."""
    with busy(client, monkeypatch, name):
        res = client.get(path, headers=signed_in(ALICE))
        assert res.status_code == 503 and "Try again in a minute" in res.json()["detail"]
    assert client.get(path, headers=signed_in(ALICE)).status_code == 200  # the slot is free again


def test_requests_dont_queue_for_keys_that_cant_be_downloaded(monkeypatch):
    """F01: each one waited for the one before it, 30 seconds at a time."""
    tries = []

    def hang(*args, timeout, **kwargs):
        tries.append(timeout)
        raise TimeoutError("timed out")

    monkeypatch.setattr("urllib.request.OpenerDirector.open", hang)
    auth = SupabaseAuth(URL, "unused")
    for _ in range(5):
        with pytest.raises(AuthUnavailable):
            auth.verify(token(ALICE))
    assert tries == [10]


def published(monkeypatch, *answers):
    """SupabaseAuth with these answers from the address of its public keys, in turn."""
    left = list(answers)

    def open_url(*args, **kwargs):
        answer = left.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return io.BytesIO(answer)

    monkeypatch.setattr("urllib.request.OpenerDirector.open", open_url)
    return SupabaseAuth(URL, "unused")


KEY_SET = json.dumps({"keys": [{**json.loads(jwt.algorithms.ECAlgorithm.to_jwk(KEY.public_key())), "kid": "k1", "use": "sig"}]}).encode()


@pytest.mark.parametrize(
    "answer", [TimeoutError("timed out"), ConnectionResetError("reset"), http.client.IncompleteRead(b""), b"<html>", b"[]", b"{}", b'{"keys": []}']
)
def test_no_public_keys_is_an_outage_not_a_bad_token(client, monkeypatch, answer):
    """F04: the 401 signed people out, though nothing was wrong with their token."""
    auth = published(monkeypatch, answer, KEY_SET)
    monkeypatch.setattr(accounts, "auth", auth)
    good = {"Authorization": f"Bearer {token(ALICE, kid='k1')}"}
    res = client.get("/api/me", headers=good)
    assert res.status_code == 503 and "Couldn't check your sign-in" in res.json()["detail"]
    assert client.get("/api/me", headers={"Authorization": "Bearer made-up"}).status_code == 401
    auth.keys.retry_at = 0  # a few seconds later
    assert client.get("/api/me", headers=good).status_code == 200


def test_with_keys_a_token_signed_by_someone_else_is_still_refused(client, monkeypatch):
    monkeypatch.setattr(accounts, "auth", published(monkeypatch, KEY_SET))
    for made_up in (token(ALICE, key=STRANGER_KEY, kid="k1"), token(ALICE, kid="another")):
        assert client.get("/api/me", headers={"Authorization": f"Bearer {made_up}"}).status_code == 401


def old_style(monkeypatch, handler):
    """Accounts on a project that still signs with HS256, where Supabase is asked about each token."""
    monkeypatch.setattr(auth_module.httpx, "get", handler)
    return {"Authorization": "Bearer " + jwt.encode({"sub": ALICE}, "a-shared-secret-of-enough-length!", algorithm="HS256")}


@pytest.mark.parametrize(
    "answer",
    [httpx.Response(500), httpx.Response(429), httpx.Response(200, text="<html>"), httpx.Response(200, json=[]), httpx.Response(200, json={"message": "x"}), httpx.ConnectError("down")],
)
def test_supabase_unable_to_check_an_old_token_is_an_outage(client, monkeypatch, answer):
    """F05: it said the session had expired, or was a 500."""

    def get(*args, **kwargs):
        if isinstance(answer, Exception):
            raise answer
        return answer

    res = client.get("/api/me", headers=old_style(monkeypatch, get))
    assert res.status_code == 503 and "Couldn't check your sign-in" in res.json()["detail"]


@pytest.mark.parametrize("status", [401, 403])
def test_an_old_token_supabase_refuses_is_still_refused(client, monkeypatch, status):
    res = client.get("/api/me", headers=old_style(monkeypatch, lambda *a, **k: httpx.Response(status, json={})))
    assert res.status_code == 401 and "expired" in res.json()["detail"]


def test_an_old_token_supabase_accepts_works(client, monkeypatch):
    res = client.get("/api/me", headers=old_style(monkeypatch, lambda *a, **k: httpx.Response(200, json={"id": ALICE, "email": "a@example.com"})))
    assert res.status_code == 200 and res.json()["id"] == ALICE


def test_no_cache_may_keep_an_accounts_answers(client):
    for path in ("/api/me", "/api/saved-places", "/api/profile"):
        assert client.get(path, headers=signed_in(ALICE)).headers["Cache-Control"] == "no-store"
    refused = client.get("/api/me", headers=signed_in(ALICE, expires_in=-60))
    assert refused.status_code == 401 and refused.headers["Cache-Control"] == "no-store"
    assert "Cache-Control" not in client.get("/api/health").headers
