import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AddressSearch from "./AddressSearch";

beforeEach(() => {
  vi.useFakeTimers();
  // GeoSearch never answers: a request only ends when it's aborted.
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
const type = (value) => {
  fireEvent.focus(screen.getByRole("combobox"));
  fireEvent.change(screen.getByRole("combobox"), { target: { value } });
};
const status = () => screen.getByRole("status").textContent;

it("gives up on address search when it doesn't answer", async () => {
  // F17 in chaos/FAULTS.md: "Searching…" stayed for good.
  render(<AddressSearch onPick={() => {}} />);
  type("120 bro");
  await wait(1000);
  expect(status()).toBe("Searching…");
  await wait(10_000);
  expect(status()).toMatch(/isn't working right now/);
});

it("doesn't call it broken when a newer keystroke replaces a request", async () => {
  render(<AddressSearch onPick={() => {}} />);
  type("120 bro");
  await wait(6000);
  type("120 broadway");
  await wait(6000);
  expect(status()).toBe("Searching…");
});

it("keeps the browser from clearing the box when Escape closes the list", () => {
  render(<AddressSearch onPick={() => {}} />);
  type("120 bro");
  const allowed = fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
  expect(allowed).toBe(false);
  expect(screen.getByRole("combobox").value).toBe("120 bro");
});

const enter = () => fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
const labels = (onPick) => onPick.mock.calls.map(([result]) => result.label);

// GeoSearch takes a second, and answers with two addresses named after the query.
function answerAfterASecond() {
  const feature = (label) => ({ geometry: { type: "Point", coordinates: [-74, 40.7] }, properties: { label } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const query = new URL(url).searchParams.get("text");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return { ok: true, json: async () => ({ features: [feature(`${query} first`), feature(`${query} second`)] }) };
    }),
  );
}

it("picks a suggestion with the main button only", async () => {
  answerAfterASecond();
  const onPick = vi.fn();
  render(<AddressSearch onPick={onPick} />);
  type("120 bro");
  await wait(2000);
  fireEvent.mouseDown(screen.getByRole("option", { name: "120 bro second" }), { button: 2 });
  expect(labels(onPick)).toEqual([]);
  fireEvent.mouseDown(screen.getByRole("option", { name: "120 bro second" }), { button: 0 });
  expect(labels(onPick)).toEqual(["120 bro second"]);
});

it.each([
  ["before the new search starts", 100],
  ["while the new search is running", 600],
])("doesn't pick the last query's suggestion on Enter %s", async (_, ms) => {
  answerAfterASecond();
  const onPick = vi.fn();
  render(<AddressSearch onPick={onPick} />);
  type("120 bro");
  await wait(2000);
  type("120 broadway");
  await wait(ms);
  enter();
  expect(labels(onPick)).toEqual([]);
  await wait(2000);
  enter();
  expect(labels(onPick)).toEqual(["120 broadway first"]);
});

it("picks the first suggestion on Enter when the list opens under a still mouse", async () => {
  answerAfterASecond();
  const onPick = vi.fn();
  render(<AddressSearch onPick={onPick} />);
  type("120 bro");
  await wait(2000);
  // Browsers send these when something appears under the mouse, WebKit both.
  fireEvent.mouseEnter(screen.getByRole("option", { name: "120 bro second" }));
  fireEvent.mouseMove(screen.getByRole("option", { name: "120 bro second" }));
  enter();
  expect(labels(onPick)).toEqual(["120 bro first"]);
});

it("doesn't move to the first suggestion on Enter after another was picked", async () => {
  answerAfterASecond();
  const onPick = vi.fn();
  render(<AddressSearch onPick={onPick} />);
  type("120 bro");
  await wait(2000);
  fireEvent.mouseDown(screen.getByRole("option", { name: "120 bro second" }));
  enter();
  expect(labels(onPick)).toEqual(["120 bro second"]);
});

it("counts one suggestion as one", async () => {
  const feature = { geometry: { type: "Point", coordinates: [-74, 40.7] }, properties: { label: "120 Broadway" } };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ features: [feature] }) })),
  );
  render(<AddressSearch onPick={() => {}} recent={[{ label: "1 Fordham Plaza", lat: 40.86, lng: -73.89 }]} />);
  fireEvent.focus(screen.getByRole("combobox"));
  expect(status()).toBe("1 recent spot. Use the arrow keys to choose.");
  type("120 bro");
  await wait(1000);
  expect(status()).toBe("1 address. Use the arrow keys to choose.");
});

it("leaves the keys of an input method (IME) alone", async () => {
  answerAfterASecond();
  const onPick = vi.fn();
  render(<AddressSearch onPick={onPick} />);
  type("120 bro");
  await wait(2000);
  // Browsers give a key that the input method handles the code 229.
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter", keyCode: 229 });
  expect(labels(onPick)).toEqual([]);
  enter();
  expect(labels(onPick)).toEqual(["120 bro first"]);
});

it("searches for new text after the address in the box is picked again", async () => {
  answerAfterASecond();
  render(<AddressSearch onPick={() => {}} />);
  type("120 bro");
  await wait(2000);
  fireEvent.mouseDown(screen.getByRole("option", { name: "120 bro first" }));
  fireEvent.focus(screen.getByRole("combobox"));
  fireEvent.mouseDown(screen.getByRole("option", { name: "120 bro first" }));
  type("1 fordham plaza");
  await wait(2000);
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
    "1 fordham plaza first",
    "1 fordham plaza second",
  ]);
});

it("gives up in WebKit too, which calls every abort an AbortError", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url, { signal }) =>
        new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(new DOMException("Fetch is aborted", "AbortError"))),
        ),
    ),
  );
  render(<AddressSearch onPick={() => {}} />);
  type("120 bro");
  await wait(10_000);
  expect(status()).toMatch(/isn't working right now/);
});

it("scrolls to the suggestion the arrow keys move to", async () => {
  answerAfterASecond();
  const scrolledTo = [];
  Element.prototype.scrollIntoView = function () {
    scrolledTo.push(this.textContent);
  };
  render(<AddressSearch onPick={() => {}} />);
  type("120 bro");
  await wait(2000);
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" }); // the next key opens the list again
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowUp" });
  delete Element.prototype.scrollIntoView;
  expect(scrolledTo).toEqual(["120 bro first", "120 bro second", "120 bro first"]);
});
