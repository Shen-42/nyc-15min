import { useEffect, useState } from "react";
import { failureText } from "../errors";
import { loadLand } from "./land";

// The boroughs' land (land.js), downloaded once it's needed. land is null
// until then. landError is { text, retry } if the download failed.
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
      (err) => current && setLandError({ text: err instanceof TypeError ? failureText(err) : err.message })
    );
    return () => {
      current = false;
    };
  }, [missing, attempt]);

  return { land, landError: landError && { ...landError, retry: () => setAttempt((n) => n + 1) } };
}
