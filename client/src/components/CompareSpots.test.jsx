import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CATEGORIES } from "../data/categories";
import CompareSpots from "./CompareSpots";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete HTMLDialogElement.prototype.showModal;
});

it("says when the other spot's score can't be read", async () => {
  // F10 in chaos/FAULTS.md: the column stayed blank.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}")),
  );
  const spots = [
    { label: "Here", lat: 40.7, lng: -73.9 },
    { label: "There", lat: 40.8, lng: -73.95 },
  ];
  const categories = CATEGORIES.map((c) => ({ category: c.id, score: 45, counted: true, nearest: [] }));
  const result = { asked: "lat=40.70000&lng=-73.90000", used: { hour: null }, score: { score: 45, categories } };
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true; // jsdom has none
  };
  render(<CompareSpots open onClose={() => {}} result={result} recent={spots} settingsUsed={[]} />);
  await act(async () => {});
  expect(screen.getByRole("alert").textContent).toMatch(/our side/);
});
