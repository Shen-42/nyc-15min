import pytest


@pytest.fixture(autouse=True)
def fresh_limits():
    """Each test starts with no counts, flags, or blocks (main.py, traffic.py)."""
    import main

    main.rate_limiter.counter.clear()
    main.watchlist.clear()
    yield
    main.rate_limiter.counter.clear()
    main.watchlist.clear()
