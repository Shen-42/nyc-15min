import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CATEGORIES, verdict } from "../data/categories";
import { useMediaQuery } from "../hooks";
import AddressSearch from "./AddressSearch";
import CategoryRow from "./CategoryRow";
import CompareSpots, { comparable } from "./CompareSpots";
import SelectedRow from "./SelectedRow";
import Icon from "./Icon";
import LayerInfo, { LayerMore } from "./LayerInfo";
import Message from "./Message";
import { rankText } from "./BoroughPicker";
import NeedsProfile from "./NeedsProfile";
import TimeOfDay from "./TimeOfDay";
import SavedPlaces from "../account/SavedPlaces";
import Starters from "./Starters";
import Dialog from "../account/Dialog";
import About from "./About";
import BoroughGaps from "./BoroughGaps";
import ShareButton from "./ShareButton";
import { matchingPreset } from "../data/profiles";
import SaveSpot from "../account/SaveSpot";
import SharedNotice from "./SharedNotice";
import { sheetOffsets } from "./clearArea";
import { formatHour } from "../data/time";

export default function ResultsPanel({
  status,
  result,
  areaLabel,
  message,
  serverDown,
  onRetryHealth,
  waking,
  places,
  selection,
  onSelect,
  sheet: sheetPosition,
  onSheetChange,
  weights,
  onWeightsChange,
  hour,
  weekday,
  onTimeChange,
  used,
  timeLabel,
  mode,
  onModeChange,
  view,
  grid,
  borough,
  boroughGrid,
  gapCounts,
  gridError,
  gapCategory,
  onGapCategory,
  onShowGaps,
  selectedPoint,
  account,
  savedPlaces,
  savedPlacesError,
  onSignIn,
  onOpenAccount,
  onPlaceSaved,
  onGoToPlace,
  onRemovePlace,
  onPickAddress,
  onUseLocation,
  locating,
  recent = [],
  shared,
  onUseMine,
  getLink,
}) {
  const loading = status === "loading";
  const categoryById = Object.fromEntries((result?.score.categories ?? []).map((c) => [c.category, c]));
  // The address box is in use. On phones, the sheet is then up at the top.
  const [searching, setSearching] = useState(false);
  const sheet = useSheet(sheetPosition, onSheetChange, searching);
  // "How is this scored?": a short explanation in a dialog, so it takes no
  // room in the panel until asked for.
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  // The back button can leave the gap finder while the dialog is open.
  useEffect(() => {
    if (view !== "gaps") setCompareOpen(false);
  }, [view]);
  const open = sheetPosition === "open";
  const titleRef = useRef(null);
  const detailsRef = useRef(null);
  // On phones, the title makes way for the score: it's in the open sheet then.
  const titleInOpenSheet = sheet.mobile && Boolean(result || loading);
  // For after a button that goes away once pressed: the title, or the nearest
  // thing in sight.
  const titleHidden = titleInOpenSheet && !open;
  const focusTop = () => (titleHidden ? detailsRef : titleRef).current?.focus();
  // It can also go out of sight while it has the focus, when a search starts.
  useLayoutEffect(() => {
    if (titleHidden && document.activeElement === titleRef.current) detailsRef.current?.focus();
  }, [titleHidden]);
  // The settings behind the score, named only when they differ from the
  // defaults (heuristic 1): "Using: Parent needs · By wheelchair · Open at 9 pm".
  const preset = matchingPreset(used.weights);
  const settingsUsed = [
    preset?.id === "default" ? null : preset ? `${preset.label} needs` : "Custom needs",
    result?.mode === "wheelchair" ? "By wheelchair" : null,
    timeLabel ? `Open at ${timeLabel}` : null,
  ].filter(Boolean);
  const [spotsOpen, setSpotsOpen] = useState(false);
  // The back button can change the spot while the dialog is open.
  useEffect(() => setSpotsOpen(false), [selectedPoint]);
  const canCompare = result && comparable(result, recent).others.length > 0;
  // On phones, a tap on a category or place moves the sheet down to its first
  // part, where a row says what's picked. Focus goes to that row, because
  // what was tapped is now off screen.
  const selectedRef = useRef(null);
  const [focusRow, setFocusRow] = useState(0);
  useLayoutEffect(() => {
    if (focusRow) selectedRef.current?.focus({ preventScroll: true });
  }, [focusRow]);
  function select(next) {
    onSelect(next);
    if (next && (next.category !== selection?.category || next.place)) setFocusRow((n) => n + 1);
  }

  // The gap finder is for walking at any time, so only such a score links to it.
  const canShowGaps = onShowGaps && !loading && result?.mode === "walk" && used.hour === null;
  // Focus goes to its heading, because the button is gone.
  const layerRef = useRef(null);
  const [focusLayer, setFocusLayer] = useState(0);
  useLayoutEffect(() => {
    if (focusLayer) layerRef.current?.focus({ preventScroll: sheet.mobile });
  }, [focusLayer]); // eslint-disable-line react-hooks/exhaustive-deps
  function showGaps(category) {
    onShowGaps(category);
    setFocusLayer((n) => n + 1);
  }

  const layerMore = view !== "walk" && (
    <LayerMore
      view={view}
      borough={borough}
      boroughGrid={boroughGrid}
      gapCategory={gapCategory}
      onCompare={gapCounts && (() => setCompareOpen(true))}
    />
  );
  // Save spot and Compare: beside Share, or on phones at the top of what the
  // open sheet adds.
  const canSave = result && account.enabled && selectedPoint;
  const spotActions = (
    <>
      {canSave && (
        <SaveSpot
          key={selectedPoint.join(",")}
          point={selectedPoint}
          account={account}
          savedPlaces={savedPlaces}
          onNeedSignIn={onSignIn}
          onSaved={onPlaceSaved}
        />
      )}
      {canCompare && (
        <button
          type="button"
          className="button"
          aria-label="Compare with a recent spot"
          disabled={loading}
          onClick={() => setSpotsOpen(true)}
        >
          Compare
        </button>
      )}
    </>
  );
  // Before the first search: right under the address box, one tap to a result.
  const starting = !result && !loading && view === "walk";
  const actions = (
    <div className="actions">
      {sheet.mobile && (
        <button
          ref={detailsRef}
          type="button"
          className="button button--expands"
          aria-expanded={open}
          aria-controls="panel-more"
          onClick={() => {
            // An iPhone leaves the focus in the box when a button is tapped.
            if (searching) /** @type {HTMLElement | null} */ (document.activeElement)?.blur();
            onSheetChange(open ? "peek" : "open");
          }}
        >
          {starting ? "Settings" : "Details"}
          <Icon name="chevron" />
        </button>
      )}
      {starting && (
        <Starters
          onUseLocation={() => {
            onUseLocation();
            titleRef.current?.focus(); // the button is about to go
          }}
          locating={locating}
        />
      )}
      {(result || view !== "walk") && <ShareButton getLink={getLink} wheelchair={mode === "wheelchair"} />}
      {!sheet.mobile && spotActions}
    </div>
  );
  const help = <HelpButton onClick={() => setHelpOpen(true)} />;

  return (
    <aside
      ref={sheet.panelRef}
      className={sheet.className}
      style={sheet.style}
      aria-label="Walk results"
      // During a search on a phone, pressing a button leaves the focus in the box,
      // as an iPhone does. Otherwise the list of suggestions would close and move
      // the button away before the click.
      onMouseDown={(event) => {
        if (sheet.mobile && searching && /** @type {Element} */ (event.target).closest("button"))
          event.preventDefault();
      }}
    >
      {/* On phones, the top of the bottom sheet: swipe it up or down, or tap
          the handle, to move the sheet between hidden, peek, and open. */}
      <div className="panel__top" {...sheet.dragHandlers}>
        {sheet.mobile && (
          <button
            ref={sheet.handleRef}
            type="button"
            className="sheet-handle"
            aria-expanded={open}
            aria-controls="panel-more"
            onClick={sheet.onHandleClick}
          >
            <span className="sheet-handle__bar" aria-hidden="true" />
            <span className="sheet-handle__label">
              {!result && sheetPosition === "hidden" ? "Show the search" : HANDLE_LABELS[sheetPosition]}
            </span>
          </button>
        )}
        {/* What shows at "peek": the title and the score. Inert while hidden. */}
        <div ref={sheet.peekRef} className="panel__peek" inert={sheet.mobile && sheetPosition === "hidden"}>
          <div className={titleInOpenSheet ? "panel__header panel__header--open" : "panel__header"}>
            <h1 ref={titleRef} className="panel__title" tabIndex={-1}>
              NYC 15-Minute City Explorer
            </h1>
            {/* Signing in is optional: searching never needs an account (card 13). */}
            {account.enabled && (
              <button
                type="button"
                className="button button--quiet"
                onClick={() => (account.session ? onOpenAccount() : onSignIn())}
              >
                {account.session ? "Account" : "Sign in"}
              </button>
            )}
          </div>

          {/* Choosing a spot without the map: by address (keyboard and screen readers). */}
          <AddressSearch
            onPick={onPickAddress}
            point={selectedPoint}
            recent={recent}
            searching={sheet.mobile && searching}
            onSearching={setSearching}
          />
          {starting && actions}

          <SharedNotice
            shared={shared}
            onUseMine={() => {
              onUseMine();
              focusTop(); // the button is about to go
            }}
          />
          {/* Every message goes here, in one style (card 14). None takes the focus from someone typing an address. */}
          <div
            className="messages"
            onClick={(event) => /** @type {Element} */ (event.target).closest("button") && focusTop()}
          >
            {serverDown && (
              <Message
                kind="error"
                text="Can't connect. The server may be starting up."
                onRetry={onRetryHealth}
                takeFocus={!searching}
              />
            )}
            {waking && !serverDown && <Message kind="warn" text="Starting up. This can take up to a minute…" />}
            {account.notice && <Message kind={account.notice.kind} text={account.notice.text} />}
            {view !== "walk" && gridError && (
              <Message kind="error" text={gridError.text} onRetry={gridError.retry} takeFocus={!searching} />
            )}
            {message && (
              <Message
                kind={message.kind}
                text={message.text}
                onRetry={message.retry}
                action={message.action}
                takeFocus={!searching}
              />
            )}
          </div>

          {view !== "walk" && (
            <LayerInfo
              view={view}
              grid={grid}
              borough={borough}
              boroughGrid={boroughGrid}
              gridError={gridError}
              gapCategory={gapCategory}
              onGapCategory={onGapCategory}
              titleRef={layerRef}
            >
              {!sheet.mobile && layerMore}
            </LayerInfo>
          )}

          {/* Screen readers announce changes in this region (search started, finished, failed). */}
          <div role="status" aria-live="polite" className="panel__live">
            {!result && !loading && !message && view === "walk" && (
              <p className="panel__intro">
                In a 15-minute city, groceries, transit, a pharmacy, a doctor, a park, and a school are all within a
                15-minute walk. Search an address or pick a spot to see its score out of 100.
              </p>
            )}
            {!result && loading && <p className="visually-hidden">Finding what's nearby…</p>}
            {result && (
              <p className="visually-hidden">
                Score {result.score.score} out of 100. {verdict(result.score.score)}
                {result.score.rank != null && ` ${rankText(result.score.rank)}.`}
              </p>
            )}
          </div>

          {/* The first search: grey stand-ins where the score and rows will be,
          so it's clear something is on its way. */}
          {!result && loading && <ScoreSkeleton />}

          {/* The score and the list turn grey while a new search runs. The
          settings come after the list: the answer first, then what changes it. */}
          {result && (
            <div className="panel__results" aria-busy={loading}>
              <div className="score-summary">
                <p className="score-summary__number" aria-hidden="true">
                  {result.score.score}
                  <span className="score-summary__max">/100</span>
                </p>
                <div>
                  <p className="score-summary__verdict" aria-hidden="true">
                    {verdict(result.score.score)}
                  </p>
                  {/* Cards 12 and 15. Only for walking at any time, which is how the grid was scored. */}
                  {result.score.rank != null && (
                    <p className="score-summary__note">
                      <span className="before-help">{rankText(result.score.rank)}</span>
                      {help}
                    </p>
                  )}
                  {settingsUsed.length > 0 && (
                    <p className="score-summary__note">
                      <span className={result.score.rank == null ? "before-help" : undefined}>
                        Using: {settingsUsed.join(" · ")}
                      </span>
                      {result.score.rank == null && help}
                    </p>
                  )}
                  {result.score.rank == null && settingsUsed.length === 0 && (
                    <p className="score-summary__note">
                      <span className="before-help">How is this scored?</span>
                      {help}
                    </p>
                  )}
                  {result.mode === "wheelchair" && result.barriers.length > 0 && (
                    <p className="score-summary__note">
                      {result.barriers.length === 1 ? "1 corner" : `${result.barriers.length} corners`} nearby{" "}
                      {result.barriers.length === 1 ? "has" : "have"} no curb ramp (
                      <span className="barrier-key" aria-hidden="true" />
                      <span className="visually-hidden">dark diamonds on the map</span>).
                    </p>
                  )}
                </div>
              </div>
              {/* While the sheet is open, the list itself shows it. */}
              {sheet.mobile && !open && (
                <SelectedRow
                  ref={selectedRef}
                  selection={selection}
                  places={places}
                  onClear={() => {
                    onSelect(null);
                    sheet.handleRef.current?.focus(); // the button is about to go
                  }}
                />
              )}
            </div>
          )}
          {!starting && actions}
        </div>
      </div>

      {/* Off screen on phones while the sheet is closed, and then inert, so Tab skips it. */}
      <div id="panel-more" className="panel__more" inert={sheet.mobile && !open}>
        {sheet.mobile && layerMore}
        {!result && loading && <RowsSkeleton />}
        {result && (
          <div className="panel__results" aria-busy={loading}>
            {sheet.mobile && (canSave || canCompare) && <div className="actions">{spotActions}</div>}
            {sheet.mobile && view === "walk" && result.area && (
              <p className="map-key">
                <span className="map-key__swatch" aria-hidden="true" />
                Shaded: {areaLabel}
              </p>
            )}
            <ul className="category-list" id="category-list">
              {CATEGORIES.map((category) => (
                <CategoryRow
                  key={category.id}
                  category={category}
                  result={categoryById[category.id]}
                  places={places}
                  selection={selection}
                  onSelect={select}
                  hourLabel={timeLabel && formatHour(used.hour)}
                  onShowGaps={canShowGaps ? showGaps : undefined}
                />
              ))}
            </ul>
          </div>
        )}

        {/* One group, so the settings stack without the panel's gap between them. */}
        <div className="settings">
          {/* The key starts it fresh when a shared visit ends. */}
          <TimeOfDay key={shared ? "shared" : "own"} hour={hour} weekday={weekday} onChange={onTimeChange} />
          <NeedsProfile weights={weights} onChange={onWeightsChange} mode={mode} onModeChange={onModeChange} />
          {account.session && (
            // The key starts it fresh for someone else.
            <SavedPlaces
              key={account.session.user.id}
              places={savedPlaces}
              failed={savedPlacesError}
              onGo={onGoToPlace}
              onRemove={onRemovePlace}
            />
          )}
        </div>
        {/* At the end, after the settings: read once, so not in the header. */}
        <p className="panel__footer">
          <button type="button" className="text-link" onClick={() => setAboutOpen(true)}>
            About
          </button>
          <a className="text-link" href="/how-it-works.html" target="_blank" rel="noreferrer">
            How it works
          </a>
          <a className="text-link" href="/borough-gaps.html" target="_blank" rel="noreferrer">
            Boroughs compared
          </a>
        </p>
      </div>
      {/* Out here and not in LayerInfo: that's in the part of the sheet a finger
          drags, where the dialog couldn't scroll. */}
      <BoroughGaps
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        counts={gapCounts}
        categoryId={gapCategory}
        onCategory={onGapCategory}
      />
      <About open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} title="How the score works">
        <div className="dialog__body">
          <p>
            Each kind of place gets 0 to 100 from how close its nearest few are: full points within a 3-minute walk,
            about half at 8 minutes, almost none at 15.
          </p>
          <p>
            The score out of 100 averages the six, weighted by your needs. By default groceries count most, then the
            subway.
          </p>
          <p>
            &ldquo;Better than 72% of Manhattan&rdquo; compares this spot with every 100 m square of the borough where
            people live, scored the same way.
          </p>
          {result && (
            <p>Here, the nearest place of each kind is {result.score.proximity_minutes} minutes away on average.</p>
          )}
        </div>
      </Dialog>
      {canCompare && (
        <CompareSpots
          open={spotsOpen}
          onClose={() => setSpotsOpen(false)}
          result={result}
          recent={recent}
          settingsUsed={settingsUsed}
        />
      )}
    </aside>
  );
}

