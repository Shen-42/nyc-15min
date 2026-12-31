import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Supabase's client, as far as useAccount uses it.
const auth = vi.hoisted(() => ({}));
const page = vi.hoisted(() => ({}));
vi.mock("./supabase", () => ({
  authEnabled: true,
  neededAtStart: () => page.needed,
  loadSupabase: async () => (page.loaded({ auth }), { auth }),
  get supabaseReady() {
    return page.ready;
  },
}));
const { useAccount } = await import("./useAccount");

const SESSION = { access_token: "t1", user: { id: "u1" } };
let follow; // what Supabase calls when the session changes
let answers; // status codes from the API, in turn; 200 once they run out

beforeEach(() => {
  // Supabase isn't loaded yet, as when the page opens.
  ({ promise: page.ready, resolve: page.loaded } = Promise.withResolvers());
  page.needed = true;
  answers = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: answers.shift() ?? 200 })),
  );
  Object.assign(auth, {
    getSession: vi.fn(async () => ({ data: { session: SESSION } })),
    onAuthStateChange: (callback) => {
      follow = callback;
      return { data: { subscription: { unsubscribe() {} } } };
    },
    refreshSession: vi.fn(),
    // Supabase keeps the session if it can't be told, unless it's asked to forget it here only.
    signOut: vi.fn(async () => {
      follow("SIGNED_OUT", null);
      return { error: null };
    }),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("follows a sign-in on another tab, also before Supabase was needed here", async () => {
  page.needed = false;
  const { result } = renderHook(() => useAccount());
  await act(async () => {});
  expect(result.current.session).toBeNull();
  page.needed = true; // the other tab stored its session
  await act(async () =>
    window.dispatchEvent(new StorageEvent("storage", { key: "sb-abcdefgh-auth-token", newValue: "{}" })),
  );
  expect(result.current.session).toBe(SESSION);
});

async function signedIn() {
  const hook = renderHook(() => useAccount());
  await act(async () => {});
  expect(hook.result.current.session).toBe(SESSION);
  return hook.result;
}

it("signs this browser out while Supabase is down", async () => {
  // F08 in chaos/FAULTS.md: nothing happened, and nothing was said.
  const account = await signedIn();
  auth.signOut.mockImplementation(async ({ scope } = {}) => {
    if (scope !== "local") return { error: new Error("Failed to fetch") };
    follow("SIGNED_OUT", null);
    return { error: null };
  });
  await act(() => account.current.signOut());
  expect(account.current.session).toBeNull();
  expect(account.current.notice.text).toMatch(/other devices/);
});

it("signs out everywhere when Supabase is up", async () => {
  const account = await signedIn();
  await act(() => account.current.signOut());
  expect(auth.signOut).toHaveBeenCalledTimes(1);
  expect(account.current.session).toBeNull();
  expect(account.current.notice).toBeNull();
});

it("asks for a new password only in the tab the reset link opened", async () => {
  // Supabase tells every open tab.
  const other = await signedIn();
  act(() => follow("PASSWORD_RECOVERY", SESSION));
  expect(other.current.recovering).toBe(false);
  cleanup();

  window.history.replaceState(null, "", "/#access_token=t1&type=recovery");
  const opened = await signedIn();
  window.history.replaceState(null, "", "/"); // Supabase clears it
  act(() => follow("PASSWORD_RECOVERY", SESSION));
  expect(opened.current.recovering).toBe(true);

  // Later, another link in another tab.
  act(() => opened.current.endRecovery());
  act(() => follow("PASSWORD_RECOVERY", SESSION));
  expect(opened.current.recovering).toBe(false);
});

const outage = {
  data: { session: null },
  error: Object.assign(new Error("Failed to fetch"), { name: "AuthRetryableFetchError", status: 0 }),
};
const refused = {
  data: { session: null },
  error: Object.assign(new Error("Refresh Token Not Found"), { name: "AuthApiError", status: 400 }),
};

it.each([
  ["can't be reached", outage],
  [
    "answers 500",
    { data: { session: null }, error: Object.assign(new Error("oops"), { name: "AuthApiError", status: 500 }) },
  ],
  [
    "answers 429",
    { data: { session: null }, error: Object.assign(new Error("slow down"), { name: "AuthApiError", status: 429 }) },
  ],
])("doesn't call a session expired when the sign-in service %s", async (_, answer) => {
  // F15 in chaos/FAULTS.md
  const account = await signedIn();
  auth.refreshSession.mockResolvedValue(answer);
  answers = [401];
  const res = await act(() => account.current.authFetch("/api/saved-places"));
  expect(res.status).toBe(503);
  expect((await res.json()).detail).toMatch(/Couldn't check your sign-in/);
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(account.current.session).toBe(SESSION);
  expect(account.current.notice).toBeNull();
});

it("still signs out when the session really expired", async () => {
  const account = await signedIn();
  auth.refreshSession.mockResolvedValue(refused);
  answers = [401];
  await act(() => account.current.authFetch("/api/saved-places"));
  expect(account.current.session).toBeNull();
  expect(account.current.notice.text).toMatch(/session expired/);
});

it.each([
  ["before a request", (other) => auth.getSession.mockResolvedValue({ data: { session: other } })],
  [
    "while its token is refreshed",
    (other) => {
      answers = [401];
      auth.refreshSession.mockResolvedValue({ data: { session: other }, error: null });
    },
  ],
])("sends nothing as someone who signed in on another tab %s", async (_, switchUser) => {
  const account = await signedIn();
  fetch.mockClear();
  switchUser({ access_token: "t2", user: { id: "u2" } });
  await act(async () => {
    await expect(account.current.authFetch("/api/profile", { method: "PUT", body: "{}" })).rejects.toThrow();
  });
  expect(fetch.mock.calls.filter(([, init]) => init.headers.Authorization === "Bearer t2")).toEqual([]);
  expect(auth.signOut).not.toHaveBeenCalled();
});

it.each([
  [
    "expired",
    "/#error=access_denied&error_code=otp_expired&error_description=Call+555-0100",
    /expired or was already used/,
    "/",
  ],
  [
    "failed another way",
    "/?lat=40.7&error=server_error#error=server_error&error_description=Call+555-0100",
    /didn't work/,
    "/?lat=40.7",
  ],
])("says so when an email link %s, in the site's own words", async (_, address, words, left) => {
  window.history.replaceState(null, "", address);
  const { result } = renderHook(() => useAccount());
  await act(async () => {});
  expect(result.current.notice?.text).toMatch(words);
  expect(result.current.notice.text).not.toContain("555");
  expect(window.location.pathname + window.location.search + window.location.hash).toBe(left);
});
