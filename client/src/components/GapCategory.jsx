import { CATEGORIES, CATEGORY_BY_ID } from "../data/categories";

// "Show gaps for [Groceries]", in the panel and in "Compare boroughs".
export default function GapCategory({ value, onChange }) {
  return (
    <label className="choice">
      <span className={`glyph cat-${value}`} aria-hidden="true">
        {CATEGORY_BY_ID[value].glyph}
      </span>
      <span className="choice__label">Show gaps for</span>
      <select className="menu" value={value} onChange={(e) => onChange(e.target.value)}>
        {CATEGORIES.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}
