"""The browser's side of the experiments. Runs in the driver container, where
experiments.py starts it with a scenario's name; prints its checks as JSON.

The site, the API, and the fake Supabase are the sandbox's own. GeoSearch and
Stadia are answered here (route interception), and so is anything else: no
request leaves the browser for the real internet."""

import json
import re
import sys
import time

import httpx
from playwright.sync_api import Error, sync_playwright

from agent import BROWSER

SITE, API, AUTH = "http://site", "http://api:8000", "http://toxiproxy:9998"
CHAOS, TOXIPROXY = "http://supabase:9000/_chaos", "http://toxiproxy:8474"
SANDBOX = re.compile(r"^(http://(site|api:8000|toxiproxy:9998)/|data:|blob:)")
SPOTS = {
    "120 broadway": ("120 BROADWAY, Manhattan, New York, NY, USA", 40.7084, -74.0106),
    "broad channel": ("CROSS BAY BOULEVARD, Broad Channel, Queens, NY, USA", 40.6033, -73.8203),
}
STYLE = {
    "version": 8,
    "sources": {"tiles": {"type": "vector", "tiles": ["https://tiles.stadiamaps.com/data/{z}/{x}/{y}.pbf"], "maxzoom": 14}},
    "layers": [
        {"id": "background", "type": "background", "paint": {"background-color": "#eee"}},
        {"id": "water", "type": "fill", "source": "tiles", "source-layer": "water", "paint": {"fill-color": "#9cf"}},
    ],
}
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*, authorization, content-type"}
checks = []


def see(what, ok, saw):
    checks.append({"what": what, "ok": bool(ok), "saw": str(saw)[:400]})


def geosearch(route):
    text = httpx.URL(route.request.url).params.get("text", "").lower()
    label, lat, lng = next((s for name, s in SPOTS.items() if text and name.startswith(text)), SPOTS["120 broadway"])
    feature = {"geometry": {"type": "Point", "coordinates": [lng, lat]}, "properties": {"label": label}}
    route.fulfill(json={"features": [feature]}, headers=CORS)


def stadia(route):
    if route.request.url.endswith(".pbf"):
        return route.fulfill(status=200, body=b"", headers=CORS)
    route.fulfill(json=STYLE, headers=CORS)


class Visit:
    def __init__(self, browser):
        self.context = browser.new_context(viewport={"width": 1280, "height": 850}, locale="en-US", user_agent=BROWSER["User-Agent"])
        self.page = self.context.new_page()
        self.errors, self.held = [], []
        self.page.on("pageerror", lambda err: self.errors.append(str(err)))
        self.page.route(lambda url: not SANDBOX.match(url), lambda route: route.abort())
        self.page.route("https://geosearch.planninglabs.nyc/**", geosearch)
        self.page.route("https://tiles.stadiamaps.com/**", stadia)

    # ---- Faults ----

    def fail(self, pattern, kind="connectionrefused"):
        self.page.route(pattern, lambda route: route.abort(kind))

    def answer(self, pattern, status=200, body=""):
        self.page.route(pattern, lambda route: route.fulfill(status=status, body=body, headers={**CORS, "Content-Type": "application/json"}))

    def hold(self, pattern):
        """Never answers, until release()."""
        self.page.route(pattern, lambda route: self.held.append(route))

    def release(self, pattern=None):
        if pattern:
            self.page.unroute(pattern)
        for route in self.held:
            try:
                route.continue_()
            except Error:
                pass  # the page had given up on it
        self.held.clear()

    # ---- What a visitor does and sees ----

    def open(self, path="/"):
        self.page.goto(SITE + path)

    def start_map(self):
        self.page.wait_for_timeout(1000)
        self.page.mouse.move(700, 400)
        self.page.locator(".maplibregl-canvas").wait_for(timeout=20_000)
        self.page.wait_for_timeout(3000)

    def text(self):
        return self.page.locator("#root").inner_text()

    def sees(self, pattern, seconds=10, gone=False):
        """Seconds until the text shows (or is gone), or None."""
        start = time.monotonic()
        while time.monotonic() - start < seconds:
            if bool(re.search(pattern, self.text(), re.I)) != gone:
                return max(0.1, round(time.monotonic() - start, 1))  # never 0, which is false
            self.page.wait_for_timeout(200)
        return None

    def type_address(self, text="120 broadway"):
        self.page.get_by_role("combobox").first.fill(text)

    def pick(self, text="120 broadway"):
        self.type_address(text)
        self.page.locator(".search__option", has_text="Broad Channel" if text == "broad channel" else "120 Broadway").first.click(timeout=8000)
        self.page.wait_for_timeout(300)  # the old score is marked busy by now

    def score(self, seconds=15):
        try:
            box = self.page.locator(".panel__results[aria-busy=false] .score-summary__number")
            box.wait_for(timeout=seconds * 1000)
            return int(box.inner_text().split("/")[0])
        except Error:
            return None

    def messages(self):
        return " | ".join(self.page.locator(".message, .crash, .search__status, .field__error").all_inner_texts()).replace("\n", " ")

    def sign_in(self, **kwargs):
        """As if signed in on an earlier visit."""
        session = httpx.post(f"{CHAOS}/token", json={"email": "alice@example.com", **kwargs}).json()
        self.page.goto(f"{SITE}/privacy.html")
        self.page.evaluate("s => localStorage.setItem('sb-toxiproxy-auth-token', JSON.stringify(s))", session)

    def signed_in(self):
        return self.page.locator(".panel__header button").inner_text() == "Account"

    def still_searches(self, label="searching works"):
        self.pick()
        see(label, (score := self.score()) is not None, f"score {score}; {self.messages()}")


