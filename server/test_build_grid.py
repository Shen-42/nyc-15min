import json
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).parent / "scripts"))
import build_grid  # noqa: E402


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
