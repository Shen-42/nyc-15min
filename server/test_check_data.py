"""Tests for scripts/check_data.py's check of the named rivers and bays."""

import json
import sys
from pathlib import Path

import pytest
from shapely.geometry import box, mapping

sys.path.insert(0, str(Path(__file__).parent / "scripts"))
import check_data  # noqa: E402

BAY = box(-74.1, 40.5, -74.0, 40.6)  # about 93 km²
HALF_A_BAY = box(-74.1, 40.5, -74.05, 40.6)
COVE = box(-73.97, 40.77, -73.9699, 40.7701)
RIVER_LINE = box(-74.0, 40.7, -73.9, 40.8).boundary


@pytest.fixture
def check(tmp_path, monkeypatch):
    """Runs the script twice, as the refresh does: before the rebuild with one
    waterways.json, and after it with another. Returns its exit code."""
    monkeypatch.setattr(check_data, "DATA", tmp_path)
    monkeypatch.setattr(check_data, "current_counts", lambda: {"parks": 10})
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)

    def save(areas, without=None):
        items = [{"name": name, "kind": "area", "geometry": mapping(shape)} for name, shape in areas]
        items += [{"name": name, "kind": "river", "geometry": mapping(RIVER_LINE)}
                  for name in ("Hudson River", "East River", "East River") if name != without]
        if without != "Jamaica Bay":
            items.append({"name": "Jamaica Bay", "kind": "label", "geometry": mapping(BAY.centroid)})
        # A bay's label point or a river's line isn't an outline.
        items.append({"name": "Upper Bay", "kind": "channel", "geometry": mapping(RIVER_LINE)})
        (tmp_path / "waterways.json").write_text(json.dumps(items))

    def run(*args):
        monkeypatch.setattr(sys, "argv", ["check_data.py", *args])
        check_data.main()

    def before_and_after(before, after, without=None):
        save(before)
        run("--snapshot", str(tmp_path / "before.json"))
        save(after, without)
        with pytest.raises(SystemExit) as end:
            run("--compare", str(tmp_path / "before.json"))
        return end.value.code

    return before_and_after


def test_the_same_bays_pass(check):
    assert check([("Upper Bay", BAY), ("Cove", COVE)], [("Upper Bay", BAY), ("Cove", COVE)]) == 0


def test_a_missing_bay_fails_and_is_named(check, capsys):
    assert check([("Upper Bay", BAY)], []) == 1
    assert "Upper Bay went from 93.2 to 0.0 km²" in capsys.readouterr().out


def test_half_a_bay_fails(check):
    assert check([("Upper Bay", BAY)], [("Upper Bay", HALF_A_BAY)]) == 1


def test_a_slightly_smaller_bay_passes(check):
    assert check([("Upper Bay", BAY)], [("Upper Bay", box(-74.1, 40.5, -74.01, 40.6))]) == 0


def test_a_bay_in_two_pieces_counts_as_one(check):
    other_half = BAY.difference(HALF_A_BAY)
    assert check([("Upper Bay", BAY)], [("Upper Bay", HALF_A_BAY), ("Upper Bay", other_half)]) == 0


def test_a_new_bay_or_a_lost_cove_passes(check):
    assert check([("Upper Bay", BAY), ("Cove", COVE)], [("Upper Bay", BAY), ("New Bay", BAY)]) == 0


@pytest.mark.parametrize("name", ["Hudson River", "East River", "Jamaica Bay"])
def test_a_missing_river_line_or_label_fails_and_is_named(check, capsys, name):
    assert check([("Upper Bay", BAY)], [("Upper Bay", BAY)], without=name) == 1
    assert f"{name} is missing." in capsys.readouterr().out
