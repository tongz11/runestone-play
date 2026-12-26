// One bridge to the engine for every UI script (D-web): on the local server
// this is `fetch` against `/api/...`, exactly as before; in the web build
// (`window.SIM_WEB === true`, set by index.html/artifact.html before this
// script runs) it calls `window.SIM_API.handle` instead, so app.js,
// spellbook.js and sheet.js never need to know which host they are on.
//
// Loaded before every script that talks to the server, and itself makes no
// network assumption.
//
// `window.simReady` has to exist as a real Promise from this very first
// script, not from `sim/web/boot.ts`: classic scripts (this one, app.js) run
// to completion before ANY deferred `type="module"` script even starts, so by
// the time app.js's boot IIFE calls `api()`, boot.js has not run a single
// line yet. A placeholder created here and resolved from boot.ts once install
// finishes is what makes `await window.simReady` actually wait for it.
window.simReady = new Promise((resolve, reject) => {
  window.__simReadyResolve = resolve;
  window.__simReadyReject = reject;
});

// Shaped like `fetch`'s own response, so call sites that already check
// `res.ok` or call `res.json()` need no further change -- only the `fetch(`
// at each call site becomes `apiFetch(`.
window.apiFetch = async function apiFetch(path, init = {}) {
  if (!window.SIM_WEB) return fetch(path, init);

  await window.simReady;
  const method = init.method ?? 'GET';
  const reqBody = init.body ? JSON.parse(init.body) : undefined;

  let status, data;
  try {
    const res = await window.SIM_API.handle(method, path, reqBody);
    status = res.status;
    // The server's real answer crosses `JSON.stringify` (Infinity -> null, a
    // Set vanishes, an undefined field drops) before the UI ever sees it; the
    // browser build calls the same functions in-process, so it round-trips
    // the answer through JSON itself to see exactly the same shape (D-web).
    data = JSON.parse(JSON.stringify(res.data));
  } catch (err) {
    status = 500;
    data = { error: err.message };
  }

  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
};
