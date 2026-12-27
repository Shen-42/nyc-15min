import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AdminPanel from "./AdminPanel";

afterEach(cleanup);

it("says when a data refresh couldn't be asked for", async () => {
  // F24 in chaos/FAULTS.md: nothing was said.
  const authFetch = vi.fn(async (path) => {
    if (path === "/api/admin/refresh") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify({ days: [], totals: { profiles: 1, saved_places: 2 } }));
  });
  render(<AdminPanel authFetch={authFetch} />);
  fireEvent.click(screen.getByRole("button", { name: "Start data refresh" }));
  expect((await screen.findByRole("status")).textContent).toMatch(/Couldn't reach the server/);
  expect(screen.getByRole("button", { name: "Start data refresh" }).disabled).toBe(false);
});
