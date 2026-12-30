import { useEffect, useRef, useState } from "react";

// The share sheet only on touch screens: on a laptop, some browsers' share
// menus are less handy than a copied link.
const usesShareSheet = () => Boolean(navigator.share) && window.matchMedia("(pointer: coarse)").matches;

// "Share": a link to what's on screen (data/link.js). On phones it opens the
// system share sheet; elsewhere it copies the link and says so for a moment
// (heuristic 7: a shortcut for a common task).
//
// Using a wheelchair is private, so with wheelchair mode on, Share first asks
// whether the link should say so. The box starts unticked every time.
//   getLink(includeWheelchair): makes the link.
export default function ShareButton({ getLink, wheelchair }) {
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState(false);
  const [include, setInclude] = useState(false);
  const button = useRef(null);
  const box = useRef(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  // Leaving wheelchair mode answers the question.
  const open = asking && wheelchair;
  useEffect(() => {
    // Without scrolling: on phones the sheet hasn't grown to show the form yet,
    // and the browser would push the whole page up to reach it.
    if (open) box.current?.focus({ preventScroll: true });
  }, [open]);

  function ask() {
    setInclude(false);
    setAsking(true);
  }

  function close() {
    setAsking(false);
    button.current?.focus();
  }

  async function share(includeWheelchair) {
    const url = getLink(includeWheelchair);
    if (usesShareSheet()) {
      try {
        await navigator.share({ title: "NYC 15-Minute City Explorer", url });
        return;
      } catch (err) {
        // Closed the share sheet, or it's already open: nothing to do.
        if (err.name === "AbortError" || err.name === "InvalidStateError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt("Copy this link:", url); // clipboard blocked: show it instead
    }
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className="button"
        aria-expanded={wheelchair ? open : undefined}
        onClick={() => (!wheelchair ? share(false) : open ? close() : ask())}
      >
        {copied ? "Link copied" : "Share"}
      </button>
      {/* Screen readers don't hear a button's text change; this they do. */}
      <span className="visually-hidden" role="status">
        {copied ? "Link copied" : ""}
      </span>
      {open && (
        <form
          className="share-form"
          onSubmit={(event) => {
            event.preventDefault();
            share(include);
            close();
          }}
          onKeyDown={(event) => event.key === "Escape" && close()}
        >
          <label className="share-form__choice">
            <input
              ref={box}
              type="checkbox"
              checked={include}
              onChange={(event) => setInclude(event.target.checked)}
              aria-describedby="share-form-note"
            />
            Include wheelchair mode
          </label>
          <p id="share-form-note" className="hint">
            Without it, the score they see may differ. With it, anyone who sees the link can tell.
          </p>
          <div className="actions">
            <button type="submit" className="button button--primary">
              {usesShareSheet() ? "Share link" : "Copy link"}
            </button>
            <button type="button" className="button" onClick={close}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </>
  );
}
