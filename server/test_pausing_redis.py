import pytest

from pausing_redis import PAUSE_S, PausingRedis, RedisPaused
from rate_limit import RateLimiter, RedisCounter
from shared_cache import SharedCache
from test_rate_limit import FakeRedis
from usage import RedisUsage, Usage


class HangingRedis(FakeRedis):
    """Each call that gets through costs half a second in real life, so they're counted."""

    calls = 0
    hangs = True

    def get(self, key):
        self.calls += 1
        if self.hangs:
            raise TimeoutError("Timeout reading from socket")

    def hgetall(self, key):
        self.get(key)
        return {}

    def pipeline(self):
        pipe = super().pipeline()
        send = pipe.execute
        pipe.execute = lambda: (self.get("pipeline"), send())[1]
        return pipe


@pytest.fixture
def redis():
    redis = HangingRedis()
    redis.now = 100.0
    redis.pausing = PausingRedis(redis, (TimeoutError, ConnectionError), clock=lambda: redis.now)
    return redis


def test_one_search_waits_for_a_redis_that_hangs_not_every_call(redis):
    """F12 in chaos/FAULTS.md: each call waited its half second, on every search."""
    RateLimiter(30, RedisCounter(redis.pausing)).check("203.0.113.7")
    cache = SharedCache(redis.pausing, "v1")
    assert cache.get("spot") is None
    cache.set("spot", {})
    Usage(RedisUsage(redis.pausing)).recent()
    assert redis.calls == 1


def test_redis_is_tried_again_by_one_request_then_used(redis):
    with pytest.raises(TimeoutError):
        redis.pausing.get("a")
    redis.now += PAUSE_S
    with pytest.raises(TimeoutError):
        redis.pausing.get("a")
    with pytest.raises(RedisPaused):
        redis.pausing.get("a")
    redis.now += PAUSE_S
    redis.hangs = False
    for _ in range(3):
        redis.pausing.get("a")
    assert redis.calls == 5


def test_other_requests_dont_wait_while_one_tries_again(redis):
    with pytest.raises(TimeoutError):
        redis.pausing.get("a")
    redis.now += PAUSE_S

    def second_request_meanwhile(key):
        with pytest.raises(RedisPaused):
            redis.pausing.get("b")

    redis.get = second_request_meanwhile
    redis.pausing.get("a")


def test_an_error_from_a_redis_that_answers_pauses_nothing(redis):
    def refuse(key):
        raise ValueError("WRONGTYPE")

    redis.get = refuse
    for _ in range(2):
        with pytest.raises(ValueError):
            redis.pausing.get("a")
