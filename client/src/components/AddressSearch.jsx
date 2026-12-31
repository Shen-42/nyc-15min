import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { findAddresses } from "../data/geosearch";
import Icon from "./Icon";

// Typing waits this long after the last key before asking for suggestions.
const DEBOUNCE_MS = 250;
const MIN_LETTERS = 3;
// It normally answers within a second. After this long, say it isn't working.
const GIVE_UP_MS = 8000;

const STATUS_TEXT = {
  loading: "Searching…",
  none: "No address in NYC matches that. Try a house number and street, like 120 Broadway.",
  error: "Address search isn't working right now. You can still click the map.",
};

// "Search an address": a way to pick a spot without the map, so keyboard
// and screen reader users can use the site too. It follows the ARIA
// combobox pattern: arrow keys move through the suggestions, Enter picks
// one, Escape closes the list (or clears the box if it's already closed).
// With the box empty, the list shows the last few spots looked at
// (heuristic 6), and pressing / anywhere jumps to the box (heuristic 7).
//
// On phones the sheet moves up while the box is in use, so the suggestions
// aren't behind the keyboard. onSearching(true or false) says when that starts
// and ends, and searching, true meanwhile, adds a Cancel button.
/**
 * @param {{ onPick: (result: any) => void, point?: number[], recent?: any[], searching?: boolean,
 *   onSearching?: (searching: boolean) => void }} props
 */
