"""Where the data scripts get OpenStreetMap data: Overpass or a daily extract.

Overpass is the default (see overpass.py). With OSM_SOURCE=extract, the
scripts read Geofabrik's daily extract of New York State instead, one file of
about 500 MB, so they don't wait for a busy server:

    OSM_SOURCE=extract python scripts/build_graph.py

The extract is downloaded once into ./cache and used from there by every
script and every later run. Delete it to get a newer one.

walk_graph() and features() give the same thing from either source. For the
extract, osmium first cuts out what Overpass would have answered (cut()), and
OSMnx reads that as XML.

Upper and Lower New York Bay and Newark Bay have part of their shore in New
Jersey, and Long Island Sound in Connecticut. New York's file doesn't have
those lines, and OSMnx leaves out an outline with a gap. So cut() takes them
from those two states' files, about 390 MB more. Delete all three files
together: a shore from two different days may not join up.
"""

import hashlib
import os
import sys
import tempfile
import urllib.request
from pathlib import Path

import shapely

GEOFABRIK = "https://download.geofabrik.de/north-america/us/"
EXTRACT_URL = GEOFABRIK + "new-york-latest.osm.pbf"
NEIGHBOR_URLS = [GEOFABRIK + "new-jersey-latest.osm.pbf", GEOFABRIK + "connecticut-latest.osm.pbf"]
CACHE = Path("cache")  # OSMnx keeps its downloads here too
# OSMnx downloads streets this far around the area, so that corners at its
# edge are still corners when it simplifies the graph (graph_from_polygon).
BUFFER_M = 500


def use_extract():
    source = os.environ.get("OSM_SOURCE") or "overpass"
    if source not in ("overpass", "extract"):
        sys.exit(f"OSM_SOURCE is {source}. It can be overpass or extract.")
    return source == "extract"


def get_extract(url=EXTRACT_URL):
    """The extract's path, downloaded first if it isn't in ./cache yet.

    It's asked for only once: the file is big and the server is free for all."""
    path = CACHE / url.split("/")[-1]
    if path.exists():
        print(f"Using the extract in {path}. Delete it to get a newer one.")
        return path
    print(f"Downloading {url}...")
    CACHE.mkdir(exist_ok=True)
    partial = path.with_name(path.name + ".part")
    with open_url(url) as response, open(partial, "wb") as out:
        while block := response.read(1 << 20):
            out.write(block)
        dated_url = response.url  # "latest" leads to the newest day's file
    with open_url(dated_url + ".md5") as response:
        expected = response.read().decode().split()[0]
    with open(partial, "rb") as f:
        if hashlib.file_digest(f, "md5").hexdigest() != expected:
            partial.unlink()
            sys.exit(f"{dated_url} doesn't match its .md5 file. Not using it.")
    os.replace(partial, path)
    print(f"Saved {dated_url.split('/')[-1]} to {path}")
    return path


def open_url(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "osm-extract-download"}), timeout=120)


