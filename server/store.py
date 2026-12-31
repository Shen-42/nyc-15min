"""Where saved places and needs profiles live (card 13).

SupabaseStore keeps them in two Supabase Postgres tables (see
supabase/schema.sql), reached through Supabase's REST API with the secret
key. Row-level security is on with no policies, so only this server can read
or write them; the browser's public key can't. Ownership is enforced here:
every query is filtered by the signed-in user's id.

MemoryStore keeps the same data in dicts, for tests. Without a Supabase
project, the account routes answer 503 (accounts.py).
"""

import uuid
from datetime import datetime, timezone

import httpx

MAX_PLACES = 50


class StoreError(Exception):
    """Supabase couldn't be reached or refused the request."""


class Conflict(Exception):
    """The profile changed since the client loaded it (another tab or device)."""

    def __init__(self, current):
        self.current = current


def now():
    return datetime.now(timezone.utc).isoformat()


class MemoryStore:
    def __init__(self):
        self.places = {}  # place id -> row
        self.profiles = {}  # user id -> row
        self.deleted_users = []

    def list_places(self, user_id):
        rows = [p for p in self.places.values() if p["user_id"] == user_id]
        return [public(p) for p in sorted(rows, key=lambda p: p["created_at"])]

    def count_places(self, user_id):
        return sum(1 for p in self.places.values() if p["user_id"] == user_id)

    def get_place(self, user_id, place_id):
        row = self.places.get(place_id)
        return public(row) if row and row["user_id"] == user_id else None

    def add_place(self, user_id, name, lat, lng, place_id=None):
        if place_id in self.places:
            return self.get_place(user_id, place_id)
        row = {"id": place_id or str(uuid.uuid4()), "user_id": user_id, "name": name, "lat": lat, "lng": lng, "created_at": now()}
        self.places[row["id"]] = row
        return public(row)

    def delete_place(self, user_id, place_id):
        row = self.places.get(place_id)
        if not row or row["user_id"] != user_id:
            return False
        del self.places[place_id]
        return True

    def get_profile(self, user_id):
        row = self.profiles.get(user_id)
        return dict(row) if row else None

    def save_profile(self, user_id, weights, mode, version):
        current = self.profiles.get(user_id)
        if (current["version"] if current else 0) != version:
            raise Conflict(dict(current) if current else None)
        row = {"weights": weights, "mode": mode, "version": version + 1, "updated_at": now()}
        self.profiles[user_id] = row
        return dict(row)

    def delete_user(self, user_id):
        self.places = {k: v for k, v in self.places.items() if v["user_id"] != user_id}
        self.profiles.pop(user_id, None)
        self.deleted_users.append(user_id)

    def stats(self):
        return {"profiles": len(self.profiles), "saved_places": len(self.places)}


PLACE_COLUMNS = ("id", "name", "lat", "lng", "created_at")
PROFILE_COLUMNS = ("weights", "mode", "version", "updated_at")


def public(row):
    """A saved place as the API returns it (no user id)."""
    return {k: row[k] for k in PLACE_COLUMNS}


def read_rows(res, columns):
    """The rows in Supabase's answer, with these columns. StoreError if it's
    anything else: a page from a proxy can come with a 200 too."""
    try:
        rows = res.json()
        if not isinstance(rows, list):
            raise ValueError("not a list of rows")
        return [{k: row[k] for k in columns} for row in rows]
    except (ValueError, TypeError, KeyError) as err:
        raise StoreError(f"Unreadable answer from Supabase: {err!r}: {res.text[:200]}") from None