def supabase(path, **fault):
    httpx.post(CHAOS, json={"path": path, **fault}).raise_for_status()


def mend_supabase():
    httpx.delete(CHAOS).raise_for_status()


def needs(v, preset):
    if not v.page.get_by_role("group", name="Presets").is_visible():
        v.page.locator("summary", has_text="Needs").click()
    v.page.get_by_role("group", name="Presets").get_by_role("button", name=preset).click()


def profile():
    rows = httpx.get(f"{CHAOS}/rows").json()["profiles"]
    return rows[0]["weights"] if rows else None


def wait_until(v, ready, seconds):
    start = time.monotonic()
    while time.monotonic() - start < seconds:
        if ready():
            return round(time.monotonic() - start, 1)
        v.page.wait_for_timeout(300)
    return None


# ---- Scenarios ----


def api_down(v):
    v.fail(f"{API}/**")
    v.open()
    see("it says so", v.sees("can't connect|can't reach"), v.messages())
    v.page.unroute(f"{API}/**")
    took = v.sees("can't connect|can't reach", 60, gone=True)
    see("the message goes by itself within 60 s of the API being back", took is not None, f"{took} s; {v.messages()}")


def api_down_search(v):
    v.fail(f"{API}/**")
    v.open()
    v.pick()
    see("it says so", v.sees("can't reach the server"), v.messages())
    v.page.unroute(f"{API}/**")
    v.page.get_by_role("button", name="Try again").first.click()
    see("Try again works", v.score() is not None, v.messages())


def api_slow(v):
    v.hold(f"{API}/**")
    v.open()
    v.pick()
    took = v.sees("starting up", 8)
    see("it says it's starting up within 5 s", took is not None and took < 5, f"{took} s; {v.messages()}")
    v.page.wait_for_timeout(5000)
    v.release(f"{API}/**")
    see("the answer shows", v.score() is not None, v.messages())
    see("the message is gone", v.sees("starting up", 5, gone=True) is not None, v.messages())


def api_garbage(v):
    for body in ("<html>Bad gateway", "{}", "null"):
        v.answer(f"{API}/api/places**", 200, body)
        v.open()
        v.pick()
        v.sees("try again|stopped working|went wrong", 8)
        said = v.messages()
        see(f"{body}: it says the answer was no good, with Try again", re.search("our side|couldn't be read", said) and "Try again" in said and "stopped working" not in said, said)
        v.page.unroute(f"{API}/api/places**")


def area_garbage(v):
    for body in ("<html>", '{"area": "hello"}', '{"area": null}', "null"):
        v.answer(f"{API}/api/area**", 200, body)
        v.open()
        v.pick()
        score = v.score()
        v.sees("couldn't draw|stopped working", 8)
        said = v.messages()
        see(f"{body}: the score shows, the area says it couldn't be drawn", score is not None and "Couldn't draw the walking area" in said and "stopped working" not in said, said)
        v.page.unroute(f"{API}/api/area**")


GEO = "https://geosearch.planninglabs.nyc/**"
NOT_WORKING = "address search isn't working"


def geosearch_down(v):
    v.open()
    v.fail(GEO)
    v.type_address()
    see("it says so", v.sees(NOT_WORKING, 5), v.messages())
    v.page.unroute(GEO)
    v.page.route(GEO, geosearch)
    v.type_address("120 broad")
    v.still_searches("typing again works once it's back")


