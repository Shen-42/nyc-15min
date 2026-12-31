import { useEffect, useState } from "react";
import { mapDataText } from "../errors";
import { loadLand } from "./land";

// The boroughs' land (land.js), downloaded once it's needed. land is null
// until then. landError is { text, retry } if the download failed, with no
// retry if only a reload can help.
export function useLand(needed) {
  const [land, setLand] = useState(null);
  const [landError, setLandError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const missing = needed && !land;

  useEffect(() => {
    if (!missing) return;
    let current = true;
    setLandError(null);
    loadLand().then(
      (loaded) => current && setLand(loaded),
      (err) =>
        current &&
        setLandError({ text: mapDataText(err), retry: err.reload ? undefined : () => setAttempt((n) => n + 1) }),
    );
    return () => {
      current = false;
    };
  }, [missing, attempt]);

  return { land, landError };
}
