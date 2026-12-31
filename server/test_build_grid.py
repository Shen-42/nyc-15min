import json
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).parent / "scripts"))
import build_grid  # noqa: E402

from graph import WalkGraph  # noqa: E402


def test_corners_with_an_unnamed_street_are_not_used_as_names(tmp_path, monkeypatch):
    corners = [
        [40.8, -73.88, "Ryawa Avenue", "Unnamed Street"],
        [40.8, -73.88, "Unnamed Street", "Ryawa Avenue"],
        [40.8, -73.88, "Ryawa Avenue", "Dead End"],
        [40.8, -73.881, "Ryawa Avenue", "Halleck Street"],
    ]
    (tmp_path / "ramps.json").write_text(json.dumps({"corners": corners}))
    monkeypatch.setattr(build_grid, "DATA", tmp_path)
    graph = SimpleNamespace(coords=[], streets={})
    assert build_grid.named_corners(graph) == [(40.8, -73.881, "Ryawa Avenue & Halleck Street")]


def test_every_lake_is_in_one_borough_s_file(tmp_path, monkeypatch):
    # Two boroughs side by side, split at -73.99, with one street.
    def box(south, west, north, east):
        return [[south, west], [south, east], [north, east], [north, west], [south, west]]

    boroughs = {"Bronx": [box(40.750, -74.000, 40.760, -73.990)], "Queens": [box(40.750, -73.990, 40.760, -73.980)]}
    lakes = {
        "inside": box(40.755, -73.998, 40.756, -73.997),
        "first point off the shore": box(40.7499, -73.985, 40.751, -73.984),
        "mostly in Queens, first point in the Bronx": box(40.757, -73.9901, 40.758, -73.988),
    }
    boroughs_file = tmp_path / "boroughs.json"
    boroughs_file.write_text(json.dumps({"boroughs": boroughs}))
    rings = [[[lng, lat] for lat, lng in ring] for ring in lakes.values()]
    water = [{"geometry": {"type": "Polygon", "coordinates": [ring]}} for ring in rings]
    (tmp_path / "water.json").write_text(json.dumps(water))
    (tmp_path / "parks.json").write_text("[]")
    (tmp_path / "amenities.json").write_text("[]")
    nodes = [[1, 40.755, -73.995], [2, 40.755, -73.985]]
    WalkGraph(nodes, [[1, 2, 844.0]]).save(tmp_path / "walk_graph.npz")
    monkeypatch.setattr(build_grid, "DATA", tmp_path)
    monkeypatch.setattr(build_grid, "BOROUGHS_FILE", boroughs_file)

    build_grid.main()

    in_files = {name: json.loads((tmp_path / f"grid-{name}.json").read_text())["water"] for name in ("bronx", "queens")}
    inside, off_shore, across = lakes.values()
    assert in_files == {"bronx": [inside], "queens": [off_shore, across]}
