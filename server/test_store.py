"""SupabaseStore against a fake Supabase (httpx.MockTransport): checks the
requests it sends, especially that every query is filtered by the user."""

import json

import httpx
import pytest

from store import Conflict, StoreError, SupabaseStore

URL = "https://test.supabase.co"
USER = "11111111-1111-1111-1111-111111111111"


def make_store(handler, key="sb_secret_abc"):
    seen = []

    def record(request):
        seen.append(request)
        return handler(request)

    store = SupabaseStore(URL, key, client=httpx.Client(transport=httpx.MockTransport(record)))
    return store, seen


def test_secret_key_goes_in_apikey_only():
    store, seen = make_store(lambda r: httpx.Response(200, json=[]))
    store.list_places(USER)
    assert seen[0].headers["apikey"] == "sb_secret_abc"
    assert "authorization" not in seen[0].headers
    legacy, seen = make_store(lambda r: httpx.Response(200, json=[]), key="a.b.c")
    legacy.list_places(USER)
    assert seen[0].headers["authorization"] == "Bearer a.b.c"


def test_every_query_is_filtered_by_user():
    store, seen = make_store(lambda r: httpx.Response(200, json=[]))
    store.list_places(USER)
    store.delete_place(USER, "22222222-2222-2222-2222-222222222222")
    store.get_profile(USER)
    for request in seen:
        assert request.url.params["user_id"] == f"eq.{USER}"


def test_profile_update_only_matches_the_loaded_version():
    def handler(request):
        if request.method == "PATCH":
            assert request.url.params["version"] == "eq.3"
            return httpx.Response(200, json=[])  # no row had version 3: someone saved first
        return httpx.Response(200, json=[{"weights": {}, "mode": "walk", "version": 4, "updated_at": "x"}])

    store, _ = make_store(handler)
    with pytest.raises(Conflict) as conflict:
        store.save_profile(USER, {"grocery": 3}, "walk", 3)
    assert conflict.value.current["version"] == 4


def test_first_profile_save_that_loses_a_race():
    def handler(request):
        if request.method == "POST":
            return httpx.Response(409, json={"code": "23505"})
        return httpx.Response(200, json=[{"weights": {}, "mode": "walk", "version": 1, "updated_at": "x"}])

    store, _ = make_store(handler)
    with pytest.raises(Conflict):
        store.save_profile(USER, {"grocery": 3}, "walk", 0)


def test_profile_save_sends_the_next_version():
    def handler(request):
        body = json.loads(request.content)
        return httpx.Response(200, json=[{**body, "updated_at": "x"}])

    store, _ = make_store(handler)
    assert store.save_profile(USER, {"grocery": 3}, "walk", 1)["version"] == 2


def test_counts_come_from_the_content_range_header():
    store, _ = make_store(lambda r: httpx.Response(200, json=[], headers={"content-range": "0-0/17"}))
    assert store.count_places(USER) == 17


def test_deleting_a_user_deletes_only_the_sign_in():
    # The tables cascade from auth.users, so one request removes everything at once.
    store, seen = make_store(lambda r: httpx.Response(200, json=[]))
    store.delete_user(USER)
    assert [(r.method, r.url.path) for r in seen] == [("DELETE", f"/auth/v1/admin/users/{USER}")]


def test_outages_become_store_errors():
    def down(request):
        raise httpx.ConnectError("down")

    store, _ = make_store(down)
    with pytest.raises(StoreError):
        store.list_places(USER)
    store, _ = make_store(lambda r: httpx.Response(500, text="oops"))
    with pytest.raises(StoreError):
        store.list_places(USER)


CALLS = {
    "list_places": lambda s: s.list_places(USER),
    "count_places": lambda s: s.count_places(USER),
    "add_place": lambda s: s.add_place(USER, "Home", 40.78, -73.97),
    "delete_place": lambda s: s.delete_place(USER, "22222222-2222-2222-2222-222222222222"),
    "get_profile": lambda s: s.get_profile(USER),
    "save_first_profile": lambda s: s.save_profile(USER, {}, "walk", 0),
    "save_profile": lambda s: s.save_profile(USER, {}, "walk", 1),
    "delete_user": lambda s: s.delete_user(USER),
}


@pytest.mark.parametrize("call", CALLS)
def test_a_page_in_place_of_data_is_an_outage(call):
    """F06 in chaos/FAULTS.md: a 200 was trusted, whatever came with it."""
    store, _ = make_store(lambda r: httpx.Response(200, text="<html>Down for maintenance</html>"))
    with pytest.raises(StoreError):
        CALLS[call](store)


@pytest.mark.parametrize("body", [{"message": "maintenance"}, ["x"], [{"other": 1}], None])
@pytest.mark.parametrize("call", ["list_places", "add_place", "delete_place", "get_profile", "save_first_profile", "save_profile"])
def test_json_of_another_shape_is_an_outage(call, body):
    store, _ = make_store(lambda r: httpx.Response(200, json=body))
    with pytest.raises(StoreError):
        CALLS[call](store)


@pytest.mark.parametrize("call", [c for c in CALLS if c != "save_first_profile"])
def test_a_conflict_nobody_expects_is_an_outage(call):
    """F07 in chaos/FAULTS.md: deleting an account said it was done, with nothing deleted."""
    store, _ = make_store(lambda r: httpx.Response(409, json=[]))
    with pytest.raises(StoreError):
        CALLS[call](store)


def test_deleting_an_account_that_is_gone_is_done():
    """F14 in chaos/FAULTS.md: the first answer was lost, and every later try failed."""
    store, _ = make_store(lambda r: httpx.Response(404, json={"code": 404, "error_code": "user_not_found", "msg": "User not found"}))
    store.delete_user(USER)


@pytest.mark.parametrize("body", [{"message": "no Route matched"}, ["x"], None])
def test_another_404_doesnt_mean_the_account_is_gone(body):
    store, _ = make_store(lambda r: httpx.Response(404, json=body))
    with pytest.raises(StoreError):
        store.delete_user(USER)


def test_saving_a_place_again_with_its_id_gives_back_the_saved_one():
    """F13 in chaos/FAULTS.md: the first answer was lost, and the second try made a copy."""
    row = {"id": "33333333-3333-3333-3333-333333333333", "name": "Home", "lat": 40.78, "lng": -73.97, "created_at": "x"}

    def handler(request):
        if request.method == "POST":
            assert json.loads(request.content)["id"] == row["id"]
            return httpx.Response(409, json={"code": "23505"})
        assert request.url.params["id"] == f"eq.{row['id']}" and request.url.params["user_id"] == f"eq.{USER}"
        return httpx.Response(200, json=found)

    store, _ = make_store(handler)
    found = [row]
    assert store.add_place(USER, "Home", 40.78, -73.97, row["id"]) == row
    found = []  # someone else's place has that id
    with pytest.raises(StoreError):
        store.add_place(USER, "Home", 40.78, -73.97, row["id"])