def geosearch_hangs(v):
    v.open()
    v.hold(GEO)
    v.type_address()
    took = v.sees(NOT_WORKING, 60)
    see("it says so within 15 s", took is not None and took < 15, f"{took} s; {v.messages()}")


def geosearch_garbage(v):
    v.open()
    for body in ("<html>", "null", '{"features": "nope"}', '{"features": [null]}', '{"features": [{"geometry": {"type": "Point"}, "properties": {"label": "X"}}]}', '{"features": [{"geometry": {"type": "Point", "coordinates": ["a", null]}, "properties": {"label": 5}}]}'):
        v.answer(GEO, 200, body)
        v.type_address("")
        v.type_address("120 broadway")
        v.sees(f"{NOT_WORKING}|no address in nyc|stopped working", 5)
        said = v.messages()
        see(f"{body}: it says so", re.search(f"{NOT_WORKING}|no address in nyc", said, re.I) and "stopped working" not in said, said)
        v.page.unroute(GEO)


STADIA = "https://tiles.stadiamaps.com/**"


def click_map(v):
    box = v.page.locator(".map-wrap").bounding_box()
    v.page.mouse.click(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.52)


def stadia_style_down(v):
    v.fail(STADIA)
    v.open()
    v.pick()
    see("the map says it couldn't load", v.sees("the map couldn't load", 20), v.messages())
    see("the score shows", v.score() is not None, v.messages())


def stadia_tiles_down(v):
    v.answer("https://tiles.stadiamaps.com/data/**", 500, "")
    v.open()
    v.start_map()
    click_map(v)
    see("a click gets a score or a reason", v.score() is not None or "Pick a spot" in v.text(), v.messages())
    v.pick()
    see("the walking area is drawn", v.sees("shaded: 15-minute walk", 15), v.messages())


def stadia_hangs(v):
    v.hold(STADIA)
    v.open()
    v.pick()
    see("searching works meanwhile", v.score() is not None, v.messages())
    took = v.sees("the map couldn't load", 45)
    see("the map gives up within 35 s", took is not None and took < 35, f"{took} s")


def score_map(v):
    v.open()
    v.page.get_by_role("button", name="Score map").click()


GRID = f"{SITE}/grid/**"


def grid_file_down(v):
    v.fail(f"{SITE}/grid/files/**")
    score_map(v)
    see("it says so", v.sees("can't reach the server|couldn't be loaded"), v.messages())
    v.page.unroute(f"{SITE}/grid/files/**")
    v.page.get_by_role("button", name="Try again").first.click()
    v.page.wait_for_timeout(4000)
    see("Try again loads it", v.page.locator(".message--error").count() == 0, v.messages())


def grid_hangs(v):
    v.hold(GRID)
    score_map(v)
    took = v.sees("too long|couldn't|can't", 60)
    see("it says so within 35 s", took is not None and took < 35, f"{took} s; {v.messages()}")
    v.release(GRID)


def outline_hangs(v):
    v.hold(re.compile(r"/assets/boroughs-.*json"))
    score_map(v)
    took = v.sees("too long|couldn't|can't", 60)
    see("it says so within 35 s", took is not None and took < 35, f"{took} s; {v.messages()}")


def admin_refresh_api_down(v):
    v.sign_in(email="admin@example.com")
    v.open()
    v.page.wait_for_timeout(2500)
    v.page.locator(".panel__header button").click()
    v.fail(f"{API}/api/admin/refresh")
    v.page.get_by_role("button", name="Start data refresh").click()
    said = v.sees("couldn't|can't reach", 5)
    see("it says it couldn't start", said is not None, v.page.locator("dialog[open]").inner_text()[-160:])


def grid_garbage(v):
    for body in ("<html>", "{}"):
        v.answer(f"{SITE}/grid/files/**", 200, body)
        score_map(v)
        v.page.locator(".message--error").first.wait_for(timeout=15_000)
        said = v.messages()
        see(f"{body}: it says so in words", "map data" in said and not re.search("token|JSON|undefined|properties", said), said)
        v.page.unroute(f"{SITE}/grid/files/**")


def script_map_fails(v):
    v.fail(re.compile(r"/assets/CityMap-"))
    v.open()
    v.pick()
    see("the map says it couldn't load", v.sees("the map couldn't load"), v.messages())
    see("the score shows", v.score() is not None, v.messages())


