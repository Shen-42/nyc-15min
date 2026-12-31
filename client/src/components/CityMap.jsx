import { useEffect, useMemo, useRef, useState } from "react";
// MapLibre draws the base map from vector tiles (card 15) and everything on
// it, and handles dragging and zooming. It zooms smoothly and continuously,
// drawing each frame on the graphics card, instead of stretching a picture
// and redrawing once the zoom ends.
import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  NavigationControl,
  Popup,
  setWorkerUrl,
} from "maplibre-gl";
// MapLibre parses tiles in a web worker, which it looks for next to its own
// file. Vite bundles that file elsewhere, so give it the worker's address.
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

setWorkerUrl(maplibreWorkerUrl);
import { CITY_BOUNDS, CITY_CENTER, CITY_OUTLINE, CITY_ZOOM, OUTER_RING } from "../data/city";
import BarrierMarkers from "./BarrierMarkers";
import GridLayer from "./GridLayer";
import MapMarker, { MapContext, useMap, useMapEvent } from "./MapMarker";
import { CATEGORY_BY_ID } from "../data/categories";
import { cellScore, heatColor, hexToRgb, inPark, isGap } from "../data/grid";
import { smoothstep } from "../data/gridImage";
import { clearArea, clearMiddle } from "./clearArea";
import { MAX_ZOOM, MIN_ZOOM } from "../data/link";
import { placeKey } from "../data/nearest";
import { useMediaQuery } from "../hooks";
import PlaceMarkers from "./PlaceMarkers";

// The base map: Stadia Maps' "OSM Bright" style (green parks, blue water,
// colored roads) as vector tiles. Stadia sends the streets, parks, and labels
// as shapes and the browser draws them, so zooming redraws the map at once
// instead of waiting for new pictures of every level. One download also
// serves several zoom levels. Free for non-commercial use. The style names
// its own credit (Stadia Maps, OpenMapTiles, OpenStreetMap), which MapLibre
// shows in the corner.
//
// On the live site, Stadia allows requests by checking the site's domain
// (registered in the Stadia dashboard), so no key is needed. On localhost,
// requests without a key are heavily rate-limited, so a free key in
// client/.env.local (VITE_STADIA_API_KEY=...) is added when present.
// .env.local is not committed, so the key stays off GitHub.
const STADIA_KEY = import.meta.env.VITE_STADIA_API_KEY;
const STYLE_URL = "https://tiles.stadiamaps.com/styles/osm_bright.json" + (STADIA_KEY ? `?api_key=${STADIA_KEY}` : "");

// MapLibre takes [lng, lat]; the app's points are [lat, lng].
/** @type {(point: number[]) => [number, number]} */
const lngLat = ([lat, lng]) => [lng, lat];

// The gap finder's best spot: a star, a shape no other marker uses.
const STAR_HTML = '<span class="best-spot__shape" aria-hidden="true">★</span>';
// A ring that pulses at the clicked spot while its results load, so the
// map shows the click was heard. Animated in map.css (not with reduced motion).
const PENDING_HTML = '<span class="pending-spot__ring"></span>';

// The grey over everything outside the city: the whole world, with the
// city's outline cut out of it.
const MASK = {
  type: "Feature",
  properties: {},
  geometry: { type: "Polygon", coordinates: [OUTER_RING, ...CITY_OUTLINE].map((ring) => ring.map(lngLat)) },
};
const EMPTY = { type: "FeatureCollection", features: [] };

// The walk color, from styles/tokens.css, for the shapes MapLibre draws.
const walkColor = () => getComputedStyle(document.documentElement).getPropertyValue("--color-walk").trim();

const FIT_PADDING = 20;
// With no answer about the base map's style after this long, give up on it.
const STYLE_TIMEOUT_MS = 30_000;

// The box around a GeoJSON shape.
function boundsOf(feature) {
  const bounds = new LngLatBounds();
  const add = (coords) => (typeof coords[0] === "number" ? bounds.extend(coords) : coords.forEach(add));
  add(feature.geometry.coordinates);
  return bounds;
}

// Moves the map to a point, e.g. a saved place (card 13). key changes on
// every request, so picking the same place twice still moves the map.
function FlyTo({ target, skip, pinned }) {
  const map = useMap();
  useEffect(() => {
    if (!target || skip.includes(target)) return;
    pinned.current = null;
    map.flyTo({ center: lngLat(target.point), zoom: Math.max(map.getZoom(), 14), duration: 600 });
  }, [map, target, skip, pinned]);
  return null;
}