// What the handle does when tapped, for screen readers.
const HANDLE_LABELS = {
  hidden: "Show the score",
  peek: "Open settings and categories",
  open: "Close settings and categories",
};
// Tapping the handle moves the sheet one step: hidden to peek, peek to open,
// open back to peek. Swiping down from peek hides it.
const TAP_NEXT = { hidden: "peek", peek: "open", open: "peek" };

// With less than this below the sheet's top part, about two categories, there's
// too little for a finger to scroll the open sheet by.
const MIN_SCROLL_PX = 88;

// How far a swipe must move, in pixels, before it counts as a swipe and not a tap.
const SWIPE_START_PX = 8;

// The bottom sheet on phones. It is nearly as tall as the screen and slides
// down to show less: most of it ("open"), just the search box and score
// ("peek"), or just the handle ("hidden"). It follows the finger while
// dragging, then snaps to the nearest position in the direction of the swipe.
// While the address box is in use (searching) it's all the way up, whatever
// its position, and goes back to that after.
function useSheet(position, onChange, searching) {
  const mobile = useMediaQuery("(max-width: 767px)");
  const panelRef = useRef(null);
  const handleRef = useRef(null);
  const peekRef = useRef(null);
  const drag = useRef(null);
  const positionRef = useRef(position);
  positionRef.current = position;
  // When the last drag ended. The click that follows a drag isn't a tap.
  const dragEndedAt = useRef(0);
  // How far down the sheet slides for each position, measured.
  const [offsets, setOffsets] = useState({ open: 0, peek: 0, hidden: 0 });
  // The offset while a finger is on the sheet, or null.
  const [dragOffset, setDragOffset] = useState(null);

  useLayoutEffect(() => {
    if (!mobile) {
      // The phone was turned: a swipe under way ends here.
      drag.current = null;
      setDragOffset(null);
      return;
    }
    const measure = () => {
      if (panelRef.current) setOffsets(sheetOffsets(panelRef.current));
    };
    measure();
    // The first time, straight there: it was drawn open to be measured, and
    // would otherwise slide down on every visit.
    const panel = panelRef.current;
    panel.style.transition = "none";
    panel.style.setProperty("--sheet-offset", `${sheetOffsets(panel)[positionRef.current]}px`);
    panel.getBoundingClientRect(); // applies it before the transition is back
    panel.style.transition = "";
    const observer = new ResizeObserver(measure);
    observer.observe(peekRef.current);
    observer.observe(panelRef.current);
    // Its padding follows the height of the map's buttons, as the open position does.
    observer.observe(panel.querySelector(".panel__more"), { box: "border-box" });
    return () => observer.disconnect();
  }, [mobile]);

  // Leaving "open" scrolls back to the top, so the score is what shows.
  useLayoutEffect(() => {
    if (mobile && position !== "open" && panelRef.current) panelRef.current.scrollTop = 0;
  }, [mobile, position]);

  // An iPhone also pushes the page up to show the box, which the sheet already
  // has. Not while zoomed in, when moving around the page does the same.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!mobile || !searching || !viewport) return;
    const undo = () => viewport.scale === 1 && viewport.offsetTop > 0 && window.scrollTo(0, 0);
    viewport.addEventListener("resize", undo);
    viewport.addEventListener("scroll", undo);
    return () => {
      viewport.removeEventListener("resize", undo);
      viewport.removeEventListener("scroll", undo);
    };
  }, [mobile, searching]);

  const restOffset = searching ? 0 : offsets[position];
  // The top part fills the sheet: when open, it scrolls, and only the handle
  // moves the sheet (see layout.css).
  const full = mobile && !searching && offsets.peek - offsets.open < MIN_SCROLL_PX;
  const clamp = (y) => Math.min(offsets.hidden, Math.max(searching ? 0 : offsets.open, y));

  const dragHandlers = mobile
    ? {
        onPointerDown(event) {
          if (drag.current && !event.isPrimary) return; // a second finger
          if (event.target.closest(".search__list")) return; // it scrolls
          if (full && position === "open" && !handleRef.current.contains(event.target)) return;
          drag.current = { y: event.clientY, start: restOffset, moving: false, id: event.pointerId };
        },
        onPointerMove(event) {
          const d = drag.current;
          if (d?.id !== event.pointerId) return;
          const dy = event.clientY - d.y;
          if (!d.moving) {
            if (Math.abs(dy) < SWIPE_START_PX) return;
            d.moving = true;
            // Caught while it was still sliding: go on from where it is.
            const panel = panelRef.current;
            if (panel.getAnimations?.().length) d.start = panel.getBoundingClientRect().top - panel.offsetTop - dy;
            // Only now take over the pointer, so taps on buttons still work.
            event.currentTarget.setPointerCapture(d.id);
          }
          setDragOffset(clamp(d.start + dy));
        },
        onPointerUp(event) {
          const d = drag.current;
          if (d?.id !== event.pointerId) return;
          drag.current = null;
          if (!d.moving) return;
          const end = clamp(d.start + event.clientY - d.y);
          // The positions past the start in the direction of the swipe; of
          // those, the one nearest to where the finger let go. With none left
          // above, the sheet is open (with large text, peek can be as tall).
          const up = event.clientY < d.y;
          const ahead = Object.entries(offsets).filter(([, y]) => (up ? y < d.start : y > d.start));
          const [next] = ahead.sort((a, b) => Math.abs(a[1] - end) - Math.abs(b[1] - end))[0] ?? [
            up ? "open" : position,
          ];
          dragEndedAt.current = performance.now();
          setDragOffset(null);
          if (Math.abs(event.clientY - d.y) < SWIPE_START_PX) return; // back where it started
          if (searching) /** @type {HTMLElement | null} */ (document.activeElement)?.blur(); // which ends the search
          onChange(next);
        },
        onPointerCancel(event) {
          if (drag.current?.id !== event.pointerId) return;
          drag.current = null;
          setDragOffset(null);
        },
      }
    : {};

  return {
    mobile,
    panelRef,
    handleRef,
    peekRef,
    dragHandlers,
    onHandleClick() {
      if (performance.now() - dragEndedAt.current < 300) return;
      if (searching) return /** @type {HTMLElement | null} */ (document.activeElement)?.blur();
      onChange(TAP_NEXT[position]);
    },
    className: [
      "panel",
      mobile && `panel--${position}`,
      mobile && searching && "panel--searching",
      full && "panel--full",
      dragOffset !== null && "panel--dragging",
    ]
      .filter(Boolean)
      .join(" "),
    // A CSS variable is the one inline style: the offset is measured, not designed.
    style: mobile ? { "--sheet-offset": `${dragOffset ?? restOffset}px` } : undefined,
  };
}