def cut(area, xml_file, *filters):
    """Write what Overpass would answer for the area: everything that passes
    the filters and touches it, with all its points and, for a lake or park
    made of several lines, all its lines, also those outside the area.

    OSMnx asks Overpass for the area's convex hull, so this does too."""
    import osmium

    extract = get_extract()
    hull = area.convex_hull
    shapely.prepare(hull)
    wkb = osmium.geom.WKBFactory()
    every_point = osmium.geom.use_nodes.ALL

    def in_area(*filters):
        """(type, number) of each point and line that touches the hull. Like
        Overpass, it takes an outline as a line: one that goes all around
        the hull without touching it doesn't count."""
        things = osmium.FileProcessor(extract).with_locations()
        for f in filters:
            things.with_filter(f)
        names, shapes = [], []
        for thing in things:
            if thing.is_node():
                shapes.append(wkb.create_point(thing))
            elif thing.is_way() and len(thing.nodes) > 1:
                shapes.append(wkb.create_linestring(thing, every_point))
            else:
                continue
            names.append((thing.type_str(), thing.id))
        return {name for name, touches in zip(names, hull.intersects(shapely.from_wkb(shapes))) if touches}

    found = osmium.IdTracker()
    for kind, number in in_area(*filters):
        found.add_node(number) if kind == "n" else found.add_way(number)

    # A relation, a shape made of several lines, has no points of its own, and
    # its lines often have no tags. It counts if one of its lines touches.
    relations = osmium.FileProcessor(extract, osmium.osm.RELATION)
    for f in filters:
        relations.with_filter(f)
    parts = osmium.IdTracker()
    for relation in relations:
        parts.add_references(relation)
    near = in_area(parts.id_filter())
    lines = set()
    for relation in relations:
        if any((part.type, part.ref) in near for part in relation.members):
            found.add_relation(relation.id)
            found.add_references(relation)
            lines.update(part.ref for part in relation.members if part.type == "w")

    # The lines this file lacks are in another state's.
    lines.difference_update(way.id for way in osmium.FileProcessor(extract, osmium.osm.WAY).with_filter(found.id_filter()))
    elsewhere = osmium.IdTracker()
    for number in lines:
        elsewhere.add_way(number)
    neighbors = [get_extract(url) for url in NEIGHBOR_URLS] if lines else []

    # Everything keeps its tags: OSMnx needs them to tell an area from a line.
    found.complete_backward_references(extract)
    for neighbor in neighbors:
        elsewhere.complete_backward_references(neighbor)
    with osmium.SimpleWriter(osmium.io.File(xml_file, "osm,add_metadata=false")) as out:
        osmium.apply(extract, found.id_filter(), out)
        for neighbor in neighbors:
            osmium.apply(neighbor, elsewhere.id_filter(), out)


class WalkFilter:
    """Lets osmium pass the streets and paths OSMnx asks Overpass for, by OSMnx's own rules."""

    def way(self, way):
        from osmnx import _overpass

        return not _overpass._network_filter_matches("walk", dict(way.tags))  # True means leave it out


def walk_graph(area):
    """OSMnx's walking graph of the area."""
    import osmnx as ox

    if not use_extract():
        import overpass

        return overpass.download("walking graph", lambda: ox.graph_from_polygon(
            area,
            network_type="walk",
            retain_all=True,  # keep islands with no walking link, such as Governors Island
            truncate_by_edge=True,
        ))

    import networkx as nx
    import osmium

    # graph_from_xml takes every line in the file and cuts nothing off. So do
    # what graph_from_polygon does around it, in the same order.
    projected, crs = ox.projection.project_geometry(area)
    wide_area, _ = ox.projection.project_geometry(projected.buffer(BUFFER_M), crs=crs, to_latlong=True)
    with tempfile.TemporaryDirectory() as folder:
        xml_file = Path(folder) / "streets.osm"
        cut(wide_area, xml_file, osmium.filter.EntityFilter(osmium.osm.WAY), osmium.filter.KeyFilter("highway"), WalkFilter())
        G = ox.graph_from_xml(xml_file, bidirectional=True, simplify=False, retain_all=True)
    G = ox.truncate.truncate_graph_polygon(G, wide_area, truncate_by_edge=True)
    wide = ox.simplify_graph(G)
    G = ox.truncate.truncate_graph_polygon(wide, area, truncate_by_edge=True)
    nx.set_node_attributes(G, ox.stats.count_streets_per_node(wide, nodes=G.nodes), "street_count")
    return G


def features(label, area, tags, piece_m2=None):
    """Everything in the area with any of the tags, as OSMnx's GeoDataFrame.
    label and piece_m2 are for Overpass (see overpass.download)."""
    import osmnx as ox

    if not use_extract():
        import overpass

        return overpass.download(label, lambda: ox.features_from_polygon(area, tags=tags), piece_m2)

    import osmium

    pairs = [(key, value) for key, values in tags.items() for value in ([values] if isinstance(values, str) else values)]
    with tempfile.TemporaryDirectory() as folder:
        xml_file = Path(folder) / "features.osm"
        cut(area, xml_file, osmium.filter.TagFilter(*pairs))
        return ox.features_from_xml(xml_file, polygon=area, tags=tags)
