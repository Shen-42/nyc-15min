import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import AdminPanel from "./AdminPanel";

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

it("says how long a data refresh takes, and links to the run", async () => {
  const runs = "https://github.com/someone/somewhere/actions";
  const authFetch = vi.fn(async (path) =>
    path === "/api/admin/refresh"
      ? new Response(JSON.stringify({ started: true, runs }))
      : new Response(JSON.stringify({ days: [], totals: { profiles: 1, saved_places: 2 } })),
  );
  render(<AdminPanel authFetch={authFetch} />);
  fireEvent.click(screen.getByRole("button", { name: "Start data refresh" }));
  const status = await screen.findByRole("status");
  expect(status.textContent).toMatch(/Data refresh started\. It takes 1 to 4 hours\./);
  expect(within(status).getByRole("link").getAttribute("href")).toBe(runs);
});
