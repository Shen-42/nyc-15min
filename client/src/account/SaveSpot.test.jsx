import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SaveSpot from "./SaveSpot";

afterEach(cleanup);

it("asks to sign in when signed out while naming the spot", () => {
  const onNeedSignIn = vi.fn();
  const authFetch = vi.fn(async () => {
    throw new Error("Sign in to continue.");
  });
  const spot = (session) => (
    <SaveSpot point={[40.7, -73.9]} account={{ session, authFetch }} onNeedSignIn={onNeedSignIn} onSaved={() => {}} />
  );
  const { rerender } = render(spot({}));
  fireEvent.click(screen.getByRole("button", { name: "Save spot" }));
  fireEvent.change(screen.getByLabelText("Name this spot"), { target: { value: "Home" } });
  rerender(spot(null)); // signed out in another tab
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onNeedSignIn).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Name this spot").value).toBe("Home");
});

// F13 in chaos/FAULTS.md: when the first answer was lost, the second try made a copy.
it("saves again under the same id after a failure, and under a new one for another name", async () => {
  const authFetch = vi.fn(async () => new Response("{}", { status: 503 }));
  render(<SaveSpot point={[40.7, -73.9]} account={{ session: {}, authFetch }} onSaved={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Save spot" }));
  const save = async (name) => {
    fireEvent.change(screen.getByLabelText("Name this spot"), { target: { value: name } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("alert");
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Save" }).disabled).toBe(false));
    return JSON.parse(authFetch.mock.lastCall[1].body).id;
  };
  const first = await save("Home");
  expect(first).toMatch(/^[0-9a-f-]{36}$/);
  expect(await save("Home")).toBe(first);
  expect(await save("Work")).not.toBe(first);
});

it("doesn't bring back an old error when opened again", async () => {
  const authFetch = async () =>
    Response.json({ detail: "You can save up to 50 places. Remove one first." }, { status: 409 });
  render(<SaveSpot point={[40.7, -73.9]} account={{ session: {}, authFetch }} onSaved={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Save spot" }));
  fireEvent.change(screen.getByLabelText("Name this spot"), { target: { value: "Home" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Save spot" }));
  expect(screen.queryByRole("alert")).toBeNull();
});
