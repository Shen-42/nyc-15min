import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../api";
import { authEnabled, loadSupabase, neededAtStart, supabaseReady } from "./supabase";

const COULDNT_CHECK = "Couldn't check your sign-in. Try again in a minute.";

// Whether Supabase failed to answer, rather than refusing the session.
function isOutage({ name, status }) {
  return name === "AuthRetryableFetchError" || name === "AuthUnknownError" || status === 429 || status >= 500;
}

// Signs out everywhere. If Supabase can't be told, it keeps the session, so
// then at least this browser forgets it. Resolves to false in that case.
async function endSession(supabase) {
  const { error } = await supabase.auth.signOut();
  if (error) await supabase.auth.signOut({ scope: "local" });
  return !error;
}

// Who is signed in, and a fetch that sends their token (card 13).
//
// session: Supabase's session, or null. user: { id, email, role } from our
// API's /api/me, so the role comes from the server, not the browser.
// recovering: true after following a password-reset link, until a new
// password is set. notice: a message for the panel, e.g. a session that
// expired.
export function useAccount() {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [recovering, setRecovering] = useState(false);
  const [notice, setNotice] = useState(null);

  // Supabase loads now only if it's needed at once (supabase.js); otherwise
  // when the sign-in dialog first uses it. Either way, follow the session
  // from then on.
  useEffect(() => {
    if (!authEnabled) return;
    // If it can't be downloaded, the visitor shows as signed out, and the
    // sign-in dialog says to reload.
    if (neededAtStart()) loadSupabase().catch(() => {});
    let subscription = null;
    let current = true;
    supabaseReady.then((supabase) => {
      if (!current) return;
      supabase.auth.getSession().then(({ data }) => setSession(data.session));
      ({ data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
        setSession(next);
        if (event === "PASSWORD_RECOVERY") setRecovering(true);
      }));
    });
    return () => {
      current = false;
      subscription?.unsubscribe();
    };
  }, []);

  const userId = session?.user?.id;
  const shownUser = useRef(null); // whose page this is, for async code
  shownUser.current = userId;

  // Sends the request with the current token. If the server says the token
  // expired (the tab was left open a long time, say), refresh it once and
  // try again; if that's refused too, sign out and say why.
  // All tabs share one sign-in, and this one hears a moment late that someone
  // else signed in on another. Until then, nothing is sent as them.
  const authFetch = useCallback(async (path, options = {}) => {
    const asker = shownUser.current;
    const checkUser = ({ user }) => {
      if (user.id !== asker) throw new Error("Someone else signed in on another tab.");
    };
    const send = (token) =>
      apiFetch(path, {
        ...options,
        headers: {
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...options.headers,
          Authorization: `Bearer ${token}`,
        },
      });
    const supabase = await loadSupabase();
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new Error("Sign in to continue.");
    checkUser(data.session);
    let res = await send(data.session.access_token);
    if (res.status === 401) {
      const refreshed = await supabase.auth.refreshSession();
      // The session may be fine, so stay signed in. Callers show this like any answer from the API.
      if (refreshed.error && isOutage(refreshed.error)) return Response.json({ detail: COULDNT_CHECK }, { status: 503 });
      if (refreshed.data.session) {
        checkUser(refreshed.data.session);
        res = await send(refreshed.data.session.access_token);
      }
      if (res.status === 401) {
        await endSession(supabase);
        setNotice({ kind: "warn", text: "Your session expired. Sign in again to continue." });
      }
    }
    return res;
  }, []);

  useEffect(() => {
    if (!userId) {
      setUser(null);
      return;
    }
    let current = true;
    authFetch("/api/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((me) => current && setUser(me))
      .catch(() => current && setUser(null));
    return () => {
      current = false;
    };
  }, [userId, authFetch]);

  async function signOut() {
    if (await endSession(await loadSupabase())) return;
    setNotice({ kind: "warn", text: "You're signed out here, but the sign-in service didn't answer, so other devices may still be signed in." });
  }

  return {
    enabled: authEnabled,
    session,
    user,
    authFetch,
    recovering,
    endRecovery: () => setRecovering(false),
    notice,
    setNotice,
    signOut,
  };
}