class SupabaseStore:
    def __init__(self, url, secret_key, client=None):
        self.url = url.rstrip("/")
        self.headers = {"apikey": secret_key}
        # Legacy service_role keys are JWTs and go in Authorization too.
        # The newer sb_secret_ keys must not.
        if secret_key.count(".") == 2:
            self.headers["Authorization"] = f"Bearer {secret_key}"
        self.client = client or httpx.Client(timeout=10)

    def _request(self, method, path, conflict_ok=False, missing_ok=False, **kwargs):
        """Supabase's answer. StoreError if it failed. With conflict_ok a 409
        is returned too, and with missing_ok a 404, for the caller to handle."""
        expected = {409: conflict_ok, 404: missing_ok}
        headers = {**self.headers, **kwargs.pop("headers", {})}
        try:
            res = self.client.request(method, f"{self.url}{path}", headers=headers, **kwargs)
        except httpx.HTTPError as err:
            raise StoreError(f"Supabase unreachable: {err}") from None
        if res.status_code >= 400 and not expected.get(res.status_code):
            raise StoreError(f"Supabase {method} {path}: {res.status_code} {res.text[:200]}")
        return res

    def _saved(self, res, columns):
        """The one row a save gives back."""
        rows = read_rows(res, columns)
        if not rows:
            raise StoreError("Supabase answered a save without the saved row")
        return rows[0]

    def _count(self, table, filters=None):
        res = self._request(
            "GET",
            f"/rest/v1/{table}",
            params={"select": "*", **(filters or {})},
            headers={"Prefer": "count=exact", "Range": "0-0"},
        )
        try:
            return int(res.headers["content-range"].split("/")[-1])
        except (KeyError, ValueError):
            raise StoreError(f"No count in Supabase's answer: {res.text[:200]}") from None

    def list_places(self, user_id):
        res = self._request(
            "GET",
            "/rest/v1/saved_places",
            params={"user_id": f"eq.{user_id}", "select": "id,name,lat,lng,created_at", "order": "created_at.asc"},
        )
        return read_rows(res, PLACE_COLUMNS)

    def count_places(self, user_id):
        return self._count("saved_places", {"user_id": f"eq.{user_id}"})

    def get_place(self, user_id, place_id):
        res = self._request(
            "GET",
            "/rest/v1/saved_places",
            params={"id": f"eq.{place_id}", "user_id": f"eq.{user_id}", "select": "id,name,lat,lng,created_at"},
        )
        rows = read_rows(res, PLACE_COLUMNS)
        return rows[0] if rows else None

    def add_place(self, user_id, name, lat, lng, place_id=None):
        row = {"user_id": user_id, "name": name, "lat": lat, "lng": lng}
        if place_id:
            row["id"] = place_id
        res = self._request(
            "POST",
            "/rest/v1/saved_places",
            conflict_ok=place_id is not None,
            json=row,
            headers={"Prefer": "return=representation"},
        )
        if res.status_code == 409:
            # Saved by an earlier try whose answer was lost.
            saved = self.get_place(user_id, place_id)
            if saved is None:
                raise StoreError("Supabase POST /rest/v1/saved_places: 409 for a place this user doesn't have")
            return saved
        return self._saved(res, PLACE_COLUMNS)

    def delete_place(self, user_id, place_id):
        res = self._request(
            "DELETE",
            "/rest/v1/saved_places",
            params={"id": f"eq.{place_id}", "user_id": f"eq.{user_id}"},
            headers={"Prefer": "return=representation"},
        )
        return bool(read_rows(res, ("id",)))

    def get_profile(self, user_id):
        res = self._request(
            "GET",
            "/rest/v1/profiles",
            params={"user_id": f"eq.{user_id}", "select": "weights,mode,version,updated_at"},
        )
        rows = read_rows(res, PROFILE_COLUMNS)
        return rows[0] if rows else None

    def save_profile(self, user_id, weights, mode, version):
        body = {"weights": weights, "mode": mode, "version": version + 1, "updated_at": now()}
        if version == 0:
            # First save. If another tab got there first, the insert hits
            # the primary key and comes back 409.
            res = self._request(
                "POST",
                "/rest/v1/profiles",
                conflict_ok=True,
                json={"user_id": user_id, **body},
                headers={"Prefer": "return=representation"},
            )
            if res.status_code == 409:
                raise Conflict(self.get_profile(user_id))
        else:
            # Only update the row if nobody changed it since `version`.
            res = self._request(
                "PATCH",
                "/rest/v1/profiles",
                params={"user_id": f"eq.{user_id}", "version": f"eq.{version}"},
                json=body,
                headers={"Prefer": "return=representation"},
            )
            if not read_rows(res, PROFILE_COLUMNS):
                raise Conflict(self.get_profile(user_id))
        return self._saved(res, PROFILE_COLUMNS)

    def delete_user(self, user_id):
        # The tables cascade from auth.users (on delete cascade), so deleting
        # the sign-in removes the saved places and profile in the same
        # transaction: either all of it goes or none of it does.
        res = self._request("DELETE", f"/auth/v1/admin/users/{user_id}", missing_ok=True)
        try:
            answer = res.json()
        except ValueError:  # a page, so nothing says it was deleted
            raise StoreError(f"Unreadable answer from Supabase: {res.text[:200]}") from None
        # Already gone is done: it's what's left after a try whose answer was lost.
        if res.status_code == 404 and not (isinstance(answer, dict) and answer.get("error_code") == "user_not_found"):
            raise StoreError(f"Supabase couldn't delete a user: 404 {res.text[:200]}")

    def stats(self):
        return {"profiles": self._count("profiles"), "saved_places": self._count("saved_places")}
