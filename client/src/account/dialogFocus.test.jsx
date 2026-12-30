import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AccountDialog from "./AccountDialog";
import AuthDialog from "./AuthDialog";

const auth = vi.hoisted(() => ({ resetPasswordForEmail: async () => ({ error: null }) }));
vi.mock("./supabase", () => ({ loadSupabase: async () => ({ auth }) }));

// jsdom has no showModal. In a browser it shows the dialog and puts the focus
// on its first button, and what's inside can't have the focus before that.
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
    this.querySelector("button").focus();
  };
});
afterEach(() => {
  cleanup();
  delete HTMLDialogElement.prototype.showModal;
});

const press = (name) => {
  const button = screen.getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
};
const focused = () => document.activeElement;

it("starts in the first field, and again at each step", async () => {
  render(<AuthDialog open onClose={() => {}} />);
  const email = () => screen.getByLabelText("Email");
  expect(focused()).toBe(email());
  press("Create an account");
  expect(focused()).toBe(email());
  press("Back to sign in");
  expect(focused()).toBe(email());
  press("Forgot your password?");
  expect(focused()).toBe(email());

  fireEvent.change(email(), { target: { value: "a@example.com" } });
  press("Send reset link");
  const sent = await screen.findByText(/a link to reset the password is on its way/);
  await waitFor(() => expect(focused()).toBe(sent));
  press("Back to sign in");
  expect(focused()).toBe(email());
});

it("starts in the new password after a reset link", () => {
  render(<AuthDialog open recovering onClose={() => {}} />);
  expect(focused()).toBe(screen.getByLabelText("New password"));
});

it("goes back to Delete account when the account is kept", () => {
  render(<AccountDialog open onClose={() => {}} account={{ user: { email: "a@example.com" } }} savedCount={1} />);
  expect(focused()).toBe(screen.getByRole("button", { name: "Close" }));
  press("Delete account…");
  expect(focused()).toBe(screen.getByRole("button", { name: "Keep account" }));
  press("Keep account");
  expect(focused()).toBe(screen.getByRole("button", { name: "Delete account…" }));
});
