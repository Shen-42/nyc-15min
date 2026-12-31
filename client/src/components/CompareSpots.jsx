import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../api";
import Dialog from "../account/Dialog";
import { CATEGORIES } from "../data/categories";
import { formatMinutes } from "../data/format";
import { samePlace } from "../data/recent";
import { errorText, failureText, readScore, worthRetrying } from "../errors";
import Message from "./Message";

// The recent spots to compare the score on screen with, newest first, and the
// name of the spot on screen (null for one from a shared link, which isn't
// kept). Its position is the one that was scored: while a search runs, the
// selected spot is already the next one.
export function comparable(result, recent) {
  const asked = new URLSearchParams(result.asked);
  const here = { lat: Number(asked.get("lat")), lng: Number(asked.get("lng")) };
  // Map clicks are named after the nearest station, so names can repeat.
  const seen = {};
  const named = recent.map((spot) => {
    const n = (seen[spot.label] = (seen[spot.label] ?? 0) + 1);
    return { ...spot, name: n > 1 ? `${spot.label} (${n})` : spot.label };
  });
  return {
    here: named.find((spot) => samePlace(spot, here))?.name ?? null,
    others: named.filter((spot) => !samePlace(spot, here)),
  };
}

// "Compare with a recent spot": the score on screen beside another spot's,
// with the same settings.
/** @param {{ open: boolean, onClose: () => void, result: any, recent: any[], settingsUsed: string[] }} props */
export default function CompareSpots({ open, onClose, ...props }) {
  return (
    <Dialog open={open} onClose={onClose} title="Compare spots">
      <Comparison {...props} />
    </Dialog>
  );
}

function Comparison({ result, recent, settingsUsed }) {
  const { here, others } = comparable(result, recent);
  const [picked, setPicked] = useState(0);
  const [tries, setTries] = useState(0);
  /** @typedef {{ query?: string, score?: any, text?: string, retry?: boolean }} Answer */
  const [answer, setAnswer] = useState(/** @type {Answer} */ ({})); // { query, score } or { query, text, retry }
  const menu = useRef(null);

  // The same request as the score on screen, from the other spot. So the day
  // and hour are the same too, even after midnight.
  const query = new URLSearchParams(result.asked);
  query.set("lat", others[picked].lat);
  query.set("lng", others[picked].lng);
  const asked = query.toString();
  const { score, text, retry } = answer.query === asked ? answer : /** @type {Answer} */ ({});

  useEffect(() => {
    let current = true;
    const show = (next) => current && setAnswer({ query: asked, ...next });
    apiFetch(`/api/places?${asked}`)
      .then(async (res) =>
        show(
          res.ok
            ? { score: (await readScore(res)).score }
            : { text: await errorText(res), retry: worthRetrying(res.status) },
        ),
      )
      .catch((err) => show({ text: failureText(err), retry: true }));
    return () => {
      current = false;
    };
  }, [asked, tries]);

  function tryAgain() {
    setAnswer({});
    setTries(tries + 1);
    menu.current.focus(); // the button is about to go
  }

  return (
    <div className="dialog__body">
      {here && (
        <p>
          This spot: <strong>{here}</strong>
        </p>
      )}
      <label className="field">
        Compare with
        <select ref={menu} className="menu" value={picked} onChange={(e) => setPicked(Number(e.target.value))}>
          {others.map((spot, i) => (
            <option key={i} value={i}>
              {spot.name}
            </option>
          ))}
        </select>
      </label>
      {settingsUsed.length > 0 && <p>Using: {settingsUsed.join(" · ")}</p>}
      {text && <Message kind={retry ? "error" : "warn"} text={text} onRetry={retry ? tryAgain : undefined} />}
      <table className="usage spots-table" aria-busy={!score && !text}>
        <caption className="visually-hidden">Minutes to the nearest place of each kind, and scores out of 100</caption>
        <thead>
          <tr>
            <td />
            <th scope="col">This spot</th>
            <th scope="col">Other spot</th>
          </tr>
        </thead>
        <tbody>
          <tr className="spots-table__score">
            <th scope="row">Score</th>
            <td>{result.score.score}</td>
            <td>{score ? score.score : "…"}</td>
          </tr>
          {CATEGORIES.map((category) => (
            <tr key={category.id}>
              <th scope="row">{category.label}</th>
              <td>{cell(result.score, category.id)}</td>
              <td>{score ? cell(score, category.id) : "…"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p role="status" className={score || text ? "visually-hidden" : undefined}>
        {score ? `Other spot: ${score.score} out of 100.` : !text && "Finding what's nearby…"}
      </p>
      <p className="hint">
        Each row has the minutes {result.mode === "wheelchair" ? "by wheelchair" : "on foot"} to the nearest place, then
        a score out of 100 that also counts the next few places.
      </p>
      <p className="hint">
        {result.used.hour === null
          ? "“None” means none within 15 minutes in OpenStreetMap, which misses some places. "
          : "Places with unknown hours are counted. “None” means none open within 15 minutes in OpenStreetMap, which misses some places. "}
        Its data is refreshed every month.
      </p>
    </div>
  );
}

// "6 min · 59", "None · 0", or "6 min · Off" for a category that's not needed.
function cell(score, id) {
  const { nearest, score: points, counted } = score.categories.find((c) => c.category === id);
  // A no-break space, so "min" never wraps away from its number.
  const minutes = nearest[0] ? formatMinutes(nearest[0].minutes).replace(" ", "\u00a0") : "None";
  return `${minutes} · ${counted ? points : "Off"}`;
}
