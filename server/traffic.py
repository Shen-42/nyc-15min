"""Bot-aware limits and traffic alerts. Works with rate_limit.py, which does
the per-minute counting.

- looks_like_bot: no User-Agent, a scripting tool's User-Agent, or no
  Accept-Language (every browser sends one). Googlebot and Bingbot are
  treated as normal visitors so the site's search ranking isn't hurt. Anyone
  can claim to be Googlebot, but that only gets them the limit every
  browser gets.
- Watchlist: addresses that lately went far past the normal limit (they get
  the strict limit), and addresses that went over the strict limit (blocked
  for a while).
- TrafficMonitor: requests and 429s per minute. It sends an alert, by
  email and through ntfy, when either goes over its threshold or an address
  is blocked, at most once per alert type per cooldown.

All kept in this process's memory: the API runs as one instance on Render,
and losing it on a restart does no harm.
"""

import math
import threading
import time
from collections import Counter

import httpx

GOOD_CRAWLERS = ("googlebot", "bingbot")
# Parts of User-Agents sent by scripts and headless browsers, lowercase.
BOT_AGENTS = (
    "curl", "wget", "python-requests", "python-urllib", "python-httpx", "aiohttp",
    "go-http-client", "headlesschrome", "phantomjs", "puppeteer", "playwright",
    "selenium", "scrapy", "okhttp", "java/", "libwww-perl", "node-fetch", "axios",
    "postmanruntime", "bot", "spider", "crawler",
)


def is_good_crawler(user_agent):
    agent = (user_agent or "").lower()
    return any(name in agent for name in GOOD_CRAWLERS)


def looks_like_bot(user_agent, accept_language):
    if is_good_crawler(user_agent):
        return False
    agent = (user_agent or "").lower().replace("cubot", "")  # Cubot makes phones
    return not user_agent or not accept_language or any(name in agent for name in BOT_AGENTS)


# How much of a path or User-Agent the counts and alerts keep. Both are the
# visitor's own text, up to 64 KB of it.
MAX_COUNTED_CHARS = 200


class Watchlist:
    def __init__(self, recent_seconds, block_seconds, clock=time.time):
        self.recent_seconds = recent_seconds
        self.block_seconds = block_seconds
        self.clock = clock
        self.limited = {}  # address -> when it last went far past the normal limit
        self.blocked = {}  # address -> when its block ends

    def mark_limited(self, ip):
        now = self.clock()
        self.limited[ip] = now
        if len(self.limited) > 10_000:
            self.limited = {k: t for k, t in self.limited.items() if now - t < self.recent_seconds}

    def recently_limited(self, ip):
        return self.clock() - self.limited.get(ip, -math.inf) < self.recent_seconds

    def block(self, ip):
        now = self.clock()
        self.blocked[ip] = now + self.block_seconds
        if len(self.blocked) > 10_000:
            self.blocked = {k: end for k, end in self.blocked.items() if end > now}

    def blocked_for(self, ip):
        """Seconds left on this address's block, 0 if it isn't blocked."""
        left = self.blocked.get(ip, 0) - self.clock()
        return math.ceil(left) if left > 0 else 0

    def clear(self):
        self.limited.clear()
        self.blocked.clear()


