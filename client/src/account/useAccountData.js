import { useEffect, useRef, useState } from "react";
import { CATEGORIES } from "../data/categories";
import { worthRetrying } from "../errors";
import { errorText } from "./errors";

// Wait this long after the last change to "Your needs" before saving it.
const PROFILE_SAVE_DELAY_MS = 800;
// Wait this long before trying something that failed again.
const RETRY_MS = 15_000;
const NOT_SAVED = { kind: "warn", text: "Couldn't save your needs. They'll be saved once saving works again." };
const CHANGED_ELSEWHERE = {
  kind: "warn",
  text: "Your needs were changed in another tab or device. Showing the latest.",
};

// A change to the needs that isn't saved yet, for after a reload: { userId,
// needs, version: the one it started from, sent: saves that may have worked }.
const UNSAVED_KEY = "nyc15min.unsaved";

function loadUnsaved(userId) {
  try {
    const unsaved = JSON.parse(localStorage.getItem(UNSAVED_KEY));
    return unsaved?.userId === userId ? unsaved : null;
  } catch {
    return null;
  }
}

function keepUnsaved(unsaved) {
  try {
    if (unsaved) localStorage.setItem(UNSAVED_KEY, JSON.stringify(unsaved));
    else localStorage.removeItem(UNSAVED_KEY);
  } catch {
    // Storage is blocked: a reload loses the change.
  }
}

// Turned away, so nothing was saved. 409 has its own answer, and 408 isn't clear.
const refused = (status) => status >= 400 && status < 500 && status !== 408 && status !== 409;

// How long to wait after this answer, at least RETRY_MS. After a 429, asking
// sooner than the server says can get the whole address blocked (server/main.py).
const retryWait = (res) =>
  Math.max(RETRY_MS, (res?.status === 429 && Number(res.headers.get("Retry-After")) * 1000) || 0);

// The same needs in a stable form, to tell whether they changed.
const needsKey = (weights, mode) => `${CATEGORIES.map((c) => weights[c.id]).join(",")}:${mode}`;

