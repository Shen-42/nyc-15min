import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { gpuReady } from "./gpuReady";

// jsdom has no workers and no object URLs, so these stand in for them.
let worker;
beforeEach(() => {
  worker = null;
  vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:gpu"), revokeObjectURL: vi.fn() });
  vi.stubGlobal("Worker", class {
    constructor(url) {
      this.url = url;
      this.terminate = vi.fn();
      worker = this;
    }
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function expectCleanedUp() {
  expect(worker.url).toBe("blob:gpu");
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:gpu");
}

it("is ready when the worker answers", async () => {
  const ready = gpuReady();
  expect(worker.terminate).not.toHaveBeenCalled();
  worker.onmessage();
  expect(await ready).toBeUndefined();
  expectCleanedUp();
});

it("is ready when the worker can't start", async () => {
  const ready = gpuReady();
  worker.onerror();
  expect(await ready).toBeUndefined();
  expectCleanedUp();
});

it("doesn't wait in a browser without workers", async () => {
  vi.stubGlobal("Worker", undefined);
  expect(await gpuReady()).toBeUndefined();
});

it("doesn't wait when the browser refuses the worker", async () => {
  vi.stubGlobal("Worker", class {
    constructor() {
      throw new Error("refused");
    }
  });
  expect(await gpuReady()).toBeUndefined();
  expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:gpu");
});

it("waits 5 seconds at most for a worker that never answers", async () => {
  vi.useFakeTimers();
  const done = vi.fn();
  gpuReady().then(done);
  await vi.advanceTimersByTimeAsync(4999);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(done).toHaveBeenCalledOnce();
  expectCleanedUp();
});

it.each([
  ["gets a context", class { getContext() { return {}; } }],
  ["gets none", class { getContext() { return null; } }],
  ["has no OffscreenCanvas", undefined],
])("has the worker ask for WebGL 2 and answer once when it %s", async (_, Canvas) => {
  const getContext = Canvas && vi.spyOn(Canvas.prototype, "getContext");
  gpuReady();
  const [blob] = URL.createObjectURL.mock.calls[0];
  const code = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsText(blob);
  });
  const postMessage = vi.fn();
  new Function("OffscreenCanvas", "postMessage", code)(Canvas, postMessage);
  if (Canvas) expect(getContext).toHaveBeenCalledWith("webgl2");
  expect(postMessage).toHaveBeenCalledOnce();
  worker.onmessage();
});
