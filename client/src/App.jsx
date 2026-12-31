import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { SLOW_REQUEST_MS, apiFetch } from "./api";
import { fetchArea } from "./area";
import ErrorBoundary from "./components/ErrorBoundary";
import { errorText, failureText, readScore, worthRetrying } from "./errors";
import AccountDialog from "./account/AccountDialog";
import AuthDialog from "./account/AuthDialog";
import { useAccount } from "./account/useAccount";
import { useAccountData } from "./account/useAccountData";
import MapPicture, { MapLoading } from "./components/MapPicture";
import MapView from "./components/MapView";
import ResultsPanel from "./components/ResultsPanel";
import { BOROUGHS, isInCityLimits } from "./data/city";
import { boroughNear } from "./data/land";
import { placeKey } from "./data/nearest";
import { useGrid } from "./data/useGrid";
import { useLand } from "./data/useLand";
import { loadMode, loadWeights, saveMode, saveWeights, weightsToQuery } from "./data/profiles";
import { pageAddress, readLink, shareLink } from "./data/link";
import { atQuery, formatHour, nycNow } from "./data/time";
import { addRecent, describeSpot, loadRecent } from "./data/recent";

// The map's code (MapLibre) is most of the site's script, and searching
// doesn't need it. So it's a download of its own, started when the map is
// first rendered (mapStarted, below), and the panel works meanwhile. Nothing
// the panel imports may import maplibre-gl.
const CityMap = lazy(() =>
  import("./components/CityMap").catch((cause) => {
    // Shown by the map's ErrorBoundary.
    throw Object.assign(new Error("The map couldn't be downloaded.", { cause }), { name: "MapDownloadError" });
  }),
);

// What counts as the visitor's first action, which starts the live map.
const FIRST_ACTS = ["pointermove", "pointerdown", "touchstart", "click", "wheel", "scroll", "keydown", "focusin"];

const MINUTES = 15;
const PICTURE_FADE_MS = 150; // as in map.css
// Wait this long after the last change to the needs form before re-scoring,
// so clicking through options sends one request, not five.
const RESCORE_DELAY_MS = 400;
// The same for the view and map position in the page's address.
const ADDRESS_DELAY_MS = 300;
// While the server can't be reached, check it again this often.
const HEALTH_RETRY_MS = 15_000;

// What the page was opened with: the address, and, after a reload during a
// shared visit, the shared settings kept with this page in the tab's history.
function readPage() {
  const link = readLink(window.location.search);
  return link.shared ? link : { ...link, ...window.history.state?.settings };
}

