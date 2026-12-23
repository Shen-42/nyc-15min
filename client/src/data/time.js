// Time of day (card 10). Opening hours are New York hours, so "now" is the
// time in New York, wherever the visitor is.

const NYC_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
  weekday: "long",
});

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// { date: "2026-10-26", hour: 13, weekday: "Monday" } for right now in New York.
export function nycNow() {
  const parts = Object.fromEntries(NYC_PARTS.formatToParts(new Date()).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    weekday: parts.weekday,
  };
}

// 0 -> "12 am", 13 -> "1 pm"
export function formatHour(hour) {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${hour < 12 ? "am" : "pm"}`;
}

// The form the server reads: "2026-10-26T21:00", today in New York. With a
// weekday (from a shared link), the next such day, today included.
export function atQuery(hour, weekday = null) {
  const now = nycNow();
  const day = new Date(`${now.date}T00:00Z`); // UTC, so adding days never meets a clock change
  if (weekday) day.setUTCDate(day.getUTCDate() + ((WEEKDAYS.indexOf(weekday) - WEEKDAYS.indexOf(now.weekday) + 7) % 7));
  return `${day.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:00`;
}
