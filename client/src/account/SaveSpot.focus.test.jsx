import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SaveSpot from "./SaveSpot";

afterEach(cleanup);

// Where the keyboard goes when the form closes.
const open = () => {
  const account = { session: {}, authFetch: async () => Response.json({ id: "p1", name: "Home" }) };
  render(
    <>
      <SaveSpot point={[40.7, -73.9]} account={account} savedPlaces={[{ id: "p1" }]} onSaved={() => {}} />
      <input aria-label="Address" />
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save spot" }));
  fireEvent.change(screen.getByLabelText("Name this spot"), { target: { value: "Home" } });
};

it("goes back to Save spot after Cancel", () => {
  open();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Save spot" }));
});

it("goes to the message after saving", async () => {
  open();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole("status")));
});

it("stays put if it has already moved on", async () => {
  open();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  screen.getByLabelText("Address").focus();
  await screen.findByRole("status");
  expect(document.activeElement).toBe(screen.getByLabelText("Address"));
});
