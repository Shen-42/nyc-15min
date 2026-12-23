import Icon from "../components/Icon";

// "Saved places" in the settings (card 13): go back to one, or remove it.
export default function SavedPlaces({ places, onGo, onRemove }) {
  return (
    <details className="disclosure">
      <summary className="disclosure__summary">
        Saved places <span className="disclosure__value">{places.length}</span>
        <Icon name="chevron" />
      </summary>
      <div className="disclosure__body">
        {places.length === 0 ? (
          <p className="hint">Nothing saved yet. Use “Save spot” under a score.</p>
        ) : (
          <ul className="saved-list">
            {places.map((place) => (
              <li key={place.id} className="saved-list__row">
                <button type="button" className="text-link saved-list__go" onClick={() => onGo(place)}>
                  {place.name}
                </button>
                <button
                  type="button"
                  className="button button--quiet"
                  aria-label={`Remove ${place.name}`}
                  onClick={() => onRemove(place)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
