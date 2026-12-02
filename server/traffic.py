"""Bot-aware limits and traffic alerts. Works with rate_limit.py, which does
the per-minute counting.

- looks_like_bot: no User-Agent, a scripting tool's User-Agent, or no
  Accept-Language (every browser sends one). Googlebot and Bingbot are
  treated as normal visitors so the site's search ranking isn't hurt. Anyone
  can claim to be Googlebot, but that only gets them the limit every
  browser gets.
- Watchlist: addresses that hit the normal limit lately (they get the strict
  limit), and addresses that went over the strict limit (blocked for a while).
- TrafficMonitor: requests and 429s per minute. It sends a push notification
  through ntfy when either goes over its threshold or an address is blocked,
  at most once per alert type per cooldown.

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
    agent = (user_agent or "").lower()
    return not agent or not accept_language or any(name in agent for name in BOT_AGENTS)


class Watchlist:
    def __init__(self, recent_seconds, block_seconds, clock=time.time):
        self.recent_seconds = recent_seconds
        self.block_seconds = block_seconds
        self.clock = clock
        self.limited = {}  # address -> when it last hit the normal limit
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
        self.agents[user_agent or "(none)"] += 1
        self.paths[path] += 1
        if self.requests > self.max_requests:
            self.alert("traffic", f"High traffic: {self.requests} requests this minute")
        if self.limited > self.max_limited:
            self.alert("429s", f"Many refused requests: {self.limited} 429s this minute")

    def blocked(self, ip, user_agent, minutes):
        self.alert("block", f"Blocked {ip} for {minutes} minutes\nUser-Agent: {user_agent or '(none)'}")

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


def ntfy_sender(topic, token=None):
    """send(title, message) that posts to ntfy.sh/<topic> without holding up
    the request. Without a topic, alerts only go to the log.

    With an ntfy access token, ntfy.sh limits sends per account instead of
    per IP. Render's free instances share their outbound IP with other
    services, so without one ntfy can answer 429."""
    headers = {"Priority": "high", "Tags": "warning"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    # Each send logs its outcome, never the topic or the token: anyone with
    # the topic can read the alerts. httpx doesn't raise on a 4xx or 5xx, so
    # the status is logged too.
    def post(title, message):
        try:
            res = httpx.post(
                f"https://ntfy.sh/{topic}",
                content=message.encode(),
                headers={"Title": title, **headers},
                timeout=10,
            )
            print(f"ntfy {title!r}: HTTP {res.status_code}", flush=True)
        except Exception as err:
            # httpx can put the URL, and so the topic, in its messages.
            text = str(err).replace(topic, "<topic>")
            if token:
                text = text.replace(token, "<token>")
            print(f"ntfy {title!r} failed: {type(err).__name__}: {text}", flush=True)

    def send(title, message):
        print(f"ALERT {title}\n{message}", flush=True)
        if topic:
            threading.Thread(target=post, args=(title, message), daemon=True).start()
        else:
            print(f"ntfy {title!r} not sent: NTFY_TOPIC isn't set", flush=True)

    return send
