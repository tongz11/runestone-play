/**
 * Speech bubbles (D55).
 *
 * A creature says something when it acts, chosen by what it is doing: a melee
 * swing, a shot from cover, a spell, a retreat. Lines are looked up
 * creature-first, then by AI profile, then from a default pool, so a Goblin
 * Warrior sounds like itself and an unnamed skirmisher still sounds like a
 * skirmisher.
 *
 * Creatures with no language get *sounds* rather than sentences -- a wolf
 * snarls and a skeleton clacks. Putting words in their mouths reads worse than
 * saying nothing, and stage direction in italics is the comic convention for it.
 *
 * Pacing is the constraint that shaped everything else: this holds the turn for
 * a beat on a creature's **first** line only, and every line after that rides
 * alongside the action without costing time. A fight with five enemies cannot
 * afford a read-pause each.
 */
(() => {
  const HOLD_FIRST = 620;        // ms the opening line of a turn is held for
  const LIFETIME = 2200;         // ms a bubble stays up before it leaves
  const MAX_ON_SCREEN = 4;       // older bubbles are retired past this

  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  let lines = null;              // the catalogue, once fetched
  const spokenThisTurn = new Set();
  const live = [];

  function load(data) { lines = data; }

  /**
   * The pool for one creature doing one thing.
   *
   * Creature first, then profile, then default -- and a creature entry that
   * lacks this trigger falls through rather than going silent, which is why the
   * lookup walks all three instead of stopping at the first table it finds.
   */
  function poolFor(who, trigger) {
    if (!lines) return null;
    const byName = lines.creatures?.[who.baseName ?? who.name];
    const byProfile = lines.profiles?.[who.aiProfile ?? 'default'];
    const fallback = lines.profiles?.default;
    for (const table of [byName, byProfile, fallback]) {
      const pool = table?.[trigger];
      if (Array.isArray(pool) && pool.length) return { pool, tone: table.tone ?? 'say' };
    }
    return null;
  }

  /** Deterministic per creature and round, so a re-render repeats the line. */
  function pick(pool, seed) {
    let h = 0;
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
    return pool[Math.abs(h) % pool.length];
  }

  function retire(el) {
    if (!el || el.dataset.leaving === '1') return;
    el.dataset.leaving = '1';
    el.classList.add('sb-leaving');
    setTimeout(() => el.remove(), 260);
  }

  /**
   * Put a bubble over a point on the board.
   *
   * `at` is in the board's own coordinates, the same ones the route and the
   * projectiles use, so a bubble tracks the token without being a child of it --
   * tokens are rebuilt on every render and a child would vanish mid-sentence.
   */
  function show(layer, at, text, { tone = 'say', party = false, ink = null } = {}) {
    if (!layer || !text) return null;

    const el = document.createElement('div');
    el.className = `sb sb-${tone}${party ? ' sb-party' : ''}`;
    el.style.left = `${at.x}px`;
    el.style.top = `${at.y}px`;
    if (ink) el.style.setProperty('--sb-chant-ink', ink);
    el.textContent = text;
    layer.appendChild(el);

    live.push(el);
    while (live.length > MAX_ON_SCREEN) retire(live.shift());
    setTimeout(() => {
      retire(el);
      const i = live.indexOf(el);
      if (i >= 0) live.splice(i, 1);
    }, LIFETIME);
    return el;
  }

  /**
   * Say the right thing for what just happened, and report how long the caller
   * should wait. Only the first line of a creature's turn is worth a pause.
   */
  function speak(layer, who, at, trigger, opts = {}) {
    if (!layer || !at || reduced()) return 0;
    const found = poolFor(who, trigger);
    if (!found) return 0;

    const key = `${who.id}:${opts.round ?? 0}`;
    const first = !spokenThisTurn.has(key);
    spokenThisTurn.add(key);

    const text = pick(found.pool, `${key}:${trigger}`);
    show(layer, at, text, {
      tone: opts.tone ?? found.tone,
      party: who.side === 'party',
      ink: opts.ink ?? null,
    });
    return first ? HOLD_FIRST : 0;
  }

  /** A caster's incantation, which follows the quip rather than replacing it. */
  function chant(layer, who, at, ink) {
    if (!layer || !at || reduced()) return 0;
    const found = poolFor(who, 'chant');
    if (!found) return 0;
    const text = pick(found.pool, `${who.id}:chant:${Math.floor(Date.now() / 1000)}`);
    show(layer, at, text, { tone: 'chant', party: who.side === 'party', ink });
    return 0;
  }

  /** Forget who has spoken, at the start of a new round. */
  function newRound() { spokenThisTurn.clear(); }

  function clear() {
    for (const el of live.splice(0)) el.remove();
    spokenThisTurn.clear();
  }

  window.Bubble = { load, speak, chant, show, newRound, clear, HOLD_FIRST };
})();
