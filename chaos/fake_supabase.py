"""A stand-in for Supabase: sign-in, the public keys, and the REST calls that
server/store.py makes. Not a full copy, only what the site and the API use.

Rows are kept in SQLite in /data, so they survive a kill, and /_chaos/rows
shows what was really written, whatever the caller was told.

Faults are set with POST /_chaos:
    {"path": "/rest/v1", "method": "POST", "status": 500, "body": "oops"}
    {"path": "/rest/v1", "hang": 30}          wait, then answer as usual
    {"path": "/rest/v1", "drop_after": true}  do the work, then hang up
and cleared with DELETE /_chaos.
"""

import json
import sqlite3
import threading
import time
import uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import jwt
from cryptography.hazmat.primitives.asymmetric import ec

ISSUER = "http://toxiproxy:9999/auth/v1"  # as the API sees it
# Made from fixed numbers, so tokens stay valid when this is killed and
# started again. They sign nothing outside the sandbox.
KEY = ec.derive_private_key(15151515, ec.SECP256R1())
HS256_SECRET = "sandbox-only-" * 4
USERS = {
    "alice@example.com": "00000000-0000-4000-8000-000000000001",
    "bob@example.com": "00000000-0000-4000-8000-000000000002",
    "admin@example.com": "00000000-0000-4000-8000-00000000000a",
}
PASSWORD = "sandbox-password"

lock = threading.Lock()
faults = []
db = sqlite3.connect("/data/rows.db", check_same_thread=False, isolation_level=None)
db.row_factory = sqlite3.Row
db.executescript(
    """
    create table if not exists saved_places (id text primary key, user_id text, name text, lat real, lng real, created_at text);
    create table if not exists profiles (user_id text primary key, weights text, mode text, version integer, updated_at text);
    create table if not exists deleted (user_id text primary key);
    """
)


def rows(sql, *args):
    with lock:
        found = [dict(r) for r in db.execute(sql, args).fetchall()]
    for row in found:
        if "weights" in row:
            row["weights"] = json.loads(row["weights"])
    return found


def session(email, expires_in=3600, alg="ES256"):
    user_id, now = USERS[email], int(time.time())
    claims = {"sub": user_id, "email": email, "aud": "authenticated", "role": "authenticated", "iss": ISSUER, "iat": now, "exp": now + expires_in}
    key = KEY if alg == "ES256" else HS256_SECRET
    return {
        "access_token": jwt.encode(claims, key, algorithm=alg, headers={"kid": "sandbox"} if alg == "ES256" else {}),
        "token_type": "bearer",
        "expires_in": expires_in,
        "expires_at": now + expires_in,
        "refresh_token": f"refresh:{email}",
        "user": user(email),
    }


