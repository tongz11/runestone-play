// --- app/core.js
// Thin client over the engine (D1). All rules live on the server; this file
// renders state and posts intents. It never decides anything.
const $ = id => document.getElementById(id);

const state = {
  view: null,
  /** The creature or object being looked at. Never the switch for whose turn it is. */
  inspectId: null,
  /** The list open on the card: 'spells', 'items', 'actions' or null. What the card
   *  shows is worked out from this and the choices below by `cardKind` (D105). */
  card: null,
  /** Something being read over the fight: 'log', 'menu', 'help', 'goals',
   *  'read' (its text is `read`), or 'over' when the fight is decided. */
  overlay: null,
  read: null,
  /** A spell awaiting a target click on the grid. */
  aiming: null,
  busy: false,
  /** D23: sprites are drawn facing right and mirrored, so track facing here. */
  facing: new Map(),
  lastPos: new Map(),
  /** Whose turn we last saw, so the active character is selected once per turn. */
  lastActiveId: null,
  /** Grid geometry, rebuilt with the grid and read when drawing routes. */
  cellEls: [],
  /** The 3D board is showing, so the hidden grid holds token elements only (`renderTokensOnly`). */
  boardSlim: false,
  tokenEls: new Map(),
  reachCost: new Map(),
  pathLayer: null,
  aoeLayer: null,
  /** Areas already fetched for the spell being aimed, keyed by cell index. */
  aimCache: new Map(),
  /** A wall being drawn: its corners, or the middle of a closed one, and which side is which. */
  wall: { path: [], ring: false, flip: false },
  /** The ground-seal overlay, and when each creature's seal first appeared. */
  fxLayer: null,
  sealStart: new Map(),
  /** The chances drawn over the figures while something is aimed (`paintOdds`). */
  oddsOn: [],
  speechLayer: null,
  /** Who acted last, so a kill can be attributed to whoever landed it. */
  lastActorId: null,
  aimCaught: [],
  aimMarks: new Map(),       // of those, who is spared and who saves at Disadvantage
  alters: [],                // the ways the aimed spell is altered, by name, and whether they are shown
  altersOpen: false,
  /** The word picked for a spell that has a list of them (Command). */
  word: null,
  wordsOpen: false,
  /** Beams that could push, asked not to. */
  still: false,
  /** Hit points asked of a pool (Lay On Hands): null is as many as are of use. And whether to end a condition with it. */
  amount: null,
  lifts: false,
  /** The attack to go back to once a spell on the blow just landed is cast, or let go. */
  resume: null,
  /** What the area being aimed would set off, by id (D120). */
  aimThings: [],
  aimSeq: 0,
  aimAt: null,
  /** The last area the engine reported, so one blast flashes exactly once. */
  lastAreaSeq: 0,
  /** A blast still fading, kept so a re-render does not wipe it. */
  flash: null,
  /** Display ratio against the art's own resolution, and whether to keep fitting. */
  zoom: 1,
  fitMode: true,

  // ------------------------------------------------------------------ spells
  /** The slot level chosen for the spell being aimed, or null to defer to
   *  the engine's own default (the spell's `castAt`). */
  spellSlot: null,
  /** Once an aim is locked: `{ at: {x,y} }` for a point spell, `{ targetId }`
   *  for a creature/ally spell, `{ self: true }` for one that needs no target.
   *  Null while only hovering/previewing. */
  aimLock: null,
  /** A multi-target spell's chosen creatures (Bless and the rest of the "up to
   *  N" family, D-multi-target): tapping toggles membership, up to the count
   *  the current slot allows. Unused -- stays empty -- for a single-target
   *  spell, which keeps the lock-then-confirm pattern above instead. */
  aimTargets: [],
  /** `/api/spell-preview` results for the spell+slot currently being aimed. */
  spellPreview: [],
  spellPreviewKey: null,
  spellPreviewSeq: 0,
  /** A committed area, kept drawn through the cast's request and its bolt's
   *  flight so the outline never blinks off before the damage lands, then
   *  handed to `flashArea`. Reuses the same state-survives-render idiom as
   *  the aim and the flash themselves (HANDOFF's third pattern). */
  pendingArea: null,

  // --------------------------------------------------------- turn (stage 4)
  /** A locked move preview: `{ to, cost, remaining, path, provokes }` from
   *  `/api/move-preview`, or null while nothing is locked. `cost`/`remaining`/
   *  `provokes` start undefined and are filled in once the endpoint answers --
   *  `path` is filled from the local route immediately so the arrow never
   *  waits on the network. */
  moveLock: null,
  /** `/api/move-preview` answers, cached per destination for the current turn
   *  (stage 4): keyed `"x,y"`. Cleared at the start of every party turn and
   *  after every `act()`, since a spent move or Disengage changes what any
   *  answer would say. */
  movePreviewCache: new Map(),
  movePreviewSeq: 0,
  /** What is being attacked with: `{ actionName, profileIndex }`, `{ spell }` for
   *  a cantrip, or `{ objectId }` for a ballista. Null while not attacking.
   *  `direct`: the enemy was tapped first, so one step back closes it all. */
  targetingWeapon: null,
  /** A locked attack target: `{ targetId }`, or null while only hovering. */
  attackLock: null,
  /** End turn has asked whether the unused action is meant; anything else disarms it. */
  endTurnArmed: false,
  /** Set for the current enemy turn only, by the bar's Skip button;
   *  reset at the next party turn. `runEnemyTurns` reads it every iteration,
   *  so a press mid-sequence still skips whatever animation is left. */
  fastForward: false,
  /**
   * D75: the party's own reaction setting -- 'ask' (the default), 'auto' or
   * 'off' -- sent with every `/api/act`/`/api/ai-step` call so the choice
   * stays a UI preference, never encounter state. Remembered in
   * localStorage, same as the palette and music.
   */
  reactionMode: (() => {
    try { return localStorage.getItem('sim-reaction-mode') || 'ask'; } catch { return 'ask'; }
  })(),
  /** What the player has said once and for all about one hero's reaction: 'auto' or 'off', by hero and reaction. */
  reactionHabits: (() => {
    try { return JSON.parse(localStorage.getItem('sim-reaction-habits')) ?? {}; } catch { return {}; }
  })(),
  /** The reaction the engine is waiting on, and what to call with the answer. */
  reactionAsk: null,
  /** The square chosen, when the reaction takes them somewhere. */
  reactionAt: null,
  reactionPromptResolve: null,

  // ------------------------------------------------------------ intros (D85)
  /** "Intros: Play / Skip" (the owner's decision 2: they play every time, with an opt-out). */
  introsEnabled: (() => {
    try { return localStorage.getItem('sim-intros') !== 'skip'; } catch { return true; }
  })(),
  /** True while everybody is still running in (D115): nothing about whose turn it is belongs on the board yet. */
  runningIn: false,
  /** Set only while `intro.js`'s `playIntro` is running: a tap anywhere skips ahead, Escape ends it outright. */
  introTapHandler: null,
  introEscapeHandler: null,
};

/** Matches the aoe-flash keyframe in the stylesheet. */
const FLASH_MS = 620;

const SVG_NS = 'http://www.w3.org/2000/svg';
const reducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const GLYPH_CLASS = {
  '#': 'wall', 'o': 'boulder', 'T': 'tree', '~': 'water', ',': 'rubble', '.': '', 'x': 'chasm',
  '*': 'overgrowth', 'f': 'bracken', '/': 'stairs', 'O': 'tall-block', 'c': 'low-block',
};
const GLYPH_MARK = { 'o': '●', 'T': '♣', '~': '≈', ',': '·', 'x': '▒', '*': '⁂', 'f': '⸙', '/': '≡', 'O': '■', 'c': '▪' };

const COVER_NAME = { half: 'Half', 'three-quarters': 'Three-quarters' };

/** Shown from Help's About, in both the desktop and web builds. */
const ATTRIBUTION_TEXT = 'This work includes material from the System Reference '
  + 'Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at '
  + 'https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative '
  + 'Commons Attribution 4.0 International License, available at '
  + 'https://creativecommons.org/licenses/by/4.0/legalcode. Some of it has been '
  + 'changed for this game. This is a fan-made game, not made or endorsed by '
  + 'Wizards of the Coast. The 3D view uses three.js (MIT licence).';

/**
 * What a square does, written from the engine's own terrain numbers (D36).
 * `rules` are the two that decide a turn -- can I cross it, does it shelter
 * what is behind it -- and `notes` are the qualifications, kept quieter.
 */
function describeTerrain(t) {
  if (!t) return null;
  const rules = [];
  const notes = [];

  if (t.height === 'full') {
    rules.push('Blocks movement, even flying');
  } else if (t.height === 'low' || t.height === 'chasm') {
    rules.push('Blocks movement on foot');
    notes.push('Flyers pass over it');
  } else if (t.height === 'water') {
    rules.push('Difficult terrain on foot: doubles movement');
    notes.push('Swimmers and flyers cross freely');
  } else if (t.cost > 1) {
    rules.push('Difficult terrain: doubles movement');
    notes.push('Flyers pass over it');
  }

  if (t.obscures) rules.push('Hides whoever is in it or behind it: shots from more than 5 ft away have Disadvantage');

  // Total cover and blocking sight are the same fact about a wall, so it is
  // said once.
  if (t.cover === 'total') rules.push('Full cover: blocks line of sight');
  else if (t.coverAc) rules.push(`${COVER_NAME[t.cover]} cover: +${t.coverAc} AC to anything behind it`);
  else if (t.blocksSight) rules.push('Blocks line of sight');

  // Worth saying only where it is a surprise: it stops you but not an arrow.
  if (!t.blocksSight && t.height !== 'none' && t.cover !== 'none') {
    notes.push('You can still see past it');
  }

  return { name: t.name, rules, notes };
}

/**
 * The same for one square of a map, with its height (D100): how far up it is,
 * and whether that is high ground over, or under, whoever is acting.
 */
function describeGround(view, glyph, i) {
  const info = describeTerrain(view?.terrain?.[glyph]);
  const levels = view?.map?.levels;
  if (!info || !levels) return info;
  const FEET = 5, HIGH = 2;
  if (levels[i]) info.name += `, ${levels[i] * FEET} ft up`;
  const actor = view.combatants?.find(c => c.id === view.activeId);
  const at = actor?.position ? levels[actor.position.y * view.map.width + actor.position.x] : null;
  if (at != null && levels[i] - at >= HIGH) info.rules.push('High ground: +2 to hit with shots from up there');
  else if (at != null && at - levels[i] >= HIGH) info.rules.push('Below you: +2 to hit with shots down there');
  return info;
}

// ------------------------------------------------------------------ fetching
// `apiFetch` (api-client.js) is `fetch` on the local server and `SIM_API.handle`
// in the web build; either way it awaits boot before the first call resolves.
async function api(path, body) {
  const res = await window.apiFetch(path, body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
    : undefined);
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data;
}

/**
 * The reaction mode a step's request actually carries (D75): Fast-forward
 * treats Ask as Auto for the rest of the sequence it was pressed during,
 * rather than surfacing a prompt it has no way to pause for -- the existing
 * "↺ Reaction" notice is what "says so" once the step resolves.
 */
function effectiveReactionMode() {
  return (state.fastForward && state.reactionMode === 'ask') ? 'auto' : state.reactionMode;
}

/**
 * Answers every `pendingReaction` a view carries, one at a time, until the
 * step it belongs to has actually been applied (D75): each answer goes to
 * `/api/reaction`, which may itself come back with another `pendingReaction`
 * -- a second, independent ask in the same step -- before the final view,
 * with the step fully resolved, comes back with none.
 */
async function resolveReactionLoop(view) {
  while (view?.pendingReaction) {
    const choice = habitFor(view.pendingReaction) ?? await openReactionPrompt(view.pendingReaction);
    view = await api('/api/reaction', { choice });
  }
  return view;
}

/** How many lines the log has had, and the ones since: the page is only sent the last of them. */
const logCount = v => (v?.logFrom ?? 0) + (v?.log ?? []).length;
const logSince = (v, n) => (v?.log ?? []).slice(Math.max(0, n - (v?.logFrom ?? 0)));

async function act(intent) {
  if (state.busy) return;
  state.busy = true;
  // Capture the route before the move is applied -- afterwards the server has
  // already put the token at the far end.
  const plan = intent.type === 'move' ? planMove(intent.to) : null;
  // Captured before the call: the targets and spell lists are rebuilt by the
  // next view, and both say which animation the action gets.
  const shot = intent.type === 'attack'
    ? [...(state.view?.targets ?? []), ...(state.view?.thingTargets ?? [])].find(t => t.targetId === intent.targetId
        && t.actionName === intent.actionName && t.profileIndex === intent.profileIndex)
    : null;
  const cast = intent.type === 'cast'
    ? (state.view?.spells ?? []).find(s => s.name === intent.spell)
    : null;
  // Captured before the call: afterwards the turn may already have moved on.
  const actorId = state.view?.activeId;
  // Stage 3: the area stays outlined until the damage lands. Committing an
  // area cast keeps its cells drawn (`state.pendingArea`, read the same way
  // `renderGrid` already keeps an aim or a fading flash across a re-render)
  // instead of clearing them here, the way every other intent still does.
  const committedArea = intent.type === 'cast' && state.aimAt !== null
    ? state.aimCache.get(state.aimAt) : null;
  try {
    putAway();
    state.card = null;
    state.aiming = null;
    state.aimLock = null;
    state.aimTargets = [];                 // or the rings stay on the board (B7)
    // An attack's target clears the same instant as a cast's aim; the weapon
    // itself waits on the response, since Extra Attack may keep it out.
    if (intent.type === 'cast') { state.spellSlot = null; state.targetingWeapon = state.attackLock = null; }
    // D87: an object's own `use` shares this same target-mode lock (`attackLock`
    // holds a plain `{ targetId }` either way), so it clears the same instant.
    if (intent.type === 'attack' || intent.type === 'shove' || intent.type === 'use') state.attackLock = null;
    if (intent.type === 'move') state.moveLock = null;
    // Any action taken -- including a move, which reaches every enemy that
    // still threatens -- can change what a cached answer would say.
    state.movePreviewCache = new Map();
    clearRoute();
    if (committedArea?.cells?.length) state.pendingArea = committedArea;
    else clearAoe();
    const logBefore = logCount(state.view), was = state.view;
    state.lastActorId = actorId;
    state.view = await api('/api/act', { ...intent, reactionMode: effectiveReactionMode() });
    // D75: a player's own move can provoke an opportunity attack that Shields,
    // so `/api/act` can pause exactly like `/api/ai-step` does. Nothing below
    // this may run until the step is actually applied.
    state.view = await resolveReactionLoop(state.view);
    // Extra Attack (D58): the same weapon stays out while swings remain, on the
    // same target if it still stands. An object's own use (D87) has no such
    // multiattack.
    if (intent.type === 'cast' && state.resume) resumeAttack();
    const attackSpent = ((intent.type === 'attack' || intent.type === 'shove') && !(state.view.turn?.attacksRemaining > 0))
      || intent.type === 'use';
    const more = intent.by && (state.view.strikes ?? []).some(x => x.name === intent.by && x.left);
    if (intent.by && !more) {
      // The last of a flurry: back to the weapon if the Attack action has more in it.
      state.targetingWeapon = state.view.turn?.attacksRemaining > 0 ? bestWay(state.view)?.tw ?? null : null;
    } else if (attackSpent && !more) state.targetingWeapon = null;
    else if (intent.type === 'attack' && [...(state.view.combatants ?? []), ...(state.view.objects ?? [])].some(c => c.id === intent.targetId && (c.side ? c.hp > 0 : !c.broken))) {
      state.attackLock = { targetId: intent.targetId };
    } else if (intent.type === 'shove') {
      // The swing that is left goes to a weapon again (D124): one that reaches them where they are now, if any does.
      const there = bestWay(state.view, intent.targetId);
      state.targetingWeapon = (there ?? bestWay(state.view) ?? attackWays(state.view)[0])?.tw ?? null;
      if (there) state.attackLock = { targetId: intent.targetId };
    }
    render();
    holdBack(state.view, was);
    // Same reason as the enemy loop's own call (see `presetWalkStart`): render
    // just drew this mover at the destination the server already applied, and
    // nothing below may paint that before `walkRoute` takes over.
    if (plan) presetWalkStart(plan.id, plan.from);
    // The 3D board holds a death the render just showed until its blow lands.
    if (!reducedMotion()) window.Board3DView?.expect([intent.targetId, ...(committedArea?.caught ?? []).map(t => t.id), ...wentOff(state.view, logBefore)]);
    speakForParty(state.view, logBefore);
    queueReactions(logSince(state.view, logBefore));
    if (intent.targetId) faceToward(actorId, intent.targetId);
    if (intent.type === 'attack') {
      await playAttack({ actorId, targetId: intent.targetId, ranged: Boolean(shot?.ranged),
        actionName: intent.actionName });
    }
    if (intent.type === 'shove') await playAttack({ actorId, targetId: intent.targetId, ranged: false, actionName: 'Shove' });
    if (plan) await walkRoute(plan);
    // The engine can still refuse a cast, and says so in a note. Nothing flies
    // then, and the player is told why (B3).
    const fresh = logSince(state.view, logBefore);
    const refused = intent.type === 'cast' && !fresh.some(l => l.actor === actorId && l.kind === 'attack');
    if (refused) showToast((fresh.find(l => l.actor === actorId)?.text ?? 'Nothing happens.').trim());
    if (intent.type === 'cast' && cast && !refused) {
      await playSpellBolt({
        actorId, targetId: intent.targetId ?? intent.targetIds?.find(id => (was.objects ?? []).some(o => o.id === id)), at: intent.at, school: cast.school, damageType: cast.damageTypes?.[0],
      });
    }
    // The bolt has landed: hand the outline off to the flash rather than
    // clearing it, so it never blinks off between the two.
    state.pendingArea = null;
    // An instantaneous blast leaves no zone, so show where it landed.
    if (intent.type === 'cast' && !refused) flashArea(freshCastArea(state.view), { fire: Boolean(cast?.damageTypes?.includes('fire')) });
    await playHappenings(state.view, was, logBefore);
    if (intent.type === 'attack') state.offer = true;
    await runEnemyTurns();
  } catch (err) {
    state.pendingArea = null;
    showToast(`Error: ${err.message}`);
  } finally {
    state.busy = false;
    window.Board3DView?.release();
    if (state.offer) { state.offer = false; offerStrike(); }
    render();
  }
}

/**
 * Step the AI one decision at a time so the log reads as a sequence.
 *
 * Fast-forward (stage 4) keeps this loop exactly as it is -- it still calls
 * `/api/ai-step` once per decision and still queues any reaction the step's
 * new log lines carry -- and only drops the three things that pace it for a
 * watching player: the per-step render, the speech hold and the animation
 * itself. `state.fastForward` is read fresh every iteration, so a press
 * mid-sequence still skips whatever is left of it, and it is reset once the
 * loop ends so the next enemy turn starts paced again.
 */
async function runEnemyTurns() {
  let guard = 0;
  await window.Board3DView?.ready?.();       // nobody moves behind the loading screen
  while (state.view && !state.view.over && !state.view.isPlayerTurn && guard++ < 400) {
    const logBefore = logCount(state.view), was = state.view;
    state.view = await api('/api/ai-step', { reactionMode: effectiveReactionMode() });
    // D75: while a prompt is open here, the enemy turn is paused -- nothing
    // below reads `state.view` until the step it belongs to actually applied.
    state.view = await resolveReactionLoop(state.view);
    queueReactions(logSince(state.view, logBefore));
    const acted = state.view?.acted;
    if (!state.fastForward) {
      render();
      holdBack(state.view, was);
      // Nothing may paint the mover at its destination before the camera pans
      // and the walk plays below -- `presetWalkStart` freezes it at `from` in
      // this same tick, right after the render that first shows the engine's
      // already-applied position (see its own comment for the bug this fixes).
      if (acted?.type === 'move' && acted.path?.length) presetWalkStart(acted.actorId, acted.from);
      if (acted?.targetId && !reducedMotion()) window.Board3DView?.expect([acted.targetId]);
      if (!reducedMotion()) window.Board3DView?.expect(wentOff(state.view, logBefore));
      if (acted?.shots?.length && !reducedMotion()) window.Board3DView?.expect([acted.actorId]);
    }
    if (acted?.targetId) faceToward(acted.actorId, acted.targetId);
    if (state.fastForward) {
      if (state.view?.finale && !was.finale) { render(); await playFinale(state.view, was); }
      continue;
    }

    // The line goes up before the blow lands, the way it reads in a comic.
    const speaker = (state.view?.combatants ?? []).find(c => c.id === acted?.actorId);
    const hold = acted ? speakFor(acted, speaker) : 0;
    if (hold) await new Promise(r => setTimeout(r, hold));
    // The animation replaces the beat between AI steps rather than adding to
    // it, so a round of four attackers does not stretch to several seconds.
    if (acted?.type === 'attack' && acted.targetId) await playAttack(acted);
    else if (acted?.type === 'move' && acted.path?.length) {
      // Enemies walk their route with the same arrow the party gets (D52).
      // The engine reports the path it actually took, which matters because an
      // opportunity attack can drop a mover partway.
      const mover = (state.view?.combatants ?? []).find(c => c.id === acted.actorId);
      await frameAndSettle([
        cellCentre(acted.from, mover?.footprint ?? 1),
        mover?.position ? cellCentre(mover.position, mover.footprint ?? 1) : null,
      ], [
        { ...acted.from, footprint: mover?.footprint ?? 1 },
        mover?.position ? { ...mover.position, footprint: mover.footprint ?? 1 } : null,
      ]);
      await walkRoute({ id: acted.actorId, from: acted.from, route: acted.path, cost: acted.cost });
      for (const shot of acted.shots ?? []) {
        tick(`${called(shot.actorId)} was watching`, 1400);
        await playAttack(shot);
        tick(`${called(shot.actorId)} ${shot.hit ? `hits: ${shot.damage} damage` : 'misses'}`, 1400);
      }
    } else if (acted?.type === 'cast') {
      await playSpellBolt({ actorId: acted.actorId, targetId: acted.targetId, school: acted.school });
    } else await new Promise(r => setTimeout(r, 160));
    await playHappenings(state.view, was, logBefore);
  }
  state.fastForward = false;
  render();
}

// ----------------------------------------------------------------- rendering
function render() {
  const v = state.view;
  if (!v) return;

  if (v.round !== state.lastRound) { state.lastRound = v.round; window.Bubble?.newRound(); }

  // The score follows the fight (D60). Cheap and idempotent -- the scheduler
  // reads the mood on its own clock, so calling this every render costs a
  // string comparison and nothing else.
  window.Music?.setMood(window.Music.moodFor(v));
  renderChain(v);
  autoSelect(v);
  announceEnd(v);
  updateFacing(v);
  renderFaces(v);
  renderTracker(v);
  if (v.map) renderGrid(v);
  renderCard();
  renderParty(v);
  renderZones(v);
  renderLog(v);
  renderPrebattle(v);
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

;
// --- app/board.js
function renderGrid(v) {
  const t0 = performance.now();           // the 3D board's `?perf=1` readout
  // A new map needs a new fit: the ratio in hand was chosen for the last board,
  // and carrying it onto one four times the size is how you end up looking at a
  // quarter of a map. applyZoom comes straight back here, with the key already
  // recorded, so this runs once per map and not in a loop.
  if (v.map && v.map.key !== state.mapKey) {
    const first = state.mapKey === undefined;
    state.mapKey = v.map.key;
    // Re-fit when the board is in Fit mode, and also when the new map simply
    // does not fit at the ratio in hand: a map you have not seen yet should
    // open whole rather than four times the size of its window. A deliberate
    // zoom is kept for maps it can actually show.
    if (!first && (state.fitMode || !mapFitsNow(v))) {
      state.fitMode = true;
      const fitted = bestFitRatio();
      if (Math.abs(fitted - state.zoom) > 1e-6) return applyZoom(fitted);
    }
  }

  // With the 3D board showing, the hidden grid is slim: only the token
  // elements it re-anchors over its figures are built (`renderTokensOnly`) --
  // no squares, terrain, 2D overlay layers or seals, which the 3D board draws
  // itself and routes input around (`cellIntent`).
  const slim = board3dSlim(v);
  state.boardSlim = slim;

  const grid = $('grid');
  grid.style.gridTemplateColumns = `repeat(${v.map.width}, var(--cell))`;
  grid.innerHTML = '';
  hideTip();                      // the square it described has just been rebuilt
  applyBackdrop(v);
  grid.onmouseleave = clearRoute;
  state.cellEls = slim ? [] : new Array(v.map.width * v.map.height);
  state.tokenEls = new Map();

  const reachable = new Map((v.reachable ?? []).map(r => [r.cell.y * v.map.width + r.cell.x, r.cost]));
  state.reachCost = reachable;

  // Lingering areas, indexed by cell, each with its own membership set so a
  // border can be drawn only where the zone actually ends.
  const auras = (v.combatants ?? []).filter(c => c.aura).map(c => ({ side: c.side, aura: true, halo: c.aura.names, casterName: c.name, cells: c.aura.cells }));
  const zones = [...(v.zones ?? []), ...auras].map(z => ({ ...z, set: new Set(z.cells) }));
  const zonesByCell = new Map();
  for (const z of zones) {
    for (const i of z.cells) {
      if (!zonesByCell.has(i)) zonesByCell.set(i, []);
      zonesByCell.get(i).push(z);
    }
  }
  // The movement overlay belongs to the selected character; click them off and
  // the map is clear again.
  const showMovement = movementShown(v);

  // D22: index every cell a creature occupies, not just its anchor.
  const byCell = new Map();
  for (const c of v.combatants) {
    if (!c.position) continue;
    for (let dy = 0; dy < c.footprint; dy++) {
      for (let dx = 0; dx < c.footprint; dx++) {
        const x = c.position.x + dx;
        const y = c.position.y + dy;
        if (x < v.map.width && y < v.map.height) byCell.set(y * v.map.width + x, c);
      }
    }
  }

  // D87: objects occupy cells the same way a creature's footprint does --
  // only the anchor cell carries the drawn token, the rest are shaded so a
  // large object's extent still reads (D22's own rule, reused). Marker zones
  // are indexed the same way spell zones already are, just from their own
  // separate list (D83: never confused with a zone that does something).
  const objByCell = new Map();
  for (const o of v.objects ?? []) {
    for (let dy = 0; dy < o.footprint; dy++) {
      for (let dx = 0; dx < o.footprint; dx++) {
        const x = o.position.x + dx;
        const y = o.position.y + dy;
        if (x < v.map.width && y < v.map.height) {
          objByCell.set(y * v.map.width + x, { obj: o, anchor: dx === 0 && dy === 0 });
        }
      }
    }
  }
  const markerZones = (v.markerZones ?? []).map(z => ({ ...z, set: new Set(z.cells.map(c => c.y * v.map.width + c.x)) }));
  const markerZonesByCell = new Map();
  for (const z of markerZones) {
    for (const i of z.set) {
      if (!markerZonesByCell.has(i)) markerZonesByCell.set(i, []);
      markerZonesByCell.get(i).push(z);
    }
  }
  // An uncarried item sits on exactly one cell; a carried one is drawn on its
  // carrier's token instead (`makeToken`'s own carried-item badge).
  const itemsByCell = new Map();
  for (const it of v.items ?? []) {
    if (it.position) itemsByCell.set(it.position.y * v.map.width + it.position.x, it);
  }

  // While aiming a spell, the grid picks the target instead of moving.
  const aim = state.aiming;
  const targetable = new Set();
  if (aim) {
    for (const c of v.combatants) if (canBePicked(c, aim)) targetable.add(c.id);
    for (const [id, t] of spellThings(v, aim)) if (t.enabled) targetable.add(id);
  }

  // While attacking, every enemy the chosen weapon can or cannot reach (`attackRows`).
  const atkTargets = attackRows(v);

  if (slim) {
    renderTokensOnly(v, targetable, atkTargets);
    return finishGrid(v, t0);
  }

  /*
   * Built into a fragment and attached once (D64).
   *
   * Appending each square straight into the live grid asks the browser to
   * reconsider the layout of a CSS grid that already has hundreds of children,
   * once per square. Measured on the forest road -- 841 cells, twelve
   * combatants -- the render was 9.1ms median and 16.5ms at the 95th
   * percentile, which is past a 60fps frame, and `render()` runs after every
   * action and once per AI step.
   */
  const frag = document.createDocumentFragment();

  for (let y = 0; y < v.map.height; y++) {
    for (let x = 0; x < v.map.width; x++) {
      const i = y * v.map.width + x;
      const glyph = v.map.cells[i];
      const cell = document.createElement('div');
      cell.className = `cell ${GLYPH_CLASS[glyph] ?? ''}`;
      if (GLYPH_MARK[glyph]) cell.dataset.mark = GLYPH_MARK[glyph];
      // D36: terrain is outlined rather than filled, and the outline is drawn
      // only where the patch ends, so the tooltip is what carries the detail --
      // a native title would arrive a second late and say less.
      const level = v.map.levels?.[i] ?? 0;
      if (GLYPH_CLASS[glyph] || level) {
        cell.dataset.terrain = glyph;
        cell.dataset.i = i;
      }
      if (GLYPH_CLASS[glyph]) cell.appendChild(makeOutline(v, i, glyph));
      if (v.map.levels) markLevel(cell, v.map, x, y);
      // Wandering off the reachable squares -- onto a wall, say -- drops the
      // route rather than leaving the last one hanging.
      cell.onmouseenter = clearRoute;

      // D87: a quiet dashed outline, never an opaque fill (the design doc's
      // own words) -- drawn before the spell-zone field, so a lingering area
      // placed over a marker zone still reads as the louder of the two.
      for (const z of markerZonesByCell.get(i) ?? []) cell.appendChild(makeMarkerZoneOutline(v, z, i));
      for (const z of zonesByCell.get(i) ?? []) cell.appendChild(makeField(v, z, i));
      // What stands there for a spell (D129): a sign of it, in its own square.
      for (const z of zones) if (z.thing?.at?.x === x && z.thing.at.y === y) cell.insertAdjacentHTML('beforeend', `<i class="thing">${THING_SIGN[z.thing.kind] ?? '✦'}</i>`);

      const who = byCell.get(i);

      if (state.reactionAsk?.cells?.includes(i)) {
        cell.classList.add('reachable');
        if (state.reactionAt === i) cell.classList.add('tn-locked-cell');
        cell.onclick = () => chooseLanding(i);
      } else if (aim && aim.needsTarget === 'point') {
        cell.classList.add('aimable');
        if (state.aimLock?.at && state.aimLock.at.x === x && state.aimLock.at.y === y) cell.classList.add('sp-locked-cell');
        cell.onclick = () => handleAimClick({ at: { x, y } });
        cell.onmouseenter = () => previewAoe(x, y);
      } else if (!who && reachable.has(i) && showMovement) {
        cell.classList.add('reachable');
        cell.title = `${reachable.get(i)} ft`;
        if (state.moveLock?.to.x === x && state.moveLock?.to.y === y) {
          cell.classList.add('tn-locked-cell');
          // D89: the destination's own shields -- what makes the XCOM idea
          // useful, per the design doc: you choose where to stand by them.
          // Filled in once `/api/move-preview` answers (`ensureMovePreview`);
          // absent on the very first paint of a fresh lock, which is fine --
          // the local route/cost estimate is provisional then too.
          if (state.moveLock.coverShields?.length) {
            const shields = state.moveLock.coverShields.map(s => ({
              ...s, enemyPos: (v.combatants ?? []).find(c => c.id === s.enemyId)?.position,
            }));
            cell.appendChild(window.BoardCover.paintCoverShields(shields, { x, y }));
          }
        }
        cell.onclick = () => handleMoveClick({ x, y });
        cell.onmouseenter = () => showRoute(x, y);
      }

      // The outline covers every square of the region including the mover's
      // own, so the shape is one blob rather than a ring with a hole where
      // the token stands. Interaction is a separate matter: `reachable`
      // above is only the squares a click can commit to.
      if (showMovement && reachable.has(i)) markReach(cell, v, reachable, i);

      // Only the anchor cell carries the token; the rest of a big creature's
      // footprint is shaded so its extent stays visible (D22).
      if (who && who.position.x === x && who.position.y === y) {
        const token = makeToken(who, v, targetable, atkTargets);
        state.tokenEls.set(who.id, token);
        cell.appendChild(token);
      } else if (who) {
        cell.classList.add('occupied-by-big');
      } else {
        // D87: objects occupy the same footprint rules as a creature (D22),
        // but never share a cell with one -- `blocks`/occupancy already keeps
        // a creature from standing on a blocking object, and a non-blocking
        // one is not something anybody stands on either -- so this only ever
        // runs where `who` did not.
        const objAt = objByCell.get(i);
        if (objAt?.anchor) {
          const token = makeObjectToken(objAt.obj, targetable, atkTargets);
          state.tokenEls.set(objAt.obj.id, token);
          cell.appendChild(token);
        } else if (objAt) {
          cell.classList.add('occupied-by-big');
        }
      }

      // D87: a small icon on an uncarried item's own cell -- a carried one
      // shows on its carrier's token instead (`makeToken`).
      const itemHere = itemsByCell.get(i);
      if (itemHere) cell.appendChild(makeItemIcon(itemHere));

      state.cellEls[i] = cell;
      frag.appendChild(cell);
    }
  }
  grid.appendChild(frag);

  // Two overlays, never hit-tested, rebuilt with the grid: the area a spell is
  // being aimed at sits under the tokens, the movement route over everything.
  const aoe = document.createElementNS(SVG_NS, 'svg');
  aoe.setAttribute('class', 'aoe-layer');
  aoe.hidden = true;
  grid.appendChild(aoe);
  state.aoeLayer = aoe;

  const layer = document.createElementNS(SVG_NS, 'svg');
  layer.setAttribute('class', 'path-layer');
  layer.hidden = true;
  grid.appendChild(layer);
  state.pathLayer = layer;

  // Ground seals sit with the aoe overlay, under the tokens (D51).
  const fx = document.createElement('div');
  fx.className = 'fx-layer';
  grid.appendChild(fx);
  state.fxLayer = fx;

  // Speech sits above everything on the board (D55). Its own layer, because a
  // bubble parented to a token would be thrown away by the next render --
  // mid-sentence, several times a round.
  const speech = document.createElement('div');
  speech.className = 'sb-layer';
  grid.appendChild(speech);
  state.speechLayer = speech;

  finishGrid(v, t0);
}

/**
 * The slim hidden board (3D showing): the token elements alone, on the same
 * squares and in the same order the full grid would put them
 * (`viewMath.boardAnchors`), without the 2D figure -- no sprite, idle
 * tracking, hover shadow or cover layer, all of which the 3D board draws
 * itself (`makeToken`'s `figure: false`). The 2D overlay layers are absent;
 * the drawing functions see `state.boardSlim` and hand the 3D board its
 * copies only.
 */
function renderTokensOnly(v, targetable, atkTargets) {
  for (const a of Board3D.viewMath.boardAnchors(v)) {
    const token = a.kind === 'creature'
      ? makeToken(a.ref, v, targetable, atkTargets, { figure: false })
      : makeObjectToken(a.ref, targetable, atkTargets);
    state.tokenEls.set(a.ref.id, token);
  }
  state.aoeLayer = null;
  state.pathLayer = null;
  state.fxLayer = null;
}

/** What every render does after the board's elements are built, full grid or slim. */
function finishGrid(v, t0) {
  const aim = state.aiming;
  paintSeals(v);
  paintOdds(v);

  // A cast just committed, an aim, or a blast still fading: each survives a
  // re-render the same way, by redrawing from state rather than assuming the
  // DOM it left behind is still there (it never is -- D64). The 3D board's
  // copies of the area and the route start empty with the fresh layers, and
  // are set again by whichever of these redraws.
  state.aoe3D = null;
  state.route3D = null;
  if (state.pendingArea) {
    drawAoe(state.pendingArea);
  } else if (aim && state.aimAt !== null && state.aimCache.has(state.aimAt)) {
    drawAoe(state.aimCache.get(state.aimAt));
  } else {
    paintFlash();
  }
  // A locked move survives a re-render the same way: the arrow used to be
  // hover-only, so it vanished the instant this rebuild ran (round 4, item
  // 3). Once `/api/move-preview` has answered, `state.moveLock.path` is the
  // engine's own path, so drawing it here is also what keeps the arrow, the
  // ⚠ warning and the actual walk in agreement (item 4).
  if (state.moveLock) paintMoveRoute(state.moveLock.to.x, state.moveLock.to.y, state.moveLock.path);
  // The 3D board (board-3d.js), when it is the one showing: patches its
  // billboards and re-anchors the token elements just built -- never a
  // rebuild of its scene, which happens only when the map changes.
  syncBoard3D(v, t0);
}

/**
 * The outline of one terrain square (D36). The border is drawn only on the
 * sides facing a different kind of ground, so a stand of trees reads as one
 * shape with one line round it instead of nine boxes: far less ink for the
 * same information, and the shape of the cover is what you actually need.
 *
 * Only the four shared edges count. Two squares touching at a corner do not
 * share an edge, and drawing them as joined would misreport the cover.
 */
function makeOutline(v, cell, glyph) {
  const w = v.map.width;
  const el = document.createElement('i');
  el.className = 'tmark';
  const same = d => d >= 0 && d < v.map.cells.length && v.map.cells[d] === glyph;
  const edge = d => (same(d) ? 0 : 2);
  const left = cell % w === 0 ? -1 : cell - 1;
  const right = (cell + 1) % w === 0 ? -1 : cell + 1;
  el.style.borderWidth =
    `${edge(cell - w)}px ${edge(right)}px ${edge(cell + w)}px ${edge(left)}px`;
  return el;
}

/**
 * Outline one square of the movement area (D50).
 *
 * The same merged outline as terrain and spell areas: a border only on sides
 * facing out of the region, so the reachable squares read as one shape
 * instead of forty tinted boxes. The engine has already dropped squares that
 * cannot be stopped on, so an ally standing inside the radius leaves a hole
 * and gets outlined as one -- which is the truth, since you may walk through
 * them but not halt there.
 *
 * The widths go on custom properties rather than a child element: a 30-foot
 * move is forty-odd squares, and this runs on every re-render.
 */
function markReach(cell, v, reachable, i) {
  const w = v.map.width;
  cell.classList.add('in-reach');
  const out = d => (d >= 0 && d < v.map.cells.length && reachable.has(d) ? 0 : 2);
  const left = i % w === 0 ? -1 : i - 1;
  const right = (i + 1) % w === 0 ? -1 : i + 1;
  cell.style.setProperty('--r-top', `${out(i - w)}px`);
  cell.style.setProperty('--r-right', `${out(right)}px`);
  cell.style.setProperty('--r-bottom', `${out(i + w)}px`);
  cell.style.setProperty('--r-left', `${out(left)}px`);
}

// ------------------------------------------------------- objects (D87)
/**
 * A marker zone's outline (D83): the same merged-border trick as terrain
 * (`makeOutline`) and a spell zone's own field (`makeField`) -- a border only
 * on the sides facing out of the zone -- but dashed and in a neutral colour,
 * never an opaque fill (the design doc is explicit), so an exit or a fort's
 * courtyard reads as a quiet place-marker rather than a spell's own area.
 * The name shows on hover (native `title`) and on tap (`showTip`'s own path
 * would only fire for terrain, so this sets a click handler of its own).
 */
function makeMarkerZoneOutline(v, zone, cell) {
  const w = v.map.width;
  const el = document.createElement('i');
  el.className = 'en-zone-mark';
  const out = d => (zone.set.has(d) ? 0 : 2);
  const top = cell - w;
  const bottom = cell + w;
  const left = cell % w === 0 ? -1 : cell - 1;
  const right = (cell + 1) % w === 0 ? -1 : cell + 1;
  el.style.borderWidth = `${out(top)}px ${out(right)}px ${out(bottom)}px ${out(left)}px`;
  el.title = zone.name;
  el.onclick = ev => { ev.stopPropagation(); showToast(zone.name); };
  return el;
}

/** A rough keyword guess at an icon glyph until real object art exists (Phase C's own token brief work). */
const OBJECT_GLYPHS = [
  [/ballista|turret|cannon|catapult/i, '⊙'],
  [/relic|gem|orb|artifact|idol/i, '◆'],
  [/gate|door|portcullis/i, '⛊'],
  [/shrine|altar/i, '✦'],
  [/lever|switch/i, '╫'],
];
function objectGlyph(name) {
  for (const [re, glyph] of OBJECT_GLYPHS) if (re.test(name)) return glyph;
  return '■';
}

/** An object's own art, when the manifest has one for it (`sim/api.ts`'s `objectSpriteRef`) -- no idle motion, since D39/D88 are declared per-creature and an object never breathes. */
function makeObjectSprite(obj) {
  const s = obj.sprite;
  if (!s) return null;
  const st = s.states.idle ?? Object.values(s.states)[0];
  const aspect = (s.frameHeight || s.frameWidth) / s.frameWidth;
  const span = `calc(var(--cell) * ${obj.footprint})`;
  const el = document.createElement('div');
  el.className = 'sprite frames-1 en-object-sprite';
  el.style.backgroundImage = `url("art/${s.file}")`;
  el.style.backgroundSize = `${span} calc(${span} * ${aspect})`;
  el.style.backgroundPositionY = `calc(${span} * ${aspect} * ${-st.row})`;
  return el;
}

/**
 * An object's token: a labelled plate (name, and an HP bar when destructible)
 * over its own art when the manifest has one, otherwise a clean placeholder
 * glyph (the design doc's own words) -- inspectable like a creature, through
 * the same `state.inspectId` a click on a creature's own token sets.
 */
function makeObjectToken(obj, targetable, atkTargets) {
  const token = document.createElement('div'), ready = targetable.has(obj.id) || Boolean(atkTargets?.get(obj.id)?.enabled);
  token.className = `en-object${obj.broken ? ' en-object-broken' : ''}${ready ? ' targetable' : ''}`
    + (state.aimLock?.targetId === obj.id || (state.aimTargets ?? []).includes(obj.id) ? ' sp-locked-token' : '')
    + (state.attackLock?.targetId === obj.id ? ' tn-locked-token' : '');
  token.dataset.objectId = obj.id;
  token.title = obj.name;

  const plate = document.createElement('div');
  plate.className = 'plate';
  const name = document.createElement('span');
  name.className = 'tname';
  name.textContent = shortName(obj.name);
  plate.appendChild(name);
  if (obj.hp != null) plate.appendChild(hpBar(obj.hp, obj.maxHp));
  token.appendChild(plate);

  if (obj.footprint > 1) {
    token.style.position = 'absolute';
    token.style.left = '0';
    token.style.top = '0';
    token.style.width = `calc(var(--cell) * ${obj.footprint})`;
    token.style.height = `calc(var(--cell) * ${obj.footprint})`;
    token.style.zIndex = '2';
  }

  const sprite = makeObjectSprite(obj);
  if (sprite) {
    token.appendChild(sprite);
  } else {
    const glyph = document.createElement('div');
    glyph.className = 'en-object-glyph';
    glyph.textContent = objectGlyph(obj.name);
    token.appendChild(glyph);
  }

  // A keg, a rope, a bale of straw is hit like an enemy (D120); anything else is only looked at.
  token.onclick = ev => {
    ev.stopPropagation();
    if (!state.aiming) { if (mayAttack(obj)) proposeAttack(obj.id); else lookAt(obj.id); }
    else if (state.aiming.needsTarget === 'point') handleAimClick({ at: { ...obj.position } });
    else if (!targetable.has(obj.id)) showToast(whyNotTargetable(obj, state.aiming));
    else if (isMultiTargetSpell(state.aiming)) toggleAimTarget(obj.id);
    else handleAimClick({ targetId: obj.id });
  };
  token.oncontextmenu = ev => { ev.preventDefault(); lookAt(obj.id); };
  return token;
}

/** A carried item's small badge on its carrier's token (`makeToken`). */
function makeCarriedItemBadge(item) {
  const el = document.createElement('div');
  el.className = 'en-item-badge';
  el.textContent = '◆';
  el.title = `Carrying ${item.name}`;
  return el;
}

/** An uncarried item's own cell icon (D87): small, and never mistaken for a creature or an object. */
function makeItemIcon(item) {
  const el = document.createElement('div');
  el.className = 'en-item-icon';
  el.textContent = '◆';
  el.title = item.name;
  el.onclick = ev => { ev.stopPropagation(); showToast(item.name); };
  return el;
}

// ------------------------------------------------------- idle motion (D39)
// The maths lives in the engine (sim/engine/idle.ts) and the loop that writes
// it out is shared with the character sheet (sim/ui/idle-driver.js). What is
// left here is the part only the board knows: which sprite belongs to which
// combatant, and whether that combatant is standing still.
const IDLE = {
  /** Floor on visible travel, in screen pixels. Raise for a livelier board. */
  minTravelPx: 4.5,
  /** Ceiling on that lift, so a tiny token does not end up flailing. */
  maxGain: 8,
};

/**
 * D88: how far a flyer's idle root lifts, in the same authored-pixel domain
 * as a profile's own `rootRisePx` (see idle.ts's `airLift`) -- "a few pixels"
 * merely airborne, "further" once actually hovering at band 1. Declared here
 * rather than inferred, the same as every other idle input: whether a
 * creature flies at all comes straight off `view.combatants[].flies` (D88),
 * never guessed from its sprite.
 */
const AIR_LIFT_PX = { flying: 6, hovering: 18 };

/** 0 for anything without a fly speed, so this is a no-op for the entire rest of the board. */
function airLiftPxFor(who) {
  if (!who?.flies) return 0;
  return (who.band ?? 0) > 0 ? AIR_LIFT_PX.hovering : AIR_LIFT_PX.flying;
}

/** Idle motion runs only when the sprite is showing its idle state. */
const isIdleState = who => !state.walking && who.hp > 0;

function idleMetaFor(who) {
  const s = who.sprite;
  const m = s?.idle ?? {};
  return {
    tokenId: who.id,
    rigArchetype: m.rigArchetype ?? 'humanoid_standard',
    idleProfile: m.profile,
    movementType: m.movementType,
    temperament: m.temperament,
    intensityMultiplier: m.intensityMultiplier,
    availablePartChannels: m.channels,
    allowedMicroIdles: m.microIdles,
    footPivotX: m.footPivotX,
    footPivotY: m.footPivotY,
  };
}

/**
 * Register a token's sprite with the shared driver (sim/ui/idle-driver.js).
 *
 * The board's contribution is the two things the driver cannot know: what this
 * token's rig is, and whether it is idle *right now*. The second is a callback
 * rather than a value because a combatant can leave the view between frames --
 * returning null tells the driver to forget it.
 */
function trackIdle(who, spriteEl) {
  if (!window.IdleDriver || !spriteEl) return;
  const id = who.id;
  window.IdleDriver.track(id, spriteEl, idleMetaFor(who), {
    isIdle: () => {
      const current = state.view?.combatants?.find(c => c.id === id);
      return current ? isIdleState(current) : null;
    },
    minTravelPx: IDLE.minTravelPx,
    maxGain: IDLE.maxGain,
    drawnHeight: spriteEl.getBoundingClientRect().height
      || nativeTile() * (state.zoom || 1) * who.footprint * 1.5,
    airLiftPx: airLiftPxFor(who),
  });
}

/**
 * Adopt the sprites already on the board. Module scripts are deferred, so the
 * first grid is built before the engine module lands; without this the tokens
 * that were drawn during boot would never breathe.
 */
function retrackIdle() {
  if (!window.IdleDriver || !state.view) return;
  for (const who of state.view.combatants ?? []) {
    const sprite = state.tokenEls?.get(who.id)?.querySelector('.sprite');
    if (sprite) trackIdle(who, sprite);
  }
}

function startIdleLoop() {
  retrackIdle();
  window.IdleDriver?.start();
}

// ------------------------------------------------------- terrain tips (D36)
// Instant, and for terrain only. A native title waits about a second and can
// say one line, which is most of why the old shading had to shout.
let tipEl = null;

function tipBox() {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.className = 'terrain-tip';
    tipEl.hidden = true;
    document.body.appendChild(tipEl);
  }
  return tipEl;
}

const hideTip = () => { if (tipEl) tipEl.hidden = true; };

function showTip(cell, ev) {
  showTerrainTip(cell.dataset.terrain, Number(cell.dataset.i), ev);
}

/**
 * Raised ground on the flat board (D100): lighter the higher it is, with a line
 * along every side that drops away, so a ledge reads as an edge.
 */
function markLevel(cell, map, x, y) {
  const at = (cx, cy) => (cx < 0 || cy < 0 || cx >= map.width || cy >= map.height ? null : map.levels[cy * map.width + cx]);
  const level = at(x, y);
  if (!level) return;
  cell.classList.add('raised');
  cell.style.setProperty('--level', level);
  const drop = (cx, cy) => { const n = at(cx, cy); return n != null && n < level ? '2px' : '0'; };
  const lip = document.createElement('div');
  lip.className = 'ledge';
  lip.style.borderWidth = [drop(x, y - 1), drop(x + 1, y), drop(x, y + 1), drop(x - 1, y)].join(' ');
  cell.appendChild(lip);
}

/** The terrain tip for square `i`, whose map glyph is `glyph` (the 3D board calls this directly). */
function showTerrainTip(glyph, i, ev) {
  const info = describeGround(state.view, glyph, i);
  if (!info) return hideTip();
  const cost = state.reachCost?.get(i);
  const list = (items, cls) =>
    (items.length ? `<ul${cls ? ` class="${cls}"` : ''}>${items.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '');

  const box = tipBox();
  box.innerHTML = `<strong>${esc(info.name[0].toUpperCase() + info.name.slice(1))}</strong>`
    + list(info.rules)
    + list(info.notes, 'notes')
    + (cost === undefined ? '' : `<div class="tip-move">Move here — ${cost} ft</div>`);
  box.hidden = false;
  placeTip(ev);
}

/** Beside the cursor, flipped rather than pushed off at the edges. */
function placeTip(ev) {
  const box = tipBox();
  const r = box.getBoundingClientRect();
  const pad = 14;
  let x = ev.clientX + pad;
  let y = ev.clientY + pad;
  if (x + r.width > window.innerWidth - 8) x = ev.clientX - r.width - pad;
  if (y + r.height > window.innerHeight - 8) y = ev.clientY - r.height - pad;
  box.style.left = `${Math.max(8, x)}px`;
  box.style.top = `${Math.max(8, y)}px`;
}

/**
 * Who a creature is (D37). A character's class and subclass, a monster's type
 * and challenge rating -- the line that goes under the name.
 */
function describeWho(c) {
  const id = c.identity ?? {};
  if (id.class) {
    const lvl = c.level ? `Level ${c.level} ` : '';
    return lvl + id.class + (id.subclass ? ` — ${id.subclass}` : '');
  }
  if (id.type) {
    const type = id.type[0].toUpperCase() + id.type.slice(1);
    return id.cr ? `${type} · CR ${id.cr}` : type;
  }
  return c.side === 'party' ? 'Party member' : 'Enemy';
}

function showCreatureTip(token, ev) {
  const v = state.view;
  const who = v?.combatants?.find(c => c.id === token.dataset.id);
  if (!who) return hideTip();

  const rows = [
    `<div class="tip-line">AC ${who.ac} · ${Math.max(0, who.hp)}/${who.maxHp} hp`
      + (who.temporaryHp > 0 ? ` <span class="tip-temp">+${who.temporaryHp} temp</span>` : '')
      + '</div>',
  ];
  if (who.footprint > 1) rows.push(`<div class="tip-line muted">${esc(who.size)} · ${who.footprint}×${who.footprint} squares</div>`);
  if (who.conditionText) rows.push(`<div class="tip-line bad">${esc(who.conditionText)}</div>`);
  if (who.concentration) rows.push(`<div class="tip-line muted">Concentrating on ${esc(who.concentration)}</div>`);

  // What this creature is worth attacking with, if it is a target right now.
  const shots = (v.targets ?? []).filter(t => t.targetId === who.id && t.enabled && !t.by);
  const attacks = shots.length
    ? `<ul class="tip-attacks">${shots.map(t =>
      `<li><span>${esc(t.weapon)}</span><b>${t.hitChance}%</b></li>`).join('')}</ul>`
    : '';

  const box = tipBox();
  box.innerHTML = `<strong>${esc(who.name)}</strong>`
    + `<div class="tip-who">${esc(describeWho(who))}</div>`
    + rows.join('')
    + attacks;
  box.hidden = false;
  placeTip(ev);
}

function wireBoardTips() {
  const grid = $('grid');
  grid.addEventListener('mouseover', ev => {
    const token = ev.target.closest?.('.token');
    if (token) return showCreatureTip(token, ev);
    const cell = ev.target.closest?.('.cell[data-terrain]');
    if (cell) showTip(cell, ev);
    else hideTip();
  });
  grid.addEventListener('mousemove', ev => { if (tipEl && !tipEl.hidden) placeTip(ev); });
  grid.addEventListener('mouseleave', hideTip);
}

;
// --- app/board-tokens.js
/**
 * The chance, over everybody who could be picked: for the weapon or the spell
 * chosen, "70%", or why not in two words, "Too far" (D105). It goes on top of
 * the plate, so name, health and chance are one stack that moves together. A
 * spell for several shows who is chosen by number instead; an area shows whom
 * it catches, with a friend in warning yellow. Read off the view and the
 * preview, never worked out here (D12).
 */
function paintOdds(v) {
  clearOdds();
  if (!v?.isPlayerTurn || v.over) return;
  const put = (id, text, look = '') => {
    const plate = text && state.tokenEls?.get(id)?.querySelector('.plate');
    if (!plate) return;
    const pill = document.createElement('span');
    pill.className = `fc-chance${look}`;
    pill.textContent = text;
    plate.prepend(pill);
    state.oddsOn.push(pill);
  };
  const aim = state.aiming, living = v.combatants.filter(c => c.hp > 0 && c.position);
  if (state.targetingWeapon) {
    for (const [id, t] of attackRows(v)) if (t.enabled || !t.thing) put(id, t.enabled ? `${t.hitChance}%` : shortNo(t.reason), t.enabled ? '' : ' fc-not');
  } else if (aim?.area) {
    for (const id of state.aimCaught ?? []) {
      const o = spellOdds(id), mark = state.aimMarks.get(id);
      if (mark) put(id, mark.spared ? 'spared' : `${mark.chance}% ▲`, mark.spared ? ' fc-friend' : '');
      else if (o && o.kind !== 'auto') put(id, `${o.chance}%`, living.find(c => c.id === id)?.side === 'party' ? ' fc-friend' : '');
    }
  } else if (aim && ['ally', 'creature', 'any'].includes(aim.needsTarget)) {
    for (const c of living) {
      const o = spellOdds(c.id), nth = state.aimTargets.indexOf(c.id);
      if (nth >= 0) put(c.id, String(nth + 1), ' fc-nth');
      // A spell on the blow just landed is for whoever was hit, and says nothing over the rest.
      else if (!canBePicked(c, aim) || (aim.strike && o?.enabled === false)) continue;
      else if (o && o.enabled === false) put(c.id, shortNo(o.reason), ' fc-not');
      else if (o && o.kind !== 'auto' && !aim.healing) put(c.id, `${o.chance}%`);
    }
    for (const [id, t] of spellThings(v, aim)) {
      const nth = state.aimTargets.indexOf(id);
      if (nth >= 0) put(id, String(nth + 1), ' fc-nth'); else if (t.enabled) put(id, `${t.chance}%`);
    }
  }
}

function clearOdds() {
  for (const pill of state.oddsOn ?? []) pill.remove();
  state.oddsOn = [];
}

/**
 * One cell of a lingering area. The border is drawn only on the sides facing
 * out of the zone, which turns a grid of tinted boxes into one shape.
 */
function makeField(v, zone, cell) {
  const w = v.map.width;
  const el = document.createElement('i');
  el.className = `field ${zone.side}${zone.aura ? ' aura' : ''}`;
  // D41: three pixels, not two. The border is what identifies the area now
  // that the fill has dropped to a hint, so it has to survive a busy map.
  const out = d => (zone.set.has(d) ? 0 : 3);
  const top = cell - w;
  const bottom = cell + w;
  // A cell on the left or right edge of the map has no neighbour that way.
  const left = cell % w === 0 ? -1 : cell - 1;
  const right = (cell + 1) % w === 0 ? -1 : cell + 1;
  el.style.borderWidth = `${out(top)}px ${out(right)}px ${out(bottom)}px ${out(left)}px`;
  el.title = describeZone(zone);
  return el;
}

/** What stands on the flat board for a spell. */
const THING_SIGN = { weapon: '⚔', sphere: '●', beam: '☼' };

function describeZone(z) {
  if (z.halo) return `${z.halo.join(', ')}, around ${z.casterName}.`;
  const left = z.concentration
    ? `while ${z.casterName} concentrates`
    : `${z.roundsLeft} more round${z.roundsLeft === 1 ? '' : 's'}`;
  const when = [];
  if (z.trigger?.onEnter) when.push('entering it');
  if (z.trigger?.onSweep) when.push('being swept over by it');
  if (z.trigger?.onTurnStart) when.push('starting a turn in it');
  if (z.trigger?.onTurnEnd) when.push('ending a turn in it');

  if (z.burning) return `Fire on the ground, burning for ${left}. It burns anyone ${when.join(' or ')}, once a turn each.`;
  if (z.rubble) return 'Fallen rock. Every foot through it costs one more, for the rest of the fight.';
  return `${z.spell} — ${z.aura ? 'an aura around' : 'cast by'} ${z.casterName}, lasting ${left}.`
    + (z.aura ? ' It travels with them.' : '')
    + (z.exempt?.length > 1 ? ` ${z.exempt.length} designated creatures are unaffected.` : '')
    + (z.ongoingEffect
      ? ` It catches anyone ${when.join(' or ')}, once a turn each.`
      : z.thing ? '' : ' Creatures caught when it was cast rolled their save;'
        + ' this build does not apply it again to anyone entering the area.');
}

/**
 * The movement overlay shows whenever it is a party turn, not over, and
 * nothing is being aimed. It does not depend on what is being looked at.
 */
function movementShown(v) {
  return Boolean(v.isPlayerTurn && !v.over && !state.runningIn && !state.aiming && !state.targetingWeapon);
}

/** Each party turn starts with nothing chosen: what the last actor had half chosen means nothing now. */
function autoSelect(v) {
  if (v.activeId === state.lastActiveId) return;
  state.lastActiveId = v.activeId;
  if (!v.isPlayerTurn) return;
  dropChoice();
  state.card = null;
  state.spellSlot = null;
  state.endTurnArmed = false;
  state.fastForward = false;
  state.movePreviewCache = new Map();
}

/**
 * A token: a sprite when art resolves for it (D23), otherwise the coloured
 * disc. Big creatures overlay the cells they occupy (D22).
 *
 * `opts.figure === false` (the slim hidden board, 3D showing) leaves out what
 * only draws the 2D figure -- the sprite and its idle tracking, the hover
 * shadow, the cover layer -- since the 3D board draws its own and hides
 * those on the re-anchored token anyway (board3d.css).
 */
function makeToken(who, v, targetable, atkTargets, opts) {
  const figure = opts?.figure !== false;
  // The attack row for this creature under whichever weapon is chosen, if
  // any (stage 4) -- read straight from `view.targets`, never re-derived
  // (D12): `enabled` is what draws brackets, and `reason` is what a click on
  // an illegal one explains.
  const atk = atkTargets?.get(who.id) ?? null;
  const token = document.createElement('div');
  const initial = who.name.replace(/[^A-Za-z]/g, '').charAt(0).toUpperCase();
  token.className = `token ${who.side}`
    + (who.id === v.activeId ? ' active' : '')
    + (who.hp <= 0 ? ' dead' : '')
    + (targetable.has(who.id) || atk?.enabled ? ' targetable' : '')
    + (state.aimLock?.targetId === who.id || (state.aimTargets ?? []).includes(who.id) ? ' sp-locked-token' : '')
    + (state.attackLock?.targetId === who.id ? ' tn-locked-token' : '')
    // A path locked to move provokes this enemy (stage 4): a persistent ⚠
    // over it on the board, the same warning the card names.
    + ((state.moveLock?.provokes ?? []).some(p => p.id === who.id) ? ' tn-oa-warn' : '');
  token.dataset.id = who.id;
  // D37: name, then health, then the figure. The tooltip carries the rest, so
  // the plate says only what you need while deciding where to attack.
  token.append(makePlate(who, initial));

  // D88: hovering (band 1) leaves a soft shadow on the ground cell, so the
  // lift reads as height rather than as the token simply floating loose --
  // appended before the sprite, so document order alone keeps it underneath.
  if (who.band > 0) token.classList.add('en-hovering');
  if (who.band > 0 && figure) {
    const shadow = document.createElement('div');
    shadow.className = 'en-hover-shadow';
    token.appendChild(shadow);
  }

  // D87: a carried item's own small badge on its carrier.
  const carried = (v.items ?? []).find(it => it.carrierId === who.id);
  if (carried) token.appendChild(makeCarriedItemBadge(carried));

  if (who.footprint > 1) {
    token.style.position = 'absolute';
    token.style.left = '0';
    token.style.top = '0';
    token.style.width = `calc(var(--cell) * ${who.footprint})`;
    token.style.height = `calc(var(--cell) * ${who.footprint})`;
    token.style.zIndex = '2';
  }

  // Conditions read off the token itself (D57). They were in the tooltip only,
  // which hid the most decision-relevant fact on the board behind a hover.
  const marks = window.Conditions?.strip(who.conditions, {
    describe: () => who.conditionText || undefined,
  });
  if (marks) token.appendChild(marks);

  const sprite = figure ? makeSprite(who) : null;
  if (!figure && who.sprite) token.classList.add('has-sprite');
  if (sprite) {
    token.classList.add('has-sprite');
    trackIdle(who, sprite);
    // How far the art reaches above its square. The plate clears it, and the
    // sprite is allowed to paint over the row behind (D38).
    const over = spriteAspect(who.sprite) - 1;
    if (over > 0) {
      token.style.setProperty('--overhang', `calc(var(--cell) * ${who.footprint} * ${over})`);
    }
    token.appendChild(sprite);
  }
  if (who.conditions?.length) token.classList.add('afflicted');

  // D89: cover shields for the acting party creature, at its actual square --
  // a locked move destination gets the same treatment from the move card
  // itself (`paintMoveRoute`), not here, since that
  // square has no token of its own yet.
  if (figure && who.id === v.activeId && v.isPlayerTurn && (v.coverShields ?? []).length && who.position) {
    const shields = v.coverShields.map(s => ({
      ...s, enemyPos: (v.combatants ?? []).find(c => c.id === s.enemyId)?.position,
    }));
    token.appendChild(window.BoardCover.paintCoverShields(shields, who.position));
  }

  // Right-click, or holding a finger on it, looks at the creature whatever else
  // is being chosen (D105); F still turns it round (D43).
  token.oncontextmenu = e => {
    e.preventDefault();
    e.stopPropagation();
    lookAt(who.id);
  };

  token.onclick = e => {
    e.stopPropagation();
    // While aiming, a token click is always a target pick, never a look.
    if (state.aiming) {
      // A spell that wants a square takes the one they stand on.
      if (state.aiming.needsTarget === 'point') handleAimClick({ at: { ...who.position } });
      else if (targetable.has(who.id)) {
        if (isMultiTargetSpell(state.aiming)) toggleAimTarget(who.id);
        else handleAimClick({ targetId: who.id });
      } else showToast(whyNotTargetable(who, state.aiming));
      return;
    }
    // An enemy is somebody to attack, whatever was going on; a friend is
    // somebody to look at (D105). Neither spends anything.
    if (mayAttack(who)) proposeAttack(who.id); else lookAt(who.id);
  };
  return token;
}

/**
 * The name plate above a token: the name, then the health bar, then the figure
 * below both (D37). The name is allowed to be wider than the cell -- it is
 * centred and does not wrap, so a long name spills over its neighbours rather
 * than truncating to nothing at small zooms.
 */
function makePlate(who, initial) {
  const plate = document.createElement('div');
  plate.className = 'plate';

  const name = document.createElement('span');
  name.className = 'tname';
  name.textContent = boardName(who);
  name.dataset.initial = initial;

  plate.append(name, hpBar(who.hp, who.maxHp, who.temporaryHp));

  // D88: a small, quiet marker for band 1 -- "flying" alone already reads
  // from the lift and bob; hovering earns a mark because it is what the
  // turret/altitude rules actually key off.
  if (who.band > 0) {
    const badge = document.createElement('span');
    badge.className = 'en-hover-badge';
    badge.textContent = '⇧';
    badge.title = 'Hovering — about 15 ft up';
    plate.appendChild(badge);
  }
  return plate;
}

/**
 * A name that fits over a square. "Goblin Warrior 2" is three squares wide and
 * four of them sit side by side, so the plate shows the part that tells them
 * apart and the tooltip keeps the full name.
 */
function shortName(full) {
  const words = String(full).trim().split(/\s+/);
  if (words.length === 1) return words[0];
  // "Dire Wolf 3" fits whole; "Dire 3" said nothing (B8).
  if (String(full).trim().length <= 12) return String(full).trim();
  if (/^(Brother|Sister|Father|Mother|Sir|Dame|Lady|Lord)$/.test(words[0])) return words[1];
  const last = words[words.length - 1];
  // A trailing number is the only thing separating one goblin from the next.
  const label = /^\d+$/.test(last) ? `${words[0]} ${last}` : last;
  return label.length > 12 ? `${label.slice(0, 11)}…` : label;
}

/**
 * One health bar, used on the board, in initiative and in the party panel, so
 * "how hurt is that" reads the same everywhere. The colour is the health, not
 * the side -- the token's shape already says which side it is (spec §10.3).
 */
function hpBar(hp, maxHp, temporaryHp = 0) {
  const pct = maxHp > 0 ? Math.max(0, Math.min(100, (100 * hp) / maxHp)) : 0;
  const bar = document.createElement('span');
  bar.className = `hp-bar ${healthClass(hp, maxHp)}`;
  const fill = document.createElement('i');
  fill.style.width = `${pct}%`;
  bar.append(fill);
  if (temporaryHp > 0) {
    const temp = document.createElement('i');
    temp.className = 'temp';
    temp.style.width = `${Math.min(100 - pct, (100 * temporaryHp) / maxHp)}%`;
    bar.append(temp);
  }
  return bar;
}

const healthClass = (hp, maxHp) => {
  if (hp <= 0) return 'out';
  const f = maxHp > 0 ? hp / maxHp : 0;
  return f > 0.5 ? 'well' : f > 0.25 ? 'hurt' : 'bloodied';
};

/**
 * D38: a frame's *width* is the creature's footprint and its *bottom* is where
 * the creature stands. Anything drawn above that square height hangs over the
 * row behind, which is what gives a flat grid its sense of depth -- a head and
 * a raised weapon break the line instead of being boxed inside it.
 *
 * A square sheet (frameHeight === frameWidth) is unchanged, so the placeholder
 * art and anything drawn before this still lines up exactly as it did.
 */
const spriteAspect = s => (s.frameHeight || s.frameWidth) / s.frameWidth;

function makeSprite(who) {
  const s = who.sprite;
  if (!s) return null;

  const cols = Math.max(...Object.values(s.states).map(x => x.frames));
  const rows = Object.keys(s.states).length;
  const aspect = spriteAspect(s);
  const span = `calc(var(--cell) * ${who.footprint})`;

  const el = document.createElement('div');
  el.style.backgroundImage = `url("art/${s.file}")`;
  el.style.backgroundSize = `calc(${span} * ${cols}) calc(${span} * ${rows} * ${aspect})`;

  // Nearest-neighbour is right when a source pixel covers one or more screen
  // pixels; going the other way it throws pixels away and a one-pixel line can
  // vanish outright, so a downscaled sheet is resampled instead (D23, D38).
  const drawnWidth = nativeTile() * (state.zoom || 1) * who.footprint;
  if (drawnWidth < s.frameWidth) el.classList.add('smooth');

  setSpriteState(el, who, who.hp <= 0 ? 'die' : 'idle');
  return el;
}

/** Point a sprite at one row of its sheet, falling back to idle (D23). */
function setSpriteState(el, who, wanted) {
  const s = who.sprite;
  if (!el || !s) return;
  const st = s.states[wanted] ?? s.states.idle;
  const aspect = spriteAspect(s);
  const span = `calc(var(--cell) * ${who.footprint})`;
  const smooth = el.classList.contains('smooth') ? ' smooth' : '';
  el.className = `sprite frames-${st.frames}${smooth}`
    + (isMirrored(who) ? ' flip' : '');
  el.style.backgroundPositionY = `calc(${span} * ${aspect} * ${-st.row})`;
  el.style.setProperty('--travel', `calc(${span} * ${-st.frames})`);
}

/**
 * Which way a sheet is drawn before any mirroring. Declared on the art, never
 * assumed: flipping is how a token is turned round, so getting the starting
 * direction wrong inverts the sprite everywhere at once (D43).
 */
const drawnFacing = who => who.sprite?.facing ?? 'right';

/** Whether this token has to be mirrored to point the way it should. */
function isMirrored(who) {
  const drawn = drawnFacing(who);
  return (state.facing.get(who.id) ?? drawn) !== drawn;
}

/**
 * Mean x of one side's living tokens, or null when it has none on the board.
 *
 * Only ever called for a creature being seen for the first time, so this runs
 * at most twice on the opening render of an encounter and not at all after
 * that. It is not part of the per-frame path.
 */
function sideCentreX(v, side) {
  let sum = 0;
  let n = 0;
  for (const c of v.combatants ?? []) {
    if (c.side === side && c.position && c.hp > 0) {
      sum += c.position.x;
      n++;
    }
  }
  return n ? sum / n : null;
}

/**
 * Infer facing from the last horizontal move, so art can be drawn one way.
 *
 * A creature seen for the first time has no previous position to infer from,
 * and would otherwise open the fight pointing whichever way its art happens to
 * be drawn — leaving both sides facing the same way rather than each other. So
 * on first sight, turn a token toward the middle of the opposing side. Taking
 * the centre rather than assuming "enemies face left" means it still reads
 * correctly when the party starts on the right, or when a map drops the two
 * sides in some arrangement other than facing ranks.
 *
 * This is an opening default only: the moment the creature moves or attacks,
 * movement and `faceToward` take over (D43).
 */
function updateFacing(v) {
  const centre = new Map();
  for (const c of v.combatants ?? []) {
    if (!c.position) continue;
    const prev = state.lastPos.get(c.id);
    if (!prev) {
      const foe = c.side === 'party' ? 'enemy' : 'party';
      if (!centre.has(foe)) centre.set(foe, sideCentreX(v, foe));
      const x = centre.get(foe);
      // Directly above or below gives no direction to turn toward, so leave
      // the token on its drawn facing rather than picking one arbitrarily.
      if (x !== null && x !== c.position.x) {
        state.facing.set(c.id, x < c.position.x ? 'left' : 'right');
      }
    } else if (c.position.x !== prev.x) {
      state.facing.set(c.id, c.position.x < prev.x ? 'left' : 'right');
    }
    state.lastPos.set(c.id, { ...c.position });
  }
}

/**
 * Forget per-token display state before a different encounter is installed.
 *
 * Both maps are keyed by combatant id, and ids repeat between encounters — the
 * party keeps theirs all run. Without this the opening facing never fires on
 * the second fight, because every token still looks like one already seen, and
 * a flip the player made by hand would follow them into it.
 */
function forgetTokenState() {
  window.Bubble?.clear();
  window.Board3DView?.reset();
  state.facing.clear();
  state.lastPos.clear();
  putAway();
  dropChoice();
  state.card = null;
}

/**
 * Turn a creature toward what it just attacked (D43).
 *
 * Art is drawn one way and mirrored, so a creature standing still and swinging
 * to its left was drawn facing away from the fight. Facing the target costs
 * nothing and removes most of the cases where the token looked wrong, which is
 * better than giving the player a flip and letting them fix it by hand.
 */
function faceToward(actorId, targetId) {
  const v = state.view;
  if (!v || !actorId || !targetId) return;
  const a = v.combatants?.find(c => c.id === actorId);
  const t = onBoard(v, targetId);
  if (!a?.position || !t?.position || a.position.x === t.position.x) return;
  setFacing(actorId, t.position.x < a.position.x ? 'left' : 'right');
}

/**
 * Set a facing and show it without rebuilding the board. The sprite already
 * reads `.flip` from a CSS variable, so this is one class toggle per token --
 * a full re-render for a mirrored sprite would be absurd.
 */
function setFacing(id, dir) {
  if (state.facing.get(id) === dir) return;
  state.facing.set(id, dir);
  const sprite = state.tokenEls?.get(id)?.querySelector('.sprite');
  const who = state.view?.combatants?.find(c => c.id === id);
  if (sprite && who) sprite.classList.toggle('flip', isMirrored(who));
}

/** Turn a token the other way. Holds until the creature next moves or attacks. */
function flipToken(id) {
  const who = state.view?.combatants?.find(c => c.id === id);
  if (!who) return;
  // Read through to the drawn direction: with nothing recorded yet, the token
  // is pointing whichever way its art was drawn, not necessarily right.
  const now = state.facing.get(id) ?? drawnFacing(who);
  setFacing(id, now === 'left' ? 'right' : 'left');
}

/**
 * Open whatever this token has to show: a character sheet for a party member,
 * a stat block for a monster.
 *
 * Both carry across the things only the fight knows and fetch the rest, so
 * what is on screen is computed from the same data the engine is rolling
 * against and cannot disagree with it.
 */
function openSheetFor(c) {
  if (!c || !window.CharacterSheet) return;
  const live = {
    hp: Math.max(0, c.hp),
    ac: c.ac,
    conditions: c.conditions ?? [],
    slots: c.slots ?? null,
    legendaryResistances: c.legendaryResistances ?? null,
  };
  if (c.characterKey) return window.CharacterSheet.open(c.characterKey, live);
  if (c.monsterKey) return window.CharacterSheet.openMonster(c.monsterKey, live);
}

;
// --- app/board-cover.js
/**
 * Cover shields (D89): a small shield on the side of a token's square facing
 * each threat, XCOM-style. `view.coverShields`/`move-preview`'s own field
 * (D89, sim/api.ts) already answer the one question that matters -- what
 * cover each visible enemy would grant, from the engine's own `coverFor` --
 * so everything in this file is pure presentation: which of 8 sides a threat
 * is on, and how to draw what is already known.
 *
 * Kept in its own file, an IIFE like music.js/seal.js, so `directionFromOffset`
 * -- the one pure helper worth a unit test -- can be loaded and called against
 * a stub `window` exactly the way `sim/test/music.test.ts` already loads
 * `music.js` (`new Function('window', src)(win)`), with no DOM and no board
 * state required.
 */
(() => {
  /** Compass order for `Math.round(atan2(dy, dx) / (PI/4))`, sector 0 upward. */
  const ORDER = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];

  /**
   * Which of 8 compass directions an offset points in, in the board's own
   * screen-space convention (x grows right, y grows *down* -- D4's own axes).
   * A threat due east of the token is 'e'; one below it on the board is 's'.
   *
   * `dx === dy === 0` (a threat that somehow shares the token's own square,
   * which cannot happen for two placed creatures) reads as 's' rather than
   * throwing on `atan2(0, 0)` -- a harmless, deterministic fallback rather
   * than a crash a bad call site would otherwise hit.
   */
  function directionFromOffset(dx, dy) {
    if (dx === 0 && dy === 0) return 's';
    const sector = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    return ORDER[((sector % 8) + 8) % 8];
  }

  /** Cover's own ordering, worst (least protective) first -- shared with the rank a direction bucket reduces by. */
  const COVER_RANK = { none: 0, half: 1, 'three-quarters': 2, total: 3 };

  /**
   * One shield per direction that actually has one, reduced from every
   * `{ enemyId, enemyName, cover }` entry (D89's own view shape) to at most 8
   * slots -- the token's own square only has 8 sides. Two threats sharing a
   * side keep the *worse* (more exposed) of the two covers: showing a shield
   * that one attacker's angle would not actually earn is the wrong kind of
   * reassuring. A 'none' bucket draws nothing at all (this build's choice
   * between "no shield" and "an open shield in `--harm`" for an exposed
   * side -- no shield reads cleaner on a small square and was chosen for
   * that, see D89).
   */
  function reduceShields(shields, atPos) {
    const best = new Map();
    for (const s of shields ?? []) {
      if (!s.enemyPos) continue;
      const dir = directionFromOffset(s.enemyPos.x - atPos.x, s.enemyPos.y - atPos.y);
      const prev = best.get(dir);
      if (!prev || COVER_RANK[s.cover] < COVER_RANK[prev.cover]) best.set(dir, s);
    }
    return best;
  }

  /**
   * Build the small overlay of shields for one square. `shields` is
   * `view.coverShields` (or a move preview's own copy of the same shape),
   * each entry widened with the enemy's board position (`enemyPos`) by the
   * caller, since the view only carries ids -- this stays a pure
   * id-to-position join away from any DOM.
   */
  function paintCoverShields(shields, atPos) {
    const layer = document.createElement('div');
    layer.className = 'en-cover-layer';
    const byDir = reduceShields(shields, atPos);
    for (const [dir, s] of byDir) {
      if (s.cover === 'none') continue;               // exposed: no shield drawn (D89)
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      el.setAttribute('viewBox', '0 0 16 18');
      el.setAttribute('class', `en-shield en-shield-${dir} en-shield-${s.cover === 'half' ? 'half' : 'full'}`);
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<path class="en-shield-shape" d="M8 1 L15 4 V9 C15 13 12 16 8 17 C4 16 1 13 1 9 V4 Z"/>';
      el.dataset.enemyName = s.enemyName;
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = `${s.enemyName}: ${s.cover === 'half' ? 'Half' : s.cover === 'three-quarters' ? 'Three-quarters' : 'Total'} cover`;
      el.appendChild(title);
      layer.appendChild(el);
    }
    return layer;
  }

  window.BoardCover = { directionFromOffset, reduceShields, paintCoverShields, DIRECTIONS: ORDER };
})();

;
// --- app/board-camera.js
// ------------------------------------------------ area of effect previews
/*
 * The squares a spell would cover, shown while it is still being aimed.
 *
 * The geometry is the server's: cones and lines are thrown from the caster, the
 * rest are centred on the cursor, and every shape is filtered by line of sight
 * so a blast does not curl around a wall. Rather than reimplement any of that
 * here and risk showing an area the engine would not agree with (D1), the view
 * asks the /api/aim route, which resolves nothing and changes nothing. Answers
 * are cached for as long as one spell is being aimed, so sweeping the cursor back
 * over ground it has already covered costs nothing.
 */
/** Fetch/cache/draw the area at one cell, for a hover preview or a locked aim alike. */
async function previewAoeAt(x, y) {
  const v = state.view;
  const aim = state.aiming;
  if (!v || !aim || state.busy) return null;

  const cell = y * v.map.width + x;
  state.aimAt = cell;

  if (state.aimCache.has(cell)) { const cached = state.aimCache.get(cell); drawAoe(cached); return cached; }

  const seq = ++state.aimSeq, asked = state.alters;
  try {
    const area = await api('/api/aim', { spell: aim.name, at: { x, y }, alter: state.alters, ...(state.with ? { with: state.with } : {}), ...(state.word ? { word: state.word } : {}), ...wallDrawn() });
    // A slower answer for a square the cursor has already left is stale, and so is one about the spell before it was altered.
    if (seq === state.aimSeq || asked === state.alters) state.aimCache.set(cell, area);
    if (seq !== state.aimSeq || state.aiming !== aim || state.aimAt !== cell) return area;
    drawAoe(area);
    return area;
  } catch {
    clearAoe();
    return null;
  }
}

/**
 * The hover-only preview (stage 3): once an aim is locked the drawn area is
 * the lock's, not whatever the pointer happens to be over, so this is a no-op
 * while `state.aimLock` is set.
 */
async function previewAoe(x, y) {
  if (state.aimLock) return;
  await previewAoeAt(x, y);
}

/** The outline of a set of cells: every edge that has no neighbour in the set. */
function outlineOf(cells, width) {
  const set = new Set(cells);
  const segments = [];
  for (const i of cells) {
    const box = cellBox(i);
    if (!box) continue;
    const { x, y, w, h } = box;
    const onLeftEdge = i % width === 0;
    const onRightEdge = (i + 1) % width === 0;
    if (!set.has(i - width)) segments.push(`M${x},${y} L${x + w},${y}`);
    if (!set.has(i + width)) segments.push(`M${x},${y + h} L${x + w},${y + h}`);
    if (onLeftEdge || !set.has(i - 1)) segments.push(`M${x},${y} L${x},${y + h}`);
    if (onRightEdge || !set.has(i + 1)) segments.push(`M${x + w},${y} L${x + w},${y + h}`);
  }
  return segments.join(' ');
}

/**
 * A cell's box in grid pixels, grown to cover the gap on its right and below.
 * Shading the bare cell would leave those gaps unpainted and an area would read
 * as a tray of tiles rather than one patch of ground. The gap is measured
 * rather than assumed, because it closes to nothing under a painted backdrop.
 */
function cellBox(i) {
  const el = state.cellEls[i];
  if (!el) return null;
  const gap = state.cellGap ?? 1;
  return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth + gap, h: el.offsetHeight + gap };
}

/**
 * Lay a painted battle map under the grid (D35).
 *
 * The image keeps its own resolution; the map's `cellSize` says how many of its
 * pixels make one square, so it is scaled by `cell / cellSize` and shifted so
 * that square (0,0) lands on the grid's own origin. Under a backdrop the cell
 * gap closes -- a painted map has its own grid lines, and a gap every square
 * would drift the alignment by a pixel each time.
 */
function applyBackdrop(v) {
  const grid = $('grid');
  const b = v.map?.backdrop;
  const root = document.documentElement;

  // Both toggles only mean anything over a painted map: without one the cell
  // gaps already draw the grid, and there is no artwork to get out of the way of.
  const btn = $('bareBtn');
  if (btn) {
    btn.hidden = !b?.file;
    btn.setAttribute('aria-pressed', String(!state.bareMap));
  }
  const gridBtn = $('gridBtn');
  if (gridBtn) {
    gridBtn.hidden = !b?.file;
    gridBtn.setAttribute('aria-pressed', String(Boolean(state.showGrid)));
  }

  if (!b?.file) {
    grid.style.backgroundImage = '';
    grid.classList.remove('has-backdrop', 'bare', 'show-grid');
    root.style.setProperty('--cell-gap', '1px');
    state.cellGap = 1;
    return;
  }

  const cell = nativeTile() * (state.zoom || 1);
  const scale = cell / b.cellSize;
  grid.classList.add('has-backdrop');
  grid.classList.toggle('bare', Boolean(state.bareMap));
  grid.classList.toggle('show-grid', Boolean(state.showGrid));
  root.style.setProperty('--cell-gap', '0px');
  state.cellGap = 0;

  grid.style.backgroundImage = `url("maps/${encodeURI(b.file)}")`;
  grid.style.backgroundRepeat = 'no-repeat';
  grid.style.backgroundPosition = `${-b.offsetX * scale}px ${-b.offsetY * scale}px`;
  grid.style.backgroundSize = b.imageWidth
    ? `${b.imageWidth * scale}px ${b.imageHeight * scale}px`
    : `auto`;
}

function drawAoe(area) {
  state.aimThings = area.things ?? [];   // before the ground is painted
  const layer = state.aoeLayer;
  const v = state.view;
  // The slim hidden board (3D) has no 2D layer: only the 3D copy is set.
  if ((!layer && !state.boardSlim) || !v) return;
  if (!area.cells?.length) return clearAoe();

  if (layer) drawAoe2D(layer, area, v);
  // The 3D board draws the same cells as a ground decal.
  state.aoe3D = area;
  window.Board3DView?.overlays();
  // D78: `inRange` is absent for an aura/cone/line (nothing to check) and
  // otherwise a boolean; only an explicit `false` reads as out of range.
  layer?.classList.toggle('out-of-range', area.inRange === false);

  state.aimCaught = (area.caught ?? []).map(t => t.id);
  state.aimMarks = new Map((area.caught ?? []).filter(t => t.spared || t.harder).map(t => [t.id, t]));
  paintOdds(v);
}

/** The 2D board's drawing of an area: shaded squares, one outline, a ring on whoever is caught. */
function drawAoe2D(layer, area, v) {
  const fills = area.cells.map(i => {
    const b = cellBox(i);
    return b ? `<rect class="aoe-fill" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/>` : '';
  }).join('');

  // Ring whoever would be caught, so the cost of the shot is legible before it
  // is taken rather than only in the log afterwards.
  const caught = (area.caught ?? []).map(t => {
    const who = v.combatants.find(c => c.id === t.id);
    if (!who?.position) return '';
    const b = cellBox(who.position.y * v.map.width + who.position.x);
    if (!b) return '';
    const span = b.w * (who.footprint ?? 1) + ((who.footprint ?? 1) - 1);
    return `<rect class="aoe-caught" x="${b.x + 1}" y="${b.y + 1}" width="${span - 2}" height="${span - 2}" rx="3"/>`;
  }).join('');

  layer.innerHTML = fills + (area.hot?.length ? `<path class="aoe-edge" stroke-dasharray="4 4" d="${outlineOf(area.hot, v.map.width)}"/>` : '')
    + `<path class="aoe-edge" d="${outlineOf(area.cells, v.map.width)}"/>`
    + caught;
  layer.hidden = false;
}

/**
 * The aura an Emanation would throw around its caster, shown while the cursor
 * rests on the spell. There is no target to pick, so without this the only way
 * to learn its reach is to cast it.
 */
async function previewAura(spell) {
  const v = state.view;
  if (!v || state.busy || state.aiming !== spell) return;
  const caster = (v.combatants ?? []).find(c => c.id === v.activeId);
  if (!caster?.position) return;

  const key = `aura:${spell.name}`;
  const cached = state.aimCache.get(key);
  if (cached) return drawAoe(cached);

  const seq = ++state.aimSeq;
  try {
    const area = await api('/api/aim', { spell: spell.name, at: caster.position, alter: state.alters });
    state.aimCache.set(key, area);
    if (seq !== state.aimSeq || state.aiming !== spell) return;
    drawAoe(area);
  } catch { clearAoe(); }
}

function clearAoe() {
  state.aimAt = null;
  state.aimThings = [];
  if (state.aoe3D) { state.aoe3D = null; window.Board3DView?.overlays(); }
  const layer = state.aoeLayer;
  if (!layer) return;
  layer.hidden = true;
  layer.innerHTML = '';
  layer.classList.remove('out-of-range');
}

// ------------------------------------------------- movement routes (D17)
/*
 * The server sends the whole Dijkstra field once per turn, so hovering a square
 * reconstructs its route locally -- no request per mouse move. The line follows
 * the path the mover will actually take, which is why it bends around walls,
 * and the number on it is that path's cost rather than the distance as the crow
 * flies.
 */

/** Walk the predecessor chain back to the mover. Null if the cell is cut off. */
function chainTo(v, target) {
  const m = v.movement;
  const w = v.map.width;
  let cur = target;
  const out = [];
  for (let guard = 0; guard <= m.from.length; guard++) {
    if (cur === m.origin) return out.reverse();
    if (cur < 0) return null;
    out.push({ x: cur % w, y: Math.floor(cur / w) });
    // A jump (D101): name the two squares of its run-up, and nothing over the gap.
    const off = m.leap?.[cur] ?? -1, back = m.from[cur];
    if (off !== -1 && off !== back) {
      const p = { x: off % w, y: Math.floor(off / w) }, q = { x: back % w, y: Math.floor(back / w) };
      out.push(p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    }
    cur = back;
  }
  return null;
}

/** The cells on the straight grid line from a to b, a excluded, b included. */
function gridLine(a, b) {
  const out = [];
  let x = a.x;
  let y = a.y;
  const dx = Math.abs(b.x - x);
  const dy = Math.abs(b.y - y);
  const sx = x < b.x ? 1 : -1;
  const sy = y < b.y ? 1 : -1;
  let err = dx - dy;
  for (let guard = 0; (x !== b.x || y !== b.y) && guard < 512; guard++) {
    // Taking both branches in one step gives a diagonal, which costs the same
    // as an orthogonal step (D4), so a line is never longer than the path it
    // replaces.
    const e2 = 2 * err;
    let nx = x;
    let ny = y;
    if (e2 > -dy) { err -= dy; nx += sx; }
    if (e2 < dx) { err += dx; ny += sy; }
    x = nx;
    y = ny;
    out.push({ x, y });
  }
  return out;
}

/**
 * Whether every cell on a line is one legal step from the last.
 *
 * Costs along any route telescope to the difference between its ends, so a line
 * whose every step is a legal one necessarily costs exactly what the stretch it
 * replaces cost. That is the whole argument that straightening is free -- and it
 * rests on there being only two step weights, which `footprint.test.ts` pins.
 */
function lineIsLegal(v, from, line) {
  const cost = v.movement.cost;
  const w = v.map.width;
  let prev = from.y * w + from.x;
  for (const pt of line) {
    if (pt.x < 0 || pt.y < 0 || pt.x >= w || pt.y >= v.map.height) return false;
    const n = pt.y * w + pt.x;
    const step = cost[n] - cost[prev];
    if (step !== 5 && step !== 10) return false;
    prev = n;
  }
  return true;
}

/**
 * Pull the route taut.
 *
 * Dijkstra records one predecessor per cell, and with every direction costing
 * the same (D4) most squares have several equally cheap routes -- the stored one
 * is whichever the bucket queue reached first, which wanders visibly. So from
 * each waypoint, reach for the furthest later waypoint a straight line can still
 * legally reach, and keep the line. What is left turns only where the terrain
 * makes it turn, at no extra cost.
 */
function straighten(v, path) {
  const out = [path[0]];
  let i = 0;
  while (i < path.length - 1) {
    let taken = null;
    for (let j = path.length - 1; j > i + 1; j--) {
      const line = gridLine(path[i], path[j]);
      if (lineIsLegal(v, path[i], line)) { taken = { j, line }; break; }
    }
    if (taken) {
      out.push(...taken.line);
      i = taken.j;
    } else {
      out.push(path[i + 1]);
      i++;
    }
  }
  return out;
}

/** The route to a hovered square, as the steps after the mover's own cell. */
function routeTo(v, x, y) {
  const m = v.movement;
  if (!m) return null;
  const target = y * v.map.width + x;
  if (target === m.origin) return [];
  if (m.cost[target] == null) return null;

  const chain = chainTo(v, target);
  if (!chain?.length) return chain;

  const origin = { x: m.origin % v.map.width, y: Math.floor(m.origin / v.map.width) };
  return straighten(v, [origin, ...chain]).slice(1);
}


/** Centre of the cell, or of the whole body for a creature bigger than one cell. */
function cellCentre(pt, footprint = 1) {
  const v = state.view;
  const el = state.cellEls[pt.y * v.map.width + pt.x];
  if (!el) return null;
  // A 1px gap sits between cells, so a footprint of n spans n cells plus n-1 gaps.
  const span = el.offsetWidth * footprint + (footprint - 1);
  return { x: el.offsetLeft + span / 2, y: el.offsetTop + span / 2 };
}

function polyLength(pts) {
  const segs = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    segs.push(len);
    total += len;
  }
  return { segs, total };
}

/** Halfway along the line, which reads better than the middle waypoint. */
function midpointOf(pts) {
  const { segs, total } = polyLength(pts);
  let want = total / 2;
  for (let i = 0; i < segs.length; i++) {
    if (want <= segs[i] || i === segs.length - 1) {
      const t = segs[i] ? Math.min(1, want / segs[i]) : 0;
      return {
        x: pts[i].x + (pts[i + 1].x - pts[i].x) * t,
        y: pts[i].y + (pts[i + 1].y - pts[i].y) * t,
      };
    }
    want -= segs[i];
  }
  return pts[pts.length - 1];
}

/**
 * The hover-only preview: once a move is locked the drawn route is the
 * lock's, not whatever the pointer happens to be over, so this is a no-op
 * while `state.moveLock` is set -- the same guard `previewAoe` uses for a
 * locked spell aim (stage 4 generalises the pattern, not just the code).
 */
function showRoute(x, y) {
  if (state.moveLock) return;
  paintMoveRoute(x, y);
}

/**
 * The actual drawing, shared by the hover preview and by a locked move (which
 * paints at once, lock or not, and keeps drawing until commit or cancel --
 * round 4, item 3).
 *
 * `route`, when given, is `/api/move-preview`'s own path (item 4): the client
 * straightens Dijkstra's raw predecessor chain for the hover preview (D28),
 * which is a fine approximation before the lock's request has answered, but
 * once the engine has actually said which path it will walk, drawing that
 * instead is what keeps the arrow, the ⚠ warning and the real walk agreeing
 * rather than each computing its own geometry (D71).
 */
function paintMoveRoute(x, y, route) {
  const v = state.view;
  const layer = state.pathLayer;
  if (!v || (!layer && !state.boardSlim) || state.busy || !movementShown(v)) return;

  const actor = (v.combatants ?? []).find(c => c.id === v.activeId);
  if (!actor?.position) return clearRoute();

  const pathPts = route?.length ? route : routeTo(v, x, y);
  if (!pathPts?.length) return clearRoute();

  const fp = actor.footprint ?? 1;
  // Pixels only for the 2D layer; the slim hidden board (3D) draws from the squares.
  const pts = layer ? [actor.position, ...pathPts].map(pt => cellCentre(pt, fp)) : null;
  if (pts && (pts.length < 2 || pts.some(pt => !pt))) return clearRoute();

  // The lock's own cost (once the engine has answered) over the locally
  // reachable-cells estimate, for the same reason: it is the number the ⚠
  // warning and the quick bar already trust.
  const locked = state.moveLock?.to.x === x && state.moveLock?.to.y === y;
  const cost = (locked && state.moveLock?.cost != null)
    ? state.moveLock.cost
    : (state.reachCost.get(y * v.map.width + x) ?? 0);
  paintRoute(pts, `${cost} ft`, { cells: [actor.position, ...pathPts], footprint: fp, lock: locked });
}

/**
 * Draw a route and its cost. Shared by the hover preview and by the walk
 * itself, which keeps the arrow up until the token arrives (D52) -- it used to
 * vanish the instant the square was clicked, leaving the move unexplained.
 *
 * `route` (`{ cells, footprint, lock }`, the grid squares walked) is what the
 * 3D board draws its ribbon from, since `pts` are the hidden grid's pixels.
 */
function paintRoute(pts, label, route) {
  const layer = state.pathLayer;
  // The slim hidden board (3D) has no 2D layer: only the 3D copy is set.
  if (!layer && state.boardSlim && route?.cells?.length > 1) {
    state.route3D = { ...route, label };
    window.Board3DView?.overlays();
    return;
  }
  if (!layer || !pts || pts.length < 2 || pts.some(pt => !pt)) return;
  if (route) {
    state.route3D = { ...route, label };
    window.Board3DView?.overlays();
  }

  const d = pts.map((pt, i) => `${i ? 'L' : 'M'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
  const mid = midpointOf(pts);
  const halfWidth = 9 + label.length * 3.2;

  layer.innerHTML = `
    <defs>
      <marker id="route-arrow" viewBox="0 0 10 10" refX="7.5" refY="5"
              markerWidth="4" markerHeight="4" orient="auto-start-reverse">
        <path d="M0,0 L10,5 L0,10 Z"/>
      </marker>
    </defs>
    <path class="route-edge" d="${d}"/>
    <path class="route" d="${d}" marker-end="url(#route-arrow)"/>
    <g class="route-label" transform="translate(${mid.x.toFixed(1)},${mid.y.toFixed(1)})">
      <rect x="${-halfWidth}" y="-9" width="${halfWidth * 2}" height="18" rx="9"/>
      <text x="0" y="4" text-anchor="middle">${esc(label)}</text>
    </g>`;
  layer.hidden = false;
}

function clearRoute() {
  if (state.route3D) { state.route3D = null; window.Board3DView?.overlays(); }
  const layer = state.pathLayer;
  if (!layer) return;
  layer.hidden = true;
  layer.innerHTML = '';
}

// ------------------------------------------------------------------ zoom (D23)
// Pixel art must scale by whole numbers, so zoom is 1x, 2x or 3x -- never a
// fractional fit. On first load pick the largest step that fits the board.
/*
 * Every level is an exact ratio of the art's own resolution -- a quarter, a
 * half, one to one, or a whole multiple -- so a source pixel always maps onto a
 * whole number of screen pixels and `image-rendering: pixelated` never has to
 * guess. That is what lets the two things move independently: the manifest's
 * `tile` is how detailed the art is, and the ratio is how big the board looks.
 * Draw at 128 px and the sprites carry four times the detail while a quarter
 * ratio still puts the same number of squares on screen.
 */
const ZOOM_RATIOS = [0.25, 0.5, 1, 2, 3, 4];
// Low enough that a large map can actually be fitted: at 10 px a board over
// about 50 squares tall could not reach the window, and Fit silently gave up.
const MIN_CELL = 6;
const MAX_CELL = 256;

/** The art's own tile size, straight from the manifest. */
const nativeTile = () => state.view?.tile ?? 32;

/**
 * Ratios that land on a whole pixel and stay big enough to click. These are the
 * buttons, and the values continuous zoom snaps to (D37) -- at a whole-number
 * ratio one source pixel covers a whole number of screen pixels, which is the
 * only way pixel art stays crisp (D23).
 */
function usableRatios() {
  const tile = nativeTile();
  const out = ZOOM_RATIOS.filter(r => {
    const cell = tile * r;
    return Number.isInteger(cell) && cell >= MIN_CELL && cell <= MAX_CELL;
  });
  return out.length ? out : [1];
}

/** Keep the board between a clickable square and an absurd one. */
function clampRatio(r) {
  const tile = nativeTile();
  return Math.min(MAX_CELL / tile, Math.max(MIN_CELL / tile, r));
}

/**
 * Snap to a crisp ratio when the wheel lands near one. Without this, continuous
 * zoom would almost never sit on a whole-number scale and the art would shimmer
 * permanently; with it, the crisp values are sticky and everything between them
 * is still reachable.
 */
const SNAP = 0.06;
function snapRatio(r) {
  let best = null;
  for (const c of usableRatios()) {
    if (Math.abs(r - c) / c <= SNAP && (best === null || Math.abs(r - c) < Math.abs(r - best))) best = c;
  }
  return best ?? r;
}

function applyZoom(ratio) {
  const tile = nativeTile();
  state.zoom = clampRatio(ratio);
  const root = document.documentElement;
  root.style.setProperty('--tile', `${tile}px`);
  root.style.setProperty('--zoom', String(state.zoom));
  const cell = tile * state.zoom;
  // Below about two dozen pixels a letter in a token is unreadable anyway, and
  // below about forty a name is wider than its square and collides with the
  // next one -- so the name goes first and the health bar is the last to go.
  root.classList.toggle('tiny-cells', cell < 24);
  root.classList.toggle('small-cells', cell < 44);
  paintZoomControl();
  if (state.view?.map) renderGrid(state.view);
  retrackIdle();                  // the drawn size changed, so the gain must too
}

function setZoom(ratio) {
  state.fitMode = false;
  applyZoom(ratio);
  try { localStorage.setItem('sim-zoom', String(state.zoom)); } catch {}
}

/** Follow the pane: re-fit whenever it changes size. */
function setFit() {
  state.fitMode = true;
  applyZoom(bestFitRatio());
  try { localStorage.setItem('sim-zoom', 'fit'); } catch {}
  // The 3D board has its own camera: Fit (the button, or 0) frames that too.
  // Asked for by the player, so later turns leave the whole board in view
  // until they zoom again (`focusTurn3D`).
  if (board3dActive()) { b3.userFit = true; b3.pan = null; fit3D(false); requestDraw3D(); }
}

/**
 * How tall the board may be. The workspace layout (stage 2) gives the field
 * area a definite size in CSS grid -- header, initiative strip and dock all
 * have their own rows, and the field fills what is left -- so the wrap's own
 * height is the answer directly, rather than the window minus a stack of
 * measurements above and below it.
 */
function boardHeight() {
  const wrap = document.querySelector('.grid-wrap');
  return wrap ? wrap.clientHeight : 400;
}

/** Whether the whole map is on screen at the ratio currently in hand. */
function mapFitsNow(v) {
  const wrap = document.querySelector('.grid-wrap');
  if (!wrap || !v?.map) return true;
  const cell = nativeTile() * state.zoom + 1;         // one pixel of gap
  return v.map.width * cell <= wrap.clientWidth
    && v.map.height * cell <= boardHeight();
}

/**
 * The largest ratio that puts the whole map on screen -- both ways on
 * desktop, height only on phone (round 3, lead).
 *
 * Fitting a wide map into a narrow phone screen by width shrank everything to
 * make the map fit sideways, which is the one direction a phone can still pan
 * (one-finger drag, `.ws-field-wrap`'s own `touch-action: pan-x pan-y`). So on
 * phone this fits the height alone and lets the map overflow horizontally --
 * bigger squares, scrolled into rather than shrunk to fit a screen shape the
 * map was never drawn for.
 */
function bestFitRatio() {
  const v = state.view;
  const wrap = document.querySelector('.grid-wrap');
  if (!v?.map || !wrap) return 1;

  const tile = nativeTile();
  const availW = wrap.clientWidth - 4;
  const availH = boardHeight();

  // One pixel of gap sits between cells.
  const exact = phoneMQ.matches
    ? (availH / v.map.height - 1) / tile
    : Math.min(
      (availW / v.map.width - 1) / tile,
      (availH / v.map.height - 1) / tile,
    );

  // Fit prefers a crisp ratio even at the cost of some size: it is the view you
  // land on, and pixel art only looks right at a whole-number scale (D23). The
  // wheel reaches everything in between. A map too big for even the smallest
  // preset falls back to the exact fit, which beats overflowing the pane.
  const crisp = usableRatios().filter(r => r <= exact);
  return crisp.length ? Math.max(...crisp) : clampRatio(exact);
}

/**
 * Zoom about a point, so the square under the cursor stays under the cursor.
 * Without this the board slides away from whatever you were looking at, which
 * is the whole reason wheel zoom feels wrong when it is done naively.
 */
function zoomAbout(ratio, clientX, clientY) {
  const wrap = document.querySelector('.grid-wrap');
  const before = state.zoom || 1;
  const next = clampRatio(snapRatio(ratio));
  if (!wrap || Math.abs(next - before) < 1e-6) return;

  const box = wrap.getBoundingClientRect();
  const atX = clientX - box.left;
  const atY = clientY - box.top;
  // Where the cursor is over the board's own content, before the change.
  const contentX = wrap.scrollLeft + atX;
  const contentY = wrap.scrollTop + atY;

  // The square under the pointer, and where inside it the pointer sits. After
  // the zoom the same point of the same square is put back under the pointer
  // by measuring it on screen, which holds for a tilted board too, where the
  // arithmetic below (screen offset = content offset) does not.
  const anchor = cellUnder(clientX, clientY);
  let fx = 0.5;
  let fy = 0.5;
  if (anchor !== null) {
    const r = state.cellEls[anchor].getBoundingClientRect();
    if (r.width && r.height) { fx = (clientX - r.left) / r.width; fy = (clientY - r.top) / r.height; }
  }

  state.fitMode = false;
  applyZoom(next);
  const k = state.zoom / before;
  wrap.scrollLeft = contentX * k - atX;
  wrap.scrollTop = contentY * k - atY;
  if (anchor !== null && state.cellEls[anchor]) {
    // Under perspective a scroll does not move the board one-for-one on
    // screen, so correct, measure again, and stop once it is within a pixel.
    for (let pass = 0; pass < 3; pass++) {
      const r = state.cellEls[anchor].getBoundingClientRect();
      const dx = r.left + fx * r.width - clientX;
      const dy = r.top + fy * r.height - clientY;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) break;
      wrap.scrollLeft += dx;
      wrap.scrollTop += dy;
    }
  }
  try { localStorage.setItem('sim-zoom', String(state.zoom)); } catch {}
}

/** The index of the board square at a screen point, or null. */
function cellUnder(clientX, clientY) {
  const cell = document.elementFromPoint(clientX, clientY)?.closest?.('#grid .cell');
  if (!cell) return null;
  const i = state.cellEls.indexOf(cell);
  return i >= 0 ? i : null;
}

function step(by) {
  if (board3dActive()) return zoomStep3D(by);
  const ratios = usableRatios();
  const at = ratios.indexOf(state.zoom);
  const next = ratios[Math.min(ratios.length - 1, Math.max(0, (at < 0 ? ratios.indexOf(1) : at) + by))];
  if (next) setZoom(next);
}

/**
 * The cam group's Fit button (the workspace layout, stage 2; round 3 dropped
 * the ratio readout and the +/- buttons beside it, so this now repaints only
 * Fit's own pressed state).
 */
function paintZoomControl() {
  const fit = $('fitBtn');
  if (fit) fit.setAttribute('aria-pressed', String(Boolean(state.fitMode)));
}

function buildZoomControl() {
  let saved = null;
  try { saved = localStorage.getItem('sim-zoom'); } catch {}
  if (saved === 'fit' || saved === null) setFit();
  else {
    const r = Number(saved);
    if (usableRatios().includes(r)) setZoom(r); else setFit();
  }
}

// -------------------------------------------------------------------- wiring

// Keep the board fitted while the window or the panels move around it.
let refitTimer = null;
const refit = () => {
  if (!state.fitMode) return;
  clearTimeout(refitTimer);
  refitTimer = setTimeout(() => { if (state.fitMode) applyZoom(bestFitRatio()); }, 120);
};
window.addEventListener('resize', refit);

/** Recentre the board on whoever is acting (a tap on their health in the bar). */
async function recenter() {
  const v = state.view;
  const actor = (v?.combatants ?? []).find(c => c.id === v.activeId);
  if (!actor?.position) return;
  if (board3dActive()) return recenter3D(actor);
  await frameAndSettle([cellCentre(actor.position, actor.footprint ?? 1)]);
}

// Round 3: the zoom in/out buttons and the ratio readout are gone -- the
// wheel, pinch and the +/- keys reach every ratio (`step` is still wired to
// those below), Fit has its button, and the bar's health recentres.
$('fitBtn').onclick = setFit;

$('bareBtn').onclick = () => {
  // The painted map on its own, for a clean look at the ground.
  state.bareMap = !state.bareMap;
  if (state.view?.map) renderGrid(state.view);
};

$('gridBtn').onclick = () => {
  // The squares the rules use, drawn over whatever the map was painted with.
  state.showGrid = !state.showGrid;
  try { localStorage.setItem('sim-show-grid', state.showGrid ? '1' : '0'); } catch {}
  if (state.view?.map) renderGrid(state.view);
};
try { state.showGrid = localStorage.getItem('sim-show-grid') === '1'; } catch {}

/* ------------------------------------------------ board navigation (D37)
 * The VTT convention, because everyone who would use this already has it in
 * their hands: the wheel zooms about the cursor, and dragging with either the
 * left or the middle button pans.
 *
 * The left button also selects and confirms moves, so a press only becomes a
 * pan once it has travelled past a few pixels; short of that it is still a
 * click. A drag that did move swallows the click it would otherwise fire,
 * which is what stops a pan from walking your character across the map.
 */
const DRAG_SLOP = 4;

function wireBoardNavigation() {
  const wrap = document.querySelector('.grid-wrap');
  if (!wrap) return;

  wrap.addEventListener('wheel', ev => {
    // A trackpad sends many small deltas and a wheel sends few large ones, so
    // the step is taken from the delta rather than counting notches.
    ev.preventDefault();
    const factor = Math.exp(-ev.deltaY * 0.0022);
    zoomAbout((state.zoom || 1) * factor, ev.clientX, ev.clientY);
  }, { passive: false });

  let pan = null;
  let swallowClick = false;

  wrap.addEventListener('mousedown', ev => {
    if (ev.button !== 0 && ev.button !== 1) return;
    if (ev.button === 1) ev.preventDefault();   // no middle-click autoscroll
    pan = {
      x: ev.clientX, y: ev.clientY,
      left: wrap.scrollLeft, top: wrap.scrollTop,
      moved: false,
    };
  });

  window.addEventListener('mousemove', ev => {
    if (!pan) return;
    const dx = ev.clientX - pan.x;
    const dy = ev.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
    if (!pan.moved) { pan.moved = true; document.body.classList.add('panning'); hideTip(); }
    wrap.scrollLeft = pan.left - dx;
    wrap.scrollTop = pan.top - dy;
  });

  window.addEventListener('mouseup', () => {
    if (!pan) return;
    if (pan.moved) swallowClick = true;
    pan = null;
    document.body.classList.remove('panning');
  });

  // Capture, so the click dies before any cell or token handler sees it.
  wrap.addEventListener('click', ev => {
    if (!swallowClick) return;
    swallowClick = false;
    ev.stopPropagation();
    ev.preventDefault();
  }, true);

  // Pinch-to-zoom (stage 5): the one gesture the mouse-compatibility events
  // above can never see, because only a second simultaneous touch reports it,
  // and the browser only ever synthesises mouse events for the first. Pointer
  // events are used for this and nothing else here; a single touch still
  // drives the same mousedown/mousemove/mouseup pan above, and `touch-action:
  // pan-x pan-y` on this element (style.css) is what stops the browser's own
  // pinch from also firing.
  //
  // One-finger dragging is done here too, not by the browser: the board's
  // `touch-action` is `none` (style.css). Left to the browser, a first finger
  // that moved slightly before the second landed started a native scroll, and
  // the browser then cancelled both pointers, so the pinch never began.
  const touchPoints = new Map();
  let pinch = null;
  let touchPan = null;
  let pinchQueued = null;
  let pinchFrame = 0;

  // At most one zoom per frame: a zoom rebuilds the board, and a finger
  // reports far more often than the screen can show.
  const queuePinch = (ratio, x, y) => {
    pinchQueued = { ratio, x, y };
    if (pinchFrame) return;
    pinchFrame = requestAnimationFrame(() => {
      pinchFrame = 0;
      const q = pinchQueued;
      pinchQueued = null;
      if (q) zoomAbout(q.ratio, q.x, q.y);
    });
  };

  // A touch's events go to the element it first landed on. A zoom rebuilds
  // every square, so once a pinch zooms, the square under a finger is gone,
  // and that finger's later moves and its lift never reach this handler: the
  // pinch stopped after one step and the fingers were never counted off, so
  // the next touch was a third finger and neither pan nor pinch ran again.
  // Claiming the pointers for the board fixes that. A plain tap is never
  // claimed, because a claimed pointer's click would land on the board rather
  // than on the square or token that was tapped.
  const claim = id => { try { wrap.setPointerCapture(id); } catch { /* already lifted */ } };

  wrap.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'touch') return;
    // The first finger of a new gesture: anything still counted is left over
    // from a touch whose lift was lost, so start clean.
    if (ev.isPrimary) { touchPoints.clear(); pinch = null; touchPan = null; }
    touchPoints.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (touchPoints.size === 1) {
      touchPan = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, left: wrap.scrollLeft, top: wrap.scrollTop, moved: false };
    } else if (touchPoints.size === 2) {
      // A second finger has landed: the drag is over, the pinch begins.
      pan = null;
      touchPan = null;
      document.body.classList.remove('panning');
      for (const id of touchPoints.keys()) claim(id);
      const [a, b] = touchPoints.values();
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: state.zoom || 1 };
    }
  });

  wrap.addEventListener('pointermove', ev => {
    if (ev.pointerType !== 'touch' || !touchPoints.has(ev.pointerId)) return;
    touchPoints.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (touchPoints.size === 1 && touchPan) {
      const dx = ev.clientX - touchPan.x;
      const dy = ev.clientY - touchPan.y;
      if (!touchPan.moved && Math.hypot(dx, dy) < DRAG_SLOP * 2) return;
      if (!touchPan.moved) { touchPan.moved = true; hideTip(); claim(ev.pointerId); }
      wrap.scrollLeft = touchPan.left - dx;
      wrap.scrollTop = touchPan.top - dy;
      return;
    }
    if (touchPoints.size !== 2 || !pinch) return;
    ev.preventDefault();
    const [a, b] = touchPoints.values();
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (dist > 0 && pinch.dist > 0) {
      queuePinch(pinch.zoom * (dist / pinch.dist), (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
  }, { passive: false });

  const endTouchPoint = ev => {
    if (ev.pointerType !== 'touch') return;
    touchPoints.delete(ev.pointerId);
    if (touchPan?.moved) {
      // A drag is not a tap. Some browsers still send the tap's click after a
      // drag and some do not, so the swallow expires rather than waiting to
      // eat the next genuine tap.
      swallowClick = true;
      setTimeout(() => { swallowClick = false; }, 350);
    }
    if (touchPoints.size < 2) pinch = null;
    // Lifting one finger of a pinch leaves the other on the glass: it does
    // not start a drag, or the board would jump to follow it.
    if (touchPoints.size === 0 || ev.type === 'pointercancel') touchPan = null;
    else if (touchPoints.size === 1 && !touchPan) touchPan = null;
  };
  // The window hears a lift even when it happened off the board. Hearing one
  // twice is harmless: the second finds nothing left to remove.
  for (const target of [wrap, window]) {
    target.addEventListener('pointerup', endTouchPoint);
    target.addEventListener('pointercancel', endTouchPoint);
  }
  // Only now take touch over from the browser (style.css): every handler
  // above is in place.
  wrap.classList.add('ws-gestures');
}

;
// --- app/board-veil.js
/**
 * The loading screen over a painted battle map (board3d/wilds.js).
 *
 * Two things take time before such a map can be shown: its files, and the
 * graphics chip preparing every material the first time it is drawn, which on
 * a phone can be the longer of the two. So while the veil is up the map is
 * shown to the chip a few materials a frame (`step`), which keeps the page
 * alive and lets the bar tell the truth, and the fight waits (`lifted`).
 * It never waits longer than PATIENCE for files: a hero whose model is still
 * on its way is drawn as a picture until it comes.
 *
 * With a story to tell (`tell`, D111) it stays up, map ready behind it, until
 * the player says to begin.
 */
const boardVeil = (() => {
  const PATIENCE = 12000, PER_FRAME = 2;
  let up = null;
  const box = () => $('boardVeil');

  /** Cover the board while `board` gets ready. `whole` is told when all of it is there to be seen: shadows are drawn once, and must not be drawn of half a map. */
  function raise(board, name, whole = () => {}) {
    if (up) up.done();
    const v = up = { board, whole, at: performance.now(), props: !board.waiting, waiting: [], total: 1, settled: 0, shown: -1 };
    v.lifted = new Promise(r => { v.done = r; });
    collect(v);
    box().querySelector('b').textContent = name;
    box().classList.remove('gone', 'told', 'waits');
    box().querySelector('p').hidden = box().querySelector('button').hidden = true;
    box().classList.toggle('still', reducedMotion());
    box().hidden = false;
    paint(0.05);
  }
  /** Everything not yet shown to the graphics chip, by material. Layer 31 is seen by no camera. */
  function collect(v) {
    const by = new Map();
    v.board.group.traverse(o => {
      if (!o.material || o.userData.seen) return;
      o.userData.seen = true;
      const key = o.material.uuid;
      if (!by.has(key)) by.set(key, []);
      by.get(key).push([o, o.layers.mask]);
      o.layers.set(31);
    });
    v.waiting.push(...by.values());
    v.total = Math.max(v.total, v.waiting.length);
  }
  /** Show the chip the next `n` materials, and say so when those were the last. */
  function uncover(v, n) {
    const next = v.waiting.splice(0, n);
    for (const list of next) for (const [o, mask] of list) o.layers.mask = mask;
    if (next.length && !v.waiting.length) v.whole();
  }
  function paint(k) {
    const pct = Math.round(k * 100);
    if (!up || pct <= up.shown) return;
    up.shown = pct;
    box().querySelector('i').style.width = `${pct}%`;
    box().querySelector('[role=progressbar]').setAttribute('aria-valuenow', pct);
  }

  /** Before each frame: show the chip the next few materials; lift once nothing is left to wait for. */
  function step(tokens) {
    const v = up;
    if (!v) return;
    uncover(v, PER_FRAME);
    const heroes = [...tokens.values()].filter(e => e.figure), ready = heroes.filter(e => e.figure.ready).length;
    const late = performance.now() - v.at > PATIENCE;
    paint(0.05 + 0.6 * (1 - v.waiting.length / v.total) + 0.1 * (v.props ? 1 : 0) + 0.25 * (heroes.length ? ready / heroes.length : 1));
    if (v.waiting.length || !(late || (v.props && ready === heroes.length))) { v.settled = 0; return; }
    // Two more frames, so that what came last has been drawn too.
    if (++v.settled <= 2) return;
    if (!v.story) { lift(); return; }
    if (!box().classList.contains('waits')) { box().classList.add('waits'); const go = box().querySelector('button'); go.hidden = false; go.onclick = lift; go.focus({ preventScroll: true }); }
  }
  /** Words to read while it loads. Resolves once the player has begun, or at once when there is nothing up to put them on. */
  function tell(text) {
    if (!up || !text) return Promise.resolve();
    up.story = text;
    const p = box().querySelector('p'); p.textContent = text; p.hidden = false;
    box().classList.add('told');
    return up.lifted;
  }
  function lift() {
    const v = up;
    if (!v) return;
    up = null;
    uncover(v, Infinity);
    box().classList.add('gone');
    setTimeout(() => { if (!up) box().hidden = true; }, 400);
    v.done();
  }
  /** The map's own pieces have arrived. */
  function props() { if (up) { up.props = true; collect(up); } }

  return { raise, step, props, lift, tell, isUp: () => Boolean(up), lifted: () => (up ? up.lifted : Promise.resolve()) };
})();

;
// --- app/board-3d.js
/*
 * The 3D board in the combat view (docs/BOARD-3D-CONTRACT.md, stages 1-4).
 *
 * A renderer swap behind a toggle, not a second board: `renderGrid` still
 * runs on every render, but while 3D is showing it builds a slim hidden grid
 * -- the token elements only (`renderTokensOnly`), no squares, terrain or 2D
 * overlay layers -- and every lock, handler and piece of state the 2D board
 * keeps is the same. Switching board rebuilds whatever the new one needs
 * (`setBoardMode` re-renders). What this file adds on top:
 *
 *  - a WebGL canvas over the field, its terrain built once per map by
 *    `Board3D.buildMap3D` and disposed on change, never by `render()`;
 *  - tokens as billboards (`board3d/tokens.js`), diffed by id each render;
 *  - the 2D token elements themselves moved into a projected overlay, so the
 *    plate, health bar, condition strip, badges, OA warning and cover
 *    shields are the same DOM, only anchored over the 3D figure instead of
 *    inside a grid cell (the contract's section 4 left column);
 *  - input: a tap is raycast to a token (its 2D element is clicked, so aim,
 *    target and inspect go through their existing handlers) or to a ground
 *    square, which calls what the 2D cell's click would have
 *    (`cellIntent3D`: `handleAimClick` or `handleMoveClick`); hover does the
 *    same for mouseenter (`previewAoe`/`showRoute`), badges and tips.
 *
 * Stages 5-8 on top (the contract's section 6):
 *
 *  - ground decals (`board3d/marks.js`, one merged cell-set patch per use)
 *    for the movement range, a locked square, the AoE aim and its blast,
 *    lingering zones and marker zones, and the route as a ribbon with an
 *    arrowhead -- all repainted from the same `state` the 2D layers are
 *    drawn from (`paintOverlays3D`), so the two boards cannot disagree;
 *  - cover shields (D89), the route's cost and marker-zone names as small
 *    projected DOM labels;
 *  - combat motion (`Board3DView.strike/hurt/shoot/pop`): a lunge or a
 *    brace on the billboard, arrows and bolts in world space
 *    (`board3d/fx.js`), a flinch with a red flash, a floating damage
 *    number, and a death that waits for its killing blow. Every promise
 *    settles on a timer (HANDOFF hazard 3), so `act()`'s awaits are unchanged;
 *  - framing (`frameCells3D`, `focusTurn3D`): the camera follows an action
 *    only when it is not already in frame, and each party turn opens on the
 *    actor at a zoom where a figure is readable (Fit still shows it all). Both
 *    move the camera and never turn or tilt it: the angle is the player's,
 *    until they ask for the opening one back (`resetView3D`);
 *  - what stands between the camera and the action opens (`openTheWay3D`,
 *    `board3d/see-through.js`).
 *
 * Stages 9-10 and the phone budget:
 *
 *  - the arcane seal (D51) as an animated ground decal under the caster
 *    (`board3d/seal3d.js`, baked from seal.js's own layers, on the 2D
 *    board's `state.sealStart` clock -- `paintSeals3D`);
 *  - the scripted intro's camera holds (D85): `introShot3D` glides onto a
 *    side and frames it, `introEnd3D` hands back to the turn;
 *  - render on demand (`frame3D`/`animating3D`/`wake3D`): full rate only
 *    while something moves, the tier's ambient rate for idle motion, nothing
 *    in a hidden tab; and "3D quality" Auto/High/Low (`board3d/quality.js`,
 *    `applyQuality3D`), Auto stepping down on slow frames.
 */
const b3 = {
  /**
   * '2d' or '3d'. 3D wherever WebGL exists; the flat board is the fallback for
   * devices that cannot draw it, and is no longer a choice (D105), so a '2d'
   * somebody chose long ago is not looked at.
   */
  mode: (() => {
    const webgl = typeof WebGLRenderingContext !== 'undefined';
    const pick = stored => (window.Board3D?.cameraMath ? Board3D.cameraMath.boardModeFor(stored, webgl) : stored === '3d' ? '3d' : '2d');
    return pick(null);
  })(),
  /** WebGL could not start: the toggle stays 2D, silently. */
  failed: false,
  stage: null,
  cam: null,
  board: null,
  tokens: null,
  mapKey: null,
  /** Overlay anchors, keyed like `state.tokenEls` (combatant or object id). */
  anchors: new Map(),
  /** Sprite sheets survive map changes; only geometry is per map. */
  textures: new Map(),
  raf: 0,
  last: 0,
  sig: '',
  hoverId: null,
  hoverCell: null,
  lastTap: null,
  pan: null,
  /** Who the walls open for, eased (`openTheWay3D`), whose tokens are locked as targets, and who has just struck whom. */
  watch: window.Board3D?.seeThrough?.createWatch() ?? null,
  locked: new Set(),
  acting: { ids: [], until: 0 },
  /** The zoom following the action gave up (`from`) and what it left (`to`), or null. */
  pulledBack: null,
  /** One-shot projectiles and bursts (`board3d/fx.js`), per map like the marks. */
  fx: null,
  /** Page colours for the decals, read once. */
  pal: null,
  zoneNames: new Set(),
  /** `${round}:${activeId}` of the last turn the camera opened on; `needFocus` frames the next render. */
  turnKey: '',
  needFocus: false,
  /** Fit was pressed: leave the whole board in view until the player zooms. */
  userFit: false,
  /** Floating damage numbers, each pinned to a world point. */
  pops: new Set(),
  /** Projected DOM labels (route cost, marker zones, cover shields), each `{ el, at, kind }`. */
  labels: [],
  labelKey: '',
  /** `?perf=1`: frame and draw-call readout. */
  perf: null,
  /**
   * "3D quality" (☰ menu): the viewer's choice (auto/high/low, remembered as
   * `sim-board-quality`), Auto's current step, the frame intervals Auto
   * judges by, and the resolved settings (`Board3D.quality.settingsFor`).
   */
  quality: {
    choice: (() => {
      try { const q = localStorage.getItem('sim-board-quality'); return q === 'high' || q === 'low' ? q : 'auto'; } catch { return 'auto'; }
    })(),
    autoTier: null,
    samples: [],
    settings: null,
  },
  /** `{ mobile, dpr }`, read once when WebGL starts. */
  device: null,
  /** Whether the current map was built with `buildMap3D`'s `lite` option. */
  boardLite: false,
  /** `${size}|${normals}` of the painted set the current map was built with (`texturesFor3D`). */
  boardTex: '',
  /** Render on demand: the idle timer between ambient frames, and when input last touched the camera. */
  idleTimer: 0,
  inputUntil: 0,
  turning: false,
  lastBusyAt: 0,
  lastDraw: 0,
  woken: false,
  /** The canvas's CSS size, kept by `resize3D` so a projection never forces a layout. */
  cw: 0,
  ch: 0,
  /** Ground seals (D51), `board3d/seal3d.js`, per map like the marks. */
  seals: null,
};

/** Degrees off square-on that a landscape view opens at, for depth; a portrait phone opens square-on, so the board runs up the screen. */
const B3_AZIMUTH = -25;

const B3_PORTRAIT = () => {
  const f = $('field');
  return Boolean(f) && f.clientHeight > f.clientWidth * 1.15;
};

function board3dActive() {
  return b3.mode === '3d' && !b3.failed && Boolean(b3.stage);
}

/**
 * Whether this render's hidden grid may be slim (`renderGrid`): 3D is
 * chosen and WebGL is up (starting it now if need be, as `syncBoard3D`
 * would at the end of the same render). A failed start builds the full grid.
 */
function board3dSlim(v) {
  return b3.mode === '3d' && Boolean(v?.map) && ensureStage3D();
}

/** What a tap or hover on ground square (x, y) means, by the 2D cell's rules (`viewMath.cellIntent`). */
function cellIntent3D(x, y) {
  const v = state.view;
  if (!v?.map) return null;
  return Board3D.viewMath.cellIntent(v, x, y, { landing: state.reactionAsk?.cells, aiming: state.aiming, reach: state.reachCost, showMovement: movementShown(v) });
}

/** Start WebGL once. Any failure leaves the 2D board in charge, with no error shown. */
function ensureStage3D() {
  if (b3.stage) return true;
  if (b3.failed) return false;
  const B = window.Board3D;
  const canvas = $('b3Canvas');
  if (!window.THREE || !B?.createStage || !B.buildMap3D || !B.createTokenLayer || !B.createCellMarks || !B.createFx || !B.createSeals || !B.quality || !b3.watch || !canvas) {
    b3.failed = true;
    paintQualityBtn();
    return false;
  }
  try {
    const mobile = Math.min(window.innerWidth, window.innerHeight) < 600;
    b3.mobile = mobile;
    b3.device = { mobile, dpr: window.devicePixelRatio || 1 };
    b3.stage = B.createStage(canvas, { mobile });
    resolveQuality3D();
    b3.stage.setQuality(b3.quality.settings);
    // D37: left or middle drag pans (the VTT convention the 2D board keeps),
    // right drag turns and tilts; a press is a click until it travels
    // DRAG_SLOP. The opening angle is `fit3D`'s.
    b3.cam = B.createCameraRig(canvas, {
      near: b3.stage.NEAR, far: b3.stage.FAR,
      leftDrag: 'pan', tapSlop: { mouse: DRAG_SLOP, touch: DRAG_SLOP * 2 }, zoomToCursor: true,
      onTap: onBoardTap3D,
    });
  } catch (err) {
    b3.failed = true;
    b3.stage = null;
    b3.cam = null;
    paintQualityBtn();
    return false;
  }
  // A press on the board skips a camera glide in progress: the player's
  // hand wins over "follow the action".
  canvas.addEventListener('pointerdown', ev => { b3.pan = null; watchHold3D(ev); wake3D(); });
  canvas.addEventListener('pointermove', ev => { if (b3.press && Math.hypot(ev.clientX - b3.press.x, ev.clientY - b3.press.y) > DRAG_SLOP * 2) b3.press = null; });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { b3.press = null; });
  canvas.addEventListener('pointermove', onBoardHover3D);
  // Render on demand: a drag, a pinch or the wheel moves the camera outside
  // the loop (camera.js's own listeners run first), so each wakes it to full rate.
  canvas.addEventListener('pointermove', ev => { if (ev.buttons || b3.cam.busy()) wake3D(250); });
  canvas.addEventListener('wheel', () => wake3D(250), { passive: true });
  // A hidden tab draws nothing (rAF stops there anyway); coming back draws at once.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { b3.lastBusyAt = 0; wake3D(); } });
  if (/[?&]perf=1\b/.test(location.search)) {
    b3.perf = { frames: [], cpu: [], grid: [], sync: [], over: [], draws: [], el: null, shown: 0, lastBusy: 0 };
  }
  canvas.addEventListener('pointerleave', () => {
    hoverToken3D(null);
    b3.hoverCell = null;
    hideTip();
  });
  new ResizeObserver(() => resize3D()).observe($('field'));
  return true;
}

/**
 * The map the kit wants: `{ key, name, grid: rows, theme3d }`, rebuilt from
 * the view's flat cells, with the map's optional 3D theme and dressing
 * (`board3d/cells.js`) when it names one.
 */
function mapFor3D(v) {
  const rows = [];
  for (let y = 0; y < v.map.height; y++) rows.push(v.map.cells.slice(y * v.map.width, (y + 1) * v.map.width).join(''));
  const map = { key: v.map.key, name: v.map.name, grid: rows };
  if (v.map.levels) map.levels = v.map.levels;
  if (v.map.theme3d) map.theme3d = v.map.theme3d;
  if (v.map.ladders?.length) map.ladders = v.map.ladders;
  return map;
}

/**
 * The painted set for the current tier: 1024 px with relief on High, 512 px
 * with relief on medium (a phone's tile is under 100 device pixels, and the
 * 512 set still gives it 256), 512 px without relief on Low.
 */
function texturesFor3D() {
  const tier = b3.quality.settings?.tier;
  return { size: tier === 'high' ? 1024 : 512, normals: tier !== 'low' };
}

function ensureBoard3D(v) {
  if (b3.board && b3.mapKey === v.map.key && b3.tokens) return;
  const B = window.Board3D;
  const s = b3.stage;
  if (b3.tokens) { b3.tokens.dispose(); b3.tokens = null; }
  if (!b3.board || b3.mapKey !== v.map.key) {
    if (b3.marks) b3.marks.dispose();
    if (b3.fx) b3.fx.dispose();
    if (b3.seals) b3.seals.dispose();
    if (b3.board) b3.board.dispose();
    const lite = Boolean(b3.quality.settings?.lite);
    // `spot`: the strongest window's real spotlight, on High only (`applyQuality3D` toggles it).
    // The painted textures (board3d/painted.js) load after the board is up
    // and swap in as they arrive; Low takes the 512 px set and no relief.
    const textures = texturesFor3D();
    b3.board = B.buildMap3D(mapFor3D(v), {
      anisotropy: Math.min(8, s.maxAnisotropy), lite, spot: b3.quality.settings?.tier === 'high',
      textures, onChange: what => { b3.sig = ''; if (what === 'props') { boardVeil.props(); s.renderer.shadowMap.needsUpdate = true; } requestDraw3D(); },
    });
    b3.boardLite = lite;
    b3.boardTex = `${textures.size}|${textures.normals}`;
    b3.mapKey = v.map.key;
    s.scene.add(b3.board.group);
    if (b3.board.look) boardVeil.raise(b3.board, v.map.name, () => { s.renderer.shadowMap.needsUpdate = true; }); else boardVeil.lift();
    b3.marks = B.createCellMarks(b3.board);
    s.scene.add(b3.marks.root);
    b3.things?.dispose();
    if (b3.things) s.scene.remove(b3.things.root);
    b3.things = B.createThings(b3.board);
    s.scene.add(b3.things.root);
    b3.walls?.dispose();
    if (b3.walls) s.scene.remove(b3.walls.root);
    b3.walls = B.createWalls(b3.board);
    s.scene.add(b3.walls.root);
    b3.zoneNames = new Set();
    b3.fx = B.createFx();
    s.scene.add(b3.fx.root);
    b3.seals = B.createSeals(b3.board, {
      positionOf: id => b3.tokens?.entries.get(id)?.pos ?? null,
      pixelRatio: () => s.renderer.getPixelRatio(),
      anisotropy: Math.min(8, s.maxAnisotropy),
    });
    s.scene.add(b3.seals.root);
    // A board seen for the first time (a new map, or 3D switched on mid-fight)
    // opens on whoever is acting, at a readable zoom.
    b3.needFocus = true;
    s.setBounds(b3.board.width, b3.board.height);
    s.setPreset(b3.board.theme, 'day');
    b3.board.setMode('day');
    b3.cam.setBounds(b3.board.width, b3.board.height, b3.board.bounds.yMin, b3.board.bounds.yMax);
    for (const w of b3.board.warnings) console.warn('board3d:', w);
  }
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  b3.tokens = B.createTokenLayer({
    board: b3.board, textures: b3.textures, dungeon: b3.board.theme === 'dungeon', still: reducedMotion(),
    mipmaps: Boolean(s.renderer.capabilities.isWebGL2),
    ringColours: accent ? { active: new THREE.Color(accent).getHex() } : undefined,
    onTexture: () => { b3.sig = ''; requestDraw3D(); },
  });
  s.scene.add(b3.tokens.root);
  s.renderer.shadowMap.needsUpdate = true;
  resize3D(true);
}

function resize3D(forceFit) {
  if (!b3.stage) return;
  const canvas = $('b3Canvas');
  const w = canvas.clientWidth, h = canvas.clientHeight;
  b3.cw = w;
  b3.ch = h;
  if (!w || !h) return;
  b3.stage.resize(w, h);
  b3.cam.resize(w, h);
  if (forceFit || !b3.cam.rig.panned) fit3D(forceFit === true);
  b3.sig = '';
  requestDraw3D();
}

/**
 * Frame the board. A portrait phone fits the width and lets a long board run
 * off the top and bottom (panned with one finger), turned so its long side
 * runs up the screen -- the same trade the 2D board makes the other way.
 * `reorient` (a new map or encounter only) also turns it to its opening
 * angle, the one "Reset the view" comes back to; a resize or the Fit button keeps
 * whatever angle the player chose. A tilt they chose outlasts even a new
 * encounter: it is about how they like to look, not about this map.
 */
function fit3D(reorient) {
  if (!b3.cam || !b3.board) return;
  const portrait = B3_PORTRAIT();
  const rig = b3.cam.rig;
  const T = Board3D.cameraMath.TILT;
  const opts = { fillWidth: portrait, insetBottom: bottomBand3D() };
  const margin = portrait ? 1.02 : 1.04;
  if (reorient === true) {
    const own = Math.abs(rig.pitchTarget - rig.home.pitch) > 0.01;
    const pitch = THREE.MathUtils.degToRad(T.opens);
    if (!own) rig.pitch = rig.pitchTarget = pitch;
    rig.azimuth = rig.azimuthTarget = THREE.MathUtils.degToRad(B3_AZIMUTH);
    // Of the turns that frame the board about equally well, the one with the
    // party nearest the camera -- the bottom of the screen, where the dock is.
    b3.cam.fit(margin, { ...opts, autoOrient: true, lead: partyLead3D() });
    b3.cam.setHome(rig.azimuthTarget, pitch);
  }
  b3.cam.fit(margin, opts);
  b3.sig = '';
}

/** From the middle of the enemy to the middle of the party, on the ground (grid x/y is world x/z), or null. */
function partyLead3D() {
  const mean = party => {
    const cs = (state.view?.combatants ?? []).filter(c => c.position && c.hp > 0 && (c.side === 'party') === party);
    return cs.length ? { x: cs.reduce((s, c) => s + c.position.x, 0) / cs.length, y: cs.reduce((s, c) => s + c.position.y, 0) / cs.length } : null;
  };
  const party = mean(true), foes = mean(false);
  return party && foes ? { x: party.x - foes.x, z: party.y - foes.y } : null;
}

/** Show or hide the 3D layer; the 2D grid underneath keeps rendering either way (slim under 3D). */
function showBoard3D(on) {
  if (!on) boardVeil.lift();
  const field = $('field');
  field.classList.toggle('b3-on', on);
  $('b3Canvas').hidden = !on;
  $('b3Overlay').hidden = !on;
  $('b3Cam').hidden = !on;
  if (b3.perf?.el) b3.perf.el.hidden = !on;
  if (!on) {
    for (const a of b3.anchors.values()) a.remove();
    b3.anchors.clear();
    for (const l of b3.labels) l.el.remove();
    b3.labels = [];
    b3.labelKey = '';
    for (const p of b3.pops) p.el.remove();
    b3.pops.clear();
    b3.pan = null;
    hoverToken3D(null);
    if (b3.raf) { cancelAnimationFrame(b3.raf); b3.raf = 0; }
    if (b3.idleTimer) { clearTimeout(b3.idleTimer); b3.idleTimer = 0; }
  }
}

/**
 * The 3D half of `renderGrid`, run at its end on every render. Cheap by
 * design: the terrain is only built when the map changes, the tokens are
 * patched rather than rebuilt, and the DOM work is parenting the token
 * elements the slim `renderGrid` just made.
 */
function syncBoard3D(v, gridT0) {
  const want = b3.mode === '3d' && Boolean(v?.map) && ensureStage3D();
  showBoard3D(want);
  if (!want) return;
  const t0 = performance.now();
  // `?perf=1`: the hidden 2D grid's share of this render, up to here.
  if (b3.perf && gridT0) pushPerf3D('grid', t0 - gridT0);
  ensureBoard3D(v);
  if (!b3.cw || !b3.ch) resize3D();
  // Grid draws the squares on the 3D ground too; Terrain is about the 2D
  // painted backdrop, which the 3D board does not use.
  b3.board.setGridVisible(Boolean(state.showGrid));
  $('gridBtn').hidden = false;
  $('gridBtn').setAttribute('aria-pressed', String(Boolean(state.showGrid)));
  $('bareBtn').hidden = true;

  // Who is targetable or locked is already decided by `makeToken` -- read
  // off its classes rather than re-derived, so the two boards cannot disagree.
  const targetable = new Set();
  const locked = new Set();
  for (const [id, el] of state.tokenEls) {
    if (el.classList.contains('targetable')) targetable.add(id);
    if (el.classList.contains('sp-locked-token') || el.classList.contains('tn-locked-token')) locked.add(id);
  }
  b3.locked = locked;
  b3.tokens.sync(Board3D.viewMath.describeTokens(v, { inspectId: state.inspectId, facing: state.facing, targetable, locked }));
  adoptTokenEls3D();

  paintOverlays3D();
  paintSeals3D(v);

  // Speech needs a layer that survives the render (D55); the 2D one is
  // hidden with the grid.
  state.speechLayer = $('b3Speech');
  // Each party turn (and a board just shown) opens on the actor.
  const key = `${v.round}:${v.activeId}`;
  if ((b3.needFocus || (key !== b3.turnKey && v.isPlayerTurn && !v.over)) && focusTurn3D(v, b3.needFocus)) {
    b3.needFocus = false;
    b3.turnKey = key;
  }
  b3.sig = '';
  draw3D(performance.now(), true);
  if (b3.perf) pushPerf3D('sync', performance.now() - t0);
  wake3D();
}

// --------------------------------------------------------------- overlays
/** A page colour (hex or rgb[a], alpha dropped) as 0xRRGGBB. */
function cssHex3D(name, fallback) {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  const rgb = raw.match(/^rgba?\(([^)]+)\)$/);
  const c = new THREE.Color();
  c.setStyle(rgb ? `rgb(${rgb[1].split(',').slice(0, 3).map(s => s.trim()).join(',')})` : raw);
  return c.getHex();
}

/** The decal colours, from the same custom properties the 2D overlays use. */
function palette3D() {
  if (b3.pal) return b3.pal;
  b3.pal = {
    accent: cssHex3D('--accent', '#8abeff'),
    party: cssHex3D('--party', '#7ccfe0'),
    enemy: cssHex3D('--enemy', '#f2a071'),
    aoe: cssHex3D('--aoe-edge', '#ffb27a'),
    zoneParty: cssHex3D('--zone-party-edge', '#ffd666'),
    zoneEnemy: cssHex3D('--zone-enemy-edge', '#ff786a'),
    muted: cssHex3D('--shell-muted', '#b8bdbf'),
    warn: cssHex3D('--warn', '#ffc857'),
    omen: '#ff2f2f',
    wave: '#e0503a',
    work: '#54d66a',
  };
  return b3.pal;
}

/**
 * Every ground decal, from the state the 2D layers draw from: the movement
 * range, a locked square, lingering and marker zones, the AoE being aimed
 * (`state.aoe3D`, set by `drawAoe`), the blast (`state.flash`) and the route
 * (`state.route3D`, set by `paintRoute`). Cheap to call often -- each layer
 * rebuilds only when its cells or style change -- so the 2D drawing
 * functions call it straight after they draw (`Board3DView.overlays`).
 */
function paintOverlays3D() {
  const v = state.view;
  if (!board3dActive() || !b3.marks || !v?.map || b3.mapKey !== v.map.key) return;
  const W = v.map.width;
  const P = palette3D();
  const mk = b3.marks;

  const land = state.reactionAsk?.cells;
  mk.set('reach', land ? land : movementShown(v) ? [...state.reachCost.keys()] : [], { color: P.party, fill: 0.11, edge: 0.75, order: 1 });
  const lock = state.moveLock?.to ?? state.aimLock?.at ?? null;
  mk.set('lock', land ? [state.reactionAt] : lock ? [lock.y * W + lock.x] : [], { color: P.party, fill: 0.34, edge: 1, order: 5, pulse: 0.3, ghost: false });

  // Lingering zones as the 2D board draws them (D41): a hint of fill, a
  // strong edge, dashed for an aura that travels with its caster. Marker
  // zones (D83/D87) quieter still: neutral, dashed, almost no fill.
  const names = new Set();
  (v.zones ?? []).forEach((z, n) => {
    const name = `zone:${z.id ?? n}`;
    names.add(name);
    mk.set(name, z.cells, { color: z.burning ? P.aoe : z.rubble ? P.muted : z.side === 'party' ? P.zoneParty : P.zoneEnemy, fill: z.aura ? 0.05 : z.foul ? 0.26 : 0.13, edge: 0.95, dashed: z.aura, order: 2 });
    if (z.hot?.length) { names.add(`hot:${z.id}`); mk.set(`hot:${z.id}`, z.hot, { color: P.omen, fill: 0.1, edge: 0.5, dashed: true, order: 2 }); }
  });
  // The ground an aura covers: a thin ring and no more, as it is there the whole fight.
  for (const c of v.combatants ?? []) if (c.aura) {
    names.add(`halo:${c.id}`);
    mk.set(`halo:${c.id}`, c.aura.cells, { color: c.side === 'party' ? P.zoneParty : P.zoneEnemy, fill: 0.03, edge: 0.7, width: 0.06, dashed: true, ghost: false, order: 1 });
  }
  b3.board.setFires?.((v.zones ?? []).filter(z => z.burning).flatMap(z => z.cells));
  b3.things.set((v.zones ?? []).filter(z => z.thing?.at).map(z => ({ id: z.id, ...z.thing })));
  const looks = new Map(), stand = (look, at) => looks.set(look, [...(looks.get(look) ?? []), at]);
  for (const o of v.objects ?? []) if (o.wall && !o.broken) stand(o.wall, o.position);
  for (const z of v.zones ?? []) if (z.wall) for (const i of z.cells) stand(z.wall, { x: i % W, y: Math.floor(i / W) });
  if (b3.walls.set([...looks].map(([look, cells]) => ({ look, cells })))) b3.stage.renderer.shadowMap.needsUpdate = true;
  b3.board.setDown?.((v.objects ?? []).filter(o => o.holds && o.broken).map(o => o.holds));
  b3.board.setRubble?.((v.zones ?? []).filter(z => z.rubble).flatMap(z => z.cells));
  // What a thing would catch, only while it is selected, the target, or in the area being aimed (D120).
  const over = [state.inspectId, state.attackLock?.targetId, state.aimLock?.targetId, ...(state.aimTargets ?? []), ...(state.aiming ? state.aimThings ?? [] : [])];
  const looked = (v.objects ?? []).filter(o => over.includes(o.id) && (o.blast || o.holds) && !o.broken);
  mk.set('blast', [...new Set(looked.flatMap(o => (o.blast ?? o.holds).cells))], { color: P.omen, fill: 0.4, edge: 1, order: 4, pulse: 0.3, pulseSpeed: 4, width: 0.1 });
  (v.markerZones ?? []).forEach((z, n) => {
    const name = `marker:${z.id ?? n}`;
    names.add(name);
    mk.set(name, z.cells.map(c => c.y * W + c.x), z.work
      ? { color: P.work, fill: 0.2, edge: 1, order: 2, pulse: 0.25 }
      : { color: P.muted, fill: 0.07, edge: 0.85, dashed: true, order: 1, width: 0.06 });
  });
  // Where the next reinforcements will come from (D117), and what a boss is about to do (D118).
  (v.waves ?? []).forEach((w, n) => {
    names.add(`wave:${n}`);
    mk.set(`wave:${n}`, w.cells.map(c => c.y * W + c.x), { color: P.wave, fill: 0.13, edge: 0.6, dashed: true, order: 3, pulse: 0.35, pulseSpeed: 3, width: 0.05 });
  });
  for (const o of v.omens ?? []) {
    names.add(`omen:${o.id}`);
    mk.set(`omen:${o.id}`, o.cells, { color: P.omen, fill: 0.4, edge: 1, order: 3, pulse: 0.4, pulseSpeed: 5, width: 0.1 });
  }
  for (const name of b3.zoneNames) if (!names.has(name)) mk.set(name, []);
  b3.zoneNames = names;

  // The area being aimed; dimmer and dashed when out of range (D78). The
  // blast replaces it (as `paintFlash` replaces the 2D outline), faded frame
  // by frame in `draw3D` from `state.flash.at`, with a burst of light over it.
  const flashing = Boolean(state.flash && performance.now() - state.flash.at < FLASH_MS);
  const a = flashing ? null : state.aoe3D;
  const out = a?.inRange === false;
  mk.set('aoe', a?.cells ?? [], { color: P.aoe, fill: out ? 0.08 : 0.24, edge: out ? 0.55 : 1, dashed: out, order: 3 });
  mk.set('hot', a?.hot ?? [], { color: P.omen, fill: 0.16, edge: 0.6, dashed: true, order: 3 });
  mk.set('flash', flashing ? state.flash.cells : [], { color: P.aoe, fill: 0.7, edge: 1, order: 4, ghost: false });
  if (flashing && state.flash !== b3.burstFor) {
    b3.burstFor = state.flash;
    const cells = state.flash.cells;
    let sx = 0, sz = 0;
    for (const i of cells) { sx += i % W; sz += Math.floor(i / W); }
    const c = b3.board.cellToWorld(sx / cells.length, sz / cells.length, 1);
    const size = Math.min(7, 1 + Math.sqrt(cells.length) * 0.75);
    b3.fx.burst(new THREE.Vector3(c.x, Math.max(0, c.y || 0) + 0.6, c.z), new THREE.Color(P.aoe), FLASH_MS, size);
    // A fire blast leaves its scorch on the ground for the rest of the fight.
    if (state.flash.fire) b3.board.scorch(c.x, c.z, Math.sqrt(cells.length / Math.PI));
  }

  // The route, in the warning colour when the locked path provokes (the
  // quick bar's ⚠, and the ⚠ over each enemy it provokes, say who).
  const r = state.route3D;
  // An enemy's walk is drawn in its side's colour.
  const warn = Boolean(r?.lock && (state.moveLock?.provokes ?? []).length);
  const foe = Boolean(r?.side && r.side !== 'party');
  const poly = mk.route(r?.cells ?? null, { color: warn ? P.warn : foe ? P.enemy : P.party, footprint: r?.footprint });
  b3.routeLabel = poly && r ? { text: warn ? `${r.label} ⚠` : r.label, at: poly.mid, warn, foe } : null;
  paintLabels3D(v);
  b3.sig = '';
  requestDraw3D();
}

/** The enemy's arms: a gold-rimmed shield, and a horned skull in red. */
const WAR_SHIELD = '<svg viewBox="0 0 48 54" aria-hidden="true"><path class="b3-ws-rim" d="M4 5 Q24 -1 44 5 Q46 30 24 52 Q2 30 4 5 Z"/><path class="b3-ws-field" d="M8 8.5 Q24 3.5 40 8.5 Q41 28 24 46 Q7 28 8 8.5 Z"/>'
  + '<path class="b3-ws-skull" fill-rule="evenodd" d="M16 17 Q10 17 10.5 10 Q14 13.5 18.5 13.5 Q24 11 29.5 13.5 Q34 13.5 37.5 10 Q38 17 32 17 Q34 23 30 27 L29 33 L26.4 31 L24 34.5 L21.6 31 L19 33 L18 27 Q14 23 16 17 Z M18 19.5 L22.6 22 Q21.5 25 19 24 Q17.6 22.5 18 19.5 Z M30 19.5 L25.4 22 Q26.5 25 29 24 Q30.4 22.5 30 19.5 Z"/></svg>';

/**
 * Small projected DOM labels: the route's cost, each marker zone's name, and
 * cover shields (D89) at the actor's square and a locked destination --
 * upright glyphs at each side of the square rather than a squashed layer.
 * Rebuilt only when what they say changes; `positionOverlays3D` moves them.
 */
function paintLabels3D(v) {
  const W = v.map.width, H = v.map.height;
  const want = [];
  if (b3.routeLabel) want.push({ kind: 'route', text: b3.routeLabel.text, warn: b3.routeLabel.warn, foe: b3.routeLabel.foe, at: b3.routeLabel.at });
  for (const z of v.markerZones ?? []) {
    if (!z.cells?.length) continue;
    const cx = z.cells.reduce((s, c) => s + c.x, 0) / z.cells.length;
    const cy = z.cells.reduce((s, c) => s + c.y, 0) / z.cells.length;
    want.push({ kind: z.work ? 'work' : 'zone', text: z.name, at: { x: cx - (W - 1) / 2, z: cy - (H - 1) / 2 } });
  }
  const middle = cells => ({ x: cells.reduce((s, c) => s + c.x, 0) / cells.length - (W - 1) / 2, z: cells.reduce((s, c) => s + c.y, 0) / cells.length - (H - 1) / 2 });
  for (const w of v.waves ?? []) want.push({ kind: 'wave', text: 'Incoming reinforcements', at: middle(w.cells) });
  for (const o of v.omens ?? []) want.push({ kind: 'omen', text: `${o.name}: get out!`, at: middle(o.cells.map(i => ({ x: i % W, y: Math.floor(i / W) }))) });
  const shieldSets = [];
  const actor = (v.combatants ?? []).find(c => c.id === v.activeId);
  if (actor?.position && v.isPlayerTurn && !state.runningIn && (v.coverShields ?? []).length) shieldSets.push({ at: actor.position, fp: actor.footprint ?? 1, list: v.coverShields });
  const lockTo = state.moveLock?.to;
  if (lockTo && state.moveLock.coverShields?.length && movementShown(v)) shieldSets.push({ at: lockTo, fp: actor?.footprint ?? 1, list: state.moveLock.coverShields });
  const DIRS = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0], ne: [0.7, -0.7], nw: [-0.7, -0.7], se: [0.7, 0.7], sw: [-0.7, 0.7] };
  for (const set of shieldSets) {
    const shields = set.list.map(s => ({ ...s, enemyPos: (v.combatants ?? []).find(c => c.id === s.enemyId)?.position }));
    const c = Board3D.viewMath.cellCentreWorld(set.at.x, set.at.y, set.fp, W, H);
    for (const [dir, s] of window.BoardCover.reduceShields(shields, set.at)) {
      if (s.cover === 'none') continue;
      const [dx, dz] = DIRS[dir];
      want.push({ kind: 'shield', dir, cover: s.cover, name: s.enemyName, at: { x: c.x + dx * 0.5 * set.fp, z: c.z + dz * 0.5 * set.fp } });
    }
  }
  const key = JSON.stringify(want);
  if (key === b3.labelKey) return;
  b3.labelKey = key;
  for (const l of b3.labels) l.el.remove();
  const overlay = $('b3Overlay');
  b3.labels = want.map(w => {
    const el = document.createElement('div');
    const top = b3.board.worldToCell(w.at.x, w.at.z);
    const y = (top ? Math.max(0, b3.board.tileTopY(top.x, top.y)) : 0) + (w.kind === 'shield' ? 0.08 : 0.05);
    if (w.kind === 'shield') {
      el.className = `b3-label b3-shield b3-shield-${w.cover === 'half' ? 'half' : 'full'}`;
      el.innerHTML = '<svg viewBox="0 0 16 18" aria-hidden="true"><path d="M8 1 L15 4 V9 C15 13 12 16 8 17 C4 16 1 13 1 9 V4 Z"/></svg>';
      el.title = `${w.name}: ${w.cover === 'half' ? 'Half' : w.cover === 'three-quarters' ? 'Three-quarters' : 'Total'} cover`;
    } else if (w.kind === 'wave') {
      // A war shield hung over the spot on a dashed line, with a spark where it touches the ground.
      el.className = 'b3-label b3-wave';
      el.innerHTML = `<b>${esc(w.text)}</b>${WAR_SHIELD}<i></i><u></u>`;
      if (!reducedMotion()) for (const part of el.querySelectorAll('svg, u')) part.animate([{ opacity: 1 }, { opacity: 0.7 }, { opacity: 1 }], { duration: 1600, iterations: Infinity, easing: 'ease-in-out' });
    } else {
      el.className = `b3-label b3-${w.kind}-label${w.warn ? ' b3-warn' : w.foe ? ' b3-foe' : ''}`;
      el.textContent = w.text;
    }
    overlay.appendChild(el);
    return { el, at: { x: w.at.x, y, z: w.at.z }, kind: w.kind, up: w.kind === 'wave' ? 3.6 : 0 };
  });
}

/**
 * The ground seals (D51): the same casters the 2D board would draw
 * (`Seal.casters`), on the same clock (`state.sealStart`, kept by
 * `paintSeals`, which runs earlier in this render), so a turning ring never
 * restarts on a render and the two boards agree about who has one.
 */
function paintSeals3D(v) {
  if (!b3.seals || !window.Seal) return;
  const now = performance.now();
  const list = Seal.casters(v, state.aiming).map(({ c, casting, school }) => ({
    id: c.id, x: c.position.x, y: c.position.y, footprint: c.footprint ?? 1,
    school: Seal.schoolOf(school), casting, start: state.sealStart.get(c.id) ?? now,
  }));
  b3.seals.sync(list, { reduced: reducedMotion() });
}

/** How many screen px a ground square is drawn at the middle of the view (a figure's height over the pitch). */
function cellPx3D() {
  return figurePx3D() / Math.max(0.2, Math.cos(b3.cam.rig.pitch));
}

/** Put this render's token elements (built by the slim hidden grid, in no cell) into the projected overlay. */
function adoptTokenEls3D() {
  const overlay = $('b3Overlay');
  for (const [id, el] of state.tokenEls) {
    let anchor = b3.anchors.get(id);
    if (!anchor) {
      anchor = document.createElement('div');
      anchor.className = 'b3-anchor';
      overlay.appendChild(anchor);
      b3.anchors.set(id, anchor);
    }
    if (anchor.firstChild !== el) anchor.replaceChildren(el);
  }
  for (const [id, anchor] of b3.anchors) {
    if (!state.tokenEls.has(id)) { anchor.remove(); b3.anchors.delete(id); }
  }
}

// ------------------------------------------------------------ projection
/** The camera's view-projection matrix and the canvas size: everything a projection needs. */
function viewProjection3D() {
  const cam = b3.cam.camera;
  cam.updateMatrixWorld();
  const m = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  // The size `resize3D` last saw: reading the canvas's own would force a
  // layout of the grid `renderGrid` has just rebuilt, on every render.
  if (!b3.cw || !b3.ch) { const canvas = $('b3Canvas'); return { m: m.elements, w: canvas.clientWidth, h: canvas.clientHeight }; }
  return { m: m.elements, w: b3.cw, h: b3.ch };
}

/**
 * A token's screen box, in field-local pixels: feet to the top of its frame,
 * one footprint wide. What a plate, a badge or the quick bar anchors to.
 */
function tokenBox3D(id, vp) {
  const a = b3.tokens?.anchorOf(id);
  if (!a) return null;
  const P = Board3D.viewMath.projectPoint;
  const az = b3.cam.rig.azimuth;
  const rx = Math.cos(az) * a.halfW, rz = -Math.sin(az) * a.halfW;
  const feet = P(vp.m, a.feet, vp.w, vp.h);
  const head = P(vp.m, a.head, vp.w, vp.h);
  const l = P(vp.m, { x: a.feet.x - rx, y: a.feet.y, z: a.feet.z - rz }, vp.w, vp.h);
  const r = P(vp.m, { x: a.feet.x + rx, y: a.feet.y, z: a.feet.z + rz }, vp.w, vp.h);
  if (!Number.isFinite(feet.x) || !Number.isFinite(head.y)) return null;
  const width = Math.max(4, Math.abs(r.x - l.x));
  return { left: feet.x - width / 2, top: head.y, width, height: Math.max(4, feet.y - head.y), feet, depth: feet.depth };
}

/** A ground square's (or footprint's) screen box, in field-local pixels. */
function cellBox3D(x, y, footprint, vp) {
  const fp = footprint || 1;
  const c = Board3D.viewMath.cellCentreWorld(x, y, fp, b3.board.width, b3.board.height);
  const top = b3.board.tileTopY(x, y);
  const gy = Number.isFinite(top) ? Math.max(0, top) : 0;
  const h = fp / 2;
  const P = Board3D.viewMath.projectPoint;
  const pts = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([dx, dz]) => P(vp.m, { x: c.x + dx, y: gy, z: c.z + dz }, vp.w, vp.h));
  return Board3D.viewMath.screenBox(pts);
}

/**
 * Board-agnostic screen rectangle (viewport pixels) of a token (`{ id }`) or a
 * square (`{ cell: {x, y}, footprint }`), in whichever board is showing. The
 * quick bar reads this rather than a cell's own `getBoundingClientRect()`,
 * which is meaningless while the 2D grid is hidden (the contract's section 3).
 */
function boardRect(target) {
  if (!target) return null;
  if (!board3dActive()) {
    const v = state.view;
    const el = target.id != null
      ? state.tokenEls?.get(target.id)
      : state.cellEls?.[target.cell.y * v.map.width + target.cell.x];
    return el ? el.getBoundingClientRect() : null;
  }
  const vp = viewProjection3D();
  const box = target.id != null ? tokenBox3D(target.id, vp) : cellBox3D(target.cell.x, target.cell.y, target.footprint, vp);
  if (!box) return null;
  const f = $('b3Canvas').getBoundingClientRect();
  return { left: f.left + box.left, top: f.top + box.top, width: box.width, height: box.height,
    right: f.left + box.left + box.width, bottom: f.top + box.top + box.height };
}

/** Just above a token's head, in the 3D speech layer's own pixels (bubbleAnchor's 3D half). */
function headPoint3D(id) {
  if (!board3dActive()) return null;
  const box = tokenBox3D(id, viewProjection3D());
  return box ? { x: box.left + box.width / 2, y: box.top + box.height * 0.08 } : null;
}

/** Re-anchor every token element over its figure. Runs whenever the camera or a token moved. */
function positionOverlays3D() {
  const t0 = b3.perf ? performance.now() : 0;
  const vp = viewProjection3D();
  let cellPx = 0;
  for (const [id, anchor] of b3.anchors) {
    const box = tokenBox3D(id, vp);
    const off = !box || box.feet.x < -80 || box.feet.x > vp.w + 80 || box.feet.y < -40 || box.feet.y > vp.h + 200;
    anchor.hidden = off;
    if (off) continue;
    const fp = b3.tokens.entries.get(id)?.desc?.footprint ?? 1;
    anchor.style.transform = `translate(${box.left.toFixed(1)}px, ${box.top.toFixed(1)}px)`;
    anchor.style.width = `${box.width.toFixed(1)}px`;
    anchor.style.height = `${box.height.toFixed(1)}px`;
    anchor.style.setProperty('--cell', `${(box.width / fp).toFixed(1)}px`);
    // Nearer figures' plates sit over farther ones'.
    anchor.style.zIndex = String(Math.round((1 - box.depth) * 500));
    if (fp === 1) cellPx = Math.max(cellPx, box.width);
  }
  // The same squeeze rules as the 2D board's `small-cells`/`tiny-cells`,
  // from the 3D board's own square size rather than the hidden grid's.
  const overlay = $('b3Overlay');
  overlay.classList.toggle('b3-small', cellPx > 0 && cellPx < 44);
  overlay.classList.toggle('b3-tiny', cellPx > 0 && cellPx < 24);
  const P = Board3D.viewMath.projectPoint;
  for (const l of b3.labels) {
    const p = P(vp.m, l.at, vp.w, vp.h);
    const off = !Number.isFinite(p.x) || p.x < -60 || p.x > vp.w + 60 || p.y < -30 || p.y > vp.h + 30;
    l.el.hidden = off;
    if (off) continue;
    if (l.up) l.el.style.height = `${Math.max(136, p.y - P(vp.m, { ...l.at, y: l.at.y + l.up }, vp.w, vp.h).y).toFixed(1)}px`;
    l.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, ${l.up ? '-100%' : '-50%'})`;
  }
  // Speech bubbles (D55) stay over their speaker's head as the camera follows the action.
  for (const el of $('b3Speech').children) {
    const id = el.dataset.speaker;
    if (id == null || !b3.tokens?.entries.has(id)) continue;
    const box = tokenBox3D(id, vp);
    if (!box) continue;
    el.style.left = `${(box.left + box.width / 2).toFixed(1)}px`;
    el.style.top = `${(box.top + box.height * 0.08).toFixed(1)}px`;
  }
  stackBadges3D();
  if (b3.perf) pushPerf3D('over', performance.now() - t0);
}

/**
 * Pull overlapping chances apart (aiming at a cluster). They move with the
 * camera, so after each re-anchor the lower one keeps its place and any that
 * would overlap it are stacked above (`overlayMath.stackLabels`).
 */
function stackBadges3D() {
  const els = [...$('b3Overlay').querySelectorAll('.b3-anchor:not([hidden]) .fc-chance')];
  if (!els.length) return;
  for (const el of els) el.style.translate = '';
  if (els.length < 2) return;
  const boxes = els.map(el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const dy = Board3D.overlayMath.stackLabels(boxes, 2);
  els.forEach((el, i) => { if (dy[i]) el.style.translate = `0 ${dy[i].toFixed(1)}px`; });
}

// ------------------------------------------------------------------ input
/** What is under a screen point: a token id, or a ground square, or nothing. */
function pickAt3D(clientX, clientY) {
  if (!b3.board) return null;
  const canvas = $('b3Canvas');
  const r = canvas.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera({ x: ((clientX - r.left) / r.width) * 2 - 1, y: -((clientY - r.top) / r.height) * 2 + 1 }, b3.cam.camera);
  const id = b3.tokens?.pick(ray);
  if (id) return { id };
  const cell = b3.board.pickCell(ray.ray);
  if (!cell) return null;
  // A tap anywhere on a creature's square is a tap on the creature, as on the 2D board.
  const occupant = Board3D.viewMath.occupantAt(state.view, cell.x, cell.y);
  if (occupant && state.tokenEls.has(occupant)) return { id: occupant };
  return { cell, i: cell.y * state.view.map.width + cell.x };
}

/** While a target is being picked: the one under the finger, even with a friend standing in front of it. */
function targetAt3D(x, y) {
  if (!state.targetingWeapon && (!state.aiming || state.aiming.needsTarget === 'point')) return null;
  let best = null, far = Infinity;
  for (const [id, el] of state.tokenEls) {
    if (!el.classList.contains('targetable')) continue;
    const r = boardRect({ id });
    if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
    const d = Math.hypot(x - r.left - r.width / 2, y - r.top - r.height * 0.6);
    if (d < far) { far = d; best = { id }; }
  }
  return best;
}

function onBoardTap3D(clientX, clientY, ev) {
  if (b3.held) { b3.held = false; return; }             // the press was a hold, and has had its answer
  const hit = (ev.button !== 2 && targetAt3D(clientX, clientY)) || pickAt3D(clientX, clientY);
  if (!hit) { if (ev.button !== 2) closeCard(); return; }
  if (hit.id) {
    const el = state.tokenEls.get(hit.id);
    if (!el) {
      const item = (state.view?.items ?? []).find(it => it.id === hit.id);
      if (item) showToast(item.name);
      return;
    }
    // Right-click looks at it, exactly as on the 2D token.
    if (ev.button === 2) {
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      return;
    }
    el.click();
    return;
  }
  if (ev.button === 2) return;
  // Only squares the 2D board would make clickable do anything: any while
  // aiming a point spell, or a reachable one (move) -- the same handlers the
  // 2D cell's click calls.
  const { x, y } = hit.cell;
  const intent = cellIntent3D(x, y);
  if (intent === 'land') chooseLanding(y * state.view.map.width + x);
  else if (intent === 'aim') handleAimClick({ at: { x, y } });
  else if (intent === 'move') handleMoveClick({ x, y });
  else {
    const item = (state.view?.items ?? []).find(it => it.position?.x === x && it.position?.y === y);
    if (item) showToast(item.name); else closeCard();   // empty floor is one step back (D105)
  }
}

/** A finger resting on a creature looks at it (D105). One that moves, or a second finger, is a drag or a pinch. */
function watchHold3D(ev) {
  b3.held = false;
  const press = b3.press = ev.isPrimary && ev.button === 0 ? { x: ev.clientX, y: ev.clientY } : null;
  if (press) setTimeout(() => {
    if (b3.press !== press) return;
    const el = state.tokenEls.get(pickAt3D(press.x, press.y)?.id);
    if (!el) return;
    b3.held = true;
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  }, HOLD_MS);
}

function hoverToken3D(id) {
  if (id === b3.hoverId) return;
  const old = b3.hoverId != null ? state.tokenEls.get(b3.hoverId) : null;
  old?.dispatchEvent(new MouseEvent('mouseleave'));
  b3.hoverId = id;
  if (id != null) state.tokenEls.get(id)?.dispatchEvent(new MouseEvent('mouseenter'));
}

/** Mouse hover: what a 2D token's mouseenter or a 2D cell's would do, and the same tips. */
function onBoardHover3D(ev) {
  if (ev.pointerType !== 'mouse' || ev.buttons || b3.cam.busy() || !state.view?.map) return;
  const canvas = $('b3Canvas');
  const hit = pickAt3D(ev.clientX, ev.clientY);
  if (hit?.id) {
    hoverToken3D(hit.id);
    b3.hoverCell = null;
    const el = state.tokenEls.get(hit.id);
    if (el?.classList.contains('token')) showCreatureTip(el, ev); else hideTip();
    canvas.style.cursor = el?.classList.contains('targetable') ? 'crosshair' : 'pointer';
    return;
  }
  hoverToken3D(null);
  const i = hit ? hit.i : null;
  const intent = hit ? cellIntent3D(hit.cell.x, hit.cell.y) : null;
  if (i !== b3.hoverCell) {
    b3.hoverCell = i;
    // The 2D cell's mouseenter: preview the area or the route, else clear it.
    if (intent === 'aim') previewAoe(hit.cell.x, hit.cell.y);
    else if (intent === 'move') showRoute(hit.cell.x, hit.cell.y);
    else clearRoute();
  }
  const glyph = i != null ? state.view.map.cells[i] : null;
  if (glyph && (GLYPH_CLASS[glyph] || state.view.map.levels?.[i])) showTerrainTip(glyph, i, ev); else hideTip();
  canvas.style.cursor = intent ? 'pointer' : '';
}

// ----------------------------------------------------------------- camera
function rotate3D(dir) {
  if (!board3dActive()) return;
  b3.cam.rotateStep(dir);
  requestDraw3D();
}

/** Back to the good default view: the opening angle and tilt, on whoever is acting, at a readable size. */
function resetView3D() {
  if (!board3dActive()) return;
  b3.cam.goHome();
  b3.userFit = false;
  const at = state.view && openingView3D(state.view, b3.cam.rig.home, true);
  if (at) panCamera3D(at, at.zoom, 420);
  requestDraw3D();
}

function zoomStep3D(by) {
  if (!board3dActive()) return;
  const r = $('b3Canvas').getBoundingClientRect();
  b3.cam.zoomAt(by > 0 ? 1 / 1.25 : 1.25, r.left + r.width / 2, r.top + r.height / 2);
  requestDraw3D();
}

/**
 * The keyboard's pan (boot.js tracks the held keys): slide the view across
 * the ground in screen direction `v` (`cameraMath.panVector`) for `dt`
 * seconds -- "up" is away from the viewer whatever the board's turn -- at
 * about 80% of the view's own height a second, so it follows the zoom.
 */
function keyPan3D(v, dt) {
  if (!board3dActive() || !v) return;
  const rig = b3.cam.rig;
  b3.pan = null;                                // the player's hand wins over a glide
  const step = Board3D.cameraMath.groundPan(v, rig.azimuth, rig.pitch, b3.cam.viewHeight() * 0.8, dt);
  b3.cam.panGround(step.x, step.z);
  wake3D(250);
}

/** Glide the camera onto a creature (`recenter`'s 3D half). */
function recenter3D(who) {
  if (!board3dActive() || !who?.position) return;
  const a = b3.tokens?.anchorOf(who.id);
  const p = a ? a.feet : b3.board.cellToWorld(who.position.x, who.position.y, who.footprint ?? 1);
  panCamera3D(bandShift3D(p, b3.cam.rig.zoom), null, 320);
}

// ---------------------------------------------------------------- framing
/**
 * The strip along the bottom of the canvas that framing keeps clear: as much
 * of it as the bar and the card cover (D105). A phone on its side has the card
 * on the right half only; there `slideClear3D` moves sideways instead.
 */
function bottomBand3D() {
  const c = $('b3Canvas').getBoundingClientRect();
  const { top, height } = ($('card').hidden || sideCard() ? $('bar') : $('card')).getBoundingClientRect();
  if (!height) return 14;                       // not drawn yet
  return Math.min(Math.max(14, c.bottom - top + 12), c.height * 0.6);
}

/** Whether the card stands at the side rather than across the bottom (a phone on its side). */
const sideCard = () => window.innerHeight <= 480;

/** Where a screen point meets the level ground at height `y`, or null above the horizon. */
function groundAt3D(clientX, clientY, y) {
  const r = $('b3Canvas').getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera({ x: ((clientX - r.left) / r.width) * 2 - 1, y: -((clientY - r.top) / r.height) * 2 + 1 }, b3.cam.camera);
  return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3());
}

/** Slide the view so that `on` (`{ id }` or `{ cell }`) stands clear of the card, by as little as does it. */
function slideClear3D(on, card) {
  const at = boardRect(on);
  if (!at) return;
  if (!board3dActive()) {
    const wrap = document.querySelector('.grid-wrap'), over = at.bottom + 12 - card.top;
    if (over > 0 && at.right > card.left && at.left < card.right) wrap.scrollTop += over;
    return;
  }
  // A glide already going somewhere is let finish, and then looked at again.
  if (b3.pan) { state.clearedFor = null; setTimeout(clearOfCard, 460); return; }
  const over = at.bottom + 14 - card.top;
  if (over <= 0 || at.right < card.left - 8 || at.left > card.right + 8) return;
  const x = at.left + at.width / 2, y = at.bottom, side = sideCard();
  const from = groundAt3D(x, y, 0), to = side ? groundAt3D(card.left - at.width / 2 - 16, y, 0) : groundAt3D(x, y - over, 0);
  if (!from || !to) return;
  const t = b3.cam.rig.target;
  panCamera3D({ x: t.x + from.x - to.x, z: t.z + from.z - to.z }, null, 260);
}

/** Look over at a creature: a tap on its face. */
function showCreature(id) {
  const who = (state.view?.combatants ?? []).find(c => c.id === id);
  if (!who?.position) return;
  if (board3dActive()) recenter3D(who); else frameAndSettle([cellCentre(who.position, who.footprint ?? 1)]);
}

/** Pixel height of an upright figure one square tall, at the centre of the view. */
function figurePx3D() {
  const vp = viewProjection3D();
  const t = b3.cam.rig.target;
  const P = Board3D.viewMath.projectPoint;
  const a = P(vp.m, { x: t.x, y: 0, z: t.z }, vp.w, vp.h), b = P(vp.m, { x: t.x, y: 1, z: t.z }, vp.w, vp.h);
  return Math.abs(a.y - b.y);
}

/**
 * How tall a one-square figure should stand to be read at a glance: about
 * 50 px on a phone, 72 on a desktop (tuned by eye on the forest road, whose
 * whole-board fit left figures 8 px tall on a 412 px phone).
 */
const WANT_FIGURE_PX = () => (b3.mobile ? 62 : 72);

/**
 * The zoom at which a figure stands `frac` of the readable height: the
 * camera stands where a figure on its target is that tall
 * (`cameraMath.perspDistanceFor`), and the zoom is the fit's distance over
 * that one. Measured at the opening tilt whatever the tilt is now -- a figure seen
 * from higher up is shorter on the screen, not farther away.
 */
function readableZoom3D(frac) {
  const rig = b3.cam.rig;
  const d = Board3D.cameraMath.perspDistanceFor(WANT_FIGURE_PX() * (frac ?? 1), {
    fovDeg: b3.cam.camera.fov, heightPx: b3.ch || $('b3Canvas').clientHeight || 1, pitch: rig.home.pitch,
  });
  return rig.fitDistance / d;
}

/** How far the picture reaches over the ground from its target at zoom `z`, in tiles, above the button band. */
function viewReach3D(z, angle) {
  const CM = Board3D.cameraMath, rig = b3.cam.rig, fov = b3.cam.camera.fov;
  const h = b3.ch || $('b3Canvas').clientHeight || 1;
  const d = rig.fitDistance / z, low = -1 + 2 * bottomBand3D() / h;
  return {
    side: d * Math.tan((fov * Math.PI) / 360) * rig.aspect,
    near: CM.groundAlong(d, angle.pitch, fov, low), far: -CM.groundAlong(d, angle.pitch, fov, 1),
    /** Where the middle of the free part of the picture falls: toward the viewer from the target, so less than nothing. */
    middle: CM.groundAlong(d, angle.pitch, fov, (low + 1) / 2),
    narrow: Math.cos(angle.pitch) / d,
  };
}

/**
 * The camera target that puts world point `p` at the middle of the part of
 * the canvas above the button band, at zoom `z` (fit3D's inset, per point),
 * for the angle the view has or `angle`.
 */
function bandShift3D(p, z, angle) {
  const a = angle ?? b3.cam.rig;
  const k = viewReach3D(z || b3.cam.rig.zoom, a).middle;
  return { x: p.x - Math.sin(a.azimuth) * k, z: p.z - Math.cos(a.azimuth) * k };
}

/**
 * Glide the camera to a ground point (and optionally a zoom). Resolves on a
 * timer, and lands exactly on the end state then even if no frame was drawn
 * (a hidden tab). Instant under reduced motion or Fast-forward; a press on
 * the board cancels it where it is (`pointerdown` clears `b3.pan`).
 */
function panCamera3D(to, zoom, ms) {
  const rig = b3.cam.rig;
  const dur = reducedMotion() || state.fastForward ? 0 : (ms ?? 420);
  const plan = {
    from: rig.target.clone(), to: new THREE.Vector3(to.x, 0, to.z),
    z0: rig.zoom, z1: Math.min(zoom ?? rig.zoom, b3.cam.maxZoom()), t0: performance.now(), ms: dur,
  };
  b3.pan = plan;
  rig.panned = true;
  if (!dur) { finishPan3D(plan); return Promise.resolve(); }
  requestDraw3D();
  return new Promise(resolve => setTimeout(() => { finishPan3D(plan); resolve(); }, dur + 20));
}

function applyPan3D(p, k) {
  // A glide starts at once and settles; a swoop (`turn`) gathers way first, and comes down and round as it closes in.
  const e = p.turn ? k * k * k * (k * (6 * k - 15) + 10) : 1 - (1 - k) ** 3;
  const rig = b3.cam.rig;
  if (p.turn) {
    rig.azimuth = rig.azimuthTarget = p.turn.a0 + (p.turn.a1 - p.turn.a0) * e;
    rig.pitch = rig.pitchTarget = p.turn.p0 + (p.turn.p1 - p.turn.p0) * e;
  }
  rig.target.lerpVectors(p.from, p.to, e);
  // The zoom eases in log space, so a perspective dolly (distance = fit / zoom)
  // moves at an even pace rather than rushing its last stretch.
  if (p.z1 !== p.z0) rig.zoom = p.z0 * (p.z1 / p.z0) ** e;
  b3.cam.apply();
}

function finishPan3D(plan) {
  if (b3.pan !== plan) return;              // skipped by a press, or superseded
  applyPan3D(plan, 1);
  b3.pan = null;
  b3.sig = '';
  requestDraw3D();
}

/**
 * What a framing solves for (`cameraMath.fitView`): the lens and the canvas,
 * `pad` pixels clear all round, above the button band, at `angle` (default:
 * the one the view is at or easing to).
 */
function framing3D(pad, angle) {
  const rig = b3.cam.rig, w = b3.cw || 1, h = b3.ch || 1, band = bottomBand3D();
  return {
    azimuth: angle?.azimuth ?? rig.azimuthTarget, pitch: angle?.pitch ?? rig.pitchTarget,
    fovDeg: b3.cam.camera.fov, aspect: rig.aspect, inset: band / h,
    margin: 1 / Math.max(0.4, 1 - (2 * pad) / Math.min(w, h - band)),
  };
}

/**
 * A creature on a square as points to frame: its feet (first), the top of its
 * head, and half a square to either side of it as seen from azimuth `az`.
 */
function figureAt3D(c, tall, az) {
  const fp = c.footprint ?? 1;
  const w = Board3D.viewMath.cellCentreWorld(c.x, c.y, fp, b3.board.width, b3.board.height);
  const top = b3.board.tileTopY(c.x, c.y);
  const y = Number.isFinite(top) ? Math.max(0, top) : 0;
  const a = az ?? b3.cam.rig.azimuthTarget, sx = Math.cos(a) * fp * 0.55, sz = -Math.sin(a) * fp * 0.55;
  return [{ x: w.x, y, z: w.z }, { x: w.x, y: y + (tall ?? 1.1) * fp, z: w.z },
    { x: w.x - sx, y, z: w.z - sz }, { x: w.x + sx, y, z: w.z + sz }];
}

/** The zoom the player last had: following the action may have pulled back since, if they have not zoomed after it. */
function ownZoom3D() {
  const z = b3.cam.rig.zoom, p = b3.pulledBack;
  return p && Math.abs(p.to - z) < 1e-6 * z ? p.from : z;
}

/**
 * Follow the action (frameOn's rule, D52): if the creatures on these squares
 * (`{ x, y, footprint }`, feet and heads) are already comfortably in view,
 * nothing moves. Otherwise centre on them, at the angle the view has, pulling
 * back only as far as a figure stays readable (60% of the opening size) -- a
 * span still too wide frames the impact, with as much of the way there as
 * fits. The next turn takes back the zoom this gave up (`openingView3D`).
 */
function frameCells3D(cells) {
  if (!board3dActive() || !b3.cam || !b3.board || b3.cam.busy()) return Promise.resolve();
  const list = (cells ?? []).filter(c => c && Number.isFinite(c.x));
  if (!list.length) return Promise.resolve();
  const vp = viewProjection3D(), pad = b3.mobile ? 40 : 64;
  const path = list.map(c => figureAt3D(c));
  const seen = path.flat().map(p => Board3D.viewMath.projectPoint(vp.m, p, vp.w, vp.h));
  if (Board3D.overlayMath.inFrame(seen, vp.w, vp.h - bottomBand3D(), pad)) return Promise.resolve();
  const rig = b3.cam.rig, z0 = rig.zoom, stands = rig.fitDistance / z0;
  const at = Board3D.cameraMath.followView(path, Math.max(stands, rig.fitDistance / readableZoom3D(0.6)), { ...framing3D(pad), atLeast: stands });
  const zoom = rig.fitDistance / at.distance;
  if (zoom < z0 * 0.999) b3.pulledBack = { from: ownZoom3D(), to: zoom };
  return panCamera3D(at, zoom, 420);
}

/**
 * The view a turn opens on, for a camera at `angle`: `{ x, z, zoom }`, or
 * null with nobody acting. Zoomed in until a figure is readable (never out --
 * a small map that fits whole at a readable size stays whole -- unless
 * `afresh`, which ignores the zoom there is) and centred on the actor and the
 * nearest foe if both fit, or else on the actor and as many companions as do.
 * Then slid inward as far as it can go without losing any of them, when much
 * of the picture would be the outside of the board (`cameraMath.keepOnBoard`):
 * a party that starts along a wall otherwise opened on the back of it. Last, it looks past
 * them (`cameraMath.lookPast`), so that they stand low in the picture with the fight ahead.
 */
function openingView3D(v, angle, afresh) {
  const actor = (v.combatants ?? []).find(c => c.id === v.activeId);
  if (!actor?.position) return null;
  const CM = Board3D.cameraMath, rig = b3.cam.rig;
  const want = Math.min(b3.cam.maxZoom() * 0.9, readableZoom3D(1));
  const now = ownZoom3D();
  b3.pulledBack = null;
  const opens = afresh || now < want * 0.7;
  const stands = rig.fitDistance / (!opens ? now : afresh ? Math.max(1, want) : want);
  const dist = c => Math.max(Math.abs(c.position.x - actor.position.x), Math.abs(c.position.y - actor.position.y));
  const others = (v.combatants ?? []).filter(c => c !== actor && c.position && c.hp > 0).sort((a, b) => dist(a) - dist(b));
  const foe = others.find(c => (c.side === 'party') !== (actor.side === 'party'));
  const friends = others.filter(c => c.side === actor.side && dist(c) <= 6);
  const o = { ...framing3D(b3.mobile ? 26 : 56, angle), atLeast: stands };
  const figure = c => figureAt3D({ ...c.position, footprint: c.footprint }, 1.5, angle.azimuth);
  // Companions spread wider than the picture (a phone's is five squares
  // across) are worth standing back a quarter for, but only when the view is
  // setting its own zoom.
  const tries = [...(foe ? [{ who: [actor, foe], most: stands }] : []),
    ...friends.map((_, i) => ({ who: [actor, ...friends.slice(0, friends.length - i)], most: opens ? stands / 0.75 : stands })),
    { who: [actor], most: Infinity }];
  let at = null, who = null;
  for (const t of tries) {
    at = CM.fitView(t.who.flatMap(figure), o);
    who = t.who;
    if (at.distance <= t.most * 1.001) break;
  }
  const hold = who.map(c => figure(c)[0]);
  const own = Math.min(rig.fitDistance / at.distance, b3.cam.maxZoom()), board = { w: b3.board.width, h: b3.board.height };
  const on = CM.keepOnBoard(at, viewReach3D(own, angle), board, angle.azimuth, { hold, across: 0.55 });
  // Looking past them carries the target on, and with it the zoom's number, though they stay the same size: not a zoom to keep.
  const past = CM.lookPast({ ...on, distance: rig.fitDistance / own }, who.flatMap(figure), o, board), zoom = rig.fitDistance / past.distance;
  if (zoom < own * 0.999) b3.pulledBack = { from: own, to: zoom };
  return { x: past.x, z: past.z, zoom };
}

/**
 * Open a turn on its actor, at the angle the player has. After they pressed
 * Fit, later turns leave the whole-board view alone.
 */
function focusTurn3D(v, first) {
  const canvas = $('b3Canvas');
  // Not laid out yet (the Run & party screen is up): try again next render.
  if (!b3.cam || !b3.board || !canvas.clientWidth || !canvas.clientHeight) return false;
  if (b3.cam.busy() || (b3.userFit && !first)) return true;
  const rig = b3.cam.rig;
  const at = openingView3D(v, { azimuth: rig.azimuthTarget, pitch: rig.pitchTarget });
  if (at) panCamera3D(at, at.zoom, first ? 0 : 480);
  return true;
}

/**
 * A scripted intro's camera hold (D85): glide onto a side (or a square) and
 * frame it -- always a move, unlike following the action, and zoomed so the
 * group fills the view, no closer than a readable figure and no wider than
 * the whole board. Resolves when the camera is there; instant under
 * Fast-forward or reduced motion (`panCamera3D`).
 */
function introShot3D(cells) {
  const list = (cells ?? []).filter(c => c && Number.isFinite(c.x));
  if (!board3dActive() || !b3.cam || !b3.board || !list.length) return Promise.resolve();
  const rig = b3.cam.rig;
  const o = framing3D(b3.mobile ? 40 : 72);
  const points = list.flatMap(c => figureAt3D(c));
  const nearest = rig.fitDistance / Math.max(0.9, readableZoom3D(1.25));
  const at = Board3D.cameraMath.fitView(points, { ...o, atLeast: nearest });
  return panCamera3D(at, Math.max(0.9, rig.fitDistance / at.distance), 850);
}

/**
 * Everybody back to where they run in from, seen from high up and a little to
 * one side with the whole of it in the picture (D115). Straight there: the
 * loading screen is still over the board.
 */
function muster3D(list) {
  if (!board3dActive() || !b3.cam || !b3.board || !b3.tokens) return;
  b3.tokens.muster(list);
  const rig = b3.cam.rig, angle = { azimuth: rig.home.azimuth + 0.6, pitch: THREE.MathUtils.degToRad(54) };
  b3.cam.goHome();
  rig.azimuth = rig.azimuthTarget = angle.azimuth;
  rig.pitch = rig.pitchTarget = angle.pitch;
  const who = new Map((state.view?.combatants ?? []).map(c => [c.id, c])), at = [];
  for (const { id, route } of list) for (const p of [route[0], route[route.length - 1]]) at.push(...figureAt3D({ ...p, footprint: who.get(id)?.footprint ?? 1 }, 1.5, angle.azimuth));
  const f = Board3D.cameraMath.fitView(at, { ...framing3D(b3.mobile ? 14 : 40, angle), atLeast: 14 });
  panCamera3D(f, rig.fitDistance / f.distance, 0);
}

/** Something blown up on purpose (D117): the camera goes to it, a spark, three bursts, the shock of it, and smoke over what is left. */
async function finale3D({ cells, at }) {
  if (!board3dActive() || !b3.board || !b3.fx) return;
  const wait = ms => new Promise(r => setTimeout(r, ms)), W = b3.board.width;
  const spot = (x, y, up) => { const c = b3.board.cellToWorld(x, y, 1); return new THREE.Vector3(c.x, Math.max(0, c.y || 0) + up, c.z); };
  const xs = cells.map(i => i % W), ys = cells.map(i => Math.floor(i / W));
  await introShot3D([{ x: Math.min(...xs), y: Math.min(...ys), footprint: 1 }, { x: Math.max(...xs), y: Math.max(...ys), footprint: 1 }]);
  for (let i = 0; i < 5; i++) { b3.fx.burst(spot(at.x, at.y, 0.5), new THREE.Color('#ffe9a0'), 170, 0.6 + i * 0.12); requestDraw3D(); await wait(170); }
  await wait(260);
  const wide = Math.max(3, Math.sqrt(cells.length / Math.PI));
  b3.shake = { until: performance.now() + 900, size: 0.3 };
  wake3D(2600);
  // White for an instant, the way it is when something goes up close by.
  const flash = document.createElement('div');
  flash.className = 'b3-flash';
  document.body.append(flash);
  flash.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 600, easing: 'ease-out', fill: 'forwards' });
  setTimeout(() => flash.remove(), 700);
  b3.fx.burst(spot(at.x, at.y, 1), new THREE.Color('#fff4d0'), 700, wide * 4);
  flashArea(cells, { fire: true });
  await wait(110);
  b3.fx.burst(spot(at.x + 1, at.y, 1.8), new THREE.Color('#ff9a3c'), 850, wide * 2.2);
  await wait(140);
  b3.fx.burst(spot(at.x - 1, at.y, 2.6), new THREE.Color('#ff5a24'), 1000, wide * 2.6);
  // What was stacked round it goes up after it, further and further out.
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, r = 0.8 + wide * 0.1 * i;
    b3.fx.burst(spot(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r, 0.7 + (i % 3) * 0.7), new THREE.Color(i % 2 ? '#ffb347' : '#ff6a2a'), 620, 2.2 + (i % 3));
    requestDraw3D();
    await wait(85);
  }
  await wait(1100);
  introEnd3D();
}

/** One keg or bale going up, or a rope giving way (D120): over in half a second, since a fight has several. */
async function boom3D(id, at, feet, fire) {
  if (!board3dActive() || !b3.board || !b3.fx) return;
  const o = (state.view?.objects ?? []).find(x => x.id === id), wait = ms => new Promise(r => setTimeout(r, ms));
  b3.tokens?.release([id]);
  if (!feet || !o) { requestDraw3D(); return; }
  const spot = (x, y, up) => { const c = b3.board.cellToWorld(x, y, 1); return new THREE.Vector3(c.x, Math.max(0, c.y || 0) + up, c.z); };
  const { x, y } = at ?? o.position, size = feet / 5, ink = fire ? ['#fff0b8', '#ff9a3c', '#ff5a24', '#5a4a40'] : ['#cfc3ad', '#a4967e', '#8d8169', '#6d6452'];
  b3.shake = { until: performance.now() + 380, size: 0.07 * size };
  wake3D(1400);
  b3.fx.burst(spot(x, y, 0.6), new THREE.Color(ink[0]), 320, size * 2.4);
  b3.fx.burst(spot(x, y, 0.9), new THREE.Color(ink[1]), 560, size * 1.8);
  await wait(90);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + 0.4;
    b3.fx.burst(spot(x + Math.cos(a) * size * 0.55, y + Math.sin(a) * size * 0.55, 0.5 + (i % 2) * 0.5), new THREE.Color(ink[1 + (i % 2)]), 480, 1.1 + (i % 3) * 0.4);
    requestDraw3D();
    await wait(45);
  }
  b3.fx.burst(spot(x, y, 1.6), new THREE.Color(ink[3]), 900, size * 1.5);
  await wait(120);
}

/** Down from there to the view the first turn opens on, whoever's it is. */
function swoop3D(ms) {
  if (!board3dActive() || !b3.cam || !b3.board) return Promise.resolve();
  const rig = b3.cam.rig, home = rig.home, at = openingView3D(state.view, home, true);
  if (!at) return Promise.resolve();
  const turn = { a0: rig.azimuth, a1: home.azimuth, p0: rig.pitch, p1: home.pitch }, done = panCamera3D(at, at.zoom, ms);
  if (b3.pan) b3.pan.turn = turn;
  return done;
}

/** That view at once: a swoop that was skipped, or already there. */
function openOn3D() {
  if (!board3dActive() || !b3.cam || !b3.board) return;
  const rig = b3.cam.rig, at = openingView3D(state.view, rig.home, true);
  b3.pan = null;
  rig.azimuth = rig.azimuthTarget = rig.home.azimuth;
  rig.pitch = rig.pitchTarget = rig.home.pitch;
  if (at) panCamera3D(at, at.zoom, 0);
}

/** The intro is over (or skipped): the first party turn opens on its actor as usual. */
function introEnd3D() {
  if (!board3dActive()) return;
  if (b3.pan) finishPan3D(b3.pan);
  const v = state.view;
  if (v?.isPlayerTurn && !v.over) focusTurn3D(v, false);
}

// ------------------------------------------------------------------- loop
/**
 * The render loop, on demand. While anything moves for a reason
 * (`animating3D`) it draws every display frame; with only idle motion left
 * -- water, torches, breathing, a flyer's bob, a seal turning -- it drops to
 * the quality tier's `ambientFps` on a timer, so an idle board does not keep
 * a phone's GPU awake 60 times a second. A hidden tab draws nothing.
 */
function frame3D(now) {
  b3.raf = 0;
  if (!board3dActive() || !$('field').classList.contains('b3-on')) return;
  if (document.hidden) return;                       // `visibilitychange` wakes it
  // Nothing to draw for while the Run & party screen covers the field.
  if (prebattleOpen() || window.Adventure?.covering()) { b3.lastBusyAt = 0; schedule3D(500); return; }
  const interval = 1000 / (b3.quality.settings?.ambientFps || 30);
  // The idle timer wakes a little early (a timer cannot hit a vsync): skip
  // display frames until the ambient one is due, unless something moves.
  if (!b3.woken && now - b3.lastDraw < interval - 4 && !animating3D(performance.now())) {
    b3.raf = requestAnimationFrame(frame3D);
    return;
  }
  b3.woken = false;
  b3.lastDraw = now;
  const t0 = performance.now();
  draw3D(now);
  const busy = animating3D(performance.now());
  if (b3.perf) recordPerf3D(now, performance.now() - t0, busy);
  if (busy) sampleAuto3D(now); else b3.lastBusyAt = 0;
  schedule3D(busy ? 0 : interval - (performance.now() - now) - 20);
}

/** Whether the next frame is needed at the display's rate rather than the ambient one. */
function animating3D(now) {
  return boardVeil.isUp() || Boolean(b3.pan) || b3.turning || b3.watch.moving || b3.cam.busy() || now < b3.inputUntil
    || Boolean(b3.tokens?.busy()) || (b3.fx?.active() ?? 0) > 0 || b3.pops.size > 0
    || Boolean(b3.marks?.has('flash')) || Boolean(b3.seals?.busy());
}

function schedule3D(ms) {
  if (b3.raf || b3.idleTimer) return;
  if (ms <= 4) { b3.raf = requestAnimationFrame(frame3D); return; }
  b3.idleTimer = setTimeout(() => {
    b3.idleTimer = 0;
    if (!b3.raf) b3.raf = requestAnimationFrame(frame3D);
  }, ms);
}

/** Something changed, or the player touched the camera: back to full rate now (and for `holdMs`). */
function wake3D(holdMs) {
  if (holdMs) b3.inputUntil = Math.max(b3.inputUntil, performance.now() + holdMs);
  b3.woken = true;
  if (b3.idleTimer) { clearTimeout(b3.idleTimer); b3.idleTimer = 0; }
  if (!b3.raf && board3dActive()) b3.raf = requestAnimationFrame(frame3D);
}

// ---------------------------------------------------------------- quality
/** The settings the viewer's choice (and Auto's step) currently mean on this device. */
function resolveQuality3D() {
  const Q = Board3D.quality;
  const q = b3.quality;
  if (!q.autoTier) q.autoTier = Q.autoStart(b3.device);
  q.settings = Q.settingsFor(Q.tierFor(q.choice, q.autoTier), b3.device);
  return q.settings;
}

/**
 * Apply a new tier: pixel ratio, finish pass and shadows go straight to the
 * stage; the lighter scenery is a different build of the map, so that is
 * rebuilt (the tokens with it) and the camera put back where it was.
 */
function applyQuality3D() {
  const s = resolveQuality3D();
  paintQualityBtn();
  if (!b3.stage) return;
  b3.stage.setQuality(s);
  if (b3.board) { b3.board.setShaftSpot(s.tier === 'high'); b3.stage.renderer.shadowMap.needsUpdate = true; }
  const v = state.view;
  const tex = texturesFor3D();
  if (b3.board && (b3.boardLite !== s.lite || b3.boardTex !== `${tex.size}|${tex.normals}`) && v?.map && board3dActive()) {
    const rig = b3.cam.rig;
    const keep = { ...rig };
    const target = rig.target.clone();
    const focus = b3.needFocus;
    b3.mapKey = null;
    ensureBoard3D(v);
    rig.target.copy(target);
    for (const k of ['zoom', 'azimuth', 'azimuthTarget', 'pitch', 'pitchTarget', 'home', 'fitDistance', 'panned']) rig[k] = keep[k];
    b3.cam.apply();
    b3.needFocus = focus;
    renderGrid(v);
  }
  b3.sig = '';
  requestDraw3D();
}

/**
 * Auto's step down: judged over frames drawn back to back while something
 * moved (`Board3D.quality.autoVerdict`), one tier at a time, never back up
 * within a page load.
 */
function sampleAuto3D(now) {
  const q = b3.quality;
  const last = b3.lastBusyAt;
  b3.lastBusyAt = now;
  if (q.choice !== 'auto' || q.autoTier === 'low' || !last) return;
  q.samples.push(now - last);
  if (q.samples.length > 120) q.samples.shift();
  if (q.samples.length % 20) return;
  const Q = Board3D.quality;
  const verdict = Q.autoVerdict(q.samples);
  if (verdict !== 'slow') return;
  q.autoTier = Q.nextTier(q.autoTier, verdict);
  q.samples = [];
  applyQuality3D();
}

function setQuality3D(choice) {
  const q = b3.quality;
  q.choice = choice === 'high' || choice === 'low' ? choice : 'auto';
  q.samples = [];
  try { localStorage.setItem('sim-board-quality', q.choice); } catch {}
  applyQuality3D();
}

function paintQualityBtn() {
  const btn = $('boardQualityBtn');
  if (!btn) return;
  btn.hidden = b3.mode !== '3d' || b3.failed;
  btn.textContent = Board3D.quality ? Board3D.quality.label(b3.quality.choice, b3.quality.autoTier, b3.device ?? { mobile: false }) : '3D quality: Auto';
}

// ------------------------------------------------------------------- perf
/**
 * `?perf=1`: a small readout -- the frame interval while something moves
 * (median of the last 120 frames drawn back to back), the time `draw3D`
 * itself took on the main thread, draw calls and triangles, how many frames
 * a second are actually drawn (the ambient rate when idle), and per render
 * the hidden 2D grid's rebuild, the 3D sync and the overlay re-anchoring
 * (which includes any layout that re-anchoring forces). Dev only; nothing is
 * added without the query.
 */
function pushPerf3D(key, ms) {
  const a = b3.perf[key];
  a.push(ms);
  if (a.length > 120) a.shift();
}

function recordPerf3D(now, cpu, busy) {
  const p = b3.perf;
  if (busy && p.lastBusy) pushPerf3D('frames', now - p.lastBusy);
  p.lastBusy = busy ? now : 0;
  pushPerf3D('cpu', cpu);
  p.draws.push(now);
  while (p.draws.length && now - p.draws[0] > 2000) p.draws.shift();
  if (now - p.shown < 500) return;
  p.shown = now;
  if (!p.el) {
    p.el = document.createElement('div');
    p.el.className = 'b3-perf';
    $('field').appendChild(p.el);
  }
  const s = perfStats3D();
  p.el.textContent = `3D ${s.tier} · ${s.frameMs.toFixed(1)} ms/frame · draw ${s.cpuMs.toFixed(1)} ms · ${s.calls} calls · ${Math.round(s.triangles / 1000)}k tris · ${s.fps}/s`
    + ` · render: grid ${s.gridMs.toFixed(1)} + 3D ${s.syncMs.toFixed(1)} ms · overlays ${s.overMs.toFixed(1)} ms`;
}

function perfStats3D() {
  const p = b3.perf;
  const med = a => { if (!a?.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const p95 = a => { if (!a?.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]; };
  const info = b3.stage?.renderer.info.render ?? { calls: 0, triangles: 0 };
  const draws = p?.draws ?? [];
  const span = draws.length > 1 ? draws[draws.length - 1] - draws[0] : 0;
  return { frameMs: med(p?.frames), frameP95: p95(p?.frames), cpuMs: med(p?.cpu), cpuP95: p95(p?.cpu),
    gridMs: med(p?.grid), gridP95: p95(p?.grid), syncMs: med(p?.sync), syncP95: p95(p?.sync), overMs: med(p?.over), overP95: p95(p?.over),
    fps: span > 0 ? Math.round((draws.length - 1) * 1000 / span) : 0,
    tier: b3.quality.settings?.tier ?? '', pixelRatio: b3.stage?.renderer.getPixelRatio() ?? 0,
    calls: info.calls, triangles: info.triangles, samples: p?.frames.length ?? 0 };
}

/**
 * A hidden pane stops requestAnimationFrame (HANDOFF's hazard 3), so every
 * one-off change also draws once on a timer -- the view is never left stale.
 * It also wakes the loop to full rate, since whatever changed may move.
 */
let b3DrawTimer = 0;
function requestDraw3D() {
  wake3D();
  if (b3DrawTimer) return;
  b3DrawTimer = setTimeout(() => { b3DrawTimer = 0; if (board3dActive()) draw3D(performance.now()); }, 60);
}

function draw3D(now, overlaysToo) {
  // Between a new encounter's `reset` and its first render there are no tokens yet.
  if (!board3dActive() || !b3.board || !b3.tokens) return;
  const t = now ?? performance.now();
  const gap = Math.max(0, (t - (b3.last || t)) / 1000);
  // The camera's easing takes at most a 60 Hz step; ambient motion (water,
  // torches) keeps its speed through the slower idle rate.
  const dt = Math.min(0.05, gap);
  b3.last = t;
  const cam = b3.cam;
  if (b3.pan) {
    const p = b3.pan;
    const k = p.ms ? Math.min(1, Math.max(0, (performance.now() - p.t0) / p.ms)) : 1;
    applyPan3D(p, k);
    if (k >= 1) b3.pan = null;
  }
  // Any zoom by hand ends a Fit the player asked for.
  if (b3.userFit && Math.abs(cam.rig.zoom - 1) > 1e-3) b3.userFit = false;
  const turning = cam.update(dt);
  b3.turning = turning;
  if (b3.shake) {
    const left = b3.shake.until - performance.now();
    if (left <= 0) b3.shake = null;
    else { const k = b3.shake.size * (left / 900) ** 2; cam.camera.position.x += Math.sin(t * 0.09) * k; cam.camera.position.y += Math.sin(t * 0.113) * k; cam.camera.updateMatrixWorld(); }
  }
  b3.board.update(Math.min(0.1, gap));
  // Facing changes outside `render()` (faceToward after an attack, a flip),
  // so it is re-read every frame -- one Map lookup per creature.
  for (const e of b3.tokens.entries.values()) {
    const d = e.desc;
    if (d?.kind === 'creature' && d.sprite) {
      d.mirrored = Board3D.viewMath.mirrorFor(state.facing.get(e.id), d.sprite.facing || 'right', 1);
    }
  }
  intend3D();
  const gliding = b3.tokens.update(dt, cam.rig.azimuth, b3.stage.renderer.getPixelRatio() / cam.worldPerPixel());
  openTheWay3D(gap);
  b3.board.beforeDraw?.(cam.camera, b3.ch, b3.tokens.entries);
  boardVeil.step(b3.tokens.entries);
  b3.marks.update(t / 1000);
  // The blast fades out over FLASH_MS from when it landed (paintFlash's clock).
  if (b3.marks.has('flash')) {
    const age = state.flash ? performance.now() - state.flash.at : Infinity;
    if (age >= FLASH_MS) b3.marks.set('flash', []);
    else b3.marks.setOpacity('flash', 1 - age / FLASH_MS);
  }
  b3.fx.update(performance.now());
  b3.seals.update(performance.now(), cellPx3D);
  b3.stage.render(cam.camera, cam.rig);
  if (b3.pops.size) positionPops3D();

  // The DOM half only when something it anchors to actually moved.
  const c = cam.camera;
  const sig = `${c.matrixWorld.elements.map(n => n.toFixed(4)).join(',')}|${c.projectionMatrix.elements[0].toFixed(5)}|${c.projectionMatrix.elements[5].toFixed(5)}`;
  if (overlaysToo || gliding || sig !== b3.sig || b3.wasGliding) {
    b3.sig = sig;
    positionOverlays3D();
  }
  b3.wasGliding = gliding;
  const north = `${Board3D.viewMath.northAngle(cam.rig.azimuth).toFixed(1)}deg`;
  const needle = $('b3NorthNeedle');
  if (needle) needle.style.transform = `rotate(${north})`;
  // Cover shields lie on the ground square: turned to the map's north, squashed by the pitch.
  const overlay = $('b3Overlay');
  overlay.style.setProperty('--b3-north', north);
  overlay.style.setProperty('--b3-squash', Math.sin(cam.rig.pitch).toFixed(3));
  $('fitBtn')?.setAttribute('aria-pressed', String(!cam.rig.panned));
}

/**
 * What stands between the camera and the action opens (`board3d/see-through.js`).
 * Walls, pillars and trunks do for the party (lined up along a wall, three of
 * four would otherwise stand half hidden), whoever is acting, a locked target,
 * a locked square, and the two sides of a blow while it lands; the leaves,
 * which are easier to lose someone under, for every creature standing and for
 * an area being aimed as well.
 */
function openTheWay3D(seconds) {
  const v = state.view;
  const W = b3.board.width, H = b3.board.height;
  const figure = (e, wide) => {
    const fp = e.desc.footprint || 1;
    return { x: e.pos.x, y: e.pos.y + (e.desc.lift || 0) + 0.62 * fp, z: e.pos.z, r: wide * fp, foot: e.pos.y + (e.desc.lift || 0) };
  };
  const ids = new Set(b3.locked);
  if (v?.activeId != null && !v.over) ids.add(v.activeId);
  for (const c of v?.combatants ?? []) if (c.side === 'party' && c.position && c.hp > 0) ids.add(c.id);
  if (performance.now() < b3.acting.until) for (const id of b3.acting.ids) ids.add(id);
  for (const id of ids) {
    const e = b3.tokens.entries.get(id);
    if (e?.pos && e.desc) b3.watch.want(id, figure(e, 1.3));
  }
  const square = state.aimLock?.at ?? state.moveLock?.to ?? null;
  if (square) {
    const c = Board3D.viewMath.cellCentreWorld(square.x, square.y, 1, W, H);
    const top = b3.board.tileTopY(square.x, square.y);
    b3.watch.want('square', { x: c.x, y: top + 0.2, z: c.z, r: 1.2, foot: top });
  }
  const open = b3.watch.step(Math.min(0.1, seconds), reducedMotion());
  const solid = open.length;
  const area = state.aoe3D?.cells ?? state.flash?.cells;
  if (area?.length) {
    let sx = 0, sz = 0;
    for (const i of area) { sx += i % W; sz += Math.floor(i / W); }
    const c = Board3D.viewMath.cellCentreWorld(sx / area.length, sz / area.length, 1, W, H);
    open.push({ x: c.x, y: b3.board.tileTopY(sx / area.length, sz / area.length) + 0.1, z: c.z, r: -Math.min(5, 0.8 + Math.sqrt(area.length) * 0.6) });
  }
  for (const e of b3.tokens.entries.values()) {
    if (e.desc?.kind === 'creature' && !e.desc.dead && e.pos && !ids.has(e.id)) open.push(figure(e, 1));
  }
  b3.board.setSeeThrough(open, b3.cam.camera.position, solid, b3.cam.rig.distance);
}

/** These creatures are in the middle of something worth seeing. */
function actingNow3D(...ids) {
  b3.acting = { ids: ids.filter(id => id != null), until: performance.now() + 1500 };
}

/**
 * What the player is choosing, for a creature drawn as a 3D figure: the
 * spell being aimed is held in its hand until it is cast or put away, and the
 * weapon picked to attack with is drawn. A cast clears `state.aiming` before
 * its bolt plays, so the spell stays held while the app is busy.
 */
function intend3D() {
  const v = state.view, s = state.aiming;
  if (state.busy && b3.intent?.spell && !s) return;
  const weapon = state.targetingWeapon?.actionName ?? null;
  const id = v?.isPlayerTurn && !v.over ? v.activeId : null;
  if (!id || (!s && !weapon) || reducedMotion()) { b3.intent = null; b3.tokens.intend(null); return; }
  if (!b3.intent || b3.intent.of !== s) b3.intent = { of: s, spell: Boolean(s), weapon, colour: s ? spellColour(s.school, s.damageTypes?.[0]) : null };
  b3.intent.weapon = weapon;
  const over = state.aimAt;   // the square under the pointer, by number
  const at = !s ? null : state.aimLock?.at ?? (Number.isInteger(over) ? { x: over % v.map.width, y: Math.floor(over / v.map.width) } : null);
  b3.intent.at = at && Number.isFinite(at.x) ? Board3D.viewMath.cellCentreWorld(at.x, at.y, 1, b3.board.width, b3.board.height) : null;
  b3.tokens.intend(id, b3.intent);
}

// ------------------------------------------------------------------ toggle
function setBoardMode(mode) {
  b3.mode = mode === '3d' ? '3d' : '2d';
  if (state.view?.map) renderGrid(state.view);
  if (b3.mode === '3d' && b3.failed) {
    b3.mode = '2d';
    showToast('3D board is not available in this browser.');
  }
  if (b3.mode === '2d') paintZoomControl();
  paintQualityBtn();
}

$('boardQualityBtn').onclick = () => setQuality3D(Board3D.quality.nextChoice(b3.quality.choice));
$('b3RotL').onclick = () => rotate3D(-1);
$('b3RotR').onclick = () => rotate3D(1);
$('b3North').onclick = resetView3D;
paintQualityBtn();

/**
 * The hooks the rest of the app calls without caring which board is up:
 * `presetWalkStart`/`walkRoute` (animation.js) and a new encounter
 * (`forgetTokenState`).
 */
window.Board3DView = {
  active: board3dActive,
  hold: (id, cell) => { if (board3dActive()) b3.tokens?.hold(id, cell); },
  walk: (id, cells, ms) => { if (board3dActive()) { b3.tokens?.walk(id, cells, ms); requestDraw3D(); } },
  /** How long that walk should take, when the token is a figure that walks at its own pace; else null. */
  walkMs: (id, steps) => (board3dActive() ? b3.tokens?.walkMs(id, steps) ?? null : null),
  /** A figure casts, toward a square (or on itself); resolves as the spell leaves its hand, at once for a billboard. */
  cast: (id, cell, opts) => wait3D(b3.tokens?.cast(id, cell && b3.board.cellToWorld(cell.x, cell.y, cell.footprint ?? 1), opts)),
  /** A new encounter: forget the tokens (ids repeat between fights) and frame the board afresh. */
  reset: () => {
    if (b3.tokens) { b3.tokens.dispose(); b3.tokens = null; }
    // The terrain stays, but the last fight's scorch marks go with it.
    b3.board?.clearScorch();
    if (b3.cam) b3.cam.rig.panned = false;
    b3.userFit = false;
    b3.needFocus = true;
    b3.turnKey = '';
    b3.watch?.clear();
    b3.acting = { ids: [], until: 0 };
  },
  /** Repaint the ground decals and labels after a 2D overlay changed (route, AoE, flash). */
  overlays: () => { if (board3dActive()) paintOverlays3D(); },
  /** Follow the action onto these squares; resolves once the camera is there (or at once). */
  frame: cells => frameCells3D(cells),
  /** An intro's camera hold on these squares (D85), and its end: back to the turn's framing. */
  introShot: cells => introShot3D(cells),
  /** Settles once the loading screen is off the board (at once when there is none). */
  ready: () => boardVeil.lifted(),
  introEnd: () => introEnd3D(),
  /** The run-in that opens a fight (D115): back to the start of it, off, straight to the end; and the camera's way down. */
  muster: list => muster3D(list),
  runIn: (list, pace) => { wake3D(250); return b3.tokens?.runIn(list, pace) ?? 0; },
  /** Reinforcements (D117), before they are seen: standing where they run in from. */
  holdAt: list => b3.tokens?.muster(list),
  finale: f => finale3D(f),
  boom: (id, at, feet, fire) => boom3D(id, at, feet, fire),
  fallIn: () => b3.tokens?.fallIn(),
  swoop: ms => swoop3D(ms),
  openOn: () => openOn3D(),
  /** Land a camera glide where it was going, now (a tap that skips an intro). */
  settle: () => { if (b3.pan) finishPan3D(b3.pan); },
  /** A melee lunge ('melee') or a ranged brace ('draw') toward a target. */
  strike: (id, targetId, kind, opts) => actingNow3D(id, targetId) ?? wait3D(b3.tokens?.strike(id, targetId, kind, opts)),
  /** Whether this one is a real figure, whose own hands draw and let go. */
  aims: id => Boolean(b3.tokens?.entries.get(id)?.figure?.ready),
  /** The target's flinch and red flash; a death it caused falls as it ends. */
  hurt: (id, fromId, heavy) => wait3D(b3.tokens?.hurt(id, fromId, heavy)),
  /** Deaths among `ids` wait for their blow (or `release`, or four seconds). */
  expect: ids => { if (board3dActive()) b3.tokens?.expect(ids); },
  release: ids => { if (board3dActive()) b3.tokens?.release(ids); },
  shoot: (fromId, to, opts) => shoot3D(fromId, to, opts),
  pop: (id, text, colour) => pop3D(id, text, colour),
};

/** A promise for `ms` of animation, on a timer, and a frame drawn now in case rAF is not running. */
function wait3D(ms) {
  requestDraw3D();
  return ms ? new Promise(r => setTimeout(r, ms + 20)) : Promise.resolve();
}

/** A token's chest, or a square's centre a little off the ground, in world space. */
function chest3D(target) {
  if (target?.id != null) {
    const a = b3.tokens?.anchorOf(target.id);
    if (a) return new THREE.Vector3(a.feet.x, a.feet.y + (a.head.y - a.feet.y) * 0.55, a.feet.z);
  }
  const c = target?.cell;
  if (!c) return null;
  const p = b3.board.cellToWorld(c.x, c.y, target.footprint ?? 1);
  p.y = Math.max(0, Number.isFinite(p.y) ? p.y : 0) + 0.35;
  return p;
}

/** An arrow or a bolt from one figure to another (or to a square). */
function shoot3D(fromId, to, opts) {
  if (!board3dActive() || !b3.fx) return Promise.resolve();
  const from = b3.tokens?.palmOf(fromId) ?? chest3D({ id: fromId });
  const end = chest3D(to);
  if (!from || !end) return Promise.resolve();
  actingNow3D(fromId, to?.id);
  requestDraw3D();
  if (opts?.kind === 'ball') {                     // the flash of the powder, and the smoke after it
    const out = end.clone().sub(from).setLength(0.45).add(from);
    b3.fx.burst(out, new THREE.Color('#ffd27a'), 160, 1.3);
    setTimeout(() => b3.fx?.burst(out.clone().setY(out.y + 0.15), new THREE.Color('#8d8a84'), 700, 1.5), 60);
  }
  return b3.fx.shoot({ from, to: end, ...opts });
}

/** The number that floats off a creature that was just hit, pinned to its head as the camera moves. */
function pop3D(id, text, colour) {
  if (!board3dActive()) return Promise.resolve();
  const a = b3.tokens?.anchorOf(id);
  if (!a) return Promise.resolve();
  const el = document.createElement('div');
  el.className = 'b3-pop';
  const span = document.createElement('span');
  span.textContent = text;
  span.style.color = colour;
  el.appendChild(span);
  $('b3Overlay').appendChild(el);
  const pop = { el, at: a.head.clone().setY(a.head.y + 0.1) };
  b3.pops.add(pop);
  positionPops3D();
  const ms = 900;
  span.animate([
    { offset: 0, transform: 'translateY(0) scale(0.7)', opacity: 0 },
    { offset: 0.18, transform: 'translateY(-10px) scale(1.1)', opacity: 1 },
    { offset: 0.35, transform: 'translateY(-16px) scale(1)', opacity: 1 },
    { offset: 1, transform: 'translateY(-44px) scale(1)', opacity: 0 },
  ], { duration: ms, easing: 'ease-out', fill: 'forwards' });
  return new Promise(r => setTimeout(() => { el.remove(); b3.pops.delete(pop); r(); }, ms));
}

function positionPops3D() {
  const vp = viewProjection3D();
  for (const p of b3.pops) {
    const s = Board3D.viewMath.projectPoint(vp.m, p.at, vp.w, vp.h);
    if (Number.isFinite(s.x)) p.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)`;
  }
}

/** For the Browser pane: draw a frame on demand, since a hidden pane runs no rAF. */
window.__board3d = {
  get state() { return b3; },
  render: () => { draw3D(performance.now(), true); return b3.stage?.renderer.info.render.calls ?? 0; },
  setMode: setBoardMode,
  rotate: rotate3D,
  fit: () => { fit3D(true); requestDraw3D(); },
  resetView: resetView3D,
  /** Dev: put the view at an angle, in degrees, as a hand would leave it. */
  look: (azimuth, pitch) => {
    const r = b3.cam.rig, d = Math.PI / 180;
    b3.cam.turnBy(azimuth * d - r.azimuth, pitch * d - r.pitch);
    requestDraw3D();
  },
  /** Dev: try another lens (degrees) and refit, to compare by eye. */
  setFov: deg => { if (!b3.cam) return; b3.cam.camera.fov = deg; b3.cam.camera.updateProjectionMatrix(); fit3D(false); requestDraw3D(); },
  keyPan: keyPan3D,
  boardRect,
  perf: () => perfStats3D(),
  figurePx: () => figurePx3D(),
  marks: () => b3.marks?.stats(),
};

;
// --- app/animation.js
/**
 * Say something for what a creature just did (D55).
 *
 * The trigger is read off the action rather than guessed from the log, so a
 * thrown javelin is a `ranged` line and the same javelin jabbed is a `melee`
 * one -- the same distinction the animation already makes.
 *
 * Returns how long the caller should pause. Only a creature's opening line of
 * the turn is worth a beat; everything after rides alongside the action, so a
 * fight with five enemies does not cost five read-pauses a round.
 */
function speakFor(acted, who) {
  if (!window.Bubble || !state.speechLayer || !who?.position) return 0;

  const trigger = acted.type === 'cast' ? 'cast'
    : acted.type === 'attack' ? (acted.ranged ? 'ranged' : 'melee')
      : acted.type === 'move' ? 'move'
        : null;
  if (!trigger) return 0;

  // A boss gives orders instead of grunting, when it has any to give.
  const wants = who.aiProfile === 'legendary' && Math.random() < 0.5 ? 'order' : trigger;
  const at = bubbleAnchor(who);
  const before = state.speechLayer.lastElementChild;
  const hold = Bubble.speak(state.speechLayer, who, at, wants, { round: state.view?.round });
  tagBubble(before, who);

  // A caster quips, then incants: two bubbles, the second tinted by the school.
  if (acted.type === 'cast' && acted.school && window.Seal) {
    const ink = getComputedStyle(document.documentElement)
      .getPropertyValue(`--fx-${Seal.schoolOf(acted.school)}`).trim();
    setTimeout(() => {
      const prev = state.speechLayer?.lastElementChild;
      Bubble.chant(state.speechLayer, who, bubbleAnchor(who), ink || null);
      tagBubble(prev, who);
    }, 520);
  }
  return hold;
}

/**
 * Name the speaker on a bubble just added, so the 3D board can keep it over
 * their head while its camera follows the action (a 2D bubble scrolls with
 * the board already).
 */
function tagBubble(before, who) {
  const el = state.speechLayer?.lastElementChild;
  if (el && el !== before && who?.id != null) el.dataset.speaker = who.id;
}

/**
 * Just above a token's head, in the board's own coordinates -- or, on the 3D
 * board, over the figure as projected (`headPoint3D`), in its speech layer's.
 */
function bubbleAnchor(who) {
  if (board3dActive()) return headPoint3D(who.id);
  const el = state.cellEls?.[state.view.map.width * who.position.y + who.position.x];
  if (!el) return null;
  const fp = who.footprint ?? 1;
  const span = el.offsetWidth * fp + (fp - 1);
  // Tokens overhang their square upward by half again (D38), so clear that too.
  return { x: el.offsetLeft + span / 2, y: el.offsetTop - span * 0.48 };
}

/**
 * A player character speaks only at moments worth marking (D55): a critical, a
 * kill, dropping to half, going down. Rare enough to land, and never a line put
 * in the player's mouth for an ordinary swing.
 */
function speakForParty(v, sinceLogIndex) {
  if (!window.Bubble || !state.speechLayer) return;
  for (const line of logSince(v, sinceLogIndex)) {
    const who = (v.combatants ?? []).find(c => c.id === line.actor);
    if (!who || who.side !== 'party' || !who.position) continue;

    const trigger = line.detail?.critical ? 'crit'
      : line.kind === 'down' ? 'downed'
        : null;
    if (!trigger) continue;
    const before = state.speechLayer.lastElementChild;
    Bubble.speak(state.speechLayer, who, bubbleAnchor(who), trigger, { round: v.round });
    tagBubble(before, who);
    return;                       // one voice at a time; the loudest moment wins
  }

  // A kill is reported against the victim, so it is found the other way round.
  const killed = logSince(v, sinceLogIndex).find(l => l.kind === 'down');
  if (!killed) return;
  const victim = (v.combatants ?? []).find(c => c.id === killed.actor);
  if (!victim || victim.side === 'party') return;
  const slayer = (v.combatants ?? []).find(c => c.id === state.lastActorId);
  if (slayer?.side === 'party' && slayer.position) {
    const before = state.speechLayer.lastElementChild;
    Bubble.speak(state.speechLayer, slayer, bubbleAnchor(slayer), 'kill', { round: v.round });
    tagBubble(before, slayer);
  }
}

/**
 * Scroll the board so an action is actually on screen (D52).
 *
 * The board is bigger than its window: at 4x a 22-square map is 2839px wide in
 * a 738px frame, so a caster at one edge shoots at something nobody can see.
 * Every projectile was firing correctly and flying straight out of view --
 * which is why none of them had ever been seen.
 *
 * Deliberately conservative: if the action is already comfortably in frame this
 * returns null and nothing moves, because a board that lurches when it did not
 * need to is worse than one that never moves. When the span is too wide to fit
 * at all it favours the last point, which is where the blow lands.
 */
function frameOn(points) {
  const wrap = document.querySelector('.grid-wrap');
  const pts = (points ?? []).filter(Boolean);
  if (!wrap || !pts.length) return null;

  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const box = {
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minY: Math.min(...ys), maxY: Math.max(...ys),
  };
  const pad = 48;
  const seen = box.minX >= wrap.scrollLeft + pad
    && box.maxX <= wrap.scrollLeft + wrap.clientWidth - pad
    && box.minY >= wrap.scrollTop + pad
    && box.maxY <= wrap.scrollTop + wrap.clientHeight - pad;
  if (seen) return null;

  const fits = (box.maxX - box.minX) <= wrap.clientWidth - pad * 2
    && (box.maxY - box.minY) <= wrap.clientHeight - pad * 2;
  // When the whole span fits, centre it. When it cannot -- a 17-square shot on
  // a board showing six -- frame the impact, but pulled back along the line of
  // flight so the projectile is seen coming in rather than simply arriving.
  // Framed hard on the target it was visible for the last 15% of its flight.
  let focus = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  if (!fits) {
    const last = pts[pts.length - 1];
    const first = pts[0];
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    const len = Math.hypot(dx, dy) || 1;
    const back = Math.min(len * 0.45, wrap.clientWidth * 0.3);
    focus = { x: last.x - (dx / len) * back, y: last.y - (dy / len) * back };
  }

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  return {
    left: clamp(focus.x - wrap.clientWidth / 2, 0, wrap.scrollWidth - wrap.clientWidth),
    top: clamp(focus.y - wrap.clientHeight / 2, 0, wrap.scrollHeight - wrap.clientHeight),
    wrap,
  };
}

/**
 * Pan the board, by hand.
 *
 * `scrollTo({behavior: 'smooth'})` is issued and simply never moves here --
 * measured: 931ms after the call the scroll was still exactly where it started,
 * while writing `scrollLeft` directly worked immediately. So the easing is done
 * here rather than asked for, which also means it behaves the same everywhere
 * instead of depending on what the host browser feels like honouring.
 */
async function panTo(wrap, left, top) {
  const x0 = wrap.scrollLeft;
  const y0 = wrap.scrollTop;
  const dx = left - x0;
  const dy = top - y0;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  if (reducedMotion()) {
    wrap.scrollLeft = left;
    wrap.scrollTop = top;
    return;
  }
  const steps = 14;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ease = 1 - (1 - t) ** 3;
    wrap.scrollLeft = x0 + dx * ease;
    wrap.scrollTop = y0 + dy * ease;
    await new Promise(r => setTimeout(r, 26));
  }
}

/**
 * Frame an action and wait for the pan to actually arrive.
 *
 * Waiting a fixed beat is not enough: a nudge takes a moment and a jump across
 * a 2800px board takes the better part of a second, and firing mid-pan puts the
 * shot straight back off screen -- which is exactly the bug this was meant to
 * fix. So watch the scroll until it stops moving.
 *
 * Bounded like every other wait here, because a hidden tab does not advance a
 * smooth scroll any more than it advances an animation.
 */
async function frameAndSettle(points, cells) {
  // The 3D board follows with its own camera, from the grid squares -- the
  // points are the hidden 2D grid's pixels, and scrolling it would do nothing.
  if (board3dActive()) {
    if (cells) await window.Board3DView.frame(cells);
    return;
  }
  const plan = frameOn(points);
  if (!plan) return;
  await panTo(plan.wrap, plan.left, plan.top);
}

/** A creature's square and size, the way the 3D framing takes it. */
const squareOf = who => ({ x: who.position.x, y: who.position.y, footprint: who.footprint ?? 1 });

/** A custom property's resolved value (a WebGL colour cannot read `var(...)`). */
const cssColour = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * Play the attack that just resolved (D52).
 *
 * The server has already decided the outcome by the time this runs -- the same
 * arrangement `walkRoute` lives with, where the token is standing at its
 * destination before the walk is drawn. So this is a replay, not a resolution,
 * and a miss has to *look* like a miss or every shot reads as a hit.
 *
 * Awaited by its caller so the next render does not tear the board out from
 * under a running animation.
 */
async function playAttack({ actorId, targetId, ranged, actionName, hit: landed, damage: dealt }) {
  const v = state.view;
  if (!v || !window.Strike || reducedMotion()) return;
  const actor = (v.combatants ?? []).find(c => c.id === actorId);
  const target = onBoard(v, targetId);
  if (!actor?.position || !target?.position) return;

  // Whether the blow landed, read off the log line the engine just wrote.
  const lines = [...(v.log ?? [])].reverse().filter(l => l.detail?.target === targetId);
  // What followed the blow (a save, a fall) is told after it.
  const last = lines.find(l => l.kind === 'attack' || l.kind === 'miss') ?? lines[0];
  // A strike from overwatch (D113) says for itself; other lines have followed it.
  const hit = landed ?? (last ? last.kind !== 'miss' : true);
  const damage = dealt ?? last?.detail?.damage ?? 0;
  // Bites, slams and gores lunge without the swing's rotation.
  const noSwing = /\b(bite|slam|gore|engulf|swallow|tentacle|constrict|shove|unarmed)\b/i.test(actionName ?? '');

  // The 3D board plays the same beats on its billboards and in world space:
  // frame, lunge or brace (and the arrow), then the flinch.
  if (board3dActive()) {
    const B = window.Board3DView;
    await frameAndSettle(null, [squareOf(actor), squareOf(target)]);
    const brace = () => B.strike(actorId, targetId, 'draw', { weapon: actionName });
    const fly = () => B.shoot(actorId, { id: targetId }, { hit, kind: window.Board3D.overlayMath.missileFor(actionName), color: cssColour(actor.side === 'party' ? '--party' : '--enemy') });
    // A real figure draws and aims first, and the arrow goes when its hand lets go; a billboard recoils as it flies.
    await (ranged
      ? B.aims(actorId) ? brace().then(fly) : Promise.all([brace(), fly()])
      : B.strike(actorId, targetId, 'melee', { rotate: !noSwing, weapon: actionName }));
    await playHit({ actor, target, hit, damage });
    B.release([targetId]);
    return;
  }

  if (ranged) {
    const from = cellCentre(actor.position, actor.footprint ?? 1);
    const to = cellCentre(target.position, target.footprint ?? 1);
    const cell = state.cellEls?.[0]?.offsetWidth ?? 64;
    const sprite = state.tokenEls?.get(actorId)?.querySelector('.sprite');
    if (!from || !to) return;
    await frameAndSettle([from, to]);
    // The shooter braces and recoils while the shot is in the air, so the
    // arrow reads as having come from somebody rather than appearing.
    await Promise.all([
      Strike.draw(sprite, { mirrored: isMirrored(actor) }),
      Strike.shoot(state.pathLayer, from, to, {
        hit, cell,
        colour: actor.side === 'party' ? 'var(--party)' : 'var(--enemy)',
      }),
    ]);
    await playHit({ actor, target, hit, damage });
    return;
  }

  // A creature whose attack has no swing arc lunges without rotating.
  const sprite = state.tokenEls?.get(actorId)?.querySelector('.sprite');
  await frameAndSettle([
    cellCentre(actor.position, actor.footprint ?? 1),
    cellCentre(target.position, target.footprint ?? 1),
  ]);
  await Strike.melee(sprite, { mirrored: isMirrored(actor), rotate: !noSwing });
  await playHit({ actor, target, hit, damage });
}

/**
 * What the thing on the receiving end does (D52).
 *
 * Needs no timing estimate and no collision test: the attack animations are
 * already awaited in order, so the moment the lunge or the arrow finishes *is*
 * the moment of impact. This simply runs next.
 *
 * The recoil is signed by where the attacker stands, not by the target's own
 * facing -- a creature knocked back toward the blow reads as walking into it.
 */
async function playHit({ actor, target, hit, damage }) {
  if (!hit || !window.Strike || reducedMotion() || !target.side) return;   // a thing does not flinch: it goes off (`playBlasts`)
  const sprite = state.tokenEls?.get(target.id)?.querySelector('.sprite');
  const cell = state.cellEls?.[0]?.offsetWidth ?? 64;
  const away = actor?.position && target?.position && target.position.x < actor.position.x ? -1 : 1;
  // A quarter of what is left is a heavy blow; the flinch is bigger for it.
  const heavy = damage > 0 && damage >= Math.max(4, (target.maxHp ?? 20) * 0.22);

  if (board3dActive()) {
    await Promise.all([
      window.Board3DView.hurt(target.id, actor?.id, heavy),
      damage > 0 ? window.Board3DView.pop(target.id, String(damage), target.side === 'party' ? 'var(--enemy)' : 'var(--hp-hurt)') : null,
    ]);
    return;
  }
  const at = cellCentre(target.position, target.footprint ?? 1);
  await Promise.all([
    Strike.hurt(sprite, { away, mirrored: isMirrored(target), heavy }),
    damage > 0 && at
      ? Strike.popNumber(state.pathLayer, at, String(damage), {
        colour: target.side === 'party' ? 'var(--enemy)' : 'var(--hp-hurt)', cell,
      })
      : null,
  ]);
}

/**
 * The bolt a ranged spell throws (D52).
 *
 * Only for spells that actually cross the board: a touch or self spell has the
 * seal and needs no projectile, and firing one at your own square would read as
 * a misfire. Tinted by school, from the same palette the seal uses.
 */
const spellColour = (school, damageType) =>
  Board3D.overlayMath.boltColour(damageType, (window.Seal && cssColour(`--fx-${Seal.schoolOf(school)}`)) || cssColour('--accent'));

async function playSpellBolt({ actorId, targetId, at, school, damageType }) {
  const v = state.view;
  if (!v || !window.Strike || reducedMotion()) return;
  const actor = (v.combatants ?? []).find(c => c.id === actorId);
  if (!actor?.position) return;

  const target = targetId ? onBoard(v, targetId) : null;
  const dest = target?.position ?? at;
  if (!dest || (dest.x === actor.position.x && dest.y === actor.position.y)) {
    // Nothing crosses the board, but a 3D figure still casts it.
    if (board3dActive()) await window.Board3DView.cast(actorId, null, { colour: spellColour(school, damageType) });
    return;
  }

  // The 3D board throws the bolt in world space, coloured by its damage type
  // when the caster's spell list says it (fire orange, cold ice...), by the
  // school's ink otherwise; an attack-roll spell that missed overshoots.
  if (board3dActive()) {
    const B = window.Board3DView;
    await frameAndSettle(null, [squareOf(actor), { ...dest, footprint: target?.footprint ?? 1 }]);
    const colour = spellColour(school, damageType);
    const last = target ? [...(v.log ?? [])].reverse().find(l => l.detail?.target === target.id) : null;
    const hit = last ? last.kind !== 'miss' : true;
    await B.cast(actorId, dest, { colour });
    await B.shoot(actorId, target ? { id: target.id } : { cell: dest }, {
      hit, kind: 'bolt', color: colour,
    });
    if (target) {
      await playHit({ actor, target, hit, damage: last?.detail?.damage ?? 0 });
      B.release([target.id]);
    }
    return;
  }

  const from = cellCentre(actor.position, actor.footprint ?? 1);
  const to = cellCentre(dest, target?.footprint ?? 1);
  if (!from || !to) return;
  await frameAndSettle([from, to]);

  const ink = window.Seal
    ? getComputedStyle(document.documentElement)
      .getPropertyValue(`--fx-${Seal.schoolOf(school)}`).trim()
    : '';
  await Strike.shoot(state.pathLayer, from, to, {
    hit: true,
    kind: 'bolt',
    colour: ink || 'var(--accent)',
    cell: state.cellEls?.[0]?.offsetWidth ?? 64,
  });

  // The bolt has landed, so whatever it landed on reacts. Read off the log the
  // cast just wrote, the same way a weapon's outcome is.
  if (!target) return;
  const last = [...(v.log ?? [])].reverse().find(l => l.detail?.target === target.id);
  await playHit({
    actor, target,
    hit: last ? last.kind !== 'miss' : true,
    damage: last?.detail?.damage ?? 0,
  });
}

/**
 * The ground seals: one under every concentrating caster, and one under the
 * character currently aiming a spell (D51).
 *
 * Rebuilt with the grid like every other overlay, so each seal is told how long
 * it has already been showing and winds its animations back by that much.
 * Without it a concentration mark would restart on every enemy turn, which is
 * several times a round -- the same reason the blast flash carries its own
 * start time.
 */
function paintSeals(v) {
  const layer = state.fxLayer;
  // The slim hidden board (3D) has no layer, but the clock is still kept here.
  if ((!layer && !state.boardSlim) || !window.Seal) return;
  layer?.replaceChildren();

  const now = performance.now();
  const reduced = reducedMotion();
  const seen = new Set();
  // The 3D board draws its own seals from the same clock (board-3d.js's
  // `paintSeals3D`); building hidden ones here would only cost.
  const hidden = board3dActive() || !layer;

  // The aiming shell belongs to whoever is choosing a target; the inner mark
  // to anyone holding concentration (`Seal.casters`).
  for (const { c, casting, school } of Seal.casters(v, state.aiming)) {
    seen.add(c.id);
    if (!state.sealStart.has(c.id)) state.sealStart.set(c.id, now);
    if (hidden) continue;

    const el = state.cellEls[v.map.width * c.position.y + c.position.x];
    if (!el) continue;
    const fp = c.footprint ?? 1;

    const span = el.offsetWidth * fp + (fp - 1);
    const host = document.createElement('div');
    host.className = 'fx-seal';
    Seal.place(host, { x: el.offsetLeft, y: el.offsetTop, span });
    Seal.build(host, {
      school,
      casting,
      age: now - state.sealStart.get(c.id),
      reduced,
      // The drawn size decides stroke weight and how much detail survives.
      span,
    });
    layer.appendChild(host);
  }

  // Forget creatures that have stopped concentrating, so the next spell they
  // hold starts its own clock rather than inheriting the last one's.
  for (const id of [...state.sealStart.keys()]) if (!seen.has(id)) state.sealStart.delete(id);
}

/**
 * Where a blast landed, for long enough to register it. An instantaneous spell
 * leaves no zone behind, so without this there is nothing to show that a
 * Fireball covered the squares it covered.
 *
 * It is held on the state rather than just drawn, because resolving a spell
 * re-renders the board more than once -- the enemy turns that follow each
 * render again -- and every render builds a fresh overlay.
 */
function flashArea(cells, opts) {
  if (!cells?.length) return;
  // `fire`: the 3D board leaves a scorch mark where it landed.
  state.flash = { cells, at: performance.now(), fire: Boolean(opts?.fire) };
  paintFlash();
  // The 3D board's blast decal (which supersedes the aimed area, as the flash
  // replaces the 2D outline), and the deaths it held back for this moment.
  state.aoe3D = null;
  window.Board3DView?.overlays();
  window.Board3DView?.release();
  window.setTimeout(() => {
    if (!state.flash || performance.now() - state.flash.at < FLASH_MS - 20) return;
    state.flash = null;
    if (state.aimAt === null) clearAoe();
  }, FLASH_MS);
}

/** Draw the fading blast, resuming part-way through rather than restarting. */
function paintFlash() {
  const layer = state.aoeLayer;
  const f = state.flash;
  if (!layer || !f) return;
  const elapsed = performance.now() - f.at;
  if (elapsed >= FLASH_MS) { state.flash = null; return; }

  layer.innerHTML = f.cells.map(i => {
    const b = cellBox(i);
    // A negative delay starts the animation already part-way along, so a
    // re-render picks the fade up where it was instead of flashing again.
    return b ? `<rect class="aoe-flash" style="animation-delay:-${Math.round(elapsed)}ms"`
      + ` x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/>` : '';
  }).join('');
  layer.hidden = false;
}

/**
 * The area of a cast that has only just happened. The engine counts them, so
 * this is exact rather than a guess from reading back through the log -- the
 * damage lines of a Fireball that kills four goblins would bury the entry.
 */
function freshCastArea(v) {
  const a = v.lastArea;
  if (!a || a.seq === state.lastAreaSeq) return null;
  state.lastAreaSeq = a.seq;
  return a.cells;
}

// ----------------------------------------- what happens by itself (D117, D118)
/** Whoever has run in, or been carried along by their own attack, since `was`; null when nobody has. */
const newRuns = (v, was) => (v?.arrived?.runs?.length && JSON.stringify(v.arrived.runs) !== JSON.stringify(was?.arrived?.runs) ? v.arrived : null);

/** Straight after the draw that first shows them where they end up: back to where they start from, until it is played. */
function holdBack(v, was) {
  if (!board3dActive() || reducedMotion() || state.fastForward) return;
  const come = newRuns(v, was), B = window.Board3DView;
  if (come) B.holdAt(come.runs);
  B.expect([...(come?.shots ?? []).map(s => s.targetId), ...(v?.finale && !was?.finale ? v.combatants.filter(c => c.hp <= 0 && was?.combatants?.find(x => x.id === c.id)?.hp > 0).map(c => c.id) : [])]);
}

/**
 * What the turn that just passed brought with it: a boss doing what it marked,
 * reinforcements running in (and whoever was watching for them), something blown up.
 */
async function playHappenings(v, was, logBefore) {
  if (!v || state.fastForward) return;
  const wait = ms => new Promise(r => setTimeout(r, ms)), W = v.map?.width ?? 1;
  const come = newRuns(v, was), fresh = logSince(v, logBefore);
  await playBlasts(v, fresh);
  // Said once as they are marked; the shields on the board say where (D117).
  if ((v.waves ?? []).length > (was?.waves ?? []).length) tick('Incoming reinforcements', 2200);
  const squares = cells => { const xs = cells.map(i => i % W), ys = cells.map(i => Math.floor(i / W)); return [{ x: Math.min(...xs), y: Math.min(...ys), footprint: 1 }, { x: Math.max(...xs), y: Math.max(...ys), footprint: 1 }]; };
  const done = fresh.findIndex(l => l.detail?.omenDone);
  if (done >= 0) {
    const area = freshCastArea(v), who = fresh[done].actor;
    if (!reducedMotion() && area?.length) await frameAndSettle([], squares(area));
    tick(fresh[done].text.trim(), 2200);
    if (come?.boss && !reducedMotion() && board3dActive()) { const ms = window.Board3DView.runIn(come.runs, 0.6); await wait(ms * 0.45); }
    if (area?.length) flashArea(area, { fire: was?.omens?.some(o => / fire/.test(o.damage) && o.casterId === who) });
    const hits = fresh.slice(done).filter(l => l.actor === who && l.detail?.damage > 0 && l.detail?.target);
    if (!reducedMotion()) await Promise.all(hits.map(l => playHit({ actor: v.combatants.find(c => c.id === who), target: v.combatants.find(c => c.id === l.detail.target) ?? {}, hit: true, damage: l.detail.damage })));
    window.Board3DView?.release();
    if (come?.boss) { await wait(250); window.Board3DView?.fallIn(); }
  }
  if (come && !come.boss) {
    if (board3dActive() && !reducedMotion()) {
      const B = window.Board3DView, ends = come.runs.flatMap(r => [r.route[0], r.route[r.route.length - 1]]);
      tick('Reinforcements!', 2200);
      await B.introShot(ends.map(p => ({ ...p, footprint: 1 })));
      await wait(150 + B.runIn(come.runs));
      B.fallIn();
      for (const shot of come.shots ?? []) {
        await playAttack(shot);
        tick(`${called(shot.actorId)} was watching: ${shot.hit ? `${shot.damage} damage` : 'misses'}`, 1400);
      }
      B.release();
      B.introEnd();
    } else tick('Reinforcements!', 2200);
  }
  await playFinale(v, was);
}

/** Whatever went off or came down since `logBefore`, and whoever it caught: none of it shows before it is played. */
function wentOff(v, logBefore) {
  const fresh = logSince(v, logBefore), gone = new Set(fresh.filter(l => l.detail?.broken).map(l => l.detail.object));
  return gone.size ? [...gone, ...fresh.filter(l => gone.has(l.detail?.object) && l.detail.target).map(l => l.detail.target)] : [];
}

/** Kegs, straw, ropes and nets, one after another in the order they went (D120), and what each did to whom. */
async function playBlasts(v, fresh) {
  const went = fresh.filter(l => l.detail?.broken);
  if (!went.length) return;
  const B = window.Board3DView, showing = board3dActive() && !reducedMotion();
  if (showing && went.some(l => l.detail.blast)) await frameAndSettle(null, went.map(l => onBoard(v, l.detail.object)).filter(Boolean).map(squareOf));
  for (const l of went) {
    const o = onBoard(v, l.detail.object);
    if (!o) continue;
    if (showing) await B.boom(o.id, l.detail.at, l.detail.blast, !/snaps/.test(l.text));
    const hits = fresh.filter(x => x.detail?.object === o.id && x.detail.target && x.detail.target !== o.id && x.detail.damage > 0);
    if (showing) await Promise.all(hits.map(x => playHit({ actor: o, target: onBoard(v, x.detail.target) ?? {}, hit: true, damage: x.detail.damage })));
  }
  B?.release(went.map(l => l.detail.object));
}

/** What the party came to blow up goes up. Skipping the enemies' turns does not skip this. */
async function playFinale(v, was) {
  if (v.finale && !was?.finale) {
    freshCastArea(v);
    if (board3dActive() && !reducedMotion()) await window.Board3DView.finale(v.finale);
    else flashArea(v.finale.cells, { fire: true });
    window.Board3DView?.release();
  }
}

/** The route a click is about to commit to, captured before the move is sent. */
function planMove(to) {
  const v = state.view;
  const actor = (v?.combatants ?? []).find(c => c.id === v.activeId);
  if (!actor?.position) return null;
  // The lock's own path (item 4), when `/api/move-preview` has already
  // answered for this exact square -- the normal case, since committing is a
  // second click or a button on an already-locked destination. Falling back
  // to the client's own straightened route only covers the rare double-tap
  // that outraces the fetch; either way this is the same route the arrow is
  // already drawn from, never a third, independently computed one.
  const locked = state.moveLock?.to.x === to.x && state.moveLock?.to.y === to.y ? state.moveLock : null;
  const route = locked?.path?.length ? locked.path : routeTo(v, to.x, to.y);
  if (!route?.length) return null;
  return {
    id: actor.id,
    from: { ...actor.position },
    route,
    cost: locked?.cost ?? state.reachCost.get(to.y * v.map.width + to.x),
  };
}

/**
 * Freeze a mover's token at the square it started from, the instant its new
 * (already-applied) position is on the board -- before a camera pan or a
 * speech-bubble delay gets a chance to paint a frame at the destination.
 *
 * The flash this fixes: `render()` draws straight from the engine's own
 * `position`, which is already the destination (the server resolves a move
 * before anything animates, same as an attack, D52). `walkRoute` used to be
 * the only thing that ever pulled the token back to where it started, via the
 * first frame of its own WAAPI animation -- fine when that runs in the same
 * tick as the render, but `runEnemyTurns` pans the camera and waits on speech
 * first, so the browser had already painted the token sitting at the far end
 * before `walkRoute` ever ran, and *that* paint is the jump back undoes.
 *
 * Called synchronously right after the render that first shows the mover at
 * its new cell, so no frame is ever painted without this offset already on
 * it; `walkRoute` then animates from this same transform (identical maths) to
 * none, so nothing jumps a second time when the real animation takes over.
 */
function presetWalkStart(id, from) {
  if (reducedMotion()) return;
  window.Board3DView?.hold(id, from);
  const v = state.view;
  const who = (v?.combatants ?? []).find(c => c.id === id);
  const token = state.tokenEls?.get(id);
  if (!who?.position || !token) return;
  const fp = who.footprint ?? 1;
  const dest = cellCentre(who.position, fp);
  const start = cellCentre(from, fp);
  if (!dest || !start) return;
  token.style.transform = `translate(${(start.x - dest.x).toFixed(1)}px, ${(start.y - dest.y).toFixed(1)}px)`;
}

/**
 * Slide the token along the route it just took. The server has already applied
 * the move, so the token starts the animation at its destination and is offset
 * backwards to where it came from -- already true on screen when
 * `presetWalkStart` ran first, so this only has to take the same offset over
 * as a real animation rather than snap to it.
 */
async function walkRoute(plan) {
  const v = state.view;
  const who = (v?.combatants ?? []).find(c => c.id === plan.id);
  const token = state.tokenEls.get(plan.id);
  if (!who?.position || !token || reducedMotion()) return;

  // Whatever happens below, a `presetWalkStart` offset never outlives this
  // call: every early return past this point (a degenerate route, nothing to
  // animate) would otherwise leave the token stuck at its start square with
  // no animation left to carry it home.
  try {
    // A move can stop short -- an opportunity attack may drop the mover partway.
    // Animate only as far as it actually got.
    const end = plan.route.findIndex(pt => pt.x === who.position.x && pt.y === who.position.y);
    if (end < 0) return;
    const walked = plan.route.slice(0, end + 1);

    const fp = who.footprint ?? 1;
    // The slim hidden board (3D) has no squares to measure: its points are the
    // squares themselves, which is all the timing below needs -- the 3D board
    // walks its billboard, and the re-anchored token's transform is pinned.
    const pts = [plan.from, ...walked].map(pt => (state.boardSlim ? { x: pt.x, y: pt.y } : cellCentre(pt, fp)));
    if (pts.length < 2 || pts.some(pt => !pt)) return;

    const { segs, total } = polyLength(pts);
    if (!total) return;

    // The arrow stays up for the walk: it is the explanation of the move, and it
    // used to vanish the moment the square was clicked (D52).
    paintRoute(pts, `${plan.cost ?? walked.length * 5} ft`, { cells: [plan.from, ...walked], footprint: fp, side: who.side });

    const dest = pts[pts.length - 1];
    let run = 0;
    const frames = pts.map((pt, i) => {
      if (i) run += segs[i - 1];
      return {
        offset: Math.min(1, run / total),
        transform: `translate(${(pt.x - dest.x).toFixed(1)}px, ${(pt.y - dest.y).toFixed(1)}px)`,
      };
    });

    const sprite = token.querySelector('.sprite');
    state.walking = true;
    setSpriteState(sprite, who, 'walk');
    const grid = $('grid');
    grid.classList.add('moving');
    const restoreZ = token.style.zIndex;
    token.style.zIndex = '6';

    // Roughly a second for a full move, quicker for a step or two. The first
    // frame here is the same offset `presetWalkStart` already painted, so the
    // WAAPI animation picks up exactly where the token already visually sits
    // rather than snapping to it.
    // A figure with legs sets its own pace, or they would blur.
    const duration = window.Board3DView?.walkMs(plan.id, walked.length) ?? Math.min(1100, 260 + 110 * walked.length);
    // The 3D board walks its billboard along the same squares, same timing.
    window.Board3DView?.walk(plan.id, [plan.from, ...walked], duration);
    try {
      const anim = token.animate(frames, { duration, easing: 'ease-in-out' });
      // Bounded for the same reason the attack animations are (D52): a hidden tab
      // stops advancing animations and `finished` never settles, which would park
      // this await forever rather than lose a frame. Milder here than in the enemy
      // loop -- it stalls one move, which the player just asked for -- but the
      // same defect.
      await (window.Strike?.settle?.(anim, duration) ?? anim.finished);
    } catch { /* the grid was rebuilt under us; the token is already in place */ }

    token.style.zIndex = restoreZ;
    grid.classList.remove('moving');
    state.walking = false;
    clearRoute();
    setSpriteState(sprite, who, who.hp <= 0 ? 'die' : 'idle');
  } finally {
    // The animation's own last frame is this same "no offset", so clearing it
    // here is a no-op on the happy path; it only matters on an early return,
    // where the WAAPI animation never ran to carry the preset off.
    token.style.transform = '';
  }
}

;
// --- app/log.js
/** One line of the log. The dice behind it (D3) show when it is tapped. */
function makeLogEntry(entry) {
  const div = document.createElement('div');
  div.className = `entry ${entry.kind}`;
  div.textContent = noSquares(entry.text.trim());
  if (entry.roll) {
    const span = document.createElement('span');
    span.className = 'roll';
    const mods = entry.roll.modifiers.reduce((s, m) => s + m.value, 0);
    span.textContent = ` d20 ${entry.roll.rolls.join('/')}${mods ? (mods > 0 ? ` + ${mods}` : ` − ${-mods}`) : ''} = ${entry.roll.total}`;
    div.appendChild(span);
    div.onclick = () => div.classList.toggle('open');
  }
  return div;
}

/** Not everything the engine writes down is news: the order is on screen, a turn ending says nothing that the next one starting does not, and the computer player's reasons are for bug reports. */
const worthSaying = e => e.kind !== 'initiative' && !e.detail?.quiet && !(e.kind === 'end' && e.text.endsWith("'s turn ends."));

/** "moves 30 ft to (7, 5)": nobody at the table counts squares from the corner. */
const noSquares = text => text.replace(/\s+(?:to|at|from)\s+\(\d+,\s*\d+\)/g, '');

/** The same line, short enough for the top of the board: no sums, no squares, no full names. */
function plainLine(text) {
  let s = noSquares(text.trim()).replace(/\s*\([^()]*\d[^()]*\)/g, '').replace(/\s*\[[^\]]*\]/g, '');
  for (const c of state.view?.combatants ?? []) if (c.name !== boardName(c)) s = s.split(c.name).join(boardName(c));
  return s;
}

/**
 * The log, newest first, added to rather than rebuilt (D64): a log only ever
 * grows, and rebuilding it was the most expensive thing in a render. A new
 * line goes in at the top, so nothing has to be scrolled or measured to keep
 * the latest one in sight. `state.loggedCount` is how many entries have been
 * dealt with; a log shorter than that is a new fight, and starts it over.
 */
function renderLog(v) {
  const log = $('log');
  const entries = v.log ?? [];
  const afresh = entries.length < (state.loggedCount ?? 0) || !log.childElementCount;
  if (afresh) {
    log.textContent = '';
    state.loggedCount = 0;
  }
  const frag = document.createDocumentFragment();
  let last = null;
  for (let i = state.loggedCount ?? 0; i < entries.length; i++) {
    if (!worthSaying(entries[i])) continue;
    last = entries[i];
    frag.prepend(makeLogEntry(last));
  }
  state.loggedCount = entries.length;
  if (!frag.childElementCount) return;      // nothing new: no layout touched
  log.prepend(frag);
  if (last.kind !== 'turn') tick(plainLine(last.text));
}

/**
 * What is currently on the ground. Hovering a chip lights its squares up, which
 * is the quickest way to answer "where is that Web again?".
 */
function renderZones(v) {
  const box = $('zones');
  const zones = v.zones ?? [];
  // Shown only when there is something to say (the workspace layout, stage 2):
  // the panel is cramped enough now that "Nothing lingering" earns no room.
  box.hidden = zones.length === 0;
  if (!zones.length) { box.innerHTML = ''; return; }
  box.innerHTML = '';
  for (const z of zones) {
    const row = document.createElement('div');
    row.className = `zone-chip ${z.side}`;
    row.innerHTML = `<strong>${esc(z.burning ? 'Fire' : z.rubble ? 'Fallen rock' : z.spell)}</strong>
      <span class="who ellipsis">${esc(z.burning || z.rubble ? 'on the ground' : z.casterName)}</span>
      <span class="left">${z.concentration ? 'conc.' : `${z.roundsLeft}r`}</span>`;
    if (!z.ongoingEffect && !z.thing) {
      const flag = document.createElement('span');
      flag.className = 'flag';
      flag.textContent = '!';
      flag.title = describeZone(z);
      row.appendChild(flag);
    } else {
      const live = document.createElement('span');
      live.className = 'live';
      live.textContent = '●';
      live.title = describeZone(z);
      row.appendChild(live);
    }
    row.title = describeZone(z);
    row.onmouseenter = () => { if (!state.aiming) drawAoe({ cells: z.cells, caught: [], lingers: 0 }); };
    row.onmouseleave = () => { if (!state.aiming) clearAoe(); };
    box.appendChild(row);
  }
}

;
// --- app/workspace.js
function renderChain(v) {
  const box = $('chain');
  const r = v.run;
  if (!r) { box.innerHTML = ''; return; }
  box.innerHTML = '';
  for (const p of r.plans) {
    const li = document.createElement('li');
    li.className = `chain-item ${p.state}`;
    li.innerHTML = `<span class="mark"></span><span class="label">${esc(p.label)}</span>`;
    li.title = `${p.enemies} — ${p.mapKey}`;
    box.appendChild(li);
  }
}

// ------------------------------------------------------- objective tracker (D86)
/**
 * The goal of a fight that has one of its own: "Hold the fort · 3/5 rounds",
 * from `view.objectives` and never re-derived. Absent entirely, not merely
 * empty, for a fight that is only about winning.
 */
function trackerLine(objectives) {
  const victory = (objectives ?? []).filter(o => o.kind === 'victory');
  if (!victory.length) return null;
  return victory.map(o => (o.progress ? `${o.text} · ${o.progress}` : o.text)).join(' / ');
}

function renderTracker(v) {
  const line = trackerLine(v.objectives);
  $('objTracker').hidden = !line;
  $('objTracker').textContent = line ?? '';
}
$('objTracker').onclick = () => openOverlay('goals');

// ------------------------------------------------------------- between fights
/** A fight is in progress when there is an encounter and it has not been decided yet. */
const fightInProgress = v => Boolean(v?.map && !v.over);

function prebattleOpen() { return !$('prebattle').hidden; }

function openPrebattle() {
  $('prebattle').hidden = false;
  if (state.view) renderPrebattleStatus(state.view);
}
$('pbClose').innerHTML = Icon.back;
$('pbClose').onclick = () => { if (fightInProgress(state.view)) { closePrebattle(); render(); } else window.Adventure.title(); };

/** Returns whether it was open. */
function closePrebattle() {
  const was = prebattleOpen();
  $('prebattle').hidden = true;
  return was;
}

/**
 * The pre-battle screen's status card (the workspace layout, stage 2): what
 * `#interlude` used to show between encounters, plus a "Continue battle"
 * button when a fight is already running -- the screen can be opened from
 * the menu mid-fight, not only between them.
 */
function renderPrebattleStatus(v) {
  const body = $('pbStatusBody');
  const actions = $('pbStatusActions');

  if (fightInProgress(v)) {
    body.innerHTML = `<div class="interlude-head">Fight in progress</div>
      <div class="muted">${esc(v.map?.name ?? '')}</div>`;
    actions.innerHTML = '';
    const go = document.createElement('button');
    go.className = 'primary';
    go.textContent = 'Continue battle';
    go.onclick = async () => { closePrebattle(); await runEnemyTurns(); render(); };
    actions.appendChild(go);
    return;
  }

  const r = v.run;
  if (!r) { body.innerHTML = ''; actions.innerHTML = ''; return; }
  const done = r.finished;
  const won = r.lastOutcome?.winner === 'party';

  body.innerHTML = `
    <div class="interlude-head">${
      done
        ? (r.cleared === r.total ? 'The run is complete.' : 'The run ends here.')
        : r.lastOutcome
          ? (won ? 'Encounter cleared.' : 'The party falls.')
          : 'Ready to begin.'
    }</div>
    <div class="muted">${r.cleared}/${r.total} encounters cleared · ${r.rests.short} short and ${r.rests.long} long rests</div>`;

  actions.innerHTML = '';
  if (!done) {
    for (const [label, kind, title] of [
      ['Short rest', 'short', 'Spend hit dice to heal'],
      ['Long rest', 'long', 'Full hit points, spell slots and half your hit dice back'],
    ]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.title = title;
      b.onclick = () => rest(kind);
      actions.appendChild(b);
    }
    const go = document.createElement('button');
    go.className = 'primary';
    go.textContent = r.lastOutcome ? 'Next encounter' : 'Begin';
    go.onclick = async () => { closePrebattle(); await nextEncounter(); };
    actions.appendChild(go);
  } else {
    const again = document.createElement('button');
    again.className = 'primary';
    again.textContent = 'New run';
    again.onclick = () => $('newRun').click();
    actions.appendChild(again);
  }
}

/**
 * The pre-battle screen opens by itself only where there is no board to show;
 * after a fight the card's Continue opens it (`onward`). A campaign has
 * screens of its own (D98).
 */
function renderPrebattle(v) {
  renderPrebattleStatus(v);
  if (!v.phase && !v.map && v.run?.betweenEncounters && !prebattleOpen()) openPrebattle();
}

async function rest(kind) {
  state.busy = true;
  try {
    const res = await api('/api/run/rest', { kind });
    state.view = { ...state.view, run: res.run };
    render();
    const box = $('restLog');
    if (box) box.innerHTML = res.rest.lines.map(l => `<div>${esc(l)}</div>`).join('');
  } catch (err) {
    showToast(`Error: ${err.message}`);
  } finally {
    state.busy = false;
  }
}

/**
 * What every battle-entry path shares once a fresh encounter's view is in
 * hand (D85): everybody runs in to their places (D115), then play its scripted intro, if it has one and the setting has not
 * turned them off, then step the enemies -- in that order, so an enemy turn
 * always waits for the intro exactly the way it already waits for the
 * pre-battle screen. A no-op past the intro for the 24-and-counting fights
 * with no `scenario.intro`, since `view.intro` is `[]` for them.
 */
async function beginBattle() {
  await playRunIn(state.view);
  if (state.view?.intro?.length) await playIntro(state.view.intro);
  // Before anybody acts, whoever is Alert may change places with a friend (D129).
  for (let ask; (ask = state.view?.trades?.[0]);) {
    const choice = await openReactionPrompt({ kind: 'trade', reactorName: ask.name, at: ask.at, with: ask.with });
    state.view = await api('/api/act', { type: 'trade', who: ask.id, ...(choice === 'decline' ? {} : { withId: choice }) });
    render();
  }
  await runEnemyTurns();
}

async function nextEncounter() {
  state.busy = true;
  try {
    forgetTokenState();
    state.view = await api('/api/run/next', {});
    render();
    // A run can come back from `/api/run/next` with no encounter at all --
    // observed when a party too battered to field survives to "the next
    // encounter" and the campaign ends the run instead of starting it.
    // Nothing to step through then; asking for an AI step anyway is the
    // "Error: no encounter" this guards against.
    if (state.view?.map) await beginBattle();
  } catch (err) {
    showToast(`Error: ${err.message}`);
  } finally {
    state.busy = false;
    render();
  }
}

// -------------------------------------------------------------- party panel
function renderParty(v) {
  const box = $('party');
  const members = v.run?.party ?? [];
  box.innerHTML = '';

  for (const c of members) {
    const dead = c.deathSaves?.dead;
    const div = document.createElement('div');
    div.className = `member${dead ? ' dead' : ''}${c.id === v.activeId ? ' active' : ''}`;
    div.onclick = () => openSheetFor(c);

    const slots = c.slots
      ? `<div class="slots">${c.slots.map((n, i) => !c.maxSlots?.[i] ? '' :
          `<span class="slot-group" title="level ${i + 1}">${
            '●'.repeat(n)}${'○'.repeat((c.maxSlots?.[i] ?? 0) - n)}</span>`).join(' ')}</div>`
      : '';
    const hd = c.hitDice
      ? `<span class="tag" title="hit dice">${c.hitDice.total - c.hitDice.spent}/${c.hitDice.total} HD</span>`
      : '';

    div.innerHTML = `
      <div class="member-top">
        <span class="ellipsis">${esc(c.name)}</span>
        <span class="member-hp">${dead ? 'dead' : `${Math.max(0, c.hp)}/${c.maxHp}`}</span>
      </div>
      <span class="hp-bar ${healthClass(dead ? 0 : c.hp, c.maxHp)}"><i style="width:${dead ? 0 : Math.max(0, 100 * c.hp / c.maxHp)}%"></i></span>
      <div class="member-tags">
        ${hd}
        ${c.concentration ? `<span class="tag conc" title="concentrating">${esc(c.concentration)}</span>` : ''}
        ${(c.boons ?? []).map(b => `<span class="tag boon">${esc(b)}</span>`).join('')}
        ${c.conditionText ? `<span class="tag cond">${esc(c.conditionText)}</span>` : ''}
        ${c.deathSaves && !dead ? `<span class="tag death">death ${c.deathSaves.successes}✓ ${c.deathSaves.failures}✗</span>` : ''}
      </div>
      ${slots}`;

    // A caster's way into the spellbook (D62). Only a caster gets one: a
    // fighter opening an empty book would be a dead end with no explanation.
    if (c.slots || c.maxSlots) {
      const open = document.createElement('button');
      open.className = 'ghost-btn sb2-open-btn';
      open.textContent = 'Spellbook';
      open.title = `Prepare ${c.name}'s spells`;
      open.onclick = e => {
        e.stopPropagation();          // the card itself selects the token
        window.Spellbook?.open(c.characterKey, {
          onError: msg => showToast(msg),
          // The roster changed on disk; pull the view again so the slot pips
          // and the spell list agree with what was just prepared.
          onSaved: async () => { state.view = await api('/api/state'); render(); },
        });
      };
      div.appendChild(open);
    }

    box.appendChild(div);
  }
}

/**
 * A refusal or a one-off message: "Out of reach: 10 ft", "Copied.", "Error: …".
 * It goes by itself after about three seconds.
 */
let toastTimer = null;
function showToast(text) {
  const el = $('toast');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
}

;
// --- app/workspace-menu.js
// ---------------------------------------------------------- map picker (D35)
// The campaign's fights are pinned to their own maps, so a map you have just
// painted has no way in. Picking one here starts a one-off skirmish on it: a
// single encounter, so it ends cleanly instead of rolling into the gauntlet.

/**
 * The skirmish pickers: any single encounter, on any map (D53).
 *
 * Two controls rather than one, because the map and the fight are separable:
 * an encounter carries the map it was designed for, and the map select is an
 * override for trying it somewhere else. Set the map first if you want one;
 * choosing an encounter starts it.
 *
 * This replaces picking a map and always getting the same four goblins, which
 * meant the only way to reach the fifth fight of the campaign was to win the
 * first four.
 */
async function buildSkirmishPickers() {
  const maps = $('mapPick');
  const encs = $('encPick');
  try {
    state.maps = await api('/api/maps');
    state.encounters = await api('/api/encounters');
    state.rosters = (await api('/api/rosters')).rosters ?? [];
    if (window.Bubble) Bubble.load(await api('/api/dialogue'));
  } catch {
    maps.hidden = true;                       // no picker rather than a broken one
    encs.hidden = true;
    return;
  }

  maps.innerHTML = '<option value="">Map: as designed</option>' + state.maps.filter(m => !m.retired)
    .map(m => `<option value="${esc(m.key)}">${esc(m.name)}${m.backdrop ? ' ▦' : ''}</option>`)
    .join('');
  maps.value = '';

  // Grouped by the party they were built for, so a level 10 fight is not picked
  // by accident with the level 5 party. `hidden` (D80) keeps a scenario-bearing
  // test fixture out of the picker without a separate catalogue.
  const visible = state.encounters.filter(e => !e.hidden);
  const levels = [...new Set(visible.map(e => e.level))].sort((a, b) => a - b);
  encs.innerHTML = '<option value="">Play an encounter…</option>' + levels.map(lv => {
    const group = visible.filter(e => e.level === lv);
    // Name the party that will be fielded, so the tier is not a surprise (D65).
    const roster = (state.rosters ?? []).find(r => r.level === lv);
    const who = roster ? ` · ${roster.name}` : '';
    return `<option disabled>── for a level ${lv} party${who} ──</option>` + group.map(e =>
      `<option value="${esc(e.key)}">${esc(e.name)} · ${esc(e.difficulty)}${
        e.art === false ? ' · placeholder art' : ''}</option>`).join('');
  }).join('');
  encs.value = '';
}

/**
 * Play one encounter on its own, outside the campaign (D53).
 *
 * A run of exactly one fight: the campaign machinery is untouched, so "New run"
 * still goes back to the gauntlet. `mapOverride` plays the same enemies
 * somewhere else, which is the quickest way to see how much a fight owes to its
 * ground.
 */
/**
 * The roster key for an encounter's tier (D65).
 *
 * The catalogue's eight level-10 fights were written for a party the bundle
 * did not have, so picking one fielded the level-5 four against a Troll. The
 * server offers one roster per tier; this picks the highest one the encounter
 * has earned, and falls back to whatever exists if the naming ever changes.
 */
function rosterForLevel(level) {
  const want = `level-${level}`;
  const have = (state.rosters ?? []).map(r => r.key);
  if (have.includes(want)) return want;
  // Nearest tier at or below the encounter's own.
  const below = (state.rosters ?? [])
    .filter(r => (r.level ?? 0) <= level)
    .sort((a, b) => (b.level ?? 0) - (a.level ?? 0))[0];
  return below?.key;
}

async function playEncounter(key, mapOverride) {
  const entry = state.encounters?.find(e => e.key === key);
  if (!entry) return;
  const mapKey = mapOverride ?? entry.map;
  const mapName = state.maps?.find(m => m.key === mapKey)?.name ?? mapKey;

  state.busy = true;
  let failed = null;
  try {
    forgetTokenState();
    closePrebattle();          // whether opened from the menu, or bypassed by ?map=
    state.view = await api('/api/run/new', {
      seed: Number($('seed').value),
      // D80: a scenario is validated against the map it was authored for, so
      // it only rides along when that map is the one actually being played
      // (a map override picks a different fight entirely).
      plans: [{
        key: entry.key, mapKey, enemies: entry.enemies, label: entry.name,
        scenario: mapOverride ? undefined : entry.scenario,
      }],
      // The party the encounter was written for (D65). Picking a level-10
      // fight used to field the level-5 four, which is not a fight.
      roster: rosterForLevel(entry.level),
    });
    state.inspectId = null;
    render();
    await beginBattle();
  } catch (err) {
    failed = err.message;
  } finally {
    state.busy = false;
    render();
    $('encPick').value = '';
    if (failed) showToast(`Could not start ${entry.name}: ${failed}`);
  }
}

/**
 * A button that asks twice before abandoning a fight in progress (the
 * owner's decision 5: starting a new run or a single encounter mid-fight
 * needs a click-again confirmation). Outside a fight it fires at once.
 */
function withConfirm(btn, action, warnText = 'Abandon this fight?') {
  const original = btn.textContent;
  let timer = null;
  const disarm = () => { clearTimeout(timer); timer = null; btn.textContent = original; };
  btn.onclick = () => {
    if (fightInProgress(state.view) && !timer) {
      btn.textContent = warnText;
      timer = setTimeout(disarm, 4000);
      return;
    }
    disarm();
    action();
  };
}

async function doNewRun() {
  state.busy = true;
  try {
    forgetTokenState();
    closePrebattle();
    state.view = await api('/api/run/new', { seed: Number($('seed').value) });
    state.inspectId = null;
    render();
    await beginBattle();
  } catch (err) {
    showToast(`Error: ${err.message}`);
  } finally {
    state.busy = false;
    render();
  }
}
withConfirm($('newRun'), doNewRun);

// The play button itself needs the confirm-guard, not playEncounter -- the
// editor's "test in game" path (skirmish, below) calls playEncounter directly
// and goes straight into the battle, exactly as it does today.
withConfirm($('playEncBtn'), () => {
  const key = $('encPick').value;
  if (!key) { showToast('Pick an encounter first.'); return; }
  playEncounter(key, $('mapPick').value || null);
});

/**
 * Save the run to a file. Reused by the menu's button and the pre-battle
 * screen's.
 *
 * A claude.ai Artifact blocks a script-driven download (the `a.click()`
 * below silently does nothing there), so the file download is offered
 * alongside a copy-to-clipboard/paste-to-load path that works everywhere --
 * `openTextDlg` below is what makes that fallback reachable.
 */
async function saveRunToFile() {
  const save = await api('/api/run/save');
  const text = JSON.stringify(save.data, null, 1);
  try {
    const blob = new Blob([text], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = save.filename;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(`Saved ${save.filename}. If nothing downloaded, use "Copy to clipboard" below.`);
  } catch { /* still offered as text below */ }
  openTextDlg({
    title: 'Save run',
    hint: `${save.filename} -- copy this if the download did not save, or to paste into Load run elsewhere.`,
    value: text,
    readOnly: true,
    actions: [copyAction(text), { label: 'Close', onClick: closeTextDlg }],
  });
}
const triggerLoadRun = () => $('loadFile').click();

/** Load a run from pasted text, the same path a file's contents take. */
async function loadRunFromText(text, sourceLabel) {
  try {
    const data = JSON.parse(text);
    forgetTokenState();
    closePrebattle();
    closeTextDlg();
    state.view = await api('/api/run/load', { data });
    render();
    showToast(`Loaded ${sourceLabel}.`);
  } catch (err) {
    showToast(`Could not load: ${err.message}`);
  }
}

/** Load run: a file picker, or -- always available -- a pasted save. */
function openLoadRunDlg() {
  openTextDlg({
    title: 'Load run',
    hint: 'Paste a saved run below, or use "Choose file" instead.',
    value: '',
    readOnly: false,
    actions: [
      { label: 'Choose file…', onClick: () => { closeTextDlg(); triggerLoadRun(); } },
      { label: 'Load', primary: true, onClick: area => loadRunFromText(area.value, 'the pasted save') },
    ],
  });
}

$('pbSaveRun').onclick = saveRunToFile;
$('pbLoadRun').onclick = openLoadRunDlg;
$('loadFile').onchange = async ev => {
  const file = ev.target.files?.[0];
  if (!file) return;
  try {
    await loadRunFromText(await file.text(), file.name);
  } finally {
    ev.target.value = '';
  }
};

/**
 * "Save & test in game" in the editor arrives here as a bare map key: it
 * wants that map on screen with something to fight, not a particular
 * encounter. `skirmish` was called at boot but never defined; this wires it
 * to the same one-off-encounter path the pickers use, standing the first
 * catalogue entry in for "whatever's around" and overriding where it plays.
 */
async function skirmish(mapKey) {
  const entry = state.encounters?.[0];
  if (!entry) { showToast(`No encounter catalogue available to test ${mapKey} with.`); return; }
  await playEncounter(entry.key, mapKey);
}

// Music (D60). Off until asked for: a browser suspends any AudioContext built
// without a gesture, and music nobody chose is an ambush.
function paintMusicBtn(on) {
  const btn = $('musicBtn');
  if (!btn) return;
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.querySelector('small').textContent = on ? 'On' : 'Off';
}
$('musicBtn').onclick = async () => {
  if (!window.Music) return;
  if (window.Music.isOn()) {
    window.Music.disable();
    paintMusicBtn(false);
    try { localStorage.setItem('sim-music', 'off'); } catch {}
    return;
  }
  const started = await window.Music.enable();
  paintMusicBtn(true);
  try { localStorage.setItem('sim-music', 'on'); } catch {}
  if (!started) showToast('The browser is holding the audio back; click once more.');
};
paintMusicBtn(false);

// ------------------------------------------------------------ menu, dialogs
// The menu is one of the cards (card.js); these are what its buttons do.
// A tap on the board while it is up closes it and does nothing else (B16): it
// is caught on the way down, before the board can take it for a square.
for (const type of ['pointerdown', 'pointerup', 'click']) {
  $('field').addEventListener(type, ev => {
    const open = ['menu', 'help'].includes(state.overlay);
    if (type === 'pointerdown') state.menuTap = open;
    if (!state.menuTap) return;
    ev.stopPropagation();
    ev.preventDefault();
    if (type === 'click') { state.menuTap = false; if (open) { state.overlay = null; render(); } }
  }, true);
}
$('menuLog').onclick = () => openOverlay('log');
$('menuHelp').onclick = () => openOverlay('help');
$('menuTitle').onclick = () => { if (state.busy) { showToast('Wait for your turn.'); return; } putAway(); window.Adventure.title(); };
$('menuRunParty').onclick = () => { putAway(); render(); openPrebattle(); };

/** The whole of what a new player is told: what the hands do, and the three shapes. */
$('howTo').innerHTML = [
  'Tap a square to move there', 'Tap an enemy to attack them', 'Nothing happens until you press the gold button',
  'Hold a spell, a weapon or a creature to read about it', 'Drag to look around; pinch or scroll to zoom',
  `${Icon.pip.action(true)} Action`, `${Icon.pip.bonus(true)} Bonus action`, `${Icon.pip.reaction(true)} Reaction`,
].map(t => `<li>${t}</li>`).join('');

/**
 * One reusable dialog (D-web) for everything that is "show or collect a
 * block of text": Save run's clipboard fallback, Load run's paste path, the
 * bug report, and About. `actions` is a list of `{ label, primary?, onClick(area) }`.
 */
function closeTextDlg() {
  const dlg = $('textDlg');
  if (dlg.hidden) return false;
  dlg.hidden = true;
  $('scrim').hidden = true;
  return true;
}
$('textDlgClose').onclick = closeTextDlg;      // B5: it had no handler at all
function openTextDlg({ title, hint, value = '', readOnly = false, actions = [] }) {
  $('textDlgTitle').textContent = title;
  $('textDlgHint').textContent = hint ?? '';
  const area = $('textDlgArea');
  area.hidden = false;
  area.value = value;
  area.readOnly = readOnly;
  const box = $('textDlgActions');
  box.innerHTML = '';
  for (const a of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = a.primary ? 'primary' : 'ghost-btn';
    btn.textContent = a.label;
    btn.onclick = () => a.onClick(area);
    box.append(btn);
  }
  $('textDlg').hidden = false;
  $('scrim').hidden = false;
  if (readOnly) { area.focus(); area.select(); }
  else area.focus();
}

/**
 * A "Copy to clipboard" action shared by Save run and the bug report.
 *
 * `navigator.clipboard.writeText` needs a secure context and can still
 * reject (an Artifact's sandbox, a denied permission); the fallback is the
 * dialog's own textarea, already showing the text and already selected, so
 * the platform's own copy shortcut always works even when the API does not.
 */
function copyAction(text) {
  return {
    label: 'Copy to clipboard',
    primary: true,
    onClick: async area => {
      try {
        await navigator.clipboard.writeText(text);
        showToast('Copied to clipboard.');
      } catch {
        area.focus();
        area.select();
        showToast('Could not use the clipboard directly -- the text is selected; copy it with your usual shortcut.');
      }
    },
  };
}

$('menuAbout').onclick = () => {
  const stamp = window.SIM_BUILD ? `Build ${window.SIM_BUILD.sha} · ${window.SIM_BUILD.date}` : null;
  openTextDlg({
    title: 'About',
    hint: [ATTRIBUTION_TEXT, stamp].filter(Boolean).join('\n\n'),
    value: '',
    readOnly: true,
    actions: [{ label: 'Close', onClick: closeTextDlg }],
  });
  // Nothing to show in the textarea itself for this one; hide it rather than
  // present an empty box.
  $('textDlgArea').hidden = true;
};

/**
 * The seed, the run and the last ~60 log lines as one block (D15: the engine
 * is seeded and deterministic, so this is enough for a reviewer's fight to be
 * replayed exactly).
 */
async function buildBugReport() {
  const save = await api('/api/run/save');
  const log = (state.view?.log ?? []).slice(-60).map(l => l.text).join('\n');
  return [
    `Seed: ${save.data?.seed ?? 'unknown'}`,
    `Build: ${window.SIM_BUILD ? `${window.SIM_BUILD.sha} (${window.SIM_BUILD.date})` : 'development'}`,
    '',
    '--- run ---',
    JSON.stringify(save.data, null, 1),
    '',
    '--- last log lines ---',
    log,
  ].join('\n');
}
$('menuBugReport').onclick = async () => {
  const text = await buildBugReport();
  $('textDlgArea').hidden = false;
  openTextDlg({
    title: 'Copy bug report',
    hint: 'The seed, the run and the recent log -- enough to replay this exact fight.',
    value: text,
    readOnly: true,
    actions: [copyAction(text), { label: 'Close', onClick: closeTextDlg }],
  });
};

$('scrim').onclick = closeTextDlg;

// ------------------------------------------------------- reaction mode (D75)
/** Ask (the default), Auto or Off: whether Shield and Counterspell stop to ask when they would change the outcome. */
const REACTION_MODES = { ask: 'Ask me', auto: 'By themselves', off: 'Never' };

function setReactionMode(mode) {
  state.reactionMode = mode;
  try { localStorage.setItem('sim-reaction-mode', mode); } catch {}
  keepReactionHabits();
}

/** Saves what was settled one by one, and says on the button how many there are. */
function keepReactionHabits() {
  const n = Object.keys(state.reactionHabits).length;
  try { localStorage.setItem('sim-reaction-habits', JSON.stringify(state.reactionHabits)); } catch {}
  $('reactionModeBtn').querySelector('small').textContent = (REACTION_MODES[state.reactionMode] ?? REACTION_MODES.ask) + (n ? ` · ${n} set, tap to clear` : '');
}
$('reactionModeBtn').onclick = () => {
  // What was settled one by one is cleared first.
  if (Object.keys(state.reactionHabits).length) { state.reactionHabits = {}; keepReactionHabits(); return; }
  const all = Object.keys(REACTION_MODES);
  setReactionMode(all[(all.indexOf(state.reactionMode) + 1) % all.length]);
};
setReactionMode(state.reactionMode);

/**
 * The log is one element, `#logBody`: it stands in the card, or, on a very wide
 * screen, stays open in the margin. Moved rather than drawn twice, so
 * `renderLog` always adds to the same one.
 */
const phoneMQ = window.matchMedia('(max-width: 720px)');
const ultrawideMQ = window.matchMedia('(min-width: 2200px)');
function relocateLog() {
  const body = $('logBody'), wide = ultrawideMQ.matches;
  if (wide) $('logCol').append(body); else $('cardBody').after(body);
  body.hidden = !wide;
  $('menuLog').hidden = wide;
  if (wide && state.overlay === 'log') state.overlay = null;
  if (state.view) renderCard();
}
ultrawideMQ.addEventListener('change', relocateLog);

/**
 * One step back, for Escape and the phone's Back: whatever lies over the fight
 * first, then the card (`closeCard`). Nothing it undoes was ever spent.
 */
function closeTopLayer() {
  if (closeTextDlg()) return true;
  if (window.CharacterSheet?.isOpen?.()) { window.CharacterSheet.close(); return true; }
  if (window.Spellbook?.isOpen()) { window.Spellbook.close(); return true; }
  if (window.Adventure?.back()) return true;
  if (prebattleOpen()) { $('pbClose').onclick(); return true; }
  return closeCard();
}

;
// --- app/spells.js
/**
 * What the chosen spell and slot come to, read off the view and never worked
 * out here. The list, the aim and the text are the card's (card.js).
 */

/** "20-ft sphere", from already-structured data the server sent -- formatting, not a rule. */
function areaLabel(area) {
  if (!area) return null;
  const n = area.size ?? area.length ?? 0;
  return area.shape === 'around' ? `within ${n} ft` : `${n} ft ${area.shape}`;
}

/** The slot level in effect for the spell currently inspected or aimed. */
function effectiveCastAt(s) {
  if (!s) return null;
  if (state.spellSlot !== null && (s.slotOptions ?? []).some(o => o.level === state.spellSlot)) return state.spellSlot;
  return s.castAt;
}

/**
 * How many creatures this spell may pick at the slot currently in effect
 * (D-multi-target): per-slot when it has slot options (Bless at L2 blesses
 * four, not three), else the flat count a cantrip or a fixed spell carries.
 */
function multiTargetCount(s) {
  if (!s) return 1;
  const opt = (s.slotOptions ?? []).find(o => o.level === effectiveCastAt(s));
  const more = (s.alters ?? []).filter(x => altered(x.name)).reduce((n, x) => n + (x.raises ?? 0), 0);
  return (opt?.targets ?? s.targetCount ?? 1) + more;
}

/** Whether the aimed spell is altered this way; the entry is the name, and a damage type after it where one is picked. */
const altered = name => state.aiming && state.alters.some(x => x.split('/')[0] === name);

/** Adds a way to alter the aimed spell, or takes it off. One past what goes together takes the last one's place. */
function pickAlter(entry) {
  const s = state.aiming, name = entry.split('/')[0], x = s?.alters?.find(y => y.name === name), v = state.view;
  if (!x || state.busy) return;
  const on = state.alters.includes(entry) || (altered(name) && !entry.includes('/'));
  if (on && s.fast === name) { showToast('The action is spent: it has to be a Bonus Action'); return; }
  let rest = state.alters.filter(y => y.split('/')[0] !== name);
  if (!on) {
    const it = y => s.alters.find(z => z.name === y.split('/')[0]), cost = y => (it(y).pool === x.pool ? it(y).cost : 0), alone = y => !it(y).beside && it(y).of === x.of;
    if (!x.beside) while (rest.filter(alone).length >= v.alters.limit) {
      const drop = rest.find(y => alone(y) && y !== s.fast);
      if (!drop) { showToast('One to a spell'); return; }
      rest = rest.filter(y => y !== drop);
    }
    if (x.pool && rest.reduce((n, y) => n + cost(y), x.cost) > x.left) { showToast(`Not enough ${x.pool}`); return; }
    rest.push(x.types && !entry.includes('/') ? `${name}/${x.types[0]}` : entry);
  }
  state.alters = rest;
  refreshAim();
}

/** What the aim shows was asked about another version of the spell: ask again. */
function refreshAim() {
  const at = state.aimLock?.at, s = state.aiming, many = isMultiTargetSpell(s);
  // One more target makes a pick into the first of several, and the other way round.
  if (many && state.aimLock?.targetId) { state.aimTargets = [state.aimLock.targetId]; state.aimLock = null; }
  if (!many && s.needsTarget !== 'self' && state.aimTargets?.length) { state.aimLock = { targetId: state.aimTargets[0] }; state.aimTargets = []; }
  state.spellPreviewKey = null;
  state.aimCache = new Map();
  state.aimTargets = (state.aimTargets ?? []).slice(0, multiTargetCount(s));
  render();
  if (at) previewAoeAt(at.x, at.y).then(area => {
    // A shorter range may not reach there any more.
    if (area?.inRange === false && state.aiming === s) { state.aimLock = null; clearAoe(); }
    if (state.aiming === s) redraw();
  });
  if (s.selfCentred) previewAura(s);
  ensureSpellPreview();
}

/** Whether this spell is aimed by tapping up to N creatures rather than one. */
function isMultiTargetSpell(s) {
  return Boolean(s) && !s.area
    && (s.needsTarget === 'ally' || s.needsTarget === 'creature' || s.needsTarget === 'any')
    && multiTargetCount(s) > 1;
}

function setSpellSlot(level) {
  state.spellSlot = level;
  state.spellPreviewKey = null;         // the chosen level changed: refetch odds
  // A lower slot can allow fewer targets than were already picked at a higher
  // one (D-multi-target): trim rather than leave a selection the new level
  // cannot legally cast.
  if (state.aiming && (state.aimTargets ?? []).length > multiTargetCount(state.aiming)) {
    state.aimTargets = state.aimTargets.slice(0, multiTargetCount(state.aiming));
  }
  render();
  ensureSpellPreview();
}

/** Odds for one creature at the currently aimed spell and slot (D52). */
function spellOdds(targetId) {
  return (state.spellPreview ?? []).find(t => t.targetId === targetId) ?? null;
}

;
// --- app/turn.js
/**
 * What the acting player is choosing: a move, a spell's aim, a target. Each is
 * a preview until its button on the card is pressed (D69, D105): these
 * functions set and clear the state, and `renderCard` (card.js) shows it.
 */

// ------------------------------------------------------------- reactions
/**
 * A log entry is a reaction exactly when the engine marked it so: a Shield cast
 * carries `detail.shield`, a Counterspell `detail.counterspell`, and an
 * opportunity attack is its own `kind`.
 */
const isReactionEntry = entry =>
  entry.kind === 'opportunity' || Boolean(entry.detail?.shield) || Boolean(entry.detail?.counterspell);

/** One reaction in a few words, for the line at the top of the board. */
function reactionText(entry) {
  const d = entry.detail ?? {}, who = called(entry.actor) || entry.actorName;
  if (d.shield) return `${who} blocks it with Shield`;
  if (d.counterspell) return d.countered ? `${who} stops ${d.spell}` : `${who} fails to stop ${d.spell}`;
  return `${who} strikes ${called(d.target) || 'back'}: ${d.hit ? `${d.damage} damage` : 'miss'}`;
}

/** Whatever reactions a batch of fresh log entries holds, kept up a little longer than an ordinary line. */
function queueReactions(entries) {
  // A strike from overwatch (D113) is told as it is played, or the line would give it away.
  const said = entries.filter(e => isReactionEntry(e) && !e.detail?.watch).map(reactionText);
  if (said.length) tick(said.slice(-2).join(' · '), 2000);
}

/**
 * Asks on the card and returns a Promise for the player's answer (`'cast'` or
 * `'decline'`) (D75). `resolveReactionLoop` (core.js) awaits it before the
 * paused step may go on, so there is no timer and no way past it without one.
 */
function openReactionPrompt(ask) {
  return new Promise(resolve => {
    state.reactionAsk = ask;
    state.reactionPromptResolve = resolve;
    state.reactionAt = ask.cells?.[0] ?? null;
    if (!ask.cells) { renderCard(); return; }
    redraw();
    // The camera is on whoever struck them; the squares are round them. Once the card is there, so that it is kept clear of.
    const who = state.view?.combatants.find(c => c.id === ask.reactorId || c.name === ask.reactorName);
    requestAnimationFrame(() => { if (who && state.reactionAsk === ask) showCreature(who.id); });
  });
}

/** A lit square tapped: that is where the reaction takes them. */
function chooseLanding(i) {
  if (!state.reactionAsk?.cells?.includes(i)) return;
  state.reactionAt = i;
  redraw();
}

const habitKey = ask => (ask?.name ? `${ask.reactorName}: ${ask.name}` : null);

/** The answer the player gave once and for all. By itself, it is taken when it is worth taking. */
function habitFor(ask) {
  const habit = habitKey(ask) && state.reactionHabits[habitKey(ask)];
  return habit === 'off' ? 'decline' : habit === 'auto' ? (ask.wise === false ? 'decline' : 'cast') : null;
}

/** "By itself" and "Never" on the card: this answer, and the same from now on. */
function setReactionHabit(habit) {
  const ask = state.reactionAsk, key = habitKey(ask);
  if (!key) return;
  state.reactionHabits = { ...state.reactionHabits, [key]: habit };
  keepReactionHabits();
  settleReactionPrompt(habitFor(ask));
}

function settleReactionPrompt(choice) {
  const resolve = state.reactionPromptResolve;
  if (!resolve) return;
  const cells = state.reactionAsk.cells, at = state.reactionAt;
  state.reactionPromptResolve = state.reactionAsk = state.reactionAt = null;
  if (cells) redraw(); else renderCard();
  resolve(cells && choice === 'cast' ? `at:${at}` : choice);
}

// -------------------------------------------------------------- objects
/**
 * D87: `view.objectUses` is one row per object *per enemy target*; the Actions
 * list needs one tile per object. The per-target rows are what aiming it reads
 * (`attackLockRow`).
 */
function objectUseGroups(v) {
  const byId = new Map();
  for (const u of v.objectUses ?? []) {
    if (!byId.has(u.objectId)) byId.set(u.objectId, { ...u, anyEnabled: false });
    if (u.enabled) byId.get(u.objectId).anyEnabled = true;
  }
  return [...byId.values()];
}

// ------------------------------------------------------------- end turn
/** End turn asks once when an action or an attack is still there to use; the card's button, or a second press, ends it. */
function pressEndTurn(v) {
  if (state.busy || !v?.isPlayerTurn || v.over) return;
  const unused = (!v.turn?.actionUsed && v.canDash !== false) || v.turn?.attacksRemaining > 0 || flurryLeft(v) > 0;
  if (unused && !state.endTurnArmed) {
    putAway();
    dropChoice();
    state.card = null;
    state.endTurnArmed = true;
    render();
    return;
  }
  state.endTurnArmed = false;
  act({ type: 'end' });
}

/** Draw the squares, the figures and the card again after a choice changed. */
function redraw() {
  renderGrid(state.view);
  renderCard();
}

// ------------------------------------------------------------------ spells
/** Aim a spell chosen from the list. One that needs no target waits on its Cast button like any other. */
function startAim(s) {
  putAway();
  dropChoice();
  state.card = null;
  state.aiming = s;
  state.aimLock = s.needsTarget === 'self' ? { self: true } : null;
  state.aimTargets = [];
  state.spellSlot = null;
  state.alters = s.fast ? [s.fast] : [];
  state.altersOpen = false;
  state.word = s.words?.[0].name ?? null;
  state.wordsOpen = false;
  state.still = false;
  state.with = null;
  state.wall = { path: [], ring: false, flip: false };
  state.amount = null;
  state.lifts = false;
  state.resume = null;
  state.aimMarks = new Map();
  state.spellPreview = [];
  state.spellPreviewKey = null;
  // Areas are cached per aiming session; a different spell has different geometry.
  state.aimCache = new Map();
  state.aimAt = null;
  state.aimSeq++;
  render();
  if (s.selfCentred) previewAura(s);
  ensureSpellPreview();
}

/**
 * Whether a point this aim already previewed reads as out of range or out of
 * sight -- and why. `null` when nothing has previewed that cell yet, which is
 * not the same as "in range": the caller only acts on an explicit `false` (D78).
 */
function aimRangeReasonAt(x, y) {
  const v = state.view;
  if (!v?.map) return null;
  const cached = state.aimCache?.get(y * v.map.width + x);
  if (!cached || cached.inRange !== false) return null;
  return cached.reason ?? 'Out of range.';
}

/**
 * A tap on a square or a creature while aiming: the aim goes there. A square is
 * checked against `/api/aim`'s own `inRange` first (D78), so one that cannot be
 * reached is refused at the tap, with why, and never offered for casting.
 */
async function handleAimClick(where) {
  if (!state.aiming || state.busy) return;
  putAway();
  if (where.at && state.aiming.wall) { await drawWallTo(where.at); return; }
  if (where.at) {
    // A finger never hovers, so the square may not have been asked about yet
    // (B3): ask before locking, and let a newer tap win over a slow answer.
    const aim = state.aiming;
    const tap = state.aimTap = (state.aimTap ?? 0) + 1;
    if (!state.aimCache.has(where.at.y * state.view.map.width + where.at.x)) {
      state.aimLock = null;
      await previewAoeAt(where.at.x, where.at.y);
      if (state.aiming !== aim || state.aimTap !== tap || state.busy) return;
    }
    const reason = aimRangeReasonAt(where.at.x, where.at.y);
    if (reason) { state.aimLock = null; clearAoe(); redraw(); showToast(reason); return; }
  }
  lockAim(where);
}

/** Lock the aim at a cell or a creature, and fetch what it would do. */
async function lockAim(where) {
  state.aimLock = where;
  if (where.at) await previewAoeAt(where.at.x, where.at.y);
  redraw();
  await ensureSpellPreview();
}

/** What the aim does now, as last answered. */
const aimAreaNow = () => state.aimCache?.get(state.aimLock?.at ? state.aimLock.at.y * state.view.map.width + state.aimLock.at.x : -1) ?? {};

/** The aim is of another kind now: what was answered before is of no use. */
function askAimAgain() {
  const at = state.aimLock?.at;
  state.aimCache = new Map();
  state.aimSeq++;
  if (at) handleAimClick({ at }); else renderCard();
}

/** The wall as drawn so far, for asking about it and for casting it. */
const wallDrawn = () => (state.aiming?.wall && state.wall.path.length ? { path: state.wall.path, ...(state.wall.ring ? { ring: true } : {}), ...(state.wall.flip ? { flip: true } : {}) } : {});

/** Each tap is one more corner of a wall, or the middle of a closed one. Once it is as long as it can be, a tap begins it anew. */
async function drawWallTo(at) {
  const w = state.wall, rule = state.aiming.wall, was = w.path;
  const done = w.ring || (rule.straight ? was.length > 1 : (aimAreaNow().feet ?? 0) >= rule.feet);
  w.path = done ? [at] : [...was, at];
  const area = await askWall();
  if (area?.inRange !== false) return;
  showToast(area.reason);
  w.path = was;
  await askWall();
}

async function askWall() {
  const [at] = state.wall.path;
  state.aimCache = new Map();
  state.aimLock = null;
  if (!at) { clearAoe(); redraw(); return null; }
  const area = await previewAoeAt(at.x, at.y);
  if (area?.inRange) state.aimLock = { at, ...wallDrawn() };
  else clearAoe();
  redraw();
  return area;
}

/** The buttons beside it: closed or open, the other side, one corner less. */
async function changeWall(what) {
  const w = state.wall;
  if (what === 'undo') w.path = w.path.slice(0, -1);
  if (what === 'flip') w.flip = !w.flip;
  if (what === 'ring') { w.ring = !w.ring; w.path = w.path.slice(-1); }
  const area = await askWall();
  if (area?.inRange === false) { showToast(area.reason); w.path = []; await askWall(); }
}

/** Move a locked point-spell aim one square with the arrow keys. */
function nudgeAim(dx, dy) {
  const s = state.aiming;
  const at = state.aimLock?.at;
  if (!s || s.needsTarget !== 'point' || !at || s.wall) return;
  const m = state.view.map;
  handleAimClick({ at: {
    x: Math.max(0, Math.min((m?.width ?? 1) - 1, at.x + dx)),
    y: Math.max(0, Math.min((m?.height ?? 1) - 1, at.y + dy)),
  } });
}

/**
 * Tap a creature while aiming a multi-target spell (Bless and the rest of the
 * "up to N" family): chosen, or let go again. The card counts them.
 */
function toggleAimTarget(id) {
  const count = multiTargetCount(state.aiming);
  const list = state.aimTargets ?? (state.aimTargets = []);
  const at = list.indexOf(id);
  if (state.busy) return;
  putAway();
  const o = spellOdds(id);
  if (at >= 0) {
    list.splice(at, 1);
  } else if (o?.enabled === false) {
    showToast(`${called(id)}: ${o.reason}`);
    return;
  } else if (list.length < count) {
    list.push(id);
  } else {
    showToast(`${state.aiming.name} can affect at most ${count} creature${count === 1 ? '' : 's'} at this level.`);
    return;
  }
  redraw();
  if (state.alters.length) ensureSpellPreview();
}

function commitCast() {
  const s = state.aiming;
  if (!s) return;
  const cast = { type: 'cast', spell: s.name, castAt: effectiveCastAt(s), ...(state.alters.length ? { alter: state.alters } : {}), ...(s.words ? { word: state.word } : {}), ...(s.push && state.still ? { still: true } : {}), ...(state.with ? { with: state.with } : {}), ...(s.tends ? { amount: tending(s).amount, lifts: tending(s).lifts } : {}) };
  if (s.needsTarget === 'self') { act(cast); return; }
  if (isMultiTargetSpell(s)) {
    if (!(state.aimTargets ?? []).length) return;
    act({ ...cast, targetIds: [...state.aimTargets] });
    return;
  }
  if (!state.aimLock) return;
  act({ ...cast, ...state.aimLock });
}

/** A blow has landed that a spell can ride on: put that spell up at once, on whoever was hit. Attacking on, or the cross, lets it go. */
function offerStrike(name) {
  const v = state.view, hit = v?.struck, was = state.resume ?? { tw: state.targetingWeapon, lock: state.attackLock };
  const s = hit && v.isPlayerTurn && !v.over && v.combatants.some(c => c.id === hit.targetId && c.hp > 0) && strikeSpells(v).find(x => !name || x.name === name);
  if (!s) return;
  startAim(s);
  state.resume = was;
  state.aimLock = { targetId: hit.targetId };
  redraw();
}
const strikeSpells = v => (v.spells ?? []).filter(s => s.strike && s.enabled);

/** Back to the attack it broke into, if there is more of that to come. */
function resumeAttack() {
  const { tw, lock } = state.resume ?? {}, v = state.view;
  state.resume = null;
  if (!tw || !(v.turn?.attacksRemaining > 0)) return;
  state.targetingWeapon = tw;
  state.attackLock = lock && v.combatants.some(c => c.id === lock.targetId && c.hp > 0) ? lock : null;
}

/** What a touch out of a pool comes to for the one it is aimed at: the points asked for, within what they lack and what is left. */
function tending(s) {
  const c = state.aimLock?.targetId && onBoard(state.view, state.aimLock.targetId), room = c ? c.maxHp - Math.max(0, c.hp) : 0;
  const ill = Boolean(c) && s.tends.left >= s.tends.cost && s.tends.lifts.some(n => c.conditions.includes(n));
  const lifts = ill && (state.lifts || !room), most = Math.min(room, s.tends.left - (lifts ? s.tends.cost : 0));
  return { ill, lifts, most, amount: Math.max(0, Math.min(most, state.amount ?? most)) };
}

/** Let go of where the aim is, and keep the spell and its slot. */
function unlockAim() {
  state.aimLock = null;
  state.aimTargets = [];
  clearAoe();
  redraw();
}

/** Leave aiming; nothing was spent. */
function cancelAim() {
  state.aiming = null;
  state.aimLock = null;
  state.aimTargets = [];
  state.spellPreview = [];
  state.spellPreviewKey = null;
  clearAoe();
  resumeAttack();
  render();
}

/** What the card and the odds above the creatures both read. */
async function ensureSpellPreview() {
  const s = state.aiming;
  if (!s) { state.spellPreview = []; return; }
  const castAtVal = effectiveCastAt(s);
  // Of several picked, only the first may be hindered: then it matters who they are.
  const targetIds = state.alters.length ? [...(state.aimTargets ?? [])] : [];
  const key = `${s.name}@${castAtVal}@${state.alters.join()}@${targetIds.join()}`;
  if (state.spellPreviewKey === key) return;
  const seq = ++state.spellPreviewSeq;
  try {
    const list = await api('/api/spell-preview', { spell: s.name, castAt: castAtVal, alter: state.alters, targetIds });
    if (seq !== state.spellPreviewSeq || state.aiming !== s) return;
    state.spellPreview = list;
    state.spellPreviewKey = key;
    paintOdds(state.view);
    renderCard();
  } catch { state.spellPreview = []; }
}

/** Whether a spell of this kind can be cast at this creature at all, wherever it stands. Healing is for the fallen too. */
function canBePicked(c, s) {
  if (c.hp <= 0 && !(s.healing && c.side === 'party' && !c.deathSaves?.dead)) return false;
  if (s.needsTarget === 'ally') return c.side === 'party';
  if (s.needsTarget === 'creature') return c.side !== 'party';
  return s.needsTarget !== 'self' || c.id === state.view.activeId;
}

/** The things the spell being aimed could set off or bring down, by id (D120). */
const spellThings = (v, s) => new Map((v.thingSpells ?? []).filter(t => t.spell === s.name).map(t => [t.targetId, t]));

/** Why a creature that is not a valid target for the spell being aimed can't be picked. */
function whyNotTargetable(who, s) {
  if (!who.side) return spellThings(state.view, s).get(who.id)?.reason ?? `${s.name} does nothing to it`;
  if (who.hp <= 0) return `${who.name} is down and cannot be targeted.`;
  if (s.needsTarget === 'ally') return `${s.name} can only target an ally.`;
  if (s.needsTarget === 'creature') return `${s.name} cannot target an ally.`;
  return `${who.name} cannot be targeted with ${s.name}.`;
}

// -------------------------------------------------------------------- move
/** A tap on a reachable square previews the walk there. Tapping another re-places it. */
function handleMoveClick(where) {
  if (state.busy) return;
  const lock = state.moveLock;
  if (lock && lock.to.x === where.x && lock.to.y === where.y && cardKind() === 'move') return;
  lockMove(where);
}

/** Lock a move preview at a cell: draw the local route at once, then confirm cost and warnings from the engine. */
function lockMove(where) {
  const v = state.view;
  const cost = state.reachCost.get(where.y * (v.map?.width ?? 1) + where.x) ?? null;
  putAway();
  dropChoice();
  state.card = null;
  state.moveLock = {
    to: where,
    // Filled in locally so the arrow and a provisional cost show at once;
    // `ensureMovePreview` overwrites both with the engine's own numbers,
    // which is what a warning is required to come from (D12).
    cost,
    remaining: Math.max(0, (v.turn?.movementRemaining ?? 0) - (cost ?? 0)),
    path: [],
    provokes: [],
    hover: false,                      // D88: only a party flyer is ever offered it
  };
  paintMoveRoute(where.x, where.y);
  renderFaces(v);
  renderCard();
  ensureMovePreview(where);
}

/** `/api/move-preview`, cached per destination for the turn. */
async function ensureMovePreview(where) {
  const key = `${where.x},${where.y}`;
  const seq = ++state.movePreviewSeq;
  const applied = res => {
    if (!state.moveLock || state.moveLock.to.x !== where.x || state.moveLock.to.y !== where.y) return;
    state.moveLock = { ...state.moveLock, ...res, to: where };
    redraw();
  };
  if (state.movePreviewCache.has(key)) { applied(state.movePreviewCache.get(key)); return; }
  try {
    const res = await api('/api/move-preview', { to: where });
    if (seq !== state.movePreviewSeq) return;         // a later lock has since moved on
    state.movePreviewCache.set(key, res);
    applied(res);
  } catch { /* the local numbers already showing stay put */ }
}

function commitMove() {
  const lock = state.moveLock;
  if (!lock) return;
  act({ type: 'move', to: lock.to, hover: Boolean(lock.hover) });
}

/** Nothing was ever spent, so this only clears the preview. */
function cancelMove() {
  state.moveLock = null;
  clearRoute();
  render();
}

// ------------------------------------------------------------------ attack
/**
 * Everything the acting hero can strike one creature with: their weapons, and
 * the cantrips that hit a single target, which are a caster's weapons (D105).
 * `tw` is what `state.targetingWeapon` holds while it is chosen.
 */
function attackWays(v) {
  const over = v.turn?.actionUsed && !(v.turn.attacksRemaining > 0), fist = (v.targets ?? []).find(t => t.by);
  const strikes = fist ? (v.strikes ?? []).map(x => ({ name: x.name, strike: x, tw: { actionName: fist.actionName, profileIndex: fist.profileIndex, by: x.name } })) : [];
  // With the action gone they are all that is left to attack with.
  if (over && strikes.length) return strikes;
  // What an item does is never proposed by itself: it may be used up.
  const cantrip = s => s.enabled && !s.item?.only && s.level === 0 && s.cost === 'action' && s.needsTarget === 'creature' && !s.area && s.high != null && !isMultiTargetSpell(s);
  return [
    ...(v.weapons ?? []).map(w => ({ name: w.name, weapon: w, tw: { actionName: w.actionName, profileIndex: w.profileIndex } })),
    ...strikes,
    ...(v.spells ?? []).filter(cantrip).map(s => ({ name: s.name, spell: s, tw: { spell: s.name } })),
    // Only while somebody is close enough to be shoved (D124).
    ...SHOVES.filter(x => (v.shoves ?? []).some(t => t.shove === x.tw.shove && t.enabled)),
  ];
}

/** Whether a strike for the Bonus Action reaches somebody from here, and how many of those paid for are left. */
const strikesOn = v => (v.targets ?? []).some(t => t.by && t.enabled);
const flurryLeft = v => (strikesOn(v) ? Math.max(0, ...(v.strikes ?? []).map(x => x.left)) : 0);

/** What a hand can do in place of a blow, by the SRD's Unarmed Strike (D124). */
const SHOVES = [
  { name: 'Shove', does: 'Back 5 ft', tw: { shove: 'push' } },
  { name: 'Knock down', does: 'Falls prone', tw: { shove: 'prone' } },
  { name: 'Grapple', does: 'Held fast', tw: { shove: 'grapple' } },
];

const sameWay = (a, b) => a.spell === b.spell && a.shove === b.shove && a.objectId === b.objectId && a.actionName === b.actionName && a.profileIndex === b.profileIndex && a.by === b.by;

/** What the engine says of every enemy for one way of attacking, by creature: a chance, or why not. */
function attackRows(v, tw = state.targetingWeapon) {
  if (!tw) return new Map();
  const by = rows => new Map(rows.map(r => [r.targetId, r]));
  if (tw.objectId) return by((v.objectUses ?? []).filter(u => u.objectId === tw.objectId));
  if (tw.shove) return by((v.shoves ?? []).filter(t => t.shove === tw.shove));
  if (!tw.spell) return by([...(v.targets ?? []), ...(v.thingTargets ?? [])].filter(t => t.actionName === tw.actionName && t.profileIndex === tw.profileIndex && t.by === tw.by));
  const s = (v.spells ?? []).find(x => x.name === tw.spell);
  return by([...(v.spellTargets ?? []), ...(v.thingSpells ?? [])].filter(t => t.spell === tw.spell).map(t => ({
    ...t, hitChance: t.chance, onHit: t.thing ? t.onHit : t.chance ? (100 * t.expected) / t.chance : 0, low: s?.low, high: s?.high,
  })));
}

/** The way that does the most to one enemy from here, or to any of them; null when nothing reaches. */
function bestWay(v, id = null) {
  let best = null, most = -1;
  for (const way of attackWays(v)) {
    if (way.tw.shove) continue;                         // it hurts nobody, so it is theirs to think of
    for (const [target, t] of attackRows(v, way.tw)) {
      // A keg is never proposed by itself; tapped, whatever is likeliest to set it off is.
      if ((id != null ? target !== id : t.thing) || !t.enabled || t.expected <= most) continue;
      best = way;
      most = t.expected;
    }
  }
  return best;
}

/** Whether a tap on this creature is the start of an attack. */
function mayAttack(c) {
  const v = state.view, t = v.turn;
  if (state.busy || !v.isPlayerTurn || v.over || c.side === 'party' || (c.side && c.hp <= 0)) return false;
  // A thing (D120): only once something in hand reaches it. Until then a tap says what it is.
  if (!c.side) return Boolean(c.blast || c.holds || c.wall) && !c.broken && Boolean(bestWay(v, c.id));
  return Boolean(state.targetingWeapon) || (attackWays(v).length > 0 && (!t?.actionUsed || t.attacksRemaining > 0 || strikesOn(v)));
}

/**
 * An enemy was tapped: the card proposes the best attack against it from here,
 * or, with a weapon already out that reaches, that one. Attack is still a
 * button (D69). Out of reach of everything, the card says so.
 */
function proposeAttack(id) {
  const v = state.view, now = state.targetingWeapon;
  const keep = now && (now.objectId || attackRows(v, now).get(id)?.enabled);
  const way = keep ? now : bestWay(v, id)?.tw ?? now ?? attackWays(v)[0].tw;
  putAway();
  if (!now) dropChoice();
  state.card = null;
  state.targetingWeapon = { ...way, direct: now ? now.direct : true };
  state.attackLock = { targetId: id };
  render();
}

/** Choose what to attack with, and then whom. */
function chooseWeapon(tw) {
  putAway();
  dropChoice();
  state.card = null;
  state.targetingWeapon = { ...tw };
  render();
}

/** Another weapon from the card's row: the target stays, and its numbers change. */
function switchWeapon(tw) {
  state.targetingWeapon = { ...tw, direct: state.targetingWeapon?.direct };
  render();
}

/**
 * D87: an object's own use (a ballista) enters the same target mode --
 * `state.targetingWeapon` carries `objectId` in place of a weapon.
 */
function chooseObjectUse(objectId) {
  putAway();
  dropChoice();
  state.card = null;
  state.targetingWeapon = { objectId };
  render();
}

/** What the engine says of the target chosen, for the weapon chosen. */
const attackLockRow = () => (state.attackLock ? attackRows(state.view).get(state.attackLock.targetId) ?? null : null);

function commitAttack() {
  const tw = state.targetingWeapon;
  const lock = state.attackLock;
  if (!tw || !lock) return;
  if (!attackLockRow()?.enabled) return;
  if (tw.objectId) { act({ type: 'use', objectId: tw.objectId, targetId: lock.targetId }); return; }
  if (tw.shove) { act({ type: 'shove', targetId: lock.targetId, how: tw.shove }); return; }
  if (tw.spell) { act({ type: 'cast', spell: tw.spell, targetId: lock.targetId }); return; }
  const row = attackLockRow(), tricks = [...tricksFor(row), ...choicesFor(row)], mastery = swapFor(row);
  act({ type: 'attack', targetId: lock.targetId, actionName: tw.actionName, profileIndex: tw.profileIndex, ...(tw.by ? { by: tw.by } : {}), ...(tricks.length ? { tricks } : {}), ...(mastery ? { mastery } : {}) });
}

/**
 * What a rogue adds to a Sneak Attack, and the mastery a fighter puts in place of
 * the weapon's own (D128). Chosen on the attack card, and kept for the next blow;
 * each counts only where this attack could use it.
 */
const tricksFor = row => {
  const t = state.view.tricks;
  return row?.sneaks && t ? (state.tricks ?? []).filter(x => t.list.some(k => k.trick === x && !k.off)).slice(0, t.most) : [];
};
const swapFor = row => (row?.mastery && state.view.swaps?.some(m => m.name === state.swap) && state.swap !== row.mastery ? state.swap : null);
function pickTrick(name) {
  const on = tricksFor(attackLockRow()), most = state.view.tricks?.most ?? 1;
  state.tricks = on.includes(name) ? on.filter(x => x !== name) : [...on, name].slice(-most);
  redraw();
}
function pickSwap(name) { state.swap = name; redraw(); }
/** What goes with an attack and is known by name (D129): Reckless Attack, a Brutal Strike. Each hero's own, kept as the rest is. */
const choicesFor = row => {
  const kept = state.choices?.[state.view.activeId] ?? [];
  return row?.choices ? (state.view.choices ?? []).map(x => x.name).filter(n => kept.includes(n) && !row.choices.off[n]) : [];
};
/** The same row, with the odds the engine gave for what is chosen. */
const asChosen = row => ({ ...row, ...row?.choices?.ways[choicesFor(row).filter(n => !row.choices.lands?.[n]).join('+')] });
function pickChoice(name) {
  const all = state.view.choices, it = all.find(x => x.name === name), on = choicesFor(attackLockRow());
  const next = on.includes(name) ? on.filter(n => n !== name && all.find(x => x.name === n).with !== name)
    : [...on.filter(n => all.find(x => x.name === n).of !== it.of), ...(it.with && !on.includes(it.with) ? [it.with] : []), name];
  state.choices = { ...state.choices, [state.view.activeId]: next };
  redraw();
}

/** Let go of the target, and keep the weapon chosen. */
function unlockAttackTarget() {
  state.attackLock = null;
  redraw();
}

/** Leave attacking entirely. Attacks already made are not undone. */
function cancelTargeting() {
  state.targetingWeapon = null;
  state.attackLock = null;
  render();
}

;
// --- app/card.js
/**
 * The fight's own chrome (D105): faces along the top (who), the bar at the
 * bottom (what), and the one card above it, where everything that is chosen,
 * confirmed or read appears, one thing at a time.
 *
 * `cardKind` is the whole rule: it reads the state that exists (`moveLock`,
 * `aiming`, `targetingWeapon`, `endTurnArmed`, `inspectId`, the reaction asked
 * for) and names exactly one card, so two can never be open together and none
 * can be left behind on another tab. `closeCard` is its other half: the one way
 * back out of each, shared by the card's own button, Escape, the phone's Back
 * and a tap on empty floor. Nothing here spends anything except a button.
 */

/** Which card is up, or null. The first line that matches wins. */
function cardKind(s = state) {
  const v = s.view;
  if (!v?.map) return null;
  if (s.reactionAsk) return 'react';
  if (s.overlay) return s.overlay;                      // read, log, menu, help, goals, over
  if (s.inspectId && lookedAt(s)) return 'look';
  if (v.over || !v.isPlayerTurn || s.busy) return null;  // nothing to choose while something is happening
  if (s.endTurnArmed) return 'end';
  if (s.moveLock) return 'move';
  if (s.aiming) return 'aim';
  if (s.targetingWeapon) return 'attack';
  return s.card ?? null;                                // spells, actions
}

/** The creature or the object being looked at. */
function lookedAt(s = state) {
  const v = s.view, id = s.inspectId;
  return [...(v?.combatants ?? []), ...(v?.objects ?? []), ...(v?.run?.party ?? [])].find(x => x.id === id) ?? null;
}

/** One step back: closes what the card shows, or undoes the last choice in it. False when there is nothing to undo. */
function closeCard() {
  const kind = cardKind();
  if (!kind) return false;
  if (kind === 'react') return true;                    // the engine is waiting for an answer
  if (kind === state.overlay) { state.overlay = kind === 'help' ? 'menu' : null; state.read = null; }
  else if (kind === 'look') state.inspectId = null;
  else if (kind === 'end') state.endTurnArmed = false;
  else if (kind === 'move') { cancelMove(); return true; }
  else if (kind === 'aim') {
    if (state.resume) { cancelAim(); return true; }
    if (state.aimLock?.at || state.aimLock?.targetId || state.aimTargets.length) { unlockAim(); return true; }
    state.card = fromItem(state.aiming) ? 'items' : 'spells';   // back to the list it was chosen from
    cancelAim();
    return true;
  } else if (kind === 'attack') {
    if (state.attackLock && !state.targetingWeapon.direct) unlockAttackTarget(); else cancelTargeting();
    return true;
  } else state.card = null;
  render();
  return true;
}

/** Whatever was only being read goes away as soon as the player does something else. */
function putAway() {
  state.overlay = null;
  state.read = null;
  state.inspectId = null;
  state.endTurnArmed = false;
}

/** Drop a half-made choice: a move, an aim, a target. Nothing was spent. */
function dropChoice() {
  state.moveLock = null;
  state.aiming = state.aimLock = null;
  state.aimTargets = [];
  state.targetingWeapon = state.attackLock = null;
  clearRoute(); clearAoe(); clearOdds();
}

/** Something to read over whatever else is going on: the log, the menu, the goals. Pressed again, it closes. */
function openOverlay(kind) {
  if (state.reactionAsk || state.overlay === 'over') return;
  const again = state.overlay === kind;
  putAway();
  state.overlay = again ? null : kind;
  render();
  if (kind === 'log' && !again) $('log').scrollTop = 0;
}

function lookAt(id) {
  if (state.reactionAsk || state.overlay === 'over') return;
  putAway();
  state.inspectId = id;
  render();
}

// ----------------------------------------------------------------- the bar
/** The commands, by the names the bar and the keyboard use. */
const COMMANDS = {
  attack: () => commandAttack(),
  actions: () => commandList('actions'),
  spells: () => commandList('spells'),
  items: () => commandList('items'),
  end: () => pressEndTurn(state.view),
};

/** Attack: the weapon that does the most to somebody from here, and then a target. Pressing an open command closes it. */
function commandAttack() {
  const v = state.view;
  if (state.busy || !v?.isPlayerTurn || v.over) return;
  if (cardKind() === 'attack') { cancelTargeting(); return; }
  const way = bestWay(v) ?? attackWays(v)[0];
  if (way) chooseWeapon(way.tw);
}

/** Actions, Spells and Items: open the list, or close it when it is the one open. */
function commandList(name) {
  if (state.busy || !state.view?.isPlayerTurn || state.view.over) return;
  const open = cardKind() === name;
  putAway();
  dropChoice();
  state.card = open ? null : name;
  render();
}

/** What Actions can offer this turn. `act` is what a press does; `off` is why it cannot. */
function actionTiles(v) {
  const off = !v.canDash && 'action already used';
  // Cunning Action (D112) pays for these with the bonus action while there is one, and then with the action.
  // Bonus actions carry the bonus action's own mark.
  const step = v.cunning?.ready ? { bonus: true } : {}, stepOff = !step.bonus && off;
  const free = v.cunning?.free, run = free ? { bonus: true } : step, sneak = v.cunning?.hides ? step : {};
  const tiles = [
    { name: 'Dash', ...run, hint: free ? `+${v.dashGain ?? 0} ft, free now` : `+${v.dashGain ?? 0} ft`, off: !run.bonus && off, act: { type: 'dash', ...run } },
    { name: 'Disengage', ...step, hint: 'Walk away safely', off: stepOff, act: { type: 'disengage', ...step } },
    { name: 'Dodge', hint: 'Harder to hit', off: off || (v.turn?.extraOnly && 'action already used'), act: { type: 'dodge' } },
    { name: 'Overwatch', hint: 'Strike who moves', off: !v.canWatch && (off || 'finish your attack first'), act: { type: 'watch' } },
  ];
  if (v.hide) tiles.push({ name: 'Hide', ...sneak, hint: 'Out of sight', off: v.hide.why || (!sneak.bonus && off), act: { type: 'hide', ...sneak } });
  if (v.aim) tiles.push({ name: 'Steady aim', bonus: true, hint: 'Hit surer, stay put', off: !v.aim.ready && (v.aim.aimed ? 'aiming' : v.aim.moved ? 'only before moving' : 'bonus action already used'), act: { type: 'aim' } });
  for (const s of v.spells ?? []) if (s.item?.feature) tiles.push({ name: s.name, bonus: s.cost === 'bonus', hint: s.item.pays ?? (s.slotOptions?.[0]?.note ? (s.item.pool ? `${s.item.left} of ${s.item.uses} points` : '') : s.item.lent ? (s.cost === 'bonus' ? 'Bonus Action' : s.cost === 'free' ? 'Free, once a turn' : 'Action') : s.moving ? 'Move it to somebody new' : s.on ? 'Keep it going' : s.recharges ? 'Costs a spell slot' : s.item.uses > 1 ? `${s.item.left} of ${s.item.uses} left` : 'Once until a rest'), off: !s.enabled && s.reason, spell: s.name });
  if (v.canStand) tiles.unshift({ name: 'Stand up', hint: `${v.standCost} ft`, off: (v.turn?.movementRemaining ?? 0) < v.standCost && 'not enough movement left', act: { type: 'stand' } });
  const held = v.combatants.find(c => c.id === v.activeId)?.concentration;
  if (held) tiles.push({ name: 'Let go', hint: `Ends ${held}`, off: false, act: { type: 'release' } });
  for (const a of v.escapeActions ?? []) tiles.push({ name: a.name, hint: `DC ${a.dc}`, off: !a.enabled && a.reason, act: { type: 'escape', condition: a.condition } });
  for (const a of v.itemActions ?? []) tiles.push({ name: a.label, hint: a.cost, off: !a.enabled && a.reason, act: { type: a.type, itemId: a.itemId } });
  for (const a of v.saveActions ?? []) tiles.push({ name: a.name, hint: `DC ${a.dc}`, off: !a.enabled && a.reason, act: { type: 'save-action', actionName: a.name } });
  for (const o of objectUseGroups(v)) tiles.push({ name: o.objectName, hint: o.inReach ? span(o) : 'Too far', off: !o.anyEnabled && (o.reason ?? 'nobody to aim at'), use: o.objectId });
  return tiles;
}

/** The spells worth a tile: not the ones that ask by themselves, nor the ones this build cannot cast. */
const spellTiles = v => (v.spells ?? []).filter(s => s.supported && s.cost !== 'reaction' && !fromItem(s));
/** What a thing they carry can do, and they themselves cannot (D102). The engine casts it like a spell; nobody else needs to know. */
const itemTiles = v => (v.spells ?? []).filter(s => s.supported && s.cost !== 'reaction' && fromItem(s) && !s.item.feature);
function fromItem(s) { return Boolean(s?.item?.only); }
/** An item goes by its own name, unless it can do several things. */
function thingName(s) {
  if (!fromItem(s) || s.item.feature) return s.name;
  return (state.view?.spells ?? []).filter(x => x.item?.name === s.item.name).length > 1 ? s.name : s.item.name;
}

const pct = c => (c.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((100 * c.hp) / c.maxHp))) : 0);
const hpHtml = c => `<span class="fc-hp${c.side === 'party' ? '' : ' fc-foe'}"><i style="width:${pct(c)}%"></i></span>`;

function barHtml(v) {
  const c = (v.combatants ?? []).find(x => x.id === v.activeId);
  if (!c) return '';
  if (v.over) {
    const again = state.overSeen && state.overlay !== 'over';
    return `<div class="fc-wide">${esc(v.map.name)}</div>${again ? `<button type="button" class="fc-end primary" data-do="onward">${Icon.run}<span>Continue</span></button>` : ''}`;
  }
  if (!v.isPlayerTurn) {
    return `<div class="fc-wide"><b>${esc(shortName(c.name))}</b>${c.ordered ? `<small>${esc(c.ordered)}</small>` : hpHtml(c)}</div>
      <button type="button" class="fc-end" data-do="skip" ${state.fastForward ? 'disabled' : ''}>${Icon.end}<span>Skip</span></button>`;
  }
  const t = v.turn ?? {}, kind = cardKind(), left = t.attacksRemaining || flurryLeft(v), done = t.actionUsed && !left && !strikesOn(v);
  const cmd = (name, label, icon, key, can, count) => {
    const open = kind === name || (kind === 'aim' && name === (state.aiming?.item?.feature ? 'actions' : fromItem(state.aiming) ? 'items' : 'spells'));
    return `<button type="button" data-do="cmd:${name}" aria-pressed="${open}" ${can ? '' : 'disabled'}>${icon}<span>${label}</span><kbd>${key}</kbd>${count ? `<em aria-label="${count} left">${count}</em>` : ''}</button>`;
  };
  const spells = spellTiles(v), items = itemTiles(v), hp = Math.max(0, c.hp);
  return `<button type="button" class="fc-me" data-do="me" aria-label="${esc(c.name)}, ${hp} of ${c.maxHp} health. Show on the board">
      <b>${hp}<small>/${c.maxHp}</small></b>${hpHtml(c)}
      <span class="fc-pips"><span title="Action">${Icon.pip.action(!t.actionUsed || t.attacksRemaining > 0)}</span><span title="Bonus action">${Icon.pip.bonus(!t.bonusUsed)}</span><span title="Reaction">${Icon.pip.reaction(!t.reactionUsed)}</span></span></button>
    ${(v.weapons ?? []).length ? cmd('attack', 'Attack', Icon.sword, 1, !done, left) : '<span></span>'}
    ${cmd('actions', 'Actions', Icon.run, 2, actionTiles(v).some(a => !a.off))}
    ${spells.length ? cmd('spells', 'Spells', Icon.spark, 3, spells.some(s => s.enabled)) : items.length ? '' : '<span></span>'}
    ${items.length ? cmd('items', 'Items', Icon.bag, 4, items.some(s => s.enabled)) : ''}
    <button type="button" class="fc-end${done && !kind ? ' primary' : ''}" data-do="cmd:end">${Icon.end}<span>End turn</span><kbd>E</kbd></button>`;
}

// ---------------------------------------------------------------- the card
const cross = () => `<button type="button" class="fc-x" data-do="back" aria-label="Close">${Icon.x}</button>`;
const go = (label, does, on = true) => `<button type="button" class="fc-go primary" data-do="${does}" ${on ? '' : 'disabled'}>${label}</button>`;
/** "5–12", or "7" when the dice leave no choice. */
const span = x => (x?.high == null ? '' : x.low === x.high ? `${x.high}` : `${x.low}–${x.high}`);
/** The name a creature goes by on this screen: `Oram`, `Bugbear 2`. */
const boardName = c => (c.side === 'party' && !c.called ? partyName(c.name) : shortName(c.name));
/** Whoever, or whatever, has this id: a creature, or a thing that can be hit (D120). */
const onBoard = (v, id) => (v?.combatants ?? []).find(x => x.id === id) ?? (v?.objects ?? []).find(x => x.id === id) ?? null;
const called = id => { const c = onBoard(state.view, id); return c ? boardName(c) : ''; };

/** Head and shoulders, cut from the same art the board stands up; a letter when there is none. */
function faceHtml(c, cls = '') {
  const s = c?.sprite;
  if (!s) return `<span class="fc-face ${cls}">${esc((c?.name ?? '?').charAt(0))}</span>`;
  const sheets = Object.values(s.states ?? { idle: { frames: 1 } });
  const cols = Math.max(...sheets.map(x => x.frames ?? 1)), rows = sheets.length, tall = (s.frameHeight || s.frameWidth) / s.frameWidth;
  // A square window on the picture, in frame widths: the top of whoever stands upright, all of what goes on four legs.
  let side = tall > 1.2 ? 1 / 2.1 : 1 / 1.35, left = 0.5 - side / 2, top = tall * 0.1;
  if (s.box) {
    const [x0, y0, x1, y1] = s.box, wide = x1 - x0, high = (y1 - y0) * tall, upright = high > wide * 1.15 && !/quadruped|amorphous/.test(s.idle?.rigArchetype ?? '');
    side = Math.min(1, upright ? high * 0.36 : Math.max(wide, high) * 0.96);
    left = Math.max(0, Math.min(1 - side, (x0 + x1) / 2 - side / 2)); top = Math.max(0, Math.min(tall - side, y0 * tall - side * 0.04));
  }
  const zoom = 1 / side, w = zoom * cols, h = zoom * tall * rows;
  const x = w > 1 ? (100 * left * zoom) / (w - 1) : 50, y = h > 1 ? (100 * top * zoom) / (h - 1) : 0;
  return `<span class="fc-face ${cls}" style="background-image:url('art/${esc(s.file)}');background-size:${(100 * w).toFixed(0)}% auto;background-position:${x.toFixed(1)}% ${y.toFixed(1)}%"></span>`;
}

const COVER_WORD = { 2: 'Half cover', 5: 'Three-quarters cover' };
/** The engine's reasons for a chance, in the two or three words there is room for: `[words, helps]`. */
function shortReason(r, mode) {
  if (/is within reach$/.test(r)) return ['Enemy beside you', false];
  if (/^long range/.test(r)) return ['Long shot', false];
  if (/^high ground/i.test(r)) return ['High ground', true];
  if (/^Vex/.test(r)) return ['Vexed', true];
  if (/better of two/.test(r)) return [r, true];
  if (/^Steady Aim|: \+\d+d\d+$/.test(r)) return [r, true];
  // Something on one of the two: the way the roll bends says whether it helps.
  const on = /^(?:attacker|target): (.+)$/.exec(r);
  if (on) return [on[1], mode !== 'disadvantage'];
  if (/Prone and distant/.test(r)) return ['Lying down, far off', false];
  if (/Prone and adjacent/.test(r)) return ['Lying down', true];
  if (/critical$/.test(r)) return ['Helpless: critical', true];
  const you = /^attacker is (.+)$/.exec(r), it = /^target is (.+)$/.exec(r);
  if (you) return [`You are ${you[1].toLowerCase()}`, you[1] === 'Invisible'];
  if (it) return [it[1], !/Invisible|Dodging/.test(it[1])];
  return [r.charAt(0).toUpperCase() + r.slice(1), false];
}
const why = (words, helps, icon) => `<span class="fc-why${helps ? ' fc-good' : ''}">${icon ?? (helps ? Icon.up : Icon.warn)}${esc(words)}</span>`;
const whys = list => (list.length ? `<div class="fc-whys">${list.slice(0, 3).join('')}</div>` : '');
const reasonsHtml = t => whys([
  ...(t.cover ? [why(COVER_WORD[t.cover] ?? 'Cover', false, Icon.cover)] : []),
  ...(t.push ? [why(t.push.text, t.push.helps, Icon.down)] : []),
  ...(t.reasons ?? []).map(r => why(...shortReason(r, t.mode))),
]);
/** What stands in the way of something that otherwise simply happens (D116). */
const notesHtml = o => whys((o?.notes ?? []).map(n => why(n.text, n.helps)));

/** Their health, with the part this would take shown as going. */
function lossHtml(c, hit) {
  if (!c || !hit) return '';
  const gone = Math.min(c.hp, hit), of = n => ((100 * n) / c.maxHp).toFixed(1);
  return `<div class="fc-loss" aria-hidden="true"><i style="width:${of(Math.max(0, c.hp - gone))}%"></i><u style="width:${of(gone)}%"></u></div>`;
}

const titled = (title, sub = '') => `<div class="fc-t">${title}</div>${sub ? `<div class="fc-sub">${sub}</div>` : ''}`;
/** The line every confirm shares: back, what it is, and the one gold button at the end. */
const line = (middle, button = '') => `<div class="fc-line"><button type="button" class="fc-x" data-do="back" aria-label="Back">${Icon.back}</button><div class="fc-grow">${middle}</div>${button}</div>`;
/** The heading of something to read, with its cross. */
const heading = (title, sub = '') => `<div class="fc-line"><div class="fc-grow">${titled(title, sub)}</div>${cross()}</div>`;
/** A creature about to be hit or helped: the chance large, then the name and what it comes to. */
const oddsHtml = (big, c, sub, hit, reasons = '') => `<div class="fc-odds">${big ? `<span class="fc-big">${big}</span>` : ''}<div class="fc-grow">${titled(esc(boardName(c)), sub)}</div></div>${lossHtml(c, hit)}${reasons}`;
/** What a thing does when it goes. Whom it catches is the red ground's to show; the flat board, which has none, says it. */
const thingDoes = c => (c.wall ? (c.hp == null ? 'Destroys it' : `${c.hp} of ${c.maxHp} HP a panel`) : c.holds ? 'The bridge falls' : `${c.blast.says && /flame|fire|burn/i.test(c.blast.says) || c.hp == null ? 'Burns' : c.blast.at ? 'Falls' : 'Goes off'}: ${c.blast.damage}`);
function thingSub(v, c) {
  if (board3dActive()) return esc(thingDoes(c));
  const caught = (c.caught ?? []).map(id => v.combatants.find(x => x.id === id)).filter(Boolean), pals = caught.filter(x => x.side === 'party'), foes = caught.length - pals.length;
  return dotted([esc(thingDoes(c)), foes ? `<span class="fc-foes">${foes} foe${foes === 1 ? '' : 's'}</span>` : '', pals.length ? `<b class="fc-hurts">hits ${esc(pals.map(boardName).join(', '))}</b>` : '']);
}
const chipRow = (label, chips) => `<div class="fc-chips" role="group" aria-label="${esc(label)}">${chips.join('')}</div>`;
/** How many words are offered before the rest wait behind "More". */
const FEW = 4;
/** The words of a spell like Command, one of them picked, and what that one does. */
const wordsHtml = s => (s.words ? chipRow('off' in s.words[0] ? 'Shape' : 'Word', [...s.words.filter((w, i) => state.wordsOpen || s.words.length <= FEW || i < FEW || w.name === state.word).map(w => `<button type="button" data-do="word:${esc(w.name)}" data-read="word:${esc(w.name)}" aria-pressed="${w.name === state.word}"${w.off ? ' class="dim"' : ''}>${esc(w.name)}</button>`), ...(s.words.length > FEW && !state.wordsOpen ? ['<button type="button" data-do="words:">More</button>'] : [])]) : '');
/** Whether each beam that hits pushes, for whoever can choose. */
const pushHtml = s => (s.push ? chipRow('Push', [`<button type="button" data-do="still:" aria-pressed="${!state.still}">Push ${s.push} ft</button>`]) : '');
/** Who is hit by how many beams: they go round those picked, in order. */
function beamsHtml(s) {
  const ids = state.aimTargets, n = multiTargetCount(s);
  return ids.map((id, i) => {
    const times = Math.floor(n / ids.length) + (i < n % ids.length ? 1 : 0), o = spellOdds(id);
    return `${esc(called(id))} ×${times}${o?.chance ? ` ${o.chance}%` : ''}`;
  }).join(', ');
}
/**
 * The ways to alter the spell being aimed, folded into one chip beside its slots. Open, the
 * slots give way to them: each with its cost, and the damage types once a change of type is on.
 */
function altersHtml(v, s, slots) {
  const all = v.alters ? s.alters ?? [] : [], on = state.alters.map(x => x.split('/')), short = name => name.replace(/ Spell$/, '');
  if (!all.length) return slots.length ? chipRow('Slot', slots) : '';
  const chosen = on.map(([name, type]) => (type ? `${short(name)}: ${type}` : short(name))).join(', ');
  const label = all.every(x => x.of === all[0].of) ? all[0].of : 'Alter it', paid = all.find(x => x.pool);
  const fold = `<button type="button" data-do="alters:" aria-expanded="${state.altersOpen}" aria-pressed="${on.length > 0}">${esc(chosen || label)} <small>${paid ? `${paid.left} pts ` : ''}${state.altersOpen ? '▴' : '▾'}</small></button>`;
  if (!state.altersOpen) return chipRow('Slot', [fold, ...slots]);
  const typed = all.find(x => x.types && on.some(([name]) => name === x.name));
  return chipRow(label, [fold, ...all.map(x => `<button type="button" data-do="alter:${esc(x.name)}" data-read="alter:${esc(x.name)}" aria-pressed="${on.some(([name]) => name === x.name)}" ${x.off && s.fast !== x.name ? 'disabled' : ''}>${esc(short(x.name))}${x.pool ? ` <small>${x.cost}</small>` : ''}</button>`)])
    + (typed ? chipRow('Damage type', typed.types.map(t => `<button type="button" data-do="alter:${esc(typed.name)}/${esc(t)}" aria-pressed="${state.alters.includes(`${typed.name}/${t}`)}">${esc(t)}</button>`)) : '');
}

/** What can be added to this blow: a rogue's Cunning Strikes, a fighter's choice of mastery (D128). */
function extrasHtml(v, t) {
  const chip = (what, name, words, on, off) => `<button type="button" data-do="${what}:${esc(name)}" data-read="${what}:${esc(name)}" aria-pressed="${on}" ${off ? 'disabled' : ''}>${esc(words)}</button>`;
  const tricks = t.sneaks && v.tricks ? v.tricks.list : [], on = tricksFor(t), swap = swapFor(t);
  // Those that go with another way of striking are not shown with this one.
  const also = t.choices ? v.choices.filter(x => !/^only with /.test(t.choices.off[x.name] ?? '')) : [], picked = choicesFor(t);
  return (also.length ? chipRow('With this attack', also.map(x => chip('choice', x.name, x.name.replace(/ (Attack|Blow)$/, ''), x.on || picked.includes(x.name), t.choices.off[x.name]))) : '')
    + (tricks.length ? chipRow('Cunning Strike', tricks.map(x => chip('trick', x.trick, `${TRICKS[x.trick].name} −1d6`, on.includes(x.trick), x.off))) : '')
    + (v.swaps && t.mastery ? chipRow('Mastery', [...new Set([t.mastery, ...v.swaps.map(m => m.name)])].map(m => chip('swap', m, m, (swap ?? t.mastery) === m))) : '');
}
/** What is chosen to happen if it hits: how likely it is to take hold, and what that costs. */
const landsHtml = t => whys(choicesFor(t).flatMap(n => { const x = t.choices.lands?.[n]; return x ? [why(dotted([`${n} ${x.chance}%`, x.cost ?? '', x.push?.text ?? '']), x.push?.helps ?? true)] : []; }));
const TRICKS = {
  poison: { name: 'Poison', save: 'CON', text: 'They are Poisoned for as long as they keep failing the save at the end of their turns: Disadvantage on attack rolls and ability checks.' },
  trip: { name: 'Trip', save: 'DEX', text: 'They fall Prone. Nothing bigger than Large can be tripped.' },
  withdraw: { name: 'Withdraw', text: 'After the blow you have half your Speed more to walk, and nobody gets a swing at you for leaving.' },
  stealth: { name: 'Stay hidden', text: 'The attack does not give you away, if you end the turn behind good cover.' },
};

const dotted = parts => parts.filter(Boolean).join(' · ');

/** "DEX save", for what is resisted rather than aimed. */
const saveWord = o => (o?.kind === 'save' ? `${String(o.ability).toUpperCase()} save` : '');

const CARD = {
  react(v) {
    const a = state.reactionAsk, who = v.combatants.find(c => c.name === a.reactorName), foe = v.combatants.find(c => c.name === a.sourceName);
    if (a.kind === 'feature') {
      return `<div class="fc-line">${faceHtml(who, 'fc-large')}<div class="fc-grow">${titled(esc(a.head), esc(`${partyName(a.reactorName)} · ${a.ask}${a.cells?.length > 1 ? '. Tap a lit square to choose where.' : ''}`))}</div></div>
      <div class="fc-line fc-two"><button type="button" class="fc-no" data-do="react:decline">${esc(a.no)}</button>${go(esc(a.yes), 'react:cast')}</div>
      ${a.name ? `<div class="fc-line fc-two fc-habit"><button type="button" class="fc-no" data-do="habit:off" title="${esc(a.name)} is not offered again">Never ask</button><button type="button" class="fc-no" data-do="habit:auto" title="${esc(a.name)} goes off whenever it is worth it">By itself from now on</button></div>` : ''}`;
    }
    if (a.kind === 'trade') {
      return `<div class="fc-line">${faceHtml(who, 'fc-large')}<div class="fc-grow">${titled('Change places?', esc(`${partyName(a.reactorName)} · goes at ${a.at}`))}</div></div>
      <div class="fc-line fc-two">${a.with.map(x => `<button type="button" data-do="react:${esc(x.id)}">${esc(partyName(x.name))} · ${x.at}</button>`).join('')}</div>
      <div class="fc-line fc-two"><button type="button" class="fc-no" data-do="react:decline">Keep</button></div>`;
    }
    const from = esc(foe ? boardName(foe) : a.sourceName), shield = a.kind === 'shield', left = Math.max(0, a.slotsLeft);
    const head = shield ? `${from} hits ${esc(partyName(a.reactorName))}` : `${from} casts ${esc(a.spell)}`;
    const ask = `${shield ? 'Block it with Shield' : 'Stop it with Counterspell'}? ${left} slot${left === 1 ? '' : 's'} left`;
    const take = shield ? `Take ${Math.round(a.expectedDamage ?? 0) || 'it'}` : 'Let it happen';
    return `<div class="fc-line">${faceHtml(who, 'fc-large')}<div class="fc-grow">${titled(head, ask)}</div></div>
      <div class="fc-line fc-two"><button type="button" class="fc-no" data-do="react:decline">${take}</button>${go(shield ? 'Shield' : 'Counterspell', 'react:cast')}</div>`;
  },

  move(v) {
    const m = state.moveLock, me = v.combatants.find(c => c.id === v.activeId), out = [];
    for (const p of (m.provokes ?? []).slice(0, 2)) out.push(why(`${called(p.id) || p.name} may strike`, false));
    for (const w of m.through ?? []) out.push(why(w, false));
    const cover = (m.coverShields ?? []).filter(s => s.cover && s.cover !== 'none');
    if (cover.length) out.push(why(`Cover from ${cover.length === 1 ? called(cover[0].enemyId) : cover.length}`, true, Icon.cover));
    const up = climbTo(v, m.to);
    if (up) out.push(why(`${up > 0 ? 'Up' : 'Down'} ${Math.abs(up)} ft`, true, up > 0 ? Icon.up : Icon.down));
    const hover = me?.flies ? `<label class="fc-check"><input type="checkbox" data-do="hover" ${m.hover ? 'checked' : ''}> Hover</label>` : '';
    return line(`<div class="fc-t">${m.cost ?? '–'} ft <span class="fc-sub">of ${v.turn?.movementRemaining ?? 0}</span></div>${whys(out)}${hover}`, go('Move', 'move'));
  },

  attack(v) {
    const tw = state.targetingWeapon;
    let t = attackLockRow();
    const target = state.attackLock && onBoard(v, state.attackLock.targetId);
    const all = (target && t?.swings) || (v.attacksPerAction ?? 1), left = v.turn?.attacksRemaining ?? 0;
    const blows = tw.by && (v.strikes ?? []).find(x => x.name === tw.by);
    const count = blows ? dotted([blows.count > 1 ? `${(blows.left ? blows.count - blows.left : 0) + 1} of ${blows.count}` : '', blows.pool ? esc(blows.pool) : ''])
      : !tw.objectId && !tw.spell && all > 1 ? `${(left ? all - left : 0) + 1} of ${all}` : '';
    // For a thing, only what would do something to it.
    const ways = tw.objectId ? [] : attackWays(v), chips = !target ? ways : ways.filter(w => (target.side && !w.tw.shove) || attackRows(v, w.tw).has(target.id)), mine = w => sameWay(w.tw, tw);
    const top = chips.length > 1 ? chipRow('Weapon', chips.map(w => `<button type="button" data-do="weapon:${ways.indexOf(w)}" data-read="weapon:${ways.indexOf(w)}" aria-pressed="${mine(w)}">${esc(w.name)}${w.strike ? `<span class="fc-bonus" title="Bonus action">${Icon.pip.bonus(true)}</span>` : ''}</button>`)) : '';
    if (!target) {
      const name = tw.objectId ? objectUseGroups(v).find(o => o.objectId === tw.objectId)?.objectName : chips.find(mine)?.name;
      return top + line(titled(esc(name ?? tw.actionName ?? ''), dotted(['Pick a target', count])));
    }
    if (!t?.enabled) return top + line(oddsHtml('–', target, esc(shortNo(t?.reason)), 0), go('Attack', 'attack', false));
    t = asChosen(t);
    // Each Cunning Strike gives up one of the Sneak Attack's dice.
    const n = tricksFor(t).length;
    if (n) t = { ...t, low: t.low - n, high: t.high - 6 * n, onHit: Math.max(0, t.onHit - 3.5 * n) };
    return top + extrasHtml(v, t) + line(oddsHtml(`${t.hitChance}%`, target, t.thing ? thingSub(v, target) : dotted([t.shove ? SHOVES.find(x => x.tw.shove === t.shove).does : `${span(t)} damage`, saveWord(t), count]), t.onHit, landsHtml(t) + reasonsHtml(t)), go(t.shove ? 'Shove' : 'Attack', 'attack'));
  },

  aim(v) {
    const s = state.aiming, at = effectiveCastAt(s), opts = (s.slotOptions ?? []).filter(o => o.left > 0 || o.free);
    // A slot is a choice only for a spell that gains from it.
    const gains = opts.length > 1 && opts.some(o => o.dice !== opts[0].dice || o.targets !== opts[0].targets);
    const slots = gains || opts[0]?.note ? opts.map(o => `<button type="button" data-do="slot:${o.level}" aria-pressed="${o.level === at}">Level ${o.level} <small>${o.note ? esc(o.note) : (o.free ? 'free' : `${o.left} left`)}</small></button>`) : [];
    const rides = s.strike && state.resume ? strikeSpells(v) : [];
    const top = (rides.length > 1 ? chipRow('On this blow', rides.map(x => `<button type="button" data-do="ride:${esc(x.name)}" data-read="spell:${esc(x.name)}" aria-pressed="${x.name === s.name}">${esc(x.name)}</button>`)) : '') + wordsHtml(s) + altersHtml(v, s, slots);
    const name = esc(thingName(s)), roll = span((state.alters.length && state.spellPreview?.find(o => o.high != null)) || null) || spellSpan(s), amount = roll ? `${roll} ${s.healing ? 'healed' : 'damage'}` : '';
    const cast = on => go(fromItem(s) ? 'Use' : 'Cast', 'cast', on);
    if (opts[0]?.note) return top + line(titled(name, 'Which slot, and what it comes to in points'), cast(true));
    // A shape to take: which one, and what it is like, or why there is no room for it.
    const shape = s.words?.some(w => 'off' in w) && s.words.find(w => w.name === state.word);
    if (shape) return top + line(titled(esc(shape.name), esc(shape.off ?? shape.card)), go('Change', 'cast', !shape.off));
    if (s.needsTarget === 'self') return top + line(titled(name, dotted([s.selfCentred || s.area ? 'All around you' : 'On yourself', amount])), cast(true));
    if (s.needsTarget === 'point') {
      if (s.wall) {
        const w = state.wall, area = aimAreaNow(), hit = (state.aimLock ? area.caught ?? [] : []).map(t => v.combatants.find(c => c.id === t.id)).filter(Boolean);
        const foes = hit.filter(c => c.side !== 'party').length, pals = hit.filter(c => c.side === 'party'), chip = (what, text, on) => `<button type="button" data-do="wall:${what}"${on === undefined ? '' : ` aria-pressed="${on}"`}>${text}</button>`;
        const chips = [s.wall.ring && chip('ring', 'Ring', w.ring), s.wall.sides && chip('flip', 'Other side', w.flip), w.path.length > 1 && chip('undo', 'Undo')].filter(Boolean);
        return top + (chips.length ? chipRow('Wall', chips) : '') + line(titled(name, !state.aimLock ? (w.ring ? 'Tap its middle' : 'Tap where it starts') : dotted([w.ring ? 'Ring' : `${area.feet} of ${s.wall.feet} ft`,
          foes ? `<span class="fc-foes">${area.pushes ? 'pushes ' : ''}${foes} foe${foes === 1 ? '' : 's'}</span>` : '', pals.length ? `<b class="fc-hurts">${area.pushes ? 'pushes' : 'hits'} ${esc(pals.map(boardName).join(', '))}</b>` : '', w.path.length === 1 && !w.ring ? 'tap its end' : ''])), cast(Boolean(state.aimLock)));
      }
      const along = s.friends?.length ? chipRow('Bring', s.friends.map(f => `<button type="button" data-do="with:${f.id}" aria-pressed="${state.with === f.id}">${esc(called(f.id))}</button>`)) : '';
      if (!state.aimLock?.at) return top + along + line(titled(name, 'Pick a square'), cast(false));
      const { warn } = aimAreaNow();
      if (!s.area) return top + along + line(titled(name, warn ? `<b class="fc-hurts">${esc(warn)}</b>` : 'To this square'), cast(true));
      // Those reached only by what it sets off stand on red ground, which the flat board has none of.
      const things = state.aimThings ?? [], after = !things.length || board3dActive() ? [] : things.flatMap(id => onBoard(v, id)?.caught ?? []);
      const caught = [...new Set([...(state.aimCaught ?? []), ...after])].map(id => v.combatants.find(c => c.id === id)).filter(Boolean);
      const foes = caught.filter(c => c.side !== 'party').length, pals = caught.filter(c => c.side === 'party' && !state.aimMarks.get(c.id)?.spared);
      const harder = caught.find(c => state.aimMarks.get(c.id)?.harder), spared = caught.filter(c => state.aimMarks.get(c.id)?.spared);
      const proud = caught.filter(c => spellOdds(c.id)?.refuses).map(boardName);
      return top + line(titled(name, dotted([`<span class="fc-foes">${foes} foe${foes === 1 ? '' : 's'}</span>`,
        (state.aimThings ?? []).length ? `<b class="fc-foes">sets off ${esc(state.aimThings.map(called).join(', '))}</b>` : '',
        proud.length ? esc(`${proud.join(', ')} shrugs it off`) : '',
        pals.length ? `<b class="fc-hurts">hits ${esc(pals.map(boardName).join(', '))}</b>` : '', spared.length ? esc(`spares ${spared.map(boardName).join(', ')}`) : '', harder ? esc(`${boardName(harder)} at Disadvantage`) : '', roll, saveWord(spellOdds(caught[0]?.id))])), cast(true));
    }
    const friend = s.needsTarget === 'ally';
    if (isMultiTargetSpell(s)) {
      const n = state.aimTargets.length;
      if (s.beams) return top + pushHtml(s) + line(titled(name, dotted([n ? beamsHtml(s) : `${multiTargetCount(s)} beams: pick targets`, amount && `${amount} each`])), cast(n > 0));
      return top + line(titled(name, dotted([`${n} of ${multiTargetCount(s)}`, n ? esc(state.aimTargets.map(called).join(', ')) : friend ? 'Pick friends' : 'Pick targets'])), cast(n > 0));
    }
    const target = state.aimLock?.targetId && onBoard(v, state.aimLock.targetId);
    if (!target) return top + line(titled(name, friend ? 'Pick a friend' : 'Pick a target'), cast(false));
    if (s.tends) {
      const t = tending(s), step = n => `<button type="button" data-do="amount:${n}" ${n < 0 ? (t.amount <= 0 ? 'disabled' : '') : t.amount >= t.most ? 'disabled' : ''}>${n < 0 ? '−' : '+'}${Math.abs(n)}</button>`;
      const row = chipRow('How much', [step(-5), step(-1), step(1), step(5), ...(t.ill ? [`<button type="button" data-do="lifts:" aria-pressed="${t.lifts}">End ${esc(s.tends.lifts.join(', '))} <small>${s.tends.cost}</small></button>`] : [])]);
      return row + line(oddsHtml('', target, dotted([name, `<b>${t.amount}</b> healed`, `${s.tends.left - t.amount - (t.lifts ? s.tends.cost : 0)} left`])), cast(t.amount > 0 || t.lifts));
    }
    const o = spellOdds(target.id);
    if (s.strike && state.resume && o?.enabled !== false) return top + line(oddsHtml('', target, dotted([`<b>${v.struck?.critical ? 'Critical hit' : 'Hit'}</b>`, name, spellSpan(s) ? `+${spellSpan(s)} damage` : '']), o?.expected ?? 0), cast(true));
    if (o?.enabled === false) return top + line(oddsHtml('–', target, esc(shortNo(o.reason)), 0), cast(false));
    if (o?.thing) return top + line(oddsHtml(`${o.chance}%`, target, thingSub(v, target), o.onHit, reasonsHtml(o)), cast(true));
    const hits = o && !s.healing && o.kind !== 'auto' && o.kind !== 'sure';
    const hit = o && !s.healing && o.chance ? Math.round((100 * o.expected) / o.chance) : 0;
    return top + pushHtml(s) + line(oddsHtml(hits ? `${o.chance}%` : '', target, dotted([name, amount, saveWord(o)]), hit, hits ? reasonsHtml(o) : notesHtml(o)), cast(true));
  },

  items(v) {
    return `<div class="fc-tiles">${itemTiles(v).map(s => tile(thingName(s), `${spellHint(s)}${s.item.uses > 1 ? ` ×${s.item.left}` : ''}`, `spell:${s.name}`, !s.enabled && s.reason, `spell:${s.name}`)).join('')}</div>`;
  },

  spells(v) {
    const list = spellTiles(v), me = v.combatants.find(c => c.id === v.activeId);
    // Where every slot is of one level, they are the slots for all that is below it too.
    const only = me?.maxSlots?.filter(Boolean).length === 1 ? me.maxSlots.length : 0;
    return [...new Set(list.map(s => s.level))].sort((a, b) => a - b).map(level => {
      const from = level && level < only ? only : level, max = me?.maxSlots?.[from - 1] ?? 0, left = me?.slots?.[from - 1] ?? 0;
      const dots = level ? `<span class="fc-dots">${'<i class="fc-on"></i>'.repeat(left)}${'<i></i>'.repeat(Math.max(0, max - left))}</span>` : '';
      return `<div class="fc-row"><div class="fc-lvl" title="${level ? `Level ${from}: ${left} of ${max} slots left` : 'Free'}"><b>${level || '∞'}</b>${dots}</div>
        <div class="fc-tiles">${list.filter(s => s.level === level).map(s => tile(s.name, spellHint(s), `spell:${s.name}`, !s.enabled && s.reason, `spell:${s.name}`)).join('')}</div></div>`;
    }).join('');
  },

  actions: v => `<div class="fc-tiles">${actionTiles(v).map((a, i) => tile(a.name, `${esc(a.hint)}${a.bonus ? `<span class="fc-bonus" title="Bonus action">${Icon.pip.bonus(true)}</span>` : ''}`, `action:${i}`, a.off, a.spell && `spell:${a.spell}`)).join('')}</div>`,

  end(v) {
    const left = v.turn?.attacksRemaining || flurryLeft(v);
    return line(titled(left ? `${left} attack${left === 1 ? '' : 's'} left` : 'Action not used'), go('End turn', 'cmd:end'));
  },

  look(v) {
    const c = lookedAt(), b = x => `<b>${x}</b>`, hp = c.hp != null ? `HP ${b(`${Math.max(0, c.hp)}/${c.maxHp}`)}` : '';
    // A thing, not a creature (D87).
    if (!c.side) return heading(esc(c.name), dotted([c.broken ? 'Broken' : '', hp, c.ac != null ? `AC ${b(c.ac)}` : '', esc(c.use?.attack?.damage ?? ''), (c.blast || c.holds) && !c.broken ? thingSub(v, c) : '']));
    const now = dotted([c.conditionText, [...new Set(c.boons ?? [])].join(', '), c.concentration ? `Holding ${c.concentration}` : '', c.aura ? `${c.aura.names.join(', ')}: ${c.aura.feet} ft` : '', c.dodging ? 'Dodging' : '', c.watching ? 'On overwatch' : '', c.legendaryResistances ? `Will shrug off ${c.legendaryResistances} more` : '', c.id === v.activeId && v.turn?.disengaged ? 'Disengaged' : '',
      c.heals ? (c.heals.stopped ? 'Burned: will not heal next turn' : `Heals ${c.heals.amount} a turn${c.heals.stops.length ? `, unless hit by ${c.heals.stops.join(' or ')}` : ''}`) : '']);
    return `<div class="fc-line">${faceHtml(c, 'fc-large')}<div class="fc-grow">${titled(esc(c.name), dotted([hp + (c.temporaryHp ? ` +${c.temporaryHp}` : ''), `AC ${b(c.ac)}`, c.speed != null ? `Move ${c.speed}` : '', c.strikes ? `${esc(c.strikes.name)} ${span(c.strikes)}` : '']))}${now ? `<div class="fc-now">${esc(now)}</div>` : ''}</div>
      ${c.characterKey || c.monsterKey ? '<button type="button" class="fc-sheet" data-do="sheet">Sheet</button>' : ''}${cross()}</div>`;
  },

  read() {
    const r = state.read;
    return `${heading(esc(r.title), esc(r.sub))}${r.facts?.length ? `<div class="fc-sub">${dotted(r.facts.map(esc))}</div>` : ''}${r.text ? `<p class="fc-text">${esc(r.text)}</p>` : ''}${r.more ? `<p class="fc-text fc-sub">${esc(r.more)}</p>` : ''}`;
  },

  goals: v => `${heading('Goals')}<ul class="fc-goals">${(v.objectives ?? []).map(o =>
    `<li class="${o.done ? 'fc-done' : o.failed ? 'fc-failed' : ''}">${o.kind === 'victory' ? Icon.run : Icon.warn}<span class="fc-grow">${esc(o.text)}</span>${o.progress ? `<b>${esc(o.progress)}</b>` : ''}</li>`).join('')}</ul>`,

  over(v) {
    const won = v.winner === 'party', down = v.combatants.filter(c => c.side === 'party' && !c.called && c.hp <= 0).map(boardName);
    return `<div class="fc-line">${cross()}<div class="fc-grow">${titled(won ? 'Won' : 'Lost', won && down.length ? `${esc(down.join(' and '))} went down` : `Round ${v.round}`)}</div>${go('Continue', 'onward')}</div>`;
  },

  // The insides of these three stand in index.html; only the heading is written here.
  log: () => heading('What happened'),
  menu: v => heading(esc(v.map.name), `Round ${v.round ?? 1}`),
  help: () => heading('Help'),
};

/** A choice in a list. Greyed out, it still answers a tap, with why. */
const tile = (name, hint, does, off, read) => `<button type="button" class="fc-tile" data-do="${esc(does)}"${read ? ` data-read="${esc(read)}"` : ''}${off ? ` aria-disabled="true" data-no="${esc(off)}"` : ''}>${esc(name)}${hint ? `<small>${hint}</small>` : ''}</button>`;

/** What the chosen slot's dice can come to. */
function spellSpan(s) {
  const at = effectiveCastAt(s);
  return span((s.slotOptions ?? []).find(o => o.level === at) ?? s);
}

/** The few words under a spell's name: what it comes to, or whom it is for, and a triangle if it is a bonus action. */
function spellHint(s) {
  const n = multiTargetCount(s), roll = spellSpan(s);
  const words = roll ? `${s.beams && n > 1 ? `${n} × ` : ''}${roll}${s.healing ? ' healed' : ''}${s.area ? ' area' : ''}`
    : s.area ? 'Area' : s.needsTarget === 'self' ? 'You' : n > 1 ? `${n} ${s.needsTarget === 'ally' ? 'friends' : 'targets'}`
      : s.needsTarget === 'ally' ? 'A friend' : s.needsTarget === 'point' ? `${s.range || 30} ft` : '';
  return `${esc(words)}${s.cost === 'bonus' ? `<span class="fc-bonus" title="Bonus action">${Icon.pip.bonus(true)}</span>` : ''}`;
}

/** How far up (or down) a square is from where the mover stands, in feet. */
function climbTo(v, to) {
  const levels = v.map.levels, me = v.combatants.find(c => c.id === v.activeId)?.position;
  if (!levels || !me) return 0;
  return 5 * ((levels[to.y * v.map.width + to.x] ?? 0) - (levels[me.y * v.map.width + me.x] ?? 0));
}

/** "Too far" or "No view": what keeps a target out of reach, in the words the board uses too. */
function shortNo(reason) {
  if (/line of sight|total cover|see/i.test(reason ?? '')) return 'No view';
  if (/reach|beyond|range|within|away/i.test(reason ?? '')) return 'Too far';
  return reason ? reason.charAt(0).toUpperCase() + reason.slice(1) : 'Not possible';
}

// ------------------------------------------------------------ drawing them
/**
 * Draw the card and the bar from the state. Called by every `render()` and, on
 * its own, wherever a choice changes without one. Text that did not change is
 * not written again, so a button keeps its focus and a list its place.
 */
function renderCard() {
  const v = state.view, box = $('card'), kind = cardKind();
  box.hidden = !kind;
  box.dataset.kind = kind ?? '';
  write($('cardBody'), kind ? CARD[kind](v) : '');
  if (state.cardWas !== kind) { state.cardWas = kind; box.scrollTop = 0; }
  // A row longer than a phone is wide shows what is chosen in it.
  for (const row of $('cardBody').querySelectorAll('.fc-chips')) {
    const on = row.querySelector('[aria-pressed="true"]'), past = on ? on.offsetLeft + on.offsetWidth - row.offsetLeft - row.clientWidth : 0;
    if (past > row.scrollLeft) row.scrollLeft = past + 8;
  }
  if (!ultrawideMQ.matches) $('logBody').hidden = kind !== 'log';
  $('menuBody').hidden = kind !== 'menu';
  $('helpBody').hidden = kind !== 'help';
  $('menuBtn').setAttribute('aria-expanded', String(kind === 'menu' || kind === 'help'));
  write($('bar'), v?.map ? barHtml(v) : '');
  clearOfCard();
}

function write(el, html) {
  if (el.written === html) return;
  el.written = html;
  el.innerHTML = html;
}

/** The faces along the top, in the order they act. Whose turn it is has the gold frame. */
function renderFaces(v) {
  const pool = new Map((v.combatants ?? []).map(c => [c.id, c]));
  write($('faces'), (v.order ?? []).map(o => {
    const c = pool.get(o.id) ?? o;
    const cls = `fc-who${o.side === 'party' ? '' : ' fc-foe'}${o.id === v.activeId && !v.over ? ' fc-turn' : ''}${o.hp <= 0 ? ' fc-down' : ''}${o.id === state.inspectId ? ' fc-seen' : ''}`;
    const label = `${o.name}, ${Math.max(0, o.hp)} of ${o.maxHp} health${o.conditionText ? `, ${o.conditionText}` : ''}`;
    return `<li><button type="button" class="${cls}" data-do="face:${esc(o.id)}" data-read="face:${esc(o.id)}" title="${esc(o.name)}" aria-label="${esc(label)}">${faceHtml(c)}${hpHtml(o)}${o.conditionText && o.hp > 0 ? '<em></em>' : ''}</button></li>`;
  }).join(''));
  // Follow the turn (B8): once a turn, on the next frame, so nothing is measured mid-render (D64).
  if (state.stripTurn !== v.activeId) {
    state.stripTurn = v.activeId;
    requestAnimationFrame(() => $('faces').querySelector('.fc-turn')?.scrollIntoView({ block: 'nearest', inline: 'center' }));
  }
}

/** What people call them: `Brother Oram` is Oram, `Sera Valen` is Sera. */
const partyName = name => window.Tavern?.dom?.first(name) ?? name.trim().split(/\s+/)[0];

/** The one line at the top that says what just happened. It fades; `hold` keeps it up against the next line. */
function tick(text, hold = 0) {
  const el = $('tick'), now = performance.now();
  if (!text || (now < (state.tickHeld ?? 0) && !hold)) return;
  state.tickHeld = now + hold;
  el.textContent = text;
  el.classList.remove('fc-old');
  clearTimeout(state.tickTimer);
  state.tickTimer = setTimeout(() => el.classList.add('fc-old'), 4000 + hold);
}

/** The end of a fight is announced once, after the last blow has been seen. */
function announceEnd(v) {
  if (!v.over) { state.overSeen = false; if (state.overlay === 'over') state.overlay = null; return; }
  if (state.overSeen || state.busy) return;
  state.overSeen = true;
  setTimeout(() => {
    if (!state.view?.over || window.Adventure?.covering() || prebattleOpen()) return;
    putAway();
    dropChoice();
    state.overlay = 'over';
    render();
  }, 900);
}

/** On from a decided fight: the campaign's next page, or the battles to choose from. */
function onward() {
  if (state.view?.phase === 'fight') { window.Adventure.onward(); return; }
  state.overlay = null;
  render();
  openPrebattle();
}

// ------------------------------------------------------------ pressing them
const DOES = {
  back: () => closeCard(),
  cmd: name => COMMANDS[name](),
  me: () => { putAway(); render(); recenter(); },
  skip: () => { state.fastForward = true; renderCard(); },
  onward: () => onward(),
  react: choice => settleReactionPrompt(choice),
  habit: habit => setReactionHabit(habit),
  move: () => commitMove(),
  attack: () => commitAttack(),
  cast: () => commitCast(),
  hover: el => { state.moveLock.hover = el.checked; },
  weapon: i => switchWeapon(attackWays(state.view)[Number(i)].tw),
  trick: name => pickTrick(name),
  swap: name => pickSwap(name),
  choice: name => pickChoice(name),
  slot: level => setSpellSlot(Number(level)),
  alters: () => { state.altersOpen = !state.altersOpen; renderCard(); },
  alter: entry => pickAlter(entry),
  // A bigger creature may not fit where a smaller one would.
  word: name => { state.word = name; if (state.aiming?.needsTarget === 'point') askAimAgain(); renderCard(); },
  words: () => { state.wordsOpen = true; renderCard(); },
  still: () => { state.still = !state.still; renderCard(); },
  wall: what => changeWall(what),
  with: id => { state.with = state.with === id ? null : id; askAimAgain(); },
  ride: name => offerStrike(name),
  amount: n => { const t = tending(state.aiming); state.amount = Math.max(0, Math.min(t.most, t.amount + Number(n))); renderCard(); },
  lifts: () => { state.lifts = !state.lifts; renderCard(); },
  spell: name => { const s = (state.view.spells ?? []).find(x => x.name === name); if (s && !state.busy) startAim(s); },
  action: i => {
    const a = actionTiles(state.view)[Number(i)];
    if (!a || state.busy) return;
    state.card = null;
    if (a.spell) DOES.spell(a.spell); else if (a.use) chooseObjectUse(a.use); else act(a.act);
  },
  face: id => {
    // While a target is being picked, a face is that creature, wherever it stands on the board.
    const who = (state.view.combatants ?? []).find(c => c.id === id);
    if (who && state.targetingWeapon && mayAttack(who)) proposeAttack(id);
    else if (state.aiming && state.tokenEls.get(id)?.classList.contains('targetable')) state.tokenEls.get(id).click();
    else if (state.inspectId === id && cardKind() === 'look') { closeCard(); return; } else lookAt(id);
    showCreature(id);
  },
  sheet: () => openSheetFor(lookedAt()),
};

/** Hold a tile, or right-click it, to read what it is. */
function readThing(what) {
  const v = state.view, at = what.indexOf(':'), name = what.slice(at + 1);
  if (what.startsWith('face:')) { lookAt(name); showCreature(name); return; }
  if (what.startsWith('trick:')) {
    const t = TRICKS[name], x = v.tricks;
    state.read = { title: t.name, sub: 'Cunning Strike', facts: ['Costs 1d6 of the Sneak Attack', t.save ? `${t.save} save, DC ${x.dc}` : ''].filter(Boolean), text: t.text };
  } else if (what.startsWith('choice:')) {
    const x = v.choices.find(c => c.name === name);
    state.read = { title: x.name, sub: x.of === x.name ? '' : x.of, facts: [], text: `${x.card}.` };
  } else if (what.startsWith('alter:')) {
    const x = state.aiming?.alters?.find(y => y.name === name);
    if (!x) return;
    state.read = { title: x.name, sub: x.of === x.name ? '' : x.of, facts: [x.pool ? `${x.cost} ${x.pool}` : '', x.off ?? ''].filter(Boolean), text: `${x.card}.` };
  } else if (what.startsWith('word:')) {
    const w = state.aiming?.words?.find(y => y.name === name);
    if (!w) return;
    state.read = { title: w.name, sub: state.aiming.name, facts: w.off ? [w.off] : [], text: `${w.card}.` };
  } else if (what.startsWith('swap:')) {
    state.read = { title: name, sub: 'Weapon mastery', facts: [], text: v.swaps.find(m => m.name === name)?.text ?? attackLockRow()?.masteryText ?? '' };
  } else if (what.startsWith('weapon:')) {
    const way = attackWays(v)[Number(name)], w = way.weapon;
    if (way.spell) { readThing(`spell:${way.name}`); return; }
    if (way.strike) { state.read = { title: way.name, sub: 'Bonus action', facts: way.strike.pool ? [way.strike.pool] : [], text: `${way.strike.card}.` }; state.overlay = 'read'; render(); return; }
    state.read = way.does ? {
      title: way.name, sub: 'In place of one attack', facts: ['Reach 5 ft', 'STR or DEX save', 'Up to one size bigger than you'],
      text: way.tw.shove === 'push' ? 'Pushes them 5 feet away from you: off a ledge, into the water, out of cover. No damage of its own.'
        : way.tw.shove === 'grapple' ? 'Takes hold of them with a free hand, so not with a shield. They cannot move, and attack anybody but you at Disadvantage. It ends when they break free, or you are no longer beside them.'
        : 'Knocks them Prone: attacks from beside them have Advantage, shots from afar Disadvantage, and standing up costs them half their move.',
    } : {
      title: w.name, sub: `+${w.toHit} to hit · ${w.damage}`,
      facts: [w.reach ? `Reach ${w.reach} ft` : '', w.range ? `Range ${w.range}/${w.longRange} ft` : ''].filter(Boolean),
      text: w.masteryText ? `${w.mastery}: ${w.masteryText}` : '',
    };
  } else {
    const s = (v.spells ?? []).find(x => x.name === name);
    if (!s) return;
    const dice = (s.slotOptions ?? []).find(o => o.level === effectiveCastAt(s))?.dice;
    state.read = {
      title: thingName(s),
      sub: dotted([fromItem(s) ? (s.item.uses ? `${s.item.left} of ${s.item.uses} left` : 'Item') : s.level ? `Level ${s.level}` : 'Cantrip', { bonus: 'Bonus action', reaction: 'Reaction', free: 'No action' }[s.cost] ?? 'Action', s.concentration ? 'Concentration' : '']),
      facts: [s.rangeText, s.area ? areaLabel(s.area) : '', dice ? `${dice} ${s.healing ? 'healed' : s.damageTypes?.[0] ?? ''}` : '', s.save ? `${s.save.toUpperCase()} save` : '', s.duration].filter(Boolean),
      text: s.description, more: s.higherLevel,
    };
  }
  state.overlay = 'read';
  render();
}

/** How long a finger rests before it means "tell me about this" rather than "this". */
const HOLD_MS = 450;

/** One listener for the bar, the card and the faces: a press does what `data-do` says; a hold reads `data-read`. */
function wireCard() {
  let held = 0, timer = 0;                              // `held`: when a hold last opened something, so its own lift is not a press
  for (const box of [$('dock'), $('faces')]) {
    box.addEventListener('click', ev => {
      const el = ev.target.closest('[data-do]');
      if (performance.now() - held < 700) { held = 0; ev.preventDefault(); return; }
      if (!el || el.disabled) return;
      if (el.dataset.no) { showToast(el.dataset.no.charAt(0).toUpperCase() + el.dataset.no.slice(1)); return; }
      const does = el.dataset.do, at = does.indexOf(':');
      if (at < 0) DOES[does](el); else DOES[does.slice(0, at)](does.slice(at + 1));
    });
    box.addEventListener('pointerdown', ev => {
      const el = ev.target.closest('[data-read]');
      clearTimeout(timer);
      if (el && ev.button === 0) timer = setTimeout(() => { held = performance.now() + 60000; readThing(el.dataset.read); }, HOLD_MS);
    });
    for (const type of ['pointercancel', 'scroll']) box.addEventListener(type, () => clearTimeout(timer), true);
    box.addEventListener('contextmenu', ev => {
      const el = ev.target.closest('[data-read]');
      if (ev.target.closest('.fc-text')) return;        // text to read can still be copied
      ev.preventDefault();
      if (el && !held) { clearTimeout(timer); readThing(el.dataset.read); }
    });
  }
  // The finger that held may lift over whatever the card shows by then.
  window.addEventListener('pointerup', () => { clearTimeout(timer); if (held) held = performance.now(); setTimeout(() => { if (performance.now() - held > 250) held = 0; }, 300); }, true);
  $('menuBtn').innerHTML = Icon.menu;
  $('menuBtn').onclick = () => openOverlay('menu');
  $('tick').onclick = () => openOverlay('log');
  // How much of the board the bar and the card cover: told by the browser, never measured mid-render (D64).
  new ResizeObserver(() => $('app').style.setProperty('--fc-dock', `${dockHeight()}px`)).observe($('card'));
}

/** The height of the bar, and of the card when one is up. */
const dockHeight = () => $('bar').offsetHeight + ($('card').hidden ? 0 : $('card').offsetHeight);

/** Slide the board, never the card, when the card would cover what the choice is about. */
function clearOfCard() {
  if (state.clearing) return;
  state.clearing = true;
  requestAnimationFrame(() => {
    state.clearing = false;
    const on = ['move', 'aim', 'attack', 'react', 'look'].includes(cardKind()) ? choiceAnchor() : null;
    if (!on) { state.clearedFor = null; return; }
    const card = $('card').getBoundingClientRect();
    const key = `${on.id ?? `${on.cell.x},${on.cell.y}`}:${Math.round(card.height)}`;
    if (!card.height || state.clearedFor === key) return;
    state.clearedFor = key;
    slideClear3D(on, card);
  });
}

/** What the card is about, on the board: a creature or a square. */
function choiceAnchor() {
  const v = state.view;
  if (!v?.map) return null;
  if (state.reactionAt !== null && state.reactionAsk?.cells) return { cell: { x: state.reactionAt % v.map.width, y: Math.floor(state.reactionAt / v.map.width) } };
  if (state.reactionAsk) { const c = v.combatants.find(x => x.name === state.reactionAsk.reactorName); return c?.position ? { id: c.id } : null; }
  if (state.inspectId) return state.tokenEls?.has(state.inspectId) ? { id: state.inspectId } : null;
  if (state.moveLock) return { cell: state.moveLock.to, footprint: v.combatants.find(c => c.id === v.activeId)?.footprint ?? 1 };
  if (state.aimLock?.targetId) return { id: state.aimLock.targetId };
  if (state.aimLock?.at) return { cell: state.aimLock.at };
  if (state.attackLock) return { id: state.attackLock.targetId };
  return null;
}

;
// --- app/intro.js
/**
 * The scripted pre-battle intro (D85): `scenario.intro`'s steps, run in order
 * before the first turn of a fight that has one, exactly the design doc's
 * bullet list -- camera, say, banner -- built on pieces that already exist
 * rather than a fourth animation mechanism: `frameAndSettle` (D52, already
 * respects reduced motion by cutting instead of panning) for camera, the
 * existing speech bubbles (D55) for a line, and one small overlay of its own
 * for the banner card.
 *
 * `playIntro` is the one entry point `workspace-menu.js`'s battle-entry
 * paths call, always awaited before `runEnemyTurns()` -- so enemy turns wait
 * for the intro exactly the way they already wait for the pre-battle screen.
 */

/** How long a line of dialogue or a banner earns to be read, floored and capped. */
function introReadMs(text) {
  return Math.max(1100, Math.min(4200, text.length * 45));
}

/** The combatant a `say` step's `who` names -- exact name, then a numbered duplicate ("Kobold Warrior" -> "Kobold Warrior 1"), then base name. */
function findIntroSpeaker(v, who) {
  const pool = v.combatants ?? [];
  return pool.find(c => c.name === who)
    ?? pool.find(c => c.baseName === who)
    ?? pool.find(c => c.name.startsWith(`${who} `));
}

/** Board-coordinate points for a camera step (D85): every living combatant of a side, or one named cell. */
function introCameraPoints(v, camera) {
  return introCameraCells(v, camera).map(c => cellCentre(c, c.footprint));
}

/** The same step as grid squares (`{ x, y, footprint }`), the way the 3D camera frames it. */
function introCameraCells(v, camera) {
  if (camera === 'enemies' || camera === 'party') {
    return (v.combatants ?? [])
      .filter(c => c.side === (camera === 'enemies' ? 'enemy' : 'party') && c.hp > 0 && c.position)
      .map(c => ({ x: c.position.x, y: c.position.y, footprint: c.footprint ?? 1 }));
  }
  return [{ x: camera.x, y: camera.y, footprint: 1 }];
}

function showIntroBanner(banner) {
  const el = $('introBanner');
  $('introBannerTitle').textContent = banner.title;
  $('introBannerObjective').textContent = banner.objective ?? '';
  $('introBannerObjective').hidden = !banner.objective;
  el.hidden = false;
  // Retriggers the fade-in/hold/fade-out keyframe (`en-banner-fade`) even if
  // this exact element was shown a moment ago -- a fresh class add restarts
  // a CSS animation, a class already present does not.
  el.classList.remove('en-intro-showing');
  void el.offsetWidth;                  // force a reflow between remove and add
  el.classList.add('en-intro-showing');
}

function hideIntroBanner() {
  const el = $('introBanner');
  el.hidden = true;
  el.classList.remove('en-intro-showing');
}

/**
 * Run one scenario's intro to completion (or until skipped/dismissed).
 * Resolves once the board is ready for the first turn to actually run --
 * `workspace-menu.js`'s battle-entry helper awaits this before its own call
 * to `runEnemyTurns()`.
 */
async function playIntro(steps) {
  if (!steps?.length || !state.introsEnabled) return;
  const v = state.view;
  if (!v) return;

  state.busy = true;
  $('introScrim').hidden = false;

  let skipToBanner = false;
  let dismissed = false;
  let unblock = null;
  const wait = ms => new Promise(resolve => {
    unblock = resolve;
    setTimeout(resolve, ms);
  });

  // A tap anywhere skips to the banner; once the banner itself is showing, a
  // second tap dismisses it. Escape (boot.js's keydown handler) always ends
  // the intro outright, from any point in it.
  // A skip also lands a 3D camera glide where it was going, rather than
  // letting it drift on under the banner.
  state.introTapHandler = () => {
    if (skipToBanner) dismissed = true;
    skipToBanner = true;
    window.Board3DView?.settle();
    unblock?.();
  };
  state.introEscapeHandler = () => {
    dismissed = true;
    skipToBanner = true;
    window.Board3DView?.settle();
    unblock?.();
  };

  await window.Board3DView?.ready?.();
  for (const step of steps) {
    if (dismissed) break;

    if (step.camera !== undefined) {
      if (skipToBanner) continue;
      // The 3D board flies its own camera onto the side and frames it; the
      // 2D board scrolls to it if it is not already in view (D52's rule).
      if (board3dActive()) await window.Board3DView.introShot(introCameraCells(v, step.camera));
      else await frameAndSettle(introCameraPoints(v, step.camera));
      if (dismissed) break;
      await wait(step.hold ?? 700);
    } else if (step.say !== undefined) {
      if (skipToBanner) continue;
      const who = findIntroSpeaker(v, step.say.who);
      if (who?.position && window.Bubble) {
        Bubble.show(state.speechLayer, bubbleAnchor(who), step.say.line,
          { tone: 'say', party: who.side === 'party' });
      }
      await wait(step.hold ?? introReadMs(step.say.line));
    } else if (step.banner !== undefined) {
      if (dismissed) break;
      showIntroBanner(step.banner);
      await wait(step.hold ?? introReadMs(`${step.banner.title} ${step.banner.objective ?? ''}`));
      hideIntroBanner();
      break;                            // the banner is the intro's own last word
    }
  }

  $('introScrim').hidden = true;
  state.introTapHandler = null;
  state.introEscapeHandler = null;
  state.busy = false;
  // The 3D camera was flown away for the intro: bring it back to the turn.
  window.Board3DView?.introEnd();
}

/**
 * How a fight opens (D115): from high up, everybody on both sides runs in to
 * their places at once, and the camera swoops down to whoever goes first. Only
 * on the 3D board; a tap or Escape goes straight to the end of it, and the
 * menu's "Intros: Skip", reduced motion and Fast-forward leave it out.
 */
async function playRunIn(v) {
  const list = v?.opening ?? [], board = window.Board3DView;
  if (!list.length || !state.introsEnabled || reducedMotion() || state.fastForward || !board3dActive()) return;
  let skipped = false, unblock = null;
  const wait = ms => (skipped ? null : new Promise(resolve => { unblock = resolve; setTimeout(resolve, ms); }));
  const skip = () => { skipped = true; board.fallIn(); board.settle(); unblock?.(); };
  state.busy = true;
  state.runningIn = true;
  $('introScrim').classList.add('en-intro-clear');
  $('introScrim').hidden = false;
  state.introTapHandler = state.introEscapeHandler = skip;
  try {
    // In place before the loading screen lifts, so nobody is seen standing where they are about to run to.
    board.muster(list);
    render();
    await board.ready();
    await wait(450);
    if (!skipped) {
      const ms = board.runIn(list);
      await wait(ms * 0.45);
      if (!skipped) await Promise.race([board.swoop(2100), new Promise(resolve => { unblock = resolve; })]);
    }
  } finally {
    board.fallIn();
    board.openOn();
    $('introScrim').hidden = true;
    $('introScrim').classList.remove('en-intro-clear');
    state.introTapHandler = state.introEscapeHandler = null;
    state.runningIn = false;
    state.busy = false;
    render();
  }
}

$('introScrim').onclick = () => state.introTapHandler?.();

/** "Intros: Play / Skip" (☰ menu): the owner's decision 2 -- they play every time, with this opt-out. */
function paintIntrosBtn() {
  const btn = $('introsBtn');
  if (!btn) return;
  btn.textContent = `Intros: ${state.introsEnabled ? 'Play' : 'Skip'}`;
  btn.setAttribute('aria-pressed', String(state.introsEnabled));
}
$('introsBtn').onclick = () => {
  state.introsEnabled = !state.introsEnabled;
  try { localStorage.setItem('sim-intros', state.introsEnabled ? 'play' : 'skip'); } catch {}
  paintIntrosBtn();
};
paintIntrosBtn();
