import { BOROUGHS, inSentence } from "../data/city";
import Icon from "./Icon";

// "Go to…": moves the map to a borough (card 15). It always reads "Go to…",
// so picking the borough already in view still moves back to its middle. On
// phones it shows as a pin over "Go to", which leaves the views more room.
export default function BoroughPicker({ onPick }) {
  return (
    <span className="go-to">
      <span className="go-to__face" aria-hidden="true">
        <Icon name="pin" size={18} />
        Go to
      </span>
      <select
        className="menu"
        value=""
        aria-label="Go to a borough"
        onChange={(event) => event.target.value && onPick(event.target.value)}
      >
        <option value="" disabled>
          Go to…
        </option>
        {BOROUGHS.map((b) => (
          <option key={b.name} value={b.name}>
            {b.name}
          </option>
        ))}
      </select>
    </span>
  );
}

// "Better than 70% of Brooklyn, 64% of NYC" from the API's rank.
// Never 100%: a spot can't be better than all of the city it's in.
export function rankText(rank) {
  if (!rank) return null;
  const top = (percent) => Math.min(percent, 99);
  if (rank.borough == null) return `Better than ${top(rank.city)}% of NYC`;
  return `Better than ${top(rank.borough)}% of ${inSentence(rank.name)}, ${top(rank.city)}% of NYC`;
}
