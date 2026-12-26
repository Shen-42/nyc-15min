import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Supabase's client, as far as useAccount uses it.
const auth = vi.hoisted(() => ({}));
vi.mock("./supabase", () => ({
  authEnabled: true,
  neededAtStart: () => true,
  loadSupabase: async () => ({ auth }),
  supabaseReady: Promise.resolve({ auth }),
}));
const { useAccount } = await import("./useAccount");

const SESSION = { access_token: "t1", user: { id: "u1" } };
let follow; // what Supabase calls when the session changes
let answers; // status codes from the API, in turn; 200 once they run out

beforeEach(() => {
  answers = [];
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: answers.shift() ?? 200 })));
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
