import { describe, expect, it } from "vitest";
import { errorText, failureText, worthRetrying } from "./errors";

const response = (status, body) => new Response(body === undefined ? "" : JSON.stringify(body), { status });

describe("errorText", () => {
  it("uses the API's message", async () => {
    expect(await errorText(response(422, { detail: "That spot is in Central Park." }))).toBe("That spot is in Central Park.");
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
    new Response(JSON.stringify({ detail: "The server's text." }), { status: 429, headers: seconds ? { "Retry-After": seconds } : {} });

  it("is in minutes when it's over a minute", async () => {
    expect(await errorText(blocked("852"))).toBe("Too many requests. Try again in about 15 minutes.");
    expect(await errorText(blocked("30"))).toBe("The server's text.");
    expect(await errorText(blocked())).toBe("The server's text.");
  });
});