// The signed-in person's saved places and needs profile (card 13).
//
// On sign-in, both are loaded. A saved profile replaces this browser's
// settings; with none saved yet, this browser's settings become the profile.
// After that, every change is saved, tagged with the version it started
// from. If another tab or device saved in between, the server refuses the
// save and sends the latest profile, which is shown instead with a notice.
// A change that a reload cut off is saved after it, by the same rule.
export function useAccountData({ account, weights, mode, setWeights, setMode }) {
  const [places, setPlaces] = useState([]);
  const [placesError, setPlacesError] = useState(false);
  const [ready, setReady] = useState(false);
  // Bumped to try a save that failed again.
  const [saveAttempt, setSaveAttempt] = useState(0);
  const version = useRef(0);
  const synced = useRef(null);
  // Saves this tab sent that got no clear answer, or none yet. One of them may have worked.
  const unanswered = useRef(new Set());
  // The save on its way, or null. The next one waits for it, to start from its version.
  const sending = useRef(null);
  // Counts sign-ins, and the times the account's needs replaced the ones here.
  // What was started before either is out of date.
  const signIns = useRef(0);
  const applied = useRef(0);
  // Read inside async code, where the values could be stale.
  const needs = useRef(null);
  needs.current = needsKey(weights, mode);
  const userId = account.session?.user?.id;
  const signedIn = useRef(null);
  signedIn.current = userId;
  const { authFetch, setNotice } = account;

  function apply(profile) {
    applied.current += 1;
    unanswered.current.clear();
    version.current = profile.version;
    synced.current = needsKey(profile.weights, profile.mode);
    setWeights(profile.weights);
    setMode(profile.mode);
  }

  useEffect(() => {
    setReady(false);
    setPlaces([]);
    setPlacesError(false);
    version.current = 0;
    synced.current = null;
    unanswered.current.clear();
    sending.current = null;
    signIns.current += 1;
    if (!userId) return;
    let current = true;
    let timer = null;
    const atSignIn = needs.current;

    async function loadPlaces() {
      const res = await authFetch("/api/saved-places");
      if (res.status === 429) throw res;
      const { places: loaded } = await res.json();
      if (!Array.isArray(loaded)) throw new Error("no places in the answer");
      if (!current) return;
      setPlaces(loaded);
      setPlacesError(false);
    }

    async function loadProfile() {
      const res = await authFetch("/api/profile");
      if (res.status === 429) throw res;
      const { profile } = await res.json();
      if (profile === undefined) throw new Error("no profile in the answer");
      if (!current) return;
      const theirs = profile && needsKey(profile.weights, profile.mode);
      const unsaved = loadUnsaved(userId);
      for (const key of unsaved?.sent ?? []) unanswered.current.add(key);
      // Other needs here than the ones left unsaved may be someone else's.
      const cutOff = unsaved?.needs === needs.current && unsaved.needs !== theirs;
      // A save from here made the very next version. Any later one is another device's, even with the same needs.
      const savedFromHere = unsaved?.sent.includes(theirs) && profile?.version === unsaved.version + 1;
      const cutOffIsNewer = cutOff && (unsaved.version === profile?.version || savedFromHere);
      if (profile && (needs.current !== atSignIn || cutOffIsNewer)) {
        // Changed while the saved ones couldn't be loaded, or before a reload: the change is newer, so it's saved over them.
        version.current = profile.version;
        synced.current = theirs;
      } else if (profile) {
        apply(profile);
        if (cutOff) setNotice(CHANGED_ELSEWHERE);
      }
      setReady(true);
    }

    // What fails (offline, server asleep, Supabase down) is tried again until
    // it works. Until then, this browser's settings stay.
    async function load(parts) {
      const results = await Promise.allSettled(parts.map((part) => part()));
      if (!current) return;
      const failed = parts.filter((_, i) => results[i].status === "rejected");
      if (failed.includes(loadPlaces)) setPlacesError(true);
      if (failed.length)
        timer = setTimeout(
          () => load(failed),
          Math.max(...results.map((r) => retryWait(/** @type {PromiseRejectedResult} */ (r).reason))),
        );
    }
    load([loadPlaces, loadProfile]);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready) return;
    // Changed back while a save was unanswered: that one may have worked, so this is saved too.
    if (needsKey(weights, mode) === synced.current && !unanswered.current.size) {
      keepUnsaved(null);
      return;
    }
    const keep = () =>
      keepUnsaved({ userId, needs: needs.current, version: version.current, sent: [...unanswered.current] });
    keep();
    let retry = null;
    let current = true;
    const saved = (profile) => {
      version.current = profile.version;
      synced.current = needsKey(profile.weights, profile.mode);
      unanswered.current.clear();
      if (synced.current === needs.current) keepUnsaved(null);
      setNotice((notice) => (notice === NOT_SAVED ? null : notice));
    };
    // Repeating this is safe: the server refuses a version it already has.
    const failed = (waitMs = RETRY_MS) => {
      if (!current) return; // a newer change is about to be saved
      setNotice(NOT_SAVED);
      retry = setTimeout(() => setSaveAttempt((n) => n + 1), waitMs);
    };
    async function send() {
      const key = needsKey(weights, mode);
      const signIn = signIns.current;
      const sentBefore = unanswered.current.has(key);
      unanswered.current.add(key);
      keep();
      try {
        const res = await authFetch("/api/profile", {
          method: "PUT",
          body: JSON.stringify({ weights, mode, version: version.current }),
        });
        const { profile } = res.ok || res.status === 409 ? await res.json() : {};
        if (signedIn.current !== userId || signIns.current !== signIn) return; // someone else's by now, or loaded again
        if (refused(res.status) && !sentBefore) {
          unanswered.current.delete(key); // this one surely didn't work
          keep();
        }
        if (res.ok) {
          saved(profile);
        } else if (res.status === 409) {
          const theirs = profile && needsKey(profile.weights, profile.mode);
          const savedHere = unanswered.current.has(theirs) && profile.version === version.current + 1;
          if (theirs && (theirs === needs.current || savedHere)) {
            // An earlier save from here did work, or another tab saved the same: no conflict.
            saved(profile);
            if (needs.current !== synced.current) setSaveAttempt((n) => n + 1);
            return;
          }
          if (profile) apply(profile);
          setNotice(CHANGED_ELSEWHERE);
        } else if (res.status === 429 || worthRetrying(res.status)) failed(retryWait(res));
      } catch {
        failed();
      }
    }
    const timer = setTimeout(async () => {
      const before = applied.current;
      await sending.current;
      if (!current || applied.current !== before) return; // changed again while it waited
      const sent = send();
      sending.current = sent;
      await sent;
      if (sending.current === sent) sending.current = null;
    }, PROFILE_SAVE_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
      clearTimeout(retry);
    };
  }, [ready, weights, mode, saveAttempt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Resolves to why it couldn't be removed, or to nothing. Not a notice: one
  // above the list would move another place under a second press.
  async function removePlace(place) {
    setPlaces((list) => list.filter((p) => p.id !== place.id));
    let problem = `Couldn't remove ${place.name}. Try again.`;
    try {
      const res = await authFetch(`/api/saved-places/${place.id}`, { method: "DELETE" });
      if (res.ok || res.status === 404) return;
      problem = await errorText(res, problem);
    } catch {
      // The server couldn't be reached.
    }
    setPlaces((list) => [...list, place].sort((a, b) => a.created_at.localeCompare(b.created_at)));
    return problem;
  }

  return {
    places,
    placesError,
    // One saved while the list couldn't be loaded may be in it by now.
    addPlace: (place) => setPlaces((list) => [...list.filter((p) => p.id !== place.id), place]),
    removePlace,
  };
}
