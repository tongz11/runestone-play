/**
 * Attack animations: the melee lunge, the ranged draw and the projectile (D52).
 *
 * All one-shot and **awaited** by the caller, the way `walkRoute` already is,
 * rather than held on the state the way the seal is. The difference is that a
 * seal persists across renders and these do not: the board is rebuilt after
 * every action, so anything still moving when that happens is gone. Awaiting
 * them means the rebuild waits instead.
 *
 * The body animations take over the sprite's `transform` directly rather than
 * adding more custom properties to the composed idle transform. A WAAPI
 * animation outranks the cascade, so for ~400ms a strike simply owns the
 * property and hands it back; the idle driver keeps writing its own variables
 * underneath and resumes mid-breath with no jump.
 *
 * Everything here is `transform` and `opacity`.
 */
(() => {
  const NS = 'http://www.w3.org/2000/svg';

  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  /**
   * Wait for an animation, but never longer than it should have taken.
   *
   * A backgrounded tab stops advancing animations, and `finished` then never
   * settles -- measured: a 420ms strike had not resolved after 45 seconds with
   * the pane hidden. These are awaited inside the enemy-turn loop, which runs
   * once per AI decision, so without a ceiling a player switching tabs mid-round
   * comes back to a fight that has stopped dead.
   */
  const settle = (anim, ms) => Promise.race([
    anim.finished.catch(() => {}),           // the board was rebuilt under us
    new Promise(resolve => setTimeout(resolve, ms + 120)),
  ]);

  /**
   * Take over the sprite's transform for a beat.
   *
   * `mirrored` matters: art is drawn one way and flipped to face the other, so
   * an unsigned forward offset carries a mirrored creature backwards -- and
   * after D43 every enemy that opens a fight facing the party is mirrored, so
   * it would be all of them. `scaleX` is restated in every keyframe because
   * owning `transform` means owning the flip with it.
   */
  function body(sprite, mirrored, steps, duration) {
    if (!sprite || reduced()) return Promise.resolve();
    const f = mirrored ? -1 : 1;
    const frames = steps.map(s => ({
      offset: s.at,
      easing: s.ease,
      transform: `translateX(${(s.x * f).toFixed(1)}px) rotate(${(s.deg * f).toFixed(1)}deg) scaleX(${f})`,
    }));
    return settle(sprite.animate(frames, { duration, easing: 'ease-out' }), duration);
  }

  /**
   * Melee: wind back, then strike. Slow wind-up and fast blow -- a symmetric
   * ease reads as a wobble, and the asymmetry is what gives it weight.
   *
   * A creature whose attack has no swing arc -- bite, slam, gore -- keeps the
   * lunge and drops the rotation.
   */
  const melee = (sprite, { mirrored = false, rotate = true } = {}) => body(sprite, mirrored, [
    { at: 0, x: 0, deg: 0 },
    { at: 0.42, x: -7, deg: rotate ? -7 : 0, ease: 'ease-in' },
    { at: 0.68, x: 22, deg: rotate ? 14 : 0, ease: 'ease-out' },
    { at: 1, x: 0, deg: 0 },
  ], 420);

  /**
   * Ranged: settle back over the shot, release, and recoil.
   *
   * Smaller than the lunge and leaning the other way -- an archer braces
   * backwards rather than stepping into it, which also stops a bow shot reading
   * as a sword swing that happened to miss.
   */
  const draw = (sprite, { mirrored = false } = {}) => body(sprite, mirrored, [
    { at: 0, x: 0, deg: 0 },
    { at: 0.45, x: -6, deg: -5, ease: 'ease-out' },
    { at: 0.62, x: 4, deg: 3, ease: 'ease-in' },
    { at: 1, x: 0, deg: 0 },
  ], 360);

  /** A point on a quadratic Bezier at parameter t. */
  function atT(p0, p1, p2, t) {
    const u = 1 - t;
    return {
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    };
  }

  const strokePath = (d, colour, width, opacity, cls) => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', colour);
    p.setAttribute('stroke-width', String(width));
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    p.setAttribute('opacity', String(opacity));
    if (cls) p.setAttribute('class', cls);
    return p;
  };

  /**
   * Throw something along an arc from one square to another.
   *
   * The curve is sampled into keyframes rather than driven with `offset-path`,
   * for the same reason the seal's motes are: the browser interpolates between
   * the samples and nothing runs per frame. Sampling gives the heading for free,
   * so the projectile tilts along the arc.
   *
   * Sized against the cell rather than in fixed pixels, so it does not become a
   * speck at a quarter ratio or a girder at 4x. The first version was a 2.2px
   * hairline for 380ms and was genuinely easy to miss, hence the halo, the arc
   * left faintly behind it, and the slower flight.
   *
   * A miss overshoots rather than stopping at the target -- the server has
   * already decided the outcome by the time this plays, so without that every
   * shot would look like it connected.
   */
  function shoot(layer, from, to, { hit = true, kind = 'arrow', colour = 'currentColor', cell = 64 } = {}) {
    if (!layer || reduced()) return Promise.resolve();

    const dx = to.x - from.x, dy = to.y - from.y;
    const dist = Math.hypot(dx, dy) || 1;
    const end = hit ? to : { x: to.x + (dx / dist) * cell * 0.9, y: to.y + (dy / dist) * cell * 0.9 };
    // Arc height grows with the shot but is capped, or a shot across a big map
    // loops off the top of the board.
    const lift = Math.min(cell * 2.2, dist * 0.3);
    const ctrl = { x: (from.x + end.x) / 2, y: (from.y + end.y) / 2 - lift };
    const scale = Math.max(0.55, cell / 64);
    const len = 13 * scale;
    const wide = 3.2 * scale;

    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'shot');

    // The arc itself, faint, so the eye has a line to follow rather than
    // hunting for a small fast object.
    const d = `M ${from.x.toFixed(1)} ${from.y.toFixed(1)}`
      + ` Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
    const trail = strokePath(d, colour, wide * 0.55, 0.28);
    g.appendChild(trail);

    const head = document.createElementNS(NS, 'g');
    const shaft = kind === 'bolt'
      ? `M${-len * 0.8} 0 L${len * 0.55} 0`
      : `M${-len} 0 L${len * 0.7} 0 M${len * 0.7} 0 L${len * 0.2} ${-wide} M${len * 0.7} 0 L${len * 0.2} ${wide}`;
    // A halo under the projectile for the same reason the seal has one: a thin
    // line over a painted map dissolves into whatever was painted there.
    head.appendChild(strokePath(shaft, 'var(--shell-panel, #fff)', wide * 2.2, 0.85));
    head.appendChild(strokePath(shaft, colour, wide, 1));
    if (kind === 'bolt') {
      // A spell bolt reads as a mote of light with a core, not a dart: a soft
      // outer disc, then a bright centre so it still has a shape in motion.
      const halo = document.createElementNS(NS, 'circle');
      halo.setAttribute('r', String(wide * 2.6));
      halo.setAttribute('fill', colour);
      halo.setAttribute('opacity', '0.28');
      const core = document.createElementNS(NS, 'circle');
      core.setAttribute('r', String(wide * 1.15));
      core.setAttribute('fill', colour);
      head.insertBefore(halo, head.firstChild);
      head.insertBefore(core, halo.nextSibling);
    }
    g.appendChild(head);
    layer.appendChild(g);
    layer.hidden = false;

    const N = 14, frames = [];
    let prev = atT(from, ctrl, end, 0);
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const p = atT(from, ctrl, end, t);
      const next = atT(from, ctrl, end, Math.min(1, t + 1 / N));
      const a = Math.atan2(next.y - prev.y, next.x - prev.x) * 180 / Math.PI;
      prev = p;
      frames.push({
        offset: t,
        transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) rotate(${a.toFixed(1)}deg)`,
        opacity: hit ? 1 : (t > 0.8 ? (1 - t) / 0.2 : 1),
      });
    }

    // Flight time follows the distance rather than being fixed. A flat 520ms
    // made a shot across the board a blur -- the further it goes the faster it
    // had to travel, which is backwards. Clamped at both ends so an adjacent
    // throw is not ponderous and a cross-map shot does not hold up the turn.
    const cells = dist / cell;
    const duration = Math.round(Math.min(1500, Math.max(560, 320 + cells * 130)));
    const flight = head.animate(frames, { duration, easing: 'linear', fill: 'forwards' });
    // The arc fades in behind the shot and out after it, so it reads as a path
    // rather than a line someone drew on the board.
    trail.animate([{ opacity: 0 }, { opacity: 0.32, offset: 0.35 }, { opacity: 0 }],
      { duration: duration + 160, easing: 'ease-out' });
    return settle(flight, duration + 160).then(() => g.remove());
  }

  /**
   * The blow landing: the target flinches away from whatever hit it.
   *
   * No timing to estimate and no collision to detect -- every attack animation
   * is already awaited in order, so this is simply what happens next. A melee
   * lunge finishes, a projectile finishes, then the thing it hit reacts.
   *
   * `away` is which way to recoil, as a sign. Signing it by the attacker rather
   * than by the target's own facing is the point: a creature knocked back
   * *toward* the blow reads as walking into it.
   */
  function hurt(sprite, { away = 1, mirrored = false, heavy = false } = {}) {
    if (!sprite || reduced()) return Promise.resolve();
    const f = mirrored ? -1 : 1;
    const kick = heavy ? 13 : 8;
    const tilt = heavy ? 9 : 5;
    // The recoil is in screen space, so it is signed by the attacker's side and
    // not by the flip -- but `scaleX` still has to be restated, because taking
    // over `transform` takes over the flip with it.
    const frames = [
      { offset: 0, transform: `translateX(0) rotate(0deg) scaleX(${f})` },
      { offset: 0.22, easing: 'ease-out',
        transform: `translateX(${(kick * away).toFixed(1)}px) rotate(${(tilt * away).toFixed(1)}deg) scaleX(${f})` },
      { offset: 0.55, easing: 'ease-in-out',
        transform: `translateX(${(-kick * 0.3 * away).toFixed(1)}px) rotate(${(-tilt * 0.25 * away).toFixed(1)}deg) scaleX(${f})` },
      { offset: 1, transform: `translateX(0) rotate(0deg) scaleX(${f})` },
    ];
    const duration = heavy ? 380 : 280;
    return settle(sprite.animate(frames, { duration, easing: 'ease-out' }), duration);
  }

  /**
   * The number that floats off a creature that was just hit.
   *
   * Cheap and it is the clearest feedback available: a recoil says *something*
   * happened, the number says how much. Positioned in the board's own layer so
   * it is not a child of a token the next render will throw away.
   */
  function popNumber(layer, at, text, { colour = 'currentColor', cell = 64 } = {}) {
    if (!layer || reduced()) return Promise.resolve();
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'shot');
    const size = Math.max(11, Math.round(cell * 0.28));
    const t = document.createElementNS(NS, 'text');
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('font-size', String(size));
    t.setAttribute('font-weight', '700');
    t.setAttribute('paint-order', 'stroke');
    t.setAttribute('stroke', 'rgba(10,8,6,0.78)');
    t.setAttribute('stroke-width', String(Math.max(2, size * 0.24)));
    t.setAttribute('stroke-linejoin', 'round');
    t.setAttribute('fill', colour);
    t.textContent = text;
    g.appendChild(t);
    layer.appendChild(g);
    layer.hidden = false;

    const duration = 900;
    const anim = g.animate([
      { offset: 0, transform: `translate(${at.x}px, ${at.y}px) scale(0.7)`, opacity: 0 },
      { offset: 0.18, transform: `translate(${at.x}px, ${at.y - cell * 0.18}px) scale(1.1)`, opacity: 1 },
      { offset: 0.35, transform: `translate(${at.x}px, ${at.y - cell * 0.3}px) scale(1)`, opacity: 1 },
      { offset: 1, transform: `translate(${at.x}px, ${at.y - cell * 0.85}px) scale(1)`, opacity: 0 },
    ], { duration, easing: 'ease-out', fill: 'forwards' });
    return settle(anim, duration).then(() => g.remove());
  }

  window.Strike = { melee, draw, shoot, hurt, popNumber, settle };
})();