def user(email):
    return {
        "id": USERS[email], "email": email, "aud": "authenticated", "role": "authenticated",
        "app_metadata": {}, "user_metadata": {}, "identities": [{"provider": "email"}], "created_at": "2026-01-01T00:00:00Z",
    }


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def reply(self, status, body=None, headers=None):
        data = body if isinstance(body, bytes) else b"" if body is None else json.dumps(body).encode()
        self.send_response(status)
        for name, value in {
            "Content-Type": "application/json",
            "Content-Length": str(len(data)),
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "*, authorization, apikey, content-type, x-client-info, x-supabase-api-version",
            "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE",
            **(headers or {}),
        }.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def handle_any(self):
        url = urlsplit(self.path)
        length = int(self.headers.get("content-length") or 0)
        raw = self.rfile.read(length)
        body = json.loads(raw) if raw else {}
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        if url.path.startswith("/_chaos"):
            return self.control(url.path, body)
        if self.command == "OPTIONS":
            return self.reply(204)
        fault = next(
            (f for f in list(faults) if url.path.startswith(f["path"]) and f.get("method", self.command) == self.command), None
        )
        if fault:
            time.sleep(fault.get("hang", 0))
            if "status" in fault:
                text = fault.get("body", '{"message": "sandbox fault"}')
                return self.reply(fault["status"], text.encode(), fault.get("headers"))
        answer = self.auth(url.path, query, body) if url.path.startswith("/auth/v1") else self.rest(url.path, query, body)
        if fault and fault.get("drop_after"):
            self.close_connection = True
            self.connection.close()
            return
        self.reply(*answer)

    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = handle_any

    def control(self, path, body):
        if path == "/_chaos/rows":
            return self.reply(200, {t: rows(f"select * from {t}") for t in ("saved_places", "profiles", "deleted")})
        if path == "/_chaos/token":
            return self.reply(200, session(body["email"], body.get("expires_in", 3600), body.get("alg", "ES256")))
        if path == "/_chaos/wipe":
            with lock:
                db.executescript("delete from saved_places; delete from profiles; delete from deleted;")
        elif self.command == "POST":
            faults.append(body)
        elif self.command == "DELETE":
            faults.clear()
        self.reply(200, faults)

    def auth(self, path, query, body):
        if path.endswith("/.well-known/jwks.json"):
            key = json.loads(jwt.algorithms.ECAlgorithm.to_jwk(KEY.public_key()))
            return 200, {"keys": [{**key, "kid": "sandbox", "alg": "ES256", "use": "sig"}]}
        if path == "/auth/v1/token":
            email = body.get("email") or body.get("refresh_token", "").removeprefix("refresh:")
            known = email in USERS and (query.get("grant_type") == "refresh_token" or body.get("password") == PASSWORD)
            if not known:
                return 400, {"code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"}
            return 200, session(email)
        if path == "/auth/v1/user":
            token = self.headers.get("authorization", "").removeprefix("Bearer ")
            try:
                alg = jwt.get_unverified_header(token)["alg"]
                key = KEY.public_key() if alg == "ES256" else HS256_SECRET
                claims = jwt.decode(token, key, algorithms=[alg], audience="authenticated")
            except jwt.PyJWTError as err:
                return 403, {"code": 403, "error_code": "bad_jwt", "msg": str(err)}
            return 200, user(claims["email"])
        if path == "/auth/v1/logout":
            return 204, None
        if path.startswith("/auth/v1/admin/users/") and self.command == "DELETE":
            user_id = path.rsplit("/", 1)[1]
            if rows("select * from deleted where user_id = ?", user_id):
                return 404, {"code": 404, "error_code": "user_not_found", "msg": "User not found"}
            with lock:
                db.execute("delete from saved_places where user_id = ?", (user_id,))
                db.execute("delete from profiles where user_id = ?", (user_id,))
                db.execute("insert or ignore into deleted values (?)", (user_id,))
            return 200, {}
        return 404, {"msg": "not in the sandbox"}

    def rest(self, path, query, body):
        table = path.rsplit("/", 1)[1]
        if table not in ("saved_places", "profiles"):
            return 404, {"message": "no such table"}
        filters = {k: v.removeprefix("eq.") for k, v in query.items() if v.startswith("eq.")}
        where = " and ".join(f"{k} = ?" for k in filters) or "1"
        values = list(filters.values())
        found = rows(f"select * from {table} where {where}", *values)
        if self.command == "GET":
            count = {"Content-Range": f"0-{max(len(found) - 1, 0)}/{len(found)}"}
            return 200, found[:1] if self.headers.get("range") else found, count
        with lock:
            if self.command == "DELETE":
                db.execute(f"delete from {table} where {where}", values)
                return 200, found
            now = datetime.now(timezone.utc).isoformat()
            row = dict(body)
            if "weights" in row:
                row["weights"] = json.dumps(row["weights"])
            if self.command == "PATCH":
                sets = ", ".join(f"{k} = ?" for k in row)
                changed = db.execute(f"update {table} set {sets} where {where}", [*row.values(), *values]).rowcount
                return 200, [{**found[0], **body}] if changed else []
            if table == "saved_places":
                row = {"id": str(uuid.uuid4()), "created_at": now, **row}
                body = {"id": row["id"], "created_at": now, **body}
            try:
                db.execute(f"insert into {table} ({', '.join(row)}) values ({', '.join('?' * len(row))})", list(row.values()))
            except sqlite3.IntegrityError:
                return 409, {"code": "23505", "message": "duplicate key value"}
            return 201, [body]


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 9000), Handler).serve_forever()
