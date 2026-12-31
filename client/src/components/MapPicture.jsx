import { useEffect, useState } from "react";
import desktop from "../assets/map-desktop.avif";
import desktopWebp from "../assets/map-desktop.webp";
import desktop2x from "../assets/map-desktop-2x.avif";
import phone from "../assets/map-phone.avif";
import phoneWebp from "../assets/map-phone.webp";
import { CITY_CENTER, CITY_ZOOM } from "../data/city";

// MapLibre's world is 512 px wide at zoom 0, and doubles with each level.
const WORLD = 512 * 2 ** CITY_ZOOM;
// A press that moves this far, in pixels, is a drag. MapLibre's own limit.
const CLICK_TOLERANCE = 3;
const LATE_MS = 30_000;
const PHONE = "(max-width: 480px) and (max-height: 960px)";

// The [lat, lng] x pixels right of and y pixels below the picture's middle, in
// the live map's projection (Web Mercator).
export function pointAt(x, y) {
  const [lat, lng] = CITY_CENTER;
  const middle = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const north = middle - (y / WORLD) * 2 * Math.PI;
  return [((2 * Math.atan(Math.exp(north)) - Math.PI / 2) * 180) / Math.PI, lng + (x / WORLD) * 360];
}

// Fetches the live map's scripts for the browser to keep, without running them,
// so the map starts sooner. vite.config.js names them in the built page. Not
// <link rel="prefetch">, which Safari doesn't support as far as is known.
function fetchMapScripts() {
  for (const { content } of /** @type {NodeListOf<HTMLMetaElement>} */ (
    document.querySelectorAll('meta[name="map-script"]')
  )) {
    fetch(content, { priority: "low" })
      .then((res) => res.arrayBuffer())
      .catch(() => {}); // the map downloads it itself when it starts
  }
}

// Says that the live map is on its way, or after a while that it may not come.
// It isn't given up on, since on a slow connection it can still arrive.
export function MapLoading() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LATE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p className="map-picture__status">
      {late ? "The map is taking a long time to load. If it doesn't appear, reload the page." : "Loading the map…"}
    </p>
  );
}

// A still picture of the live map's first view, in its place until it has
// drawn (docs/designs/still-map.md). Made by scripts/make-map-picture.mjs.
// onPick gets the [lat, lng] of a tap. loading: the live map has started.
// leaving: it has drawn, and the picture fades out over it.
export default function MapPicture({ onPick, loading, leaving }) {
  // Not "click", which the browser doesn't send if the live map takes the
  // picture's place between press and release. On the window for the same
  // reason. Browsers send both events for a tap on a touch screen too.
  function handleMouseDown(down) {
    if (down.button !== 0 || down.ctrlKey) return;
    const box = down.currentTarget.closest(".map-picture").getBoundingClientRect();
    const { clientX, clientY } = down;
    const release = (up) => {
      if (Math.hypot(up.clientX - clientX, up.clientY - clientY) >= CLICK_TOLERANCE) return;
      onPick(pointAt(up.clientX - (box.left + box.width / 2), up.clientY - (box.top + box.height / 2)));
    };
    window.addEventListener("mouseup", release, { once: true });
  }

  return (
    <div className={leaving ? "map-picture map-picture--leaving" : "map-picture"}>
      <picture>
        <source media={PHONE} type="image/avif" srcSet={`${phone} 2x`} />
        <source media={PHONE} srcSet={`${phoneWebp} 2x`} />
        <source type="image/avif" srcSet={`${desktop} 1x, ${desktop2x} 2x`} />
        <img
          className="map-picture__image"
          src={desktopWebp}
          alt="Map of New York City, centered on Manhattan"
          draggable="false"
          onLoad={fetchMapScripts} // not sooner, which would delay the picture
          onMouseDown={handleMouseDown}
        />
      </picture>
      <p className="map-picture__credit">
        © <a href="https://openmaptiles.org/">OpenMapTiles</a> ©{" "}
        <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>
      </p>
      {loading && <MapLoading />}
    </div>
  );
}
