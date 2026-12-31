// Runs in every test file that shares its page with others (vite.config.js).
// Sharing is what makes them fast, so nothing a file does may reach the next.
//
// After each test this puts the page back as it was: what's rendered, stubs,
// spies, timers, storage, and the address. After each file it drops the loaded
// modules, mocks included, and fails the file if it changed the browser's own
// objects.
// The rules are in AGENTS.md.
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, vi } from "vitest";

// What code or tests may patch, and no reset puts back.
const own = {
  AbortSignal,
  navigator,
  "Element.prototype": Element.prototype,
  "HTMLElement.prototype": HTMLElement.prototype,
  "HTMLDialogElement.prototype": HTMLDialogElement.prototype,
  "HTMLCanvasElement.prototype": HTMLCanvasElement.prototype,
  "Node.prototype": Node.prototype,
};
const snapshot = () =>
  new Map(
    Object.entries(own).flatMap(([name, object]) =>
      Object.entries(Object.getOwnPropertyDescriptors(object)).map(([key, { value, get }]) => [
        `${name}.${key}`,
        value ?? get,
      ]),
    ),
  );

let before;
beforeAll(() => {
  before = snapshot();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  document.body.replaceChildren();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterAll(() => {
  // Or the next file gets modules that were loaded with this file's mocks.
  vi.resetModules();
  const after = snapshot();
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
    (name) => before.get(name) !== after.get(name),
  );
  if (changed.length)
    throw new Error(
      `This file changed ${changed.join(", ")} for the files after it. Put it back in afterEach (see AGENTS.md).`,
    );
});