class TrafficMonitor:
    """Counts /api requests in one-minute windows and sends alerts."""

    def __init__(self, max_requests, max_limited, cooldown_seconds, send, clock=time.time):
        self.max_requests = max_requests
        self.max_limited = max_limited
        self.cooldown_seconds = cooldown_seconds
        self.send = send  # send(title, message)
        self.clock = clock
        self.last_sent = {}  # alert type -> when it was last sent
        self.start_minute(None)

    def start_minute(self, minute):
        self.minute = minute
        self.requests = 0
        self.limited = 0
        self.ips, self.agents, self.paths = Counter(), Counter(), Counter()

    def record(self, ip, user_agent, path, status):
        minute = int(self.clock() // 60)
        if minute != self.minute:
            self.start_minute(minute)
        self.requests += 1
        self.limited += status == 429
        self.ips[ip] += 1
        self.agents[(user_agent or "(none)")[:MAX_COUNTED_CHARS]] += 1
        self.paths[path[:MAX_COUNTED_CHARS]] += 1
        if self.requests > self.max_requests:
            self.alert("traffic", f"High traffic: {self.requests} requests this minute")
        if self.limited > self.max_limited:
            self.alert("429s", f"Many refused requests: {self.limited} 429s this minute")

    def blocked(self, ip, user_agent, minutes):
        self.alert("block", f"Blocked {ip} for {minutes} minutes\nUser-Agent: {(user_agent or '(none)')[:MAX_COUNTED_CHARS]}")

    def alert(self, kind, headline):
        now = self.clock()
        if now - self.last_sent.get(kind, -math.inf) < self.cooldown_seconds:
            return
        self.last_sent[kind] = now
        self.send(f"nyc15min: {kind} alert", f"{headline}\n\n{self.summary()}")

    def summary(self):
        def top(counter):
            return "\n".join(f"  {n}  {name}" for name, n in counter.most_common(5)) or "  (none)"

        return (
            f"This minute: {self.requests} requests, {self.limited} 429s\n"
            f"Top IPs:\n{top(self.ips)}\n"
            f"Top user agents:\n{top(self.agents)}\n"
            f"Most-hit endpoints:\n{top(self.paths)}"
        )


def alert_sender(*channels):
    """send(title, message) that logs the alert and passes it to each channel."""

    def send(title, message):
        print(f"ALERT {title}\n{message}", flush=True)
        for channel in channels:
            channel(title, message)

    return send


def post_in_background(label, secrets, url, **request):
    """POST without holding up the request, then log one line: the HTTP
    status (httpx doesn't raise on a 4xx or 5xx) or the error. httpx can put
    the URL in its messages, so each (secret, mask) pair is masked."""

    def post():
        try:
            res = httpx.post(url, timeout=10, **request)
            print(f"{label}: HTTP {res.status_code}", flush=True)
        except Exception as err:
            text = str(err)
            for secret, mask in secrets:
                if secret:
                    text = text.replace(secret, mask)
            print(f"{label} failed: {type(err).__name__}: {text}", flush=True)

    threading.Thread(target=post, args=(), daemon=True).start()


def ntfy_sender(topic, token=None):
    """Posts alerts to ntfy.sh/<topic>. Without a topic, it only logs that
    nothing was sent. With an ntfy access token, they're sent as that
    account. Logs never show the topic (anyone with it can read the alerts)
    or the token."""
    headers = {"Priority": "high", "Tags": "warning"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    auth = "token" if token else "none"

    def send(title, message):
        if not topic:
            print(f"ntfy {title!r} not sent: NTFY_TOPIC isn't set", flush=True)
            return
        post_in_background(
            f"ntfy {title!r} (auth: {auth})",
            [(topic, "<topic>"), (token, "<token>")],
            f"https://ntfy.sh/{topic}",
            content=message.encode(),
            headers={"Title": title, **headers},
        )

    return send


ALERT_EMAIL_FROM = "alerts@nyc15min.com"


def email_sender(api_key, to):
    """Emails alerts as plain text through Resend. Without a key and an
    address, it only logs that nothing was sent. Logs never show either."""

    def send(title, message):
        if not (api_key and to):
            print(f"email {title!r} not sent: RESEND_API_KEY or ALERT_EMAIL_TO isn't set", flush=True)
            return
        post_in_background(
            f"email {title!r}",
            [(api_key, "<key>"), (to, "<address>")],
            "https://api.resend.com/emails",
            json={"from": ALERT_EMAIL_FROM, "to": [to], "subject": title, "text": message},
            headers={"Authorization": f"Bearer {api_key}"},
        )

    return send
