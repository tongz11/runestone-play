const isTyping = () => {
  const t = document.activeElement;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? '') || Boolean(t?.isContentEditable);
};

/*
 * Keyboard pan: W A S D and the arrow keys slide the view while held,
 * relative to the screen -- W/↑ is away from the viewer however the 3D board
 * has turned (`Board3D.cameraMath.panVector`). A glide on the frame clock,
 * not the key repeat: the same speed at any frame rate, a diagonal no faster
 * than a straight pan, and everything let go when the window loses focus.
 * The letters work wherever nothing is being typed into; the arrows give way
 * to a focused control that uses them (a list, a slider, a scrolling panel)
 * and to a locked point spell's nudge below. Nothing pans under an open
 * dialog, the menu, the Run & party screen or a running intro.
 */
const panHeld = new Set();
let panFrame = 0;
let panLast = 0;
const panCarry = { x: 0, y: 0 };

function panBlocked() {
  if (isTyping() || state.introEscapeHandler || prebattleOpen()) return true;
  if (['menu', 'help', 'log'].includes(state.overlay)) return true;
  return [...document.querySelectorAll('[aria-modal="true"]')].some(el => el.getClientRects().length > 0);
}

const ARROW_ROLES = /^(listbox|menu|menubar|menuitem|option|radiogroup|radio|tablist|tab|slider|spinbutton|grid|tree|treegrid|combobox|scrollbar)$/;
/** Whether the focused element (or a scrolling box around it, outside the board) already answers the arrows. */
function arrowsOwnedByFocus() {
  const t = document.activeElement;
  if (!t || t === document.body || t === document.documentElement || $('field')?.contains(t)) return false;
  for (let el = t; el && el !== document.body; el = el.parentElement) {
    if (ARROW_ROLES.test(el.getAttribute('role') ?? '')) return true;
    const s = getComputedStyle(el);
    const scrolls = /auto|scroll/.test(`${s.overflowX} ${s.overflowY}`);
    if (scrolls && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) return true;
  }
  return false;
}

/** The 2D board's half: scroll the grid, about 80% of the pane a second. */
function panBoard2D(v, dt) {
  const wrap = document.querySelector('.grid-wrap');
  if (!wrap) return;
  const speed = Math.max(wrap.clientWidth, wrap.clientHeight) * 0.8 * dt;
  // Scroll offsets round to whole pixels; carry the rest to the next frame.
  panCarry.x += v.x * speed;
  panCarry.y -= v.y * speed;
  const dx = Math.trunc(panCarry.x), dy = Math.trunc(panCarry.y);
  panCarry.x -= dx; panCarry.y -= dy;
  if (dx) wrap.scrollLeft += dx;
  if (dy) wrap.scrollTop += dy;
}

function stopPan() {
  panHeld.clear();
  if (panFrame) cancelAnimationFrame(panFrame);
  panFrame = 0;
}

function panTick(now) {
  panFrame = 0;
  if (!panHeld.size || panBlocked()) { stopPan(); return; }
  const dt = Math.min(0.05, Math.max(0, (now - panLast) / 1000));
  panLast = now;
  const v = Board3D.cameraMath.panVector(panHeld);
  if (v && dt) {
    if (board3dActive()) keyPan3D(v, dt); else panBoard2D(v, dt);
  }
  panFrame = requestAnimationFrame(panTick);
}

document.addEventListener('keyup', ev => {
  panHeld.delete(String(ev.key).toLowerCase());
  if (!panHeld.size) stopPan();
});
window.addEventListener('blur', stopPan);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopPan(); });

/*
 * Back undoes one step and never leaves the game (B4, D105). The page keeps one
 * extra entry in the browser's history; pressing Back uses it up, closes
 * whatever is on top, and puts it again. It is first added on a touch or a key,
 * because Chrome skips entries a page adds without one.
 */
function goBack() {
  if (state.introEscapeHandler) { state.introEscapeHandler(); return true; }
  if (state.reactionPromptResolve) return true;      // the engine is waiting for an answer
  return closeTopLayer();
}
const guarded = () => { try { return history.state?.simBack === true; } catch { return true; } };
function guardBack() {
  if (guarded()) return;
  try { history.pushState({ simBack: true }, ''); } catch { /* a page that may not touch its history */ }
}
document.addEventListener('pointerdown', guardBack, true);
document.addEventListener('keydown', guardBack, true);
window.addEventListener('popstate', () => { goBack(); guardBack(); });

