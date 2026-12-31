import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AuthDialog from "./AuthDialog";

const auth = vi.hoisted(() => ({
  signUp: async () => ({ data: { user: { identities: [{}] }, session: null }, error: null }),
}));
vi.mock("./supabase", () => ({ loadSupabase: async () => ({ auth }) }));

// jsdom has no showModal.
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  delete HTMLDialogElement.prototype.showModal;
});

it("closes Check your email once the link has signed this tab in", async () => {
  const onClose = vi.fn();
  const { rerender } = render(<AuthDialog open onClose={onClose} signedIn={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Create an account" }));
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@example.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "long-enough-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  await screen.findByText(/We sent a confirmation link/);
  expect(onClose).not.toHaveBeenCalled();
  rerender(<AuthDialog open onClose={onClose} signedIn />);
  expect(onClose).toHaveBeenCalled();
});
