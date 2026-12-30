from datetime import datetime

import pytest

from hours import NYC, parse_at, status_at

# Monday, October 26, 2026
MONDAY_10AM = datetime(2026, 10, 26, 10, 0, tzinfo=NYC)
MONDAY_11PM = datetime(2026, 10, 26, 23, 0, tzinfo=NYC)
SUNDAY_10AM = datetime(2026, 10, 25, 10, 0, tzinfo=NYC)


def shop(hours, category="grocery"):
    return {"category": category, "hours": hours}


def test_parse_at_reads_new_york_time():
    at = parse_at("2026-10-26T21:00")
    assert (at.hour, at.minute, at.tzinfo) == (21, 0, NYC)


@pytest.mark.parametrize("bad", ["9pm", "2026-10-26", "2026-13-01T10:00", "2026-10-26T25:00"])
def test_parse_at_rejects_other_formats(bad):
    with pytest.raises(ValueError):
        parse_at(bad)


def test_open_and_closed_by_time_and_day():
    hours = shop("Mo-Sa 08:00-22:00")
    assert status_at(hours, MONDAY_10AM) == "open"
    assert status_at(hours, MONDAY_11PM) == "closed"
    assert status_at(hours, SUNDAY_10AM) == "closed"


def test_open_all_night():
    assert status_at(shop("24/7"), MONDAY_11PM) == "open"


def test_no_hours_or_unreadable_hours_are_unknown():
    assert status_at({"category": "pharmacy"}, MONDAY_10AM) == "unknown"
    assert status_at(shop("whenever the owner feels like it"), MONDAY_10AM) == "unknown"


def test_subway_and_schools_are_always_counted():
    assert status_at({"category": "subway"}, MONDAY_11PM) == "open"
    assert status_at(shop("Mo-Fr 08:00-15:00", "school"), MONDAY_11PM) == "open"


def test_a_time_skipped_when_the_clocks_go_forward_is_an_hour_later():
    at = parse_at("2026-03-08T02:30")
    assert (at.hour, at.minute) == (3, 30)
    assert status_at(shop("Mo-Su 03:00-04:00"), at) == "open"
    assert parse_at("2026-03-08T01:30").hour == 1 and parse_at("2026-11-01T01:30").hour == 1


def test_the_last_hours_of_9999_are_refused_or_read_but_never_crash():
    with pytest.raises(ValueError):
        parse_at("9999-12-31T23:59")


def test_sunset_is_new_yorks():
    park = shop("sunrise-sunset", "park")
    assert status_at(park, parse_at("2026-12-30T16:00")) == "open"
    assert status_at(park, parse_at("2026-12-30T18:00")) == "closed"  # sunset is about 4:40 pm
    assert status_at(park, parse_at("2026-06-30T20:00")) == "open"  # and about 8:30 pm in June


def test_public_holidays_are_the_united_states():
    hours = shop("Mo-Su 07:00-22:00; PH closed")
    assert status_at(hours, parse_at("2027-01-01T12:00")) == "closed"
    assert status_at(hours, parse_at("2027-01-02T12:00")) == "open"
