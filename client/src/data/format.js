// "4 min walk", never less than 1.
export function formatMinutes(minutes) {
  const rounded = Math.max(1, Math.round(minutes));
  return `${rounded} min walk`;
}