def fill_sign_in(v):
    v.page.locator(".panel__header button").click()
    v.page.get_by_label("Email").fill("alice@example.com")
    v.page.get_by_label("Password").fill("sandbox-password")


def submit(v):
    v.page.locator("dialog[open] button[type=submit]").click()


def script_signin_fails(v):
    v.open()
    v.start_map()
    scripts = re.compile(r"/assets/.*\.js")
    v.fail(scripts)
    fill_sign_in(v)
    submit(v)
    see("it says to reload", v.sees("reload the page", 5), v.messages())
    v.page.unroute(scripts)
    v.page.reload()
    v.start_map()
    fill_sign_in(v)
    submit(v)
    see("signing in works after a reload", wait_until(v, v.signed_in, 15) is not None, v.messages())


def offline_mid_search(v):
    v.open()
    v.page.wait_for_timeout(1000)
    v.hold(f"{API}/api/**")
    v.pick()
    v.page.wait_for_timeout(500)
    v.context.set_offline(True)
    v.page.unroute(f"{API}/api/**")
    for route in v.held:
        route.abort("internetdisconnected")
    v.held.clear()
    see("it says to check the connection", v.sees("check your connection"), v.messages())
    v.context.set_offline(False)
    v.page.get_by_role("button", name="Try again").first.click()
    see("Try again works", v.score() is not None, v.messages())


def reversed_answers(v):
    v.open()
    v.pick("broad channel")
    slow_score = v.score()
    v.pick()
    fast_score = v.score()
    v.hold(re.compile(r"/api/(places|area)\?lat=40\.6"))
    v.pick("broad channel")
    v.page.wait_for_timeout(200)
    v.pick()
    v.page.wait_for_timeout(2500)
    v.release()
    v.page.wait_for_timeout(2500)
    see("the last click's score shows", v.score() == fast_score != slow_score, f"shows {v.score()}, last click {fast_score}, first click {slow_score}")


def signin_down(v):
    v.open()
    v.fail(f"{AUTH}/**")
    fill_sign_in(v)
    submit(v)
    see("it says so", v.sees("can't reach the sign-in service", 10), v.messages())
    v.page.unroute(f"{AUTH}/**")
    for status, body in ((500, "{}"), (502, "<html>Bad gateway"), (200, "<html>"), (429, '{"msg": "Request rate limit reached"}')):
        v.answer(f"{AUTH}/auth/v1/token**", status, body)
        submit(v)
        v.page.wait_for_timeout(2000)
        said = v.messages()
        plain = said and not re.search(r"\{\}|token|JSON|<html|emails sent", said)
        see(f"{status} {body}: a plain message", plain, said)
        v.page.unroute(f"{AUTH}/auth/v1/token**")
    submit(v)
    see("signing in works once it's back", wait_until(v, v.signed_in, 10) is not None, v.messages())


def signin_hangs(v):
    v.open()
    v.hold(f"{AUTH}/**")
    fill_sign_in(v)
    submit(v)
    took = v.sees("can't reach the sign-in service|took too long", 60)
    see("it says so within 35 s", took is not None and took < 35, f"{took} s; {v.page.locator('dialog[open]').inner_text()[-120:]!r}")


def signed_in_keys_down(v):
    v.sign_in()
    httpx.post(f"{TOXIPROXY}/proxies/supabase", json={"enabled": False}).raise_for_status()
    v.open()
    v.page.wait_for_timeout(8000)
    see("still signed in, and not told the session expired", v.signed_in() and "expired" not in v.text(), f"signed in: {v.signed_in()}; {v.messages()}")
    httpx.post(f"{TOXIPROXY}/reset").raise_for_status()
    v.page.reload()
    v.page.wait_for_timeout(3000)
    see("signed in once it's back", v.signed_in(), v.messages())


def signed_in_auth_down(v):
    v.sign_in()
    v.open()
    v.page.wait_for_timeout(2000)
    v.answer(f"{API}/api/saved-places", 401, '{"detail": "Your session expired. Sign in again to continue."}')
    v.fail(f"{AUTH}/**")
    v.pick()
    v.score()
    v.page.get_by_role("button", name="Save spot").click()
    v.page.get_by_label("Name this spot").fill("Work")
    v.page.get_by_role("button", name="Save", exact=True).click()
    v.page.wait_for_timeout(35_000)  # Supabase's own retries take up to 30 s
    see("still signed in, and not told the session expired", v.signed_in() and "expired" not in v.text(), f"signed in: {v.signed_in()}; {v.messages()}")


