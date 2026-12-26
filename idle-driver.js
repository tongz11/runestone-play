/**
 * One idle loop for every animated token on the page (D39).
 *
 * The maths lives in the engine (`sim/engine/idle.ts`) and arrives as a module
 * on `window.Idle`. This file owns the part that cannot live there: which
 * elements exist right now, whether each is idle, and writing the numbers out.
 *
 * It is shared rather than duplicated because there are two callers with the
 * same needs and different state -- the board, whose tokens come and go as the
 * grid re-renders, and the character sheet, which has exactly one. A second
 * copy of the sampling would be a second thing to keep in step.
 *
 * The transform is composed from CSS custom properties rather than a rebuilt
 * transform string, so a flip stays declarative and an update is four number
 * writes. Values are written only when they actually changed.
 */
(() => {
  const entries = new Map();
  let running = false;
  let lastAt = 0;

  const setVar = (el, name, value, last) =>
    (Math.abs(value - last) < 1e-4 ? last : (el.style.setProperty(name, value), value));

  /**
   * Register an element.
   *
   * `isIdle` is asked every frame and may return `null` to mean "this token no
   * longer exists" -- the board needs that, because a combatant can leave the
   * view between frames and the driver should forget it rather than animate a
   * ghost.
   */
  function track(key, el, meta, options = {}) {
    if (!window.Idle || !el) return null;
    const {
      isIdle = () => true,
      minTravelPx = 4.5,
      maxGain = 8,
      drawnHeight = 0,
      // D88: a flyer's persistent altitude, in authored pixels -- live state
      // (the combatant's own band, read fresh every render), not part of the
      // frozen `meta` a controller is built from once. Defaulting to 0 means
      // a token that never passes this is exactly as it was before D88.
      airLiftPx = 0,
    } = options;

    let entry = entries.get(key);
    // Controllers survive a re-render, so the breathing does not restart every
    // time the board is rebuilt -- that was visible as a hitch on every move.
    if (!entry || entry.ctrl.meta.tokenId !== meta.tokenId) {
      entry = { ctrl: window.Idle.createIdleController(meta) };
      entries.set(key, entry);
    }
    entry.el = el;
    entry.isIdle = isIdle;

    const ctrl = entry.ctrl;
    ctrl.airLift = airLiftPx;
    el.style.transformOrigin =
      `${(ctrl.sample.pivotX * 100).toFixed(3)}% ${(ctrl.sample.pivotY * 100).toFixed(3)}%`;

    // Amplitudes are authored against a 128 x 192 frame. Drawn smaller, the
    // spec's one-pixel breath becomes a fraction of a pixel: proportionally
    // correct and completely invisible. The engine works out the lift.
    const drawn = drawnHeight || el.getBoundingClientRect().height;
    if (drawn > 0) ctrl.displayGain = window.Idle.displayGainFor(ctrl, drawn, minTravelPx, maxGain);

    start();
    return ctrl;
  }

  function untrack(key) {
    entries.delete(key);
  }

  function frame(now) {
    running = true;
    requestAnimationFrame(frame);
    const Idle = window.Idle;
    if (!Idle) return;

    const t = now / 1000;
    const dt = lastAt ? Math.min(0.1, t - lastAt) : 0;
    lastAt = t;
    if (document.hidden) return;                  // respect a backgrounded tab

    for (const [key, entry] of entries) {
      const { el, ctrl } = entry;
      if (!el || !el.isConnected) { entries.delete(key); continue; }

      const idle = entry.isIdle();
      if (idle === null) { entries.delete(key); continue; }

      Idle.advanceBlend(ctrl, dt, idle);
      if (ctrl.weight === 0 && el.dataset.idleClean === '1') continue;   // nothing to write
      const s = Idle.sampleIdle(ctrl, t);

      // Fractions of the frame become percentages of the element, so motion
      // scales with the token automatically at any size.
      el._ix = setVar(el, '--ix', +(s.x * 100).toFixed(3), el._ix ?? 0);
      el._iy = setVar(el, '--iy', +(s.y * 100).toFixed(3), el._iy ?? 0);
      el._ir = setVar(el, '--ir', +s.rotation.toFixed(4), el._ir ?? 0);
      el._isx = setVar(el, '--isx', +s.scaleX.toFixed(5), el._isx ?? 1);
      el._isy = setVar(el, '--isy', +s.scaleY.toFixed(5), el._isy ?? 1);
      el.dataset.idleClean = ctrl.weight === 0 ? '1' : '0';
    }
  }

  function start() {
    if (running) return;
    requestAnimationFrame(frame);
  }

  /** Metadata for a sprite sheet's `idle` block, with the engine's defaults. */
  function metaFor(tokenId, sheet) {
    const m = sheet?.idle ?? {};
    return {
      tokenId,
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

  window.IdleDriver = { track, untrack, start, metaFor, entries };
})();
