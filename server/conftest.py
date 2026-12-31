import pytest


@pytest.fixture(autouse=True)
def fresh_limits(monkeypatch):
    """Each test starts with no counts, flags, or blocks (main.py, traffic.py).

    The limits count by the minute on the clock, so theirs stands still: a
    test that ran into the next minute would get a new allowance and fail."""
    import main

    for limiter in (main.rate_limiter, main.strict_limiter):
        monkeypatch.setattr(limiter, "clock", lambda: 60_000.0)
    main.rate_limiter.counter.clear()
    main.watchlist.clear()
    yield
    main.rate_limiter.counter.clear()
    main.watchlist.clear()
