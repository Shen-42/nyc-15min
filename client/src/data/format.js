// "4 min", never less than 1.
export function formatMinutes(minutes) {
  const rounded = Math.max(1, Math.round(minutes));
  return `${rounded} min`;
}

// "26.2%", for a share of a borough's blocks. "0%" is only for none at all.
export function formatShare(part, whole) {
  const percent = (100 * part) / whole;
  if (part === 0) return "0%";
  return percent < 0.1 ? "Under 0.1%" : `${percent.toFixed(1)}%`;
}

// "December 2, 2026" for "2026-12-02". The day is the same everywhere: without
// UTC, New York would show the day before.
export function formatDay(day) {
  return new Date(day).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
}
