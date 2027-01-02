// Boots the browser-only build (D-web): installs the engine bundle from
// fetched JSON with RELATIVE bases (so the page works from any sub-path -- an
// Artifact, a Cloudflare project, a plain `file://` is the one thing it does
// NOT support, since `fetch` of a relative JSON file needs an HTTP origin),
// wires a browser `Store` into `sim/api.ts`, and hangs the result off
// `window.SIM_API` for the UI's classic scripts (`api-client.js`) to call.
//
// The UI scripts run before this module -- they are classic scripts, this is
// deferred, and a deferred module does not run one line before the parser
// reaches the end of the document, by which point every classic script has
// already executed. `api-client.js` therefore creates `window.simReady` as a
// pending Promise BEFORE this module has had any chance to run at all; this
// module's only job with it is to resolve (or reject) that same promise once
// install and the store are ready. This module has no Node import (D24): the
// whole point is that it runs somewhere Node cannot.
import { installFromFetch } from '../engine/load-web.js?v=mydz9lb8';
import { createApi } from '../api.js?v=mydz9lb8';
import { addOwnPack } from '../engine/own-pack.js?v=mydz9lb8';
import { createBrowserStore } from './store-browser.js?v=mydz9lb8';

/** The old, run-only save. Superseded by `STATE_KEY` below; still read once
 *  on boot, as a fallback, so a phone that reloaded before this build never
 *  loses the run it was mid-campaign on. */
const RUN_KEY = 'sim-web:run';

/** The whole `createApi` snapshot: run, live encounter, and any pending reaction. */
const STATE_KEY = 'sim-web:state';

/**
 * A guard against writing something absurd, not a tuned budget: a live
 * encounter measures in the tens of KB even mid-fight (see boot()'s own
 * measurement, reported in the handoff), so several times that is already a
 * sign something is wrong, and refusing to write avoids a `QuotaExceededError`
 * wiping out whatever was saved from a working state.
 */
const MAX_STATE_BYTES = 2_000_000;

/** Routes whose success means the api's own state (run, encounter, or a pending reaction) changed shape (D-web). */
function changesState(method        , path        )          {
  return method === 'POST' && !/\/preview$/.test(path) && (
    path === '/api/act' || path === '/api/ai-step' || path === '/api/reaction'
    || /^\/api\/(home|campaign|mission|rewards|shop|library|hire|party|spellbook)\//.test(path)
    || path === '/api/run/new' || path === '/api/run/next' || path === '/api/run/rest' || path === '/api/run/load'
  );
}

                
                    
                                                                                                                   
                             
                                   
                                              
                      
   
 

/** The player's own pack files, which the packs screen keeps in this browser (ui/tavern/packs.js). Before any save is read, since one may need them. */
function shelveOwn()       {
  let files         ;
  try { files = JSON.parse(localStorage.getItem('sim-own-packs') ?? '[]'); } catch { return; }
  for (const f of Array.isArray(files) ? files : []) {
    try { const read = addOwnPack(f?.text); if (!read.ok) console.warn('sim-web: an own pack is left out', read.problems); } catch (err) { console.warn('sim-web: an own pack is left out', err); }
  }
}

async function boot()                {
  await installFromFetch('content/engine', 'content/sim');
  shelveOwn();
  const api = createApi(createBrowserStore('content/sim'));

  /**
   * Save the whole api state -- run, live encounter, any pending reaction --
   * after anything that changes it, so a phone that reloads the tab (which
   * happens often: backgrounding a tab is routinely enough to kill it) lands
   * back on the same fight, same round, same turn, and the same reaction
   * prompt if one was open. try/catch as everywhere here: private browsing, a
   * full quota, or a disabled store must not crash the page.
   */
  function persistState()       {
    try {
      const snapshot = api.snapshot();
      if (snapshot.length > MAX_STATE_BYTES) {
        console.warn(`sim-web: state snapshot is ${snapshot.length} bytes, over the guard; not saving it`);
        return;
      }
      localStorage.setItem(STATE_KEY, snapshot);
    } catch { /* storage unavailable, or nothing worth saving yet; play continues either way */ }
  }

  /** True on a successful restore. Never throws: a bad snapshot just means "no". */
  function restoreState()          {
    let saved                = null;
    try { saved = localStorage.getItem(STATE_KEY); } catch { return false; }
    if (!saved) return false;
    try {
      api.restore(saved);
      return true;
    } catch (err) {
      // Corrupt storage, or a snapshot from an older schemaVersion this build
      // no longer reads: fall back rather than leaving the page stuck.
      console.warn('sim-web: could not restore the saved state, falling back', err);
      return false;
    }
  }

  /** The old, run-only save (pre-dates live-encounter persistence). */
  async function restoreRun()                   {
    let saved                = null;
    try { saved = localStorage.getItem(RUN_KEY); } catch { return false; }
    if (!saved) return false;
    try {
      const data = JSON.parse(saved);
      const restored = await api.handle('POST', '/api/run/load', { data });
      if (restored.status >= 400) throw new Error(String((restored.data       )?.error ?? restored.status));
      return true;
    } catch (err) {
      // A save from an older schema, or corrupted storage: fall back to a
      // fresh run rather than leaving the page unable to boot at all.
      console.warn('sim-web: could not restore the saved run, starting fresh', err);
      return false;
    }
  }

  // The new snapshot supersedes the old run-only save; only fall back to the
  // latter (and, failing that, to the fresh run `createApi` already started)
  // when there is nothing newer to read. Either fallback still leaves this
  // tab on the new format from here on: persisting once below, right after
  // boot, upgrades an old phone's save the moment it is next read.
  if (!restoreState()) await restoreRun();
  persistState();

  window.SIM_API = {
    async handle(method, path, body) {
      const result = await api.handle(method, path, body);
      if (result.status < 400 && changesState(method, path)) {
        persistState();
      }
      return result;
    },
  };
}

boot().then(
  () => window.__simReadyResolve?.(),
  err => {
    console.error('sim-web: boot failed', err);
    window.__simReadyReject?.(err);
  },
);
