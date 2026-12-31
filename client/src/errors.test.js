import { describe, expect, it } from "vitest";
import { errorText, failureText, mapDataText, readScore, worthRetrying } from "./errors";

const response = (status, body) => new Response(body === undefined ? "" : JSON.stringify(body), { status });

describe("errorText", () => {
  it("uses the API's message", async () => {
    expect(await errorText(response(422, { detail: "That spot is in Central Park." }))).toBe(
      "That spot is in Central Park.",
    );
  });

  it("falls back to a sentence when there's no readable body", async () => {
    expect(await errorText(response(502))).toMatch(/Something went wrong on our side \(error 502\)/);
    expect(await errorText(response(404), "Not found here.")).toBe("Not found here.");
  });
});

describe("failureText", () => {
  it("tells a timeout from no connection", () => {
    expect(failureText(new DOMException("", "TimeoutError"))).toMatch(/took too long/);
    expect(failureText(new TypeError("Failed to fetch"))).toMatch(/Can't reach the server/);
  });

  it("doesn't put it all on the visitor's connection, since a busy server can look the same", () => {
    expect(failureText(new TypeError("Failed to fetch"))).toMatch(/may be busy/);
  });
});

describe("a request out of time, which some browsers call an AbortError", () => {
  const aborted = new DOMException("Fetch is aborted", "AbortError");

  it("isn't called a connection problem", () => {
    expect(failureText(aborted)).toMatch(/server took too long/);
  });

  it("isn't shown in the browser's words for the map data", () => {
    expect(mapDataText(aborted)).toMatch(/map data took too long/);
  });
});

describe("worthRetrying", () => {
  it("retries server errors, not refusals", () => {
    expect(worthRetrying(500)).toBe(true);
    expect(worthRetrying(503)).toBe(true);
    expect(worthRetrying(422)).toBe(false);
    expect(worthRetrying(429)).toBe(false);
  });
});

describe("a wait after too many requests", () => {
  const blocked = (seconds) =>
    new Response(JSON.stringify({ detail: "The server's text." }), {
      status: 429,
      headers: seconds ? { "Retry-After": seconds } : {},
    });

  it("is in minutes when it's over a minute", async () => {
    expect(await errorText(blocked("852"))).toBe("Too many requests. Try again in about 15 minutes.");
    expect(await errorText(blocked("30"))).toBe("The server's text.");
    expect(await errorText(blocked())).toBe("The server's text.");
  });
});

describe("readScore (F10 in chaos/FAULTS.md)", () => {
  const good = { amenities: [], score: { score: 45, categories: [] } };

  it("gives back an answer with a score", async () => {
    expect(await readScore(response(200, good))).toEqual(good);
  });

  it.each(["<html>Bad gateway", "{}", "null", '{"amenities": []}', '{"amenities": {}, "score": {"categories": []}}'])(
    "says %s is the server's fault, not the connection's",
    async (body) => {
      const err = await readScore(new Response(body)).catch((e) => e);
      expect(failureText(err)).toMatch(/our side/);
    },
  );
});
