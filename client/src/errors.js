// Readable messages for everything that can go wrong with a request (card 14).

// The message for an error response. The API answers with { detail: "..." }.
export async function errorText(res, fallback) {
  const wait = res.status === 429 ? Number(res.headers.get("Retry-After")) : 0;
  if (wait > 60) return `Too many requests. Try again in about ${Math.ceil(wait / 60)} minutes.`;
  const body = await res.json().catch(() => ({}));
  if (typeof body.detail === "string") return body.detail;
  if (fallback) return fallback;
  if (res.status >= 500) return `Something went wrong on our side (error ${res.status}). Try again in a minute.`;
  return `The request didn't work (error ${res.status}).`;
}

// An answer that came with a 200 but isn't what was asked for, such as a page
// from something between the site and the API.
export class UnreadableAnswer extends Error {
  name = "UnreadableAnswer";
}

// The body of an answer from /api/places. The panel would crash without a score.
export async function readScore(res) {
  const data = await res.json().catch((err) => {
    if (err.name === "SyntaxError") throw new UnreadableAnswer();
    throw err; // cut off, or out of time
  });
  if (!Array.isArray(data?.amenities) || !Array.isArray(data.score?.categories)) throw new UnreadableAnswer();
  return data;
}

// Out of time. WebKit calls it an AbortError, and so does Firefox once the
// answer has started. Nothing else aborts the requests these messages are for.
const outOfTime = (err) => err?.name === "TimeoutError" || err?.name === "AbortError";

// The message for a request that never got an answer, or not a readable one.
export function failureText(err) {
  if (err?.name === "UnreadableAnswer")
    return "Something went wrong on our side (unreadable answer). Try again in a minute.";
  if (outOfTime(err)) return "The server took too long to answer. It may still be waking up.";
  return "Can't reach the server. It may be busy, or your connection may be down.";
}

// The same for the score map's files, which the site serves itself.
export function mapDataText(err) {
  if (outOfTime(err)) return "The map data took too long to load. Check your connection, then try again.";
  return err instanceof TypeError ? failureText(err) : err.message;
}

// Whether trying the same request again could help. A 422 (water, a park,
// too far from a street) or 429 (too many searches) won't change right away.
export function worthRetrying(status) {
  return status >= 500 || status === 408;
}
