import { useEffect, useState } from "react";

// Says that a shared link's settings are in use, and offers the visitor's
// own. shared is { changed, damaged, walkingOnly }, or null outside a shared
// visit. walkingOnly: the visitor uses wheelchair mode, and this score doesn't.
// It doesn't take focus. The status region is on the page before its text is,
// or screen readers may not announce it.
export default function SharedNotice({ shared, onUseMine }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const text =
    shared &&
    [
      `Showing shared settings${shared.changed ? ", with your changes" : ""}.`,
      shared.walkingOnly && "This score is for walking, not wheelchair access.",
      shared.damaged && "Part of this link couldn't be read, so the score may differ.",
    ]
      .filter(Boolean)
      .join(" ");

  return (
    <div className={shared ? "message message--shared" : "shared-notice--none"}>
      <p role="status">{ready && text}</p>
      {shared && (
        <button type="button" className="button message__retry" onClick={onUseMine}>
          Use mine
        </button>
      )}
    </div>
  );
}
