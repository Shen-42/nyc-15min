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
