// Without a graphics card, a page's first request for a WebGL context waits
// for the browser's GPU process, which is still starting, and the page is
// frozen meanwhile. So before the map asks, a worker does: there the wait
// doesn't freeze the page, and the map's own request is then quick. Measured
// that way, Lighthouse's Total Blocking Time on mobile fell by about 1,500 to
// 1,900 ms. See docs/designs/pagespeed.md.
const WORKER_CODE = `
try {
  new OffscreenCanvas(1, 1).getContext("webgl2");
} catch {}
postMessage(null);
`;
// The map waits this long at most for the worker's answer.
const LIMIT_MS = 5000;

// Resolves once the worker has answered, or can't. Never rejects.
export function gpuReady() {
  return new Promise((resolve) => {
    let url, worker, limit;
    function finish() {
      clearTimeout(limit);
      worker?.terminate();
      if (url) URL.revokeObjectURL(url);
      resolve();
    }
    try {
      url = URL.createObjectURL(new Blob([WORKER_CODE], { type: "text/javascript" }));
      worker = new Worker(url);
      worker.onmessage = finish;
      worker.onerror = finish;
      limit = setTimeout(finish, LIMIT_MS);
    } catch {
      finish(); // no workers here, or this one was refused
    }
  });
}