document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && window.Adventure?.covering()) { if (!ev.defaultPrevented) goBack(); return; }
  if (isTyping() || window.Adventure?.covering()) return;
  if (!ev.metaKey && !ev.ctrlKey) {
    if (ev.key === '+' || ev.key === '=') { step(1); return; }
    if (ev.key === '-' || ev.key === '_') { step(-1); return; }
    if (ev.key === '0') { setFit(); return; }
    // The 3D board turns a step at a time ([ and ]; Q/E would take End turn's key), and Home resets its view.
    if (board3dActive() && (ev.key === '[' || ev.key === ']')) { rotate3D(ev.key === '[' ? -1 : 1); return; }
    if (board3dActive() && ev.key === 'Home' && !panBlocked() && !arrowsOwnedByFocus()) { ev.preventDefault(); resetView3D(); return; }
  }
  // D85: Escape ends a running intro outright, even though it also sets
  // `state.busy` -- checked first, so the ordinary "ignore Escape while busy"
  // rule below never swallows it.
  if (ev.key === 'Escape' && state.introEscapeHandler) { state.introEscapeHandler(); return; }
  if (ev.key === 'Escape') { if (!ev.defaultPrevented) goBack(); return; }
  // The pan keys, before the busy check: the view can move while the enemy acts.
  const panKey = !ev.metaKey && !ev.ctrlKey && !ev.altKey && window.Board3D?.cameraMath?.panKeyFor(ev.key);
  if (panKey) {
    const arrow = ev.key.startsWith('Arrow');
    const nudging = arrow && !state.busy && state.aiming?.needsTarget === 'point' && state.aimLock;
    if (!nudging && !panBlocked() && !(arrow && arrowsOwnedByFocus())) {
      ev.preventDefault();
      panHeld.add(ev.key.toLowerCase());
      if (!panFrame) { panLast = performance.now(); panFrame = requestAnimationFrame(panTick); }
      return;
    }
  }
  // Enter presses the gold button, whichever card it is on, unless the keyboard is on another.
  if (ev.key === 'Enter') {
    const go = $('card').querySelector('.fc-go:not(:disabled)'), on = document.activeElement;
    if (go && !(on?.matches('button:focus-visible') && $('dock').contains(on))) { ev.preventDefault(); go.click(); }
    return;
  }
  if (state.busy) return;
  if (state.aiming?.needsTarget === 'point' && state.aimLock) {
    const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (moves[ev.key]) { ev.preventDefault(); nudgeAim(...moves[ev.key]); return; }
  }
  const command = { 1: 'attack', 2: 'actions', 3: 'spells', 4: 'items', e: 'end' }[ev.key];
  if (command && !ev.metaKey && !ev.ctrlKey && !ev.altKey) { COMMANDS[command](); return; }
  // Flip the inspected creature (D43), for when the hands are already on the keys.
  if (ev.key === 'f' && state.inspectId) flipToken(state.inspectId);
});

// The builder and the map editor are desktop-only (D-web: they read and write
// files the browser build has no disk for, and neither page ships in it).
if (window.SIM_WEB) {
  $('menuEditorLink')?.remove();
  $('menuBuilderLink')?.remove();
}

(async () => {
  try {
    buildZoomControl();
    wireBoardTips();
    startIdleLoop();
    window.addEventListener('idle-ready', startIdleLoop);
    wireBoardNavigation();
    wireCard();
    relocateLog();
    await buildSkirmishPickers();

    // "Test in game" in the editor arrives as /?map=<key>. The query is dropped
    // once it has been acted on, so a refresh does not restart the fight.
    const params = new URLSearchParams(location.search);
    const wanted = params.get('map');
    if (wanted) {
      history.replaceState({}, '', location.pathname);
      await api('/api/home/skirmish', {});
      await skirmish(wanted);
      return;
    }
    // D80/D85's hidden `test-scenario` fixture, reachable this way rather
    // than through either picker (it stays `hidden: true` there on purpose):
    // `/?encounter=test-scenario` plays it directly, the same escape hatch
    // `?map=` already is for the editor.
    // A claude.ai Artifact passes only a plain `#anchor` through to the page,
    // never a query string, so `#test-scenario` works too. It plays only when
    // it names a real catalogue entry, so an unrelated anchor does nothing.
    const hashKey = location.hash.slice(1);
    const wantedEncounter = params.get('encounter')
      || ((state.encounters ?? []).some(e => e.key === hashKey) ? hashKey : null);
    if (wantedEncounter) {
      history.replaceState({}, '', location.pathname);
      await api('/api/home/skirmish', {});
      await playEncounter(wantedEncounter);
      return;
    }
    // Everything else starts at the title (D98): the campaign where it was left,
    // or a single battle on the pre-battle screen. Enemy turns never run unseen,
    // and a reaction still owed an answer (D75) is asked for on the way in.
    await window.Adventure.title();
  } catch (err) {
    showToast(`Could not load: ${err.message}`);
  }
})();