// When a new walking area arrives, makes sure all of it is in view: on
// phones, in the part of the map above the results sheet and below the map
// buttons. Moves only if part of it is hidden, so a click doesn't jolt a
// map that already shows the whole walk. A position that came with a link
// (pinned) stays, as long as the spot can be seen. So does a borough picked
// before the map was here, over the area that was already drawn (skipKey).
function FitArea({ area, areaKey, skipKey, point, sheet, pinned }) {
  const map = useMap();
  useEffect(() => {
    if (!area) return;
    const padding = areaPadding(map, sheet);
    if (!padding) return; // sheet open: little map to fit into
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    if (pinned.current && areaKey === skipKey) return;
    if (pinned.current && point) {
      const { x, y } = map.project(lngLat(point));
      if (x > 0 && x < width && y > padding.top && y < height - padding.bottom) return;
      pinned.current = null;
    }
    const bounds = boundsOf(area);
    const visible = new LngLatBounds(
      map.unproject([padding.left, height - padding.bottom]),
      map.unproject([width - padding.right, padding.top]),
    );
    if (visible.contains(bounds.getSouthWest()) && visible.contains(bounds.getNorthEast())) return;
    map.fitBounds(bounds, { padding, maxZoom: 15, duration: 600 });
  }, [map, areaKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// When a category or a place is picked in the panel, brings its markers and
// the spot into the clear part of the map. On phones, where picking one moves
// the sheet to peek, that goes for both. Elsewhere the map shows more, and
// only a picked place that's out of view moves it.
function FitSelection({ selection, places, point, pinned }) {
  const map = useMap();
  const { category, place } = selection;
  useEffect(() => {
    const phone = window.matchMedia("(max-width: 767px)").matches;
    const picked = places.filter((p) => (place ? placeKey(p) === place : p.category === category));
    const clear = clearArea(map, "peek");
    if (!picked.length || !point || !clear || (!phone && !place)) return;
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const spots = [point, ...picked.map((p) => [p.lat, p.lng])];
    const inView = spots.every((spot) => {
      const { x, y } = map.project(lngLat(spot));
      return (
        x >= SELECTION_MARGIN &&
        x <= width - SELECTION_MARGIN &&
        y >= clear.top + SELECTION_MARGIN &&
        y <= height - clear.bottom - SELECTION_MARGIN
      );
    });
    if (inView) return;
    pinned.current = null;
    const bounds = spots.reduce((box, spot) => box.extend(lngLat(spot)), new LngLatBounds());
    map.fitBounds(bounds, {
      padding: {
        top: clear.top + SELECTION_MARGIN,
        bottom: clear.bottom + SELECTION_MARGIN,
        left: SELECTION_MARGIN,
        right: SELECTION_MARGIN,
      },
      maxZoom: 16,
      duration: 600,
    });
  }, [map, category, place]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Room for a whole marker and its badge around the places that were picked.
const SELECTION_MARGIN = 28;

// The room to leave around a walking area, or null if there's too little map.
function areaPadding(map, sheet) {
  const clear = clearArea(map, sheet);
  return clear && { top: clear.top + 8, left: 16, right: 16, bottom: clear.bottom + 16 };
}

// Puts a link's position ({ center, zoom }) in the middle of the clear part
// of the map (clearArea.js), at once unless a duration is given.
function showPosition(map, { center, zoom }, duration = 0) {
  const [x, y] = clearMiddle(map);
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  map.easeTo({ center: lngLat(center), zoom, offset: [x - width / 2, y - height / 2], duration });
}

// Shows a borough with its middle where showPosition puts it, the point that
// names the borough in the panel. Not with fitBounds, which misses that point
// when the borough doesn't fit even at the smallest zoom.
function showBounds(map, corners, duration = 0) {
  const bounds = new LngLatBounds(...corners.map(lngLat));
  const fit = map.cameraForBounds(bounds, { padding: areaPadding(map, "peek") ?? FIT_PADDING });
  const { lat, lng } = bounds.getCenter();
  const position = { center: [lat, lng], zoom: Math.max(fit?.zoom ?? MIN_ZOOM, MIN_ZOOM) };
  showPosition(map, position, duration);
  return position;
}

// Goes back to a position from the browser's history, or to the spot if that
// entry has no position. On phones, the top of the sheet grows as results
// arrive, so a pinned position is put back in the middle each time it does,
// until the visitor moves the map.
function Restore({ target, skip, pinned }) {
  const map = useMap();
  useEffect(() => {
    if (!target || skip.includes(target)) return;
    pinned.current = target.map;
    if (target.map) showPosition(map, target.map);
    else if (target.point) map.easeTo({ center: lngLat(target.point), zoom: Math.max(map.getZoom(), 14), duration: 0 });
  }, [map, target, skip, pinned]);
  // MapLibre passes on the mouse, touch, or key event behind a visitor's move.
  useMapEvent("movestart", (e) => {
    if (e.originalEvent) pinned.current = null;
  });
  useEffect(() => {
    const peek = map.getContainer().closest(".app")?.querySelector(".panel__peek");
    if (!peek) return;
    const observer = new ResizeObserver(() => pinned.current && showPosition(map, pinned.current));
    observer.observe(peek);
    return () => observer.disconnect();
  }, [map, pinned]);
  return null;
}

// A small key for the shaded area (heuristic 2: say what the grey means): in
// the bottom left corner, where maps keep their legends. On phones the results
// sheet covers that corner, and the key is in the sheet (ResultsPanel.jsx).
function AreaKey({ label }) {
  const map = useMap();
  const phone = useMediaQuery("(max-width: 767px)");
  useEffect(() => {
    if (phone) return;
    const box = document.createElement("div");
    box.className = "maplibregl-ctrl map-key";
    box.innerHTML = '<span class="map-key__swatch" aria-hidden="true"></span><span class="map-key__label"></span>';
    box.querySelector(".map-key__label").textContent = `Shaded: ${label}`;
    const control = { onAdd: () => box, onRemove: () => box.remove() };
    map.addControl(control, "bottom-left");
    return () => map.removeControl(control);
  }, [map, label, phone]);
  return null;
}

// Moves the map to a borough picked in the panel (card 15).
function FitTo({ target, skip, pinned }) {
  const map = useMap();
  useEffect(() => {
    if (!target || skip.includes(target)) return;
    pinned.current = null;
    showBounds(map, target.bounds, 600);
  }, [map, target, skip, pinned]);
  return null;
}

// Tells the app what part of the city is in view, when the map stops moving
// and once at the start (first), so it can load the grid for those boroughs.
// The center is the middle of the part not under the sheet or the toolbar.
function ViewWatcher({ onViewChange }) {
  const map = useMap();
  const report = (first) => {
    const b = map.getBounds();
    const c = map.unproject(clearMiddle(map));
    onViewChange({
      bounds: [
        [b.getSouth(), b.getWest()],
        [b.getNorth(), b.getEast()],
      ],
      center: [c.lat, c.lng],
      zoom: map.getZoom(),
      first,
    });
  };
  useMapEvent("moveend", () => report(false));
  useEffect(() => report(true), [map]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Runs onMapClick with [lat, lng] whenever the map is clicked.
function ClickHandler({ onMapClick }) {
  useMapEvent("click", (e) => onMapClick([e.lngLat.lat, e.lngLat.lng]));
  return null;
}

// Your walk's shaded area and starting dot, drawn by MapLibre above the grey
// mask and below the markers. Empty when there's nothing to show.
function WalkShapes({ area, point }) {
  const map = useMap();
  useEffect(() => {
    const color = walkColor();
    map.addSource("walk-area", { type: "geojson", data: EMPTY });
    map.addLayer({
      id: "walk-area",
      type: "fill",
      source: "walk-area",
      paint: { "fill-color": color, "fill-opacity": 0.12 },
    });
    map.addLayer({
      id: "walk-area-edge",
      type: "line",
      source: "walk-area",
      paint: { "line-color": color, "line-width": 2 },
    });
    map.addSource("start-point", { type: "geojson", data: EMPTY });
    map.addLayer({
      id: "start-point",
      type: "circle",
      source: "start-point",
      paint: { "circle-radius": 8, "circle-color": color, "circle-stroke-color": "#fff", "circle-stroke-width": 3 },
    });
    return () => {
      for (const id of ["start-point", "walk-area-edge", "walk-area"]) map.removeLayer(id);
      map.removeSource("start-point");
      map.removeSource("walk-area");
    };
  }, [map]);
  useEffect(() => {
    map.getSource("walk-area").setData(area ?? EMPTY);
  }, [map, area]);
  useEffect(() => {
    map.getSource("start-point").setData(point ? { type: "Point", coordinates: lngLat(point) } : EMPTY);
  }, [map, point]);
  return null;
}

// Why a click was turned away, at the spot itself (the panel says it too).
// Closing it (✕, or a click elsewhere) clears it, unless a newer one has replaced it.
function Note({ note, onClose }) {
  const map = useMap();
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const popup = new Popup({ className: "map-note", maxWidth: "260px", focusAfterOpen: false })
      .setLngLat(lngLat(note.point))
      .setText(note.text)
      .addTo(map);
    const closed = () => {
      // The close button had focus and is gone: on to the map, not the page.
      if (document.activeElement === document.body) map.getCanvas().focus({ preventScroll: true });
      latest.current(note.key);
    };
    popup.on("close", closed);
    return () => {
      popup.off("close", closed);
      popup.remove();
    };
  }, [map, note]);
  return null;
}

// Colors for the markers come from styles/map.css, by class name.
/**
 * @param {{ start?: { map?: any, bounds?: any, point?: number[] }, onNoteClose?: (key: any) => void,
 *   onViewChange?: (view: any) => void, [prop: string]: any }} props
 */
export default function CityMap({
  selectedPoint,
  area,
  areaKey,
  places,
  selection = null,
  barriers = [],
  view = "walk",
  grid = null,
  land = null,
  weights,
  gapCategory,
  sheet = "peek",
  start = {},
  restore = null,
  flyTo = null,
  fitTo = null,
  pending = false,
  areaLabel = "15-minute walk",
  note = null,
  onNoteClose = () => {},
  onViewChange = () => {},
  // Called once the first view is drawn, maybe more than once.
  onDrawn = () => {},
  onMapClick,
}) {
  // The map, once its style has loaded; nothing is drawn on it before then.
  const container = useRef(null);
  const [map, setMap] = useState(null);
  // True if the base map's style couldn't be loaded.
  const [failed, setFailed] = useState(false);
  // The position a link asked for, until something else moves the map.
  const pinned = useRef(start.map);
  // Requests made before the map was here. start already covers the latest.
  const [skip] = useState([restore, flyTo, fitTo]);
  const [skipKey] = useState(start.bounds && area ? areaKey : null);
  useEffect(() => {
    const m = new MapLibreMap({
      container: container.current,
      style: STYLE_URL,
      // Where a link or an early search says, or Manhattan. Only read once.
      center: lngLat(start.point ?? CITY_CENTER),
      // MapLibre's zoom levels are one less than Leaflet's for the same view.
      zoom: start.point ? 14 : CITY_ZOOM,
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      maxBounds: /** @type {[[number, number], [number, number]]} */ (CITY_BOUNDS.map(lngLat)),
      // A flat map: no tilting or turning it with right-drag or two fingers.
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: false,
    });
    // Before the style loads, so no tiles are asked for anywhere else.
    if (start.map) showPosition(m, start.map);
    else if (start.bounds) pinned.current = showBounds(m, start.bounds); // the sheet is still growing
    else if (start.point && area && !pending && areaPadding(m, sheet)) {
      m.fitBounds(boundsOf(area), { padding: areaPadding(m, sheet), maxZoom: 15, duration: 0 });
    }
    m.touchZoomRotate.disableRotation();
    // Faster than MapLibre's defaults (1/450 for a mouse wheel, 1/100 for a
    // trackpad), which feel slow. A wheel notch zooms about 0.7 levels, near
    // the one level per notch of other map sites. A trackpad pinch scales
    // the map as far as the fingers spread: Chrome reports a pinch as
    // 100 × ln(scale), and 1/50 turns that back into the same scale.
    m.scrollZoom.setWheelZoomRate(1 / 70);
    m.scrollZoom.setZoomRate(1 / 50);
    // The credit in the top right corner, above the toolbar (map.css), so the
    // sheet on phones never covers it. Kept on one line, never folded into a button.
    m.addControl(new AttributionControl({ compact: false }), "top-right");
    m.addControl(new NavigationControl({ showCompass: false }), "top-left");
    // When the first tiles are drawn or have failed. One that never answers
    // holds "load" back for good, so there's a limit, from style.load on.
    let loaded = false;
    m.once("load", () => {
      loaded = true;
      onDrawn();
    });
    let drawnTimer;
    let styled = false;
    const timer = setTimeout(() => setFailed(true), STYLE_TIMEOUT_MS);
    m.on("error", ({ error }) => {
      console.error(error); // MapLibre stops logging once there is a listener
      // Nothing is drawn without the worker, and it can fail after the style is here.
      if (!styled || (!loaded && error.message.startsWith("Worker failed to load"))) setFailed(true);
    });
    // Not "load", which also waits for the first tiles: without them, clicks
    // and everything drawn over the map still work.
    m.once("style.load", () => {
      styled = true;
      clearTimeout(timer);
      drawnTimer = setTimeout(() => onDrawn(), STYLE_TIMEOUT_MS);
      m.addSource("outside-mask", { type: "geojson", data: MASK });
      m.addLayer({
        id: "outside-mask",
        type: "fill",
        source: "outside-mask",
        paint: { "fill-color": "#333", "fill-opacity": 0.35 },
      });
      m.addLayer({
        id: "outside-mask-edge",
        type: "line",
        source: "outside-mask",
        paint: { "line-color": "#666", "line-width": 1 },
      });
      setMap(m);
    });
    return () => {
      clearTimeout(timer);
      clearTimeout(drawnTimer);
      setMap(null);
      // After the shapes and markers on it have taken themselves off.
      queueMicrotask(() => m.remove());
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // What the score map or gap finder draws (card 12): a value for each grid
  // square of the boroughs loaded so far (card 15), and a color for each value. data/gridImage.js smooths the values
  // into a gradient. Park cells have no value, since nobody lives there.
  const layer = useMemo(() => {
    if (!grid || view === "walk") return null;
    const categories = grid.meta.categories;
    if (view === "heat") {
      // Parks have no value of their own (nobody lives there), and are
      // filled in from the blocks around them so the gradient has no holes.
      return {
        valueFor: (cell) => (inPark(cell, categories) ? null : cellScore(cell, categories, weights)),
        colorFor: (score) => [...heatColor(score), 1],
        sigma: 1.2,
        fill: true,
        blank: grid.water,
      };
    }
    // Gaps take their category's color, the same as its markers. The value
    // is the share of nearby cells that are gaps, so lone squares stay faint
    // and clusters show solid.
    const rgb = hexToRgb(getComputedStyle(document.documentElement).getPropertyValue(`--cat-${gapCategory}`).trim());
    // A gap in a park means nothing, so parks stay blank here.
    return {
      valueFor: (cell) => (inPark(cell, categories) ? null : isGap(cell, categories, gapCategory) ? 1 : 0),
      colorFor: (share) => (share < 0.1 ? null : [...rgb, 0.9 * smoothstep(0.1, 0.45, share)]),
      sigma: 0.9,
      blank: [...grid.parks, ...grid.water],
    };
  }, [grid, view, weights, gapCategory]);

  // Shown by the ErrorBoundary, like a map that couldn't be downloaded.
  if (failed) throw Object.assign(new Error("The base map couldn't be loaded."), { name: "MapDownloadError" });

  const walking = view === "walk";
  // Each loaded borough's best spot for a new place.
  const stars = view === "gaps" && grid ? grid.best[gapCategory] : [];

  return (
    <div ref={container} className="map">
      {map && (
        <MapContext.Provider value={map}>
          {layer && land && <GridLayer land={land.polygons} cells={grid.cells} meta={grid.meta} {...layer} />}

          {stars.map(({ borough, spot }) => (
            <MapMarker
              key={borough}
              position={[spot.lat, spot.lng]}
              className="best-spot"
              html={STAR_HTML}
              size={30}
              tooltipOffset={16}
              tooltip={`Best spot for a new ${CATEGORY_BY_ID[gapCategory].one}${spot.near ? `, near ${spot.near}` : ""}`}
            />
          ))}

          {/* Your walk's layers. Hidden in the score map and gap finder, which cover the whole city.
              The gap finder keeps the dot, so you can tell if the spot is in a gap. */}
          <WalkShapes area={walking ? area : null} point={view === "heat" ? null : selectedPoint} />
          {walking && <BarrierMarkers barriers={barriers} />}
          {walking && <PlaceMarkers places={places} chosen={selection?.place} />}

          {walking && selectedPoint && pending && (
            <MapMarker position={selectedPoint} className="pending-spot" html={PENDING_HTML} size={44} />
          )}
          {walking && area && <AreaKey label={areaLabel} />}
          {walking && (
            <FitArea
              area={area}
              areaKey={area ? areaKey : null}
              skipKey={skipKey}
              point={selectedPoint}
              sheet={sheet}
              pinned={pinned}
            />
          )}
          {/* After the area, so that a selection has the last word on where the map goes. */}
          {walking && selection && (
            <FitSelection selection={selection} places={places} point={selectedPoint} pinned={pinned} />
          )}

          {note && <Note key={note.key} note={note} onClose={onNoteClose} />}

          <Restore target={restore} skip={skip} pinned={pinned} />
          <FlyTo target={flyTo} skip={skip} pinned={pinned} />
          <FitTo target={fitTo} skip={skip} pinned={pinned} />
          <ViewWatcher onViewChange={onViewChange} />
          <ClickHandler
            onMapClick={(point) => {
              pinned.current = null;
              onMapClick(point);
            }}
          />
        </MapContext.Provider>
      )}
    </div>
  );
}
