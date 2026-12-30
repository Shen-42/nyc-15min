import pytest
from fastapi.testclient import TestClient

import main
import traffic
from traffic import TrafficMonitor, alert_sender, email_sender, looks_like_bot, ntfy_sender

BROWSER = {"User-Agent": "Mozilla/5.0 (Macintosh) Chrome/140.0", "Accept-Language": "en-US,en;q=0.9"}
TIMES_SQUARE = {"lat": 40.758, "lng": -73.9855}


class FakeClock:
    def __init__(self, now):
        self.now = now

    def __call__(self):
        return self.now


class FakeGraph:
    """Just enough of WalkGraph for /api/nearest-node, without the map data."""

    coords = {0: (40.758, -73.9855)}

    def nearest_node(self, lat, lng):
        return 0, 1.0


@pytest.fixture
def api(monkeypatch):
    clock = FakeClock(1_000 * 60)  # the start of a minute
    sent = []
    monkeypatch.setattr(main, "walk_graph", FakeGraph())
    for part in (main.rate_limiter, main.strict_limiter, main.watchlist):
        monkeypatch.setattr(part, "clock", clock)
    monitor = TrafficMonitor(300, 50, 15 * 60, lambda title, message: sent.append((title, message)), clock)
    monkeypatch.setattr(main, "traffic", monitor)
    c = TestClient(main.app)
    c.clock, c.sent = clock, sent
    return c


def search(c, ip, headers, route="/api/nearest-node"):
    # As Render passes it on: visitor, Cloudflare, Render (main.client_ip).
    forwarded = {"X-Forwarded-For": f"{ip}, 172.64.0.1, 10.0.0.1"}
    return c.get(route, params=TIMES_SQUARE, headers={**headers, **forwarded})


def test_a_normal_user_gets_30_a_minute_then_a_short_wait(api):
    for _ in range(30):
        assert search(api, "203.0.113.1", BROWSER).status_code == 200
    res = search(api, "203.0.113.1", BROWSER)
    assert res.status_code == 429
    assert res.headers["Retry-After"] == "60"  # until the next minute, not a block
    assert search(api, "203.0.113.2", BROWSER).status_code == 200  # others unaffected
    assert api.sent == []


@pytest.mark.parametrize(
    "headers",
    [
        {"User-Agent": "curl/8.5.0", "Accept-Language": "en"},
        {"User-Agent": "python-requests/2.32.3", "Accept-Language": "en"},
        {"User-Agent": "Go-http-client/1.1", "Accept-Language": "en"},
        {"User-Agent": "Mozilla/5.0 HeadlessChrome/140.0", "Accept-Language": "en"},
        {"User-Agent": "", "Accept-Language": "en"},  # missing
        {"User-Agent": BROWSER["User-Agent"]},  # no Accept-Language
    ],
)
def test_a_bot_gets_5_a_minute_then_is_blocked_for_15_minutes(api, headers):
    for _ in range(5):
        assert search(api, "198.51.100.9", headers).status_code == 200
    res = search(api, "198.51.100.9", headers)
    assert res.status_code == 429
    assert res.headers["Retry-After"] == "900"
    # Blocked from every /api route, even acting like a browser...
    assert search(api, "198.51.100.9", BROWSER, "/api/nearest-street").status_code == 429
    # ...but not from the health check.
    assert api.get("/api/health", headers=headers).status_code == 200
    # One alert, naming the address and its user agent.
    [(title, message)] = api.sent
    assert "block" in title
    assert "198.51.100.9" in message and f"User-Agent: {headers['User-Agent'] or '(none)'}" in message


def test_an_office_behind_one_address_waits_but_isnt_blocked(api):
    # 45 people searching once in the same minute, two minutes running.
    for _ in range(2):
        answers = [search(api, "192.0.2.60", BROWSER) for _ in range(45)]
        assert [a.status_code for a in answers] == [200] * 30 + [429] * 15
        assert answers[-1].headers["Retry-After"] == "60"
        api.clock.now += 60
    assert api.sent == []


def test_a_script_that_keeps_going_past_the_limit_is_slowed_then_blocked(api):
    ip = "192.0.2.50"
    for _ in range(30):
        assert search(api, ip, BROWSER).status_code == 200
    for _ in range(121):
        assert search(api, ip, BROWSER).status_code == 429  # normal limit
    api.clock.now += 60
    # For the next 10 minutes this address gets the strict limit.
    for _ in range(5):
        assert search(api, ip, BROWSER).status_code == 200
    res = search(api, ip, BROWSER)
    assert res.status_code == 429 and res.headers["Retry-After"] == "900"
    api.clock.now += 14 * 60
    res = search(api, ip, BROWSER)
    assert res.status_code == 429 and int(res.headers["Retry-After"]) == 60  # still blocked
    api.clock.now += 60
    # The block is over, and so is the 10 minutes of strict limits.
    for _ in range(30):
        assert search(api, ip, BROWSER).status_code == 200