// Grey blocks shaped like the score, and below it the six category rows, shown
// while the first search runs. Each is in the part of the sheet where the real
// ones go, so nothing moves when they arrive. Hidden from screen readers,
// which hear "Finding what's nearby…" instead.
function ScoreSkeleton() {
  return (
    <div className="skeleton" aria-hidden="true">
      <div className="skeleton__score">
        <span className="skeleton__block skeleton__number" />
        <span className="skeleton__lines">
          <span className="skeleton__block skeleton__line" />
          <span className="skeleton__block skeleton__line skeleton__line--short" />
        </span>
      </div>
    </div>
  );
}

function RowsSkeleton() {
  return (
    <div className="skeleton" aria-hidden="true">
      {CATEGORIES.map((c) => (
        <div key={c.id} className="skeleton__row">
          <span className="skeleton__block skeleton__dot" />
          <span className="skeleton__block skeleton__line" />
        </div>
      ))}
    </div>
  );
}

// "How is this scored?" as a small circled "?" at the end of a line: one
// character wide, so it never wraps onto a line of its own. Its name for
// screen readers, and its tooltip, is the full question.
function HelpButton({ onClick }) {
  return (
    <button
      type="button"
      className="help-button"
      onClick={onClick}
      aria-label="How is this scored?"
      title="How is this scored?"
    />
  );
}
