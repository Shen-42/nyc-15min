import { useState } from "react";
import Icon from "../components/Icon";

// "Saved places" in the settings (card 13): go back to one, or remove it.
// failed: they couldn't be loaded, and useAccountData is trying again.
export default function SavedPlaces({ places, failed = false, onGo, onRemove }) {
  // Removed ones keep their row until the list is closed, so the next row
  // doesn't move under a second press.
  const [removed, setRemoved] = useState([]);
  const [problems, setProblems] = useState({}); // why one couldn't be removed, by id
  const gone = removed.filter((r) => !places.some((p) => p.id === r.id));
  const rows = [...places, ...gone].sort((a, b) => a.created_at.localeCompare(b.created_at));

  function onToggle(event) {
    if (event.currentTarget.open) return;
    setRemoved([]);
    setProblems({});
  }

  async function remove(place) {
    setRemoved((list) => [...list.filter((p) => p.id !== place.id), place]);
    const text = await onRemove(place);
    if (text) setProblems((all) => ({ ...all, [place.id]: text }));
  }

  return (
    <details className="disclosure" onToggle={onToggle}>
      <summary className="disclosure__summary">
        Saved places <span className="disclosure__value">{failed ? "not loaded" : places.length}</span>
        <Icon name="chevron" />
      </summary>
      <div className="disclosure__body">
        {failed && (
          <p className="hint" role="status">
            Couldn't load your saved places. They'll show here once saving works again.
          </p>
        )}
        {rows.length === 0 ? (
          failed ? null : (
            <p className="hint">Nothing saved yet. Use “Save spot” under a score.</p>
          )
        ) : (
          <ul className="saved-list">
            {rows.map((place) => {
              const isGone = gone.includes(place);
              return (
                <li key={place.id}>
                  <div className="saved-list__row">
                    {isGone ? (
                      <span className="saved-list__gone">{place.name}</span>
                    ) : (
                      <button type="button" className="text-link saved-list__go" onClick={() => onGo(place)}>
                        {place.name}
                      </button>
                    )}
                    {/* Not "disabled", which would lose the keyboard's place. */}
                    <button
                      type="button"
                      className="button button--quiet"
                      aria-label={`${isGone ? "Removed" : "Remove"} ${place.name}`}
                      aria-disabled={isGone}
                      onClick={() => !isGone && remove(place)}
                    >
                      {isGone ? "Removed" : "Remove"}
                    </button>
                  </div>
                  {!isGone && problems[place.id] && (
                    <p className="field__error" role="alert">
                      {problems[place.id]}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </details>
  );
}
