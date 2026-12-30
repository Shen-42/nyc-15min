import pytest

from rate_limit import WINDOW_SECONDS, MemoryCounter, RateLimited, RateLimiter, RedisCounter


class FakeClock:
    def __init__(self, now):
        self.now = now

    def __call__(self):
        return self.now


def test_retry_after_counts_down_to_the_next_minute():
    clock = FakeClock(1_000 * WINDOW_SECONDS + 15)  # 15 seconds into a minute
    limiter = RateLimiter(2, MemoryCounter(), clock)
    limiter.check("a")
    limiter.check("a")
    with pytest.raises(RateLimited) as err:
        limiter.check("a")
    assert err.value.retry_after == 45


def test_a_new_minute_starts_fresh():
    clock = FakeClock(1_000 * WINDOW_SECONDS + 59)
    limiter = RateLimiter(1, MemoryCounter(), clock)
    limiter.check("a")
    clock.now += 2  # the next minute
    limiter.check("a")


class FakeRedis:
    """Just enough of a Redis client for RedisCounter: a pipeline with incr and expire."""

    def __init__(self):
        self.values, self.expiry = {}, {}

    def pipeline(self):
        return FakePipeline(self)


class FakePipeline:
    def __init__(self, redis):
        self.redis, self.ops = redis, []

    def incr(self, key):
        self.ops.append(("incr", key))

    def expire(self, key, seconds):
        self.ops.append(("expire", key, seconds))

    def execute(self):
        results = []
        for op in self.ops:
            if op[0] == "incr":
                self.redis.values[op[1]] = self.redis.values.get(op[1], 0) + 1
                results.append(self.redis.values[op[1]])
            else:
                self.redis.expiry[op[1]] = op[2]
                results.append(True)
        return results


def test_redis_counter_counts_and_sets_an_expiry():
    redis = FakeRedis()
    limiter = RateLimiter(1, RedisCounter(redis), FakeClock(7 * WINDOW_SECONDS))
    limiter.check("a")
    with pytest.raises(RateLimited):
        limiter.check("a")
    assert list(redis.values.values()) == [2]
    assert list(redis.expiry.values()) == [WINDOW_SECONDS + 5]


def test_a_broken_counter_lets_searches_through():
    class Broken:
        def hit(self, key, window):
            raise ConnectionError("redis is down")

    RateLimiter(1, Broken()).check("a")  # no exception


def make_request(forwarded_for=None, **extra):
    from starlette.requests import Request

    headers = [(b"x-forwarded-for", forwarded_for.encode())] if forwarded_for else []
    headers += [(name.replace("_", "-").encode(), value.encode()) for name, value in extra.items()]
    return Request({"type": "http", "headers": headers, "client": ("127.0.0.1", 5000)})


def test_client_ip_cant_be_faked_with_a_header():
    from main import client_ip

    # Real lists from Render, October 2026: visitor, Cloudflare, Render.
    assert client_ip(make_request("146.70.201.49, 172.64.213.140, 10.30.185.5")) == "146.70.201.49"
    # A visitor who adds their own X-Forwarded-For still gets their real address.
    forged = "10.9.9.9,146.70.201.49, 104.23.160.236, 10.27.26.237"
    assert client_ip(make_request(forged)) == "146.70.201.49"
    assert client_ip(make_request("1.1.1.1, 2.2.2.2, " + forged)) == "146.70.201.49"
    # Locally there's no header: the connection's address.
    assert client_ip(make_request()) == "127.0.0.1"


def test_cf_connecting_ip_is_believed_only_with_the_proxy_secret(monkeypatch):
    import main

    via_render = "146.70.201.49, 172.64.213.140, 10.30.185.5"
    monkeypatch.setattr(main, "PROXY_SECRET", "s3cret")
    # Through api.nyc15min.com: Cloudflare's header, with the Transform Rule's secret.
    proxied = make_request(via_render, cf_connecting_ip="203.0.113.5", x_proxy_secret="s3cret")
    assert main.client_ip(proxied) == "203.0.113.5"
    # Straight to onrender.com with a made-up header: wrong or no secret.
    assert main.client_ip(make_request(via_render, cf_connecting_ip="1.2.3.4", x_proxy_secret="guess")) == "146.70.201.49"
    assert main.client_ip(make_request(via_render, cf_connecting_ip="1.2.3.4")) == "146.70.201.49"
    # No secret set on the server: the header is never believed.
    monkeypatch.setattr(main, "PROXY_SECRET", None)
    assert main.client_ip(proxied) == "146.70.201.49"


def test_ipv6_visitors_are_counted_by_network(monkeypatch):
    import main

    def seen(address):
        return main.client_ip(make_request(f"{address}, 172.64.213.140, 10.30.185.5"))

    # One visitor changing addresses within their own /64.
    assert seen("2001:db8:1:2::1") == seen("2001:db8:1:2:ffff:abcd:0:9")
    assert seen("2001:db8:1:2::1") != seen("2001:db8:1:3::1")  # someone else
    assert seen("::ffff:203.0.113.5") == "203.0.113.5"
    # The same through api.nyc15min.com.
    monkeypatch.setattr(main, "PROXY_SECRET", "s3cret")
    a, b = (main.client_ip(make_request(cf_connecting_ip=f"2001:db8:1:2::{i}", x_proxy_secret="s3cret")) for i in (1, 2))
    assert a == b


def test_changing_ipv6_addresses_doesnt_get_around_the_limit():
    from fastapi.testclient import TestClient

    import main

    browser = {"User-Agent": "Mozilla/5.0 (Macintosh) Chrome/140.0", "Accept-Language": "en-US"}
    client = TestClient(main.app, headers=browser)
    codes = [
        client.get("/api/nearest-node?lat=40.758&lng=-73.98", headers={"X-Forwarded-For": f"2001:db8:1:2::{i:x}, 172.64.213.140, 10.30.185.5"}).status_code
        for i in range(1, main.SEARCHES_PER_MINUTE * 2)
    ]
    assert 429 in codes
