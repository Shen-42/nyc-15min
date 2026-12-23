// Which part of the map isn't covered by its own controls or, on phones, by
// the results sheet.

const PHONE = "(max-width: 767px)";
// With less height than this to spare, moving the map to fit something in it
// only makes things worse.
const MIN_CLEAR_PX = 120;

// Hidden, the sheet shows a strip at least this tall, to tap the handle in,
// and all of the handle's label if large text makes that taller.
const HIDDEN_PX = 44;

// How far the sheet slides down for each of its positions. Worked out from
// the heights of its parts and not from where it is on screen, so it's right
// while the sheet is still sliding or has just gained a line.
export function sheetOffsets(panel) {
  const style = getComputedStyle(panel);
  const height = panel.clientHeight;
  const handle = panel.querySelector(".sheet-handle").offsetHeight;
  const label = panel.querySelector(".sheet-handle__label");
  const strip = Math.max(handle, HIDDEN_PX, label ? label.offsetTop + label.offsetHeight + 4 : 0);
  const peek = panel.querySelector(".panel__peek").offsetHeight - openOnly(panel);
  // What layout.css keeps clear above the open sheet, and the iPhone's home bar.
  const open = parseFloat(style.scrollPaddingBottom) || 0;
  const safe = parseFloat(style.getPropertyValue("--safe-bottom")) || 0;
  return {
    open,
    peek: Math.max(open, height - handle - peek - 8 - safe),
    hidden: Math.max(open, height - strip - safe),
  };
}

// The room taken by what shows only because the sheet is open: the title and,
// with large text, the grey lines under the score.
function openOnly(panel) {
  if (!panel.matches(".panel--open")) return 0;
  const header = panel.querySelector(".panel__header--open");
  const title = header ? header.nextElementSibling.offsetTop - header.offsetTop : 0;
  const notes = [...panel.querySelectorAll(".score-summary__note")].filter((note) =>
    getComputedStyle(note).getPropertyValue("--open-only"),
  );
  if (!notes.length) return title;
  const bottom = (el) => el.offsetTop + el.offsetHeight;
  return title + bottom(notes.at(-1)) - bottom(notes[0].previousElementSibling);
}

// How much is covered at the map's top and bottom, in pixels, with the sheet
// in the given position ("open", "peek", or "hidden").
function covered(map, sheet) {
  const container = map.getContainer();
  const app = container.closest(".app") ?? container;
  const top = parseFloat(getComputedStyle(app).getPropertyValue("--toolbar-space")) || 0;
  const panel = app.querySelector(".panel");
  // Elsewhere the panel sits beside the map and covers nothing.
  if (!window.matchMedia(PHONE).matches || !panel?.querySelector(".sheet-handle")) return { top, bottom: 0 };
  return { top, bottom: panel.clientHeight - sheetOffsets(panel)[sheet] };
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
