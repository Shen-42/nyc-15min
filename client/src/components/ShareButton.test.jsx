import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ShareButton from "./ShareButton";

let copied;
beforeEach(() => {
  copied = [];
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: (text) => Promise.resolve(copied.push(text)) },
    configurable: true,
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete navigator.clipboard;
});

const getLink = (includeWheelchair) => (includeWheelchair ? "link+wheelchair" : "link");
const button = (name) => screen.getByRole("button", { name });
const box = () => screen.getByRole("checkbox", { name: "Include wheelchair mode" });

it("copies the link in one press when walking", async () => {
  render(<ShareButton getLink={getLink} wheelchair={false} />);
  fireEvent.click(button("Share"));
  await waitFor(() => expect(button("Link copied")).toBeTruthy());
  expect(copied).toEqual(["link"]);
});

it("asks first in wheelchair mode, with the box unticked, and leaves the mode out", async () => {
  render(<ShareButton getLink={getLink} wheelchair />);
  fireEvent.click(button("Share"));
  expect(copied).toEqual([]);
  expect(box().checked).toBe(false);
  expect(document.activeElement).toBe(box());
  expect(screen.getByText(/the score they see may differ/)).toBeTruthy();
  fireEvent.click(button("Copy link"));
  await waitFor(() => expect(copied).toEqual(["link"]));
});

it("includes the mode only for the link it was ticked for", async () => {
  render(<ShareButton getLink={getLink} wheelchair />);
  fireEvent.click(button("Share"));
  fireEvent.click(box());
  fireEvent.click(button("Copy link"));
  await waitFor(() => expect(copied).toEqual(["link+wheelchair"]));
  fireEvent.click(button(/Share|Link copied/));
  expect(box().checked).toBe(false);
});

it("gives focus back to Share when closed", () => {
  render(<ShareButton getLink={getLink} wheelchair />);
  fireEvent.click(button("Share"));
  fireEvent.click(box());
  fireEvent.keyDown(box(), { key: "Escape" });
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(document.activeElement).toBe(button("Share"));
  expect(copied).toEqual([]);
});

// A phone whose share sheet fails with the given error.
function failShareSheet(name) {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("navigator", {
    share: () => Promise.reject(new DOMException("", name)),
    clipboard: navigator.clipboard,
  });
}

it("copies the link when the share sheet fails", async () => {
  failShareSheet("NotAllowedError");
  render(<ShareButton getLink={getLink} wheelchair={false} />);
  fireEvent.click(button("Share"));
  await waitFor(() => expect(button("Link copied")).toBeTruthy());
  expect(copied).toEqual(["link"]);
});

it("shows the link when the share sheet fails and copying is blocked", async () => {
  failShareSheet("NotAllowedError");
  navigator.clipboard.writeText = () => Promise.reject(new DOMException("", "NotAllowedError"));
  const prompt = vi.fn();
  vi.stubGlobal("prompt", prompt);
  render(<ShareButton getLink={getLink} wheelchair={false} />);
  fireEvent.click(button("Share"));
  await waitFor(() => expect(prompt).toHaveBeenCalledWith("Copy this link:", "link"));
});

it.each([
  ["is closed", "AbortError"],
  ["is already open", "InvalidStateError"],
])("does nothing more when the share sheet %s", async (_, error) => {
  failShareSheet(error);
  render(<ShareButton getLink={getLink} wheelchair={false} />);
  fireEvent.click(button("Share"));
  await new Promise((resolve) => setTimeout(resolve));
  expect(copied).toEqual([]);
});