def signed_in_places_down(v):
    v.sign_in()
    supabase("/rest", status=500)
    v.open()
    v.page.wait_for_timeout(3000)
    v.page.locator("summary", has_text="Saved places").click()
    said = v.page.locator("details", has=v.page.locator("summary", has_text="Saved places")).last.inner_text()
    see("it doesn't say nothing is saved", "Nothing saved yet" not in said, said)
    see("it says they couldn't load", re.search("couldn't (be )?load", v.text(), re.I), said)
    mend_supabase()
    token = httpx.post(f"{CHAOS}/token", json={"email": "alice@example.com"}).json()["access_token"]
    httpx.post(f"{API}/api/saved-places", headers={**BROWSER, "Authorization": f"Bearer {token}"}, json={"name": "Grandma", "lat": 40.78, "lng": -73.97})
    took = v.sees("Grandma", 60)
    see("they load by themselves within 60 s", took is not None, f"{took} s")


def signed_in_reload_auth_down(v):
    v.sign_in(expires_in=-60)
    v.fail(f"{AUTH}/**")
    v.open()
    v.page.wait_for_timeout(3000)
    before = v.signed_in()
    v.page.unroute(f"{AUTH}/**")
    took = wait_until(v, v.signed_in, 100)
    see("signed in again within 60 s, without doing anything", took is not None and took < 60, f"signed in during: {before}, after: {took} s; {v.messages()}")


def signed_in_needs_lost_answer(v):
    v.sign_in()
    v.open()
    v.page.wait_for_timeout(2000)
    needs(v, "Parent")
    wait_until(v, profile, 5)
    supabase("/rest/v1/profiles", method="PATCH", drop_after=True)
    needs(v, "Retiree")
    v.page.wait_for_timeout(2500)
    mend_supabase()
    needs(v, "Student")
    v.page.wait_for_timeout(4000)
    pressed = v.page.get_by_role("group", name="Presets").locator("[aria-pressed=true]").all_inner_texts()
    see("the last choice stays", pressed == ["Student"], pressed)
    see("no talk of another tab", "another tab" not in v.text(), v.messages())


def signed_in_needs_not_saved(v):
    v.sign_in()
    v.open()
    v.page.wait_for_timeout(2000)
    needs(v, "Parent")
    v.page.wait_for_timeout(2500)  # saved by now
    first = profile()
    supabase("/rest/v1/profiles", method="PATCH", status=500)
    needs(v, "Student")
    see("it says they weren't saved", v.sees("(couldn't|weren't|not).{0,20}save", 6), v.messages())
    mend_supabase()
    took = wait_until(v, lambda: profile() != first, 60)
    see("saved by itself within 60 s", took is not None, f"{took} s")
    see("and the message goes", v.sees("(couldn't|weren't|not).{0,20}save", 5, gone=True) is not None, v.messages())


def signed_in_sign_out_auth_down(v):
    v.sign_in()
    v.open()
    v.page.wait_for_timeout(2000)
    v.fail(f"{AUTH}/**")
    v.page.locator(".panel__header button").click()
    v.page.get_by_role("button", name="Sign out").click()
    out = wait_until(v, lambda: not v.signed_in(), 10)
    see("signed out", out is not None, f"{out} s; {v.messages()}")
    v.page.reload()
    v.page.wait_for_timeout(2000)
    see("and still signed out after a reload", not v.signed_in(), f"signed in: {v.signed_in()}")


def signed_in_really_expired(v):
    v.sign_in()
    v.answer(f"{API}/api/me", 401, '{"detail": "Your session expired. Sign in again to continue."}')
    v.answer(f"{AUTH}/auth/v1/token**", 400, '{"code": 400, "error_code": "refresh_token_not_found", "msg": "Invalid Refresh Token: Refresh Token Not Found"}')
    v.open()
    see("it says why", v.sees("your session expired", 10), v.messages())
    see("signed out", not v.signed_in(), "Sign in" if not v.signed_in() else "Account")


if __name__ == "__main__":
    scenario = sys.argv[1]
    with sync_playwright() as p:
        # The sandbox has no HTTPS; the live site does, and browsers give such pages more.
        browser = p.chromium.launch(args=[f"--unsafely-treat-insecure-origin-as-secure={SITE}", "--no-sandbox", "--enable-unsafe-swiftshader"])
        visit = Visit(browser)
        globals()[scenario.replace("-", "_")](visit)
        see("no uncaught errors in the page", not visit.errors, visit.errors[:3])
        browser.close()
    print(json.dumps(checks))
