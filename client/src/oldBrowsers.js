// AbortSignal.timeout came in Safari 16, Chrome 103, and Firefox 100. iPhones
// that stop at iOS 15 don't have it, and every request uses it.
AbortSignal.timeout ??= (ms) => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException("The operation timed out.", "TimeoutError")), ms);
  return controller.signal;
};