def test_googlebot_keeps_the_normal_limit_and_is_never_blocked(api):
    googlebot = {"User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"}
    for _ in range(30):
        assert search(api, "66.249.66.1", googlebot).status_code == 200
    res = search(api, "66.249.66.1", googlebot)
    assert res.status_code == 429 and res.headers["Retry-After"] == "60"
    api.clock.now += 60
    for _ in range(30):
        assert search(api, "66.249.66.1", googlebot).status_code == 200
    assert api.sent == []


@pytest.mark.parametrize(
    "agent, language, bot",
    [
        ("Mozilla/5.0 (iPhone) Safari/605.1", "en-US", False),
        ("Mozilla/5.0 (compatible; bingbot/2.0)", None, False),
        ("Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG 9 Build/TP1A) Chrome/140.0", "en-US", False),  # a phone
        ("Wget/1.21", "en", True),
        ("Mozilla/5.0 (compatible; AhrefsBot/7.0)", "en", True),
        (None, "en", True),
    ],
)
def test_looks_like_bot(agent, language, bot):
    assert looks_like_bot(agent, language) is bot


def monitor(clock, sent):
    return TrafficMonitor(300, 50, 15 * 60, lambda title, message: sent.append((title, message)), clock)


def test_high_traffic_sends_one_alert_per_15_minutes():
    clock, sent = FakeClock(1_000 * 60), []
    m = monitor(clock, sent)
    for i in range(300):
        m.record(f"10.0.0.{i % 7}", "curl/8.5.0", "/api/places" if i % 3 else "/api/area", 200)
    assert sent == []
    m.record("10.0.0.1", "curl/8.5.0", "/api/places", 200)
    [(title, message)] = sent
    assert "traffic" in title and "301 requests" in message
    top_ips = message.split("Top IPs:\n")[1].split("\nTop user agents")[0].splitlines()
    assert len(top_ips) == 5
    assert "curl/8.5.0" in message and "/api/places" in message

    for _ in range(400):  # still busy: no second alert within 15 minutes
        m.record("10.0.0.1", "curl/8.5.0", "/api/places", 200)
    clock.now += 14 * 60
    for _ in range(301):
        m.record("10.0.0.1", "curl/8.5.0", "/api/places", 200)
    assert len(sent) == 1
    clock.now += 60
    for _ in range(301):
        m.record("10.0.0.1", "curl/8.5.0", "/api/places", 200)
    assert len(sent) == 2


def test_many_429s_send_their_own_alert():
    clock, sent = FakeClock(1_000 * 60), []
    m = monitor(clock, sent)
    m.blocked("10.0.0.1", "curl/8.5.0", 15)  # a block alert doesn't hold back others
    for _ in range(51):
        m.record("10.0.0.1", "curl/8.5.0", "/api/area", 429)
    assert [title for title, _ in sent] == ["nyc15min: block alert", "nyc15min: 429s alert"]
    assert "51 429s" in sent[1][1]


class RunNow:
    """Stands in for threading.Thread: runs the background send right away."""

    def __init__(self, target, args, daemon):
        self.target, self.args = target, args

    def start(self):
        self.target(*self.args)


@pytest.fixture
def posts(monkeypatch):
    """Records each httpx.post; answers with `posts.status`, or raises `posts.error`."""

    class Posts(list):
        status, error = 200, None

    sent = Posts()

    def post(url, **kw):
        sent.append((url, kw))
        if sent.error:
            raise sent.error
        return type("Response", (), {"status_code": sent.status})()

    monkeypatch.setattr(traffic.httpx, "post", post)
    monkeypatch.setattr(traffic.threading, "Thread", RunNow)
    return sent


def test_alerts_go_to_the_ntfy_topic(posts, capsys):
    ntfy_sender("my-topic")("nyc15min: block alert", "Blocked 10.0.0.1")
    [(url, kw)] = posts
    assert url == "https://ntfy.sh/my-topic"
    assert kw["headers"]["Title"] == "nyc15min: block alert"
    assert "Authorization" not in kw["headers"]
    assert kw["content"] == b"Blocked 10.0.0.1"
    ntfy_sender(None)("title", "only logged")  # no topic: nothing posted
    assert len(posts) == 1
    log = capsys.readouterr().out
    assert "ntfy 'nyc15min: block alert' (auth: none): HTTP 200" in log
    assert "ntfy 'title' not sent: NTFY_TOPIC isn't set" in log
    assert "my-topic" not in log  # the topic is a secret


