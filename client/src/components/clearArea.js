// Which part of the map isn't covered by its own controls or, on phones, by
// the results sheet.

const PHONE = "(max-width: 767px)";
// With less height than this to spare, moving the map to fit something in it
// only makes things worse.
const MIN_CLEAR_PX = 120;

// How far the sheet slides down for each of its positions. Worked out from
// the heights of its parts and not from where it is on screen, so it's right
// while the sheet is still sliding or has just gained a line.
export function sheetOffsets(panel) {
  const height = panel.clientHeight;
  const handle = panel.querySelector(".sheet-handle").offsetHeight;
  const peek = panel.querySelector(".panel__peek").offsetHeight;
  return {
    open: 0,
    peek: Math.max(0, height - handle - peek - 8),
    hidden: Math.max(0, height - handle),
  };
}

// How much is covered at the map's top and bottom, in pixels, with the sheet
// in the given position ("open", "peek", or "hidden").
function covered(map, sheet) {
  const container = map.getContainer();
  const app = container.closest(".app") ?? container;
  const toolbar = parseFloat(getComputedStyle(app).getPropertyValue("--toolbar-space")) || 0;
  const panel = app.querySelector(".panel");
  // Elsewhere the panel sits beside the map and covers nothing.
  if (!window.matchMedia(PHONE).matches || !panel?.querySelector(".sheet-handle")) return { top: toolbar, bottom: 0 };
  // On phones, the key to the shaded area sits under the toolbar.
  const corner = container.querySelector(".maplibregl-ctrl-top-left")?.getBoundingClientRect().bottom ?? 0;
  return {
    top: Math.max(toolbar, corner - container.getBoundingClientRect().top),
    bottom: panel.clientHeight - sheetOffsets(panel)[sheet],
  };
}

// The clear part as { top, bottom, left, right } in pixels from the map's
// edges, or null if there's too little of it to fit anything into.
export function clearArea(map, sheet) {
  const { top, bottom } = covered(map, sheet);
  if (map.getContainer().clientHeight - top - bottom < MIN_CLEAR_PX) return null;
  return { top, bottom, left: 0, right: 0 };
}

// The middle of the clear part, as [x, y] on the map. This is the point that
// a link's map position names. It's always worked out as if the sheet were at
// peek, so it doesn't depend on what the sheet is doing. However thin the
// clear strip is, its middle is used; with none, the whole map's.
export function clearMiddle(map) {
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  const { top, bottom } = covered(map, "peek");
  return [width / 2, height - top - bottom > 0 ? (top + height - bottom) / 2 : height / 2];
}
