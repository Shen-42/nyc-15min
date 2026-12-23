import { CATEGORIES } from "../data/categories";
import Icon from "./Icon";
import { IMPORTANCE, MODES, PRESETS, hasAnyWeight, matchingPreset } from "../data/profiles";

// "Needs  Default, walking". Closed, it's one line. Open, it shows how you
// get around and the presets, which is all most people change; the six
// importance menus are one more click away, under "Customize".
export default function NeedsProfile({ weights, onChange, mode, onModeChange }) {
  const preset = matchingPreset(weights);

  function setWeight(id, value) {
    const next = { ...weights, [id]: value };
    // At least one category has to count, or there's nothing to score.
    if (hasAnyWeight(next)) onChange(next);
  }

  return (
    <details className="disclosure">
      <summary className="disclosure__summary">
        Needs
        <span className="disclosure__value">
          {preset ? preset.label : "Custom"}, {mode === "wheelchair" ? "wheelchair" : "walking"}
        </span>
        <Icon name="chevron" />
      </summary>

      <div className="disclosure__body">
        <div className="pick" role="group" aria-label="Getting around">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className="pick__option"
              aria-pressed={mode === m.id}
              onClick={() => onModeChange(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="pick pick--four" role="group" aria-label="Presets">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="pick__option"
              aria-pressed={preset?.id === p.id}
              onClick={() => onChange(p.weights)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <details className="disclosure">
          <summary className="disclosure__summary">
            Customize
            <Icon name="chevron" />
          </summary>
          <fieldset className="importance">
            <legend className="visually-hidden">How much each kind of place matters</legend>
            {CATEGORIES.map((category) => {
              const value = weights[category.id];
              const onlyOneLeft = value > 0 && Object.values(weights).filter((w) => w > 0).length === 1;
              return (
                <label key={category.id} className={`choice cat-${category.id}`}>
                  <span className="glyph" aria-hidden="true">
                    {category.glyph}
                  </span>
                  <span className="choice__label">{category.label}</span>
                  <select
                    className="menu"
                    value={value}
                    onChange={(event) => setWeight(category.id, Number(event.target.value))}
                  >
                    {IMPORTANCE.map((level) => (
                      <option key={level.value} value={level.value} disabled={level.value === 0 && onlyOneLeft}>
                        {level.label}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
          </fieldset>
        </details>
      </div>
    </details>
  );
}