def test_a_failed_send_is_logged_without_the_topic(posts, capsys):
    posts.error = traffic.httpx.ConnectError("can't reach https://ntfy.sh/my-topic")
    ntfy_sender("my-topic")("nyc15min: block alert", "Blocked 10.0.0.1")
    log = capsys.readouterr().out
    assert "ntfy 'nyc15min: block alert' (auth: none) failed: ConnectError: can't reach https://ntfy.sh/<topic>" in log
    assert "my-topic" not in log


def test_a_token_is_sent_as_a_bearer_header_and_never_logged(posts, capsys):
    posts.status = 429
    send = ntfy_sender("my-topic", "tk_secret123")
    send("nyc15min: block alert", "Blocked 10.0.0.1")
    assert posts[0][1]["headers"]["Authorization"] == "Bearer tk_secret123"
    posts.error = traffic.httpx.ConnectError("refused tk_secret123")
    send("nyc15min: block alert", "Blocked 10.0.0.2")
    log = capsys.readouterr().out
    assert "ntfy 'nyc15min: block alert' (auth: token): HTTP 429" in log
    assert "(auth: token) failed: ConnectError: refused <token>" in log
    assert "tk_secret123" not in log


def test_alerts_are_emailed_through_resend_as_plain_text(posts, capsys):
    email_sender("re_key123", "me@example.com")("nyc15min: block alert", "Blocked 10.0.0.1\n\nTop IPs: ...")
    [(url, kw)] = posts
    assert url == "https://api.resend.com/emails"
    assert kw["headers"]["Authorization"] == "Bearer re_key123"
    assert kw["json"] == {
        "from": "alerts@nyc15min.com",
        "to": ["me@example.com"],
        "subject": "nyc15min: block alert",
        "text": "Blocked 10.0.0.1\n\nTop IPs: ...",
    }
    log = capsys.readouterr().out
    assert "email 'nyc15min: block alert': HTTP 200" in log
    assert "re_key123" not in log and "me@example.com" not in log


def test_a_failed_email_is_logged_without_the_key_or_address(posts, capsys):
    posts.error = traffic.httpx.ConnectError("refused re_key123 for me@example.com")
    email_sender("re_key123", "me@example.com")("nyc15min: block alert", "Blocked 10.0.0.1")
    log = capsys.readouterr().out
    assert "email 'nyc15min: block alert' failed: ConnectError: refused <key> for <address>" in log
    assert "re_key123" not in log and "me@example.com" not in log


def test_email_needs_both_the_key_and_the_address(posts, capsys):
    email_sender(None, "me@example.com")("t", "m")
    email_sender("re_key123", None)("t", "m")
    assert posts == []
    log = capsys.readouterr().out
    assert log.count("email 't' not sent: RESEND_API_KEY or ALERT_EMAIL_TO isn't set") == 2
    assert "re_key123" not in log and "me@example.com" not in log


def test_each_alert_goes_to_every_channel_with_the_same_cooldown(posts, capsys):
    send = alert_sender(email_sender("re_key123", "me@example.com"), ntfy_sender("my-topic", "tk_secret123"))
    clock = FakeClock(1_000 * 60)
    m = TrafficMonitor(300, 50, 15 * 60, send, clock)
    m.blocked("10.0.0.1", "curl/8.5.0", 15)
    m.blocked("10.0.0.2", "curl/8.5.0", 15)  # within the cooldown: not sent
    assert [url for url, _ in posts] == ["https://api.resend.com/emails", "https://ntfy.sh/my-topic"]
    email, push = posts[0][1], posts[1][1]
    assert email["json"]["subject"] == push["headers"]["Title"]
    assert email["json"]["text"].encode() == push["content"]
    assert capsys.readouterr().out.count("ALERT nyc15min: block alert") == 1


def test_long_paths_and_agents_are_cut_in_counts_and_alerts():
    alerts = []
    m = TrafficMonitor(300, 50, 15 * 60, lambda title, message: alerts.append(message), FakeClock(1_000 * 60))
    for i in range(5):
        m.record("10.0.0.1", f"{i}" + "a" * 60_000, f"/api/{i}" + "x" * 60_000, 404)
    assert sum(len(name) for counter in (m.agents, m.paths) for name in counter) <= 10 * 200
    m.blocked("10.0.0.1", "curl/" + "a" * 60_000, 15)
    assert len(alerts[0]) < 4_000
