/**
 * The arcane seal: the ground mark a caster stands in (D51).
 *
 * Two nested structures with different jobs.
 *
 *   inner   Fits the creature's square and **persists** -- it is the
 *           concentration mark, on the board for as long as the spell lasts.
 *   shell   Blooms past the square and exists **only while a spell is being
 *           aimed**, then collapses into the inner structure.
 *
 * That split is what keeps the persistent state honest: D38 says a sprite's
 * width is its square and overhang goes upward only, and a ring lying across a
 * neighbour's square would read as an area effect covering it. The shell may
 * break that rule because nothing persists to be misread -- it is gone by the
 * time anyone could act on it.
 *
 * Everything here animates `transform` and `opacity` only, so the whole seal
 * rides the compositor. The geometry is generated rather than drawn because the
 * board zooms from a quarter ratio to 4x and a raster mark would go soft; it
 * also means a school's colour is one custom property rather than a second file.
 *
 * Radii are authored against the square: **r = 100 is exactly half a cell**, so
 * a radius reads directly as a fraction of the creature's footprint. The inner
 * structure tops out at 92 (0.92x) and the shell reaches 145 (1.45x).
 */
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const TAU = Math.PI * 2;
  const C = 150;                 // centre of the 300-unit box
  const SQUASH = 0.45;           // the ground plane, seen from the tokens' camera

  /** Deterministic, so a seal does not shimmer when the board re-renders. */
  const rng = seed => () => (seed = (seed * 1664525 + 1013904223) | 0, (seed >>> 0) / 4294967296);

  const pathOf = pts => 'M' + pts.map(p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L');

  function arc(r, a0, a1, steps = 44) {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (a1 - a0) * (i / steps);
      pts.push([C + Math.cos(a) * r, C + Math.sin(a) * r]);
    }
    return pathOf(pts);
  }
  const ring = r => arc(r, 0, TAU);
  const brokenRing = (r, spans) => spans.map(([a, b]) => arc(r, a * TAU, b * TAU, 22)).join('');

  function ticks(r, n, len) {
    let d = '';
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const L = i % 3 === 0 ? len * 1.8 : len;
      d += pathOf([[C + Math.cos(a) * r, C + Math.sin(a) * r],
                   [C + Math.cos(a) * (r + L), C + Math.sin(a) * (r + L)]]);
    }
    return d;
  }

  function starPolygon(r, n, step, rot = -Math.PI / 2) {
    const pts = [];
    let i = 0;
    do {
      const a = rot + (i / n) * TAU;
      pts.push([C + Math.cos(a) * r, C + Math.sin(a) * r]);
      i = (i + step) % n;
    } while (i !== 0);
    pts.push(pts[0]);
    return pathOf(pts);
  }

  function vertexDots(r, n, dot, rot = -Math.PI / 2) {
    let d = '';
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * TAU;
      const x = C + Math.cos(a) * r, y = C + Math.sin(a) * r;
      const pts = [];
      for (let k = 0; k <= 10; k++) {
        const t = (k / 10) * TAU;
        pts.push([x + Math.cos(t) * dot, y + Math.sin(t) * dot]);
      }
      d += pathOf(pts);
    }
    return d;
  }

  /** A fixed alphabet of stroke figures, placed around a ring as pseudo-runes. */
  const ALPHABET = [
    [[[-3, -5], [3, -5]], [[0, -5], [0, 5]]],
    [[[-3, -5], [0, 5], [3, -5]]],
    [[[-3, -5], [-3, 5]], [[-3, 0], [3, -3]]],
    [[[0, -5], [0, 5]], [[-3, -2], [3, -2]], [[-3, 2], [3, 2]]],
    [[[-3, 5], [-3, -5], [3, 5], [3, -5]]],
    [[[-3, -5], [3, -5], [-3, 5], [3, 5]]],
    [[[0, -5], [0, 5]], [[0, 0], [3, -4]], [[0, 0], [-3, -4]]],
    [[[-3, 0], [0, -5], [3, 0], [0, 5], [-3, 0]]],
    [[[-3, -5], [3, 5]], [[3, -5], [-3, 5]]],
    [[[0, -5], [0, 5]], [[-3, -5], [3, -5]], [[-3, 5], [3, 5]]],
  ];

  function runeBand(r, n, seed, sz = 1) {
    const rand = rng(seed);
    let d = '';
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const ux = Math.cos(a), uy = Math.sin(a), tx = -uy, ty = ux;
      for (const line of ALPHABET[Math.floor(rand() * ALPHABET.length)]) {
        d += pathOf(line.map(([lx, ly]) =>
          [C + ux * (r + ly * sz) + tx * lx * sz, C + uy * (r + ly * sz) + ty * lx * sz]));
      }
    }
    return d;
  }

  /*
   * Two things below are deliberate and were both wrong the first time.
   *
   * **`w` is in screen pixels, not viewBox units.** The box is 300 units across
   * however big the square is drawn, so a width authored in units shrinks with
   * the board: at the default zoom a 1.8-unit stroke rendered at 0.58 screen
   * pixels and smeared to nothing. `layerEl` converts, so these read as the
   * weight you actually see at any zoom.
   *
   * **Detail is chosen by how big the seal will be drawn.** Twenty runes and
   * forty-eight graduations are the character of the thing at 4x and illegible
   * mush across a 60-pixel square, where they cost contrast and give nothing
   * back. Below, `detail` 0 keeps only what still reads small.
   */
  const innerLayers = detail => [
    { dir: 'cw', dur: 15, paths: [
      { d: ring(92) + ring(86), w: 1.6, o: 0.65 },
      detail >= 2 ? { d: ticks(86, 48, 3.4), w: 1.3, o: 0.55 }
        : detail >= 1 ? { d: ticks(86, 16, 5), w: 1.4, o: 0.60 } : null,
      detail >= 2 ? { d: runeBand(75, 20, 7717, 0.82), w: 1.6, o: 0.90 }
        : detail >= 1 ? { d: runeBand(75, 10, 7717, 1.1), w: 1.8, o: 0.90 } : null,
      { d: ring(65), w: 2.4, o: 0.85 },
    ].filter(Boolean) },
    { dir: 'ccw', dur: 9, paths: [
      { d: brokenRing(58, [[0, .2], [.26, .46], [.53, .73], [.79, .98]]), w: 1.8, o: 0.70 },
      { d: starPolygon(54, 6, 2), w: 2.4, o: 1 },
      { d: starPolygon(54, 6, 2, -Math.PI / 2 + TAU / 12), w: 2.4, o: 0.70 },
      detail >= 1 ? { d: vertexDots(54, 6, 3.4), w: 1.6, o: 0.85 } : null,
    ].filter(Boolean) },
    { dir: 'cw', dur: 34, paths: [
      { d: ring(24) + ring(16), w: 1.9, o: 0.95 },
      detail >= 1 ? { d: starPolygon(24, 4, 1), w: 1.4, o: 0.70 } : null,
    ].filter(Boolean) },
  ];

  const shellLayers = detail => [
    { dir: 'ccw', dur: 24, paths: [
      { d: ring(145) + ring(137), w: 1.6, o: 0.55 },
      detail >= 2 ? { d: ticks(137, 90, 5), w: 1.3, o: 0.50 }
        : detail >= 1 ? { d: ticks(137, 30, 7), w: 1.4, o: 0.55 } : null,
      { d: brokenRing(128, [[.02, .23], [.28, .48], [.54, .74], [.79, .99]]), w: 1.9, o: 0.70 },
    ].filter(Boolean) },
    { dir: 'cw', dur: 17, paths: [
      detail >= 2 ? { d: runeBand(114, 36, 4409, 1.05), w: 1.8, o: 0.85 }
        : detail >= 1 ? { d: runeBand(114, 16, 4409, 1.5), w: 1.9, o: 0.85 } : null,
      { d: ring(102), w: 2.6, o: 0.75 },
      detail >= 1 ? { d: starPolygon(120, 12, 5), w: 1.4, o: 0.45 } : null,
    ].filter(Boolean) },
  ];

  /** How much of the drawing survives at the size it will actually be drawn. */
  const detailFor = span => (span < 84 ? 0 : span < 150 ? 1 : 2);

  /**
   * The eight schools the bundle carries. The colours are **not** here: the
   * board has a light and a dark theme, and a mark that glows on a dark ground
   * has to read as ink on parchment instead. So each school resolves to a CSS
   * custom property that the stylesheet defines twice, and this side only
   * decides which name applies. An unrecognised school falls back to arcane.
   */
  const SCHOOLS = [
    'abjuration', 'conjuration', 'divination', 'enchantment',
    'evocation', 'illusion', 'necromancy', 'transmutation',
  ];
  const schoolOf = school => {
    const key = String(school ?? '').toLowerCase();
    return SCHOOLS.includes(key) ? key : 'arcane';
  };

  const MOTES = 18;          // full vortex while aiming; a third of it while holding
  const SWIRL = 0.75;        // turns a mote makes as it rises
  const DROP = 0.293;        // of a cell, toward the feet -- see place() below


  /**
   * `unit` is how many viewBox units make one screen pixel, so a width authored
   * in pixels comes out the same weight at every zoom ratio. Without it the
   * seal fades as the board zooms out and is invisible by the default 2x.
   */
  function layerEl(layer, unit) {
    const wrap = document.createElement('div');
    wrap.className = `fx-spin fx-${layer.dir}`;
    wrap.style.setProperty('--fx-dur', `${layer.dur}s`);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'fx-lyr');
    svg.setAttribute('viewBox', '0 0 300 300');
    for (const p of layer.paths) {
      // Each stroke is drawn twice: a wider halo in the board's own colour,
      // then the ink over it. That is what makes the seal survive a painted
      // map, where a thin line competes with whatever was painted under it --
      // the same reason map labels are outlined. It doubles the path count and
      // not the layer count, and cost follows layers, so it is close to free.
      const halo = document.createElementNS(NS, 'path');
      halo.setAttribute('d', p.d);
      halo.setAttribute('fill', 'none');
      halo.setAttribute('stroke', 'var(--fx-halo)');
      halo.setAttribute('stroke-width', ((p.w + 1.6) * unit).toFixed(2));
      halo.setAttribute('stroke-linecap', 'round');
      halo.setAttribute('stroke-linejoin', 'round');
      halo.setAttribute('opacity', String(Math.min(1, p.o * 0.9)));
      svg.appendChild(halo);

      const node = document.createElementNS(NS, 'path');
      node.setAttribute('d', p.d);
      node.setAttribute('fill', 'none');
      node.setAttribute('stroke', 'var(--fx-ink)');
      node.setAttribute('stroke-width', (p.w * unit).toFixed(2));
      node.setAttribute('stroke-linecap', 'round');
      node.setAttribute('stroke-linejoin', 'round');
      node.setAttribute('opacity', String(p.o));
      svg.appendChild(node);
    }
    wrap.appendChild(svg);
    return wrap;
  }

  /**
   * One mote's whole life, sampled along a spiral: the angle advances, the
   * radius contracts and the height eases out. The browser interpolates between
   * the samples, so nothing runs per frame.
   *
   * The vertical part is why motes cannot live inside the squashed plane -- in
   * there "up" is compressed to 45% and a rising mote would appear to crawl.
   */
  function spiralFrames(a0, r0, rise, drift) {
    const N = 10, out = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const p = spiral(t, a0, r0, rise, drift);
      const y = p.z * SQUASH - p.up;
      out.push({
        offset: t,
        transform: `translate(${p.x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${p.s.toFixed(2)})`,
        opacity: p.o.toFixed(2),
      });
    }
    return out;
  }

  /**
   * One point of a mote's life at `t` in [0, 1], on the ground plane
   * (`x`, `z`) plus its height (`up`), its scale and its opacity. The 2D
   * board squashes it into the screen (`spiralFrames`); the 3D board
   * (`board3d/seal3d.js`) uses it as it is.
   */
  function spiral(t, a0, r0, rise, drift) {
    const a = a0 + SWIRL * TAU * t;
    const r = r0 * (1 - 0.38 * t) * drift;
    return {
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      up: rise * (1 - Math.pow(1 - t, 1.9)),
      s: t < 0.12 ? t / 0.12 : 1 - 0.45 * t,
      o: t < 0.12 ? t / 0.12 : t > 0.72 ? (1 - t) / 0.28 : 1,
    };
  }

  /**
   * Who stands in a seal, and which: everyone holding concentration (the
   * inner mark, in their spell's school), and whoever is aiming a spell right
   * now (the shell too, in the aimed spell's school -- a caster aiming while
   * already concentrating gets one seal showing the spell being aimed).
   * Shared by both boards, so they cannot disagree about who has one.
   */
  function casters(view, aim) {
    const out = [];
    for (const c of (view && view.combatants) || []) {
      if (!c.position || c.hp <= 0) continue;
      const casting = Boolean(aim) && c.id === view.activeId;
      if (!casting && !c.concentration) continue;
      out.push({ c, casting, school: casting ? aim.school : c.concentrationSchool });
    }
    return out;
  }

  /**
   * Build a seal into `host`.
   *
   * `age` is how long this seal has already been showing, in ms. Every start is
   * offset backwards by it, so a seal that survives a board rebuild picks up
   * where it was instead of snapping back to zero -- the same trick the blast
   * flash uses, and the reason a concentration mark does not jolt on every
   * enemy turn.
   */
  function build(host, { school, casting, age = 0, reduced = false, span = 128 }) {
    // 300 viewBox units span 1.5 squares, so this is units per screen pixel.
    const unit = 200 / Math.max(24, span);
    const detail = detailFor(span);
    host.dataset.school = schoolOf(school);
    host.classList.toggle('fx-casting', Boolean(casting));

    const plane = document.createElement('div');
    plane.className = 'fx-plane';

    // The scrim goes down first: it is the ground the rest of the seal sits on.
    const scrim = document.createElement('div');
    scrim.className = 'fx-scrim';
    plane.appendChild(scrim);

    const glow = document.createElement('div');
    glow.className = 'fx-glow';
    plane.appendChild(glow);

    const shell = document.createElement('div');
    shell.className = 'fx-shell';
    if (casting) for (const l of shellLayers(detail)) shell.appendChild(layerEl(l, unit));
    plane.appendChild(shell);

    const inner = document.createElement('div');
    inner.className = 'fx-inner';
    for (const l of innerLayers(detail)) inner.appendChild(layerEl(l, unit));
    plane.appendChild(inner);

    host.replaceChildren(plane);

    // Anything that leaves the ground sits outside the squashed plane.
    const air = document.createElement('div');
    air.className = 'fx-air';
    // The ring layers are SVG paths in a 300-unit viewBox, so the element they
    // are drawn into scales them for free -- correct at any zoom without this.
    // The motes are plain elements with a real CSS size and a travel distance
    // sampled in raw pixels (`spiralFrames`), neither tied to the box they sit
    // in, so at the default zoom they read right and at a wide-out one they
    // dwarf the token they are meant to swirl around. `moteScale` is the same
    // ratio `unit` already uses, the other way up: `unit` grows as the board
    // shrinks (so a stroke stays a constant screen width), and this shrinks
    // right along with it (so a mote's size and its orbit shrink with the
    // token instead of staying however big they were authored).
    const moteScale = Math.max(24, span) / 200;
    air.style.setProperty('--fx-mote-scale', moteScale.toFixed(3));
    host.appendChild(air);

    if (reduced) return;

    if (casting) {
      // The outer ring burning off upward: three copies of it on a stagger,
      // authored as ellipses so they need no plane wrapper.
      for (let i = 0; i < 3; i++) {
        const g = document.createElement('div');
        g.className = 'fx-ghost';
        g.style.animationDelay = `${(-i * 0.93).toFixed(2)}s`;
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('class', 'fx-lyr');
        svg.setAttribute('viewBox', '0 0 300 300');
        const e = document.createElementNS(NS, 'ellipse');
        e.setAttribute('cx', '150');
        e.setAttribute('cy', '150');
        e.setAttribute('rx', '141');
        e.setAttribute('ry', (141 * SQUASH).toFixed(1));
        e.setAttribute('fill', 'none');
        e.setAttribute('stroke', 'var(--fx-ink)');
        e.setAttribute('stroke-width', (1.2 * unit).toFixed(2));
        svg.appendChild(e);
        g.appendChild(svg);
        air.appendChild(g);
      }
    }

    const count = casting ? MOTES : Math.round(MOTES / 3);
    const rand = rng(90210);
    for (let i = 0; i < count; i++) {
      const el = document.createElement('span');
      el.className = 'fx-mote';
      air.appendChild(el);
      const a0 = rand() * TAU;
      const r0 = (62 + rand() * 84) * moteScale;    // spawns across the ring band
      const rise = (96 + rand() * 78) * moteScale;
      const dur = 2200 + rand() * 1700;
      el.animate(spiralFrames(a0, r0, rise, 0.9 + rand() * 0.2), {
        duration: dur,
        iterations: Infinity,
        delay: -((rand() * dur + age) % dur),
        easing: 'linear',
      });
    }
  }

  /**
   * Size and place a seal over one creature's square.
   *
   * The box is 1.5 cells across so that r=100 lands on half a cell, and it is
   * dropped toward the feet. The drop is a fraction of a cell rather than a
   * pixel count, so it holds at every zoom ratio.
   *
   * translateY is written before scale deliberately: the other order would put
   * the drop through the scale and move the seal by a different amount at every
   * zoom. Inside the box, `scaleY` sits on the plane wrapper and the spin on its
   * children, so the rotation happens flat and is then projected -- reversed,
   * the ellipse tumbles end over end instead of lying on the floor.
   */
  function place(host, { x, y, span }) {
    const size = span * 1.5;
    host.style.left = `${x + span / 2 - size / 2}px`;
    host.style.top = `${y + span / 2 - size / 2}px`;
    host.style.width = `${size}px`;
    host.style.height = `${size}px`;
    host.style.setProperty('--fx-drop', `${(span * DROP).toFixed(1)}px`);
  }

  // The design itself is exported too, so the 3D board bakes the same rings
  // into its ground textures instead of keeping a second drawing of them.
  window.Seal = { build, place, schoolOf, casters, SCHOOLS, MOTES, DROP,
    innerLayers, shellLayers, detailFor, spiral, rng };
})();
