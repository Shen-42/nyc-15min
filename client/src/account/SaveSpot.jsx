import { useEffect, useRef, useState } from "react";
import { errorText } from "../errors";

// "Save spot", a button under the score it saves (card 13).
// Signed out, it asks to sign in first.
export default function SaveSpot({ point, account, savedPlaces, onNeedSignIn, onSaved }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const attempt = useRef(/** @type {{ of?: string, id?: string }} */ ({})); // the last save tried: { of, id }
  const after = useRef(null); // what takes the form's place
  const wasNaming = useRef(false);

  // The focus is lost when the form goes, unless the visitor has moved on.
  useEffect(() => {
    if (wasNaming.current && !naming && document.activeElement === document.body) after.current?.focus();
    wasNaming.current = naming;
  }, [naming]);

  const open = () => (account.session ? setNaming(true) : onNeedSignIn());

  if (saved && saved.point === point) {
    if (savedPlaces.some((p) => p.id === saved.id)) {
      return (
        <p ref={after} className="save-spot__done" role="status" tabIndex={-1}>
          Saved as “{saved.name}”.
        </p>
      );
    }
    // Removed since. As tall as the line it replaces, so the list below
    // doesn't move under a second press on Remove.
    return (
      <p className="save-spot__done">
        <button
          type="button"
          className="text-link"
          onClick={() => {
            setSaved(null);
            setName(saved.name);
            open();
          }}
        >
          Save as “{saved.name}”
        </button>
      </p>
    );
  }

  if (!naming) {
    return (
      <button ref={after} type="button" className="button" onClick={open}>
        Save spot
      </button>
    );
  }

  async function submit(event) {
    event.preventDefault();
    const clean = name.trim();
    if (!clean) return setError("Give the place a name.");
    if (!account.session) return onNeedSignIn(); // signed out in another tab
    // Trying again sends the same id, so the server can tell it's the same
    // save if it was only the answer that got lost.
    const of = JSON.stringify([clean, point]);
    if (attempt.current.of !== of) attempt.current = { of, id: crypto.randomUUID?.() }; // only over https
    setBusy(true);
    try {
      const res = await account.authFetch("/api/saved-places", {
        method: "POST",
        body: JSON.stringify({ id: attempt.current.id, name: clean, lat: point[0], lng: point[1] }),
      });
      if (!res.ok) return setError(await errorText(res));
      const place = await res.json();
      attempt.current = {};
      setSaved({ id: place.id, name: place.name, point });
      setNaming(false);
      setName("");
      setError(null);
      onSaved(place);
    } catch {
      setError("Couldn't reach the server. Try again in a minute.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="save-spot__form" onSubmit={submit} noValidate>
      <label htmlFor="save-name" className="field__label">
        Name this spot
      </label>
      <div className="save-spot__row">
        <input
          id="save-name"
          className="field__input"
          value={name}
          maxLength={60}
          autoComplete="off"
          placeholder="Home, Work, Mom's place"
          onChange={(e) => setName(e.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "save-name-error" : undefined}
          autoFocus
        />
        <button type="submit" className="button button--primary" disabled={busy}>
          Save
        </button>
        <button
          type="button"
          className="button"
          onClick={() => {
            setNaming(false);
            setError(null);
          }}
        >
          Cancel
        </button>
      </div>
      {error && (
        <p id="save-name-error" className="field__error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
