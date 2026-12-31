// Sign-in (card 13). The browser only uses Supabase to sign people in; saved
// places and profiles go through our API, which checks the sign-in itself.
// The publishable key is meant to be public: on its own it can't read or
// write any table (row-level security, supabase/schema.sql).
// Without these settings (client/.env.local, or the site's Environment page
// on Render) the site works as before, with no sign-in.
// Only the project's address is wanted (https://<project>.supabase.co). The
// dashboard also shows it with /rest/v1 on the end; that would break sign-in,
// so anything after the host is dropped.
const url = import.meta.env.VITE_SUPABASE_URL?.match(/^https?:\/\/[^/]+/)?.[0];
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const authEnabled = Boolean(url && key);

// Supabase's code is a large part of the site's script, and most visitors
// never sign in, so it's downloaded only when needed: loadSupabase() fetches
// it and makes the client, once. supabaseReady resolves with the client
// whenever that happens, so code can wait for it without causing it.
let resolveReady;
export const supabaseReady = new Promise((resolve) => (resolveReady = resolve));
let loading = null;

// Supabase's client waits for an answer for as long as it takes. When this
// runs out, it reports it like any request that failed.
const REQUEST_TIMEOUT_MS = 15_000;
const fetchInTime = (url, init) =>
  fetch(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

// An email link's sign-in is in the address. Supabase takes it out by adding
// an entry to the tab's history, so Back would lead to the token again. This
// runs once Supabase has read it, and takes it out of the entry itself. The
// "#" left behind is what Supabase would change the address to, so it then
// adds no entry. If the sign-in fails, the link is put back for a reload.
let emailLink = "";
/** @type {(url: URL, params: Record<string, string>) => boolean} */
function detectSessionInUrl(_, { access_token, error, error_code, error_description }) {
  if (access_token) {
    const { pathname, search, hash } = window.location;
    emailLink = hash;
    window.history.replaceState(window.history.state, "", `${pathname}${search}#`);
  }
  return Boolean(access_token || error || error_code || error_description);
}

export function loadSupabase() {
  loading ??= import("@supabase/supabase-js")
    .then(({ createClient }) => {
      const client = createClient(url, key, { global: { fetch: fetchInTime }, auth: { detectSessionInUrl } });
      client.auth.initialize().then(({ error }) => {
        if (error && emailLink) window.history.replaceState(window.history.state, "", emailLink);
      });
      resolveReady(client);
      return client;
    })
    .catch((cause) => {
      // Browsers remember a script that failed to download, so trying again
      // seldom works without reloading the page. The dialog says to do that.
      loading = null;
      throw Object.assign(new Error("Sign-in couldn't be downloaded.", { cause }), { name: "SignInDownloadError" });
    });
  return loading;
}

// Whether Supabase is needed as soon as the page opens: someone signed in on
// an earlier visit (Supabase keeps the session in localStorage under this
// name), or arrived from a confirmation or password-reset email (Supabase
// reads these from the address and signs them in).
export function neededAtStart() {
  if (!authEnabled) return false;
  const stored = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  let signedIn = false;
  try {
    signedIn = localStorage.getItem(stored) !== null;
  } catch {
    // Storage blocked: Supabase can't keep a session then either.
  }
  const params = new URLSearchParams(window.location.search + "&" + window.location.hash.slice(1));
  return signedIn || ["access_token", "code", "error", "error_description", "error_code"].some((p) => params.has(p));
}