export default function App() {
  const [opened] = useState(readPage);
  const [serverDown, setServerDown] = useState(false);
  const [selectedPoint, setSelectedPoint] = useState(null);
  // status: "idle" | "loading" | "done"
  const [status, setStatus] = useState("idle");
  // The last successful search. Kept on screen while a new one loads.
  const [result, setResult] = useState(null);
  // { kind: "warn" | "error", text, retry? } or null. With retry, the
  // message shows a "Try again" button that calls it (card 14).
  const [lastMessage, setMessage] = useState(null);
  // The category highlighted on the map, and maybe one place in it, as
  // { category, place: its key (data/nearest.js) or null }. Or null.
  const [picked, setPicked] = useState(null);
  // On phones, where the bottom sheet sits: "hidden" (just its handle, so
  // the whole map shows), "peek" (title and score), or "open" (everything).
  const [sheet, setSheet] = useState("peek");
  // True while a request has taken long enough that the server is probably waking up.
  const [waking, setWaking] = useState(false);
  // The visitor's own settings. How much each kind of place matters (card 9)
  // and "walk" or "wheelchair" (card 11) are remembered by the browser. The
  // hour to check opening hours at (card 10), New York time, or null for any
  // time, isn't: "9 pm" means today's 9 pm.
  const [ownWeights, setOwnWeights] = useState(loadWeights);
  const [ownMode, setOwnMode] = useState(loadMode);
  const [ownHour, setOwnHour] = useState(null);
  // The settings of the shared link that was opened, with any changes made
  // since, or null. They're used in place of the visitor's own and never
  // saved: { weights, mode, hour, weekday }.
  const [shared, setShared] = useState(opened.shared);
  const [sharedChanged, setSharedChanged] = useState(false);
  // The link's settings as they arrived, for this page's entries in the tab's
  // history: { settings: { shared, damaged } }, or null.
  const linkState = useRef(opened.shared && { settings: { shared: opened.shared, damaged: opened.damaged } });
  // The settings in use.
  const settings = shared ?? { weights: ownWeights, mode: ownMode, hour: ownHour, weekday: null };
  const { weights, mode, hour, weekday } = settings;
  // What the map shows (card 12): "walk" (your walk), "heat" (score map), or "gaps".
  const [pickedView, setView] = useState(opened.view);
  // True once the map has failed. Then only your walk is left, without the
  // map's buttons. The address keeps the picked view, for a reload.
  const [mapFailed, setMapFailed] = useState(false);
  const view = mapFailed ? "walk" : pickedView;
  const message = mapFailed && lastMessage?.action?.needsMap ? { ...lastMessage, action: undefined } : lastMessage;
  const [gapCategory, setGapCategory] = useState(opened.gap ?? "grocery");
  // The part of the city in view ({ bounds, center, zoom }), and the borough at its
  // middle, which the score map and gap finder describe (card 15).
  const [mapView, setMapView] = useState(null);
  // The map position for the page's address: from a link, or once the map has moved.
  const [position, setPosition] = useState(opened.map);
  const { land, landError } = useLand(view !== "walk");
  // From the position alone, so a shared link names the same one. null until
  // the boroughs' outlines are here to tell.
  const center = (mapView ?? opened.map)?.center;
  const borough = useMemo(() => (land && center ? boroughNear(center, land) : null), [land, center]);
  const { grid, boroughGrid, gapCounts, gridError } = useGrid(view, mapView, borough);
  // Both can fail at once, as when offline. Then one press tries both again.
  const mapDataError =
    landError?.retry && gridError
      ? {
          ...landError,
          retry: () => {
            landError.retry();
            gridError.retry();
          },
        }
      : (landError ?? gridError);
  // Where the map should fit to when a borough is picked.
  const [fitTo, setFitTo] = useState(null);
  // Accounts (card 13): who is signed in, their saved places, and which
  // dialog is open.
  const account = useAccount();
  const saved = useAccountData({
    account,
    weights: ownWeights,
    mode: ownMode,
    setWeights: setOwnWeights,
    setMode: setOwnMode,
  });
  const [authOpen, setAuthOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  // Where the map should move to, e.g. when a saved place is picked.
  const [flyTo, setFlyTo] = useState(null);
  // The same for the back button, which returns to an exact position.
  const [restoreTo, setRestoreTo] = useState(null);
  // The home page opens with a still picture of the map (MapPicture.jsx). The
  // live map starts behind it, once and for good, at the visitor's first
  // action, or as soon as something needs it, such as a link to a spot.
  const [mapStarted, setMapStarted] = useState(false);
  if (
    !mapStarted &&
    (selectedPoint || opened.point || position || pickedView !== "walk" || flyTo || fitTo || restoreTo)
  ) {
    setMapStarted(true);
  }
  // True until the live map has drawn, "leaving" while the picture fades out
  // over it (map.css), then false. Never true for a link the picture doesn't show.
  const [pictured, setPictured] = useState(
    /** @type {boolean | "leaving"} */ (!opened.point && !opened.map && opened.view === "walk"),
  );
  useEffect(() => {
    if (pictured !== "leaving") return;
    const timer = setTimeout(() => setPictured(false), PICTURE_FADE_MS);
    return () => clearTimeout(timer);
  }, [pictured]);
  // A short note shown on the map at a spot that was turned away ("That's
  // in Central Park"), as well as in the panel: { point, text, key } or null.
  const [mapNote, setMapNote] = useState(null);
  // True while the browser looks up where the visitor is.
  const [locating, setLocating] = useState(false);
  // The last few spots looked at, for the address box (heuristic 6).
  const [recent, setRecent] = useState(loadRecent);
  // A name for the spot being searched, when it came with one (an address,
  // a saved place). Map clicks are named from what the search finds.
  const spotLabel = useRef(null);
  // Counts requests so a slow old response can't replace a newer one.
  const latestRequest = useRef(0);
  // The same for re-scores after the needs form changes.
  const latestRescore = useRef(0);
  const rescoreTimer = useRef(null);
  // The search that was still running when a re-score failed.
  const missedRescore = useRef(null);
  const addressTimer = useRef(null);
  // Read inside async code, where the state values could be stale.
  const resultRef = useRef(result);
  resultRef.current = result;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  useEffect(() => {
    if (mapStarted) return;
    const start = () => setMapStarted(true);
    const options = { capture: true, passive: true };
    for (const act of FIRST_ACTS) window.addEventListener(act, start, options);
    return () => {
      for (const act of FIRST_ACTS) window.removeEventListener(act, start, options);
    };
  }, [mapStarted]);
  // The map's buttons are gone. If one had focus, on to the message's button.
  useEffect(() => {
    if (mapFailed && document.activeElement === document.body)
      /** @type {HTMLElement | null} */ (document.querySelector(".map-wrap button"))?.focus();
  }, [mapFailed]);
  const place = { point: selectedPoint, view: pickedView, gap: gapCategory, map: position };
  const placeRef = useRef(place);
  placeRef.current = place;
  const pointRef = useRef(null);
  // Counts the searches the server has answered.
  const answers = useRef(0);
  const healthTimer = useRef(null);

  // Wake the server as soon as the page opens, so it's likely ready by the
  // time someone picks a spot. If that fails, it's checked again until it
  // works, so the message goes by itself. "Try again" does it at once.
  function checkHealth({ quietly = false } = {}) {
    clearTimeout(healthTimer.current);
    const before = answers.current;
    const failed = () => {
      // A search answered since then knows better than a check that failed.
      if (answers.current !== before) return;
      setServerDown(true);
      healthTimer.current = setTimeout(() => checkHealth({ quietly: true }), HEALTH_RETRY_MS);
    };
    if (!quietly) setServerDown(false);
    const slow = setTimeout(() => setWaking(true), SLOW_REQUEST_MS);
    apiFetch("/api/health")
      .then((res) => (res.ok ? setServerDown(false) : failed()))
      .catch(failed)
      .finally(() => {
        clearTimeout(slow);
        setWaking(false);
      });
  }

  function serverAnswered() {
    answers.current++;
    clearTimeout(healthTimer.current);
    setServerDown(false);
  }

  useEffect(() => {
    checkHealth();
    return () => clearTimeout(healthTimer.current);
  }, []);

  // Remember the visitor's own needs and way of getting around. Apart from
  // the re-scoring below, so changing a shared link's settings saves nothing.
  useEffect(() => saveWeights(ownWeights), [ownWeights]);
  useEffect(() => saveMode(ownMode), [ownMode]);

  // A change to a setting. During a shared visit, only for that visit.
  function changeSettings(change) {
    if (shared) {
      setShared({ ...shared, ...change });
      setSharedChanged(true);
      return;
    }
    if (change.weights) setOwnWeights(change.weights);
    if (change.mode) setOwnMode(change.mode);
    if ("hour" in change) setOwnHour(change.hour);
  }

  // "Use mine": back to the visitor's own settings.
  function useMine() {
    setShared(null);
    setSharedChanged(false);
    linkState.current = null;
    writeAddress();
  }

  // When the needs form changes, re-score the current spot.
  // Only the score and places are asked for again; the shaded area doesn't
  // depend on weights, so it stays as it is.
  // The same when the hour changes: opening hours don't change the area either.
  useEffect(() => {
    if (!pointRef.current) return;
    rescoreTimer.current = setTimeout(rescore, RESCORE_DELAY_MS);
    return () => clearTimeout(rescoreTimer.current);
  }, [weights, hour, weekday]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleMapMove(next) {
    setMapView(next);
    if (!next.first) setPosition({ center: next.center, zoom: next.zoom });
  }

  // The score map and gap finder explain themselves in the panel, so on
  // phones a hidden sheet comes up far enough to show that.
  function changeView(next) {
    setView(next);
    if (next === "walk") return;
    setPicked(null); // its markers are only on your walk
    setSheet((s) => (s === "hidden" ? "peek" : s));
  }

  // A category or place tapped in the panel. On phones the sheet moves out of
  // the way of its markers, if it has any and isn't being put back.
  function select(next) {
    const more = next && (next.category !== selection?.category || next.place);
    setPicked(next);
    if (!next) return;
    if (view !== "walk") setView("walk"); // where the markers are
    if (more && !mapFailed && openPlaces.some((p) => p.category === next.category)) setSheet("peek");
  }

  // From a category with nothing in reach to the gap finder for it, with the
  // spot in the middle and a few kilometers around it. Restored, not fitted, so
  // it stays in the middle while the panel grows on phones.
  function showGaps(category) {
    setGapCategory(category);
    changeView("gaps");
    setSheet("peek"); // it was open
    setRestoreTo({ map: { center: selectedPoint, zoom: 12.5 }, key: Date.now() });
  }

  function pickBorough(name) {
    const b = BOROUGHS.find((x) => x.name === name);
    setFitTo({ bounds: b.bounds, key: Date.now() });
  }

  // A new way of getting around changes the shaded area too, so search again in full.
  useEffect(() => {
    if (pointRef.current) findWalkingArea(pointRef.current);
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // lat, lng, minutes, and the mode: what both requests share.
  function baseQuery(point) {
    const how = settingsRef.current.mode === "wheelchair" ? "&mode=wheelchair" : "";
    return `lat=${point[0]}&lng=${point[1]}&minutes=${MINUTES}${how}`;
  }

  // The settings a score is made with, and the day, which goes on being its day
  // after midnight.
  function settingsToday() {
    return { ...settingsRef.current, weekday: settingsRef.current.weekday ?? nycNow().weekday };
  }

  function placesQuery(point) {
    const { weights, hour, weekday } = settingsRef.current;
    const at = hour === null ? "" : `&at=${atQuery(hour, weekday)}`;
    return `${baseQuery(point)}&weights=${weightsToQuery(weights)}${at}`;
  }

  // Clears the message first, so that its button gets focus if this fails too.
  function tryRescoreAgain() {
    setMessage(null);
    rescore();
  }

  async function rescore() {
    const point = pointRef.current;
    const searchId = latestRequest.current;
    const rescoreId = ++latestRescore.current;
    const used = settingsToday();
    const asked = placesQuery(point);
    // A new click, or a newer re-score, makes this one out of date.
    const current = () => searchId === latestRequest.current && rescoreId === latestRescore.current;
    // False if the latest search failed or is still running. It then speaks for
    // itself, so this one stays quiet.
    const hasScore = () => resultRef.current?.id === searchId;
    if (hasScore()) setStatus("loading");
    try {
      const res = await apiFetch(`/api/places?${asked}`).catch((err) => {
        if (hasScore()) throw err;
      });
      if (!current()) return;
      // The search's own message stays, with its button. If the search still
      // brings a score, it tries this again.
      if (!res || (!res.ok && !hasScore())) {
        missedRescore.current = searchId;
        return;
      }
      if (!res.ok) {
        const text = await errorText(res, `Couldn't update the score (error ${res.status}).`);
        const retry = worthRetrying(res.status) ? tryRescoreAgain : undefined;
        setMessage({ kind: retry ? "error" : "warn", text, retry });
        return;
      }
      const data = await readScore(res);
      if (!current()) return;
      // The latest search has no score to update: it failed, or is still
      // waiting with older settings. Search in full.
      if (!hasScore()) {
        findWalkingArea(point);
        return;
      }
      setMessage(null);
      setResult((r) =>
        r?.id === searchId
          ? { ...r, used, asked, places: data.amenities, score: data.score, barriers: data.barriers ?? [] }
          : r,
      );
    } catch (err) {
      if (current()) setMessage({ kind: "error", text: failureText(err), retry: tryRescoreAgain });
    } finally {
      if (current() && hasScore()) setStatus("done");
    }
  }

  async function findWalkingArea(point) {
    const requestId = ++latestRequest.current;
    latestRescore.current++; // a pending re-score is for the old spot
    clearTimeout(rescoreTimer.current); // and one still waiting would repeat this search
    pointRef.current = point;
    const query = baseQuery(point);
    const used = settingsToday();
    const asked = placesQuery(point);
    setStatus("loading");
    setMessage(null);
    const slow = setTimeout(() => {
      if (requestId === latestRequest.current) setWaking(true);
    }, SLOW_REQUEST_MS);

    // Two requests at once: the places and score come back quickly, and the
    // shaded area (slow to build on the free server) is drawn when it lands.
    // fetchArea tries the area twice before giving up (card 14).
    const areaRequest = fetchArea(query).then(
      (data) => ({ data }),
      () => ({ failed: true }),
    );

    try {
      const res = await apiFetch(`/api/places?${asked}`);
      if (requestId !== latestRequest.current) return;
      if (!res.ok) {
        // 422: the server turned the click away (water, a park, no path
        // nearby) and says why. 429: too many searches in a minute. Those
        // won't change by trying again; a server error might.
        if (res.status < 500) serverAnswered();
        const text = await errorText(res);
        const retry = worthRetrying(res.status) ? () => findWalkingArea(point) : undefined;
        // In a park or the water, or far from any street: offer a way out.
        const action =
          res.headers.get("X-Suggest") === "nearest-street"
            ? { label: "Use the nearest street", onClick: () => goToNearestStreet(point) }
            : undefined;
        setResult(null);
        setMessage({ kind: retry ? "error" : "warn", text, retry, action });
        if (!retry) setMapNote({ point, text, key: requestId });
        setStatus("done");
        return;
      }
      const data = await readScore(res);
      if (requestId !== latestRequest.current) return;
      // Show the score and places now. The old area is cleared so it never
      // sits under the new dot.
      setResult({
        id: requestId,
        used, // the settings it was scored with
        asked, // the whole query, for asking the same of another spot
        area: null,
        places: data.amenities,
        score: data.score,
        mode: data.mode ?? "walk",
        barriers: data.barriers ?? [],
        // True until the shaded area arrives or fails; the map shows a
        // pulsing ring at the spot meanwhile.
        areaPending: true,
      });
      serverAnswered();
      setStatus("done");
      // After the score is on screen, so that this can update it.
      if (missedRescore.current === requestId) rescoreTimer.current = setTimeout(rescore, 0);
      // Recent spots are saved in the browser, so a Share link's spot isn't one.
      if (!(opened.shared && String(point) === String(opened.point))) {
        setRecent((list) =>
          addRecent(list, {
            label: spotLabel.current ?? describeSpot(data.amenities, data.borough),
            lat: point[0],
            lng: point[1],
          }),
        );
      }
    } catch (err) {
      if (requestId !== latestRequest.current) return;
      // fetch() throws when the server can't be reached at all, or when the
      // request timed out; readScore when the answer has no score in it.
      setResult(null);
      setMessage({ kind: "error", text: failureText(err), retry: () => findWalkingArea(point) });
      setStatus("done");
      return;
    } finally {
      clearTimeout(slow);
      if (requestId === latestRequest.current) setWaking(false);
    }

    showArea(requestId, query, await areaRequest);
  }

  // Draws the shaded area when it arrives, or says it couldn't be drawn.
  // The score and places are already showing, so this is only a warning.
  /** @param {any} requestId @param {string} query @param {{ data?: any, failed?: boolean }} answer */
  function showArea(requestId, query, { data, failed }) {
    if (requestId !== latestRequest.current) return;
    setResult((current) => (current?.id === requestId ? { ...current, areaPending: !failed && !data } : current));
    if (failed) {
      setMessage({
        kind: "warn",
        text: "Couldn't draw the walking area. The score is still correct.",
        retry: () => {
          setMessage(null);
          fetchArea(query).then(
            (again) => showArea(requestId, query, { data: again }),
            () => showArea(requestId, query, { failed: true }),
          );
        },
      });
      return;
    }
    if (!data) return;
    setResult((current) =>
      current?.id === requestId
        ? { ...current, area: { type: "Feature", properties: {}, geometry: data.area }, areaPending: false }
        : current,
    );
  }

  function openSignIn() {
    account.setNotice(null);
    setAuthOpen(true);
  }

  function goToPlace(place) {
    const point = [place.lat, place.lng];
    setFlyTo({ point, key: Date.now() });
    // The map is about to leave its position, so the address starts without one.
    handleMapClick(point, { label: place.label ?? place.name ?? null, map: null });
  }

  // "Use the nearest street": after a click in a park or the water, search
  // from the nearest street point the server would accept.
  async function goToNearestStreet(point) {
    const before = latestRequest.current;
    // Another spot was picked, or this one left, while it was looking.
    const outdated = () => latestRequest.current !== before;
    setMessage({ kind: "warn", text: "Finding the nearest street…" });
    try {
      const res = await apiFetch(`/api/nearest-street?lat=${point[0]}&lng=${point[1]}`);
      const answer = res.ok ? await res.json() : await errorText(res);
      if (outdated()) return;
      if (!res.ok) return setMessage({ kind: "warn", text: answer });
      goToPlace({ lat: answer.lat, lng: answer.lng });
    } catch (err) {
      if (outdated()) return;
      setMessage({ kind: "error", text: failureText(err), retry: () => goToNearestStreet(point) });
    }
  }

  function handleMapClick(point, { label = null, map = position } = {}) {
    setView("walk"); // a click asks about one spot, so go back to your walk
    setSheet((s) => (s === "hidden" ? "peek" : s)); // and its score should show
    const inCity = isInCityLimits(point);
    // A click outside the city clears the spot, which needs its own entry to go back to.
    if (inCity || selectedPoint) {
      if (addressTimer.current) writeAddress(); // the entry being left gets its last view
      // An email link's sign-in may still wait here for Supabase to read it. It
      // moves to the new entry, so that only one holds it.
      const { pathname, search, hash } = window.location;
      if (hash) window.history.replaceState(window.history.state, "", pathname + search);
      const next = pageAddress(window.location, { point: inCity ? point : null, view: "walk", map });
      window.history.pushState(linkState.current, "", next + hash);
      setPosition(map);
    }
    searchFrom(point, label);
  }

  // A tap on the still picture. If the map was already asked to go elsewhere,
  // it's sent to the tapped spot instead, which the picture showed.
  function handlePictureClick(point) {
    if (!restoreTo && !flyTo && !fitTo) {
      handleMapClick(point, { map: null });
      return;
    }
    setFitTo(null); // CityMap would run it after flyTo
    goToPlace({ lat: point[0], lng: point[1] });
  }

  function searchFrom(point, label = null) {
    spotLabel.current = label;
    setPicked(null);
    setMapNote(null);
    // Rivers and bays inside the city go to the server too, which names them.
    if (isInCityLimits(point)) {
      setSelectedPoint(point);
      findWalkingArea(point);
    } else {
      clearSpot();
      const text = "That's outside NYC. Pick a spot in the city.";
      setMessage({
        kind: "warn",
        text,
        action: {
          label: "Go to Manhattan",
          needsMap: true,
          onClick: () => {
            setMessage(null);
            setMapNote(null);
            pickBorough("Manhattan");
          },
        },
      });
      setMapNote({ point, text, key: Date.now() });
    }
  }

  function clearSpot() {
    latestRequest.current++; // ignore any search still in flight
    clearTimeout(rescoreTimer.current); // and don't re-score a spot that's gone
    pointRef.current = null;
    setSelectedPoint(null);
    setResult(null);
    setStatus("idle");
    setMessage(null);
    setMapNote(null);
  }

  // The page's address says what's on screen (data/link.js), so a reload or a
  // bookmark brings it back, and the back button goes to the previous spot.
  // It never holds settings. A shared link's settings stay with the page in
  // the tab's history instead: a reload keeps them, but copying the address
  // doesn't pass them on.
  function writeAddress() {
    clearTimeout(addressTimer.current);
    addressTimer.current = null;
    const address = pageAddress(window.location, placeRef.current, { keepOthers: true });
    window.history.replaceState(linkState.current, "", address);
  }

  useEffect(() => {
    addressTimer.current = setTimeout(writeAddress, ADDRESS_DELAY_MS);
    return () => clearTimeout(addressTimer.current);
  }, [selectedPoint, pickedView, gapCategory, position]);

  // Opening a link: its view and position are already in place (useState
  // above, and start on the map), so only the spot is left to search. Its
  // settings leave the address at once.
  useEffect(() => {
    if (opened.shared) {
      const { point, view, gap, map } = opened;
      const address = pageAddress(window.location, { point, view, gap: gap ?? "grocery", map }, { keepOthers: true });
      window.history.replaceState(linkState.current, "", address);
    }
    if (opened.point) searchFrom(opened.point);

    // Back and forward: that entry's spot, view, and position, as they were.
    // The settings stay as they are.
    const onPop = () => {
      clearTimeout(addressTimer.current); // it was for the entry just left
      addressTimer.current = null;
      if (!linkState.current && window.history.state?.settings) window.history.replaceState(null, "");
      const { point, view, gap, map } = readLink(window.location.search);
      setView(view);
      if (view !== "walk") setPicked(null);
      setGapCategory(gap ?? "grocery");
      setPosition(map);
      setRestoreTo({ map, point, key: Date.now() });
      if (!point) clearSpot();
      else if (String(point) !== String(pointRef.current)) searchFrom(point);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A link that opens with what's on this screen, settings included.
  function getLink(includeWheelchair) {
    // The day the score on screen is for, which after midnight isn't today.
    const scored = result?.used.hour === hour ? result.used.weekday : null;
    return shareLink(
      window.location.origin + window.location.pathname,
      { ...settings, weekday: weekday ?? scored ?? nycNow().weekday, ...place, map: position ?? mapView },
      { includeWheelchair },
    );
  }

  // "Use my location": only for people inside the city.
  function locateMe() {
    setLocating(true);
    const before = latestRequest.current;
    // Another spot was picked, or this one left, while it was looking.
    const outdated = () => latestRequest.current !== before;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        if (outdated()) return;
        // Rounded to 4 decimals (about 10 m), so a shared link or the
        // server's log doesn't hold someone's exact location.
        const point = [position.coords.latitude, position.coords.longitude].map((x) => Math.round(x * 1e4) / 1e4);
        if (isInCityLimits(point)) goToPlace({ lat: point[0], lng: point[1] });
        else setMessage({ kind: "warn", text: "You're outside NYC. Search an address or pick a spot in the city." });
      },
      (err) => {
        setLocating(false);
        if (outdated()) return;
        setMessage({
          kind: "warn",
          text:
            err.code === err.PERMISSION_DENIED
              ? "Location is turned off for this site. Search an address instead."
              : "Couldn't find your location. Search an address instead.",
        });
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  // Closed places leave the map; the panel still lists them.
  const openPlaces = (result?.places ?? []).filter((p) => p.status !== "closed");
  // The settings behind the score on screen.
  const used = result?.used ?? settings;
  // What's picked. A place that a new time or way of getting around has
  // closed or put out of reach gives way to its category.
  const selection = picked && {
    ...picked,
    place: openPlaces.some((p) => placeKey(p) === picked.place) ? picked.place : null,
  };

  // Where the map is created: where the latest request made before it arrived
  // says, or the link.
  const [start = opened] = [restoreTo, flyTo, fitTo].filter(Boolean).sort((a, b) => b.key - a.key);

  // What the shading on the map is, once it's drawn.
  const areaLabel = result?.mode === "wheelchair" ? "15 minutes by wheelchair" : "15-minute walk";

  return (
    <div className="app">
      <ErrorBoundary name="panel" className="panel">
        <ResultsPanel
          status={status}
          result={result}
          areaLabel={areaLabel}
          message={message}
          serverDown={serverDown && status !== "loading" && !message?.retry} // else the search speaks for itself
          onRetryHealth={() => checkHealth()}
          waking={waking}
          places={result?.places ?? []}
          selection={selection}
          onSelect={select}
          sheet={sheet}
          onSheetChange={setSheet}
          weights={weights}
          onWeightsChange={(next) => changeSettings({ weights: next })}
          hour={hour}
          weekday={weekday}
          onTimeChange={(nextHour, nextWeekday) => changeSettings({ hour: nextHour, weekday: nextWeekday })}
          used={used}
          timeLabel={used.hour === null ? null : `${formatHour(used.hour)} on ${used.weekday}`}
          mode={mode}
          onModeChange={(next) => changeSettings({ mode: next })}
          shared={
            shared && {
              changed: sharedChanged,
              damaged: opened.damaged,
              walkingOnly: ownMode === "wheelchair" && mode !== "wheelchair",
            }
          }
          onUseMine={useMine}
          getLink={getLink}
          view={view}
          grid={grid}
          borough={borough}
          boroughGrid={boroughGrid}
          gapCounts={gapCounts}
          gridError={mapDataError}
          gapCategory={gapCategory}
          onGapCategory={setGapCategory}
          onShowGaps={mapFailed ? undefined : showGaps}
          selectedPoint={selectedPoint}
          account={account}
          savedPlaces={saved.places}
          savedPlacesError={saved.placesError}
          onSignIn={openSignIn}
          onOpenAccount={() => setAccountOpen(true)}
          onPlaceSaved={saved.addPlace}
          onGoToPlace={goToPlace}
          onRemovePlace={saved.removePlace}
          onPickAddress={goToPlace}
          onUseLocation={locateMe}
          locating={locating}
          recent={recent}
        />
      </ErrorBoundary>
      {account.enabled && (
        <>
          <AuthDialog
            open={authOpen || account.recovering}
            onClose={() => {
              setAuthOpen(false);
              account.endRecovery();
            }}
            signedIn={Boolean(account.session)}
            recovering={account.recovering}
            onRecovered={() => account.setNotice({ kind: "ok", text: "Password updated. You're signed in." })}
          />
          <AccountDialog
            open={accountOpen}
            onClose={() => setAccountOpen(false)}
            account={account}
            savedCount={saved.placesError ? null : saved.places.length}
            onDeleted={() => account.setNotice({ kind: "ok", text: "Your account and its data were deleted." })}
          />
        </>
      )}
      <main className="map-wrap" data-focus={selection?.category}>
        {!mapFailed && <MapView view={view} onChange={changeView} onPickBorough={pickBorough} />}
        <ErrorBoundary name="map" onError={() => setMapFailed(true)}>
          {/* The map's code is downloaded once the map has started. Until it arrives, a
            blank map of the same size and color, behind the picture if there is one,
            which says itself that the map is loading. */}
          <Suspense fallback={<div className="map">{!pictured && <MapLoading />}</div>}>
            {mapStarted && (
              <CityMap
                selectedPoint={selectedPoint}
                area={result?.area}
                areaKey={result?.id}
                // A pulsing ring at the spot until the shaded area is drawn.
                pending={status === "loading" || Boolean(result?.areaPending)}
                areaLabel={areaLabel}
                note={mapNote}
                onNoteClose={(key) => setMapNote((n) => (n?.key === key ? null : n))}
                places={openPlaces}
                selection={selection}
                barriers={result?.barriers ?? []}
                view={view}
                grid={grid}
                land={land}
                weights={weights}
                gapCategory={gapCategory}
                sheet={sheet}
                start={start}
                restore={restoreTo}
                flyTo={flyTo}
                fitTo={fitTo}
                onViewChange={handleMapMove}
                onDrawn={() => setPictured((p) => /** @type {boolean | "leaving"} */ (p && "leaving"))}
                onMapClick={handleMapClick}
              />
            )}
          </Suspense>
          {pictured && <MapPicture onPick={handlePictureClick} loading={mapStarted} leaving={pictured === "leaving"} />}
        </ErrorBoundary>
      </main>
    </div>
  );
}
