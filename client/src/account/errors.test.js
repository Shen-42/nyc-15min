import { AuthApiError, AuthRetryableFetchError, AuthUnknownError } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { authMessage } from "./errors";

describe("authMessage while the sign-in service is in trouble (F22 in chaos/FAULTS.md)", () => {
  it.each([
    ["an error with nothing in it", new AuthApiError("{}", 500)],
    ["a page from a proxy", new AuthRetryableFetchError("{}", 502)],
    // What Supabase's client makes of a 200 with a page, in Chrome's words and Safari's.
    [
      "a page in place of an answer",
      new AuthRetryableFetchError(`Unexpected token '<', "<html>" is not valid JSON`, 0),
    ],
    ["the same in Safari", new AuthRetryableFetchError("The string did not match the expected pattern.", 0)],
    [
      "an error it can't read",
      new AuthUnknownError(`Unexpected token '<', "<html>" is not valid JSON`, new SyntaxError()),
    ],
  ])("is in plain words for %s", (_, error) => {
    expect(authMessage(error)).toBe("The sign-in service isn't working right now. Try again in a minute.");
  });

  it("tells a request out of time from no connection", () => {
    expect(authMessage(new AuthRetryableFetchError("signal timed out", 0))).toMatch(/took too long/);
    expect(authMessage(new AuthRetryableFetchError("Fetch is aborted", 0))).toMatch(/took too long/); // Safari
  });

  it("tells too many tries from too many emails", () => {
    expect(authMessage(new AuthApiError("Request rate limit reached", 429, "over_request_rate_limit"))).toBe(
      "Too many tries. Wait a few minutes, then try again.",
    );
    expect(authMessage(new AuthApiError("Request rate limit reached", 429))).toMatch(/Too many tries/);
    expect(authMessage(new AuthApiError("email rate limit exceeded", 429, "over_email_send_rate_limit"))).toMatch(
      /Too many emails/,
    );
  });

  it("keeps what's meant for the visitor", () => {
    expect(authMessage(new AuthApiError("Invalid login credentials", 400))).toBe("Wrong email or password.");
    expect(authMessage(new AuthRetryableFetchError("Failed to fetch", 0))).toMatch(/Can't reach the sign-in service/);
    expect(authMessage(new AuthRetryableFetchError("Load failed", 0))).toMatch(/Can't reach the sign-in service/); // Safari
    const wait = "For security purposes, you can only request this after 45 seconds.";
    expect(authMessage(new AuthApiError(wait, 429, "over_email_send_rate_limit"))).toBe(wait);
  });
});

it("says to reload when the sign-in script couldn't be downloaded (F23 in chaos/FAULTS.md)", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_SUPABASE_URL", "https://abcdefgh.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.doMock("@supabase/supabase-js", () => {
    throw new TypeError("error loading dynamically imported module: https://example.com/assets/index-abc.js"); // Firefox's words
  });
  const { loadSupabase } = await import("./supabase");
  const error = await loadSupabase().catch((err) => err);
  expect(authMessage(error)).toBe("Sign-in couldn't be loaded. Check your connection, then reload the page.");
  vi.doUnmock("@supabase/supabase-js");
  vi.unstubAllEnvs();
});
