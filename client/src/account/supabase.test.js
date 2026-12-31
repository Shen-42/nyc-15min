import { beforeEach, expect, it, vi } from "vitest";
import { authMessage } from "./errors";

// supabase.js reads its settings when it loads, so each test loads it afresh.
async function load() {
  vi.resetModules();
  vi.stubEnv("VITE_SUPABASE_URL", "https://abcdefgh.supabase.co/rest/v1");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  return import("./supabase");
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

it("isn't needed at start for a visitor who never signed in", async () => {
  window.history.replaceState(null, "", "/?lat=40.7&lng=-73.9");
  expect((await load()).neededAtStart()).toBe(false);
});

it("is needed at start when a session from an earlier visit is stored", async () => {
  localStorage.setItem("sb-abcdefgh-auth-token", "{}");
  expect((await load()).neededAtStart()).toBe(true);
});

it("is needed at start when arriving from a sign-in email", async () => {
  window.history.replaceState(null, "", "/#access_token=x&type=recovery");
  expect((await load()).neededAtStart()).toBe(true);
  window.history.replaceState(null, "", "/?code=x");
  expect((await load()).neededAtStart()).toBe(true);
  window.history.replaceState(null, "", "/#error=access_denied&error_description=expired");
  expect((await load()).neededAtStart()).toBe(true);
});

it("gives up on a sign-in the server never answers", async () => {
  // F18 in chaos/FAULTS.md: the dialog said "Please wait…" for good.
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("signal timed out", "TimeoutError")), ms);
    return controller.signal;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url, { signal } = {}) =>
        new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason))),
    ),
  );
  try {
    const supabase = await (await load()).loadSupabase();
    let answer = null;
    supabase.auth.signInWithPassword({ email: "a@example.com", password: "password" }).then((a) => (answer = a));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(answer).not.toBeNull();
    expect(authMessage(answer.error)).toMatch(/took too long/);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("signs in from an email link without leaving its token in the tab's history", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ id: "u1", email: "a@example.com" })),
  );
  window.history.replaceState(
    null,
    "",
    "/?lat=40.7#access_token=x&refresh_token=y&expires_in=3600&token_type=bearer&type=recovery",
  );
  const entries = window.history.length;
  const supabase = await (await load()).loadSupabase();
  const { data } = await supabase.auth.getSession();
  expect(data.session.user.email).toBe("a@example.com");
  expect(window.location.href).toMatch(/\/\?lat=40\.7#?$/);
  expect(window.history.length).toBe(entries); // Back would lead to the entry with the token
  vi.unstubAllGlobals();
});
