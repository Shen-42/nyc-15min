"""Tests for scripts/osm_source.py: choosing the source, and downloading the
extract once, with a local web server standing in for Geofabrik."""

import hashlib
import http.server
import sys
import threading
import types
from pathlib import Path

import pytest
from shapely.geometry import box

sys.path.insert(0, str(Path(__file__).parent / "scripts"))
import osm_source  # noqa: E402

EXTRACT = b"a day's map"


@pytest.fixture
def geofabrik(tmp_path, monkeypatch):
    """Like the real one, "latest" leads to a dated file with its own .md5.
    Yields the address, the list of what was asked for, and the .md5's text."""
    asked = []
    md5 = {"text": hashlib.md5(EXTRACT).hexdigest()}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            asked.append(self.path)
            if "latest" in self.path:
                self.send_response(302)
                self.send_header("Location", self.path.replace("latest", "270101"))
                self.end_headers()
                return
            self.send_response(200)
            self.end_headers()
            self.wfile.write(f"{md5['text']}  file\n".encode() if self.path.endswith(".md5") else EXTRACT)

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(osm_source, "CACHE", tmp_path / "cache")
    yield f"http://127.0.0.1:{server.server_port}/ny-latest.osm.pbf", asked, md5
    server.shutdown()


def test_the_extract_is_downloaded_once(geofabrik):
    url, asked, _ = geofabrik
    path = osm_source.get_extract(url)
    assert path.read_bytes() == EXTRACT
    assert asked == ["/ny-latest.osm.pbf", "/ny-270101.osm.pbf", "/ny-270101.osm.pbf.md5"]
    assert osm_source.get_extract(url) == path
    assert len(asked) == 3  # the second time, nothing was asked for


def test_a_broken_download_is_refused(geofabrik):
    url, _, md5 = geofabrik
    md5["text"] = "0" * 32
    with pytest.raises(SystemExit):
        osm_source.get_extract(url)
    assert list(osm_source.CACHE.iterdir()) == []


@pytest.mark.parametrize("value", [None, "", "overpass"])
def test_overpass_is_the_default(monkeypatch, value):
    """The monthly run sets nothing, or "overpass"."""
    monkeypatch.delenv("OSM_SOURCE", raising=False)
    if value is not None:
        monkeypatch.setenv("OSM_SOURCE", value)
    asked = []
    osmnx = types.SimpleNamespace(
        graph_from_polygon=lambda area, **options: asked.append(options) or "graph",
        features_from_polygon=lambda area, tags: asked.append(tags) or "features",
    )
    overpass = types.SimpleNamespace(download=lambda label, fetch, piece_m2=None: (label, fetch(), piece_m2))
    monkeypatch.setitem(sys.modules, "osmnx", osmnx)
    monkeypatch.setitem(sys.modules, "overpass", overpass)
    monkeypatch.setattr(osm_source, "get_extract", lambda: pytest.fail("used the extract"))

    assert osm_source.walk_graph(box(0, 0, 1, 1)) == ("walking graph", "graph", None)
    assert osm_source.features("coast", box(0, 0, 1, 1), {"natural": "coastline"}, 5) == ("coast", "features", 5)
    assert asked == [{"network_type": "walk", "retain_all": True, "truncate_by_edge": True}, {"natural": "coastline"}]


def test_a_misspelled_source_stops_the_script(monkeypatch):
    monkeypatch.setenv("OSM_SOURCE", "extrct")
    with pytest.raises(SystemExit):
        osm_source.use_extract()


# A lake made of two lines without tags, half in the area and half out; a shop
# in it; a shop and a path far away; and an outline all around the area.
MAP = """<osm version="0.6">
<node id="1" lat="0.4" lon="0.5"/><node id="2" lat="0.6" lon="0.5"/><node id="3" lat="0.5" lon="1.5"/>
<node id="4" lat="0.5" lon="0.4"><tag k="shop" v="grocery"/></node>
<node id="5" lat="5" lon="5"><tag k="shop" v="grocery"/></node>
<node id="6" lat="-9" lon="-9"/><node id="7" lat="9" lon="-9"/><node id="8" lat="9" lon="9"/><node id="9" lat="-9" lon="9"/>
<way id="1"><nd ref="1"/><nd ref="2"/></way>
<way id="2"><nd ref="2"/><nd ref="3"/><nd ref="1"/></way>
<way id="3"><nd ref="6"/><nd ref="7"/><nd ref="8"/><nd ref="9"/><nd ref="6"/><tag k="natural" v="water"/></way>
<relation id="1"><member type="way" ref="1" role="outer"/><member type="way" ref="2" role="outer"/>
<tag k="type" v="multipolygon"/><tag k="natural" v="water"/></relation>
</osm>"""


def test_cut_keeps_a_lake_whole(tmp_path, monkeypatch):
    """Needs osmium, so it runs where requirements-build.txt is installed, as in the refresh job."""
    osmium = pytest.importorskip("osmium")
    (tmp_path / "map.osm").write_text(MAP)
    monkeypatch.setattr(osm_source, "get_extract", lambda url=None: pytest.fail("needs no neighbor") if url else tmp_path / "map.osm")
    osm_source.cut(box(0, 0, 1, 1), tmp_path / "cut.osm", osmium.filter.TagFilter(("natural", "water"), ("shop", "grocery")))
    found = [(thing.type_str(), thing.id) for thing in osmium.FileProcessor(tmp_path / "cut.osm")]
    assert found == [("n", 1), ("n", 2), ("n", 3), ("n", 4), ("w", 1), ("w", 2), ("r", 1)]


def test_cut_takes_a_bays_other_shore_from_the_next_state(tmp_path, monkeypatch):
    """The same lake, with its second line only in a neighbor's file. Needs osmium, as above."""
    osmium = pytest.importorskip("osmium")
    other_shore = '<way id="2"><nd ref="2"/><nd ref="3"/><nd ref="1"/></way>\n'
    far_point = '<node id="3" lat="0.5" lon="1.5"/>'
    files = {
        osm_source.EXTRACT_URL: MAP.replace(other_shore, "").replace(far_point, ""),
        "one": '<osm version="0.6"><node id="10" lat="0" lon="2"><tag k="shop" v="grocery"/></node></osm>',
        "two": '<osm version="0.6"><node id="1" lat="0.4" lon="0.5"/><node id="2" lat="0.6" lon="0.5"/>' + far_point + other_shore + "</osm>",
    }

    def get_extract(url=osm_source.EXTRACT_URL):
        path = tmp_path / f"{list(files).index(url)}.osm"
        path.write_text(files[url])
        return path

    monkeypatch.setattr(osm_source, "get_extract", get_extract)
    monkeypatch.setattr(osm_source, "NEIGHBOR_URLS", ["one", "two"])
    osm_source.cut(box(0, 0, 1, 1), tmp_path / "cut.osm", osmium.filter.TagFilter(("natural", "water"), ("shop", "grocery")))
    found = {(thing.type_str(), thing.id) for thing in osmium.FileProcessor(tmp_path / "cut.osm")}
    assert found == {("n", 1), ("n", 2), ("n", 3), ("n", 4), ("w", 1), ("w", 2), ("r", 1)}
