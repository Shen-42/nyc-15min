import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import SavedPlaces from "./SavedPlaces";

afterEach(cleanup);

const PLACES = ["Home", "Work", "Gym"].map((name, i) => ({ id: name, name, created_at: `2026-12-0${i + 1}` }));

// Removes at once and puts back what the server refuses, like useAccountData.
// Returns the names asked for.
function open({ refuse } = {}) {
  const asked = [];
  function List() {
    const [places, set] = useState(PLACES);
    const remove = async (place) => {
      asked.push(place.name);
      set((list) => list.filter((p) => p.id !== place.id));
      if (!refuse) return;
      await null;
      set(PLACES);
      return refuse;
    };
    return <SavedPlaces places={places} onGo={() => {}} onRemove={remove} />;
  }
  const { container } = render(<List />);
  return { asked, details: container.querySelector("details") };
}
// What a second press in the same spot lands on.
const pressRow = (i) => fireEvent.click(screen.getAllByRole("listitem")[i].querySelector(".button"));
const rows = () => screen.queryAllByRole("listitem").map((row) => row.textContent);

it("doesn't remove the next place when Remove is pressed twice", () => {
  const { asked } = open();
  pressRow(1);
  pressRow(1);
  expect(asked).toEqual(["Work"]);
  pressRow(2);
  expect(asked).toEqual(["Work", "Gym"]);
});

it("keeps the focus on the button that was pressed", () => {
  open();
  const button = screen.getByRole("button", { name: "Remove Work" });
  button.focus();
  fireEvent.click(button);
  expect(document.activeElement).toBe(button);
  expect(button.textContent).toBe("Removed");
});

it("says why under the place, and offers Remove again, if it couldn't be removed", async () => {
  const { asked } = open({ refuse: "Couldn't remove Work. Try again." });
  pressRow(1);
  const why = await screen.findByRole("alert");
  // Above the list, it would move another place under the second press.
  expect(screen.getAllByRole("listitem")[1].contains(why)).toBe(true);
  pressRow(1);
  expect(asked).toEqual(["Work", "Work"]);
  await screen.findByRole("alert");
});

it("drops removed places when the list is closed", () => {
  const { details } = open();
  details.open = true;
  [0, 1, 2].forEach(pressRow);
  expect(rows()).toHaveLength(3);
  details.open = false;
  fireEvent(details, new Event("toggle"));
  expect(rows()).toEqual([]);
  expect(screen.getByText(/Nothing saved yet/)).toBeTruthy();
});
