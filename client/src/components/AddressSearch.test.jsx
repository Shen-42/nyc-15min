import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AddressSearch from "./AddressSearch";

beforeEach(() => {
  vi.useFakeTimers();
  // GeoSearch never answers: a request only ends when it's aborted.
  vi.stubGlobal(
    "fetch",
    vi.fn((url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))))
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
