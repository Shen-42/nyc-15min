import { useState } from "react";
import Icon from "./Icon";
import { formatHour, nycNow } from "../data/time";

// "Opening hours: Any time". Closed, it's one line, like "Needs". Open, it has three
// buttons, Any time, Now, and Pick a time, and the hour slider only shows
// for Pick a time. hour is null for Any time, when opening hours aren't checked.
// weekday is null for today. Only a shared link sets another day, which moving
// the slider keeps and the other buttons drop.
export default function TimeOfDay({ hour, weekday = null, onChange }) {
  const now = nycNow();
  const today = weekday === null || weekday === now.weekday;
  const [picking, setPicking] = useState(hour !== null && !(hour === now.hour && today));

  function choose(nextPicking, nextHour, nextWeekday = null) {
    setPicking(nextPicking);
    onChange(nextHour, nextWeekday);
  }

  return (
    <details className="disclosure">
      <summary className="disclosure__summary">
        Opening hours
        <span className="disclosure__value">
          {hour === null ? "Any time" : `at ${formatHour(hour)}${today ? "" : ` on ${weekday}`}`}
        </span>
        <Icon name="chevron" />
      </summary>

      <div className="disclosure__body">
        <div className="pick" role="group" aria-label="Count places open at">
          <button
            type="button"
            className="pick__option"
            aria-pressed={hour === null}
            onClick={() => choose(false, null)}
          >
            Any time
          </button>
          <button
            type="button"
            className="pick__option"
            aria-pressed={hour !== null && !picking}
            onClick={() => choose(false, nycNow().hour)}
          >
            Now
          </button>
          <button
            type="button"
            className="pick__option"
            aria-pressed={hour !== null && picking}
            onClick={() => choose(true, hour ?? now.hour, weekday)}
          >
            Pick a time
          </button>
        </div>

        {hour !== null && picking && (
          <div>
            {/* A native range input: arrow keys, Home, and End work without extra code. */}
            <input
              type="range"
              className="time__slider"
              min="0"
              max="23"
              step="1"
              value={hour}
              aria-label="Hour of day, New York time"
              aria-valuetext={formatHour(hour)}
              onChange={(event) => onChange(Number(event.target.value), weekday)}
            />
            <div className="time__ends hint" aria-hidden="true">
              <span>12 am</span>
              <span>11 pm</span>
            </div>
          </div>
        )}

        {hour !== null && <p className="hint">NYC time. Places with unknown hours (?) count as open.</p>}
      </div>
    </details>
  );
}
