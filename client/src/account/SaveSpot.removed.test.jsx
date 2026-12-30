import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SaveSpot from "./SaveSpot";

afterEach(cleanup);

it("can save the spot again once the saved place is removed", async () => {
  const place = { id: "p1", name: "Home" };
  const account = { session: {}, authFetch: async () => Response.json(place) };
  const point = [40.7, -73.9];
  let savedPlaces = [];
  const spot = () => (
    <SaveSpot point={point} account={account} savedPlaces={savedPlaces} onSaved={(p) => (savedPlaces = [p])} />
  );
  const { rerender } = render(spot());
  fireEvent.click(screen.getByRole("button", { name: "Save spot" }));
  fireEvent.change(screen.getByLabelText("Name this spot"), { target: { value: "Home" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(savedPlaces).toEqual([place]));
  rerender(spot());
  expect((await screen.findByRole("status")).textContent).toBe("Saved as “Home”.");
  savedPlaces = [];
  rerender(spot());
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save as “Home”" }));
  expect(screen.getByLabelText("Name this spot").value).toBe("Home");
});