export default function AddressSearch({ onPick, point, recent = [], searching = false, onSearching = () => {} }) {
  const [text, setText] = useState("");
  const [results, setResults] = useState([]);
  const [resultsFor, setResultsFor] = useState(""); // the query that results answer
  const [status, setStatus] = useState(null); // a key of STATUS_TEXT, or null
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // Set when a suggestion is picked, so filling the box with its label
  // doesn't start another search.
  const picked = useRef(false);
  // The spot whose address is in the box, as text, until the text is edited.
  const pickedPoint = useRef(null);
  const input = useRef(null);
  const id = useId();
  const listId = `${id}-list`;
  // An empty box lists recent spots; typing lists addresses.
  const showingRecent = text.trim() === "";
  const options = showingRecent ? recent : results;

  // "/" jumps to the box from anywhere, unless typing somewhere else.
  useEffect(() => {
    function onKey(event) {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target.closest?.("input, textarea, select, [contenteditable='true'], dialog[open]")) return;
      event.preventDefault();
      input.current?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const query = text.trim();
    if (picked.current) {
      picked.current = false;
      return;
    }
    if (query.length < MIN_LETTERS) {
      setResults([]);
      setStatus(null);
      return;
    }
    const controller = new AbortController();
    let giveUp = null;
    const timer = setTimeout(async () => {
      setStatus("loading");
      giveUp = setTimeout(
        () => controller.abort(new DOMException("Address search took too long", "TimeoutError")),
        GIVE_UP_MS,
      );
      try {
        const found = await findAddresses(query, { signal: controller.signal });
        setResults(found);
        setResultsFor(query);
        setActive(-1);
        setStatus(found.length ? null : "none");
      } catch {
        // A newer keystroke took over. The error can't tell: in WebKit, and in
        // Firefox once the answer has started, running out of time is an AbortError too.
        if (controller.signal.reason?.name === "AbortError") return;
        setResults([]);
        setStatus("error");
      } finally {
        clearTimeout(giveUp);
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      clearTimeout(giveUp);
      controller.abort();
    };
  }, [text]);

  // Another spot was chosen some other way: the address isn't its.
  useEffect(() => {
    if (!pickedPoint.current || String(point) === pickedPoint.current) return;
    pickedPoint.current = null;
    setText("");
  }, [point]);

  function pick(result) {
    picked.current = result.label !== text; // the same text starts no search to skip
    pickedPoint.current = String([result.lat, result.lng]);
    setText(result.label);
    setOpen(false);
    setActive(-1);
    if (searching) input.current?.blur(); // puts the keyboard and the sheet away
    onSearching(false);
    onPick(result);
  }

  function moveTo(i) {
    // Drawn at once: the list may have been closed.
    flushSync(() => {
      setOpen(true);
      setActive(i);
    });
    document.getElementById(`${listId}-${i}`)?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(event) {
    if (event.keyCode === 229) return; // for an input method (IME), such as Enter to finish a word
    if (event.key === "ArrowDown" && options.length) {
      event.preventDefault();
      moveTo((active + 1) % options.length);
    } else if (event.key === "ArrowUp" && options.length) {
      event.preventDefault();
      moveTo(active <= 0 ? options.length - 1 : active - 1);
    } else if (event.key === "Enter" && options.length && (open || !showingRecent)) {
      event.preventDefault();
      // Enter alone takes the first suggestion, unless the list is still the last query's.
      if (active >= 0 || showingRecent || resultsFor === text.trim()) pick(options[Math.max(active, 0)]);
    } else if (event.key === "Escape") {
      event.preventDefault(); // some browsers clear the box themselves
      if (open) setOpen(false);
      else setText("");
    }
  }

  const showList = open && options.length > 0;
  return (
    <div
      className="search"
      role="search"
      onFocus={(event) => event.target === input.current && onSearching(true)}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && onSearching(false)}
    >
      <label htmlFor={`${id}-input`} className="visually-hidden">
        Search an address in New York City
      </label>
      {/* The box, with an ✕ to clear it: phones don't all show one. */}
      <div className="search__row">
        <div className="search__field">
          <input
            ref={input}
            id={`${id}-input`}
            className="field__input search__input"
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showList}
            aria-controls={listId}
            aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
            aria-keyshortcuts="/"
            placeholder="Search an address"
            autoComplete="off"
            enterKeyHint="search"
            value={text}
            onChange={(event) => {
              pickedPoint.current = null;
              setText(event.target.value);
              setOpen(true);
              setActive(-1);
              onSearching(true); // again, if an address was just picked
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={onKeyDown}
          />
          {text && (
            <button
              type="button"
              className="icon-button search__clear"
              aria-label="Clear the search"
              // The box keeps the focus, so the sheet and keyboard stay put.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setText("");
                setResults([]);
                setActive(-1);
                input.current?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          )}
        </div>
        {searching && (
          <button
            type="button"
            className="button button--quiet"
            onClick={(event) => {
              setOpen(false);
              input.current?.blur();
              event.currentTarget.blur();
            }}
          >
            Cancel
          </button>
        )}
      </div>
      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="search__list"
          aria-label={showingRecent ? "Recent spots" : "Addresses"}
        >
          {showingRecent && (
            <li role="presentation" className="search__heading">
              Recent
            </li>
          )}
          {options.map((result, i) => (
            <li
              key={`${result.label}-${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className="search__option"
              // mousedown, not click: a click would come after the box loses
              // focus, and losing focus closes the list.
              onMouseDown={(event) => {
                event.preventDefault();
                if (event.button === 0) pick(result);
              }}
              // Only a mouse that moves: the list can open or scroll under a still one.
              onMouseMove={(event) => (event.movementX || event.movementY) && setActive(i)}
            >
              {result.label}
            </li>
          ))}
        </ul>
      )}
      {/* Read out by screen readers: how many suggestions, or what went wrong. */}
      <p className={open && status ? "search__status" : "visually-hidden"} role="status">
        {open &&
          (showingRecent
            ? recent.length
              ? `${recent.length === 1 ? "1 recent spot" : `${recent.length} recent spots`}. Use the arrow keys to choose.`
              : ""
            : status
              ? STATUS_TEXT[status]
              : results.length
                ? `${results.length === 1 ? "1 address" : `${results.length} addresses`}. Use the arrow keys to choose.`
                : "")}
      </p>
    </div>
  );
}
