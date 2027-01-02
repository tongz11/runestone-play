// --- board3d/cells.js
/**
 * The 3D board's pure half: what each cell of a map grid becomes in the
 * HD-2D scene, with no three.js and no DOM.
 *
 * `build-map.js` turns this model into geometry; everything that decides
 * *what* to build (terrain kind, wall style, heights, which faces show, the
 * theme and its dressing) lives here instead, so it can be loaded against a
 * stub `window` in Node (`sim/test/board3d.test.ts`, the same
 * `new Function('window', src)` trick as `board-cover.test.ts`).
 *
 * Height appears only where the rules agree. A map's `heights` (D100) raise
 * the ground, half a tile for each 5 ft level; without them every cell a
 * creature can stand on is at y = 0. Water sits a hand below its ground,
 * walls and blocks stand on theirs, stairs slope from the level below them to
 * the one above, and chasms are real drops. Scenery outside the grid (sea,
 * cliffs, forest) is free to do what it likes.
 *
 * Units: one tile = one world unit = 5 ft. Grid (x, y) -- y grows down the
 * map, row by row -- maps to world (x - (W-1)/2, *, y - (H-1)/2), so row 0 is
 * the far side from the default camera.
 *
 * ---------------------------------------------------------------------------
 * Map JSON, optional `theme3d` field (additive; the engine ignores it)
 * ---------------------------------------------------------------------------
 *   "theme3d": "forest"
 * or
 *   "theme3d": {
 *     "theme":   "fortress" | "forest" | "dungeon",
 *     "scenery": "sea" | "forest" | "void",      (default: the theme's own)
 *     "torches": [{ "x": 5, "y": 0 }, ...],     (wall cells only)
 *     "banners": [{ "x": 9, "y": 0 }, ...],     (wall cells only)
 *     "lights":  4,                             (point-lit torches, 0-6)
 *     "windows": "auto" | "none" | "north" | "east" | "south" | "west"
 *                | [{ "x": 21, "y": 2 }, "north", ...],
 *     "shafts":  "auto" | "none",               (sun shafts through a forest canopy)
 *     "blocks":  "crates" | "stone" | "tomb" | "statue" | "log",   (what `O` and `c` are)
 *     "ledges":  "masonry" | "rock"             (the faces of raised ground)
 *   }
 * Omitted, the theme comes from `defaultTheme()` and torches and banners are
 * placed automatically along the walls. Torches and banners go on wall cells
 * only, so dressing can never stand on a square a creature could use.
 *
 * Windows are raised bays in the outer wall with a barred opening, each
 * pouring a shaft of light onto the floor (`light()` below). "auto" puts a
 * few on the outer wall that faces the key light, where the shaft lands on
 * open ground; a side name puts a few on that wall (lit only where the key
 * light shines in and lands on open ground, otherwise just a glowing pane);
 * cells ({x, y}) must be outer (rampart) wall cells, not a corner and not a
 * torch's or banner's. The default is "auto" in a dungeon and
 * "none" elsewhere -- a fortress is open sky, where a window beam means
 * nothing. `shafts` defaults to "auto" in a forest (day only) and is ignored
 * by the other themes.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});

  /** Glyph -> kind. Mirrors TERRAIN in sim/engine/grid.ts. */
  const KIND = {
    '.': 'floor', ',': 'rubble', '*': 'overgrowth', 'f': 'bracken', '#': 'wall',
    'o': 'boulder', 'T': 'tree', '~': 'water', 'x': 'chasm',
    '/': 'stairs', 'O': 'tall', 'c': 'low',
  };
  /** One level of ground (5 ft, D100), in tiles. Half height, so a hill does not hide what is behind it. */
  const LEVEL = 0.5;
  const BLOCKS = ['crates', 'stone', 'tomb', 'statue', 'log'];
  const THEME_BLOCKS = { fortress: 'crates', forest: 'log', dungeon: 'stone' };
  const THEMES = ['fortress', 'forest', 'dungeon'];
  const SCENERY = { fortress: 'sea', forest: 'forest', dungeon: 'void' };

  /** Fixed heights, in tiles. Only walls, water and chasms leave y = 0. */
  const Y = {
    floor: 0,
    water: -0.12,          // the surface: a wader's feet, a hand below the floor
    chasmFloor: -3.4,      // deep enough to read as a drop, not a step
    sea: -1.65,            // fortress scenery: the sea around the foundation
  };
  /** What lies past the map edge, per scenery: the drop to it, or level ground. */
  const OUTSIDE_Y = { sea: -2.3, void: -2.8, forest: 0 };

  /**
   * Wall heights per theme. Border walls are the rampart (battlements in a
   * fortress); interior walls are ruins with a broken, uneven top; a small
   * free-standing block of 1-4 cells is a pillar.
   */
  const WALL = {
    fortress: { rampart: 0.85, tower: 1.2, ruinMin: 0.95, ruinMax: 1.15, pillar: 1.9 },
    dungeon:  { rampart: 1.15, tower: 1.15, ruinMin: 1.0, ruinMax: 1.25, pillar: 2.0 },
    forest:   { rampart: 0.75, tower: 0.75, ruinMin: 0.7, ruinMax: 0.9, pillar: 1.4 },
  };

  const DIRS = [
    { name: 'n', dx: 0, dy: -1 },
    { name: 'e', dx: 1, dy: 0 },
    { name: 's', dx: 0, dy: 1 },
    { name: 'w', dx: -1, dy: 0 },
  ];

  /**
   * The day key light's direction per theme, world (x, y, z) toward the sun:
   * the same vectors as stage.js's PRESETS[theme].day.sun (a test holds the
   * two together). Shafts take its azimuth, so they fall the way every
   * shadow on the board falls.
   */
  const KEY_LIGHT = { fortress: [8, 10, 4], forest: [7, 10, 5], dungeon: [5, 12, 3] };

  /**
   * A window bay, in tiles: the raised wall's top, the opening's sill and
   * head, its width, and how deep it is recessed. The bay stands taller than
   * the rampart so the shaft starts high enough to reach into the room.
   */
  const WINDOW = {
    dungeon:  { top: 1.95, sill: 0.98, head: 1.62, width: 0.46, recess: 0.22 },
    fortress: { top: 1.55, sill: 0.9, head: 1.32, width: 0.36, recess: 0.2 },
    forest:   { top: 1.4, sill: 0.8, head: 1.18, width: 0.34, recess: 0.18 },
  };
  /**
   * Shaft geometry. A window's beam keeps the key light's azimuth but falls
   * at a lower 35 degrees -- the dungeon's key light is nearly overhead
   * (64 degrees), which would drop the pool at the wall's foot. The key light
   * itself stays high so the board's shadows stay short and legible. Canopy
   * shafts fall at the sun's own angle from above the treetops.
   */
  const SHAFT = { windowElevation: 35 * Math.PI / 180, canopyTop: 3.1, spacing: 4, maxPerSide: 4, maxCanopy: 3 };
  /** Ground a shaft may cross and land on: no wall, tree, boulder, water or drop in the way. */
  const LIT_GROUND = new Set(['floor', 'rubble', 'overgrowth']);
  const SIDE_NAMES = { n: 'n', north: 'n', e: 'e', east: 'e', s: 's', south: 's', w: 'w', west: 'w' };

  /** Deterministic 0..1 per cell: same map, same scene, every time. */
  function hash2(x, y) {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return h - Math.floor(h);
  }

  /** Rows padded with floor to the widest, as `loadMap()` does. */
  function parseGrid(rows) {
    const grid = Array.isArray(rows) ? rows : [];
    const width = grid.reduce((m, r) => Math.max(m, String(r).length), 0);
    const height = grid.length;
    const glyphs = [];
    const unknown = [];
    for (let y = 0; y < height; y++) {
      const row = String(grid[y]).padEnd(width, '.');
      for (let x = 0; x < width; x++) {
        let ch = row[x];
        if (!KIND[ch]) { unknown.push({ x, y, glyph: ch }); ch = '.'; }
        glyphs.push(ch);
      }
    }
    return { width, height, glyphs, unknown };
  }

  /** Ground levels, row-major: from `heights` (rows of digits, as authored) or `levels` (as the engine sends them). */
  function parseLevels(map, width, height) {
    const n = width * height;
    if (map && Array.isArray(map.levels) && map.levels.length === n) return map.levels.slice();
    const rows = map && Array.isArray(map.heights) ? map.heights : [];
    return Array.from({ length: n }, (_, i) => Number(String(rows[Math.floor(i / width)] || '')[i % width]) || 0);
  }

  function themeField(map) {
    const t = map && map.theme3d;
    if (typeof t === 'string') return { theme: t };
    return t && typeof t === 'object' ? t : {};
  }

  /**
   * The theme a map gets when it names none: a forest if a tenth of it is
   * trees and undergrowth, a dungeon if its name says hall, crypt, cave and
   * the like, and otherwise a fortress. For the four shipped maps that is
   * pillared-hall -> dungeon, test-keep -> fortress, broken-causeway ->
   * fortress, a map of trees -> forest.
   */
  function defaultTheme(map) {
    const own = themeField(map).theme;
    if (THEMES.includes(own)) return own;
    const { glyphs } = parseGrid(map && map.grid);
    const green = glyphs.filter(g => g === 'T' || g === '*').length;
    if (glyphs.length && green / glyphs.length >= 0.1) return 'forest';
    const words = `${(map && map.key) || ''} ${(map && map.name) || ''}`.toLowerCase();
    if (/hall|crypt|dungeon|cave|cavern|tomb|vault|cellar|sewer|catacomb|mine/.test(words)) return 'dungeon';
    return 'fortress';
  }

  /**
   * Classify a map for the 3D board. `options.theme` overrides the map's own.
   * Returns the model `build-map.js` draws from:
   *   width, height, theme, scenery, outsideY
   *   cells[i] = { x, y, glyph, kind, edge, style, base, top }   (i = y * width + x)
   *     base:  the ground there (a wall's: the highest ground beside it, so it always stands clear)
   *     style: 'rampart' | 'tower' | 'ruin' | 'pillar' for walls, else null
   *     top:   the solid column's top -- wall height, 0 for ground, the water
   *            surface for water, the chasm floor for a chasm, the low end of stairs
   *     stairs: { dir, low, high } on stairs: the side they climb toward, and both ends
   *   pillars: [{ x, y, w, h, top }]   (grid rectangles)
   *   dressing: { torches: [{ x, y, face }], banners: [{ x, y, face }], lights }
   *   windows:  [{ x, y, face, side, dims }]   (a window cell also gets `window` and a raised `top`)
   *   shafts:   [{ kind, x, y, top, bottom, dir, wTop, wBottom, pool, strength }]   (world units)
   *   warnings: string[]
   */
  function classify(map, options) {
    const opts = options || {};
    const field = themeField(map);
    const theme = THEMES.includes(opts.theme) ? opts.theme : defaultTheme(map);
    const scenery = ['sea', 'forest', 'void'].includes(field.scenery) && !opts.theme ? field.scenery : SCENERY[theme];
    const { width, height, glyphs, unknown } = parseGrid(map && map.grid);
    const warnings = unknown.map(u => `unknown glyph ${JSON.stringify(u.glyph)} at ${u.x},${u.y} drawn as floor`);
    const wallH = WALL[theme];
    const levels = parseLevels(map, width, height), wilds = field.look === 'wilds';

    const cells = glyphs.map((glyph, i) => {
      const x = i % width, y = Math.floor(i / width);
      return {
        x, y, glyph, kind: glyph === 'f' && !wilds ? 'overgrowth' : KIND[glyph],
        edge: x === 0 || y === 0 || x === width - 1 || y === height - 1,
        style: null, base: levels[i] * LEVEL, top: 0,
      };
    });
    const at = (x, y) => (x >= 0 && y >= 0 && x < width && y < height ? cells[y * width + x] : null);

    for (const c of cells) {
      if (c.kind !== 'wall') continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const n = at(c.x + dx, c.y + dy);
        if (n && n.kind !== 'wall') c.base = Math.max(c.base, n.base);
      }
    }

    // Pillars: a free-standing wall component of at most 4 cells inside a 2x2.
    const pillars = [];
    const seen = new Set();
    for (const c of cells) {
      if (c.kind !== 'wall' || seen.has(c)) continue;
      const comp = [];
      const stack = [c];
      seen.add(c);
      while (stack.length) {
        const cur = stack.pop();
        comp.push(cur);
        for (const d of DIRS) {
          const n = at(cur.x + d.dx, cur.y + d.dy);
          if (n && n.kind === 'wall' && !seen.has(n)) { seen.add(n); stack.push(n); }
        }
      }
      const xs = comp.map(k => k.x), ys = comp.map(k => k.y);
      const x0 = Math.min(...xs), y0 = Math.min(...ys);
      const w = Math.max(...xs) - x0 + 1, h = Math.max(...ys) - y0 + 1;
      const free = comp.every(k => !k.edge);
      if (free && comp.length <= 4 && w <= 2 && h <= 2) {
        const base = Math.max(...comp.map(k => k.base));
        pillars.push({ x: x0, y: y0, w, h, base, top: base + wallH.pillar, cells: comp.length });
        for (const k of comp) { k.style = 'pillar'; k.base = base; }
      }
    }

    for (const c of cells) {
      if (c.kind === 'wall') {
        if (c.style === 'pillar') c.top = c.base + wallH.pillar;
        else if (c.edge && theme !== 'forest') {
          const corner = (c.x === 0 || c.x === width - 1) && (c.y === 0 || c.y === height - 1);
          c.style = corner && theme === 'fortress' ? 'tower' : 'rampart';
          c.top = c.base + (c.style === 'tower' ? wallH.tower : wallH.rampart);
        } else {
          // Ruins: a slightly uneven top, so a run of wall reads as broken
          // masonry. The steps stay small -- big ones read as a stair.
          c.style = 'ruin';
          const steps = 2;
          const k = Math.floor(hash2(c.x + 3.1, c.y + 7.7) * (steps + 1)) / steps;
          c.top = +(c.base + wallH.ruinMin + (wallH.ruinMax - wallH.ruinMin) * k).toFixed(3);
        }
      } else if (c.kind === 'water') c.top = c.base + Y.water;
      else if (c.kind === 'chasm') c.top = Y.chasmFloor;
      else if (c.kind === 'stairs') { c.stairs = slope(at, c); c.top = c.stairs.low; }
      else c.top = c.base;
    }

    const model = {
      width, height, theme, scenery, cells, pillars, warnings,
      outsideY: OUTSIDE_Y[scenery],
      blocks: BLOCKS.includes(field.blocks) ? field.blocks : THEME_BLOCKS[theme],
      ledges: ['masonry', 'rock'].includes(field.ledges) ? field.ledges : theme === 'forest' ? 'rock' : 'masonry',
      at,
      kindAt: (x, y) => { const c = at(x, y); return c ? c.kind : 'outside'; },
    };
    model.dressing = dressing(model, field, warnings);
    Object.assign(model, light(model, field, warnings));
    return model;
  }

  /**
   * How a flight of stairs lies: toward the side where the ground rises most
   * across it, meeting the ground at both ends (at most one level from its own).
   */
  function slope(at, c) {
    const side = d => { const n = at(c.x + d.dx, c.y + d.dy); return n && !['wall', 'tall', 'low', 'boulder', 'tree', 'chasm'].includes(n.kind) ? n.base : null; };
    let best = { dir: 'n', low: c.base, high: c.base }, most = 0;
    for (const d of DIRS) {
      const up = side(d), down = side({ dx: -d.dx, dy: -d.dy });
      const high = Math.min(c.base + LEVEL, Math.max(c.base, up == null ? c.base : up));
      const low = Math.max(c.base - LEVEL, Math.min(c.base, down == null ? c.base : down));
      if (high - low > most + 1e-6) { most = high - low; best = { dir: d.name, low, high }; }
    }
    return best;
  }

  /** The column top of a neighbour, or of the scenery past the edge. */
  function topAt(model, x, y) {
    const c = model.at(x, y);
    return c ? c.top : model.outsideY;
  }

  /**
   * Where a token stands on cell (x, y): the floor, the water's surface, a
   * wall's top, or -- over a chasm -- the rim, where a flyer hovers.
   */
  function surfaceY(model, x, y) {
    const c = model.at(x, y);
    if (!c) return Y.floor;
    if (c.kind === 'wall' || c.kind === 'water') return c.top;
    if (c.stairs) return (c.stairs.low + c.stairs.high) / 2;
    return c.base;
  }

  /** The height at a point of cell (x, y), `u` and `v` 0..1 across and down it: level, but for stairs. */
  function heightIn(model, x, y, u, v) {
    const c = model.at(x, y);
    if (!c || !c.stairs || c.stairs.high === c.stairs.low) return surfaceY(model, x, y);
    const { dir, low, high } = c.stairs;
    const k = Math.max(0, Math.min(1, dir === 'n' ? 1 - v : dir === 's' ? v : dir === 'e' ? u : 1 - u));
    // The line the noses of the steps lie on, so nothing laid on stairs sinks into them.
    return low + (high - low) * Math.min(1, k + 1 / stepsOf(c.stairs));
  }
  const stepsOf = s => Math.max(2, Math.round((s.high - s.low) / 0.125));

  /**
   * The cell a ray from the eye meets first, or null: `origin` and `dir`
   * (`{ x, y, z }`) in world units. Raised ground stands in front of what is
   * behind it, so each level is tried from the top down. Walls count at
   * their foot, as they did when every board was one plane.
   */
  function pickCell(model, origin, dir) {
    if (dir.y >= -1e-6) return null;
    const groundOf = c => (c.stairs ? surfaceY(model, c.x, c.y) : c.base);
    const highest = Math.max(0, ...model.cells.map(groundOf));
    const ox = origin.x + model.width / 2, oz = origin.z + model.height / 2;
    // From where the ray comes down to the highest ground to where it reaches the floor.
    let t = Math.max(0, (highest - origin.y) / dir.y);
    const end = -origin.y / dir.y;
    let x = Math.floor(ox + dir.x * t), y = Math.floor(oz + dir.z * t);
    /** How far along the ray leaves square `i` in one direction. */
    const leaves = (o, d, i) => (d > 0 ? (i + 1 - o) / d : d < 0 ? (i - o) / d : Infinity);
    while (t <= end + 1e-9) {
      const tx = leaves(ox, dir.x, x), ty = leaves(oz, dir.z, y);
      const out = Math.min(tx, ty);
      const c = model.at(x, y);
      // Down to this square's ground before leaving it, or in through its side.
      if (c && origin.y + dir.y * Math.min(out, end) <= groundOf(c) + 1e-6) return { x, y };
      if (out === Infinity) return null;
      if (tx <= ty) x += Math.sign(dir.x); else y += Math.sign(dir.z);
      t = out;
    }
    return null;
  }

  /**
   * The vertical faces cell (x, y) owns. A face appears on a cell side
   * wherever the column there is taller than its neighbour's: it runs from
   * the neighbour's top up to this cell's, facing the neighbour
   * (`inward: false`). Past the map edge the scenery can be the higher one
   * (level forest floor beside a pool or chasm); then the cell owns that face
   * too, facing into itself (`inward: true`). Each face is emitted once.
   */
  function exposedSides(model, x, y) {
    const c = model.at(x, y);
    if (!c) return [];
    const out = [];
    for (const d of DIRS) {
      const nx = x + d.dx, ny = y + d.dy;
      const n = model.at(nx, ny);
      const nTop = topAt(model, nx, ny);
      if (c.top > nTop + 1e-6) {
        out.push({ dir: d.name, dx: d.dx, dy: d.dy, bottom: nTop, top: c.top, inward: false, neighbour: n ? n.kind : 'outside' });
      } else if (!n && nTop > c.top + 1e-6) {
        out.push({ dir: d.name, dx: d.dx, dy: d.dy, bottom: c.top, top: nTop, inward: true, neighbour: 'outside' });
      }
    }
    return out;
  }

  /** Which way a wall cell faces the board: the first open side, or null. */
  function openFace(model, c) {
    const order = c.y === 0 ? ['s', 'e', 'w', 'n'] : c.y === model.height - 1 ? ['n', 'e', 'w', 's']
      : c.x === 0 ? ['e', 'n', 's', 'w'] : ['w', 'n', 's', 'e'];
    for (const name of order) {
      const d = DIRS.find(k => k.name === name);
      const n = model.at(c.x + d.dx, c.y + d.dy);
      if (n && n.kind !== 'wall') return name;
    }
    return null;
  }

  /**
   * Torches and banners. Authored ones (theme3d.torches / .banners) must sit
   * on wall cells; otherwise they are placed along the walls: in a fortress,
   * banners and braziers alternate along the rampart; in a dungeon, sconces
   * on the walls and one on each pillar; a forest has none.
   */
  function dressing(model, field, warnings) {
    const lights = Math.max(0, Math.min(6, Number.isFinite(field.lights) ? field.lights : 4));
    const place = (list, what) => {
      const out = [];
      for (const p of list) {
        const c = model.at(p && p.x, p && p.y);
        if (!c || c.kind !== 'wall') { warnings.push(`${what} at ${p && p.x},${p && p.y} is not on a wall; skipped`); continue; }
        out.push({ x: c.x, y: c.y, face: openFace(model, c) });
      }
      return out;
    };
    if (Array.isArray(field.torches) || Array.isArray(field.banners)) {
      return {
        torches: place(field.torches || [], 'torch'),
        banners: place(field.banners || [], 'banner'),
        lights,
      };
    }

    const torches = [], banners = [];
    if (model.theme === 'fortress' || model.theme === 'dungeon') {
      // Walk the rampart ring, dropping a piece every few cells where the
      // wall faces open ground.
      const ring = model.cells.filter(c => (c.style === 'rampart') && openFace(model, c));
      const spacing = model.theme === 'fortress' ? 4 : 7;
      const perimeter = c => (c.y === 0 ? c.x
        : c.x === model.width - 1 ? model.width + c.y
          : c.y === model.height - 1 ? 2 * model.width + model.height - c.x
            : 2 * (model.width + model.height) - c.y);
      ring.sort((a, b) => perimeter(a) - perimeter(b));
      let last = -Infinity, flip = 0;
      for (const c of ring) {
        const p = perimeter(c);
        if (p - last < spacing) continue;
        last = p;
        const item = { x: c.x, y: c.y, face: openFace(model, c) };
        if (model.theme === 'fortress' && flip++ % 2 === 0) banners.push(item);
        else torches.push(item);
      }
      if (model.theme === 'dungeon') {
        for (const p of model.pillars) {
          const c = model.at(p.x, p.y + p.h - 1);
          torches.push({ x: c.x, y: c.y, face: 's', pillar: true });
        }
      }
    }
    return { torches, banners, lights };
  }

  // ------------------------------------------------------ light shafts
  const OPPOSITE = { n: 's', s: 'n', e: 'w', w: 'e' };
  const OUTWARD = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };

  /** The outer side a border cell stands on; null for a corner or an interior cell. */
  function borderSide(model, c) {
    const sides = [];
    if (c.y === 0) sides.push('n');
    if (c.y === model.height - 1) sides.push('s');
    if (c.x === 0) sides.push('w');
    if (c.x === model.width - 1) sides.push('e');
    return sides.length === 1 ? sides[0] : null;
  }

  /** The key light's horizontal travel (grid x, y == world x, z) and its elevation's tangent. */
  function keyLight(theme) {
    const sun = KEY_LIGHT[theme] || KEY_LIGHT.fortress;
    const h = Math.hypot(sun[0], sun[2]);
    return { d: [-sun[0] / h, -sun[2] / h], tan: sun[1] / h };
  }

  /** The outer wall that faces the key light: the one whose outward normal is nearest the sun. */
  function sunnySide(theme) {
    const { d } = keyLight(theme);
    return Object.keys(OUTWARD).sort((a, b) => (-OUTWARD[b][0] * d[0] - OUTWARD[b][1] * d[1]) - (-OUTWARD[a][0] * d[0] - OUTWARD[a][1] * d[1]))[0];
  }

  const toWorld = (model, gx, gy) => [gx - (model.width - 1) / 2, gy - (model.height - 1) / 2];

  /**
   * The shaft through a window on cell `c` opening toward `face`, or null
   * when the key light does not shine in through that wall or the beam and
   * its pool would cross anything but open ground (a pillar, a tree, water).
   */
  function windowShaft(model, c, face, dims) {
    const { d } = keyLight(model.theme);
    const n = DIRS.find(k => k.name === face);
    if (c.base || d[0] * n.dx + d[1] * n.dy < 0.25) return null;
    const e = SHAFT.windowElevation, tanE = Math.tan(e);
    const mid = (dims.sill + dims.head) / 2;
    // Grid space: the opening's centre, a hair inside the room, and where
    // the centre ray lands.
    const gx = c.x + n.dx * 0.54, gy = c.y + n.dy * 0.54;
    const reach = mid / tanE;
    const poolLen = (dims.head - dims.sill) / tanE + 0.5, poolWid = dims.width + 0.55;
    const px = -d[1], py = d[0];
    // The pool's bright core (its outer third is a faint falloff) must be
    // on open ground, and so must every square the beam crosses.
    const core = 0.7;
    for (let s = 0.3; s <= reach + core * poolLen / 2 + 1e-6; s += 0.2) {
      const half = s > reach - core * poolLen / 2 ? core * poolWid / 2 : dims.width / 2 + 0.1;
      for (const k of [-1, 0, 1]) {
        const cell = model.at(Math.round(gx + d[0] * s + px * half * k), Math.round(gy + d[1] * s + py * half * k));
        if (!cell || !LIT_GROUND.has(cell.kind) || cell.base) return null;
      }
    }
    const [x0, z0] = toWorld(model, gx, gy);
    const [x1, z1] = toWorld(model, gx + d[0] * reach, gy + d[1] * reach);
    const wTop = Math.max(dims.width, (dims.head - dims.sill) * Math.cos(e)) * 1.2;
    return {
      kind: 'window', x: c.x, y: c.y,
      top: [x0, mid, z0], bottom: [x1, 0, z1],
      dir: [d[0] * Math.cos(e), -Math.sin(e), d[1] * Math.cos(e)],
      wTop, wBottom: wTop + 0.45,
      pool: { x: x1, z: z1, len: poolLen, wid: poolWid, ax: d[0], az: d[1] },
      strength: 1,
    };
  }

  /**
   * A few evenly spaced windows along one outer wall. With `lit`, only
   * where a shaft would land on open ground ("auto"); without, anywhere
   * facing open floor, spaced wider (a named side: panes glow either way).
   */
  function sideWindows(model, side, dims, taken, lit) {
    const alongOf = c => (side === 'n' || side === 's' ? c.x : c.y);
    const run = model.cells.filter(c => c.style === 'rampart' && borderSide(model, c) === side)
      .sort((a, b) => alongOf(a) - alongOf(b));
    const face = OPPOSITE[side];
    const n = DIRS.find(k => k.name === face);
    const ok = run.filter(c => {
      const inside = model.at(c.x + n.dx, c.y + n.dy);
      return inside && !c.base && LIT_GROUND.has(inside.kind) && !taken.has(`${c.x},${c.y}`) && (!lit || windowShaft(model, c, face, dims));
    });
    const count = Math.max(1, Math.min(SHAFT.maxPerSide, Math.round(run.length / SHAFT.spacing)));
    const gap = lit ? 2 : 3;
    const picked = [];
    for (let i = 0; i < count; i++) {
      const target = (i + 0.5) / count * run.length;
      let best = null, bestD = Infinity;
      for (const c of ok) {
        const idx = run.indexOf(c);
        if (picked.some(p => Math.abs(run.indexOf(p) - idx) < gap)) continue;
        const dist = Math.abs(idx + 0.5 - target);
        if (dist < bestD) { bestD = dist; best = c; }
      }
      if (best) picked.push(best);
    }
    return picked.sort((a, b) => alongOf(a) - alongOf(b));
  }

  /**
   * Sun shafts through a forest canopy: open floor ringed by trees, where
   * the sun's own ray from above the treetops reaches the ground without
   * passing through a trunk. Densest canopy first, at least six tiles apart.
   */
  function canopyShafts(model) {
    const { d, tan } = keyLight(model.theme);
    const treesNear = (x, y) => {
      let k = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (model.kindAt(x + dx, y + dy) === 'tree') k++;
      return k;
    };
    const clear = (x, y) => { const c = model.at(Math.round(x), Math.round(y)); return c && LIT_GROUND.has(c.kind) && !c.base; };
    const cands = [];
    for (const c of model.cells) {
      if (c.kind !== 'floor' || c.edge) continue;
      const k = treesNear(c.x, c.y);
      if (k < 2) continue;
      if (![[0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]].every(([ox, oy]) => clear(c.x + ox, c.y + oy))) continue;
      // Below a token's head the beam must meet nothing: back toward the sun, 1.6 tiles up.
      let open = true;
      for (let s = 0.2; s <= 1.6 / tan; s += 0.2) if (!clear(c.x - d[0] * s, c.y - d[1] * s)) { open = false; break; }
      if (open) cands.push({ c, k, h: hash2(c.x + 0.37, c.y + 1.91) });
    }
    cands.sort((a, b) => b.k - a.k || a.h - b.h);
    const count = Math.max(1, Math.min(SHAFT.maxCanopy, Math.round(model.width * model.height / 280)));
    const picked = [];
    for (const p of cands) {
      if (picked.length >= count) break;
      if (picked.some(q => Math.hypot(q.c.x - p.c.x, q.c.y - p.c.y) < 6)) continue;
      picked.push(p);
    }
    const sinE = tan / Math.hypot(1, tan), cosE = 1 / Math.hypot(1, tan);
    return picked.map(({ c }) => {
      const back = SHAFT.canopyTop / tan;
      const [x0, z0] = toWorld(model, c.x - d[0] * back, c.y - d[1] * back);
      const [x1, z1] = toWorld(model, c.x, c.y);
      return {
        kind: 'canopy', x: c.x, y: c.y,
        top: [x0, SHAFT.canopyTop, z0], bottom: [x1, 0, z1],
        dir: [d[0] * cosE, -sinE, d[1] * cosE],
        wTop: 1.0, wBottom: 1.45,
        pool: { x: x1, z: z1, len: 1.2 / sinE, wid: 1.2, ax: d[0], az: d[1] },
        strength: 0.5,
      };
    });
  }

  /**
   * Windows and light shafts (the header's `windows` and `shafts`). A
   * window cell is marked (`c.window`) and raised to its bay's height; a
   * window never shares a cell with a torch or banner, and auto-placement
   * skips those cells rather than moving them.
   */
  function light(model, field, warnings) {
    const windows = [], shafts = [];
    const dims = WINDOW[model.theme];
    const spec = field.windows === undefined ? (model.theme === 'dungeon' ? 'auto' : 'none') : field.windows;
    const taken = new Set(model.dressing.torches.concat(model.dressing.banners).map(t => `${t.x},${t.y}`));
    const add = (c, side) => {
      if (windows.some(w => w.x === c.x && w.y === c.y)) return true;
      const face = OPPOSITE[side];
      c.window = { face, dims };
      c.top = dims.top;
      windows.push({ x: c.x, y: c.y, face, side, dims });
      const s = windowShaft(model, c, face, dims);
      if (s) shafts.push(s);
      return Boolean(s);
    };
    for (const item of Array.isArray(spec) ? spec : [spec]) {
      if (item === 'none' || item === false || item == null) continue;
      if (typeof item === 'string') {
        const side = item === 'auto' ? sunnySide(model.theme) : SIDE_NAMES[item.toLowerCase()];
        if (!side) { warnings.push(`windows: unknown value ${JSON.stringify(item)}; skipped`); continue; }
        for (const c of sideWindows(model, side, dims, taken, item === 'auto')) add(c, side);
        continue;
      }
      const c = model.at(item && item.x, item && item.y);
      const side = c && c.style === 'rampart' ? borderSide(model, c) : null;
      const inside = side && model.at(c.x - OUTWARD[side][0], c.y - OUTWARD[side][1]);
      const where = `${item && item.x},${item && item.y}`;
      if (!inside || inside.kind === 'wall' || c.base) { warnings.push(`window at ${where} is not on an outer wall facing the board; skipped`); continue; }
      if (taken.has(`${c.x},${c.y}`)) { warnings.push(`window at ${where} shares its wall with a torch or banner; skipped`); continue; }
      if (!add(c, side)) warnings.push(`window at ${where}: no sunlight reaches open ground through it; built without a shaft`);
    }
    const canopy = field.shafts === undefined ? 'auto' : field.shafts;
    if (model.theme === 'forest' && canopy === 'auto') shafts.push(...canopyShafts(model));
    else if (canopy !== 'auto' && canopy !== 'none') warnings.push(`shafts: unknown value ${JSON.stringify(canopy)}; skipped`);
    return { windows, shafts };
  }

  /**
   * Spread `count` of the torches out, farthest-first, to carry the real
   * point lights; the rest get a flame without one (lights cost every pixel).
   */
  function pickLit(torches, count) {
    if (!torches.length || count <= 0) return [];
    const picked = [torches[0]];
    while (picked.length < Math.min(count, torches.length)) {
      let best = null, bestD = -1;
      for (const t of torches) {
        if (picked.includes(t)) continue;
        const d = Math.min(...picked.map(p => Math.hypot(p.x - t.x, p.y - t.y)));
        if (d > bestD) { bestD = d; best = t; }
      }
      picked.push(best);
    }
    return picked;
  }

  NS.cells = {
    LEVEL, BLOCKS, heightIn, stepsOf, pickCell,
    KIND, THEMES, SCENERY, Y, OUTSIDE_Y, WALL, DIRS, KEY_LIGHT, WINDOW, SHAFT,
    hash2, parseGrid, defaultTheme, classify, topAt, surfaceY, exposedSides, openFace, pickLit, sunnySide,
  };
})();

;
// --- board3d/textures.js
/**
 * Procedural canvas textures and the materials built on them, per theme.
 *
 * Nothing here is loaded: every surface is painted into a canvas at build
 * time (D25 -- nothing reaches the network). These canvases are the board's
 * first paint and its fallback; the owner's painted textures (painted.js,
 * local files) swap in over them as they load. Ported from the HD-2D study (prototypes/hd2d-study on the
 * `hd2d-study` branch): terrain uses linear filtering with mipmaps, for a
 * smooth painted ground, while the sprites use nearest filtering for crisp
 * pixel art. That split is the HD-2D signature.
 *
 * Every batched material has `vertexColors` on: build-map.js bakes shading
 * (dark wall feet, dark chasm depths) and a soft brightness drift into
 * vertex colours, which costs nothing at draw time; the ground's corner
 * shading comes from painted.js's mask texture.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});

  // ------------------------------------------------------------ painting
  /** Seeded 0..1 generator. Any number seeds it: a negative seed once made NaN leaves. */
  function rand(seed) {
    seed = Math.abs(Math.floor(seed || 0)) % 233280;
    return () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  }

  function canvasOf(size, draw) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    return c;
  }

  /** Soft round blotches, wrapped so the tile repeats without a seam. */
  function blotches(ctx, size, base, variants, count, minR, maxR, seed) {
    ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
    const r = rand(seed || 1);
    for (let i = 0; i < count; i++) {
      const cx = r() * size, cy = r() * size, rad = minR + r() * (maxR - minR);
      ctx.globalAlpha = 0.12 + r() * 0.22;
      ctx.fillStyle = variants[Math.floor(r() * variants.length)];
      for (const [ox, oy] of [[0, 0], [-size, 0], [size, 0], [0, -size], [0, size]]) {
        ctx.beginPath(); ctx.arc(cx + ox, cy + oy, rad, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function cracks(ctx, size, color, count, seed) {
    const r = rand(seed || 7);
    ctx.strokeStyle = color; ctx.lineWidth = 1;
    for (let i = 0; i < count; i++) {
      ctx.globalAlpha = 0.15 + r() * 0.25;
      const x = r() * size, y = r() * size, len = 6 + r() * 16, ang = r() * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Authored masonry: recessed mortar, chipped bevels, fine grain, moss in the
   * crevices, half-brick row offsets. Tileable. The study's best texture.
   */
  function masonry(seed, rows, cols, palette, mortar, size) {
    return canvasOf(size || 512, (ctx, s) => {
      const r = rand(seed), bw = s / cols, bh = s / rows;
      ctx.fillStyle = mortar || '#282e29'; ctx.fillRect(0, 0, s, s);
      for (let row = 0; row < rows; row++) for (let col = -1; col < cols; col++) {
        const x = (col + (row % 2) * 0.5) * bw, y = row * bh;
        ctx.fillStyle = palette[Math.floor(r() * palette.length)];
        ctx.fillRect(x + 3, y + 3, bw - 6, bh - 6);
        ctx.strokeStyle = 'rgba(215,210,174,.32)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x + 5, y + bh - 6); ctx.lineTo(x + 5, y + 5); ctx.lineTo(x + bw - 5, y + 5); ctx.stroke();
        ctx.fillStyle = 'rgba(13,21,21,.35)'; ctx.fillRect(x + 5, y + bh - 7, bw - 9, 3);
        for (let k = 0; k < 18; k++) {
          ctx.fillStyle = k % 2 ? 'rgba(35,44,33,.10)' : 'rgba(197,182,139,.12)';
          ctx.beginPath();
          ctx.ellipse(x + 8 + r() * (bw - 16), y + 8 + r() * (bh - 16), 3 + r() * 12, 2 + r() * 6, r() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        }
        for (let k = 0; k < 95; k++) {
          ctx.fillStyle = k % 2 ? 'rgba(223,211,173,.12)' : 'rgba(20,25,23,.12)';
          ctx.fillRect(x + 5 + r() * (bw - 10), y + 5 + r() * (bh - 10), 1 + r() * 6, 1 + r() * 2);
        }
        if (r() > 0.46) {
          ctx.strokeStyle = 'rgba(24,30,28,.6)'; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.moveTo(x + bw * 0.65, y + 3); ctx.lineTo(x + bw * 0.5, y + bh * 0.3); ctx.lineTo(x + bw * 0.6, y + bh * 0.49); ctx.stroke();
        }
        ctx.globalAlpha = 0.45;
        for (let m = 0; m < 10; m++) {
          ctx.fillStyle = ['#424f32', '#667043', '#81834e'][m % 3];
          ctx.fillRect(x + r() * bw, y + bh - 3 - r() * 6, 2 + r() * 7, 2 + r() * 3);
        }
        ctx.globalAlpha = 1;
      }
    });
  }

  /** Grass: mottled ground under thousands of short strokes. */
  function grass(seed, base, variants, blades) {
    return canvasOf(512, (ctx, s) => {
      blotches(ctx, s, base, variants, 160, 2, 32, seed);
      const r = rand(seed + 60);
      for (let i = 0; i < 3500; i++) {
        const x = r() * s, y = r() * s;
        ctx.strokeStyle = blades[i % blades.length];
        ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + r() * 6 - 3, y - 2 - r() * 9); ctx.stroke();
      }
    });
  }

  /** Rough rock for cliffs and chasm walls: strata and vertical fissures. */
  function rock(seed, base, variants) {
    return canvasOf(256, (ctx, s) => {
      blotches(ctx, s, base, variants, 90, 3, 22, seed);
      const r = rand(seed + 5);
      ctx.strokeStyle = 'rgba(20,18,16,.45)';
      for (let i = 0; i < 9; i++) {
        ctx.lineWidth = 1 + r() * 2.5;
        const x = r() * s;
        ctx.beginPath(); ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + (r() - 0.5) * 30, s * 0.33, x + (r() - 0.5) * 30, s * 0.66, x + (r() - 0.5) * 12, s);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(220,210,180,.10)';
      for (let i = 0; i < 14; i++) {
        ctx.lineWidth = 1 + r() * 2;
        const y = r() * s;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y + (r() - 0.5) * 16); ctx.stroke();
      }
    });
  }

  /** Broken paving: the floor's own stones, cracked and strewn with grit. */
  function rubble(seed, base, variants) {
    return canvasOf(256, (ctx, s) => {
      blotches(ctx, s, base, variants, 70, 2, 14, seed);
      cracks(ctx, s, '#1e1c19', 46, seed + 1);
      const r = rand(seed + 2);
      for (let i = 0; i < 420; i++) {
        ctx.fillStyle = i % 3 ? 'rgba(200,190,165,.35)' : 'rgba(20,18,15,.45)';
        ctx.fillRect(r() * s, r() * s, 1 + r() * 4, 1 + r() * 3);
      }
    });
  }

  function leaves(seed, colors) {
    return canvasOf(128, (ctx, s) => {
      const r = rand(seed);
      for (let i = 0; i < 100; i++) {
        const a = r() * Math.PI * 2, radius = Math.sqrt(r()) * s * 0.42;
        const x = s / 2 + Math.cos(a) * radius, y = s / 2 + Math.sin(a) * radius;
        ctx.fillStyle = colors[i % colors.length];
        ctx.beginPath(); ctx.ellipse(x, y, 3 + r() * 6, 2 + r() * 4, a, 0, Math.PI * 2); ctx.fill();
      }
    });
  }

  function tuft(seed, colors) {
    return canvasOf(128, (ctx, s) => {
      const r = rand(seed);
      for (let i = 0; i < 21; i++) {
        ctx.strokeStyle = colors[i % colors.length]; ctx.lineWidth = 2 + r() * 2;
        ctx.beginPath(); ctx.moveTo(s / 2 + (r() - 0.5) * s * 0.5, s);
        ctx.quadraticCurveTo(r() * s, s * 0.6, r() * s, s * (0.08 + r() * 0.45)); ctx.stroke();
      }
    });
  }

  function banner(field, trim, sigil) {
    return canvasOf(256, (ctx, s) => {
      const grad = ctx.createLinearGradient(0, 0, s, 0);
      grad.addColorStop(0, field[0]); grad.addColorStop(0.4, field[1]); grad.addColorStop(1, field[2]);
      ctx.fillStyle = grad; ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = trim; ctx.lineWidth = 3; ctx.strokeRect(9, 8, s - 18, s - 16);
      ctx.strokeStyle = sigil; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(s * 0.5, s * 0.24); ctx.lineTo(s * 0.7, s * 0.48); ctx.lineTo(s * 0.5, s * 0.74); ctx.lineTo(s * 0.3, s * 0.48); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s * 0.5, s * 0.18); ctx.lineTo(s * 0.5, s * 0.82); ctx.moveTo(s * 0.26, s * 0.48); ctx.lineTo(s * 0.74, s * 0.48); ctx.stroke();
    });
  }

  function softDot(size, alpha) {
    return canvasOf(size, (ctx, s) => {
      const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, `rgba(255,255,255,${alpha})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    });
  }

  // ------------------------------------------------------------- palettes
  /**
   * Each theme names its canvases. `floor` is the walkable ground, `wall` the
   * wall faces, `coping` wall tops, `foundation` what the board stands on at
   * the map edge, `cliff` chasm walls and banks.
   */
  const PAINT = {
    fortress: {
      floor: () => masonry(114, 4, 3, ['#65675b', '#767465', '#5b635d', '#797665', '#8b8270']),
      wall: () => masonry(617, 4, 2, ['#67716e', '#7e8276', '#899083', '#535f60']),
      coping: () => masonry(221, 3, 2, ['#7e8174', '#939184', '#747e79', '#999382']),
      cliff: () => rock(640, '#5a574d', ['#474439', '#6d695b', '#3a372f']),
      rubble: () => rubble(515, '#6a675b', ['#4a483f', '#8a8674', '#3a3830']),
      stone: () => rock(650, '#8d8a7c', ['#77746a', '#a29e8e', '#6a675d']),
      moss: () => grass(931, '#3b4a2c', ['#56663a', '#2e3d27', '#6f7447'], ['#6f8150', '#3f5530', '#8c8e51', '#263e2d']),
      ground: null,
      leafColors: ['#475d30', '#6c7d3b', '#97a057', '#bac06b'],
      tuftColors: ['#7f9050', '#536b36', '#a0a46a'],
      bannerCloth: [['#a87b21', '#eed17b', '#b28a34'], '#725626', '#3b493d'],
      tints: { foundation: 0x8faaa5, coping: 0xa0aba0, wall: 0xffffff, rock: 0xd2cdbf },
    },
    dungeon: {
      floor: () => masonry(331, 3, 3, ['#4e4a44', '#5a554c', '#433f3a', '#625c52', '#55514a'], '#1a1917'),
      wall: () => masonry(417, 5, 3, ['#4d4a47', '#5a5550', '#433f3c', '#615b53'], '#1b1a18'),
      coping: () => masonry(418, 3, 2, ['#5a564f', '#67625a', '#4f4b45'], '#1b1a18'),
      cliff: () => rock(641, '#3d3a35', ['#2c2a26', '#4a4640', '#24221f']),
      rubble: () => rubble(516, '#5f5a51', ['#403c36', '#7a7468', '#2e2b26']),
      stone: () => rock(651, '#7d776d', ['#686258', '#948d80', '#5a554c']),
      moss: () => grass(932, '#2f3a26', ['#445230', '#243020', '#56603a'], ['#56683f', '#34472a', '#6a6f40', '#1f3024']),
      ground: null,
      leafColors: ['#3d5129', '#566632', '#768046', '#8f9656'],
      tuftColors: ['#66763f', '#43582c', '#848a55'],
      bannerCloth: [['#6b1f1f', '#a33a2f', '#6f2320'], '#3b1510', '#d9b463'],
      tints: { foundation: 0x8a8378, coping: 0xb0a898, wall: 0xffffff, rock: 0xcfc8ba },
    },
    forest: {
      floor: () => grass(31, '#354b29', ['#5d6b36', '#273e2d', '#818052'], ['#738452', '#405632', '#8c8e51', '#263e2d']),
      wall: () => masonry(619, 4, 2, ['#6a6d5c', '#7b7a66', '#5d6450', '#858370'], '#23291f'),
      coping: () => masonry(620, 3, 2, ['#727561', '#838270', '#66705a'], '#23291f'),
      cliff: () => rock(642, '#51452f', ['#3f3522', '#665a3e', '#2f2819']),
      rubble: () => rubble(517, '#5c5840', ['#3a3727', '#7f7a5e', '#2d2b20']),
      stone: () => rock(652, '#8a8670', ['#74705c', '#a09c84', '#66624f']),
      moss: () => grass(933, '#2c3f22', ['#4b5c2c', '#223522', '#646a3a'], ['#5f7543', '#34492a', '#7b8047', '#1f3322']),
      ground: 'floor',
      leafColors: ['#475d30', '#6c7d3b', '#97a057', '#bac06b'],
      tuftColors: ['#7f9050', '#536b36', '#a0a46a'],
      bannerCloth: [['#2d5a3a', '#4f8a5a', '#2f5d3c'], '#1c3322', '#e0cf8c'],
      tints: { foundation: 0xa09070, coping: 0xa8ac98, wall: 0xf2f4ea, rock: 0xc9c5ae },
    },
  };

  // ----------------------------------------------------------- the water
  /**
   * One inexpensive water shader for pools and the sea. Analytic wave normals
   * drive a moving sun glint and a Fresnel sky tint; foam rides the shore.
   * Stylised reflection, not a second render of the scene. `shore` is the
   * distance to the bank, in tiles: for a pool, from the cell-local `cellUv`
   * and the `bank` mask of which sides (n, e, s, w) of that cell are land;
   * for the sea, the distance outside the board's rectangle.
   */
  function waterMaterial(uniforms, sea, murk) {
    const u = Object.assign({}, uniforms, {
      sea: { value: sea ? 1 : 0 },
      murk: { value: murk },
      // The pool bed (painted.js swaps in dungeon-pool-bed): stones and silt
      // seen through the shallows, rippled by the wave normal.
      bed: { value: null },
      bedOn: { value: 0 },
    });
    return new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: [
        'attribute vec4 bank; attribute vec2 cellUv; varying vec4 vBank; varying vec2 vCell; varying vec3 vWorld;',
        'void main(){ vBank = bank; vCell = cellUv; vec4 w = modelMatrix * vec4(position, 1.); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      ].join('\n'),
      fragmentShader: [
        'uniform float time; uniform float day; uniform float sea; uniform float murk; uniform vec2 boardHalf;',
        'uniform sampler2D bed; uniform float bedOn;',
        'varying vec4 vBank; varying vec2 vCell; varying vec3 vWorld;',
        'float bankDistance(){',
        '  float d = 1.;',
        '  if (vBank.x > .5) d = min(d, vCell.y);',
        '  if (vBank.y > .5) d = min(d, 1. - vCell.x);',
        '  if (vBank.z > .5) d = min(d, 1. - vCell.y);',
        '  if (vBank.w > .5) d = min(d, vCell.x);',
        '  return d; }',
        'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
        '  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }',
        'void main(){',
        '  vec2 p = vWorld.xz; float t = time;',
        '  float warp = sin(p.x * 1.8 + sin(p.y * 2.7)) * .75;',
        '  float a = dot(p, vec2(7.1, 3.6)) + t * 1.3 + warp;',
        '  float b = dot(p, vec2(-4.8, 9.2)) - t * .93 + sin(p.x * 3.2 - p.y * 1.4);',
        '  float microX = (noise(p * 17. + vec2(t * .4, 0.)) - .5) * .34;',
        '  float microZ = (noise(p * 19. + vec2(17., t * .3)) - .5) * .34;',
        '  vec3 n = normalize(vec3(cos(a) * .08 + cos(b) * .05 + microX, 1., cos(a) * .05 - cos(b) * .08 + microZ));',
        '  vec3 eye = normalize(cameraPosition - vWorld);',
        '  vec3 light = normalize(mix(vec3(.65, .5, -.4), vec3(.5, .85, -.45), day));',
        '  float fres = pow(1. - max(dot(n, eye), 0.), 3.);',
        '  float shore = sea > .5 ? max(abs(p.x) - boardHalf.x, abs(p.y) - boardHalf.y) : bankDistance() * .8;',
        '  float shallow = 1. - smoothstep(.02, .55, shore);',
        '  vec3 deep = mix(vec3(.008, .022, .045), vec3(.014, .057, .085), day);',
        '  vec3 shoal = vec3(.035, .14, .125) * (day * .55 + .45);',
        '  deep = mix(deep, vec3(.010, .020, .016), murk); shoal = mix(shoal, vec3(.03, .06, .045), murk);',
        '  vec3 col = mix(deep, shoal, shallow * .72);',
        '  if (bedOn > .5 && sea < .5) {',
        '    vec3 stones = pow(texture2D(bed, p * .5 + n.xz * .06).rgb, vec3(2.2));',
        '    float see = (.3 + shallow * .5) * (1. - murk * .5);',
        '    col = mix(col, stones * mix(.28, .62, day), see);',
        '  }',
        '  col += vec3(.07, .13, .18) * fres * (1. - murk * .6);',
        '  float caustic = pow(max(0., sin(a + sin(b)) * .5 + .5), 13.) * pow(max(0., sin(b) * .5 + .5), 5.);',
        '  col += vec3(.05, .12, .12) * caustic * (.10 + shallow * .3);',
        '  float spec = pow(max(dot(n, normalize(light + eye)), 0.), 280.);',
        '  spec *= smoothstep(.48, .8, noise(p * 4.8 + vec2(t * .12, -t * .09)));',
        '  col += mix(vec3(1., .51, .19), vec3(1., .94, .83), day) * spec * .85 * (1. - murk * .5) * mix(.08, 1., sea);',
        '  col += vec3(.10, .14, .15) * pow(max(dot(n, normalize(light + eye)), 0.), 24.) * (1. - sea) * (1. - murk * .6);',
        '  float ribbon = sin(shore * 78. - t * 1.8 + sin(a) * .9) * .5 + .5;',
        '  float foam = (1. - smoothstep(.015, .12, shore)) * smoothstep(.55, .95, ribbon) * (.5 + .5 * sin(b) * sin(a));',
        '  col += vec3(.55, .7, .63) * foam * (.5 - murk * .3);',
        '  gl_FragColor = vec4(col, 1.);',
        '  #include <tonemapping_fragment>',
        '  #include <encodings_fragment>',
        '}',
      ].join('\n'),
    });
  }

  // ------------------------------------------------------------ materials
  /**
   * Everything one board needs, for one theme. `dispose()` frees the lot;
   * nothing is shared between builds, so switching maps never leaks.
   */
  function createMaterials(theme, options) {
    const opts = options || {};
    const paint = PAINT[theme] || PAINT.fortress;
    const aniso = opts.anisotropy || 4;
    const textures = [];
    const materials = {};

    const tex = (canvas, pixel) => {
      const t = new THREE.CanvasTexture(canvas);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.encoding = THREE.sRGBEncoding;
      if (pixel) {
        t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
      } else {
        t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso;
      }
      textures.push(t);
      return t;
    };
    const std = (key, params) => {
      materials[key] = new THREE.MeshStandardMaterial(Object.assign({ vertexColors: true, roughness: 0.92 }, params));
      return materials[key];
    };

    const floorTex = tex(paint.floor());
    const wallTex = tex(paint.wall());
    const copingTex = tex(paint.coping());
    const cliffTex = tex(paint.cliff());
    const rubbleTex = tex(paint.rubble());
    const stoneTex = tex(paint.stone());
    const mossTex = tex(paint.moss());
    const leafTex = tex(leaves(817, paint.leafColors));
    const tuftTex = tex(tuft(832, paint.tuftColors));
    const bannerTex = tex(banner(...paint.bannerCloth));
    const dotTex = tex(softDot(32, 1), true);
    const shadowTex = tex(softDot(64, 0.55), true);

    std('floor', { map: floorTex, roughness: 0.92 });
    std('rubbleTop', { map: rubbleTex, roughness: 0.95 });
    std('mossTop', { map: mossTex, roughness: 0.96 });
    std('wall', { map: wallTex, roughness: 0.88, color: paint.tints.wall });
    std('coping', { map: copingTex, roughness: 0.8, color: paint.tints.coping });
    std('foundation', { map: wallTex, roughness: 0.92, color: paint.tints.foundation });
    std('cliff', { map: cliffTex, roughness: 0.95 });
    std('abyss', { color: 0x050607, roughness: 1 });
    std('rock', { map: stoneTex, roughness: 0.95, flatShading: true, color: paint.tints.rock });
    std('rubble', { map: stoneTex, roughness: 0.9, flatShading: true, color: 0xf2ece0 });
    std('trunk', { color: 0x5b3f28, roughness: 0.95, flatShading: true });
    std('wood', { color: 0x6b4a2c, roughness: 0.85, flatShading: true });
    std('metal', { color: 0x6d7680, roughness: 0.55, metalness: 0.4, flatShading: true });
    std('darkMetal', { color: 0x33302c, roughness: 0.6, metalness: 0.3, flatShading: true });
    std('lamp', { color: 0xffe2a0, emissive: 0xffaf43, emissiveIntensity: 0.7, roughness: 0.4 });
    std('outerGround', { map: floorTex, roughness: 0.96 });
    // A window's pane: unlit sky, set per mode by build-map (warm day, dim moonlit dusk).
    materials.skylight = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: 0xfff1d6 });

    // Not batched: instanced cards, the cloth, flames, particles, shadows.
    materials.leaf = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 });
    materials.tuft = new THREE.MeshStandardMaterial({ map: tuftTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1 });
    materials.banner = new THREE.MeshStandardMaterial({ map: bannerTex, side: THREE.DoubleSide, roughness: 0.9 });
    materials.flame = new THREE.SpriteMaterial({
      map: dotTex, color: 0xffa32f, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    materials.particle = new THREE.PointsMaterial({
      size: 2.5, sizeAttenuation: false, map: dotTex, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, color: 0xfff6df, opacity: 0.55,
    });
    materials.grid = new THREE.LineBasicMaterial({ color: 0xfff2d8, transparent: true, opacity: 0.4 });

    const waterUniforms = { time: { value: 0 }, day: { value: 1 }, boardHalf: { value: new THREE.Vector2(8, 6) } };
    const murk = theme === 'dungeon' ? 0.7 : theme === 'forest' ? 0.25 : 0;
    materials.pool = waterMaterial(waterUniforms, false, murk);
    materials.sea = waterMaterial(waterUniforms, true, 0);
    // The two share the time/day/boardHalf objects, so one update drives both.
    materials.sea.uniforms.time = materials.pool.uniforms.time = waterUniforms.time;
    materials.sea.uniforms.day = materials.pool.uniforms.day = waterUniforms.day;
    materials.sea.uniforms.boardHalf = materials.pool.uniforms.boardHalf = waterUniforms.boardHalf;

    return {
      theme,
      materials,
      waterUniforms,
      dotTexture: dotTex,
      shadowTexture: shadowTex,
      ground: paint.ground,
      dispose() {
        for (const m of Object.values(materials)) m.dispose();
        for (const t of textures) t.dispose();
      },
    };
  }

  NS.textures = { rand, masonry, grass, rock, rubble, leaves, tuft, banner, softDot, PAINT, createMaterials };
})();

;
// --- board3d/kit.js
/**
 * The 3D board's kit: merged-geometry batching and the procedural pieces a
 * board is built from -- masonry boxes, battlements, pillars, boulders,
 * trees, rubble, undergrowth, torches, banners, sprite billboards.
 *
 * Ported from the HD-2D study. Everything static lands in a `Batch`, which
 * merges it into one mesh per material: a whole map is a couple of dozen
 * draw calls, not one per tile (a mid-range phone is the target). Leaves and
 * grass tufts are instanced; banner cloth is one merged, animated mesh.
 *
 * Winding: `Batch.quad` takes the normal it should face and flips the corner
 * order itself if it was given the other way round. A floor wound clockwise
 * from above faces down, is culled, and shows the background through the
 * board -- the study lost time to exactly that.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const hash2 = NS.cells.hash2;
  const rand = NS.textures.rand;

  const WHITE = [1, 1, 1];

  function rgb(c) {
    if (Array.isArray(c)) return c;
    if (typeof c === 'number') return [c, c, c];
    return WHITE;
  }

  // --------------------------------------------------------------- batching
  class Batch {
    /**
     * `lift` raises whatever is added next; `base` is the ground it stands on,
     * kept per vertex so an opened wall leaves its stub there (see-through.js).
     */
    constructor() { this.buckets = new Map(); this.lift = 0; this.base = 0; }

    /** Everything from here on stands on ground at `y`. */
    on(y) { this.lift = this.base = y; return this; }

    bucket(key) {
      let b = this.buckets.get(key);
      if (!b) { b = { position: [], normal: [], uv: [], color: [], base: [], raised: false }; this.buckets.set(key, b); }
      if (this.base) b.raised = true;
      return b;
    }

    /**
     * A quad from four corners in order around its rim, facing `normal`.
     * `uv` is four [u, v] pairs; `color` one colour or four (grey levels or
     * [r, g, b]), for baked shading.
     */
    quad(key, p, normal, uv, color) {
      const cols = Array.isArray(color) && color.length === 4 ? color.map(rgb) : [0, 1, 2, 3].map(() => rgb(color));
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      let order = [0, 1, 2, 3];
      if (n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2] < 0) order = [0, 3, 2, 1];
      const b = this.bucket(key);
      for (const i of [order[0], order[1], order[2], order[0], order[2], order[3]]) {
        b.position.push(p[i][0], p[i][1] + this.lift, p[i][2]);
        b.base.push(this.base);
        b.normal.push(normal[0], normal[1], normal[2]);
        b.uv.push(uv[i][0], uv[i][1]);
        b.color.push(cols[i][0], cols[i][1], cols[i][2]);
      }
    }

    /** A three.js geometry, transformed by `matrix`, tinted by `color`. */
    add(key, geometry, matrix, color) {
      const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      if (matrix) g.applyMatrix4(matrix);
      const b = this.bucket(key);
      const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, col = g.attributes.color;
      const tint = rgb(color);
      for (let i = 0; i < pos.count; i++) {
        b.position.push(pos.getX(i), pos.getY(i) + this.lift, pos.getZ(i));
        b.base.push(this.base);
        if (nor) b.normal.push(nor.getX(i), nor.getY(i), nor.getZ(i)); else b.normal.push(0, 1, 0);
        if (uv) b.uv.push(uv.getX(i), uv.getY(i)); else b.uv.push(0, 0);
        if (col) b.color.push(col.getX(i) * tint[0], col.getY(i) * tint[1], col.getZ(i) * tint[2]);
        else b.color.push(tint[0], tint[1], tint[2]);
      }
      g.dispose();
    }

    /** One mesh per material key. `noShadow` lists keys that cast none. */
    build(materials, noShadow) {
      const meshes = [];
      for (const [key, b] of this.buckets) {
        if (!b.position.length) continue;
        const material = materials[key];
        if (!material) throw new Error(`board3d: no material called ${key}`);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(b.position, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normal, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(b.color, 3));
        if (b.raised) geo.setAttribute('seeBase', new THREE.Float32BufferAttribute(b.base, 1));
        geo.computeBoundingSphere();
        const mesh = new THREE.Mesh(geo, material);
        mesh.name = `board3d:${key}`;
        mesh.castShadow = !(noShadow && noShadow.includes(key));
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        meshes.push(mesh);
      }
      return meshes;
    }
  }

  /** Instance transforms and tints for one InstancedMesh. */
  class Instances {
    constructor() { this.matrices = []; this.colors = []; this.bases = []; this.lift = 0; }
    on(y) { this.lift = y; return this; }
    push(matrix, color) {
      const m = matrix.clone();
      m.elements[13] += this.lift;
      this.matrices.push(m); this.colors.push(color || null); this.bases.push(this.lift);
    }
    build(geometry, material) {
      if (!this.matrices.length) { geometry.dispose(); return null; }
      if (this.bases.some(Boolean)) geometry.setAttribute('seeBase', new THREE.InstancedBufferAttribute(new Float32Array(this.bases), 1));
      const mesh = new THREE.InstancedMesh(geometry, material, this.matrices.length);
      const c = new THREE.Color();
      this.matrices.forEach((m, i) => {
        mesh.setMatrixAt(i, m);
        const col = this.colors[i];
        if (col) mesh.setColorAt(i, c.setRGB(col[0], col[1], col[2]));
        else mesh.setColorAt(i, c.setRGB(1, 1, 1));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = true; mesh.receiveShadow = true;
      return mesh;
    }
  }

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();
  function trs(x, y, z, rx, ry, rz, sx, sy, sz) {
    _e.set(rx || 0, ry || 0, rz || 0);
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    _s.set(sx == null ? 1 : sx, sy == null ? (sx == null ? 1 : sx) : sy, sz == null ? (sx == null ? 1 : sx) : sz);
    return _m.compose(_p, _q, _s);
  }

  // ------------------------------------------------------------ primitives
  /**
   * An axis-aligned box with world-space UVs, so masonry courses run on at
   * the same scale across every piece. `skip` names faces to leave out
   * ('top', 'bottom', 'n', 'e', 's', 'w'); `color` shades bottom to top
   * ([bottom, top] grey levels) for baked contact shadow.
   */
  function box(batch, key, x0, y0, z0, x1, y1, z1, opts) {
    const o = opts || {};
    const skip = o.skip || [];
    const s = o.uvScale || 1;
    const shade = o.shade || [1, 1];
    const topKey = o.topKey || key;
    const lo = shade[0], hi = shade[1];
    if (!skip.includes('top')) {
      batch.quad(topKey, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0],
        [[x0 * s, z0 * s], [x1 * s, z0 * s], [x1 * s, z1 * s], [x0 * s, z1 * s]], hi);
    }
    if (!skip.includes('bottom')) {
      batch.quad(key, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0],
        [[x0 * s, z0 * s], [x1 * s, z0 * s], [x1 * s, z1 * s], [x0 * s, z1 * s]], lo);
    }
    const side = (name, pts, normal, u0, u1) => {
      if (skip.includes(name)) return;
      batch.quad(key, pts, normal, [[u0 * s, y0 * s], [u1 * s, y0 * s], [u1 * s, y1 * s], [u0 * s, y1 * s]], [lo, lo, hi, hi]);
    };
    side('s', [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], x0, x1);
    side('n', [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], -x1, -x0);
    side('e', [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], -z1, -z0);
    side('w', [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], z0, z1);
  }

  /** A unit cylinder, stood on its base; scaled per use (trunks, poles). */
  const cylinderTemplate = new THREE.CylinderGeometry(0.8, 1, 1, 7, 1);
  cylinderTemplate.translate(0, 0.5, 0);
  const _up = new THREE.Vector3(0, 1, 0);
  const _dir = new THREE.Vector3();
  function beam(batch, key, from, to, radius, color) {
    _dir.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const len = _dir.length();
    _q.setFromUnitVectors(_up, _dir.normalize());
    _p.set(from[0], from[1], from[2]);
    _s.set(radius, len, radius);
    batch.add(key, cylinderTemplate, _m.compose(_p, _q, _s), color);
  }

  /**
   * A lumpy rock: an icosahedron whose corners are pushed in and out by a
   * hash of their position, so shared corners move together and it stays
   * closed. Flat-shaded by its material.
   */
  function rockGeometry(radius, seed, detail) {
    const g = new THREE.IcosahedronGeometry(radius, detail || 0);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const k = 1 + (hash2(Math.round(x * 97) + seed, Math.round(y * 89) + Math.round(z * 83) * 3) - 0.5) * 0.45;
      pos.setXYZ(i, x * k, y * k, z * k);
    }
    g.computeVertexNormals();
    return g;
  }

  // ------------------------------------------------------------------ props
  /** Boulder: one big half-buried stone and a few at its foot, all in its cell. */
  function boulder(batch, cx, cz, seed) {
    const r = rand(seed * 131 + 7);
    const big = rockGeometry(0.4, seed, 1);
    const tint = 0.85 + r() * 0.25;
    batch.add('rock', big, trs(cx + (r() - 0.5) * 0.1, 0.2, cz + (r() - 0.5) * 0.1, r() * 0.4, r() * Math.PI * 2, r() * 0.3, 1.05, 0.78, 0.95), tint);
    big.dispose();
    for (let i = 0; i < 3; i++) {
      const g = rockGeometry(0.08 + r() * 0.07, seed + i + 11, 0);
      const a = r() * Math.PI * 2, d = 0.3 + r() * 0.12;
      batch.add('rock', g, trs(cx + Math.cos(a) * d, 0.03, cz + Math.sin(a) * d, r() * 3, r() * 3, r() * 3, 1, 0.7, 1), tint * 0.95);
      g.dispose();
    }
  }

  /**
   * Rubble: a low scatter of broken stones and tipped paving slabs. Kept
   * under a hand high so it reads as difficult ground without hiding a token.
   */
  function rubble(batch, cx, cz, seed) {
    const r = rand(seed * 71 + 3);
    for (let i = 0; i < 7; i++) {
      const g = rockGeometry(0.06 + r() * 0.08, seed * 5 + i, 0);
      batch.add('rubble', g, trs(cx + (r() - 0.5) * 0.78, 0.025, cz + (r() - 0.5) * 0.78, r() * 3, r() * 3, r() * 3, 1, 0.6, 1), 0.8 + r() * 0.35);
      g.dispose();
    }
    for (let i = 0; i < 2; i++) {
      const w = 0.2 + r() * 0.14, d = 0.14 + r() * 0.1;
      const slab = new THREE.BoxGeometry(w, 0.05, d);
      batch.add('rubble', slab, trs(cx + (r() - 0.5) * 0.6, 0.04, cz + (r() - 0.5) * 0.6, (r() - 0.5) * 0.5, r() * Math.PI, (r() - 0.5) * 0.5), 0.9 + r() * 0.2);
      slab.dispose();
    }
  }

  /** Grass tufts: crossed cards, one instanced draw call for the whole board. */
  function tufts(inst, cx, cz, count, spread, seed, scale) {
    const r = rand(seed * 17 + 5);
    for (let i = 0; i < count; i++) {
      const k = (scale || 1) * (0.55 + r() * 0.6);
      inst.push(trs(cx + (r() - 0.5) * spread, 0, cz + (r() - 0.5) * spread, 0, r() * Math.PI, 0, k), [0.85 + r() * 0.3, 0.85 + r() * 0.3, 0.8 + r() * 0.2]);
    }
  }

  /**
   * Undergrowth: a few low bushes of leaf cards and a skirt of tufts. The
   * rules call it half cover, so it stops at about knee height.
   */
  function overgrowth(leafInst, tuftInst, cx, cz, seed) {
    const r = rand(seed * 29 + 1);
    const bushes = 3 + Math.floor(r() * 2);
    for (let b = 0; b < bushes; b++) {
      const bx = cx + (r() - 0.5) * 0.62, bz = cz + (r() - 0.5) * 0.62;
      for (let i = 0; i < 9; i++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.2;
        const k = 0.34 + r() * 0.22;
        leafInst.push(trs(bx + Math.cos(a) * d, 0.1 + r() * 0.2, bz + Math.sin(a) * d, (r() - 0.5) * 2.2, r() * Math.PI * 2, (r() - 0.5) * 0.6, k),
          [0.9 + r() * 0.2, 0.98 + r() * 0.12, 0.55 + r() * 0.15]);
      }
    }
    tufts(tuftInst, cx, cz, 10, 0.9, seed, 1.1);
  }

  /**
   * A tree: trunk, five branches and a canopy of leaf cards (instanced). The
   * rules make it a low obstacle (flyers pass over) with three-quarters
   * cover; the canopy starts above a token's head so the trunk is what
   * stands in the square.
   */
  function tree(batch, leafInst, cx, cz, seed, opts) {
    const o = opts || {};
    const r = rand(817 + seed * 97);
    const k = o.scale || (0.9 + r() * 0.3);
    const lean = [(r() - 0.5) * 0.2, (r() - 0.5) * 0.2];
    const top = 1.55 * k;
    beam(batch, 'trunk', [cx, 0, cz], [cx + lean[0], top, cz + lean[1]], 0.1 * k);
    const branches = o.lite ? 3 : 5;
    for (let b = 0; b < branches; b++) {
      const a = b * 2.4 + r();
      beam(batch, 'trunk', [cx + lean[0] * 0.4, 0.6 * k, cz + lean[1] * 0.4],
        [cx + Math.cos(a) * 0.55 * k, (1.4 + r() * 0.35) * k, cz + Math.sin(a) * 0.5 * k], 0.035 * k);
    }
    const count = o.leaves || 56;
    const tint = o.tint || [1, 1, 1];
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2, radius = Math.sqrt(r()) * 0.69 * k;
      const shade = 0.8 + r() * 0.3;
      leafInst.push(trs(cx + lean[0] + Math.cos(a) * radius, (1.38 + r() * 0.75) * k, cz + lean[1] + Math.sin(a) * radius,
        (r() - 0.5) * 2.4, r() * Math.PI * 2, (r() - 0.5) * 0.5, (0.65 + r() * 0.65) * k * (o.cardScale || 1)),
        [tint[0] * shade, tint[1] * shade, tint[2] * shade]);
    }
  }

  // ------------------------------------------------------------------ blocks
  /** How tall the full-cover block (`O`) and the half-cover one (`c`) stand, in tiles. */
  const TALL = 1.3, LOW = 0.46;

  /** A crate: planked sides between a darker frame, lid on. */
  function crate(batch, cx, y, cz, size, height, turn, tint) {
    const h = size / 2, t = size * 0.09;
    const piece = (sx, sy, sz, px, py, pz, k) => {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      const c = Math.cos(turn), s = Math.sin(turn);
      batch.add('wood', g, trs(cx + px * c + pz * s, y + py, cz - px * s + pz * c, 0, turn, 0), k * tint * 0.5);
      g.dispose();
    };
    piece(size - t, height - t, size - t, 0, height / 2, 0, 1);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) piece(t, height, t, sx * (h - t / 2), height / 2, sz * (h - t / 2), 0.68);
    for (const yy of [t / 2, height - t / 2]) for (const s of [-1, 1]) {
      piece(size, t, t, 0, yy, s * (h - t / 2), 0.68);
      piece(t, t, size, s * (h - t / 2), yy, 0, 0.68);
    }
  }

  function barrel(batch, cx, cz, radius, height, tint) {
    tint *= 0.45;
    const g = new THREE.CylinderGeometry(radius * 0.86, radius * 0.86, height, 10, 1);
    const belly = new THREE.CylinderGeometry(radius, radius, height * 0.5, 10, 1);
    batch.add('wood', g, trs(cx, height / 2, cz), tint);
    batch.add('wood', belly, trs(cx, height / 2, cz), tint * 1.1);
    g.dispose(); belly.dispose();
    for (const y of [0.2, 0.8]) {
      const hoop = new THREE.CylinderGeometry(radius * 0.96, radius * 0.96, height * 0.07, 10, 1);
      batch.add('darkMetal', hoop, trs(cx, height * y, cz));
      hoop.dispose();
    }
  }

  /**
   * Something to hide behind that is not a building. `tall` hides a creature
   * (it blocks the square and all sight across it), so every look fills its
   * square to well above a head; a low one shelters to the waist.
   */
  function block(batch, cx, cz, seed, look, tall) {
    const r = rand(seed * 47 + 13);
    const turn = (r() - 0.5) * 0.16;
    const slab = (key, w, d, y0, y1, o) => box(batch, key, cx - w / 2, y0, cz - d / 2, cx + w / 2, y1, cz + d / 2, { skip: y0 <= 0 ? ['bottom'] : [], ...o });
    if (look === 'crates') {
      if (tall) {
        crate(batch, cx, 0, cz, 0.88, 0.74, turn, 0.95 + r() * 0.2);
        crate(batch, cx + (r() - 0.5) * 0.14, 0.74, cz + (r() - 0.5) * 0.14, 0.7, TALL - 0.74, turn + 0.3 - r() * 0.6, 0.85 + r() * 0.3);
      } else if (r() < 0.5) crate(batch, cx, 0, cz, 0.8, LOW, turn, 0.9 + r() * 0.3);
      else {
        barrel(batch, cx - 0.2, cz - 0.16, 0.2, LOW + 0.06, 0.95);
        barrel(batch, cx + 0.23, cz - 0.08, 0.2, LOW + 0.02, 0.85);
        barrel(batch, cx - 0.02, cz + 0.25, 0.2, LOW + 0.04, 1.05);
      }
      return;
    }
    if (look === 'log' && !tall) {
      // A felled trunk across the square, sawn ends pale.
      const along = r() < 0.5, half = 0.47, y = 0.23;
      const end = s => [cx + (along ? s * half : (r() - 0.5) * 0.12), y, cz + (along ? (r() - 0.5) * 0.12 : s * half)];
      const a = end(-1), b = end(1);
      beam(batch, 'trunk', a, b, 0.24, 1.1);
      beam(batch, 'trunk', [cx, y, cz], [cx + (r() - 0.5) * 0.3, 0.58, cz + 0.2], 0.05);
      return;
    }
    if (look === 'log' || (look === 'stone' && r() < 0.35 && tall)) {
      // A standing stone: a tall rock, squared off by age.
      const g = rockGeometry(0.5, seed, 1);
      batch.add('rock', g, trs(cx, TALL * 0.46, cz, 0, r() * Math.PI, (r() - 0.5) * 0.1, 0.92, TALL * 1.12, 0.84), 0.95 + r() * 0.2);
      g.dispose();
      return;
    }
    if (look === 'tomb' && !tall) {
      // A sarcophagus: a stepped base, the chest, a lid with a raised spine.
      const w = 0.94, d = 0.62;
      slab('coping', w, d, 0, 0.08, { shade: [0.6, 0.85] });
      slab('wall', w - 0.1, d - 0.1, 0.08, LOW - 0.1, { shade: [0.7, 0.95] });
      slab('coping', w - 0.02, d - 0.02, LOW - 0.1, LOW - 0.02, { shade: [0.85, 1] });
      slab('coping', w - 0.24, d - 0.34, LOW - 0.02, LOW + 0.05, { shade: [0.95, 1.1] });
      return;
    }
    if (look === 'statue' && tall) {
      // A robed figure on a plinth: read at a glance as somebody standing very still.
      slab('coping', 0.86, 0.86, 0, 0.16, { shade: [0.6, 0.85] });
      slab('wall', 0.7, 0.7, 0.16, 0.42, { shade: [0.75, 0.95] });
      const part = (g, y, sx, sz, k, dx) => { batch.add('rock', g, trs(cx + (dx || 0), y, cz, 0, turn * 4, 0, sx, 1, sz), k); g.dispose(); };
      part(new THREE.CylinderGeometry(0.19, 0.3, 0.62, 9), 0.73, 1.15, 0.9, 1.15);
      part(new THREE.CylinderGeometry(0.11, 0.24, 0.24, 9), 1.15, 1.25, 0.85, 1.2);
      part(new THREE.SphereGeometry(0.125, 10, 8), 1.37, 1, 1, 1.25);
      return;
    }
    // Dressed stone: two courses, the upper one a little askew.
    const top = tall ? TALL : LOW, mid = tall ? 0.66 : 0;
    if (tall) slab('wall', 0.94, 0.94, 0, mid, { topKey: 'coping', shade: [0.6, 0.95] });
    const ox = tall ? (r() - 0.5) * 0.08 : 0, oz = tall ? (r() - 0.5) * 0.08 : 0;
    box(batch, 'wall', cx + ox - 0.42, mid, cz + oz - 0.42, cx + ox + 0.42, top - 0.08, cz + oz + 0.42, { skip: ['bottom'], shade: [tall ? 0.85 : 0.6, 1] });
    box(batch, 'coping', cx + ox - 0.46, top - 0.08, cz + oz - 0.46, cx + ox + 0.46, top, cz + oz + 0.46, { shade: [0.8, 1] });
  }

  /** A flight of steps across a square, from `low` up to `high` toward side `dir`. */
  function stairs(batch, cx, cz, s, steps) {
    const rise = (s.high - s.low) / steps;
    for (let k = 0; k < steps; k++) {
      const a = k / steps - 0.5, b = (k + 1) / steps - 0.5;
      const [x0, x1, z0, z1] = s.dir === 'e' ? [a, b, -0.5, 0.5] : s.dir === 'w' ? [-b, -a, -0.5, 0.5]
        : s.dir === 's' ? [-0.5, 0.5, a, b] : [-0.5, 0.5, -b, -a];
      box(batch, 'wall', cx + x0, s.low, cz + z0, cx + x1, s.low + rise * (k + 1), cz + z1, { skip: ['bottom'], topKey: 'coping', shade: [0.62, 1] });
    }
  }

  // ------------------------------------------------------------------ walls
  /** Unit vectors for a cell side, in world axes (grid y -> world z). */
  const SIDE = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };

  /**
   * Battlements along a rampart cell's outer sides: a low parapet with two
   * merlons per cell. Corner cells trim their east/west runs so the two
   * parapets do not overlap (overlapping coplanar tops z-fight).
   */
  function battlements(batch, cx, cz, top, outer, opts) {
    const o = opts || {};
    const t = 0.24, base = 0.1, merlon = o.merlon || 0.26;
    const hasNS = outer.includes('n') || outer.includes('s');
    for (const side of outer) {
      const [sx, sz] = SIDE[side];
      if (sx === 0) {
        const z0 = sz < 0 ? cz - 0.5 : cz + 0.5 - t, z1 = z0 + t;
        box(batch, 'wall', cx - 0.5, top, z0, cx + 0.5, top + base, z1, { skip: ['bottom'], topKey: 'coping', shade: [0.85, 1] });
        for (const off of [-0.25, 0.25]) {
          box(batch, 'wall', cx + off - 0.14, top + base, z0, cx + off + 0.14, top + base + merlon, z1, { skip: ['bottom'], topKey: 'coping', shade: [0.9, 1] });
        }
      } else {
        const x0 = sx < 0 ? cx - 0.5 : cx + 0.5 - t, x1 = x0 + t;
        let z0 = cz - 0.5, z1 = cz + 0.5;
        if (hasNS && outer.includes('n')) z0 += t;
        if (hasNS && outer.includes('s')) z1 -= t;
        box(batch, 'wall', x0, top, z0, x1, top + base, z1, { skip: ['bottom'], topKey: 'coping', shade: [0.85, 1] });
        for (const off of [-0.25, 0.25]) {
          const m0 = Math.max(z0, cz + off - 0.14), m1 = Math.min(z1, cz + off + 0.14);
          if (m1 - m0 > 0.05) box(batch, 'wall', x0, top + base, m0, x1, top + base + merlon, m1, { skip: ['bottom'], topKey: 'coping', shade: [0.9, 1] });
        }
      }
    }
  }

  /**
   * A string course: a thin projecting band just under a wall's top, on each
   * exposed side. East/west bands run long and north/south bands stop at the
   * cell, so where two meet at a corner they abut instead of overlapping.
   */
  function stringCourse(batch, cx, cz, y, sides, key) {
    const p = 0.045, h = 0.07;
    for (const side of sides) {
      const [sx, sz] = SIDE[side];
      if (sx === 0) {
        const z0 = sz < 0 ? cz - 0.5 - p : cz + 0.5, z1 = z0 + p;
        box(batch, key || 'coping', cx - 0.5, y - h, z0, cx + 0.5, y, z1, { skip: ['e', 'w'] });
      } else {
        const x0 = sx < 0 ? cx - 0.5 - p : cx + 0.5, x1 = x0 + p;
        const z0 = cz - 0.5 - (sides.includes('n') ? p : 0), z1 = cz + 0.5 + (sides.includes('s') ? p : 0);
        box(batch, key || 'coping', x0, y - h, z0, x1, y, z1, {});
      }
    }
  }

  /** Loose blocks on a ruined wall's top, kept inside its own cell. */
  function ruinTop(batch, cx, cz, top, seed) {
    const r = rand(seed * 53 + 9);
    const n = 2 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const w = 0.16 + r() * 0.24, d = 0.16 + r() * 0.22, h = 0.07 + r() * r() * 0.3;
      const x = cx + (r() - 0.5) * (0.9 - w), z = cz + (r() - 0.5) * (0.9 - d);
      box(batch, 'wall', x - w / 2, top, z - d / 2, x + w / 2, top + h, z + d / 2, { skip: ['bottom'], topKey: 'coping', shade: [0.8, 1] });
    }
  }

  /**
   * A square pillar over a block of wall cells: plinth, shaft, capital. The
   * plinth fills the cells exactly -- the rules block the whole square.
   */
  function pillar(batch, x0, z0, x1, z1, top) {
    const plinth = 0.2, cap = 0.18, inset = 0.1;
    box(batch, 'coping', x0, 0, z0, x1, plinth, z1, { skip: ['bottom'], shade: [0.55, 0.85] });
    box(batch, 'wall', x0 + inset, plinth, z0 + inset, x1 - inset, top - cap, z1 - inset, { skip: ['bottom', 'top'], shade: [0.7, 1] });
    box(batch, 'coping', x0 + inset * 0.3, top - cap, z0 + inset * 0.3, x1 - inset * 0.3, top - cap * 0.4, z1 - inset * 0.3, { shade: [0.8, 1] });
    box(batch, 'coping', x0 + inset, top - cap * 0.4, z0 + inset, x1 - inset, top, z1 - inset, { skip: ['bottom'], shade: [0.9, 1] });
  }

  /**
   * A window bay's room-side face: the wall face from the floor to `top`
   * with an opening cut in it (cells.js WINDOW dims), a recess `dims.recess`
   * deep lined with coping, a glowing 'skylight' pane at its back and a
   * grating of two bars and a cross bar in front of it. Replaces the plain
   * face build-map would have drawn on that side; `shadeAt(y)` is its
   * baked darkening toward the floor. UVs follow build-map's `face()`, so
   * the masonry courses run on from the neighbouring rampart.
   */
  function windowFace(batch, cx, cz, face, top, dims, shadeAt) {
    const [nx, nz] = SIDE[face];
    const tx = -nz, tz = nx;
    const w = dims.width / 2, d = dims.recess;
    const P = (u, y, depth) => [cx + nx * (0.5 - depth) + tx * u, y, cz + nz * (0.5 - depth) + tz * u];
    const along = nx !== 0 ? 2 : 0;
    const sign = nx + nz > 0 ? 1 : -1;
    const uv = p => [p[along] * sign, p[1]];
    const normal = [nx, 0, nz];
    const wallQuad = (u0, u1, y0, y1) => {
      const q = [P(u0, y0, 0), P(u1, y0, 0), P(u1, y1, 0), P(u0, y1, 0)];
      batch.quad('wall', q, normal, q.map(uv), [shadeAt(y0), shadeAt(y0), shadeAt(y1), shadeAt(y1)]);
    };
    wallQuad(-0.5, 0.5, 0, dims.sill);
    wallQuad(-0.5, 0.5, dims.head, top);
    wallQuad(-0.5, -w, dims.sill, dims.head);
    wallQuad(w, 0.5, dims.sill, dims.head);
    // The reveal: jambs, the sill and the head's soffit.
    const rq = (q, n, shade) => batch.quad('coping', q, n, [[0, 0], [d, 0], [d, 1], [0, 1]], shade);
    rq([P(-w, dims.sill, 0), P(-w, dims.sill, d), P(-w, dims.head, d), P(-w, dims.head, 0)], [tx, 0, tz], 0.62);
    rq([P(w, dims.sill, 0), P(w, dims.sill, d), P(w, dims.head, d), P(w, dims.head, 0)], [-tx, 0, -tz], 0.62);
    rq([P(-w, dims.sill, 0), P(w, dims.sill, 0), P(w, dims.sill, d), P(-w, dims.sill, d)], [0, 1, 0], 0.9);
    rq([P(-w, dims.head, 0), P(w, dims.head, 0), P(w, dims.head, d), P(-w, dims.head, d)], [0, -1, 0], 0.45);
    // The pane: brightest at the top, the way sky is.
    const pane = [P(-w, dims.sill, d), P(w, dims.sill, d), P(w, dims.head, d), P(-w, dims.head, d)];
    batch.quad('skylight', pane, normal, [[0, 0], [1, 0], [1, 1], [0, 1]], [0.72, 0.72, 1, 1]);
    // The grating, set a little in front of the pane.
    const gd = d * 0.55, bar = 0.022;
    const barBox = (u0, u1, y0, y1) => {
      const a = P(u0, y0, gd - bar), b = P(u1, y1, gd + bar);
      box(batch, 'darkMetal', Math.min(a[0], b[0]), y0, Math.min(a[2], b[2]), Math.max(a[0], b[0]), y1, Math.max(a[2], b[2]), {});
    };
    for (const u of [-w / 3, w / 3]) barBox(u - bar, u + bar, dims.sill, dims.head);
    const mid = dims.sill + (dims.head - dims.sill) * 0.52;
    barBox(-w, w, mid - bar, mid + bar);
  }

  // ---------------------------------------------------------------- dressing
  /**
   * A brazier on a wall top, or a sconce on a wall face (`face` set). Pushes
   * the flame's world position onto `flames`; build-map decides which get a
   * real point light.
   */
  function torch(batch, flames, cx, cz, top, face, mounted) {
    if (mounted && face) {
      const [sx, sz] = SIDE[face];
      const y = Math.min(top - 0.25, 0.95);
      const fx = cx + sx * 0.5, fz = cz + sz * 0.5;
      beam(batch, 'darkMetal', [fx, y - 0.05, fz], [fx + sx * 0.2, y + 0.08, fz + sz * 0.2], 0.022);
      const cup = new THREE.CylinderGeometry(0.075, 0.045, 0.1, 6);
      batch.add('darkMetal', cup, trs(fx + sx * 0.22, y + 0.12, fz + sz * 0.22));
      cup.dispose();
      flames.push([fx + sx * 0.22, y + 0.3, fz + sz * 0.22]);
      return;
    }
    // Stand the brazier toward the board side of the wall top.
    const [sx, sz] = face ? SIDE[face] : [0, 0];
    const x = cx + sx * 0.18, z = cz + sz * 0.18;
    beam(batch, 'darkMetal', [x, top, z], [x, top + 0.42, z], 0.03);
    const bowl = new THREE.CylinderGeometry(0.12, 0.055, 0.12, 7);
    batch.add('metal', bowl, trs(x, top + 0.47, z));
    bowl.dispose();
    flames.push([x, top + 0.66, z]);
  }

  /** Banner cloth, merged into one mesh and waved in `update`. */
  class Cloth {
    constructor() { this.parts = []; }
    /** A pole on a wall top with a banner hanging parallel to the wall. */
    add(batch, cx, cz, top, face) {
      const along = face === 'e' || face === 'w' ? [0, 1] : [1, 0];
      const [sx, sz] = face ? SIDE[face] : [0, 1];
      const px = cx - sx * 0.2, pz = cz - sz * 0.2;
      const pole = 1.75;
      beam(batch, 'darkMetal', [px, top, pz], [px, top + pole, pz], 0.03);
      const knob = new THREE.SphereGeometry(0.06, 8, 6);
      batch.add('metal', knob, trs(px, top + pole + 0.04, pz));
      knob.dispose();
      beam(batch, 'metal', [px - along[0] * 0.05, top + pole - 0.14, pz - along[1] * 0.05],
        [px + along[0] * 0.66, top + pole - 0.14, pz + along[1] * 0.66], 0.016);
      this.parts.push({ x: px, y: top + pole - 0.16, z: pz, along, normal: [sx, sz] });
    }
    build(material) {
      if (!this.parts.length) return null;
      const W = 0.6, H = 1.0, SX = 6, SY = 9;
      const pos = [], uv = [], idx = [], rest = [];
      this.parts.forEach((p, pi) => {
        const base = pos.length / 3;
        for (let j = 0; j <= SY; j++) for (let i = 0; i <= SX; i++) {
          const a = (i / SX) * W + 0.03, down = (j / SY) * H;
          pos.push(p.x + p.along[0] * a, p.y - down, p.z + p.along[1] * a);
          uv.push(i / SX, 1 - j / SY);
          rest.push(p.x + p.along[0] * a, p.y - down, p.z + p.along[1] * a, p.normal[0], p.normal[1], down, a, pi);
        }
        for (let j = 0; j < SY; j++) for (let i = 0; i < SX; i++) {
          const k = base + j * (SX + 1) + i;
          idx.push(k, k + SX + 1, k + 1, k + 1, k + SX + 1, k + SX + 2);
        }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = true;
      mesh.name = 'board3d:banners';
      this.rest = rest;
      this.mesh = mesh;
      return mesh;
    }
    update(t) {
      if (!this.mesh) return;
      const pos = this.mesh.geometry.attributes.position;
      const r = this.rest;
      for (let i = 0; i < pos.count; i++) {
        const o = i * 8, down = r[o + 5], a = r[o + 6];
        const wave = Math.sin(down * 5 + a * 4 - t * 2 + r[o + 7]) * 0.075 * down;
        pos.setXYZ(i, r[o] + r[o + 3] * wave, r[o + 1], r[o + 2] + r[o + 4] * wave);
      }
      pos.needsUpdate = true;
      this.mesh.geometry.computeVertexNormals();
    }
  }

  // --------------------------------------------------------------- tokens
  /**
   * A sprite as an upright billboard: feet on the tile, turned to the camera
   * about Y only (`faceCamera`). Nearest filtering and an alpha cut-off keep
   * the pixel art crisp; a little emissive stops a sprite whose plane faces
   * away from the sun from going black. Returns { mesh, shadow }.
   */
  function billboard(texture, opts) {
    const footprint = opts.footprint || 1;
    const w = footprint, h = w * (opts.frameH / opts.frameW);
    texture.magFilter = texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.encoding = THREE.sRGBEncoding;
    const geo = new THREE.PlaneGeometry(w, h);
    geo.translate(0, h / 2, 0);
    const mat = new THREE.MeshLambertMaterial({
      map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: 0.42, alphaTest: 0.5, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.worldH = h;
    const sw = w * (footprint > 1 ? 0.85 : 0.95);
    const sgeo = new THREE.PlaneGeometry(sw, sw * 0.55);
    sgeo.rotateX(-Math.PI / 2);
    const shadow = new THREE.Mesh(sgeo, new THREE.MeshBasicMaterial({
      map: opts.shadowTexture || null, color: 0x08110d, transparent: true, depthWrite: false, opacity: 0.8,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
    return { mesh, shadow };
  }

  function faceCamera(mesh, camera) {
    mesh.rotation.y = Math.atan2(camera.position.x - mesh.position.x, camera.position.z - mesh.position.z);
  }

  NS.kit = {
    Batch, Instances, Cloth, SIDE,
    trs, box, beam, rockGeometry,
    boulder, rubble, tufts, overgrowth, tree, block, stairs,
    battlements, stringCourse, ruinTop, pillar, windowFace, torch,
    billboard, faceCamera,
  };
})();

;
// --- board3d/stage.js
/**
 * The stage a 3D board is drawn on: renderer, scene, sun and sky light, fog,
 * the day/dusk presets per theme, and the optional "finish" pass.
 *
 * Ported from the HD-2D study. ACES filmic tone mapping at a little under
 * unit exposure keeps the canvas-painted colours rich instead of blowing
 * them out to cream (the study's first complaint); the finish pass adds a
 * faint highlight bloom, a warm/cool grade and a vignette ('sharp'), or that
 * plus a depth-aware tilt-shift blur ('cinema'); 'raw' skips it.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});

  const NEAR = 0.1, FAR = 160;

  /**
   * Lighting per theme and mode. hemi = [sky, ground, intensity];
   * sun = [colour, intensity, direction]; bg doubles as fog colour.
   */
  const PRESETS = {
    fortress: {
      day: { hemi: [0xb6d0dc, 0x554734, 0.58], sun: [0xffe4b8, 1.12, [8, 10, 4]], bg: 0x334b50, exposure: 0.94, particles: 'dust' },
      dusk: { hemi: [0x829bc7, 0x493b48, 0.48], sun: [0xffb879, 0.82, [-9, 4.5, 6]], bg: 0x182637, exposure: 0.98, particles: 'fireflies' },
    },
    forest: {
      // A little brighter than the study's: under a canopy the ground ran
      // dark enough to lose a token (the lead's forest feedback).
      day: { hemi: [0xbad3c4, 0x4a4630, 0.66], sun: [0xffe7b8, 1.1, [7, 10, 5]], bg: 0x2e3b2f, exposure: 0.98, particles: 'dust' },
      dusk: { hemi: [0x8599bd, 0x463e48, 0.58], sun: [0xffa96b, 0.8, [-9, 4, 6]], bg: 0x141c26, exposure: 1.1, particles: 'fireflies' },
    },
    dungeon: {
      day: { hemi: [0x9aa6bb, 0x3a3029, 0.52], sun: [0xe0e6ff, 0.62, [5, 12, 3]], bg: 0x0b0d10, exposure: 1.02, particles: 'dust' },
      dusk: { hemi: [0x66739a, 0x2e2426, 0.46], sun: [0xa8b8e8, 0.34, [-6, 10, 4]], bg: 0x06070a, exposure: 1.1, particles: 'embers' },
    },
  };

  function createStage(canvas, options) {
    const opts = options || {};
    const mobile = !!opts.mobile;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Everything static: redraw the shadow map only when the scene changes.
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x334b50);
    scene.fog = new THREE.Fog(0x334b50, 40, 90);

    const hemi = new THREE.HemisphereLight(0xb6d0dc, 0x554734, 0.58);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe4b8, 1.12);
    sun.castShadow = true;
    const shadowSize = mobile ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.035;
    scene.add(sun); scene.add(sun.target);

    const state = { theme: 'fortress', mode: 'day', finish: 'sharp', radius: 12, preset: PRESETS.fortress.day };

    /** Fit the sun's shadow camera to a board of `w` x `h` tiles. */
    function setBounds(w, h) {
      state.radius = Math.hypot(w, h) / 2 + 2.5;
      aimSun();
    }
    function aimSun() {
      const d = state.preset.sun[2];
      const len = Math.hypot(d[0], d[1], d[2]);
      const R = state.radius;
      sun.position.set(d[0] / len * R * 1.6, d[1] / len * R * 1.6, d[2] / len * R * 1.6);
      sun.target.position.set(0, 0, 0);
      const cam = sun.shadow.camera;
      cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R;
      cam.near = 0.5; cam.far = R * 3.4;
      cam.updateProjectionMatrix();
      renderer.shadowMap.needsUpdate = true;
    }

    function setPreset(theme, mode) {
      state.theme = PRESETS[theme] ? theme : 'fortress';
      state.mode = mode === 'dusk' ? 'dusk' : 'day';
      const p = state.preset = PRESETS[state.theme][state.mode];
      hemi.color.setHex(p.hemi[0]); hemi.groundColor.setHex(p.hemi[1]); hemi.intensity = p.hemi[2];
      sun.color.setHex(p.sun[0]); sun.intensity = p.sun[1];
      scene.background.setHex(p.bg); scene.fog.color.setHex(p.bg);
      renderer.toneMappingExposure = p.exposure;
      postMaterial.uniforms.daylight.value = state.mode === 'day' ? 1 : 0;
      aimSun();
      return p;
    }

    // ------------------------------------------------------ the finish pass
    // One full-screen pass: bloom on highlights, a warm/cool grade and a
    // vignette; the depth-aware blur is opt-in. 'sharp' never blurs the board.
    const hasDepth = renderer.capabilities.isWebGL2 || !!renderer.extensions.get('WEBGL_depth_texture');
    const postTarget = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    postTarget.texture.encoding = THREE.sRGBEncoding;
    if (hasDepth) {
      postTarget.depthTexture = new THREE.DepthTexture(1, 1);
      postTarget.depthTexture.type = THREE.UnsignedIntType;
    }
    // The canvas's own edge smoothing does not reach a render target, and
    // without it a 3D figure's fine lines break up into dark specks. So the
    // scene is drawn into a smoothed (4x) target where the GPU has one. That
    // kind cannot hand its depth on, so the blur ('cinema') keeps the plain one.
    const smoothTarget = renderer.capabilities.isWebGL2 && THREE.WebGLMultisampleRenderTarget
      ? new THREE.WebGLMultisampleRenderTarget(1, 1, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, stencilBuffer: true })
      : null;
    if (smoothTarget) { smoothTarget.texture.encoding = THREE.sRGBEncoding; smoothTarget.samples = Math.min(4, renderer.capabilities.maxSamples || 4); }
    const postMaterial = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        colorMap: { value: postTarget.texture }, depthMap: { value: postTarget.depthTexture || postTarget.texture },
        pixel: { value: new THREE.Vector2(1, 1) }, focus: { value: 18 }, cinema: { value: 0 },
        perspective: { value: 0 }, daylight: { value: 1 }, cameraNear: { value: NEAR }, cameraFar: { value: FAR },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: [
        'uniform sampler2D colorMap; uniform sampler2D depthMap; uniform vec2 pixel;',
        'uniform float focus, cinema, perspective, daylight, cameraNear, cameraFar; varying vec2 vUv;',
        'float eyeDepth(vec2 uv){ float d = texture2D(depthMap, uv).r;',
        '  return mix(mix(cameraNear, cameraFar, d), cameraNear * cameraFar / (cameraFar - d * (cameraFar - cameraNear)), perspective); }',
        'void main(){',
        '  vec3 original = texture2D(colorMap, vUv).rgb;',
        '  vec3 focused = original; vec3 bloom = vec3(0.);',
        '  if (cinema > .5) {',
        '    float depth = eyeDepth(vUv);',
        '    float coc = smoothstep(2., 9., abs(depth - focus));',
        '    vec3 sum = original; float weight = 1.;',
        '    for (int i = 0; i < 8; i++) {',
        '      float a = float(i) * 2.399963; vec2 dir = vec2(cos(a), sin(a));',
        '      vec2 uv = vUv + dir * pixel * (2. + float(i) * .58) * coc;',
        '      float keep = 1. - smoothstep(1., 4., abs(eyeDepth(uv) - depth));',
        '      sum += texture2D(colorMap, uv).rgb * keep; weight += keep;',
        '    }',
        '    focused = mix(original, sum / weight, coc);',
        '  }',
        '  for (int i = 0; i < 12; i++) {',
        '    float a = float(i) * 2.399963; vec2 dir = vec2(cos(a), sin(a));',
        '    vec3 glow = texture2D(colorMap, vUv + dir * pixel * (3. + float(i) * 1.6)).rgb;',
        '    bloom += max(glow - .77, 0.) / 12.;',
        '  }',
        '  vec3 col = focused + bloom * mix(.34, .24, daylight);',
        '  float lum = dot(col, vec3(.2126, .7152, .0722));',
        '  col = mix(vec3(lum), col, 1.06);',
        '  col *= mix(vec3(.95, 1.0, 1.05), vec3(1.035, 1.01, .96), smoothstep(.12, .8, lum));',
        '  col *= 1. - .13 * smoothstep(.25, .8, length((vUv - .5) * vec2(1., .85)));',
        '  gl_FragColor = vec4(col, 1.);',
        '}',
      ].join('\n'),
    });
    const postScene = new THREE.Scene();
    const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMaterial);
    postQuad.frustumCulled = false;
    postScene.add(postQuad);
    const postCamera = new THREE.Camera();

    function setFinish(mode) {
      state.finish = ['sharp', 'cinema', 'raw'].includes(mode) ? mode : 'sharp';
    }

    /**
     * The quality tier's share (`Board3D.quality.settingsFor`): pixel ratio,
     * finish pass, and soft or hard-edged shadows. A new shadow type changes
     * every lit material's shader, so those are flagged for a recompile, and
     * the shadow map is redrawn once.
     */
    let size = { w: 0, h: 0 };
    function setQuality(q) {
      if (q.finish) setFinish(q.finish);
      if (q.pixelRatio && Math.abs(renderer.getPixelRatio() - q.pixelRatio) > 1e-3) {
        renderer.setPixelRatio(q.pixelRatio);
        if (size.w && size.h) resize(size.w, size.h);
      }
      const type = q.softShadows === false ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
      if (renderer.shadowMap.type !== type) {
        renderer.shadowMap.type = type;
        scene.traverse(o => {
          const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
          for (const m of ms) m.needsUpdate = true;
        });
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
        renderer.shadowMap.needsUpdate = true;
      }
    }

    function resize(w, h) {
      size = { w, h };
      renderer.setSize(w, h, false);
      const px = renderer.getDrawingBufferSize(new THREE.Vector2());
      postTarget.setSize(px.x, px.y);
      if (smoothTarget) smoothTarget.setSize(px.x, px.y);
      postMaterial.uniforms.pixel.value.set(1 / px.x, 1 / px.y);
    }

    /**
     * Draw one frame. `rig` supplies the fog distances and focus (its camera
     * distance); `info` afterwards holds this frame's draw calls.
     */
    function render(camera, rig) {
      // Fog and focus key off the camera's distance to what it looks at.
      const dist = rig ? camera.position.distanceTo(rig.target) : 22;
      scene.fog.near = dist + 14; scene.fog.far = dist + 60;
      renderer.info.autoReset = false;
      renderer.info.reset();
      if (state.finish === 'raw') {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }
      postMaterial.uniforms.focus.value = dist;
      postMaterial.uniforms.cinema.value = state.finish === 'cinema' && hasDepth ? 1 : 0;
      postMaterial.uniforms.perspective.value = camera.isPerspectiveCamera ? 1 : 0;
      // The perspective camera's planes follow its dolly (camera.js), so the
      // depth blur linearises with this frame's, not the defaults.
      postMaterial.uniforms.cameraNear.value = camera.near;
      postMaterial.uniforms.cameraFar.value = camera.far;
      const into = smoothTarget && state.finish !== 'cinema' ? smoothTarget : postTarget;
      postMaterial.uniforms.colorMap.value = into.texture;
      renderer.setRenderTarget(into);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(postScene, postCamera);
    }

    function dispose() {
      postTarget.dispose();
      if (smoothTarget) smoothTarget.dispose();
      postMaterial.dispose();
      postQuad.geometry.dispose();
      renderer.dispose();
    }

    setPreset('fortress', 'day');
    return {
      renderer, scene, hemi, sun, state, NEAR, FAR,
      setBounds, setPreset, setFinish, setQuality, resize, render, dispose,
      maxAnisotropy: renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1,
    };
  }

  NS.PRESETS = PRESETS;
  NS.createStage = createStage;
})();

;
// --- board3d/camera-math.js
/**
 * The 3D camera's pure half: the lens and the tilt limits, how a drag or two
 * fingers turn, tilt and zoom the view, where the camera stands to frame a
 * board, which way the keys pan, and which board a viewer gets by default.
 * No three.js and no DOM, so `sim/test/board3d-camera.test.ts` loads it
 * against a stub `window`.
 *
 * World axes as build-map.js has them: x runs along a map row, z down the
 * rows (grid y), y up. The camera sits at azimuth `az` from the target, so
 * the ground direction toward the viewer is (sin az, cos az) in x/z, and
 * looks down at `pitch` (0 is level with the floor, 90 degrees straight down).
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});

  /** Pan keys, by `KeyboardEvent.key` (letters lower-cased), to a screen direction. */
  const PAN_KEYS = {
    w: 'up', arrowup: 'up',
    s: 'down', arrowdown: 'down',
    a: 'left', arrowleft: 'left',
    d: 'right', arrowright: 'right',
  };

  /** The direction a key pans, or null when it is not a pan key. */
  function panKeyFor(key) {
    return PAN_KEYS[String(key || '').toLowerCase()] || null;
  }

  /**
   * The screen direction the held keys ask for, as a unit vector (x right,
   * y up the screen), or null when they cancel or nothing is held. Opposite
   * keys cancel; a diagonal is as fast as a straight pan.
   */
  function panVector(held) {
    let x = 0, y = 0;
    for (const k of held || []) {
      const dir = panKeyFor(k);
      if (dir === 'up') y += 1; else if (dir === 'down') y -= 1;
      else if (dir === 'left') x -= 1; else if (dir === 'right') x += 1;
    }
    x = Math.sign(x); y = Math.sign(y);
    const len = Math.hypot(x, y);
    return len ? { x: x / len, y: y / len } : null;
  }

  /**
   * A screen-space pan (`v` from `panVector`) as a move of the camera's
   * target on the ground, for a camera at azimuth `az` and pitch `pitch`
   * (radians). `worldPerSecond` is how far the screen's own width-wise
   * distance runs in a second at the target; "up the screen" is away from the
   * viewer, and a ground step that way shows foreshortened by sin(pitch), so
   * it is lengthened to match -- the view slides at one speed in every direction.
   */
  function groundPan(v, az, pitch, worldPerSecond, dt) {
    if (!v) return { x: 0, z: 0 };
    const k = worldPerSecond * dt;
    const along = k * v.y / Math.max(0.2, Math.sin(pitch));
    const across = k * v.x;
    // Screen right is (cos az, -sin az); away from the viewer is (-sin az, -cos az).
    return {
      x: across * Math.cos(az) - along * Math.sin(az),
      z: -across * Math.sin(az) - along * Math.cos(az),
    };
  }

  /**
   * The perspective camera's distance to its target at which an upright
   * figure one tile tall, standing on the target, is `px` screen pixels tall:
   * the figure's top is sin(pitch) nearer the camera than its feet and
   * cos(pitch) of it faces the screen, so px = f cos(pitch) / (d - sin(pitch))
   * with f = heightPx / (2 tan(fov / 2)). The inverse is `figurePxAt`.
   */
  function perspDistanceFor(px, o) {
    const f = o.heightPx / (2 * Math.tan((o.fovDeg * Math.PI) / 360));
    return (f * Math.cos(o.pitch)) / Math.max(1e-6, px) + Math.sin(o.pitch);
  }
  function figurePxAt(distance, o) {
    const f = o.heightPx / (2 * Math.tan((o.fovDeg * Math.PI) / 360));
    return (f * Math.cos(o.pitch)) / Math.max(1e-6, distance - Math.sin(o.pitch));
  }

  // ------------------------------------------------- the lens and the tilt
  /** The lens: the vertical field of view, in degrees (D94's free-camera addendum). */
  const LENS = 30;
  /**
   * The tilt, in degrees below level. Monsters are flat upright pictures:
   * above `max` they are seen edge-on and squash into their own feet; below
   * `min` the board closes up into a strip and whoever stands in front hides
   * the rest. A view opens at `opens`, low, where the painted figures look their
   * best (D114).
   */
  const TILT = { min: 24, max: 66, opens: 28 };
  const rad = d => (d * Math.PI) / 180;
  const clampTilt = pitch => Math.max(rad(TILT.min), Math.min(rad(TILT.max), pitch));

  /**
   * The nearest the camera may come to its target: `NEAREST` tiles, or
   * farther back if its eye would drop to the wall tops. What still stands
   * between the eye and the scene (a pillar, a canopy) is faded out rather
   * than kept clear of (see-through.js), so the eye may go among the trees.
   */
  const NEAREST = 4.5;
  function minPerspDistance(yMax, pitch, clearance) {
    return Math.max(NEAREST, ((yMax || 0) + (clearance == null ? 0.6 : clearance)) / Math.max(0.2, Math.sin(pitch)));
  }

  /**
   * A one-pointer turning drag of (dx, dy) pixels, as changes to the azimuth
   * and the tilt. The board follows the hand: dragging right carries its near
   * side to the right, dragging down tips it toward the viewer (more from above).
   */
  const TURN_PER_PX = 0.006, TILT_PER_PX = 0.0045;
  const turnDrag = (dx, dy) => ({ azimuth: -dx * TURN_PER_PX, pitch: dy * TILT_PER_PX });

  /** The equivalent of angle `to` nearest `from`, so an eased turn takes the short way. */
  function nearestTurn(from, to) {
    const full = Math.PI * 2;
    return to + Math.round((from - to) / full) * full;
  }

  // ------------------------------------------------------------ two fingers
  /*
   * Two fingers do one of two things, decided by how they set off:
   *
   *   'tilt'  both slide up or down together: the view tips, nothing else;
   *   'free'  anything else: they pinch to zoom, twist to turn and carry the
   *           ground along, all at once, as if they held the board.
   *
   * Without the split a tilt would always zoom and turn a little too, since no
   * two fingers move quite alike. The browser reports one finger at a time,
   * so the choice waits until both have been heard from (or one has clearly
   * moved alone, the other being the pivot). In 'free' the twist has a dead
   * zone, so a plain pinch does not sway the board; a tilt that turns into a
   * real pinch or twist becomes 'free' without lifting a finger.
   */
  const FINGERS = { start: 6, alone: 24, twist: rad(7), leaveScale: 0.3, leaveTwist: rad(25) };
  const gap = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const heading = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
  const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  function wrapAngle(d) {
    const full = Math.PI * 2;
    return d - Math.round(d / full) * full;
  }

  function twoFingerStart(a, b) {
    const at = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
    return { mode: null, from: at, last: at, reports: 0, twisted: 0, scaled: 0, turning: false };
  }

  /**
   * The fingers are now at `a` and `b` (screen pixels): what to do since the
   * last call. `scale` multiplies the zoom, `twist` (radians, clockwise on
   * the screen) adds to the azimuth, `tilt` is pixels slid down together, and
   * the ground under `before` belongs under `now`. Updates `g` in place.
   */
  function twoFingerMove(g, a, b) {
    const now = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
    const still = { mode: g.mode, scale: 1, twist: 0, tilt: 0, before: middle(g.last.a, g.last.b), now: middle(now.a, now.b) };
    if (!g.mode) {
      const da = { x: now.a.x - g.from.a.x, y: now.a.y - g.from.a.y }, db = { x: now.b.x - g.from.b.x, y: now.b.y - g.from.b.y };
      const la = Math.hypot(da.x, da.y), lb = Math.hypot(db.x, db.y);
      const most = Math.max(la, lb), least = Math.min(la, lb);
      g.reports++;
      // A quick slide's first report can be a long one, before the other finger's has come in.
      const alone = most >= FINGERS.alone && g.reports >= 4;
      if (most < FINGERS.start || (least < FINGERS.start / 2 && !alone)) return { ...still, before: still.now };
      const upright = d => Math.abs(d.y) > Math.abs(d.x) * 1.2;
      g.mode = upright(da) && upright(db) && da.y * db.y > 0 && least > most * 0.35 ? 'tilt' : 'free';
      // From here on: what was moved to decide is not made up for in a jump.
      g.last = now;
      return { ...still, mode: g.mode, before: still.now };
    }
    const was = g.last;
    g.last = now;
    const d0 = Math.max(1, gap(was.a, was.b)), d1 = Math.max(1, gap(now.a, now.b));
    let twist = wrapAngle(heading(now.a, now.b) - heading(was.a, was.b));
    g.twisted += twist;
    g.scaled += Math.log(d1 / d0);
    if (g.mode === 'tilt') {
      if (Math.abs(g.scaled) > FINGERS.leaveScale || Math.abs(g.twisted) > FINGERS.leaveTwist) {
        Object.assign(g, { mode: 'free', twisted: 0, scaled: 0, turning: false });
        return { ...still, mode: 'free', before: still.now };
      }
      return { ...still, tilt: still.now.y - still.before.y };
    }
    if (!g.turning) {
      if (Math.abs(g.twisted) > FINGERS.twist) g.turning = true;
      twist = 0;
    }
    return { ...still, scale: d1 / d0, twist };
  }

  // ---------------------------------------------------------------- framing
  /**
   * Where the camera stands to have every one of `points` ({x, y, z}) in
   * view: the nearest distance that does, with the picture centred. Exact, no
   * search: in the camera's own axes each point bounds how far forward the
   * eye may be, separately across and up the screen.
   *
   * `o`: `azimuth`, `pitch`, `fovDeg`, `aspect`, `margin` (1.05 leaves 5%
   * round the edge), `inset` (the share of the height along the bottom to
   * keep clear), `fillWidth` (fit the width alone; a long board runs off the
   * top and bottom), `atLeast` (stand no nearer than this: the points stay
   * centred with room to spare). Returns the target on the ground and the
   * distance to it.
   */
  function fitView(points, o) {
    const m = o.margin || 1;
    const sp = Math.sin(o.pitch), cp = Math.cos(o.pitch), sa = Math.sin(o.azimuth), ca = Math.cos(o.azimuth);
    const right = [ca, 0, -sa], up = [-sp * sa, cp, -sp * ca], ahead = [-cp * sa, -sp, -cp * ca];
    const dot = (v, p) => v[0] * p.x + v[1] * p.y + v[2] * p.z;
    const half = Math.tan(rad(o.fovDeg) / 2);
    const lo = -1 + 2 * (o.inset || 0), mid = (lo + 1) / 2, reach = (1 - lo) / 2 / m;
    const tx = half * o.aspect / m, y0 = (mid - reach) * half, y1 = (mid + reach) * half;
    // Across: |x - ex| <= tx (z - ez). Up: y0 (z - ez) <= y - ey <= y1 (z - ez).
    let xa = -Infinity, xb = Infinity, ya = -Infinity, yb = Infinity;
    for (const p of points) {
      const x = dot(right, p), y = dot(up, p), z = dot(ahead, p);
      xa = Math.max(xa, x - tx * z); xb = Math.min(xb, x + tx * z);
      ya = Math.max(ya, y - y1 * z); yb = Math.min(yb, y - y0 * z);
    }
    const byWidth = (xb - xa) / (2 * tx), byHeight = (yb - ya) / (y1 - y0);
    let ez = o.fillWidth ? byWidth : Math.min(byWidth, byHeight);
    const ex = (xa + xb) / 2, eyAt = z => ((ya + y1 * z) + (yb + y0 * z)) / 2;
    const farOff = z => (cp * eyAt(z) - sp * z) / sp;     // the eye's height, along the line of sight
    if (o.atLeast > farOff(ez)) ez -= (o.atLeast - farOff(ez)) / (1 - (cp * mid * half) / sp);
    const ey = eyAt(ez);
    const eye = [0, 1, 2].map(i => right[i] * ex + up[i] * ey + ahead[i] * ez);
    const distance = eye[1] / sp;
    return { x: eye[0] + ahead[0] * distance, z: eye[2] + ahead[2] * distance, distance };
  }

  /**
   * How far from the target, along the ground toward the viewer, the point
   * drawn at height `ndcY` on the screen's centre line is (-1 the bottom edge,
   * 0 the target itself, 1 the top): negative beyond the target.
   */
  function groundAlong(distance, pitch, fovDeg, ndcY) {
    const angle = pitch - Math.atan(ndcY * Math.tan(rad(fovDeg) / 2));
    return distance * (Math.cos(pitch) - Math.sin(pitch) / Math.tan(Math.max(0.02, angle)));
  }

  /**
   * Which of several turns to open on: `turns` is `{ azimuth, distance }`
   * (how far back the camera stands to frame the board from there). Of those
   * that show the board about as large as the best does, the one with the
   * party nearest the viewer and the enemy beyond them. `lead` is the ground
   * vector from the enemy's middle to the party's, or null.
   */
  function openingTurn(turns, lead) {
    const least = Math.min(...turns.map(t => t.distance));
    let best = null;
    for (const t of turns) {
      if (t.distance > least * 1.15) continue;
      const near = lead ? lead.x * Math.sin(t.azimuth) + lead.z * Math.cos(t.azimuth) : 0;
      if (!best || near > best.near + 0.5) best = { azimuth: t.azimuth, near };
    }
    return best.azimuth;
  }

  /**
   * The framing for an action (D52): `path` is a list of figures, each a list
   * of points, from where it starts to where it lands. All of it, if the
   * camera need stand no farther off than `most`; otherwise the landing, with
   * as much of the way there as fits, so a shot is seen coming in.
   */
  function followView(path, most, o) {
    const whole = fitView(path.flat(), o);
    if (whole.distance <= most) return whole;
    const first = path[0], last = path[path.length - 1];
    const mix = k => last.map((p, i) => ({ x: p.x + (first[i].x - p.x) * k, y: p.y, z: p.z + (first[i].z - p.z) * k }));
    let lo = 0, hi = 1;
    for (let i = 0; i < 12; i++) {
      const k = (lo + hi) / 2;
      if (fitView([...last, ...mix(k)], o).distance <= most) lo = k; else hi = k;
    }
    return fitView([...last, ...mix(lo)], { ...o, atLeast: most });
  }

  /**
   * The view `at` (`fitView`'s) with the eye raised square to its own line of sight until the
   * first of `points` comes to `low` of the way up the free part of the picture: whoever acts
   * stands low in it, and the rest of it shows where they are going. From a low view a centred
   * party spends half the picture on the ground behind them. Everybody slides straight down
   * the screen at the size they were. Left alone if they are that low already, and never
   * aimed off the far side of `board` ({ w, h }).
   */
  function lookPast(at, points, o, board, low = 0.14) {
    const sp = Math.sin(o.pitch), cp = Math.cos(o.pitch), sa = Math.sin(o.azimuth), ca = Math.cos(o.azimuth);
    const half = Math.tan(rad(o.fovDeg) / 2), lo = -1 + 2 * (o.inset || 0), floor = (lo + (1 - lo) * low) * half;
    const room = (c, half, step) => (Math.abs(step) < 1e-9 ? Infinity : (half - c * Math.sign(step)) / Math.abs(step));
    const raise = Math.min(room(at.x, board.w / 2, -sa / sp), room(at.z, board.h / 2, -ca / sp), ...points.map(p => {
      const toward = (p.x - at.x) * sa + (p.z - at.z) * ca;
      return cp * p.y - sp * toward - floor * (at.distance - cp * toward - sp * p.y);
    }));
    if (!(raise > 0)) return at;
    // The eye goes up by cp and forward by sp of it, and looks at the ground that much farther on.
    return { x: at.x - sa * raise / sp, z: at.z - ca * raise / sp, distance: at.distance + raise * cp / sp };
  }

  /**
   * An opening view that would spend much of itself on what lies past the
   * board's edge slides inward, but never so far that a creature it is about
   * leaves the picture. `c` is the ground point it would look at; `view` how
   * far the picture reaches from there: `side`, `near` (toward the viewer),
   * `far`, and `narrow`, the share of its width it loses per tile nearer the eye.
   * Against each edge of the board, `share` of the reach has to lie inside
   * it (or both sides alike, where the board is too small for that); toward
   * the viewer `shareNear`, since that side shows only the back of a wall.
   * `hold` are the ground points to keep in: within `across` of the reach
   * to the sides, `down` toward the viewer, `up` away.
   */
  function keepOnBoard(c, view, board, azimuth, o) {
    const opt = Object.assign({ share: 0.7, shareNear: 0.95, across: 0.75, down: 0.8, up: 0.6, hold: [c] }, o);
    const s = Math.sin(azimuth), k = Math.cos(azimuth);
    const narrow = view.narrow || 0;
    // How far the picture reaches along a world direction (nx, nz).
    const reach = (nx, nz) => {
      const across = Math.abs(nx * k - nz * s), toward = nx * s + nz * k;
      return opt.share * view.side * across + (toward > 0 ? opt.shareNear * view.near * toward : -opt.share * view.far * toward);
    };
    const inside = (at, half, back, fore) => {
      const lo = -half + back, hi = half - fore;
      return lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, at));
    };
    const dx = inside(c.x, board.w / 2, reach(-1, 0), reach(1, 0)) - c.x;
    const dz = inside(c.z, board.h / 2, reach(0, -1), reach(0, 1)) - c.z;
    const held = opt.hold.map(p => ({ across: (p.x - c.x) * k - (p.z - c.z) * s, toward: (p.x - c.x) * s + (p.z - c.z) * k }));
    // The slide each way that keeps every one of them in; none at all is always allowed.
    const slide = (v, spans) => Math.max(Math.min(0, Math.max(...spans.map(q => q[0]))), Math.min(Math.max(0, Math.min(...spans.map(q => q[1]))), v));
    const toward = slide(dx * s + dz * k, held.map(h => [h.toward - view.near * opt.down, h.toward + view.far * opt.up]));
    const across = slide(dx * k - dz * s, held.map(h => {
      const room = view.side * opt.across * Math.max(0.2, 1 - (h.toward - toward) * narrow);
      return [h.across - room, h.across + room];
    }));
    return { x: c.x + across * k + toward * s, z: c.z - across * s + toward * k };
  }

  /**
   * The board a viewer gets: whatever they chose (`sim-board`, written only
   * by the ☰ menu's toggle, never on its own -- so a stored '2d' is always a
   * real choice), and otherwise 3D wherever WebGL exists. The toggle is still
   * there, and a WebGL start that fails later falls back to 2D anyway.
   */
  function boardModeFor(stored, webgl) {
    if (stored === '2d') return '2d';
    if (stored === '3d') return webgl === false ? '2d' : '3d';
    return webgl === false ? '2d' : '3d';
  }

  NS.cameraMath = {
    PAN_KEYS, panKeyFor, panVector, groundPan,
    LENS, TILT, NEAREST, clampTilt, turnDrag, nearestTurn, FINGERS, twoFingerStart, twoFingerMove,
    fitView, followView, groundAlong, openingTurn, lookPast, keepOnBoard,
    perspDistanceFor, figurePxAt, minPerspDistance, boardModeFor,
  };
})();

;
// --- board3d/camera.js
/**
 * The free camera: it turns, tilts, pans and zooms by hand, and stays exactly
 * where the hand left it (D94's free-camera addendum). One perspective lens
 * (`cameraMath.LENS`); the tilt stops short of level and of overhead
 * (`cameraMath.TILT`). Nothing here knows about a battle, so whatever else
 * needs a camera -- one that follows a walking character, say -- can move
 * `rig.target` and keep the rest.
 *
 * Input, all pointer events with capture, every pointer tracked in a Map so
 * a pinch release never leaves a stray drag:
 *
 *   touch   one finger pans; two pinch to zoom and twist to turn, holding the
 *           ground between them, or slide up and down together to tilt
 *           (`cameraMath.twoFingerMove`);
 *   mouse   the wheel zooms, a right-drag turns and tilts, and -- with
 *           `leftDrag: 'pan'`, D37's VTT convention -- a left or middle drag
 *           pans. Without it a left-drag turns and a right-drag pans.
 *
 * A press that never travelled past `tapSlop: { mouse, touch }` calls
 * `options.onTap(clientX, clientY, event)`. `zoomToCursor` keeps the square
 * under the pointer where it was as the wheel turns.
 *
 * `rig.zoom` is the scale relative to the whole-board fit (1 = fitted): the
 * camera stands `fitDistance / zoom` from its target, so a figure at the
 * middle of the view grows exactly in proportion. A fitted view nobody has
 * panned (`rig.panned` false) stays fitted as it turns and tilts.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const CM = NS.cameraMath;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // The farthest a view pulls back: two and a half times the fit, so the
  // whole board is always still in view with room around it.
  const MIN_ZOOM = 0.4;
  /** One press of a turn button: an eighth of a circle from wherever the view is. */
  const STEP = Math.PI / 4;

  function createCameraRig(canvas, options) {
    const opts = options || {};
    const camera = new THREE.PerspectiveCamera(opts.fov || CM.LENS, 1, opts.near || 0.1, opts.far || 160);
    const azimuth0 = THREE.MathUtils.degToRad(opts.azimuth == null ? -35 : opts.azimuth);
    const pitch0 = CM.clampTilt(THREE.MathUtils.degToRad(opts.pitch || CM.TILT.opens));

    const rig = {
      target: new THREE.Vector3(0, 0, 0),
      azimuth: azimuth0,
      azimuthTarget: azimuth0,
      pitch: pitch0,
      pitchTarget: pitch0,
      /** The good default view: where `goHome` turns and tilts back to. */
      home: { azimuth: azimuth0, pitch: pitch0 },
      zoom: 1,
      fitDistance: 24,
      distance: 24,        // fitDistance / zoom, but never nearer than minDistance()
      bounds: { w: 16, h: 12, yMin: 0, yMax: 1.2 },
      aspect: 1,
      height: 0,           // the canvas's, in CSS px, kept by resize()
      panned: false,
    };
    let framing = null;    // fit()'s options, to keep a fitted view fitted as it turns

    const viewPx = () => Math.max(1, rig.height || canvas.clientHeight);
    const halfTan = () => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const minDistance = () => CM.minPerspDistance(rig.bounds.yMax, rig.pitch);
    const maxZoom = () => Math.max(1, rig.fitDistance / minDistance());
    const clampZoom = z => clamp(z, MIN_ZOOM, maxZoom());

    /** World units per CSS pixel at the target, at zoom `z` (default: as it stands). */
    function worldPerPixel(z) {
      const d = z ? rig.fitDistance / z : rig.distance;
      return (2 * d * halfTan()) / viewPx();
    }
    /** How much world the view spans top to bottom at the target, for a pan speed that follows the zoom. */
    const viewHeight = () => worldPerPixel() * viewPx();

    /** A hand never takes the target more than two squares off the board. */
    function clampTarget() {
      const b = rig.bounds;
      rig.target.x = clamp(rig.target.x, -b.w / 2 - 2, b.w / 2 + 2);
      rig.target.z = clamp(rig.target.z, -b.h / 2 - 2, b.h / 2 + 2);
    }

    function apply() {
      // Tilting down lowers the eye: the camera backs off rather than sink
      // into the walls, and comes in again as the tilt goes back up.
      rig.distance = Math.max(minDistance(), rig.fitDistance / rig.zoom);
      // Near and far follow the dolly, so the depth buffer's precision is
      // spent on the board: the near plane at 3% of the distance, the far one
      // past the scenery that a low tilt looks out over (the fog ends sooner).
      const near = clamp(rig.distance * 0.03, 0.1, 2);
      const far = rig.distance + Math.max(70, Math.hypot(rig.bounds.w, rig.bounds.h) + 20);
      if (Math.abs(camera.near - near) > 1e-4 || Math.abs(camera.far - far) > 1e-3) {
        camera.near = near; camera.far = far;
        camera.updateProjectionMatrix();
      }
      const flat = rig.distance * Math.cos(rig.pitch);
      camera.position.set(
        rig.target.x + flat * Math.sin(rig.azimuth),
        rig.target.y + rig.distance * Math.sin(rig.pitch),
        rig.target.z + flat * Math.cos(rig.azimuth));
      camera.lookAt(rig.target);
      camera.updateMatrixWorld();
    }

    // ---------------------------------------------------------- the whole board
    function corners() {
      const b = rig.bounds, out = [];
      for (const x of [-b.w / 2, b.w / 2]) for (const z of [-b.h / 2, b.h / 2]) for (const y of [b.yMin, b.yMax]) out.push({ x, y, z });
      return out;
    }
    const solve = az => CM.fitView(corners(), {
      azimuth: az, pitch: rig.pitch, fovDeg: camera.fov, aspect: rig.aspect,
      margin: framing.margin, fillWidth: framing.fillWidth,
      inset: framing.insetBottom && viewPx() > framing.insetBottom * 3 ? framing.insetBottom / viewPx() : 0,
    });
    function frame() {
      const f = solve(rig.azimuth);
      rig.target.set(f.x, 0, f.z);
      rig.fitDistance = f.distance;
      rig.zoom = 1;
      apply();
    }

    /**
     * Frame the whole board at the angle the view has now, and keep it framed
     * while it turns, until a pan or a zoom about a point. `autoOrient` first
     * picks whichever quarter turn from here fills the screen best -- on a portrait
     * phone that runs a long map up the screen instead of across it -- and
     * has `lead` pointing at the viewer (`cameraMath.openingTurn`).
     * `fillWidth` frames the width alone and lets a tall board run off the
     * top and bottom, to be panned -- the portrait phone's fit.
     * `insetBottom` (CSS px) frames the board in the part of the canvas
     * above a band of floating buttons, so they never sit on it.
     */
    function fit(margin, fitOpts) {
      framing = Object.assign({ margin: margin || 1.08, fillWidth: false, insetBottom: 0 }, fitOpts);
      if (framing.autoOrient) {
        const base = rig.azimuthTarget;
        const turns = [0, 1, 3, 2].map(q => base + q * Math.PI / 2).map(azimuth => ({ azimuth, distance: solve(azimuth).distance }));
        rig.azimuth = rig.azimuthTarget = CM.openingTurn(turns, framing.lead);
      }
      rig.panned = false;
      frame();
    }
    /** After a turn or a tilt: a fitted view is framed afresh, any other orbits its target. */
    const turned = () => { if (!rig.panned && framing && Math.abs(rig.zoom - 1) < 1e-6) frame(); else apply(); };

    function setBounds(w, h, yMin, yMax) {
      rig.bounds = { w, h, yMin: yMin == null ? 0 : yMin, yMax: yMax == null ? 1.2 : yMax };
    }

    function resize(w, h) {
      rig.aspect = w / Math.max(1, h);
      rig.height = h;
      camera.aspect = rig.aspect;
      camera.updateProjectionMatrix();
      apply();
    }

    // --------------------------------------------------------- turn and tilt
    /** Turn and tilt at once, by hand: no easing, and no snapping afterwards. */
    function turnBy(azimuth, pitch) {
      rig.azimuth += azimuth;
      rig.pitch = CM.clampTilt(rig.pitch + pitch);
      rig.azimuthTarget = rig.azimuth;
      rig.pitchTarget = rig.pitch;
      turned();
    }
    /** One eased step (the buttons, [ and ]) from wherever the view is heading. */
    function rotateStep(dir) { rig.azimuthTarget += dir * STEP; }
    /** Ease back to the default angle, the short way round. */
    function goHome() {
      rig.azimuthTarget = CM.nearestTurn(rig.azimuth, rig.home.azimuth);
      rig.pitchTarget = rig.home.pitch;
    }
    /** Make the angle the view has (or is easing to) the one `goHome` returns to. */
    function setHome(azimuth, pitch) {
      rig.home = { azimuth: azimuth == null ? rig.azimuthTarget : azimuth, pitch: pitch == null ? rig.pitchTarget : pitch };
    }

    /** Ease a pending turn or tilt. Returns true while the view is moving. */
    function update(dt) {
      if (dragMode === 'rotate') return true;
      const da = rig.azimuthTarget - rig.azimuth, dp = rig.pitchTarget - rig.pitch;
      const moving = Math.abs(da) > 0.0008 || Math.abs(dp) > 0.0008;
      if (!moving && !da && !dp) return false;
      const k = moving ? Math.min(1, dt * 9) : 1;
      rig.azimuth += da * k;
      rig.pitch += dp * k;
      if (!moving) { rig.azimuth = rig.azimuthTarget; rig.pitch = rig.pitchTarget; }
      turned();
      return moving;
    }

    // ----------------------------------------------------------- zoom and pan
    /** `factor` > 1 pulls back, < 1 moves in (a wheel's exp(deltaY)). */
    function zoomBy(factor) {
      rig.zoom = clampZoom(rig.fitDistance / rig.distance / factor);
      apply();
    }
    /** Set the zoom outright, within the limits. */
    function setZoom(z) {
      rig.zoom = clampZoom(z);
      apply();
    }

    /**
     * Slide the target across the ground by world (dx, dz) -- the keyboard's
     * pan (`cameraMath.groundPan` decides the step). Kept near the board.
     */
    function panGround(dx, dz) {
      rig.target.x += dx;
      rig.target.z += dz;
      clampTarget();
      rig.panned = true;
      apply();
    }

    /** The ground (y = 0) point under a screen point, or null above the horizon. */
    const _ray = new THREE.Raycaster();
    const _ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    function groundAt(clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      _ray.setFromCamera({ x: ((clientX - r.left) / r.width) * 2 - 1, y: -((clientY - r.top) / r.height) * 2 + 1 }, camera);
      const hit = new THREE.Vector3();
      return _ray.ray.intersectPlane(_ground, hit) ? hit : null;
    }

    /**
     * Slide the view so the ground point `before` sits under a screen point.
     * `most` caps the slide, in tiles: near the top of a low view a pixel
     * covers many squares, and holding on exactly would fling the board.
     */
    function keepUnder(before, clientX, clientY, most) {
      const after = before && groundAt(clientX, clientY);
      if (!after) return;
      const dx = before.x - after.x, dz = before.z - after.z;
      const len = Math.hypot(dx, dz), k = most != null && len > most ? most / len : 1;
      panGround(dx * k, dz * k);
    }

    /** Zoom about a screen point: the square under the cursor stays under it (D37). */
    function zoomAt(factor, clientX, clientY) {
      const before = groundAt(clientX, clientY);
      zoomBy(factor);
      keepUnder(before, clientX, clientY);
    }

    /** A drag from (x - dx, y - dy) to (x, y): the ground under the pointer goes with it. */
    function pan(dx, dy, x, y) {
      keepUnder(groundAt(x - dx, y - dy), x, y, Math.hypot(dx, dy) * worldPerPixel() * 6);
    }

    // ------------------------------------------------------------- input
    const pointers = new Map();
    let dragMode = null, dragMoved = false, fingers = null;
    const TAP = 8;
    const slopFor = type => (opts.tapSlop && opts.tapSlop[type === 'touch' ? 'touch' : 'mouse']) || TAP;
    const leftPans = opts.leftDrag === 'pan';
    const pair = () => [...pointers.values()];

    function onDown(e) {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, type: e.pointerType });
      if (pointers.size === 1) {
        dragMoved = false;
        dragMode = leftPans
          ? (e.pointerType !== 'touch' && e.button === 2 ? 'rotate' : 'pan')
          : (e.pointerType === 'touch' || e.button === 2 || e.button === 1 || e.shiftKey ? 'pan' : 'rotate');
        if (e.button === 1) e.preventDefault();   // no middle-click autoscroll
      } else {
        dragMode = 'fingers';
        fingers = pointers.size === 2 ? CM.twoFingerStart(...pair()) : null;
      }
    }

    function moveFingers() {
      const did = CM.twoFingerMove(fingers, ...pair());
      if (did.mode === 'tilt') { if (did.tilt) turnBy(0, CM.turnDrag(0, did.tilt).pitch); return; }
      if (did.mode !== 'free') return;
      // The ground between the fingers stays between them (D73).
      const held = groundAt(did.before.x, did.before.y);
      const slid = Math.hypot(did.now.x - did.before.x, did.now.y - did.before.y);
      rig.panned = true;
      if (did.scale !== 1) zoomBy(1 / did.scale);
      if (did.twist) turnBy(did.twist, 0);
      keepUnder(held, did.now.x, did.now.y, (slid + 40) * worldPerPixel() * 6);
    }

    function onMove(e) {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (dragMode === 'fingers') { if (fingers && pointers.size === 2) moveFingers(); return; }
      if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > slopFor(p.type)) dragMoved = true;
      if (!dragMoved) return;
      if (dragMode === 'rotate') { const t = CM.turnDrag(dx, dy); turnBy(t.azimuth, t.pitch); }
      else if (dragMode === 'pan') pan(dx, dy, e.clientX, e.clientY);
    }

    function onUp(e) {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      // A cancelled press (the system took the gesture) is not a tap.
      if (e.type !== 'pointercancel' && !dragMoved && pointers.size === 1 && dragMode !== 'fingers' && opts.onTap) opts.onTap(e.clientX, e.clientY, e);
      pointers.delete(e.pointerId);
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ }
      fingers = pointers.size === 2 ? CM.twoFingerStart(...pair()) : null;
      if (pointers.size === 0) {
        dragMode = null;
      } else if (pointers.size === 1) {
        // Lifting one finger of two leaves the other on the glass: it
        // carries on as a drag from here, and never counts as a tap.
        const rest = pair()[0];
        rest.sx = rest.x; rest.sy = rest.y;
        dragMode = rest.type === 'touch' || leftPans ? 'pan' : 'rotate';
        dragMoved = true;
      }
    }
    function onWheel(e) {
      e.preventDefault();
      const factor = Math.exp(e.deltaY * 0.001);
      if (opts.zoomToCursor) zoomAt(factor, e.clientX, e.clientY); else zoomBy(factor);
    }
    const onContext = e => e.preventDefault();

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContext);

    function dispose() {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContext);
    }

    /** True while a pointer is down on the canvas (a drag, a pinch, or a press not yet released). */
    const busy = () => pointers.size > 0;

    return {
      rig, camera, apply, fit, setBounds, resize, turnBy, rotateStep, goHome, setHome, zoomBy, zoomAt, setZoom,
      maxZoom, minZoom: () => MIN_ZOOM, worldPerPixel, viewHeight, panGround, groundAt, update, busy, dispose,
    };
  }

  NS.createCameraRig = createCameraRig;
})();

;
// --- board3d/shafts.js
/**
 * Faked volumetric light: the shafts cells.js plans (`model.shafts`) drawn
 * as soft beams, a bright pool where each lands and dust hanging in them.
 *
 *   const shafts = Board3D.createShafts(model.shafts, { lite, spot });
 *   board.group.add(shafts.group);
 *   shafts.update(seconds)      slow drift and flicker (the idle rate is plenty)
 *   shafts.setMode('day'|'dusk')
 *   shafts.setSpot(on)          the real SpotLight (High quality only)
 *   shafts.dispose()
 *
 * Three draw calls for any number of shafts, and none of them reads depth:
 *
 *  - beams: a few additive cards per shaft, each turned about the shaft's
 *    own axis to face the camera (a cylindrical billboard, in the vertex
 *    shader), so a shaft reads as a volume from every side. A card's edges
 *    never show: it fades to nothing across its width, at both ends, near
 *    the floor (where the feet of a token standing in it are) and as the
 *    view lines up with the axis, where a card would collapse to a streak.
 *  - pools: a soft ellipse on the floor per shaft that multiplies the
 *    ground by (1 + light) -- a real brightening of the stone, dark mortar
 *    staying dark, instead of an additive haze -- drawn first among the
 *    transparent things, so the ground marks and token rings still sit on
 *    top of it and stay legible. Window pools carry the grating's shadow.
 *  - dust: one point cloud confined to the beams, each mote bobbing in
 *    place (no wrap-around pop), brighter at a beam's core.
 *
 * On High one real SpotLight (no shadow map) stands in the strongest window
 * and lights whatever steps into its beam; on Low (lite) there are fewer
 * cards and motes. Everything is day only: at dusk the dungeon's key light
 * comes from the opposite side of the hall, and a sunbeam through the east
 * windows would contradict every shadow on the board (D94's addendum).
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});

  /** Card recipes, relative to a shaft: width scale, strength, lateral offset, and end fades. */
  const CARDS = [
    { w: 0.62, k: 0.95, off: 0, fadeIn: 0.1, fadeOut: 0.84 },
    { w: 1.25, k: 0.42, off: 0.07, fadeIn: 0.16, fadeOut: 0.72 },
    { w: 0.92, k: 0.5, off: -0.1, fadeIn: 0.12, fadeOut: 0.78 },
  ];
  const DAY = { window: 0xffe2b0, canopy: 0xfff0c2 };
  const SPOT = 6;

  function createShafts(list, options) {
    const opts = options || {};
    const shafts = list || [];
    const lite = Boolean(opts.lite);
    const group = new THREE.Group();
    group.name = 'board3d:shafts';
    const disposables = [];
    const time = { value: 0 };
    const color = { value: new THREE.Color(DAY.window).convertSRGBToLinear() };
    const canopyColor = new THREE.Color(DAY.canopy).convertSRGBToLinear();
    const kinds = new Set(shafts.map(s => s.kind));
    if (kinds.size === 1 && kinds.has('canopy')) color.value.copy(canopyColor);

    // ------------------------------------------------------------ beams
    const cardCount = lite ? 2 : 3;
    const nCards = shafts.length * cardCount;
    const bUv = [], bA = [], bB = [], bW = [], bK = [], bPos = [], bIdx = [];
    shafts.forEach((s, si) => {
      const canopy = s.kind === 'canopy';
      // A horizontal nudge across the beam, so the cards do not stack exactly.
      const h = Math.hypot(s.dir[0], s.dir[2]) || 1;
      const px = -s.dir[2] / h, pz = s.dir[0] / h;
      for (let ci = 0; ci < cardCount; ci++) {
        const r = CARDS[ci];
        const a = [s.top[0] + px * r.off, s.top[1], s.top[2] + pz * r.off];
        const b = [s.bottom[0] + px * r.off * 1.6, s.bottom[1], s.bottom[2] + pz * r.off * 1.6];
        const base = bUv.length / 2;
        for (const [u, v] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
          bUv.push(u, v);
          bA.push(...a); bB.push(...b);
          bW.push(s.wTop * r.w, s.wBottom * r.w);
          bK.push(r.k * (s.strength || 1), si * 1.93 + ci * 2.71, canopy ? 0.38 : r.fadeIn, r.fadeOut);
          const p = v ? b : a;
          bPos.push(p[0], p[1], p[2]);
        }
        bIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    });
    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
    beamGeo.setAttribute('aUv', new THREE.Float32BufferAttribute(bUv, 2));
    beamGeo.setAttribute('aA', new THREE.Float32BufferAttribute(bA, 3));
    beamGeo.setAttribute('aB', new THREE.Float32BufferAttribute(bB, 3));
    beamGeo.setAttribute('aW', new THREE.Float32BufferAttribute(bW, 2));
    beamGeo.setAttribute('aK', new THREE.Float32BufferAttribute(bK, 4));
    beamGeo.setIndex(bIdx);
    const beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { time, color, strength: { value: 0.55 } },
      vertexShader: [
        'attribute vec2 aUv; attribute vec3 aA; attribute vec3 aB; attribute vec2 aW; attribute vec4 aK;',
        'varying vec2 vUv; varying vec4 vK; varying float vFace; varying float vY;',
        'void main(){',
        '  vec3 ax = normalize(aB - aA);',
        '  vec3 p = mix(aA, aB, aUv.y);',
        '  vec3 toCam = isOrthographic ? vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : normalize(cameraPosition - p);',
        '  vec3 side = cross(ax, toCam); float s = length(side);',
        '  side = s > 1e-4 ? side / s : vec3(1., 0., 0.);',
        '  p += side * aUv.x * mix(aW.x, aW.y, aUv.y) * .5;',
        '  vUv = aUv; vK = aK; vFace = s; vY = p.y;',
        '  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform float time; uniform vec3 color; uniform float strength;',
        'varying vec2 vUv; varying vec4 vK; varying float vFace; varying float vY;',
        'void main(){',
        '  float across = 1. - abs(vUv.x); across *= across * (3. - 2. * across);',
        '  float along = smoothstep(0., vK.z, vUv.y) * (1. - smoothstep(vK.w, 1., vUv.y));',
        '  float face = smoothstep(.22, .7, vFace);',
        '  float ground = smoothstep(0., .4, vY);',
        // Slow streaks drifting down the beam, and a faint breathing.
        '  float streak = .72 + .28 * sin(vUv.y * 7.3 - time * .32 + vK.y) * sin(vUv.x * 4.1 + time * .19 + vK.y * 1.7);',
        '  float breathe = .9 + .1 * sin(time * .55 + vK.y * .8);',
        '  gl_FragColor = vec4(color, across * along * face * ground * streak * breathe * vK.x * strength);',
        '}',
      ].join('\n'),
    });
    const beams = new THREE.Mesh(beamGeo, beamMat);
    beams.name = 'board3d:shaft-beams';
    beams.frustumCulled = false;
    beams.renderOrder = 8;
    disposables.push(beamGeo, beamMat);

    // ------------------------------------------------------------ pools
    const pPos = [], pUv = [], pK = [], pIdx = [];
    const MARGIN = 1.3;
    shafts.forEach((s, si) => {
      const p = s.pool;
      const ax = p.ax, az = p.az, qx = -az, qz = ax;
      const hl = p.len / 2 * MARGIN, hw = p.wid / 2 * MARGIN;
      const base = pPos.length / 3;
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        pPos.push(p.x + ax * hl * u + qx * hw * v, 0.006, p.z + az * hl * u + qz * hw * v);
        pUv.push(u * MARGIN, v * MARGIN);
        pK.push(s.strength || 1, si * 2.3, s.kind === 'canopy' ? 1 : 0);
      }
      pIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    });
    const poolGeo = new THREE.BufferGeometry();
    poolGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    poolGeo.setAttribute('aUv', new THREE.Float32BufferAttribute(pUv, 2));
    poolGeo.setAttribute('aK', new THREE.Float32BufferAttribute(pK, 3));
    poolGeo.setIndex(pIdx);
    const poolMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      uniforms: { time, color, strength: { value: 1.7 } },
      vertexShader: [
        'attribute vec2 aUv; attribute vec3 aK; varying vec2 vUv; varying vec3 vK; varying vec2 vW;',
        'void main(){ vUv = aUv; vK = aK; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
      ].join('\n'),
      fragmentShader: [
        'uniform float time; uniform vec3 color; uniform float strength;',
        'varying vec2 vUv; varying vec3 vK; varying vec2 vW;',
        'void main(){',
        '  float r = length(vUv);',
        '  float a = 1. - smoothstep(.5, 1.1, r);',
        // A window's grating: two bars along the pool and the cross bar over it, blurred.
        '  float bars = exp(-pow((abs(vUv.y) - .26) / .07, 2.)) + exp(-pow(vUv.x / .09, 2.)) * .8;',
        // Under a canopy the pool is dappled by the leaves instead.
        '  float dapple = .62 + .38 * sin(vW.x * 5.3 + sin(vW.y * 3.7 + time * .2)) * sin(vW.y * 4.6 - time * .15);',
        '  a *= mix(1. - .32 * bars, dapple, vK.z);',
        '  a *= .94 + .06 * sin(time * .55 + vK.y);',
        '  gl_FragColor = vec4(color * a * vK.x * strength, 1.);',
        '}',
      ].join('\n'),
    });
    const pools = new THREE.Mesh(poolGeo, poolMat);
    pools.name = 'board3d:shaft-pools';
    pools.frustumCulled = false;
    pools.renderOrder = -2;
    disposables.push(poolGeo, poolMat);

    // ------------------------------------------------------------- dust
    const perShaft = lite ? 16 : 32;
    const nDust = shafts.length * perShaft;
    const dA = [], dB = [], dW = [], dS = [], dPos = [];
    const rnd = NS.textures.rand(7331);
    shafts.forEach(s => {
      for (let i = 0; i < perShaft; i++) {
        dA.push(...s.top); dB.push(...s.bottom);
        dW.push(s.wTop, s.wBottom);
        dS.push(0.12 + rnd() * 0.7, rnd() * 2 - 1, rnd() * 2 - 1, rnd());
        dPos.push(...s.bottom);
      }
    });
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
    dustGeo.setAttribute('aA', new THREE.Float32BufferAttribute(dA, 3));
    dustGeo.setAttribute('aB', new THREE.Float32BufferAttribute(dB, 3));
    dustGeo.setAttribute('aW', new THREE.Float32BufferAttribute(dW, 2));
    dustGeo.setAttribute('aS', new THREE.Float32BufferAttribute(dS, 4));
    const dustMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { time, color, size: { value: 3 }, strength: { value: 1 } },
      vertexShader: [
        'attribute vec3 aA; attribute vec3 aB; attribute vec2 aW; attribute vec4 aS;',
        'uniform float time; uniform float size; varying float vA;',
        'void main(){',
        '  float ph = aS.w * 6.2832;',
        // Each mote bobs about its own place in the beam -- no wrap-around pop.
        '  float t = clamp(aS.x + .05 * sin(time * .11 + ph), 0., 1.);',
        '  vec2 uv = vec2(aS.y + .16 * sin(time * .19 + ph * 1.3), aS.z + .16 * cos(time * .16 + ph * .7));',
        '  vec3 ax = normalize(aB - aA);',
        '  vec3 side = normalize(cross(ax, vec3(0., 1., 0.)) + vec3(1e-4, 0., 0.));',
        '  vec3 up = cross(side, ax);',
        '  float w = mix(aW.x, aW.y, t) * .4;',
        '  vec3 p = mix(aA, aB, t) + (side * uv.x + up * uv.y) * w;',
        '  float along = smoothstep(.06, .22, t) * (1. - smoothstep(.72, .96, t));',
        '  float twinkle = .45 + .55 * sin(time * (.7 + aS.w) + ph * 3.);',
        '  vA = along * max(0., 1. - .7 * length(uv)) * max(0., twinkle) * smoothstep(0., .35, p.y);',
        '  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);',
        '  gl_PointSize = size * (.7 + .6 * fract(aS.w * 7.1));',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 color; uniform float strength; varying float vA;',
        'void main(){ float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(color, vA * strength * (1. - smoothstep(.15, 1., d))); }',
      ].join('\n'),
    });
    const dust = new THREE.Points(dustGeo, dustMat);
    dust.name = 'board3d:shaft-dust';
    dust.frustumCulled = false;
    dust.renderOrder = 8;
    disposables.push(dustGeo, dustMat);

    if (shafts.length) group.add(pools, beams, dust);

    // ------------------------------------------------------- the spotlight
    // The strongest window: the one nearest the board's middle.
    let spot = null;
    const windows = shafts.filter(s => s.kind === 'window');
    if (windows.length && opts.spot !== undefined) {
      const s = windows.slice().sort((a, b) => Math.hypot(a.bottom[0], a.bottom[2]) - Math.hypot(b.bottom[0], b.bottom[2]))[0];
      // Just inside the room, in the opening. No shadow map: cells.js only
      // places a shaft whose path is clear of walls, trees and boulders, and
      // a token casts a blob, not a shadow-map shadow, so one would only
      // cost a depth pass and a lookup per lit pixel for nothing. (Inside
      // the recess, to stripe the floor with the bars, it sat in the bars
      // themselves; the pool already carries the grating.)
      const from = new THREE.Vector3(s.top[0] + s.dir[0] * 0.1, s.top[1] + s.dir[1] * 0.1, s.top[2] + s.dir[2] * 0.1);
      const to = new THREE.Vector3(...s.bottom);
      const dist = from.distanceTo(to);
      spot = new THREE.SpotLight(DAY.window, SPOT, dist * 2, Math.atan((s.pool.wid * 0.5 + 0.45) / dist), 0.7, 1);
      spot.position.copy(from);
      spot.target.position.copy(to);
      spot.name = 'board3d:shaft-spot';
      spot.visible = Boolean(opts.spot);
      group.add(spot, spot.target);
    }

    const state = { mode: 'day' };
    function setMode(mode) {
      state.mode = mode === 'dusk' ? 'dusk' : 'day';
      const day = state.mode === 'day';
      pools.visible = beams.visible = dust.visible = day;
      // Intensity, not visibility: hiding a light changes every lit shader.
      if (spot) spot.intensity = day ? SPOT : 0;
    }
    function setSpot(on) { if (spot) spot.visible = Boolean(on); }
    function update(t) { time.value = t; }
    function dispose() {
      for (const d of disposables) d.dispose();
      if (spot && spot.shadow.map) spot.shadow.map.dispose();
    }

    setMode('day');
    return {
      group, update, setMode, setSpot, dispose,
      get spot() { return spot; },
      stats: { shafts: shafts.length, cards: nCards, motes: nDust, drawCalls: shafts.length ? 3 : 0 },
    };
  }

  NS.createShafts = createShafts;
})();

;
// --- board3d/surface.js
/**
 * The painted surfaces' pure half: which texture file dresses which
 * material, how each is varied so its 2x2-tile repeat does not show, the
 * board's baked corner shading and forest road (one small mask texture),
 * and where the decals go. No three.js and no DOM, so it loads against a
 * stub `window` in Node (`sim/test/board3d-surface.test.ts`); `painted.js`
 * turns it into textures, shader patches and meshes.
 *
 * The files are the owner's painted textures (docs/TEXTURE-BRIEF.md), as
 * web copies in `sim/content/art/textures/` (`scripts/build-textures.mjs`
 * makes them; `index.json` there lists what exists). Every painted texture
 * covers 10 ft, two tiles, on each side (`TILE`). A surface with no file
 * keeps its procedural canvas (textures.js), and so does every surface
 * until its file has loaded -- the board never waits for a picture.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});

  /** World tiles one painted texture spans (the brief: 10 ft = two 5-ft squares). */
  const TILE = 2;

  /**
   * How a surface breaks up its repeat: a second sample of the same
   * texture, shifted by `offset` (texture units) and turned a quarter
   * (`rotate`), blended in by a soft noise field -- but *height-blended*, so
   * the switch happens where the second sample is brighter (a stone's face)
   * than the first (a mortar joint): patches of other stones rather than a
   * double exposure. `sharp` is the blend's half-width (small for masonry,
   * wide for grass), `lift` how much the luminance steers it.
   *
   * Per-tile UV rotation, the usual trick, was tried on paper and dropped:
   * the painted stones do not stop at the tile edges, so a turned tile cuts
   * every stone along its border. Rotation is kept only where a quarter turn
   * reads the same (square flagstones, grass, rubble, leaves); coursed and
   * directional work (ashlar walls, staggered flags, capstones, cart ruts)
   * only shifts along its courses.
   */
  const VARY = {
    flags:  { offset: [0.5, 0.31], rotate: false, sharp: 0.06, lift: 1.1 },
    grid:   { offset: [0.4, 0.6], rotate: true, sharp: 0.06, lift: 1.1 },
    course: { offset: [0.5, 0], rotate: false, sharp: 0.06, lift: 1.1 },
    rough:  { offset: [0.43, 0.29], rotate: true, sharp: 0.14, lift: 0.8 },
    soft:   { offset: [0.43, 0.29], rotate: true, sharp: 0.3, lift: 0.5 },
  };

  /**
   * The UV density each batched material already has (build-map.js's
   * `face()` and `box()` write world units times this), so a painted texture
   * lands at `TILE` whatever the surface: vUv is scaled by 1 / (TILE * uv).
   */
  const UV = { floor: 1, rubbleTop: 1, mossTop: 1, wall: 1, coping: 1, foundation: 0.5, cliff: 0.6, outerGround: 1 };

  /**
   * Material key -> painted surface, per theme. `normal` is the relief
   * strength (0 for none), `color` a tint over the painting (the procedural
   * palettes' tints were for grey canvases and are not reused).
   * Borrowed across themes where a theme has no file of its own: the
   * fortress's chasm walls use the dungeon's cave rock, a dungeon's and a
   * fortress's undergrowth the forest's, forest rampart tops the fortress's
   * capstones. A dungeon's edge drops into the void as cave rock, not as
   * the fortress's sea wall.
   */
  const SURFACES = {
    fortress: {
      floor: { file: 'fortress-floor', vary: 'flags', normal: 0.7 },
      rubbleTop: { file: 'fortress-rubble', vary: 'rough', normal: 0.8 },
      mossTop: { file: 'forest-undergrowth', vary: 'soft', normal: 0.5, color: 0xc8ccc0 },
      wall: { file: 'fortress-wall', vary: 'course', normal: 0.8 },
      coping: { file: 'fortress-coping', vary: 'course', normal: 0.6 },
      foundation: { file: 'fortress-foundation', vary: 'course', normal: 0.8 },
      cliff: { file: 'dungeon-cliff', vary: 'rough', normal: 0.9, color: 0xd8d8cc },
      outerGround: { file: 'forest-grass', vary: 'soft', normal: 0.4 },
    },
    dungeon: {
      floor: { file: 'dungeon-floor', vary: 'grid', normal: 0.7 },
      rubbleTop: { file: 'dungeon-rubble', vary: 'rough', normal: 0.8 },
      mossTop: { file: 'forest-undergrowth', vary: 'soft', normal: 0.5, color: 0x9a9c90 },
      wall: { file: 'dungeon-wall', vary: 'course', normal: 0.8 },
      coping: { file: 'dungeon-coping', vary: 'course', normal: 0.7 },
      foundation: { file: 'dungeon-cliff', vary: 'rough', normal: 0.9 },
      cliff: { file: 'dungeon-cliff', vary: 'rough', normal: 0.9 },
    },
    forest: {
      floor: { file: 'forest-grass', vary: 'soft', normal: 0.4, path: 'forest-path' },
      rubbleTop: { file: 'forest-leaf-litter', vary: 'soft', normal: 0.6 },
      mossTop: { file: 'forest-undergrowth', vary: 'soft', normal: 0.5 },
      wall: { file: 'forest-ruin-wall', vary: 'course', normal: 0.8 },
      coping: { file: 'fortress-coping', vary: 'course', normal: 0.6, color: 0xd6dccb },
      foundation: { file: 'forest-cliff', vary: 'rough', normal: 0.8 },
      cliff: { file: 'forest-cliff', vary: 'rough', normal: 0.8 },
      outerGround: { file: 'forest-grass', vary: 'soft', normal: 0.4 },
    },
  };
  /** The pool bed under the water shader, every theme (murk decides how much shows). */
  const POOL_BED = 'dungeon-pool-bed';
  /**
   * Pictures with a stripe running up them that must not repeat across the
   * board, and how much of it to take out (`destripe` below). The forest
   * path's cart ruts, tiled every two tiles across a clearing eight wide,
   * read as a ploughed field; with the ruts gone the packed earth, pebbles
   * and leaves stay, and the road can turn with the corridor.
   */
  const DESTRIPE = { 'forest-path': 0.92 };

  /**
   * Take the vertical stripes out of an RGBA image in place: each column's
   * mean is pulled toward the whole image's by `amount`. Ruts (and any
   * stripe running up the picture) are column-aligned, while pebbles and
   * leaves average out down a column, so they survive. Pure, for the test.
   */
  function destripe(data, w, h, amount) {
    const mean = [0, 0, 0];
    const cols = new Float32Array(w * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) { cols[x * 3 + k] += data[p + k]; mean[k] += data[p + k]; }
    }
    for (let k = 0; k < 3; k++) mean[k] /= w * h;
    for (let x = 0; x < w * 3; x++) cols[x] /= h;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) data[p + k] = Math.max(0, Math.min(255, Math.round(data[p + k] - (cols[x * 3 + k] - mean[k]) * amount)));
    }
    return data;
  }

  /**
   * Decals per theme: `p` the chance a candidate cell gets one, `near` the
   * neighbour kinds it hugs (moss creeps out from a wall's foot), `max` a
   * cap, sizes in tiles (the painted patch fills ~70% of its square), `tint`
   * a colour over the picture (the puddle's blue and the stain's red, as
   * painted, read as a spell marker and as gore on the board).
   */
  const DECALS = {
    fortress: {
      moss: { p: 0.2, near: ['wall'], size: [0.85, 1.15], opacity: 0.8 },
      cracks: { p: 0.07, size: [0.75, 1.0], opacity: 0.5 },
      puddle: { p: 0.03, size: [0.9, 1.2], opacity: 0.6, max: 4, tint: 0x8c979c },
    },
    dungeon: {
      moss: { p: 0.1, near: ['wall'], size: [0.8, 1.05], opacity: 0.6 },
      cracks: { p: 0.08, size: [0.75, 1.0], opacity: 0.5 },
      puddle: { p: 0.04, size: [0.9, 1.2], opacity: 0.55, max: 4, tint: 0x7d878c },
      bloodstain: { p: 0.012, size: [0.6, 0.8], opacity: 0.4, max: 2, tint: 0x8a7c72 },
    },
    forest: {
      moss: { p: 0.14, near: ['wall', 'tree'], size: [0.8, 1.1], opacity: 0.75 },
      leaves: { p: 0.06, size: [0.8, 1.1], opacity: 0.85 },
    },
  };
  const DECAL_TYPES = ['moss', 'cracks', 'puddle', 'leaves', 'bloodstain', 'scorch'];

  // --------------------------------------------------------------- lookups
  function surfaceFor(theme, key) {
    const s = SURFACES[theme] && SURFACES[theme][key];
    if (!s) return null;
    return Object.assign({ uvScale: 1 / (TILE * (UV[key] || 1)) }, VARY[s.vary] ? { varyParams: VARY[s.vary] } : {}, s);
  }

  /** Every file a theme's board can load (surfaces, the road, the pool bed, its decals). */
  function filesFor(theme) {
    const out = new Set();
    for (const s of Object.values(SURFACES[theme] || {})) { out.add(s.file); if (s.path) out.add(s.path); }
    out.add(POOL_BED);
    for (const d of Object.keys(DECALS[theme] || {})) out.add(`decal-${d}`);
    out.add('decal-scorch');
    return [...out];
  }

  /** Where a file is served (art/ is the game's art route, D23): the 512 px set for Low. */
  function urlFor(file, size) {
    if (file.startsWith('decal-')) return `art/textures/${file}.png`;
    return `art/textures/${size === 512 ? '512/' : ''}${file}.jpg`;
  }

  // ------------------------------------------------------------- the mask
  const GROUND = new Set(['floor', 'rubble', 'overgrowth', 'boulder', 'tree', 'tall', 'low']);
  /**
   * What shades the ground at its foot: a wall's whole square, a prop's
   * round base. `w` the strength, `r` the prop's radius (null: the square),
   * `reach` how far out the shade fades, in tiles.
   */
  const OCCLUDERS = {
    wall: { w: 1, r: null, reach: 0.8 },
    boulder: { w: 0.7, r: 0.42, reach: 0.45 },
    tree: { w: 0.45, r: 0.18, reach: 0.55 },
    overgrowth: { w: 0.25, r: 0.35, reach: 0.35 },
    tall: { w: 0.9, r: null, reach: 0.6 },
    low: { w: 0.55, r: null, reach: 0.4 },
  };
  /** Higher ground shades what lies at its foot, like a wall as tall as the step. */
  const LEDGE = { w: 0.8, r: null, reach: 0.6 };
  const AO_MAX = 0.38, AO_GAIN = 0.32;
  /** Ground that blocks a road: anything a cart could not roll through. */
  const OFF_ROAD = new Set(['tree', 'overgrowth', 'wall', 'boulder', 'water', 'chasm', 'tall', 'low']);

  const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  function hash2(x, y) { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  }
  /** Distance from point (px, py) to the unit square of cell (cx, cy). */
  function toSquare(px, py, cx, cy) {
    const dx = Math.max(cx - px, 0, px - (cx + 1)), dy = Math.max(cy - py, 0, py - (cy + 1));
    return Math.hypot(dx, dy);
  }

  /** How dark the ground is at grid point (px, py): 1 in the open, down to 1 - AO_MAX at a wall's foot. */
  function aoAt(model, px, py) {
    const own = model.at(Math.floor(px), Math.floor(py));
    if (!own || !GROUND.has(own.kind)) return 1;
    let occ = 0;
    const x0 = Math.floor(px), y0 = Math.floor(py);
    for (let cy = y0 - 1; cy <= y0 + 1; cy++) for (let cx = x0 - 1; cx <= x0 + 1; cx++) {
      const c = model.at(cx, cy);
      const o = c && (OCCLUDERS[c.kind] || (c.base > own.base + 0.01 ? LEDGE : null));
      if (!o) continue;
      const d = o.r === null ? toSquare(px, py, cx, cy) : Math.max(0, Math.hypot(px - cx - 0.5, py - cy - 0.5) - o.r);
      const f = Math.max(0, 1 - d / o.reach);
      occ += o.w * f * f;
    }
    return 1 - Math.min(AO_MAX, occ * AO_GAIN);
  }

  /**
   * The board's mask, `res` texels per tile, row 0 at grid y 0: `ao` is the
   * corner shading (1 open, darker at the foot of walls, pillars, boulders
   * and trees, darkest in inside corners, where two walls add up), `path`
   * the forest road's weight (0 grass .. 1 packed earth).
   *
   * The road: forest maps have no road glyph, so it is read off the grid --
   * packed earth where the ground is open, grass where it closes in. Each
   * texel's clearance is its distance to the nearest off-road square (tree,
   * undergrowth, wall, boulder, water); past the map edge counts as open, so
   * a road runs off the board. That puts the earth down the open corridors,
   * which is where a road through a wood runs.
   * `pathTurn` says whether the ruts (painted running up the texture) should
   * be turned a quarter to follow the road's main direction.
   */
  function maskGrid(model, options) {
    const res = (options && options.res) || 8;
    const W = model.width, H = model.height;
    const w = W * res, h = H * res;
    const ao = new Float32Array(w * h);
    const path = new Float32Array(w * h);
    const forest = model.theme === 'forest';
    const blocked = [];
    if (forest) for (const c of model.cells) if (OFF_ROAD.has(c.kind)) blocked.push(c);
    const REACH = 3;
    // Blocked squares bucketed by row, so each texel looks only at nearby ones.
    const rows = Array.from({ length: H }, () => []);
    for (const c of blocked) rows[c.y].push(c);
    let sxx = 0, szz = 0, sxz = 0, sw = 0, mx = 0, mz = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const px = (i + 0.5) / res, py = (j + 0.5) / res;
      const k = j * w + i;
      ao[k] = aoAt(model, px, py);
      if (!forest) continue;
      const cell = model.at(Math.floor(px), Math.floor(py));
      if (!cell || cell.kind !== 'floor') continue;
      let d = REACH;
      for (let y = Math.max(0, Math.floor(py) - REACH); y <= Math.min(H - 1, Math.floor(py) + REACH); y++) {
        for (const b of rows[y]) { const e = toSquare(px, py, b.x, b.y); if (e < d) d = e; }
      }
      const wobble = (noise(px * 0.55 + 11.3, py * 0.55 - 4.1) - 0.5) * 0.9;
      const p = smooth(0.55, 1.7, d + wobble);
      path[k] = p;
      if (p > 0.5) { sw += p; mx += px * p; mz += py * p; sxx += px * px * p; szz += py * py * p; sxz += px * py * p; }
    }
    // The road's main axis from the weighted spread of its texels.
    let pathTurn = false;
    if (sw > 0) {
      mx /= sw; mz /= sw;
      const vxx = sxx / sw - mx * mx, vzz = szz / sw - mz * mz;
      pathTurn = vxx > vzz;
    }
    return { res, w, h, ao, path, pathTurn };
  }

  // ---------------------------------------------------------------- decals
  /** A string's 32-bit seed (FNV-1a). */
  function seedOf(str) {
    let h = 2166136261;
    for (const ch of String(str || '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  /** Seeded 0..1 generator (mulberry32). */
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const N4 = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const N8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

  /**
   * The decals for a board, the same every time for the same map (seeded by
   * its key). Only on open floor; at most one per square and never two in
   * neighbouring squares, so they stay sparse; not on or beside a spawn
   * point (where figures stand when a fight opens). A square beside a drop
   * (water, a chasm, the board's edge over sea or void) gets a small decal
   * kept inside its own square, so none overhangs an edge. Returns
   * `{ type, x, y, size, angle, shade, opacity }`, x/y the centre in grid
   * units (cell (0,0) spans 0..1).
   */
  function scatterDecals(model, options) {
    const o = options || {};
    const kinds = DECALS[model.theme] || {};
    const types = Object.keys(kinds);
    const r = rng(seedOf(`${o.key || 'map'}|decals`));
    const out = [];
    const taken = new Set();
    const counts = {};
    const spawn = new Set();
    for (const list of Object.values(o.spawns || {})) for (const s of list || []) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) spawn.add(`${s.x + dx},${s.y + dy}`);
    }
    const dropOutside = model.scenery !== 'forest';
    for (const c of model.cells) {
      const roll = [r(), r(), r(), r(), r(), r()];
      if (c.kind !== 'floor' || spawn.has(`${c.x},${c.y}`)) continue;
      if (N8.some(([dx, dy]) => taken.has(`${c.x + dx},${c.y + dy}`))) continue;
      let pick = null, toward = null;
      for (const t of types) {
        const k = kinds[t];
        if (k.max && (counts[t] || 0) >= k.max) continue;
        let side = null;
        if (k.near) {
          side = N4.find(([dx, dy]) => { const n = model.at(c.x + dx, c.y + dy); return n && k.near.includes(n.kind); });
          if (!side) continue;
        }
        if (roll[0] < k.p) { pick = t; toward = side; break; }
        roll[0] = (roll[0] - k.p) / (1 - k.p);
      }
      if (!pick) continue;
      const k = kinds[pick];
      const edge = N8.some(([dx, dy]) => {
        const n = model.at(c.x + dx, c.y + dy);
        return n ? n.kind === 'water' || n.kind === 'chasm' || n.base !== c.base : dropOutside;
      });
      let size = k.size[0] + roll[1] * (k.size[1] - k.size[0]);
      let x = c.x + 0.5, y = c.y + 0.5;
      if (edge) size = Math.min(size, 0.7);
      else {
        x += (roll[2] - 0.5) * 0.3; y += (roll[3] - 0.5) * 0.3;
        if (toward) { x = c.x + 0.5 + toward[0] * 0.3; y = c.y + 0.5 + toward[1] * 0.3; }
      }
      out.push({ type: pick, x, y, size, angle: roll[4] * Math.PI * 2, shade: 0.85 + roll[5] * 0.2, opacity: k.opacity });
      taken.add(`${c.x},${c.y}`);
      counts[pick] = (counts[pick] || 0) + 1;
    }
    return out;
  }

  NS.surface = {
    TILE, VARY, UV, SURFACES, POOL_BED, DESTRIPE, DECALS, DECAL_TYPES, OCCLUDERS, AO_MAX, destripe,
    surfaceFor, filesFor, urlFor, aoAt, maskGrid, seedOf, rng, scatterDecals,
  };
})();

;
// --- board3d/painted.js
/**
 * The painted surfaces, applied to a built board (docs/TEXTURE-BRIEF.md):
 *
 *   const painted = Board3D.painted.attach(kit, model, { key, spawns, size, normals, anisotropy, onChange });
 *   group.add(painted.group);      the decals
 *   painted.scorch(x, z, radius)   a scorch mark where a fire blast landed
 *   painted.clearScorch()          (a new encounter on the same map)
 *   painted.stats()                what has loaded, and its GPU memory
 *   painted.dispose()              stops pending loads, frees the per-board parts
 *
 * What it does, in order:
 *
 *  - At once, with no files: the board's mask texture (surface.js
 *    `maskGrid`: corner shading, and the forest road's weight) goes on the
 *    ground materials through a small shader patch, so the procedural
 *    canvases get the same corner shading and road the painted ones will.
 *  - Then asynchronously, per file the theme uses and `index.json` lists:
 *    load the web copy (the 512 px set on Low), derive a normal map from its
 *    luminance (Sobel on a 512 px canvas, once per file, cached), and swap it
 *    into every material that uses it, with the anti-repeat blend
 *    (surface.js `VARY`). A file that is missing or fails leaves that
 *    surface procedural; the board never waits for a picture (D25: every
 *    file is local, served from art/textures/).
 *  - The decals, once their pictures load: one merged mesh per decal type.
 *
 * Loaded textures are cached across boards of the same theme and size, so
 * a new encounter on another map of that theme swaps in at once; asking for
 * another theme or size frees the rest (a phone should not hold three).
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const S = NS.surface;

  // ------------------------------------------------------------- the files
  let manifest = null;
  /** `art/textures/index.json`: the files that exist. Missing -> no painted textures at all. */
  function loadManifest() {
    if (!manifest) {
      manifest = (typeof fetch === 'function' ? fetch('art/textures/index.json') : Promise.reject(new Error('no fetch')))
        .then(r => (r.ok ? r.json() : null))
        .then(list => (Array.isArray(list) ? new Set(list) : null))
        .catch(() => null);
    }
    return manifest;
  }

  /** `${theme}|${size}|${normals}` the cache holds, and file -> Promise<{ map, normal } | null>. */
  const cache = { key: '', entries: new Map() };

  function retain(key) {
    if (cache.key === key) return;
    for (const p of cache.entries.values()) p.then(e => { if (e) { e.map.dispose(); if (e.normal) e.normal.dispose(); } });
    cache.entries.clear();
    cache.key = key;
  }

  /** Normal maps are built one at a time, a task each, so no frame stalls on several. */
  let queue = Promise.resolve();

  /**
   * A tangent-space normal map from a picture's luminance: lightly blurred,
   * Sobel, wrapped at the edges (the textures tile). Dark reads as low, so
   * mortar joints and cracks sink. 512 px is plenty for relief at the
   * board's scale. Null where the canvas cannot be read.
   */
  function normalFrom(image, strength) {
    const N = Math.min(512, image.width || 512);
    try {
      const c = document.createElement('canvas');
      c.width = c.height = N;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0, N, N);
      const img = ctx.getImageData(0, 0, N, N);
      const d = img.data;
      const lum = new Float32Array(N * N);
      for (let i = 0, p = 0; i < lum.length; i++, p += 4) lum[i] = (d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114) / 255;
      // One box blur pass: the painted brush grain should not all become relief.
      const h = new Float32Array(N * N);
      const at = (a, x, y) => a[((y + N) % N) * N + ((x + N) % N)];
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        h[y * N + x] = (at(lum, x - 1, y) + at(lum, x + 1, y) + at(lum, x, y - 1) + at(lum, x, y + 1) + lum[y * N + x] * 4) / 8;
      }
      const k = strength * (N / 512);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const gx = (at(h, x + 1, y - 1) + 2 * at(h, x + 1, y) + at(h, x + 1, y + 1)) - (at(h, x - 1, y - 1) + 2 * at(h, x - 1, y) + at(h, x - 1, y + 1));
        const gy = (at(h, x - 1, y + 1) + 2 * at(h, x, y + 1) + at(h, x + 1, y + 1)) - (at(h, x - 1, y - 1) + 2 * at(h, x, y - 1) + at(h, x + 1, y - 1));
        // Image rows run down while v runs up (flipY), so +row is -v.
        let nx = -gx * k, ny = gy * k, nz = 1;
        const len = Math.hypot(nx, ny, nz);
        nx /= len; ny /= len; nz /= len;
        const p = (y * N + x) * 4;
        d[p] = (nx * 0.5 + 0.5) * 255; d[p + 1] = (ny * 0.5 + 0.5) * 255; d[p + 2] = (nz * 0.5 + 0.5) * 255; d[p + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      return c;
    } catch (err) {
      return null;
    }
  }

  /** A canvas copy of `img` with its vertical stripes taken out (surface.js `destripe`); the picture itself if unreadable. */
  function destriped(img, amount) {
    try {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height);
      S.destripe(d.data, c.width, c.height, amount);
      ctx.putImageData(d, 0, 0);
      return c;
    } catch (err) {
      return img;
    }
  }

  function loadImage(url) {
    return new Promise(resolve => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  /** One file, loaded and prepared (cached): `{ map, normal }`, or null if it would not load. */
  function entry(file, opts) {
    let p = cache.entries.get(file);
    if (p) return p;
    const decal = file.startsWith('decal-');
    p = loadImage(S.urlFor(file, opts.size)).then(picture => {
      if (!picture) return null;
      const img = S.DESTRIPE[file] ? destriped(picture, S.DESTRIPE[file]) : picture;
      const map = new THREE.Texture(img);
      map.encoding = THREE.sRGBEncoding;
      map.anisotropy = opts.anisotropy || 4;
      if (decal) { map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping; }
      else { map.wrapS = map.wrapT = THREE.RepeatWrapping; }
      map.minFilter = THREE.LinearMipmapLinearFilter;
      map.magFilter = THREE.LinearFilter;
      map.needsUpdate = true;
      if (decal || !opts.normals) return { map, normal: null, bytes: bytesOf(img.width, true) };
      const job = queue.then(() => new Promise(done => setTimeout(() => {
        const canvas = normalFrom(img, 2.4);
        let normal = null;
        if (canvas) {
          normal = new THREE.CanvasTexture(canvas);
          normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
          normal.minFilter = THREE.LinearMipmapLinearFilter;
          normal.anisotropy = opts.anisotropy || 4;
        }
        done({ map, normal, bytes: bytesOf(img.width, true) + (canvas ? bytesOf(canvas.width, true) : 0) });
      }, 0)));
      queue = job;
      return job;
    });
    cache.entries.set(file, p);
    return p;
  }
  /** RGBA bytes on the GPU, with mipmaps (a third more). */
  const bytesOf = (w, mips) => w * w * 4 * (mips ? 4 / 3 : 1);

  // ------------------------------------------------------ the shader patch
  const GLSL_COMMON = [
    'float b3Hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float b3Noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
    '  return mix(mix(b3Hash(i), b3Hash(i + vec2(1., 0.)), f.x), mix(b3Hash(i + vec2(0., 1.)), b3Hash(i + 1.), f.x), f.y); }',
    'vec2 b3Rot(vec2 uv, float r){ return r > .5 ? vec2(-uv.y, uv.x) : uv; }',
    // A normal sampled through b3Rot, back in the unturned frame.
    'vec2 b3RotN(vec2 n, float r){ return r > .5 ? vec2(n.y, -n.x) : n; }',
    'float b3Lum(vec3 c){ return dot(c, vec3(.299, .587, .114)); }',
  ].join('\n');

  const PARS_FRAG = [
    '#ifdef B3_MASK',
    '  uniform sampler2D b3Mask; uniform vec4 b3MaskRect; varying vec2 vB3Ground;',
    '#endif',
    '#ifdef B3_VARY',
    '  uniform vec4 b3Vary; uniform float b3Lift;',
    '#endif',
    '#ifdef B3_PATH',
    '  uniform sampler2D b3Path; uniform float b3PathRot;',
    '  #ifdef B3_PATH_N',
    '    uniform sampler2D b3PathN;',
    '  #endif',
    '#endif',
    GLSL_COMMON,
    'float b3W = 0.; float b3P = 0.; float b3R = 0.; vec2 b3Uv2 = vec2(0.); vec2 b3UvP = vec2(0.);',
  ].join('\n');

  const MAP_FRAG = [
    '#ifdef USE_MAP',
    '  vec4 texelColor = texture2D( map, vUv );',
    '  #ifdef B3_VARY',
    '    b3Uv2 = b3Rot(vUv, b3Vary.z) + b3Vary.xy;',
    '    vec4 b3T2 = texture2D( map, b3Uv2 );',
    '    float b3n = b3Noise(vUv * 1.7) * .65 + b3Noise(vUv * 4.3 + 7.3) * .35;',
    '    b3W = smoothstep(.5 - b3Vary.w, .5 + b3Vary.w, b3n + (b3Lum(b3T2.rgb) - b3Lum(texelColor.rgb)) * b3Lift);',
    '    texelColor = mix(texelColor, b3T2, b3W);',
    '  #endif',
    '  #ifdef B3_PATH',
    '    b3UvP = b3Rot(vUv, b3PathRot) * vec2(1., .9) + vec2(.21, .37);',
    // Cart ruts repeated across a wide road read as a ploughed field: a
    // quarter-turned second sample fades in and out over it, so ruts come
    // and go in short runs instead of lining up in rows.
    '    b3R = smoothstep(.3, .7, b3Noise(vUv * 1.3 + 3.7));',
    '    vec4 b3TP = mix(texture2D( b3Path, b3UvP ), texture2D( b3Path, b3Rot(b3UvP, 1.) + vec2(.33, .12) ), b3R);',
    '    float b3m = texture2D( b3Mask, (vB3Ground - b3MaskRect.xy) * b3MaskRect.zw ).g;',
    '    b3P = clamp((b3m - .5) * 2.6 + .5 + (b3Lum(texelColor.rgb) - b3Lum(b3TP.rgb)) * .8, 0., 1.);',
    '    texelColor = mix(texelColor, b3TP, b3P);',
    '  #endif',
    '  texelColor = mapTexelToLinear( texelColor );',
    '  diffuseColor *= texelColor;',
    '#endif',
    '#ifdef B3_MASK',
    '  vec4 b3M = texture2D( b3Mask, (vB3Ground - b3MaskRect.xy) * b3MaskRect.zw );',
    '  diffuseColor.rgb *= b3M.r;',
    '  #ifdef B3_PATH_TINT',
    // The procedural grass's stand-in for the road: warm, trodden earth.
    '    diffuseColor.rgb *= mix(vec3(1.), vec3(1.32, 1.08, .72), b3M.g);',
    '  #endif',
    '#endif',
  ].join('\n');

  const NORMAL_FRAG = [
    '#ifdef TANGENTSPACE_NORMALMAP',
    '  vec3 mapN = texture2D( normalMap, vUv ).xyz * 2.0 - 1.0;',
    '  #ifdef B3_VARY',
    '    vec3 b3N2 = texture2D( normalMap, b3Uv2 ).xyz * 2. - 1.;',
    '    b3N2.xy = b3RotN(b3N2.xy, b3Vary.z);',
    '    mapN = mix(mapN, b3N2, b3W);',
    '  #endif',
    '  #ifdef B3_PATH_N',
    '    vec3 b3NP = texture2D( b3PathN, b3UvP ).xyz * 2. - 1.;',
    '    vec3 b3NR = texture2D( b3PathN, b3Rot(b3UvP, 1.) + vec2(.33, .12) ).xyz * 2. - 1.;',
    '    b3NR.xy = b3RotN(b3NR.xy, 1.);',
    '    b3NP = mix(b3NP, b3NR, b3R);',
    '    b3NP.xy = b3RotN(b3NP.xy, b3PathRot);',
    '    mapN = mix(mapN, b3NP, b3P);',
    '  #endif',
    '  mapN.xy *= normalScale;',
    '  normal = perturbNormal2Arb( -vViewPosition, normal, mapN, faceDirection );',
    '#endif',
  ].join('\n');

  /**
   * Give a MeshStandardMaterial the patch. What it does is chosen by
   * `material.defines` (B3_MASK corner shading and road, B3_PAINTED the
   * painted texture's scale, B3_VARY the anti-repeat blend, B3_PATH the
   * road's texture, B3_PATH_TINT the procedural road), so a swap is a
   * define and a `needsUpdate`; three.js keys its programs on the defines.
   */
  function patch(material, uniforms) {
    material.defines = material.defines || {};
    material.userData.b3 = uniforms;
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n#ifdef B3_MASK\n  varying vec2 vB3Ground;\n#endif\n#ifdef B3_PAINTED\n  uniform float b3UvScale;\n#endif')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n#if defined( B3_PAINTED ) && defined( USE_UV )\n  vUv *= b3UvScale;\n#endif')
        .replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef B3_MASK\n  vB3Ground = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;\n#endif');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${PARS_FRAG}`)
        .replace('#include <map_fragment>', MAP_FRAG)
        .replace('#include <normal_fragment_maps>', NORMAL_FRAG);
    };
  }

  function setDefine(material, name, on) {
    if (on) material.defines[name] = '';
    else delete material.defines[name];
  }

  // --------------------------------------------------------------- decals
  /** Flat quads for one decal type, merged: one draw call whatever the count. */
  function decalGeometry(list, board, groundY) {
    const pos = [], nor = [], uv = [], col = [];
    for (const d of list) {
      const cx = d.x - board.ox - 0.5, cz = d.y - board.oz - 0.5;
      const y = 0.004 + (groundY ? groundY(d.x, d.y) : 0);
      const h = d.size / 2, ca = Math.cos(d.angle) * h, sa = Math.sin(d.angle) * h;
      const P = [[-ca + sa, -sa - ca, 0, 0], [ca + sa, sa - ca, 1, 0], [ca - sa, sa + ca, 1, 1], [-ca - sa, -sa + ca, 0, 1]];
      for (const i of [0, 3, 2, 0, 2, 1]) {
        pos.push(cx + P[i][0], y, cz + P[i][1]);
        nor.push(0, 1, 0);
        uv.push(P[i][2], P[i][3]);
        col.push(d.shade, d.shade, d.shade);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    return geo;
  }

  // ------------------------------------------------------------- attach
  /** Ground materials: corner shading from the mask, always. */
  const GROUND = ['floor', 'rubbleTop', 'mossTop'];

  function attach(kit, model, options) {
    const o = options || {};
    const M = kit.materials;
    const theme = model.theme;
    const size = o.size === 512 ? 512 : 1024;
    const normals = o.normals !== false;
    const onChange = o.onChange || (() => {});
    const W = model.width, H = model.height;
    const board = { ox: (W - 1) / 2, oz: (H - 1) / 2 };
    const groundY = (x, y) => NS.cells.surfaceY(model, Math.floor(x), Math.floor(y));
    const group = new THREE.Group();
    group.name = 'board3d:decals';
    let live = true;
    const own = [];   // per-board GPU objects (the mask, decal geometry and materials)
    const loaded = new Map();

    // The mask: R corner shading, G the road.
    const mask = S.maskGrid(model, { res: 8 });
    const data = new Uint8Array(mask.w * mask.h * 4);
    for (let i = 0; i < mask.ao.length; i++) {
      data[i * 4] = Math.round(mask.ao[i] * 255);
      data[i * 4 + 1] = Math.round(mask.path[i] * 255);
      data[i * 4 + 3] = 255;
    }
    const maskTex = new THREE.DataTexture(data, mask.w, mask.h, THREE.RGBAFormat);
    maskTex.magFilter = maskTex.minFilter = THREE.LinearFilter;
    maskTex.needsUpdate = true;
    own.push(maskTex);
    const maskRect = new THREE.Vector4(-W / 2, -H / 2, 1 / W, 1 / H);

    // Every batched surface gets the patch, ready for its painting.
    const uniformsOf = new Map();
    for (const key of Object.keys(S.UV)) {
      const m = M[key];
      if (!m) continue;
      const u = {
        b3Mask: { value: maskTex }, b3MaskRect: { value: maskRect },
        b3UvScale: { value: 1 }, b3Vary: { value: new THREE.Vector4() }, b3Lift: { value: 1 },
        b3Path: { value: null }, b3PathN: { value: null }, b3PathRot: { value: mask.pathTurn ? 1 : 0 },
      };
      uniformsOf.set(key, u);
      patch(m, u);
      if (GROUND.includes(key)) setDefine(m, 'B3_MASK', true);
    }
    if (theme === 'forest') setDefine(M.floor, 'B3_PATH_TINT', true);

    function paint(key, spec, e, pathEntry) {
      const m = M[key], u = uniformsOf.get(key);
      if (!m || !u || !live) return;
      m.map = e.map;
      m.color.setHex(spec.color || 0xffffff);
      u.b3UvScale.value = spec.uvScale;
      setDefine(m, 'B3_PAINTED', true);
      const v = spec.varyParams;
      setDefine(m, 'B3_VARY', Boolean(v));
      if (v) { u.b3Vary.value.set(v.offset[0], v.offset[1], v.rotate ? 1 : 0, v.sharp); u.b3Lift.value = v.lift; }
      if (normals && e.normal && spec.normal > 0) {
        m.normalMap = e.normal;
        m.normalScale.set(spec.normal, spec.normal);
      }
      if (pathEntry) {
        u.b3Path.value = pathEntry.map;
        setDefine(m, 'B3_PATH', true);
        setDefine(m, 'B3_PATH_TINT', false);
        if (m.normalMap && pathEntry.normal) { u.b3PathN.value = pathEntry.normal; setDefine(m, 'B3_PATH_N', true); }
      }
      m.needsUpdate = true;
    }

    const decals = S.scatterDecals(model, { key: o.key, spawns: o.spawns });
    const decalMats = new Map();
    function decalMaterial(type, e, opacity) {
      const m = new THREE.MeshStandardMaterial({
        map: e.map, transparent: true, opacity, depthWrite: false, roughness: type === 'puddle' ? 0.35 : 1,
        color: ((S.DECALS[theme] || {})[type] || {}).tint || 0xffffff,
        vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      });
      patch(m, { b3Mask: { value: maskTex }, b3MaskRect: { value: maskRect } });
      setDefine(m, 'B3_MASK', true);
      own.push(m);
      decalMats.set(type, m);
      return m;
    }
    function addDecals(type, e) {
      const list = decals.filter(d => d.type === type);
      if (!list.length || !live) return;
      const geo = decalGeometry(list, board, groundY);
      own.push(geo);
      const mesh = new THREE.Mesh(geo, decalMaterial(type, e, list[0].opacity));
      mesh.name = `board3d:decal-${type}`;
      // Under the light-shaft pools (-2), the move range and every mark.
      mesh.renderOrder = -3;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }

    // Scorch marks: one mesh, rebuilt per blast, the last few kept.
    const scorches = [];
    let scorchMesh = null;
    function rebuildScorch() {
      const e = loaded.get('decal-scorch');
      if (!e || !live) return;
      if (scorchMesh) { group.remove(scorchMesh); scorchMesh.geometry.dispose(); scorchMesh = null; }
      if (!scorches.length) return;
      const mat = decalMats.get('scorch') || decalMaterial('scorch', e, 0.8);
      scorchMesh = new THREE.Mesh(decalGeometry(scorches, board, groundY), mat);
      scorchMesh.name = 'board3d:scorch';
      scorchMesh.renderOrder = -3;
      scorchMesh.receiveShadow = true;
      group.add(scorchMesh);
    }

    // Swaps go one per frame: each new material variant compiles its shader
    // on the next draw, and several at once made one long stall on a
    // throttled phone profile.
    const swaps = [];
    let swapTimer = 0;
    function later(fn) {
      swaps.push(fn);
      if (!swapTimer) swapTimer = setTimeout(nextSwap, 0);
    }
    function nextSwap() {
      swapTimer = 0;
      if (!live) return;
      const fn = swaps.shift();
      if (!fn) return;
      fn();
      onChange();
      if (swaps.length) swapTimer = setTimeout(nextSwap, 90);
    }

    // The loads.
    const want = S.filesFor(theme);
    // A beat after the board is up: first paint goes first, and a board
    // replaced straight away (a page opening on one encounter and switching
    // to the one in its URL) never downloads its pictures.
    const settle = new Promise(r => setTimeout(r, 300));
    (o.files === false ? Promise.resolve(null) : settle.then(loadManifest)).then(list => {
      if (!live || !list) return;
      const opts = { size, normals, anisotropy: o.anisotropy };
      retain(`${theme}|${size}|${normals}`);
      // Only what this board draws: a map with no chasm never loads cliff rock.
      const used = o.used ? new Set(o.used) : null;
      const surfaces = Object.keys(S.SURFACES[theme] || {})
        .filter(key => !used || used.has(key))
        .map(key => ({ key, spec: S.surfaceFor(theme, key) }));
      const needed = new Set(surfaces.flatMap(s => [s.spec.file, s.spec.path].filter(Boolean)));
      if (M.pool && o.pool) needed.add(S.POOL_BED);
      for (const file of want) {
        if (!file.startsWith('decal-') && !needed.has(file)) continue;
        if (file.startsWith('decal-') && file !== 'decal-scorch' && !decals.some(d => `decal-${d.type}` === file)) continue;
        if (!list.has(file)) continue;
        entry(file, opts).then(e => {
          if (!e || !live) return;
          loaded.set(file, e);
          if (file.startsWith('decal-')) {
            if (file === 'decal-scorch') rebuildScorch();
            else addDecals(file.slice('decal-'.length), e);
          } else if (file === S.POOL_BED && M.pool) {
            M.pool.uniforms.bed.value = e.map;
            M.pool.uniforms.bedOn.value = 1;
          }
          // A surface paints once its file (and its road, if it has one) is in.
          for (const { key, spec } of surfaces) {
            if (spec.file !== file && spec.path !== file) continue;
            const base = loaded.get(spec.file);
            if (!base) continue;
            const road = spec.path ? loaded.get(spec.path) : null;
            if (spec.path && list.has(spec.path) && !road) continue;
            later(() => paint(key, spec, base, road));
          }
          later(() => {});
        });
      }
    });

    return {
      group,
      decals,
      mask,
      /** A scorch mark where a fire blast landed, centred at world (x, z). */
      scorch(x, z, radius) {
        const gx = x + board.ox + 0.5, gy = z + board.oz + 0.5;
        const c = model.at(Math.floor(gx), Math.floor(gy));
        if (!c || !['floor', 'rubble', 'overgrowth'].includes(c.kind)) return false;
        scorches.push({ x: gx, y: gy, size: Math.max(1.2, Math.min(4.5, radius * 1.6)), angle: Math.random() * Math.PI * 2, shade: 1 });
        while (scorches.length > 6) scorches.shift();
        rebuildScorch();
        onChange();
        return true;
      },
      clearScorch() { scorches.length = 0; rebuildScorch(); },
      stats() {
        let bytes = mask.w * mask.h * 4;
        for (const e of loaded.values()) bytes += e.bytes;
        return { size, normals, files: [...loaded.keys()], decals: decals.length, scorches: scorches.length, textureMB: +(bytes / 1048576).toFixed(1) };
      },
      dispose() {
        live = false;
        if (scorchMesh) scorchMesh.geometry.dispose();
        for (const x of own) x.dispose();
      },
    };
  }

  NS.painted = { attach, normalFrom, loadManifest };
})();

;
// --- board3d/see-through.js
/**
 * Scenery that stands in the way fades: a wall, a pillar or a tree between
 * the camera and the creature whose turn it is (or the one being targeted)
 * opens around that creature, and so does anything right in front of the lens.
 *
 *   const see = Board3D.seeThrough.create();
 *   see.patch(material, { solid: true, feet: true });    // once, per scenery material
 *   see.set(points, eye, solid, stands);     // every frame
 *   see.cut({ x, y, z })                     // 0..1, for what is not a mesh (flames)
 *
 * The board's scenery is merged into one mesh per material (kit.js `Batch`),
 * so a wall is not an object that could be given an opacity. Instead every
 * scenery material throws away its own pixels inside the opening: a cone from
 * the eye to the creature, so the opening is the same round window on the
 * screen wherever the obstacle stands. Its soft rim is dithered (a pixel is
 * drawn or not), which needs no transparency, no sorting and no extra draw
 * call -- what a phone can afford. Shadows are untouched: the wall is still
 * there, only not in the way.
 *
 * A solid thing keeps its lowest `STUB` tiles above the ground it stands on
 * (`seeBase`, a vertex attribute; a board all on one level has none, and WebGL
 * reads 0), with a lid drawn inside the wall at that height (build-map.js), so an opened wall reads as a wall cut down
 * rather than a gap, and the square it blocks stays plain to see.
 *
 * With `feet` a material also stays whole up to a stub above the feet of whoever it
 * would open for: seen from above, what is lower than their feet cannot hide them. It
 * keeps the deck of a bridge under the heroes on it, though all its stone is built up
 * from the river bed. (The plain board does without: its lids sit at the wall's own foot.)
 *
 * `cutAt` is the shader's rule in plain JavaScript, for the flames and for the tests
 * (`sim/test/board3d-see-through.test.ts`); keep the two in step.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});

  /** Openings at once. The first few (`set`'s `solid`) also open walls; every one opens the leaves. */
  const MAX = 24;
  /** How much of a wall, a pillar or a trunk always stays, in tiles. Bushes stay whole (`LEAF`). */
  const STUB = 0.2, LEAF = 0.95;
  /** Fully open to `inner` of the radius, closed by `outer`. */
  const RIM = { inner: 0.72, outer: 1.12 };
  /** How far in front of the creature a thing has to stand to be in its way, in tiles. */
  const FRONT = { from: 0.12, to: 0.42 };
  /**
   * Anything this near the eye goes too, whatever it hides, in tiles. Leaves go
   * from farther off, by a share of how far the camera stands from what it
   * looks at: a crown halfway to the scene fills the bottom of a low view. Leaves drawn as
   * copies (a tree's crown) go or stay as a whole, by where the tree stands: half a
   * tree speckled from side to side reads as a fault.
   */
  const LENS = { from: 1.2, to: 2.6, share: { from: 0.51, to: 0.54 }, crown: 1.2 };
  const lensAt = stands => ({ from: Math.max(LENS.from, LENS.share.from * (stands || 0)), to: Math.max(LENS.to, LENS.share.to * (stands || 0)) });

  const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

  /**
   * How far scenery at `p` is cut away, 0 (whole) to 1 (gone), for an eye at
   * `eye` and openings `points`: `{ x, y, z, r }`, the middle of what is to be seen
   * and the opening's radius in tiles there. A negative `r` is a patch of
   * ground that wide (an area being aimed) rather than an upright figure, so
   * what stands over its far side opens as well. For leaves, `stands` is how far
   * the eye is from what it looks at. A point's `foot` is the height its feet are at;
   * nothing up to a stub above that opens for it. `root` is what the nearness to the
   * lens goes by, if not the point itself.
   */
  function cutAt(p, eye, points, stands, root) {
    const lens = lensAt(stands);
    const vx = p.x - eye.x, vy = p.y - eye.y, vz = p.z - eye.z;
    const by = root ?? p;
    let cut = 1 - smooth(lens.from, lens.to, Math.hypot(by.x - eye.x, by.y - eye.y, by.z - eye.z));
    for (const c of points) {
      if (p.y <= (c.foot ?? -Infinity) + STUB) continue;
      const r = Math.max(0.001, Math.abs(c.r));
      const ax = c.x - eye.x, ay = c.y - eye.y, az = c.z - eye.z;
      const len = Math.max(0.001, Math.hypot(ax, ay, az));
      const t = (vx * ax + vy * ay + vz * az) / len;
      if (t <= 0) continue;
      const wide = Math.hypot(vx - ax / len * t, vy - ay / len * t, vz - az / len * t) * len / t / r;
      const flat = Math.max(0.001, Math.hypot(ax, az));
      const front = -((p.x - c.x) * ax + (p.z - c.z) * az) / flat + (c.r < 0 ? r : 0);
      cut = Math.max(cut, (1 - smooth(RIM.inner, RIM.outer, wide)) * smooth(FRONT.from, FRONT.to, front));
    }
    return cut;
  }

  const f = v => (Number.isInteger(v) ? `${v}.` : String(v));
  const GLSL = [
    'varying vec3 vSeeWorld, vSeeRoot; varying float vSeeBase;',
    `uniform vec4 b3See[${MAX}]; uniform float b3SeeFoot[${MAX}]; uniform int b3SeeN; uniform vec3 b3SeeEye; uniform vec2 b3SeeLens;`,
    'float b3Cut(vec3 p, vec3 root){',
    '  vec3 v = p - b3SeeEye;',
    '  float cut = 1. - smoothstep(b3SeeLens.x, b3SeeLens.y, length(root - b3SeeEye));',
    `  for (int i = 0; i < ${MAX}; i++) {`,
    '    if (i >= b3SeeN) break;',
    `    if (p.y <= b3SeeFoot[i] + ${f(STUB)}) continue;`,
    '    vec4 c = b3See[i]; float r = max(.001, abs(c.w));',
    '    vec3 a = c.xyz - b3SeeEye; float len = max(.001, length(a)); a /= len;',
    '    float t = dot(v, a);',
    '    if (t <= 0.) continue;',
    '    float wide = length(v - a * t) * len / t / r;',
    '    float front = -dot(p.xz - c.xz, a.xz) / max(.001, length(a.xz)) + (c.w < 0. ? r : 0.);',
    `    cut = max(cut, (1. - smoothstep(${f(RIM.inner)}, ${f(RIM.outer)}, wide)) * smoothstep(${f(FRONT.from)}, ${f(FRONT.to)}, front));`,
    '  }',
    '  return cut;',
    '}',
  ].join('\n');
  // Interleaved gradient noise: an even scatter with no visible grid.
  const DISCARD = floor => [
    `if (vSeeWorld.y > vSeeBase + ${f(floor)}) {`,
    '  float b3c = b3Cut(vSeeWorld, vSeeRoot);',
    '  if (b3c > .004 && b3c >= fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715))))) discard;',
    '}',
  ].join('\n');

  function create() {
    const see = Array.from({ length: MAX }, () => new THREE.Vector4());
    const foot = new Float32Array(MAX).fill(-1e3), none = new Float32Array(MAX).fill(-1e3);
    const eye = { value: new THREE.Vector3(0, 1e4, 0) };
    const lens = { solid: { value: new THREE.Vector2(LENS.from, LENS.to) }, leaf: { value: new THREE.Vector2(LENS.from, LENS.to) } };
    const count = { all: { value: 0 }, solid: { value: 0 } };
    let now = [], solids = [];

    /**
     * Let a material open. `solid` ones (walls, pillars, trunks, whatever hangs
     * on them) open only for the first points `set` is given; the leaves for all.
     * Runs after any patch the material already has (painted.js).
     */
    function patch(material, o) {
      const solid = Boolean(o && o.solid), feet = Boolean(o && o.feet);
      const before = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        before.call(material, shader, renderer);
        Object.assign(shader.uniforms, { b3See: { value: see }, b3SeeFoot: { value: feet ? foot : none }, b3SeeN: solid ? count.solid : count.all, b3SeeEye: eye, b3SeeLens: solid ? lens.solid : lens.leaf });
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vSeeWorld, vSeeRoot; varying float vSeeBase; attribute float seeBase;')
          .replace('#include <project_vertex>', [
            '#include <project_vertex>',
            'vec4 seeW = vec4(transformed, 1.0);',
            '#ifdef USE_INSTANCING',
            '  seeW = instanceMatrix * seeW;',
            '#endif',
            'vSeeWorld = (modelMatrix * seeW).xyz; vSeeRoot = vSeeWorld;',
            '#ifdef USE_INSTANCING',
            `  vSeeRoot = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz + vec3(0., ${f(LENS.crown)}, 0.);`,
            '#endif',
            'vSeeBase = seeBase;',
          ].join('\n'));
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${GLSL}`)
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${DISCARD(solid ? STUB : LEAF)}`);
      };
      // three.js shares programs by the text of `onBeforeCompile`, which is
      // the same here for every material: say what it wraps as well.
      const key = `see|${solid}|${before.toString()}`;
      material.customProgramCacheKey = () => key;
    }

    /** `points` as `cutAt` takes them, those that open walls first; `solid` says how many do. */
    function set(points, at, solid, stands) {
      const near = lensAt(stands);
      lens.leaf.value.set(near.from, near.to);
      now = points.slice(0, MAX);
      solids = now.slice(0, solid);
      now.forEach((p, i) => { see[i].set(p.x, p.y, p.z, p.r); foot[i] = p.foot ?? -1e3; });
      count.all.value = now.length;
      count.solid.value = solids.length;
      eye.value.set(at.x, at.y, at.z);
    }

    return { patch, set, cut: p => cutAt(p, eye.value, solids) };
  }

  /**
   * Who the walls open for, eased: `want(id, point)` every frame for each
   * that should be seen, then `step(dt)` for the points to open now. An
   * opening grows and closes with its radius over about a third of a
   * second, so a change of turn is an iris, not a blink.
   */
  function createWatch() {
    const held = new Map();
    let fresh = new Set();
    return {
      want(id, point) {
        const h = held.get(id) || { k: 0 };
        h.point = point;
        held.set(id, h);
        fresh.add(id);
      },
      step(dt, instant) {
        const out = [];
        let moving = false;
        for (const [id, h] of held) {
          const to = fresh.has(id) ? 1 : 0;
          h.k = instant ? to : to > h.k ? Math.min(1, h.k + dt / 0.3) : Math.max(0, h.k - dt / 0.3);
          if (h.k !== to) moving = true;
          if (h.k <= 0 && !to) { held.delete(id); continue; }
          const s = h.k * h.k * (3 - 2 * h.k);
          out.push({ ...h.point, r: h.point.r * s });
        }
        fresh = new Set();
        this.moving = moving;
        return out;
      },
      clear() { held.clear(); fresh.clear(); this.moving = false; },
      moving: false,
    };
  }

  NS.seeThrough = { MAX, STUB, LEAF, RIM, FRONT, LENS, GLSL, cutAt, create, createWatch };
})();

;
// --- board3d/build-map.js
/**
 * buildMap3D(mapJson, options) -> a finished HD-2D board for any map grid.
 *
 *   const board = Board3D.buildMap3D(map, { theme, anisotropy, lite, spot });
 *   scene.add(board.group);
 *   board.tileTopY(x, y)       where a token's feet go on cell (x, y)
 *   board.cellToWorld(x, y, fp)  a footprint's centre (origin cell x, y), as a THREE.Vector3
 *   board.worldToCell(wx, wz)  the cell under a world point, or null
 *   board.pickCell(ray)        the cell a THREE.Ray from the eye meets first, or null
 *   board.heightAt(x, y, wx, wz)  the height of cell (x, y)'s ground at a world point (stairs slope)
 *   board.update(dt, t)        water, banners, torch flicker, motes, light shafts
 *   board.setMode('day'|'dusk')  torches, water glint, motes (the stage owns the sky)
 *   board.setGridVisible(on)
 *   board.setShaftSpot(on)     the strongest window's real spotlight (High quality; `spot` builds it)
 *   board.scorch(x, z, r)      a scorch mark where a fire blast landed; board.clearScorch()
 *   board.textureStats()       the painted textures loaded so far, and their GPU memory
 *
 * Options: `textures: { size: 1024 | 512, normals }` picks the painted set
 * (painted.js; `false` keeps the procedural canvases), `onChange()` is
 * called whenever a painted texture or decal arrives (draw a frame).
 *   board.setSeeThrough(pts, eye, n, stands)  open the leaves in front of these points, and walls before the first n (see-through.js)
 *   board.dispose()            frees every geometry, material and texture
 *
 * Grid cells map 1:1 to world tiles: cell (x, y) is centred on world
 * (x - (W-1)/2, *, y - (H-1)/2), one unit square, so a renderer can place a
 * token by its grid position alone. What each cell becomes is decided in
 * cells.js (pure, unit-tested); this file only draws it, into merged
 * per-material buckets (kit.js) so a whole board is a couple of dozen draw
 * calls.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const C = NS.cells;
  const K = NS.kit;

  const GROUND = new Set(['floor', 'rubble', 'overgrowth', 'boulder', 'tree', 'tall', 'low']);
  /** Materials that never need to cast a shadow (flat, face-up surfaces). */
  const NO_SHADOW = ['floor', 'rubbleTop', 'mossTop', 'abyss', 'outerGround', 'coping', 'skylight'];

  /** Materials that open when they stand between the camera and the action. */
  const OPENS = ['wall', 'coping', 'rock', 'trunk', 'wood', 'metal', 'darkMetal', 'lamp', 'skylight', 'banner'];

  const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;

  /** Smooth value noise on the cell hash, for soft ground patches. */
  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const h = (a, b) => C.hash2(a * 1.7 + 13.1, b * 2.3 + 5.9);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
  }

  function buildMap3D(map, options) {
    const opts = options || {};
    // The painted outdoor look has a builder of its own (wilds.js).
    if (map && map.theme3d && map.theme3d.look === 'wilds' && NS.buildWilds) return NS.buildWilds(map, opts);
    if (map && map.theme3d && map.theme3d.look === 'vault' && NS.buildVault) return NS.buildVault(map, opts);
    const model = C.classify(map, { theme: opts.theme });
    const { width: W, height: H, theme, scenery } = model;
    const kit = NS.textures.createMaterials(theme, { anisotropy: opts.anisotropy });
    const M = kit.materials;
    const group = new THREE.Group();
    group.name = `board3d:${(map && map.key) || 'map'}`;

    const ox = (W - 1) / 2, oz = (H - 1) / 2;
    const wx = x => x - ox, wz = y => y - oz;
    const batch = new K.Batch();
    const leaves = new K.Instances();
    const tufts = new K.Instances();
    const cloth = new K.Cloth();
    const flamePositions = [];
    const lite = !!opts.lite;
    const forest = theme === 'forest';
    const LID = NS.seeThrough.STUB - 0.01;

    // ------------------------------------------------------ baked shading
    // Corner shading on the board's own ground is the mask's (surface.js
    // `maskGrid`, applied by painted.js); only the scenery bakes it here.
    /** Forest ground past the edge: soft warm patches of trodden earth among the grass. */
    function groundTint(gx, gy) {
      if (!forest) return [1, 1, 1];
      const n = noise(gx * 0.16, gy * 0.16) * 0.7 + noise(gx * 0.45, gy * 0.45) * 0.3;
      const s = smooth(0.52, 0.78, n);
      return [lerp(1, 1.32, s), lerp(1, 1.08, s), lerp(1, 0.72, s)];
    }
    const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

    // --------------------------------------------------------------- tops
    const water = [];
    for (const c of model.cells) {
      const x0 = wx(c.x) - 0.5, x1 = x0 + 1, z0 = wz(c.y) - 0.5, z1 = z0 + 1;
      if (c.kind === 'wall') {
        // Rampart tops are dressed coping; a ruin's top is broken masonry,
        // darker, so it never reads as a walkway.
        batch.base = c.base;
        if (c.style !== 'pillar') {
          const ruin = c.style === 'ruin';
          // Capstones run along the wall: on an east-west run the UVs turn a
          // quarter, so the painted coping's long stones follow it.
          const across = C.DIRS.filter(d => d.dx !== 0).some(d => { const n = model.at(c.x + d.dx, c.y); return n && n.kind === 'wall'; })
            && !C.DIRS.filter(d => d.dy !== 0).some(d => { const n = model.at(c.x, c.y + d.dy); return n && n.kind === 'wall'; });
          const uv = across ? [[z0, -x0], [z0, -x1], [z1, -x1], [z1, -x0]] : [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
          batch.quad(ruin ? 'wall' : 'coping', [[x0, c.top, z0], [x1, c.top, z0], [x1, c.top, z1], [x0, c.top, z1]], [0, 1, 0],
            uv, ruin ? 0.82 : 1);
          // The lid an opened wall shows (see-through.js), inside it and so never seen otherwise.
          const lid = c.base + LID;
          batch.quad('coping', [[x0, lid, z0], [x1, lid, z0], [x1, lid, z1], [x0, lid, z1]], [0, 1, 0], uv, 0.5);
        }
        batch.base = 0;
      } else if (GROUND.has(c.kind)) {
        const key = c.kind === 'rubble' ? 'rubbleTop' : c.kind === 'overgrowth' ? 'mossTop' : 'floor';
        // Continuous UVs: the painted stones run on across tile edges (the
        // repeat is broken in the shader, painted.js). The corner shading and
        // the forest road come from the board's mask texture, not from these
        // four corners; the vertices carry only a soft, continuous
        // brightness drift (a per-tile tint showed the grid through the paint).
        const corner = (gx, gy) => 0.95 + noise(gx * 0.37 + 3.1, gy * 0.37 - 1.7) * 0.1;
        batch.quad(key, [[x0, c.top, z0], [x1, c.top, z0], [x1, c.top, z1], [x0, c.top, z1]], [0, 1, 0],
          [[x0, z0], [x1, z0], [x1, z1], [x0, z1]],
          [corner(c.x, c.y), corner(c.x + 1, c.y), corner(c.x + 1, c.y + 1), corner(c.x, c.y + 1)]);
      } else if (c.stairs) {
        const s = c.stairs;
        batch.base = s.high;             // the camera never opens the way up
        if (s.high > s.low) K.stairs(batch, wx(c.x), wz(c.y), s, C.stepsOf(s));
        else batch.quad('coping', [[x0, s.low, z0], [x1, s.low, z0], [x1, s.low, z1], [x0, s.low, z1]], [0, 1, 0], [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], 1);
        batch.base = 0;
      } else if (c.kind === 'water') {
        water.push(c);
      } else if (c.kind === 'chasm') {
        batch.quad('abyss', [[x0, c.top, z0], [x1, c.top, z0], [x1, c.top, z1], [x0, c.top, z1]], [0, 1, 0],
          [[0, 0], [1, 0], [1, 1], [0, 1]], 1);
      }
    }

    // -------------------------------------------------------------- sides
    const EDGE = {
      n: (x0, x1, z0, z1) => ({ a: [x0, z0], b: [x1, z0], n: [0, 0, -1] }),
      e: (x0, x1, z0, z1) => ({ a: [x1, z0], b: [x1, z1], n: [1, 0, 0] }),
      s: (x0, x1, z0, z1) => ({ a: [x1, z1], b: [x0, z1], n: [0, 0, 1] }),
      w: (x0, x1, z0, z1) => ({ a: [x0, z1], b: [x0, z0], n: [-1, 0, 0] }),
    };
    const WALKABLE = new Set(['floor', 'rubble', 'overgrowth', 'boulder', 'tree', 'tall', 'low', 'stairs', 'water']);

    /** Emit a vertical face on the cell edge, from y0 to y1, subdivided if rocky. */
    function face(key, e, normal, y0, y1, shadeAt, rocky) {
      const along = Math.abs(normal[0]) > 0 ? 'z' : 'x';
      const uvS = key === 'foundation' ? 0.5 : key === 'cliff' ? 0.6 : 1;
      const u = p => (along === 'x' ? p[0] : p[1]) * (normal[0] + normal[2] > 0 ? 1 : -1) * uvS;
      if (!rocky) {
        batch.quad(key, [[e.a[0], y0, e.a[1]], [e.b[0], y0, e.b[1]], [e.b[0], y1, e.b[1]], [e.a[0], y1, e.a[1]]], normal,
          [[u(e.a), y0 * uvS], [u(e.b), y0 * uvS], [u(e.b), y1 * uvS], [u(e.a), y1 * uvS]],
          [shadeAt(y0), shadeAt(y0), shadeAt(y1), shadeAt(y1)]);
        return;
      }
      // Rock: three columns of vertices, the middle one pushed in and out by
      // a hash, rows every ~0.55 units; the top row stays on the rim.
      const rows = Math.max(1, Math.ceil((y1 - y0) / 0.55));
      const mid = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
      const pt = (col, row) => {
        const y = lerp(y0, y1, row / rows);
        const base = col === 0 ? e.a : col === 2 ? e.b : mid;
        let off = 0;
        if (col === 1 && row < rows) off = (C.hash2(mid[0] * 7.3 + row, mid[1] * 5.1 - row) - 0.5) * 0.22;
        return [base[0] + normal[0] * off, y, base[1] + normal[2] * off];
      };
      for (let r = 0; r < rows; r++) for (let col = 0; col < 2; col++) {
        const p0 = pt(col, r), p1 = pt(col + 1, r), p2 = pt(col + 1, r + 1), p3 = pt(col, r + 1);
        const uu = p => (along === 'x' ? p[0] : p[2]) * (normal[0] + normal[2] > 0 ? 1 : -1) * uvS;
        batch.quad(key, [p0, p1, p2, p3], normal,
          [[uu(p0), p0[1] * uvS], [uu(p1), p1[1] * uvS], [uu(p2), p2[1] * uvS], [uu(p3), p3[1] * uvS]],
          [shadeAt(p0[1]), shadeAt(p1[1]), shadeAt(p2[1]), shadeAt(p3[1])]);
      }
    }

    const outsideDrop = model.outsideY;
    for (const c of model.cells) {
      if (c.style === 'pillar') continue;
      const x0 = wx(c.x) - 0.5, x1 = x0 + 1, z0 = wz(c.y) - 0.5, z1 = z0 + 1;
      for (const f of C.exposedSides(model, c.x, c.y)) {
        const e = EDGE[f.dir](x0, x1, z0, z1);
        const normal = f.inward ? e.n.map(v => -v) : e.n;
        const edge = f.inward ? { a: e.b, b: e.a } : e;
        // Above the floor: wall masonry, darkened at its foot where it meets walkable ground.
        if (f.top > 0) {
          const lo = Math.max(0, f.bottom);
          const ao = WALKABLE.has(f.neighbour);
          const shadeAt = y => (ao ? 0.58 + 0.42 * Math.min(1, (y - lo) / 0.9) : 1);
          if (c.kind !== 'wall') {
            // Raised ground: a masonry terrace with a lip of coping, or a bank of rock.
            batch.base = c.base;
            const rock = model.ledges === 'rock';
            face(rock ? 'cliff' : 'wall', edge, normal, lo, f.top, y => 0.55 + 0.45 * Math.min(1, (y - lo) / Math.max(0.5, f.top - lo)), rock);
            if (!rock && !f.inward && !c.stairs && c.kind !== 'water') K.stringCourse(batch, wx(c.x), wz(c.y), f.top + 0.004, [f.dir], 'coping');
            batch.base = 0;
          } else {
          batch.base = c.base;
          // A window bay's room side has its opening cut in it (cells.js `light`).
          if (c.window && f.dir === c.window.face && !f.inward && lo === 0) K.windowFace(batch, wx(c.x), wz(c.y), f.dir, f.top, c.window.dims, shadeAt);
          else face('wall', edge, normal, lo, f.top, shadeAt, false);
          batch.base = 0;
          }
        }
        // Below the floor: the drop -- foundation into the sea or the void,
        // rock into a chasm or down to a pool.
        if (f.bottom < 0) {
          const hi = Math.min(0, f.top);
          const toOutside = f.neighbour === 'outside' && !f.inward;
          if (toOutside) {
            const floorShade = scenery === 'void' ? 0.06 : 0.5;
            face('foundation', edge, normal, f.bottom, hi, y => lerp(floorShade, 1, smooth(outsideDrop, 0, y)), false);
          } else {
            const deep = f.neighbour === 'chasm' || c.kind === 'chasm';
            const depth = deep ? C.Y.chasmFloor : C.Y.water - 0.3;
            face('cliff', edge, normal, f.bottom, hi, y => lerp(deep ? 0.04 : 0.55, 0.95, smooth(depth, 0, y)), deep);
          }
        }
      }
    }

    // --------------------------------------------------- wall ornament
    const outerSides = c => C.DIRS.filter(d => !model.at(c.x + d.dx, c.y + d.dy)).map(d => d.name);
    const openSides = c => C.DIRS.filter(d => {
      const n = model.at(c.x + d.dx, c.y + d.dy);
      return !n || n.top < c.top - 0.3;
    }).map(d => d.name);

    for (const c of model.cells) {
      if (c.kind !== 'wall' || c.style === 'pillar') continue;
      const cx = wx(c.x), cz = wz(c.y);
      const seed = c.x * 31 + c.y * 17;
      batch.base = c.base;
      if (theme === 'fortress' && (c.style === 'rampart' || c.style === 'tower')) {
        const outer = outerSides(c);
        K.battlements(batch, cx, cz, c.top, outer, { merlon: c.style === 'tower' ? 0.32 : 0.26 });
        K.stringCourse(batch, cx, cz, c.top - 0.02, openSides(c), 'coping');
        if (scenery === 'sea' && outer.length) {
          // A band where the rampart meets its foundation hides the seam.
          K.stringCourse(batch, cx, cz, 0.04, outer, 'coping');
          // Buttresses down the sea face, every few cells (outside the grid).
          const along = c.y === 0 || c.y === H - 1 ? c.x : c.y;
          if (outer.length === 1 && along % 4 === 2) {
            const [sx, sz] = K.SIDE[outer[0]];
            const px = cx + sx * 0.5, pz = cz + sz * 0.5;
            const ax = sx === 0 ? 0.26 : 0, az = sz === 0 ? 0.26 : 0;
            K.box(batch, 'foundation', Math.min(px, px + sx * 0.3) - ax, outsideDrop, Math.min(pz, pz + sz * 0.3) - az,
              Math.max(px, px + sx * 0.3) + ax, 0.02, Math.max(pz, pz + sz * 0.3) + az, { skip: ['bottom'], topKey: 'coping', uvScale: 0.5, shade: [0.5, 1] });
          }
        }
      } else if (c.style === 'rampart' || c.style === 'tower') {
        // Dungeon hall walls: a coping band and a plinth where they meet the floor.
        K.stringCourse(batch, cx, cz, c.top - 0.02, openSides(c), 'coping');
        for (const d of C.DIRS) {
          const n = model.at(c.x + d.dx, c.y + d.dy);
          if (n && WALKABLE.has(n.kind)) K.stringCourse(batch, cx, cz, n.base + 0.14, [d.name], 'coping');
        }
      } else {
        K.ruinTop(batch, cx, cz, c.top, seed);
        if (forest) K.tufts(tufts.on(c.base), cx, cz, 3, 0.7, seed, 0.8);
      }
    }
    batch.on(0); tufts.on(0);
    for (const p of model.pillars) {
      K.pillar(batch.on(p.base), wx(p.x) - 0.5, wz(p.y) - 0.5, wx(p.x + p.w - 1) + 0.5, wz(p.y + p.h - 1) + 0.5, p.top - p.base);
      // A pillar on a ledge runs down to the lowest ground beside it.
      const foot = Math.min(...model.cells.filter(c => c.x >= p.x - 1 && c.x <= p.x + p.w && c.y >= p.y - 1 && c.y <= p.y + p.h && c.kind !== 'wall').map(c => c.top), p.base);
      batch.lift = 0;
      if (foot < p.base) K.box(batch, foot < C.Y.water ? 'cliff' : 'wall', wx(p.x) - 0.5, foot, wz(p.y) - 0.5, wx(p.x + p.w - 1) + 0.5, p.base, wz(p.y + p.h - 1) + 0.5, { skip: ['bottom', 'top'], shade: [foot < C.Y.water ? 0.1 : 0.6, 1] });
    }

    // -------------------------------------------------------------- props
    let treeCount = model.cells.filter(c => c.kind === 'tree').length;
    const treeLeaves = lite || treeCount > 160 ? 34 : 56;
    for (const c of model.cells) {
      const cx = wx(c.x), cz = wz(c.y), seed = c.x * 131 + c.y * 71 + 1;
      batch.on(c.base); leaves.on(c.base); tufts.on(c.base);
      if (c.kind === 'boulder') K.boulder(batch, cx, cz, seed);
      else if (c.kind === 'tall' || c.kind === 'low') K.block(batch, cx, cz, seed, model.blocks, c.kind === 'tall');
      else if (c.kind === 'tree') {
        const j = 0.12;
        K.tree(batch, leaves, cx + (C.hash2(c.x, c.y + 2) - 0.5) * j, cz + (C.hash2(c.x + 5, c.y) - 0.5) * j, seed,
          { leaves: treeLeaves, cardScale: treeLeaves < 56 ? 1.2 : 1 });
      } else if (c.kind === 'rubble') K.rubble(batch, cx, cz, seed);
      else if (c.kind === 'overgrowth') K.overgrowth(leaves, tufts, cx, cz, seed);
      else if (c.kind === 'floor' && forest && C.hash2(c.x + 0.5, c.y + 8.5) > 0.72) {
        K.tufts(tufts, cx, cz, 2, 0.8, seed, 0.6);
      }
    }
    batch.on(0); leaves.on(0); tufts.on(0);

    // ----------------------------------------------------------- dressing
    const pillarOf = t => model.pillars.find(p => t.x >= p.x && t.x < p.x + p.w && t.y >= p.y && t.y < p.y + p.h);
    for (const t of model.dressing.torches) {
      const c = model.at(t.x, t.y);
      const p = pillarOf(t);
      const first = flamePositions.length;
      batch.on(c.base);
      if (p) {
        // A sconce on the pillar's south shaft face, centred on the pillar.
        const px = (wx(p.x) + wx(p.x + p.w - 1)) / 2;
        const faceZ = wz(p.y + p.h - 1) + 0.5 - 0.1;
        K.torch(batch, flamePositions, px, faceZ - 0.5, Math.min(p.top - p.base, 1.6), 's', true);
      } else if (theme === 'dungeon') {
        K.torch(batch, flamePositions, wx(c.x), wz(c.y), c.top - c.base, t.face, true);
      } else {
        K.torch(batch, flamePositions, wx(c.x), wz(c.y), c.top - c.base, t.face, false);
      }
      for (const f of flamePositions.slice(first)) f[1] += c.base;
    }
    batch.on(0);
    for (const b of model.dressing.banners) {
      const c = model.at(b.x, b.y);
      batch.base = c.base;
      cloth.add(batch, wx(c.x), wz(c.y), c.top, b.face);
    }
    batch.base = 0;

    // ------------------------------------------------------------ scenery
    let sea = null;
    if (scenery === 'sea') {
      // A frame of sea around the board's footprint, not a sheet under it:
      // a chasm drops below sea level, and must show its dark floor.
      const far = 150, hx = W / 2, hz = H / 2;
      const pos = [];
      for (const [x0, z0, x1, z1] of [[-far, -far, far, -hz], [-far, hz, far, far], [-far, -hz, -hx, hz], [hx, -hz, far, hz]]) {
        pos.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x0, 0, z0, x1, 0, z1, x1, 0, z0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('bank', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 4).fill(0), 4));
      geo.setAttribute('cellUv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2));
      sea = new THREE.Mesh(geo, M.sea);
      sea.position.y = C.Y.sea;
      sea.name = 'board3d:sea';
      kit.waterUniforms.boardHalf.value.set(W / 2, H / 2);
    } else if (scenery === 'forest') {
      // Level forest floor past the edge, darkening away from the board, and
      // a tree line thickening with distance. Nothing here is on the grid.
      // The ground steps down in brightness right at the grid edge, so the
      // playable area stays legible among trees that are only scenery.
      // Where the board's edge is raised, the land outside comes up to meet it and
      // falls away over a few tiles, so a hill does not end like a cut cake.
      const R = 9;
      const rim = (gx, gy) => {
        const x = Math.max(0, Math.min(W, gx)), y = Math.max(0, Math.min(H, gy));
        let low = Infinity;
        for (const cx of [Math.ceil(x) - 1, Math.floor(x)]) for (const cy of [Math.ceil(y) - 1, Math.floor(y)]) {
          const c = model.at(Math.max(0, Math.min(W - 1, cx)), Math.max(0, Math.min(H - 1, cy)));
          low = Math.min(low, c.kind === 'chasm' ? 0 : c.stairs ? c.stairs.low : c.base);
        }
        return low * (1 - smooth(0.5, 7, Math.hypot(gx - x, gy - y)));
      };
      const shadeOut = (gx, gy) => {
        const dx = Math.max(0, -gx, gx - W), dy = Math.max(0, -gy, gy - H);
        const d = Math.hypot(dx, dy);
        const k = lerp(0.74, 0.5, smooth(0, R, d));
        return [groundTint(gx, gy)[0] * k * 0.95, groundTint(gx, gy)[1] * k, groundTint(gx, gy)[2] * k * 1.02];
      };
      for (let gy = -R; gy < H + R; gy++) for (let gx = -R; gx < W + R; gx++) {
        if (gx >= 0 && gy >= 0 && gx < W && gy < H) continue;
        const x0 = gx - ox - 0.5, z0 = gy - oz - 0.5;
        batch.quad('outerGround', [[x0, rim(gx, gy), z0], [x0 + 1, rim(gx + 1, gy), z0], [x0 + 1, rim(gx + 1, gy + 1), z0 + 1], [x0, rim(gx, gy + 1), z0 + 1]], [0, 1, 0],
          [[x0, z0], [x0 + 1, z0], [x0 + 1, z0 + 1], [x0, z0 + 1]],
          [shadeOut(gx, gy), shadeOut(gx + 1, gy), shadeOut(gx + 1, gy + 1), shadeOut(gx, gy + 1)]);
      }
      // A wide dark apron beyond, so the horizon is ground rather than sky.
      const far = 80, X0 = -ox - 0.5 - R, X1 = W - ox - 0.5 + R, Z0 = -oz - 0.5 - R, Z1 = H - oz - 0.5 + R;
      const dark = mul([1, 1, 1], 0.55);
      for (const [a, b, c2, d] of [
        [[X0 - far, Z0 - far], [X1 + far, Z0 - far], [X1 + far, Z0], [X0 - far, Z0]],
        [[X0 - far, Z1], [X1 + far, Z1], [X1 + far, Z1 + far], [X0 - far, Z1 + far]],
        [[X0 - far, Z0], [X0, Z0], [X0, Z1], [X0 - far, Z1]],
        [[X1, Z0], [X1 + far, Z0], [X1 + far, Z1], [X1, Z1]],
      ]) {
        batch.quad('outerGround', [[a[0], 0, a[1]], [b[0], 0, b[1]], [c2[0], 0, c2[1]], [d[0], 0, d[1]]], [0, 1, 0],
          [a, b, c2, d], dark);
      }
      // Trees stand back at least three tiles: a canopy nearer than that
      // would hide the board's edge rows from a camera on that side. Grass
      // fills the gap -- not bushes, which would pass for the grid's own
      // undergrowth (difficult terrain) just past the edge.
      // Sparse, and thinning toward the board: a solid wall of canopy made
      // the whole map read as forest and swallowed the tokens at its edge.
      const step = 1.6;
      for (let gz = -R; gz < H + R; gz += step) for (let gx = -R; gx < W + R; gx += step) {
        const jx = gx + (C.hash2(gx * 3.1, gz * 1.7) - 0.5) * step, jz = gz + (C.hash2(gx * 1.3, gz * 2.9) - 0.5) * step;
        const dx = Math.max(0, -jx, jx - W), dz = Math.max(0, -jz, jz - H);
        const d = Math.hypot(dx, dz);
        if (d < 0.8 || d > R - 1) continue;
        const roll = C.hash2(jx * 7.7, jz * 3.3);
        const wx0 = jx - ox - 0.5, wz0 = jz - oz - 0.5;
        const land = rim(jx, jz);
        batch.on(land); leaves.on(land); tufts.on(land);
        if (d < 3.2) {
          if (roll < 0.35) K.tufts(tufts, wx0, wz0, 5, 1.2, Math.floor(jx * 17 + jz * 5), 0.8);
          continue;
        }
        if (roll > (d < 5 ? 0.28 : 0.45)) continue;
        K.tree(batch, leaves, wx0, wz0, Math.floor(jx * 13 + jz * 7),
          { leaves: 28, cardScale: 1.35, lite: true, scale: 0.95 + C.hash2(jx, jz) * 0.45, tint: [0.66, 0.74, 0.72] });
        treeCount++;
      }
      batch.on(0); leaves.on(0); tufts.on(0);
    }

    // -------------------------------------------------------------- water
    let pool = null;
    if (water.length) {
      // Per cell: which sides are land (the shader's foam and shallows run
      // along those), and a cell-local 0..1 position to measure from.
      const pos = [], nor = [], bank = [], cellUv = [];
      const land = (x, y) => { const c = model.at(x, y); return !c || c.kind !== 'water' ? 1 : 0; };
      for (const c of water) {
        const x0 = wx(c.x) - 0.5, z0 = wz(c.y) - 0.5, y = c.top;
        const sides = [land(c.x, c.y - 1), land(c.x + 1, c.y), land(c.x, c.y + 1), land(c.x - 1, c.y)];
        const P = [[x0, z0, 0, 0], [x0, z0 + 1, 0, 1], [x0 + 1, z0 + 1, 1, 1], [x0 + 1, z0, 1, 0]];
        for (const i of [0, 1, 2, 0, 2, 3]) {
          pos.push(P[i][0], y, P[i][1]);
          nor.push(0, 1, 0);
          bank.push(...sides);
          cellUv.push(P[i][2], P[i][3]);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('bank', new THREE.Float32BufferAttribute(bank, 4));
      geo.setAttribute('cellUv', new THREE.Float32BufferAttribute(cellUv, 2));
      pool = new THREE.Mesh(geo, M.pool);
      pool.name = 'board3d:pool';
    }

    // --------------------------------------------------------------- grid
    const gridPos = [];
    const lineY = (a, b) => {
      const ys = [a, b].filter(c => c && c.kind !== 'wall').map(c => C.surfaceY(model, c.x, c.y));
      return ys.length ? Math.max(...ys) + 0.014 : null;
    };
    for (let y = 0; y <= H; y++) for (let x = 0; x < W; x++) {
      const h = lineY(model.at(x, y - 1), model.at(x, y));
      if (h !== null) gridPos.push(x - ox - 0.5, h, y - oz - 0.5, x - ox + 0.5, h, y - oz - 0.5);
    }
    for (let x = 0; x <= W; x++) for (let y = 0; y < H; y++) {
      const h = lineY(model.at(x - 1, y), model.at(x, y));
      if (h !== null) gridPos.push(x - ox - 0.5, h, y - oz - 0.5, x - ox - 0.5, h, y - oz + 0.5);
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPos, 3));
    const gridLines = new THREE.LineSegments(gridGeo, M.grid);
    gridLines.name = 'board3d:grid';
    gridLines.visible = false;

    // ----------------------------------------------------------- assemble
    for (const mesh of batch.build(M, NO_SHADOW)) group.add(mesh);
    const leafGeo = new THREE.PlaneGeometry(0.75, 0.7);
    const leafMesh = leaves.build(leafGeo, M.leaf);
    if (leafMesh) { leafMesh.name = 'board3d:leaves'; group.add(leafMesh); }
    const tuftGeo = new THREE.PlaneGeometry(0.22, 0.25).translate(0, 0.125, 0);
    const tuftMesh = tufts.build(tuftGeo, M.tuft);
    if (tuftMesh) { tuftMesh.name = 'board3d:tufts'; tuftMesh.castShadow = false; group.add(tuftMesh); }
    const clothMesh = cloth.build(M.banner);
    if (clothMesh) group.add(clothMesh);
    if (sea) group.add(sea);
    if (pool) group.add(pool);
    group.add(gridLines);

    // The painted surfaces, decals and corner shading (painted.js): the mask
    // at once, the pictures as they load, each swapped in over its procedural
    // stand-in. `textures: false` keeps the board procedural.
    const tx = opts.textures === false ? null : (opts.textures || {});
    const painted = NS.painted.attach(kit, model, {
      key: (map && map.key) || 'map', spawns: map && map.spawns, anisotropy: opts.anisotropy,
      size: tx ? tx.size : 1024, normals: tx ? tx.normals !== false : false, files: Boolean(tx),
      used: [...batch.buckets.keys()], pool: Boolean(pool),
      onChange: opts.onChange,
    });
    group.add(painted.group);

    // Flames: a sprite each; the most spread-out few also carry a point light.
    const torches = [];
    const litSet = new Set(C.pickLit(flamePositions.map((p, i) => ({ x: p[0], y: p[2], i })), model.dressing.lights).map(t => t.i));
    flamePositions.forEach((p, i) => {
      const flame = new THREE.Sprite(M.flame.clone());
      flame.position.set(p[0], p[1], p[2]);
      flame.scale.set(0.24, 0.44, 1);
      group.add(flame);
      let light = null;
      if (litSet.has(i)) {
        light = new THREE.PointLight(0xffa449, 1, 3.6, 2);
        light.position.set(p[0], p[1] + 0.05, p[2]);
        group.add(light);
      }
      torches.push({ flame, light, phase: i * 2.4 });
    });

    // Motes: dust by day, fireflies at dusk (embers in a dungeon).
    const MOTES = 80;
    const motePos = new Float32Array(MOTES * 3), motePhase = new Float32Array(MOTES);
    const mr = NS.textures.rand(4242);
    for (let i = 0; i < MOTES; i++) {
      motePos[i * 3] = (mr() - 0.5) * W; motePos[i * 3 + 1] = 0.3 + mr() * 2.4; motePos[i * 3 + 2] = (mr() - 0.5) * H;
      motePhase[i] = mr() * Math.PI * 2;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = M.particle;
    const motes = new THREE.Points(moteGeo, moteMat);
    motes.name = 'board3d:motes';
    group.add(motes);

    // Light shafts: window beams in a dungeon, sun through a forest canopy
    // (shafts.js; three draw calls, plus a real spotlight on High).
    const shafts = NS.createShafts(model.shafts, { lite, spot: Boolean(opts.spot) });
    group.add(shafts.group);

    // ------------------------------------------------------- see-through
    // What stands between the camera and the action opens (see-through.js).
    // Last, over the painted surfaces' own shader patch.
    const see = NS.seeThrough.create();
    for (const key of OPENS) see.patch(M[key], { solid: true });
    see.patch(M.leaf);
    const setSeeThrough = see.set;

    // ----------------------------------------------------------- runtime
    const state = { mode: 'day', time: 0 };
    const TORCH = {
      fortress: { day: 0.15, dusk: 1.9 }, forest: { day: 0.15, dusk: 1.9 }, dungeon: { day: 1.4, dusk: 2.3 },
    }[theme];

    function setMode(mode) {
      state.mode = mode === 'dusk' ? 'dusk' : 'day';
      const day = state.mode === 'day';
      kit.waterUniforms.day.value = day ? 1 : 0;
      const kind = day ? 'dust' : theme === 'dungeon' ? 'embers' : 'fireflies';
      if (kind === 'dust') { moteMat.color.setHex(0xfff6df); moteMat.size = 2.2; moteMat.opacity = 0.5; }
      else if (kind === 'embers') { moteMat.color.setHex(0xffa04a); moteMat.size = 2.6; moteMat.opacity = 0.8; }
      else { moteMat.color.setHex(0xd7ff6b); moteMat.size = 3.4; moteMat.opacity = 0.85; }
      // Window panes: warm daylight; at dusk a dim moonlit blue, and no beams.
      M.skylight.color.setHex(day ? 0xfff1d6 : 0x3c4866);
      shafts.setMode(state.mode);
      update(0);
    }

    function update(dt) {
      state.time += dt;
      const t = state.time;
      kit.waterUniforms.time.value = t;
      cloth.update(t);
      shafts.update(t);
      const day = state.mode === 'day';
      for (const torch of torches) {
        const flicker = 0.9 + 0.08 * Math.sin(t * 11 + torch.phase) + 0.04 * Math.sin(t * 23 + torch.phase * 0.7);
        if (torch.light) torch.light.intensity = TORCH[state.mode] * flicker;
        torch.flame.material.opacity = (day && theme !== 'dungeon' ? 0.5 : 0.95) * (1 - see.cut(torch.flame.position));
        torch.flame.scale.y = 0.44 * flicker;
      }
      const p = moteGeo.attributes.position.array;
      for (let i = 0; i < MOTES; i++) {
        const ph = motePhase[i];
        p[i * 3] += Math.sin(t * 0.3 + ph) * 0.0016;
        p[i * 3 + 1] += Math.sin(t * 0.6 + ph) * 0.0009 + 0.00035;
        p[i * 3 + 2] += Math.cos(t * 0.25 + ph) * 0.0016;
        if (p[i * 3 + 1] > 2.8) p[i * 3 + 1] = 0.2;
      }
      moteGeo.attributes.position.needsUpdate = true;
    }

    function tileTopY(x, y) { return C.surfaceY(model, Math.round(x), Math.round(y)); }
    function heightAt(x, y, px, pz) { return C.heightIn(model, x, y, px + ox + 0.5 - x, pz + oz + 0.5 - y); }
    const pickCell = ray => C.pickCell(model, ray.origin, ray.direction);
    /** A token's anchor: the centre of its footprint, whose origin cell is (x, y), on the ground. */
    function cellToWorld(x, y, footprint) {
      const k = ((footprint || 1) - 1) / 2;
      return new THREE.Vector3(wx(x) + k, tileTopY(x, y), wz(y) + k);
    }
    function worldToCell(px, pz) {
      const x = Math.floor(px + ox + 0.5), y = Math.floor(pz + oz + 0.5);
      return model.at(x, y) ? { x, y } : null;
    }

    function dispose() {
      group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.isSprite) o.material.dispose(); });
      shafts.dispose();
      painted.dispose();
      kit.dispose();
      if (group.parent) group.parent.remove(group);
    }

    let meshes = 0, triangles = 0;
    group.traverse(o => {
      if (!o.isMesh && !o.isLineSegments && !o.isPoints && !o.isSprite) return;
      meshes++;
      if (o.geometry && o.geometry.attributes.position) {
        const n = o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count;
        triangles += (n / 3) * (o.isInstancedMesh ? o.count : 1);
      }
    });

    setMode('day');
    return {
      group, model, theme, scenery, width: W, height: H,
      bounds: { w: W, h: H, yMin: 0, yMax: 1.2 + Math.max(0, ...model.cells.map(c => (c.kind === 'wall' ? 0 : c.base))) },
      tileTopY, heightAt, cellToWorld, worldToCell, pickCell,
      update, setMode, setSeeThrough,
      setGridVisible(on) { gridLines.visible = !!on; },
      setShaftSpot: shafts.setSpot,
      scorch: painted.scorch,
      clearScorch: painted.clearScorch,
      textureStats: painted.stats,
      shadowTexture: kit.shadowTexture,
      stats: {
        objects: meshes, triangles: Math.round(triangles), trees: treeCount, torches: torches.length, lights: litSet.size,
        windows: model.windows.length, shafts: shafts.stats,
      },
      warnings: model.warnings,
      dispose,
    };
  }

  NS.buildMap3D = buildMap3D;
})();

;
// --- board3d/wilds-kit.js
/**
 * The painted look of the outdoor maps (docs/MAP-ART-PLAN.md): the paint, the
 * ink, and the shapes `wilds.js` builds a map from.
 *
 * Light falls in soft painted steps, warm in the sun and cool in the shade.
 * Rock, timber and stone carry a thin brown line, as the heroes do; leaves,
 * grass and water have none. Everything here is made in code.
 *
 *   const kit = Board3D.wildsKit.create({ see, group, rim });
 *   kit.many(geometry, material, matrices, { ink, cast, keep })   place copies of a shape
 *   kit.flush()                    join the still ones into one mesh a material, and one of ink
 *
 * `see` is see-through.js's opener: whatever is painted with `open` gives way
 * where it stands between the camera and the action.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  /** What comes no higher than this over its ground hides a figure's legs at most, in tiles. */
  const LOW = 1.05;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const h2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    let f = x - i, g = y - j;
    f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g);
    return (h2(i, j) * (1 - f) + h2(i + 1, j) * f) * (1 - g) + (h2(i, j + 1) * (1 - f) + h2(i + 1, j + 1) * f) * g;
  }
  const seeded = s => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const lin = h => new THREE.Color(h).convertSRGBToLinear();
  const rgb = h => { const c = lin(h); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };
  /** A place: turned about y, then leant (x) and rolled (z). */
  function place(x, y, z, turn = 0, size = 1, lean = 0, roll = 0) {
    const s = Array.isArray(size) ? size : [size, size, size];
    return new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, turn, roll, 'YXZ')), V(...s));
  }

  const INK = 0x4a3426, HAZE = 0xb4d2d6;
  const LIGHT = { day: [[1.66, 1.46, 1.10], [0.50, 0.62, 0.74]], dusk: [[1.30, 0.80, 0.52], [0.30, 0.32, 0.56]] };

  const LIB = `
    float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float nse(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hsh(i),hsh(i+vec2(1.,0.)),f.x),mix(hsh(i+vec2(0.,1.)),hsh(i+1.),f.x),f.y); }
    float dabs(vec2 p){ return nse(p) * .55 + nse(p * vec2(2.3, 2.9) + 5.) * .3 + nse(p * 6.1) * .15; }
    vec3 cells(vec2 p){ vec2 i = floor(p), f = fract(p); float a = 9., b = 9.; vec2 who = vec2(0.); for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 g = vec2(float(x), float(y)), o = vec2(hsh(i + g), hsh(i + g + 41.)) * .8 + .1; float d = length(g + o - f); if (d < a) { b = a; a = d; who = i + g; } else if (d < b) b = d; } return vec3(a, b - a, hsh(who + 3.)); }`;
  /** The meadow's colour at a place, the same for the ground and for the grass on it; and the gusts that cross it. */
  const fieldOf = ([a, b, c]) => `
    vec3 field(vec2 p){ float big = nse(p * .22 + 2.), mid = nse(p * .75), f = big * .65 + mid * .35; vec3 c = mix(${rgb(a)}, ${rgb(b)}, smoothstep(.22, .52, f)); return mix(c, ${rgb(c)}, smoothstep(.50, .80, f) * .85); }
    float gustAt(vec2 p, float t){ vec2 q = p - vec2(t * 1.5, t * .5); float a = nse(q * vec2(.34, .20)), b = nse(q * vec2(.9, .5) + 7.); return smoothstep(.44, .74, a * .72 + b * .28); }`;

  /** Dark, middle and light of the grass: a river meadow, or a dry mountain side. */
  const LANDS = { meadow: [0x55803c, 0x7da045, 0xa9b956], highland: [0x66793f, 0x96984b, 0xc4b468], deepwood: [0x3f6b3a, 0x64883f, 0x93a04c] };

  // ------------------------------------------------------------- shapes
  /** A block with softened edges, standing on y = 0. `per` pictures to a unit. */
  function block(w, h, d, bevel, per = 0.6) {
    const s = new THREE.Shape(), a = w / 2 - bevel, b = d / 2 - bevel;
    s.moveTo(-a, -b); s.lineTo(a, -b); s.lineTo(a, b); s.lineTo(-a, b); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1 });
    g.rotateX(-Math.PI / 2); g.translate(0, bevel, 0); g.computeVertexNormals();
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i));
      if (y > x && y > z) uv.setXY(i, p.getX(i) * per, p.getZ(i) * per);
      else if (x > z) uv.setXY(i, p.getZ(i) * per, p.getY(i) * per);
      else uv.setXY(i, p.getX(i) * per, p.getY(i) * per);
    }
    return g;
  }

  function merge(list) {
    const out = new THREE.BufferGeometry();
    for (const n of Object.keys(list[0].attributes)) {
      const all = [];
      for (const g of list) for (const v of g.attributes[n].array) all.push(v);
      out.setAttribute(n, new THREE.Float32BufferAttribute(all, list[0].attributes[n].itemSize));
    }
    return out;
  }

  /**
   * A solid cut out by planes `[[normal, distance], ...]`: a rock. Each face
   * gets a rim (`edge` 1 at the corners) for the light to catch, and a `tone`.
   */
  function solid(cuts, seed = 0) {
    const planes = cuts.map(([n, d]) => ({ n: V(...n).normalize(), d })), faces = [], corner = new Map();
    const key = p => `${Math.round(p.x * 300)},${Math.round(p.y * 300)},${Math.round(p.z * 300)}`;
    for (const P of planes) {
      const a = Math.abs(P.n.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0), u = a.clone().cross(P.n).normalize(), v = P.n.clone().cross(u);
      let poly = [[-9, -9], [9, -9], [9, 9], [-9, 9]].map(([s, t]) => P.n.clone().multiplyScalar(P.d).addScaledVector(u, s).addScaledVector(v, t));
      for (const Q of planes) {
        if (Q === P || !poly.length) continue;
        const next = [];
        poly.forEach((A, i) => {
          const B = poly[(i + 1) % poly.length], da = A.dot(Q.n) - Q.d, db = B.dot(Q.n) - Q.d;
          if (da <= 0) next.push(A);
          if ((da < 0) !== (db < 0) && Math.abs(da - db) > 1e-9) next.push(A.clone().lerp(B, da / (da - db)));
        });
        poly = next;
      }
      poly = poly.filter((p, i) => p.distanceTo(poly[(i + 1) % poly.length]) > 0.004);
      if (poly.length < 3) continue;
      faces.push({ poly, n: P.n });
      for (const p of poly) { const k = key(p); if (!corner.has(k)) corner.set(k, V(0, 0, 0)); corner.get(k).add(P.n); }
    }
    const pos = [], nor = [], edge = [], tone = [];
    const push = (q, m, e, t) => { pos.push(q.x, q.y, q.z); nor.push(m.x, m.y, m.z); edge.push(e); tone.push(t); };
    faces.forEach((f, fi) => {
      const L = f.poly.length, t = (Math.sin((fi + seed) * 12.9) + 1) / 2;
      const mid = f.poly.reduce((s, q) => s.add(q), V(0, 0, 0)).multiplyScalar(1 / L);
      const inner = f.poly.map(q => q.clone().lerp(mid, Math.min(0.55, 0.15 / q.distanceTo(mid))));
      const soft = f.poly.map(q => corner.get(key(q)).clone().normalize().lerp(f.n, 0.45).normalize());
      for (let i = 0; i < L; i++) {
        const j = (i + 1) % L;
        push(mid, f.n, 0, t); push(inner[i], f.n, 0, t); push(inner[j], f.n, 0, t);
        push(inner[i], f.n, 0, t); push(f.poly[i], soft[i], 1, t); push(f.poly[j], soft[j], 1, t);
        push(inner[i], f.n, 0, t); push(f.poly[j], soft[j], 1, t); push(inner[j], f.n, 0, t);
      }
    });
    const g = new THREE.BufferGeometry();
    for (const [k, a, s] of [['position', pos, 3], ['normal', nor, 3], ['edge', edge, 1], ['tone', tone, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s));
    return g;
  }

  /** A weathered rock about `w` x `h` x `d` from its middle, sitting on y = 0. */
  function chunk(rnd, w, h, d, extra = 7) {
    const c = [[[0, 1, 0], h], [[0, -1, 0], 0.1]];
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * 6.283 + rnd() * 0.5;
      c.push([[Math.cos(a), (rnd() - 0.35) * 0.35, Math.sin(a)], Math.hypot(Math.cos(a) * w, Math.sin(a) * d) * (0.86 + rnd() * 0.2)]);
    }
    for (let i = 0; i < extra; i++) {
      const a = rnd() * 6.283, y = 0.45 + rnd() * 0.9, n = V(Math.cos(a), y, Math.sin(a)).normalize();
      c.push([[n.x, n.y, n.z], (Math.abs(n.x) * w + Math.abs(n.z) * d) * 0.78 + n.y * h * (0.74 + rnd() * 0.12)]);
    }
    return solid(c, rnd() * 9);
  }

  /** A tapering, bending limb through some points [x, y, z, r]. */
  function limb(pts, sides = 7) {
    const p = [], n = [], q = [];
    pts.forEach(([x, y, z, r], i) => {
      for (let s = 0; s <= sides; s++) {
        const a = s / sides * 6.283, f = i === 0 ? 1 + 0.35 * Math.max(0, Math.sin(a * 2.5)) : 1;
        q.push([x + Math.cos(a) * r * f, y, z + Math.sin(a) * r * f, Math.cos(a), 0.12, Math.sin(a)]);
      }
    });
    for (let i = 0; i < pts.length - 1; i++) for (let s = 0; s < sides; s++) {
      const a = i * (sides + 1) + s, b = a + sides + 1;
      for (const k of [a, b, a + 1, a + 1, b, b + 1]) { p.push(q[k][0], q[k][1], q[k][2]); n.push(q[k][3], q[k][4], q[k][5]); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    return g;
  }

  /** A felled log `l` long and `r` thick, lying along x on y = 0, with pale ends. `cut` marks the ends. */
  function log(l, r, sides = 8) {
    const p = [], n = [], c = [], P = (s, x) => { const a = s / sides * 6.283; return [x, r + Math.cos(a) * r, Math.sin(a) * r]; };
    const add = (list, normal, cut) => { for (const [i, q] of list.entries()) { p.push(...q); n.push(...(Array.isArray(normal[0]) ? normal[i] : normal)); c.push(cut); } };
    for (let s = 0; s < sides; s++) {
      const N = k => { const a = k / sides * 6.283; return [0, Math.cos(a), Math.sin(a)]; };
      add([P(s, -l / 2), P(s + 1, -l / 2), P(s, l / 2)], [N(s), N(s + 1), N(s)], 0);
      add([P(s + 1, -l / 2), P(s + 1, l / 2), P(s, l / 2)], [N(s + 1), N(s + 1), N(s)], 0);
      add([[l / 2, r, 0], P(s, l / 2), P(s + 1, l / 2)], [1, 0, 0], 1);
      add([[-l / 2, r, 0], P(s + 1, -l / 2), P(s, -l / 2)], [-1, 0, 0], 1);
    }
    const g = new THREE.BufferGeometry();
    for (const [k, a, s] of [['position', p, 3], ['normal', n, 3], ['cut', c, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s));
    return g;
  }

  /** Leaf cards over the outside of some balls [x, y, z, r, flatten], each facing the eye but lit as one round crown. */
  function crown(rnd, balls, per, size, roll, centre) {
    const p = [], n = [], uv = [], c = [], t = [], idx = [], mid = V(...centre);
    let k = 0;
    balls.forEach(([bx, by, bz, r, flatten = 1], b) => {
      const many = Math.round(per * r * r);
      for (let i = 0; i < many; i++) {
        const y = 1 - 2 * (i + 0.5) / many, q = Math.sqrt(1 - y * y), a = i * 2.39996 + b;
        const d = V(Math.cos(a) * q, y * flatten, Math.sin(a) * q), at = V(bx, by, bz).addScaledVector(d, r * (0.84 + rnd() * 0.16));
        if (balls.some(([x, y2, z, r2], o) => o !== b && at.distanceTo(V(x, y2, z)) < r2 * 0.5)) continue;
        const m = d.clone().multiplyScalar(0.75).add(at.clone().sub(mid).normalize().multiplyScalar(0.65)).normalize();
        const s = size * (0.8 + rnd() * 0.4), w = roll ? rnd() * 6.283 : (rnd() - 0.5) * 0.5, tint = rnd(), C = Math.cos(w) * s, S = Math.sin(w) * s;
        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          p.push(at.x, at.y, at.z); n.push(m.x, m.y, m.z); uv.push((u + 1) / 2, (v + 1) / 2); c.push(u * C - v * S, u * S + v * C); t.push(tint);
        }
        idx.push([k, k + 1, k + 2, k, k + 2, k + 3]);
        k += 4;
      }
    });
    // Shuffled, so that drawing only the first part thins the crown evenly.
    for (let i = idx.length - 1; i > 0; i--) { const o = Math.floor(rnd() * (i + 1)); [idx[i], idx[o]] = [idx[o], idx[i]]; }
    const g = new THREE.BufferGeometry();
    for (const [name, a, s] of [['position', p, 3], ['normal', n, 3], ['uv', uv, 2], ['corner', c, 2], ['tint', t, 1]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, s));
    g.setIndex(idx.flat());
    return g;
  }

  /**
   * A tuft of grass. `bent` blades are curved strips of three triangles,
   * straight ones a single triangle. Width is kept apart (`side`), so thinner
   * grass can be made of wider blades.
   */
  function tuft(count, tall, wide, spread, bent) {
    const p = [], side = [], tone = [], own = [], r = seeded(5);
    for (let b = 0; b < count; b++) {
      const a = b * 2.4 + r() * 0.6, d = spread * Math.sqrt((b + 0.4) / count), x = Math.cos(a) * d, z = Math.sin(a) * d;
      const h = tall * (0.68 + r() * 0.42), w = wide * (0.85 + r() * 0.3), fan = (r() - 0.5) * 1.5, lean = tall * (0.42 + r() * 0.34);
      const dx = Math.cos(fan), dz = Math.sin(fan), id = r();
      const q = (bent ? [[0, -0.8], [0, 0.8], [0.52, -1], [0.52, 1], [1, 0]] : [[0, -1.15], [0, 1.15], [1, 0]])
        .map(([v, u]) => [[x + dx * lean * v * v, h * (v - 0.18 * v * v), z + dz * lean * v * v], [-dz * w * u, 0, dx * w * u], v]);
      for (const k of bent ? [0, 1, 2, 1, 3, 2, 2, 3, 4] : [0, 1, 2]) { p.push(...q[k][0]); side.push(...q[k][1]); tone.push(q[k][2]); own.push(id); }
    }
    const g = new THREE.BufferGeometry();
    for (const [k, v, n] of [['position', p, 3], ['normal', p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3], ['side', side, 3], ['tone', tone, 1], ['own', own, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
    return g;
  }

  // ------------------------------------------------------ leaf pictures
  let cards = null;
  /** The two sprays every tree is made of, painted once a page. */
  function leafCards() {
    if (cards) return cards;
    const card = draw => {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      draw(c.getContext('2d'));
      const t = new THREE.CanvasTexture(c);
      t.anisotropy = 4;
      return t;
    };
    const grey = v => `rgb(${v},${v},${v})`;
    const leaf = (g, x, y, a, l, w, fill) => {
      g.save(); g.translate(x, y); g.rotate(a);
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(w, l * 0.25, w * 0.9, l * 0.7, 0, l); g.bezierCurveTo(-w * 0.9, l * 0.7, -w, l * 0.25, 0, 0);
      g.fillStyle = fill; g.fill();
      g.beginPath(); g.moveTo(0, l * 0.1); g.lineTo(0, l * 0.8); g.strokeStyle = 'rgba(90,90,90,.22)'; g.lineWidth = 1.4; g.stroke();
      g.restore();
    };
    cards = {
      broad: card(g => {
        const r = seeded(11);
        for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 13 - ring * 3; i++) {
          const a = i / (13 - ring * 3) * 6.283 + ring * 0.4 + r() * 0.3, d = 62 - ring * 26;
          leaf(g, 128 + Math.cos(a) * d, 128 + Math.sin(a) * d, a - 1.571 + (r() - 0.5) * 0.7, 52 + r() * 12, 17 + r() * 4, grey(Math.round(160 + ring * 28 + r() * 36)));
        }
      }),
      needle: card(g => {
        const r = seeded(5);
        for (let row = 0; row < 4; row++) for (let i = 0; i < 13; i++) {
          const x = (i - 6) / 6, a = -x * 0.95 + (r() - 0.5) * 0.2;
          leaf(g, 128 + x * (78 - row * 8), 150 - row * 34 + Math.abs(x) * 26, a, 62 + r() * 16, 8.5, grey(Math.round(140 + row * 26 + r() * 26)));
        }
      }),
    };
    return cards;
  }

  // -------------------------------------------------------------- the kit
  /** `rim`: how far from the middle the haze begins, in tiles. `press`: the trodden ground (wilds.js). */
  /**
   * Underground (vault.js) passes a `mood`: `{ light: { day, dusk }, warm, haze, ink }`. `warm` is the tone where
   * lamplight outweighs the sky's, so a torch paints its own pool.
   */
  function create({ see, group, rim, press, mood = {} }) {
    const tones = mood.light || LIGHT, haze = mood.haze ?? HAZE, warm = mood.warm, FIELD = fieldOf(LANDS[mood.land] || LANDS.meadow);
    const U = {
      wind: { value: 0 }, sunMax: { value: 1 }, rim: { value: rim },
      lightTone: { value: V(...tones.day[0]) }, shadeTone: { value: V(...tones.day[1]) },
      grow: { value: 1 }, width: { value: 1 }, press: { value: press.texture }, pressBox: { value: press.box },
    };
    const owned = [];

    /**
     * The one painted material. `body` sets diffuseColor.rgb; `extra` holds its attributes and uniforms. `open`:
     * 'solid' or 'leaf', gives way in front of the action (see-through.js).
     */
    function paint(body, { uniforms = {}, vert = '', vertBody = '', frag = '', after = '', side = THREE.FrontSide, map = null, alphaTest = 0, soft = 0, open = null } = {}) {
      const m = new THREE.MeshPhongMaterial({ color: 0xffffff, specular: 0x000000, shininess: 1, side, map, alphaTest, fog: false });
      m.onBeforeCompile = s => {
        Object.assign(s.uniforms, U, uniforms);
        s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
          varying vec3 vAt, vUp, vLoc;
          #ifdef MERGED
            attribute vec3 loc, dye; attribute float base; varying vec3 vDye;
          #endif
          ${vert}`).replace('#include <project_vertex>', `#include <project_vertex>
          { vec4 q = vec4(transformed, 1.); vec3 u = normal; vLoc = transformed;
          #ifdef USE_INSTANCING
            q = instanceMatrix * q; u = mat3(instanceMatrix) * u;
          #endif
          #ifdef MERGED
            vLoc = loc; vDye = dye;
          #endif
          vAt = (modelMatrix * q).xyz; vUp = normalize(mat3(modelMatrix) * u); } ${vertBody}`);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vAt, vUp, vLoc; uniform float sunMax, rim; uniform vec3 lightTone, shadeTone; uniform sampler2D press; uniform vec2 pressBox;
          #ifdef MERGED
            varying vec3 vDye;
          #endif
          ${frag} ${LIB} ${FIELD}`).replace('#include <map_fragment>', `#include <map_fragment>\n{ ${body} }`)
          .replace(/vec3 outgoingLight = [^;]+;/, `vec3 by = reflectedLight.directDiffuse / max(diffuseColor.rgb, vec3(.0005)); float k = clamp(max(by.r, max(by.g, by.b)) / sunMax, 0., 1.) ${soft ? `+ ${soft.toFixed(2)} * (dabs(vAt.xz * 3. + vAt.y * 2.) - .5)` : ''};
            float s1 = smoothstep(.10, .20, k), s2 = smoothstep(.50, .62, k), s3 = smoothstep(.80, .90, k); float day = s1 * .48 + s2 * .36 + s3 * .16;
            vec3 lit = lightTone; ${warm ? `lit = mix(lit, vec3(${warm.map(v => v.toFixed(2)).join(',')}), smoothstep(.02, .42, (by.r - by.b) / max(by.r, .001)));` : ''}
            vec3 outgoingLight = diffuseColor.rgb * mix(shadeTone * (.86 + .14 * vUp.y), lit, day); ${after}
            float hz = smoothstep(rim, rim + 21., length(vAt.xz * vec2(1., 1.12))); outgoingLight = mix(outgoingLight, ${rgb(haze)} * 1.05, hz * .92);`);
      };
      if (open) see.patch(m, { solid: open === 'solid', feet: true });
      // three.js shares programs by this key, so it has to say everything that differs.
      const key = [body, vert, vertBody, frag, after, soft, side, open, haze, warm].join('|');
      m.customProgramCacheKey = () => key;
      owned.push(m);
      return m;
    }

    // Ink: the same shape a little larger and inside out, never thinner than about a pixel.
    const inkMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: { ink: { value: lin(mood.ink ?? INK) } },
      vertexShader: `#include <common>
        attribute vec3 away;
        void main(){ vec3 transformed = position;
          #include <project_vertex>
          mvPosition.xyz += normalize(normalMatrix * away) * max(.007, -mvPosition.z * .00050); gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: `#include <common>
        uniform vec3 ink;
        void main(){
          #include <clipping_planes_fragment>
          gl_FragColor = vec4(ink, 1.);
          #include <encodings_fragment>
        }`,
    });
    see.patch(inkMat, { solid: true, feet: true });
    inkMat.customProgramCacheKey = () => 'wilds-ink';
    owned.push(inkMat);

    /** Each corner's way outward, shared by every face that meets there, so the ink has no gaps. */
    function away(g) {
      const p = g.attributes.position, n = g.attributes.normal, sum = new Map(), out = new Float32Array(p.count * 3);
      const key = i => `${Math.round(p.getX(i) * 500)},${Math.round(p.getY(i) * 500)},${Math.round(p.getZ(i) * 500)}`;
      for (let i = 0; i < p.count; i++) {
        const k = key(i);
        if (!sum.has(k)) sum.set(k, [0, 0, 0]);
        const v = sum.get(k);
        v[0] += n.getX(i); v[1] += n.getY(i); v[2] += n.getZ(i);
      }
      for (let i = 0; i < p.count; i++) { const v = sum.get(key(i)), l = Math.hypot(...v) || 1; out.set([v[0] / l, v[1] / l, v[2] / l], i * 3); }
      g.setAttribute('away', new THREE.BufferAttribute(out, 3));
      return g;
    }

    const count = { still: 0 };
    let bins = new Map(), inked = [];
    const facesOf = g => (g.index ? g.index.count : g.attributes.position.count) / 3;

    /**
     * Puts `g` at every place in `at`. Still things wait for `flush`, with
     * their ink; `keep` draws copies instead (leaves). `mat` is a material or
     * `{ mat, dye }`; `base` is the ground each stands on, for the stub an
     * opened thing leaves (its own height if not given). A `floor` never opens
     * (see-through.js): somebody may be standing on it, or it is too `low` to hide
     * more than legs. `outline` is a plainer shape for the ink to follow, for a piece with many small parts.
     */
    function many(g, mat, at, { ink = true, cast = true, keep = false, base = null, floor = false, outline = null } = {}) {
      if (!at.length) return null;
      const faces = facesOf(g) * at.length;
      count.still += faces;
      if (keep) {
        const o = new THREE.InstancedMesh(g, mat, at.length);
        at.forEach((a, i) => o.setMatrixAt(i, a));
        o.frustumCulled = false; o.castShadow = cast; o.receiveShadow = true;
        group.add(o);
        return o;
      }
      const edge = outline || g;
      if (ink && !edge.attributes.away) away(edge);
      const m = mat.mat || mat, key = m.uuid + cast, one = { g, at, base, floor, dye: mat.dye || new THREE.Color(1, 1, 1) };
      if (!bins.has(key)) bins.set(key, { mat: m, cast, list: [] });
      bins.get(key).list.push(one);
      if (ink) { inked.push(edge === g ? one : { ...one, g: edge }); count.still += facesOf(edge) * at.length; }
      return null;
    }

    /** Whether a piece made of these shapes comes no higher than a figure's chest. */
    const low = (shapes, size = 1) => shapes.every(g => { if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox.max.y * size <= LOW; });

    const SIZE = { position: 3, normal: 3, away: 3, loc: 3, dye: 3, base: 1, seeBase: 1 };
    function join(list, names) {
      let corners = 0, faces = 0;
      for (const { g, at } of list) { corners += g.attributes.position.count * at.length; faces += facesOf(g) * 3 * at.length; }
      const size = n => SIZE[n] || list[0].g.attributes[n].itemSize, out = {}, idx = new Uint32Array(faces), q = V(0, 0, 0), turn = new THREE.Matrix3();
      for (const n of names) out[n] = new Float32Array(corners * size(n));
      let v = 0, k = 0;
      for (const { g, at, dye, base, floor } of list) for (const a of at) {
        const n = g.attributes.position.count, foot = base == null ? a.elements[13] : base;
        turn.getNormalMatrix(a);
        for (const name of names) {
          const src = g.attributes[name], o = out[name], z = size(name);
          for (let i = 0; i < n; i++) {
            const w = (v + i) * z;
            if (name === 'position') q.fromBufferAttribute(src, i).applyMatrix4(a).toArray(o, w);
            else if (name === 'normal' || name === 'away') q.fromBufferAttribute(src, i).applyMatrix3(turn).normalize().toArray(o, w);
            else if (name === 'loc') q.fromBufferAttribute(g.attributes.position, i).toArray(o, w);
            else if (name === 'dye') dye.toArray(o, w);
            else if (name === 'base') o[w] = foot;
            else if (name === 'seeBase') o[w] = floor ? 1e3 : foot;
            else for (let c = 0; c < z; c++) o[w + c] = src.array[i * z + c];
          }
        }
        if (g.index) for (let i = 0; i < g.index.count; i++) idx[k++] = v + g.index.array[i];
        else for (let i = 0; i < n; i++) idx[k++] = v + i;
        v += n;
      }
      const g = new THREE.BufferGeometry();
      for (const n of names) g.setAttribute(n, new THREE.BufferAttribute(out[n], size(n)));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      return g;
    }

    /** Join what is waiting: one mesh a material, and one of ink. Can be called again for pieces that arrive later, or for a part (`into`) of its own. */
    function flush(into = group) {
      for (const { mat, cast, list } of bins.values()) {
        mat.defines = { ...mat.defines, MERGED: '' };
        const own = Object.keys(list[0].g.attributes).filter(n => !['position', 'normal', 'away', 'uv'].includes(n));
        const o = new THREE.Mesh(join(list, ['position', 'normal', 'loc', 'dye', 'base', 'seeBase', ...(mat.map ? ['uv'] : []), ...own]), mat);
        o.castShadow = cast; o.receiveShadow = true; o.frustumCulled = false;
        into.add(o);
      }
      if (inked.length) {
        const line = new THREE.Mesh(join(inked, ['position', 'away', 'seeBase']), inkMat);
        line.frustumCulled = false;
        into.add(line);
      }
      bins = new Map(); inked = [];
    }

    /** Take the light from the scene the board is in: how bright its sun is, and the time of day. */
    function setMode(mode, scene) {
      const [sun, shade] = tones[mode === 'dusk' ? 'dusk' : 'day'];
      U.lightTone.value.set(...sun); U.shadeTone.value.set(...shade);
      if (!scene) return;
      let max = 0.001;
      scene.traverse(o => { if (o.isDirectionalLight && o.castShadow) max = Math.max(max, o.intensity * Math.max(o.color.r, o.color.g, o.color.b)); });
      U.sunMax.value = max;
      if (scene.background && scene.background.isColor) mood.sky ? scene.background.setHex(haze) : scene.background.copy(lin(haze));   // the sky is not run through the finish the land's haze gets
      if (scene.fog) scene.fog.color.copy(lin(haze));
    }

    return { U, FIELD, paint, many, low, flush, count, setMode, dispose() { for (const m of owned) m.dispose(); } };
  }

  // ------------------------------------------------------- small shapes
  const bare = g => { const o = g.index ? g.toNonIndexed() : g; for (const n of Object.keys(o.attributes)) if (n !== 'position' && n !== 'normal') o.deleteAttribute(n); return o; };
  const turned = (pts, sides) => { const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), sides); return bare(g); };
  const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1) => { const g = new THREE.SphereGeometry(r, 9, 6); g.scale(sx, sy, sz); g.translate(x, y, z); return bare(g); };
  const box = (w, h, d, x, y, z, bevel = 0.02) => { const g = bare(block(w, h, d, bevel)); g.translate(x, y, z); return g; };
  const rod = (r, l, x, y, z, lean = 0, roll = 0) => { const g = new THREE.CylinderGeometry(r, r, l, 6); g.rotateX(lean); g.rotateZ(roll); g.translate(x, y, z); return bare(g); };

  /** Fire, for a board to stand where it burns. `wind` is the kit's clock. */
  function flames(wind) {
    // Billboards painted in three flat tones; `halo` is the soft light round each.
    const FLAME = (halo) => new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { wind }, ...(halo ? { blending: THREE.AdditiveBlending } : {}),
      vertexShader: `uniform float wind; varying vec2 q; varying float own;
        void main(){ mat4 m = modelMatrix * instanceMatrix; vec3 o = m[3].xyz; float s = length(m[0].xyz); own = fract(o.x * 3.7 + o.z * 5.3); q = position.xy;
          vec4 v = viewMatrix * vec4(o, 1.); v.xy += ${halo ? 'position.xy * s * (3.6 + .3 * sin(wind * 7. + own * 40.))' : 'vec2(position.x, position.y + .78) * s'}; v.z += ${halo ? '.12' : '.05'}; gl_Position = projectionMatrix * v; }`,
      fragmentShader: halo
        ? 'varying vec2 q; varying float own; void main(){ float d = 1. - min(1., length(q)); gl_FragColor = vec4(vec3(1., .46, .14) * d * d * .30, 1.); }'
        : `uniform float wind; varying vec2 q; varying float own; ${LIB}
          void main(){ float h = q.y * .5 + .5, t = wind * 2.6 + own * 30.; float bend = (nse(vec2(h * 2.2 - t, own * 9.)) - .5) * h * .9; float w = (.62 - .50 * h) * smoothstep(-.02, .20, h) + (nse(vec2(q.x * 3. + own * 7., h * 4. - t * 1.5)) - .5) * .34 * h;
            float d = abs(q.x - bend) / max(w, .001); if (d > 1. || h > .97) discard;
            vec3 c = mix(vec3(1.0, .93, .62), vec3(1., .62, .16), smoothstep(.30, .36, d + h * .45)); c = mix(c, vec3(.93, .27, .05), smoothstep(.66, .72, d + h * .30)); gl_FragColor = vec4(c, 1.);
            #include <encodings_fragment>
          }`,
    });
    const flameMat = FLAME(false), haloMat = FLAME(true), card = new THREE.PlaneGeometry(2, 2);
    function flameSet(spots, room = spots.length) {
      const both = [flameMat, haloMat].map((m, i) => { const o = new THREE.InstancedMesh(card, m, Math.max(1, room)); o.frustumCulled = false; o.renderOrder = 4 + i; return o; });
      const put = l => both.forEach(o => { o.count = Math.min(room, l.length); l.slice(0, room).forEach(([x, y, z, s], i) => o.setMatrixAt(i, place(x, y, z, 0, s))); o.instanceMatrix.needsUpdate = true; o.visible = o.count > 0; });
      put(spots);
      return { both, put };
    }
    return { flameSet, flameMat, haloMat };
  }

  NS.wildsKit = { LOW,
    create, V, clamp, smooth, h2, noise, seeded, lin, rgb, place, block, merge, solid, chunk, limb, log, crown, tuft, leafCards,
    bare, turned, ball, box, rod, flames, LIB, HAZE,
  };
})();

;
// --- board3d/wilds.js
/**
 * buildWilds(map, options) -> an outdoor board in the painted look
 * (docs/MAP-ART-PLAN.md), offering what `buildMap3D` offers.
 *
 * A map asks for it with `theme3d.look: "wilds"`; `buildMap3D` hands it over.
 * cells.js still decides what each square is and how high it stands, so a
 * token's feet, the pointer and the ground marks work as on any other board.
 * This file draws those squares as one landscape: rolling ground with its
 * river, stonework, rocks, trees and grass (wilds-kit.js has the shapes).
 *
 *   "theme3d": {
 *     "look": "wilds",
 *     "masonry": [[4, 6, 19, 8]],            built of stone: squares x0, y0 to x1, y1 (a bridge, a terrace)
 *     "paths": [[[-6, 7], [4, 7]]],          trodden earth, through these squares
 *     "things": [{ "piece": "cart", "at": [4.5, 10], "turn": 90 }]
 *     "platforms": [[13, 10, 15, 11]],       a timber deck on posts, as high as its squares; a fifth number is the level of the ground under it
 *     "spans": [[10, 12, 15, 13]],           a rope bridge along x; it hangs from its ends once an object that `holds` it breaks (D109)
 *     "falls": "n",                          the river comes in over a cliff at the map's north edge, as high as the banks
 *     "trunks": [[8, 9, 15, 10]],            a fallen giant lying along x, two squares thick, to walk on; the ground under it is level 0 (D110)
 *     "bigStones": true,                     bigger, fewer stones in a drop of 10 ft too, for a map with a lot in it
 *     "land": "highland",                    dry mountain grass instead of a river meadow; "deepwood" is dark and mossy
 *     "pieces": { "rope": "net" }            what an object of the map looks like, by its id
 *     "hour": "evening",                     the light of a sunset, whatever the time of day is set to
 *     "flow": "e",                           the river runs along x instead of down the map
 *     "yards": [[8, 8, 23, 13]],             whole squares of trodden earth
 *     "ship", "wharf", "blocks": "cargo"     see wilds-places.js
 *   }                                        furniture on the `c` and `#` squares; `turn` in degrees
 *
 * Every low or tall block on the map without a thing gets a piece of its own:
 * a parapet on masonry, a log or a standing stone elsewhere. The map's own
 * `ladders` (D106) stand where the rules have them.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const C = NS.cells;
  const W3 = NS.wildsKit;
  const { V, clamp, smooth, h2, noise, lin, rgb, place, block, chunk, limb, log, crown, tuft, merge, bare, turned, ball, box, rod } = W3;

  const WATER = C.Y.water, FAR = 34;
  const HOURS = { dawn: { haze: 0xe6d9b4, light: { day: [[1.70, 1.38, 0.90], [0.46, 0.60, 0.64]], dusk: [[1.20, 0.80, 0.56], [0.30, 0.36, 0.54]] } }, noon: { haze: 0xe2d3ae, light: { day: [[1.80, 1.58, 1.16], [0.56, 0.60, 0.66]], dusk: [[1.30, 0.80, 0.52], [0.30, 0.32, 0.56]] } }, pale: { haze: 0xc6d6cb, light: { day: [[1.36, 1.36, 1.16], [0.60, 0.70, 0.74]], dusk: [[0.86, 0.84, 0.78], [0.38, 0.44, 0.60]] } }, evening: { haze: 0xe9b48c, light: { day: [[1.78, 1.18, 0.74], [0.50, 0.47, 0.68]], dusk: [[1.30, 0.72, 0.46], [0.30, 0.29, 0.52]] } } };
  const STEP = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
  const STONE = [0xb7a88c, 0xa99a80, 0xc3b598, 0x9d9079];

  // --------------------------------------------------------------- the land
  /**
   * The lie of the land as one smooth function of the world, from the squares'
   * levels. Under stonework it runs on as if the stone were not there, so a
   * river passes beneath its bridge; past the edge it rolls away into hills.
   */
  function landOf(model, isStone, under = () => null, falls = null, sunk = false) {
    const { width: W, height: H } = model, ox = (W - 1) / 2, oz = (H - 1) / 2;
    // A sunk building stands in water whatever is beside it.
    const own = model.cells.filter(c => !isStone(c.x, c.y) && (!sunk || c.kind === 'water'));
    // Under a waterfall the boulders stand in the pool, not on islands of their own, and what nobody can stand in is deep water.
    const drowned = c => falls != null && (c.kind === 'chasm' || (c.kind === 'boulder' || c.kind === 'tall') && c.base < falls
      && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => { const n = model.at(c.x + a, c.y + b); return !n || n.base !== c.base || ['water', 'chasm', 'boulder', 'tall'].includes(n.kind); }));
    const natural = model.cells.map(c => {
      if (drowned(c)) return { ...c, kind: 'water' };
      if (!isStone(c.x, c.y)) return c;
      if (under(c.x, c.y) != null) return { ...c, base: under(c.x, c.y) };
      let best = own[0] || c, far = Infinity;
      for (const n of own) { const d = Math.hypot(n.x - c.x, n.y - c.y) + n.base * 0.01; if (d < far) { far = d; best = n; } }
      return drowned(best) ? { ...best, kind: 'water' } : best;
    });
    const at = (x, y) => natural[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];
    const wet = (x, y) => at(x, y).kind === 'water';
    const floor = natural.map((c, i) => {
      if (c.kind !== 'water') return c.base;
      const x = i % W, y = Math.floor(i / W), shore = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !wet(x + a, y + b));
      return c.base - (shore ? 0.46 : 0.82);
    });
    const level = (x, y) => floor[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];
    /** How far a place past the edge is from a river that leaves the map there. */
    const river = (gx, gz) => {
      const y = clamp(Math.round(gz), 0, H - 1), x = clamp(Math.round(gx), 0, W - 1);
      let d = 9;
      for (let i = 0; i < W; i++) if (wet(i, y)) d = Math.min(d, Math.abs(i - gx));
      for (let j = 0; j < H; j++) if (wet(x, j) && (gx < 0 || gx > W - 1)) d = Math.min(d, Math.abs(j - gz));
      return d;
    };
    function heightAt(wx, wz) {
      let gx = wx + ox, gz = wz + oz;
      const past = Math.hypot(Math.max(0, -0.5 - gx, gx - W + 0.5), Math.max(0, -0.5 - gz, gz - H + 0.5));
      if (past > 0) gx += Math.sin(gz * 0.22) * 2.2 * smooth(0, 7, past);
      // The shore wanders a little inside its squares.
      gx += (noise(wx * 1.15 + 3, wz * 1.15) - 0.5) * 0.3; gz += (noise(wx * 1.15, wz * 1.15 + 9) - 0.5) * 0.3;
      const x = Math.floor(gx), z = Math.floor(gz), a = level(x, z), b = level(x + 1, z), c = level(x, z + 1), d = level(x + 1, z + 1);
      const drop = Math.max(a, b, c, d) - Math.min(a, b, c, d), soft = drop > C.LEVEL * 1.95 && !(wet(x, z) || wet(x + 1, z) || wet(x, z + 1) || wet(x + 1, z + 1)) ? 0.08 : 0.3;
      const fx = smooth(0.5 - soft, 0.5 + soft, gx - x), fz = smooth(0.5 - soft, 0.5 + soft, gz - z);
      let h = (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
      h += (noise(wx * 0.8, wz * 0.8) - 0.5) * 0.05;
      if (falls != null && gz < -0.4 && wet(Math.round(gx), 0)) h += (falls - 0.42 - h) * smooth(-0.62, -0.86, gz);
      if (past > 0) h += smooth(1.5, 5, river(gx, gz)) * Math.min(past * 0.13, 1.7) * (0.45 + noise(wx * 0.16 + 3, wz * 0.16) * 1.6);
      return h;
    }
    return { heightAt, wet };
  }

  function buildWilds(map, options) {
    const opts = options || {}, field = map.theme3d || {};
    const model = C.classify(map, { theme: opts.theme });
    const { width: W, height: H } = model, ox = (W - 1) / 2, oz = (H - 1) / 2, wx = x => x - ox, wz = y => y - oz;
    const group = new THREE.Group();
    group.name = `board3d:${map.key || 'map'}`;
    const rnd = W3.seeded(7 + W * 31 + H);

    const stoneRects = Array.isArray(field.masonry) ? field.masonry : [];
    const seats = Array.isArray(field.tiers) ? new Set(field.tiers) : null;
    const inStone = (x, y) => stoneRects.some(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d) && (!seats || seats.has(Math.round((model.at(x, y) || { base: -9 }).base / C.LEVEL)));
    /** A square of stonework: inside a masonry rectangle and not fallen into the river. */
    const isStone = (x, y) => { const c = model.at(x, y); return Boolean(c) && inStone(x, y) && c.kind !== 'water' && c.kind !== 'rubble'; };
    const inside = (x, y) => { const c = model.at(x, y); return c && inStone(x, y); };
    const decks = Array.isArray(field.platforms) ? field.platforms : [], deckAt = (x, y) => decks.find(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d), onDeck = (x, y) => Boolean(deckAt(x, y));
    /** The ground a square's own height leaves off from: under a deck, the level its fifth number gives. */
    const under = (x, y) => { const d = deckAt(x, y); return d && d[4] != null ? d[4] * C.LEVEL : null; }, trunkAt = (x, y) => trunks.find(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d);
    /** The ground under a square: under a fallen trunk it is what lies beside the trunk there. */
    const groundAt = c => { const t = trunkAt(c.x, c.y); return t ? model.at(c.x, t[1] - 1).base : onSpan(c.x, c.y) ? 0 : under(c.x, c.y) ?? c.base; };
    const spans = Array.isArray(field.spans) ? field.spans : [], trunks = Array.isArray(field.trunks) ? field.trunks : [], onSpan = (x, y) => [...spans, ...trunks].some(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d);
    const falls = field.falls === 'n' ? Math.max(...model.cells.filter(c => c.y === 0).map(c => c.base)) : null;
    // A ship's deck and her gangplank lie over the water; a wharf is planks a hand above the ground.
    const ship = Array.isArray(field.ship) ? field.ship : null, wharves = Array.isArray(field.wharf) ? field.wharf : [], cargo = field.blocks === 'cargo', garden = field.blocks === 'garden', arena = field.blocks === 'arena', temple = field.blocks === 'shrine';
    const aboard = (x, y) => { if (!ship) return false; const c = model.at(x, y); return Boolean(c) && x >= ship[0] && x <= ship[2] && y >= ship[1] && (y <= ship[3] ? c.kind !== 'water' : y === ship[3] + 1 && Boolean(c.stairs)); };
    const planked = (x, z) => wharves.some(([a, b, c, d]) => x > (a ? wx(a) - 0.5 : -99) && x < (c < W - 1 ? wx(c) + 0.5 : 99) && z > wz(b) - 0.6 && z < wz(d) + 0.5);
    const land = landOf(model, (x, y) => inside(x, y) || onDeck(x, y) || onSpan(x, y) || aboard(x, y), under, falls, field.blocks === 'shrine'), flat = wharves.length ? (x, z) => land.heightAt(x, z) - (planked(x, z) ? 0.13 : 0) : land.heightAt;

    // ------------------------------------------------------ trodden ground
    // Where feet stand the grass lies down, and where fire has been it is burnt: a small picture of the board that the
    // grass and the ground both read. Red: trodden, green: burnt.
    const FINE = 6, PW = W * FINE, PH = H * FINE, burnt = new Uint8Array(PW * PH), trod = new Uint8Array(PW * PH * 4);
    const pressMap = new THREE.DataTexture(trod, PW, PH, THREE.RGBAFormat);
    pressMap.minFilter = pressMap.magFilter = THREE.LinearFilter;
    let pressed = '';
    function press(feet) {
      const key = feet.map(f => `${f.x.toFixed(2)},${f.z.toFixed(2)},${f.r}`).join(' ');
      if (key === pressed) return;
      pressed = key;
      for (let i = 0; i < burnt.length; i++) { trod[i * 4] = 0; trod[i * 4 + 1] = burnt[i]; }
      for (const f of feet) spot(f.x, f.z, f.r, (i, k) => { trod[i * 4] = Math.max(trod[i * 4], k * 255); });
      pressMap.needsUpdate = true;
    }
    function spot(x, z, r, put) {
      const cx = (x + W / 2) * FINE, cz = (z + H / 2) * FINE, R = r * FINE * 1.4;
      for (let j = Math.max(0, Math.floor(cz - R)); j <= Math.min(PH - 1, cz + R); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(PW - 1, cx + R); i++) {
        const k = smooth(r * 1.4, r * 0.75, Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / FINE);
        if (k > 0) put(j * PW + i, k);
      }
    }

    const see = NS.seeThrough.create();
    const kit = W3.create({ see, group, rim: Math.hypot(W, H) / 2 - 1, press: { texture: pressMap, box: new THREE.Vector2(W, H) }, mood: { sky: true, land: field.land, ...HOURS[field.hour] } });
    const HAZE = (HOURS[field.hour] || W3).haze ?? W3.HAZE, glow = field.hour === 'evening';
    const { U, paint, many } = kit;

    // -------------------------------------------------------------- paints
    const rockMat = paint(`
        float n = dabs(vAt.xz * 1.6 + vAt.y * 1.3), grain = nse(vec2(vAt.x + vAt.z, vAt.y * 3.5) * 2.2), up = smoothstep(.60, .66, vUp.y + (n - .5) * .45 - smoothstep(.2, .9, vEdge) * .16 * nse(vAt.xz * 8.));
        vec3 c = mix(${rgb(0x94846e)}, ${rgb(0xb5a184)}, vTone * .7 + n * .3); c = mix(c, ${rgb(0x6e6a6c)}, smoothstep(.50, .80, grain) * .25);
        c *= mix(.62, 1., smoothstep(-.1, .7, vAt.y - vBase)); float wob = nse(vAt.xz * 9. + vAt.y * 7.);
        c = mix(c, ${rgb(0xd9ccb0)}, smoothstep(.50, .95, vEdge + (wob - .5) * .6) * smoothstep(-.1, .5, vUp.y) * .7); float band = nse(vec2((vAt.x + vAt.z) * .5, vAt.y * 4.2 + (wob - .5) * .5)); c *= mix(.86, 1.07, smoothstep(.38, .55, band));
        vec2 q = vec2(vAt.x * .8 + vAt.z, vAt.y * .8 + vAt.x * .3) * 1.5; float crack = cells(q * .7).y; c = mix(c, ${rgb(0x6a5a4c)}, (1. - smoothstep(.01, .05, crack)) * smoothstep(.55, .7, nse(q * .9 + 4.)) * (1. - up) * .6);
        vec3 moss = field(vAt.xz) * mix(.85, 1.05, n); diffuseColor.rgb = mix(c, moss, up * vMoss);`,
      { vert: 'attribute float edge; attribute float tone; varying float vEdge, vTone, vBase, vMoss;', vertBody: `vEdge = edge; vTone = tone; vBase = base; vMoss = step(${WATER.toFixed(2)}, base);`, frag: 'varying float vEdge, vTone, vBase, vMoss;', soft: 0.16, open: 'solid' });
    const stoneMat = paint(`
        float n = dabs(vAt.xz * 1.7 + vAt.y * 1.3), wob = nse(vAt.xz * 9. + vAt.y * 7.); vec3 c = vDye * mix(.84, 1.10, n);
        c = mix(c, ${rgb(0x8a8272)}, smoothstep(.55, .75, nse(vec2(vAt.x + vAt.z, vAt.y * 2.4) * 1.9)) * .30);
        float rimlit = 1. - smoothstep(.70, .98, max(abs(vUp.x), max(abs(vUp.y), abs(vUp.z)))); c = mix(c, ${rgb(0xdccfb2)}, rimlit * .5 * smoothstep(-.2, .4, vUp.y));
        float damp = smoothstep(.55, .0, vAt.y - ${WATER.toFixed(2)} + (wob - .5) * .25); c = mix(c, c * vec3(.56, .62, .54), damp); c = mix(c, ${rgb(0x5f7a3c)}, smoothstep(.62, .78, nse(vAt.xz * 1.3 + vAt.y * 1.1 + 3.) + damp * .12) * .55 * smoothstep(-.3, .3, vUp.y));
        diffuseColor.rgb = c;`, { soft: 0.12, open: 'solid' });
    const timber = paint(`
        float r = nse(vec2(vLoc.x * 2.2 + vLoc.z * 9., vLoc.y * 9. + vLoc.z * 3.)), k = nse(vec2(vLoc.x * 1.1, (vLoc.y + vLoc.z) * 14.)); vec3 c = vDye * mix(.72, 1.12, smoothstep(.25, .75, r * .6 + k * .4));
        float ring = sin(length(vLoc.yz - vec2(.1, 0.)) * 90.) * .5 + .5; c = mix(c, mix(${rgb(0xd9b47c)}, ${rgb(0xb98a50)}, ring * .6), vCut); diffuseColor.rgb = c * mix(.66, 1., smoothstep(0., .22, vAt.y - vFoot));`,
      { vert: 'attribute float cut; varying float vCut, vFoot;', vertBody: 'vCut = cut; vFoot = base;', frag: 'varying float vCut, vFoot;', soft: 0.1, open: 'solid' });
    const bark = paint(`float a = atan(vLoc.x, vLoc.z), r = nse(vec2(a * 3.2 + sin(vLoc.y * 3.) * .5, vLoc.y * 1.3)); vec3 c = mix(${rgb(0x6b4a30)}, ${rgb(0xa67c4e)}, smoothstep(.35, .7, r)); c = mix(c, ${rgb(0x3a2418)}, (1. - smoothstep(.02, .10, abs(r - .5))) * .8); diffuseColor.rgb = c * mix(.6, 1., smoothstep(0., .5, vLoc.y));`, { open: 'solid' });
    const plain = paint('diffuseColor.rgb = vDye;', { side: THREE.DoubleSide });
    const core = paint('diffuseColor.rgb = vDye;', { open: 'leaf' });

    // ------------------------------------------------- what stands where
    /** Solid things on the ground: [x, z, radius] in the world, kept clear of grass and given a shadow at their foot. */
    const feet = [], houses = [];
    const stone = [], put = (g, at, tone = 0) => stone.push({ g, at, tone });

    // ---- stonework: courses of blocks round the edge, paving on top, steps, and an arch where it crosses water
    const COURSE = 0.3, sizes = [0.62, 0.46, 0.54].map(w => ({ w, g: block(w - 0.02, COURSE - 0.02, 0.36, 0.035) }));
    const slabs = [0, 1, 2].map(i => block(0.94 + i * 0.02, 0.17, 0.46, 0.03)), step = block(0.27, 0.5, 0.98, 0.03), curb = block(0.52, 0.2, 0.2, 0.035), cope = block(0.98, 0.14, 0.4, 0.04);
    /** One course of a wall from (ax, az) to (bx, bz), its outside to the right; `open(u, y)` is where an arch leaves it out. */
    function course(ax, az, bx, bz, y, k, open) {
      const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len, turn = Math.atan2(-dz, dx);
      let u = k % 2 ? -0.24 : 0, i = k;
      while (u < len - 0.06) {
        const s = sizes[i++ % 3], a = Math.max(0, u), b = Math.min(len, u + s.w), mid = (a + b) / 2;
        u += s.w;
        if (b - a < 0.08 || (open && open(mid, y + COURSE / 2))) continue;
        const inset = 0.17 - rnd() * 0.05;
        put(s.g, place(ax + dx * mid - dz * inset, y, az + dz * mid + dx * inset, turn, [(b - a) / s.w, 1, 1]), Math.floor(rnd() * 4));
      }
    }
    const arches = [];
    for (const [x0, y0, x1, y1] of stoneRects) {
      // Runs of deck over water, along x: each is an arch from its bank to its pier.
      const deckOver = x => { for (let y = y0; y <= y1; y++) if (!isStone(x, y)) return false; return land.wet(x, y0); };
      for (let x = x0; x <= x1; x++) if (deckOver(x) && !deckOver(x - 1)) {
        let e = x;
        while (e < x1 && deckOver(e + 1)) e++;
        const open = { a: x - 0.5, b: e + 0.5, left: !isStone(x - 1, y0), right: !isStone(e + 1, y0) };
        if (open.left) open.a += 0.72;
        if (open.right) open.b -= 0.72;
        const top = Math.min(...[x, e].map(i => model.at(i, y0).base)) - 0.26;
        if (open.b - open.a > 0.7) arches.push({ x: (open.a + open.b) / 2 - ox, r: (open.b - open.a) / 2, top, z0: wz(y0) - 0.5, z1: wz(y1) + 0.5 });
        x = e;
      }
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        if (!isStone(x, y)) continue;
        const c = model.at(x, y), X = wx(x), Z = wz(y);
        if (c.stairs) {
          const { dir, low, high } = c.stairs, n = 4, [dx, dz] = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[dir];
          for (let i = 0; i < n; i++) { const t = (i + 0.5) / n - 0.5, top = low + (high - low) * (i + 1) / n; put(step, place(X + dx * t, top - 0.5, Z + dz * t, dx ? 0 : Math.PI / 2), i); }
        } else for (const t of [-0.25, 0.25]) put(slabs[(x + y) % 3], place(X + (rnd() - 0.5) * 0.02, c.base - 0.165 + (rnd() - 0.5) * 0.02, Z + t, 0), Math.floor(rnd() * 4));
        const top = c.stairs ? c.stairs.low : c.base;
        // Outside faces: north, east, south, west, each with its outside to the right.
        for (const [dx, dy, a, b] of [[0, -1, [-0.5, -0.5], [0.5, -0.5]], [1, 0, [0.5, -0.5], [0.5, 0.5]], [0, 1, [0.5, 0.5], [-0.5, 0.5]], [-1, 0, [-0.5, 0.5], [-0.5, -0.5]]]) {
          const n = model.at(x + dx, y + dy), built = isStone(x + dx, y + dy), to = built ? (n.stairs ? n.stairs.low : n.base) : flat(X + dx * 0.6, Z + dy * 0.6) - 0.15;
          // Nobody sees the lowest courses of a sunk building through the water.
          const under = Math.max(to, temple ? -0.16 : -0.9);
          if (top - 0.17 - under < 0.05) continue;
          const arch = dy !== 0 && arches.find(q => Math.abs(q.x - X) < q.r + 0.5 && Math.abs(q.z0 - (Z - 0.5)) + Math.abs(q.z1 - (Z + 0.5)) < y1 - y0 + 0.1);
          let k = 0;
          for (let h = top - 0.17 - COURSE; h > under - COURSE; h -= COURSE, k++) {
            course(X + a[0], Z + a[1], X + b[0], Z + b[1], h, k + x + y, arch && ((u, v) => { const px = X + a[0] + (b[0] - a[0]) * u; return ((px - arch.x) / (arch.r + 0.12)) ** 2 + (Math.max(0, v + 0.35) / (arch.top + 0.47)) ** 2 < 1; }));
          }
          // A low kerb along a drop, with gaps where it has gone.
          if (!built && dy !== 0 && !c.stairs && c.kind !== 'low') for (const u of [-0.25, 0.25]) if (rnd() < 0.72) put(curb, place(X + u, top - 0.01, Z + dy * 0.4, (rnd() - 0.5) * 0.08), Math.floor(rnd() * 4));
        }
        if (c.kind === 'low') {
          // What is left of the parapet: a stretch of wall on the outer edge, and what fell from it.
          const out = !isStone(x, y - 1) ? -1 : 1;
          for (let k = 0; k < 2; k++) course(out < 0 ? X - 0.5 : X + 0.5, Z + out * 0.38, out < 0 ? X + 0.5 : X - 0.5, Z + out * 0.38, c.base + k * COURSE, k + x);
          put(cope, place(X - 0.03, c.base + 2 * COURSE, Z + out * 0.24, (rnd() - 0.5) * 0.06), 2);
          put(sizes[1].g, place(X + 0.22, c.base, Z - out * 0.22, 0.7 + rnd()), 1); put(sizes[2].g, place(X - 0.24, c.base, Z - out * 0.14, 2.2 + rnd(), 0.8), 0);
        }
      }
    }
    const vaults = [];
    for (const { x, r, top, z0, z1 } of arches) {
      // The ring of wedge stones on both faces, and the vault behind them.
      // Set out evenly along the curve, each stone square to it.
      const rise = top + 0.35, on = a => [x - Math.cos(a) * r, -0.35 + Math.sin(a) * rise], fine = 180, along = [0], p = [], nn = [];
      for (let i = 1; i <= fine; i++) { const [ax, ay] = on(Math.PI * (i - 1) / fine), [bx, by] = on(Math.PI * i / fine); along.push(along[i - 1] + Math.hypot(bx - ax, by - ay)); }
      const n = Math.max(5, Math.round(along[fine] / 0.3) | 1), wide = along[fine] / n, wedge = block(wide - 0.015, 0.27, 0.4, 0.03);
      const angle = s => Math.PI * along.findIndex(v => v >= s * along[fine] - 1e-6) / fine;
      for (let i = 0; i < n; i++) {
        const a = angle((i + 0.5) / n), [px, py] = on(a), square = Math.atan2(Math.cos(a) / r, Math.sin(a) / rise);
        for (const z of [z0 + 0.16, z1 - 0.16]) put(wedge, place(px, py, z, 0, 1, 0, square), i % 4);
        const a0 = angle(i / n), a1 = angle((i + 1) / n), P = (t, z) => [...on(t), z];
        for (const q of [P(a0, z0), P(a0, z1), P(a1, z1), P(a0, z0), P(a1, z1), P(a1, z0)]) { p.push(...q); nn.push(Math.cos(a), -Math.sin(a), 0); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3));
      vaults.push(g);
    }
    if (vaults.length) {
      const m = paint(`float n = dabs(vec2(vAt.z * 1.6, vAt.y * 3.)); diffuseColor.rgb = mix(${rgb(0x5d5444)}, ${rgb(0x857a64)}, n);`, { side: THREE.DoubleSide, soft: 0.1 });
      many(merge(vaults), m, [place(0, 0, 0)], { ink: false });
    }

    // ---- fallen stone: a run of rubble squares climbing out of the river is a span lying where it fell
    const fallen = model.cells.filter(c => c.kind === 'rubble' && inStone(c.x, c.y)), done = new Set();
    for (const c of fallen) {
      if (done.has(c)) continue;
      const run = [c];
      for (let n = model.at(c.x + 1, c.y); n && n.kind === 'rubble' && Math.abs(n.base - run[run.length - 1].base) <= C.LEVEL + 0.01; n = model.at(n.x + 1, n.y)) run.push(n);
      run.forEach(r => done.add(r));
      const last = run[run.length - 1], tilt = run.length > 1 ? Math.atan2(last.base - c.base, last.x - c.x) : 0.08, X = wx((c.x + last.x) / 2), Z = wz(c.y), Y = (c.base + last.base) / 2, len = (last.x - c.x + 1) / Math.cos(tilt) + 0.15;
      const n = Math.max(2, Math.round(len / 0.5)), big = block(len / n - 0.03, 0.34, 0.92, 0.05);
      for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n - 0.5) * len; put(big, place(X + Math.cos(tilt) * t + Math.sin(tilt) * 0.33, Y + Math.sin(tilt) * t - Math.cos(tilt) * 0.33, Z + (rnd() - 0.5) * 0.06, (rnd() - 0.5) * 0.06, 1, 0, tilt), i % 4); }
    }
    // Blocks of the span that went under, breaking the water round it.
    if (fallen.length) for (const c of model.cells) if (c.kind === 'water' && inStone(c.x, c.y)) for (let i = 0; i < 2; i++) {
      put(sizes[i].g, place(wx(c.x) + (rnd() - 0.5) * 0.8, -0.34 + rnd() * 0.14, wz(c.y) + (rnd() - 0.5) * 0.8, rnd() * 6, 1.05, (rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.7), i);
    }
    // Decks and steps are floors, and what stands on them is too low to hide anybody whole.
    STONE.forEach((hex, t) => {
      const by = new Map();
      for (const s of stone) if (s.tone === t) { if (!by.has(s.g)) by.set(s.g, []); by.get(s.g).push(s.at); }
      for (const [g, at] of by) many(g, { mat: stoneMat, dye: lin(hex) }, at, { base: 0, floor: true });
    });

    // ---- the pieces a map names, and the blocks it does not
    const things = Array.isArray(field.things) ? field.things : [], taken = new Set(), hearths = [];
    const span = { cart: [2, 1], cottage: [3, 3], warehouse: [5, 4], colonnade: [8, 1], portcullis: [2, 1], apse: [8, 1], relic: [2, 1], giant: [2, 2], nest: [2, 2], tent: [2, 2] };
    for (const t of things) {
      let [w, h] = span[t.piece] || [1, 1];
      if (Math.round((t.turn || 0) / 90) % 2) [w, h] = t.piece === 'cart' ? [w, h] : [h, w];
      for (let y = Math.round(t.at[1] - (h - 1) / 2); y < t.at[1] + h / 2; y++) for (let x = Math.round(t.at[0] - (w - 1) / 2); x < t.at[0] + w / 2; x++) taken.add(`${x},${y}`);
      const X = wx(t.at[0]), Z = wz(t.at[1]);
      if (t.piece === 'giant' || t.piece === 'nest' || t.piece === 'tent') feet.push([X, Z, t.piece === 'nest' ? 1.0 : 1.12]); else if (t.piece === 'cottage' || t.piece === 'warehouse') houses.push([X, Z, w / 2, h / 2]); else if (t.piece === 'cart') feet.push([X - 0.5, Z, 0.55], [X + 0.5, Z, 0.55]); else feet.push([X, Z, t.piece === 'lamp' ? 0.2 : 0.5]);
    }
    const logs = [log(1, 0.15), log(0.98, 0.17), log(1.9, 0.2)], logTones = [0x8a6238, 0x79532f, 0x9a7044];
    function woodpile(X, Z, turn) {
      const y = flat(X, Z), c = Math.cos(turn), s = Math.sin(turn);
      [[-0.3, 0], [0, 0], [0.3, 0], [-0.15, 0.27], [0.15, 0.27], [0, 0.54]].forEach(([d, h], i) => many(logs[i % 2], { mat: timber, dye: lin(logTones[i % 3]) }, [place(X + s * d, y + h - 0.02, Z + c * d, turn + (rnd() - 0.5) * 0.06, 0.95)], { base: y }));
    }
    /** What people built and left here, in wilds-wares.js: a thing each, and the cargo on the squares no thing claims. */
    function furnish() {
      const make = NS.wildsWares;
      for (const t of things) {
        const X = wx(t.at[0]), Z = wz(t.at[1]), cell = model.at(Math.round(t.at[0]), Math.round(t.at[1])), y = (cell && isStone(cell.x, cell.y) ? cell.base : flat(X, Z)) - 0.03, turn = (t.turn || 0) * Math.PI / 180;
        if (t.piece === 'warehouse') make.store(on, X, y, Z);
        else if (t.piece === 'cottage' || t.piece === 'lamp') make[t.piece](on, X, y, Z, turn);
        else if (t.piece === 'cart') make.cart(on, X, y, Z, turn, t.lean || 0);
        else if (t.piece === 'crate' || t.piece === 'barrel') make[t.piece](on, X, y, Z, turn, t.piece === 'crate' ? 0.88 : 0.95);
      }
      make.cargo(on);
    }
    timberwork();
    /** Decks on their posts, and the ladders. */
    function timberwork() {
      const cut = g => { g.setAttribute('cut', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count), 1)); return g; };
      const beams = new Map(), add = (g, tone, base, ...at) => { if (!beams.has(tone)) beams.set(tone, []); beams.get(tone).push({ g, base, floor: g === plank, at: place(...at) }); };
      const plank = cut(block(1, 0.075, 0.232, 0.018)), post = cut(block(0.15, 1, 0.15, 0.02)), bar = cut(block(1, 0.09, 0.075, 0.015)), brace = cut(block(1, 0.1, 0.07, 0.015));
      const tone = () => logTones[Math.floor(rnd() * 3)];
      for (const [x0, y0, x1, y1] of decks) {
        const top = model.at(x0, y0).base, a = wx(x0) - 0.5, b = wx(x1) + 0.5, c = wz(y0) - 0.5, d = wz(y1) + 0.5, wide = b - a, deep = d - c;
        for (let z = c + 0.125; z < d; z += 0.25) { const s = wide + 0.1 + rnd() * 0.12; add(plank, tone(), top - 1, (a + b) / 2 + (rnd() - 0.5) * 0.08, top - 0.075, z, (rnd() - 0.5) * 0.012, [s, 1, 1]); }
        for (const z of [c + 0.12, (c + d) / 2, d - 0.12]) add(bar, logTones[1], top - 1, (a + b) / 2, top - 0.2, z, 0, [wide - 0.06, 1.35, 1.5]);
        const legs = [];
        for (const x of [a + 0.12, (a + b) / 2, b - 0.12]) for (const z of [c + 0.12, d - 0.12]) {
          const foot = flat(x, z) - 0.25; legs.push([x, z, foot]); add(post, logTones[1], foot, x, foot, z, 0, [1.15, top - 0.16 - foot, 1.15]); feet.push([x, z, 0.22]);
        }
        // Crossed braces on the two long sides, and a rail round the top that leaves the ladder its gap.
        for (const z of [c + 0.12, d - 0.12]) for (const [p, q] of [[a + 0.12, (a + b) / 2], [(a + b) / 2, b - 0.12]]) {
          const low = Math.max(flat(p, z), flat(q, z)) + 0.15, high = top - 0.35, rise = high - low, l = Math.hypot(q - p, rise), roll = Math.atan2(rise, q - p);
          for (const s of [1, -1]) add(brace, logTones[0], low - 1, (p + q) / 2, (low + high) / 2, z + s * 0.05, 0, [l, 1, 1], 0, roll * s);
        }
        const gap = (x, z) => (map.ladders || []).some(l => { const [i, j] = STEP[l.to]; return Math.abs(wx(l.x) + i * 0.5 - x) < 0.35 && Math.abs(wz(l.y) + j * 0.5 - z) < 0.35; });
        const side = (ax, az, bx, bz) => {
          const n = Math.round(Math.hypot(bx - ax, bz - az)), turn = Math.abs(bx - ax) > 0.1 ? 0 : Math.PI / 2;
          for (let i = 0; i <= n; i++) add(post, logTones[2], top, ax + (bx - ax) * i / n, top - 0.02, az + (bz - az) * i / n, 0, [0.55, 0.47, 0.55]);
          for (let i = 0; i < n; i++) { const x = ax + (bx - ax) * (i + 0.5) / n, z = az + (bz - az) * (i + 0.5) / n; if (!gap(x, z)) for (const y of [0.2, 0.4]) add(bar, tone(), top, x, top + y - 0.04, z, turn, [1.04, 0.75, 0.75], 0, (rnd() - 0.5) * 0.05); }
        };
        side(a + 0.05, c + 0.05, b - 0.05, c + 0.05); side(a + 0.05, d - 0.05, b - 0.05, d - 0.05); side(a + 0.05, c + 0.05, a + 0.05, d - 0.05); side(b - 0.05, c + 0.05, b - 0.05, d - 0.05);
      }
      for (const l of map.ladders || []) {
        const [i, j] = STEP[l.to], c = model.at(l.x, l.y), up = model.at(l.x + i, l.y + j), foot = c.base - 0.05, rise = up.base + 0.42 - foot, lean = 0.2, long = Math.hypot(rise, lean), tilt = Math.atan2(lean, rise), turn = Math.atan2(i, j);
        const X = wx(l.x) + i * 0.22, Z = wz(l.y) + j * 0.22;
        for (const s of [-0.19, 0.19]) add(post, logTones[2], foot, X + j * s, foot, Z + i * s, turn, [0.46, long, 0.46], tilt);
        for (let k = 1; k * 0.21 < rise - 0.3; k++) { const y = k * 0.21, t = y / rise * lean; add(bar, logTones[0], foot, X + i * t, foot + y, Z + j * t, turn, [0.4, 0.6, 0.6]); }
      }
      for (const [tone, list] of beams) for (const { g, base, floor, at } of list) many(g, { mat: timber, dye: lin(tone) }, [at], { base, floor });
    }
    // The missing travellers, turned to stone where they stood: hands up, face hidden, or down on their knees.
    let traveller = null;
    if (ship || things.some(t => t.piece === 'statue')) {
      /** A sleeve from shoulder to elbow to wrist, wide at the cuff, and a hand. */
      const arm = (s, elbow, wrist, hand) => merge([[s, 0.07], [elbow, 0.065], [wrist, 0.075], [wrist, 0.036], [hand, 0.03], [hand, 0.001]].slice(1).map(([q, r], i, l) => { const [p, r0] = i ? l[i - 1] : [s, 0.07]; const a = V(...p), b = V(...q), d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r0, Math.max(d.length(), 0.002), 7, 1); g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.lengthSq() ? d.normalize() : V(0, 1, 0)))); g.translate(...a.add(b).multiplyScalar(0.5).toArray()); return bare(g); })), arms = (s, e, w, h) => merge([1, -1].map(k => arm(...[s, e, w, h].map(([x, y, z]) => [x * k, y, z])))), head = (x, y, z) => merge([ball(0.115, x, y, z, 1, 1.12, 1), turned([[0, 0], [0.15, 0.0], [0.13, 0.1], [0.075, 0.2], [0, 0.23]], 8).translate(x, y - 0.03, z - 0.03)]);
      const robe = (h, r) => turned([[0, 0], [r, 0], [r * 0.9, h * 0.12], [r * 0.62, h * 0.55], [r * 0.66, h * 0.8], [r * 0.42, h * 0.97], [0, h]], 10);
      const poses = [
        merge([robe(1.05, 0.3), head(0, 1.17, 0), arms([0.15, 0.93, 0], [0.33, 1.0, 0.16], [0.3, 1.27, 0.24], [0.27, 1.41, 0.22])]),
        merge([robe(1.02, 0.29), head(0, 1.11, 0.06), arms([0.15, 0.9, 0], [0.27, 0.8, 0.18], [0.11, 1.0, 0.24], [0.06, 1.12, 0.2])]),
        merge([robe(0.66, 0.34), head(0, 0.76, 0.05), arms([0.15, 0.55, 0], [0.26, 0.45, 0.2], [0.15, 0.6, 0.38], [0.05, 0.74, 0.42])]),
      ];
      let i = 0;
      traveller = (X, y, Z, turn) => many(poses[i++ % 3], { mat: stoneMat, dye: lin(0xa9aaa4) }, [place(X, y - 0.03, Z, turn, 1.08)], { base: y });
      for (const t of things) if (t.piece === 'statue') traveller(wx(t.at[0]), flat(wx(t.at[0]), wz(t.at[1])), wz(t.at[1]), (t.turn || 0) * Math.PI / 180);
    }
    const owned = [];
    const on = { model, map, many, paint, timber, plain, stoneMat, wx, wz, land, flat, rnd, LEVEL: C.LEVEL, stacks: [], lows: [], hedges: [], piers: [], traveller, group, owned };
    if (field.pool) NS.wildsPlaces.pool(on, field.pool);
    for (const t of things) if (t.piece === 'colonnade') NS.wildsPlaces.colonnade(on, wx(t.at[0]), flat(wx(t.at[0]), wz(t.at[1])), wz(t.at[1]));
    for (const [a, b, c, d] of wharves) NS.wildsPlaces.wharf(on, [a || -5, b, c < W - 1 ? c : W + 4, d]);
    if (ship) NS.wildsPlaces.ship(on, ship);
    /** A wood of giants that something has broken: snapped trunks, one that fell, a nest, and the camp of those who came for it. */
    function woodland() {
      const BARK = 0x6b5138, tall = things.filter(t => t.piece === 'giant');
      let ground = 0;
      // Furrowed bark with moss: up a standing trunk, and along a lying one.
      const furrows = (at, moss) => `float r = nse(${at}), q = nse(${at} * vec2(2.3, 1.7) + 4.); vec3 c = mix(${rgb(0x5a4030)}, ${rgb(0x9a7550)}, smoothstep(.36, .62, r)); c = mix(c, ${rgb(0xb98f62)}, smoothstep(.70, .78, r) * .7); c = mix(c, ${rgb(0x35231a)}, (1. - smoothstep(.03, .09, abs(r - .47))) * .85); c = mix(c, ${rgb(0x4a3426)}, (1. - smoothstep(.02, .06, abs(q - .5))) * .4);
        float m = ${moss}; c = mix(c, mix(${rgb(0x4c6630)}, ${rgb(0x76904a)}, smoothstep(.45, .7, q)), smoothstep(.50, .56, m)); diffuseColor.rgb = c;`;
      const standing = paint(furrows('vec2(atan(vLoc.x, vLoc.z) * 5.5 + sin(vLoc.y * 2.6) * .45, vLoc.y * .9)', 'nse(vec2(atan(vLoc.x, vLoc.z) * 2.2, vLoc.y * 1.6)) * .75 + (.75 - vLoc.y) * .24 + sin(atan(vLoc.x, vLoc.z) + 2.) * .12'), { open: 'solid' });
      const lying = paint(furrows('vec2(vLoc.z * 6.5 + sin(vLoc.x * 1.7) * .4, vLoc.x * .8)', 'nse(vec2(vLoc.x * 1.3, vLoc.z * 2.4)) * .8 + smoothstep(.25, .85, abs(vLoc.z)) * vUp.y * .30 - (1. - smoothstep(.0, .45, abs(vLoc.z))) * .16 + .02'), { open: 'solid' });
      const wood = (g, mat, at) => many(g, mat, [at], { base: ground });
      const tint = (g, hex, at, ink = true) => many(g, { mat: plain, dye: lin(hex) }, [at], { ink, base: ground });
      /** A round thing with ridges along it: `rings` of [height, radius, how deep the ridges are]. Closed at the top by a broken edge. */
      const ridged = (rings, sides, seed, jag = 0) => {
        const p = [], n = [], P = (i, s) => { const [y, r, d] = rings[i], a = s / sides * 6.283, wave = Math.sin(a * 5 + seed) * 0.5 + Math.sin(a * 11 + seed * 2) * 0.35, R = r * (1 + wave * d), up = i === rings.length - 1 ? jag * (h2(s % sides, seed) - 0.25) : 0; return [Math.cos(a) * R, y + up, Math.sin(a) * R]; };
        const face = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], q = V(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]).normalize(); p.push(...a, ...b, ...c); for (let k = 0; k < 3; k++) n.push(q.x, q.y, q.z); };
        for (let i = 1; i < rings.length; i++) for (let s = 0; s < sides; s++) { face(P(i - 1, s), P(i, s), P(i, s + 1)); face(P(i - 1, s), P(i, s + 1), P(i - 1, s + 1)); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); return g;
      };
      /** The pale torn wood inside a break. */
      const heart = (r, y, seed) => { const list = [turned([[0, y - 0.3], [r, y - 0.3], [r * 0.9, y - 0.12], [0, y - 0.05]], 14)]; for (let k = 0; k < 9; k++) { const a = h2(k, seed) * 6.283, d = Math.sqrt(h2(seed, k)) * r * 0.75, l = 0.18 + h2(k + 4, seed) * 0.42; const g = bare(new THREE.ConeGeometry(0.075, l, 4)); g.translate(Math.cos(a) * d, y - 0.12 + l / 2, Math.sin(a) * d); list.push(g); } return merge(list); };
      tall.forEach((t, i) => {
        const X = wx(t.at[0]), Z = wz(t.at[1]), y = flat(X, Z) - 0.08, turn = (t.turn || 0) * Math.PI / 180, high = t.low ? 0.95 : 2.5 + h2(i, 3) * 0.7, seed = i * 3 + 1; ground = y;
        const rings = [[0, 1.18, 0.2], [0.14, 1.0, 0.17], [0.42, 0.86, 0.12], [1.0, 0.78, 0.08], [high, t.low ? 0.8 : 0.72, 0.07]].filter(([q], k, l) => k === l.length - 1 || q < high - 0.1);
        wood(ridged(rings, 22, seed, t.low ? 0.3 : 0.75), standing, place(X, y, Z, turn));
        tint(heart(0.66, high, seed), 0xd9b071, place(X, y, Z, turn));
        // Roots reaching out over the ground, and shelves of fungus.
        for (let k = 0; k < 5; k++) { const a = k * 1.257 + seed, r = 1.18 + h2(k, seed) * 0.2; const g = bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(Math.cos(a) * 0.7, 0.42, Math.sin(a) * 0.7), V(Math.cos(a) * 1.0, 0.2, Math.sin(a) * 1.0), V(Math.cos(a + 0.18) * r, 0.02, Math.sin(a + 0.18) * r)]), 5, 0.13, 5)); wood(g, standing, place(X, y, Z, turn)); }
        if (!t.low) for (let k = 0; k < 4; k++) { const a = 0.9 + k * 0.34; tint(turned([[0, 0], [0.2, 0.02], [0.22, 0.05], [0, 0.1]], 9), 0xe0a25a, place(X + Math.cos(a - turn) * 0.8, y + 0.55 + k * 0.23, Z + Math.sin(a - turn) * 0.8, 0, 1 - k * 0.13)); }
        else tops.push([X, y + 0.9, Z, 0.4, 6]);
      });
      for (const [x0, y0, x1, y1] of trunks) {
        const top = model.at(x0, y0).base, a = wx(x0) - 0.5, b = wx(x1) + 0.5, Z = (wz(y0) + wz(y1)) / 2, long = b - a, seed = 7; ground = top;
        // Lying down: round below, trodden nearly flat on top.
        const g = ridged([[0, 0.96, 0.05], [long * 0.3, 1.0, 0.05], [long * 0.62, 0.97, 0.05], [long, 0.92, 0.06]], 20, seed, 0.5), p = g.attributes.position, n = g.attributes.normal;
        for (let i = 0; i < p.count; i++) { const l = p.getY(i), u = p.getX(i), w = p.getZ(i), m = n.getY(i), e = n.getX(i), f = n.getZ(i), flatTop = u > 0.5; const over = u > 0 ? 0.52 * Math.min(1, u * 1.35) ** 0.8 : u; p.setXYZ(i, b - l - long / 2 - a, over, w); n.setXYZ(i, -m, e, f); }
        for (let i = 0; i < p.count; i += 3) { const A = V(p.getX(i), p.getY(i), p.getZ(i)), B = V(p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)), D = V(p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)), q = B.sub(A).cross(D.sub(A)).normalize(); for (let k = 0; k < 3; k++) n.setXYZ(i + k, q.x, q.y, q.z); }
        wood(g, lying, place((a + b) / 2, top - 0.5, Z));
        for (const [x, s] of [[a, -1], [b, 1]]) { const h = heart(0.8, 0.05, 5); h.rotateZ(-s * Math.PI / 2); tint(h, 0xd9b071, place(x, top - 0.5, Z, 0, [1, 0.62, 1])); }
        // Moss along the top, and the stubs of branches down the sides.
        for (let k = 0; k < 16; k++) { const x = a + 0.4 + h2(k, 1) * (long - 0.8), z = Z + (h2(k, 2) > 0.5 ? 1 : -1) * (0.55 + h2(k, 3) * 0.35); tops.push([x, top - 0.04, z, 0.2, 5]); }
        for (const [u, s] of [[0.22, 1], [0.46, -1], [0.63, 1], [0.8, -1]]) tint(rod(0.1, 0.62, 0, 0.2, 0, s * 1.05), BARK, place(a + long * u, top - 0.5, Z + s * 0.9, 0));
      }
      for (const t of things) {
        const X = wx(t.at[0]), Z = wz(t.at[1]), y = flat(X, Z), turn = (t.turn || 0) * Math.PI / 180; ground = y;
        if (t.piece === 'nest') {
          // Whole branches laid round and round, and what is left of its meals.
          for (let k = 0; k < 42; k++) { const a = k * 2.4, ring = 0.92 + (h2(k, 1) - 0.5) * 0.34; const g = rod(0.028 + h2(k, 2) * 0.026, 0.95 + h2(k, 3) * 0.55, 0, 0, 0); g.rotateZ(Math.PI / 2 + (h2(k, 4) - 0.5) * 0.5); tint(g, [0x7d6040, 0x977650, 0x5f4830][k % 3], place(X + Math.cos(a) * ring, y + 0.05 + h2(k, 5) * 0.26, Z + Math.sin(a) * ring, -a + Math.PI / 2 + (h2(k, 6) - 0.5) * 0.7), k % 2 === 0); }
          const BONE = 0xe9e0c6;
          for (let k = 0; k < 5; k++) { const r = 0.3 - Math.abs(k - 2) * 0.035, g = bare(new THREE.TorusGeometry(r, 0.024, 5, 10, Math.PI * 1.15)); g.rotateZ(-0.24); tint(g, BONE, place(X - 0.3, y + 0.08, Z - 0.3 + k * 0.15, 0.2)); }
          for (let k = 0; k < 7; k++) { const a = k * 1.9, d = 0.35 + h2(k, 7) * 0.9; const g = merge([rod(0.026, 0.34, 0, 0, 0), ...[-0.17, 0.17].map(e => bare(new THREE.IcosahedronGeometry(0.055, 0)).translate(0, e, 0))]); g.rotateZ(Math.PI / 2); tint(g, BONE, place(X + Math.cos(a) * d, y + 0.07, Z + Math.sin(a) * d, h2(k, 8) * 6)); }
          tint(merge([ball(0.17, 0, 0.13, 0, 1, 0.85, 1.1), box(0.17, 0.1, 0.17, 0, 0.0, 0.14, 0.03)]), BONE, place(X + 0.42, y + 0.02, Z + 0.35, 0.7)); tint(merge([ball(0.045, -0.07, 0.13, 0.15), ball(0.045, 0.07, 0.13, 0.15)]), 0x3a2f28, place(X + 0.42, y + 0.02, Z + 0.35, 0.7), false);
        } else if (t.piece === 'tent') {
          // A ridge tent of waxed canvas, one flap tied back.
          const wide = 0.86, high = 1.5, long = 0.92, tri = (a, b, c) => [a, b, c], sheet = faces => { const p = [], n = []; for (const f of faces) for (const [a, b, c] of [f, [f[0], f[2], f[1]]]) { const q = V(...b).sub(V(...a)).cross(V(...c).sub(V(...a))).normalize(); p.push(...a, ...b, ...c); for (let k = 0; k < 3; k++) n.push(q.x, q.y, q.z); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); return g; };
          const L = z => [-wide, 0, z], R = z => [wide, 0, z], T = z => [0, high, z], S = (s, z) => [s * wide * 0.46, high * 0.44, z];
          const side = s => { const e = s < 0 ? L : R; return [tri(e(-long), S(s, -long * 0.96), S(s, long * 0.96)), tri(e(-long), S(s, long * 0.96), e(long)), tri(S(s, -long * 0.96), T(-long), T(long)), tri(S(s, -long * 0.96), T(long), S(s, long * 0.96))]; };
          tint(sheet(side(-1)), 0xc9a86a, place(X, y, Z, turn)); tint(sheet(side(1)), 0xb8945a, place(X, y, Z, turn));
          tint(sheet([tri(L(-long + 0.04), R(-long + 0.04), T(-long + 0.04))]), 0xa5814c, place(X, y, Z, turn)); tint(sheet([tri(L(long - 0.05), [-0.12, 0, long - 0.05], T(long - 0.05)), tri(R(long - 0.05), [0.5, 0, long + 0.12], T(long - 0.05))]), 0xb18d55, place(X, y, Z, turn)); tint(sheet([tri([-wide * 0.9, 0.01, long - 0.12], [wide * 0.9, 0.01, long - 0.12], [0, high * 0.95, long - 0.12])]), 0x3b2c22, place(X, y, Z, turn), false);
          tint(merge([rod(0.04, 1.75, 0, 0.8, long), rod(0.04, 1.75, 0, 0.8, -long)]), 0x79532f, place(X, y, Z, turn)); tint(rod(0.035, long * 2 + 0.3, 0, 0, 0, Math.PI / 2), 0x79532f, place(X, y + high, Z, turn));
        } else if (t.piece === 'campfire') {
          for (let k = 0; k < 9; k++) { const a = k * 0.698; many(kinds[k % 6], rockMat, [place(X + Math.cos(a) * 0.36, y - 0.04, Z + Math.sin(a) * 0.36, k, [0.12, 0.17, 0.12])]); }
          for (let k = 0; k < 4; k++) tint(rod(0.05, 0.56, 0, 0.13, 0, 1.2, k * 0.8), 0x4a3526, place(X, y, Z, k * 1.57));
          hearths.push([X, y + 0.1, Z]);
          tint(merge([rod(0.03, 1.0, 0, 0.45, -0.46, 0.12), rod(0.03, 1.0, 0, 0.45, 0.46, -0.12), rod(0.025, 1.05, 0, 0.88, 0, Math.PI / 2), rod(0.01, 0.26, 0, 0.75, 0)]), 0x5d4632, place(X, y, Z, 0.5)); tint(turned([[0, 0.44], [0.12, 0.45], [0.17, 0.54], [0.15, 0.64], [0, 0.63]], 10), 0x3b3634, place(X, y, Z));
        }
      }
    }
    for (const t of things) if (t.piece === 'woodpile') woodpile(wx(t.at[0]), wz(t.at[1]), (t.turn || 0) * Math.PI / 180);

    const rnd2 = W3.seeded(23), kinds = Array.from({ length: 6 }, () => chunk(rnd2, 1, 1, 0.85, 6)), rocks = kinds.map(() => []);
    // Plainer stones for long rock faces, where dozens stand shoulder to shoulder.
    const facing = Array.from({ length: 5 }, () => chunk(rnd2, 1, 1, 0.9, 2)), face = facing.map(() => []);
    const crownsOf = { oak: [], pine: [], bush: [] }, ferns = [];
    const tops = [];
    woodland();
    let trees = 0;
    for (const c of model.cells) {
      const X = wx(c.x), Z = wz(c.y), h = c.kind === 'tall' || c.kind === 'boulder' ? flat(X, Z) : c.base, r1 = h2(c.x + 0.3, c.y + 0.7), pick = Math.floor(r1 * 6);
      const inWater = land.wet(c.x, c.y);
      if (taken.has(`${c.x},${c.y}`) || aboard(c.x, c.y)) continue;
      if (cargo && (c.kind === 'low' || c.kind === 'tall') && !isStone(c.x, c.y)) { (c.kind === 'tall' ? on.stacks : on.lows).push({ x: X, y: c.base, z: Z, seed: c.x * 3 + c.y * 5 }); feet.push([X, Z, 0.55]); continue; }
      if (arena && (c.kind === 'tall' || c.kind === 'wall' || (c.kind === 'low' && !isStone(c.x, c.y)))) {
        on.piers.push({ x: X, y: c.base, z: Z, tall: c.kind === 'tall', wall: c.kind === 'wall', top: 4 * C.LEVEL, low: Math.min(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => (model.at(c.x + a, c.y + b) || c).base)) - 0.05, turn: Math.abs(X) * 0.8 > Math.abs(Z) ? Math.PI / 2 : 0, ring: c.base < 0.1, seed: c.x * 3 + c.y * 5 }); feet.push([X, Z, 0.55]);
        continue;
      }
      if (temple && (c.kind === 'tall' || c.kind === 'low')) { on.piers.push({ x: X, y: c.base, z: Z, tall: c.kind === 'tall', seed: c.x * 3 + c.y * 5 }); feet.push([X, Z, 0.5]); if (c.kind === 'tall') tops.push([X, c.base + 1.7, Z, 0.25, 6]); continue; }
      if (garden && (c.kind === 'tall' || c.kind === 'low') && !(c.kind === 'low' && isStone(c.x, c.y))) {
        const next = (a, b) => { const n = model.at(c.x + a, c.y + b); return n && n.kind === 'tall' && !taken.has(`${n.x},${n.y}`); }, row = next(1, 0) && next(-1, 0), column = next(0, 1) && next(0, -1);
        on.hedges.push({ x: X, y: c.base, z: Z, tall: c.kind === 'tall', corner: !row && !column && c.x > 0 && c.x < W - 1 && c.y > 0 });
        if (c.kind === 'tall') tops.push([X, c.base + 1.6, Z, 0.3, 12]);
        continue;
      }
      const wetNear = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => model.kindAt(c.x + a, c.y + b) === 'water');
      const foot = wetNear && !inWater ? h - 0.4 : h - 0.06;
      if (!inWater && (c.kind === 'boulder' || c.kind === 'tall')) tops.push([X, h + (c.kind === 'tall' ? 1.68 : 0.55), Z, 0.3, 12]);
      if (c.kind === 'boulder') {
        rocks[pick].push(place(X, foot, Z, r1 * 6, [0.5, 0.62 + (h - foot), 0.5])); rocks[(pick + 2) % 6].push(place(X + 0.3, foot, Z + 0.28, r1 * 9, [0.24, 0.3 + (h - foot), 0.24]));
        feet.push([X, Z, 0.5]);
      } else if (c.kind === 'tall') {
        rocks[pick].push(place(X, foot, Z, r1 * 6, [0.52, 1.75 + (h - foot), 0.5])); rocks[(pick + 1) % 6].push(place(X - 0.26, foot, Z + 0.26, r1 * 11, [0.32, 0.95 + (h - foot), 0.3])); rocks[(pick + 3) % 6].push(place(X + 0.34, foot, Z - 0.16, r1 * 5, [0.24, 0.5 + (h - foot), 0.26]));
        feet.push([X, Z, 0.56]);
      } else if (c.kind === 'tree') {
        trees++;
        (noise(c.x * 0.31, c.y * 0.31 + 4) > 0.5 ? crownsOf.oak : crownsOf.pine).push(place(X, h - 0.05, Z, r1 * 6, 0.72 + h2(c.y, c.x) * 0.16));
        feet.push([X, Z, 0.55]);
      } else if (c.kind === 'bracken') {
        for (let k = 0; k < 2; k++) { const a = k * 3.14 + r1 * 6, d = 0.25, X1 = X + Math.cos(a) * d, Z1 = Z + Math.sin(a) * d; ferns.push(place(X1, flat(X1, Z1) - 0.04, Z1, a * 3, 0.98 + h2(c.x * 3 + k, c.y) * 0.34)); }
        feet.push([X, Z, 0.5]);
      } else if (c.kind === 'overgrowth') {
        crownsOf.bush.push(place(X, h - 0.05, Z, r1 * 6, 0.84 + h2(c.y, c.x) * 0.14));
        feet.push([X, Z, 0.45]);
      } else if (c.kind === 'low' && !isStone(c.x, c.y)) {
        many(logs[1], { mat: timber, dye: lin(logTones[pick % 3]) }, [place(X, h - 0.03, Z, r1 * 3, [0.95, 1.45, 1.45])], { base: h });
        feet.push([X, Z, 0.45]);
      } else if (c.kind === 'wall' && !isStone(c.x, c.y)) {
        rocks[pick].push(place(X, h - 0.1, Z, r1 * 6, [0.62, 1.7 + r1 * 0.4, 0.62])); feet.push([X, Z, 0.6]);
      } else if (c.kind === 'rubble' && !inStone(c.x, c.y)) {
        for (let i = 0; i < 4; i++) rocks[(pick + i) % 6].push(place(X + (rnd() - 0.5) * 0.7, h - 0.04, Z + (rnd() - 0.5) * 0.7, rnd() * 6, 0.1 + rnd() * 0.08));
      }
    }
    // Ledges of 10 ft or more in natural ground are faced with rock.
    for (const c of model.cells) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = model.at(c.x + dx, c.y + dy);
      if (!n || inStone(c.x, c.y) || inStone(n.x, n.y) || aboard(c.x, c.y) || aboard(n.x, n.y) || c.kind === 'wall' || n.kind === 'wall' || groundAt(c) - groundAt(n) < C.LEVEL * 1.9) continue;
      const foot = n.kind === 'water' ? n.base - 0.5 : n.base - 0.1;
      // A high cliff is made of bigger stones, one to a square.
      const high = groundAt(c) - groundAt(n) > C.LEVEL * (field.bigStones ? 1.9 : 2.9), girth = high ? 0.6 : 0.36;
      for (const t of high ? [rnd() * 0.16 - 0.08] : [-0.27, 0.27]) {
        const X = wx(c.x) + dx * 0.42 + dy * t, Z = wz(c.y) + dy * 0.42 + dx * t, k = Math.floor(rnd() * 5);
        face[k].push(place(X, foot, Z, rnd() * 6, [girth, groundAt(c) - foot + 0.04, girth * (high ? 0.85 : 1)]));
        tops.push([X, groundAt(c) + 0.02, Z, 0.3, 5]);
      }
    }
    // Steps in natural ground: stone treads set in the bank, from the ground below it to the ground above.
    const tread = block(1, 1, 0.42, 0.045);
    for (const c of model.cells) if (c.stairs && !inStone(c.x, c.y) && !aboard(c.x, c.y)) {
      if (planked(wx(c.x), wz(c.y))) { NS.wildsPlaces.steps(on, c, STEP[c.stairs.dir]); continue; }
      const [dx, dz] = STEP[c.stairs.dir], back = model.at(c.x - dx, c.y - dz), low = back ? Math.min(back.base, c.base) : c.base, high = c.stairs.high, n = 6, from = low < c.base ? -1.05 : -0.5;
      for (let i = 0; i < n; i++) {
        const t = from + (0.5 - from) * (i + 0.5) / n, top = low + (high - low) * (i + 1) / n - 0.03;
        many(tread, { mat: stoneMat, dye: lin([0xb5a184, 0xa8967a, 0xbfae90][Math.floor(rnd() * 3)]) }, [place(wx(c.x) + dx * t + (dz ? (rnd() - 0.5) * 0.08 : 0), low - 0.3, wz(c.y) + dz * t + (dx ? (rnd() - 0.5) * 0.08 : 0), (dx ? Math.PI / 2 : 0) + (rnd() - 0.5) * 0.09, [0.99, top - low + 0.3, 1])], { base: low });
      }
      feet.push([wx(c.x), wz(c.y), 0.62], [wx(c.x) - dx * 0.7, wz(c.y) - dz * 0.7, 0.5]);
      // A stone at each open side holds the bank back.
      for (const s of [1, -1]) { const m = model.at(c.x + dz * s, c.y + dx * s); if (m && !m.stairs) for (const t of [-0.45, 0.2]) { const X = wx(c.x) + dx * t + dz * s * 0.56, Z = wz(c.y) + dz * t + dx * s * 0.56; rocks[Math.floor(rnd() * 6)].push(place(X, low - 0.15, Z, rnd() * 6, [0.33, (high - low) * (0.45 + (t + 0.6) * 0.62) + 0.25, 0.33])); } }
    }
    // A boulder is too low to need opening; a standing stone or a cliff is not. A rock is one tile tall before it is stretched.
    const isLow = a => a.elements[5] <= W3.LOW;
    kinds.forEach((g, i) => { many(g, rockMat, rocks[i].filter(a => !isLow(a))); many(g, rockMat, rocks[i].filter(isLow), { floor: true }); });
    facing.forEach((g, i) => many(g, rockMat, face[i]));

    // ---------------------------------------------------- trees and bushes
    const leafVert = 'attribute vec2 corner; attribute float tint; varying float vTint; uniform float grow, wind;';
    const leafBody = `{ float s = 1.;
        #ifdef USE_INSTANCING
          s = length(instanceMatrix[1].xyz);
        #endif
        mvPosition.xy += corner * s * grow; mvPosition.x += sin(wind * 1.6 + position.x * 2. + position.z * 1.7) * .018 * s; gl_Position = projectionMatrix * mvPosition; vTint = tint; }`;
    const leafMat = (pic, tones, top) => paint(`float v = diffuseColor.r; float h = clamp(vLoc.y / ${top.toFixed(2)}, 0., 1.); vec3 c = mix(${rgb(tones[0])}, ${rgb(tones[1])}, clamp(vTint * .55 + h * .6, 0., 1.)); c = mix(c, ${rgb(tones[2])}, smoothstep(.72, 1., v) * smoothstep(.35, .95, h * .6 + vTint * .5) * .7); diffuseColor.rgb = c * mix(.72, 1.10, smoothstep(.2, .9, v));`,
      { map: pic, soft: 0.2, after: 'vec3 eye = normalize(cameraPosition - vAt); float glow = pow(1. - clamp(dot(eye, vUp), 0., 1.), 2.5) * smoothstep(-.1, .7, vUp.y); outgoingLight += diffuseColor.rgb * glow * .55;', alphaTest: 0.5, side: THREE.DoubleSide, vert: leafVert, vertBody: leafBody, frag: 'varying float vTint;', open: 'leaf' });
    const crowns = [], { broad, needle } = W3.leafCards();
    function tree({ trunk, balls, per, size, roll, centre, pic, tones, top }, places) {
      if (!places.length) return;
      many(merge(trunk.map(t => limb(t))), bark, places);
      const inner = merge(balls.map(([x, y, z, r, f = 1]) => { const b = new THREE.IcosahedronGeometry(r * (r < 0.4 ? 0.3 : 0.7), 1); b.scale(1, f, 1); b.translate(x, y, z); b.deleteAttribute('uv'); return b.index ? b.toNonIndexed() : b; }));
      many(inner, { mat: core, dye: lin(tones[0]).lerp(lin(tones[1]), 0.3) }, places, { ink: false });
      const g = crown(rnd, balls, per, size, roll, centre);
      crowns.push([g, places.length]);
      many(g, leafMat(pic, tones, top), places, { ink: false, cast: false, keep: true });
    }
    for (const t of things) if (t.piece === 'urn') NS.wildsPlaces.urn(on, wx(t.at[0]), model.at(...t.at).base, wz(t.at[1]), crownsOf.bush);
    if (arena) {
      NS.wildsPlaces.arena(on, (field.gates || []).map(([x, y, broken]) => [wx(x), 0, wz(y), broken]));
      for (const t of things) if (t.piece === 'banner' || t.piece === 'portcullis') { const c = model.at(Math.floor(t.at[0]), t.at[1]); NS.wildsPlaces[t.piece](on, wx(t.at[0]), c.base, wz(t.at[1])); }
    }
    if (temple) {
      const isWater = (x, y) => model.kindAt(x, y) === 'water';
      NS.wildsPlaces.shrine(on, field.pads ? model.cells.filter(c => c.kind === 'water' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => model.at(c.x + a, c.y + b) && !isWater(c.x + a, c.y + b))).map(c => [wx(c.x), wz(c.y)]) : []);
      for (const t of things) if (t.piece === 'apse' || t.piece === 'relic') NS.wildsPlaces[t.piece](on, wx(t.at[0]), model.at(Math.floor(t.at[0]), t.at[1]).base, wz(t.at[1]));
    }
    if (on.hedges.length) NS.wildsPlaces.hedges(on, tall => leafMat(broad, [0x3c6236, 0x64883f, 0xa9b85a], tall), core);
    const OAK = [0x3f6a3a, 0x7a9a42, 0xc9cc62], PINE = [0x35614c, 0x57845a, 0xa3b86c], BUSH = [0x4a6e38, 0x889f48, 0xd2cc6c];
    tree({ trunk: [[[0, -0.1, 0, 0.27], [0.03, 0.5, 0, 0.17], [-0.04, 1.2, 0.04, 0.14], [0.05, 1.9, 0, 0.1], [0, 2.6, 0, 0.05]], [[0, 1.2, 0, 0.09], [0.45, 1.65, 0.12, 0.06], [0.75, 2.0, 0.2, 0.03]], [[0, 1.3, 0, 0.08], [-0.45, 1.7, -0.1, 0.05], [-0.7, 2.0, -0.1, 0.03]]],
      balls: [[0, 2.85, 0, 0.85, 0.85], [0.85, 2.25, 0.25, 0.68, 0.8], [-0.85, 2.3, -0.15, 0.7, 0.8], [0.1, 2.2, 0.85, 0.62, 0.8], [-0.1, 2.35, -0.85, 0.62, 0.8]], per: 66, size: 0.385, roll: true, centre: [0, 2.0, 0], pic: broad, tones: OAK, top: 3.6 }, crownsOf.oak);
    const tiers = Array.from({ length: 5 }, (_, i) => {
      const k = i / 4, r = 0.98 * (1 - k) + 0.2, y = 0.95 + i * 0.62, m = Math.max(1, Math.round(7 * (1 - k * 0.7)));
      return i === 4 ? [[0, y - 0.15, 0, 0.3, 1.1], [0, y + 0.18, 0, 0.2, 1.5]] : Array.from({ length: m }, (_, j) => { const a = j / m * 6.283 + i * 0.6; return [Math.cos(a) * r * 0.6, y, Math.sin(a) * r * 0.6, r * 0.5, 0.6]; });
    }).flat();
    tree({ trunk: [[[0, -0.1, 0, 0.2], [0.02, 0.4, 0, 0.13], [0, 1.8, 0, 0.1], [0, 3.4, 0, 0.03]]], balls: tiers, per: 46, size: 0.385, roll: false, centre: [0, 0.9, 0], pic: needle, tones: PINE, top: 3.9 }, crownsOf.pine);
    tree({ trunk: [[[0, -0.1, 0, 0.05], [0, 0.2, 0, 0.03]]], balls: [[0, 0.3, 0, 0.45, 0.8], [0.4, 0.22, 0.12, 0.33, 0.8], [-0.36, 0.24, -0.1, 0.35, 0.8], [0.05, 0.2, 0.38, 0.3, 0.8]], per: 120, size: 0.225, roll: true, centre: [0, 0, 0], pic: broad, tones: BUSH, top: 0.8 }, crownsOf.bush);

    // --------------------------------------------------------- the paths
    const paths = (Array.isArray(field.paths) ? field.paths : []).map(p => p.map(([x, y]) => [wx(x), wz(y)]));
    const yards = Array.isArray(field.yards) ? field.yards : [];
    function onPath(x, z) {
      let d = 9;
      for (const [a, b, c, e] of yards) d = Math.min(d, 0.45 + Math.max(wx(a) - 0.5 - x, x - wx(c) - 0.5, wz(b) - 0.5 - z, z - wz(e) - 0.5));
      for (const p of paths) for (let i = 1; i < p.length; i++) {
        const [ax, az] = p[i - 1], [bx, bz] = p[i], t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1);
        d = Math.min(d, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
      }
      return Math.max(0, d) + (noise(x * 2.1, z * 2.1) - 0.5) * 0.5 + Math.sin(x * 0.5 + z * 0.4) * 0.15;
    }

    // ---- the wood round about
    const wood = [], rand = W3.seeded(91);
    /** In the stream above the falls, which is as high as the banks. */
    const upstream = (x, z) => falls != null && z < -oz && [-1.4, 0, 1.4].some(d => land.wet(clamp(Math.round(x + d + ox + Math.sin((z + oz) * 0.22) * 2.2), 0, W - 1), 0));
    for (let k = 0; k < 500 && wood.length < (opts.lite ? 26 : 40); k++) {
      const a = rand() * 6.283, r = rand() * 9 + 2.6, x = Math.cos(a) * (W / 2 + r), z = Math.sin(a) * (H / 2 + r);
      if (Math.max(Math.abs(x) - W / 2, Math.abs(z) - H / 2) < 1.8 || flat(x, z) < 0.35 || upstream(x, z) || onPath(x, z) < 1.7 || noise(x * 0.2 + 5, z * 0.2) < 0.4) continue;
      wood.push(place(x, flat(x, z) - 0.05, z, rand() * 6, 0.9 + rand() * 0.5));
    }
    tree({ trunk: [[[0, -0.1, 0, 0.18], [0, 1.2, 0, 0.1]]], balls: [[0, 1.5, 0, 0.85, 0.8], [0, 2.3, 0, 0.6, 0.9], [0, 3.1, 0, 0.34, 1.3]], per: 26, size: 0.5, roll: false, centre: [0, 0.9, 0], pic: needle, tones: PINE, top: 3.6 }, wood);

    // -------------------------------------------------------- the ground
    const N = opts.lite ? 3 : 4;
    const axis = half => { const o = []; for (let i = -half * N; i <= half * N; i++) o.push(i / N); let s = 1 / N, v = half; while (v < FAR) { s = Math.min(2.4, s * 1.42); v += s; o.push(v); o.unshift(-v); } return o; };
    {
      const xs = axis(Math.ceil(W / 2) + 1), zs = axis(Math.ceil(H / 2) + 1), nx = xs.length - 1, nz = zs.length - 1, pos = [], nor = [], way = [], sha = [], idx = [];
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const x = xs[i], z = zs[j], e = 0.08, h = flat(x, z), dx = (flat(x + e, z) - flat(x - e, z)) / (2 * e), dz = (flat(x, z + e) - flat(x, z - e)) / (2 * e), l = Math.hypot(dx, 1, dz);
        pos.push(x, h, z); nor.push(-dx / l, 1 / l, -dz / l);
        way.push(smooth(1.05, 0.55, onPath(x, z)));
        let s = 0;
        for (const [a, b, r] of feet) s = Math.max(s, smooth(r * 1.7, r * 0.6, Math.hypot(x - a, z - b)));
        for (const [a, b, w, d] of houses) s = Math.max(s, smooth(0.55, 0, Math.max(Math.abs(x - a) - w, Math.abs(z - b) - d)));
        if (seats) { for (const c of model.cells) if (inStone(c.x, c.y)) s = Math.max(s, smooth(0.6, 0, Math.max(Math.abs(wx(c.x) - x), Math.abs(wz(c.y) - z)) - 0.5)); }
        else for (const [a, b, c, d] of stoneRects) s = Math.max(s, smooth(0.6, 0, Math.max(wx(a) - 0.5 - x, x - wx(c) - 0.5, wz(b) - 0.5 - z, z - wz(d) - 0.5)));
        sha.push(s);
        if (i < nx && j < nz) { const a = j * (nx + 1) + i, c = a + nx + 1; idx.push(a, c, a + 1, a + 1, c, c + 1); }
      }
      const g = new THREE.BufferGeometry();
      for (const [k, a, s] of [['position', pos, 3], ['normal', nor, 3], ['way', way, 1], ['sha', sha, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s));
      g.setIndex(idx);
      kit.count.still += idx.length / 3;
      const mat = paint(`
          float n = dabs(vAt.xz * 1.15), f = nse(vAt.xz * 7.), stroke = nse(vec2(vAt.x * 9. + nse(vAt.xz * 2.) * 3., vAt.z * 3.2)), out_ = length(vAt.xz);
          vec3 c = field(vAt.xz) * mix(.70, .76, stroke) * mix(1., 1.30, smoothstep(rim + 2., rim + 7., out_));
          vec3 pe = cells(vAt.xz * 3.1), dirt = mix(${rgb(0x9a7446)}, ${rgb(0xc49c62)}, smoothstep(.35, .55, dabs(vAt.xz * vec2(.9, 2.4)))); float peb = step(.72, pe.z) * smoothstep(.30, .26, pe.x); dirt = mix(dirt, ${rgb(0x6b4e30)}, step(.72, pe.z) * smoothstep(.36, .32, pe.x) * .8); dirt = mix(dirt, mix(${rgb(0xb7a68a)}, ${rgb(0xd9c9a6)}, smoothstep(.2, .05, pe.x)), peb);
          float w = vWay + (f - .5) * .55 + (n - .5) * .3, path = smoothstep(.46, .52, w); c = mix(c, ${rgb(0x4a5a26)}, smoothstep(.36, .44, w) * (1. - path) * .7); c = mix(c, dirt, path);
          c = mix(c, mix(${rgb(0x7d6446)}, ${rgb(0x9a8058)}, stroke), smoothstep(.80, .66, vUp.y) * (1. - smoothstep(rim, rim + 3., out_)));
          float shore = vAt.y - ${(WATER + 0.2).toFixed(2)} + (f - .5) * .07; vec3 sand = mix(${rgb(0xb59a68)}, ${rgb(0xdcc48e)}, smoothstep(.4, .6, n)); c = mix(c, ${rgb(0x5a5a2c)}, smoothstep(.10, .04, shore) * .8); c = mix(c, sand, smoothstep(.02, -.03, shore));
          vec3 st = cells(vAt.xz * 2.3); vec3 bedc = mix(${rgb(0xa89a70)}, mix(${rgb(0x8f8a70)}, ${rgb(0xc4b890)}, fract(st.z * 7.)), step(.55, st.z) * smoothstep(.34, .29, st.x)); c = mix(c, mix(bedc, ${rgb(0x6f7a68)}, smoothstep(-.40, -.62, vAt.y)), smoothstep(-.24, -.34, vAt.y));
          float s = smoothstep(.25, .75, vSha + (n - .5) * .35); c = mix(c, c * vec3(.50, .56, .62), s * .85);
          float ash = texture2D(press, vAt.xz / pressBox + .5).g; c = mix(c, ${rgb(0x2e2620)}, smoothstep(.25, .6, ash + (f - .5) * .4) * .86); diffuseColor.rgb = c;`,
        { vert: 'attribute float way, sha; varying float vWay, vSha;', vertBody: 'vWay = way; vSha = sha;', frag: 'varying float vWay, vSha;', soft: 0.12 });
      const ground = new THREE.Mesh(g, mat);
      ground.castShadow = ground.receiveShadow = true;
      ground.name = 'board3d:land';
      group.add(ground);
    }

    // --------------------------------------------------------- the grass
    // Tufts the colour of the ground at their foot, in drifts that share a lean and a height. The wind bends whole
    // drifts and lights them as it passes.
    const clumpAt = (x, z) => {
      const s = 0.85, i = Math.floor(x / s), j = Math.floor(z / s);
      let best = 9, who = [0, 0];
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const d = Math.hypot((i + a + h2(i + a, j + b)) * s - x, (j + b + h2(i + a + 31, j + b + 17)) * s - z); if (d < best) { best = d; who = [i + a, j + b]; } }
      return { d: best / s, lean: (h2(who[0] + 5, who[1] + 9) - 0.5) * 2.6, tall: h2(who[0] + 71, who[1] + 3) };
    };
    const covered = (x, z) => planked(x, z) || inside(Math.round(x + ox), Math.round(z + oz))
      || (seats ? [[0, 0], [0.08, 0], [-0.08, 0], [0, 0.08], [0, -0.08]].some(([a, b]) => inStone(Math.round(x + a - wx(0)), Math.round(z + b - wz(0)))) : false)
      || !seats && stoneRects.some(([a, b, c, d]) => x > wx(a) - 0.58 && x < wx(c) + 0.58 && z > wz(b) - 0.58 && z < wz(d) + 0.58)
      || houses.some(([a, b, w, d]) => Math.abs(x - a) < w - 0.05 && Math.abs(z - b) < d - 0.05)
      || feet.some(([a, b, r]) => Math.hypot(x - a, z - b) < r * 0.55);
    const BANK = WATER + 0.16, PREVAIL = -0.35, spots = [], outer = [], plumes = [], flowers = [[], [], []];
    const steep = (x, z, e, most) => Math.abs(flat(x + e, z) - flat(x - e, z)) > most || Math.abs(flat(x, z + e) - flat(x, z - e)) > most;
    for (let x = -W / 2; x < W / 2; x += 0.235) for (let z = -H / 2; z < H / 2; z += 0.235) {
      const a = x + (rnd() - 0.5) * 0.24, b = z + (rnd() - 0.5) * 0.24, h = flat(a, b);
      if (h < BANK || covered(a, b) || onPath(a, b) < 0.86 || steep(a, b, 0.15, 0.24)) continue;
      const c = clumpAt(a, b), edge = Math.min(1, 0.45 + smooth(BANK, BANK + 0.2, h) * 0.55), size = (0.62 + c.tall * 0.55 - c.d * 0.22) * edge, turn = PREVAIL + c.lean + (rnd() - 0.5) * 0.7;
      spots.push(place(a, h - 0.015, b, turn, [1.05, size * (0.9 + rnd() * 0.2), 1.05]));
      if (c.tall > 0.78 && c.d < 0.3 && rnd() < 0.22) plumes.push(place(a, h, b, turn, 0.8 + rnd() * 0.35));
      if (rnd() < 0.02 * (noise(a * 0.5 + 9, b * 0.5) > 0.55 ? 2.6 : 0.4)) flowers[Math.floor(noise(a * 0.3, b * 0.3 + 3) * 2.99)].push(place(a, h + 0.05, b, rnd() * 6, 0.85 + rnd() * 0.4));
    }
    for (let x = -W / 2 - 7; x < W / 2 + 7; x += 0.48) for (let z = -H / 2 - 7; z < H / 2 + 7; z += 0.48) {
      if (Math.abs(x) < W / 2 && Math.abs(z) < H / 2) continue;
      const a = x + (rnd() - 0.5) * 0.4, b = z + (rnd() - 0.5) * 0.4, h = flat(a, b);
      if (h < BANK || onPath(a, b) < 0.9 || steep(a, b, 0.2, 0.35)) continue;
      const c = clumpAt(a, b);
      outer.push(place(a, h - 0.02, b, PREVAIL + c.lean, [1.5, 0.8 + c.tall * 0.5, 1.5]));
    }
    for (const [x, y, z, r, n] of tops) for (let k = 0; k < n; k++) { const a = k * 2.4, d = r * Math.sqrt((k + 0.3) / n); spots.push(place(x + Math.cos(a) * d, y - 0.03, z + Math.sin(a) * d, PREVAIL + (rnd() - 0.5) * 1.6, [1, (0.75 - d / r * 0.35) * (0.8 + rnd() * 0.4), 1])); }

    // Colour, gust and glow are worked out once a corner, not once a pixel: a phone draws far more pixels than corners.
    const bladeMat = paint('diffuseColor.rgb = vCol;', {
      vert: `attribute vec3 side; attribute float tone, own; varying vec3 vCol; uniform float wind, width; uniform sampler2D press; uniform vec2 pressBox; ${W3.LIB} ${kit.FIELD}`,
      vertBody: `{ vec2 o = instanceMatrix[3].xz; vec4 q = instanceMatrix * vec4(position + side * width, 1.); float g = gustAt(o, wind);
          vec2 at = o / pressBox + .5; vec4 trod = max(abs(at.x - .5), abs(at.y - .5)) < .5 ? texture2D(press, at) : vec4(0.);
          vec3 c = field(o) * (.95 + own * .1), b = mix(c * vec3(.68, .76, .72), c, smoothstep(.0, .42, tone)); b = mix(b, c * vec3(1.24, 1.19, 1.0) + vec3(.022, .024, .0), smoothstep(.38, 1., tone)); b = mix(b, b * 1.20 + vec3(.045, .055, .035), g * smoothstep(.25, 1., tone));
          vec3 eye = normalize(cameraPosition - q.xyz); vCol = b * (1. + pow(clamp(dot(-eye, normalize(vec3(.55, .5, .35))) * .5 + .5, 0., 1.), 2.) * tone * .28); vCol = mix(vCol, ${rgb(0x352b22)}, smoothstep(.2, .55, trod.g) * .9);
          float flick = sin(wind * 3.1 + q.x * 2.3 + q.z * 1.9 + own * 6.) * .012, lie = max(trod.r * .72, trod.g * .8); q.xyz += (vec3(.10, -.045, .035) * g * tone * tone + vec3(flick, 0., flick * .6) * tone) * (1. - lie); q.y = mix(q.y, instanceMatrix[3].y + .015, lie); mvPosition = viewMatrix * q; gl_Position = projectionMatrix * mvPosition; }`,
      frag: 'varying vec3 vCol;', side: THREE.DoubleSide,
    });
    // The field in patches. Each is drawn only when in sight, with as much blade as its size on screen deserves:
    // [tuft, share of the tufts, triangles a tuft].
    const DETAIL = [[tuft(6, 0.30, 0.021, 0.155, true), 1, 18], [tuft(6, 0.30, 0.024, 0.155, false), 1, 6], [tuft(5, 0.31, 0.043, 0.20, false), 0.5, 5]], CELL = 5, patches = new Map();
    for (const list of [spots, outer]) for (const m of list) {
      const x = Math.floor(m.elements[12] / CELL), z = Math.floor(m.elements[14] / CELL), k = `${x},${z}`;
      if (!patches.has(k)) patches.set(k, { at: [], ball: new THREE.Sphere(V((x + 0.5) * CELL, 0.9, (z + 0.5) * CELL), CELL * 0.78 + 0.6) });
      patches.get(k).at.push(m);
    }
    for (const q of patches.values()) {
      for (let i = q.at.length - 1; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); [q.at[i], q.at[k]] = [q.at[k], q.at[i]]; }
      const all = new THREE.InstancedBufferAttribute(new Float32Array(q.at.length * 16), 16);
      q.at.forEach((m, i) => m.toArray(all.array, i * 16));
      q.mesh = DETAIL.map(([g]) => { const o = new THREE.InstancedMesh(g, bladeMat, 1); o.instanceMatrix = all; o.frustumCulled = false; o.receiveShadow = true; o.visible = false; group.add(o); return o; });
      q.count = q.at.length;
      q.at = null;
    }
    // Seed heads above the tallest drifts, and flowers.
    {
      const p = [], n = [], tone = [], own = [];
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1, x = Math.cos(a) * 0.05, z = Math.sin(a) * 0.05, h = 0.36 + k * 0.05, l = 0.14 + k * 0.03, P = (v, u, w) => [x + l * v * v, h * v, z + u * w];
        for (const t of [[P(0, -1, 0.004), P(0, 1, 0.004), P(0.8, 0, 0)], [P(0.7, 0, 0), P(0.86, -1, 0.009), P(0.86, 1, 0.009)], [P(0.86, -1, 0.009), P(0.86, 1, 0.009), P(1.08, 0, 0)]]) for (const q of t) { p.push(...q); n.push(0, 1, 0); tone.push(Math.min(1, q[1] / h)); own.push(k / 3); }
      }
      const g = new THREE.BufferGeometry();
      for (const [k, v, s] of [['position', p, 3], ['normal', n, 3], ['tone', tone, 1], ['own', own, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, s));
      many(g, paint(`diffuseColor.rgb = mix(${rgb(0x7f9a48)}, ${rgb(0xbfa968)}, smoothstep(.6, .85, vTone));`, { vert: `attribute float tone, own; varying float vTone; uniform float wind; ${W3.LIB} ${kit.FIELD}`, vertBody: 'vTone = tone; { vec4 q = instanceMatrix * vec4(transformed, 1.); float g = gustAt(q.xz, wind); vec3 push = vec3(.16, -.05, .05) * g * tone * tone + vec3(sin(wind * 2.6 + q.x * 3.) * .02 * tone, 0., 0.); mvPosition.xyz += (viewMatrix * vec4(push, 0.)).xyz; gl_Position = projectionMatrix * mvPosition; }', frag: 'varying float vTone;', side: THREE.DoubleSide }), plumes, { ink: false, cast: false, keep: true });
      // Bracken, shoulder high: fronds that arch over, each a rib with leaflets down both sides (D110).
      if (ferns.length) {
        const p = [], n = [], tone = [];
        for (let f = 0; f < 7; f++) {
          const a = f * 0.898 + h2(f, 1) * 0.4, tall = 0.95 + h2(f, 2) * 0.3, out = 0.42 + h2(f, 3) * 0.16, c = Math.cos(a), s = Math.sin(a);
          const at = v => [out * v * v * 1.15, tall * (v * 1.35 - 0.62 * v * v * v), v];
          const put = (r, y, w, t) => { p.push(c * r - s * w, y, s * r + c * w); n.push(c * 0.35, 0.9, s * 0.35); tone.push(t); };
          for (let k = 0; k < 7; k++) {
            const [r0, y0] = at(0.24 + k * 0.108), [r1, y1] = at(0.24 + (k + 0.85) * 0.108), long = 0.27 * (1 - k / 7.6) + 0.02, t = 0.25 + k * 0.1;
            for (const e of [1, -1]) { put(r0, y0, 0, t); put(r1, y1, 0, t); put((r0 + r1) / 2 + 0.07, (y0 + y1) / 2 - 0.05, e * long, Math.min(1, t + 0.3)); }
          }
          const [r, y] = at(0.3); put(0, 0, -0.012, 0); put(0, 0, 0.012, 0); put(r, y, 0, 0.3);
        }
        const g = new THREE.BufferGeometry();
        for (const [k, v, s] of [['position', p, 3], ['normal', n, 3], ['tone', tone, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, s));
        many(g, paint(`diffuseColor.rgb = mix(mix(${rgb(0x2c5a38)}, ${rgb(0x4f8a3e)}, smoothstep(.1, .6, vTone)), ${rgb(0x9cba52)}, smoothstep(.72, 1., vTone) * .8);`, { vert: `attribute float tone; varying float vTone; uniform float wind; ${W3.LIB} ${kit.FIELD}`, vertBody: 'vTone = tone; { vec4 q = instanceMatrix * vec4(transformed, 1.); float g = gustAt(q.xz, wind); vec3 push = vec3(.14, -.05, .05) * g * tone + vec3(sin(wind * 2.1 + q.x * 3. + q.z) * .015 * tone, 0., 0.); mvPosition.xyz += (viewMatrix * vec4(push, 0.)).xyz; gl_Position = projectionMatrix * mvPosition; }', frag: 'varying float vTone;', side: THREE.DoubleSide }), ferns, { ink: false, cast: false, keep: true });
      }
      const petals = [];
      for (const [x, y, z] of [[0, 0.2, 0], [0.09, 0.15, 0.05], [-0.06, 0.16, 0.08]]) for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283, q = new THREE.CircleGeometry(0.026, 5); q.rotateX(-1.25); q.translate(Math.cos(a) * 0.03 + x, y, Math.sin(a) * 0.03 + z); petals.push(q.toNonIndexed()); }
      const bloom = merge(petals);
      [0xf6efe0, 0xf0c04a, 0xc98ad0].forEach((c, i) => many(bloom, { mat: plain, dye: lin(c) }, flowers[i], { ink: false, cast: false }));
    }

    // --------------------------------------------------------- the water
    let river = null;
    if (model.cells.some(c => c.kind === 'water')) {
      // How deep it is, and how near a stone, over a square 60 tiles wide.
      const S = opts.lite ? 384 : 512, R = 30, depth = new Uint16Array(S * S * 4), half = THREE.DataUtils.toHalfFloat, one = half(1);
      const wetStones = model.cells.filter(c => (c.kind === 'boulder' || c.kind === 'tall') && land.wet(c.x, c.y)).map(c => [wx(c.x), wz(c.y)]);
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
        const x = -R + (i + 0.5) / S * 2 * R, z = -R + (j + 0.5) / S * 2 * R;
        let near = 9;
        for (const [a, b] of wetStones) near = Math.min(near, Math.hypot(x - a, z - b) - 0.44);
        depth.set([half(WATER - flat(x, z)), half(near), 0, one], (j * S + i) * 4);
      }
      const dm = new THREE.DataTexture(depth, S, S, THREE.RGBAFormat, THREE.HalfFloatType);
      dm.minFilter = dm.magFilter = THREE.LinearFilter;
      dm.needsUpdate = true;
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { map: { value: dm }, time: U.wind, rim: U.rim },
        vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
        fragmentShader: `uniform sampler2D map; uniform float time, rim; varying vec3 w; ${W3.LIB}
          void main(){ vec2 p = w.xz; vec4 m = texture2D(map, p / 60. + .5);${field.flow === 'e' ? ' p = p.yx * vec2(1., -1.);' : ''} float deep = m.r, near = m.g; if (deep < 0.) discard; vec2 run = vec2(0., time * .5);
            float wob = nse(p * 2.4 - run * 1.2), d = clamp(deep / .72, 0., 1.) + (wob - .5) * .13;
            vec3 c = mix(${rgb(0x9cc4ac)}, ${rgb(0x64a3a0)}, smoothstep(.20, .30, d)); c = mix(c, ${rgb(0x41808c)}, smoothstep(.50, .60, d)); c = mix(c, ${rgb(0x33667a)}, smoothstep(.84, .94, d)); float a = mix(.38, .93, smoothstep(.1, .62, d));
            // long strokes of sky lying along the current
            float st = nse(vec2(p.x * 5.6 + sin(p.y * .8 + time * .2) * .5, p.y * .9 - time * .28)); c = mix(c, ${rgb(0x8fc0c0)}, smoothstep(.735, .755, st) * .42); c = mix(c, ${rgb(0x2a566c)}, smoothstep(.27, .23, st) * smoothstep(.5, .8, d) * .5);
            float net = cells(p * 1.5 + wob * .4 - run * .3).y; c = mix(c, ${rgb(0xd8f2dc)}, (1. - smoothstep(.02, .05, net)) * (1. - smoothstep(.12, .42, d)) * .5);
            float edge = min(deep * 1.1, near) + (nse(p * 4.5 - run) - .5) * .07, l1 = 1. - smoothstep(.035, .055, edge), gap = .17 + sin(time * .9 + p.y) * .025, l2 = (1. - smoothstep(.012, .026, abs(edge - gap))) * step(.42, nse(p * 3.1 - run * .6));
            float wake = step(near, .55) * smoothstep(.735, .75, nse(p * vec2(7.5, 1.5) - run * 2.)); float foam = max(l1, max(l2 * .85, wake * .8)); c = mix(c, ${rgb(0xf4fbf2)}, foam); a = max(a, foam);
            vec3 eye = normalize(cameraPosition - w); float sky = pow(1. - eye.y, 2.) * .9 + (wob - .5) * .12; c = mix(c, ${rgb(glow ? 0xf2b27c : 0xbfe0de)}, clamp(sky${glow ? ' * 1.1' : ''}, 0., .5) * (1. - foam)); c *= ${glow ? 'vec3(1.10,.92,.88)' : 'vec3(1.12,1.10,1.04)'}; c = mix(c, ${rgb(HAZE)} * 1.05, smoothstep(rim, rim + 21., length(p * vec2(1., 1.12))) * .92); gl_FragColor = vec4(c, a);
            #include <tonemapping_fragment>
            #include <encodings_fragment>
          }`,
      });
      river = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), mat);
      river.position.y = WATER;
      river.renderOrder = 1;
      river.name = 'board3d:river';
      river.userData.depth = dm;
      group.add(river);
    }
    if (falls != null) waterfall();
    /** The river coming in over the cliff: the stream above, the fall itself, and the foam and spray where it lands. */
    function waterfall() {
      const wetTop = model.cells.filter(c => c.y === 0 && land.wet(c.x, 0)).map(c => c.x), x0 = Math.min(...wetTop) - 0.5, x1 = Math.max(...wetTop) + 0.5, top = falls - 0.15, tall = top - WATER;
      const shift = gz => { const past = Math.max(0, -0.5 - gz); return -Math.sin(gz * 0.22) * 2.2 * smooth(0, 7, past); };
      const line = [];
      for (let z = -16; z < -1.2; z += 0.9) line.push([z, top]);
      line.push([-1.15, top], [-0.95, top - 0.03], [-0.8, top - 0.14], [-0.7, top - 0.36]);
      for (let k = 1; k <= 6; k++) line.push([-0.66 + k * 0.022, top - 0.36 - (tall - 0.28) * k / 6]);
      const COLS = 26, p = [], uv = [], ix = [];
      let run = 0;
      line.forEach(([z, y], r) => {
        if (r) run += Math.hypot(z - line[r - 1][0], y - line[r - 1][1]);
        for (let c = 0; c <= COLS; c++) {
          const u = c / COLS, fall = clamp((top - y) / tall, 0, 1), bulge = (0.1 + noise(u * 9 + 3, 1.7) * 0.34) * smooth(0, 0.25, fall);
          p.push(x0 - ox + (x1 - x0) * u + shift(z), y, z - oz + bulge); uv.push(u * (x1 - x0), fall);
          if (r && c) { const a = r * (COLS + 1) + c; ix.push(a - COLS - 2, a - 1, a - COLS - 1, a - COLS - 1, a - 1, a); }
        }
      });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
      const end = `#include <tonemapping_fragment>
        #include <encodings_fragment>`, wide = (x1 - x0).toFixed(2);
      const sheetMat = new THREE.ShaderMaterial({ transparent: true, side: THREE.DoubleSide, uniforms: { time: U.wind, rim: U.rim },
        vertexShader: 'varying vec2 q; varying vec3 w; void main(){ q = uv; vec4 m = modelMatrix * vec4(position, 1.); w = m.xyz; gl_Position = projectionMatrix * viewMatrix * m; }',
        fragmentShader: `uniform float time, rim; varying vec2 q; varying vec3 w; ${W3.LIB}
          void main(){ float f = q.y, down = f * ${tall.toFixed(2)}, falling = smoothstep(.0, .10, f);
            // above: the same long strokes as the river
            float st = nse(vec2(w.x * 5.6 + sin(w.z * .8) * .5, w.z * .9 - time * .5)); vec3 calm = mix(${rgb(0x41808c)}, ${rgb(0x8fc0c0)}, smoothstep(.70, .73, st) * .6); calm = mix(calm, ${rgb(0x33667a)}, smoothstep(.27, .23, st) * .5);
            // falling: ropes of water, each at its own speed, pale over deep
            float lane = q.x * 3.1 + (nse(vec2(q.x * 1.7, down * .7)) - .5) * .9, own = hsh(vec2(floor(lane * 2.), 4.)), a = nse(vec2(lane * 2.6, down * 1.1 - time * (2.1 + own * .9))), b = nse(vec2(lane * 6.5 + 9., down * 2.2 - time * 3.4));
            float v = a * .62 + b * .38; vec3 c = mix(${rgb(0x3f7f90)}, ${rgb(0x79b4b8)}, smoothstep(.34, .38, v)); c = mix(c, ${rgb(0xbfe2dc)}, smoothstep(.49, .53, v)); c = mix(c, ${rgb(0xf6fcf4)}, smoothstep(.61, .65, v));
            c = mix(c, ${rgb(0xf6fcf4)}, smoothstep(.05, .08, f) * (1. - smoothstep(.10, .17 + b * .10, f)) * .75);
            c = mix(c, ${rgb(0xf6fcf4)}, smoothstep(.70, .98, f + (b - .5) * .5));
            c = mix(calm, c, falling) * vec3(1.10, 1.08, 1.03); float side = min(q.x, ${wide} - q.x);
            float al = mix(.92, .97, falling) * smoothstep(0., .10, side + (nse(vec2(q.x * 8., down * 2. - time * 2.)) - .5) * .35 * falling); al *= 1. - smoothstep(.42, .30, v) * falling * .35;
            c = mix(c, ${rgb(W3.HAZE)} * 1.05, smoothstep(rim, rim + 21., length(w.xz * vec2(1., 1.12))) * .92); gl_FragColor = vec4(c, al);
            ${end}
          }` });
      const sheet = new THREE.Mesh(g, sheetMat); sheet.renderOrder = 2; sheet.name = 'board3d:falls'; group.add(sheet);
      // Foam spreading over the pool.
      const foamMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time: U.wind },
        vertexShader: 'varying vec2 q; void main(){ q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `uniform float time; varying vec2 q; ${W3.LIB}
          void main(){ vec2 p = vec2(q.x * ${wide}, (1. - q.y) * 3.4); vec3 k = cells(p * vec2(1.5, 1.7) + vec2((nse(p * 1.4 + time * .3) - .5) * .8, -time * .9)); float far = p.y / 3.4, lace = 1. - smoothstep(.04 + (1. - far) * .30, .10 + (1. - far) * .34, k.y);
            float a = max(lace * (1. - smoothstep(.35, 1., far)), 1. - smoothstep(.10, .22, far + (nse(p * 3. - vec2(0., time)) - .5) * .22)) * smoothstep(0., .3, p.x) * smoothstep(0., .3, ${wide} - p.x);
            if (a < .02) discard; gl_FragColor = vec4(${rgb(0xf4fbf2)} * 1.06, a * .9);
            ${end}
          }` });
      const foam = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, 3.4).rotateX(-Math.PI / 2), foamMat); foam.position.set((x0 + x1) / 2 - ox, WATER + 0.012, -0.62 + 1.7 - oz); foam.renderOrder = 3; group.add(foam);
      // Spray: soft round puffs that rise and thin out.
      const sprayMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time: U.wind },
        vertexShader: `uniform float time; varying vec2 q; varying float k; void main(){ vec3 o = instanceMatrix[3].xyz; float own = fract(o.x * 3.7 + o.z * 7.1); float t = fract(time * (.16 + own * .10) + own * 9.); k = t; q = position.xy;
          vec4 v = viewMatrix * modelMatrix * vec4(o + vec3((own - .5) * t, t * 1.25, t * .8), 1.); v.xy += position.xy * (.35 + t * .85); gl_Position = projectionMatrix * v; }`,
        fragmentShader: `varying vec2 q; varying float k; void main(){ float d = 1. - min(1., length(q)); gl_FragColor = vec4(${rgb(0xe9f4ee)}, smoothstep(0., .8, d) * .34 * smoothstep(0., .2, k) * (1. - k));
          ${end}
        }` });
      const puffs = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), sprayMat, 22); puffs.frustumCulled = false; puffs.renderOrder = 6;
      for (let i = 0; i < 22; i++) puffs.setMatrixAt(i, place(x0 - ox + (x1 - x0) * h2(i, 3), WATER + 0.05, -0.4 - oz + h2(i, 8) * 0.5));
      group.add(puffs);
      // Shoulders of rock either side of the water, and two stones that part it at the lip.
      const cliff = [[], [], [], [], [], []], rock = (gx, gz, foot, high, wide_, k) => cliff[k % 6].push(place(gx - ox, foot, gz - oz, h2(k, 2) * 6, [wide_, high, wide_]));
      for (const [gx, up, s] of [[x0 - 0.35, 0.5, 0.62], [x0 - 1.1, 0.2, 0.55], [x1 + 0.35, 0.65, 0.66], [x1 + 1.15, 0.25, 0.55]]) rock(gx, -0.95, WATER - 0.5, falls - WATER + 0.5 + up, s, Math.round(gx * 7));
      rock(x0 + (x1 - x0) * 0.31, -1.25, WATER, top - WATER + 0.26, 0.34, 4); rock(x0 + (x1 - x0) * 0.72, -1.3, WATER, top - WATER + 0.2, 0.28, 9);
      kinds.forEach((q, i) => many(q, rockMat, cliff[i]));
      owned.push(sheetMat, foamMat, sprayMat);
    }
    furnish();
    kit.flush();

    // ------------------------------------------------------- rope bridges
    // Two halves, each hung from its own bank, so that a cut one can swing down.
    const hung = spans.map(([x0, y0, x1, y1]) => {
      const bank = (model.at(x0 - 1, y0) || model.at(x0, y0)).base, a = wx(x0) - 0.5, b = wx(x1) + 0.5, c = wz(y0) - 0.5, d = wz(y1) + 0.5, half = (b - a) / 2;
      const cut = g => { g.setAttribute('cut', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count), 1)); return g; };
      const slat = cut(block(0.21, 0.06, 1, 0.015)), post = cut(block(0.17, 1, 0.17, 0.025)), sag = u => -0.17 * (1 - (u / half) ** 2);
      const cord = (pts, r, n = 8) => bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => V(...q))), n, r, 4));
      const sides = [-1, 1].map(s => {
        const pivot = new THREE.Group(), wide = d - c, zc = (c + d) / 2, list = [];
        pivot.position.set(s < 0 ? a : b, bank, zc);
        // Along the half from its bank (0) to the middle (half): x is measured from the pivot.
        const at = u => -s * u, height = u => sag(half - u);
        for (let u = 0.13; u < half; u += 0.25) { const lean = Math.atan2(height(u + 0.1) - height(u - 0.1), 0.2) * -s; many(slat, { mat: timber, dye: lin(logTones[Math.floor(rnd() * 3)]) }, [place(at(u), height(u) - 0.05, (rnd() - 0.5) * 0.05, (rnd() - 0.5) * 0.06, [1, 1, wide - 0.12 - rnd() * 0.1], 0, lean)], { base: -9, floor: true }); }
        const us = [0, 0.25, 0.5, 0.75, 1].map(k => k * half);
        for (const z of [-wide / 2 + 0.06, wide / 2 - 0.06]) {
          list.push(cord(us.map(u => [at(u), height(u) - 0.03, z]), 0.028), cord(us.map(u => [at(u), height(u) + 0.62 - 0.12 * u / half, z]), 0.028));
          for (let u = 0.3; u < half; u += 0.5) list.push(cord([[at(u), height(u) - 0.02, z], [at(u) + 0.02, height(u) + 0.3, z + 0.01], [at(u), height(u) + 0.62 - 0.12 * u / half, z]], 0.014, 2));
        }
        for (const g of list) many(g, { mat: plain, dye: lin(0xb9995e) }, [place(0, 0, 0)], { base: -9 });
        kit.flush(pivot);
        for (const z of [c + 0.06, d - 0.06]) many(post, { mat: timber, dye: lin(logTones[1]) }, [place((s < 0 ? a - 0.1 : b + 0.1), bank - 0.1, z, 0.1, [1, 0.92, 1])], { base: bank });
        kit.flush();
        group.add(pivot);
        return { pivot, s };
      });
      return { cells: [x0, y0, x1, y1], sides, down: false, t: 1, deep: bank - WATER, half };
    });
    const hang = h => { const k = h.down ? h.t : 0, e = k < 1 ? k * k * (1 + 0.35 * Math.sin(k * 9)) : 1, far = Math.asin(Math.min(0.96, (h.deep + 0.12) / h.half)); for (const { pivot, s } of h.sides) pivot.rotation.z = s * far * e; };
    /** The bridges that have been cut (D109), told at every redraw: a new one swings down, and its squares are the ground below from now on. */
    let told = false;
    function setDown(cuts) {
      for (const { cells, to } of cuts) {
        const h = hung.find(q => cells.includes(q.cells[1] * W + q.cells[0]));
        if (h && !h.down) { h.down = true; h.t = told ? 0 : 1; hang(h); }
        for (const i of cells) { const c = model.cells[i]; c.base = to * C.LEVEL; c.top = c.base; }
      }
      told = true;
    }

    // -------------------------------------------------------------- grid
    const gridPos = [], lineY = (a, b) => { const ys = [a, b].filter(c => c && c.kind !== 'wall').map(c => C.surfaceY(model, c.x, c.y)); return ys.length ? Math.max(...ys) + 0.05 : null; };
    for (let y = 0; y <= H; y++) for (let x = 0; x < W; x++) { const h = lineY(model.at(x, y - 1), model.at(x, y)); if (h !== null) gridPos.push(x - W / 2, h, y - H / 2, x + 1 - W / 2, h, y - H / 2); }
    for (let x = 0; x <= W; x++) for (let y = 0; y < H; y++) { const h = lineY(model.at(x - 1, y), model.at(x, y)); if (h !== null) gridPos.push(x - W / 2, h, y - H / 2, x - W / 2, h, y + 1 - H / 2); }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPos, 3));
    const gridLines = new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({ color: 0x1c2418, transparent: true, opacity: 0.42, depthWrite: false }));
    gridLines.name = 'board3d:grid';
    gridLines.visible = false;
    group.add(gridLines);

    // ----------------------------------------------------------- runtime
    const shade = document.createElement('canvas');
    shade.width = shade.height = 64;
    { const c = shade.getContext('2d'), g = c.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.55, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); }
    const shadowTexture = new THREE.CanvasTexture(shade);

    const density = opts.lite ? 0.45 : opts.spot ? 1 : 0.75;
    U.width.value = Math.min(1.6, 1 / Math.sqrt(density));
    if (opts.lite) {
      for (const [g, n] of crowns) { const now = Math.round(g.index.count / 6 * 0.85) * 6; kit.count.still -= (g.index.count - now) / 3 * n; g.setDrawRange(0, now); }
      U.grow.value = 1 / Math.sqrt(0.85);
    }
    const sight = new THREE.Frustum(), both = new THREE.Matrix4();
    const drawn = { triangles: 0 };
    /** Before each frame: which grass to draw and how fine, and where it lies flat. `tall` is the view's height in pixels. */
    function beforeDraw(camera, tall, tokens) {
      sight.setFromProjectionMatrix(both.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const seen = camera.isPerspectiveCamera ? tall / (2 * Math.tan(camera.fov * Math.PI / 360)) : tall * camera.zoom / (camera.top - camera.bottom);
      drawn.triangles = kit.count.still;
      for (const q of patches.values()) {
        const size = camera.isPerspectiveCamera ? seen / Math.max(1, camera.position.distanceTo(q.ball.center)) : seen;
        const d = !sight.intersectsSphere(q.ball) ? -1 : size > 125 ? 0 : size > 38 ? 1 : 2;
        q.mesh.forEach((o, i) => { o.visible = i === d; if (i === d) { o.count = Math.max(1, Math.round(q.count * DETAIL[i][1] * density)); drawn.triangles += o.count * DETAIL[i][2]; } });
      }
      const on = [];
      if (tokens) for (const e of tokens.values()) if (e.pos && e.desc && e.desc.kind !== 'item') on.push({ x: e.pos.x, z: e.pos.z, r: 0.4 * (e.desc.footprint || 1) });
      press(on);
    }

    // Fire on the ground, and rock that has come down (D104, D106). Told every time the board is redrawn.
    const { flameSet, flameMat, haloMat } = W3.flames(U.wind), burning = flameSet([], 160);
    burning.both.forEach(o => group.add(o));
    if (hearths.length) { const camp = flameSet([], 12); camp.both.forEach(o => group.add(o)); camp.put(hearths.flatMap(([x, y, z]) => [[x, y, z, 0.42], [x + 0.1, y, z + 0.06, 0.28], [x - 0.1, y, z - 0.05, 0.3]])); }
    let fires = '', fallen_ = '', falling = 1;
    function setFires(cells) {
      const key = cells.join(' '); if (key === fires) return; fires = key;
      burning.put(cells.slice(0, 40).flatMap(i => { const x = i % W, y = Math.floor(i / W); return [0, 1, 2, 3].map(k => [wx(x) + (h2(i, k) - 0.5) * 0.8, C.surfaceY(model, x, y) + 0.02, wz(y) + (h2(k, i) - 0.5) * 0.8, 0.2 + h2(i + k, 3) * 0.2]); }));
    }
    const debris = new THREE.InstancedMesh(kinds[0], new THREE.MeshLambertMaterial({ color: lin(0xa8967a) }), 240), rest = [];
    debris.castShadow = debris.receiveShadow = true; debris.frustumCulled = false; debris.count = 0; group.add(debris);
    const drop = () => { rest.forEach(([x, y, z, s, a, d], i) => { const t = clamp(falling * 1.5 - d, 0, 1); debris.setMatrixAt(i, place(x, y + 3.2 * (1 - t * t), z, a, s, a * (1 - t) * 0.5)); }); debris.instanceMatrix.needsUpdate = true; };
    function setRubble(cells) {
      const key = cells.join(' '); if (key === fallen_) return; const first = !fallen_ && key; fallen_ = key; rest.length = 0;
      for (const i of cells.slice(0, 48)) for (let k = 0; k < 5; k++) { const x = i % W, y = Math.floor(i / W), s = 0.09 + h2(i, k + 9) ** 2 * 0.22; rest.push([wx(x) + (h2(i, k) - 0.5) * 0.86, C.surfaceY(model, x, y) - 0.03, wz(y) + (h2(k + 3, i) - 0.5) * 0.86, [s * 1.1, s * 1.2, s], h2(i + k, 5) * 6, h2(k, i + 7) * 0.5]); }
      debris.count = rest.length; falling = first ? 0 : 1; drop();
    }

    /** A thing on the board as a model of ours (tokens.js asks), by the map's `pieces`; what blows up is a powder keg. Null leaves it a plain block. */
    function objectModel(d) {
      const piece = field.pieces && field.pieces[d.id];
      if (piece === 'straw' || piece === 'net' || piece === 'crossbow' || piece === 'post' || piece === 'logs' || (NS.wildsPlaces && NS.wildsPlaces.gadgets[piece])) return gadget(piece);
      if (!d.blast) return null;
      const out = new THREE.Group(), staves = new THREE.MeshLambertMaterial({ color: lin(0xa5452c) }), iron = new THREE.MeshLambertMaterial({ color: lin(0x3b3634) }), line = new THREE.MeshBasicMaterial({ color: lin(0x33211a), side: THREE.BackSide });
      const shape = [[0, 0], [0.23, 0], [0.285, 0.16], [0.3, 0.31], [0.285, 0.46], [0.23, 0.62], [0.2, 0.62], [0.19, 0.58], [0, 0.58]].map(([x, y]) => new THREE.Vector2(x, y));
      const body = new THREE.Mesh(new THREE.LatheGeometry(shape, 14), staves), rim = new THREE.Mesh(new THREE.LatheGeometry(shape.map(p => new THREE.Vector2(p.x ? p.x + 0.014 : 0, (p.y - 0.31) * 1.04 + 0.31)), 14), line);
      out.add(body, rim);
      for (const [y, r] of [[0.13, 0.283], [0.49, 0.283]]) { const hoop = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 14, 1, true), iron); hoop.position.y = y; out.add(hoop); }
      const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 5), new THREE.MeshLambertMaterial({ color: lin(0xe8d9b0) })); fuse.position.set(0.04, 0.65, 0); fuse.rotation.z = -0.5; out.add(fuse);
      out.traverse(o => { if (o.isMesh && o !== rim) { o.castShadow = o.receiveShadow = true; } });
      return out;
    }

    function gadget(piece) {
      const out = new THREE.Group(), line = new THREE.MeshBasicMaterial({ color: lin(0x4a3426), side: THREE.BackSide });
      /** Shapes in one colour, with a thin dark line round them. */
      const put = (hex, list, ink = 0.014) => {
        const g = merge(list), body = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: lin(hex) })); body.castShadow = body.receiveShadow = true; out.add(body);
        if (ink) { const o = g.clone(), p = o.attributes.position, n = o.attributes.normal; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * ink, p.getY(i) + n.getY(i) * ink, p.getZ(i) + n.getZ(i) * ink); out.add(new THREE.Mesh(o, line)); }
      };
      if (NS.wildsPlaces && NS.wildsPlaces.gadgets[piece]) NS.wildsPlaces.gadgets[piece](put);
      else if (piece === 'straw') {
        const bale = (x, y, z, turn) => box(0.62, 0.34, 0.4, 0, 0, 0, 0.05).rotateY(turn).translate(x, y, z), band = (x, y, z, turn, u) => box(0.035, 0.352, 0.412, u, -0.006, 0, 0.01).rotateY(turn).translate(x, y, z);
        const at = [[-0.05, 0, -0.18, 0.15], [0.08, 0, 0.24, -0.2], [0.0, 0.34, 0.02, 0.75]];
        put(0xdcb65c, at.map(a => bale(...a))); put(0x9a6f35, at.flatMap(a => [band(...a, -0.16), band(...a, 0.16)]), 0);
        // Loose stalks: out of the bales on every side, and on the ground.
        put(0xefd488, at.flatMap(([x, y, z, turn], b) => Array.from({ length: 22 }, (_, i) => { const u = h2(i, b) - 0.5, end = i % 3 === 0; const g = rod(0.008, 0.13 + h2(b, i) * 0.12, 0, 0, 0, (h2(i + 3, b) - 0.5) * 2.2, (h2(i, b + 5) - 0.5) * 2.2 + (end ? 1.4 : 0)); g.translate(end ? (i % 2 ? 0.32 : -0.32) : u * 0.55, end ? 0.05 + h2(i, 8) * 0.25 : i % 3 === 1 ? 0.35 : 0.04 + h2(i, 9) * 0.28, end ? u * 0.36 : i % 3 === 1 ? u * 0.38 : (i % 2 ? 0.21 : -0.21)); return g.rotateY(turn).translate(x, y, z); })), 0);
        put(0xe8c874, Array.from({ length: 26 }, (_, i) => { const a = i * 2.4, r = 0.3 + h2(i, 4) * 0.24; return rod(0.009, 0.2 + h2(i, 2) * 0.16, Math.cos(a) * r, 0.03 + h2(i, 7) * 0.03, Math.sin(a) * r, 1.45, a * 1.7); }), 0);
      } else if (piece === 'post') {
        // A stout stake with the bridge's rope wound round it: what there is to cut.
        put(0x79532f, [turned([[0, 0], [0.17, 0], [0.15, 0.5], [0.16, 0.92], [0.12, 1.0], [0, 1.0]], 8)]);
        const coil = Array.from({ length: 5 }, (_, i) => { const g = new THREE.TorusGeometry(0.18, 0.035, 6, 14); g.rotateX(Math.PI / 2 + (i % 2 ? 0.1 : -0.08)); g.translate(0, 0.42 + i * 0.075, 0); return bare(g); });
        put(0xd6bb80, [...coil, bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.17, 0.5, 0.05], [0.26, 0.3, 0.12], [0.3, 0.04, 0.22], [0.42, 0.03, 0.3]].map(q => V(...q))), 10, 0.03, 5))], 0.008);
      } else if (piece === 'logs') {
        // A hunters' deadfall: four logs hauled up under a beam, and the one rope to cut.
        put(0x8a6238, [box(0.13, 1.95, 0.13, 0, -0.1, 0.28), box(0.11, 0.11, 1.7, 0, 1.76, 0.8), rod(0.04, 0.9, 0, 1.45, 0.62, 0.85)]);
        put(0x79532f, [rod(0.05, 0.5, 0, 0.16, -0.34, -0.35)]);
        put(0x7c5a38, [[-0.17, 0.72], [0.17, 0.72], [0, 1.0], [0, 0.45]].map(([x, y]) => rod(0.165, 1.25, x, y, 1.35, Math.PI / 2)));
        put(0xd9b071, [[-0.17, 0.72], [0.17, 0.72], [0, 1.0], [0, 0.45]].map(([x, y]) => rod(0.12, 1.27, x, y, 1.35, Math.PI / 2)), 0);
        const cord = (pts, r) => bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => V(...q)), true), 20, r, 5)), line = pts => bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => V(...q))), 14, 0.028, 5));
        put(0xcdb27a, [...[0.95, 1.7].flatMap(z => [cord([[0, 1.2, z], [0.36, 0.78, z], [0.14, 0.28, z], [-0.14, 0.28, z], [-0.36, 0.78, z]], 0.026), line([[0, 1.2, z], [0, 1.5, (z + 1.35) / 2], [0, 1.72, 1.35]])]), line([[0, 1.84, 1.35], [0, 1.88, 0.75], [0, 1.84, 0.28], [0, 1.0, -0.08], [0, 0.3, -0.36]])], 0.008);
      } else if (piece === 'net') {
        // A post at the brink with an arm out over the road, the net under it, and the one rope that holds it, made fast to a stake.
        put(0x8a6238, [box(0.13, 1.75, 0.13, 0, -0.1, 0.28), box(0.11, 0.11, 1.5, 0, 1.52, 0.72), rod(0.04, 0.85, 0, 1.25, 0.6, 0.85)]);
        put(0x79532f, [rod(0.05, 0.5, 0, 0.16, -0.34, -0.35)]);
        const c = [0, 0.46, 1.32], R = 0.62, lump = Array.from({ length: 11 }, (_, i) => { const a = i * 2.4, y = 1 - (i + 0.5) / 11 * 2, r = Math.sqrt(1 - y * y) * 0.34; const g = bare(kinds[i % 6].clone()); g.scale(0.24, 0.3, 0.24); g.rotateY(a); g.translate(c[0] + Math.cos(a) * r, c[1] - 0.14 + y * 0.34, c[2] + Math.sin(a) * r); return g; });
        put(0xa8967a, lump);
        const cord = (pts, r = 0.017) => bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => V(...p))), 18, r, 5)), mesh = [];
        for (let k = 0; k < 7; k++) { const a = k / 7 * 6.283; mesh.push(cord([[0, 1.18, c[2]], ...[0.55, 0.1, -0.45, -0.95].map(y => { const r = R * Math.sqrt(Math.max(0, 1 - y * y)); return [Math.cos(a + y) * r, c[1] + y * R, c[2] + Math.sin(a + y) * r]; }), [0, c[1] - R, c[2]]])); }
        for (const y of [0.45, 0, -0.45]) { const g = new THREE.TorusGeometry(R * Math.sqrt(1 - y * y), 0.017, 5, 20); g.rotateX(Math.PI / 2); g.translate(0, c[1] + y * R, c[2]); mesh.push(bare(g)); }
        put(0xcdb27a, [...mesh, cord([[0, 1.18, c[2]], [0, 1.5, c[2]], [0, 1.66, 0.75], [0, 1.68, 0.28], [0, 0.95, -0.08], [0, 0.3, -0.36]], 0.03)], 0.008);
      } else {
        // Points along x, a little down: over the road.
        const tip = g => g.rotateZ(-0.1).translate(0, 0.62, 0);
        put(0x79532f, [box(0.16, 0.62, 0.16, 0, 0, 0), ...[0, 1, 2].map(k => rod(0.045, 0.62, Math.cos(k * 2.094) * 0.2, 0.2, Math.sin(k * 2.094) * 0.2, Math.sin(k * 2.094) * 0.75, -Math.cos(k * 2.094) * -0.75))]);
        put(0x9a7044, [tip(box(1.15, 0.11, 0.13, 0.05, 0, 0))]);
        const bow = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.32, 0.1, -0.62], [0.52, 0.1, -0.34], [0.58, 0.1, 0], [0.52, 0.1, 0.34], [0.32, 0.1, 0.62]].map(p => V(...p))), 16, 0.045, 6);
        put(0x4a4450, [tip(bare(bow)), tip(rod(0.05, 0.16, 0.6, 0.1, 0))]); put(0xe8d9b0, [1, -1].map(k => tip(bare(new THREE.TubeGeometry(new THREE.LineCurve3(V(-0.1, 0.13, 0), V(0.32, 0.1, 0.62 * k)), 1, 0.012, 5)))), 0);
        put(0xc9a060, [tip(rod(0.022, 0.8, 0.28, 0.14, 0, 0, Math.PI / 2))]); put(0xb9bcc4, [tip(rod(0.034, 0.12, 0.72, 0.14, 0, 0, Math.PI / 2))]);
      }
      return out;
    }

    function setMode(mode) { kit.setMode(mode, group.parent); }
    const tileTopY = (x, y) => C.surfaceY(model, Math.round(x), Math.round(y));
    const worldToCell = (px, pz) => { const x = Math.floor(px + ox + 0.5), y = Math.floor(pz + oz + 0.5); return model.at(x, y) ? { x, y } : null; };
    let meshes = 0;
    group.traverse(o => { if (o.isMesh) meshes++; });

    return {
      group, model, theme: 'fortress', look: 'wilds', scenery: model.scenery, width: W, height: H,
      bounds: { w: W, h: H, yMin: 0, yMax: 1.2 + Math.max(0, ...model.cells.map(c => (c.kind === 'wall' ? 0 : c.base))) },
      tileTopY, worldToCell,
      heightAt: (x, y, px, pz) => C.heightIn(model, x, y, px + ox + 0.5 - x, pz + oz + 0.5 - y),
      cellToWorld: (x, y, footprint) => { const k = ((footprint || 1) - 1) / 2; return V(wx(x) + k, tileTopY(x, y), wz(y) + k); },
      pickCell: ray => C.pickCell(model, ray.origin, ray.direction),
      update(dt) { U.wind.value += dt; for (const h of hung) if (h.t < 1) { h.t = Math.min(1, h.t + dt * 1.5); hang(h); } if (falling < 1) { falling = Math.min(1, falling + dt * 1.6); drop(); } },
      /** Whether pieces are still on their way; `onChange('props')` says when they are in, or not coming. */
      waiting: false,
      beforeDraw, objectModel, setFires, setRubble, setDown, setMode, setSeeThrough: see.set,
      setGridVisible(on) { gridLines.visible = !!on; },
      setShaftSpot() {},
      /** Burnt ground where a fire landed; it stays for the fight. */
      scorch(x, z, r) { spot(x, z, Math.min(r, 4), (i, k) => { burnt[i] = Math.max(burnt[i], k * 235); }); pressed = '-'; },
      clearScorch() { burnt.fill(0); pressed = '-'; },
      textureStats: () => ({ loaded: [], bytes: 0 }),
      shadowTexture, drawn,
      stats: { objects: meshes, triangles: Math.round(kit.count.still), trees, torches: 0, lights: 0, windows: 0, shafts: null },
      warnings: model.warnings,
      dispose() {
        gone = true;
        group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
        if (river) { river.userData.depth.dispose(); river.material.dispose(); }
        gridLines.material.dispose(); flameMat.dispose(); haloMat.dispose(); for (const m of owned) m.dispose(); debris.material.dispose(); shadowTexture.dispose(); pressMap.dispose(); kit.dispose();
        if (group.parent) group.parent.remove(group);
      },
    };
  }

  NS.buildWilds = buildWilds;
})();

;
// --- board3d/wilds-places.js
/**
 * The large things only one outdoor map has, for wilds.js: a ship at its quay,
 * hedges, an arena, a temple. Each is drawn from the map's `theme3d`:
 *
 *   "ship":  [9, 1, 22, 4, 20]        a river ship, bow west: its deck's squares x0, y0 to x1, y1, and where the quarterdeck begins
 *   "wharf": [[0, 6, 23, 8]]          ground laid with planks, on piles where it meets water
 *   "blocks": "cargo"                 the `c` and `O` squares without a thing are crates, barrels and sacks
 *   "things": warehouse               five squares by four, its doors to the east
 *   "blocks": "garden"                the `O` and `c` squares without a thing are clipped hedges
 *   "pool":  [8, 11, 13, 14]          a stone rim round these squares of water, with lilies on it
 *   "blocks": "arena"                 columns, piers and tunnel walls; "tiers": [1, 2] says which levels of the masonry are seats
 *   "gates": [[11.5, 4], [11.5, 15, 1]]   an arch four squares wide over a tunnel; 1 where only its feet still stand
 *   "blocks": "shrine"                temple columns, whole and broken; "pads": true floats lilies on the open water
 *   "things": apse, relic             eight squares of wall with a round window; two of plinth in a beam of sun
 *   "things": banner, portcullis      a pale banner on its pier; two squares of fallen bars
 *   "things": colonnade, urn          eight squares of columns in a shallow curve; a planted urn
 *
 * `on` is what wilds.js hands over: its paints, its ground and its way of placing things.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const W3 = NS.wildsKit;
  const { V, h2, lin, place, block, merge, bare, turned, ball, box, rod, clamp } = W3;

  /** Timber paint wants to know which faces are sawn ends. */
  const cut = (g, v = 0) => { g.setAttribute('cut', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1)); return g; };
  /** Flat four-sided faces [a, b, c, d], anticlockwise from outside. */
  function quads(list) {
    const p = [], n = [];
    for (const q of list) {
      const [a, b, c, d] = q.map(v => V(...v)), m = c.clone().sub(a).cross(d.clone().sub(b)).normalize();
      for (const v of [a, b, c, a, c, d]) { p.push(v.x, v.y, v.z); n.push(m.x, m.y, m.z); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    return g;
  }
  const cord = (pts, r, n = 8) => bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => V(...q))), n, r, 4));

  const OAK = [0x8a6238, 0x79532f, 0x9a7044], HULL = [0x5b4030, 0x4e3628, 0x644834], ROPE = 0xc4a56c, SAIL = 0xe6d6b0, LIT = new THREE.Color(1.9, 1.15, 0.45);

  // ---------------------------------------------------------------- the quay
  /** Planks over the ground of a rectangle, and piles with a beam along every side that meets water. */
  function wharf(on, [x0, y0, x1, y1]) {
    const { model, many, timber, wx, wz, land, rnd } = on, plank = cut(block(1, 0.07, 0.235, 0.016)), pile = cut(turned([[0, 0], [0.13, 0], [0.13, 1], [0.1, 1.03], [0, 1.03]], 8)), beam = cut(block(1, 0.16, 0.18, 0.02));
    const top = model.at(Math.max(0, x0), y0).base, flatSq = (x, y) => { const c = model.at(clamp(x, 0, model.width - 1), y); return !c.stairs && c.base === top; }, tone = () => lin([0x94765a, 0x86684c, 0xa38563][Math.floor(rnd() * 3)]);
    for (let y = y0; y <= y1; y++) for (let k = 0; k < 4; k++) {
      let x = x0 - (k % 2 ? 0.5 : 0);
      while (x <= x1) {
        const long = 1.5 + rnd() * 1.6, a = Math.max(x0, x), b = Math.min(x1 + 1, x + long); x += long;
        if (b - a < 0.2) continue;
        const Z = wz(y) - 0.5 + (k + 0.5) / 4;
        many(plank, { mat: timber, dye: tone() }, [place((wx(a) + wx(b)) / 2 - 0.5, top - 0.045 + (rnd() - 0.5) * 0.012, Z, (rnd() - 0.5) * 0.008, [b - a - 0.02, 1, 1])], { base: top - 1, floor: true, ink: a > -1 && b < model.width + 1 });
      }
    }
    for (let x = x0; x <= x1; x++) if (land.wet(x, y0 - 1) && flatSq(x, y0)) {
      const Z = wz(y0) - 0.52;
      many(beam, { mat: timber, dye: lin(OAK[1]) }, [place(wx(x), top - 0.19, Z, 0, [1.02, 1, 1])], { base: top - 1, floor: true });
      many(pile, { mat: timber, dye: lin(0x5f4a38) }, [place(wx(x) - 0.5 + h2(x, 2) * 0.12, -0.9, Z - 0.1, rnd() * 3, [1, top + 0.9 + (x % 3 ? -0.1 : 0.34), 1])], { base: -0.9, floor: true });
    }
  }

  // ---------------------------------------------------------------- the ship
  function ship(on, [x0, y0, x1, y1, aft]) {
    const { model, map, many, timber, plain, wx, wz, rnd, LEVEL } = on;
    const deck = model.at(aft - 1, y0 + 1).base, high = model.at(aft, y0 + 1).base, a = wx(x0) - 0.5, b = wx(x1) + 0.5, mid = (wz(y0) + wz(y1)) / 2, half = (y1 - y0 + 1) / 2, tip = a - 1.7, tail = b + 0.35, step = wx(aft) - 0.5;
    const wood = (g, hex, at, opt = {}) => many(g, { mat: timber, dye: lin(hex) }, Array.isArray(at) ? at : [at], { base: -1, floor: true, ...opt });
    const paint = (g, hex, at, opt = {}) => many(g, { mat: plain, dye: hex.isColor ? hex : lin(hex) }, [at || place(0, 0, 0)], { base: -1, ...opt });
    /** Half the ship's width at a place along her, and how far the rail stands above the deck there. */
    const beam = x => (half + 0.12) * (1 - (1 - clamp((x - tip) / 2.7, 0, 1)) ** 2.3) * (1 - 0.07 * clamp((x - step) / (tail - step), 0, 1));
    const rail = x => deck + 0.34 + 0.42 * clamp((step - 7.5 - x) / 5, 0, 1) ** 1.5 + (x > step - 0.01 ? high - deck : 0);
    const gang = model.cells.filter(c => c.stairs && c.y === y1 + 1).map(c => wx(c.x)), open = x => gang.some(g => Math.abs(x - g) < 0.5);
    // ---- the hull, strake by strake: from the rail down under the water, narrower as it goes
    const N = 34, xs = Array.from({ length: N + 1 }, (_, i) => tip + (tail - tip) * i / N), LINES = [1, 0.8, 0.6, 0.4, 0.2, 0];
    const bottom = -0.55, P = (x, k, s) => { const t = rail(x), y = bottom + (Math.max(t, deck + 0.3) - bottom) * k; const w = beam(x) * (0.72 + 0.28 * Math.min(1, k * 1.5) - 0.035 * Math.max(0, k - 0.7) * 3); return [x + (x < a + 1 ? (1 - k) * 0.9 * (1 - clamp((x - tip) / 2.7, 0, 1)) : 0), y, mid + s * w]; };
    const COLOURS = [0x8d3f2e, HULL[2], 0xb08a4c, HULL[0], HULL[1]];
    for (const s of [1, -1]) for (let r = 0; r < LINES.length - 1; r++) {
      const faces = [];
      for (let i = 0; i < N; i++) {
        const p = xs[i], q = xs[i + 1];
        if (r === 0 && s > 0 && open((p + q) / 2)) continue;
        const f = [P(p, LINES[r + 1], s), P(q, LINES[r + 1], s), P(q, LINES[r], s), P(p, LINES[r], s)];
        faces.push(s > 0 ? f : [f[1], f[0], f[3], f[2]]);
        // The inside of the bulwark.
        if (r === 0) { const g = [P(p, 0.72, s), P(q, 0.72, s), P(q, 1, s), P(p, 1, s)].map(([x, y, z]) => [x, y, z - s * 0.1]); faces.push(s > 0 ? [g[1], g[0], g[3], g[2]] : g); }
      }
      wood(cut(quads(faces)), COLOURS[r], place(0, 0, 0));
    }
    // Rail caps, and the stem post with its beak.
    for (const s of [1, -1]) for (let i = 0; i < N; i++) {
      const p = P(xs[i], 1, s), q = P(xs[i + 1], 1, s), l = Math.hypot(q[0] - p[0], q[2] - p[2]);
      if (s > 0 && open((xs[i] + xs[i + 1]) / 2)) continue;
      wood(cut(block(1, 0.08, 0.17, 0.015)), OAK[2], place((p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - 0.02, (p[2] + q[2]) / 2 - s * 0.05, -Math.atan2(q[2] - p[2], q[0] - p[0]), [l + 0.03, 1, 1], 0, Math.atan2(q[1] - p[1], l)));
    }
    const stem = rail(tip) + 0.22 - bottom; wood(cut(box(0.2, Math.hypot(stem, 0.9), 0.16, 0, 0, 0)), HULL[1], place(tip + 0.86, bottom, mid, 0, 1, 0, Math.atan2(0.9, stem)));
    wood(cut(rod(0.075, 2.5, 0, 0, 0, 0, 0)), OAK[0], place(tip - 0.7, rail(tip) + 0.5, mid, 0, 1, 0, 1.12));
    // ---- the stern: a flat back with the cabin's lit windows, and two more in her side
    const back = [P(tail, 0, 1), P(tail, 0, -1), P(tail, 1, -1), P(tail, 1, 1)];
    wood(cut(quads([back])), HULL[2], place(0, 0, 0));
    for (const z of [-0.9, 0, 0.9]) paint(box(0.05, 0.36, 0.44, 0, 0, 0), LIT, place(tail + 0.02, deck - 0.1, mid + z), { ink: false });
    for (const x of [step + 0.7, step + 1.65]) { const [, , z] = P(x, 0.7, 1); wood(cut(box(0.56, 0.48, 0.07, 0, 0, 0)), OAK[2], place(x, deck - 0.02, z)); paint(box(0.4, 0.34, 0.05, 0, 0, 0), LIT, place(x, deck + 0.05, z + 0.035), { ink: false }); wood(cut(merge([box(0.035, 0.34, 0.03, 0, 0, 0, 0.005), box(0.4, 0.035, 0.03, 0, 0.155, 0, 0.005)])), HULL[1], place(x, deck + 0.05, z + 0.07), { ink: false }); }
    // ---- decks: planks end to end, trimmed to her sides
    const lane = (from, to, y, z) => {
      let x = from + rnd() * -1.2;
      while (x < to) {
        const l = 1.6 + rnd() * 1.4; let p = Math.max(from, x), q = Math.min(to, x + l); x += l;
        while (p < q && beam(p) - 0.12 < Math.abs(z - mid)) p += 0.08;
        if (q - p < 0.15) continue;
        wood(cut(block(1, 0.07, 0.235, 0.014)), [0xb58d5c, 0xa87f50, 0xc09a68][Math.floor(rnd() * 3)], place((p + q) / 2, y - 0.045 + (rnd() - 0.5) * 0.01, z, 0, [q - p - 0.02, 1, 1]));
      }
    };
    for (let k = 0; k < half * 8; k++) { const z = mid - half + 0.125 + k * 0.25; lane(tip + 0.5, step, deck, z); lane(step, tail - 0.05, high, z); }
    // The front of the quarterdeck, its steps and its rail.
    for (let k = 0; k < half * 4; k++) wood(cut(box(0.07, high - deck, 0.47, 0, 0, 0)), OAK[k % 3], place(step + 0.02, deck, mid - half + 0.25 + k * 0.5));
    for (const c of model.cells) if (c.stairs && c.y >= y0 && c.y <= y1) for (let i = 0; i < 3; i++) wood(cut(box(0.3, (high - deck) * (i + 1) / 3, 0.8, 0, 0, 0)), OAK[(i + 1) % 3], place(wx(c.x) - 0.34 + i * 0.33, deck, wz(c.y)));
    // The gangplank: two long boards with cleats.
    for (const g of gang) {
      const z0 = wz(y1) + 0.35, z1 = wz(y1) + 1.65, low = model.at(Math.round(g - wx(0)), y1 + 2).base, l = Math.hypot(z1 - z0, deck - low), lean = Math.atan2(deck - low, z1 - z0);
      for (const x of [-0.24, 0.24]) wood(cut(box(0.44, 0.07, l, 0, 0, 0)), OAK[2], place(g + x, (deck + low) / 2 - 0.02, (z0 + z1) / 2, 0, 1, lean));
      for (let i = 0; i < 5; i++) { const t = (i + 0.5) / 5; wood(cut(box(0.9, 0.04, 0.05, 0, 0, 0)), OAK[1], place(g, low + (deck - low) * (1 - t) + 0.04, z0 + (z1 - z0) * t, 0, 1, lean)); }
    }
    // ---- masts: a mast is a tall block on the deck, with the cargo lashed round it
    const masts = model.cells.filter(c => c.kind === 'tall' && c.y >= y0 && c.y <= y1);
    masts.forEach((c, i) => {
      const X = wx(c.x), Z = wz(c.y), tall = i ? 4.3 : 5.6, yard = i ? 2.9 : 3.9, wide = i ? 1.6 : 2.2;
      wood(cut(turned([[0, 0], [0.17, 0], [0.15, tall * 0.6], [0.08, tall], [0, tall]], 9)), OAK[0], place(X, deck, Z), { floor: false });
      // The yard runs across her, its sail furled along it.
      const spar = rod(0.065, wide * 2, 0, 0, 0, Math.PI / 2), roll = bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, k) => V(0.1, -0.17 - 0.07 * Math.sin(k * 2.1), (k / 8 - 0.5) * wide * 1.85))), 16, 0.17, 7));
      wood(cut(spar), OAK[1], place(X, deck + yard, Z, 0.1), { floor: false }); paint(roll, SAIL, place(X, deck + yard, Z, 0.1));
      paint(merge(Array.from({ length: 6 }, (_, k) => { const g = new THREE.TorusGeometry(0.185, 0.022, 5, 10); g.translate(0.1, -0.2, (k / 5 - 0.5) * wide * 1.6); return bare(g); })), ROPE, place(X, deck + yard, Z, 0.1), { ink: false });
      const top = [X, deck + tall * 0.93, Z], ropes = [cord([top, [X - (i ? 3.2 : 4.6), deck + tall * 0.42, mid + (Z - mid) * 0.5], [i ? X - 5.0 : tip - 1.4, i ? deck + 1.2 : rail(tip) + 0.85, mid]], 0.02)];
      for (const s of [1, -1]) {
        for (const d of [-0.5, 0, 0.5]) ropes.push(cord([top, [X + 0.2 + d, rail(X), mid + s * (beam(X) - 0.02)]], 0.02, 1));
        for (let k = 1; k < 9; k++) { const t = k / 9 * 0.62, at = d => [X + (0.2 + d) * (1 - t), rail(X) + (top[1] - rail(X)) * t, mid + s * (beam(X) - 0.02) + (Z - mid - s * (beam(X) - 0.02)) * t]; ropes.push(cord([at(-0.5), at(0.5)], 0.013, 1)); }
      }
      paint(merge(ropes), 0x6d573a, null, { ink: false, cast: false });
      if (!i) { const flag = quads([[[0, 0, 0], [-0.95, -0.08, 0.12], [-0.95, 0.3, 0.12], [0, 0.42, 0]]]); paint(flag, 0x3a3350, place(X, deck + tall - 0.45, Z)); }
      on.stacks.push({ x: X, z: Z, y: deck, round: true, seed: i + 3 });
    });
    // The hatch, standing open, and the last of her cargo on its way down: a stone traveller in straw.
    const low = model.cells.filter(c => c.kind === 'low' && c.y >= y0 && c.y <= y1), hatch = low.filter(c => low.some(n => n !== c && Math.abs(n.x - c.x) + Math.abs(n.y - c.y) === 1));
    if (hatch.length) {
      const hx = hatch.map(c => wx(c.x)), hz = hatch.map(c => wz(c.y)), A = Math.min(...hx) - 0.46, B = Math.max(...hx) + 0.46, D = Math.min(...hz) - 0.46, E = Math.max(...hz) + 0.46;
      for (const [x, z, w, d] of [[(A + B) / 2, D, B - A, 0.14], [(A + B) / 2, E, B - A, 0.14], [A, (D + E) / 2, 0.14, E - D], [B, (D + E) / 2, 0.14, E - D]]) wood(cut(box(w, 0.42, d, 0, 0, 0)), OAK[0], place(x, deck, z));
      paint(box(B - A - 0.1, 0.03, E - D - 0.1, 0, 0, 0), 0x1d1512, place((A + B) / 2, deck + 0.12, (D + E) / 2), { ink: false });
      for (let k = 0; k < 4; k++) wood(cut(box(0.24, 0.07, E - D + 0.14, 0, 0, 0)), OAK[k % 3], place(A + 0.14 + k * 0.27, deck + 0.42, (D + E) / 2, (h2(k, 4) - 0.5) * 0.06));
      on.traveller(B - 0.45, deck + 0.1, (D + E) / 2, 2.6);
    }
    // The wheel stands on the quarterdeck; whatever else is low is cargo.
    for (const c of low) {
      if (hatch.includes(c)) continue;
      const X = wx(c.x), Z = wz(c.y);
      if (c.x > aft && c.y === y0 + 1) {
        const ring = bare(new THREE.TorusGeometry(0.33, 0.04, 6, 16)), spokes = Array.from({ length: 4 }, (_, k) => rod(0.022, 0.92, 0, 0, 0, 0, k * Math.PI / 4));
        wood(cut(merge([ring, ...spokes]).rotateY(Math.PI / 2)), OAK[2], place(X, high + 0.62, Z)); wood(cut(merge([box(0.16, 0.66, 0.16, 0.12, 0, 0), box(0.5, 0.1, 0.5, 0.1, 0, 0)])), OAK[1], place(X, high, Z));
      } else on.lows.push({ x: X, z: Z, y: c.base, seed: c.x * 3 + c.y });
    }
    // Mooring ropes to the quay.
    paint(merge([[tip + 0.9, -1.6], [step + 1.2, 0.9]].map(([x, d]) => cord([[x, rail(x) - 0.12, mid + beam(x)], [x + d * 0.5, deck * 0.62, mid + half + 0.6], [x + d, LEVEL + 0.12, wz(y1) + 1.72]], 0.035, 10))), ROPE);
    void map;
  }

  /** A step up on a wharf: two stout boxes. */
  function steps(on, c, [dx, dz]) {
    const { low, high } = c.stairs;
    for (let i = 0; i < 3; i++) on.many(cut(box(dx ? 0.33 : 0.92, (high - low) * (i + 1) / 3, dx ? 0.92 : 0.33, 0, 0, 0)), { mat: on.timber, dye: lin(OAK[i]) }, [place(on.wx(c.x) + dx * (i - 1) * 0.33, low, on.wz(c.y) + dz * (i - 1) * 0.33)], { base: low, floor: true });
  }

  // ------------------------------------------------------------ the cargo
  // ----------------------------------------------------- the garden
  const PALE = [0xc9c4b2, 0xbdb8a6, 0xd6d1c0], MOSS = 0x8d9a63;
  /** Leaves on the faces of a clipped box, for the same paint the trees' crowns wear. `ball` sets a clipped ball on top. */
  function clipped(rnd, tall, ball) {
    const p = [], n = [], uv = [], c = [], t = [], idx = [], S = 0.21;
    const leaf = (x, y, z, m) => { const k = p.length / 3, s = S * (0.8 + rnd() * 0.4), w = rnd() * 6.283, C = Math.cos(w) * s, D = Math.sin(w) * s, tint = rnd(); for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { p.push(x, y, z); n.push(...m); uv.push((u + 1) / 2, (v + 1) / 2); c.push(u * C - v * D, u * D + v * C); t.push(tint); } idx.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    const up = Math.round(tall / 0.27);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let i = 0; i < 4; i++) for (let j = 0; j < up; j++) { const a = (i + 0.5 + (rnd() - 0.5) * 0.7) / 4 - 0.5, y = (j + 0.5 + (rnd() - 0.5) * 0.7) / up * tall; leaf(dx * 0.46 + dz * a, y, dz * 0.46 + dx * a, [dx * 0.86, 0.5, dz * 0.86]); }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) leaf((i + 0.5 + (rnd() - 0.5) * 0.7) / 4 - 0.5, tall, (j + 0.5 + (rnd() - 0.5) * 0.7) / 4 - 0.5, [0, 1, 0]);
    if (ball) for (let i = 0; i < 46; i++) { const y = 1 - 2 * (i + 0.5) / 46, q = Math.sqrt(1 - y * y), a = i * 2.39996; leaf(Math.cos(a) * q * 0.36, tall + 0.36 + y * 0.36, Math.sin(a) * q * 0.36, [Math.cos(a) * q, y, Math.sin(a) * q]); }
    const g = new THREE.BufferGeometry();
    for (const [name, a, s] of [['position', p, 3], ['normal', n, 3], ['uv', uv, 2], ['corner', c, 2], ['tint', t, 1]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, s));
    g.setIndex(idx); return g;
  }
  /** Every hedge square. `leaves(tall)` gives the paint for leaves on a hedge that high. */
  function hedges(on, leaves, core) {
    const { many, rnd } = on, sorts = { tall: [1.55, false], ball: [1.55, true], low: [0.62, false] }, at = { tall: [], ball: [], low: [] };
    for (const h of on.hedges) at[h.tall ? (h.corner ? 'ball' : 'tall') : 'low'].push(h);
    for (const [k, list] of Object.entries(at)) {
      if (!list.length) continue;
      const [tall, ball] = sorts[k], places = list.map(h => place(h.x, h.y - 0.05, h.z, 0));
      many(merge([box(0.97, tall, 0.97, 0, 0, 0, 0.05), ...(ball ? [W3.ball(0.33, 0, tall + 0.36, 0)] : [])]), { mat: core, dye: lin(0x3f6238) }, places, { ink: false });
      many(clipped(rnd, tall, ball), leaves(tall + (ball ? 0.7 : 0.2)), places, { ink: false, cast: false, keep: true });
    }
  }
  /** A rim of pale coping round a pool, its walls going down into the water, and lilies. */
  function pool(on, [x0, y0, x1, y1]) {
    const { model, many, stoneMat, plain, wx, wz, rnd } = on, top = model.at(x0 - 1, y0).base, a = wx(x0) - 0.5, b = wx(x1) + 0.5, c = wz(y0) - 0.5, d = wz(y1) + 0.5;
    const cope = block(1, 0.14, 0.34, 0.025), side = (ax, az, bx, bz, nx, nz) => {
      const l = Math.hypot(bx - ax, bz - az), n = Math.round(l), turn = ax === bx ? Math.PI / 2 : 0;
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; many(cope, { mat: stoneMat, dye: lin(PALE[Math.floor(rnd() * 3)]) }, [place(ax + (bx - ax) * t + nx * 0.02, top - 0.04, az + (bz - az) * t + nz * 0.02, turn + (rnd() - 0.5) * 0.012, [l / n - 0.02, 1, 1])], { base: top - 1, floor: true }); }
      many(box(turn ? 0.12 : l, top + 0.9, turn ? l : 0.12, 0, 0, 0), { mat: stoneMat, dye: lin(0x9c9a86) }, [place((ax + bx) / 2, -0.94, (az + bz) / 2)], { base: -1, floor: true, ink: false });
    };
    side(a, c, b, c, 0, -1); side(a, d, b, d, 0, 1); side(a, c, a, d, -1, 0); side(b, c, b, d, 1, 0);
    const pad = bare(new THREE.CircleGeometry(0.17, 9, 0.35, 5.6)).rotateX(-Math.PI / 2), petals = merge(Array.from({ length: 6 }, (_, i) => { const g = ball(0.045, 0, 0, 0, 0.7, 0.5, 1.5); g.translate(0, 0.02, 0.055); g.rotateX(-0.45); g.rotateY(i * 1.047); return g; }));
    for (let i = 0; i < 26; i++) { const k = i % 3, X = a + 0.5 + (k === 1 ? 0.15 : 0.72 + k * 0.05) * (b - a - 1) + (rnd() - 0.5) * 1.5, Z = c + 0.5 + (k === 1 ? 0.75 : 0.2) * (d - c - 1) + (rnd() - 0.5) * 1.3; if (X < a + 0.3 || X > b - 0.3 || Z < c + 0.3 || Z > d - 0.3) continue; many(pad, { mat: plain, dye: lin([0x5f8a48, 0x6f9a50, 0x527a44][i % 3]) }, [place(X, -0.095, Z, rnd() * 6, 0.75 + rnd() * 0.5)], { ink: false, cast: false, base: -1, floor: true }); if (i % 4 === 0) many(petals, { mat: plain, dye: lin(i % 8 ? 0xf1c6d2 : 0xf6efe2) }, [place(X, -0.08, Z, rnd() * 6, 1.25)], { ink: false, cast: false, base: -1, floor: true }); }
  }
  /** Columns in a shallow curve under a stone beam, the end one broken: the terrace's back. */
  function colonnade(on, X, Y, Z) {
    const { many, stoneMat } = on, dye = i => lin(PALE[i % 3]), N = 7, at = i => { const u = i / (N - 1) * 2 - 1; return [X + u * 3.7, Z + 0.1 - (1 - u * u) * 0.75 + 0.3]; };
    const shaft = h => turned([[0, 0], [0.3, 0], [0.3, 0.12], [0.23, 0.2], [0.2, 0.28], [0.175, h - 0.24], [0.21, h - 0.16], [0.28, h - 0.08], [0.28, h], [0, h]], 12), whole = shaft(3.1), stump = turned([[0, 0], [0.3, 0], [0.3, 0.12], [0.23, 0.2], [0.2, 0.28], [0.19, 1.25], [0.1, 1.42], [0, 1.36]], 12);
    for (let i = 0; i < N; i++) { const [x, z] = at(i); many(i === N - 1 ? stump : whole, { mat: stoneMat, dye: dye(i) }, [place(x, Y, z, i)], { base: Y }); }
    for (let i = 0; i < N - 2; i++) { const [x, z] = at(i), [q, w] = at(i + 1), l = Math.hypot(q - x, w - z), turn = -Math.atan2(w - z, q - x); many(block(1, 0.3, 0.44, 0.03), { mat: stoneMat, dye: dye(i + 1) }, [place((x + q) / 2, Y + 3.1, (z + w) / 2, turn, [l + 0.05, 1, 1])], { base: Y }); many(block(1, 0.12, 0.58, 0.03), { mat: stoneMat, dye: dye(i) }, [place((x + q) / 2, Y + 3.4, (z + w) / 2, turn, [l + 0.12, 1, 1])], { base: Y }); }
    many(block(8, 0.12, 1.5, 0.03), { mat: stoneMat, dye: dye(1) }, [place(X, Y - 0.06, Z + 0.05)], { base: Y - 1, floor: true });
    const [x, z] = at(N - 1); many(turned([[0, 0], [0.19, 0], [0.18, 1.0], [0, 1.0]], 12).rotateZ(Math.PI / 2), { mat: stoneMat, dye: dye(2) }, [place(x + 0.2, Y + 0.18, z + 0.42, 0.5)], { base: Y });
  }
  function urn(on, X, Y, Z, bush) {
    many2(on, turned([[0, 0], [0.26, 0], [0.26, 0.1], [0.12, 0.16], [0.11, 0.26], [0.3, 0.42], [0.37, 0.62], [0.4, 0.66], [0.33, 0.66], [0.3, 0.58], [0, 0.56]], 14), X, Y, Z); bush.push(place(X, Y + 0.52, Z, X * 3, 0.52));
  }
  const many2 = (on, g, X, Y, Z) => on.many(g, { mat: on.stoneMat, dye: lin(PALE[0]) }, [place(X, Y, Z)], { base: Y });

  // ------------------------------------------------------ the arena
  const SAND = [0xc7ae84, 0xb89e74, 0xd4bd94], IRON = 0x47423e;
  function arena(on, gates) {
    const { many, stoneMat, plain, timber, rnd } = on, stone = (g, at, base, i = 0, opt = {}) => many(g, { mat: stoneMat, dye: lin(SAND[i % 3]) }, [at], { base, ...opt });
    const flute = turned([[0, 0], [0.42, 0], [0.42, 0.14], [0.34, 0.2], [0.31, 1.0], [0.3, 1.62], [0.2, 1.78], [0, 1.7]], 12), stub = turned([[0, 0], [0.31, 0], [0.31, 0.5], [0.24, 0.6], [0, 0.55]], 12), drum = turned([[0, 0], [0.3, 0], [0.3, 0.92], [0, 0.92]], 12).translate(0, -0.46, 0).rotateZ(Math.PI / 2), brick = block(0.84, 0.52, 0.84, 0.04), cap = block(1.0, 0.16, 1.0, 0.03), wall = block(1, 0.44, 1, 0.03);
    for (const p of on.piers) {
      const s = p.seed, t = (h2(s, 3) - 0.5) * 0.5;
      if (p.wall) { for (let y = p.low, k = 0; y < p.top; y += 0.45, k++) stone(wall, place(p.x, y, p.z, 0, [0.99, 1, k % 2 ? 0.97 : 1]), p.low, k + s); }
      else if (p.ring && p.tall) { stone(flute, place(p.x, p.y - 0.04, p.z, t, [1.1, 0.96 + h2(s, 1) * 0.2, 1.1]), p.y, s); stone(stub, place(p.x + 0.36, p.y + 0.12, p.z + 0.38, s, 0.5, 1.4), p.y, s + 1); }
      else if (p.ring) { stone(drum, place(p.x, p.y + 0.29, p.z, t, [1.04, 1.05, 1.05]), p.y, s); stone(stub, place(p.x + 0.2, p.y + 0.16, p.z - 0.42, s, 0.45, 1.5, 0.4), p.y, s + 2); }
      else if (p.tall) { for (let k = 0; k < 3; k++) stone(brick, place(p.x + (h2(s, k) - 0.5) * 0.05, p.y + k * 0.52, p.z, (h2(k, s) - 0.5) * 0.08), p.y, s + k); stone(cap, place(p.x, p.y + 1.56, p.z, t * 0.2), p.y, s); }
      else { stone(brick, place(p.x, p.y - 0.04, p.z, p.turn, [1.18, 0.86, 0.72]), p.y, s); stone(brick, place(p.x + (h2(s, 5) - 0.5) * 0.4, p.y + 0.4, p.z, p.turn + t * 0.2, [0.56, 0.5, 0.66]), p.y, s + 1); }
    }
    for (const [x, y, z, broken] of gates) {
      const R = 1.95, n = 11, wedge = block(0.62, 0.52, 1.1, 0.04);
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) stone(block(0.62, 0.5, 1.16, 0.04), place(x + s * 2.2, y + k * 0.5, z), y, k + 1);
      for (let i = 0; i < n; i++) { if (broken && i > 1 && i < n - 1) continue; const a = Math.PI * (i + 0.5) / n; stone(wedge, place(x - Math.cos(a) * (R + 0.24), y + 1.95 + Math.sin(a) * 1.05, z, 0, [1, i === 5 ? 1.25 : 1, 1], 0, Math.atan2(Math.cos(a) * 1.05, Math.sin(a) * 2)), y, i); }
      if (broken) continue;
      stone(block(5.2, 0.24, 1.3, 0.03), place(x, y + 3.45, z), y, 1);
      cloth(on, x, y + 3.4, z + 0.68, 1.5, 1.25);
    }
    void plain; void timber; void rnd;
  }
  /** The Reeve's pale cloth with his mark on it: a barred gate in a ring. Hangs from `top`. */
  function cloth(on, X, top, Z, long, wide) {
    const p = [], N = 6, at = (u, v) => [(u - 0.5) * wide * (1 - v * 0.06), -v * long - (v === 1 ? Math.abs(u - 0.5) * -0.3 : 0), Math.sin(u * 7 + v * 2) * 0.05 * (0.4 + v)];
    for (let i = 0; i < 6; i++) for (let j = 0; j < N; j++) { const [a, b, c, d] = [[i, j + 1], [i + 1, j + 1], [i + 1, j], [i, j]].map(([u, v]) => at(u / 6, v / N)); p.push([a, b, c, d], [b, a, d, c].map(([x, y, z]) => [x, y, z - 0.02])); }
    on.many(quads(p), { mat: on.plain, dye: lin(0xe4ddcb) }, [place(X, top, Z)], { base: top - long - 1, ink: false });
    const ring = bare(new THREE.TorusGeometry(wide * 0.27, 0.028, 5, 20)), bars = [-0.13, 0, 0.13].map(x => box(0.035, wide * 0.44, 0.03, x * wide, -wide * 0.22, 0, 0.004));
    on.many(merge([ring, ...bars, box(wide * 0.44, 0.035, 0.03, 0, 0, 0, 0.004)]), { mat: on.plain, dye: lin(0x56495c) }, [place(X, top - long * 0.46, Z + 0.075)], { base: top - long - 1, ink: false, cast: false });
  }
  function banner(on, X, Y, Z) {
    on.many(cut(merge([rod(0.05, 3.5, 0, 0, 0), rod(0.035, 1.1, -0.0, 3.3, 0, 0, Math.PI / 2)])), { mat: on.timber, dye: lin(OAK[1]) }, [place(X, Y, Z + 0.3)], { base: Y });
    cloth(on, X, Y + 3.3, Z + 0.38, 1.75, 0.92);
  }
  function portcullis(on, X, Y, Z) {
    const bars = merge([...Array.from({ length: 6 }, (_, i) => box(0.09, 1.95, 0.09, -0.85 + i * 0.34, 0, 0, 0.012)), ...[0.4, 0.95, 1.5].map(y => box(1.95, 0.09, 0.07, 0, y, 0, 0.012))]);
    on.many(bars, { mat: on.plain, dye: lin(IRON) }, [place(X, Y - 0.1, Z + 0.32, 0, 1, -0.16)], { base: Y });
    for (const [x, h] of [[-0.55, 1.0], [0.1, 1.25], [0.62, 0.8]]) on.many(block(0.68, h, 0.6, 0.05), { mat: on.stoneMat, dye: lin(SAND[Math.round(h * 4) % 3]) }, [place(X + x, Y - 0.03, Z - 0.1, x * 0.4)], { base: Y });
  }

  // ------------------------------------------------ the drowned temple
  const WASHED = [0xc2c6ae, 0xb1b79f, 0xd2d4be], GOLD = 0xe8b944;
  /** Lily pads, and a flower on some: `spots` is a list of [x, z]. */
  function lilies(on, spots) {
    const { many, plain, rnd } = on, pad = bare(new THREE.CircleGeometry(0.17, 9, 0.35, 5.6)).rotateX(-Math.PI / 2), petals = merge(Array.from({ length: 6 }, (_, i) => { const g = ball(0.045, 0, 0, 0, 0.7, 0.5, 1.5); g.translate(0, 0.02, 0.055); g.rotateX(-0.45); g.rotateY(i * 1.047); return g; })), leaves = [[], [], []], white = [], pink = [];
    spots.forEach(([x, z], i) => { leaves[i % 3].push(place(x, -0.095, z, rnd() * 6, 0.75 + rnd() * 0.6)); if (i % 5 === 0) (i % 10 ? pink : white).push(place(x, -0.08, z, rnd() * 6, 1.25)); });
    const flat = { ink: false, cast: false, base: -1, floor: true };
    leaves.forEach((at, i) => { if (at.length) many(pad, { mat: plain, dye: lin([0x5f8a48, 0x6f9a50, 0x527a44][i]) }, at, flat); });
    if (white.length) many(petals, { mat: plain, dye: lin(0xf6efe2) }, white, flat); if (pink.length) many(petals, { mat: plain, dye: lin(0xf1c6d2) }, pink, flat);
  }
  function shrine(on, open) {
    const { many, stoneMat, plain, rnd } = on, by = new Map(), stone = (g, at, i, y) => { const k = i % 3; if (!by.has(g)) by.set(g, [[], [], []]); by.get(g)[k].push(at); void y; };
    const foot = block(0.86, 0.18, 0.86, 0.03), whole = turned([[0, 0.16], [0.36, 0.16], [0.36, 0.26], [0.29, 0.34], [0.26, 2.5], [0.31, 2.62], [0.4, 2.76], [0.4, 2.86], [0, 2.86]], 10), broken = turned([[0, 0.16], [0.36, 0.16], [0.36, 0.26], [0.29, 0.34], [0.275, 1.6], [0.2, 1.8], [0.05, 1.7], [0, 1.72]], 10), drum = turned([[0, 0], [0.29, 0], [0.29, 0.9], [0, 0.9]], 14).translate(0, -0.45, 0).rotateZ(Math.PI / 2), bit = turned([[0, 0], [0.28, 0], [0.28, 0.34], [0.2, 0.42], [0, 0.4]], 12), vine = [];
    for (const p of on.piers) {
      const s = p.seed, a = h2(s, 4) * 6;
      if (!p.tall) { stone(drum, place(p.x, p.y + 0.27, p.z, a * 0.1 - 0.3), s); stone(bit, place(p.x + 0.24, p.y - 0.02, p.z - 0.32, a, 0.8), s + 1); continue; }
      const high = s % 5 < 2;
      stone(foot, place(p.x, p.y - 0.04, p.z), s); stone(high ? whole : broken, place(p.x, p.y - 0.04, p.z, a, [1, high ? 1 : 0.94 + h2(s, 2) * 0.2, 1]), s + 1);
      if (!high) stone(bit, place(p.x + Math.cos(a) * 0.45, p.y - 0.05, p.z + Math.sin(a) * 0.45, a, 0.62, 1.2), s + 2);
      // Ivy up one side.
      const n = high ? 10 : 6; for (let i = 0; i < n; i++) { const t = i / n, w = a + Math.sin(i * 1.3) * 0.5; vine.push(place(p.x + Math.cos(w) * 0.29, p.y + 0.2 + t * (high ? 2.4 : 1.35), p.z + Math.sin(w) * 0.29, -w, [0.8 + h2(s, i) * 0.6, 1.25, 1.35])); }
    }
    for (const [g, tones] of by) tones.forEach((at, i) => { if (at.length) many(g, { mat: stoneMat, dye: lin(WASHED[i]) }, at, { base: 0 }); });
    if (vine.length) many(bare(new THREE.IcosahedronGeometry(0.13, 0)).scale(0.5, 1, 1), { mat: plain, dye: lin(0x5f8a48) }, vine, { ink: false, base: 0 });
    lilies(on, open.filter(() => rnd() < 0.42).flatMap(([x, z]) => Array.from({ length: 2 }, () => [x + (rnd() - 0.5) * 0.9, z + (rnd() - 0.5) * 0.9])));
  }
  /** The temple's end wall: courses of block stepping down at the sides, and a round window with the morning in it. */
  function apse(on, X, Y, Z) {
    const { many, stoneMat } = on, B = 0.62, H = 0.46, cy = 2.55, at = [[], [], []];
    for (let r = 0; r < 10; r++) for (let i = 0; i < 14; i++) {
      const x = (i - 6.5 + (r % 2 ? 0.5 : 0)) * B, y = r * H, top = 4.6 - Math.max(0, Math.abs(x) - 1.7) * 1.05 - h2(i, 3) * 0.5;
      if (Math.abs(x) > 4.15 || y > top || Math.hypot(x, (y + H / 2 - cy) * 1.0) < 1.08) continue;
      at[Math.floor(h2(i, r) * 3)].push(place(X + x, Y + y, Z, 0, 1));
    }
    at.forEach((l, i) => many(block(B - 0.015, H - 0.012, 0.7, 0.03), { mat: stoneMat, dye: lin(WASHED[i]) }, l, { base: Y }));
    const wedge = block(0.42, 0.3, 0.84, 0.03), ring = Array.from({ length: 16 }, (_, i) => { const a = i / 16 * 6.283; return place(X + Math.sin(a) * 0.98, Y + cy + Math.cos(a) * 0.98 - Math.cos(a) * 0.15, Z, 0, 1, 0, -a); });
    many(wedge, { mat: stoneMat, dye: lin(0xdcdcc6) }, ring, { base: Y });
    many(bare(new THREE.CircleGeometry(0.98, 24)), { mat: on.plain, dye: new THREE.Color(1.9, 1.5, 0.85) }, [place(X, Y + cy, Z - 0.2)], { ink: false, cast: false, base: Y });
    many(merge(Array.from({ length: 4 }, (_, i) => box(0.07, 1.9, 0.08, 0, -0.95, 0, 0.01).rotateZ(i * Math.PI / 4))), { mat: stoneMat, dye: lin(0x8f947f) }, [place(X, Y + cy, Z - 0.1)], { ink: false, base: Y });
    // Two low lengths of wall come forward from it.
    for (const s of [-1, 1]) many(block(0.6, 1.1, 0.5, 0.04), { mat: stoneMat, dye: lin(WASHED[1]) }, [place(X + s * 3.9, Y, Z + 0.5)], { base: Y });
  }
  /** The relic, a disc of gold with a sun's rays on a plinth, and the beam it stands in. */
  function relic(on, X, Y, Z) {
    const { many, stoneMat, plain } = on;
    many(merge([box(1.7, 0.2, 0.84, 0, 0, 0, 0.03), box(1.3, 0.34, 0.6, 0, 0.2, 0, 0.03)]), { mat: stoneMat, dye: lin(0xdcdcc6) }, [place(X, Y, Z)], { base: Y });
    const rays = Array.from({ length: 12 }, (_, i) => box(0.05, i % 2 ? 0.14 : 0.2, 0.04, 0, 0.25, 0, 0.008).rotateZ(i * Math.PI / 6));
    many(merge([bare(new THREE.CylinderGeometry(0.23, 0.23, 0.07, 20)).rotateX(Math.PI / 2), ...rays]), { mat: plain, dye: lin(GOLD).multiplyScalar(1.7) }, [place(X, Y + 1.06, Z)], { base: Y });
    many(merge([rod(0.035, 0.4, 0, 0.5, 0), box(0.26, 0.07, 0.2, 0, 0.53, 0, 0.01)]), { mat: plain, dye: lin(0x9a7a34) }, [place(X, Y, Z)], { base: Y });
    const ray = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.85, 7.5, 20, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying float h; varying float f; void main(){ h = uv.y; vec4 p = modelViewMatrix * vec4(position, 1.); f = abs(dot(normalize(normalMatrix * normal), normalize(-p.xyz))); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying float h; varying float f; void main(){ gl_FragColor = vec4(vec3(1., .86, .52) * .30 * pow(f, 1.6) * (1. - smoothstep(.55, 1., h)), 1.); }' }));
    ray.position.set(X + 0.55, Y + 3.7, Z - 0.75); ray.rotation.set(-0.2, 0, -0.15); ray.renderOrder = 5; ray.raycast = () => {};
    on.group.add(ray); on.owned.push(ray.material);
  }

  // ------------------------------------------------- things to set off
  /** The crane with its load, whose rope is what there is to cut, and the powder store. `put(colour, shapes, ink)` adds to the model. */
  const gadgets = {
    crane(put) {
      put(0x79532f, [box(0.24, 3.0, 0.24, 0, 0, 0), box(0.9, 0.16, 0.2, 0, 0, 0), box(0.2, 0.16, 0.9, 0, 0, 0), rod(0.055, 1.15, 0.0, 0.42, 0.34, -0.72), rod(0.055, 1.15, 0.0, 0.42, -0.34, 0.72)]);
      put(0x8a6238, [box(0.17, 0.19, 3.0, 0, 2.86, 0.95), rod(0.06, 1.7, 0, 2.3, 0.62, 0.86)]);
      // The drum with its handles, and the hook's wheel.
      put(0x9a7044, [rod(0.16, 0.5, 0.24, 0.95, 0, 0, Math.PI / 2), rod(0.03, 0.42, 0.5, 0.95, 0)]); put(0x3b3634, [rod(0.12, 0.09, 0, 2.8, 2.2, 0, Math.PI / 2)]);
      put(0xcdb27a, [cord([[0, 2.75, 2.2], [0, 2.2, 2.2]], 0.026, 1), cord([[0.02, 2.9, 2.15], [0.05, 3.08, 1.0], [0.1, 2.9, 0.05], [0.24, 1.1, 0.02]], 0.026, 12), ...[[0.4, 0.4], [-0.4, 0.4], [0.4, -0.4], [-0.4, -0.4]].map(([x, z]) => cord([[0, 2.2, 2.2], [x, 1.88, 2.2 + z]], 0.022, 1))], 0.006);
      put(0xa97b48, [box(0.86, 0.72, 0.86, 0, 1.16, 2.2, 0.02)]);
      put(0x7a5533, [-0.36, 0.36].flatMap(x => [box(0.1, 0.76, 0.9, x, 1.14, 2.2, 0.012)]).concat([0, 0.62].map(y => box(0.92, 0.1, 0.92, 0, 1.15 + y, 2.2, 0.012))));
    },
    /** The garden's founder on a plinth, one arm out over the pool; cracked at the ankles, held by an iron strap. */
    founder(put) {
      put(0xaaa695, [box(0.86, 0.16, 0.86, 0, 0, 0, 0.02), box(0.7, 0.5, 0.7, 0, 0.16, 0, 0.02), box(0.82, 0.1, 0.82, 0, 0.66, 0, 0.02)]);
      put(0xc9c4b2, [turned([[0, 0.76], [0.31, 0.76], [0.27, 1.0], [0.2, 1.5], [0.24, 1.95], [0.15, 2.2], [0, 2.24]], 12), ball(0.15, 0, 2.4, 0.02, 0.9, 1.15, 1), turned([[0, 2.44], [0.17, 2.44], [0.15, 2.52], [0, 2.5]], 10),
        rod(0.075, 0.62, 0.2, 2.02, 0.02, 1.25, 0), rod(0.07, 0.5, -0.24, 1.55, 0.06, 0.15, 0.18), box(0.2, 0.28, 0.06, -0.2, 1.5, 0.24, 0.01)]);
      put(0x4b4a45, [rod(0.012, 0.3, 0.1, 0.84, 0.27, 0.2, 0.9), rod(0.012, 0.24, -0.08, 0.92, 0.27, -0.1, -0.7), rod(0.01, 0.2, 0.02, 1.02, 0.25, 0, 0.4)], 0);
      put(0x6d4a36, [bare(new THREE.CylinderGeometry(0.31, 0.32, 0.07, 14, 1, true)).translate(0, 0.86, 0)], 0.008);
      put(MOSS, [ball(0.13, 0.26, 0.77, 0.2, 1.3, 0.35, 1), ball(0.1, -0.3, 0.77, -0.1, 1, 0.4, 1.3), ball(0.08, 0.1, 2.2, -0.12, 1.4, 0.5, 1)], 0);
    },
    /** An iron bowl of burning oil on three legs. */
    bowl(put) {
      put(IRON, [turned([[0, 0.72], [0.12, 0.72], [0.34, 0.92], [0.4, 1.06], [0.34, 1.06], [0.28, 0.98], [0, 0.94]], 14), ...[0, 1, 2].map(i => rod(0.032, 0.95, Math.cos(i * 2.094) * 0.32, 0, Math.sin(i * 2.094) * 0.32, -Math.sin(i * 2.094) * 0.24, Math.cos(i * 2.094) * 0.24)), box(0.62, 0.1, 0.62, 0, 0, 0, 0.02)]);
      const tongue = (r, h) => turned([[0, 0], [r, 0.06], [r * 0.8, h * 0.4], [r * 0.3, h * 0.78], [0, h]], 8);
      put(0xff8a2a, [tongue(0.27, 0.62).translate(0, 0.98, 0), tongue(0.13, 0.42).translate(0.17, 0.98, 0.1), tongue(0.12, 0.36).translate(-0.16, 0.98, 0.12)], 0); put(0xffe08a, [tongue(0.16, 0.36).translate(0, 1.0, 0.13)], 0);
    },
    /** A temple column out of true, its foot half gone: it leans towards the way it will fall. */
    column(put) {
      const lean = g => g.rotateX(0.13), shaft = turned([[0, 0.16], [0.36, 0.16], [0.36, 0.26], [0.29, 0.34], [0.26, 2.3], [0.31, 2.42], [0.4, 2.56], [0.4, 2.66], [0, 2.66]], 14);
      put(WASHED[0], [lean(shaft)]); put(WASHED[1], [box(0.86, 0.18, 0.86, 0, 0, 0, 0.03), box(0.24, 0.2, 0.2, 0.3, 0, 0.5, 0.03), box(0.18, 0.14, 0.2, -0.24, 0, 0.54, 0.03)]);
      put(0x4b4a45, [rod(0.013, 0.42, 0.06, 0.4, 0.33, 0.1, 0.7), rod(0.013, 0.36, -0.1, 0.52, 0.34, 0.1, -0.8), rod(0.011, 0.3, 0.1, 0.72, 0.36, 0.1, 0.3)], 0);
    },
    store(put) {
      const keg = (x, y, z) => turned([[0, 0], [0.17, 0], [0.215, 0.13], [0.22, 0.24], [0.215, 0.35], [0.17, 0.48], [0, 0.48]], 12).translate(x, y, z), at = [[-0.24, 0.1, -0.24], [0.24, 0.1, -0.24], [-0.24, 0.1, 0.24], [0.24, 0.1, 0.24], [0, 0.58, 0.02], [0.02, 0.58, -0.36]];
      put(0x79532f, [-0.3, 0, 0.3].map(z => box(1.0, 0.1, 0.24, 0, 0, z)));
      put(0xa5452c, at.map(a => keg(...a))); put(0x3b3634, at.flatMap(([x, y, z]) => [0.09, 0.36].map(h => bare(new THREE.CylinderGeometry(0.217, 0.217, 0.045, 12, 1, true)).translate(x, y + h, z))), 0);
      put(0xd9c79a, [cord([[0.1, 1.05, 0.05], [0.42, 0.95, 0.2], [0.5, 0.4, 0.42], [0.42, 0.04, 0.55]], 0.02, 10)], 0);
    },
  };

  NS.wildsPlaces = { wharf, steps, ship, hedges, pool, colonnade, urn, arena, banner, portcullis, shrine, apse, relic, gadgets };
})();

;
// --- board3d/wilds-wares.js
/**
 * What people build, carry and leave about on the outdoor maps, for wilds.js: a toll-keeper's cottage, a smugglers' store roofed with an
 * upturned ship, a pedlar's cart, a wayside lamp, barrels and crates. All drawn here from nothing: no model files and no pictures to load.
 *
 * `on` is what wilds.js hands over (see wilds-places.js). Sizes are in squares: a crate at size 1 is 0.8 high, a barrel 0.78. Barrels and
 * crates differ from one another by where they stand, so a stack is never the same thing four times.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const W3 = NS.wildsKit;
  const { V, h2, lin, rgb, place, block, merge, bare, turned, ball, box, rod, clamp } = W3;

  const OAK = [0x8a6238, 0x79532f, 0x9a7044], DARK = [0x5a3f2b, 0x4d3525, 0x654832], IRON = 0x4a4644, ROPE = 0xc4a56c, GOLD = 0xe0ae48, LIT = new THREE.Color(1.55, 0.80, 0.20), CREAM = 0xe9d9b6;

  // ------------------------------------------------------------- shapes
  /** Timber paint wants to know which faces are sawn ends. */
  const cut = (g, v = 0) => { g.setAttribute('cut', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1)); return g; };
  /** Flat four-sided faces [a, b, c, d], anticlockwise from outside. */
  function quads(list) {
    const p = [], n = [];
    for (const q of list) {
      const [a, b, c, d] = q.map(v => V(...v)), m = c.clone().sub(a).cross(d.clone().sub(b)).normalize();
      for (const v of [a, b, c, a, c, d]) { p.push(v.x, v.y, v.z); n.push(m.x, m.y, m.z); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    return g;
  }
  /** A plain box standing on y, for the small parts there are many of: twelve faces and no softened edges. */
  const slab = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y + h / 2, z); return bare(g); };
  /** A squared timber from `a` to `b`. */
  function beam(a, b, w, d = w, plain = false) {
    const p = V(...a), q = V(...b), way = q.clone().sub(p), l = way.length(), g = plain ? slab(w, l, d, 0, 0, 0) : bare(block(w, l, d, Math.min(w, d) * 0.14));
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), way.normalize())));
    return g.translate(p.x, p.y, p.z);
  }
  /** A round, bending thing through `pts`, as thick at each as its fourth number. */
  function bough(pts, sides = 7, steps = 14) {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => V(x, y, z))), g = new THREE.TubeGeometry(curve, steps, 1, sides), p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, k = t * (pts.length - 1), j = Math.min(pts.length - 2, Math.floor(k)), r = pts[j][3] + (pts[j + 1][3] - pts[j][3]) * (k - j), c = curve.getPointAt(t);
      for (let s = 0; s <= sides; s++) { const o = i * (sides + 1) + s; p.setXYZ(o, c.x + n.getX(o) * r, c.y + n.getY(o) * r, c.z + n.getZ(o) * r); }
    }
    return bare(g);
  }
  const cord = (pts, r, n = 6) => bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => V(...q))), n, r, 4));
  /** A flat board of any outline [[x, y], ...], `deep` thick, its face to +z. */
  const board = (pts, deep) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return bare(new THREE.ExtrudeGeometry(s, { depth: deep, bevelEnabled: false, curveSegments: 1 })); };
  /** The same, facing +x: the outline is [z, y] as seen with north to the left, and `x` is where its face lies. */
  const gable = (pts, deep, x) => board(pts.map(([z, y]) => [-z, y]), deep).rotateY(Math.PI / 2).translate(x - deep, 0, 0);
  const ring = (r, t, sides = 14) => bare(new THREE.TorusGeometry(r, t, 4, sides));
  /** A small round thing: an apple, a flower head, a nail. */
  const bead = (r, x, y, z, a = 6, b = 4) => { const g = new THREE.SphereGeometry(r, a, b); g.translate(x, y, z); return bare(g); };
  const twig = (r, l, x, y, z, lean = 0, roll = 0) => { const g = new THREE.CylinderGeometry(r, r, l, 4, 1, true); g.rotateX(lean); g.rotateZ(roll); g.translate(x, y, z); return bare(g); };
  const disc = (r, deep, sides = 14) => bare(new THREE.CylinderGeometry(r, r, deep, sides)).rotateX(Math.PI / 2);
  const arch = (w, h, n = 7) => [[-w / 2, 0], [w / 2, 0], ...Array.from({ length: n + 1 }, (_, i) => { const a = i / n * Math.PI; return [Math.cos(a) * w / 2, h - w / 2 + Math.sin(a) * w / 2]; })];
  /** A tied sack, slumped. */
  const sack = merge([ball(0.21, 0, 0.16, 0, 1.15, 0.82, 0.95), ball(0.12, 0.02, 0.29, 0, 1, 0.8, 1), turned([[0, 0.34], [0.035, 0.35], [0.08, 0.43], [0, 0.41]], 7)]);
  /** One roof shingle: x across, z down the slope, y out. Only the faces that can show. */
  const shingle = (() => {
    const w = 0.134, a = -0.17, b = 0.175, t = 0.045, c = 0.05, edge = [[-w, a], [-w, b - c], [-w + c, b], [w - c, b], [w, b - c], [w, a]], f = [];
    f.push([[-w, t * 0.4, a], [-w, t, b - c], [w, t, b - c], [w, t * 0.4, a]], [[-w, t, b - c], [-w + c, t, b], [w - c, t, b], [w, t, b - c]]);
    for (let i = 0; i < 5; i++) { const [x, z] = edge[i], [p, q] = edge[i + 1]; f.push([[x, -0.01, z], [p, -0.01, q], [p, q <= a ? t * 0.4 : t, q], [x, z <= a ? t * 0.4 : t, z]]); }
    return quads(f);
  })();

  // ------------------------------------------------------------- paints
  /** The paints only these wear, made once a board. */
  function paints(on) {
    if (on.wares) return on.wares;
    const { paint } = on;
    return (on.wares = {
      // A brushed colour: cloth, painted wood, iron.
      tint: paint('diffuseColor.rgb = vDye * mix(.84, 1.10, dabs(vLoc.xz * 4.3 + vLoc.y * 3.1));', { side: THREE.DoubleSide, open: 'solid', soft: 0.1 }),
      // Shingles: dark where the next row lies on them, a pale worn lip below.
      slate: paint(`float e = smoothstep(-.19, .15, vLoc.z), g = nse(vec2(vLoc.x * 26. + vDye.r * 90., vLoc.z * 5.)); diffuseColor.rgb = vDye * mix(.50, 1.06, e) * mix(.86, 1.08, g) + vDye * smoothstep(.145, .18, vLoc.z) * .30;`, { open: 'solid', soft: 0.1 }),
      // Limewash: warm, patched, stained from the foot up and under the eaves.
      lime: paint(`float n = dabs(vLoc.xy * 1.5 + vLoc.z * 1.5), w = nse(vec2((vLoc.x + vLoc.z) * 7., vLoc.y * 1.3)); vec3 c = vDye * mix(.88, 1.08, n); c = mix(c, ${rgb(0xb98f5c)}, smoothstep(.60, .74, nse(vLoc.xy * 1.1 + vLoc.z * 1.3 + 8.)) * .42);
        diffuseColor.rgb = mix(c, ${rgb(0x8c7a52)}, smoothstep(.95, .38, vLoc.y + w * .35) * .55);`, { open: 'solid', soft: 0.12 }),
      // A cask: every stave its own tone, dark in the joints.
      stave: paint(`float a = (atan(vLoc.x, vLoc.z) / 6.2832 + .5) * 11., i = floor(a), f = abs(fract(a) - .5); float g = nse(vec2(a * 5., vLoc.y * 3.5)); vec3 c = vDye * (.80 + .34 * hsh(vec2(i, 3.))) * mix(.82, 1.08, g); diffuseColor.rgb = c * mix(1., .42, smoothstep(.43, .49, f));`, { open: 'solid', soft: 0.1 }),
      // A window with a fire behind it, brightest in the middle of the room.
      glow: paint('diffuseColor.rgb = vDye;', { open: 'solid', after: 'outgoingLight = vDye * (.62 + .22 * dabs(vLoc.xy * 5. + vLoc.z * 5.));' }),
    });
  }
  /** Ways to put a shape down at one spot, turned; every shape is written round (0, 0, 0). A `low` thing hides no more than legs, so it never opens for what is behind it. */
  function hands(on, x, y, z, turn, size, lean = 0, low = false) {
    const P = paints(on), at = place(x, y, z, turn, size, lean), put = (g, mat, hex, opt = {}) => on.many(g, { mat, dye: hex.isColor ? hex : lin(hex) }, [opt.at ? at.clone().multiply(opt.at) : at], { base: y, floor: low, ...opt });
    return { P, at, wood: (g, hex = OAK[0], o) => put(cut(g), on.timber, hex, o), tint: (g, hex, o) => put(g, P.tint, hex, o), lime: (g, hex, o) => put(g, P.lime, hex, o), stone: (g, hex, o) => put(g, on.stoneMat, hex, o), glow: (g, o) => put(g, P.glow, LIT, { ink: false, cast: false, ...o }), stave: (g, hex, o) => put(g, P.stave, hex, o),
      /** Many of one shape, each with its own place in the piece. */
      each: (g, mat, hex, list, o = {}) => on.many(g, { mat, dye: lin(hex) }, list.map(m => at.clone().multiply(m)), { base: y, ...o }) };
  }
  const seedAt = (x, z) => Math.floor(h2(Math.round(x * 8), Math.round(z * 8)) * 997);

  // ------------------------------------------------------ casks and crates
  const CASK = turned([[0, 0], [0.265, 0], [0.33, 0.17], [0.355, 0.39], [0.33, 0.61], [0.275, 0.78], [0.235, 0.78], [0.235, 0.72], [0, 0.72]], 14);
  const CASK_LINE = turned([[0, 0], [0.27, 0], [0.36, 0.28], [0.36, 0.5], [0.28, 0.78], [0, 0.78]], 11);
  const hoop = (y, r, h = 0.055) => turned([[r - 0.03, y], [r + 0.012, y], [r + 0.012, y + h], [r - 0.03, y + h]], 14), HOOPS = merge([hoop(0.045, 0.287), hoop(0.2, 0.338), hoop(0.525, 0.338), hoop(0.68, 0.302)]);
  const APPLES = merge([[0, 0, 0.09], [0.12, 0.05, 0.085], [-0.11, 0.07, 0.09], [0.03, 0.14, 0.08], [-0.04, -0.13, 0.085], [0.13, -0.09, 0.08], [-0.15, -0.05, 0.075]].map(([x, z, r], i) => bead(r, x, 0.73 + (i ? 0 : 0.06), z)));
  /** A cask, 0.78 high at size 1. Four sorts: bunged, full of apples, sealed with wax, and one with a tap and a mug under it. */
  function barrel(on, x, y, z, turn = 0, size = 1, sort = seedAt(x, z) % 5) {
    const h = hands(on, x, y, z, turn, size, 0, true);
    h.stave(CASK, [0xa9713c, 0x98632f, 0xb57f48, 0x8d5f3a, 0xa9713c][sort], { outline: CASK_LINE });
    h.tint(HOOPS, sort === 2 ? 0x8f6a34 : IRON, { ink: false });
    if (sort === 1) { h.tint(APPLES, 0xb8402c, { ink: false }); h.tint(merge([bead(0.085, 0.05, 0.8, -0.03), bead(0.08, -0.1, 0.77, 0.02)]), 0xc9a13c, { ink: false }); return; }
    h.wood(merge([-0.155, 0, 0.155].map(d => box(0.15, 0.03, 2 * Math.sqrt(0.0529 - d * d) - 0.03, d, 0.715, 0, 0.006))), OAK[2], { ink: false });
    if (sort === 2) { h.tint(turned([[0, 0.74], [0.11, 0.74], [0.1, 0.775], [0, 0.785]], 9), 0xa3312a, { ink: false }); h.tint(cord([[-0.26, 0.745, 0], [0, 0.8, 0.02], [0.26, 0.745, 0]], 0.014), ROPE, { ink: false }); } else h.wood(turned([[0, 0.74], [0.045, 0.74], [0.038, 0.8], [0, 0.805]], 7).translate(0.08, 0, 0.05), DARK[0], { ink: false });
    if (sort === 3) { h.wood(merge([rod(0.026, 0.16, 0, 0.16, 0.38, Math.PI / 2), rod(0.014, 0.1, 0, 0.21, 0.42)]), OAK[2]); h.wood(turned([[0, 0], [0.055, 0], [0.06, 0.1], [0.045, 0.1], [0.045, 0.03], [0, 0.03]], 8).translate(0, 0, 0.45), OAK[1], { ink: false }); }
  }

  /** The planks of a crate: five a side with gaps you can see are dark, a frame of battens, and iron on the corners. */
  const CRATE = (() => {
    const s = 0.4, planks = [], frame = [], irons = [];
    for (let k = 0; k < 4; k++) {
      const turn = g => g.rotateY(k * Math.PI / 2);
      for (let i = 0; i < 4; i++) planks.push(turn(slab(0.72, 0.165, 0.03, 0, 0.055 + i * 0.176, s - 0.04)));
      frame.push(turn(beam([-s + 0.045, 0, s - 0.03], [-s + 0.045, 0.78, s - 0.03], 0.1, 0.07, true)), turn(beam([-s + 0.09, 0.05, s - 0.02], [s - 0.09, 0.05, s - 0.02], 0.1, 0.055, true)), turn(beam([-s + 0.09, 0.73, s - 0.02], [s - 0.09, 0.73, s - 0.02], 0.1, 0.055, true)));
      for (const y of [0, 0.7]) irons.push(turn(slab(0.13, 0.09, 0.02, -s + 0.055, y, s + 0.002)), turn(slab(0.02, 0.09, 0.13, -s - 0.002, y, s - 0.055)));
    }
    return { planks: merge(planks), frame: merge(frame), irons: merge(irons), dark: slab(0.7, 0.72, 0.7, 0, 0.02, 0), line: slab(0.81, 0.79, 0.81, 0, 0, 0), lid: merge([-0.3, -0.1, 0.1, 0.3].map(z => slab(0.8, 0.035, 0.185, 0, 0.765, z))) };
  })();
  const MARKS = [   // painted on a side with a stencil: an anchor, a coin and a crescent
    merge([box(0.035, 0.3, 0.012, 0, 0.24, 0, 0.003), box(0.16, 0.035, 0.012, 0, 0.47, 0, 0.003), ring(0.045, 0.014, 9).translate(0, 0.565, 0.006), bare(new THREE.TorusGeometry(0.13, 0.018, 4, 9, Math.PI)).rotateZ(Math.PI).translate(0, 0.37, 0.006)]),
    merge([ring(0.13, 0.018, 14).translate(0, 0.4, 0.006), box(0.07, 0.07, 0.012, 0, 0.365, 0, 0.003)]),
    merge([bare(new THREE.TorusGeometry(0.12, 0.03, 4, 10, 4.1)).rotateZ(0.9).translate(0, 0.4, 0.006), ball(0.028, 0.06, 0.46, 0.006)]),
  ];
  /** A crate, 0.8 high at size 1, `raised` when it is part of a stack or hangs from something. Five sorts: nailed shut, stencilled, roped, open with bottles in straw, and under a tied cloth. */
  function crate(on, x, y, z, turn = 0, size = 1, sort = seedAt(x, z) % 5, lean = 0, raised = false) {
    const h = hands(on, x, y, z, turn, size, lean, !raised), k = seedAt(z, x), line = { outline: CRATE.line };
    h.tint(CRATE.dark, 0x2f2118, { ...line });
    h.wood(CRATE.planks.clone(), [0xa87c4a, 0x9a7044, 0xb58a56][k % 3], { ink: false }); h.wood(CRATE.frame.clone(), [0x7d5831, 0x8a6238][k % 2], { ink: false });
    if (sort !== 2) h.tint(CRATE.irons, IRON, { ink: false });
    const mark = side => { const g = MARKS[k % 3].clone(); g.translate(0, 0, 0.383); return g.rotateY(side * Math.PI / 2); };
    if (sort === 1 || sort === 0) { h.tint(merge([mark(k % 2), mark(k % 2 + 2)]), sort ? 0x8c2f28 : 0x33404a, { ink: false, cast: false }); }
    if (sort === 3) {
      const straw = merge(Array.from({ length: 16 }, (_, i) => { const a = i * 2.4, r = 0.08 + 0.23 * h2(i, k); return twig(0.012, 0.34, Math.cos(a) * r, 0.75 + 0.03 * h2(k, i), Math.sin(a) * r, Math.PI / 2 - 0.25, a); })), bottle = turned([[0, 0], [0.055, 0], [0.058, 0.17], [0.02, 0.23], [0.02, 0.3], [0, 0.3]], 8);
      h.tint(box(0.68, 0.03, 0.68, 0, 0.7, 0, 0.005), 0xc79f4c, { ink: false }); h.tint(straw, 0xe0bd62, { ink: false });
      [[-0.17, 0.12, 0x2f6b57], [0.02, -0.14, 0x7d3340], [0.19, 0.1, 0x3c5a80]].forEach(([a, b, c], i) => h.tint(bottle, c, { at: place(a, 0.68, b, 0, 1.1, 0.35 - i * 0.3, 0.2 * (i - 1)) }));
      h.wood(CRATE.lid.clone(), 0x9a7044, { at: place(-0.5, 0.12, 0, 0, 1, 0, 1.18).multiply(place(0, -0.76, 0)) });
      return;
    }
    h.wood(CRATE.lid.clone(), 0xb58a56, { ink: false });
    if (sort === 2) h.tint(merge([0, Math.PI / 2].map(a => merge([box(0.05, 0.83, 0.03, 0.12, 0, 0.405, 0.01), box(0.05, 0.83, 0.03, 0.12, 0, -0.405, 0.01), box(0.05, 0.03, 0.83, 0.12, 0.805, 0, 0.01)]).rotateY(a)).concat([ball(0.06, 0.12, 0.84, -0.12), cord([[0.12, 0.84, -0.12], [0.26, 0.88, -0.04], [0.3, 0.82, 0.04]], 0.016), cord([[0.12, 0.84, -0.12], [0.06, 0.88, 0.04], [0.02, 0.82, 0.1]], 0.016)])), ROPE, { ink: false });
    if (sort === 4) {
      const N = 9, drape = (u, v) => { const a = u * 2 - 1, b = v * 2 - 1, m = Math.max(Math.abs(a), Math.abs(b)), over = clamp((m - 0.62) / 0.38, 0, 1), s = 0.462 * Math.min(1, m / 0.62) / (m || 1), wave = Math.sin((a - b) * 9 + k) * 0.03 * over; return [a * s * (1 + 0.1 * over) + wave, 0.835 - over * (0.40 + 0.1 * Math.sin(a * 5 + b * 7 + k)), b * s * (1 + 0.1 * over) - wave]; }, f = [];
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) f.push([[i, j + 1], [i + 1, j + 1], [i + 1, j], [i, j]].map(([p, q]) => drape(p / N, q / N)));
      h.tint(quads(f), [0x4f7a78, 0xa3563a, 0x8c7a4a][k % 3]); h.tint(merge([0.44, -0.44].map(a => cord([[a * 1.09, 0.62, -0.47], [a * 1.12, 0.58, 0], [a * 1.09, 0.62, 0.47]], 0.016))), ROPE, { ink: false });
    }
  }
  const sacks = (on, x, y, z, turn, n) => [[-0.2, 0, 0.1], [0.22, 0, 0.12], [0, 0, -0.2], [0.02, 0.27, 0.03]].slice(0, n).forEach(([a, u, d], i) => on.many(sack, { mat: paints(on).tint, dye: lin([0xc8ae7c, 0xb99c6a, 0xd3bb8c, 0xa98f66][(i + n) % 4]) }, [place(x + a, y + u, z + d, turn + i * 1.9)], { base: y }));

  /** Tall and low cargo on the squares a map leaves to it, and round a ship's masts: crates, barrels and sacks. */
  function cargo(on) {
    for (const { x, y, z, seed, round } of on.stacks) {
      const t = (h2(seed, 1) - 0.5) * 0.3;
      if (round) { for (let k = 0; k < 4; k++) { const a = k * 1.571 + 0.6; barrel(on, x + Math.cos(a) * 0.35, y, z + Math.sin(a) * 0.35, a, 0.66, [0, 1, 4, 2][k]); } sacks(on, x - 0.05, y + 0.5, z + 0.1, 0.5, 3); continue; }
      crate(on, x, y, z, t, 0.98, [0, 1, 2][seed % 3], 0, true); crate(on, x + 0.03, y + 0.79, z - 0.02, t + 0.35 + h2(seed, 2) * 0.5, 0.84, [3, 4, 1, 2][seed % 4], 0, true);
      if (seed % 3 === 0 && seed % 4) sacks(on, x + 0.05, y + 1.46, z, t, 1);
    }
    for (const { x, y, z, seed } of on.lows) {
      const pick = seed % 4, t = h2(seed, 5) * 0.7 - 0.35;
      if (pick === 0) { barrel(on, x - 0.22, y, z + 0.16, 0.4, 0.84, seed % 5); barrel(on, x + 0.25, y, z - 0.16, 1.4, 0.84, (seed + 2) % 5); sacks(on, x + 0.28, y, z + 0.3, t, 1); }
      else if (pick === 1) sacks(on, x, y, z, t, 4);
      else crate(on, x, y, z, t, 0.9);
    }
  }

  // --------------------------------------------------------------- the cart
  /** A pedlar's handcart, its shafts to +z: painted sides, spoked wheels, and everything he sells. */
  function cart(on, x, y, z, turn = 0, lean = 0) {
    const h = hands(on, x, y, z, turn, 1, lean, true), R = 0.44, X = 0.56, BLUE = 0x3f7682, RED = 0xa8412f;
    // Bed, shafts and the leg it rests on.
    h.wood(merge([-0.32, -0.107, 0.107, 0.32].map(a => box(0.205, 0.05, 1.34, a, 0.47, -0.2, 0.01))), OAK[2]);
    h.wood(merge([-1, 1].flatMap(s => [beam([s * 0.36, 0.45, -0.84], [s * 0.34, 0.45, 0.52], 0.085), beam([s * 0.34, 0.45, 0.5], [s * 0.27, 0.56, 1.06], 0.07), beam([s * 0.33, 0.45, 0.42], [s * 0.35, 0, 0.46], 0.06)]).concat([beam([-0.3, 0.55, 1.0], [0.3, 0.55, 1.0], 0.055)])), OAK[1]);
    // Sides: a painted board that dips in the middle, with a gold line and diamonds.
    const dip = [[-0.88, 0.5], [0.48, 0.5], [0.5, 0.86], [0.3, 0.78], [-0.2, 0.71], [-0.68, 0.78], [-0.9, 0.9]];
    for (const s of [-1, 1]) {
      h.tint(gable(dip, 0.045, s * 0.44 + 0.02), BLUE);
      h.tint(merge([...[-0.6, -0.2, 0.2].map(c => bare(new THREE.OctahedronGeometry(0.075, 0)).scale(0.25, 1, 1).translate(s * 0.465, 0.62, c)), beam([s * 0.468, 0.525, -0.86], [s * 0.468, 0.525, 0.46], 0.022, 0.022, true)]), GOLD, { ink: false });
      h.wood(merge([[-0.89, 0.9], [0.49, 0.87]].map(([c, t]) => beam([s * 0.44, 0.42, c], [s * 0.46, t + 0.06, c], 0.07))), OAK[1]);
      // The wheel.
      const spokes = Array.from({ length: 5 }, (_, i) => twig(0.024, R * 1.86, 0, 0, 0, i * Math.PI / 5)), wheel = o => ({ at: place(s * X, R - 0.01, -0.22, 0, 1, 0.3 * s), ...o });
      h.wood(ring(R - 0.04, 0.042, 18).rotateY(Math.PI / 2), RED, wheel()); h.tint(ring(R - 0.005, 0.02, 18).rotateY(Math.PI / 2).scale(1.6, 1, 1), IRON, wheel({ ink: false }));
      h.wood(merge(spokes), OAK[2], wheel({ ink: false })); h.tint(disc(0.085, 0.16, 9).rotateY(Math.PI / 2), RED, wheel()); h.tint(disc(0.045, 0.2, 7).rotateY(Math.PI / 2), GOLD, wheel({ ink: false }));
    }
    h.tint(board([[-0.42, 0.5], [0.42, 0.5], [0.44, 0.88], [0.2, 0.97], [-0.2, 0.97], [-0.44, 0.88]], 0.045).translate(0, 0, -0.92), BLUE);
    h.tint(ring(0.09, 0.02, 12).translate(0, 0.74, -0.93), GOLD, { ink: false });
    // The load: rolled carpets, sacks, a jar, a cage of pumpkins' worth of colour, and a pan that rattles.
    const roll = (a, b, r, len) => bare(new THREE.CylinderGeometry(r, r, len, 10)).rotateX(Math.PI / 2).translate(a, b, -0.22);
    h.tint(roll(-0.27, 0.6, 0.11, 1.2), RED); h.tint(merge([-0.77, 0.33].map(c => ring(0.1, 0.022, 10).translate(-0.27, 0.6, c)).concat([-0.5, 0, 0.12].map(c => ring(0.11, 0.012, 10).translate(-0.27, 0.6, c)))), GOLD, { ink: false });
    h.tint(roll(-0.12, 0.76, 0.1, 1.06), 0x5a4a7c); h.tint(merge([-0.72, 0.28].map(c => ring(0.09, 0.02, 10).translate(-0.12, 0.76, c))), CREAM, { ink: false });
    h.tint(sack, 0xcdb27e, { at: place(0.2, 0.52, -0.62, 0.6, 0.95) }); h.tint(sack, 0xb4986a, { at: place(0.24, 0.52, -0.22, 2.2, 0.85) });
    h.tint(turned([[0, 0], [0.1, 0], [0.16, 0.13], [0.14, 0.25], [0.07, 0.3], [0.09, 0.36], [0, 0.36]], 10), 0xb5683c, { at: place(0.2, 0.51, 0.2, 0, 1.05) }); h.tint(ring(0.152, 0.014, 10).rotateX(Math.PI / 2).translate(0, 0.19, 0), 0x2f5f6a, { at: place(0.2, 0.51, 0.2, 0, 1.05), ink: false });
    for (const [a, b, c, r, hex] of [[0.02, 0.6, 0.36, 0.12, 0xd9822e], [0.34, 0.58, 0.38, 0.1, 0x7f9a48], [-0.04, 0.92, -0.5, 0.1, 0xd9822e]]) h.tint(merge([ball(r, a, b, c, 1.15, 0.85, 1.15), rod(0.014, 0.08, a, b + r, c)]), hex);
    lantern(h, 0.46, 0.92, 0.5, 0.62);
  }
  /** A small lantern hanging with its ring at (x, y, z). */
  function lantern(h, x, y, z, k = 1) {
    const at = place(x, y, z, 0.3, k), frame = [];
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; frame.push(twig(0.011, 0.24, Math.cos(a) * 0.105, -0.26, Math.sin(a) * 0.105)); }
    h.glow(turned([[0, -0.38], [0.09, -0.38], [0.1, -0.26], [0.085, -0.14], [0, -0.14]], 6), { at });
    h.tint(merge([...frame, turned([[0, -0.42], [0.1, -0.42], [0.125, -0.38], [0, -0.375]], 6), turned([[0.15, -0.15], [0.05, -0.05], [0.02, -0.03], [0, -0.03]], 6), ring(0.03, 0.008, 8).translate(0, -0.005, 0)]), IRON, { at });
  }

  // --------------------------------------------------------------- the lamp
  /** A wayside lamp: a bent bough with a lantern in its crook, ribbons travellers tied there, and a cairn at its foot. */
  function lamp(on, x, y, z, turn = 0) {
    const h = hands(on, x, y, z, turn, 1);
    h.wood(bough([[0, -0.1, 0, 0.1], [0.05, 0.45, 0.02, 0.085], [-0.06, 1.0, -0.02, 0.07], [-0.02, 1.55, 0, 0.062], [0.14, 1.92, 0.02, 0.055], [0.4, 2.02, 0.02, 0.046], [0.58, 1.84, 0.01, 0.036], [0.5, 1.7, 0, 0.02]], 8, 22), 0x7a5636);
    h.wood(merge([bough([[-0.03, 1.42, 0, 0.04], [-0.2, 1.62, 0.05, 0.03], [-0.24, 1.8, 0.02, 0.012]], 5, 5), bough([[-0.05, 1.05, 0, 0.035], [0.1, 1.17, 0.1, 0.022], [0.13, 1.28, 0.15, 0.01]], 5, 5)]), 0x7a5636);
    h.tint(cord([[0.46, 1.98, 0.02], [0.47, 1.72, 0.02], [0.46, 1.6, 0.02]], 0.01), IRON, { ink: false });
    lantern(h, 0.46, 1.6, 0.02, 1.25);
    h.tint(merge([ring(0.085, 0.022, 9).rotateX(1.45).translate(-0.04, 1.2, 0), ring(0.085, 0.022, 9).rotateX(1.7).translate(-0.045, 1.13, 0)]), ROPE, { ink: false });
    const ribbon = (a, b, c, s, l) => quads([0, 1, 2].map(i => { const p = t => [a + s * 0.09 * t + 0.03 * Math.sin(t * 2.4), b - l * t / 3, c + 0.05 * Math.sin(t * 1.9 + a * 9)], u = p(i), v = p(i + 1), w = 0.035; return [[v[0] - w, v[1], v[2]], [v[0] + w, v[1], v[2]], [u[0] + w, u[1], u[2]], [u[0] - w, u[1], u[2]]]; }));
    [[-0.1, 1.2, 0.08, -1, 0.42, 0xb0402f], [0.02, 1.16, 0.09, 0.7, 0.34, 0x3f7682], [-0.06, 1.14, 0.1, 0.1, 0.5, 0xe0ae48], [-0.23, 1.7, 0.04, -0.6, 0.3, 0xe9d9b6]].forEach(([a, b, c, s, l, hex]) => h.tint(ribbon(a, b, c, s, l), hex, { ink: false }));
    for (let i = 0; i < 9; i++) { const a = i * 2.2 + 0.4, r = i < 6 ? 0.2 : 0.1; h.stone(bare(block(0.17, 0.12, 0.14, 0.035)), [0xa9a08c, 0x8f8a7e, 0xbdb39c][i % 3], { at: place(Math.cos(a) * r, i < 6 ? -0.02 : 0.09, Math.sin(a) * r, a, 0.8 + h2(i, 3) * 0.5, 0.1) }); }
    for (let i = 0; i < 5; i++) h.tint(bead(0.03, 0.2 + 0.07 * Math.cos(i * 2.5), 0.11 + 0.02 * (i % 2), 0.12 + 0.07 * Math.sin(i * 2.5)), [0xf3d36a, 0xf1c6d2, 0xf6efe2][i % 3], { ink: false });
  }

  // ------------------------------------------------------------ the cottage
  /** The toll-keeper's cottage: three squares by three with its door to +z, crooked and well kept. Its ridge sags, and the roof comes down low behind. */
  function cottage(on, x, y, z, turn = 0) {
    const h = hands(on, x, y, z, turn, 1), { P } = h, U = 1.52, WX = 1.2, F = 1.08, B = -1.12, FOOT = 0.42, WALL = 0xf0e0bb, TRIM = [0x6b4a30, 0x5c3f2a, 0x77553a], PAINT = 0xb1492f;
    /** The roof at `u` along the ridge (-1 to 1) and `v` down from it (0 to 1); `s` is 1 in front and -1 behind. */
    const roof = (u, v, s) => { const span = s > 0 ? 1.52 : 1.66, drop = s > 0 ? 1.62 : 2.04; return [u * U * (1 + 0.03 * v), 2.98 + 0.2 * u * u - 0.05 * Math.sin(u * 2.6 + 0.6) - drop * (0.72 * (1 - (1 - v) ** 1.6) + 0.28 * v), s * v * span]; };
    const under = (z0, u = 0) => { const s = z0 < 0 ? -1 : 1; let v = 0; while (v < 1 && Math.abs(roof(u, v, s)[2]) < Math.abs(z0)) v += 0.02; return roof(u, v, s)[1] - 0.05; };
    // ---- footing of field stones, then limewashed walls
    const stones = []; let n = 0;
    for (const [ax, az, bx, bz] of [[-WX, F, WX, F], [WX, F, WX, B], [WX, B, -WX, B], [-WX, B, -WX, F]]) for (let row = 0; row < 2; row++) { const l = Math.hypot(bx - ax, bz - az); let d = row * -0.14; while (d < l) { const w = 0.3 + h2(n, 7) * 0.24, m = clamp(d + w / 2, 0.08, l - 0.08) / l; stones.push([place(ax + (bx - ax) * m, row * 0.2 - 0.02, az + (bz - az) * m, Math.atan2(-(bz - az), bx - ax) + (h2(n, 2) - 0.5) * 0.08, [w * 0.98, 1, 1]), n++]); d += w; } }
    const cob = bare(block(1, 0.225, 0.26, 0.045)); [0xaba18b, 0x938c7f, 0xc1b69c].forEach((hex, i) => h.each(cob, on.stoneMat, hex, stones.filter(q => q[1] % 3 === i).map(q => q[0])));
    h.lime(box(2 * WX, under(F) - FOOT, 0.1, 0, FOOT, F - 0.05, 0.01), WALL); h.lime(box(2 * WX, under(B) - FOOT, 0.1, 0, FOOT, B + 0.05, 0.01), WALL);
    const side = [[B, FOOT], [F, FOOT], [F, under(F, 0.8)]]; for (const v of [0.6, 0.45, 0.3, 0.15, 0]) { const [, b, c] = roof(0.79, v, 1); side.push([c, b - 0.05]); } for (const v of [0.15, 0.3, 0.45, 0.6]) { const [, b, c] = roof(0.79, v, -1); side.push([c, b - 0.05]); } side.push([B, under(B, 0.8)]);
    const wall = side.map(([a, b]) => [a, b]); h.lime(gable(wall, 0.1, WX), WALL); h.lime(gable(wall, 0.1, -WX + 0.1), WALL);
    // ---- the frame, none of it quite straight
    const fr = [], T = 0.115, add = (a, b, w = T, d = 0.09) => fr.push([beam(a, b, w, d), fr.length]);
    for (const s of [-1, 1]) {
      add([s * WX, FOOT - 0.03, F], [s * (WX + 0.03), under(F, 0.8), F], 0.15, 0.15); add([s * WX, FOOT - 0.03, B], [s * (WX - 0.01), under(B, 0.8), B], 0.15, 0.15);
      const X = s * (WX + 0.015); add([X, 1.36, B + 0.05], [X, 1.42, F], T, T); add([X, FOOT + 0.02, B], [X, FOOT + 0.02, F], T, T);
      add([X, 1.42, 0.62], [X, 2.05, 0.5]); add([X, 1.42, -0.62], [X, 2.05, -0.5]); add([X, 2.05, -0.62], [X, 2.1, 0.62]); add([X, 0.45, 0.3], [X, 1.4, 0.95]); add([X, 0.44, 0.02], [X, 1.4, 0.03]);
    }
    add([-WX, FOOT + 0.02, F + 0.015], [WX, FOOT + 0.02, F + 0.015]); add([-WX, 1.3, F + 0.015], [WX, 1.27, F + 0.015]); add([0.06, FOOT, F + 0.015], [0.02, 1.3, F + 0.015]); add([-WX, FOOT + 0.02, B - 0.015], [WX, FOOT + 0.02, B - 0.015]); add([-0.4, FOOT, B - 0.015], [-0.36, under(B), B - 0.015]); add([0.42, FOOT, B - 0.015], [0.4, under(B), B - 0.015]);
    TRIM.forEach((hex, i) => h.wood(merge(fr.filter(q => q[1] % 3 === i).map(q => q[0])), hex));
    // ---- the door, round at the top, with its step; and a window with shutters and a flower box
    h.stone(board(arch(0.82, 1.1, 8), 0.1).translate(-0.55, FOOT - 0.4, F - 0.02), 0xb5ab95); h.wood(board(arch(0.6, 0.98, 8), 0.05).translate(-0.55, FOOT - 0.4, F + 0.06), PAINT, { ink: false });
    h.wood(merge([-0.15, 0, 0.15].map(a => box(0.012, 0.86, 0.012, -0.55 + a, FOOT - 0.38, F + 0.112, 0.003))), 0x5c2418, { ink: false }); h.tint(merge([0.2, 0.62].map(a => box(0.4, 0.045, 0.02, -0.62, FOOT - 0.4 + a, F + 0.115, 0.005)).concat([ring(0.035, 0.011, 8).translate(-0.36, FOOT + 0.06, F + 0.125)])), IRON, { ink: false }); h.glow(disc(0.075, 0.02, 9).translate(-0.55, FOOT + 0.36, F + 0.115));
    h.stone(bare(block(0.86, 0.12, 0.34, 0.04)), 0xb5ab95, { at: place(-0.55, -0.02, F + 0.26, 0.05) });
    const pane = (w, t) => [box(w, t, 0.03, 0, 0, 0, 0.004)], bars = (w, t) => merge([box(0.028, t, 0.03, -w / 6, 0, 0, 0.004), box(0.028, t, 0.03, w / 6, 0, 0, 0.004), box(w, 0.028, 0.03, 0, t / 2 - 0.014, 0, 0.004)]), casing = (w, t) => merge([beam([-w / 2 - 0.04, -0.05, 0], [-w / 2 - 0.04, t + 0.05, 0], 0.075, 0.07), beam([w / 2 + 0.04, -0.05, 0], [w / 2 + 0.04, t + 0.05, 0], 0.075, 0.07), beam([-w / 2 - 0.1, -0.03, 0], [w / 2 + 0.1, -0.03, 0], 0.075, 0.1), beam([-w / 2 - 0.1, t + 0.03, 0], [w / 2 + 0.1, t + 0.03, 0], 0.075, 0.09)]);
    const window_ = (at, w, t, boxed) => {
      const to = m => ({ at: at.clone().multiply(m || place(0, 0, 0)) });
      h.glow(pane(w, t)[0], to(place(0, 0, 0.005))); h.wood(bars(w, t), TRIM[1], { ...to(place(0, 0, 0.03)), ink: false }); h.wood(casing(w, t), TRIM[2], to(place(0, 0, 0.03)));
      for (const s of [-1, 1]) { h.wood(merge([-0.055, 0.055].map(a => box(0.105, t + 0.06, 0.03, a, 0, 0, 0.006))), PAINT, to(place(s * (w / 2 + 0.185), -0.03, 0.055, s * -0.28))); h.tint(box(0.17, 0.03, 0.012, 0, t * 0.72, 0.034, 0.003), IRON, { ...to(place(s * (w / 2 + 0.185), -0.03, 0.055, s * -0.28)), ink: false }); }
      if (!boxed) return;
      h.wood(box(w + 0.16, 0.12, 0.16, 0, 0, 0, 0.015), OAK[1], to(place(0, -0.2, 0.12)));
      h.tint(merge(Array.from({ length: 11 }, (_, i) => bead(0.07, (i / 10 - 0.5) * (w + 0.08), -0.06 + 0.03 * h2(i, 4), 0.12 + (h2(i, 9) - 0.5) * 0.09))), 0x5f8a40, to());
      [0xd8513f, 0xf3d36a, 0xf1a9bd].forEach((hex, k) => h.tint(merge(Array.from({ length: 5 }, (_, i) => bead(0.036, ((i * 3 + k) / 14 - 0.5) * (w + 0.12), 0.0 + 0.045 * h2(i, k), 0.15 + (h2(i + k, 5) - 0.5) * 0.12))), hex, { ...to(), ink: false }));
    };
    window_(place(0.58, 0.72, F), 0.46, 0.42, true); window_(place(WX + 0.005, 0.72, 0.3 - 0.79, Math.PI / 2), 0.36, 0.4, false); window_(place(0.02, 0.6, B, Math.PI), 0.42, 0.3, false);
    // A round window under the gable, like an eye half awake.
    h.glow(disc(0.19, 0.03).rotateY(Math.PI / 2).translate(WX + 0.01, 1.74, 0.0)); h.wood(merge([ring(0.21, 0.042, 16), box(0.028, 0.38, 0.03, 0, -0.19, 0, 0.004), box(0.38, 0.028, 0.03, 0, -0.014, 0, 0.004)]).rotateY(Math.PI / 2).translate(WX + 0.035, 1.74, 0), TRIM[2]);
    // ---- the roof: a sheet of boards, and shingles over it
    const sheet = [], nu = 8, nv = 6, low = q => [q[0], q[1] - 0.08, q[2]];
    for (const s of [1, -1]) for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const q = [[i, j + 1], [i + 1, j + 1], [i + 1, j], [i, j]].map(([a, b]) => roof(a / nu * 2 - 1, b / nv, s)), f = s > 0 ? q : [q[1], q[0], q[3], q[2]], under_ = f.map(low); sheet.push(f, [under_[1], under_[0], under_[3], under_[2]]);
      if (j === nv - 1) sheet.push([under_[0], under_[1], f[1], f[0]]);
      if (i === 0 || i === nu - 1) { const e = i ? 1 : -1, [a, b] = [roof(e, (j + 1) / nv, s), roof(e, j / nv, s)], w = [low(a), low(b), b, a]; sheet.push(e * s > 0 ? w : [w[1], w[0], w[3], w[2]]); }
    }
    h.wood(quads(sheet), 0x4a3426);
    const SLATE = [0x4f6b78, 0x48626f, 0x587582, 0x415867, 0x64807f, 0x5f7446, 0x71824c], rows = SLATE.map(() => []); let k = 0;
    for (const s of [1, -1]) {
      const R = s > 0 ? 9 : 11, C = 12;
      for (let r = 0; r < R; r++) for (let c = 0; c <= C; c++) {
        k++; const u = clamp((c + (r % 2 ? 0 : 0.5)) / (C + 0.25) * 2 - 1 + (h2(k, 1) - 0.5) * 0.02, -0.985, 0.985), v = clamp((r + 0.62) / R, 0, 0.985); if (h2(k, 6) < 0.007) continue;
        const o = V(...roof(u, v, s)), a = V(...roof(Math.min(1, u + 0.04), v, s)).sub(V(...roof(u - 0.04, v, s))).multiplyScalar(s).normalize(), d = V(...roof(u, Math.min(1, v + 0.03), s)).sub(V(...roof(u, v - 0.03, s))).normalize(), up = d.clone().cross(a).normalize();
        d.addScaledVector(up, 0.09 + h2(k, 3) * 0.05).normalize(); a.applyAxisAngle(up, (h2(k, 8) - 0.5) * 0.12); const m = new THREE.Matrix4().makeBasis(a, d.clone().cross(a).normalize(), d); m.setPosition(o.addScaledVector(up, 0.012));
        const moss = W3.noise(u * 2.2 + 5 + s, v * 2.6 + s * 3) + (s < 0 ? 0.08 : 0) + (v > 0.85 ? 0.08 : 0); rows[moss + (h2(k, 9) - 0.5) * 0.34 > 0.80 ? 6 : moss + (h2(k, 10) - 0.5) * 0.30 > 0.70 ? 5 : Math.floor(h2(k, 5) * 5)].push(m);
      }
    }
    rows.forEach((list, i) => { if (list.length) h.each(shingle, P.slate, SLATE[i], list, { ink: false }); });
    // Ridge caps, bargeboards that cross at the top, and flowers that seeded themselves in the moss.
    const caps = Array.from({ length: 9 }, (_, i) => { const u = (i + 0.5) / 9 * 2 - 1, a = roof(u - 0.1, 0, 1), b = roof(u + 0.1, 0, 1); return place(u * U, (a[1] + b[1]) / 2 - 0.02, 0, 0, 1, 0, Math.atan2(b[1] - a[1], b[0] - a[0])); });
    h.each(bare(new THREE.CylinderGeometry(0.115, 0.125, 0.37, 7, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2)).translate(0, 0, 0), P.tint, 0x3d5260, caps);
    const barge = []; for (const e of [-1, 1]) for (const s of [1, -1]) { for (let j = 0; j < 5; j++) { const a = roof(e, j / 5, s), b = roof(e, (j + 1) / 5, s); barge.push(beam([a[0] + e * 0.03, a[1] - 0.05, a[2]], [b[0] + e * 0.03, b[1] - 0.05, b[2]], 0.055, 0.16)); } const a = roof(e, 0, s), b = roof(e, 0.12, s), d = [a[2] - b[2], a[1] - b[1]], l = Math.hypot(...d); barge.push(beam([a[0] + e * 0.035, a[1] - 0.03, a[2]], [a[0] + e * 0.05, a[1] + d[1] / l * 0.3, a[2] + d[0] / l * 0.3], 0.05, 0.1)); }
    h.wood(merge(barge), TRIM[2]);
    [[-0.5, 0.86, -1], [-0.42, 0.8, -1], [-0.56, 0.78, -1], [0.62, 0.9, 1], [0.55, 0.84, 1], [0.7, 0.5, -1]].forEach(([u, v, s], i) => { const [a, b, c] = roof(u, v, s); h.tint(merge([bead(0.045, a, b + 0.11, c), twig(0.01, 0.1, a, b + 0.05, c)]), i % 2 ? 0xf6efe2 : 0xf3d36a, { ink: false }); });
    // ---- the chimney: river stones up the west end, leaning a little, with a pot
    const flue = [[], [], []]; let q = 0;
    for (let r = 0; r < 17; r++) {
      const Y = r * 0.215, t = clamp((Y - 0.9) / 0.7, 0, 1), w = 0.92 - 0.42 * t, d = 0.36 - 0.02 * t, lx = -WX - 0.2 - Math.sin(Y * 0.9) * 0.03, m = w > 0.7 ? 3 : 2;
      for (let i = 0; i < m; i++) { q++; flue[q % 3].push(place(lx + (h2(q, 2) - 0.5) * 0.03, Y - 0.04, -0.1 + ((i + 0.5) / m - 0.5) * w + (r % 2 ? 0.03 : -0.03), (h2(q, 4) - 0.5) * 0.2, [d * (0.95 + h2(q, 5) * 0.14), 1, w / m * (0.94 + h2(q, 6) * 0.12)], (h2(q, 7) - 0.5) * 0.08)); }
    }
    const river = bare(block(1, 0.235, 1, 0.075)); [0xa39a88, 0x87817a, 0xb9a98c].forEach((hex, i) => h.each(river, on.stoneMat, hex, flue[i]));
    h.stone(bare(block(0.5, 0.09, 0.66, 0.025)), 0xb5ab95, { at: place(-WX - 0.18, 3.6, -0.1) }); h.tint(turned([[0, 0], [0.11, 0], [0.09, 0.2], [0.115, 0.23], [0.115, 0.27], [0.07, 0.27], [0.06, 0.1], [0, 0.1]], 9), 0xb5683c, { at: place(-WX - 0.18, 3.68, -0.1) });
    // ---- the toll: a board with a coin on it, over the road, and a lantern by the door
    h.wood(merge([beam([-0.02, 1.16, F], [-0.02, 1.2, F + 0.52], 0.06), beam([-0.02, 0.92, F + 0.02], [-0.02, 1.17, F + 0.3], 0.045)]), TRIM[1]); h.tint(merge([0.2, 0.44].map(a => rod(0.008, 0.12, -0.02, 1.12, F + a))), IRON, { ink: false });
    h.wood(box(0.04, 0.27, 0.36, -0.02, 0.8, F + 0.32, 0.008), 0x4f6f64); h.tint(merge([-1, 1].map(s => disc(0.09, 0.012, 12).rotateY(Math.PI / 2).translate(-0.02 + s * 0.026, 0.935, F + 0.32))), GOLD, { ink: false });
    lantern(h, -1.02, 1.2, F + 0.16, 0.8); h.tint(rod(0.012, 0.2, -1.02, 1.21, F + 0.08, Math.PI / 2), IRON, { ink: false });
    // ---- wood stacked under the low eave, and ivy finding its way up the corner
    for (let i = 0; i < 9; i++) h.wood(rod(0.075, 0.42, 0, 0, 0, Math.PI / 2), OAK[i % 3], { at: place(0.55 + (i % 5) * 0.15 + (i > 4 ? 0.075 : 0), 0.06 + (i > 4 ? 0.13 : 0), B - 0.25), ink: i % 2 === 0 });
    const leaves = [[], []]; for (let i = 0; i < 120; i++) { const t = h2(i, 11) ** 0.8, onFront = i % 2, spread = (1 - t * 0.55) * 0.62 * h2(i, 12), s = 0.055 + h2(i, 13) * 0.045, a = h2(i, 14) * 6.28, Y = 0.1 + t * 1.5, c = Math.cos(a) * s, d = Math.sin(a) * s, e = 0.05 + h2(i, 15) * 0.05; const f = onFront ? [[-1, 0], [0, -1], [1, 0], [0, 1]].map(([p, o]) => [WX - spread + p * c - o * d, Math.min(Y, 1.25) + p * d + o * c, F + e + 0.04 + p * 0.02]) : [[-1, 0], [0, -1], [1, 0], [0, 1]].map(([p, o]) => [WX + e + 0.04 + p * 0.02, Y + p * d + o * c, F - spread + p * -c + o * d]); leaves[i % 3 ? 0 : 1].push(f); }
    h.tint(quads(leaves[0]), 0x4f7a3a, { ink: false }); h.tint(quads(leaves[1]), 0x7da045, { ink: false });
  }

  // ---------------------------------------------------------- the smugglers' store
  /** Five squares by four, its doors to the east (+x). Somebody hauled a ship out of the river, turned it over and built walls under it. */
  function store(on, X, Y, Z) {
    const h = hands(on, X, Y, Z, 0, 1), { P } = h, a = -2.5, b = 2.5, D = 2, tip = a - 1.45, tail = b + 0.42, EAVE = 1.82, K = 9, N = 24;
    const TAR = [0x55402f, 0x473526, 0x604a37], COPPER = [0x4d8073, 0x5f9282, 0x427266], PALE = 0xdccba2, LEAF = 0x33606a;
    // ---- the hull: at `x` along her, `k` of the way from rail to keel (0 to 1), on side `s`
    const t = x => clamp((x - tip) / 3.1, 0, 1), W = x => 2.42 * (1 - (1 - t(x)) ** 2.7) * (1 - 0.05 * clamp((x - 0.8) / 2, 0, 1)), H = x => 2.02 * (1 - (1 - t(x)) ** 3.2) - 0.1 * clamp((x - 1) / 2, 0, 1), rail = x => EAVE - 0.3 * (1 - t(x)) ** 2 - 0.05 * Math.sin((x - tip) * 0.55);
    const hull = (x, k, s, out = 0) => { const q = k * Math.PI / 2, c = Math.cos(q) ** 0.82, d = Math.sin(q) ** 0.92; return [x, rail(x) + (H(x) + out) * d, s * (W(x) + out) * c]; };
    const xs = Array.from({ length: N + 1 }, (_, i) => tip + (tail - tip) * i / N), strakes = [TAR[0], TAR[1], TAR[2], PALE, COPPER[0], COPPER[1], COPPER[2], COPPER[0], COPPER[1]];
    const smoothly = (list, tone) => { const g = quads(list.map(q => q[0])), n = g.attributes.normal; list.forEach(([, a_, b_], i) => [a_, b_, b_, a_, b_, a_].forEach((v, k) => n.setXYZ(i * 6 + k, ...v))); h.wood(g, tone); };
    /** Which way her side faces at `x`, half way up a strake. */
    const facing = (x, k, s) => { const u = V(...hull(Math.min(tail, x + 0.06), k, s)).sub(V(...hull(Math.max(tip + 0.02, x - 0.06), k, s))), d = V(...hull(Math.max(x, tip + 0.05), k + 0.05, s)).sub(V(...hull(Math.max(x, tip + 0.05), k - 0.05, s))); return u.cross(d).multiplyScalar(s).normalize().toArray(); };
    for (const s of [1, -1]) for (let r = 0; r < K; r++) {
      const f = [], under = [], lo = r / K, hi = (r + 1.12) / K;
      for (let i = 0; i < N; i++) {
        const [p, q] = [xs[i], xs[i + 1]], A = hull(p, lo, s, 0.055), B_ = hull(q, lo, s, 0.055), C = hull(q, Math.min(1, hi), s), E = hull(p, Math.min(1, hi), s), a0 = hull(p, lo, s, -0.02), b0 = hull(q, lo, s, -0.02);
        const m = Math.min(0.95, (r + 0.5) / K), na = facing(p, m, s), nb = facing(q, m, s); f.push(s > 0 ? [[A, B_, C, E], na, nb] : [[B_, A, E, C], nb, na]); under.push(s > 0 ? [a0, b0, B_, A] : [b0, a0, A, B_]);
      }
      smoothly(f, strakes[r]); h.wood(quads(under), TAR[1], { ink: false });
    }
    // Her keel along the ridge with the stem running down the bow, and the rudder nobody took off.
    const keel = []; for (let i = 0; i < N; i++) { const p = hull(xs[i], 1, 1), q = hull(xs[i + 1], 1, 1); keel.push(beam([p[0], p[1] - 0.05, 0], [q[0] + 0.02, q[1] - 0.05, 0], 0.15, 0.14)); }
    h.wood(merge(keel), TAR[0]); const top = hull(tail, 1, 1)[1];
    h.wood(board([[0, 0], [0.1, 0], [0.42, 0.18], [0.46, 0.62], [0.3, 0.74], [0, 0.7]], 0.09).translate(tail - 0.42, top - 0.02, -0.045), COPPER[2]); h.tint(merge([0.18, 0.5].map(d => box(0.5, 0.05, 0.12, tail - 0.2, top + d, 0, 0.01))), IRON, { ink: false });
    // Two mends in fresh wood, barnacles above the old waterline, and weed gone dry.
    const lay = (x, k, s, up = 0.03) => { const o = V(...hull(x, k, s, up)), u = V(...hull(x + 0.05, k, s)).sub(V(...hull(x - 0.05, k, s))).multiplyScalar(s).normalize(), d = V(...hull(x, k - 0.02, s)).sub(V(...hull(x, k + 0.02, s))).normalize(), m = new THREE.Matrix4().makeBasis(u, d.clone().cross(u).normalize(), d); return m.setPosition(o); };
    for (const [x, k, s, w] of [[0.7, 0.62, 1, 1.1], [0.62, 0.52, 1, 0.9], [-0.9, 0.55, -1, 1.2], [1.6, 0.7, -1, 0.8]]) { h.wood(box(w, 0.05, 0.27, 0, 0, 0, 0.012), 0xb58a56, { at: lay(x, k, s, 0.06) }); h.tint(merge([-1, 1].flatMap(e => [-0.07, 0.07].map(d => bead(0.018, e * (w / 2 - 0.07), 0.055, d, 5, 3)))), IRON, { at: lay(x, k, s, 0.06), ink: false }); }
    const shell = turned([[0.045, 0], [0.024, 0.045], [0.012, 0.03], [0, 0.03]], 6), shells = []; for (let i = 0; i < 60; i++) { const c = Math.floor(h2(i, 21) * 7); shells.push(lay(-2.4 + c * 0.78 + (h2(i, 22) - 0.5) * 0.45, 0.47 + (h2(c, 25) - 0.3) * 0.2 + (h2(i, 23) - 0.5) * 0.1, c % 2 ? 1 : -1, 0.05).multiply(place(0, 0, 0, 0, 0.45 + h2(i, 24) * 0.55))); } h.each(shell, P.tint, 0xcfc6ae, shells, { ink: false });
    // Brass ports along the tarred strakes, lit from inside.
    for (const s of [1, -1]) for (const x of [-1.5, 0, 1.5]) { const at = lay(x, 0.17, s, 0.03); h.tint(ring(0.15, 0.035, 14).rotateX(Math.PI / 2).translate(0, 0.02, 0), 0xc99a45, { at }); h.glow(disc(0.14, 0.03, 12).rotateX(Math.PI / 2).translate(0, 0.01, 0), { at }); }
    // ---- walls: a stone footing, tarred boards of all widths, and darkness behind them
    h.tint(box(4.8, 1.86, 3.8, 0, 0, 0, 0.01), 0x1f1713, { ink: false });
    const cob = bare(block(1, 0.27, 0.24, 0.045)), foot = [[], [], []], planks = [[], [], [], []]; let n = 0;
    const run = (ax, az, bx, bz, skip) => {
      const l = Math.hypot(bx - ax, bz - az), turn = Math.atan2(-(bz - az), bx - ax); let d = 0;
      while (d < l - 0.05) { const w = Math.min(0.42 + h2(n, 31) * 0.3, l - d), m = (d + w / 2) / l; if (!skip || !skip(d + w / 2, 0.25)) foot[n % 3].push(place(ax + (bx - ax) * m, -0.03, az + (bz - az) * m, turn, [w * 0.98, 1, 1])); d += w; n++; }
      d = 0; while (d < l - 0.03) { const w = Math.min(0.2 + h2(n, 32) * 0.13, l - d), m = (d + w / 2) / l; if (!skip || !skip(d + w / 2, 0.06)) planks[n % 4].push(place(ax + (bx - ax) * m, 0.2, az + (bz - az) * m, turn, [w - 0.012, 1.62 + h2(n, 33) * 0.05, 1], 0, (h2(n, 34) - 0.5) * 0.012)); d += w; n++; }
    };
    run(a, D, b, D); run(b, -D, a, -D); run(a, -D, a, D); run(b, D, b, -D, (d, e) => d > 0.24 - e && d < 1.86 + e);   // the doors, in the south half of the east end
    const plank = cut(bare(block(1, 1, 0.075, 0.012))); [0x8a6a4c, 0x7a5c42, 0x96765a, 0x6c523c].forEach((hex, i) => h.each(plank, on.timber, hex, planks[i])); [0xa39a88, 0x87817a, 0xb9a98c].forEach((hex, i) => h.each(cob, on.stoneMat, hex, foot[i]));
    h.wood(merge([[a, -D], [a, D], [b, -D], [b, D]].map(([p, q]) => beam([p, 0, q], [p, 1.84, q], 0.2)).concat([beam([a, 1.78, D], [b, 1.78, D], 0.14), beam([a, 1.78, -D], [b, 1.78, -D], 0.14), beam([a, 1.78, -D], [a, 1.78, D], 0.14)])), TAR[1]);
    // Windows: small, barred, and somebody is up late.
    const small = at => { h.glow(box(0.5, 0.4, 0.03, 0, 0, 0.04, 0.004), { at }); h.wood(merge([beam([-0.29, -0.05, 0.05], [-0.29, 0.45, 0.05], 0.07), beam([0.29, -0.05, 0.05], [0.29, 0.45, 0.05], 0.07), beam([-0.34, -0.03, 0.05], [0.34, -0.03, 0.05], 0.07, 0.1), beam([-0.34, 0.43, 0.05], [0.34, 0.43, 0.05], 0.07, 0.1)]), OAK[2], { at }); h.tint(merge([-0.12, 0, 0.12].map(d => twig(0.016, 0.42, d, 0.2, 0.075))), IRON, { at, ink: false }); };
    small(place(-1.45, 0.95, D + 0.02)); small(place(1.35, 0.95, D + 0.02)); small(place(-1.2, 0.95, -D - 0.02, Math.PI)); small(place(1.2, 0.95, -D - 0.02, Math.PI)); small(place(a - 0.02, 0.95, 0.4, -Math.PI / 2)); small(place(b + 0.02, 0.95, -1.0, Math.PI / 2));
    // ---- the stern over the doors: planked, edged in gold, with the great cabin's window upside down
    const shape = (k, m) => { const pts = []; for (let i = 0; i <= m; i++) { const [, y, z] = hull(tail - 0.12, i / m, 1); pts.push([z * k, rail(tail) + (y - rail(tail)) * k]); } for (let i = m - 1; i >= 0; i--) { const [, y, z] = hull(tail - 0.12, i / m, -1); pts.push([z * k, rail(tail) + (y - rail(tail)) * k]); } return pts; };
    h.wood(gable(shape(0.99, 8), 0.08, tail - 0.1), 0x7d3a2c); h.wood(merge([0.34, 0.74, 1.14].map(d => { const w = W(tail) * Math.sqrt(Math.max(0, 1 - (d / H(tail)) ** 2)) * 0.97; return box(0.03, 0.03, 2 * w, tail - 0.1, rail(tail) + d, 0, 0.006); })), 0x5c281f, { ink: false });
    h.tint(bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(shape(0.955, 9).map(([z, y]) => V(tail - 0.08, y, z))), 40, 0.045, 5)), GOLD);
    h.wood(beam([tail - 0.1, rail(tail) - 0.02, -W(tail)], [tail - 0.1, rail(tail) - 0.02, W(tail)], 0.15, 0.17), PALE);
    for (const [z, y, w, t2] of [[-0.72, 0.42, 0.42, 0.44], [0, 0.42, 0.52, 0.52], [0.72, 0.42, 0.42, 0.44]]) { const at = place(tail - 0.09, rail(tail) + y + t2, z, Math.PI / 2, 1, Math.PI); h.glow(board(arch(w, t2, 6), 0.025), { at: place(tail - 0.09, rail(tail) + y, z, Math.PI / 2) }); const e = arch(w, t2, 6).map(([p, q]) => V(p, q, 0.03)); e.push(e[0].clone()); h.tint(merge([...e.slice(1).map((q, i) => beam(e[i].toArray(), q.toArray(), 0.05, 0.05)), beam([0, 0, 0.03], [0, t2, 0.03], 0.03), beam([-w / 2, t2 * 0.42, 0.03], [w / 2, t2 * 0.42, 0.03], 0.03)]), 0xc99a45, { at: place(tail - 0.085, rail(tail) + y, z, Math.PI / 2), ink: false }); void at; }
    h.tint(merge([ring(0.16, 0.035, 12), ...Array.from({ length: 4 }, (_, i) => rod(0.02, 0.5, 0, 0, 0, 0, i * Math.PI / 4))]).rotateY(Math.PI / 2).translate(tail - 0.07, rail(tail) + 1.32, 0), GOLD);
    // ---- the doors, one a hand's breadth open with light in the gap
    const leaf = merge([-0.29, -0.097, 0.097, 0.29].map(d => box(0.187, 1.5, 0.06, d, 0, 0, 0.012))), straps = merge([0.24, 1.14].flatMap(d => [box(0.7, 0.07, 0.02, 0, d, 0.035, 0.006), ball(0.03, 0.33, d + 0.035, 0.045)]).concat([ring(0.06, 0.016, 9).translate(-0.27, 0.74, 0.06)])), hz = 0.95;
    h.glow(box(0.04, 1.5, 1.5, b - 0.04, 0.05, hz, 0.004)); for (const [z, turn] of [[hz - 0.395, Math.PI / 2], [hz + 0.415, Math.PI / 2 - 0.3]]) { const flip = z > hz ? 1 : -1, at = place(b + 0.05 + (flip > 0 ? 0.11 : 0), 0.05, z, turn); h.wood(leaf.clone(), LEAF, { at }); h.tint(straps, IRON, { at, ink: false }); }
    h.wood(merge([beam([b + 0.03, 0, hz - 0.84], [b + 0.03, 1.7, hz - 0.84], 0.13), beam([b + 0.03, 0, hz + 0.84], [b + 0.03, 1.7, hz + 0.84], 0.13), beam([b + 0.03, 1.64, hz - 0.95], [b + 0.03, 1.66, hz + 0.95], 0.17, 0.15)]), OAK[1]);
    // A hoist out over the yard with something still on the hook.
    h.wood(merge([beam([b - 0.1, 2.9, hz], [b + 1.25, 2.96, hz], 0.13), beam([b + 0.35, 2.4, hz], [b + 0.95, 2.92, hz], 0.09)]), OAK[1]); h.tint(merge([disc(0.09, 0.07, 10).translate(b + 1.12, 2.8, hz)]), IRON);
    h.tint(merge([cord([[b + 1.12, 2.78, hz], [b + 1.13, 2.4, hz]], 0.018, 1), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => cord([[b + 1.13, 2.42, hz], [b + 1.13 + p * 0.19, 2.2, hz + q * 0.19]], 0.013, 1)), cord([[b + 1.12, 2.86, hz], [b + 0.4, 2.2, hz + 0.05], [b + 0.12, 1.2, hz + 0.98]], 0.015, 8)]), ROPE, { ink: false }); crate(on, X + b + 1.13, Y + 1.8, Z + hz, 0.25, 0.5, 2, 0, true);
    lantern(h, b + 0.24, 1.62, hz - 1.06, 1.15); h.tint(rod(0.014, 0.24, b + 0.13, 1.63, hz - 1.06, 0, Math.PI / 2), IRON, { ink: false });
    // Nets drying along the south side, their floats, and a pair of oars.
    const net = [], M = 7, sagY = (u, v) => 1.62 - v * 0.85 - 0.22 * Math.sin(u * Math.PI) * (0.4 + v * 0.6), at_ = (u, v) => [-0.72 + u * 1.45, sagY(u, v), D + 0.13 + 0.05 * Math.sin(u * 9 + v * 4)];
    for (let i = 0; i <= M; i++) { net.push(cord([0, 0.33, 0.66, 1].map(v => at_(clamp(i / M + (v - 0.5) * 0.22, 0, 1), v)), 0.011, 4), cord([0, 0.33, 0.66, 1].map(v => at_(clamp(i / M - (v - 0.5) * 0.22, 0, 1), v)), 0.011, 4)); }
    h.tint(merge(net), 0xa08a5c, { ink: false }); h.tint(cord(Array.from({ length: 7 }, (_, i) => at_(i / 6, 0)), 0.022, 10), ROPE, { ink: false }); [0xd8653f, 0xe9d9b6, 0x3f7682].forEach((hex, c) => h.tint(merge([c, c + 3].map(i => { const [p, q, r] = at_(i / 5, 0.02); return ball(0.065, p, q, r + 0.05); })), hex));
    for (const [p, l] of [[2.05, 0.1], [2.2, 0.16]]) h.wood(merge([rod(0.026, 1.5, 0, 0.8, 0), box(0.13, 0.42, 0.03, 0, 1.36, 0, 0.01)]), OAK[2], { at: place(p, 0, D + 0.3, 0.1, 1, -l * 0.9, l * 0.4) });
  }

  NS.wildsWares = { barrel, crate, cart, lamp, cottage, store, cargo };
})();

;
// --- board3d/vault.js
/**
 * buildVault(map, options) -> an underground board in the painted look
 * (docs/MAP-ART-PLAN.md), offering what `buildMap3D` offers.
 *
 * A map asks for it with `theme3d.look: "vault"`. It is built like a doll's
 * house: every wall stands chest-high to the camera, and the tall walls behind
 * rise only on the sides facing it. cells.js decides what each square is, as
 * for every board; wilds-kit.js has the paint, the ink and the simple shapes.
 *
 *   "theme3d": {
 *     "look": "vault", "theme": "dungeon",
 *     "things":  [{ "piece": "tomb", "at": [9, 3.5], "turn": 90 }],   furniture on `c`, `O` and `#` squares
 *     "torches": [{ "x": 10, "y": 0 }], "banners": [{ "x": 7, "y": 0 }],   wall squares, hung on the open side
 *     "lights":  [{ "at": [13, 4], "of": "brazier-1" }],              real lights, best first; `of` an object goes out with it
 *     "blocks":  "ore",                                              the plain blocks are crates of ore and uncut rock
 *     "pieces":  { "keg-north": "keg" },                             what an object looks like, by its id: keg, rope; else a brazier
 *     "door":    [0, 9],                                             the wall square daylight comes in by
 *     "moon":    [19.5, 8.5, 2.1]                                    a shaft of moonlight: x, y, radius
 *   }
 *
 * A `c` or `O` without a thing is a broken rail beside a drop, else a block.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const C = NS.cells;
  const W3 = NS.wildsKit;
  const { V, h2, lin, rgb, place, block, chunk, merge, bare, turned, ball, box, rod } = W3;

  const STONE = [0x8c8794, 0x7b7886, 0x9c949a, 0x6d6b7b], PALE = 0xb3a99f, DARK = 0x4b4858, COPE = 0x312e3b, IRON = 0x34313a, BRONZE = 0x8a6a3a, BONE = 0xcfc3a4, WAX = 0xe6d8b4, SILVER = 0xb9c2cf;
  const MOOD = {
    haze: 0x0b0d15, ink: 0x15121c, warm: [1.62, 1.02, 0.56],
    light: { day: [[0.47, 0.54, 0.76], [0.16, 0.17, 0.28]], dusk: [[0.36, 0.42, 0.66], [0.12, 0.12, 0.22]] },
  };
  const LOW = 0.92, CEILING = 5.0;
  const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]];

  /** Only what the paint reads. */
  /** Flat four-sided faces [a, b, c, d], anticlockwise from outside. */
  function sheet(quads) {
    const p = [], n = [];
    for (const q of quads) {
      const [a, b, c, d] = q.map(v => V(...v)), m = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
      for (const v of [a, b, c, a, c, d]) { p.push(v.x, v.y, v.z); n.push(m.x, m.y, m.z); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    return g;
  }

  // ------------------------------------------------------------ furniture
  // Each shape is [geometry, colour], standing on y = 0 and facing south (+z).
  const once = {};
  const shapeOf = (name, make) => once[name] || (once[name] = make());
  const effigy = () => merge([
    ball(0.13, 0, 0.09, -0.66, 0.9, 0.8, 1.05), ball(0.25, 0, 0.05, -0.32, 1, 0.55, 0.95), ball(0.2, 0, 0.05, 0.12, 0.95, 0.55, 1.9), ball(0.13, 0, 0.09, 0.6, 1.2, 0.9, 0.7),
    box(0.4, 0.07, 0.24, 0, 0, -0.72), box(0.05, 0.045, 0.86, 0, 0.16, 0.0, 0.012), box(0.24, 0.045, 0.05, 0, 0.16, -0.24, 0.012),
  ]);
  const PIECES = {
    /** A chest tomb two squares long, its owner lying on the lid. `lid`: "slid" half off. */
    tomb: t => shapeOf(`tomb ${t.lid || ''}`, () => {
      const lid = [[box(0.86, 0.13, 1.82, 0, 0, 0, 0.035), PALE], [effigy(), STONE[2]]];
      const at = t.lid === 'slid' ? place(0.26, 0.5, 0.05, 0.16, 1, 0, -0.2) : place(0, 0.57, 0);
      lid.forEach(([g]) => { if (g.attributes.position.count) g.applyMatrix4(at); });
      const posts = []; for (const x of [-0.36, 0.36]) for (const z of [-0.84, -0.28, 0.28, 0.84]) posts.push(box(0.1, 0.42, 0.1, x, 0.14, z, 0.015));
      const out = [[box(0.94, 0.14, 1.92, 0, 0, 0, 0.03), DARK], [box(0.7, 0.43, 1.7, 0, 0.14, 0, 0.02), STONE[1]], [merge(posts), STONE[2]], ...lid];
      if (t.lid === 'slid') out.push([box(0.56, 0.02, 1.5, -0.06, 0.565, 0, 0.004), 0x09080d]);
      return out;
    }),
    /** The Reeve's own tomb, two squares by two: open, and the lid in two on the floor beside it. */
    'great-tomb': () => shapeOf('great', () => {
      const wall = []; for (const [w, d, x, z] of [[1.5, 0.2, 0, -0.76], [1.5, 0.2, 0, 0.76], [0.2, 1.72, -0.72, 0], [0.2, 1.72, 0.72, 0]]) wall.push(box(w, 0.52, d, x, 0.24, z, 0.025));
      const lip = []; for (const [w, d, x, z] of [[1.72, 0.26, 0, -0.78], [1.72, 0.26, 0, 0.78], [0.26, 1.5, -0.74, 0], [0.26, 1.5, 0.74, 0]]) lip.push(box(w, 0.1, d, x, 0.76, z, 0.03));
      const seals = []; for (const x of [-0.45, 0, 0.45]) for (const z of [-0.87, 0.87]) { const g = new THREE.CylinderGeometry(0.14, 0.14, 0.05, 12); g.rotateX(Math.PI / 2); g.translate(x, 0.5, z); seals.push(bare(g)); }
      const lid = merge([box(1.5, 0.14, 0.95, 0, 0, 0, 0.04), box(0.3, 0.06, 0.7, 0, 0.13, 0, 0.02)]), broken = box(1.4, 0.14, 0.62, 0, 0, 0, 0.04);
      lid.applyMatrix4(place(-0.05, 0.02, 1.02, 0.12, 0.96, -0.95)); broken.applyMatrix4(place(0.16, 0.7, -0.5, -0.35, 1, 0.16, 0.06));
      return [[box(1.94, 0.12, 1.94, 0, 0, 0, 0.03), DARK], [box(1.78, 0.14, 1.78, 0, 0.12, 0, 0.03), STONE[1]], [merge(wall), STONE[0]], [merge(lip), PALE], [merge(seals), SILVER], [box(1.2, 0.02, 1.32, 0, 0.5, 0, 0.004), 0x050409], [lid, STONE[2]], [broken, STONE[2]]];
    }),
    /** The toll-taker, hooded, one hand out and a coffer under the other. Two squares wide, twice a man's height. */
    reeve: () => shapeOf('reeve', () => {
      const robe = turned([[0, 0], [0.52, 0], [0.5, 0.12], [0.4, 0.5], [0.33, 1.0], [0.37, 1.3], [0.33, 1.5], [0.16, 1.62], [0, 1.64]], 14);
      robe.scale(1, 1, 0.78);
      const folds = []; for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 2.6; folds.push(rod(0.045, 1.05, Math.sin(a) * 0.4, 0.5, Math.cos(a) * 0.31, -0.08 * Math.cos(a), 0.09 * Math.sin(a))); }
      const hood = merge([ball(0.21, 0, 1.76, -0.02, 1, 1.15, 1.05), ball(0.16, 0, 1.93, -0.1, 0.8, 0.9, 1)]);
      const arms = merge([rod(0.105, 0.62, 0.36, 1.2, 0.24, 1.15, 0.12), rod(0.11, 0.6, -0.36, 1.14, 0.16, 0.7, -0.15), box(0.17, 0.05, 0.22, 0.4, 1.06, 0.55, 0.02)]);
      return [[box(1.8, 0.2, 0.96, 0, 0, 0, 0.04), DARK], [box(1.4, 0.34, 0.84, 0, 0.2, 0, 0.04), STONE[1]], ...[[robe, STONE[0]], [merge(folds), STONE[2]], [hood, STONE[2]], [arms, STONE[0]], [ball(0.13, 0, 1.75, 0.11, 0.9, 1.1, 0.8), 0x0b0a10],
        [merge([box(0.36, 0.24, 0.26, -0.32, 0.86, 0.3, 0.03), box(0.4, 0.07, 0.3, -0.32, 1.1, 0.3, 0.02)]), BRONZE]].map(([g, c]) => { g.translate(0, 0.54, 0); return [g, c]; })];
    }),
    /** A weeping figure with her face in her hands. */
    mourner: () => shapeOf('mourner', () => {
      const robe = turned([[0, 0], [0.34, 0], [0.31, 0.1], [0.22, 0.55], [0.2, 0.86], [0.22, 1.02], [0.1, 1.14], [0, 1.15]], 12);
      return [[box(0.86, 0.36, 0.86, 0, 0, 0, 0.04), STONE[1]], ...[[robe, STONE[2]], [ball(0.14, 0, 1.2, 0.06, 1, 1.1, 1.1), STONE[2]], [merge([rod(0.05, 0.42, 0.14, 0.98, 0.17, 0.5, 0.5), rod(0.05, 0.42, -0.14, 0.98, 0.17, 0.5, -0.5), ball(0.08, 0, 1.12, 0.2)]), PALE]].map(([g, c]) => { g.translate(0, 0.36, 0); return [g, c]; })];
    }),
    altar: () => shapeOf('altar', () => [[box(1.84, 0.12, 0.86, 0, 0, 0, 0.03), DARK], [box(1.5, 0.48, 0.56, 0, 0.12, 0, 0.03), STONE[1]], [box(1.8, 0.13, 0.78, 0, 0.6, 0, 0.035), PALE],
      [merge([-0.68, -0.5, -0.56, 0.6, 0.74].map((x, i) => rod(0.035, 0.12 + i % 3 * 0.05, x, 0.79 + i % 3 * 0.025, (i % 2 - 0.5) * 0.24))), WAX], [box(0.5, 0.05, 0.36, 0, 0.73, 0.02, 0.012), 0x6b2430]]),
    urns: () => shapeOf('urns', () => {
      const urn = (s, x, z) => { const g = turned([[0, 0], [0.13, 0], [0.12, 0.05], [0.24, 0.3], [0.22, 0.44], [0.1, 0.54], [0.15, 0.6], [0.1, 0.6], [0, 0.56]], 11); g.scale(s, s, s); g.translate(x, 0, z); return g; };
      const down = urn(0.9, 0, 0); down.applyMatrix4(place(0.1, 0.2, 0.26, 0.6, 1, 1.5));
      return [[urn(1.15, -0.2, -0.16), 0x8a5a44], [urn(0.95, 0.24, -0.2), 0x6f6a78], [down, 0x9a6b4c]];
    }),
    /** A strongbox with its lid thrown back, and the old silver in it. */
    chest: () => shapeOf('chest', () => {
      const lid = box(0.8, 0.12, 0.5, 0, 0, 0, 0.04); lid.applyMatrix4(place(0, 0.5, -0.32, 0, 1, -1.15));
      const coins = []; for (let i = 0; i < 16; i++) { const g = new THREE.CylinderGeometry(0.05, 0.05, 0.016, 7), a = i * 2.4, r = 0.055 * Math.sqrt(i); g.rotateX((h2(i, 3) - 0.5) * 0.8); g.translate(Math.cos(a) * r * 1.5, 0.41 + (i < 6 ? 0.03 : 0), Math.sin(a) * r * 0.8); coins.push(bare(g)); }
      return [[box(0.8, 0.4, 0.5, 0, 0, 0, 0.03), 0x5e4029], [lid, 0x6c4a30], [merge([-0.28, 0.28].map(x => box(0.07, 0.42, 0.53, x, 0, 0, 0.01))), IRON], [merge(coins), SILVER]];
    }),
    /** What is left of a column, and the drums that came off it. */
    stump: () => shapeOf('stump', () => {
      const drum = (h, x, y, z) => { const g = new THREE.CylinderGeometry(0.31, 0.32, h, 12); g.translate(x, y + h / 2, z); return bare(g); }, lying = drum(0.52, 0, 0, 0);
      lying.applyMatrix4(place(0.72, 0.3, 0.42, 0.5, 1, 0, -1.55));
      return [[box(0.92, 0.2, 0.92, 0, 0, 0, 0.05), DARK], [drum(0.36, 0, 0.2, 0), STONE[2]], [lying, STONE[0]]];
    }),
  };
  /** Where a piece's candles burn, over its own middle. */
  const WICKS = { altar: [[-0.68, 0.86, -0.12], [-0.5, 0.93, 0.12], [-0.56, 0.98, -0.12], [0.6, 0.86, 0.12], [0.74, 0.93, -0.12]] };

  function buildVault(map, options) {
    const opts = options || {}, field = map.theme3d || {};
    const model = C.classify(map, { theme: opts.theme });
    const { width: W, height: H } = model, ox = (W - 1) / 2, oz = (H - 1) / 2, wx = x => x - ox, wz = y => y - oz;
    const group = new THREE.Group();
    group.name = `board3d:${map.key || 'map'}`;
    const rnd = W3.seeded(11 + W * 31 + H), at = model.at, solid = (x, y) => { const c = at(x, y); return !c || c.kind === 'wall'; };
    const list = v => (Array.isArray(v) ? v : []);

    // Soot where fire has been: a small picture of the board the floor reads.
    const FINE = 6, PW = W * FINE, PH = H * FINE, soot = new Uint8Array(PW * PH * 4), sootMap = new THREE.DataTexture(soot, PW, PH, THREE.RGBAFormat);
    sootMap.minFilter = sootMap.magFilter = THREE.LinearFilter; sootMap.needsUpdate = true;
    const see = NS.seeThrough.create();
    const kit = W3.create({ see, group, rim: Math.hypot(W, H) / 2 + 1, press: { texture: sootMap, box: new THREE.Vector2(W, H) }, mood: MOOD });
    const { U, paint, many } = kit;
    const moon = list(field.moon), moonAt = moon.length ? `vec3(${wx(moon[0]).toFixed(2)}, ${wz(moon[1]).toFixed(2)}, ${(moon[2] || 2).toFixed(2)})` : null;
    const MOONLIT = moonAt ? `{ vec3 m = ${moonAt}; float d = length(vAt.xz - m.xy) / m.z + (nse(vAt.xz * 2.2) - .5) * .22; float on = smoothstep(1.05, .8, d) * .55 + smoothstep(.75, .5, d) * .45; outgoingLight += diffuseColor.rgb * vec3(.40, .54, .74) * on * (.25 + .75 * clamp(vUp.y, 0., 1.)); }` : '';

    // -------------------------------------------------------------- paints
    const stoneMat = paint(`
        float n = dabs(vAt.xz * 1.7 + vAt.y * 1.3), wob = nse(vAt.xz * 9. + vAt.y * 7.); vec3 c = vDye * mix(.80, 1.12, n);
        c = mix(c, c * vec3(.74, .70, .80), smoothstep(.55, .75, nse(vec2(vAt.x + vAt.z, vAt.y * 2.4) * 1.9)) * .6);
        float edge = 1. - smoothstep(.70, .98, max(abs(vUp.x), max(abs(vUp.y), abs(vUp.z)))); c = mix(c, c * 1.35 + .02, edge * smoothstep(-.2, .4, vUp.y));
        float deep = smoothstep(.85, .1, vAt.y + (wob - .5) * .3); c = mix(c, c * vec3(.50, .60, .66), deep); c = mix(c, ${rgb(0x4f6a58)}, smoothstep(.60, .78, nse(vAt.xz * 1.3 + vAt.y * 1.1 + 3.)) * .42 * smoothstep(1.6, .4, vAt.y));
        c *= mix(.70, 1., smoothstep(0., .22, vAt.y - vFoot)); diffuseColor.rgb = c;`,
      { vert: 'varying float vFoot;', vertBody: 'vFoot = base;', frag: 'varying float vFoot;', soft: 0.12, open: 'solid', after: MOONLIT });
    const floorMat = paint(`
        float n = dabs(vAt.xz * 1.4), f = nse(vAt.xz * 8.); vec3 c = vDye * mix(.78, 1.10, n); vec2 in_ = abs(fract(vLoc.xz * 1.) - .5);
        float edge = 1. - smoothstep(.86, .99, vUp.y); c = mix(c, c * 1.25, edge);
        float crack = cells(vAt.xz * 1.1 + 3.).y; c = mix(c, c * .48, (1. - smoothstep(.008, .03, crack)) * smoothstep(.52, .62, nse(vAt.xz * .6 + 9.)));
        c = mix(c, ${rgb(0x8d8272)}, smoothstep(.56, .78, nse(vAt.xz * .9 + 20.) + (f - .5) * .25) * .30); float low = smoothstep(.5, .1, vAt.y); c = mix(c, c * vec3(.56, .64, .70), low);
        float ash = texture2D(press, vAt.xz / pressBox + .5).g; c = mix(c, ${rgb(0x14100f)}, smoothstep(.25, .6, ash + (f - .5) * .4) * .85); diffuseColor.rgb = c;`,
      { soft: 0.16, after: MOONLIT });
    // The tall walls: courses of block, drawn, not built.
    const wallMat = paint(`
        float u = abs(vUp.x) > .5 ? vAt.z : vAt.x, row = floor(vAt.y / .36), a = u / .84 + mod(row, 2.) * .5 + hsh(vec2(row, 3.)) * .2; vec2 id = vec2(floor(a), row), q = vec2(fract(a) * .84, fract(vAt.y / .36) * .36);
        float gap = min(min(q.x, .84 - q.x), min(q.y, .36 - q.y)) + (nse(vec2(u, vAt.y) * 7.) - .5) * .02; float n = dabs(vec2(u, vAt.y) * 1.6), t = hsh(id);
        vec3 c = mix(${rgb(0x565265)}, ${rgb(0x736e80)}, t * .7 + n * .4); c = mix(c, c * 1.22, smoothstep(.055, .03, gap) * step(.18, q.y)); c = mix(c, ${rgb(0x1b1824)}, smoothstep(.024, .012, gap));
        c = mix(c, ${rgb(0x3d5248)}, smoothstep(.62, .80, nse(vec2(u * .8, vAt.y * .5) + 7.)) * .45); diffuseColor.rgb = c * mix(.16, 1., smoothstep(${CEILING.toFixed(1)}, ${(CEILING - 2.4).toFixed(1)}, vAt.y + (n - .5) * .7));`, { soft: 0.14 });
    const packed = paint(`float n = dabs(vAt.xz * 1.2); diffuseColor.rgb = mix(${rgb(0x15131c)}, ${rgb(0x24212d)}, n);`);
    const plain = paint('diffuseColor.rgb = vDye * mix(.86, 1.08, nse(vAt.xz * 6. + vAt.y * 5.));', { side: THREE.DoubleSide, after: MOONLIT });
    const dyed = hex => ({ mat: stoneMat, dye: lin(hex) });
    const flames = [], pools = [];

    // --------------------------------------------------------------- floors
    const slab = [block(0.975, 0.16, 0.975, 0.022), block(0.975, 0.16, 0.475, 0.02), block(0.475, 0.16, 0.475, 0.02)].map(bare);
    const step = bare(block(0.27, 0.5, 1, 0.025)), lump = Array.from({ length: 5 }, () => bare(chunk(rnd, 1, 0.9, 0.85, 3)));
    const rubble = (x, y, z, n, spread, size) => { for (let i = 0; i < n; i++) many(lump[Math.floor(rnd() * 5)], dyed(STONE[Math.floor(rnd() * 4)]), [place(x + (rnd() - 0.5) * spread, y - 0.03, z + (rnd() - 0.5) * spread, rnd() * 6, size * (0.55 + rnd() * 0.9))]); };
    for (const c of model.cells) {
      if (c.kind === 'wall') continue;
      const X = wx(c.x), Z = wz(c.y), r = h2(c.x * 1.7 + 3, c.y * 2.3), tone = () => ({ mat: floorMat, dye: lin(STONE[Math.floor(rnd() * 4)]) }), y = c.base - 0.157, tip = () => (rnd() - 0.5) * 0.018;
      if (c.stairs) {
        const { dir, low, high } = c.stairs, n = 4, [dx, dz] = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[dir];
        for (let i = 0; i < n; i++) { const t = (i + 0.5) / n - 0.5; many(step, dyed(STONE[(i + c.y) % 3]), [place(X + dx * t, low + (high - low) * (i + 1) / n - 0.5, Z + dz * t, dx ? 0 : Math.PI / 2)], { base: low }); }
        continue;
      }
      if (c.kind === 'rubble') {
        many(slab[1], tone(), [place(X, y - 0.05, Z, r * 3, 0.95, tip() * 6, tip() * 6)], { ink: false, cast: false });
        rubble(X, c.base, Z, 9, 0.9, 0.17);
        continue;
      }
      if (r < 0.62) many(slab[0], tone(), [place(X, y + tip(), Z, 0, 1, tip(), tip())], { ink: false, cast: false });
      else if (r < 0.86) for (const s of [-0.25, 0.25]) many(slab[1], tone(), [r < 0.74 ? place(X, y + tip(), Z + s) : place(X + s, y + tip(), Z, Math.PI / 2)], { ink: false, cast: false });
      else for (const a of [-0.25, 0.25]) for (const b of [-0.25, 0.25]) many(slab[2], tone(), [place(X + a, y + tip(), Z + b)], { ink: false, cast: false });
    }
    { // Beneath the slabs, so that no gap shows the void.
      const under = [];
      for (const c of model.cells) if (c.kind !== 'wall') { const X = wx(c.x), Z = wz(c.y), y = (c.stairs ? c.stairs.low : c.base) - 0.08; under.push([[X - 0.5, y, Z + 0.5], [X + 0.5, y, Z + 0.5], [X + 0.5, y, Z - 0.5], [X - 0.5, y, Z - 0.5]]); }
      many(sheet(under), packed, [place(0, 0, 0)], { ink: false, cast: false });
    }

    // ------------------------------------------------- built walls and drops
    const COURSE = 0.3, bricks = [0.62, 0.46, 0.54].map(w => ({ w, g: bare(block(w - 0.016, COURSE - 0.016, 0.3, 0.03)) }));
    /** Courses of block from y0 up to y1 along (ax, az) to (bx, bz), their outside to the right; `open(u, y)` leaves a hole. */
    function courses(ax, az, bx, bz, y0, y1, k0, open) {
      const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len, turn = Math.atan2(-dz, dx), n = Math.max(1, Math.round((y1 - y0) / COURSE)), tall = (y1 - y0) / n;
      for (let k = 0; k < n; k++) {
        let u = (k + k0) % 2 ? -0.24 : 0, i = k + k0;
        while (u < len - 0.06) {
          const s = bricks[i++ % 3], a = Math.max(0, u), b = Math.min(len, u + s.w), mid = (a + b) / 2, y = y0 + k * tall;
          u += s.w;
          if (b - a < 0.08 || (open && open(mid, y + tall / 2))) continue;
          const inset = 0.135 - rnd() * 0.035;
          many(s.g, dyed(STONE[Math.floor(rnd() * 4)]), [place(ax + dx * mid - dz * inset, y, az + dz * mid + dx * inset, turn, [(b - a) / s.w, tall / COURSE, 1])], { base: y0 });
        }
      }
    }
    const topOf = (x, y) => { let t = null; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const n = at(x + i, y + j); if (n && n.kind !== 'wall') t = Math.max(t ?? -9, n.base); } return t; };
    const column = c => c.style === 'pillar', cope = bare(block(1.02, 0.12, 1.02, 0.035)), poche = [];
    /** The sides of a square, each from corner to corner with its outside to the right. */
    const FACES = [[0, -1, [-0.5, -0.5], [0.5, -0.5]], [1, 0, [0.5, -0.5], [0.5, 0.5]], [0, 1, [0.5, 0.5], [-0.5, 0.5]], [-1, 0, [-0.5, 0.5], [-0.5, -0.5]]];
    const niches = [];
    for (const c of model.cells) {
      const X = wx(c.x), Z = wz(c.y);
      if (c.kind === 'wall') {
        if (column(c)) continue;
        const t = topOf(c.x, c.y);
        if (t === null) { let best = 1; for (const [i, j] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) { const s = topOf(c.x + i, c.y + j); if (s !== null) best = s; } poche.push([X, best + LOW, Z]); continue; }
        many(cope, dyed(COPE), [place(X, t + LOW, Z)], { base: t, ink: false });
        for (const [dx, dy, a, b] of FACES) { const n = at(c.x + dx, c.y + dy); if (n && (n.kind !== 'wall' || column(n))) courses(X + a[0], Z + a[1], X + b[0], Z + b[1], (n.stairs ? n.stairs.low : n.base) - 0.02, t + LOW, c.x + c.y); }
        continue;
      }
      const top = c.stairs ? c.stairs.low : c.base;
      for (const [dx, dy, a, b] of FACES) {
        const n = at(c.x + dx, c.y + dy);
        if (!n || (n.kind === 'wall' && !column(n))) continue;
        const to = n.stairs ? n.stairs.low : n.base, drop = top - 0.14 - to;
        if (drop < 0.2) continue;
        // A drop of 10 ft faced with good stone has burial niches in it; the fallen floor's edge is torn.
        const niche = to > 0.4 && drop > 0.7 && (c.x * dy + c.y * dx) % 2 === 0;
        courses(X + a[0], Z + a[1], X + b[0], Z + b[1], to - 0.02, top - 0.14, c.x + c.y, niche && ((u, y) => Math.abs(u - 0.5) < 0.3 && y > to + 0.15 && y < to + 0.68));
        if (niche) niches.push([X + dx * 0.5, to, Z + dy * 0.5, dx, dy]);
        if (to < 0.4 && !c.stairs) { // torn edge: slabs hanging over it, and stones at its foot
          many(slab[2], { mat: floorMat, dye: lin(STONE[Math.floor(rnd() * 4)]) }, [place(X + dx * 0.56 + (rnd() - 0.5) * 0.4 * Math.abs(dy), top - 0.2, Z + dy * 0.56 + (rnd() - 0.5) * 0.4 * Math.abs(dx), rnd() * 0.5, 1, dy * 0.3, -dx * 0.3)]);
          rubble(X + dx * 0.75, to, Z + dy * 0.75, 2, 0.6, 0.15);
        }
      }
    }
    if (poche.length) many(bare(block(1, 0.1, 1, 0.004)), packed, poche.map(([x, y, z]) => place(x, y, z)), { ink: false, cast: false });
    const skull = merge([ball(0.085, 0, 0.1, 0, 1, 0.95, 1.1), box(0.08, 0.05, 0.07, 0, 0, 0.055, 0.01)]), eyes = merge([ball(0.022, -0.033, 0.095, 0.082), ball(0.022, 0.033, 0.095, 0.082)]), longbone = merge([rod(0.018, 0.34, 0, 0.02, 0, 0, Math.PI / 2), ball(0.032, -0.17, 0.02, 0), ball(0.032, 0.17, 0.02, 0)]);
    const bones = (x, y, z, turn, s = 1) => { many(skull, dyed(BONE), [place(x, y, z, turn, s)]); many(eyes, dyed(0x120e10), [place(x, y, z, turn, s)], { ink: false }); };
    niches.forEach(([x, y, z, dx, dy], i) => {
      const turn = Math.atan2(dx, dy);
      many(sheet([[[-0.36, 0.1, 0], [0.36, 0.1, 0], [0.36, 0.74, 0], [-0.36, 0.74, 0]]]), { mat: plain, dye: lin(0x0b0910) }, [place(x - dx * 0.24, y, z - dy * 0.24, turn)], { ink: false, cast: false });
      many(shapeOf('sill', () => box(0.66, 0.07, 0.3, 0, 0.1, 0, 0.015)), dyed(STONE[2]), [place(x - dx * 0.12, y, z - dy * 0.12, turn)]);
      const n = i % 3 + 1; for (let k = 0; k < n; k++) bones(x - dx * 0.12 + dy * (k - (n - 1) / 2) * 0.19, y + 0.17, z - dy * 0.12 + dx * (k - (n - 1) / 2) * 0.19, turn + (rnd() - 0.5) * 0.7, 1);
      if (i % 3 === 0) { many(longbone, dyed(BONE), [place(x - dx * 0.1, y + 0.17, z - dy * 0.1, turn + 0.3)]); }
    });

    // -------------------------------------------------- columns and furniture
    const drums = [0.325, 0.315].map(r => { const g = new THREE.CylinderGeometry(r, r + 0.008, 0.52, 12); g.translate(0, 0.26, 0); return bare(g); });
    const footing = [bare(block(0.96, 0.22, 0.96, 0.05)), bare(block(0.8, 0.14, 0.8, 0.045))], capital = [bare(block(0.78, 0.16, 0.78, 0.05)), bare(block(0.98, 0.18, 0.98, 0.05))];
    for (const c of model.cells) if (c.kind === 'wall' && column(c)) {
      const X = wx(c.x), Z = wz(c.y), y = Math.min(...SIDES.map(([a, b]) => at(c.x + a, c.y + b)).filter(n => n && n.kind !== 'wall').map(n => n.base)), up = c.base, base = { base: y };
      if (up - y > 0.3) for (const [dx, dy, a, b] of FACES) courses(X + a[0] * 0.96, Z + a[1] * 0.96, X + b[0] * 0.96, Z + b[1] * 0.96, y - 0.02, up, c.x, null);
      many(footing[0], dyed(DARK), [place(X, up, Z)], base); many(footing[1], dyed(STONE[2]), [place(X, up + 0.22, Z)], base);
      for (let k = 0; k < 4; k++) many(drums[k % 2], dyed(STONE[(k + c.x) % 3]), [place(X, up + 0.36 + k * 0.52, Z, k * 0.7 + c.x)], base);
      many(capital[0], dyed(STONE[2]), [place(X, up + 2.44, Z)], base); many(capital[1], dyed(PALE), [place(X, up + 2.6, Z)], base);
    }
    const things = list(field.things), span = { tomb: [1, 2], 'great-tomb': [2, 2], reeve: [2, 1], altar: [2, 1] }, taken = new Set();
    for (const t of things) {
      let [w, h] = span[t.piece] || [1, 1];
      if (Math.abs(Math.round((t.turn || 0) / 90)) % 2) [w, h] = [h, w];
      for (let y = Math.round(t.at[1] - (h - 1) / 2); y < t.at[1] + h / 2; y++) for (let x = Math.round(t.at[0] - (w - 1) / 2); x < t.at[0] + w / 2; x++) taken.add(`${x},${y}`);
      const make = PIECES[t.piece], here = at(Math.round(t.at[0]), Math.round(t.at[1]));
      if (!make || !here) { model.warnings.push(`no piece called ${t.piece}`); continue; }
      const X = wx(t.at[0]), Z = wz(t.at[1]), turn = (t.turn || 0) * Math.PI / 180;
      const shapes = make(t), floor = kit.low(shapes.map(([g]) => g));
      for (const [g, hex] of shapes) many(g, dyed(hex), [place(X, here.base, Z, turn)], { base: here.base, floor });
      for (const [x, y, z] of WICKS[t.piece] || []) flames.push([X + x * Math.cos(turn) + z * Math.sin(turn), here.base + y, Z - x * Math.sin(turn) + z * Math.cos(turn), 0.1]);
    }
    const crag = [1, 2].map(n => chunk(() => h2(n++, 7.3), 0.92, 1.5, 0.92)), crate = [box(0.84, 0.5, 0.7, 0, 0, 0, 0.02),
      merge([-0.33, 0.33].flatMap(x => [box(0.1, 0.56, 0.76, x, 0, 0, 0.012)]).concat(box(0.9, 0.08, 0.74, 0, 0.46, 0, 0.012))),
      merge(Array.from({ length: 11 }, (_, i) => { const a = i * 2.4, r = 0.09 * Math.sqrt(i); return ball(0.1 + h2(i, 2) * 0.05, Math.cos(a) * r, 0.55 + h2(i, 5) * 0.06, Math.sin(a) * r * 0.8, 1, 0.8, 1); }))];
    const post = box(0.13, 0.56, 0.13, 0, 0, 0, 0.02), rail = box(1.02, 0.13, 0.26, 0, 0.56, 0, 0.03), foot = box(1.0, 0.08, 0.24, 0, 0, 0, 0.02);
    for (const c of model.cells) if ((c.kind === 'low' || c.kind === 'tall') && !taken.has(`${c.x},${c.y}`)) {
      const X = wx(c.x), Z = wz(c.y), over = SIDES.find(([a, b]) => { const n = at(c.x + a, c.y + b); return n && n.kind !== 'wall' && c.base - n.base > 0.7; });
      if (over && c.kind === 'low') {
        const px = X + over[0] * 0.33, pz = Z + over[1] * 0.33, turn = over[0] ? Math.PI / 2 : 0;
        many(foot, dyed(STONE[1]), [place(px, c.base, pz, turn)], { base: c.base }); many(rail, dyed(PALE), [place(px, c.base, pz, turn)], { base: c.base });
        for (const s of [-0.36, -0.12, 0.12, 0.36]) many(post, dyed(STONE[2]), [place(px + (over[1] ? s : 0), c.base + 0.04, pz + (over[0] ? s : 0))], { base: c.base });
      } else if (field.blocks === 'ore') {
        // A mine: crates of ore, and rock nobody has cut yet.
        const turn = (h2(c.x, c.y) - 0.5) * 0.5, tall = c.kind === 'tall';
        if (tall) { many(crag[(c.x + c.y) % 2], dyed(STONE[3]), [place(X, c.base - 0.05, Z, turn * 6)], { base: c.base }); continue; }
        many(crate[0], dyed(0x6c4a30), [place(X, c.base, Z, turn)], { base: c.base }); many(crate[1], dyed(0x4a3220), [place(X, c.base, Z, turn)], { base: c.base });
        many(crate[2], dyed(SILVER), [place(X, c.base, Z, turn)], { base: c.base });
      } else many(bricks[0].g, dyed(STONE[1]), [place(X, c.base, Z, 0, [1.4, c.kind === 'tall' ? 4.6 : 2.1, 2.7])], { base: c.base });
    }
    // Candles left on tombs and at the feet of columns, bones in the corners, silver by the open tomb.
    const candle = (x, y, z, tall) => { many(shapeOf('candle', () => rod(0.034, 1, 0, 0.5, 0)), dyed(WAX), [place(x, y, z, 0, [1, tall, 1])], { ink: false }); flames.push([x, y + tall + 0.035, z, 0.09]); };
    for (const t of things) if (t.piece === 'tomb' && t.lid !== 'slid') { const c = at(Math.round(t.at[0]), Math.round(t.at[1])), flat = Math.round((t.turn || 0) / 90) % 2; for (const [a, b, h] of [[0.52, 0.86, 0.16], [0.6, 0.72, 0.1], [0.5, 0.66, 0.22]]) candle(wx(t.at[0]) + (flat ? b : a) * 0.94, c.base, wz(t.at[1]) + (flat ? a : b), h); }
    for (const c of model.cells) if (c.kind === 'floor') {
      const X = wx(c.x), Z = wz(c.y), r = h2(c.x + 0.7, c.y + 5.1), corner = SIDES.filter(([a, b]) => solid(c.x + a, c.y + b));
      if (corner.length >= 2 && r < 0.55) { const [a, b] = [corner[0][0] + corner[1][0], corner[0][1] + corner[1][1]]; bones(X + a * 0.27, c.base, Z + b * 0.27, r * 20, 1.15); many(longbone, dyed(BONE), [place(X + a * 0.1, c.base, Z + b * 0.3, r * 30)]); }
      else if (c.base < 0.4 && r < 0.6) { rubble(X, c.base, Z, 3, 0.9, 0.12); if (r < 0.25) { bones(X + 0.1, c.base, Z - 0.2, r * 30, 1.15); many(longbone, dyed(BONE), [place(X - 0.1, c.base, Z + 0.15, r * 40), place(X + 0.2, c.base, Z + 0.1, r * 70)]); } }
    }
    const great = things.find(t => t.piece === 'great-tomb');
    if (great) { const coin = shapeOf('coin', () => { const g = new THREE.CylinderGeometry(0.045, 0.045, 0.012, 7); return bare(g); }); for (let i = 0; i < 34; i++) { const a = rnd() * 6.283, d = 1.05 + rnd() * 1.3, x = great.at[0] + Math.cos(a) * d, y = great.at[1] + Math.sin(a) * d, c = at(Math.round(x), Math.round(y)); if (c && c.kind === 'floor') many(coin, dyed(SILVER), [place(wx(x), c.base + 0.012, wz(y), 0, 1, (rnd() - 0.5) * 0.4)], { ink: false, cast: false }); } }

    // ------------------------------------------------------- hung on the walls
    /** The open side of a wall square: [dx, dy, floor there]. */
    const openSide = ({ x, y }) => { for (const [a, b] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) { const n = at(x + a, y + b); if (n && n.kind !== 'wall') return [a, b, n.base]; } return null; };
    const bracket = merge([box(0.1, 0.34, 0.06, 0, -0.12, 0.03, 0.01), rod(0.022, 0.3, 0, 0.04, 0.16, 1.05), turned([[0, 0], [0.05, 0], [0.095, 0.13], [0.075, 0.13], [0, 0.08]], 8).translate(0, 0.1, 0.28)]);
    let torches = 0;
    for (const t of list(field.torches)) {
      const s = openSide(t);
      if (!s) { model.warnings.push(`torch at ${t.x},${t.y} hangs on nothing`); continue; }
      const X = wx(t.x) + s[0] * 0.5, Z = wz(t.y) + s[1] * 0.5, y = s[2] + 0.62;
      many(bracket, dyed(IRON), [place(X, y, Z, Math.atan2(s[0], s[1]))], { base: s[2] });
      flames.push([X + s[0] * 0.28, y + 0.24, Z + s[1] * 0.28, 0.27]); pools.push([X + s[0] * 0.3, y + 0.3, Z + s[1] * 0.3, 1.5]);
      torches++;
    }

    kit.flush();

    // ---- the tall walls, a side at a time, up only when they are behind the scene
    const tall = SIDES.map(([sx, sy]) => {
      const side = new THREE.Group(), quads = [], along = sx ? H : W, deep = sx ? W : H, faces = [];
      for (let i = 0; i < along; i++) {
        let d = 0, c = null;
        for (; d < deep; d++) { c = sx ? at(sx > 0 ? W - 1 - d : d, i) : at(i, sy > 0 ? H - 1 - d : d); if (c && (c.kind !== 'wall' || column(c))) break; }
        faces.push(d < deep ? { d, base: topOf(c.x, c.y) } : null);
      }
      const lineAt = d => (sx ? sx * (W / 2 - d) : sy * (H / 2 - d)), P = (u, d, y) => (sx ? [lineAt(d), y, u - H / 2] : [u - W / 2, y, lineAt(d)]);
      /** One face, turned to look along `n`. */
      const quad = (a, b, c, d, n) => { const m = V(...b).sub(V(...a)).cross(V(...d).sub(V(...a))); quads.push(m.dot(V(n[0], 0, n[1])) < 0 ? [b, a, d, c] : [a, b, c, d]); };
      faces.forEach((f, i) => {
        if (!f) return;
        const y = f.base + LOW + 0.1;
        quad(P(i, f.d, y), P(i + 1, f.d, y), P(i + 1, f.d, CEILING), P(i, f.d, CEILING), [-sx, -sy]);
        const n = faces[i + 1];
        if (n && n.d !== f.d) { const lo = Math.min(f.base, n.base) + LOW + 0.1; const to = n.d < f.d ? 1 : -1; quad(P(i + 1, f.d, lo), P(i + 1, n.d, lo), P(i + 1, n.d, CEILING), P(i + 1, f.d, CEILING), sx ? [0, to] : [to, 0]); }
        // A pilaster every third square, with a corbel at its head.
        if (i % 3 === 1) { const [x, , z] = P(i + 0.5, f.d, 0), [nx, nz] = [-sx, -sy], turn = Math.atan2(nx, nz);
          many(box(0.3, 1, 0.16, 0, 0, 0.04, 0.03), dyed(0x5d596a), [place(x, y, z, turn, [1, CEILING - 1.3 - y, 1])], { cast: false, base: y - 9 });
          many(box(0.5, 0.2, 0.34, 0, 0, 0.08, 0.04), dyed(0x5d596a), [place(x, CEILING - 1.32, z, turn)], { cast: false, base: y - 9 }); }
      });
      many(sheet(quads), wallMat, [place(0, 0, 0)], { ink: false, cast: false });
      for (const b of list(field.banners)) {
        const s = openSide(b);
        if (!s || s[0] !== -sx || s[1] !== -sy) continue;
        const X = wx(b.x) + s[0] * 0.56, Z = wz(b.y) + s[1] * 0.56, turn = Math.atan2(s[0], s[1]), y = Math.min(CEILING - 1.5, s[2] + 2.75);
        const cloth = [], n = 5; for (let k = 0; k < n; k++) { const u = -0.36 + k * 0.144, bot = -1.45 - h2(k + b.x, b.y) * 0.34; cloth.push([[u, bot, 0.02 * (k % 2)], [u + 0.144, bot + 0.1, 0.02 * ((k + 1) % 2)], [u + 0.144, 0, 0.03], [u, 0, 0.03]]); }
        const seal = new THREE.CylinderGeometry(0.19, 0.19, 0.02, 14); seal.rotateX(Math.PI / 2); seal.translate(0, -0.62, 0.05);
        many(sheet(cloth), { mat: plain, dye: lin(0x5b1f30) }, [place(X, y, Z, turn)], { ink: false, cast: false }); many(merge([bare(seal), box(0.62, 0.05, 0.02, 0, -0.2, 0.04, 0.005), box(0.62, 0.05, 0.02, 0, -1.12, 0.04, 0.005)]), { mat: plain, dye: lin(0xa58a52) }, [place(X, y, Z, turn)], { ink: false, cast: false });
        many(rod(0.03, 0.94, 0, 0, 0.04, 0, Math.PI / 2), dyed(IRON), [place(X, y, Z, turn)], { cast: false });
      }
      kit.flush(side);
      side.userData = { sx, sy, up: 0 };
      group.add(side);
      return side;
    });
    const still = kit.count.still;

    // --------------------------------------------------------- the way in
    const glowMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { wind: U.wind },
      vertexShader: 'attribute vec4 tint; varying vec4 t; varying vec3 w; void main(){ t = tint; vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: `uniform float wind; varying vec4 t; varying vec3 w; ${W3.LIB}
        void main(){ float k = nse(vec2(w.x * 1.3 + w.z * 1.1, w.y * .35 - wind * .05)) * .5 + .6; gl_FragColor = vec4(t.rgb * t.a * k, 1.); }`,
    });
    const gp = [], gt = [];
    const glowQuad = (q, tints) => { for (const i of [0, 1, 2, 0, 2, 3]) { gp.push(...q[i]); gt.push(...tints[i]); } };
    if (field.door) {
      const s = openSide({ x: field.door[0], y: field.door[1] }), [dx, dy, y] = s, X = wx(field.door[0]) + dx * 0.51, Z = wz(field.door[1]) + dy * 0.51, cool = a => [0.42, 0.58, 0.86, a], g = (u, v, h) => [X + dx * v - dy * u, y + h, Z + dy * v + dx * u];
      glowQuad([g(-0.62, 0, 0), g(0.62, 0, 0), g(0.62, 0, LOW + 0.1), g(-0.62, 0, LOW + 0.1)], [cool(1), cool(1), cool(1.2), cool(1.2)]);
      glowQuad([g(-0.62, 0.02, 0.02), g(0.62, 0.02, 0.02), g(0.95, 3.1, 0.02), g(-0.95, 3.1, 0.02)], [cool(0.55), cool(0.55), cool(0), cool(0)]);
    }
    if (moon.length) {
      const [mx, my, r = 2] = moon, X = wx(mx), Z = wz(my), c = at(Math.round(mx), Math.round(my)), y0 = c.base, n = 22;
      for (let i = 0; i < n; i++) {
        const a = i / n * 6.283, b = (i + 1) / n * 6.283, top = CEILING + 0.6, lean = [1.0, -0.9], P = (q, k, h) => [X + Math.cos(q) * r * k + lean[0] * (h - y0) / 4, h, Z + Math.sin(q) * r * k + lean[1] * (h - y0) / 4], s = 0.035 + 0.05 * h2(i, 7), lo = [0.55, 0.72, 1, s * 0.5], hi = [0.55, 0.72, 1, s * 1.7];
        glowQuad([P(a, 0.92, y0), P(b, 0.92, y0), P(b, 0.42, top), P(a, 0.42, top)], [lo, lo, hi, hi]);
      }
    }
    if (gp.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); g.setAttribute('tint', new THREE.Float32BufferAttribute(gt, 4));
      const o = new THREE.Mesh(g, glowMat); o.renderOrder = 3; o.frustumCulled = false; o.name = 'board3d:shafts'; group.add(o);
    }

    // ------------------------------------------------------ mist in the pit
    const pit = model.cells.filter(c => c.kind !== 'wall' && c.base < 0.4 && !c.stairs);
    const mistMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { wind: U.wind },
      vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: `uniform float wind; varying vec3 w; ${W3.LIB}
        void main(){ vec2 p = w.xz; float a = nse(p * .9 + vec2(wind * .10, wind * .04)) * .6 + nse(p * 2.1 - vec2(wind * .13, 0.)) * .4, k = smoothstep(.34, .52, a) * .30 + smoothstep(.55, .66, a) * .22;
          gl_FragColor = vec4(mix(${rgb(0x4c5a86)}, ${rgb(0x9fb6d6)}, smoothstep(.5, .7, a)), k * smoothstep(.02, .2, w.y)); 
          #include <encodings_fragment>
        }`,
    });
    if (pit.length && C.LEVEL && model.cells.some(c => c.base > 0.7)) for (const y of [0.16, 0.34]) {
      const o = new THREE.Mesh(sheet(pit.map(c => { const X = wx(c.x), Z = wz(c.y); return [[X - 0.5, y, Z + 0.5], [X + 0.5, y, Z + 0.5], [X + 0.5, y, Z - 0.5], [X - 0.5, y, Z - 0.5]]; })), mistMat);
      o.renderOrder = 2; o.name = 'board3d:mist'; group.add(o);
    }

    // --------------------------------------------------------------- flames
    const { flameSet, flameMat, haloMat } = W3.flames(U.wind);
    flameSet(flames).both.forEach(o => group.add(o));
    const burning = flameSet([], 160);
    burning.both.forEach(o => group.add(o));
    let fires = '';
    /** Squares on fire this moment (D104). */
    function setFires(cells) {
      const key = cells.join(' ');
      if (key === fires) return;
      fires = key;
      burning.put(cells.slice(0, 40).flatMap(i => { const x = i % W, y = Math.floor(i / W); return [0, 1, 2, 3].map(k => [wx(x) + (h2(i, k) - 0.5) * 0.8, C.surfaceY(model, x, y) + 0.02, wz(y) + (h2(k, i) - 0.5) * 0.8, 0.2 + h2(i + k, 3) * 0.2]); }));
    }

    // --------------------------------------------------------------- lights
    const lamps = list(field.lights).slice(0, opts.lite ? 3 : 5).map(({ at: [x, y], up, of }) => {
      const c = at(Math.round(x), Math.round(y)), l = new THREE.PointLight(0xff9a48, 1.5, 7.5, 1.7);
      l.position.set(wx(x), c.base + (up || 1.15), wz(y)); l.userData = { of, full: of ? 1.75 : 1.4 };
      group.add(l);
      return l;
    });

    // ----------------------------------------------------------------- grid
    const gridPos = [], lineY = (a, b) => { const ys = [a, b].filter(c => c && c.kind !== 'wall').map(c => C.surfaceY(model, c.x, c.y)); return ys.length ? Math.max(...ys) + 0.05 : null; };
    for (let y = 0; y <= H; y++) for (let x = 0; x < W; x++) { const h = lineY(at(x, y - 1), at(x, y)); if (h !== null) gridPos.push(x - W / 2, h, y - H / 2, x + 1 - W / 2, h, y - H / 2); }
    for (let x = 0; x <= W; x++) for (let y = 0; y < H; y++) { const h = lineY(at(x - 1, y), at(x, y)); if (h !== null) gridPos.push(x - W / 2, h, y - H / 2, x - W / 2, h, y + 1 - H / 2); }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPos, 3));
    const gridLines = new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({ color: 0xaab4d8, transparent: true, opacity: 0.2, depthWrite: false }));
    gridLines.name = 'board3d:grid'; gridLines.visible = false;
    group.add(gridLines);

    // -------------------------------------------------------------- runtime
    const shade = document.createElement('canvas');
    shade.width = shade.height = 64;
    { const c = shade.getContext('2d'), g = c.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.55, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); }
    const shadowTexture = new THREE.CanvasTexture(shade), look = V(0, 0, 0), drawn = { triangles: still };
    let gap = 0;
    /** Before each frame: raise the walls that stand behind the scene and sink the ones in front of it, and put out dead braziers. */
    function beforeDraw(camera, _tall, tokens) {
      camera.getWorldDirection(look);
      const flat = Math.hypot(look.x, look.z) || 1;
      for (const s of tall) {
        const { sx, sy } = s.userData, want = (look.x * sx + look.z * sy) / flat > 0.12 ? 1 : 0, first = !gap && !s.userData.seen;
        s.userData.seen = true;
        s.userData.up = first ? want : W3.clamp(s.userData.up + Math.sign(want - s.userData.up) * gap * 4, 0, 1);
        const k = W3.smooth(0, 1, s.userData.up);
        s.visible = k > 0.01; s.scale.y = Math.max(0.01, k); s.position.y = (1 - k) * 1.4;
      }
      gap = 0;
      for (const l of lamps) if (l.userData.of && tokens && tokens.size) { const e = tokens.get(l.userData.of); l.userData.out = !e || Boolean(e.desc && e.desc.broken); }
    }
    /** A powder keg, or the rope that holds a shutter: made fast to a post, a hook and its coil below. */
    function gadget(piece) {
      const out = new THREE.Group(), line = new THREE.MeshBasicMaterial({ color: lin(0x120f16), side: THREE.BackSide });
      const put = (g, hex) => { const o = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: lin(hex) })); o.castShadow = o.receiveShadow = true; out.add(o); };
      if (piece === 'keg') {
        const side = [[0, 0], [0.23, 0], [0.285, 0.16], [0.3, 0.31], [0.285, 0.46], [0.23, 0.62], [0.2, 0.62], [0.19, 0.58], [0, 0.58]];
        put(turned(side, 14), 0xa5452c); out.add(new THREE.Mesh(turned(side.map(([r, y]) => [r ? r + 0.014 : 0, (y - 0.31) * 1.04 + 0.31]), 14), line));
        put(merge([0.13, 0.49].map(y => turned([[0.275, y - 0.03], [0.292, y - 0.03], [0.292, y + 0.03], [0.275, y + 0.03]], 14))), 0x3b3634); put(rod(0.014, 0.16, 0.04, 0.65, 0, 0, -0.5), 0xe8d9b0);
        return out;
      }
      put(merge([box(0.5, 0.1, 0.5, 0, 0, 0, 0.02), box(0.16, 1.7, 0.16, 0, 0.1, 0, 0.02), box(0.62, 0.1, 0.12, 0, 1.3, 0.06, 0.015)]), 0x6c4a30);
      const ring = (r, y, tip = 0) => { const g = new THREE.TorusGeometry(r, 0.035, 6, 16); g.rotateX(Math.PI / 2 + tip); g.translate(0, y, 0); return bare(g); };
      put(merge([...[0.86, 0.93, 1.0, 1.07].map((y, i) => ring(0.15, y, i % 2 ? 0.1 : -0.08)), ring(0.25, 0.14), ring(0.2, 0.19, 0.08), rod(0.03, 2.3, 0.02, 2.2, -0.5, -0.45)]), 0xd6bb80);
      return out;
    }
    /** A thing on the board as a model of ours (tokens.js asks), by the map's `pieces`; what burns is a brazier. */
    function objectModel(d) {
      const piece = field.pieces && field.pieces[d.id];
      if (piece) return gadget(piece);
      if (!d.blast) return null;
      const out = new THREE.Group(), iron = new THREE.MeshLambertMaterial({ color: lin(0x4a4450) }), coal = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.3, 0.06) }), line = new THREE.MeshBasicMaterial({ color: lin(0x120f16), side: THREE.BackSide });
      const bowl = [[0, 0.42], [0.16, 0.44], [0.31, 0.58], [0.35, 0.72], [0.31, 0.72], [0.26, 0.62], [0, 0.58]], put = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = m === iron; out.add(o); return o; };
      put(turned(bowl, 14), iron); put(turned(bowl.map(([r, y]) => [r ? r + 0.016 : 0, y + (y < 0.6 ? -0.016 : 0.012)]), 14), line);
      put(merge([0, 1, 2].map(i => { const a = i * 2.094 + 0.4; return rod(0.03, 0.62, Math.cos(a) * 0.2, 0.28, Math.sin(a) * 0.2, Math.sin(a) * 0.4, -Math.cos(a) * 0.4); })), iron);
      put(merge(Array.from({ length: 9 }, (_, i) => { const a = i * 2.4, r = 0.07 * Math.sqrt(i); return ball(0.07, Math.cos(a) * r, 0.68, Math.sin(a) * r); })), coal);
      flameSet([[0, 0.68, 0, 0.36], [0.12, 0.66, 0.06, 0.24], [-0.12, 0.66, -0.03, 0.26]]).both.forEach(o => out.add(o));
      return out;
    }
    const tileTopY = (x, y) => C.surfaceY(model, Math.round(x), Math.round(y));
    const worldToCell = (px, pz) => { const x = Math.floor(px + ox + 0.5), y = Math.floor(pz + oz + 0.5); return at(x, y) ? { x, y } : null; };
    let meshes = 0;
    group.traverse(o => { if (o.isMesh) meshes++; });

    return {
      group, model, theme: 'dungeon', look: 'vault', scenery: 'void', width: W, height: H,
      bounds: { w: W, h: H, yMin: 0, yMax: 1.4 + Math.max(0, ...model.cells.map(c => (c.kind === 'wall' ? 0 : c.base))) },
      tileTopY, worldToCell,
      heightAt: (x, y, px, pz) => C.heightIn(model, x, y, px + ox + 0.5 - x, pz + oz + 0.5 - y),
      cellToWorld: (x, y, footprint) => { const k = ((footprint || 1) - 1) / 2; return V(wx(x) + k, tileTopY(x, y), wz(y) + k); },
      pickCell: ray => C.pickCell(model, ray.origin, ray.direction),
      update(dt) {
        U.wind.value += dt; gap += dt;
        const t = U.wind.value;
        lamps.forEach((l, i) => { l.intensity = l.userData.out ? 0 : l.userData.full * (0.93 + 0.07 * Math.sin(t * 8.3 + i * 2) * Math.sin(t * 5.1 + i)); });
      },
      waiting: false,
      beforeDraw, objectModel, setFires, setMode: mode => kit.setMode(mode, group.parent), setSeeThrough: see.set,
      setGridVisible(on) { gridLines.visible = !!on; },
      setShaftSpot() {},
      /** Soot where a fire landed; it stays for the fight. */
      scorch(x, z, r) {
        const cx = (x + W / 2) * FINE, cz = (z + H / 2) * FINE, R = Math.min(r, 4) * FINE;
        for (let j = Math.max(0, Math.floor(cz - R)); j <= Math.min(PH - 1, cz + R); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(PW - 1, cx + R); i++) { const n = (j * PW + i) * 4 + 1; soot[n] = Math.max(soot[n], 235 * W3.smooth(1, 0.6, Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / R)); }
        sootMap.needsUpdate = true;
      },
      clearScorch() { soot.fill(0); sootMap.needsUpdate = true; },
      textureStats: () => ({ loaded: [], bytes: 0 }),
      shadowTexture, drawn,
      stats: { objects: meshes, triangles: Math.round(still), trees: 0, torches, lights: lamps.length, windows: 0, shafts: null },
      warnings: model.warnings,
      dispose() {
        group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
        for (const m of [glowMat, mistMat, flameMat, haloMat, gridLines.material]) m.dispose();
        shadowTexture.dispose(); sootMap.dispose(); kit.dispose();
        if (group.parent) group.parent.remove(group);
      },
    };
  }

  NS.buildVault = buildVault;
  NS.vaultPieces = Object.keys(PIECES);
})();

;
// --- board3d/view-math.js
/**
 * The combat view's 3D board, pure half: projection, the keyed diff, and
 * what each creature/object/item on the board becomes -- no three.js and no
 * DOM, so `sim/test/board3d-view.test.ts` loads it against a stub `window`
 * (the same `new Function('window', src)` trick as `board-cover.test.ts`).
 *
 * `tokens.js` draws what `describeTokens` decides; `app/board-3d.js` wires it
 * into `render()`. Grid (x, y) maps to world (x - (W-1)/2, *, y - (H-1)/2),
 * one unit per 5-ft square -- the same convention as build-map.js.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});

  /** A footprint's centre on the ground, in world X/Z, for origin cell (x, y). */
  function cellCentreWorld(x, y, footprint, W, H) {
    const k = ((footprint || 1) - 1) / 2;
    return { x: x - (W - 1) / 2 + k, z: y - (H - 1) / 2 + k };
  }

  /**
   * One world point to CSS pixels in a `width` x `height` box, through a
   * view-projection matrix given as three.js stores it: 16 numbers,
   * column-major (`camera.projectionMatrix * camera.matrixWorldInverse`).
   * `visible` is false behind the camera or outside the view volume.
   */
  function projectPoint(m, p, width, height) {
    const x = p.x, y = p.y, z = p.z;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 1e-9) return { x: NaN, y: NaN, depth: Infinity, visible: false };
    const nx = cx / cw, ny = cy / cw, nz = cz / cw;
    return {
      x: (nx + 1) / 2 * width,
      y: (1 - ny) / 2 * height,
      depth: nz,
      visible: nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1 && nz >= -1 && nz <= 1,
    };
  }

  /** The screen box around a few projected points (a footprint's corners, say). */
  function screenBox(points) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const p of points) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      left = Math.min(left, p.x); right = Math.max(right, p.x);
      top = Math.min(top, p.y); bottom = Math.max(bottom, p.y);
    }
    if (left === Infinity) return null;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }

  /**
   * The keyed diff every per-render layer runs (the contract's section 1):
   * which ids are new, which stay (to be patched in place) and which left.
   * `prev` is anything with `keys()` or an array; `next` an array of ids.
   */
  function diffKeyed(prev, next) {
    const before = new Set(Array.isArray(prev) ? prev : [...prev.keys()]);
    const after = new Set(next);
    return {
      add: [...after].filter(id => !before.has(id)),
      keep: [...after].filter(id => before.has(id)),
      remove: [...before].filter(id => !after.has(id)),
    };
  }

  /**
   * D43 on a turning board. A creature faces grid-left or grid-right (what
   * `state.facing` records); on screen that is mirrored whenever the camera
   * has turned far enough that grid +x points leftward. `rightDotX` is the
   * camera's right vector's world-x component, so the answer flips exactly as
   * the board does -- a goblin facing the fighter keeps facing them.
   */
  function mirrorFor(facing, drawn, rightDotX) {
    const own = (facing || drawn || 'right') !== (drawn || 'right');
    return rightDotX < 0 ? !own : own;
  }

  /** Clockwise screen angle, in degrees, of grid north (row 0) for a camera azimuth. */
  function northAngle(azimuth) {
    const deg = (azimuth * 180) / Math.PI;
    return ((deg % 360) + 360) % 360;
  }

  /** D88: how far a creature stands off the ground, in tiles. */
  const LIFT = { flying: 0.28, hovering: 0.95 };
  function liftFor(who) {
    if (!who || !who.flies) return 0;
    return (who.band || 0) > 0 ? LIFT.hovering : LIFT.flying;
  }

  /**
   * What the board should show, one descriptor per thing on it, keyed by id:
   * creatures with a position, objects, and uncarried items. `ui` carries the
   * client-only state the view does not: `inspectId`, `facing` (a Map),
   * `targetable` (a Set of ids), `locked` (a Set of ids), `rightDotX`.
   *
   * `ring` is the ground mark under a creature: the active creature's is the
   * loud one, a locked target's next, then a targetable one, then the plain
   * side colour so both teams read at a glance among trees.
   */
  function describeTokens(view, ui) {
    const u = ui || {};
    const out = [];
    const facing = u.facing || new Map();
    const targetable = u.targetable || new Set();
    const locked = u.locked || new Set();
    for (const c of (view && view.combatants) || []) {
      if (!c.position) continue;
      const dead = c.hp <= 0;
      const s = c.sprite || null;
      const ring = dead ? null
        : c.id === view.activeId ? 'active'
          : locked.has(c.id) ? 'locked'
            : targetable.has(c.id) ? 'target'
              : c.side === 'party' ? 'party' : 'enemy';
      out.push({
        id: c.id, kind: 'creature', side: c.side,
        x: c.position.x, y: c.position.y, footprint: c.footprint || 1,
        sprite: s, state: dead && s && s.states && s.states.die ? 'die' : 'idle',
        wields: c.wields || null, shelter: (!dead && c.shelter) || null, dead, lift: dead ? 0 : liftFor(c), hovering: !dead && (c.band || 0) > 0,
        ring, selected: u.inspectId === c.id,
        mirrored: s ? mirrorFor(facing.get(c.id), s.facing || 'right', u.rightDotX == null ? 1 : u.rightDotX) : false,
      });
    }
    for (const o of (view && view.objects) || []) {
      if (o.wall) continue;   // walls.js draws those
      out.push({
        id: o.id, name: o.name, kind: 'object', side: 'object', blast: Boolean(o.blast), falls: Boolean(o.blast && o.blast.at),
        x: o.position.x, y: o.position.y, footprint: o.footprint || 1,
        sprite: o.sprite || null, state: 'idle', dead: Boolean(o.broken), lift: 0, hovering: false,
        ring: o.broken ? null : locked.has(o.id) ? 'locked' : targetable.has(o.id) ? 'target' : null, selected: u.inspectId === o.id, mirrored: false,
      });
    }
    for (const it of (view && view.items) || []) {
      if (!it.position) continue;
      out.push({
        id: it.id, name: it.name, kind: 'item', side: 'item', x: it.position.x, y: it.position.y, footprint: 1,
        sprite: null, state: 'idle', dead: false, lift: 0, hovering: false, ring: null, selected: false, mirrored: false,
      });
    }
    return out;
  }

  /** Grid cell -> the creature or object whose footprint covers it, for a tap on the ground. */
  function occupantAt(view, x, y) {
    const covers = (p, fp) => p && x >= p.x && x < p.x + (fp || 1) && y >= p.y && y < p.y + (fp || 1);
    for (const c of (view && view.combatants) || []) if (covers(c.position, c.footprint)) return c.id;
    for (const o of (view && view.objects) || []) if (covers(o.position, o.footprint)) return o.id;
    return null;
  }

  /**
   * The squares that carry a token element, in the order the 2D grid builds
   * them (row by row), as `{ kind: 'creature' | 'object', ref, i }` -- the
   * 2D rules exactly (`renderGrid`'s loop): a creature's token sits on its
   * anchor square unless a later creature's footprint covers that square
   * (D22), an object's only on a square no creature covers, and only where
   * its own anchor is the object that square belongs to (D87). What the slim
   * hidden board builds in 3D, where the cells themselves are not built.
   */
  function boardAnchors(view) {
    const W = view.map.width, H = view.map.height;
    const byCell = new Map();
    for (const c of view.combatants || []) {
      if (!c.position) continue;
      const fp = c.footprint || 1;
      for (let dy = 0; dy < fp; dy++) {
        for (let dx = 0; dx < fp; dx++) {
          const x = c.position.x + dx, y = c.position.y + dy;
          if (x < W && y < H) byCell.set(y * W + x, c);
        }
      }
    }
    const objByCell = new Map();
    for (const o of view.objects || []) {
      const fp = o.footprint || 1;
      for (let dy = 0; dy < fp; dy++) {
        for (let dx = 0; dx < fp; dx++) {
          const x = o.position.x + dx, y = o.position.y + dy;
          if (x < W && y < H) objByCell.set(y * W + x, { obj: o, anchor: dx === 0 && dy === 0 });
        }
      }
    }
    const squares = [...new Set([...byCell.keys(), ...objByCell.keys()])].sort((a, b) => a - b);
    const out = [];
    for (const i of squares) {
      const who = byCell.get(i);
      if (who) {
        if (who.position.x === i % W && who.position.y === Math.floor(i / W)) out.push({ kind: 'creature', ref: who, i });
        continue;
      }
      const at = objByCell.get(i);
      if (at && at.anchor) out.push({ kind: 'object', ref: at.obj, i });
    }
    return out;
  }

  /**
   * What a tap or a hover on ground square (x, y) means, by the 2D cell's own
   * rules (`renderGrid`): 'aim' while a point spell is being aimed (any
   * square), 'move' on a reachable square no creature stands on while the
   * movement overlay shows, otherwise null. `ui` is `{ aiming, reach,
   * showMovement }` -- `reach` the reachable squares by index
   * (`state.reachCost`). The 3D board routes its raycast through this
   * instead of clicking a hidden cell.
   */
  function cellIntent(view, x, y, ui) {
    const u = ui || {};
    if (!view || !view.map) return null;
    const W = view.map.width, H = view.map.height;
    if (x < 0 || y < 0 || x >= W || y >= H) return null;
    if (u.landing) return u.landing.includes(y * W + x) ? 'land' : null;
    if (u.aiming && u.aiming.needsTarget === 'point') return 'aim';
    if (!u.showMovement || !u.reach || !u.reach.has(y * W + x)) return null;
    const covers = (p, fp) => p && x >= p.x && x < p.x + (fp || 1) && y >= p.y && y < p.y + (fp || 1);
    for (const c of view.combatants || []) if (covers(c.position, c.footprint)) return null;
    return 'move';
  }

  /** Where a sprite frame sits in its sheet, as UVs (three.js flips V: row 0 is the top). */
  function frameUv(sprite, stateName, frame) {
    const states = sprite.states || {};
    const st = states[stateName] || states.idle || Object.values(states)[0] || { row: 0, frames: 1 };
    const cols = Math.max(1, ...Object.values(states).map(s => s.frames || 1));
    const rows = Math.max(1, Object.keys(states).length);
    const f = ((frame || 0) % (st.frames || 1));
    return {
      u0: f / cols, u1: (f + 1) / cols,
      v0: 1 - (st.row + 1) / rows, v1: 1 - st.row / rows,
      frames: st.frames || 1,
    };
  }

  /** Seconds per sheet loop, matching style.css's `.sprite.frames-N` animations. */
  const LOOP_S = { 1: 1, 2: 0.5, 3: 0.6, 4: 0.5, 6: 0.75, 8: 1 };
  const loopSeconds = frames => LOOP_S[frames] || frames / 8;

  NS.viewMath = {
    cellCentreWorld, projectPoint, screenBox, diffKeyed, mirrorFor, northAngle,
    liftFor, LIFT, describeTokens, occupantAt, boardAnchors, cellIntent, frameUv, loopSeconds,
  };
})();

;
// --- board3d/tokens.js
/**
 * The 3D board's token layer: creatures, objects and items as upright
 * billboards, kept across renders and patched in place (the contract's
 * section 1). `sync(descriptors)` runs on every `render()` -- it adds a group
 * for a new id, removes one whose id left, and otherwise only moves and
 * restyles what is already there, so nothing is rebuilt several times a
 * second. `update()` runs every animation frame: facing, idle bob, glides.
 *
 * Descriptors come from `viewMath.describeTokens` (pure, tested); this file
 * only draws them.
 *
 * Billboards turn with the camera about Y only, all parallel to the screen
 * (the camera's azimuth, not its position, so a wide board never fans them
 * out). Facing (D43) is the descriptor's `mirrored`, already corrected for
 * which way the camera looks. A creature behind a tree or a wall still shows
 * as a faint team-tinted silhouette -- a second draw of the same plane that
 * only lands where something nearer hides it (depth test inverted).
 *
 * A sprite with a real 3D figure (`figures/on-board.js`) is drawn as that once
 * its files are in: `e.figure` stands in the token's group and walks, swings
 * and falls there, with the billboard hidden but still there for picking.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const VM = NS.viewMath;

  /** Ground-ring colours; the accent is read from the page (`--accent`) when given. */
  const RING = { party: 0x5aa2ff, enemy: 0xe0524a, target: 0xf2c14e, locked: 0xff6a3d, active: 0xf2c14e };
  const GHOST = { party: 0x8fc2ff, enemy: 0xff8a80, object: 0xd8d0c0, item: 0xf2c14e };

  /** What a mission is about, where the map has no model of its own for it (D117): a pile of powder, a light on a plinth, a chest. */
  function goalModel(name) {
    const n = String(name || ''), out = new THREE.Group(), lin = hex => new THREE.Color(hex).convertSRGBToLinear();
    const ink = new THREE.MeshBasicMaterial({ color: lin(0x2a1c16), side: THREE.BackSide });
    const put = (geo, hex, x, y, z, turn, into) => {
      const g = geo.rotateY(turn || 0).translate(x, y, z), m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: lin(hex) })), o = g.clone(), p = o.attributes.position, v = o.attributes.normal;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + v.getX(i) * 0.014, p.getY(i) + v.getY(i) * 0.014, p.getZ(i) + v.getZ(i) * 0.014);
      m.castShadow = m.receiveShadow = true;
      (into || out).add(m, new THREE.Mesh(o, ink));
    };
    if (/powder store/i.test(n)) {
      const staves = [[0, 0], [0.17, 0], [0.205, 0.14], [0.215, 0.25], [0.205, 0.36], [0.17, 0.5], [0, 0.5]].map(q => new THREE.Vector2(...q));
      for (const [x, y, z] of [[-0.23, 0, -0.22], [0.23, 0, -0.2], [-0.22, 0, 0.24], [0.24, 0, 0.23], [0.0, 0.5, 0.02]]) {
        put(new THREE.LatheGeometry(staves, 12), 0xa5452c, x, y, z);
        for (const h of [0.11, 0.39]) put(new THREE.CylinderGeometry(0.212, 0.212, 0.05, 12, 1, true), 0x3b3634, x, y + h, z);
      }
      put(new THREE.CylinderGeometry(0.014, 0.014, 0.2, 5), 0xe8d9b0, 0.02, 1.08, 0.02);
      return out;
    }
    if (/grave-?light/i.test(n)) {
      put(new THREE.BoxGeometry(0.72, 0.16, 0.72), 0x5d5a68, 0, 0.08, 0);
      put(new THREE.CylinderGeometry(0.2, 0.27, 0.56, 8), 0x737084, 0, 0.44, 0);
      put(new THREE.CylinderGeometry(0.34, 0.2, 0.18, 8), 0x5d5a68, 0, 0.81, 0);
      const light = new THREE.Group();
      for (const [r, h, hex, o] of [[0.24, 0.78, 0x2fd68a, 0.45], [0.15, 0.56, 0x7dffc0, 0.7], [0.07, 0.34, 0xf0fff6, 1]]) {
        light.add(new THREE.Mesh(new THREE.ConeGeometry(r, h, 9).translate(0, 0.9 + h / 2, 0), new THREE.MeshBasicMaterial({ color: lin(hex), transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending })));
      }
      out.userData.light = light;
      out.add(light);
      return out;
    }
    if (/strongbox|chest|coffer/i.test(n)) {
      put(new THREE.BoxGeometry(0.62, 0.3, 0.4), 0x8a5a32, 0, 0.15, 0);
      put(new THREE.CylinderGeometry(0.2, 0.2, 0.62, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), 0x9c6a3c, 0, 0.3, 0);
      for (const x of [-0.22, 0.22]) put(new THREE.BoxGeometry(0.06, 0.32, 0.43), 0x4a4644, x, 0.16, 0);
      put(new THREE.BoxGeometry(0.12, 0.14, 0.05), 0xf0c45a, 0, 0.29, 0.21);
      return out;
    }
    return null;
  }

  function createTokenLayer(opts) {
    const board = opts.board;
    const root = new THREE.Group();
    root.name = 'board3d:tokens';
    const entries = new Map();
    const loader = new THREE.TextureLoader();
    const textures = opts.textures || new Map();
    const alphaMaps = new Map();
    const onTexture = opts.onTexture || (() => {});
    const colours = Object.assign({}, RING, opts.ringColours || {});
    // Wall-clock seconds, not summed frame deltas: a glide or a hold ends on time
    // even while rAF is paused (a hidden tab), so the next frame drawn is right.
    let time = performance.now() / 1000;
    const now = () => (time = performance.now() / 1000);

    function texture(file) {
      let t = textures.get(file);
      if (!t) {
        t = loader.load(`art/${file}`, () => onTexture(), undefined, () => onTexture());
        textures.set(file, t);
      }
      return t;
    }

    /** Pixel art drawn much smaller than its frame shimmers under nearest sampling; mipmap it where the GPU can (WebGL2). */
    function filter(t) {
      t.magFilter = THREE.NearestFilter;
      if (opts.mipmaps) { t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; }
      else { t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; }
      t.needsUpdate = Boolean(t.image);
    }

    // ------------------------------------------------------------- create
    function ringMesh(fp, inner, outer) {
      const geo = new THREE.RingGeometry(fp * inner, fp * outer, 40);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = 2;
      return m;
    }

    function makeEntry(d) {
      const group = new THREE.Group();
      group.name = `board3d:token:${d.id}`;
      const yaw = new THREE.Group();          // turns to the camera
      const lift = new THREE.Group();         // D88's height, plus the bob
      group.add(yaw); yaw.add(lift);
      const e = { id: d.id, desc: null, group, yaw, lift, mesh: null, ghost: null, shadow: null, ring: null, sel: null,
        file: null, uv: null, height: 1, halfW: 0.5, frame: 0, phase: Math.random() * Math.PI * 2,
        pos: null, glide: null, hold: null, anims: [], fallAt: null, grey: false, figure: null };

      if (d.sprite) {
        const file = d.sprite.file;
        const tex = texture(file);
        const aspect = (d.sprite.frameHeight || d.sprite.frameWidth) / d.sprite.frameWidth;
        const made = NS.kit.billboard(tex, { frameW: 1, frameH: aspect, footprint: d.footprint, shadowTexture: board.shadowTexture });
        filter(tex);
        // Marks where a creature is, so ground marks do not show through it (marks.js).
        Object.assign(made.mesh.material, { stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp });
        e.mesh = made.mesh; e.shadow = made.shadow; e.file = file;
        e.height = d.footprint * aspect; e.halfW = d.footprint / 2;
        e.uv = e.mesh.geometry.attributes.uv;
        e.mesh.userData.tokenId = d.id;
        lift.add(e.mesh);
        const ghostMat = new THREE.MeshBasicMaterial({
          map: tex, transparent: true, opacity: 0.38, alphaTest: 0.5, depthWrite: false,
          depthFunc: THREE.GreaterDepth, color: new THREE.Color(GHOST[d.side] || 0xffffff).convertSRGBToLinear(), side: THREE.DoubleSide,
          // Not through a 3D figure (bit 2), who would look see-through.
          stencilWrite: true, stencilWriteMask: 0, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: 2, stencilFuncMask: 2,
        });
        e.ghost = new THREE.Mesh(e.mesh.geometry, ghostMat);
        e.ghost.renderOrder = 5;
        lift.add(e.ghost);
        const fig = d.kind === 'creature' && NS.boardFigures && NS.boardFigures.make(file, { footprint: d.footprint, weapon: d.wields, still: opts.still, tint: opts.figureTint, onReady: () => onTexture() });
        if (fig) { e.figure = fig; group.add(fig.group); }
      } else if (d.kind === 'object') {
        // No art yet (Phase C's token brief): a plain crate-sized block,
        // inspectable like the rest.
        const s = d.footprint * 0.72;
        const geo = new THREE.BoxGeometry(s, 0.55, s).translate(0, 0.275, 0);
        e.mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: new THREE.Color(0x5c4630).convertSRGBToLinear() }));
        e.mesh.userData.tokenId = d.id;
        e.height = 0.55; e.halfW = s / 2;
        lift.add(e.mesh);
        // The painted maps have a model of their own for some things (wilds.js); the block stays, unseen, to be found by a tap.
        e.model = (board.objectModel && board.objectModel(d)) || goalModel(d.name);
        if (e.model) { e.mesh.visible = false; lift.add(e.model); }
      } else {
        // An item on the ground: a small spinning gem.
        const chest = goalModel(d.name);
        if (chest) lift.add(chest);
        const geo = new THREE.OctahedronGeometry(0.16).translate(0, chest ? 0.86 : 0.32, 0);
        e.mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xf2c14e, emissive: 0x6a4a10 }));
        e.mesh.userData.tokenId = d.id;
        e.height = 0.5; e.halfW = 0.2;
        lift.add(e.mesh);
      }
      if (!e.shadow && d.kind !== 'item') {
        const sw = d.footprint * 0.9;
        const sgeo = new THREE.PlaneGeometry(sw, sw * 0.55).rotateX(-Math.PI / 2);
        e.shadow = new THREE.Mesh(sgeo, new THREE.MeshBasicMaterial({
          map: board.shadowTexture || null, color: 0x08110d, transparent: true, depthWrite: false, opacity: 0.7,
          polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        }));
      }
      if (e.shadow) { e.shadow.position.y = 0.012; group.add(e.shadow); }
      if (d.kind !== 'item') {
        e.ring = ringMesh(d.footprint, 0.4, 0.48);
        e.ring.position.y = 0.02;
        group.add(e.ring);
      }
      e.sel = ringMesh(d.footprint, 0.5, 0.54);
      e.sel.material.color.setHex(0xfff0c8).convertSRGBToLinear();
      e.sel.position.y = 0.021;
      e.sel.visible = false;
      group.add(e.sel);
      root.add(group);
      return e;
    }

    function disposeEntry(e) {
      root.remove(e.group);
      if (e.figure) e.figure.dispose();       // its shapes are shared with every copy of it
      e.group.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }

    // --------------------------------------------------------------- sync
    function groundAt(d) {
      const p = board.cellToWorld(d.x, d.y, d.footprint);
      // A footprint's feet go on its highest cell -- water sits a hand low.
      let top = -Infinity;
      for (let dy = 0; dy < d.footprint; dy++) for (let dx = 0; dx < d.footprint; dx++) {
        top = Math.max(top, board.tileTopY(d.x + dx, d.y + dy));
      }
      p.y = Number.isFinite(top) ? Math.max(top, -0.12) : 0;
      return p;
    }

    /** The billboard's own tint: grey once fallen, warm otherwise. */
    function tint(e, grey) {
      const m = e.mesh && e.mesh.material;
      if (!m || !m.emissive || !e.desc || !e.desc.sprite) return;
      if (grey) { m.color.setHex(0x6d6d6d); m.emissive.setHex(0x303030); m.emissiveIntensity = 0.2; }
      else { m.color.setHex(opts.dungeon ? 0xf0e6dc : 0xfff2dc); m.emissive.setHex(0xfff0dd); m.emissiveIntensity = 0.26; }
      e.grey = grey;
    }

    /** A thing as it stands, or as what is left of it: the burnt ground, or itself without its light if it was only put out. */
    function standing(e, up) {
      e.mesh.material.color.setHex(up ? 0x5c4630 : 0x302822).convertSRGBToLinear();
      if (!e.model) return;
      const light = e.model.userData.light;
      e.model.visible = up || Boolean(light);
      if (light) light.visible = up;
      if (e.shadow) e.shadow.visible = up;
    }
    function scorched(e) {
      const d = e.desc;
      e.fresh = false;
      if (e.model && d.blast && !d.falls && board.scorch) { const p = groundAt(d); board.scorch(p.x, p.z, 1.7); }
    }
    function letGo(e) {
      if (!e.held) return;
      e.held = false;
      standing(e, false);
      scorched(e);
    }

    function restyle(e, d) {
      const prev = e.desc;
      e.desc = d;
      // A creature that has just died falls over rather than snapping flat --
      // and not before the blow that killed it lands: `render()` shows the
      // engine's already-resolved hp before the strike plays (D52), so a
      // death the app said to expect (`expect`) waits for `hurt` or `release`.
      if (d.kind === 'creature' && d.dead && (!prev || !prev.dead)) {
        e.fallAt = !prev ? -Infinity : pending.has(e.id) ? Infinity : now() + 0.25;
      }
      if (!d.dead) e.fallAt = null;
      if (e.figure) {
        if (!d.dead) e.figure.revive();
        else if (e.fallAt === -Infinity) e.figure.die(true);
      }
      if (e.mesh && e.mesh.material && e.mesh.material.emissive && d.sprite) {
        tint(e, d.dead && e.fallAt !== Infinity && !(e.fallAt > time));
      } else if (d.kind === 'object' && e.mesh) {
        // It has just gone, in this very draw: `expect` may put it back until the shot that did it arrives.
        e.fresh = d.dead && Boolean(prev) && !prev.dead;
        if (!d.dead) e.held = false;
        standing(e, !d.dead || e.held);
        if (d.dead && !(prev && prev.dead) && !e.fresh) scorched(e);
      }
      if (e.ghost) e.ghost.visible = !d.dead;
      if (e.ring) {
        e.ring.visible = Boolean(d.ring);
        if (d.ring) e.ring.material.color.setHex(colours[d.ring] || 0xffffff).convertSRGBToLinear();
        const loud = d.ring === 'active' || d.ring === 'locked';
        e.ring.scale.setScalar(loud ? 1.08 : 1);
        e.ring.material.opacity = loud ? 0.95 : d.ring === 'target' ? 0.85 : 0.55;
      }
      e.sel.visible = d.selected;
      if (e.shadow) e.shadow.material.opacity = d.hovering ? 0.38 : d.lift ? 0.55 : 0.7;
      if (!prev || prev.state !== d.state) e.uvSet = false;
    }

    /** Patch the board to match `descriptors`. Returns the diff, for the caller's own overlays. */
    function sync(descriptors) {
      const byId = new Map(descriptors.map(d => [d.id, d]));
      const diff = VM.diffKeyed(entries, descriptors.map(d => d.id));
      for (const id of diff.remove) { disposeEntry(entries.get(id)); entries.delete(id); }
      for (const id of diff.add) entries.set(id, makeEntry(byId.get(id)));
      for (const [id, e] of entries) {
        const d = byId.get(id);
        // A size change (Enlarge) or new art needs a new plane; rare, so rebuild just this one.
        if (e.desc && (e.desc.footprint !== d.footprint || (e.desc.sprite && d.sprite && e.desc.sprite.file !== d.sprite.file))) {
          disposeEntry(e);
          const fresh = makeEntry(d);
          entries.set(id, fresh);
          place(fresh, d, true);
          restyle(fresh, d);
          continue;
        }
        place(e, d, !e.desc);
        restyle(e, d);
      }
      return diff;
    }

    function place(e, d, snap) {
      const to = groundAt(d);
      if (snap || !e.pos) { e.pos = to.clone(); e.glide = null; }
      else if (e.hold) { /* presetWalkStart: stay put until the walk begins */ }
      else if (e.pos.distanceTo(to) > 1e-3 && !(e.glide && e.glide.path)) {
        const from = e.pos.clone();
        const dist = from.distanceTo(to);
        e.glide = { path: null, pts: [from, to], total: dist, t0: now(), dur: Math.min(0.9, 0.18 + dist * 0.09) };
      }
      e.target = to;
    }

    /** Freeze a token at a cell until `walk` takes over (presetWalkStart's 3D half). */
    function hold(id, cell) {
      const e = entries.get(id);
      if (!e || !e.desc) return;
      e.pos = groundAt({ ...e.desc, x: cell.x, y: cell.y });
      e.glide = null;
      e.hold = { until: now() + 3 };
    }

    /** Walk a token along grid cells over `ms` (walkRoute's 3D half). */
    function walk(id, cells, ms) {
      const e = entries.get(id);
      if (!e || !e.desc || !cells || cells.length < 2) return;
      const pts = [];
      for (const c of cells) {
        const p = groundAt({ ...e.desc, x: c.x, y: c.y }), q = pts[pts.length - 1];
        // A step longer than a square is a jump (D101): through the air, higher the further it is.
        const far = q ? Math.hypot(p.x - q.x, p.z - q.z) : 0;
        if (far > 1.5) {
          for (let k = 1; k < 8; k++) pts.push(new THREE.Vector3().lerpVectors(q, p, k / 8).add(new THREE.Vector3(0, Math.sin(Math.PI * k / 8) * (0.2 + far * 0.12), 0)));
          pts.push(p);
          continue;
        }
        // Over a ledge, stay on the higher ground up to its edge instead of cutting through the corner.
        if (q && Math.abs(p.y - q.y) > 0.3 && !(e.desc.footprint === 1 && NS.cells && board.model && board.model.kindAt(c.x, c.y) === 'stairs')) {
          pts.push(new THREE.Vector3((p.x + q.x) / 2, Math.max(p.y, q.y), (p.z + q.z) / 2));
        }
        pts.push(p);
      }
      let total = 0;
      for (let i = 1; i < pts.length; i++) total += pts[i].distanceTo(pts[i - 1]);
      e.hold = null;
      e.pos = pts[0].clone();
      e.glide = { path: true, pts, total, t0: now(), dur: Math.max(0.2, (ms || 800) / 1000) };
      if (e.figure) e.figure.walk(cells.length - 1);
    }

    /**
     * Everybody back to where they run in from (D115): `list` is the view's `opening`. They wait
     * there until `runIn`, which sets them all going at once and says how many milliseconds the
     * last of them takes; `fallIn` puts them in their places without it.
     */
    function muster(list) {
      now();
      for (const { id, route } of list) {
        const e = entries.get(id);
        if (!e || !e.desc || !route || route.length < 2) continue;
        hold(id, route[0]);
        e.hold.until = Infinity;
        if (e.figure) e.figure.face(route[1].x - route[0].x, route[1].y - route[0].y, true);
      }
    }
    function runIn(list, pace = 1) {
      let last = 0;
      for (const { id, route } of list) {
        const e = entries.get(id);
        if (!e || !e.hold || !route || route.length < 2) continue;
        const ms = (380 + 215 * (route.length - 1)) * pace;
        walk(id, route, ms);
        last = Math.max(last, ms);
      }
      return last;
    }
    function fallIn() {
      for (const e of entries.values()) {
        if (!e.hold && !(e.glide && e.glide.path)) continue;
        e.hold = e.glide = null;
        if (e.target) e.pos = e.target.clone();
        if (e.figure) e.figure.arrive();
      }
    }

    /** How long a walk of `steps` squares takes this token, if it has legs of its own (null: the app's usual). */
    function walkMs(id, steps) {
      const e = entries.get(id);
      return e && e.figure && e.figure.ready ? NS.boardFigures.paceFor(steps).ms : null;
    }

    // ------------------------------------------------------ combat motion
    /*
     * strike.js's keyframes (D52), in squares rather than pixels (its 64 px
     * cell): `x` along the line to the other creature, `deg` a lean in the
     * screen plane, toward it when positive. Melee winds back and lunges,
     * ranged braces and recoils, a hit flinches away from whoever struck.
     */
    const MOVES = {
      melee: { ms: 420, frames: [[0, 0, 0], [0.42, -0.11, -7], [0.68, 0.34, 14], [1, 0, 0]] },
      draw: { ms: 360, frames: [[0, 0, 0], [0.45, -0.09, -5], [0.62, 0.06, 3], [1, 0, 0]] },
      hurt: { ms: 280, frames: [[0, 0, 0], [0.22, 0.13, 5], [0.55, -0.04, -1.25], [1, 0, 0]] },
      hurtHeavy: { ms: 380, frames: [[0, 0, 0], [0.22, 0.2, 9], [0.55, -0.06, -2.25], [1, 0, 0]] },
    };
    function sample(frames, k) {
      for (let i = 1; i < frames.length; i++) {
        if (k <= frames[i][0]) {
          const a = frames[i - 1], b = frames[i];
          const t = (k - a[0]) / ((b[0] - a[0]) || 1);
          const s = t * t * (3 - 2 * t);
          return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
        }
      }
      return [0, 0];
    }

    /** Apply this frame's strike/flinch offsets; returns the lean, for the caller. */
    function animate(e, azimuth) {
      let tilt = 0, flash = 0;
      const rightX = Math.cos(azimuth), rightZ = -Math.sin(azimuth);
      e.anims = e.anims.filter(a => time < a.t0 + a.ms / 1000);
      for (const a of e.anims) {
        const k = Math.max(0, (time - a.t0) / (a.ms / 1000));
        const [x, deg] = sample(a.move.frames, k);
        e.group.position.x += a.dir.x * x;
        e.group.position.z += a.dir.z * x;
        // Toward screen-right leans clockwise (negative about the view axis).
        const side = Math.sign(a.dir.x * rightX + a.dir.z * rightZ) || 1;
        tilt += -side * deg * (a.rotate === false ? 0 : 1) * Math.PI / 180;
        if (a.flash) flash = Math.max(flash, 1 - k / 0.55);
      }
      const m = e.mesh && e.mesh.material;
      if (m && m.emissive && e.desc && e.desc.sprite) {
        if (flash > 0) { m.emissive.setRGB(1, 0.2, 0.15); m.emissiveIntensity = 0.26 + 0.95 * flash; e.flashing = true; }
        else if (e.flashing) { e.flashing = false; tint(e, e.grey); }
      }
      if (!e.anims.length && e.flashing) { e.flashing = false; tint(e, e.grey); }
      return { tilt };
    }

    const unit = (from, to) => {
      const dx = to.x - from.x, dz = to.z - from.z;
      const l = Math.hypot(dx, dz) || 1;
      return { x: dx / l, z: dz / l };
    };

    /**
     * Play a strike on `id` toward `targetId`: 'melee' (the lunge; `rotate:
     * false` for a bite or a slam) or 'draw' (a ranged shot's brace). Returns
     * its length in ms; the caller waits on a timer, never on a frame.
     */
    function strike(id, targetId, kind, o) {
      const e = entries.get(id), t = entries.get(targetId);
      const move = MOVES[kind] || MOVES.melee;
      if (!e || !t || !e.pos || !t.pos) return 0;
      now();
      if (e.figure && e.figure.ready) {
        e.figure.face(t.pos.x - e.pos.x, t.pos.z - e.pos.z);
        return e.figure.strike(o && o.weapon, kind === 'draw');
      }
      e.anims.push({ move, t0: time, ms: move.ms, dir: unit(e.pos, t.pos), rotate: !(o && o.rotate === false) });
      return move.ms;
    }

    /** The target's flinch, away from `fromId`, with a red flash; its fall (if it died) follows. */
    function hurt(id, fromId, heavy) {
      const e = entries.get(id), f = entries.get(fromId);
      if (!e || !e.pos) return 0;
      const move = heavy ? MOVES.hurtHeavy : MOVES.hurt;
      now();
      const dir = f && f.pos && f !== e ? unit(f.pos, e.pos) : { x: 1, z: 0 };
      e.anims.push({ move, t0: time, ms: move.ms, dir, flash: true });
      if (e.figure) e.figure.hurt(move.ms);
      if (pending.has(id) || e.fallAt === Infinity) { pending.delete(id); if (e.fallAt === Infinity) e.fallAt = time + move.ms / 1000 * 0.7; }
      return move.ms;
    }

    /** Spell-casting, for a token with hands: returns ms until it leaves them (0 for a billboard). */
    function cast(id, to, o) {
      const e = entries.get(id);
      if (!e || !e.figure || !e.pos) return 0;
      if (to) e.figure.face(to.x - e.pos.x, to.z - e.pos.z);
      return e.figure.cast(o && o.colour, !to);
    }
    /**
     * What the player has picked but not done yet, told every frame: `id`
     * holds a spell while `spell` is set (looking toward `at`) and has
     * `weapon` in hand. Everyone else puts a held spell away.
     */
    function intend(id, o) {
      for (const e of entries.values()) {
        if (!e.figure || !e.pos) continue;
        if (e.id !== id || !o || !o.spell) e.figure.drop();
        if (e.id !== id || !o) continue;
        if (o.weapon) e.figure.wield(o.weapon);
        if (o.spell) { e.figure.aim(o.colour); if (o.at) e.figure.face(o.at.x - e.pos.x, o.at.z - e.pos.z); }
      }
    }
    /** The palm a spell leaves from, or null. */
    const palmOf = id => { const e = entries.get(id); return e && e.figure ? e.figure.palm(new THREE.Vector3()) : null; };

    /** Deaths among `ids` wait for a blow (`hurt`) or `release`, at most four seconds. */
    const pending = new Set();
    function expect(ids) {
      now();
      for (const id of ids || []) {
        if (id == null) continue;
        pending.add(id);
        const e = entries.get(id);
        if (!e) continue;
        e.pendingUntil = time + 4;
        if (e.fresh) { e.held = true; e.fresh = false; standing(e, true); }
        if (e.desc && e.desc.dead && e.fallAt !== -Infinity && !(e.fallAt != null && e.fallAt <= time)) { e.fallAt = Infinity; tint(e, false); }
      }
    }
    /** Let every held death (or just `ids`) fall now. */
    function release(ids) {
      now();
      for (const id of ids || [...pending]) {
        pending.delete(id);
        const e = entries.get(id);
        if (e && e.fallAt === Infinity) e.fallAt = time;
        if (e) letGo(e);
      }
    }

    /**
     * True while anything here moves for a reason -- a glide, a held walk, a
     * strike, a flinch, a death waiting for its blow or falling -- as opposed
     * to idle breathing and bobbing, which the render loop may draw at a
     * lower rate (render on demand).
     */
    function busy() {
      now();
      for (const e of entries.values()) {
        if (e.glide || e.hold || e.anims.length || e.flashing || e.fallAt === Infinity || (e.figure && e.figure.busy())) return true;
        if (Number.isFinite(e.fallAt) && time - e.fallAt < 0.5) return true;
      }
      return false;
    }

    function along(pts, total, k) {
      let want = total * k;
      for (let i = 1; i < pts.length; i++) {
        const seg = pts[i].distanceTo(pts[i - 1]);
        if (want <= seg || i === pts.length - 1) return pts[i - 1].clone().lerp(pts[i], seg ? Math.min(1, want / seg) : 1);
        want -= seg;
      }
      return pts[pts.length - 1].clone();
    }

    /** The nearest standing creature on the other side: whom a figure watches while it waits. */
    function nearestFoe(e) {
      let best = null, near = Infinity;
      for (const f of entries.values()) {
        if (!f.pos || !f.desc || f.desc.kind !== 'creature' || f.desc.dead || f.desc.side === e.desc.side) continue;
        const gap = Math.hypot(f.pos.x - e.pos.x, f.pos.z - e.pos.z);
        if (gap < near) { near = gap; best = f; }
      }
      return best;
    }

    // ------------------------------------------------------------- update
    /**
     * One animation frame. `azimuth` is the camera's; every billboard turns
     * to it; `pixels` is how many screen pixels a square takes up, for the
     * figures' ink lines. Returns true while anything is gliding, so the caller knows its
     * DOM overlays have to follow.
     */
    let lastFrame = null;
    function update(dt, azimuth, pixels) {
      now();
      // Figures keep to the wall clock, like the glides, so a swing lands when the app was told.
      const gone = lastFrame == null ? 0 : Math.min(1, time - lastFrame);
      lastFrame = time;
      let moving = false;
      for (const e of entries.values()) {
        const d = e.desc;
        if (!d) continue;
        if (e.hold && time > e.hold.until) e.hold = null;
        if (e.glide) {
          const k = Math.min(1, (time - e.glide.t0) / e.glide.dur);
          const legs = e.figure && e.figure.ready && e.glide.path;
          const s = legs ? NS.boardFigures.along(k) : e.glide.path ? k * k * (3 - 2 * k) : 1 - (1 - k) * (1 - k);
          const was = e.pos;
          e.pos = e.glide.total > 0 ? along(e.glide.pts, e.glide.total, s) : e.glide.pts[e.glide.pts.length - 1].clone();
          if (e.figure && e.glide.path) {
            const dx = e.pos.x - was.x, dz = e.pos.z - was.z;
            e.stepped = Math.hypot(dx, dz);
            if (e.stepped > 1e-3) e.figure.face(dx, dz);
          }
          if (k >= 1) { e.glide = null; e.pos = e.target ? e.target.clone() : e.pos; if (e.figure) e.figure.arrive(); }
          moving = true;
        } else if (!e.hold && e.target && e.pos.distanceTo(e.target) > 1e-3) {
          e.pos = e.target.clone();
        }
        e.group.position.copy(e.pos);
        if (e.figure) {
          if (e.figure.free && !d.dead && !e.glide && !e.hold) { const foe = nearestFoe(e); if (foe) e.figure.face(foe.pos.x - e.pos.x, foe.pos.z - e.pos.z); }
          const s = !d.dead && !e.glide && !e.hold && d.shelter;
          e.figure.shelter(s ? { x: s.x, z: s.y, high: s.high, peek: s.peek && { x: s.peek.x, z: s.peek.y } } : null);
          e.figure.update(gone, e.stepped, pixels); e.stepped = 0;
          const on = e.figure.ready;
          e.mesh.visible = !on; e.ghost.visible = !on && !d.dead;
          e.figure.group.position.set(e.figure.aside.x, d.lift, e.figure.aside.z);
        }
        e.yaw.rotation.y = azimuth;
        const pose = e.anims.length ? animate(e, azimuth) : null;
        e.lift.rotation.z = pose ? pose.tilt : 0;

        // Idle: a flyer bobs (D88's lift is real height here); anything on
        // the ground breathes a little instead, feet planted.
        const bobAmp = d.lift ? (d.hovering ? 0.09 : 0.06) : 0;
        const bob = Math.sin(time * 1.7 + e.phase) * bobAmp;
        e.lift.position.y = d.lift + bob;
        if (d.kind === 'item') {
          e.mesh.rotation.y = time * 1.4;
        } else if (e.mesh && !d.dead && d.kind === 'creature') {
          e.mesh.scale.y = 1 + Math.sin(time * 2.1 + e.phase) * 0.012;
        }
        // The fallen lie back on their square, grey (the dead look) -- a
        // short topple once the killing blow has landed.
        let fall = 0;
        if (d.dead && d.kind === 'creature') {
          if (e.fallAt === Infinity && time > (e.pendingUntil || 0)) e.fallAt = time;
          if (e.held && time > e.pendingUntil) letGo(e);
          const k = e.fallAt === Infinity ? 0 : e.fallAt == null || e.fallAt === -Infinity ? 1 : Math.min(1, Math.max(0, (time - e.fallAt) / 0.42));
          fall = k * k * (3 - 2 * k);
          if (k > 0 && !e.grey) tint(e, true);
          if (k > 0 && e.figure) e.figure.die(false);
        }
        e.lift.rotation.x = -1.05 * fall;

        if (e.sel.visible) e.sel.material.opacity = 0.65 + 0.3 * Math.sin(time * 4);
        if (e.ring && d.ring === 'active') e.ring.material.opacity = 0.7 + 0.28 * Math.sin(time * 3.2);

        if (e.uv && d.sprite) {
          const probe = VM.frameUv(d.sprite, d.state, 0);
          const frame = probe.frames > 1 ? Math.floor((time / VM.loopSeconds(probe.frames)) * probe.frames + e.phase) % probe.frames : 0;
          // `d.mirrored` is the creature's own facing in grid terms; the
          // camera's right vector is (cos az, 0, -sin az), so re-read it here.
          const mirrored = VM.mirrorFor(d.mirrored ? 'left' : 'right', 'right', Math.cos(azimuth));
          if (frame !== e.frame || e.mirrored !== mirrored || !e.uvSet) {
            const f = VM.frameUv(d.sprite, d.state, frame);
            const a = mirrored ? f.u1 : f.u0, b = mirrored ? f.u0 : f.u1;
            // PlaneGeometry order: top-left, top-right, bottom-left, bottom-right.
            e.uv.setXY(0, a, f.v1); e.uv.setXY(1, b, f.v1); e.uv.setXY(2, a, f.v0); e.uv.setXY(3, b, f.v0);
            e.uv.needsUpdate = true;
            e.frame = frame; e.mirrored = mirrored; e.uvSet = true;
          }
        }
      }
      return moving;
    }

    // ---------------------------------------------------------- queries
    /** Where the DOM plate and badges anchor: the feet (with lift, without bob) and the top of the frame. */
    function anchorOf(id) {
      const e = entries.get(id);
      if (!e || !e.desc) return null;
      const feet = e.pos.clone();
      feet.y += e.desc.lift;
      const standing = e.desc.dead && e.desc.kind === 'creature' ? 0.45 : 1;
      return { feet, head: feet.clone().setY(feet.y + e.height * standing), halfW: e.halfW, kind: e.desc.kind };
    }

    /** The image's alpha at a hit, so a tap on a sprite's empty corner falls through to the ground. */
    function opaqueAt(file, uv) {
      const t = textures.get(file);
      const img = t && t.image;
      if (!img || !img.width) return true;
      let a = alphaMaps.get(file);
      if (!a) {
        try {
          const c = document.createElement('canvas');
          c.width = img.width; c.height = img.height;
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          a = { w: img.width, h: img.height, data: g.getImageData(0, 0, img.width, img.height).data };
        } catch (err) { a = { w: 0 }; }
        alphaMaps.set(file, a);
      }
      if (!a.w) return true;
      const x = Math.min(a.w - 1, Math.max(0, Math.floor(uv.x * a.w)));
      const y = Math.min(a.h - 1, Math.max(0, Math.floor((1 - uv.y) * a.h)));
      return a.data[(y * a.w + x) * 4 + 3] > 60;
    }

    /** The token id under a ray, nearest first, skipping transparent sprite pixels. */
    function pick(raycaster) {
      const meshes = [];
      for (const e of entries.values()) if (e.mesh) meshes.push(e.mesh);
      for (const hit of raycaster.intersectObjects(meshes, false)) {
        const e = entries.get(hit.object.userData.tokenId);
        if (!e) continue;
        if (e.figure && e.figure.ready) { if (hit.uv && (hit.uv.x < 0.2 || hit.uv.x > 0.8 || hit.uv.y > (e.desc && e.desc.dead ? 0.35 : 0.9))) continue; }
        else if (e.file && hit.uv && !opaqueAt(e.file, hit.uv)) continue;
        return e.id;
      }
      return null;
    }

    function dispose() {
      for (const e of entries.values()) disposeEntry(e);
      entries.clear();
      if (root.parent) root.parent.remove(root);
    }

    return { root, entries, sync, update, busy, hold, walk, muster, runIn, fallIn, walkMs, strike, cast, intend, palmOf, hurt, expect, release, anchorOf, pick, dispose, textures };
  }

  NS.createTokenLayer = createTokenLayer;
})();

;
// --- board3d/figures/sculpt.js
/**
 * A small sculpting kit for hand-built 3D figures (three.js r128, no loaders,
 * no downloads): closed lofts for bodies and limbs, thin sheets for plate and
 * cloth, tapered locks for hair. `finish()` merges everything into one mesh
 * per material plus one inked outline, so a whole figure is about ten draw
 * calls.
 *
 * The look is the painted sprites': each material is a matcap (a painted
 * sphere, lit from the upper left like the art), the ink line is an inverted
 * hull, and contact shadow is baked into vertex colours by `bakeOcclusion`.
 *
 * Units are metres; Y is up, a figure faces +Z and its right hand is at -X.
 * Every piece is a closed solid, so winding is fixed by the sign of its
 * volume -- no piece can end up inside out.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  /** Axes for a piece: local Y along `y`, local Z as near `zHint` as it can be. */
  function frame(origin, y, zHint) {
    const yy = y.clone().normalize();
    const xx = new THREE.Vector3().crossVectors(yy, zHint).normalize();
    const zz = new THREE.Vector3().crossVectors(xx, yy);
    return new THREE.Matrix4().makeBasis(xx, yy, zz).setPosition(origin);
  }

  /** Catmull-Rom through rows of numbers; t runs 0..1 over the whole table. */
  function interp(rows, t) {
    const n = rows.length - 1;
    const x = clamp(t, 0, 1) * n;
    const i = Math.min(n - 1, Math.floor(x)), f = x - i;
    const a = rows[Math.max(0, i - 1)], b = rows[i], c = rows[i + 1], d = rows[Math.min(n, i + 2)];
    return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f
      + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f
      + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f * f * f));
  }

  const spow = (x, p) => Math.sign(x) * Math.pow(Math.abs(x), p);

  /**
   * A point on a loft. Rows are [y, halfWidth, front, back, offsetX, offsetZ];
   * theta 0 faces +Z and grows toward +X. `n` squares the section off (2 is
   * an ellipse, 1 a diamond); `ridge` raises a keel down the front.
   */
  function loftPoint(rows, theta, t, o = {}) {
    const [y, rx, zf, zb, ox = 0, oz = 0] = interp(rows, t);
    const p = 2 / (o.n || 2), s = Math.sin(theta), c = Math.cos(theta);
    const keel = o.ridge ? o.ridge * Math.max(0, 1 - Math.abs(theta) / (o.ridgeWidth || 0.8)) : 0;
    return V(ox + Math.max(0, rx) * spow(s, p), y, oz + (c > 0 ? Math.max(0, zf) : Math.max(0, zb)) * spow(c, p) + keel);
  }

  class Sculpt {
    constructor() { this.parts = []; }

    /** Add triangles: `pts` positions, `tris` index triples, `uv` one pair per point. */
    push(mat, pts, tris, uv, o = {}) {
      if (o.m) for (const p of pts) p.applyMatrix4(o.m);
      let vol = 0;
      const n = new THREE.Vector3();
      for (const [a, b, c] of tris) vol += n.crossVectors(pts[b], pts[c]).dot(pts[a]);
      if (vol < 0) tris = tris.map(([a, b, c]) => [a, c, b]);
      this.parts.push({ mat, pts, tris, uv, crease: Math.cos((o.crease == null ? 38 : o.crease) * Math.PI / 180), tint: o.tint || null, ink: o.ink !== false, inkTaper: o.inkTaper || null, px: o.px || null, posed: o.posed || null });
    }

    /** Rings of equal length joined into a tube; `flat` ends are capped to their centre. */
    rings(mat, rings, o = {}) {
      const nu = rings[0].length, nv = rings.length;
      const pts = [], uv = [], tris = [], mean = a => a.reduce((s, v) => s.map((q, i) => q + v[i] / a.length), a[0].map(() => 0));
      // `posed` is a second set of rings to bend into; `px` a texture place for every ring point.
      const posed = o.posed && o.posed.flat(), px = Array.isArray(o.px) && o.px.flat();
      rings.forEach((r, j) => r.forEach((p, i) => { pts.push(p); uv.push(o.uv ? o.uv(p, i / nu, j / (nv - 1)) : [i / nu, j / (nv - 1)]); }));
      for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu; i++) {
        const a = j * nu + i, b = j * nu + (i + 1) % nu, c = a + nu, d = b + nu;
        tris.push([a, b, d], [a, d, c]);
      }
      const cap = (j, flip) => {
        const mid = new THREE.Vector3();
        for (const p of rings[j]) mid.add(p);
        mid.multiplyScalar(1 / nu);
        const k = pts.length;
        if (posed) posed.push(V(...mean(o.posed[j].map(p => [p.x, p.y, p.z])))); if (px) px.push(mean(o.px[j]));
        pts.push(mid); uv.push(o.uv ? o.uv(mid, 0.5, j ? 1 : 0) : [0.5, j ? 1 : 0]);
        for (let i = 0; i < nu; i++) { const a = j * nu + i, b = j * nu + (i + 1) % nu; tris.push(flip ? [k, b, a] : [k, a, b]); }
      };
      cap(0, true); cap(nv - 1, false);
      this.push(mat, pts, tris, uv, posed || px ? { ...o, posed, px: px || o.px } : o);
    }

    loft(mat, rows, o = {}) {
      const nu = o.nu || 20, nv = o.nv || Math.max(4, (rows.length - 1) * 2);
      const rings = [];
      for (let j = 0; j <= nv; j++) {
        const r = [];
        for (let i = 0; i < nu; i++) {
          let th = (i / nu) * Math.PI * 2; if (th > Math.PI) th -= Math.PI * 2;
          const p = loftPoint(rows, th, j / nv, o);
          r.push(o.shape ? o.shape(p, th, j / nv) : p);
        }
        rings.push(r);
      }
      this.rings(mat, rings, o);
    }

    /**
     * A thin solid sheet over fn(u, v), both 0..1. `out` is a point the front
     * must face away from (or a direction via `facing`), so thickness always
     * grows inward. `posedFn` is a second surface for the sheet to bend into.
     */
    sheet(mat, fn, o = {}) {
      if (o.posedFn) { const twin = new Sculpt(); twin.sheet(mat, o.posedFn, { ...o, posedFn: null, px: null, trim: null }); o = { ...o, posedFn: null, posed: twin.parts[0].pts }; }
      const nu = o.nu || 18, nv = o.nv || 6, th = o.thick || 0.006, e = 1e-3;
      const outer = [], inner = [];
      for (let j = 0; j <= nv; j++) {
        const a = [], b = [];
        for (let i = 0; i <= nu; i++) {
          const u = i / nu, v = j / nv, p = fn(u, v);
          const du = fn(Math.min(1, u + e), v).sub(fn(Math.max(0, u - e), v));
          const dv = fn(u, Math.min(1, v + e)).sub(fn(u, Math.max(0, v - e)));
          const n = du.cross(dv);
          if (n.lengthSq() < 1e-20) n.copy(p).sub(o.out || V(0, 0, 0));
          n.normalize();
          const ref = o.facing || p.clone().sub(o.out ? o.out : V(0, p.y, 0));
          if (n.dot(ref) < 0) n.negate();
          a.push(p); b.push(p.clone().addScaledVector(n, -th));
        }
        outer.push(a); inner.push(b);
      }
      const pts = [], uv = [], tris = [], w = nu + 1;
      for (const g of [outer, inner]) g.forEach((r, j) => r.forEach((p, i) => { pts.push(p.clone()); uv.push([i / nu, 1 - j / nv]); }));
      const N = w * (nv + 1);
      const quad = (a, b, c, d) => tris.push([a, b, c], [a, c, d]);
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = j * w + i;
        quad(a, a + 1, a + w + 1, a + w);
        quad(N + a, N + a + w, N + a + w + 1, N + a + 1);
      }
      for (let i = 0; i < nu; i++) { quad(i + 1, i, N + i, N + i + 1); const b = nv * w + i; quad(b, b + 1, N + b + 1, N + b); }
      if (!o.round) for (let j = 0; j < nv; j++) { const a = j * w; quad(a, a + w, N + a + w, N + a); const b = j * w + nu; quad(b + w, b, N + b, N + b + w); }
      this.push(mat, pts, tris, uv, o);
      if (o.trim) {
        const g = o.trim === true ? {} : o.trim, line = [];
        const step = (a, b, k, f) => { for (let i = a; i <= b; i++) line.push(f(i / k)); };
        const sides = g.sides || 'bottom';
        if (sides === 'bottom') step(0, nu, nu, u => fn(u, 1));
        else {
          step(0, nu, nu, u => fn(u, 1)); step(1, nv, nv, v => fn(1, 1 - v));
          step(1, nu, nu, u => fn(1 - u, 0)); step(1, nv - 1, nv, v => fn(0, v));
        }
        this.tube(g.mat || 'gold', line, g.r || 0.0055, { m: o.m, closed: sides !== 'bottom', nu: 6 });
      }
    }

    /**
     * Plate wrapped part-way round the local Y axis. `profile` rows are
     * [radius, y]; `at` the angle it is centred on and `half` its half sweep.
     * `point` pulls the lower edge down into a chevron, `ridge` keels it.
     */
    plate(mat, o) {
      const at = o.at || 0, half = o.half, sx = o.sx || 1, sz = o.sz || 1;
      const fn = (u, v) => {
        const d = lerp(-half, half, u), th = at + d;
        const [r0, y0] = interp(o.profile, v);
        const k = Math.max(0, 1 - Math.abs(d) / (o.pointWidth || half));
        const r = Math.max(0, r0) + (o.ridge || 0) * Math.max(0, 1 - Math.abs(d) / 0.7);
        const y = y0 - (o.point || 0) * k * v * v + (o.peak || 0) * k * (1 - v) * (1 - v);
        return V((o.ox || 0) + r * sx * Math.sin(th), y, (o.oz || 0) + r * sz * Math.cos(th));
      };
      this.sheet(mat, fn, { nu: Math.round((o.nu || 20) * 0.75), nv: Math.ceil((o.nv || 5) * 0.7), thick: o.thick || 0.007, trim: o.trim, m: o.m, crease: o.crease, tint: o.tint });
      return fn;
    }

    /**
     * A tube along points. `width`/`thick` scale the section (numbers or
     * functions of 0..1); `out` is the direction the flat side faces, a vector
     * or a function of the point. Hair locks are tubes whose width falls to 0.
     */
    tube(mat, points, r, o = {}) {
      const nu = o.nu || 8;
      const curve = o.smooth ? new THREE.CatmullRomCurve3(points, Boolean(o.closed), 'centripetal') : null;
      const pts = curve ? curve.getPoints(o.nv || points.length * 4) : points.slice();
      if (o.closed && !curve) pts.push(points[0].clone());
      const n = pts.length - 1, val = (f, t) => typeof f === 'function' ? f(t) : f == null ? 1 : f;
      const rings = [];
      let side = null;
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        const T = pts[Math.min(n, j + 1)].clone().sub(pts[Math.max(0, j - 1)]);
        if (o.closed && (j === 0 || j === n)) T.copy(pts[1]).sub(pts[n - 1]);
        T.normalize();
        let S;
        if (o.out) S = new THREE.Vector3().crossVectors(T, typeof o.out === 'function' ? o.out(pts[j]) : o.out);
        else if (side) S = side.clone().addScaledVector(T, -side.dot(T));
        else S = new THREE.Vector3().crossVectors(T, Math.abs(T.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0));
        S.normalize(); side = S;
        const O = new THREE.Vector3().crossVectors(S, T);
        const w = r * val(o.width, t), h = r * val(o.thick, t), ring = [];
        for (let i = 0; i < nu; i++) {
          const a = (i / nu) * Math.PI * 2;
          ring.push(pts[j].clone().addScaledVector(S, Math.cos(a) * w).addScaledVector(O, Math.sin(a) * h));
        }
        rings.push(ring);
      }
      this.rings(mat, rings, o);
    }

    /** Any closed three.js geometry; `uv` maps a local point to texture space. */
    geom(mat, geo, o = {}) {
      const g = geo.index ? geo.toNonIndexed() : geo, a = g.attributes.position, pts = [], uv = [], tris = [];
      for (let i = 0; i < a.count; i++) {
        const p = V(a.getX(i), a.getY(i), a.getZ(i));
        uv.push(o.uv ? o.uv(p) : [0.5, 0.5]); pts.push(p);
        if (i % 3 === 2 && pts[i].distanceTo(pts[i - 1]) > 1e-7 && pts[i].distanceTo(pts[i - 2]) > 1e-7 && pts[i - 1].distanceTo(pts[i - 2]) > 1e-7) tris.push([i - 2, i - 1, i]);
      }
      this.push(mat, pts, tris, uv, o);
      geo.dispose(); if (g !== geo) g.dispose();
    }

    ball(mat, at, r, scale, o = {}) {
      const m = (o.m || new THREE.Matrix4()).clone().multiply(new THREE.Matrix4().makeTranslation(at.x, at.y, at.z));
      if (scale) m.scale(scale);
      this.geom(mat, new THREE.SphereGeometry(r, o.seg || 14, o.rows || 10), { ...o, m });
    }

    box(mat, w, h, d, m, o = {}) { this.geom(mat, new THREE.BoxGeometry(w, h, d), { ...o, m, crease: 20 }); }

    /** Merge into a group: one mesh per material, plus the ink hull. */
    finish(materials, o = {}) {
      const ink = o.ink == null ? 0.0058 : o.ink;
      const key = p => `${Math.round(p.x * 2e4)},${Math.round(p.y * 2e4)},${Math.round(p.z * 2e4)}`;
      const byMat = new Map(), still = { p: [], c: [], at: [], by: [] }, bent = { p: [], c: [], q: [], at: [], by: [] };
      let triangles = 0;
      for (const part of this.parts) {
        const [reach, tone] = (o.inks && o.inks[part.mat]) || [ink, o.inkColour || 0x2d1e1b], lineRgb = new THREE.Color(tone).convertSRGBToLinear();
        const at = new Map(), faces = [];
        const ab = new THREE.Vector3(), ac = new THREE.Vector3();
        for (const t of part.tris) {
          const n = ab.subVectors(part.pts[t[1]], part.pts[t[0]]).cross(ac.subVectors(part.pts[t[2]], part.pts[t[0]])).clone();
          const area = n.length();
          if (area < 1e-12) continue;
          const f = { t, n, u: n.clone().multiplyScalar(1 / area) };
          if (part.posed) { f.n2 = ab.subVectors(part.posed[t[1]], part.posed[t[0]]).cross(ac.subVectors(part.posed[t[2]], part.posed[t[0]])).clone(); f.u2 = f.n2.clone().normalize(); }
          faces.push(f);
          for (const i of t) { const k = key(part.pts[i]); if (!at.has(k)) at.set(k, []); at.get(k).push(f); }
        }
        const out = byMat.get(part.mat) || { p: [], n: [], uv: [], c: [], px: [], q: [], qn: [], at: [], by: [], name: part.mat };
        byMat.set(part.mat, out);
        if (part.posed) out.bends = true;
        const smooth = new Map(), smooth2 = new Map(), px = typeof part.px === 'function' ? part.pts.map(part.px) : part.px, hull = part.posed ? bent : still;
        for (const [k, fs] of at) smooth.set(k, fs.reduce((s, f) => s.add(f.n), new THREE.Vector3()).normalize());
        if (part.posed) for (const [k, fs] of at) smooth2.set(k, fs.reduce((s, f) => s.add(f.n2), new THREE.Vector3()).normalize());
        // `record` tells figure-bake.html which corners each part became.
        if (o.record) o.record.push({ mat: part.mat, from: out.p.length / 3, count: faces.length * 3, dear: part.dear, inkFrom: part.ink ? hull.p.length / 3 : -1 });
        // On a skeleton every point says which bones it follows: `rig` is one bone's name, or shares for each point.
        const one = o.rig && typeof part.rig === 'string' && o.rig.weigh(part.rig), hung = o.rig && part.pts.map((_, i) => one || o.rig.weigh(part.rig[i]));
        for (const f of faces) {
          triangles++;
          for (const i of f.t) {
            const p = part.pts[i], k = key(p), n = new THREE.Vector3();
            for (const g of at.get(k)) if (g.u.dot(f.u) >= part.crease) n.add(g.n);
            n.normalize(); if (part.lit) part.lit(p, n);
            const c = part.tint ? (typeof part.tint === 'function' ? part.tint(p) : part.tint) : [1, 1, 1];
            out.p.push(p.x, p.y, p.z); out.n.push(n.x, n.y, n.z); out.uv.push(...part.uv[i]); out.c.push(...c); out.px.push(...(px ? px[i] : [-1, -1, -1, -1]));
            const p2 = part.posed ? part.posed[i] : p, n2 = part.posed ? new THREE.Vector3() : n;
            if (part.posed) { for (const g of at.get(k)) if (g.u2.dot(f.u2) >= part.crease) n2.add(g.n2); n2.normalize(); }
            out.q.push(p2.x, p2.y, p2.z); out.qn.push(n2.x, n2.y, n2.z);
            if (hung) for (const to of part.ink ? [out, hull] : [out]) { to.at.push(...hung[i][0]); to.by.push(...hung[i][1]); }
            if (part.ink) { const s = smooth.get(k), e = reach * (part.inkTaper ? part.inkTaper(part.uv[i][1], part.uv[i][0]) : 1); hull.p.push(p.x + s.x * e, p.y + s.y * e, p.z + s.z * e); hull.c.push(lineRgb.r, lineRgb.g, lineRgb.b); if (part.posed) { const s2 = smooth2.get(k); bent.q.push(p2.x + s2.x * e, p2.y + s2.y * e, p2.z + s2.z * e); } }
          }
        }
      }
      bakeOcclusion([...byMat.values()], o.occlusion);
      const group = new THREE.Group(), hang = (g, b, look) => {
        if (!o.rig) return new THREE.Mesh(g, look);
        g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(b.at, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(b.by, 4)); look.skinning = true;
        const m = new THREE.SkinnedMesh(g, look); m.bindMode = 'detached'; m.bind(o.rig.skeleton, new THREE.Matrix4()); m.frustumCulled = false; return m;
      };
      for (const [name, b] of byMat) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
        if (b.px.some(v => v >= 0)) g.setAttribute('px', new THREE.Float32BufferAttribute(b.px, 4));
        if (b.bends) {
          g.setAttribute('posed', new THREE.Float32BufferAttribute(b.q, 3));
          g.setAttribute('posedNormal', new THREE.Float32BufferAttribute(b.qn, 3));
        }
        if (!materials[name]) throw new Error(`sculpt: no material "${name}"`);
        const mesh = hang(g, b, materials[name]);
        mesh.name = name;
        group.add(mesh);
      }
      for (const h of [still, bent]) {
        if (!h.p.length) continue;
        const hg = new THREE.BufferGeometry(), look = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
        hg.setAttribute('position', new THREE.Float32BufferAttribute(h.p, 3));
        hg.setAttribute('color', new THREE.Float32BufferAttribute(h.c, 3));
        if (h.q) hg.setAttribute('posed', new THREE.Float32BufferAttribute(h.q, 3));
        const line = hang(hg, h, h.q ? o.bend(look) : look);
        line.name = 'ink';
        group.add(line);
      }
      group.userData = { triangles, drawCalls: group.children.length };
      return group;
    }
  }

  /**
   * Contact shadow, baked per vertex: fill a coarse voxel grid with every
   * surface, then march a fan of short rays through it. Cheap enough to run
   * when the figure is built, and it is what seats one plate under another.
   */
  function bakeOcclusion(buffers, o = {}) {
    const cell = o.cell || 0.016, reach = o.reach || 9, dark = o.dark || [0.36, 0.27, 0.27], gain = o.gain || 1.25;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const b of buffers) for (let i = 0; i < b.p.length; i++) { const a = i % 3; lo[a] = Math.min(lo[a], b.p[i]); hi[a] = Math.max(hi[a], b.p[i]); }
    const dim = lo.map((l, a) => Math.ceil((hi[a] - l) / cell) + 3);
    const vox = new Uint8Array(dim[0] * dim[1] * dim[2]);
    const idx = (x, y, z) => {
      const i = Math.floor((x - lo[0]) / cell) + 1, j = Math.floor((y - lo[1]) / cell) + 1, k = Math.floor((z - lo[2]) / cell) + 1;
      return i < 0 || j < 0 || k < 0 || i >= dim[0] || j >= dim[1] || k >= dim[2] ? -1 : i + dim[0] * (j + dim[1] * k);
    };
    for (const { p } of buffers) for (let i = 0; i < p.length; i += 9) {
      const e = Math.max(Math.hypot(p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]), Math.hypot(p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]));
      const n = Math.max(1, Math.ceil(e / (cell * 0.6)));
      for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) {
        const s = a / n, t = b / n, r = 1 - s - t;
        const k = idx(p[i] * r + p[i + 3] * s + p[i + 6] * t, p[i + 1] * r + p[i + 4] * s + p[i + 7] * t, p[i + 2] * r + p[i + 5] * s + p[i + 8] * t);
        if (k >= 0) vox[k] = 1;
      }
    }
    const dirs = [];
    for (let i = 0; i < 40; i++) { const y = 1 - (i + 0.5) / 20, r = Math.sqrt(1 - y * y), a = i * 2.39996; dirs.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
    const memo = new Map();
    for (const { p, n, c, name } of buffers) for (let i = 0; i < p.length; i += 3) {
      const k = `${Math.round(p[i] * 2e3)},${Math.round(p[i + 1] * 2e3)},${Math.round(p[i + 2] * 2e3)},${Math.round(n[i] * 6)},${Math.round(n[i + 1] * 6)},${Math.round(n[i + 2] * 6)}`;
      let occ = memo.get(k);
      if (occ == null) {
        let sum = 0, all = 0;
        for (const d of dirs) {
          const w = d[0] * n[i] + d[1] * n[i + 1] + d[2] * n[i + 2];
          if (w < 0.15) continue;
          all += w;
          for (let s = 1; s <= reach; s++) {
            const q = s * cell, off = cell * 1.5;
            const h = idx(p[i] + n[i] * off + d[0] * q, p[i + 1] + n[i + 1] * off + d[1] * q, p[i + 2] + n[i + 2] * off + d[2] * q);
            if (h >= 0 && vox[h]) { sum += w * (1 - (s - 1) / reach); break; }
          }
        }
        occ = clamp((sum / all) * gain - 0.08, 0, 1);
        memo.set(k, occ);
      }
      for (let a = 0; a < 3; a++) c[i + a] *= lerp(1, ((o.tones && o.tones[name]) || dark)[a], occ);
    }
  }

  // ------------------------------------------------------------- materials
  function canvasTexture(w, h, paint) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    paint(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 4;
    return t;
  }

  /**
   * A painted sphere. `stops` are [light 0..1, '#rrggbb'] from shadow to
   * highlight; `soft` is how wide each step's edge is (small = cel shaded).
   * `bounce` paints reflected light along the lower right rim.
   */
  function matcap(stops, o = {}) {
    const size = 128, soft = o.soft || 0.05;
    const cols = stops.map(([, hex]) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
    const bounce = o.bounce ? [1, 3, 5].map(i => parseInt(o.bounce.slice(i, i + 2), 16)) : null;
    const L = V(-0.5, 0.62, 0.6).normalize();
    return canvasTexture(size, size, g => {
      const img = g.createImageData(size, size);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        let nx = (x + 0.5) / size * 2 - 1, ny = 1 - (y + 0.5) / size * 2;
        const r = Math.hypot(nx, ny);
        if (r > 0.999) { nx *= 0.999 / r; ny *= 0.999 / r; }
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const t = (nx * L.x + ny * L.y + nz * L.z) * 0.5 + 0.5;
        let c = cols[0].slice();
        for (let i = 1; i < stops.length; i++) {
          const k = clamp((t - stops[i][0]) / soft + 0.5, 0, 1), s = k * k * (3 - 2 * k);
          c = c.map((v, a) => lerp(v, cols[i][a], s));
        }
        if (bounce) { const k = clamp((nx * 0.6 - ny * 0.8 - 0.62) / 0.2, 0, 1) * 0.6; c = c.map((v, a) => lerp(v, bounce[a], k)); }
        const i = (y * size + x) * 4;
        img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    });
  }

  const material = (cap, map) => new THREE.MeshMatcapMaterial({ matcap: cap, map: map || null, vertexColors: true });

  NS.sculpt = { Sculpt, V, frame, interp, loftPoint, lerp, clamp, canvasTexture, matcap, material };
})();

;
// --- board3d/figures/hand.js
/**
 * Gauntlets that hold things, and the arm that carries them.
 *
 * A hand is modelled once, as a right hand: its wrist at the origin, fingers
 * along +Y, the back of the hand to +Z and the thumb to -X. A left hand is the
 * same one mirrored. It is made relaxed, with a bone in every finger joint, so it
 * goes from a fist to an open palm by bending, never by swapping the mesh.
 *
 * Whatever is held sits on a bar across the palm. `solve` works backwards from
 * where that bar has to be to the wrist and the elbow.
 */
(() => {
  const NS = window.Board3D, { V, frame, lerp, clamp } = NS.sculpt;
  const DEG = Math.PI / 180;
  /** The middle of the bar in the palm, and how thick a haft the fingers close on. */
  const BAR = V(0, 0.070, -0.031), HAFT = 0.0145;
  const KNUCKLE = 0.084, ACROSS = [-0.0300, -0.0100, 0.0100, 0.0295], BONES = [[0.034, 0.025, 0.019], [0.037, 0.027, 0.020], [0.035, 0.026, 0.020], [0.029, 0.021, 0.017]];

  /** Fingers as bends at each knuckle, in degrees, and a fan; the thumb as its joints. */
  const SHAPES = {
    rest: { bend: [[20, 30, 18], [26, 34, 20], [32, 36, 22], [36, 38, 24]], fan: 2, thumb: [[-0.032, 0.022, -0.008], [-0.046, 0.050, -0.022], [-0.044, 0.076, -0.032], [-0.038, 0.093, -0.040]] },
    // Cupped, fingers spread, as if round an orange lying in the palm.
    cast: { bend: [[2, 24, 20], [6, 25, 20], [9, 26, 22], [10, 26, 24]], fan: 12, thumb: [[-0.032, 0.020, -0.008], [-0.060, 0.034, -0.026], [-0.076, 0.050, -0.048], [-0.078, 0.062, -0.068]] },
  };

  /** Where two circles in the finger's plane cross, on the side that wraps on round the haft. */
  function hook([y, z], len, [cy, cz], r) {
    const dy = cy - y, dz = cz - z, d = clamp(Math.hypot(dy, dz), Math.abs(len - r) + 1e-5, len + r - 1e-5), a = (len * len - r * r + d * d) / (2 * d), h = Math.sqrt(Math.max(0, len * len - a * a)), uy = dy / Math.hypot(dy, dz), uz = dz / Math.hypot(dy, dz);
    return [y + uy * a - uz * h, z + uz * a + uy * h];
  }
  /** The joints of finger `i`: knuckle to tip. `lean` is the slope of the bar across the palm. */
  function joints(i, shape, lean) {
    const x = ACROSS[i], root = [KNUCKLE - 0.004 * Math.abs(i - 1.2), -0.001], out = [V(x, ...root)];
    if (shape === 'grip') {
      const c = [BAR.y - x * Math.tan(lean), BAR.z], r = HAFT + 0.0108; let p = root;
      for (const len of BONES[i]) { p = hook(p, len, c, r); out.push(V(x * 0.96, ...p)); }
      return out;
    }
    const s = SHAPES[shape], fan = (i - 1.5) * s.fan * DEG; let a = 0;
    BONES[i].forEach((len, j) => { a += s.bend[i][j] * DEG; const q = out[out.length - 1].clone(); out.push(q.add(V(Math.sin(fan) * Math.cos(a) * len, Math.cos(fan) * Math.cos(a) * len, -Math.sin(a) * len))); });
    return out;
  }

  /** The thumb's joints. In a grip it comes round the haft from the other side and lies over the fingers. */
  function thumbs(shape, lean) {
    const c = [BAR.y + 0.030 * Math.tan(lean), BAR.z];
    return shape === 'grip' ? [V(-0.030, 0.020, -0.010), V(-0.041, c[0] - 0.029, c[1] - 0.006), V(-0.034, c[0] - 0.014, c[1] - 0.031), V(-0.014, c[0] + 0.002, c[1] - 0.038)] : SHAPES[shape].thumb.map(p => V(...p));
  }
  /** Where every segment of a hand's fingers runs, [from, to], in the order of sera-rig.js's FINGERS; the thumb is last. */
  const segments = (shape, lean = 0) => [0, 1, 2, 3, 4].flatMap(i => { const j = i < 4 ? joints(i, shape, lean) : thumbs(shape, lean); return [0, 1, 2].map(n => [j[n], j[n + 1]]); });

  /** Models one relaxed gauntlet at the origin. Each part's `rig` names the bone it rides; other shapes come from moving those. */
  /** `glove` dresses it otherwise: { palm, back, fingers: [a material for each joint] }, with no steel. */
  function build(k, glove) {
    const from = k.parts.length, shape = 'rest', on = (bone, make) => { const n = k.parts.length; make(); for (const p of k.parts.slice(n)) p.rig = bone; };
    /** One steel joint of a finger, from `a` to `b`. */
    const bone = (a, b, r0, r1, mat = 'plate') => {
      const up = b.clone().sub(a), L = up.length(), m = frame(a, up, V(0.02, 0.35, 1));
      k.loft(mat, [[-0.003, r0 * 0.94, r0 * 0.94, r0 * 0.94], [0.003, r0, r0 * 1.04, r0], [L * 0.8, r1, r1, r1], [L + 0.002, r1 * 0.80, r1 * 0.80, r1 * 0.80]], { m, n: 2.5, nu: 8, nv: 3 });
    };
    if (glove) { soft(k, glove, on, bone); return; }
    k.loft('leather', [[-0.030, 0.027, 0.018, 0.018], [0.000, 0.028, 0.017, 0.018], [0.030, 0.036, 0.013, 0.018], [0.060, 0.039, 0.012, 0.014], [0.082, 0.038, 0.009, 0.011]], { n: 3, nu: 18, nv: 8 });
    // The steel back, keeled, stepping down to the knuckles.
    k.sheet('plate', (u, v) => { const s = 2 * u - 1, w = lerp(0.034, 0.043, v ** 0.7); return V(s * w, lerp(-0.004, 0.080, v) - 0.004 * s * s, 0.024 - 0.021 * Math.abs(s) ** 2.6 + 0.003 * (1 - Math.abs(s)) - 0.004 * v); }, { nu: 14, nv: 5, thick: 0.004, facing: V(0, 0, 1), crease: 30 });
    k.sheet('plate', (u, v) => { const s = 2 * u - 1; return V(s * 0.0425, lerp(0.068, 0.091, v) - 0.004 * s * s, 0.0245 - 0.017 * Math.abs(s) ** 2.6 - 0.008 * v * v); }, { nu: 14, nv: 3, thick: 0.004, facing: V(0, 0, 1), crease: 30 });
    for (let i = 0; i < 4; i++) {
      const j = joints(i, shape, 0);
      for (let n = 0; n < 3; n++) on(`finger${i}${n}`, () => bone(j[n], j[n + 1], 0.0112 - n * 0.0006, 0.0106 - n * 0.0010));
      k.ball('plate', j[0].clone().add(V(0, 0.001, 0.003)), 0.0120, null, { seg: 7, rows: 5 });
    }
    const thumb = thumbs(shape, 0);
    k.ball('leather', thumb[0].clone().lerp(thumb[1], 0.15), 0.0165, null, { seg: 10, rows: 8 });
    for (let n = 0; n < 3; n++) on(`finger4${n}`, () => bone(thumb[n], thumb[n + 1], 0.0128 - n * 0.0006, 0.0118 - n * 0.0010));
    // Her hands are looked at: figure-bake.js spends more on them than their size would earn.
    for (const p of k.parts.slice(from)) { p.dear = 2.4; if (p.mat === 'plate') p.own = true; }
  }

  /** A bare or gloved hand on the same joints: slimmer, with no plates. */
  function soft(k, glove, on, bone) {
    const slim = glove.slim || 0.86;
    k.loft(glove.palm, [[-0.034, 0.021, 0.016, 0.017], [-0.010, 0.022, 0.015, 0.016], [0.015, 0.030, 0.014, 0.017], [0.045, 0.038, 0.013, 0.015], [0.075, 0.039, 0.011, 0.012], [0.090, 0.034, 0.008, 0.009]], { n: 2.6, nu: 20, nv: 12, crease: 60 });
    for (let i = 0; i < 4; i++) {
      const j = joints(i, 'rest', 0);
      for (let n = 0; n < 3; n++) on(`finger${i}${n}`, () => { const c = slim * 0.0104; bone(j[n], j[n + 1], c * (1 - 0.07 * n), c * (n === 2 ? 0.72 : 0.93 - 0.07 * n), glove.fingers[n]); if (n < 2) k.ball(glove.fingers[n + 1], j[n + 1], c * (0.95 - 0.07 * n), null, { seg: 8, rows: 6 }); });
    }
    const thumb = thumbs('rest', 0);
    k.ball(glove.palm, thumb[0].clone().lerp(thumb[1], 0.15), 0.0150, null, { seg: 10, rows: 8 });
    for (let n = 0; n < 3; n++) on(`finger4${n}`, () => { bone(thumb[n], thumb[n + 1], slim * (0.0130 - n * 0.0010), slim * (n === 2 ? 0.0085 : 0.0118 - n * 0.0010), glove.fingers[n]); if (n < 2) k.ball(glove.fingers[n + 1], thumb[n + 1], slim * (0.0118 - n * 0.001), null, { seg: 8, rows: 6 }); });
  }

  /** The upper arm `a` and forearm `b` that reach from S to W, the elbow on the side of `pole`. */
  function bend(S, W, a, b, pole) {
    const way = W.clone().sub(S), far = way.length(), d = clamp(far, Math.abs(a - b) + 1e-3, (a + b) * 0.998); way.normalize();
    const x = (a * a + d * d - b * b) / (2 * d), side = pole.clone().sub(S); side.addScaledVector(way, -side.dot(way)).normalize();
    return { E: S.clone().addScaledVector(way, x).addScaledVector(side, Math.sqrt(Math.max(0, a * a - x * x))), W: S.clone().addScaledVector(way, d), short: far - d };
  }

  /** How a right hand must turn to hold a bar running along G (towards the thumb) at the end of a forearm running along f. */
  function turnTo(G, f, most = 38) {
    const along = f.dot(G), lean = clamp(Math.asin(clamp(along, -1, 1)), -12 * DEG, most * DEG);
    const Y = f.clone().addScaledVector(G, -along).normalize().multiplyScalar(Math.cos(lean)).addScaledVector(G, Math.sin(lean));
    const X = G.clone().addScaledVector(Y, -Math.sin(lean)).normalize().negate();
    return { lean, m: new THREE.Matrix4().makeBasis(X, Y, new THREE.Vector3().crossVectors(X, Y)) };
  }

  /** The forearm's own directions, for an arm `bend` has bent: along it, the way it folds, and across the two. */
  function forearm(S, r, pole) {
    const f = r.W.clone().sub(r.E).normalize(), way = r.W.clone().sub(S).normalize(), side = pole.clone().sub(S); side.addScaledVector(way, -side.dot(way)).normalize();
    const fold = way.clone().multiplyScalar(f.dot(side)).addScaledVector(side, -f.dot(way)).normalize();
    return { f, fold, across: new THREE.Vector3().crossVectors(f, fold) };
  }
  /** A direction as the wrist sees it, in degrees: `roll` round the forearm from the way the elbow folds, `cock` from square across it to along it. */
  const wristOf = (S, r, pole, G) => { const { f, fold, across } = forearm(S, r, pole); return { roll: Math.atan2(G.dot(across), G.dot(fold)) / DEG, cock: Math.asin(clamp(G.dot(f), -1, 1)) / DEG }; };

  const flip = p => V(-p.x, p.y, p.z), MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);
  /**
   * The arm that puts the bar at `hold.at`, running along `hold.axis`. Returns
   * its joints, the hand's matrix, the slope of the bar in the palm and how far
   * out of reach the place was. With `hold.roll` and `hold.cock` in place of an
   * axis (see `wristOf`) the hand keeps to its forearm, wherever the arm goes.
   */
  function solve(S, a, b, pole, hold, left) {
    if (left) {
      const r = solve(flip(S), a, b, flip(pole), { ...hold, at: flip(hold.at), axis: hold.axis && flip(hold.axis), dir: hold.dir && flip(hold.dir) }, false);
      return { ...r, E: flip(r.E), W: flip(r.W), G: flip(r.G), hand: MIRROR.clone().multiply(r.hand).multiply(MIRROR) };
    }
    let G = hold.axis && hold.axis.clone().normalize(), W = hold.at.clone(), r, t;
    for (let i = 0; i < 24; i++) {
      r = bend(S, W, a, b, pole);
      const f = r.W.clone().sub(r.E).normalize();
      if (hold.roll != null) { const { fold, across } = forearm(S, r, pole), a = hold.roll * DEG, c = hold.cock * DEG; G = fold.multiplyScalar(Math.cos(a) * Math.cos(c)).addScaledVector(across, Math.sin(a) * Math.cos(c)).addScaledVector(f, Math.sin(c)); }
      if (hold.loose && hold.axis && hold.roll == null) { const top = Math.sin(hold.loose * DEG), along = G.dot(f); if (along > top) G.addScaledVector(f, -along).normalize().multiplyScalar(Math.cos(hold.loose * DEG)).addScaledVector(f, top); }
      if (hold.dir) f.lerp(hold.dir.clone().normalize(), 0.5).normalize();
      t = turnTo(G, f, hold.most); W = W.lerp(hold.at.clone().sub(BAR.clone().applyMatrix4(t.m)), 0.6);
    }
    return { E: r.E, W: r.W, short: r.short, lean: t.lean, G, hand: t.m.setPosition(r.W) };
  }
  /** An empty hand: fingers along `dir`, its back turned towards `back`. */
  const free = (W, dir, back) => { const m = frame(W, dir, back); return m; };
  /** Where a held thing goes in the hand: its grip at the origin, its business end along +Y, its striking side along +X. */
  function socket(hand, lean, left, flat) {
    const s = left ? -1 : 1, at = V(s * BAR.x, BAR.y, BAR.z).applyMatrix4(hand), axis = V(-s * Math.cos(lean), Math.sin(lean), 0).transformDirection(hand);
    return frame(at, axis, flat || V(0, 0, s).transformDirection(hand));
  }

  NS.hand = { build, segments, bend, wristOf, solve, free, socket, BAR };
})();

;
// --- board3d/figures/gear.js
/**
 * What a figure can hold. Each thing is modelled on its own, once, with its
 * grip at the origin, its business end along +Y and its striking side along
 * +X, and is hung on a hand by the sockets the figure's pose gives:
 *
 *   NS.gear.equip(figure, { right: 'mace', left: 'shield' })
 *
 * `LOADOUTS` pairs what is held with the stance that suits it. A new weapon is
 * one more entry in ITEMS; nothing about the figure changes.
 */
(() => {
  const NS = window.Board3D, { Sculpt, V, frame, clamp, canvasTexture } = NS.sculpt;
  const TAU = Math.PI * 2, move = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const onX = frame(V(0, 0, 0), V(1, 0, 0), V(0, 0, 1)); // local Y laid along the striking side

  /** A leather-bound grip between two heights. */
  function wrap(k, y0, y1, r) {
    k.loft('leather', [[y0, r * 0.94, r * 0.94, r * 0.94], [y1, r, r, r]], { nu: 12, nv: 2 });
    const n = Math.round((y1 - y0) / 0.021);
    for (let i = 0; i < n; i++) k.tube('leather', Array.from({ length: 10 }, (_, j) => V(Math.sin(j / 10 * TAU) * r, y0 + (i + 0.5) * (y1 - y0) / n, Math.cos(j / 10 * TAU) * r)), 0.003, { closed: true, nu: 5, ink: false });
  }
  /** A turned ring or knob round the haft: rows are [y, radius]. */
  const turned = (k, mat, rows, o = {}) => k.loft(mat, rows.map(([y, r]) => [y, r, r, r]), { nu: 14, crease: 32, ...o });
  /** A flat shape in the plane of the striking side, `thick` through, with bevelled edges. */
  function cut(k, mat, outline, thick, m, bevel = 0.003) {
    const s = new THREE.Shape(); outline.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1, steps: 1 }); g.translate(0, 0, -thick / 2);
    k.geom(mat, g, { m, crease: 24 });
  }
  const blade = (k, rows) => k.loft('blade', rows.map(([y, w, t]) => [y, w, t, t]), { n: 1, nu: 8, nv: 18, crease: 12 });

  /** The shield's handle, in its own space: the hand behind it is put here. It runs square across her forearm, so her wrist stays straight. */
  const HANDLE = { at: V(-0.020, -0.050, 0.041), axis: V(-0.80, 0.05, -0.60).normalize() };

  const ITEMS = {
    longsword(k) {
      wrap(k, -0.062, 0.062, 0.0135);
      k.ball('gold', V(0, -0.082, 0), 0.025, V(1, 1, 0.8), { seg: 14 });
      k.ball('gold', V(0, -0.082, 0.014), 0.013, V(1, 1, 0.8), { seg: 10 });
      k.tube('gold', [V(-0.108, 0.084, 0), V(-0.055, 0.072, 0), V(0, 0.068, 0), V(0.055, 0.072, 0), V(0.108, 0.084, 0)], 0.0125, { smooth: true, nv: 16, nu: 8, width: t => 0.8 + 0.5 * (1 - Math.abs(t * 2 - 1)) });
      for (const s of [-1, 1]) k.ball('gold', V(s * 0.110, 0.085, 0), 0.0165, null, { seg: 10, rows: 8 });
      k.loft('gold', [[0.060, 0.024, 0.016, 0.016], [0.090, 0.026, 0.015, 0.015], [0.122, 0.002, 0.010, 0.010]], { n: 1.5, nu: 12 });
      // A flat diamond section, so its two bevels catch different light.
      blade(k, [[0.080, 0.036, 0.0095], [0.30, 0.033, 0.0090], [0.52, 0.029, 0.0080], [0.65, 0.022, 0.0065], [0.750, 0.0005, 0.0010]]);
    },
    warhammer(k) {
      wrap(k, -0.070, 0.066, 0.0135);
      turned(k, 'gold', [[-0.100, 0.006], [-0.094, 0.018], [-0.078, 0.020], [-0.070, 0.014]]);
      turned(k, 'gold', [[0.062, 0.016], [0.070, 0.021], [0.078, 0.016]]);
      turned(k, 'leather', [[0.074, 0.0125], [0.420, 0.0135]], { nv: 2 });
      for (const s of [1, -1]) cut(k, 'steel', [[0.004, 0.250], [0.014, 0.262], [0.016, 0.420], [0.004, 0.420]], 0.010, s > 0 ? null : new THREE.Matrix4().makeRotationY(Math.PI));
      const head = move(0, 0.450, 0).multiply(onX).multiply(new THREE.Matrix4().makeScale(1.35, 1.35, 1.35));
      k.loft('steel', [[-0.030, 0.024, 0.024, 0.024], [0.030, 0.026, 0.026, 0.026], [0.044, 0.022, 0.022, 0.022], [0.052, 0.034, 0.034, 0.034], [0.092, 0.036, 0.036, 0.036], [0.098, 0.030, 0.030, 0.030]], { m: head, n: 4, nu: 16, crease: 30 });
      k.loft('gold', [[-0.014, 0.0285, 0.0285, 0.0285], [0.014, 0.0295, 0.0295, 0.0295]], { m: head, n: 4, nu: 16, crease: 30 });
      k.loft('blade', [[-0.126, 0.001, 0.001, 0.001], [-0.080, 0.012, 0.012, 0.012], [-0.026, 0.022, 0.022, 0.022]], { m: head, n: 1.4, nu: 8, crease: 20 });
      turned(k, 'blade', [[0.478, 0.018], [0.496, 0.014], [0.560, 0.001]], { n: 1.4, nu: 8, crease: 20 });
    },
    greatsword(k) {
      wrap(k, -0.232, 0.066, 0.0140);
      k.ball('gold', V(0, -0.256, 0), 0.029, V(1, 1, 0.8), { seg: 14 });
      k.ball('gold', V(0, -0.256, 0.016), 0.015, V(1, 1, 0.8), { seg: 10 });
      turned(k, 'gold', [[-0.088, 0.015], [-0.080, 0.0185], [-0.072, 0.015]]);
      k.tube('gold', [V(-0.158, 0.110, 0), V(-0.080, 0.084, 0), V(0, 0.076, 0), V(0.080, 0.084, 0), V(0.158, 0.110, 0)], 0.0145, { smooth: true, nv: 18, nu: 8, width: t => 0.75 + 0.6 * (1 - Math.abs(t * 2 - 1)) });
      for (const s of [-1, 1]) k.ball('gold', V(s * 0.160, 0.111, 0), 0.0195, null, { seg: 10, rows: 8 });
      k.loft('gold', [[0.064, 0.030, 0.020, 0.020], [0.104, 0.034, 0.019, 0.019], [0.158, 0.002, 0.012, 0.012]], { n: 1.5, nu: 12 });
      blade(k, [[0.088, 0.046, 0.0120], [0.40, 0.044, 0.0115], [0.75, 0.040, 0.0105], [0.98, 0.033, 0.0085], [1.130, 0.0005, 0.0010]]);
    },
    maul(k) {
      wrap(k, -0.240, 0.070, 0.0143);
      turned(k, 'gold', [[-0.272, 0.008], [-0.264, 0.020], [-0.246, 0.023], [-0.236, 0.015]]);
      turned(k, 'leather', [[0.066, 0.0145], [0.560, 0.0160]], { nv: 2 });
      turned(k, 'gold', [[0.066, 0.017], [0.076, 0.022], [0.086, 0.017]]);
      turned(k, 'gold', [[0.430, 0.017], [0.444, 0.025], [0.500, 0.028], [0.510, 0.020]]);
      const head = move(0, 0.575, 0).multiply(onX), end = [[0.052, 0.058], [0.062, 0.070], [0.128, 0.074], [0.140, 0.062]];
      k.loft('steel', [[-0.070, 0.054, 0.054, 0.054], [0.070, 0.054, 0.054, 0.054]], { m: head, n: 4.5, nu: 24, nv: 4, crease: 30 });
      for (const s of [1, -1]) k.loft('steel', end.map(([y, r]) => [y, r, r, r]), { m: s > 0 ? head : head.clone().multiply(new THREE.Matrix4().makeRotationX(Math.PI)), n: 4.5, nu: 24, crease: 30 });
      k.loft('gold', [[-0.018, 0.0585, 0.0585, 0.0585], [0.018, 0.0585, 0.0585, 0.0585]], { m: head, n: 4.5, nu: 24, crease: 30 });
      turned(k, 'gold', [[0.620, 0.022], [0.640, 0.024], [0.652, 0.010], [0.660, 0.001]]);
    },
    /** The shield's origin is the middle of its face, +Y out of it; it hangs on the arm by its own socket. */
    shield(k) {
      const R = 0.358, lathe = pts => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), 56), dome = r => 0.055 * (1 - (r / R) * (r / R)), face = [], ring = 9;
      for (let i = 0; i <= ring; i++) face.push([R * 0.93 * i / ring, dome(R * 0.93 * i / ring)]);
      for (let i = ring; i >= 0; i--) face.push([R * 0.93 * i / ring, dome(R * 0.93 * i / ring) - 0.010]);
      k.geom('shield', lathe(face), { uv: p => NS.seraArmour.shieldUv(p, R), ink: false });
      k.geom('leather', lathe(face.map(([r, h]) => [r, h - 0.012])), { ink: false });
      k.geom('gold', lathe([[R * 0.885, 0.010], [R * 0.895, 0.026], [R * 0.980, 0.014], [R, 0.004], [R * 0.99, -0.008], [R * 0.90, -0.008], [R * 0.885, 0.010]]), { crease: 30 });
      for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; k.ball('gold', V(Math.sin(a) * R * 0.94, 0.017, Math.cos(a) * R * 0.94), 0.0078, null, { seg: 8, rows: 6 }); }
      k.geom('gold', lathe([[0, 0.092], [0.022, 0.089], [0.043, 0.080], [0.058, 0.066], [0.064, 0.054], [0.074, 0.051], [0.074, 0.040], [0, 0.036]]), { crease: 30 });
      // Behind: a handle for the fist and a strap for the forearm.
      const { at, axis } = HANDLE, on = (t, y) => at.clone().addScaledVector(axis, t).setY(y);
      k.tube('leather', [on(-0.098, 0.030), on(-0.088, -0.020), on(-0.062, at.y - 0.003), on(0, at.y), on(0.062, at.y + 0.003), on(0.088, -0.020), on(0.098, 0.030)], 0.0132, { smooth: true, nv: 24, nu: 9 });
      const arm = V(0.036, 0, -0.084), side = V(0.80, 0, 0.60);
      k.tube('leather', [[-0.086, 0.026], [-0.080, -0.090], [-0.050, -0.172], [0, -0.194], [0.050, -0.172], [0.080, -0.090], [0.086, 0.026]].map(([t, y]) => arm.clone().addScaledVector(side, t).setY(y)), 0.021, { smooth: true, nv: 30, thick: 0.22, out: p => p.clone().sub(arm).add(V(0, 0.10, 0)) });
    },
  };

  /** What each hand may take, and what to call it. Mace, staff, dagger and the kite shield are in hero-gear.js. */
  const MAIN = { longsword: 'Sword', mace: 'Mace', warhammer: 'Hammer', dagger: 'Dagger', greatsword: 'Greatsword', maul: 'Maul', staff: 'Staff', spell: 'Spell', none: 'Empty' };
  const OFF = { shield: 'Round shield', sunshield: 'Kite shield', longsword: 'Sword', mace: 'Mace', warhammer: 'Hammer', dagger: 'Dagger', spell: 'Spell', none: 'Empty' };
  const light = n => ['longsword', 'mace', 'warhammer', 'dagger', 'handaxe'].includes(n), shoots = n => (NS.shots && NS.shots.pairOf(n)), guard = n => /shield$/.test(n || '');
  /** Whether the off hand can take a thing beside what is in the main one. */
  const goes = (right, left) => (['greatsword', 'maul'].includes(right) || shoots(right) ? left === 'none' : right === 'staff' ? ['spell', 'none'].includes(left) : right === 'spell' ? guard(left) || left === 'none' : right === 'none' ? guard(left) || left === 'none' : true);
  /** The two together, with the stance that suits them. A second dagger is held the other way up. */
  function pair(right, left, colour) {
    const has = n => (n && n !== 'none' ? n : undefined), R = has(right), L = has(left); if (shoots(R)) return { right: undefined, left: undefined, ...shoots(R), colour }; // a bow is asked for as the main thing, though the left hand holds it
    const pose = !R && !L ? 'rest' : ['greatsword', 'maul'].includes(R) ? 'heft' : R === 'staff' ? 'staff' : R === 'spell' ? 'bless' : L === 'spell' ? 'cast' : light(L) ? (L === 'dagger' ? 'reverse' : 'dual') : 'lunge';
    return { pose, right: R, left: L, colour };
  }

  /** What goes with what. `pose` is a stance in sera-rig.js. */
  const named = (label, ...what) => ({ label, ...pair(...what) }), LOADOUTS = {
    sword: named('Sword', 'longsword', 'shield'), mace: named('Mace', 'mace', 'shield'), hammer: named('Hammer', 'warhammer', 'shield'), dagger: named('Dagger', 'dagger', 'shield'),
    greatsword: named('Greatsword', 'greatsword'), maul: named('Maul', 'maul'), staff: named('Staff', 'staff', 'spell'),
    swords: named('Two swords', 'longsword', 'longsword'), daggers: named('Daggers', 'dagger', 'dagger'),
    spell: named('Spell', 'longsword', 'spell'), cleric: named('Cleric', 'spell', 'shield', 0xffd27a), none: named('Empty hands'),
  };

  let glow = null;
  /** A spell gathering in an open palm: light only, so it needs no model. */
  function spell(colour = 0x7fc4ff) {
    glow = glow || canvasTexture(128, 128, g => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); for (const [t, a] of [[0, 1], [0.16, 0.95], [0.30, 0.42], [0.60, 0.12], [1, 0]]) r.addColorStop(t, `rgba(255,255,255,${a})`); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
    const group = new THREE.Group(), light = (size, hex, a) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: new THREE.Color(hex).convertSRGBToLinear(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: a })); s.scale.setScalar(size); group.add(s); };
    light(0.42, colour, 0.60); light(0.13, 0xffffff, 0.95);
    for (const [r, x, z] of [[0.074, 1.2, 0.3], [0.092, 1.9, -0.5]]) { const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0022, 6, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xd8f0ff), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.9 })); m.rotation.set(x, 0, z); group.add(m); }
    group.name = 'gear:spell';
    return group;
  }

  /** One item as its own small mesh. `materials` are the figure's. */
  function model(name, materials, o = {}) {
    const k = new Sculpt(); ITEMS[name](k);
    const g = k.finish(materials, o); g.name = `gear:${name}`;
    return g;
  }

  /** Which socket a thing hangs on: a shield on the forearm, a spell above the palm, the rest in the fist. */
  const hook = (name, side) => (/shield$/.test(name) ? 'shield' : name === 'spell' ? 'palm' : name === 'quiver' ? 'belt' : side);
  /** Puts things in a figure's hands, taking away what was there. `figure.userData.sockets` says where they go. */
  function equip(figure, load, make) {
    for (const g of figure.children.filter(c => c.userData.held)) figure.remove(g);
    const held = {};
    for (const side of ['right', 'left', 'belt']) {
      const name = load[side], at = name && figure.userData.sockets[hook(name, side)]; if (!at) continue;
      const g = name === 'spell' ? spell(load.colour) : make(name); g.userData = { ...g.userData, held: true };
      g.matrixAutoUpdate = false; g.matrix = at; g.matrixWorldNeedsUpdate = true; // the socket itself, so it goes where her hand goes
      figure.add(g); held[name] = g;
    }
    if (NS.shots) NS.shots.dress(figure, load, make, held);
    return figure;
  }

  NS.gear = { ITEMS, HANDLE, MAIN, OFF, goes, pair, LOADOUTS, model, equip, spell, hook };
})();

;
// --- board3d/figures/shot-gear.js
/**
 * What shoots and what is thrown: more entries for gear.js, made the same way (grip at the origin), and the
 * parts of them that move.
 *
 * A bow is held upright in the left fist and shoots along +X. A crossbow lies along +Y, its trigger hand at the
 * origin and its bolt on top, towards +X; a hand crossbow is held by a grip along Y and shoots along +X. A javelin
 * points along -Y, because a hand that throws overarm holds it the other way up.
 *
 * Strings, and the arrow on one, are not part of any model: `dress` hangs them between the hands and sets them
 * anew every frame from the skeleton's `shot`, [whether an arrow is there, how far it is on the string].
 */
(() => {
  const NS = window.Board3D, { V, lerp, clamp } = NS.sculpt, { ITEMS } = NS.gear, TAU = Math.PI * 2, FLEX = 0.45;
  const turned = (k, mat, rows, o = {}) => k.loft(mat, rows.map(([y, r]) => [y, r, r, r]), { nu: 14, crease: 32, ...o });
  const wound = (k, y0, y1, r, mat = 'leather') => { turned(k, mat, [[y0, r * 0.94], [y1, r]], { nv: 2 }); const n = Math.round((y1 - y0) / 0.020); for (let i = 0; i < n; i++) k.tube(mat, Array.from({ length: 10 }, (_, j) => V(Math.sin(j / 10 * TAU) * r, y0 + (i + 0.5) * (y1 - y0) / n, Math.cos(j / 10 * TAU) * r)), 0.0028, { closed: true, nu: 5, ink: false }); };
  const flat = (k, mat, outline, thick, m) => { const s = new THREE.Shape(); outline.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 1, steps: 1 }); g.translate(0, 0, -thick / 2); k.geom(mat, g, { m, crease: 24, ink: false }); };
  /** The same model lying along +X instead of +Y. */
  const LAID = new THREE.Matrix4().makeRotationZ(-Math.PI / 2);

  // ---------------------------------------------------------------- bows
  /** Both limbs from their shape, [back, up] from the grip out to the nock, and how thick they are there. */
  function bow(k, limb, thick, trim) {
    wound(k, -0.052, 0.050, 0.0138);
    for (const s of [1, -1]) {
      const pts = limb.map(([x, y]) => V(x, y * s, 0));
      k.tube('wood', pts, thick, { smooth: true, nv: 26, nu: 8, out: V(1, 0, 0), width: t => lerp(1.25, 0.42, t ** 1.2), thick: t => lerp(0.95, 0.34, t) });
      const [x, y] = limb[limb.length - 1]; k.ball(trim, V(x, y * s, 0), 0.0095, V(1, 1.5, 1), { seg: 8, rows: 6 });
      turned(k, trim, [[s * 0.054, 0.0145], [s * 0.062, 0.0185], [s * 0.074, 0.0175], [s * 0.080, 0.0140]]);
      const [bx, by] = limb[3]; k.ball('leather', V(bx, by * s, 0), thick * 0.86, V(0.9, 1.6, 0.9), { seg: 9, rows: 7 });
    }
  }
  const SHORT = [[0, 0.045], [0.006, 0.120], [-0.010, 0.220], [-0.052, 0.330], [-0.112, 0.430], [-0.138, 0.505], [-0.118, 0.565]];
  const LONG = [[0, 0.045], [0.004, 0.160], [-0.008, 0.310], [-0.038, 0.460], [-0.086, 0.600], [-0.142, 0.725], [-0.158, 0.775]];
  ITEMS.shortbow = k => bow(k, SHORT, 0.0165, 'gold');
  ITEMS.longbow = k => bow(k, LONG, 0.0175, 'steel');

  // ----------------------------------------------------------- crossbows
  /** The bow across the front of one: `y` along the stock, `half` its width, swept back by `back`. */
  const prod = (k, mat, y, half, back, r, x = 0.022) => k.tube(mat, [-1, -0.72, -0.38, 0, 0.38, 0.72, 1].map(z => V(x, y - back * z * z, z * half)), r, { smooth: true, nv: 28, nu: 8, out: V(0, 1, 0), width: t => 1.35 - 0.95 * Math.abs(t * 2 - 1) ** 1.6, thick: t => 0.95 - 0.5 * Math.abs(t * 2 - 1) });
  /** Stock, trigger, nut and bindings of a two-handed crossbow. */
  function stock(k, long, wide, metal) {
    k.loft('wood', [[-0.300, 0.017, 0.040, 0.040], [-0.285, 0.020, 0.047, 0.047], [-0.210, 0.019, 0.036, 0.036], [-0.110, 0.016, 0.022, 0.022], [-0.040, 0.0140, 0.0150, 0.0150], [0.045, 0.0140, 0.0150, 0.0150], [0.090, 0.022, 0.026, 0.026], [0.200, 0.023, 0.026, 0.026], [long - 0.02, 0.020, 0.022, 0.022], [long, 0.014, 0.016, 0.016]].map(([y, w, a, b]) => [y, w * wide, a, b]), { n: 3.2, nu: 16, nv: 26, crease: 40, m: new THREE.Matrix4().makeRotationY(Math.PI / 2) });
    k.box(metal, 0.007, 0.110, 0.026, new THREE.Matrix4().makeTranslation(0.024, 0.150, 0));                 // the plate the nut turns in
    k.loft(metal, [[-0.013, 0.012, 0.012, 0.012], [0.013, 0.012, 0.012, 0.012]], { m: new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0.030, 0.130, 0), nu: 12, crease: 30 });
    k.tube(metal, [V(-0.020, 0.105, 0), V(-0.040, 0.070, 0), V(-0.044, 0.020, 0), V(-0.036, -0.045, 0)], 0.0050, { smooth: true, nv: 14, nu: 6 });   // the long trigger under the grip
    k.tube(metal, [V(0.012, long, -0.030), V(0.014, long + 0.060, -0.034), V(0.014, long + 0.072, 0), V(0.014, long + 0.060, 0.034), V(0.012, long, 0.030)], 0.0055, { smooth: true, nv: 22, nu: 6 });   // stirrup
    for (const s of [-1, 1]) k.tube('leather', [V(0.036, long - 0.052, s * 0.004), V(0.022, long - 0.012, s * 0.034), V(-0.020, long - 0.044, s * 0.016), V(0.018, long - 0.078, s * 0.030)], 0.0065, { smooth: true, closed: true, nv: 20, nu: 6 });
    k.box(metal, 0.006, 0.020, 0.034 * wide, new THREE.Matrix4().makeTranslation(0.026, -0.232, 0));
  }
  ITEMS.crossbow = k => { stock(k, 0.400, 1, 'gold'); prod(k, 'wood', 0.372, 0.300, 0.075, 0.0150); for (const s of [-1, 1]) k.ball('gold', V(0.022, 0.297, s * 0.300), 0.0105, null, { seg: 8, rows: 6 }); };
  ITEMS.heavycrossbow = k => {
    stock(k, 0.440, 1.28, 'steel'); prod(k, 'steel', 0.412, 0.360, 0.085, 0.0185); for (const s of [-1, 1]) k.ball('steel', V(0.022, 0.327, s * 0.360), 0.0130, null, { seg: 8, rows: 6 });
    for (const y of [-0.180, 0.225, 0.330]) k.box('steel', 0.052, 0.014, 0.056, new THREE.Matrix4().makeTranslation(0.000, y, 0));
  };
  ITEMS.handcrossbow = k => {
    wound(k, -0.058, 0.044, 0.0140); turned(k, 'gold', [[-0.080, 0.006], [-0.074, 0.018], [-0.062, 0.019], [-0.056, 0.014]]);
    k.loft('wood', [[-0.060, 0.010, 0.012, 0.012], [-0.045, 0.017, 0.020, 0.020], [0.070, 0.016, 0.018, 0.018], [0.200, 0.013, 0.014, 0.014], [0.215, 0.008, 0.009, 0.009]], { m: new THREE.Matrix4().makeTranslation(0, 0.066, 0).multiply(LAID), n: 3, nu: 14, nv: 16, crease: 40 });
    k.tube('steel', [-1, -0.7, -0.36, 0, 0.36, 0.7, 1].map(z => V(0.188 - 0.052 * z * z, 0.076, z * 0.150)), 0.0095, { smooth: true, nv: 24, nu: 8, out: V(1, 0, 0), width: t => 1.3 - 0.8 * Math.abs(t * 2 - 1) ** 1.6, thick: 0.75 });
    for (const s of [-1, 1]) k.ball('gold', V(0.136, 0.076, s * 0.150), 0.0075, null, { seg: 8, rows: 6 });
    k.box('gold', 0.060, 0.006, 0.022, new THREE.Matrix4().makeTranslation(0.040, 0.084, 0)); k.tube('gold', [V(0.030, 0.050, 0), V(0.040, 0.030, 0), V(0.032, 0.012, 0)], 0.0042, { smooth: true, nv: 10, nu: 6 });
  };

  // ------------------------------------------------------------ firearms
  /** The lock on the side of one: the plate, the cock with its flint, the pan's lid. */
  function lock(k, at, s = 1) {
    k.box('steel', 0.022 * s, 0.092 * s, 0.006, new THREE.Matrix4().makeTranslation(at.x, at.y, at.z));
    k.tube('steel', [V(at.x, at.y - 0.026 * s, at.z + 0.005), V(at.x + 0.022 * s, at.y - 0.040 * s, at.z + 0.006), V(at.x + 0.044 * s, at.y - 0.022 * s, at.z + 0.006), V(at.x + 0.046 * s, at.y + 0.002, at.z + 0.006)], 0.0052 * s, { smooth: true, nv: 14, nu: 6 });
    k.box('gold', 0.030 * s, 0.008 * s, 0.014, new THREE.Matrix4().makeRotationZ(0.35).setPosition(at.x + 0.026 * s, at.y + 0.028 * s, at.z + 0.004));
  }
  ITEMS.musket = k => {
    k.loft('wood', [[-0.330, 0.018, 0.046, 0.046], [-0.316, 0.022, 0.054, 0.054], [-0.210, 0.020, 0.038, 0.038], [-0.100, 0.0165, 0.022, 0.022], [-0.040, 0.0145, 0.0155, 0.0155], [0.050, 0.0150, 0.0165, 0.0165], [0.100, 0.021, 0.024, 0.024], [0.300, 0.0195, 0.021, 0.021], [0.560, 0.015, 0.016, 0.016], [0.575, 0.010, 0.011, 0.011]], { n: 3, nu: 16, nv: 26, crease: 40 });
    turned(k, 'steel', [[0.060, 0.0165], [0.090, 0.0170], [0.420, 0.0135], [0.740, 0.0118], [0.752, 0.0155], [0.770, 0.0160], [0.780, 0.0125]], { m: new THREE.Matrix4().makeTranslation(0.026, 0, 0) });
    for (const y of [0.250, 0.400, 0.540]) turned(k, 'gold', [[y - 0.010, 0.0255], [y + 0.010, 0.0250]], { m: new THREE.Matrix4().makeTranslation(0.010, 0, 0), nv: 2 });
    k.tube('gold', [V(-0.016, 0.075, 0), V(-0.044, 0.050, 0), V(-0.044, 0.000, 0), V(-0.018, -0.024, 0)], 0.0045, { smooth: true, nv: 16, nu: 6 });
    lock(k, V(0.012, 0.080, 0.022)); k.box('gold', 0.090, 0.008, 0.030, new THREE.Matrix4().makeTranslation(-0.004, -0.330, 0));
  };
  ITEMS.pistol = k => {
    wound(k, -0.050, 0.040, 0.0145); turned(k, 'gold', [[-0.082, 0.008], [-0.074, 0.021], [-0.060, 0.022], [-0.050, 0.015]]);
    k.loft('wood', [[-0.050, 0.012, 0.014, 0.014], [-0.030, 0.019, 0.022, 0.022], [0.090, 0.016, 0.018, 0.018], [0.210, 0.012, 0.013, 0.013], [0.222, 0.008, 0.009, 0.009]], { m: new THREE.Matrix4().makeTranslation(0, 0.062, 0).multiply(LAID), n: 3, nu: 14, nv: 16, crease: 40 });
    turned(k, 'steel', [[-0.010, 0.0145], [0.120, 0.0130], [0.290, 0.0115], [0.300, 0.0155], [0.314, 0.0150], [0.320, 0.0115]], { m: new THREE.Matrix4().makeTranslation(0, 0.082, 0).multiply(LAID) });
    k.tube('gold', [V(0.022, 0.048, 0), V(0.050, 0.034, 0), V(0.044, 0.006, 0), V(0.016, -0.002, 0)], 0.0040, { smooth: true, nv: 12, nu: 6 });
    k.box('steel', 0.070, 0.020, 0.006, new THREE.Matrix4().makeTranslation(0.030, 0.070, 0.022)); k.tube('steel', [V(0.004, 0.078, 0.026), V(-0.012, 0.100, 0.026), V(0.008, 0.120, 0.026), V(0.026, 0.116, 0.026)], 0.0048, { smooth: true, nv: 12, nu: 6 });
  };

  // --------------------------------------------------- arrows and quiver
  /** Along +Y from the nock at the origin. */
  function shaft(k, long, r, head, vane) {
    turned(k, 'wood', [[0, r * 1.25], [0.012, r * 1.2], [0.016, r], [long - head, r]], { nu: 7, nv: 4 });
    k.loft('blade', [[long - head - 0.004, r * 1.2, r * 1.2, r * 1.2], [long - head * 0.72, r * 2.7, r * 0.9, r * 0.9], [long, 0.0004, 0.0004, 0.0004]], { n: 1, nu: 8, nv: 6, crease: 12 });
    for (let i = 0; i < 3; i++) flat(k, i ? 'under' : 'gold', [[r * 0.6, 0.022], [r + vane * 0.9, 0.030], [r + vane, 0.048], [r + vane * 0.62, 0.115], [r * 0.6, 0.140]].map(([x, y]) => [x, y * (long > 0.5 ? 1 : 0.62)]), 0.0016, new THREE.Matrix4().makeRotationY(i / 3 * TAU));
  }
  ITEMS.arrow = k => shaft(k, 0.740, 0.0046, 0.055, 0.017);
  ITEMS.bolt = k => shaft(k, 0.330, 0.0055, 0.048, 0.013);
  ITEMS.quiver = k => {
    k.loft('leather', [[-0.300, 0.030, 0.024, 0.024], [-0.285, 0.041, 0.032, 0.032], [0.090, 0.052, 0.040, 0.040], [0.105, 0.053, 0.041, 0.041]], { n: 2.4, nu: 18, nv: 10 });
    for (const y of [-0.270, -0.080, 0.098]) k.loft('gold', [[y - 0.010, 0.0535, 0.0415, 0.0415], [y + 0.010, 0.0545, 0.0425, 0.0425]].map(([a, ...r]) => [a, ...r.map(q => q * lerp(0.80, 1, clamp((y + 0.285) / 0.38, 0, 1)))]), { n: 2.4, nu: 18, nv: 1, crease: 30 });
    for (let i = 0; i < 7; i++) { const a = i / 7 * TAU, x = Math.sin(a) * 0.030, z = Math.cos(a) * 0.022, y = 0.170 + 0.022 * ((i * 5) % 3); k.tube('wood', [V(x * 0.9, 0.080, z * 0.9), V(x * 1.15, y, z * 1.15)], 0.0045, { nu: 6 });
      for (let j = 0; j < 3; j++) flat(k, (i + j) % 3 ? 'under' : 'gold', [[0.002, -0.080], [0.017, -0.062], [0.018, -0.018], [0.012, -0.006], [0.002, -0.004]], 0.0018, new THREE.Matrix4().makeTranslation(x * 1.12, y, z * 1.12).multiply(new THREE.Matrix4().makeRotationY(a + j / 3 * TAU))); }
  };

  // ------------------------------------------------------------- thrown
  ITEMS.javelin = k => {
    turned(k, 'wood', [[-0.560, 0.0085], [-0.300, 0.0115], [0.200, 0.0110], [0.640, 0.0060], [0.655, 0.0010]], { nu: 9, nv: 12 }); wound(k, -0.070, 0.075, 0.0132);
    turned(k, 'steel', [[-0.600, 0.0100], [-0.565, 0.0130], [-0.540, 0.0130], [-0.530, 0.0095]]);
    k.loft('blade', [[-0.770, 0.0004, 0.0004, 0.0004], [-0.690, 0.0165, 0.0050, 0.0050], [-0.630, 0.0190, 0.0062, 0.0062], [-0.590, 0.0085, 0.0085, 0.0085]], { n: 1, nu: 8, nv: 14, crease: 12 });
  };
  ITEMS.dart = k => {
    turned(k, 'wood', [[-0.050, 0.0075], [0.060, 0.0090]], { nu: 9 }); wound(k, -0.040, 0.050, 0.0098);
    k.loft('blade', [[0.055, 0.0105, 0.0105, 0.0105], [0.085, 0.0120, 0.0080, 0.0080], [0.175, 0.0004, 0.0004, 0.0004]], { n: 1.2, nu: 8, nv: 8, crease: 12 });
    for (let i = 0; i < 3; i++) flat(k, i ? 'under' : 'gold', [[0.004, -0.045], [0.026, -0.080], [0.026, -0.130], [0.004, -0.115]], 0.0020, new THREE.Matrix4().makeRotationY(i / 3 * TAU));
  };
  ITEMS.handaxe = k => {
    turned(k, 'wood', [[-0.150, 0.0140], [-0.060, 0.0125], [0.300, 0.0120], [0.330, 0.0100]], { nu: 10, nv: 8 }); wound(k, -0.085, 0.060, 0.0138);
    k.rings('steel', [[-0.030, 0.034, 0.016], [0.014, 0.028, 0.015], [0.060, 0.036, 0.0085], [0.096, 0.066, 0.0035], [0.106, 0.074, 0.0006]].map(([x, h, t]) => [V(x, 0.275 - h * 1.35, -t), V(x, 0.275 + h * 0.80, -t), V(x, 0.275 + h * 0.80, t), V(x, 0.275 - h * 1.35, t)]), { crease: 20 });
    turned(k, 'gold', [[0.318, 0.0125], [0.326, 0.0155], [0.338, 0.0140], [0.344, 0.0060]]);
  };

  // ------------------------------------------------------- moving parts
  /**
   * How each one shoots. `tips` are where its string is tied, `rest` where the middle of it lies when slack and `nut`
   * where it is held when spanned; a bow has no nut, the right fist is where its string goes. `seat` is what the arrow
   * lies on in front.
   */
  const tied = limb => { const [x, y] = limb[limb.length - 1]; return [V(x, y, 0), V(x, -y, 0)]; };
  const KINDS = {
    shortbow: { side: 'left', shoots: 'arrow', tips: tied(SHORT), rest: V(-0.160, 0, 0), seat: V(0.004, 0.030, -0.004), flex: true },
    longbow: { side: 'left', shoots: 'arrow', tips: tied(LONG), rest: V(-0.170, 0, 0), seat: V(0.004, 0.030, -0.004), flex: true },
    crossbow: { side: 'right', shoots: 'bolt', tips: [V(0.024, 0.297, -0.300), V(0.024, 0.297, 0.300)], rest: V(0.033, 0.290, 0), nut: V(0.040, 0.135, 0), seat: V(0.034, 0.400, 0) },
    heavycrossbow: { side: 'right', shoots: 'bolt', tips: [V(0.024, 0.327, -0.360), V(0.024, 0.327, 0.360)], rest: V(0.035, 0.320, 0), nut: V(0.042, 0.135, 0), seat: V(0.036, 0.440, 0) },
    handcrossbow: { side: 'right', shoots: 'bolt', small: 0.62, tips: [V(0.136, 0.078, -0.150), V(0.136, 0.078, 0.150)], rest: V(0.132, 0.086, 0), nut: V(0.036, 0.092, 0), seat: V(0.200, 0.088, 0) },
  };
  // A firearm has no string and nothing to see on it; what matters is where its shot comes out.
  KINDS.musket = { ...KINDS.heavycrossbow, gun: true, seat: V(0.026, 0.780, 0) };
  KINDS.pistol = { ...KINDS.handcrossbow, gun: true, seat: V(0.320, 0.082, 0) };
  /** The thing in this loadout that shoots, if any. */
  const shooter = load => [load.left, load.right].find(n => KINDS[n]);

  let twine = null, strand = null;
  const a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), d = V(0, 0, 0), e = V(0, 0, 0), up = V(0, 1, 0), turnTo = new THREE.Quaternion(), size = V(1, 1, 1), one = new THREE.Matrix4(), two = new THREE.Matrix4();
  /** A matrix with its origin at `from` and its Y along to `to`, that long if `long`. */
  const between = (from, to, long, out, wide = 1) => { e.copy(to).sub(from); const far = e.length() || 1e-6; turnTo.setFromUnitVectors(up, e.multiplyScalar(1 / far)); return out.compose(from, turnTo, size.set(wide, long ? far : wide, wide)); };
  /** Gives every mesh of `g` a place worked out just before it is drawn: `where(m)` fills in m, in the figure's own space, or returns false to hide it. */
  const lively = (figure, g, where) => { const at = new THREE.Matrix4(); g.traverse(m => { if (!m.isMesh) return; m.frustumCulled = false; m.onBeforeRender = () => { if (where(at) === false) at.makeScale(0, 0, 0); m.matrixWorld.multiplyMatrices(figure.matrixWorld, at); }; }); return g; };

  /** Adds to a figure the parts of its bow or crossbow that move: strings, the arrow, limbs that bend. `held` are the things already in its hands, by name. */
  function dress(figure, load, make, held) {
    const name = shooter(load); if (!name || KINDS[name].gun) return;
    const K = KINDS[name], { sockets, rig } = figure.userData, inv = new THREE.Matrix4(), body = held[name], shot = () => rig.shot || [0, 0];
    /** Where the middle of the string is, in the weapon's own space. */
    const nock = out => { const [, on] = shot(); if (K.nut) return out.copy(K.rest).lerp(K.nut, on); out.copy(K.rest); if (on > 0 && sockets.right) out.lerp(d.setFromMatrixPosition(sockets.right).applyMatrix4(inv.copy(sockets[K.side]).invert()), on); return out; };
    /** How far a bow is bent: its limbs come back and in. */
    const bent = () => (K.flex ? clamp((K.rest.x - nock(c).x) / FLEX, 0, 1.2) : 0), bend = (p, by) => p.set(p.x * (1 + 1.05 * by), p.y * (1 - 0.075 * by), p.z);
    if (K.flex) lively(figure, body, at => { const by = bent(); at.copy(sockets[K.side]).multiply(one.makeScale(1 + 1.05 * by, 1 - 0.075 * by, 1)); });
    const add = g => { g.userData = { ...g.userData, held: true }; figure.add(g); return g; };
    twine = twine || new THREE.CylinderGeometry(0.0020, 0.0020, 1, 5, 1, true).translate(0, 0.5, 0); strand = strand || new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe6dcc4).convertSRGBToLinear() });
    const strings = new THREE.Group(); strings.name = 'gear:string';
    K.tips.forEach(tip => { const half = new THREE.Mesh(twine, strand); half.name = 'string'; strings.add(lively(figure, half, at => { const by = bent(); nock(a); bend(b.copy(tip), by); at.copy(sockets[K.side]).multiply(between(a, b, true, two)); })); });
    add(strings);
    const arrow = make(K.shoots); arrow.name = 'gear:arrow';
    add(lively(figure, arrow, at => {
      const [there, on] = shot(); if (there < 0.5) return false;
      if (K.nut) { at.copy(sockets[K.side]).multiply(between(nock(a), K.seat, false, two, K.small || 1)); return true; }
      // In the fist it hangs down out of it; on the string it points over the bow.
      a.setFromMatrixPosition(sockets.right); b.set(0, -1, 0).transformDirection(sockets.right); c.copy(K.seat).applyMatrix4(sockets[K.side]).sub(a).normalize(); b.lerp(c, clamp(on, 0, 1)).normalize().add(a);
      between(a, b, false, at); return true;
    }));
  }

  /** Pairs for the hands: what shoots, with the stance that suits it. */
  const pairOf = name => (KINDS[name] && !['handcrossbow', 'pistol'].includes(name) ? (KINDS[name].side === 'left' ? { pose: 'bow', left: name, belt: 'quiver' } : { pose: 'crossbow', right: name, ...(KINDS[name].gun ? {} : { belt: 'quiver' }) }) : null);
  NS.shots = { KINDS, pairOf, dress, shooter };
  const { LOADOUTS, MAIN, pair } = NS.gear;
  Object.assign(MAIN, { shortbow: 'Shortbow', longbow: 'Longbow', crossbow: 'Crossbow', heavycrossbow: 'Heavy crossbow', handcrossbow: 'Hand crossbow', musket: 'Musket', pistol: 'Pistol', javelin: 'Javelin', dart: 'Dart', handaxe: 'Hand axe' });
  for (const [name, label] of [['shortbow', 'Shortbow'], ['longbow', 'Longbow'], ['crossbow', 'Crossbow'], ['heavycrossbow', 'Heavy crossbow'], ['handcrossbow', 'Hand crossbow'], ['musket', 'Musket'], ['pistol', 'Pistol'], ['javelin', 'Javelin'], ['dart', 'Dart'], ['handaxe', 'Hand axe']]) LOADOUTS[name] = { label, main: name, ...pair(name) };
})();

;
// --- board3d/figures/shot-moves.js
/**
 * How a hero shoots and throws, as data for sera-rig.js, written the way its other moves are (see SLASH there
 * for what a key may say). More words are known here:
 *
 *   way, on, pull   a bow: which way it shoots (the world's), how far her right hand goes with the string (0 to 1),
 *                   and how far that is drawn, in metres past where it rests
 *   shot            [whether an arrow is there, how far the string has it or, on a crossbow, how far it is spanned]
 *   atw, polew      a hand or an elbow placed in the world instead of on her chest
 *   slide           how far along a crossbow her left hand is
 *
 * `takes` and `leaves` are when a thrown thing comes into her hand and goes out of it.
 */
(() => {
  const NS = window.Board3D, { V } = NS.sculpt, UP = V(0, 1, 0);
  const way = [0.30, -0.50, 0.81], axis = [-0.45, 0.72, 0.60];

  /** Side on, left foot leading: a little lower than she stands, weight between her feet. */
  const aside = SOLE => ({
    hips: [V(0.000, 0.893, -0.012), [-34, 4, -2]], collar: [V(0, -0.018, 0), [14, -5, 4]], shrug: { R: 0.002, L: 0.002 }, head: [9, 3, 0], drift: [0.030, 0.060, 0.045],
    R: { knee: V(-0.300, 0.460, 0.060), ankle: V(-0.165, SOLE, -0.190), toe: V(-0.788, 0, 0.616), front: V(-0.60, 0, 0.80) },
    L: { knee: V(0.170, 0.470, 0.350), ankle: V(0.110, SOLE, 0.215), toe: V(0.208, 0, 0.978), front: V(0.16, 0, 0.98) },
  });
  /** Where the string is held: `pull` past its rest, from where the bow is gripped, its upper limb and the way it shoots. */
  const BRACE = 0.160, NOCK = 0.030;
  function strung(grip, axis, way, pull) { const y = axis.clone().normalize(), x = way.clone().addScaledVector(y, -way.dot(y)).normalize(); return grip.clone().addScaledVector(x, -BRACE - pull).addScaledVector(y, NOCK); }

  function stances(SOLE) {
    const legs = aside(SOLE), arms = (R, L, o) => ({ ...legs, ...o, R: { ...legs.R, ...R }, L: { ...legs.L, ...L } });
    const grip = V(0.105, 1.000, 0.350), y = V(...axis).normalize(), x = V(...way).addScaledVector(y, -V(...way).dot(y)).normalize(), barrel = V(0.52, -0.40, 0.76).normalize();
    return {
      /** Bow low and canted before her, an arrow already on the string. */
      bow: arms({ pole: V(-0.44, 1.02, -0.10), hold: { at: strung(grip, y, x, 0.015), axis: y.clone(), loose: 56 } }, { pole: V(0.44, 1.02, 0.00), hold: { at: grip, axis: y.clone(), flat: x.clone().cross(y) } }, { chest: [-46, 5, -1.5], shot: [1, 1], on: 1, pull: 0.015, way: x.toArray() }),
      /** Crossbow across her, pointing at the ground, spanned and loaded. */
      crossbow: arms({ pole: V(-0.46, 1.00, -0.16), hold: { at: V(-0.135, 1.075, 0.185), axis: barrel, flat: UP.clone().cross(barrel).normalize() } }, { pole: V(0.46, 0.92, 0.10), along: 0.200 }, { chest: [-34, 6, -1], shot: [1, 1] }),
    };
  }

  /** Up, drawn to the jaw, held a moment, loosed; then another arrow from the quiver at her hip and onto the string. */
  const LOOSE = {
    seconds: 2.80, hit: 1.00, aim: 0.90, strings: true, stances: ['bow'],
    keys: [
      { t: 0 },
      { t: 0.32, hips: [0.000, 0.890, -0.026], turn: [-44, 3, -2], chest: [-60, 1, -2], head: [4, 1, 0], neck: [22, -4, 5], shrug: 0.004, shrugL: 0.002, aimL: [-0.02, 0.10, 1], useL: 0.90, axisL: [-0.17, 0.98, -0.08], bow: [0.44, 1.12, 0.12], way: [0, 0.02, 1], on: 1, pull: 0.150, shot: [1, 1], axis: [-0.17, 0.98, -0.08], pole: [-0.54, 1.40, 0.03], tail: [2, 3] },
      { t: 0.74, hips: [0.002, 0.888, -0.038], turn: [-48, 2, -2], chest: [-69, -2, -2], head: [2, 1, -3], neck: [30, -3, 6], shrug: 0.006, shrugL: -0.002, aimL: [-0.03, 0.11, 1], useL: 0.985, axisL: [-0.15, 0.99, -0.10], bow: [0.44, 1.12, 0.12], way: [0, 0.02, 1], on: 1, pull: 0.430, shot: [1, 1], axis: [-0.15, 0.99, -0.10], pole: [-0.54, 1.45, -0.02], tail: [1, 2] },
      { t: 0.96, hips: [0.002, 0.887, -0.040], turn: [-48, 2, -2], chest: [-70, -2, -2], head: [2, 1, -3], neck: [30, -3, 6], shrug: 0.006, shrugL: -0.002, aimL: [-0.03, 0.11, 1], useL: 0.985, axisL: [-0.15, 0.99, -0.10], bow: [0.44, 1.12, 0.12], way: [0, 0.02, 1], on: 1, pull: 0.445, shot: [1, 1], axis: [-0.15, 0.99, -0.10], pole: [-0.54, 1.45, -0.02], tail: [1, 2] },
      { t: 1.00, hold: 0.96 },
      // The string is away before anything else moves; her hand springs back past her ear.
      { t: 1.02, hold: 0.96, on: 0, stays: true, shot: [0, 0] },
      { t: 1.12, hold: 0.96, turn: [-49, 1, -2], chest: [-74, -3, -2], useL: 0.985, axisL: [-0.12, 0.95, 0.28], on: 0, atw: [-0.070, 1.440, -0.090], shot: [0, 0], axis: [-0.20, 0.96, 0.18], tail: [-4, 3] },
      { t: 1.36, hold: 0.96, turn: [-48, 1, -2], chest: [-72, -2, -2], useL: 0.975, axisL: [-0.12, 0.93, 0.34], on: 0, atw: [-0.075, 1.430, -0.085], shot: [0, 0], axis: [-0.20, 0.96, 0.18] },
      // Down to the quiver.
      { t: 1.70, hips: [0.000, 0.888, -0.014], turn: [-38, 5, -3], chest: [-46, 6, -4], head: [-14, 12, -2], neck: [12, 2, 4], shrug: -0.004, shrugL: 0, atL: [0.250, 1.120, 0.330], axisL: [-0.34, 0.86, 0.36], bow: [0.46, 1.00, 0.06], way: [0.16, -0.24, 0.92], on: 0, pull: 0, shot: [0, 0], atw: [-0.262, 1.045, 0.075], axis: [-0.05, 0.50, 0.86], polew: [-0.42, 1.16, -0.32] },
      { t: 1.78, hold: 1.70, shot: [1, 0] },
      // An arrow comes out forwards, swings over and goes on the string.
      { t: 1.98, hips: [0.000, 0.891, -0.012], turn: [-36, 5, -2], chest: [-44, 6, -2], head: [2, 10, 0], neck: [14, -2, 4], shrug: 0, shrugL: 0, atL: [0.215, 1.050, 0.330], axisL: [-0.42, 0.78, 0.46], bow: [0.45, 1.00, 0.02], way: [0.26, -0.42, 0.85], on: 0, pull: 0, shot: [1, 0], atw: [-0.170, 1.190, 0.230], axis: [-0.30, 0.74, 0.60], polew: [-0.46, 1.10, -0.18] },
      { t: 2.20, hips: [0.000, 0.892, -0.012], turn: [-34, 4, -2], chest: [-45, 6, -2], head: [6, 9, 0], neck: [14, -4, 4], on: 1, pull: 0.030, shot: [1, 1] },
      { t: 2.45, on: 1, pull: 0.015, shot: [1, 1] }, { t: 2.80 },
    ],
  };

  /** To her shoulder, cheek on the stock, a kick, then the string hauled back to the nut by her left hand. */
  const SHOOT = {
    seconds: 2.60, hit: 0.66, aim: 0.56, stances: ['crossbow'],
    keys: [
      { t: 0 },
      { t: 0.22, hips: [0.000, 0.890, -0.006], turn: [-32, 4, -1], chest: [-36, 5, -1], head: [4, 5, -2], neck: [10, -2, 0], shrug: 0.006, atw: [-0.140, 1.190, 0.250], axis: [0.14, 0.06, 0.99], edge: [0, 1, 0], polew: [-0.420, 1.060, 0.060], bow: [0.42, 0.96, 0.22] },
      { t: 0.44, hips: [0.000, 0.884, 0.012], turn: [-32, 6, -1], chest: [-38, 9, -2], head: [-4, 11, -13], neck: [4, 4, -8], shrug: 0.022, atw: [-0.105, 1.345, 0.300], axis: [0.00, 0.015, 1], edge: [0, 1, 0], polew: [-0.400, 1.140, 0.080], bow: [0.36, 0.94, 0.30] },
      { t: 0.64, hips: [0.000, 0.883, 0.014], turn: [-32, 6, -1], chest: [-38, 9, -2], head: [-4, 11, -13], neck: [4, 4, -8], shrug: 0.022, atw: [-0.105, 1.345, 0.300], axis: [0.00, 0.010, 1], edge: [0, 1, 0], polew: [-0.400, 1.140, 0.080], bow: [0.36, 0.94, 0.30] },
      { t: 0.66, hold: 0.64 }, { t: 0.675, hold: 0.64, shot: [0, 0] },
      { t: 0.73, hold: 0.64, hips: [0.000, 0.886, -0.016], chest: [-42, 3, -2], head: [-4, 7, -12], shrug: 0.026, atw: [-0.112, 1.362, 0.256], axis: [0.00, 0.120, 1], shot: [0, 0], tail: [-4, 0] },
      { t: 1.00, hold: 0.64, atw: [-0.108, 1.335, 0.288], axis: [0.01, 0.02, 1], shot: [0, 0] },
      // Butt against her hip, nose up, to span it.
      { t: 1.32, hips: [0.000, 0.888, -0.010], turn: [-32, 4, -2], chest: [-32, 8, -2], head: [14, 18, 2], neck: [10, 4, 0], shrug: 0, atw: [-0.130, 1.090, 0.170], axis: [0.40, 0.42, 0.81], edge: [-0.2, 0.9, -0.36], polew: [-0.420, 1.030, -0.160], bow: [0.50, 1.06, 0.16], slide: 0.300, shot: [0, 0] },
      { t: 1.42, hold: 1.32 },
      { t: 1.72, hold: 1.32, hips: [0.000, 0.889, -0.026], chest: [-30, 3, -2], head: [14, 15, 2], atw: [-0.140, 1.080, 0.160], bow: [0.52, 1.10, -0.02], slide: 0.145, shot: [0, 0.97], tail: [-3, 0] },
      { t: 1.80, hold: 1.72, shot: [1, 1] },
      { t: 2.12, hips: [0.000, 0.892, -0.012], turn: [-34, 4, -2], chest: [-34, 7, -1], head: [12, 8, 0], shot: [1, 1] },
      { t: 2.60 },
    ],
  };

  /** One hand out straight at them, thumb up, and a small kick. */
  const PISTOL = {
    seconds: 1.70, hit: 0.56, aim: 0.46, covers: true, stances: ['lunge', 'cast', 'dual', 'reverse'],
    keys: [
      { t: 0, shot: [1, 1] },
      { t: 0.20, hips: [0.012, 0.890, -0.060], turn: [-4, 4, 2], chest: [-6, 5, 2], head: [14, 3, -1], neck: [4, -3, -4], shrug: 0.006, at: [-0.270, 1.250, 0.260], axis: [-0.06, 0.92, -0.38], edge: [0, 0.38, 0.92], pole: [-0.400, 1.060, -0.020], shield: [0.330, 1.030, 0.200], face: [0.74, 0.14, 0.62], shot: [1, 1] },
      { t: 0.42, hips: [0.006, 0.884, -0.030], turn: [6, 5, 1], chest: [22, 5, 0], head: [2, 4, -3], neck: [0, 0, 0], shrug: 0.012, aim: [0.06, 0.10, 1], use: 0.970, axis: [-0.06, 1, -0.02], edge: [0, 0, 1], pole: [-0.400, 1.080, 0.120], shield: [0.350, 1.020, 0.130], face: [0.84, 0.14, 0.52], shot: [1, 1] },
      { t: 0.56, hold: 0.42 }, { t: 0.575, hold: 0.42, shot: [0, 0] },
      { t: 0.65, hold: 0.42, chest: [18, 1, 0], head: [2, 2, -3], aim: [0.04, 0.24, 1], use: 0.930, axis: [-0.06, 0.95, -0.30], edge: [0, 0.30, 0.95], shot: [0, 0], tail: [-3, 0] },
      { t: 0.90, hold: 0.42, aim: [0.05, 0.06, 1], use: 0.955, shot: [0, 0] },
      { t: 1.25, shot: [0, 1] }, { t: 1.70, shot: [1, 1] },
    ],
  };

  /**
   * A javelin, overarm. Her hand goes up behind her shoulder and comes away with one; her right foot drops back and she
   * leans away from the throw with her left side pointing at them; then the left foot plants, and hips, chest, elbow
   * and hand come through one after another.
   */
  const HURL = {
    seconds: 2.50, hit: 1.08, takes: 0.28, leaves: 1.08, covers: true, stances: ['lunge', 'cast', 'dual', 'reverse'],
    keys: [
      { t: 0 },
      // Forward and up, elbow back, so her arm never folds across itself.
      { t: 0.13, hips: [0.012, 0.890, -0.090], turn: [-14, 3, 3], chest: [-26, 3, 3], head: [22, 2, -2], neck: [5, -3, -5], shrug: 0.012, at: [-0.430, 1.190, 0.220], axis: [-0.08, 0.90, -0.10], pole: [-0.430, 1.110, -0.140], shield: [0.360, 1.000, 0.200], face: [0.76, 0.15, 0.62] },
      { t: 0.30, hips: [0.016, 0.888, -0.110], turn: [-22, 1, 3], chest: [-36, -3, 4], head: [10, 1, -1], neck: [2, 0, -2], shrug: 0.022, at: [-0.330, 1.510, -0.120], axis: [0.12, -0.42, -0.90], pole: [-0.450, 1.350, 0.040], shield: [0.330, 1.060, 0.260], face: [0.62, 0.12, 0.78], R: [-0.255, 0.040, -22, 0.055, 6], L: [0.225, -0.190, 30, 0, 0], tail: [3, 3],
        arms: { free: { palm: [0.360, 1.180, 0.330], dir: [0.10, 0.30, 0.95], back_h: [0.60, 0.40, -0.40], bow: [0.46, 1.02, 0.05] } } },
      { t: 0.50, hips: [0.010, 0.876, -0.150], turn: [-40, -3, 4], chest: [-60, -9, 7], head: [2, 0, -2], neck: [10, 4, -2], shrug: 0.020, at: [-0.480, 1.500, -0.060], axis: [0.06, -0.16, -0.98], pole: [-0.440, 1.300, -0.100], shield: [0.330, 1.170, 0.300], face: [0.80, 0.10, 0.60], R: [-0.205, -0.225, -48, 0, 0], L: [0.170, -0.020, 14, 0.060, 10], tail: [1, 5],
        arms: { free: { palm: [0.480, 1.330, 0.270], dir: [0.80, 0.20, 0.55], back_h: [-0.10, 0.96, 0.10], bow: [0.44, 1.14, 0.00] } } },
      { t: 0.76, hips: [0.006, 0.858, -0.120], turn: [-44, -5, 5], chest: [-66, -13, 9], head: [2, -1, -2], neck: [12, 6, -2], shrug: 0.022, at: [-0.530, 1.500, -0.040], axis: [0.04, -0.20, -0.98], pole: [-0.450, 1.300, -0.120], shield: [0.330, 1.200, 0.310], face: [0.84, 0.10, 0.54], R: [-0.205, -0.225, -48, 0, 8], L: [0.140, 0.330, 6, 0.050, -16], tail: [0, 6],
        arms: { free: { palm: [0.500, 1.360, 0.250], dir: [0.82, 0.24, 0.52], back_h: [-0.10, 0.96, 0.10], bow: [0.44, 1.15, 0.00] } } },
      // The foot is down and her hips have gone; the hand is still behind.
      { t: 0.92, hips: [0.004, 0.846, 0.020], turn: [-14, 4, 2], chest: [-40, -8, 6], head: [2, 3, -1], neck: [6, 2, 0], shrug: 0.030, at: [-0.500, 1.545, -0.030], axis: [0.04, -0.16, -0.98], pole: [-0.430, 1.420, 0.080], shield: [0.360, 1.120, 0.230], face: [0.86, 0.10, 0.50], R: [-0.205, -0.215, -40, 0, 30], L: [0.135, 0.345, 5, 0, 0], tail: [5, 3],
        arms: { free: { palm: [0.460, 1.190, 0.220], dir: [0.60, 0.30, 0.74], back_h: [0.30, 0.80, -0.30], bow: [0.46, 1.04, -0.06] } } },
      { t: 1.01, hips: [0.002, 0.842, 0.080], turn: [6, 9, 0], chest: [-4, 5, 0], head: [2, 6, 0], neck: [0, 0, 0], shrug: 0.034, at: [-0.350, 1.640, 0.010], axis: [0.03, -0.22, -0.97], pole: [-0.360, 1.480, 0.240], shield: [0.385, 1.040, 0.130], face: [0.90, 0.10, 0.42], R: [-0.200, -0.190, -28, 0.004, 48], L: [0.135, 0.345, 5, 0, 0], tail: [11, 0], front: [0, -0.03], back: [0, -0.06],
        arms: { free: { palm: [0.420, 1.040, 0.140], dir: [0.40, -0.10, 0.90], back_h: [0.80, 0.30, -0.20], bow: [0.48, 1.02, -0.14] } } },
      { t: 1.08, hips: [0.000, 0.836, 0.115], turn: [18, 13, -2], chest: [22, 16, -3], head: [2, 7, 0], neck: [0, 0, 0], shrug: 0.030, aim: [-0.02, 0.93, 0.36], use: 0.970, axis: [0.04, -0.10, -0.99], pole: [-0.420, 1.420, 0.200], shield: [0.395, 1.010, 0.080], face: [0.92, 0.12, 0.36], R: [-0.195, -0.165, -20, 0.010, 56], L: [0.135, 0.345, 5, 0, 0], tail: [15, -3], front: [0, -0.04], back: [0, -0.09],
        arms: { free: { palm: [0.400, 0.980, 0.080], dir: [0.36, -0.40, 0.84], back_h: [0.90, 0.20, -0.20], bow: [0.48, 1.00, -0.18] } } },
      { t: 1.18, hips: [0.000, 0.822, 0.140], turn: [28, 17, -3], chest: [42, 27, -5], head: [2, 8, 0], neck: [0, 0, 0], shrug: 0.012, aim: [0.18, 0.02, 0.98], use: 0.965, axis: [0.62, -0.58, -0.52], pole: [-0.440, 1.220, 0.180], shield: [0.400, 0.990, 0.050], face: [0.94, 0.13, 0.30], R: [-0.190, -0.130, -14, 0.020, 60], L: [0.135, 0.345, 5, 0, 0], tail: [13, -7], front: [0.02, -0.03], back: [0, -0.07],
        arms: { free: { palm: [0.390, 0.960, 0.060], dir: [0.34, -0.50, 0.80], back_h: [0.92, 0.20, -0.20], bow: [0.48, 1.00, -0.18] } } },
      { t: 1.34, hips: [0.002, 0.812, 0.146], turn: [32, 18, -3], chest: [50, 31, -6], head: [4, 9, 0], neck: [0, 0, 0], shrug: 0, aim: [0.42, -0.66, 0.62], use: 0.940, axis: [0.76, 0.10, -0.62], pole: [-0.430, 1.020, 0.200], shield: [0.400, 0.985, 0.050], face: [0.94, 0.14, 0.30], R: [-0.190, -0.060, -12, 0.045, 50], L: [0.135, 0.345, 5, 0, 0], tail: [5, -5], front: [0.02, 0.01], back: [0, -0.02],
        arms: { free: { palm: [0.390, 0.960, 0.060], dir: [0.34, -0.50, 0.80], back_h: [0.92, 0.20, -0.20], bow: [0.48, 1.00, -0.18] } } },
      // The back leg comes through to where it stood.
      { t: 1.62, hips: [0.006, 0.850, 0.080], turn: [16, 12, -1], chest: [22, 18, -2], head: [12, 6, -1], neck: [2, -1, -2], shrug: 0, at: [-0.230, 1.000, 0.260], axis: [0.10, -0.40, 0.90], pole: [-0.440, 1.040, 0.060], shield: [0.390, 0.985, 0.100], face: [0.91, 0.16, 0.38], R: [-0.250, 0.170, -10, 0.045, -8], L: [0.170, 0.240, 14, 0, 14], tail: [-3, 2], front: [0, 0.02], back: [0, 0.01] },
      { t: 1.90, hips: [0.012, 0.872, -0.010], turn: [0, 8, 1], chest: [-6, 11, 0], R: [-0.286, 0.206, -10, 0, 0], L: [0.225, 0.000, 24, 0.045, 10] },
      { t: 2.15 }, { t: 2.50 },
    ],
  };

  /** Something small and quick, a dagger, a dart, a hand axe: back beside her ear, and over. It leaves her hand point up and turns in the air. */
  const TOSS = {
    seconds: 1.70, hit: 0.54, leaves: 0.54, covers: true, stances: ['lunge', 'cast', 'dual', 'reverse'],
    keys: [
      { t: 0 },
      { t: 0.18, hips: [0.018, 0.888, -0.100], turn: [-14, 2, 3], chest: [-30, -1, 4], head: [14, 1, -2], neck: [4, -2, -3], shrug: 0.014, at: [-0.480, 1.340, 0.040], axis: [-0.10, 0.92, 0.10], pole: [-0.440, 1.180, -0.060], shield: [0.320, 1.050, 0.260], face: [0.60, 0.14, 0.78], tail: [2, 3] },
      { t: 0.34, hips: [0.022, 0.880, -0.128], turn: [-22, 0, 3], chest: [-46, -6, 6], head: [6, 1, -2], neck: [0, 0, 0], shrug: 0.022, at: [-0.440, 1.560, -0.060], axis: [0.02, 0.48, -0.88], pole: [-0.420, 1.330, -0.090], shield: [0.300, 1.090, 0.300], face: [0.54, 0.14, 0.82], R: [-0.240, 0.165, -9, 0.008, 6], tail: [2, 4] },
      { t: 0.45, hips: [0.010, 0.868, -0.010], turn: [-2, 6, 1], chest: [-14, 5, 1], head: [2, 4, 0], neck: [0, 0, 0], shrug: 0.028, at: [-0.330, 1.630, 0.020], axis: [0.04, 0.34, -0.94], pole: [-0.330, 1.430, 0.230], shield: [0.345, 1.060, 0.200], face: [0.76, 0.12, 0.62], R: [-0.215, 0.300, -6, 0.035, -6], L: [0.235, -0.213, 31, 0, 12], tail: [8, 1], front: [0, -0.02], back: [0, -0.04] },
      { t: 0.54, hips: [0.002, 0.846, 0.080], turn: [14, 11, -1], chest: [20, 15, -2], head: [2, 6, 0], neck: [0, 0, 0], shrug: 0.018, aim: [0.00, 0.34, 0.94], use: 0.970, axis: [0.00, 0.95, -0.20], pole: [-0.390, 1.180, 0.220], shield: [0.380, 1.020, 0.100], face: [0.90, 0.12, 0.42], R: [-0.200, 0.400, -5, 0, -4], L: [0.230, -0.210, 30, 0, 26], tail: [12, -2], front: [0.01, -0.03], back: [0, -0.07] },
      { t: 0.63, hips: [0.000, 0.832, 0.105], turn: [20, 14, -2], chest: [36, 22, -4], head: [2, 7, 0], neck: [0, 0, 0], shrug: 0.008, aim: [0.16, -0.16, 0.97], use: 0.980, axis: [0.30, 0.52, 0.55], pole: [-0.410, 1.060, 0.200], shield: [0.392, 1.000, 0.070], face: [0.92, 0.13, 0.36], R: [-0.198, 0.410, -5, 0, 0], L: [0.228, -0.206, 30, 0, 34], tail: [10, -5], front: [0.02, -0.02], back: [0, -0.05] },
      { t: 0.80, hips: [0.000, 0.828, 0.104], turn: [21, 14, -2], chest: [40, 23, -4], head: [4, 7, 0], neck: [0, 0, 0], shrug: 0, aim: [0.32, -0.62, 0.70], use: 0.955, axis: [0.44, 0.10, 0.70], pole: [-0.410, 0.990, 0.200], shield: [0.395, 0.995, 0.065], face: [0.93, 0.14, 0.34], R: [-0.198, 0.410, -5, 0, 0], L: [0.228, -0.206, 30, 0, 34], tail: [3, -3], front: [0.02, 0.01], back: [0, -0.01] },
      { t: 1.10, hips: [0.010, 0.868, 0.000], turn: [4, 9, 0], chest: [6, 14, 0], head: [18, 4, -2], neck: [5, -3, -5], shrug: 0, at: [-0.200, 0.980, 0.300], axis: [0.10, -0.40, 0.90], pole: [-0.440, 1.030, 0.050], shield: [0.388, 0.980, 0.120], face: [0.90, 0.16, 0.40], R: [-0.250, 0.290, -6, 0.030, 6], L: [0.240, -0.213, 31, 0, 8], tail: [-3, 2], front: [0, 0.01], back: [0, 0.01] },
      { t: 1.38 }, { t: 1.70 },
    ],
  };

  NS.shotMoves = { stances, strung, UP, MOVES: { loose: LOOSE, shoot: SHOOT, pistol: PISTOL, hurl: HURL, toss: TOSS } };
})();

;
// --- board3d/figures/sera-rig.js
/**
 * Sera Valen's skeleton: how she stands, how she walks, and where that puts
 * every bone. Both of her models, the detailed one and the light one, hang on it.
 *
 * A POSE says where things have to be -- ankles, hips, what each hand holds and
 * where -- and `solve` works back to the joints: knees and elbows bend to suit.
 * STANCES are poses that keep still. `walk`, `run` and `act` make one for any
 * moment of a move, from its `(stance, t)`, so nothing is stored frame by frame.
 *
 * Every plate of her armour rides one bone; the few that lie over a joint
 * (`shoulder`, `lames`, `elbow`, `tasset`, `knee`) turn part-way between their
 * neighbours. Only cloth, ponytail, neck and boot soles bend, by sharing bones.
 *
 * Metres, Y up, facing +Z, her right hand at -X. Angles are [yaw, lean, tilt] in degrees.
 */
(() => {
  const NS = window.Board3D, { V, frame, lerp, clamp } = NS.sculpt;
  const DEG = Math.PI / 180, TAU = Math.PI * 2, UP = V(0, 1, 0), AHEAD = V(0, 0, 1), SIDES = ['R', 'L'];
  const vec = a => V(a[0], a[1], a[2]), flipX = p => V(-p.x, p.y, p.z), ease = t => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
  const turn = ([yaw, lean, tilt]) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(lean * DEG, yaw * DEG, tilt * DEG, 'YXZ'));
  const about = (from, to, rot) => new THREE.Matrix4().makeTranslation(to.x, to.y, to.z).multiply(rot).multiply(new THREE.Matrix4().makeTranslation(-from.x, -from.y, -from.z));
  const spin = m => new THREE.Quaternion().setFromRotationMatrix(m), halfway = (a, b, t) => new THREE.Matrix4().makeRotationFromQuaternion(spin(a).slerp(spin(b), t));

  /**
   * A skeleton for a body of other proportions: `own` names what differs from hers, any of REST, NAPE, THROAT, NOD, CLOTH and TAIL.
   * A `cape` in CLOTH hangs from the chest. The poses are hers, so keep hips and shoulders near her height.
   */
  const makeRig = (own = {}) => {
  // -------------------------------------------------------------- joints
  /** Her right side, standing with arms down: shoulder, elbow, wrist, hip, knee, ankle, and which way her toes point. */
  const REST = {
    S: V(-0.1977, 1.3336, -0.0140), E: V(-0.2399, 1.0839, -0.0440), W: V(-0.3156, 0.8865, 0.0100),
    H: V(-0.1080, 0.8834, 0.0400), K: V(-0.1677, 0.4910, 0.0180), A: V(-0.2027, 0.1376, -0.0120), toe: V(-0.3498, 0, 0.9368).normalize(), ...own.REST,
  };
  const PELVIS = V(0, 0.93, 0), WAIST = V(0, 1.03, 0), NAPE = own.NAPE || V(0, 1.335, 0.045);
  /** The neck runs between these two; the head turns about the second, which is `SKULL` in the head's own space. */
  const THROAT = own.THROAT || V(0, 1.385, 0.050), NOD = own.NOD || V(0, 1.501, 0.034), SKULL = V(0, -0.082, -0.024);
  /** The boot bends here, measured from the ankle: how far forward, and how far down. */
  const BALL = 0.125, SOLE = REST.A.y, HEEL = -0.045;

  /** The two cloths: five rows of two joints, [height, half width, depth]. */
  const CLOTH = {
    front: [[1.00, 0.070, 0.203], [0.86, 0.072, 0.214], [0.72, 0.075, 0.222], [0.58, 0.078, 0.226], [0.44, 0.080, 0.226]],
    back: [[1.00, 0.098, -0.086], [0.88, 0.101, -0.116], [0.76, 0.106, -0.151], [0.64, 0.111, -0.177], [0.50, 0.116, -0.188]], ...own.CLOTH,
  };
  /** The ponytail's joints down its length, in the head's own space. */
  const TAIL = own.TAIL || [0.075, -0.005, -0.085, -0.165].map(y => V(0, y, -0.150));

  const FINGERS = []; for (let i = 0; i < 5; i++) for (let n = 0; n < 3; n++) FINGERS.push(`finger${i}${n}`);
  const BONES = ['hips', 'chest', 'collar', 'head', ...TAIL.map((_, i) => `tail${i}`), ...Object.keys(CLOTH).flatMap(c => CLOTH[c].flatMap((_, r) => [`${c}${r}0`, `${c}${r}1`])),
    ...SIDES.flatMap(s => ['shoulder', 'lames', 'upper', 'elbow', 'fore', 'hand', ...FINGERS, 'tasset', 'thigh', 'knee', 'shin', 'foot', 'toe'].map(b => b + s))];

  // ------------------------------------------------------------- stances
  const legs = { R: { knee: V(-0.1677, 0.491, 0.018), ankle: REST.A, toe: REST.toe, front: AHEAD }, L: { knee: V(0.1677, 0.491, 0.018), ankle: flipX(REST.A), toe: flipX(REST.toe), front: AHEAD } };
  const down = left => { const f = left ? flipX : p => p.clone(); return { pole: f(REST.E), free: { at: f(REST.W), dir: f(REST.W).sub(f(REST.E)), back: V(left ? 1 : -1, 0, 0.25), shape: 'rest' } }; };
  /** One-handed: she lets the point fall only so far in line with her arm (`loose`, in degrees off square to it), which is as far as a wrist goes. */
  const sword = (at, axis, pole, flat) => ({ pole: vec(pole), hold: { at: vec(at), axis: vec(axis), flat: vec(flat), loose: 56 } });
  /** The same hold for her left hand. Its socket turns over with the hand, so the flat does too. */
  const other = ({ pole, hold }) => ({ pole: flipX(pole), hold: { ...hold, at: flipX(hold.at), axis: flipX(hold.axis), flat: flipX(hold.flat).negate() } });
  /** A weapon in guard, its cutting side given instead of its flat. */
  const guarded = (at, axis, pole, cut) => sword(at, axis, pole, vec(cut).cross(vec(axis).normalize()).toArray());
  const STANCES = {
    /** Arms down and empty-handed. The model is made in this one. */
    rest: { hips: [PELVIS, [0, 0, 0]], chest: [0, 0, 0], head: [0, 0, 0], R: { ...legs.R, ...down(false) }, L: { ...legs.L, ...down(true) } },
    /** The head-on picture's. */
    stand: {
      hips: [PELVIS, [0, 0, 0]], chest: [0, 0, 0], head: [0, 0, 0], shield: [V(0.3597, 0.9315, 0.1500), V(0.862, 0.058, 0.505)],
      R: { ...legs.R, ...sword([-0.3029, 0.8280, 0.0550], [-0.37, -0.68, 0.79], [-0.2399, 1.0839, -0.0440], [0.98, 0.07, 0.94]) }, L: { ...legs.L, pole: V(0.2527, 1.0887, -0.059) },
    },
  };
  // The painted sprite's. The painting stretches her thighs to plant her feet so wide; hers keep their length,
  // so the feet come in a little and everything above them settles.
  const SETTLE = V(-0.006, -0.040, 0.012), settled = p => p.clone().add(SETTLE);
  const wide = {
    hips: [settled(V(0.018, 0.932, -0.078)), [-8, 6, 3]], collar: [V(0, -0.023, 0), [10, -7, -10]], shrug: { R: 0.004, L: -0.014 }, head: [41.65, 1.31, -3.48], drift: [0.072, 0.085, 0.045],
    R: { knee: V(-0.2305, 0.4583, 0.1391), ankle: V(-0.2880, SOLE, 0.2080), toe: V(-0.1079, 0, 0.9942), front: V(-0.22, 0, 1) },
    L: { knee: V(0.2230, 0.4657, -0.1167), ankle: V(0.2480, SOLE, -0.2130), toe: V(0.505, 0, 0.8631), front: V(0.50, 0, 0.86) },
  };
  /** A stance on those legs; its hands are placed as the painting has them, then settle with her. */
  const onWide = ({ R, L, shield, ...o }) => {
    const arm = a => ({ ...a, pole: settled(a.pole), hold: a.hold && { ...a.hold, at: settled(a.hold.at) }, free: a.free && { ...a.free, at: settled(a.free.at) } });
    return { ...wide, ...o, shield: shield && [settled(shield[0]), shield[1]], R: { ...wide.R, ...arm(R) }, L: { ...wide.L, ...arm(L) } };
  };
  const point = [-0.600, -0.560, 0.770], edge = [1.0002, 0.1396, 0.9229], open = { pole: V(0.46, 0.80, -0.10), free: { at: V(0.400, 1.170, 0.235), dir: V(0.62, 0.22, 0.75), back: V(0.10, -1, 0.10), shape: 'cast' } }; // palm up, as the painted wizard holds her flame
  Object.assign(STANCES, {
    lunge: onWide({ chest: [-21, 8, 1.5], shield: [V(0.3932, 0.9372, 0.1342), V(0.9051, 0.1979, 0.3741)], R: sword([-0.3976, 0.8491, 0.0413], point, [-0.350, 1.085, -0.200], edge), L: { pole: V(0.2924, 1.0942, -0.0126) } }),
    /** Two-handed: the left hand holds the same haft, `along` it from the right. */
    heft: onWide({ chest: [-6, 7, 1], R: { pole: V(-0.62, 0.92, 0.02), hold: { at: V(0.035, 1.040, 0.285), axis: V(0.56, 0.74, 0.38) } }, L: { pole: V(0.60, 0.90, 0.05), along: -0.130 } }),
    cast: onWide({ chest: [-12, 6, 1.5], R: sword([-0.3994, 0.8496, 0.0633], point, [-0.350, 1.085, -0.180], edge), L: open }),
    /** A cleric's: shield up on the left, the right hand open to cast. */
    bless: onWide({ chest: [-6, 6, 1.5], shield: [V(0.3932, 0.9372, 0.1342), V(0.9051, 0.1979, 0.3741)], R: { pole: V(-0.46, 0.80, -0.10), free: { at: V(-0.370, 1.165, 0.250), dir: V(-0.45, 0.22, 0.86), back: V(-0.10, -1, 0.10), shape: 'cast' } }, L: { pole: V(0.2924, 1.0942, -0.0126) } }),
    staff: onWide({ chest: [-12, 6, 1.5], R: { pole: V(-0.55, 0.90, -0.12), hold: { at: V(-0.385, 1.060, 0.215), axis: UP, flat: AHEAD } }, L: open }),
  });
  /** A one-hander in each hand, both points up between her and them. */
  STANCES.dual = onWide({ chest: [-13, 7, 1.5], R: guarded([-0.330, 0.975, 0.245], [0.14, 0.60, 0.79], [-0.47, 0.96, -0.12], [0, -0.80, 0.60]), L: other(guarded([-0.365, 1.040, 0.150], [0.30, 0.66, 0.69], [-0.49, 0.99, -0.16], [0, -0.72, 0.70])) });
  /** The same with the left one held the other way up, its blade lying back under her forearm: for daggers. `back` turns it over in the fist. */
  STANCES.reverse = onWide({ chest: [-13, 7, 1.5], R: guarded([-0.330, 0.975, 0.245], [0.14, 0.60, 0.79], [-0.47, 0.96, -0.12], [0, -0.80, 0.60]), L: other(guarded([-0.330, 1.120, 0.190], [0.62, 0.70, 0.35], [-0.50, 1.00, -0.12], [0.10, -0.50, 0.86])) });
  STANCES.reverse.L.hold.back = true;
  /** Walking with two, both hang at her sides. */
  const PAIR = { ...STANCES.stand, shield: undefined, L: { ...legs.L, ...other(STANCES.stand.R) } }, TURNED = { ...PAIR, L: { ...PAIR.L, hold: { ...PAIR.L.hold, back: true, axis: V(0.30, -0.30, 0.90), flat: null } } };
  // A staff stands on the ground however low she settles.
  STANCES.staff.R.hold.at.y -= SETTLE.y;

  /** What shoots has stances and moves of its own: shot-moves.js. */
  const SHOTS = NS.shotMoves || { stances: () => ({}), MOVES: {} };
  Object.assign(STANCES, SHOTS.stances(SOLE));

  // ---------------------------------------------------------- the solver
  const chestOf = pose => { const hips = about(PELVIS, pose.hips[0], turn(pose.hips[1])); return { hips, chest: about(WAIST, WAIST.clone().applyMatrix4(hips), turn(pose.chest)) }; };

  /** A finger's segment as a frame at its lower end. Fingers hinge sideways; a thumb goes where it likes. */
  function phalanx([a, b], thumb) {
    const y = b.clone().sub(a), long = y.length(); y.normalize();
    if (thumb) return frame(a, y, V(0.02, 0.35, 1)).scale(V(1, long, 1));
    const x = V(1, 0, 0).addScaledVector(y, -y.x).normalize();
    return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)).scale(V(1, long, 1)).setPosition(a);
  }
  const BELT = frame(V(REST.H.x - 0.125, 0.945, -0.040), V(-0.06, 0.56, 0.83), V(1, 0, 0));
  const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1), OVER = new THREE.Matrix4().makeRotationZ(Math.PI);

  /** The outside of a leg at a height, before (`way` 1) or behind (-1) a place `x` across; null where it does not reach. */
  function shank(j, x, y, way) {
    const [a, b] = y > j.K.y ? [j.H, j.K] : [j.K, j.A]; if (y > j.H.y || y < Math.min(j.K.y, j.A.y)) return null;
    const t = clamp((a.y - y) / Math.max(1e-3, a.y - b.y), 0, 1), knee = Math.max(0, 1 - Math.abs(y - j.K.y + 0.03) / 0.20), r = 0.080 + (way > 0 ? 0.046 : 0.020) * knee, off = Math.abs(x - lerp(a.x, b.x, t)) / (r + 0.060);
    return off >= 1 ? null : lerp(a.z, b.z, t) + way * (r * Math.sqrt(1 - off * off) + 0.014);
  }
  /** Hangs one cloth from her hips, down over whichever leg is in its way. */
  function drape(out, name, hips, pose, joints) {
    const way = name === 'front' ? 1 : -1, rows = CLOTH[name], [dx, dz, dy] = pose.drift || [0, 0, 0], sway = (pose.sway && pose.sway[name === 'cape' ? 'back' : name]) || [0, 0], root = name === 'cape' ? rows[0][0] : 1, side = way > 0 ? 1 : -0.45, soft = 0.018, lap = pose.floor ? { from: joints.R.H.clone().add(joints.L.H).multiplyScalar(0.5), down: joints.R.K.clone().add(joints.L.K).multiplyScalar(0.5), x: V(1, 0, 0).transformDirection(hips) } : null;
    if (lap) { lap.down.sub(lap.from).normalize(); lap.x.addScaledVector(lap.down, -lap.x.dot(lap.down)).normalize(); lap.up = lap.down.clone().cross(lap.x); }
    const cols = [-1, 1].map(s => {
      const rest = rows.map(([y, x, z]) => V(s * x, y, z)), now = [];
      rest.forEach((q, r) => {
        const t = clamp((root - q.y) / 0.55, 0, 1.2), p = q.clone().applyMatrix4(hips).add(V((dx * t ** 1.3) * side + sway[0] * t, way > 0 ? -dy * t : 0, way * dz * t + sway[1] * t));
        if (!r) { now.push(p); return; }
        // Pushed out by a knee it swings up, because it cannot get longer.
        const above = now[r - 1], long = rest[r].distanceTo(rest[r - 1]) * (1 + (way > 0 ? dy : 0)); let q1 = p.clone();
        for (let i = 0; i < 3; i++) {
          let z = p.z; for (const j of Object.values(joints)) { const lim = shank(j, q1.x, q1.y, way); if (lim != null) { const d = way * (lim - z); z += way * (d > soft ? d : d < -soft ? 0 : (d + soft) ** 2 / (4 * soft)); } }
          const run = V(p.x - above.x, 0, z - above.z), flat = Math.min(run.length(), long * 0.93); run.setLength(flat || 1e-6);
          q1 = above.clone().add(run).add(V(0, -Math.sqrt(long * long - flat * flat), 0));
        }
        now.push(q1);
      });
      // Off her feet it goes with her thighs instead of hanging, and lies on the ground.
      if (pose.floor) now.forEach((q, r) => { const p = rest[r].clone().applyMatrix4(hips); if (r > 1) { const over = lap.from.clone().addScaledVector(lap.down, REST.H.y - rest[r].y + 0.04).addScaledVector(lap.x, rest[r].x).addScaledVector(lap.up, way * 0.105); p.lerp(over, r > 2 ? 1 : 0.6); } q.lerp(p, pose.floor); q.y = Math.max(q.y, 0.012 + 0.004 * r); });
      return { rest, now };
    });
    const basis = (kind, r, c) => {
      const line = cols[c][kind], x = cols[1][kind][r].clone().sub(cols[0][kind][r]), y = line[Math.max(0, r - 1)].clone().sub(line[Math.min(rows.length - 1, r + 1)]).normalize(); x.addScaledVector(y, -x.dot(y)).normalize();
      return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)).setPosition(line[r]);
    };
    rows.forEach((_, r) => { for (const c of [0, 1]) out[`${name}${r}${c}`] = basis('now', r, c).multiply(basis('rest', r, c).invert()); });
  }

  /** Keeps an open hand within what a wrist can do: tipped no more than so far to the thumb or the other way. The palm faces where it did. */
  function relax(m, f, left) {
    const s = left ? -1 : 1, tip = Math.asin(clamp(V(s, 0, 0).transformDirection(m).dot(f), -1, 1)) / DEG, over = tip - clamp(tip, -32, 26);
    return over ? m.clone().multiply(new THREE.Matrix4().makeRotationZ(-s * over * DEG)) : m;
  }
  /**
   * The forearm turned with the hand, as the two bones in a real one are, so all that is left to the wrist is the little
   * it bends. The elbow's own plate stays with the way the arm folds and covers where the turning starts.
   */
  function follow(rest, now, hand, left) {
    const line = o => o.W.clone().sub(o.E).normalize(), hung = spin(NS.hand.free(V(0, 0, 0), line(rest), V(left ? 1 : -1, 0, 0.25))), q = spin(hand).multiply(hung.invert());
    return new THREE.Quaternion().setFromUnitVectors(line(rest).applyQuaternion(q), line(now)).multiply(q);
  }

  /** Every bone's matrix for a pose (from the model's place at rest to where it is now), where held things hang, and the joints. */
  function solve(pose) {
    const { hips, chest } = chestOf(pose), out = { hips, chest }, joints = {}, hung = {}, sockets = {};
    out.collar = pose.collar ? chest.clone().multiply(about(NAPE, NAPE.clone().add(pose.collar[0]), turn(pose.collar[1]))) : chest.clone();
    out.head = turn(pose.head); out.head.setPosition(NOD.clone().applyMatrix4(out.collar).sub(SKULL.clone().applyMatrix4(out.head)));
    let above = out.head; TAIL.forEach((at, i) => { const [lift, roll] = pose.tail ? pose.tail(i) : [0, 0]; above = out[`tail${i}`] = above.clone().multiply(about(at, at, turn([0, lift, roll])));
      if (pose.floor) { // it lies on the ground rather than going through
        const low = 0.070 * pose.floor - at.clone().applyMatrix4(above).y; if (low > 0) above = out[`tail${i}`] = new THREE.Matrix4().makeTranslation(0, low, 0).multiply(above);
        const from = at.clone().applyMatrix4(above), long = 0.10, down = V(0, -1, 0).transformDirection(above), least = clamp((0.065 * pose.floor - from.y) / long, -1, 0.6);
        if (down.y < least) { const flat = V(down.x, 0, down.z).normalize().multiplyScalar(Math.sqrt(1 - least * least)).add(V(0, least, 0)), q = new THREE.Quaternion().setFromUnitVectors(down, flat); above = out[`tail${i}`] = about(from, from, new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(above); }
        // It is a broad sheet, so near the ground it turns to lie flat rather than on its edge.
        const near = pose.floor * ease((0.46 - from.y) / 0.18); if (near > 0) { const run = V(0, -1, 0).transformDirection(above), wide = V(1, 0, 0).transformDirection(above), level = run.clone().cross(UP).normalize(); if (level.dot(wide) < 0) level.negate(); const by = Math.atan2(wide.clone().cross(level).dot(run), wide.dot(level)); above = out[`tail${i}`] = about(from, from, new THREE.Matrix4().makeRotationAxis(run, by * near)).multiply(above); }
      } });

    for (const s of SIDES) {
      const p = pose[s], left = s === 'L', fit = q => (left ? flipX(q) : q.clone()), rest = {}, now = {};
      for (const j of 'SEWHKA') rest[j] = fit(REST[j]);
      const limb = (a, b, face) => frame(now[a], now[a].clone().sub(now[b]), face).multiply(frame(rest[a], rest[a].clone().sub(rest[b]), AHEAD).invert());
      const mid = (a, b, t, j) => about(rest[j], now[j], halfway(a, b, t)), put = (bone, m) => { out[bone + s] = m; };

      // Arms: what a hand holds says where the wrist goes, and the elbow follows.
      now.S = rest.S.clone().add(V(!left ? 0 : pose.broad != null ? pose.broad : pose.shrug ? 0.010 : 0, pose.shrug ? pose.shrug[s] : 0, 0)).applyMatrix4(chest);
      const a = rest.S.distanceTo(rest.E), b = rest.E.distanceTo(rest.W); had = Object.keys(sockets); let hold = p.hold, shape = 'grip', lean = 0, m, upper, fore;
      if (p.along) { const at = sockets.right; hold = { at: V(0, p.along, 0).applyMatrix4(at), axis: V(0, 1, 0).transformDirection(at), most: p.most }; }
      if (left && pose.shield) { sockets.shield = frame(pose.shield[0], pose.shield[1], pose.shieldUp || V(0.07, -1, 0)); const { at, axis } = NS.gear.HANDLE; hold = { at: at.clone().applyMatrix4(sockets.shield), axis: axis.clone().transformDirection(sockets.shield) }; }
      if (p.arm) { // each part turned from the one it hangs on, see `mix`
        const on = (j, q) => about(rest[j], now[j], new THREE.Matrix4().makeRotationFromQuaternion(q)), q = spin(chest).multiply(p.arm.turns[0]); upper = on('S', q); now.E = rest.E.clone().applyMatrix4(upper);
        fore = on('E', q.multiply(p.arm.turns[1])); now.W = rest.W.clone().applyMatrix4(fore); m = new THREE.Matrix4().makeRotationFromQuaternion(q.multiply(p.arm.turns[2])).setPosition(now.W); shape = null;
      } else if (hold) { const h = NS.hand.solve(now.S, a, b, p.pole, hold, left); now.E = h.E; now.W = h.W; m = h.hand; lean = h.lean; }
      else { const h = NS.hand.bend(now.S, p.free.at, a, b, p.pole); now.E = h.E; now.W = h.W; m = NS.hand.free(now.W, p.free.dir, p.free.back); if (p.free.shape === 'cast') m = relax(m, now.W.clone().sub(now.E).normalize(), left); shape = p.free.shape; }
      const face = left ? V(0.15, 0, 1) : V(-0.15, 0, 1); if (!p.arm) { upper = limb('S', 'E', p.face || face); fore = limb('E', 'W', p.face || face); }
      put('upper', upper); const plain = limb('E', 'W', p.face || face); if (!p.arm) fore = about(rest.W, now.W, new THREE.Matrix4().makeRotationFromQuaternion(follow(rest, now, m, left))); put('fore', fore); put('hand', m);
      put('shoulder', mid(chest, upper, 0.40, 'S')); put('lames', mid(chest, upper, 0.75, 'S')); put('elbow', mid(upper, plain, 0.5, 'E'));
      if (p.arm) { p.arm.fingers.forEach((f, i) => put(FINGERS[i], m.clone().multiply(f))); for (const [n, k] of Object.entries(p.arm.hung)) sockets[n] = m.clone().multiply(k); }
      else NS.hand.segments(shape, lean).forEach((seg, i) => { let f = phalanx(seg, i > 11); if (left) f = MIRROR.clone().multiply(f).multiply(MIRROR); put(FINGERS[i], m.clone().multiply(f)); });
      if (shape === 'grip') { /* a fist on a shield's handle can hold a haft as well */ const back = V(0, 0, left ? -1 : 1).transformDirection(m), held = hold.twist && V(left ? 1 : -1, Math.tan(lean), 0).normalize().transformDirection(m); sockets[left ? 'left' : 'right'] = NS.hand.socket(m, lean, left, held ? back.applyAxisAngle(held, hold.twist * DEG * (left ? -1 : 1)) : hold.flat); if (hold.back) sockets[left ? 'left' : 'right'].multiply(OVER); if (!left && pose.empty) sockets.right.scale(V(1e-4, 1e-4, 1e-4)); /* what was in it is in the air */ }
      if (shape === 'cast') { // the magic floats over her palm, or before it once that is turned away
        const palm = V(0, 0, -1).transformDirection(m), off = clamp(1 - palm.y, 0, 1), at = V(0, 0.078, -0.028).applyMatrix4(m).addScaledVector(palm.lerp(UP, 1 - off).normalize(), 0.105), [x, y, z, size, loose] = pose.magic || [0, 0, 0, 1, 0];
        sockets.palm = frame(at.lerp(V(x, y, z), loose), UP, AHEAD).scale(V(1, 1, 1).multiplyScalar(Math.max(size, 1e-3)));
      }
      hung[s] = Object.keys(sockets).filter(n => !had.includes(n));

      // Legs: the ankle is where it is put. Out of reach, both bones give a little rather than lift the foot.
      now.H = rest.H.clone().applyMatrix4(hips); now.A = p.ankle.clone();
      const thigh = rest.H.distanceTo(rest.K), shin = rest.K.distanceTo(rest.A), give = Math.max(1, now.H.distanceTo(now.A) / ((thigh + shin) * 0.998));
      now.K = NS.hand.bend(now.H, now.A, thigh * give, shin * give, p.knee).E; now.give = give;
      const toe = p.toe.clone().normalize(), long = (from, to, face) => frame(now[from], now[from].clone().sub(now[to]), face).scale(V(1, give, 1)).multiply(frame(rest[from], rest[from].clone().sub(rest[to]), AHEAD).invert());
      const shinFace = p.front.clone().lerp(toe, 0.3), high = limb('H', 'K', p.front), low = limb('K', 'A', shinFace);
      put('thigh', long('H', 'K', p.front)); put('shin', long('K', 'A', shinFace)); put('tasset', mid(hips, high, 0.9, 'H')); put('knee', mid(high, low, 0.4, 'K'));
      const foot = frame(now.A, UP, toe).multiply(new THREE.Matrix4().makeRotationX((p.pitch || 0) * DEG)), was = frame(rest.A, UP, fit(REST.toe)).invert(), ball = V(0, 0.012 - SOLE, BALL);
      put('foot', foot.clone().multiply(was)); put('toe', foot.multiply(about(ball, ball, turn([0, -(p.bend || 0), 0]))).multiply(was));
      joints[s] = now;
    }
    for (const c of Object.keys(CLOTH)) drape(out, c, c === 'cape' ? chest : hips, pose, joints);
    sockets.belt = hips.clone().multiply(BELT); // a quiver, behind her right hip, its mouth forward
    return { bones: out, sockets, joints, hung };
  }

  // --------------------------------------------------------------- walk
  /** One turn of the walk carries her this far, in this many seconds; a foot is down for this much of it. */
  const STRIDE = 1.34, SECONDS = 1.20, DUTY = 0.62;
  /** Her feet land this far either side of one line, and the moving one swings out this much to pass the other. */
  const TRACK = 0.040, PASS = 0.055;
  const keyed = (keys, t) => { const i = Math.max(1, keys.findIndex(k => k[0] >= t)), [a, x] = keys[i - 1], [b, y] = keys[i]; return lerp(x, y, ease((t - a) / (b - a))); };
  /** The foot tips: toes up as the heel lands, flat, then the heel lifts and the boot rolls over its ball. */
  const PITCH = [[0, -20], [0.10, 0], [0.40, 0], [0.67, 60], [0.72, 57], [0.90, -17], [1, -20]], BEND = [[0, 0], [0.40, 0], [0.67, 60], [0.80, 5], [1, 0]];
  /** One foot, `t` of the way round from landing on its heel. On the ground it goes back exactly as fast as she goes forward. */
  function step(t, left) {
    const far = STRIDE * DUTY / 2, s = left ? 1 : -1, toe = V(s * 0.07, 0, 1).normalize(), pitch = keyed(PITCH, t), bend = Math.min(Math.max(0, pitch), keyed(BEND, t)); let z = far - t * STRIDE, lift = 0, out = TRACK;
    if (t > DUTY) {
      const u = (t - DUTY) / (1 - DUTY), v = -STRIDE * (1 - DUTY); // the swing leaves and lands at the ground's own speed
      z = -far * (2 * u ** 3 - 3 * u * u + 1) + v * (u ** 3 - 2 * u * u + u) + far * (3 * u * u - 2 * u ** 3) + v * (u ** 3 - u * u);
      lift = 0.045 * Math.sin(Math.PI * u) ** 1.5; out += PASS * Math.sin(Math.PI * u) ** 2;
    }
    return plant(s, { t, z, lift, out, pitch, bend }, toe);
  }
  /** A foot put down, or on its way. Tipping happens about whatever touches the ground: the heel, or the ball of the foot. */
  function plant(s, { z, lift, out, pitch, bend }, toe = V(s * 0.07, 0, 1).normalize()) {
    const f = pitch > 0 ? BALL : HEEL, c = Math.cos(pitch * DEG), n = Math.sin(pitch * DEG), on = V(s * out, SOLE + lift, z - 0.014);
    on.addScaledVector(toe, f - (f * c - SOLE * n)); on.y += -SOLE + SOLE * c + f * n;
    return { ankle: on, toe, front: V(s * 0.05, 0, 1), knee: V(s * 0.09, 0.55, z + 1.5), pitch, bend };
  }
  /** What her arms do on the move: which stance they start from, how far each swings, in degrees, and where they are carried. */
  const CARRY = {
    lunge: { as: 'stand', R: 16, L: 8, close: 3 }, stand: { as: 'stand', R: 16, L: 8, close: 3 }, rest: { as: 'rest', R: 22, L: 22, close: 3 },
    heft: { as: 'heft', R: 2.5, L: 0 }, bless: { as: 'stand', right: 'bless', R: 2.5, L: 8 }, cast: { as: 'cast', right: 'stand', R: 14, L: 2.5, close: 3 }, staff: { as: 'staff', R: 6, L: 2.5, move: { R: V(0.02, 0.055, -0.03) } }, dual: { as: PAIR, R: 16, L: 14, close: 3 }, reverse: { as: TURNED, R: 16, L: 14, close: 3 },
    bow: { as: 'bow', R: 2, L: 2 }, crossbow: { as: 'crossbow', R: 2, L: 0 },
  };
  /** Puts an arm, and the shield if it has one, where `go` moves it to. */
  function put(pose, s, p, go, shield) {
    const at = q => q.clone().applyMatrix4(go), way = q => q && q.clone().normalize().transformDirection(go);
    Object.assign(pose[s], { pole: at(p.pole), along: p.along, hold: p.hold && { at: at(p.hold.at), axis: way(p.hold.axis), flat: way(p.hold.flat), dir: way(p.hold.dir), back: p.hold.back, loose: p.hold.loose }, free: p.free && { at: at(p.free.at), dir: way(p.free.dir), back: way(p.free.back), shape: p.free.shape } });
    if (shield) { pose.shield = [at(shield[0]), way(shield[1])]; pose.shieldUp = way(V(0.07, -1, 0)); }
  }
  /** Her walk, with a stance's gear: hips shifting and tilting over the leg she stands on, shoulders answering, back straight. `t` is 0 as the right heel lands, 1 when it lands again. */
  function walk(stance, t) {
    t = ((t % 1) + 1) % 1;
    const { as, right: down, close = 0, move = {}, ...swing } = CARRY[stance], base = STANCES[as] || as, wave = (n, at) => Math.cos(TAU * n * (t - at)), ahead = wave(1, 0), over = wave(1, 0.31);
    const pose = {
      hips: [PELVIS.clone().add(V(-0.034 * over, -0.027 + 0.016 * wave(2, 0.28), 0)), [9 * ahead, 0, -6 * over]], chest: [-7 * ahead, 0.5, 3 * over], head: [-1.5 * ahead, 0, 1.2 * over],
      R: step(t, false), L: step((t + 0.5) % 1, true),
      sway: { front: [0.014 * wave(1, 0.44), -0.012 + 0.012 * wave(2, 0.16)], back: [0.018 * wave(1, 0.48), -0.022 + 0.014 * wave(2, 0.20)] },
      tail: i => [5 + 2.4 * wave(2, 0.12 + 0.05 * i), 4.2 * wave(1, 0.42 + 0.07 * i)], shot: base.shot,
    };
    // Her arms keep their places on her chest, and swing from the shoulder against the legs.
    const on = chestOf(pose).chest;
    for (const s of SIDES) {
      const left = s === 'L', from = !left && down ? STANCES[down] : base, carried = on.clone().multiply(chestOf(from).chest.invert()), p = from[s], S = (left ? flipX(REST.S) : REST.S.clone()).applyMatrix4(on), go = about(S, S.clone().add(move[s] || V(0, 0, 0)), turn([0, (left ? -1 : 1) * swing[s] * ahead, left ? (base.L.hold ? -close : 0) : close])).multiply(carried);
      put(pose, s, p, go, left && base.shield);
    }
    return pose;
  }

  // ---------------------------------------------------------------- run
  /**
   * A low sprint, after the owner's one-handed clip: leaning far forward, each leg driving out straight behind and
   * kicking up high, the knee staying low in front. Both feet are off the ground twice a turn.
   */
  const RUN = { STRIDE: 3.30, SECONDS: 0.56, DUTY: 0.31, TRACK: 0.036, LAND: 0.350 }, LOW = 34;
  /** A smooth curve through [moment, value] keys that leaves and arrives at the given speeds. */
  const curve = (keys, t, v0, v1) => {
    const i = Math.max(1, keys.findIndex(k => k[0] >= t)), n = keys.length - 1, slope = j => (j === 0 ? v0 : j === n ? v1 : (keys[j + 1][1] - keys[j - 1][1]) / (keys[j + 1][0] - keys[j - 1][0]));
    const [a, x] = keys[i - 1], [b, y] = keys[i], w = b - a, u = (t - a) / w, uu = u * u, uuu = uu * u;
    return x * (2 * uuu - 3 * uu + 1) + slope(i - 1) * w * (uuu - 2 * uu + u) + y * (3 * uu - 2 * uuu) + slope(i) * w * (uuu - uu);
  };
  /**
   * Her leg in the air, read off the clip frame by frame: how far the thigh is swung forward and how far the knee
   * is bent, in degrees. It joins on to wherever the ground left the leg, and to where it lands.
   */
  const THIGH = [[0.36, -52], [0.43, -56], [0.50, -44], [0.57, -23], [0.64, 6], [0.71, 34], [0.786, 46], [0.857, 46], [0.93, 38]];
  const KNEE = [[0.36, 20], [0.43, 36], [0.50, 54], [0.57, 72], [0.64, 92], [0.71, 96], [0.786, 76], [0.857, 44], [0.93, 20]];
  const RUN_PITCH = [[0, -12], [0.05, 0], [0.18, 0], [0.31, 72], [0.36, 86], [0.44, 104], [0.57, 98], [0.66, 86], [0.76, 36], [0.86, 0], [0.94, -14], [1, -12]], RUN_BEND = [[0, 0], [0.18, 0], [0.30, 62], [0.40, 10], [1, 0]];
  const LONG = [REST.H.distanceTo(REST.K), REST.K.distanceTo(REST.A)];
  /** Thigh and knee angles that put an ankle there, seen from the side. */
  const angles = (H, A) => { const z = A.z - H.z, y = H.y - A.y, d = Math.min(Math.hypot(z, y), (LONG[0] + LONG[1]) * 0.998), [a, b] = LONG; return [(Math.atan2(z, y) + Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1))) / DEG, 180 - Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1)) / DEG]; };
  /** One leg of the run; `hip(t)` is where its hip is at a moment of this leg's own turn. */
  function stride(t, left, hip) {
    const s = left ? 1 : -1, at = t => ({ pitch: keyed(RUN_PITCH, t), bend: keyed(RUN_BEND, t) }), down = t => plant(s, { ...at(t), z: RUN.LAND - t * RUN.STRIDE, lift: 0, out: RUN.TRACK });
    if (t <= RUN.DUTY) return down(t);
    const from = angles(hip(RUN.DUTY), down(RUN.DUTY).ankle), to = angles(hip(1), plant(s, { ...at(1), z: RUN.LAND, lift: 0, out: RUN.TRACK }).ankle);
    const [thigh, knee] = [THIGH, KNEE].map((keys, i) => { const all = [[RUN.DUTY, from[i]], ...keys, [1, to[i]]], n = all.length; return curve(all, t, (all[1][1] - from[i]) / (all[1][0] - RUN.DUTY), (to[i] - all[n - 2][1]) / (1 - all[n - 2][0])) * DEG; });
    const H = hip(t), foot = plant(s, { ...at(t), z: 0, lift: 0, out: RUN.TRACK + 0.030 * Math.sin(Math.PI * (t - RUN.DUTY) / (1 - RUN.DUTY)) });
    foot.ankle.y = H.y - LONG[0] * Math.cos(thigh) - LONG[1] * Math.cos(thigh - knee); foot.ankle.z = H.z + LONG[0] * Math.sin(thigh) + LONG[1] * Math.sin(thigh - knee);
    // The knee points ahead of the thigh, whichever way that is swung.
    foot.knee = V(s * 0.09, H.y - Math.cos(thigh) + 1.5 * Math.sin(thigh), H.z + Math.sin(thigh) + 1.5 * Math.cos(thigh));
    return foot;
  }
  /**
   * How she carries things at a run, placed as on a chest at rest and turned about the shoulder by `back` degrees:
   * -LOW undoes her lean. `swing` is how far that rocks with her legs. `pump` is a bent arm driving:
   * degrees [middle, swing, elbow]. A sword trails at arm's length; a two-handed weapon lies along her
   * right hip with its head low behind, after the owner's two clips: right palm under it taking the weight,
   * both thumbs towards the head, ready to swing. `dir` is where the fingers point, bending the wrist half-way there.
   */
  const trailing = { ...STANCES.stand.R, back: 31, swing: 5, close: 4 }, spell = { ...open, back: -LOW, swing: 5 };
  const guard = { L: { back: -26, swing: 15, pole: V(0.36, 1.10, -0.06) }, shield: [V(0.335, 1.060, 0.215), V(0.76, 0.06, 0.65)] };
  const RUNNING = {
    lunge: { R: trailing, ...guard },
    rest: { R: { pump: [-8, 40, 78] }, L: { pump: [-8, 40, 78] } },
    heft: { R: { back: -LOW, swing: 4, pole: V(-0.10, 1.05, -0.50), hold: { at: V(-0.250, 0.970, 0.120), axis: V(-0.60, -0.33, -0.73), dir: V(-1, 0.30, 0) } }, L: { pole: V(0.50, 1.00, 0.20), along: -0.130, back: -LOW, swing: 4 } },
    bless: { R: { pole: flipX(spell.pole), free: { at: flipX(spell.free.at), dir: flipX(spell.free.dir), back: flipX(spell.free.back), shape: 'cast' }, back: -LOW, swing: 5 }, L: guard.L, shield: guard.shield },
    cast: { R: trailing, L: spell },
    staff: { R: { back: -LOW, swing: 9, pole: V(-0.44, 1.10, -0.30), hold: { at: V(-0.345, 0.985, 0.060), axis: V(-0.10, 0.30, 0.95), flat: UP } }, L: spell },
  };
  RUNNING.stand = RUNNING.lunge;
  RUNNING.dual = { R: trailing, L: { ...other(trailing), back: 31, swing: 5, close: -4 } };
  RUNNING.reverse = { R: trailing, L: { pole: TURNED.L.pole, hold: TURNED.L.hold, back: 22, swing: 9, close: -4 } };
  /** Running, the bow hangs level in her left hand and the arrow is away; a crossbow goes across her. */
  RUNNING.bow = { R: { pump: [-8, 40, 78] }, L: { pole: V(0.30, 1.08, -0.20), hold: { at: V(0.300, 0.860, 0.040), axis: V(-0.06, 0.12, 0.99), flat: V(0, -1, 0).cross(V(-0.06, 0.12, 0.99)) }, back: 14, swing: 12 } };
  RUNNING.crossbow = { R: { back: -LOW, swing: 4, pole: V(-0.46, 1.00, -0.24), hold: { at: V(-0.150, 1.030, 0.175), axis: V(0.66, 0.12, 0.74), flat: UP.clone().cross(V(0.66, 0.12, 0.74)) } }, L: { pole: V(0.50, 0.96, 0.16), along: 0.200, back: -LOW, swing: 4 } };
  /** Her run, leaning into it: lowest over the foot she lands on, highest between steps, arms driving against the legs. `t` as in `walk`. */
  function run(stance, t) {
    t = ((t % 1) + 1) % 1;
    const wave = (n, at) => Math.cos(TAU * n * (t - at)), drive = wave(1, 0.86), over = wave(1, 0.15), rise = wave(2, 0.47), carried = RUNNING[stance];
    const hipsAt = t => { const w = (n, at) => Math.cos(TAU * n * (t - at)); return [PELVIS.clone().add(V(-0.020 * w(1, 0.15), -0.066 + 0.034 * w(2, 0.47), 0)), [14 * w(1, 0.86), 20, -4 * w(1, 0.15)]]; };
    // Each leg counts from its own landing, half a turn apart.
    const hip = (left, late) => own => (left ? flipX(REST.H) : REST.H.clone()).applyMatrix4(about(PELVIS, ...(([to, rot]) => [to, turn(rot)])(hipsAt(own + late))));
    const pose = {
      hips: hipsAt(t), chest: [-12 * drive, LOW + 2 * rise, 2 * over], head: [-2 * drive, 9, 0.8 * over],
      R: stride(t, false, hip(false, 0)), L: stride((t + 0.5) % 1, true, hip(true, 0.5)),
      sway: { front: [0.012 * wave(1, 0.30), -0.050 + 0.015 * wave(2, 0.10)], back: [0.022 * wave(1, 0.36), -0.130 + 0.030 * wave(2, 0.12)] },
      tail: i => [13 - 1.5 * i + 4.5 * wave(2, 0.52 + 0.07 * i), 5 * wave(1, 0.34 + 0.08 * i)],
    };
    if (stance === 'crossbow') pose.shot = STANCES.crossbow.shot;
    const on = chestOf(pose).chest;
    for (const s of SIDES) {
      const left = s === 'L', c = carried[s], S = left ? flipX(REST.S) : REST.S, fit = q => (left ? flipX(q) : q); let p = c, go = on;
      if (c.pump) {
        // Her arm goes back as the leg on its own side comes forward.
        const [mid, swing, elbow] = c.pump, a = (mid + (left ? -1 : 1) * swing * drive) * DEG, b = a - (elbow - 10 * Math.sin(a)) * DEG, dir = (x, q) => fit(V(x, -Math.cos(q), -Math.sin(q)).normalize());
        const E = S.clone().addScaledVector(dir(-0.30, a), REST.S.distanceTo(REST.E)), fore = dir(0.10, b);
        p = { pole: E, free: { at: E.clone().addScaledVector(fore, REST.E.distanceTo(REST.W)), dir: fore, back: V(left ? 1 : -1, 0, 0.1), shape: 'rest' } };
      } else go = on.clone().multiply(about(S, S, turn([0, c.back + (left ? -1 : 1) * c.swing * drive, c.close || 0])));
      put(pose, s, p, go, left && carried.shield);
    }
    return pose;
  }

  // ------------------------------------------------------- moves in place
  /** A curve through [moment, value] keys that rests at every peak and never goes past one, so a held pose holds. */
  function glide(keys, t) {
    const n = keys.length - 1, i = Math.min(n, Math.max(1, keys.findIndex(k => k[0] >= t))), rise = j => (keys[j + 1][1] - keys[j][1]) / (keys[j + 1][0] - keys[j][0]);
    const slope = j => { if (j === 0 || j === n) return 0; const a = rise(j - 1), b = rise(j); return a * b <= 0 ? 0 : 2 * a * b / (a + b); };
    const [a, x] = keys[i - 1], [b, y] = keys[i], w = b - a, u = clamp((t - a) / w, 0, 1), uu = u * u, uuu = uu * u;
    return x * (2 * uuu - 3 * uu + 1) + slope(i - 1) * w * (uuu - 2 * uu + u) + y * (3 * uu - 2 * uuu) + slope(i) * w * (uuu - uu);
  }
  /**
   * One diagonal cut with a one-hander, after the owner's sword and shield clip: the weapon goes up behind her shoulder
   * with the shield covering, waits, then comes down across her as she steps in -- hips, chest, elbow, hand, blade, each
   * a little after the last -- and she stays low a moment before drawing back. Seconds; each key says only what it changes, and the stance is both ends.
   * Hand, elbow (`pole`) and shield are placed as on a chest at rest; `axis`, where the blade should point, is the world's.
   * In place of `at`, `aim` is a way from the shoulders, the world's, and `use` how much of her arms' length goes into it:
   * a blow lands with them straight, for reach. `edge` is the way the blade should cut, the world's. `open` lets the weapon lie along the arm, the hilt slanting across her palm.
   * A foot is [across, ahead, toes out in degrees, lift, heel up in degrees]. `tail` and `sway` lag what drives them.
   */
  const SLASH = {
    seconds: 2.45, hit: 0.90, stances: ['lunge', 'cast', 'dual', 'reverse'],
    keys: [
      { t: 0 },
      // Out to the side first, clear of her ribs.
      { t: 0.17, hips: [0.022, 0.890, -0.105], turn: [-14, 3, 3], chest: [-24, 2, 3], head: [18, 2, -2], neck: [4, -3, -4], shrug: 0.008, at: [-0.560, 1.235, 0.010], axis: [-0.15, 0.80, 0.58], pole: [-0.400, 1.165, -0.100],
        shield: [0.330, 1.010, 0.230], face: [0.70, 0.16, 0.68], R: [-0.250, 0.165, -9, 0, 0], L: [0.235, -0.213, 32, 0, 0], tail: [3, 4], front: [0, 0.01], back: [0, -0.01] },
      // The elbow draws back at the height of her shoulder, hand beside her head. The blade is never in line with
      // her forearm: there her wrist would have no one way to turn.
      { t: 0.36, hips: [0.026, 0.878, -0.138], turn: [-26, 0, 3], chest: [-44, -6, 6], head: [6, 2, -2], neck: [0, 0, 0], shrug: 0.020, at: [-0.490, 1.555, -0.110], axis: [-0.05, 0.84, -0.54], pole: [-0.402, 1.310, -0.165],
        shield: [0.285, 1.075, 0.290], face: [0.52, 0.14, 0.84], R: [-0.210, 0.110, -8, 0, 0], L: [0.225, -0.213, 32, 0, 0], tail: [3, 4], front: [0, 0.02], back: [0, 0] },
      { t: 0.55, hips: [0.028, 0.868, -0.150], turn: [-30, -1, 3], chest: [-53, -9, 7], head: [5, 3, -2], neck: [0, 0, 0], shrug: 0.026, at: [-0.430, 1.590, -0.225], axis: [0.05, 0.62, -0.78], pole: [-0.382, 1.335, -0.190],
        shield: [0.280, 1.070, 0.300], face: [0.50, 0.18, 0.84], R: [-0.200, 0.090, -8, 0.006, 10], L: [0.225, -0.213, 32, 0, 0], tail: [2, 5], front: [0, 0.02], back: [0, 0] },
      // Her hips go first; the blade falls back behind her.
      { t: 0.65, hips: [0.020, 0.868, -0.040], turn: [-10, 5, 1], chest: [-36, 0, 4], head: [3, 4, 0], neck: [0, 0, 0], shrug: 0.030, at: [-0.385, 1.625, -0.265], axis: [0.10, 0.30, -0.95], pole: [-0.402, 1.395, -0.150],
        shield: [0.300, 1.080, 0.270], face: [0.58, 0.14, 0.80], R: [-0.190, 0.220, -6, 0.060, 0], L: [0.225, -0.213, 32, 0, 6], tail: [6, 4], front: [0, 0], back: [0, -0.02] },
      // Then her chest and elbow, pointing where the cut will go, hand and blade still behind.
      { t: 0.74, hips: [0.010, 0.858, 0.040], turn: [3, 10, 0], chest: [-8, 12, 0], head: [2, 6, 0], neck: [0, 0, 0], shrug: 0.028, at: [-0.305, 1.620, 0.050], axis: [0.10, 0.22, -0.97], pole: [-0.285, 1.400, 0.215],
        shield: [0.345, 1.070, 0.170], face: [0.78, 0.10, 0.62], R: [-0.178, 0.385, -5, 0.070, -8], L: [0.225, -0.213, 32, 0, 16], tail: [11, 2], front: [0.01, -0.03], back: [0, -0.05] },
      // The arm opens and the blade whips over.
      { t: 0.81, hips: [0.003, 0.830, 0.110], turn: [14, 14, -2], chest: [16, 20, -3], head: [2, 7, 0], neck: [0, 0, 0], shrug: 0.018, aim: [-0.10, 0.30, 0.95], use: 0.86, axis: [-0.05, 0.98, 0.10], pole: [-0.330, 1.150, 0.260],
        shield: [0.380, 1.035, 0.100], face: [0.89, 0.11, 0.44], R: [-0.167, 0.520, -4, 0.030, -14], L: [0.225, -0.213, 32, 0, 26], tail: [15, -2], front: [0.02, -0.04], back: [0, -0.08] },
      // Shoulder, elbow, wrist and blade in one long line at whatever she is hitting.
      { t: 0.87, hips: [0.000, 0.800, 0.160], turn: [24, 17, -2], chest: [36, 25, -4], head: [2, 8, 0], neck: [0, 0, 0], shrug: 0.012, open: 42, aim: [0.00, 0.06, 1], use: 0.997, axis: [0.02, 0.42, 0.91], pole: [-0.400, 1.080, 0.160],
        shield: [0.397, 1.015, 0.070], face: [0.93, 0.12, 0.34], R: [-0.162, 0.570, -4, 0.004, -8], L: [0.223, -0.207, 29, 0, 38], tail: [16, -5], front: [0.02, -0.04], back: [0, -0.09] },
      { t: 0.95, hips: [0.000, 0.765, 0.180], turn: [30, 19, -4], chest: [48, 31, -6], head: [3, 9, 0], neck: [0, 0, 0], shrug: 0.006, open: 44, aim: [0.12, -0.34, 0.93], use: 0.997, axis: [0.15, 0.02, 0.99], pole: [-0.420, 1.000, 0.200],
        shield: [0.405, 0.985, 0.040], face: [0.95, 0.14, 0.26], R: [-0.160, 0.580, -4, 0, 0], L: [0.220, -0.200, 26, 0, 46], tail: [12, -9], front: [0.03, -0.01], back: [0.02, -0.05] },
      { t: 1.06, hips: [0.000, 0.752, 0.180], turn: [32, 19, -4], chest: [53, 32, -6], head: [4, 9, 0], neck: [0, 0, 0], shrug: 0, open: 42, aim: [0.33, -0.82, 0.46], use: 0.992, axis: [0.40, -0.46, 0.79], pole: [-0.420, 0.950, 0.230],
        shield: [0.405, 0.982, 0.040], face: [0.95, 0.14, 0.26], R: [-0.160, 0.580, -4, 0, 0], L: [0.220, -0.200, 26, 0, 46], tail: [5, -6], front: [0.03, 0.01], back: [0.02, -0.02] },
      { t: 1.34, hips: [0.000, 0.760, 0.172], turn: [30, 18, -4], chest: [50, 30, -5], head: [4, 8, 0], neck: [0, 0, 0], shrug: 0, open: 42, aim: [0.33, -0.83, 0.45], use: 0.988, axis: [0.40, -0.47, 0.78], pole: [-0.420, 0.950, 0.220],
        shield: [0.400, 0.980, 0.050], face: [0.95, 0.14, 0.28], R: [-0.160, 0.580, -4, 0, 0], L: [0.220, -0.200, 26, 0, 43], tail: [3, 2], front: [0, 0], back: [0, 0] },
      { t: 1.62, hips: [0.012, 0.845, 0.020], turn: [6, 10, 0], chest: [6, 16, 0], head: [18, 5, -2], neck: [5, -3, -5], shrug: 0, at: [-0.170, 0.975, 0.310], axis: [0.12, -0.62, 0.78], pole: [-0.45, 1.02, 0.05],
        shield: [0.385, 0.975, 0.120], face: [0.90, 0.16, 0.40], R: [-0.230, 0.325, -5, 0.035, 8], L: [0.238, -0.213, 31, 0, 12], tail: [-3, 3], front: [0, 0.02], back: [0, 0.01] },
      { t: 1.96 },
      { t: 2.45 },
    ],
  };
  /** What her left hand does with a second weapon while the right one cuts: out in front to cover, then drawn back out of the way. [moment, hand, blade, elbow], all on her chest. */
  const COVER = [[0.17, [0.340, 1.090, 0.290], [-0.10, 0.62, 0.78], [0.48, 0.98, -0.08]], [0.36, [0.285, 1.140, 0.350], [-0.22, 0.66, 0.72], [0.46, 1.00, -0.02]], [0.65, [0.290, 1.130, 0.345], [-0.20, 0.66, 0.72], [0.46, 1.00, -0.02]], [0.87, [0.385, 1.050, 0.080], [0.10, 0.62, 0.78], [0.50, 1.04, -0.20]], [1.34, [0.390, 1.030, 0.070], [0.12, 0.60, 0.79], [0.50, 1.02, -0.20]], [1.62, [0.375, 1.040, 0.130], [0.05, 0.64, 0.76], [0.49, 1.00, -0.18]]];
  /**
   * The second weapon's own cut, off the back foot: her chest winds up to the left, then hips, chest, elbow and blade
   * come round to the right while the leading hand covers. Names ending in L are her left arm's. Held the other way
   * up (`fang`) it is driven down like a pick instead.
   */
  const OFFHAND = {
    seconds: 2.30, hit: 0.87, stances: ['dual', 'reverse'],
    keys: [
      { t: 0 },
      { t: 0.17, hips: [0.014, 0.886, -0.085], turn: [-3, 3, 1], chest: [14, 3, -2], head: [16, 2, -1], neck: [4, -3, -4], shrugL: 0.004, atL: [0.545, 1.235, 0.020], axisL: [0.15, 0.80, 0.58], bow: [0.400, 1.165, -0.100], at: [-0.315, 1.070, 0.300], axisc: [0.12, 0.62, 0.78], pole: [-0.48, 0.98, -0.08],
        R: [-0.265, 0.190, -8, 0, 0], L: [0.240, -0.213, 32, 0, 0], tail: [3, -4], front: [0, 0.01], back: [0, -0.01] },
      { t: 0.36, hips: [0.004, 0.876, -0.115], turn: [7, 0, -2], chest: [42, -5, -5], head: [6, 2, 0], neck: [0, 0, 0], shrugL: 0.018, atL: [0.490, 1.555, -0.110], axisL: [0.05, 0.84, -0.54], bow: [0.402, 1.310, -0.165], at: [-0.270, 1.130, 0.345], axisc: [0.22, 0.66, 0.72], pole: [-0.46, 1.00, -0.02],
        R: [-0.250, 0.180, -7, 0, 0], L: [0.236, -0.213, 31, 0, 0], tail: [3, -5], front: [0, 0.02], back: [0, 0] },
      { t: 0.53, hips: [0.002, 0.868, -0.125], turn: [10, -1, -2], chest: [54, -8, -6], head: [5, 3, 0], neck: [0, 0, 0], shrugL: 0.024, atL: [0.430, 1.590, -0.225], axisL: [-0.05, 0.62, -0.78], bow: [0.382, 1.335, -0.190], at: [-0.265, 1.135, 0.345], axisc: [0.22, 0.66, 0.72], pole: [-0.46, 1.00, -0.02],
        R: [-0.245, 0.180, -7, 0.004, 6], L: [0.236, -0.213, 31, 0, 0], tail: [2, -5], front: [0, 0.02], back: [0, 0] },
      { t: 0.63, hips: [0.000, 0.866, -0.030], turn: [-6, 5, 0], chest: [36, 0, -3], head: [3, 4, 0], neck: [0, 0, 0], shrugL: 0.028, atL: [0.385, 1.625, -0.265], axisL: [-0.10, 0.30, -0.95], bow: [0.402, 1.395, -0.150], at: [-0.280, 1.120, 0.330], axisc: [0.20, 0.66, 0.72], pole: [-0.47, 1.00, -0.04],
        R: [-0.225, 0.290, -6, 0.045, 0], L: [0.234, -0.213, 28, 0, 14], tail: [6, -4], front: [0, 0], back: [0, -0.02] },
      { t: 0.72, hips: [0.000, 0.854, 0.050], turn: [-18, 9, 0], chest: [8, 11, 0], head: [2, 6, 0], neck: [0, 0, 0], shrugL: 0.026, atL: [0.305, 1.620, 0.050], axisL: [-0.10, 0.22, -0.97], bow: [0.285, 1.400, 0.215], at: [-0.330, 1.080, 0.230], axisc: [0.08, 0.64, 0.76], pole: [-0.49, 1.02, -0.12],
        R: [-0.205, 0.410, -5, 0.035, -10], L: [0.230, -0.208, 22, 0, 30], tail: [11, -2], front: [0.01, -0.03], back: [0, -0.05] },
      { t: 0.79, hips: [0.000, 0.828, 0.100], turn: [-28, 13, 1], chest: [-16, 18, 2], head: [2, 7, 0], neck: [0, 0, 0], shrugL: 0.016, aimL: [0.10, 0.30, 0.95], useL: 0.86, axisL: [0.05, 0.98, 0.10], bow: [0.330, 1.150, 0.260], at: [-0.375, 1.055, 0.130], axisc: [-0.05, 0.62, 0.78], pole: [-0.50, 1.04, -0.18],
        R: [-0.195, 0.465, -5, 0.004, -8], L: [0.224, -0.200, 16, 0, 42], tail: [15, 2], front: [-0.02, -0.04], back: [0, -0.08], fang: { axisL: [0.05, 0.80, -0.60] } },
      { t: 0.85, hips: [0.000, 0.802, 0.130], turn: [-36, 16, 2], chest: [-32, 23, 3], head: [2, 8, 0], neck: [0, 0, 0], shrugL: 0.010, openL: 42, aimL: [0.00, 0.06, 1], useL: 0.997, axisL: [-0.02, 0.42, 0.91], bow: [0.400, 1.080, 0.160], at: [-0.390, 1.045, 0.080], axisc: [-0.10, 0.62, 0.78], pole: [-0.50, 1.04, -0.20],
        R: [-0.192, 0.480, -5, 0, 0], L: [0.220, -0.192, 12, 0, 50], tail: [16, 5], front: [-0.02, -0.04], back: [0, -0.09], fang: { axisL: [0.02, 0.98, -0.20], openL: 24 } },
      { t: 0.93, hips: [0.000, 0.780, 0.145], turn: [-41, 18, 3], chest: [-42, 28, 5], head: [3, 9, 0], neck: [0, 0, 0], shrugL: 0.004, openL: 44, aimL: [-0.12, -0.34, 0.93], useL: 0.997, axisL: [-0.15, 0.02, 0.99], bow: [0.420, 1.000, 0.200], at: [-0.395, 1.030, 0.065], axisc: [-0.12, 0.60, 0.79], pole: [-0.50, 1.02, -0.20],
        R: [-0.190, 0.485, -5, 0, 0], L: [0.216, -0.184, 9, 0, 55], tail: [12, 9], front: [-0.03, -0.01], back: [-0.02, -0.05], fang: { axisL: [0.00, 0.95, 0.30], openL: 24 } },
      { t: 1.04, hips: [0.000, 0.770, 0.145], turn: [-42, 18, 3], chest: [-46, 29, 5], head: [4, 9, 0], neck: [0, 0, 0], shrugL: 0, openL: 42, aimL: [-0.30, -0.74, 0.60], useL: 0.992, axisL: [-0.38, -0.40, 0.83], bow: [0.420, 0.950, 0.230], at: [-0.395, 1.028, 0.065], axisc: [-0.12, 0.60, 0.79], pole: [-0.50, 1.02, -0.20],
        R: [-0.190, 0.485, -5, 0, 0], L: [0.216, -0.184, 9, 0, 55], tail: [5, 6], front: [-0.03, 0.01], back: [-0.02, -0.02], fang: { axisL: [-0.10, 0.70, 0.70], openL: 24 } },
      { t: 1.28, hips: [0.000, 0.777, 0.138], turn: [-41, 17, 3], chest: [-44, 27, 4], head: [4, 8, 0], neck: [0, 0, 0], shrugL: 0, openL: 42, aimL: [-0.30, -0.75, 0.59], useL: 0.985, axisL: [-0.38, -0.41, 0.82], bow: [0.420, 0.950, 0.220], at: [-0.392, 1.030, 0.072], axisc: [-0.12, 0.60, 0.79], pole: [-0.50, 1.02, -0.20],
        R: [-0.190, 0.485, -5, 0, 0], L: [0.216, -0.184, 9, 0, 52], tail: [3, -2], front: [0, 0], back: [0, 0], fang: { axisL: [-0.10, 0.70, 0.70], openL: 24 } },
      { t: 1.56, hips: [0.012, 0.850, 0.010], turn: [-18, 9, 1], chest: [-22, 13, 2], head: [20, 5, -2], neck: [5, -3, -5], shrugL: -0.004, atL: [0.270, 1.000, 0.290], axisL: [-0.10, 0.40, 0.91], bow: [0.47, 0.96, -0.02], at: [-0.360, 1.000, 0.180], axisc: [0.05, 0.60, 0.79], pole: [-0.48, 0.98, -0.14],
        R: [-0.250, 0.310, -6, 0.030, 6], L: [0.238, -0.208, 24, 0, 18], tail: [-3, -3], front: [0, 0.02], back: [0, 0.01], fang: { axisL: [-0.40, 0.75, 0.52], atL: [0.290, 1.080, 0.270] } },
      { t: 1.90 }, { t: 2.30 },
    ],
  };
  /** A long cut with a two-hander, in the owner's four steps: a step out on the right leg, the left elbow leading, the right shoulder swung round and forward, then arms, wrists and hands reaching out and down. It ends pointing down ahead of her. */
  const CLEAVE = {
    seconds: 2.80, hit: 1.12, stances: ['heft'], chestly: true,
    keys: [
      { t: 0 },
      { t: 0.24, hips: [0.022, 0.888, -0.110], turn: [-18, 2, 3], chest: [-30, 1, 4], head: [14, 2, -2], neck: [2, -2, -2], shrug: 0.010, at: [-0.170, 1.260, 0.250], axis: [-0.36, 0.92, -0.05], pole: [-0.47, 1.05, 0.00], bow: [0.40, 1.02, 0.20],
        R: [-0.250, 0.165, -9, 0, 0], L: [0.235, -0.213, 32, 0, 0], tail: [3, 4], front: [0, 0.01], back: [0, -0.01] },
      { t: 0.46, hips: [0.028, 0.872, -0.145], turn: [-32, -1, 3], chest: [-58, -6, 7], head: [4, 3, -2], neck: [0, 0, 0], shrug: 0.030, at: [-0.235, 1.425, 0.130], axis: [-0.52, 0.66, -0.54], pole: [-0.48, 1.10, -0.06], bow: [0.30, 1.06, 0.30],
        R: [-0.205, 0.100, -8, 0, 0], L: [0.225, -0.213, 32, 0, 0], tail: [3, 5], front: [0, 0.02], back: [0, 0] },
      { t: 0.68, hips: [0.030, 0.862, -0.155], turn: [-35, -2, 3], chest: [-64, -8, 8], head: [3, 4, -2], neck: [0, 0, 0], shrug: 0.034, at: [-0.240, 1.440, 0.110], axis: [-0.55, 0.52, -0.65], pole: [-0.48, 1.11, -0.08], bow: [0.28, 1.08, 0.30],
        R: [-0.200, 0.090, -8, 0.006, 10], L: [0.225, -0.213, 32, 0, 0], tail: [2, 5], front: [0, 0.02], back: [0, 0] },
      // 1. Her right leg steps out, hips turning after it; the weapon stays back.
      { t: 0.82, hips: [0.020, 0.872, -0.030], turn: [-20, 5, 1], chest: [-52, 0, 5], head: [2, 5, 0], neck: [0, 0, 0], shrug: 0.032, at: [-0.200, 1.440, 0.170], axis: [-0.55, 0.50, -0.67], pole: [-0.47, 1.12, -0.02], bow: [0.34, 1.16, 0.32],
        R: [-0.186, 0.270, -6, 0.085, 4], L: [0.225, -0.213, 32, 0, 8], tail: [6, 4], front: [0, 0.01], back: [0, -0.03] },
      // 2. Her left elbow leads, pulling the pommel at the target, the blade still behind her.
      { t: 0.94, hips: [0.010, 0.852, 0.080], turn: [-4, 9, 0], chest: [-30, 9, 1], head: [2, 7, 0], neck: [0, 0, 0], shrug: 0.028, at: [-0.080, 1.430, 0.270], axis: [-0.62, 0.56, -0.55], pole: [-0.44, 1.18, 0.10], bow: [0.44, 1.36, 0.36],
        R: [-0.172, 0.520, -5, 0.030, -14], L: [0.225, -0.213, 32, 0, 22], tail: [12, 3], front: [0.01, -0.03], back: [0, -0.06] },
      // 3. Her right shoulder swings round and forward, and the arms start to open.
      { t: 1.04, hips: [0.002, 0.815, 0.150], turn: [12, 13, -1], chest: [2, 18, -2], head: [2, 8, 0], neck: [0, 0, 0], shrug: 0.020, aim: [-0.04, 0.26, 0.96], use: 0.90, axisw: [-0.14, 0.97, 0.18], edge: [0.08, -0.20, 0.98], pole: [-0.42, 1.10, 0.16], bow: [0.46, 1.10, 0.18],
        R: [-0.162, 0.590, -4, 0.004, -8], L: [0.224, -0.210, 30, 0, 32], tail: [17, -2], front: [0.02, -0.04], back: [0, -0.10] },
      // 4. Arms, wrists and hands reach right out, then carry it down.
      { t: 1.12, hips: [0.000, 0.790, 0.180], turn: [18, 16, -2], chest: [15, 25, -3], head: [3, 8, 0], neck: [0, 0, 0], shrug: 0.014, open: 42, aim: [0.00, -0.02, 1], use: 0.997, axisw: [0.00, 0.30, 0.95], edge: [0.06, -0.95, 0.30], pole: [-0.42, 1.04, 0.14], bow: [0.44, 1.04, 0.14],
        R: [-0.160, 0.600, -4, 0, 0], L: [0.222, -0.204, 28, 0, 40], tail: [16, -5], front: [0.02, -0.03], back: [0, -0.10] },
      { t: 1.21, hips: [0.000, 0.768, 0.190], turn: [26, 18, -3], chest: [27, 31, -4], head: [4, 8, 0], neck: [0, 0, 0], shrug: 0.006, open: 40, aim: [0.07, -0.50, 0.86], use: 0.995, axisw: [0.12, -0.34, 0.93], edge: [0.10, -0.93, -0.35], pole: [-0.42, 1.00, 0.14], bow: [0.44, 1.00, 0.12],
        R: [-0.160, 0.600, -4, 0, 0], L: [0.220, -0.200, 26, 0, 46], tail: [10, -6], front: [0.02, 0], back: [0.01, -0.05] },
      { t: 1.32, hips: [0.000, 0.758, 0.190], turn: [30, 18, -3], chest: [42, 32, -5], head: [4, 7, 0], neck: [0, 0, 0], shrug: 0, open: 36, aim: [0.13, -0.76, 0.64], use: 0.985, axisw: [0.20, -0.58, 0.79], edge: [0.14, -0.79, -0.60], pole: [-0.42, 0.98, 0.12], bow: [0.44, 0.98, 0.10],
        R: [-0.160, 0.600, -4, 0, 0], L: [0.220, -0.200, 26, 0, 47], tail: [4, -4], front: [0.01, 0.01], back: [0.01, -0.01] },
      { t: 1.62, hips: [0.000, 0.765, 0.182], turn: [29, 17, -3], chest: [40, 30, -5], head: [4, 7, 0], neck: [0, 0, 0], shrug: 0, open: 36, aim: [0.13, -0.77, 0.63], use: 0.975, axisw: [0.20, -0.58, 0.79], edge: [0.14, -0.79, -0.60], pole: [-0.42, 0.98, 0.12], bow: [0.44, 0.98, 0.10],
        R: [-0.160, 0.600, -4, 0, 0], L: [0.220, -0.200, 26, 0, 45], tail: [3, 2], front: [0, 0], back: [0, 0] },
      { t: 1.96, hips: [0.012, 0.850, 0.015], turn: [8, 10, 0], chest: [16, 14, -1], head: [20, 5, -2], neck: [5, -3, -5], shrug: 0, at: [0.060, 1.030, 0.310], axis: [0.52, 0.42, 0.70], pole: [-0.50, 0.90, 0.06], bow: [0.56, 0.92, 0.00],
        R: [-0.230, 0.325, -5, 0.035, 8], L: [0.238, -0.213, 31, 0, 12], tail: [-3, 3], front: [0, 0.02], back: [0, 0.01] },
      { t: 2.32 }, { t: 2.80 },
    ],
  };
  /**
   * Spells, thrown by the open hand; written for her left and mirrored when it is her right. `palm`, `dir` (fingers),
   * `back` (of the hand) and `bow` (elbow) are on a chest at rest. `magic` is where the light is and how big,
   * and whether it has left her hand: [across, up, ahead, size, loose]. `aim` is the moment she can stop at, magic
   * in hand, for as long as the player takes to choose a target.
   */
  const BOLT = {
    seconds: 2.10, hit: 0.72, aim: 0.50, stances: ['cast', 'staff', 'bless'],
    keys: [
      { t: 0 },
      // Drawn in beside her cheek.
      { t: 0.24, hips: [0.006, 0.850, -0.115], turn: [8, 6, 2], chest: [16, 9, 2], head: [10, 5, -1], neck: [2, -2, -2], palm: [0.345, 1.250, 0.270], dir: [0.12, 0.96, 0.20], back: [0.95, -0.05, -0.10], bow: [0.48, 1.00, 0.00], magic: [0, 0, 0, 1.15, 0],
        R: [-0.270, 0.200, -7, 0, 0], L: [0.240, -0.213, 31, 0, 0], tail: [3, -4], front: [0, 0.01], back_: [0, 0] },
      { t: 0.52, hips: [0.004, 0.836, -0.130], turn: [12, 7, 2], chest: [24, 10, 2], head: [6, 5, -1], neck: [0, 0, 0], palm: [0.350, 1.255, 0.245], dir: [0.12, 0.96, 0.16], back: [0.92, -0.05, -0.30], bow: [0.48, 1.00, -0.05], magic: [0, 0, 0, 1.45, 0],
        R: [-0.265, 0.200, -7, 0, 0], L: [0.240, -0.213, 31, 0, 0], tail: [2, -4], front: [0, 0.01], back_: [0, 0] },
      { t: 0.62, hips: [0.002, 0.846, 0.000], turn: [-8, 8, 0], chest: [-8, 11, 0], head: [3, 6, 0], neck: [0, 0, 0], palm: [0.235, 1.380, 0.330], dir: [0.05, 0.99, 0.10], back: [0.45, 0, -0.85], bow: [0.44, 1.14, 0.12], magic: [0, 0, 0, 1.55, 0],
        R: [-0.245, 0.315, -5, 0.030, 0], L: [0.240, -0.213, 31, 0, 10], tail: [8, 0], front: [0, -0.02], back_: [0, -0.04] },
      { t: 0.72, hips: [0.000, 0.852, 0.060], turn: [-22, 10, -1], chest: [-40, 12, -2], head: [2, 6, 0], neck: [0, 0, 0], palm: [0.165, 1.350, 0.440], dir: [0.02, 0.97, 0.22], back: [0.05, 0.20, -0.97], bow: [0.42, 1.15, 0.20], magic: [0.02, 1.33, 0.75, 1.6, 0],
        R: [-0.230, 0.385, -5, 0, 0], L: [0.238, -0.210, 30, 0, 22], tail: [12, 5], front: [0, -0.03], back_: [0, -0.07] },
      // Away it goes.
      { t: 0.78, magic: [0.02, 1.33, 0.90, 1.7, 1], hold: 0.72 }, { t: 1.00, magic: [0.00, 1.28, 2.30, 1.2, 1], hold: 0.72 }, { t: 1.08, magic: [0.00, 1.26, 2.70, 0, 1], hold: 0.72 },
      { t: 1.20, hips: [0.000, 0.850, 0.062], turn: [-23, 10, -1], chest: [-42, 12, -2], head: [2, 6, 0], neck: [0, 0, 0], palm: [0.165, 1.345, 0.440], dir: [0.02, 0.97, 0.20], back: [0.05, 0.20, -0.97], bow: [0.42, 1.15, 0.20], magic: [0, 0, 0, 0, 0],
        R: [-0.230, 0.385, -5, 0, 0], L: [0.238, -0.210, 30, 0, 22], tail: [2, 2], front: [0, 0], back_: [0, 0] },
      { t: 1.45, hips: [0.010, 0.872, -0.020], turn: [-10, 8, 1], chest: [-18, 9, 0], head: [22, 4, -2], neck: [5, -3, -5], palm: [0.330, 1.210, 0.330], dir: [0.45, 0.55, 0.65], back: [0.40, -0.65, -0.50], bow: [0.46, 0.95, 0.00], magic: [0, 0, 0, 0, 0],
        R: [-0.262, 0.290, -6, 0.025, 6], L: [0.242, -0.213, 31, 0, 8], tail: [-2, -2], front: [0, 0.01], back_: [0, 0.01] },
      { t: 1.75 }, { t: 2.10 },
    ],
  };
  const CALL = {
    seconds: 2.80, hit: 1.42, aim: 0.98, stances: ['cast', 'staff', 'bless'],
    keys: [
      { t: 0 },
      // Down low, the hand gathering across her.
      { t: 0.30, hips: [0.010, 0.785, -0.050], turn: [-18, 16, 1], chest: [-34, 26, 1], head: [6, 16, -1], neck: [0, 0, 0], palm: [0.085, 1.030, 0.310], dir: [-0.75, 0.10, 0.62], back: [0.05, -1, 0.15], bow: [0.46, 0.98, 0.05], magic: [0, 0, 0, 0.85, 0],
        R: [-0.270, 0.215, -7, 0, 0], L: [0.240, -0.213, 31, 0, 14], tail: [-3, 3], front: [0, 0.02], back_: [0, 0.02] },
      { t: 0.46, hips: [0.010, 0.775, -0.050], turn: [-20, 17, 1], chest: [-37, 28, 1], head: [6, 14, -1], neck: [0, 0, 0], palm: [0.080, 1.025, 0.305], dir: [-0.75, 0.10, 0.62], back: [0.05, -1, 0.15], bow: [0.46, 0.98, 0.04], magic: [0, 0, 0, 1.10, 0],
        R: [-0.270, 0.215, -7, 0, 0], L: [0.240, -0.213, 31, 0, 14], tail: [2, 3], front: [0, 0.01], back_: [0, 0] },
      { t: 0.60, hips: [0.010, 0.850, -0.060], turn: [-2, 6, 0], chest: [-4, 6, -2], head: [6, 0, 0], neck: [0, 0, 0], palm: [0.350, 1.370, 0.300], dir: [0.20, 0.55, 0.60], back: [0.20, -0.80, 0.30], bow: [0.52, 1.10, 0.00], magic: [0, 0, 0, 1.30, 0],
        R: [-0.270, 0.215, -7, 0, 0], L: [0.240, -0.213, 31, 0, 4], tail: [9, 0], front: [0, 0], back_: [0, -0.02] },
      // Up, and held there while it comes.
      { t: 0.76, hips: [0.012, 0.892, -0.060], turn: [6, -1, -1], chest: [12, -7, -5], head: [8, -14, -2], neck: [0, 0, 0], palm: [0.255, 1.735, 0.080], dir: [0.12, 0.72, -0.35], back: [0.05, -0.65, -0.75], bow: [0.48, 1.50, -0.04], magic: [0, 0, 0, 1.50, 0],
        R: [-0.270, 0.215, -7, 0, 0], L: [0.240, -0.213, 31, 0, 0], tail: [6, -3], front: [0, 0.01], back_: [0, 0] },
      { t: 1.00, hips: [0.012, 0.889, -0.064], turn: [7, -2, -1], chest: [13, -8, -5], head: [8, -15, -2], neck: [0, 0, 0], palm: [0.255, 1.735, 0.066], dir: [0.12, 0.72, -0.35], back: [0.05, -0.65, -0.75], bow: [0.48, 1.50, -0.05], magic: [0.25, 1.98, 0.10, 1.75, 0],
        R: [-0.270, 0.215, -7, 0, 0], L: [0.240, -0.213, 31, 0, 0], tail: [2, -3], front: [0, 0.01], back_: [0, 0] },
      { t: 1.18, hips: [0.012, 0.888, -0.066], turn: [7, -2, -1], chest: [14, -9, -5], head: [8, -16, -2], neck: [0, 0, 0], palm: [0.255, 1.735, 0.060], dir: [0.12, 0.72, -0.35], back: [0.05, -0.65, -0.75], bow: [0.48, 1.50, -0.06], magic: [0.20, 2.22, 0.30, 2.10, 1],
        R: [-0.270, 0.215, -7, 0, 0], L: [0.240, -0.213, 31, 0, 0], tail: [2, -3], front: [0, 0.01], back_: [0, 0] },
      { t: 1.32, hips: [0.006, 0.862, -0.010], turn: [-6, 8, 0], chest: [-10, 12, 0], head: [4, 2, 0], neck: [0, 0, 0], palm: [0.265, 1.520, 0.350], dir: [0.05, 0.85, 0.50], back: [0.02, 0.35, -0.90], bow: [0.46, 1.25, 0.10], magic: [0.05, 1.70, 0.95, 1.90, 1],
        R: [-0.258, 0.290, -6, 0.020, 0], L: [0.240, -0.213, 31, 0, 10], tail: [8, 0], front: [0, -0.02], back_: [0, -0.04] },
      { t: 1.42, hips: [0.000, 0.805, 0.040], turn: [-18, 15, 0], chest: [-30, 24, 0], head: [3, 8, 0], neck: [0, 0, 0], palm: [0.230, 1.130, 0.400], dir: [0.05, 0.20, 0.97], back: [0.05, 0.95, -0.20], bow: [0.48, 1.05, 0.05], magic: [0.00, 0.22, 1.25, 1.90, 1],
        R: [-0.250, 0.335, -6, 0, 0], L: [0.238, -0.210, 30, 0, 26], tail: [14, 5], front: [0, -0.02], back_: [0, -0.06] },
      { t: 1.52, magic: [0.00, 0.20, 1.25, 3.60, 1], hold: 1.42 }, { t: 1.70, magic: [0.00, 0.20, 1.25, 0, 1], hold: 1.42 },
      { t: 1.82, hips: [0.000, 0.808, 0.038], turn: [-18, 15, 0], chest: [-29, 23, 0], head: [3, 8, 0], neck: [0, 0, 0], palm: [0.230, 1.125, 0.398], dir: [0.05, 0.20, 0.97], back: [0.05, 0.95, -0.20], bow: [0.48, 1.05, 0.05], magic: [0, 0, 0, 0, 0],
        R: [-0.250, 0.335, -6, 0, 0], L: [0.238, -0.210, 30, 0, 24], tail: [2, 2], front: [0, 0], back_: [0, 0] },
      { t: 2.10, hips: [0.010, 0.868, -0.025], turn: [-10, 9, 1], chest: [-18, 11, 0], head: [22, 4, -2], neck: [5, -3, -5], palm: [0.350, 1.120, 0.330], dir: [0.45, 0.25, 0.80], back: [0.90, -0.10, -0.30], bow: [0.48, 0.90, 0.00], magic: [0, 0, 0, 0, 0],
        R: [-0.270, 0.265, -6, 0.022, 6], L: [0.242, -0.213, 31, 0, 8], tail: [-2, -2], front: [0, 0.01], back_: [0, 0.01] },
      { t: 2.42 }, { t: 2.80 },
    ],
  };
  /** Off her feet. What her arms do depends on what they hold: `arms` adds to each key by grip, and everything is on her chest. */
  const DOWN = {
    hips: [0, 0.165, -0.100], turn: [0, -90, 0], chest: [4, -88, 0], head: [16, -72, 0], neck: [0, 0, 0], shrug: 0, floor: 1, magic: [0, 0, 0, 0, 0],
    R: [-0.215, 0.800, -16, 0.028, -74], L: [0.200, 0.780, 22, 0.028, -70], tail: [10, 46], front: [0, 0], back: [0, 0],
    arms: {
      sword: { at: [-0.470, 1.080, -0.040], axis: [-0.72, 0.66, 0.05], pole: [-0.47, 1.26, -0.05] }, heft: { at: [-0.118, 1.105, 0.235], axis: [-0.34, 0.93, -0.12], pole: [-0.42, 1.06, -0.02], bow: [0.42, 1.02, 0.04] },
      staff: { at: [-0.360, 1.000, 0.170], axis: [-0.80, 0.60, -0.10], pole: [-0.46, 1.12, 0.00] }, shield: { shield: [0.350, 1.060, 0.150], face: [0.30, 0.05, 0.95] }, free: { palm: [0.470, 1.030, -0.030], dir: [0.55, -0.83, 0.05], back_h: [0, 0, -1], bow: [0.47, 1.24, -0.05] },
    },
  };
  const FALL = {
    seconds: 1.60, once: true, chestly: true, stances: ['lunge', 'cast', 'heft', 'staff', 'bless', 'dual', 'reverse', ...Object.keys(SHOTS.MOVES).length ? ['bow', 'crossbow'] : []],
    keys: [
      { t: 0 },
      // Struck: chest and head snap back, and she is lifted off her feet.
      { t: 0.10, hips: [0.010, 0.880, -0.130], turn: [-6, -12, 2], chest: [-4, -20, 2], head: [6, 6, -2], neck: [0, 0, 0], shrug: 0.02, floor: 0.1, magic: [0, 0, 0, 0.6, 0], R: [-0.250, 0.260, -8, 0.020, -14], L: [0.230, -0.120, 28, 0.010, 14], tail: [-14, 2], front: [0, 0.10], back: [0, 0.06],
        arms: { sword: { at: [-0.560, 1.300, 0.060], axis: [-0.30, 0.85, 0.42], pole: [-0.44, 1.20, -0.10] }, heft: { at: [-0.040, 1.210, 0.330], axis: [-0.25, 0.95, 0.10], pole: [-0.46, 1.02, 0.08], bow: [0.44, 1.00, 0.12] }, staff: { at: [-0.450, 1.200, 0.180], axis: [-0.25, 0.95, 0.15], pole: [-0.48, 1.05, -0.05] }, shield: { shield: [0.470, 1.120, 0.160], face: [0.80, 0.20, 0.55] }, free: { palm: [0.560, 1.330, 0.080], dir: [0.80, 0.55, 0.20], back_h: [0.10, -0.40, -0.90], bow: [0.44, 1.16, -0.08] } } },
      { t: 0.28, hips: [0.004, 0.560, -0.150], turn: [-2, -46, 0], chest: [0, -52, 0], head: [6, -14, 0], neck: [0, 0, 0], shrug: 0.02, floor: 0.7, magic: [0, 0, 0, 0, 0], R: [-0.220, 0.700, -10, 0.300, -52], L: [0.210, 0.560, 18, 0.200, -30], tail: [-22, 6], front: [0, 0], back: [0, 0],
        arms: { sword: { at: [-0.570, 1.380, 0.040], axis: [-0.25, 0.90, 0.35], pole: [-0.45, 1.18, -0.12] }, heft: { at: [-0.040, 1.180, 0.350], axis: [-0.35, 0.92, 0.10], pole: [-0.46, 1.02, 0.08], bow: [0.44, 1.00, 0.12] }, staff: { at: [-0.450, 1.160, 0.200], axis: [-0.50, 0.85, 0.10], pole: [-0.48, 1.05, -0.02] }, shield: { shield: [0.470, 1.160, 0.180], face: [0.70, 0.20, 0.68] }, free: { palm: [0.570, 1.360, 0.060], dir: [0.85, 0.45, 0.20], back_h: [0.05, -0.30, -0.95], bow: [0.44, 1.18, -0.08] } } },
      // Down on her seat, then her back; her legs carry on up.
      { t: 0.44, hips: [0.002, 0.215, -0.130], turn: [0, -72, 0], chest: [2, -66, 0], head: [8, -30, 0], neck: [0, 0, 0], shrug: 0.01, floor: 1, magic: [0, 0, 0, 0, 0], R: [-0.200, 0.650, -10, 0.420, -78], L: [0.200, 0.560, 18, 0.340, -60], tail: [6, 20], front: [0, 0], back: [0, 0],
        arms: { sword: { at: [-0.540, 1.200, 0.020], axis: [-0.55, 0.80, 0.20], pole: [-0.47, 1.26, -0.07] }, heft: { at: [-0.045, 1.090, 0.310], axis: [-0.42, 0.90, 0.08], pole: [-0.45, 1.03, 0.05], bow: [0.43, 1.01, 0.08] }, staff: { at: [-0.400, 1.060, 0.190], axis: [-0.70, 0.71, 0.00], pole: [-0.47, 1.08, 0.00] }, shield: { shield: [0.440, 1.090, 0.170], face: [0.50, 0.12, 0.85] }, free: { palm: [0.540, 1.200, 0.010], dir: [0.75, -0.30, 0.10], back_h: [0, -0.10, -1], bow: [0.43, 1.18, -0.07] } } },
      { t: 0.60, ...DOWN, hips: [0, 0.190, -0.110], turn: [0, -98, 0], chest: [4, -88, 0], head: [12, -62, 0], R: [-0.190, 0.540, -10, 0.560, -100], L: [0.190, 0.500, 18, 0.480, -90], tail: [10, 40] },
      { t: 0.76, ...DOWN, hips: [0, 0.182, -0.105], turn: [0, -96, 0], head: [14, -70, 0], R: [-0.195, 0.620, -12, 0.440, -92], L: [0.195, 0.600, 20, 0.330, -84] },
      { t: 1.02, ...DOWN }, { t: 1.10, ...DOWN, head: [17, -70, 0], R: [-0.215, 0.795, -16, 0.046, -72] }, { t: 1.22, ...DOWN }, { t: 1.60, ...DOWN },
    ],
  };
  /** Up again: she sits, tucks her left leg under her, kneels, and stands into her stance. */
  const RISE = {
    seconds: 2.60, once: true, chestly: true, stances: FALL.stances,
    keys: [
      { t: 0, ...DOWN },
      { t: 0.22, ...DOWN, chest: [4, -80, 0], head: [12, -52, 0], R: [-0.215, 0.660, -14, 0.024, -45], tail: [8, 40] },
      { t: 0.62, hips: [0.000, 0.190, -0.110], turn: [-4, -48, 0], chest: [-8, -16, 0], head: [4, 6, 0], neck: [0, 0, 0], shrug: 0, floor: 1, magic: [0, 0, 0, 0, 0], R: [-0.230, 0.420, -12, 0, 0], L: [0.260, 0.520, 40, 0.022, -40], tail: [2, 8], front: [0, 0], back: [0, 0],
        arms: { sword: { at: [-0.480, 1.030, 0.120], axis: [-0.55, 0.40, 0.72], pole: [-0.42, 1.10, -0.12] }, heft: { at: [-0.040, 1.060, 0.330], axis: [-0.35, 0.90, 0.25], pole: [-0.46, 0.98, 0.06], bow: [0.46, 0.96, 0.08] }, staff: { world: [-0.400, 0.680, 0.020, -0.10, 0.60, -0.79], pole: [-0.48, 1.02, -0.05] }, shield: { shield: [0.400, 1.000, 0.200], face: [0.70, 0.10, 0.70] }, free: { palm: [0.420, 1.000, 0.180], dir: [0.45, -0.60, 0.65], back_h: [0.80, 0.30, -0.30], bow: [0.42, 1.08, -0.12] } } },
      { t: 0.98, hips: [0.010, 0.370, 0.000], turn: [-14, 14, 4], chest: [-10, 34, 2], head: [4, 8, 0], neck: [0, 0, 0], shrug: 0, floor: 0.6, magic: [0, 0, 0, 0, 0], R: [-0.250, 0.300, -9, 0, 0], L: [0.225, -0.130, 34, 0.040, 60], tail: [8, 4], front: [0, 0], back: [0, 0],
        arms: { sword: { at: [-0.440, 1.040, 0.160], axis: [-0.55, 0.35, 0.75], pole: [-0.42, 1.08, -0.12] }, heft: { at: [0.000, 1.050, 0.320], axis: [0.05, 0.85, 0.50], pole: [-0.50, 0.95, 0.05], bow: [0.50, 0.94, 0.06] }, staff: { world: 1, pole: [-0.50, 1.00, -0.05] }, shield: { shield: [0.390, 0.980, 0.170], face: [0.82, 0.15, 0.52] }, free: { palm: [0.360, 0.990, 0.260], dir: [0.10, -0.35, 0.92], back_h: [0.75, 0.60, 0.10], bow: [0.44, 1.02, -0.12] } } },
      { t: 1.24, hips: [0.012, 0.425, 0.075], turn: [-14, 12, 4], chest: [-14, 24, 2], head: [8, 6, 0], neck: [1, -1, -1], shrug: 0, floor: 0.35, magic: [0, 0, 0, 0, 0], R: [-0.265, 0.240, -8, 0, 0], L: [0.235, -0.385, 32, 0.022, 68], tail: [3, 3], front: [0, 0], back: [0, 0],
        arms: { sword: { at: [-0.420, 1.020, 0.160], axis: [-0.58, 0.05, 0.80], pole: [-0.42, 1.08, -0.12] }, heft: { at: [0.010, 1.045, 0.310], axis: [0.20, 0.82, 0.50], pole: [-0.52, 0.94, 0.04], bow: [0.52, 0.92, 0.05] }, staff: { world: 1, pole: [-0.50, 1.00, -0.05] }, shield: { shield: [0.390, 0.965, 0.150], face: [0.88, 0.18, 0.42] }, free: { palm: [0.370, 1.040, 0.270], dir: [0.30, -0.10, 0.90], back_h: [0.80, -0.30, 0.10], bow: [0.45, 0.95, -0.12] } } },
      { t: 1.66, hips: [0.016, 0.700, 0.030], turn: [-12, 16, 3], chest: [-18, 26, 2], head: [16, 6, -1], neck: [3, -2, -3], shrug: 0, floor: 0, magic: [0, 0, 0, 0.3, 0], R: [-0.285, 0.215, -7, 0, 0], L: [0.246, -0.270, 31, 0, 44], tail: [-3, 2], front: [0, 0], back: [0, 0],
        arms: { heft: { at: [0.030, 1.040, 0.295], axis: [0.42, 0.80, 0.42], pole: [-0.56, 0.93, 0.04], bow: [0.56, 0.92, 0.05] }, sword: {}, staff: { world: 1 }, shield: {}, free: {} } },
      { t: 2.16 }, { t: 2.60 },
    ],
  };
  /** The stance itself in a key's terms. */
  function still(stance) {
    const p = STANCES[stance], un = chestOf(p).chest.invert(), at = q => q.clone().applyMatrix4(un).toArray(), way = q => q.clone().normalize().transformDirection(un).toArray(), foot = l => [l.ankle.x, l.ankle.z, Math.atan2(l.toe.x, l.toe.z) / DEG, 0, 0], open = p.R.free ? p.R : p.L.free && p.L;
    return {
      hips: p.hips[0].toArray(), turn: p.hips[1], chest: p.chest, head: p.head, neck: p.collar[1], shrug: p.shrug.R, floor: 0, open: SLANT, magic: [0, 0, 0, 1, 0], R: foot(p.R), L: foot(p.L), tail: [0, 0], front: [0, 0], back: [0, 0],
      on: p.on || 0, pull: p.pull || 0, way: p.way || [0, 0, 1], shot: p.shot || [0, 0], slide: p.L.along || 0,
      ...(p.R.hold && { at: at(p.R.hold.at), pole: at(p.R.pole), axis: null }), ...(p.shield && { shield: at(p.shield[0]), face: way(p.shield[1]) }),
      ...(p.L.hold && { atL: at(p.L.hold.at), axisL: null, shrugL: p.shrug.L, openL: SLANT }), ...(open ? { palm: at(open.free.at), dir: way(open.free.dir), back_h: way(open.free.back), bow: at(open.pole) } : { bow: at(p.L.pole) }),
    };
  }
  /** How far a wrist may tip what it holds, in degrees from square across the forearm: past 24 the wrist itself bends. */
  const COCK = [-14, 36], SLANT = 38, WRIST = 24;
  /** The place both arms can just get to when they reach `aim`-ward from the shoulders, using that much of their length. */
  function farthest(k, chest, hold, along, left = false) {
    if (left) { // one arm, the other one
      const S = flipX(REST.S).add(V(0.010, k.shrugL, 0)).applyMatrix4(chest), a = REST.S.distanceTo(REST.E), b = REST.E.distanceTo(REST.W), way = vec(k.aimL).normalize(); let near = 0.15, far = 0.75;
      for (let i = 0; i < 24; i++) { const d = (near + far) / 2, r = NS.hand.solve(S, a, b, vec(k.bow).applyMatrix4(chest), { most: k.openL, ...hold, at: S.clone().addScaledVector(way, d) }, true); if (r.short < 1e-4 && r.W.distanceTo(S) <= (a + b) * k.useL) near = d; else far = d; }
      return S.addScaledVector(way, near);
    }
    const long = (REST.S.distanceTo(REST.E) + REST.E.distanceTo(REST.W)) * k.use, S = [REST.S.clone().add(V(0, k.shrug, 0)), flipX(REST.S).add(V(0.010, 0, 0))].map(q => q.applyMatrix4(chest)), from = along ? S[0].clone().add(S[1]).multiplyScalar(0.5) : S[0], way = vec(k.aim).normalize(), a = REST.S.distanceTo(REST.E), b = REST.E.distanceTo(REST.W);
    const fits = d => { const at = from.clone().addScaledVector(way, d), arm = (i, pole, h) => { const r = NS.hand.solve(S[i], a, b, vec(pole).applyMatrix4(chest), { most: k.open, ...h }, i === 1); return r.short < 1e-4 && r.W.distanceTo(S[i]) <= long ? r : null; }, right = arm(0, k.pole, { ...hold, at });
      if (!right || !along) return Boolean(right); const haft = NS.hand.socket(right.hand, right.lean, false); return Boolean(arm(1, k.bow, { at: V(0, along, 0).applyMatrix4(haft), axis: V(0, 1, 0).transformDirection(haft) })); };
    let near = 0.15, far = 0.75; for (let i = 0; i < 24; i++) { const d = (near + far) / 2; if (fits(d)) near = d; else far = d; }
    return from.addScaledVector(way, near);
  }
  const READY = {};
  /**
   * A move's keys for one stance, filled in. Each says where the weapon should point; that is turned here into how the
   * wrist is held (`wrist`: roll, cock, and the weapon's twist in the fist), which is what plays between keys. So her
   * hand stays with her forearm the whole way, and the elbow and shoulder do the turning.
   */
  function ready(name, stance) {
    const move = MOVES[name], base = STANCES[stance], own = still(stance), mirror = base.R.free, first = base.L.along ? 'heft' : stance === 'staff' ? 'staff' : 'sword';
    const keys = []; let whole = own;
    for (const raw of move.keys) {
      let k = { ...raw };
      // Struck with a bow or a crossbow in both hands, she keeps hold of it as it was for a moment, so neither arm whips round.
      if (move === FALL && (stance === 'bow' || stance === 'crossbow')) { if (raw.t < (stance === 'bow' ? 0.4 : 0.2)) delete k.arms; if (raw.t > 0.1 && stance === 'bow') Object.assign(k, { shot: [0, 0], on: 0 }); }
      if (move === BOLT || move === CALL) { if (k.back) k.back_h = k.back; if (k.back_) k.back = k.back_; else delete k.back; }
      if (base.L.hold) { // a second weapon
        if ((move === SLASH || move.covers) && k.at) { const i = Math.max(1, COVER.findIndex(c => c[0] >= k.t)), a = COVER[i - 1], b = COVER[i], u = clamp((k.t - a[0]) / (b[0] - a[0]), 0, 1); [k.atL, k.axisLc, k.bow] = [1, 2, 3].map(n => a[n].map((v, j) => lerp(v, b[n][j], u))); if (base.L.hold.back) k.axisLc = [-0.55, 0.75, 0.38]; }
        if ((move === SLASH || move.covers) && k.aim) { const i = Math.max(1, COVER.findIndex(c => c[0] >= k.t)), a = COVER[i - 1], b = COVER[i], u = clamp((k.t - a[0]) / (b[0] - a[0]), 0, 1); [k.atL, k.axisLc, k.bow] = [1, 2, 3].map(n => a[n].map((v, j) => lerp(v, b[n][j], u))); if (base.L.hold.back) k.axisLc = [-0.55, 0.75, 0.38]; }
        if (base.L.hold.back && k.fang) Object.assign(k, k.fang);
        if (k.arms && k.arms.sword && k.arms.sword.at) { const f = v => [-v[0], v[1], v[2]], a = k.arms.sword; Object.assign(k, { atL: f(a.at), axisLc: f(a.axis), bow: f(a.pole) }); }
      }
      if (k.arms) k = { ...k, ...(base.R.hold && k.arms[first]), ...(base.shield && k.arms.shield), ...(own.palm && k.arms.free) };
      if (mirror) {
        for (const n of ['palm', 'dir', 'back_h', 'bow']) if (k[n]) k[n] = [-k[n][0], k[n][1], k[n][2]];
        if (move === BOLT || move === CALL) { for (const n of ['turn', 'chest']) if (k[n]) k[n] = [-k[n][0], k[n][1], -k[n][2]]; if (k.hips) k.hips = [k.hips[0] * 0.5, k.hips[1], k.hips[2]]; if (k.magic) k.magic = [-k.magic[0], ...k.magic.slice(1)]; }
      }
      // `hold` keeps everything it does not name as it was in the key before.
      whole = raw.hold != null ? { ...whole, ...k } : { ...own, ...k }; keys.push(whole);
    }
    // Hands and elbows given in the world, and a string hand wherever the bow puts it.
    for (const [i, k] of keys.entries()) {
      const { chest } = chestOf({ hips: [vec(k.hips), k.turn], chest: k.chest }), un = chest.clone().invert(), on = q => (q.isVector3 ? q.clone() : vec(q)).applyMatrix4(un).toArray();
      if (k.stays) k.at = keys[i - 1].at; // just where it was
      if (k.atw) k.at = on(k.atw); if (k.polew) k.pole = on(k.polew);
      if (move.strings && k.on > 0.5 && k.axisL) k.at = on(SHOTS.strung(k.aimL ? farthest(k, chest, { axis: vec(k.axisL).normalize() }, 0, true) : vec(k.atL).applyMatrix4(chest), vec(k.axisL), vec(k.way), k.pull));
    }
    if (base.R.hold) {
      const a = REST.S.distanceTo(REST.E), b = REST.E.distanceTo(REST.W); let was = null;
      for (const k of keys) {
        const ends = !k.axis && !k.axisw && !k.axisc, { chest } = chestOf({ hips: [vec(k.hips), k.turn], chest: k.chest }), S = REST.S.clone().add(V(0, k.shrug, 0)).applyMatrix4(chest), pole = vec(k.pole).applyMatrix4(chest);
        const axis = ends ? base.R.hold.axis.clone().normalize() : k.axisw ? vec(k.axisw).normalize() : k.axisc ? vec(k.axisc).normalize().transformDirection(chest) : move.chestly ? vec(k.axis).normalize().transformDirection(chest) : vec(k.axis).normalize();
        const wrist = at => { const r = NS.hand.solve(S, a, b, pole, { at, axis, most: k.open, loose: ends && base.R.hold.loose }), w = NS.hand.wristOf(S, r, pole, r.G); if (!ends) w.cock = clamp(w.cock, COCK[0], COCK[1] + 1.6 * (k.open - WRIST)); return { r, w }; };
        let at = k.aim ? farthest(k, chest, { axis }, base.L.along) : vec(k.at).applyMatrix4(chest), { r, w } = wrist(at);
        // How far she can reach depends on how the wrist is held, and that on where the hand is.
        if (k.aim) { for (let n = 0; n < 4; n++) { at = farthest(k, chest, w, base.L.along); ({ r, w } = wrist(at)); } k.at = at.applyMatrix4(chest.clone().invert()).toArray(); }
        let twist = 0;
        const laid = ends ? base.R.hold.flat : k.edge && vec(k.edge).cross(axis);
        if (laid) { const G = r.G, back = V(0, 0, 1).transformDirection(r.hand), flat = laid.clone(); flat.addScaledVector(G, -flat.dot(G)).normalize(); twist = Math.atan2(new THREE.Vector3().crossVectors(back, flat).dot(G), back.dot(flat)) / DEG; }
        if (was != null) w.roll += 360 * Math.round((was - w.roll) / 360); was = w.roll;
        if (first === 'staff' && move.chestly) { const h = base.R.hold, G = h.axis.clone().normalize(); k.stave = Array.isArray(k.world) ? k.world : ends || k.world ? [...h.at.toArray(), ...G.toArray()] : [...vec(k.at).applyMatrix4(chest).toArray(), ...axis.toArray()]; }
        k.wrist = [w.roll, w.cock, twist]; k.out = vec(k.at).distanceTo(REST.S.clone().add(V(0, k.shrug, 0)));
      }
    }
    // An open palm is turned as a whole from key to key, so it never whips round.
    if (keys[0].palm) { let was = null; for (const k of keys) { const q = spin(NS.hand.free(V(0, 0, 0), vec(k.dir).normalize(), vec(k.back_h).normalize())); if (was && was.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); was = q; k.lay = q.toArray(); } }
    // Her left hand the same way, worked out as a right one in a mirror.
    if (base.L.hold) {
      const a = REST.S.distanceTo(REST.E), b = REST.E.distanceTo(REST.W); let was = null;
      for (const k of keys) {
        const ends = !k.axisL && !k.axisLc, { chest } = chestOf({ hips: [vec(k.hips), k.turn], chest: k.chest }), rest = flipX(REST.S).add(V(0.010, k.shrugL, 0)), S = flipX(rest.clone().applyMatrix4(chest)), pole = flipX(vec(k.bow).applyMatrix4(chest));
        const real = ends ? base.L.hold.axis.clone().normalize() : k.axisLc ? vec(k.axisLc).normalize().transformDirection(chest) : vec(k.axisL).normalize(), axis = flipX(real);
        const wrist = at => { const r = NS.hand.solve(S, a, b, pole, { at: flipX(at), axis, most: k.openL, loose: ends && base.L.hold.loose }), w = NS.hand.wristOf(S, r, pole, r.G); if (!ends) w.cock = clamp(w.cock, COCK[0], COCK[1] + 1.6 * (k.openL - WRIST)); return { r, w }; };
        let at = k.aimL ? farthest(k, chest, { axis: real }, 0, true) : vec(k.atL).applyMatrix4(chest), { r, w } = wrist(at);
        if (k.aimL) { for (let n = 0; n < 4; n++) { at = farthest(k, chest, w, 0, true); ({ r, w } = wrist(at)); } k.atL = at.applyMatrix4(chest.clone().invert()).toArray(); }
        let twist = 0;
        if (ends && base.L.hold.flat) { const back = V(0, 0, 1).transformDirection(r.hand), G = r.G, flat = flipX(base.L.hold.flat).negate(); flat.addScaledVector(G, -flat.dot(G)).normalize(); twist = Math.atan2(new THREE.Vector3().crossVectors(back, flat).dot(G), back.dot(flat)) / DEG; }
        if (was != null) w.roll += 360 * Math.round((was - w.roll) / 360); was = w.roll;
        k.wristL = [w.roll, w.cock, twist]; k.outL = vec(k.atL).distanceTo(rest);
      }
    }
    return keys;
  }
  /** One of MOVES at a moment, `t` from 0 to 1 over the whole of it and the breath after. `life` is how she keeps moving while she holds a spell: { clock in seconds, by how much }. */
  function act(name, stance, t, life) {
    const move = MOVES[name], base = STANCES[stance], id = `${name}/${stance}`, keys = READY[id] || (READY[id] = ready(name, stance));
    t = (move.once ? clamp(t, 0, 1) : ((t % 1) + 1) % 1) * move.seconds;
    const of = (name, when = t) => { const v = keys[0][name]; return Array.isArray(v) ? v.map((_, i) => glide(keys.map(k => [k.t, k[name][i]]), when)) : glide(keys.map(k => [k.t, k[name]]), when); }, dir = name => vec(of(name)).normalize();
    const shrug = of('shrug'), away = clamp((base.head[0] - of('head')[0]) / base.head[0], 0, 1), floor = of('floor');
    const pose = { hips: [vec(of('hips')), of('turn')], chest: of('chest'), head: of('head'), collar: [base.collar[0].clone().multiplyScalar(1 - away), of('neck')], shrug: { R: shrug, L: base.L.hold ? of('shrugL') : base.shrug.L * (1 - away) }, drift: base.drift.map(d => d * (1 - away)), sway: { front: of('front', t - 0.05), back: of('back', t - 0.05) }, tail: i => of('tail', Math.max(0, t - 0.03 - 0.035 * i)), magic: of('magic'), floor, shot: of('shot'), empty: Boolean(t < (move.takes || 0) || (move.leaves && t > move.leaves)) };
    const live = life && life.much ? (every, late = 0) => life.much * Math.sin(TAU * (life.clock / every - late)) : null;
    if (live) { // breathing, her weight shifting a little, cloth and hair stirring, the light swelling
      pose.hips[0].add(V(0.006 * live(4.8), 0.007 * live(2.4), 0)); pose.chest = [pose.chest[0] + 1.6 * live(4.8, 0.1), pose.chest[1] + 1.5 * live(2.4, 0.12), pose.chest[2]]; pose.head = [pose.head[0], pose.head[1] - 0.8 * live(2.4, 0.2), pose.head[2]];
      pose.magic[3] *= 1 + 0.13 * live(1.2); pose.sway = { front: [0.010 * live(2.4, 0.2), 0.008 * live(2.4)], back: [0.014 * live(2.4, 0.3), -0.012 * life.much + 0.010 * live(1.9)] };
      const tail = pose.tail; pose.tail = i => { const [lift, roll] = tail(i); return [lift + 3 * life.much + 2.5 * live(1.9, 0.08 * i), roll + 3 * live(2.4, 0.3 + 0.08 * i)]; };
    }
    const { hips, chest: on } = chestOf(pose);
    for (const s of SIDES) {
      const [x, z, out, lift, heel] = of(s), toe = V(Math.sin(out * DEG), 0, Math.cos(out * DEG)), was = base[s], c = Math.cos(heel * DEG), n = Math.sin(heel * DEG), f = heel > 0 ? BALL : HEEL, ankle = V(x, SOLE * c + f * n + lift, z);
      ankle.addScaledVector(toe, f - (f * c - SOLE * n));
      // The stance's own knee at the ends; over the toes while she moves.
      const knee = was.knee.clone().lerp(V(x, 0.50, z).addScaledVector(toe, 0.9), away), front = was.front.clone().normalize().lerp(toe, away);
      if (floor) { // the leg may lie any way round, so its front turns with it
        const H = (s === 'L' ? flipX(REST.H) : REST.H.clone()).applyMatrix4(hips), face = toe.clone().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, H.clone().sub(ankle).normalize())), k = Math.min(1, floor * 3);
        front.lerp(face, k).normalize(); knee.lerp(H.add(ankle).multiplyScalar(0.5).add(face), k);
      }
      pose[s] = { ankle, toe, knee, front, pitch: heel, bend: Math.max(0, Math.min(heel, 60)) };
    }
    const at = q => vec(q).applyMatrix4(on), kept = on.clone().multiply(chestOf(base).chest.invert()), carry = q => q.clone().applyMatrix4(kept);
    if (base.R.hold) { const [roll, cock, twist] = of('wrist'), S = REST.S.clone().add(V(0, shrug, 0)), hand = S.clone().add(vec(of('at')).sub(S).setLength(of('out'))); // round the shoulder, not cutting the corner
      Object.assign(pose.R, { pole: at(of('pole')), hold: { at: hand.applyMatrix4(on), roll, cock, twist: twist || 1e-6, most: of('open') } }); }
    // Off her feet a staff goes its own way, and its foot is planted before she climbs up it; it stays planted while she casts.
    if (keys[0].stave) { const w = of('stave'); pose.R.hold = { at: vec(w), axis: vec(w.slice(3)).normalize() }; }
    if (stance === 'staff' && !move.chestly) Object.assign(pose.R, { pole: base.R.pole, hold: base.R.hold });
    if (keys[0].palm) { const s = base.R.free ? 'R' : 'L', lay = new THREE.Quaternion().fromArray(of('lay')).normalize().multiply(spin(NS.hand.free(V(0, 0, 0), UP, V(0, 0, 1))).invert()); const stir = live ? V(0.010 * live(2.4, 0.25), 0.012 * live(2.4), 0) : V(0, 0, 0); Object.assign(pose[s], { pole: at(of('bow')), free: { at: at(of('palm')).add(stir), dir: UP.clone().applyQuaternion(lay).transformDirection(on), back: V(0, 0, 1).applyQuaternion(lay).transformDirection(on), shape: 'cast' } }); }
    else pose.L.pole = base.L.along ? at(of('bow')) : carry(base.L.pole);
    if (base.L.hold) { const [roll, cock, twist] = of('wristL'), S = flipX(REST.S).add(V(0.010, pose.shrug.L, 0)); Object.assign(pose.L, { pole: at(of('bow')), hold: { at: S.clone().add(vec(of('atL')).sub(S).setLength(of('outL'))).applyMatrix4(on), roll, cock, twist: twist || 1e-6, most: of('openL'), back: base.L.hold.back } }); }
    if (move.strings) { // the bow shoots `way`, whatever her forearm does, and her right hand goes with the string
      const S = flipX(REST.S).add(V(0.010, pose.shrug.L, 0)).applyMatrix4(on), h = NS.hand.solve(S, REST.S.distanceTo(REST.E), REST.E.distanceTo(REST.W), pose.L.pole, pose.L.hold, true), bow = NS.hand.socket(h.hand, h.lean, true), up = V(0, 1, 0).transformDirection(bow), way = dir('way');
      way.addScaledVector(up, -way.dot(up)).normalize(); Object.assign(pose.L.hold, { twist: 0, flat: way.clone().cross(up) });
      pose.R.hold.at.lerp(SHOTS.strung(V(0, 0, 0).setFromMatrixPosition(bow), up, way, of('pull')), clamp(of('on'), 0, 1));
    }
    if (base.L.along) Object.assign(pose.L, { along: move === SHOTS.MOVES.shoot ? of('slide') : base.L.along, most: of('open') });
    if (base.shield) { pose.L.pole = carry(base.L.pole).lerp(at([0.50, 1.18, 0.08]), floor); pose.shield = [at(of('shield')), dir('face').transformDirection(on)]; if (move.chestly) pose.shieldUp = V(0.07, -1, 0).normalize().transformDirection(on); }
    return pose;
  }
  const MOVES = { slash: SLASH, offhand: OFFHAND, cleave: CLEAVE, bolt: BOLT, call: CALL, fall: FALL, rise: RISE, ...SHOTS.MOVES };

  /** A gait: how far one turn of it carries her, in how long, and her pose at a moment. One of MOVES goes nowhere: `stances` can do it, it lands `hit` seconds in, `aim` is where a spell can be held, and `once` means it stops at its end. */
  const GAITS = { walk: { stride: STRIDE, seconds: SECONDS, at: walk }, run: { stride: RUN.STRIDE, seconds: RUN.SECONDS, at: run }, ...Object.fromEntries(Object.entries(MOVES).map(([n, m]) => [n, { stride: 0, seconds: m.seconds, hit: m.hit, aim: m.aim, stances: m.stances, once: Boolean(m.once), at: (stance, t, life) => act(n, stance, t, life) }])) };

  // ------------------------------------------------------ sharing bones
  /** Which bones a point of a bending part follows, as { bone: share }, from its place on the resting model. */
  const SHARE = {
    cloth: name => q => {
      const rows = CLOTH[name]; let r = rows.findIndex(n => n[0] <= q.y); r = r < 0 ? rows.length - 1 : Math.max(1, r);
      const v = clamp((rows[r - 1][0] - q.y) / (rows[r - 1][0] - rows[r][0]), 0, 1), wide = lerp(rows[r - 1][1], rows[r][1], v), u = clamp(q.x / wide / 2 + 0.5, 0, 1);
      return { [`${name}${r - 1}0`]: (1 - v) * (1 - u), [`${name}${r - 1}1`]: (1 - v) * u, [`${name}${r}0`]: v * (1 - u), [`${name}${r}1`]: v * u };
    },
    neck: q => { const t = clamp(q.clone().sub(THROAT).dot(NOD.clone().sub(THROAT)) / NOD.distanceToSquared(THROAT), 0, 1); return { collar: 1 - t, head: t }; },
    /** `q` in the head's own space. */
    tail: q => { const x = clamp((TAIL[0].y - q.y) / (TAIL[0].y - TAIL[1].y) + 0.5, 0, TAIL.length), i = Math.min(TAIL.length - 1, Math.floor(x)), f = x - i; return { [i ? `tail${i - 1}` : 'head']: 1 - f, [`tail${i}`]: f }; },
    /** How far a point is towards the toe, along the boot. */
    boot: s => { const from = s === 'L' ? flipX(REST.A) : REST.A, way = s === 'L' ? flipX(REST.toe) : REST.toe; return q => { const f = ease((q.clone().sub(from).dot(way) - BALL + 0.022) / 0.044); return { [`foot${s}`]: 1 - f, [`toe${s}`]: f }; }; },
  };

  // --------------------------------------------------------- on the move
  const BIND = solve(STANCES.rest), INVERSE = BONES.map(b => BIND.bones[b].clone().invert());
  /** A matrix part of the way to another, turned rather than sheared. */
  const p0 = V(0, 0, 0), q0 = new THREE.Quaternion(), s0 = V(1, 1, 1), p1 = V(0, 0, 0), q1 = new THREE.Quaternion(), s1 = V(1, 1, 1);
  const between = (a, b, t) => { a.decompose(p0, q0, s0); b.decompose(p1, q1, s1); return new THREE.Matrix4().compose(p0.lerp(p1, t), q0.slerp(q1, t), s0.lerp(s1, t)); };

  // Changing from one pose to another. Parts moved on their own come apart, so it is the POSE that is mixed, and `solve` puts
  // her together from it: hips and feet move across, and each part of an arm turns from the part it hangs on.
  const nums = (a, b, t) => a.map((v, i) => lerp(v, b[i], t)), mixV = (a, b, t) => a.clone().lerp(b, t);
  /** How high an ankle is when the tipped boot just touches the ground. */
  const standing = pitch => SOLE * Math.cos(pitch * DEG) + (pitch > 0 ? BALL : HEEL) * Math.sin(pitch * DEG);
  /** A solved pose written out in full, every part given, nothing shared with the pose it came from. */
  function whole(pose, solved) {
    const o = { hips: [pose.hips[0].clone(), [...pose.hips[1]]], chest: [...pose.chest], head: [...pose.head], collar: pose.collar ? [pose.collar[0].clone(), [...pose.collar[1]]] : [V(0, 0, 0), [0, 0, 0]], shrug: { R: 0, L: 0, ...pose.shrug }, broad: pose.broad != null ? pose.broad : pose.shrug ? 0.010 : 0,
      drift: [...(pose.drift || [0, 0, 0])], sway: { front: [0, 0], back: [0, 0], ...pose.sway }, hair: TAIL.map((_, i) => (pose.tail ? [...pose.tail(i)] : [0, 0])), floor: pose.floor || 0, shot: [...(pose.shot || [0, 0])] };
    o.tail = i => o.hair[i];
    for (const s of SIDES) {
      const p = pose[s], B = solved.bones, q = ['chest', 'upper' + s, 'fore' + s, 'hand' + s].map(b => spin(B[b])), off = B['hand' + s].clone().invert(), { H, A } = solved.joints[s], pitch = p.pitch || 0;
      o[s] = { ankle: p.ankle.clone(), toe: p.toe.clone().normalize(), front: p.front.clone().normalize(), bow: p.knee.clone().sub(H.clone().add(A).multiplyScalar(0.5)).normalize(), pitch, bend: p.bend || 0, clear: p.ankle.y - standing(pitch), along: p.along, pole: p.pole && p.pole.clone(), most: p.most || SLANT,
        arm: { turns: [0, 1, 2].map(i => q[i].clone().invert().multiply(q[i + 1])), fingers: FINGERS.map(n => off.clone().multiply(B[n + s])), hung: Object.fromEntries(solved.hung[s].map(n => [n, off.clone().multiply(solved.sockets[n])])) } };
    }
    return o;
  }
  /** A pose part of the way from one `whole` one to another. */
  function mix(a, b, t) {
    const o = { hips: [mixV(a.hips[0], b.hips[0], t), nums(a.hips[1], b.hips[1], t)], chest: nums(a.chest, b.chest, t), head: nums(a.head, b.head, t), collar: [mixV(a.collar[0], b.collar[0], t), nums(a.collar[1], b.collar[1], t)], shrug: { R: lerp(a.shrug.R, b.shrug.R, t), L: lerp(a.shrug.L, b.shrug.L, t) }, broad: lerp(a.broad, b.broad, t),
      drift: nums(a.drift, b.drift, t), sway: { front: nums(a.sway.front, b.sway.front, t), back: nums(a.sway.back, b.sway.back, t) }, tail: i => nums(a.hair[i], b.hair[i], t), floor: lerp(a.floor, b.floor, t), shot: nums(a.shot, b.shot, t) }, { hips } = chestOf(o);
    for (const s of SIDES) {
      const p = a[s], q = b[s], pitch = lerp(p.pitch, q.pitch, t), ankle = mixV(p.ankle, q.ankle, t), H = (s === 'L' ? flipX(REST.H) : REST.H.clone()).applyMatrix4(hips); ankle.y = standing(pitch) + lerp(p.clear, q.clear, t);
      o[s] = { ankle, toe: mixV(p.toe, q.toe, t).normalize(), front: mixV(p.front, q.front, t).normalize(), knee: H.add(ankle).multiplyScalar(0.5).add(mixV(p.bow, q.bow, t).normalize()), pitch, bend: lerp(p.bend, q.bend, t) };
      if (p.along && q.along) Object.assign(o[s], { along: lerp(p.along, q.along, t), pole: mixV(p.pole, q.pole, t), most: lerp(p.most, q.most, t) }); // never lets go of the haft
      else {
        const fingers = p.arm.fingers.map((f, i) => between(f, q.arm.fingers[i], t));
        // A finger's next segment starts where the last one ends.
        fingers.forEach((f, i) => { if (!(i % 3)) return; const gap = g => V(0, 0, 0).setFromMatrixPosition(g[i]).sub(V(0, 1, 0).applyMatrix4(g[i - 1])); f.setPosition(V(0, 1, 0).applyMatrix4(fingers[i - 1]).add(gap(p.arm.fingers).lerp(gap(q.arm.fingers), t))); });
        o[s].arm = { turns: p.arm.turns.map((r, i) => r.clone().slerp(q.arm.turns[i], t)), fingers, hung: Object.fromEntries(Object.entries(q.arm.hung).map(([n, m]) => [n, p.arm.hung[n] ? between(p.arm.hung[n], m, t) : m])) };
      }
    }
    if (o.R.arm && o.L.along) within(o);
    return o;
  }
  /** Brings a two-hander in until her left hand can reach its place on the haft too. */
  function within(o) {
    const { chest } = chestOf(o), T = o.R.arm.turns, a = REST.S.distanceTo(REST.E), b = REST.E.distanceTo(REST.W), SR = REST.S.clone().add(V(0, o.shrug.R, 0)).applyMatrix4(chest), SL = flipX(REST.S).add(V(o.broad, o.shrug.L, 0)).applyMatrix4(chest);
    let U = spin(chest).multiply(T[0]), F = U.clone().multiply(T[1]); const M = F.clone().multiply(T[2]), up = REST.E.clone().sub(REST.S), low = REST.W.clone().sub(REST.E);
    let E = SR.clone().add(up.clone().applyQuaternion(U)), W = E.clone().add(low.clone().applyQuaternion(F)), moved = false;
    const hand = new THREE.Matrix4().makeRotationFromQuaternion(M);
    for (let i = 0; i < 12; i++) {
      const haft = hand.setPosition(W).clone().multiply(o.R.arm.hung.right), at = V(0, o.L.along, 0).applyMatrix4(haft), h = NS.hand.solve(SL, a, b, o.L.pole, { at, axis: V(0, 1, 0).transformDirection(haft), most: o.L.most }, true);
      const gap = V(0, 0.070, -0.031).applyMatrix4(h.hand).sub(at), off = gap.length(); if (off < 1e-3) break;
      const n = NS.hand.bend(SR, W.clone().add(gap.setLength(off * 1.15 + 0.001)), a, b, E), swing = (from, to) => new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
      U.premultiply(swing(E.clone().sub(SR), n.E.clone().sub(SR))); F.premultiply(swing(W.clone().sub(E), n.W.clone().sub(n.E))); E = n.E; W = n.W; moved = true;
    }
    if (moved) o.R.arm.turns = [spin(chest).invert().multiply(U), U.clone().invert().multiply(F), F.clone().invert().multiply(M)];
  }

  // --------------------------------------------------------------- idle
  /**
   * Small things she does while she waits, laid over a breath that never stops. All are added to the stance, so each works in
   * any that has the parts: hips [m], turn, chest and head [yaw, lean, tilt], shrug (both shoulders, m), an arm R or L as [across,
   * forward, out, elbow, forearm roll, wrist] in degrees, a boot as [heel up], magic [size, up m], staff [m, then leaning, degrees].
   */
  const LITTLE = {
    /** Looks about: off to her left, then past the other way. */
    glance: { seconds: 4.4, keys: [{ t: 0 }, { t: 0.55, head: [24, -1, 1], chest: [5, 0, 0], tail: [0, 5] }, { t: 1.55, head: [27, 0, 1], chest: [6, 0, 0] }, { t: 2.35, head: [-30, 1, -2], chest: [-6, 0, 0], turn: [-2, 0, 0], tail: [0, -6] }, { t: 3.25, head: [-32, 0, -2], chest: [-6, 0, 0], turn: [-2, 0, 0] }, { t: 4.4 }] },
    /** Puts her weight on the back leg and eases the front one. */
    settle: { seconds: 5.2, keys: [{ t: 0 }, { t: 0.85, hips: [0.058, -0.014, -0.034], turn: [5, 0, -6], chest: [4, -2, 5], head: [-8, 1, -4], footR: 24, L: [0, 0, 2, 0, 0, 0], front: [0.02, 0] }, { t: 2.9, hips: [0.061, -0.016, -0.036], turn: [5, 0, -6.4], chest: [4, -1, 5.4], head: [-10, 1, -4], footR: 21 }, { t: 3.7, hips: [-0.012, 0.004, 0.012], turn: [-1, 0, 1.2], chest: [-1, 1, -1], head: [2, 0, 0], footR: 0, front: [-0.02, 0.01] }, { t: 5.2 }] },
    /** One deep breath, shoulders up, back and down. */
    sigh: { seconds: 4.0, keys: [{ t: 0 }, { t: 1.15, hips: [0, 0.007, 0], chest: [0, -5, 0], head: [0, -5, 0], shrug: 0.022, R: [0, 0, 5, 3, 0, 0], L: [0, 0, 4, 3, 0, 0] }, { t: 1.6, hips: [0, 0.006, 0], chest: [0, -6, 0], head: [0, -3, 2], shrug: 0.020, R: [0, -5, 6, 2, 0, 0], L: [0, -4, 5, 2, 0, 0] }, { t: 2.55, hips: [0, -0.012, 0], chest: [0, 4, 0], head: [0, 5, 0], shrug: -0.008, tail: [4, 0] }, { t: 4.0 }] },
    /** Lifts her weapon across her and looks along it, first one side, then the other. */
    inspect: { seconds: 5.6, keys: [{ t: 0 }, { t: 0.9, chest: [10, 0, 0], head: [-34, 10, 4], R: [22, 26, 6, 42, 0, 0] }, { t: 1.9, chest: [12, 0, 0], head: [-38, 12, 5], R: [24, 30, 6, 48, -12, 0] }, { t: 2.6, chest: [12, 0, 0], head: [-37, 10, 3], R: [24, 31, 6, 49, 32, 0] }, { t: 3.7, chest: [11, 0, 0], head: [-38, 9, 3], R: [24, 30, 6, 48, 34, 0] }, { t: 4.6, chest: [2, 0, 0], head: [-8, 2, 0], R: [2, 5, 5, 6, 0, 0], tail: [0, 3] }, { t: 5.6 }] },
    /** Loosens her wrist: the point goes round in a small circle. */
    loosen: { seconds: 3.0, keys: [{ t: 0 }, { t: 0.45, R: [0, 12, 8, 14, 0, 0], chest: [-3, 0, 0], head: [-10, 3, 0] }, { t: 0.85, R: [0, 15, 10, 18, 24, 9], chest: [-4, 0, 0], head: [-13, 4, 0] }, { t: 1.2, R: [0, 16, 13, 16, 0, 15], chest: [-4, 0, 0], head: [-13, 4, 0] }, { t: 1.55, R: [0, 14, 10, 17, -24, 7], chest: [-3, 0, 0], head: [-12, 4, 0] }, { t: 1.95, R: [0, 12, 7, 12, 0, -5], head: [-8, 2, 0] }, { t: 3.0 }] },
    /** Rolls both wrists in turn, one weapon and then the other. */
    cross: { seconds: 4.0, keys: [{ t: 0 }, { t: 0.5, R: [4, 8, 4, 10, -14, 6], chest: [-3, 0, 0], head: [-10, 4, 0] }, { t: 1.0, R: [6, 12, 4, 14, 22, -6], chest: [-3, 1, 0], head: [-14, 5, 1] }, { t: 1.6, L: [2, 6, 4, 8, -12, 6], chest: [3, 0, 0], head: [12, 4, 0] }, { t: 2.2, L: [5, 12, 4, 14, 20, -6], chest: [4, 1, 0], head: [16, 6, -1] }, { t: 2.8, L: [2, 5, 2, 6, 0, 0], chest: [1, 0, 0], head: [4, 1, 0] }, { t: 4.0 }] },
    /** Hitches the shield higher on her arm and squares up behind it. */
    hitch: { seconds: 3.4, keys: [{ t: 0 }, { t: 0.4, L: [0, -5, 2, 0, 0, 0], shrug: -0.006, hips: [0, -0.010, 0] }, { t: 0.75, L: [0, 15, 5, 20, 0, 0], shrug: 0.014, hips: [0, 0.006, 0], chest: [-3, -2, 0], head: [6, 4, 0], front: [0, 0.02] }, { t: 1.05, L: [0, 11, 4, 14, 0, 0], shrug: 0, hips: [0, -0.006, 0], chest: [-3, 1, 0], head: [6, 3, 0] }, { t: 2.0, L: [0, 11, 4, 15, 0, 0], chest: [-4, 1, 0], head: [2, 0, 0] }, { t: 3.4 }] },
    /** Dips and bounces a two-hander in her hands to feel its weight, then takes a fresh hold. */
    heave: { seconds: 4.2, keys: [{ t: 0 }, { t: 0.55, hips: [0, -0.024, -0.006], chest: [2, 4, 0], head: [-6, 6, 0], R: [0, -7, 0, -7, 0, 0], shrug: -0.008 }, { t: 0.95, hips: [0, 0.008, 0], chest: [-2, -4, 0], head: [-6, 3, 0], R: [0, 13, 2, 12, 0, 0], shrug: 0.016, front: [0, 0.02], back: [0, -0.02], tail: [5, 0] }, { t: 1.3, hips: [0, -0.016, 0], chest: [-1, 2, 0], head: [-5, 4, 0], R: [0, 3, 1, 1, 0, 0], shrug: -0.004, tail: [-4, 0] }, { t: 1.7, hips: [0, 0.002, 0], chest: [-2, -1, 0], R: [0, 7, 1, 6, 0, 0], head: [-3, 1, 0] }, { t: 2.7, chest: [-5, 0, 0], R: [-3, 6, 2, 5, 0, 0], head: [5, 0, 0] }, { t: 4.2 }] },
    /** Looks down at the magic and lifts it; it swells and sinks again. */
    kindle: { seconds: 5.4, cast: true, keys: [{ t: 0, magic: [1, 0] }, { t: 1.0, head: [34, 10, -4], chest: [3, 0, 0], palm: [-3, 8, 2, 12, 0, 0], magic: [0.75, -0.012] }, { t: 2.0, head: [35, 5, -4], chest: [4, -2, 0], palm: [-4, 13, 3, 17, 8, 0], magic: [1.55, 0.070] }, { t: 2.9, head: [35, 6, -5], chest: [4, -1, 0], palm: [-4, 12, 3, 16, -8, 0], magic: [1.40, 0.050] }, { t: 4.0, head: [16, 3, -1], chest: [1, 0, 0], palm: [0, 3, 1, 4, 0, 0], magic: [0.95, 0] }, { t: 5.4, magic: [1, 0] }] },
    /** Bows her head over the light. */
    pray: { seconds: 6.0, cast: true, keys: [{ t: 0, magic: [1, 0] }, { t: 1.2, head: [-60, 17, 4], chest: [-6, 5, 0], tail: [0, -6], hips: [0, -0.008, 0], palm: [-16, 6, 0, 16, 0, 0], magic: [1.1, 0.01] }, { t: 2.5, head: [-64, 21, 5], chest: [-8, 6, 0], hips: [0, -0.010, 0], palm: [-18, 9, 0, 20, 0, 0], magic: [1.5, 0.03] }, { t: 3.7, head: [-64, 19, 5], chest: [-8, 5, 0], hips: [0, -0.009, 0], palm: [-18, 8, 0, 19, 0, 0], magic: [1.6, 0.04] }, { t: 4.7, head: [-40, -5, 1], chest: [-4, -3, 0], palm: [-4, 6, 1, 7, 0, 0], magic: [1.2, 0.02], shrug: 0.006 }, { t: 6.0, magic: [1, 0] }] },
    /** Lifts the staff a hand's breadth and sets it down. */
    tap: { seconds: 2.8, keys: [{ t: 0 }, { t: 0.55, staff: [0.004, 0.050, 0.012, 3, 0], head: [-7, 2, 0], chest: [-3, -1, 0] }, { t: 0.75, staff: [0.004, 0.052, 0.012, 3, 0], head: [-8, 2, 0], chest: [-3, -1, 0] }, { t: 0.92, staff: [0, 0, 0, 0, 0], head: [-6, 4, 0], chest: [-2, 1.5, 0], hips: [0, -0.005, 0] }, { t: 1.4, head: [4, -1, 0] }, { t: 2.8 }] },
  };
  const FIDGETS = { rest: ['glance', 'settle', 'sigh'], stand: ['glance', 'sigh', 'loosen', 'inspect', 'hitch'], lunge: ['glance', 'settle', 'inspect', 'sigh', 'hitch', 'loosen'], heft: ['heave', 'glance', 'settle', 'sigh'], cast: ['kindle', 'glance', 'loosen', 'settle', 'sigh'], staff: ['kindle', 'tap', 'glance', 'settle', 'sigh'], bless: ['pray', 'glance', 'hitch', 'settle', 'sigh'], dual: ['glance', 'cross', 'settle', 'loosen', 'sigh'], reverse: ['glance', 'cross', 'settle', 'loosen', 'sigh'], bow: ['glance', 'settle', 'sigh'], crossbow: ['glance', 'settle', 'sigh'] };
  const WAITS = {}, NONE = { hips: [0, 0, 0], turn: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0], shrug: 0, R: [0, 0, 0, 0, 0, 0], L: [0, 0, 0, 0, 0, 0], palm: [0, 0, 0, 0, 0, 0], magic: [1, 0], staff: [0, 0, 0, 0, 0], footR: 0, tail: [0, 0], front: [0, 0], back: [0, 0] };
  /** An arm turned a little at the shoulder, elbow, forearm and wrist, from how it is. */
  function eased(arm, [across, ahead, out, elbow, roll, wrist], left) {
    const s = left ? 1 : -1, fit = q => (left ? flipX(q) : q.clone()), up = fit(REST.E).sub(fit(REST.S)).normalize(), low = fit(REST.W).sub(fit(REST.E)).normalize(), by = (axis, deg) => new THREE.Quaternion().setFromAxisAngle(axis, deg * DEG);
    const hinge = up.cross(low.clone().applyQuaternion(arm.turns[1])).normalize(), own = hinge.clone().applyQuaternion(arm.turns[1].clone().invert());
    return { ...arm, turns: [spin(turn([-s * across, -ahead, s * out])).multiply(arm.turns[0]), by(hinge, elbow).multiply(arm.turns[1]), by(low, s * roll).multiply(by(own, wrist)).multiply(arm.turns[2])] };
  }
  /**
   * Taking cover (D115), laid over whatever stance she is in, so she keeps hold of what she holds. `low`: down on one knee
   * behind something waist-high. `high`: her back to something taller than she is, looking along it. The second of each pair is
   * the moment she looks over the top, or leans out round the corner; there `x` and every turn and tilt go to her left, or are
   * turned about for her right. Feet as in MOVES: [x, z, turned out, lift, heel up].
   */
  const COVERED = {
    low: [{ hips: [0.012, 0.425, 0.050], turn: [-12, 12, 3], chest: [-12, 20, 2], head: [6, 4, 0] }, { hips: [0.012, 0.585, 0.085], turn: [-10, 6, 2], chest: [-12, 9, 2], head: [10, -5, 0] }],
    high: [{ hips: [0, -0.035, -0.030], turn: [0, -5, 0], chest: [5, -4, 0], head: [34, 4, 0] }, { hips: [0.105, -0.060, -0.010], turn: [26, 0, 0], chest: [58, 5, 7], head: [96, 0, 5] }],
    feet: { low: { R: [-0.190, 0.245, -8, 0, 0], L: [0.150, -0.300, 16, 0.022, 68] }, high: { R: [-0.125, 0.120, -12, 0, 0], L: [0.125, 0.150, 14, 0, 0] } },
  };
  /** Moves the pose `o` (one of `whole`'s) `much` of the way into cover, `peek` of the way to looking out of it. */
  function tuck(o, { low, side = 1, much, peek = 0 }) {
    const [a, b] = COVERED[low ? 'low' : 'high'], s = low ? 1 : side, of = n => a[n].map((v, i) => lerp(v, b[n][i], peek)), about = v => [v[0] * s, v[1], v[2] * s];
    const hips = of('hips'); if (!low) { hips[0] *= s; hips[1] += o.hips[0].y; }
    o.hips = [o.hips[0].clone().lerp(vec(hips), much), nums(o.hips[1], about(of('turn')), much)]; o.chest = nums(o.chest, about(of('chest')), much); o.head = nums(o.head, about(of('head')), much);
    const at = chestOf(o).hips;
    for (const l of SIDES) {
      const [x, z, out, lift, heel] = COVERED.feet[low ? 'low' : 'high'][l], toe = V(Math.sin(out * DEG), 0, Math.cos(out * DEG)), c = Math.cos(heel * DEG), n = Math.sin(heel * DEG), f = heel > 0 ? BALL : HEEL, ankle = V(x, SOLE * c + f * n + lift, z).addScaledVector(toe, f - (f * c - SOLE * n));
      // Folded that far the shin may lie any way round, so its front goes with it.
      const H = (l === 'L' ? flipX(REST.H) : REST.H.clone()).applyMatrix4(at), front = low ? toe.clone().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, H.sub(ankle).normalize())) : toe, p = o[l], turned = (u, v) => u.clone().lerp(v, much).normalize();
      o[l] = { ...p, ankle: p.ankle.clone().lerp(ankle, much), toe: turned(p.toe, toe), front: turned(p.front, front), bow: turned(p.bow, front), pitch: lerp(p.pitch, heel, much), bend: lerp(p.bend, Math.min(heel, 60), much), clear: lerp(p.clear, lift, much) };
    }
  }
  /** Her stance, alive: `breath` counts breaths, `clock` seconds, `little` is one of LITTLE, `since` seconds into it, and `cover` is what `tuck` takes. */
  function idle(stance, { breath = 0, clock = 0, little = null, since = 0, cover = null } = {}) {
    const base = STANCES[stance], w = WAITS[stance] || (WAITS[stance] = whole(base, solve(base))), l = little && LITTLE[little];
    const of = (n, late = 0) => { const v = NONE[n]; if (!l || !l.keys.some(k => k[n] != null)) return v; const got = k => (k[n] == null ? v : k[n]), at = Math.max(0, since - late); return Array.isArray(v) ? v.map((_, i) => glide(l.keys.map(k => [k.t, got(k)[i]]), at)) : glide(l.keys.map(k => [k.t, got(k)]), at); };
    // In quicker than out, with a rest at the bottom.
    const air = late => { const u = (((breath - late) % 1) + 1) % 1; return u < 0.40 ? ease(u / 0.40) : u < 0.88 ? 1 - ease((u - 0.40) / 0.48) : 0; }, drift = (every, late = 0) => Math.sin(TAU * (clock / every - late)), add = (...a) => a[0].map((_, i) => a.reduce((n, v) => n + v[i], 0));
    const full = air(0), after = air(0.07), slow = drift(9.1), slower = drift(13.7, 0.3), quiet = base === STANCES.stand ? 0.6 : 1, o = { ...w };
    o.hips = [w.hips[0].clone().add(vec(of('hips'))).add(V(0.007 * slow * quiet, -0.005 + 0.005 * full, 0.003 * slower)), add(w.hips[1], of('turn'), [0.6 * slower, 0, -0.7 * slow * quiet])];
    o.chest = add(w.chest, of('chest'), [0.9 * slower, 1.0 - 2.0 * full, 0.6 * slow * quiet]); o.head = add(w.head, of('head'), [1.8 * drift(11.3, 0.1), 0.5 - 1.2 * after, 0.7 * slower]);
    const shrug = of('shrug') + 0.006 * full; o.shrug = { R: w.shrug.R + shrug, L: w.shrug.L + shrug };
    o.sway = { front: add(w.sway.front, of('front', 0.12), [0.007 * drift(4.3), 0.005 * drift(3.1, 0.2)]), back: add(w.sway.back, of('back', 0.12), [0.009 * drift(4.9, 0.4), -0.006 + 0.007 * drift(3.7)]) };
    o.hair = w.hair.map((h, i) => add(h, of('tail', 0.08 + 0.05 * i), [1.4 * drift(3.9, 0.07 * i) + 0.6 * after, 2.0 * drift(5.3, 0.08 * i)])); o.tail = i => o.hair[i];
    if (cover && cover.much > 0) tuck(o, { ...cover, much: ease(cover.much), peek: ease(cover.peek) });
    // A blade held point down would be in the ground when she kneels: she lifts it.
    const { chest } = chestOf(o), on = chest.clone().multiply(chestOf(base).chest.invert()), heel = of('footR'), low = cover && cover.low ? ease(cover.much) : 0;
    if (heel) o.R = { ...w.R, pitch: w.R.pitch + heel, bend: w.R.bend + heel };
    for (const s of SIDES) {
      const p = o[s]; o[s] = { ...p, pole: p.pole && p.pole.clone().applyMatrix4(on) };
      const free = base[s].free && base[s].free.shape === 'cast', arm = eased(p.arm, add(of(s), free ? of('palm') : NONE.palm, [0, 0.8 * after, 0.9 * full, 1.2 * after, 0, 0], low && base[s].hold && base[s].hold.axis.y < -0.2 ? [4 * low, 16 * low, 4 * low, 62 * low, 0, 0] : NONE.R), s === 'L');
      if (arm.hung.palm) { const [size, up] = of('magic'), hand = spin(chest).multiply(arm.turns[0]).multiply(arm.turns[1]).multiply(arm.turns[2]).invert(), m = arm.hung.palm; arm.hung = { palm: new THREE.Matrix4().makeTranslation(...V(0, up + 0.006 * drift(2.9), 0).applyQuaternion(hand).toArray()).multiply(m).scale(V(1, 1, 1).multiplyScalar(size * (1 + 0.06 * drift(2.3)))) }; }
      o[s].arm = arm;
    }
    const pose = mix(o, o, 0);
    if (stance === 'staff') { const [x, y, z, lean, tilt] = of('staff'); pose.R = { ...pose.R, arm: undefined, pole: base.R.pole.clone().applyMatrix4(on), hold: { ...base.R.hold, at: base.R.hold.at.clone().add(V(x, y, z)), axis: UP.clone().transformDirection(turn([0, lean, tilt])) } }; }
    return pose;
  }
  /** Seconds are one breath's. She picks her own moments for the rest: see `fidget` in `live`. */
  GAITS.idle = { stride: 0, seconds: 4, fidgets: FIDGETS, at: (stance, t, life) => idle(stance, life && life.idle ? life.idle : { breath: t, clock: t * 4 }) };

  /**
   * A skeleton for one figure. `play(stance, { gait, fade })` says what she should be doing, `tick(seconds)` moves
   * her on, `at(t)` shows one moment of a gait. With `aim: true` a spell stops part-way, `held`, and goes on being
   * held until `release()`: play it when the player picks the spell, release it when they have picked the target. The matrices in `sockets` are kept up to date in place,
   * so whatever hangs on them follows.
   */
  function live() {
    const bones = BONES.map(b => ({ matrixWorld: BIND.bones[b].clone() })), skeleton = new THREE.Skeleton(bones, INVERSE), sockets = {}, doing = { stance: 'rest', gait: null, aim: false }, life = { clock: 0, much: 0 }, some = (a, b) => lerp(a, b, Math.random());
    // Nobody breathes or fidgets in step with anybody else.
    const wait = { breath: Math.random(), clock: some(0, 60), long: some(3.5, 4.5), little: null, since: 0, next: some(1, 6), before: [], cover: null };
    let behind = null; // what she should be in cover behind, { low, side }; `wait.cover` is how far she has got
    const alike = (a, b) => a.low === b.low && (a.low || a.side === b.side);
    /** Gets down, or up, and now and then looks out for a moment. */
    function hide(seconds) {
      const c = wait.cover, stay = Boolean(c && behind && alike(c, behind));
      if (!c) { if (behind) wait.cover = { ...behind, much: 0, peek: 0, look: 0, next: some(2.5, 6) }; return; }
      if (doing.gait !== 'idle') { if (!stay) wait.cover = null; else { c.much = 1; c.look = 0; c.peek = 0; } return; }
      c.much = clamp(c.much + (stay ? seconds / 0.55 : -seconds / 0.35), 0, 1);
      if (!stay && !c.much) { wait.cover = null; return; }
      if (stay && c.much === 1 && !c.look && (c.next -= seconds) <= 0) c.look = some(1.3, 2.4);
      if (c.look && (c.look -= seconds) <= 0) { c.look = 0; c.next = some(3.5, 8); }
      c.peek = clamp(c.peek + (c.look && stay ? seconds / 0.42 : -seconds / 0.32), 0, 1);
    }
    const begin = name => { const all = FIDGETS[doing.stance], fresh = all.filter(n => !wait.before.includes(n)); wait.little = all.includes(name) ? name : fresh[Math.floor(Math.random() * fresh.length)]; wait.since = 0; wait.before = [wait.little, ...wait.before].slice(0, 2); };
    let t = 0, fade = null, held = false, gone = false, last = null, next = null;
    /** Puts her in a pose; part-way through a change she is still partly in the last one. */
    const pose = p => {
      let now = solve(p); if (fade) { p = mix(fade.from, whole(p, now), ease(fade.t / fade.long)); now = solve(p); }
      last = [p, now]; BONES.forEach((b, i) => bones[i].matrixWorld.copy(now.bones[b]));
      for (const n of Object.keys(sockets)) if (!now.sockets[n]) delete sockets[n];
      for (const [n, m] of Object.entries(now.sockets)) (sockets[n] || (sockets[n] = new THREE.Matrix4())).copy(m);
      return now;
    };
    const show = () => pose(doing.gait ? GAITS[doing.gait].at(doing.stance, t, life) : STANCES[doing.stance]);
    return {
      skeleton, sockets, pose, get moment() { return t; }, /** Whether there is an arrow, and how far the string is drawn or spanned: see shot-gear.js. */ get shot() { return (last && last[0].shot) || [0, 0]; }, get held() { return held; },
      /** Lets a held spell go. Said early, she casts without stopping. */
      release() { gone = true; held = false; },
      play(stance, o = {}) {
        if (!STANCES[stance]) throw new Error(`sera-rig: no stance "${stance}"`);
        next = null; if (o.fade && last && (last[0].floor || 0) > 0.3 && o.gait !== 'fall' && o.gait !== 'rise') { next = o; o = { gait: 'rise', fade: o.fade }; } // off the ground she gets up first
        const from = o.fade && last && whole(...last); fade = from ? { t: 0, long: o.fade * (1 + 2 * from.floor), from } : null; // longer when she has to get up off the ground
        if (o.gait && (!doing.gait || (o.gait !== doing.gait && !(GAITS[o.gait].stride && GAITS[doing.gait].stride)))) { t = 0; held = gone = false; life.much = 0; } // a move starts from its beginning
        if (o.gait !== 'idle' || doing.gait !== 'idle' || doing.stance !== stance) { wait.little = null; wait.next = some(2, 6); } life.idle = o.gait === 'idle' ? wait : null;
        Object.assign(doing, { stance, gait: o.gait || null, aim: Boolean(o.aim) }); show();
      },
      /** While idle, does one of her small things now, `name` or any. Left alone she does one every few seconds. Returns which. */
      fidget(name) { if (doing.gait !== 'idle') return null; if (last) fade = { t: 0, long: 0.3, from: whole(...last) }; begin(name); return wait.little; },
      get fidgeting() { return wait.little; },
      /** Takes cover while she waits, behind something `low` or with her back to it, looking round it to her left (`side` 1) or right (-1); null and she stands clear. */
      cover(o) { behind = o ? { low: Boolean(o.low), side: o.side < 0 ? -1 : 1 } : null; if (behind) wait.little = null; },
      /** How far she is into cover, and how far out of it she is looking just now, 0 to 1. */
      get hidden() { return wait.cover ? ease(wait.cover.much) : 0; }, get peeking() { return wait.cover ? ease(wait.cover.peek) : 0; },
      /** Looks out of cover now. */
      peek(seconds = 1.6) { if (wait.cover) wait.cover.look = seconds; },
      /** Returns whether anything moved. `metres`, for a walk or a run, moves her legs by ground covered instead of by the clock, so her feet do not slide. */
      tick(seconds, metres = null) { if (!doing.gait && !fade) return false; hide(seconds); if (doing.gait) { const g = GAITS[doing.gait], stop = g.aim / g.seconds, was = t;
        if (doing.gait === 'idle') { wait.breath += seconds / wait.long; wait.clock += seconds; if (wait.little) { wait.since += seconds; if (wait.since >= LITTLE[wait.little].seconds) { wait.little = null; wait.next = some(2.5, 6.5); } } else if (!wait.cover && (wait.next -= seconds) <= 0) begin(); }
        if (!held) t += metres != null && g.stride ? metres / g.stride : seconds / g.seconds;
        if (doing.aim && g.aim && !gone && !held && was <= stop && t >= stop) { held = true; life.clock = 0; }
        if (held) { t = stop; life.clock += seconds; }
        life.much = clamp(life.much + (held ? seconds / 0.5 : -seconds / 0.12), 0, 1);
        if (t >= 1) { t = g.once ? 1 : t % 1; gone = false; if (next) this.play(doing.stance, next); }
      } if (fade && (fade.t += seconds) >= fade.long) fade = null; show(); return true; },
      at(moment) { t = moment; fade = null; held = false; life.much = 0; return show(); },
    };
  }

  /** Bone numbers and shares for a point, four of each: `share` is a bone's name or what one of SHARE's functions gives. */
  const NUMBER = Object.fromEntries(BONES.map((b, i) => [b, i]));
  function weigh(share) {
    const list = typeof share === 'string' ? [[share, 1]] : Object.entries(share).filter(e => e[1] > 1e-4), all = list.reduce((s, e) => s + e[1], 0), at = [0, 0, 0, 0], by = [0, 0, 0, 0];
    list.forEach(([b, w], i) => { if (NUMBER[b] == null) throw new Error(`sera-rig: no bone "${b}"`); at[i] = NUMBER[b]; by[i] = w / all; });
    return [at, by];
  }

  return { REST, BONES, STANCES, BIND: BIND.bones, INVERSE, SHARE, FINGERS, THROAT, NOD, GAITS, solve, walk, run, act, idle, LITTLE, live, weigh };
  };
  NS.makeRig = makeRig; NS.rig = makeRig();
})();

;
// --- board3d/figures/hero-rigs.js
/** How long each hero's bones are, for the light figures (light.js). Written by output/figure-tools/rigs.cjs from the detailed ones: do not edit. { v } is a point. */
(() => {
  const NS = window.Board3D, ALL = {
    'nix-harrowgate': {"REST":{"S":{"v":[-0.17289,1.32192,-0.04131]},"E":{"v":[-0.21267,1.05876,-0.06579]},"W":{"v":[-0.27234,0.83232,-0.04131]},"H":{"v":[-0.10098,0.8568,0.0153]},"K":{"v":[-0.1224,0.4743,-0.0153]},"A":{"v":[-0.153,0.13464,-0.04284]},"toe":{"v":[-0.43837,0,0.89879]}},"NOD":{"v":[0,1.48314,0.02297]},"THROAT":{"v":[0,1.36782,0.0306]},"NAPE":{"v":[0,1.32957,0.0306]},"CLOTH":{"front":[[0.9333,0.0765,0.16677],[0.8262,0.0765,0.17136],[0.7191,0.0765,0.17289],[0.61965,0.07344,0.17289],[0.5202,0.07038,0.16983]],"back":[[0.9486,0.13005,-0.03825],[0.8568,0.16065,-0.06885],[0.77265,0.19125,-0.0918],[0.69615,0.2142,-0.11169],[0.612,0.2295,-0.12087]],"cape":[[1.3311,0.0918,-0.08415],[1.1781,0.11475,-0.13005],[1.0251,0.14535,-0.1836],[0.8721,0.17595,-0.2448],[0.7344,0.1836,-0.25245]]},"TAIL":[{"v":[0,0.04256,-0.12]},{"v":[0,-0.02041,-0.12]},{"v":[0,-0.0755,-0.12]},{"v":[0,-0.13059,-0.12]}]},
    'brother-oram': {"REST":{"S":{"v":[-0.2074,1.3736,-0.0374]},"E":{"v":[-0.3094,1.0761,-0.0714]},"W":{"v":[-0.3468,0.8262,-0.0306]},"H":{"v":[-0.1088,0.867,0.0255]},"K":{"v":[-0.1768,0.4556,0.017]},"A":{"v":[-0.187,0.136,-0.0374]},"toe":{"v":[-0.45399,0,0.89101]}},"NOD":{"v":[0,1.53667,0.04128]},"THROAT":{"v":[0,1.4076,0.034]},"NAPE":{"v":[0,1.3651,0.034]},"CLOTH":{"front":[[0.952,0.1258,0.2125],[0.8296,0.1258,0.2159],[0.7021,0.1258,0.221],[0.5746,0.102,0.2244],[0.4386,0.051,0.2295]],"back":[[0.952,0.1258,-0.1122],[0.8296,0.1258,-0.1292],[0.7021,0.1258,-0.1479],[0.5746,0.102,-0.1666],[0.4386,0.051,-0.1802]]},"TAIL":[{"v":[0,0.02,-0.1]},{"v":[0,-0.01,-0.1]},{"v":[0,-0.04,-0.1]},{"v":[0,-0.07,-0.1]}]},
    'ilvane-quist': {"REST":{"S":{"v":[-0.1716,1.287,-0.0561]},"E":{"v":[-0.231,1.0395,-0.0759]},"W":{"v":[-0.2739,0.8019,-0.0561]},"H":{"v":[-0.0957,0.85305,0.00495]},"K":{"v":[-0.099,0.4653,-0.0297]},"A":{"v":[-0.1023,0.11055,-0.03795]},"toe":{"v":[-0.30902,0,0.95106]}},"NOD":{"v":[0,1.46202,0.01395]},"THROAT":{"v":[0,1.353,0.0099]},"NAPE":{"v":[0,1.31175,0.0099]},"CLOTH":{"front":[[0.9438,0.0858,0.1749],[0.7953,0.0858,0.1815],[0.6468,0.0858,0.18645],[0.5148,0.0858,0.18975],[0.3828,0.0858,0.18975]],"back":[[0.9273,0.165,-0.04455],[0.7953,0.2145,-0.1023],[0.6633,0.25575,-0.1683],[0.5313,0.28875,-0.20955],[0.4158,0.297,-0.2343]],"cape":[[1.2078,0.1485,-0.14355],[1.0428,0.231,-0.19305],[0.8613,0.2475,-0.2508],[0.6798,0.2805,-0.3201],[0.5148,0.30525,-0.37455]]},"TAIL":[{"v":[0,0.02,-0.1]},{"v":[0,-0.01,-0.1]},{"v":[0,-0.04,-0.1]},{"v":[0,-0.07,-0.1]}]},
  };
  const open = x => (Array.isArray(x) ? x.map(open) : x && x.v ? new THREE.Vector3(...x.v) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, open(y)])) : x);
  NS.heroRigs = id => open(ALL[id]);
})();

;
// --- board3d/figures/light.js
/**
 * The light party, for phones and for the board: each detailed figure baked
 * down to a fraction of the triangles, one paint image and two draw calls (the figure
 * and its ink line), with two more for each thing in their hands, which all of them share. Baked by figure-bake.html -- change
 * the detailed figure and bake again rather than editing the files here.
 *
 * `figures['sera-valen-lite']({ pose, right, left })` returns its group at once and fills it
 * when the files arrive; `group.userData.ready` is a promise for that. She moves on the
 * detailed figure's own skeleton, sera-rig.js (the others' sizes are in hero-rigs.js): `userData.rig` plays a stance or the walk,
 * and once she is ready NS.gear.equip changes what she holds.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const HOME = 'board3d/figures/', files = id => (NS.liteSrc && NS.liteSrc[id]) || { mesh: `${HOME}${id}-lite.bin`, paint: `${HOME}${id}-lite.webp`, caps: `${HOME}${id}-lite-caps.png` };
  const TALL = { 'sera-valen': 1.75, 'nix-harrowgate': 1.74, 'brother-oram': 1.82, 'ilvane-quist': 1.79 }, rigs = {};
  /** The bones of one of them: Sera's own, or hers with other lengths. */
  const bones = id => rigs[id] || (rigs[id] = id === 'sera-valen' ? NS.rig : (NS.heroes && NS.heroes[id] && NS.heroes[id].rig) || NS.makeRig(NS.heroRigs(id)));

  const VERTEX = `
    attribute vec4 turn; attribute vec4 shade; attribute vec4 paint;
    varying vec3 vNormal; varying vec3 vView; varying vec3 vShade; varying vec4 vPaint; varying float vMix; varying vec2 vCap;
    #include <skinning_pars_vertex>
    void main() {
      vec3 transformed = position * REACH, objectNormal = turn.xyz;
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <skinning_vertex>
      vec4 p = modelViewMatrix * vec4(transformed, 1.0);
      vNormal = normalMatrix * objectNormal; vView = -p.xyz; vShade = shade.rgb * shade.rgb; vPaint = paint; vMix = turn.w;
      float slot = floor(shade.a * 255.0 + 0.5); vCap = vec2(mod(slot, 4.0), 3.0 - floor(slot / 4.0));
      gl_Position = projectionMatrix * p;
    }`;
  const FRAGMENT = `
    uniform sampler2D map; uniform sampler2D caps; uniform vec3 tint; uniform float rim;
    varying vec3 vNormal; varying vec3 vView; varying vec3 vShade; varying vec4 vPaint; varying float vMix; varying vec2 vCap;
    void main() {
      vec3 n = normalize(vNormal), v = normalize(vView), x = normalize(vec3(v.z, 0.0, -v.x)), y = cross(v, x);
      vec3 light = sRGBToLinear(texture2D(caps, (floor(vCap + 0.5) + vec2(dot(x, n), dot(y, n)) * 0.47 + 0.5) / 4.0)).rgb;
      vec3 paint = sRGBToLinear(mix(texture2D(map, vPaint.zw), texture2D(map, vPaint.xy), vMix)).rgb;
      float edge = 1.0 - max(dot(n, v), 0.0);
      gl_FragColor = vec4(paint * (light * vShade * tint + rim * edge * edge * edge * (0.4 + 0.6 * smoothstep(-0.3, 0.6, n.y))), 1.0);
      #include <encodings_fragment>
    }`;
  const LINE_VERTEX = `
    attribute vec4 shade; varying vec3 vShade;
    #include <skinning_pars_vertex>
    void main() {
      vec3 transformed = position * REACH;
      #include <skinbase_vertex>
      #include <skinning_vertex>
      vShade = shade.rgb * shade.rgb; gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
    }`;
  const LINE_FRAGMENT = 'uniform vec3 tint; varying vec3 vShade; void main() { gl_FragColor = vec4(vShade * tint, 1.0);\n#include <encodings_fragment>\n}';

  /**
   * A file, asked for again when it fails or when nothing of it has come for a while. On a phone a request can hang for ever, and
   * all four heroes wait for the one file of what they hold. Slow is fine: only silence counts.
   */
  const SILENCE = 8000, TRIES = 4;
  async function fetched(src) {
    for (let n = 1; ; n++) {
      const stop = new AbortController(); let timer = 0; const heard = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), SILENCE); };
      try {
        heard(); const r = await fetch(src, { signal: stop.signal, cache: n > 1 ? 'reload' : 'default' }); if (!r.ok) throw new Error(`${src}: ${r.status}`);
        if (!r.body) return await r.blob();
        const parts = [], from = r.body.getReader();
        for (;;) { heard(); const { done, value } = await from.read(); if (done) break; parts.push(value); }
        return new Blob(parts, { type: r.headers.get('content-type') || '' });
      } catch (err) { if (n >= TRIES) throw err; await new Promise(go => setTimeout(go, 400 * n)); } finally { clearTimeout(timer); }
    }
  }

  async function bytes(src) {
    if (!src.startsWith('data:')) return (await fetched(src)).arrayBuffer();
    const s = atob(src.slice(src.indexOf(',') + 1)), a = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a.buffer;
  }
  async function texture(src, set) {
    if (src.startsWith('data:') || !window.createImageBitmap) return new Promise((res, rej) => new THREE.TextureLoader().load(src, t => { set(t); res(t); }, undefined, rej));
    // three.js cannot turn a bitmap over itself, so it is made upside down, the way TextureLoader sends a picture.
    const t = new THREE.Texture(await createImageBitmap(await fetched(src), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    t.flipY = false; t.needsUpdate = true; set(t); return t;
  }

  const shared = {};
  /** The files of a figure or of the gear, read once however many there are. */
  const load = id => { if (!shared[id]) { const p = shared[id] = read(id); p.catch(() => { if (shared[id] === p) delete shared[id]; }); } return shared[id]; }; // a failure is not kept, so the next one to ask tries again
  const read = id => Promise.all([files(id)].flatMap(SRC => [
    bytes(SRC.mesh),
    texture(SRC.paint, t => { t.anisotropy = 4; }),
    texture(SRC.caps, t => { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }),
  ])).then(([buffer, map, caps]) => {
    const long = new Uint32Array(buffer, 0, 1)[0], says = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, long))); let at = 4 + long;
    const take = (Kind, n, size = 4) => { const a = new THREE.BufferAttribute(new Kind(buffer, at, n * size), size, size > 1); at += a.array.byteLength; return a; };
    const geo = (streams, index) => { const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(streams)) g.setAttribute(k, a); g.setIndex(index); return g; };
    /** One model: her, with the bones each point follows, or a thing she holds. */
    const model = ([nb, ib, nk, ik], boned) => {
      const body = { position: take(Int16Array, nb), turn: take(Int8Array, nb), shade: take(Uint8Array, nb) }, line = { position: take(Int16Array, nk), shade: take(Uint8Array, nk) };
      const plain = n => { const a = take(Uint8Array, n); a.normalized = false; return a; };
      if (boned) for (const [to, n] of [[body, nb], [line, nk]]) { to.skinIndex = plain(n); to.skinWeight = take(Uint8Array, n); }
      body.paint = take(Uint16Array, nb);
      return { body: geo(body, take(Uint16Array, ib, 1)), line: geo(line, take(Uint16Array, ik, 1)), triangles: (ib + ik) / 3 };
    };
    if (says.body && says.bones !== bones(id).BONES.length) throw new Error(`${id}: baked on another skeleton, bake again`);
    const her = says.body && model(says.body, true), gear = {};
    for (const g of says.gear) gear[g.name] = model(g.counts, false);
    return { her, gear, map, caps };
  });

  function build(id, o = {}) {
    const group = new THREE.Group(), rig = bones(id).live(), tint = { value: new THREE.Color(o.tint == null ? 0xffffff : o.tint) }, rim = { value: o.rim || 0 };   // `rim`: a light along her edges, to stand out from what is behind
    group.name = `figure:${id}-lite`; rig.play(o.pose || 'lunge');
    group.userData = { height: TALL[id], tint: tint.value, rim, rig, sockets: rig.sockets, ready: Promise.all([load(id), load('gear')]).then(([{ her, map, caps }, things]) => {
      // One pair of looks bends with her skeleton, the other is for what she holds.
      const looks = (skinning, map, caps) => [new THREE.ShaderMaterial({ skinning, defines: { REACH: '2.0' }, uniforms: { map: { value: map }, caps: { value: caps }, tint, rim }, vertexShader: VERTEX, fragmentShader: FRAGMENT }), new THREE.ShaderMaterial({ skinning, defines: { REACH: '2.0' }, uniforms: { tint }, vertexShader: LINE_VERTEX, fragmentShader: LINE_FRAGMENT, side: THREE.BackSide })], bent = looks(true, map, caps), stiff = looks(false, things.map, things.caps);
      const put = (g, m, boned) => {
        [[m.body, 'body'], [m.line, 'ink']].forEach(([shape, name], i) => {
          const mesh = boned ? new THREE.SkinnedMesh(shape, bent[i]) : new THREE.Mesh(shape, stiff[i]); mesh.name = name; mesh.frustumCulled = false; g.add(mesh);
          if (boned) { mesh.bindMode = 'detached'; mesh.bind(rig.skeleton, new THREE.Matrix4()); }
        });
        Object.assign(g.userData, { triangles: m.triangles, drawCalls: 2 }); return g;
      };
      put(group, her, true);
      group.userData.has = item => Boolean(things.gear[item]);
      // A thing not baked yet is an empty hand, until whoever asked puts something else there (`has`).
      group.userData.held = item => { if (!things.gear[item]) return new THREE.Group(); const g = put(new THREE.Group(), things.gear[item], false); g.name = `gear:${item}`; return g; };
      /**
       * Her outline where something nearer hides her, in one flat colour. Drawn after the scenery and before
       * her (render order 1, then 2), so she never shows through herself; the brighter of it and what is there
       * wins, so arms over a body do not add up.
       */
      group.userData.ghost = colour => {
        const m = new THREE.SkinnedMesh(her.body, new THREE.ShaderMaterial({ skinning: true, defines: { REACH: '2.0' }, uniforms: { tint: { value: new THREE.Color(colour).convertSRGBToLinear() } }, vertexShader: LINE_VERTEX.replace('shade.rgb * shade.rgb', 'vec3(1.0)'), fragmentShader: LINE_FRAGMENT, depthFunc: THREE.GreaterDepth, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }));
        m.name = 'ghost'; m.frustumCulled = false; m.renderOrder = 1; m.bindMode = 'detached'; m.bind(rig.skeleton, new THREE.Matrix4()); return m;
      };
      return NS.gear.equip(group, o, group.userData.held);
    }) };
    return group;
  }

  for (const id of Object.keys(TALL)) (NS.figures || (NS.figures = {}))[`${id}-lite`] = o => build(id, o);
})();

;
// --- board3d/figures/on-board.js
/**
 * Real 3D figures on the board, standing in for a sprite's billboard. `tokens.js` asks
 * `boardFigures.make(file, ...)` for each creature: a sprite with no figure gets null and stays a
 * billboard, and so does one whose files fail to load. The billboard is kept underneath, hidden,
 * so the token can be picked and measured as before.
 *
 * What the board asks for (`walk`, `strike`, `cast`, `die`) is turned into the skeleton's own
 * moves (`sera-rig.js`) here; nothing about squares, turns or rules is known to it. `strike` and
 * `cast` return the milliseconds until the blow lands or the spell leaves the hand, which is what the
 * app waits for; the follow-through plays on after.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const DEG = Math.PI / 180;

  /** Squares to a metre of figure: Sera, at 1.75 m, stands as tall as her sprite is drawn, and the others by their own height. */
  const SQUARES = 1.28 / 1.75;
  /**
   * Sprite file -> its figure, and what is its own about how it is armed. `arms`: what a kind of weapon
   * means for it, as [main hand, off hand, colour], where that is not the usual (`LOADOUTS` in gear.js).
   * `first` is what it holds when nothing says. `cast` is what it casts with; without one it keeps its
   * main weapon and frees the other hand.
   */
  const KITE = Object.fromEntries([['sword', 'longsword'], ['mace', 'mace'], ['hammer', 'warhammer'], ['dagger', 'dagger']].map(([n, item]) => [n, [item, 'sunshield']]));
  const FIGURES = {
    'creatures/sera-valen.png': { name: 'sera-valen-lite', metres: 1.75, first: 'sword' },
    'creatures/brother-oram.png': { name: 'brother-oram-lite', metres: 1.82, first: 'mace', arms: KITE, cast: ['spell', 'sunshield'] },
    'creatures/ilvane-quist.png': { name: 'ilvane-quist-lite', metres: 1.79, first: 'staff', arms: { staff: ['staff', 'spell', 0xff9a3c], dagger: ['dagger', 'none'] } },
    'creatures/nix-harrowgate.png': { name: 'nix-harrowgate-lite', metres: 1.74, first: 'dagger', arms: { sword: ['dagger', 'dagger'], dagger: ['dagger', 'dagger'] } },
  };

  /** What a weapon's name puts in her hands. The first that matches wins. */
  const HANDS = [[/unarmed/i, null], [/musket/i, 'musket'], [/pistol/i, 'pistol'], [/greatsword|greataxe|glaive|halberd/i, 'greatsword'], [/maul|greatclub/i, 'maul'], [/hammer/i, 'hammer'], [/mace|morningstar|flail|club/i, 'mace'], [/staff/i, 'staff'], [/hand crossbow/i, 'handcrossbow'], [/heavy crossbow/i, 'heavycrossbow'], [/crossbow/i, 'crossbow'], [/longbow/i, 'longbow'], [/bow\b/i, 'shortbow'], [/javelin|dart|spear|sling|hand ?axe/i, null], [/dagger|dirk|knife/i, 'dagger'], [/./, 'sword']];
  function loadoutFor(weapon, before) {
    for (const [is, name] of HANDS) if (is.test(weapon || '')) return name || before || 'sword';
    return before || 'sword';
  }

  /** What is thrown, as the thing itself and the move that throws it; anything else is let fly from an open hand, as before. */
  const THROWN = [[/javelin|spear|trident/i, 'javelin', 'hurl'], [/dart/i, 'dart', 'toss'], [/hand ?axe/i, 'handaxe', 'toss'], [/dagger|dirk|knife/i, 'dagger', 'toss']];
  const SHOOTS = { shortbow: 'loose', longbow: 'loose', crossbow: 'shoot', heavycrossbow: 'shoot', handcrossbow: 'pistol', musket: 'shoot', pistol: 'pistol' };

  /** How she covers `cells` squares: a step is walked, more is run; `ms` is how long that takes. */
  const paceFor = cells => (cells <= 1 ? { gait: 'walk', ms: 750 } : { gait: 'run', ms: Math.min(2400, 330 + 215 * cells) });
  /** Speeds up, runs steady, slows down: distance covered, 0 to 1. */
  function along(k, ramp = 0.18) {
    const top = 1 / (1 - ramp);
    return k < ramp ? top * k * k / (2 * ramp) : k > 1 - ramp ? 1 - top * (1 - k) * (1 - k) / (2 * ramp) : top * (k - ramp / 2);
  }
  /** The short way round from one heading to another. */
  const turnBy = (from, to) => { const d = (to - from) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };

  function make(file, o = {}) {
    const is = FIGURES[file], build = is && NS.figures && NS.figures[is.name];
    if (!build || !NS.rig || !NS.gear) return null;
    const { LOADOUTS } = NS.gear, GAITS = NS.rig.GAITS, group = new THREE.Group();
    const { pair } = NS.gear, tall = is.metres * SQUARES, armed = n => (is.arms && is.arms[n] ? pair(...is.arms[n]) : LOADOUTS[n]);
    /** Its main weapon still in hand (a two-hander is put away) and the off hand free: for a spell, or to let something fly. */
    const freed = (left, colour) => { if (left && is.cast) return pair(...is.cast, colour); const one = armed(carrying), w = one.pose === 'heft' ? 'longsword' : one.pose === 'crossbow' ? undefined : one.right; return { pose: w === 'staff' ? 'staff' : 'cast', right: w, left, colour }; };
    /** Whether the model of this is there to be held: the light ones are baked, and one that is not yet leaves her with what she had. */
    const have = item => !figure || !figure.userData.has || figure.userData.has(item);
    const takeUp = (weapon, before) => { const next = loadoutFor(weapon, before); return SHOOTS[next] && !have(next) ? before : next; };
    let from = null; // the hand a shot or a thrown thing leaves from
    let carrying = loadoutFor(o.weapon, is.first), turn = 0, hands = null, figure = null, rig = null, ghost = null, gone = false, inked = true;
    const self = { group, ready: false, scale: SQUARES * (o.footprint || 1) };
    // `doing`: idle, walk, move (a swing), throw, aim (a spell held), down. `left`: seconds until a move is over.
    // `behind`: what she has taken cover behind (D115). `aside`: how far off the middle of her square that puts her.
    let behind = null; const aside = { x: 0, z: 0 };
    let doing = 'idle', left = 0, heading = null, want = null, lying = false, flash = 0, grey = 0;

    const ink = () => figure.traverse(m => { if (m.name === 'ink') m.visible = inked; });
    const say = (stance, how) => rig.play(stance, how);
    /** Puts a loadout in her hands, and her in its stance. */
    function hold(load, how) {
      say(load.pose, how);
      const key = `${load.pose}|${load.right}|${load.left}|${load.colour}`;
      if (key !== hands) { hands = key; NS.gear.equip(figure, load, figure.userData.held); figure.traverse(m => { if (!m.isMesh || m === ghost) return; m.renderOrder = 2; if (m.material.depthWrite) Object.assign(m.material, { stencilWrite: true, stencilRef: 3, stencilZPass: THREE.ReplaceStencilOp }); }); ink(); }
    }
    const rest = fade => { doing = 'idle'; left = 0; hold(armed(carrying), o.still ? { fade } : { gait: 'idle', fade }); };

    const base = new THREE.Color(o.tint == null ? 0xffffff : o.tint), low = new THREE.Color(0x45484f), red = new THREE.Color(2.2, 0.55, 0.45);
    try {
      figure = build({ ...armed(carrying), rim: 0.45 });
      figure.scale.setScalar(self.scale);
      figure.userData.ready.then(() => {
        if (gone) return;
        if (SHOOTS[carrying] && !have(carrying)) carrying = is.first;
        rig = figure.userData.rig; self.ready = true; group.add(figure);
        ghost = figure.userData.ghost(o.ghost == null ? 0x3c4e66 : o.ghost); figure.add(ghost);
        if (lying) { hold(armed(carrying), { gait: 'fall' }); rig.at(1); doing = 'down'; } else rest(0);
        if (o.onReady) o.onReady();
      }, err => { console.warn('board3d: no figure, keeping the sprite:', err && err.message); if (o.onReady) o.onReady(); });
    } catch (err) { console.warn('board3d: no figure, keeping the sprite:', err.message); return null; }

    return Object.defineProperties(self, Object.getOwnPropertyDescriptors({
      /** True while she needs every frame, not just the idle rate. */
      busy: () => self.ready && (doing === 'walk' || doing === 'move' || left > 0 || flash > 0 || (heading != null && want != null && Math.abs(turnBy(heading, want)) > 0.05) || (Boolean(behind) && doing === 'idle' && rig.hidden < 1) || (rig.peeking > 0 && rig.peeking < 1)),
      get doing() { return doing; }, get rig() { return rig; }, get carrying() { return carrying; },
      /** Which way to look, as a direction on the ground. */
      face(x, z, now) { if (Math.hypot(x, z) < 1e-4) return; want = Math.atan2(x, z); if (now || heading == null) heading = want; },
      /** Whether she would turn to an enemy by herself: not in the middle of something, nor behind something. */
      get free() { return doing === 'idle' && !behind; },
      /** Takes cover behind what stands `x`, `z` from her, on the ground: her back to it if it is `high`, looking out along `peek`; or on one knee. Null: stands clear. */
      shelter(s) { behind = s && !lying ? s : null; },
      /** Where she stands off the middle of her square, in squares. */
      get aside() { return aside; },
      /** Takes up this weapon, unless she is busy. */
      wield(weapon) { const next = takeUp(weapon, carrying); if (next === carrying) return; carrying = next; if (self.ready && doing === 'idle') rest(0.35); },
      walk(cells) { const { gait } = paceFor(cells); if (!self.ready || lying) return; doing = 'walk'; left = 0; hold(armed(carrying), { gait, fade: 0.16 }); },
      arrive() { if (doing === 'walk') rest(0.24); },
      /** Swings (or throws, for a shot) and says how long until it lands. */
      strike(weapon, thrown) {
        if (!self.ready || lying) return 0;
        const thing = thrown && THROWN.find(([is, item]) => is.test(weapon || '') && have(item));
        if (thing) return this.hurl(thing[1], thing[2]);
        carrying = takeUp(weapon, carrying);
        if (thrown && SHOOTS[carrying] && loadoutFor(weapon) === carrying) { const gait = SHOOTS[carrying], g = GAITS[gait]; from = gait === 'loose' ? 'left' : 'right'; hold(armed(carrying), { gait, fade: 0.14 }); doing = 'move'; left = g.seconds; return g.hit * 1000; }
        from = null;
        // A staff is swung with both hands; two weapons take turns.
        let load = thrown ? freed(null) : armed(carrying); if (load.pose === 'staff' && !thrown) load = { pose: 'heft', right: 'staff' };
        const gait = thrown ? 'bolt' : load.pose === 'heft' ? 'cleave' : GAITS.offhand.stances.includes(load.pose) && turn++ % 2 ? 'offhand' : 'slash', g = GAITS[gait];
        hold(load, { gait, fade: 0.14 });
        doing = 'move'; left = g.seconds; return g.hit * 1000;
      },
      /** Throws `item`; what she had in that hand is back in it when she is done. */
      hurl(item, gait) {
        const g = GAITS[gait], now = armed(carrying), one = g.stances.includes(now.pose) ? now : freed(null), pose = g.stances.includes(one.pose) ? one.pose : 'cast';
        from = 'right'; hold({ ...one, pose, right: item }, { gait, fade: 0.14 }); doing = 'move'; left = g.seconds; return g.hit * 1000;
      },
      /** Begins a spell and holds it until `cast` or `drop`: she is choosing where to send it. */
      aim(colour) { if (!self.ready || lying || doing === 'aim') return; hold(freed('spell', colour), { gait: 'bolt', aim: true, fade: 0.18 }); doing = 'aim'; left = 0; },
      drop() { if (doing === 'aim') rest(0.3); },
      /** Lets the spell go -- the held one, or a whole cast if none was. `self` is one that goes nowhere. */
      cast(colour, onSelf) {
        if (!self.ready || lying) return 0;
        const gait = onSelf ? 'call' : 'bolt', g = GAITS[gait]; let at = 0; from = null;
        if (doing === 'aim' && !onSelf) { at = rig.moment * g.seconds; rig.release(); }
        else { hold(freed('spell', colour), { gait, fade: 0.18 }); }
        doing = 'move'; left = g.seconds - at; return Math.max(0, g.hit - at) * 1000;
      },
      /** Where a spell or a thrown thing leaves from, in world space; null if her hand is not in the way of it. */
      palm(out) { const at = self.ready && ((doing === 'move' && from && rig.sockets[from]) || rig.sockets.palm); if (!at) return null; figure.updateWorldMatrix(true, false); return out.setFromMatrixPosition(at).applyMatrix4(figure.matrixWorld); },
      hurt(ms) { flash = Math.max(flash, ms / 1000); },
      /** Falls, or is simply lying there when `now`. */
      die(now) { if (lying) return; lying = true; if (!self.ready) return; hold(armed(carrying), { gait: 'fall', fade: now ? 0 : 0.12 }); if (now) rig.at(1); doing = now ? 'down' : 'move'; left = now ? 0 : GAITS.fall.seconds; },
      /** Gets up again: the skeleton does that by itself on its way back to standing. */
      revive() { if (!lying) return; lying = false; if (self.ready) { rest(0.2); left = GAITS.rise.seconds; } },
      /** One frame: `seconds` gone by, the squares she covered in them while walking, and how many pixels a square is now. */
      update(seconds, squares, pixels) {
        if (!self.ready) return;
        // Drawn small, her ink lines are thinner than a pixel and only speckle her: leave them out until she is big enough.
        if (pixels) { const big = pixels * tall > (inked ? 95 : 110); if (big !== inked) { inked = big; ink(); } }
        if (left > 0 && (left -= seconds) <= 0) { left = 0; if (doing === 'move') { if (lying) doing = 'down'; else rest(0.3); } }
        if (behind && doing === 'idle') want = behind.high ? Math.atan2(-behind.x, -behind.z) : Math.atan2(behind.x, behind.z);
        if (heading == null) heading = want;
        {
          // Her left is where the skeleton's x points. Out of cover, or striking from it, she is back in the middle.
          const p = behind && behind.peek, far = behind ? Math.hypot(behind.x, behind.z) : 1, close = behind && doing === 'idle' ? (behind.high ? 0.27 : 0.15) / far : 0, out = p && close && behind.high ? 0.08 + 0.17 * rig.peeking : 0, k = 1 - Math.exp(-seconds * 7);
          aside.x += ((behind ? behind.x : 0) * close + (p ? p.x : 0) * out - aside.x) * k; aside.z += ((behind ? behind.z : 0) * close + (p ? p.z : 0) * out - aside.z) * k;
          rig.cover(behind && { low: !behind.high, side: p ? p.x * Math.cos(want) - p.z * Math.sin(want) : 1 });
        }
        if (heading != null && want != null) { const d = turnBy(heading, want), most = (doing === 'idle' ? 5 : 13) * seconds; heading += Math.abs(d) <= most ? d : Math.sign(d) * most; }
        group.rotation.y = heading || 0;
        if (doing !== 'down') rig.tick(seconds, doing === 'walk' ? (squares || 0) / self.scale : null);
        flash = Math.max(0, flash - seconds); grey = Math.max(0, Math.min(1, grey + (lying ? seconds / 0.9 : -seconds / 0.4)));
        ghost.visible = !lying;
        figure.userData.tint.copy(base).lerp(low, grey * 0.8);
        if (flash > 0) figure.userData.tint.lerp(red, Math.min(1, flash * 5));
      },
      dispose() { gone = true; if (group.parent) group.parent.remove(group); if (!figure) return; const seen = new Set(); figure.traverse(m => { if (m.material) seen.add(m.material); }); for (const m of seen) m.dispose(); if (figure.userData.rig) figure.userData.rig.skeleton.dispose(); },
    }));
  }

  NS.boardFigures = { FIGURES, make, loadoutFor, paceFor, along, turnBy, DEG };
})();

;
// --- board3d/overlay-math.js
/**
 * The 3D board's overlays, pure half: no three.js and no DOM, so
 * `sim/test/board3d-overlay.test.ts` loads it against a stub `window` the way
 * the view-math tests do. What `marks.js`, `fx.js` and `app/board-3d.js` draw
 * is decided here:
 *
 *  - `cellEdges` / `decalPlan`: a set of grid cells (the engine's own flat
 *    list for a movement range, an AoE, a lingering or a marker zone) as one
 *    merged patch -- a quad per cell and only the outline edges, collinear
 *    runs joined, optionally dashed (the contract's section 2: one
 *    primitive, never shape geometry of its own);
 *  - `routePolyline`: a walked route as world points, its length, midpoint
 *    and the arrowhead's place;
 *  - `stackLabels`: lift overlapping screen labels ("55% to hit") apart;
 *  - `inFrame`: whether an action is already in frame (frameOn's rule, D52,
 *    in screen pixels; where to look if not is `cameraMath.followView`);
 *  - `shotPath` / `arcPoint` / `shotMs`: a projectile's 3D arc (strike.js's
 *    quadratic Bezier, lifted into world Y);
 *  - `boltColour`: a spell bolt's colour by damage type.
 *
 * Grid (x, y) is world (x - (W-1)/2, *, y - (H-1)/2), one unit per square,
 * the same convention as build-map.js and view-math.js; a cell's corners are
 * therefore at world (gx - W/2, gz - H/2) for integer corner coordinates.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});

  /** Grid corner -> world X/Z. */
  const cornerWorld = (gx, gy, W, H) => ({ x: gx - W / 2, z: gy - H / 2 });

  /**
   * The outline of a cell set: every cell side with no neighbour in the set,
   * as runs in grid-corner coordinates. `side` is which side of its cells
   * the run lies on ('n' is row-0-ward). Two neighbouring sides join into one
   * run only when `heightOf` (optional) says their cells stand at the same
   * height, so a patch over a step keeps its edges on each tile.
   */
  function cellEdges(cells, W, heightOf) {
    const set = new Set(cells);
    const h = heightOf || (() => 0);
    const raw = { n: [], s: [], w: [], e: [] };
    for (const i of set) {
      const x = i % W, y = Math.floor(i / W);
      if (!set.has(i - W)) raw.n.push({ x, y, i });
      if (!set.has(i + W)) raw.s.push({ x, y, i });
      if (x === 0 || !set.has(i - 1)) raw.w.push({ x, y, i });
      if (x === W - 1 || !set.has(i + 1)) raw.e.push({ x, y, i });
    }
    const runs = [];
    // Horizontal sides run along x; vertical ones along y.
    for (const side of ['n', 's']) {
      const list = raw[side].sort((a, b) => a.y - b.y || a.x - b.x);
      let cur = null;
      for (const c of list) {
        const gy = side === 'n' ? c.y : c.y + 1;
        if (cur && cur.row === c.y && cur.x1 === c.x && cur.h === h(c.i)) { cur.x1 = c.x + 1; cur.cells.push(c.i); continue; }
        cur = { side, row: c.y, x0: c.x, x1: c.x + 1, y0: gy, y1: gy, h: h(c.i), cells: [c.i] };
        runs.push(cur);
      }
    }
    for (const side of ['w', 'e']) {
      const list = raw[side].sort((a, b) => a.x - b.x || a.y - b.y);
      let cur = null;
      for (const c of list) {
        const gx = side === 'w' ? c.x : c.x + 1;
        if (cur && cur.col === c.x && cur.y1 === c.y && cur.h === h(c.i)) { cur.y1 = c.y + 1; cur.cells.push(c.i); continue; }
        cur = { side, col: c.x, x0: gx, x1: gx, y0: c.y, y1: c.y + 1, h: h(c.i), cells: [c.i] };
        runs.push(cur);
      }
    }
    return runs.map(r => ({ side: r.side, x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1, cells: r.cells }));
  }

  /** Split a run into dashes `dash` long with `gap` between, centred on the run. */
  function dashes(run, dash, gap) {
    const len = Math.abs(run.x1 - run.x0) + Math.abs(run.y1 - run.y0);
    const d = dash || 0.32, g = gap == null ? 0.22 : gap;
    const n = Math.max(1, Math.floor((len + g) / (d + g)));
    const used = n * d + (n - 1) * g;
    const start = (len - used) / 2;
    const out = [];
    const ux = Math.sign(run.x1 - run.x0), uy = Math.sign(run.y1 - run.y0);
    for (let k = 0; k < n; k++) {
      const a = start + k * (d + g), b = a + d;
      out.push({ ...run, x0: run.x0 + ux * a, y0: run.y0 + uy * a, x1: run.x0 + ux * b, y1: run.y0 + uy * b });
    }
    return out;
  }

  /**
   * What one decal layer will build: `fills` cell indices (a quad each),
   * `edges` (a thin quad each, lying just inside the patch). `quads` is the
   * total, so a test can pin that a 40-square move is not 160 border boxes.
   */
  function decalPlan(cells, W, opts) {
    const o = opts || {};
    const uniq = [...new Set(cells || [])];
    let edges = o.edge === false ? [] : cellEdges(uniq, W, o.heightOf);
    if (o.dashed) edges = edges.flatMap(r => dashes(r, o.dash, o.gap));
    const fills = o.fill === false ? [] : uniq;
    return { fills, edges, quads: fills.length + edges.length };
  }

  /**
   * One edge run as the four corners of a flat strip `width` wide lying on
   * the inside of the patch, in world X/Z. Order: a quad's two triangles
   * are (0, 1, 2) and (2, 1, 3).
   */
  function edgeQuad(run, width, W, H) {
    const w = width || 0.07;
    const a = cornerWorld(run.x0, run.y0, W, H), b = cornerWorld(run.x1, run.y1, W, H);
    // Inward normal: 'n' side -> +z (toward larger y), 's' -> -z, 'w' -> +x, 'e' -> -x.
    const nx = run.side === 'w' ? w : run.side === 'e' ? -w : 0;
    const nz = run.side === 'n' ? w : run.side === 's' ? -w : 0;
    return [a, b, { x: a.x + nx, z: a.z + nz }, { x: b.x + nx, z: b.z + nz }];
  }

  /**
   * A route (grid cells, the mover's own first) as world points through the
   * footprint's centre, with its length, the midpoint the cost label sits on,
   * and where the line stops for the arrowhead (`head` long) to finish it.
   */
  function routePolyline(cells, footprint, W, H, head) {
    const fp = footprint || 1;
    const k = (fp - 1) / 2;
    const pts = (cells || []).map(c => ({ x: c.x - (W - 1) / 2 + k, z: c.y - (H - 1) / 2 + k, cx: c.x, cy: c.y }));
    const segs = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const len = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      segs.push(len);
      total += len;
    }
    const at = want => {
      let left = Math.max(0, Math.min(total, want));
      for (let i = 0; i < segs.length; i++) {
        if (left <= segs[i] || i === segs.length - 1) {
          const t = segs[i] ? Math.min(1, left / segs[i]) : 0;
          return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, z: pts[i].z + (pts[i + 1].z - pts[i].z) * t, seg: i };
        }
        left -= segs[i];
      }
      return pts.length ? { x: pts[0].x, z: pts[0].z, seg: 0 } : null;
    };
    if (pts.length < 2 || !total) return { pts, segs, total: 0, mid: pts[0] || null, end: null, dir: null, line: pts.slice() };
    const last = pts[pts.length - 1], prev = pts[pts.length - 2];
    const ll = Math.hypot(last.x - prev.x, last.z - prev.z) || 1;
    const dir = { x: (last.x - prev.x) / ll, z: (last.z - prev.z) / ll };
    const h = Math.min(head == null ? 0.34 : head, total * 0.6);
    // The shaft stops where the arrowhead's base is, so the two never overlap.
    const base = at(total - h);
    const line = pts.slice(0, base.seg + 1).map(p => ({ x: p.x, z: p.z }));
    line.push({ x: base.x, z: base.z });
    return { pts, segs, total, mid: at(total / 2), end: { x: last.x, z: last.z }, base, dir, line };
  }

  /**
   * Lift overlapping labels apart (the aim mode's "NN% to hit" on a cluster
   * of goblins). `boxes`: `{ x, y, w, h }` in screen pixels, top-left. The
   * lowest label keeps its place and any label that would overlap one
   * already placed moves straight up above it -- labels sit over the
   * figures, so upward is away from what they label's neighbours. Returns a
   * dy per box (0 or negative).
   */
  function stackLabels(boxes, gap) {
    const g = gap == null ? 2 : gap;
    const order = boxes.map((b, i) => i).sort((a, b) => (boxes[b].y + boxes[b].h) - (boxes[a].y + boxes[a].h) || boxes[a].x - boxes[b].x);
    const placed = [];
    const dy = boxes.map(() => 0);
    const hits = (a, b) => a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g;
    for (const i of order) {
      const b = { ...boxes[i] };
      for (let guard = 0; guard < boxes.length + 2; guard++) {
        const over = placed.filter(p => hits(b, p));
        if (!over.length) break;
        b.y = Math.min(...over.map(p => p.y)) - b.h - g;
      }
      dy[i] = b.y - boxes[i].y;
      placed.push(b);
    }
    return dy;
  }

  /**
   * frameOn's rule (D52): whether an action is already comfortably in a
   * `w` x `h` view, `pad` pixels clear all round, so nothing need move -- a
   * board that lurches when it need not is worse than one that never moves.
   * A point behind the camera projects to NaN, and is not in view.
   */
  function inFrame(points, w, h, pad) {
    const p = pad == null ? 48 : pad;
    return (points || []).every(q => q.x >= p && q.x <= w - p && q.y >= p && q.y <= h - p);
  }

  /** A point on a quadratic Bezier in 3D. */
  function arcPoint(p0, p1, p2, t) {
    const u = 1 - t;
    return {
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
      z: u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z,
    };
  }

  /**
   * A projectile's arc from one chest to another, in world units. A miss
   * overshoots by most of a square rather than stopping on the target (the
   * outcome is already decided, D52 -- without it every shot looks like it
   * connected). The lift grows with the distance, capped.
   */
  function shotPath(from, to, opts) {
    const o = opts || {};
    const dx = to.x - from.x, dz = to.z - from.z;
    const flat = Math.hypot(dx, dz) || 1;
    const end = o.hit === false
      ? { x: to.x + (dx / flat) * 0.9, y: to.y - 0.25, z: to.z + (dz / flat) * 0.9 }
      : { x: to.x, y: to.y, z: to.z };
    const lift = Math.min(o.maxLift == null ? 1.6 : o.maxLift, flat * (o.kind === 'bolt' ? 0.12 : o.kind === 'quarrel' ? 0.10 : 0.22));
    const ctrl = { x: (from.x + end.x) / 2, y: Math.max(from.y, end.y) + lift, z: (from.z + end.z) / 2 };
    return { p0: { x: from.x, y: from.y, z: from.z }, p1: ctrl, p2: end, dist: flat };
  }

  /** strike.js's flight time: follows the distance, clamped at both ends. */
  const shotMs = squares => Math.round(Math.min(1500, Math.max(560, 320 + squares * 130)));

  /** What flies when this weapon is shot or thrown. */
  const MISSILES = [[/musket|pistol/i, 'ball'], [/crossbow/i, 'quarrel'], [/bow\b/i, 'arrow'], [/javelin|spear|trident/i, 'javelin'], [/hand ?axe/i, 'axe'], [/dagger|dirk|knife/i, 'dagger'], [/dart/i, 'quarrel'], [/sling|rock|stone|boulder/i, 'stone']];
  const missileFor = weapon => { const m = MISSILES.find(([is]) => is.test(weapon || '')); return m ? m[1] : 'arrow'; };

  /** A bolt's colour by damage type; `fallback` (the school's ink) otherwise. */
  const BOLT = {
    fire: '#ff7a3a', cold: '#9fe3ff', lightning: '#fff27a', thunder: '#b6c8ff', acid: '#a6f04a',
    poison: '#7fdc5a', necrotic: '#8fe0a8', radiant: '#ffe58a', force: '#c9a2ff', psychic: '#ff9ad4',
  };
  const boltColour = (type, fallback) => BOLT[String(type || '').toLowerCase()] || fallback || '#c9a2ff';

  NS.overlayMath = {
    cornerWorld, cellEdges, dashes, decalPlan, edgeQuad, routePolyline, stackLabels,
    inFrame, arcPoint, shotPath, shotMs, missileFor, boltColour, BOLT,
  };
})();

;
// --- board3d/marks.js
/**
 * Flat marks on ground squares: "highlight this set of cells", the one
 * primitive the contract's section 2 says the 3D board needs -- movement
 * range, the route's destination, AoE aim and blast, lingering zones and
 * marker zones alike, since the engine hands the client a flat cell list for
 * every one of them. Plus the route itself: a ribbon along the path with an
 * arrowhead.
 *
 *   const marks = Board3D.createCellMarks(board);
 *   marks.set('reach', [cellIndex, ...], { color: 0x7fb2ff, fill: 0.14, edge: 0.9 });
 *   marks.set('aura', cells, { color, fill: 0, edge: 0.9, dashed: true });
 *   marks.route([{x, y}, ...], { color, footprint });
 *   marks.update(seconds);                  // pulses, once a frame
 *
 * Each named layer is one merged patch (`overlayMath.decalPlan`): a quad per
 * cell for the fill and a strip per outline run, collinear runs joined -- so
 * a 40-square move is two draw calls, not 40 boxes -- rebuilt only when its
 * cells or style change. The patch sits on each tile's own top
 * (`board.tileTopY`), lifted a hair and polygon-offset so it never fights
 * the ground. The outline and the route draw a second, faint time where
 * something nearer hides them (depth test inverted, as the token ghosts
 * do), so an area under the canopy or behind a pillar is still legible.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const OM = NS.overlayMath;

  function createCellMarks(board) {
    const root = new THREE.Group();
    root.name = 'board3d:marks';
    const layers = new Map();
    const W = board.width, H = board.height;
    let route = null;
    let time = 0;

    const groundY = (x, y) => {
      const top = board.tileTopY(x, y);
      return Number.isFinite(top) ? Math.max(top, -0.12) : 0;
    };
    const slopes = i => Boolean(board.model && board.model.cells[i] && board.model.cells[i].stairs);
    /** The ground of cell `i` at a world point: level, except up a flight of stairs. */
    const yOn = (i, x, z) => (slopes(i) ? board.heightAt(i % W, Math.floor(i / W), x, z) : groundY(i % W, Math.floor(i / W)));

    function material(color, opacity, order, ghost) {
      return new THREE.MeshBasicMaterial({
        color, transparent: true, opacity, depthWrite: false, toneMapped: false,
        polygonOffset: true, polygonOffsetFactor: -1.5 - order * 0.4, polygonOffsetUnits: -1.5 - order * 0.4,
        depthFunc: ghost ? THREE.GreaterDepth : THREE.LessEqualDepth, side: THREE.DoubleSide,
        // The faint second draw shows through walls and trees, but not through
        // a creature: it would make them look see-through (stencil bit 1, set
        // by every token in tokens.js and figures/on-board.js).
        ...(ghost ? { stencilWrite: true, stencilWriteMask: 0, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: 1, stencilFuncMask: 1 } : {}),
      });
    }

    /** Quads (4 corners each, world X/Y/Z) -> one indexed geometry. */
    function quadsGeometry(quads) {
      const pos = new Float32Array(quads.length * 12);
      const idx = new (quads.length * 4 > 65535 ? Uint32Array : Uint16Array)(quads.length * 6);
      quads.forEach((q, n) => {
        for (let k = 0; k < 4; k++) { pos[n * 12 + k * 3] = q[k].x; pos[n * 12 + k * 3 + 1] = q[k].y; pos[n * 12 + k * 3 + 2] = q[k].z; }
        const b = n * 4;
        idx.set([b, b + 1, b + 2, b + 2, b + 1, b + 3], n * 6);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      return g;
    }

    function disposeLayer(l) {
      for (const m of l.meshes) { root.remove(m); m.geometry.dispose(); m.material.dispose(); }
      l.meshes = [];
    }

    /**
     * Show `cells` (grid indices) in one layer; an empty list hides it.
     * `style`: `{ color, fill, edge, dashed, pulse, order, width, halo, ghost }`
     * -- opacities for the fill and the outline (0 drops that part). The old
     * positional form `set(name, cells, color, opacity, order)` still works.
     */
    function set(name, cells, style, opacity, order) {
      const s = typeof style === 'object' && style !== null
        ? style
        : { color: style, fill: opacity == null ? 0.2 : opacity, edge: 0, order };
      const list = cells || [];
      const ord = s.order || 1;
      const key = `${s.color}|${s.fill}|${s.edge}|${s.dashed ? 1 : 0}|${s.width || ''}|${s.halo === false ? 0 : 1}|${s.ghost === false ? 0 : 1}|${ord}|${list.join(',')}`;
      let l = layers.get(name);
      if (l && l.key === key) { l.style = s; return; }
      if (!l) { l = { meshes: [], key: '', style: s, k: 1 }; layers.set(name, l); }
      disposeLayer(l);
      l.key = key;
      l.style = s;
      l.k = 1;
      if (!list.length) return;

      const lift = 0.014 + ord * 0.003;
      // A hair off on stairs, so their outline never joins a level square's.
      const hOf = i => groundY(i % W, Math.floor(i / W)) + (slopes(i) ? 1e-4 : 0);
      const plan = OM.decalPlan(list, W, { heightOf: hOf, dashed: s.dashed, fill: (s.fill || 0) > 0, edge: (s.edge || 0) > 0 });
      const color = new THREE.Color(s.color == null ? 0xffffff : s.color).convertSRGBToLinear();

      if (plan.fills.length) {
        const quads = plan.fills.map(i => {
          const a = OM.cornerWorld(i % W, Math.floor(i / W), W, H);
          return [[a.x, a.z], [a.x + 1, a.z], [a.x, a.z + 1], [a.x + 1, a.z + 1]].map(([x, z]) => ({ x, y: yOn(i, x, z) + lift, z }));
        });
        const m = new THREE.Mesh(quadsGeometry(quads), material(color, s.fill, ord));
        m.renderOrder = ord;
        m.userData.part = 'fill';
        l.meshes.push(m);
      }
      if (plan.edges.length) {
        const width = s.width || 0.075;
        const strip = (w, out) => plan.edges.map(r => {
          const q = OM.edgeQuad(r, w, W, H);
          // `out` slides the strip outward across the edge line (a halo
          // straddles it rather than lying wholly inside).
          const nx = (q[2].x - q[0].x) / w, nz = (q[2].z - q[0].z) / w;
          return q.map(p => ({ x: p.x - nx * out, y: yOn(r.cells[0], p.x, p.z) + lift + 0.002, z: p.z - nz * out }));
        });
        if (s.halo !== false) {
          const halo = new THREE.Mesh(quadsGeometry(strip(width * 2.2, width * 0.6)), material(new THREE.Color(0x05070a), 0.4 * s.edge, ord));
          halo.renderOrder = ord;
          halo.userData.part = 'halo';
          l.meshes.push(halo);
        }
        const geo = quadsGeometry(strip(width, 0));
        const m = new THREE.Mesh(geo, material(color, s.edge, ord + 0.1));
        m.renderOrder = ord + 0.1;
        m.userData.part = 'edge';
        l.meshes.push(m);
        if (s.ghost !== false) {
          const g = new THREE.Mesh(geo, material(color, s.edge * 0.35, ord, true));
          g.renderOrder = 6;
          g.userData.part = 'ghost';
          g.userData.shared = true;
          l.meshes.push(g);
        }
      }
      for (const m of l.meshes) { m.frustumCulled = false; m.userData.base = m.material.opacity; root.add(m); }
      applyOpacity(l);
    }

    function applyOpacity(l) {
      const s = l.style || {};
      const pulse = s.pulse ? 1 - s.pulse * (0.5 + 0.5 * Math.sin(time * (s.pulseSpeed || 4.2))) : 1;
      for (const m of l.meshes) m.material.opacity = m.userData.base * l.k * pulse;
    }

    /** Fade a whole layer (the blast flash) without rebuilding it. */
    function setOpacity(name, k) {
      const l = layers.get(name);
      if (!l) return;
      l.k = Math.max(0, k);
      applyOpacity(l);
    }

    const has = name => Boolean(layers.get(name)?.meshes.length);

    // -------------------------------------------------------------- route
    /** Flat ribbon (world points with y) of half-width `hw`, mitred at the joints. */
    function ribbon(pts, hw) {
      const pos = [], idx = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let dx = b.x - a.x, dz = b.z - a.z;
        const len = Math.hypot(dx, dz) || 1;
        dx /= len; dz /= len;
        let nx = -dz, nz = dx, scale = 1;
        if (i > 0 && i < pts.length - 1) {
          // Mitre: the joint's normal is the average of the two segments', lengthened.
          const p = pts[i - 1], q = pts[i + 1], c = pts[i];
          const d1 = Math.hypot(c.x - p.x, c.z - p.z) || 1, d2 = Math.hypot(q.x - c.x, q.z - c.z) || 1;
          const n1 = { x: -(c.z - p.z) / d1, z: (c.x - p.x) / d1 }, n2 = { x: -(q.z - c.z) / d2, z: (q.x - c.x) / d2 };
          nx = n1.x + n2.x; nz = n1.z + n2.z;
          const nl = Math.hypot(nx, nz) || 1;
          nx /= nl; nz /= nl;
          scale = Math.min(2.2, 1 / Math.max(0.3, nx * n1.x + nz * n1.z));
        }
        const p = pts[i];
        pos.push(p.x + nx * hw * scale, p.y, p.z + nz * hw * scale, p.x - nx * hw * scale, p.y, p.z - nz * hw * scale);
        if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      return g;
    }

    function arrowHead(base, end, y, hw) {
      const dx = end.x - base.x, dz = end.z - base.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len, nz = dx / len;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([
        base.x + nx * hw, y, base.z + nz * hw, base.x - nx * hw, y, base.z - nz * hw, end.x, y, end.z,
      ], 3));
      g.setIndex([0, 1, 2]);
      return g;
    }

    function clearRoute() {
      if (!route) return;
      for (const m of route.meshes) { root.remove(m); if (!m.userData.shared) m.geometry.dispose(); m.material.dispose(); }
      route = null;
    }

    /**
     * Draw a route along grid cells (the mover's own square first), or clear
     * it with null. Returns the polyline (`overlayMath.routePolyline`) so the
     * caller can hang its cost label on the midpoint.
     */
    function setRoute(cells, style) {
      const s = style || {};
      const key = cells && cells.length > 1 ? `${s.color}|${s.footprint || 1}|${cells.map(c => `${c.x},${c.y}`).join(' ')}` : '';
      if (route && route.key === key) return route.poly;
      clearRoute();
      if (!key) return null;
      const fp = s.footprint || 1;
      const poly = OM.routePolyline(cells, fp, W, H, 0.36);
      if (!poly.total) return null;
      const yAt = p => {
        const c = board.worldToCell(p.x, p.z);
        return (c ? yOn(c.y * W + c.x, p.x, p.z) : 0) + 0.05;
      };
      // Up a ledge the line climbs its face, rather than cutting through the corner.
      const pts = [];
      poly.line.forEach((p, i) => {
        const q = poly.line[i - 1];
        if (q) {
          const far = Math.hypot(p.x - q.x, p.z - q.z), jump = far > 1.5, y0 = yAt(q), n = Math.max(1, Math.ceil(far / 0.06));
          for (let k = 1, last = y0; k < n; k++) {
            const m = { x: q.x + (p.x - q.x) * k / n, z: q.z + (p.z - q.z) * k / n };
            // A jump (D101) bows over the gap instead of dipping into it.
            if (jump) { pts.push({ ...m, y: y0 + Math.sin(Math.PI * k / n) * (0.2 + far * 0.12) }); continue; }
            const y = yAt(m);
            if (Math.abs(y - last) > 0.02) {
              const b = { x: q.x + (p.x - q.x) * (k - 1) / n, z: q.z + (p.z - q.z) * (k - 1) / n };
              pts.push({ ...b, y: last }, { ...m, y });
            }
            last = y;
          }
        }
        pts.push({ x: p.x, y: yAt(p), z: p.z });
      });
      const color = new THREE.Color(s.color == null ? 0x7ccfe0 : s.color).convertSRGBToLinear();
      const meshes = [];
      const add = (geo, mat, order, shared) => {
        const m = new THREE.Mesh(geo, mat);
        m.renderOrder = order;
        m.frustumCulled = false;
        if (shared) m.userData.shared = true;
        root.add(m);
        meshes.push(m);
        return m;
      };
      const endY = yAt(poly.end);
      add(ribbon(pts, 0.12), material(new THREE.Color(0x05070a), 0.55, 3), 3);
      add(arrowHead(poly.base, { x: poly.end.x + poly.dir.x * 0.08, z: poly.end.z + poly.dir.z * 0.08 }, endY - 0.002, 0.3), material(new THREE.Color(0x05070a), 0.55, 3), 3);
      const shaft = add(ribbon(pts, 0.065), material(color, 0.95, 4), 4);
      const head = add(arrowHead(poly.base, poly.end, endY, 0.22), material(color, 0.95, 4), 4);
      add(shaft.geometry, material(color, 0.35, 4, true), 6, true);
      add(head.geometry, material(color, 0.35, 4, true), 6, true);
      route = { key, poly, meshes };
      return poly;
    }

    function update(seconds) {
      time = seconds;
      for (const l of layers.values()) if (l.style && l.style.pulse && l.meshes.length) applyOpacity(l);
    }

    function dispose() {
      for (const l of layers.values()) disposeLayer(l);
      layers.clear();
      clearRoute();
      if (root.parent) root.parent.remove(root);
    }

    /** Draw calls and triangles this layer set adds, for the perf readout and tests. */
    function stats() {
      let meshes = 0, triangles = 0;
      root.traverse(m => { if (m.isMesh) { meshes++; triangles += (m.geometry.index ? m.geometry.index.count : 0) / 3; } });
      return { meshes, triangles };
    }

    return { root, set, setOpacity, has, route: setRoute, update, dispose, stats };
  }

  NS.createCellMarks = createCellMarks;
})();

;
// --- board3d/things.js
/**
 * What a spell has put on the board (D129, 2d): a floating blade, a ball of fire, a shaft of
 * light, a pack. One plain shape each, enough to see where it is; the area it reaches is
 * drawn by marks.js like every other.
 *
 *   const things = Board3D.createThings(board);  scene.add(things.root);
 *   things.set([{ id, kind, across, at: { x, y } }]);   // again and again; only a change rebuilds
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const COLOR = { weapon: 0xcfe3ff, sphere: 0xff7a2a, beam: 0xdfe8ff, pack: 0xa8d8a0, spirit: 0x9fd0ff, hound: 0xc9b8ff, fey: 0xf0a8e0 };

  const see = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false });
  const mesh = (geometry, material, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); return m; };

  /** A ghost of a beast or a spirit: a body and a head of light. */
  const ghost = (color, s, x, z) => [
    mesh(new THREE.SphereGeometry(0.26 * s, 12, 8).scale(1.5, 0.8, 0.8), see(color, 0.7), x, 0.34 * s, z),
    mesh(new THREE.SphereGeometry(0.16 * s, 10, 8), see(color, 0.9), x + 0.4 * s, 0.56 * s, z),
  ];
  const SHAPE = {
    weapon: c => [
      mesh(new THREE.BoxGeometry(0.1, 0.8, 0.04), see(c, 0.95), 0, 1, 0),
      mesh(new THREE.BoxGeometry(0.4, 0.07, 0.08), see(0xffd884, 0.95), 0, 0.58, 0),
      mesh(new THREE.BoxGeometry(0.07, 0.24, 0.07), see(0xffd884, 0.95), 0, 0.45, 0),
    ],
    sphere: c => [
      mesh(new THREE.SphereGeometry(0.4, 16, 12), see(c, 0.92), 0, 0.42, 0),
      mesh(new THREE.SphereGeometry(0.5, 16, 12), see(0xffc060, 0.3), 0, 0.42, 0),
    ],
    beam: c => [mesh(new THREE.CylinderGeometry(1.45, 1.45, 4, 24, 1, true), Object.assign(see(c, 0.2), { side: THREE.DoubleSide }), 0, 2, 0)],
    pack: c => [[-0.5, -0.4], [0.35, -0.1], [-0.3, 0.45]].flatMap(([x, z]) => ghost(c, 1, x, z)),
    hound: c => ghost(c, 1.1, 0, 0),
    spirit: c => [mesh(new THREE.ConeGeometry(0.7, 1.8, 14), see(c, 0.5), 0, 0.9, 0), mesh(new THREE.SphereGeometry(0.34, 12, 10), see(c, 0.8), 0, 1.9, 0)],
  };
  SHAPE.fey = SHAPE.spirit;

  NS.createThings = board => {
    const root = new THREE.Group();
    root.name = 'board3d:things';
    let shown = '';
    const clear = () => {
      root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      root.clear();
    };
    function set(list) {
      const key = JSON.stringify(list);
      if (key === shown) return;
      shown = key;
      clear();
      for (const t of list) {
        const g = new THREE.Group();
        g.add(...(SHAPE[t.kind] || SHAPE.spirit)(COLOR[t.kind] || 0xffffff));
        // After the river and the marks on the ground, which are see-through too.
        g.children.forEach((m, i) => { m.renderOrder = 7 + i * 0.01; });
        g.position.copy(board.cellToWorld(t.at.x, t.at.y, t.across));
        root.add(g);
      }
    }
    return { root, set, dispose: clear };
  };
})();

;
// --- board3d/walls.js
/**
 * The walls a spell raises (D129, stage 4): stone, ice and force stand, fire, thorns, wind and blades are
 * seen through more or less. One shape to a square, so a wall can lose a panel and be drawn again.
 *
 *   const walls = Board3D.createWalls(board);  scene.add(walls.root);
 *   walls.set([{ look, cells: [{ x, y }] }]);   // again and again; only a change rebuilds
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const solid = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...more });
  const light = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const box = (w, h, d, y) => new THREE.BoxGeometry(w, h, d).translate(0, y ?? h / 2, 0);
  const cone = (r, h) => new THREE.ConeGeometry(r, h, 7).translate(0, h / 2, 0);
  /** Several of the same thing about a square, each a little different: `[x, z, turn, lean, size]`. */
  const ABOUT = [[-0.3, -0.25, 0.4, 0.2, 1], [0.28, -0.3, 1.9, -0.25, 0.8], [0, 0.05, 3, 0.1, 1.15], [-0.25, 0.3, 4.4, -0.15, 0.85], [0.3, 0.28, 5.5, 0.3, 0.95]];
  const ONE = [[0, 0, 0, 0, 1]];

  const LOOK = {
    stone: () => [[box(0.98, 1.25, 0.98), solid(0x8d8a84), ONE], [box(1.02, 0.1, 1.02, 1.28), solid(0x75726c), ONE]],
    ice: () => [[box(0.98, 1.2, 0.98), solid(0x9fd4f2, { transparent: true, opacity: 0.72, roughness: 0.15 }), ONE], [cone(0.2, 0.5).translate(0, 1.15, 0), solid(0xd8f1ff, { roughness: 0.2 }), ABOUT.slice(0, 3)]],
    force: () => [[box(1, 1.3, 1), light(0x8fb8ff, 0.2), ONE], [box(1, 0.05, 1, 1.3), light(0xcfe0ff, 0.55), ONE]],
    fire: () => [[cone(0.3, 1.25), light(0xff6a1a, 0.5), ABOUT], [cone(0.16, 0.8), light(0xffd35a, 0.7), ABOUT]],
    thorns: () => [[box(0.09, 1.2, 0.09), solid(0x4d3a22), ABOUT], [cone(0.3, 0.85).translate(0, 0.2, 0), solid(0x3f5a2a), ABOUT]],
    wind: () => [[new THREE.TorusGeometry(0.34, 0.03, 5, 14).rotateX(Math.PI / 2), light(0xe8f4ff, 0.55), [[0, 0, 0, 0.2, 1, 0.3], [0, 0, 1, -0.2, 1.15, 0.75], [0, 0, 2, 0.15, 1.3, 1.2]]]],
    blades: () => [[box(0.1, 0.75, 0.03), light(0xdfe6f2, 0.85), ABOUT.map(([x, z, a, , s], i) => [x, z, a, 0.9, s, 0.2 + i * 0.16])]],
    air: () => [[box(1, 0.45, 1), light(0xbfe6ff, 0.3), ONE]],
  };

  NS.createWalls = board => {
    const root = new THREE.Group();
    root.name = 'board3d:walls';
    let shown = '';
    const clear = () => {
      root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      root.clear();
    };
    /** True when something changed, and the shadows with it. */
    function set(list) {
      const key = JSON.stringify(list);
      if (key === shown) return false;
      shown = key;
      clear();
      const at = new THREE.Object3D();
      at.rotation.order = 'YXZ';
      for (const w of list) for (const [geometry, material, places] of (LOOK[w.look] || LOOK.force)()) {
        const all = new THREE.InstancedMesh(geometry, material, w.cells.length * places.length);
        w.cells.forEach((c, n) => places.forEach(([x, z, turn, lean, size, up = 0], k) => {
          at.position.copy(board.cellToWorld(c.x, c.y, 1)).add(new THREE.Vector3(x, up, z));
          at.rotation.set(lean, places === ONE ? 0 : turn + c.x * 1.7 + c.y * 2.3, 0);
          at.scale.setScalar(size);
          at.updateMatrix();
          all.setMatrixAt(n * places.length + k, at.matrix);
        }));
        const glows = material.type === 'MeshBasicMaterial';
        all.castShadow = all.receiveShadow = !glows;
        // After the river and the marks on the ground, which are see-through too.
        if (material.transparent) all.renderOrder = 8;
        all.frustumCulled = false;
        root.add(all);
      }
      return true;
    }
    return { root, set, dispose: clear };
  };
})();

;
// --- board3d/fx.js
/**
 * The 3D board's one-shot effects (the contract's stage 7): arrows and spell
 * bolts flying in world space between two figures, and the burst where a
 * bolt lands. strike.js's rules carried over -- a faint arc left behind the
 * projectile so the eye has a line to follow, a flight time that follows the
 * distance, a miss that overshoots -- with the arc lifted into world Y
 * (`overlayMath.shotPath`).
 *
 *   const fx = Board3D.createFx();
 *   scene.add(fx.root);
 *   await fx.shoot({ from, to, hit, kind: 'bolt', color: '#ff7a3a' });
 *   fx.update(performance.now());           // once a frame
 *
 * Every promise settles on a timer, never on a drawn frame: a hidden tab
 * runs no requestAnimationFrame (HANDOFF hazard 3), and `act()` awaits
 * these inside the enemy-turn loop. Effects draw over everything (no depth
 * test) -- a bolt is transient, and one lost behind a pillar is one nobody saw.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const OM = NS.overlayMath;

  let glowTexture = null;
  function glow() {
    if (glowTexture) return glowTexture;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.28, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.25)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    glowTexture = new THREE.CanvasTexture(c);
    return glowTexture;
  }

  function createFx() {
    const root = new THREE.Group();
    root.name = 'board3d:fx';
    const live = new Set();

    const basic = (color, opacity, additive) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const sprite = (color, opacity) => new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow(), color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false,
      blending: THREE.AdditiveBlending,
    }));

    function arrowMesh(color) {
      const g = new THREE.Group();
      const halo = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.56), basic(new THREE.Color(0x0b0906), 0.7));
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.5), basic(color, 1));
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 6).rotateX(Math.PI / 2).translate(0, 0, 0.3), basic(color, 1));
      halo.renderOrder = 10; shaft.renderOrder = 11; tip.renderOrder = 11;
      g.add(halo, shaft, tip);
      return g;
    }

    /** Anything else that is shot or thrown, along +Z like the arrow. `spins`: it turns over as it flies. */
    function missileMesh(kind, color) {
      if (kind === 'arrow') return arrowMesh(color);
      const g = new THREE.Group(), dark = new THREE.Color(0x0b0906), wood = new THREE.Color(0x8a5a30).convertSRGBToLinear(), steel = new THREE.Color(0xe4e8ee).convertSRGBToLinear();
      const part = (geo, c, order) => { const m = new THREE.Mesh(geo, basic(c, order > 10 ? 1 : 0.7)); m.renderOrder = order; g.add(m); }, box = (x, y, z, at = [0, 0, 0]) => new THREE.BoxGeometry(x, y, z).translate(...at), point = (r, l, z) => new THREE.ConeGeometry(r, l, 6).rotateX(Math.PI / 2).translate(0, 0, z);
      if (kind === 'quarrel') { part(box(0.09, 0.09, 0.34), dark, 10); part(box(0.045, 0.045, 0.28), color, 11); part(point(0.06, 0.13, 0.19), steel, 11); return g; }
      if (kind === 'javelin') { part(box(0.09, 0.09, 1.02), dark, 10); part(box(0.040, 0.040, 0.96), wood, 11); part(point(0.055, 0.20, 0.54), steel, 11); return g; }
      if (kind === 'ball') { part(new THREE.IcosahedronGeometry(0.075, 0), dark, 10); part(new THREE.IcosahedronGeometry(0.052, 0), steel, 11); return g; }
      if (kind === 'stone') { part(new THREE.IcosahedronGeometry(0.115, 0), dark, 10); part(new THREE.IcosahedronGeometry(0.085, 0), new THREE.Color(0x9a948a).convertSRGBToLinear(), 11); return g; }
      const spin = new THREE.Group(); // a dagger or an axe
      if (kind === 'axe') { part(box(0.09, 0.09, 0.46), dark, 10); part(box(0.040, 0.040, 0.42), wood, 11); part(box(0.030, 0.20, 0.15, [0, 0.07, 0.13]), steel, 11); }
      else { part(box(0.09, 0.10, 0.44), dark, 10); part(box(0.040, 0.045, 0.13, [0, 0, -0.13]), wood, 11); part(box(0.030, 0.130, 0.030, [0, 0, -0.055]), new THREE.Color(0xd9a441).convertSRGBToLinear(), 11); part(point(0.045, 0.26, 0.09), steel, 11); }
      while (g.children.length) spin.add(g.children[0]);
      g.add(spin); g.userData.spins = spin; return g;
    }

    function boltMesh(color) {
      const g = new THREE.Group();
      const outer = sprite(color, 0.9);
      outer.scale.setScalar(0.62);
      const core = sprite(new THREE.Color(0xffffff), 1);
      core.scale.setScalar(0.24);
      outer.renderOrder = 11; core.renderOrder = 12;
      g.add(outer, core);
      return g;
    }

    function disposeObject(obj) {
      obj.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      root.remove(obj);
    }

    function finish(e) {
      if (!live.has(e)) return;
      live.delete(e);
      for (const obj of e.objects) disposeObject(obj);
    }

    /**
     * Throw a spell's bolt (`'bolt'`) or an arrow, a quarrel, a javelin, a dagger, an axe or a stone from one world
     * point to another. `ms` defaults to strike.js's distance-scaled flight.
     * Resolves when it lands (or overshoots and fades, on a miss).
     */
    function shoot(opts) {
      const o = opts || {};
      const kind = o.kind || 'arrow';
      const color = new THREE.Color(o.color || (kind === 'bolt' ? '#c9a2ff' : '#e8dcc0'));
      const path = OM.shotPath(o.from, o.to, { hit: o.hit !== false, kind });
      const ms = o.ms || OM.shotMs(path.dist);
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(path.p0.x, path.p0.y, path.p0.z),
        new THREE.Vector3(path.p1.x, path.p1.y, path.p1.z),
        new THREE.Vector3(path.p2.x, path.p2.y, path.p2.z));
      const SEG = 36, RAD = 5;
      const trail = new THREE.Mesh(new THREE.TubeGeometry(curve, SEG, kind === 'bolt' ? 0.05 : 0.022, RAD, false),
        basic(color, kind === 'bolt' ? 0.5 : 0.4, kind === 'bolt'));
      trail.renderOrder = 9;
      trail.geometry.setDrawRange(0, 0);
      const head = kind === 'bolt' ? boltMesh(color) : missileMesh(kind, color);
      root.add(trail, head);
      const e = { kind, curve, head, trail, t0: performance.now(), ms, hit: o.hit !== false, color, objects: [trail, head], seg: SEG, rad: RAD };
      live.add(e);
      place(e, 0);
      return new Promise(resolve => {
        setTimeout(() => {
          if (e.hit && kind === 'bolt') burst(curve.v2, color);
          // The arc lingers a moment behind the shot, then goes.
          e.head.visible = false;
          e.fading = performance.now();
          setTimeout(() => finish(e), 180);
          resolve();
        }, ms);
      });
    }

    const _p = new THREE.Vector3(), _q = new THREE.Vector3();
    function place(e, k) {
      const t = Math.min(1, Math.max(0, k));
      e.curve.getPoint(t, _p);
      e.curve.getPoint(Math.min(1, t + 0.02), _q);
      e.head.position.copy(_p);
      if (_q.distanceToSquared(_p) > 1e-8) e.head.lookAt(_q);
      if (e.head.userData.spins) e.head.userData.spins.rotation.x = t * e.ms / 1000 * 15;
      e.trail.geometry.setDrawRange(0, Math.floor(t * e.seg) * e.rad * 6);
      // A miss fades over its last fifth, the way the 2D shot does.
      const fade = !e.hit && t > 0.8 ? (1 - t) / 0.2 : 1;
      e.head.traverse(m => { if (m.material) m.material.opacity = (m.userData.base ?? (m.userData.base = m.material.opacity)) * fade; });
    }

    /** A flash of light that swells and fades, where a bolt lands (or, `size` squares across, a blast). */
    function burst(at, color, ms, size) {
      const s = sprite(color, 1);
      s.position.copy(at);
      s.renderOrder = 12;
      root.add(s);
      const e = { kind: 'burst', head: s, t0: performance.now(), ms: ms || 300, size: size || 1, objects: [s] };
      live.add(e);
      setTimeout(() => finish(e), e.ms + 40);
    }

    /** Advance everything in flight to wall-clock `now` (ms). */
    function update(now) {
      for (const e of live) {
        const k = (now - e.t0) / e.ms;
        if (e.kind === 'burst') {
          const g = Math.min(1, k);
          e.head.scale.setScalar(e.size * (0.3 + 1.1 * (1 - (1 - g) * (1 - g))));
          e.head.material.opacity = Math.max(0, 1 - k) * (e.size > 1 ? 0.8 : 1);
        } else if (e.fading) {
          e.trail.material.opacity = Math.max(0, 1 - (now - e.fading) / 180) * 0.4;
        } else {
          place(e, k);
        }
      }
      return live.size > 0;
    }

    function dispose() {
      for (const e of [...live]) finish(e);
      if (root.parent) root.parent.remove(root);
    }

    return { root, shoot, burst, update, dispose, active: () => live.size };
  }

  NS.createFx = createFx;
})();

;
// --- board3d/seal3d.js
/**
 * The arcane seal (D51) on the 3D board: the same two structures as
 * `seal.js`, lying on the ground under the caster instead of squashed into
 * a DOM plane.
 *
 *   const seals = Board3D.createSeals(board, { positionOf });
 *   seals.sync([{ id, x, y, footprint, school, casting, start }], { reduced });
 *   seals.update(performance.now(), pxPerCellFn);   // once a frame
 *
 * **Why a ground texture and not a projected DOM overlay.** The seal is a
 * mark *on the floor*: under the caster's feet, behind the figure, behind a
 * wall that stands in front of it, foreshortened by the camera's pitch and
 * turned with the board. A DOM overlay would need a per-frame matrix3d fit to
 * the camera and would still paint over the caster and over anything
 * nearer, since the page has no depth buffer; in the scene all of that is the
 * depth test for free. The cost D51 worried about in 2D (layer count x area,
 * re-rasterising a spinning layer) does not exist here: each ring layer is
 * one textured quad whose rotation is a matrix, so turning is free.
 *
 * **The same drawing.** Each turning layer is baked from `Seal.innerLayers` /
 * `Seal.shellLayers` -- the SVG path strings themselves, through `Path2D` --
 * into its own canvas texture, halo under ink, in the school's colour from
 * the same custom properties `seal.css` defines (`--fx-<school>`,
 * `--fx-halo`, `--fx-scrim`), so the palette still decides the ink. Stroke
 * widths stay authored in *screen pixels*: a layer is baked for the size a
 * square is currently drawn (`pxPerCell`) and re-baked when the zoom has
 * drifted far enough to matter, and the detail level (`Seal.detailFor`)
 * follows that size exactly as in 2D.
 *
 * **The same timing.** Inner layers turn at 15 s / 9 s / 34 s, the shell at
 * 24 s / 17 s (cw/ccw as authored); the shell blooms in (opacity 420 ms
 * ease, scale 0.74 -> 1 over 520 ms on cubic-bezier(0.22, 0.9, 0.3, 1)) and
 * collapses back into the inner structure the same way when the aim ends;
 * the glow widens while aiming (500 ms) and breathes on 2.8 s; three ghost
 * rings burn off upward on a 2.8 s stagger while aiming; motes ride
 * `Seal.spiral` -- 18 while aiming, 6 while holding -- and each seal's clock
 * starts at its own `start` (the 2D board's `state.sealStart`), so a render
 * never restarts a turning ring. Reduced motion keeps the seal and stops it:
 * no turning, no motes, no ghosts, a short fade for the shell.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});
  const TAU = Math.PI * 2;

  // ------------------------------------------------------------ pure math
  /** A CSS cubic-bezier timing function, solved for x by Newton's method. */
  function cubicBezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const X = t => ((ax * t + bx) * t + cx) * t;
    const Y = t => ((ay * t + by) * t + cy) * t;
    const dX = t => (3 * ax * t + 2 * bx) * t + cx;
    return x => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let t = x;
      for (let i = 0; i < 8; i++) {
        const e = X(t) - x;
        if (Math.abs(e) < 1e-6) break;
        const d = dX(t);
        if (Math.abs(d) < 1e-6) break;
        t -= e / d;
      }
      // Newton can wander on a steep curve: finish by bisection.
      let lo = 0, hi = 1;
      t = Math.min(1, Math.max(0, t));
      for (let i = 0; i < 20 && Math.abs(X(t) - x) > 1e-5; i++) {
        if (X(t) < x) lo = t; else hi = t;
        t = (lo + hi) / 2;
      }
      return Y(t);
    };
  }
  const EASE = cubicBezier(0.25, 0.1, 0.25, 1);          // CSS `ease`
  const EASE_OUT = cubicBezier(0, 0, 0.58, 1);           // CSS `ease-out`
  const EASE_IN_OUT = cubicBezier(0.42, 0, 0.58, 1);     // CSS `ease-in-out`
  const BLOOM = cubicBezier(0.22, 0.9, 0.3, 1);          // seal.css's shell transform

  /**
   * The shell (and glow) at `ms` since the aim state last changed, easing from
   * where it was then (`from`) to where the new state wants it: `{ opacity,
   * scale, glow }`, glow being the glow disc's diameter as a fraction of the
   * box (0.48 holding, 0.76 aiming -- seal.css's inset 26% / 12%).
   */
  function shellAt(from, casting, ms, reduced) {
    const to = casting ? { opacity: 1, scale: 1, glow: 0.76 } : { opacity: 0, scale: 0.74, glow: 0.48 };
    const f = from || to;
    const k = (dur, ease) => ease(Math.min(1, Math.max(0, ms / dur)));
    const ko = reduced ? Math.min(1, Math.max(0, ms / 200)) : k(420, EASE);
    const ks = reduced ? 1 : k(520, BLOOM);
    const kg = reduced ? 1 : k(500, EASE);
    return {
      opacity: f.opacity + (to.opacity - f.opacity) * ko,
      scale: f.scale + (to.scale - f.scale) * ks,
      glow: f.glow + (to.glow - f.glow) * kg,
    };
  }
  /** How long a change of aim state keeps the seal moving at full frame rate. */
  const SHELL_MS = 560;

  /** The glow's breathing (seal.css `fx-breathe`, 2.8 s ease-in-out, 1 -> 0.92 -> 1). */
  function breathe(ms) {
    const p = (ms / 2800) % 1;
    const half = p < 0.5 ? p * 2 : (1 - p) * 2;
    return 1 - 0.08 * EASE_IN_OUT(half);
  }

  /** One ghost ring (seal.css `fx-evaporate`, 2.8 s ease-out, staggered 0.93 s): `{ rise, scale, opacity }` in [0,1] terms. */
  function ghostAt(ms, i) {
    const p = (((ms / 1000) + i * 0.93) % 2.8) / 2.8;
    const e = EASE_OUT(p);
    return { rise: e, scale: 1 + 0.16 * e, opacity: 0.55 * (1 - e) };
  }

  /** A texture size and bake scale for a box `span` screen px across a square: power of two, 128-1024. */
  function bakeSize(span, dpr) {
    const want = span * 1.5 * (dpr || 1);
    let T = 128;
    while (T < want && T < 1024) T *= 2;
    return T;
  }

  NS.sealMath = { cubicBezier, shellAt, breathe, ghostAt, bakeSize, SHELL_MS };

  // --------------------------------------------------------------- scene
  const MOTE_PARAMS = (() => {
    let cache = null;
    return () => {
      if (cache) return cache;
      // seal.js's own draw order from the same seed, so the 3D vortex is the 2D one.
      const rand = window.Seal.rng(90210);
      cache = [];
      for (let i = 0; i < window.Seal.MOTES; i++) {
        const a0 = rand() * TAU;
        const r0 = 62 + rand() * 84;
        const rise = 96 + rand() * 78;
        const dur = 2200 + rand() * 1700;
        const drift = 0.9 + rand() * 0.2;
        cache.push({ a0, r0, rise, dur, drift, phase: rand() * dur });
      }
      return cache;
    };
  })();

  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  /** An rgba() custom property as [r, g, b, a]. */
  function rgbaOf(name, fallback) {
    const m = css(name).match(/rgba?\(([^)]+)\)/);
    const p = m ? m[1].split(',').map(s => parseFloat(s)) : fallback;
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }

  function canvasTexture(c, maxAniso) {
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = maxAniso || 1;
    return t;
  }

  function createSeals(board, options) {
    const opts = options || {};
    const root = new THREE.Group();
    root.name = 'board3d:seals';
    const seals = new Map();
    const fading = new Set();
    const cache = new Map();          // look key + layer -> texture
    let reduced = false;
    let bakedPx = 0, pendingPx = 0, pendingAt = 0;
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

    // Shared, colourless textures: the scrim pad, the glow disc, the mote streak.
    let shared = null;
    function sharedTextures() {
      if (shared) return shared;
      const pad = document.createElement('canvas');
      pad.width = pad.height = 128;
      const g = pad.getContext('2d');
      const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.55, 'rgba(255,255,255,0.4)');
      grad.addColorStop(0.74, 'rgba(255,255,255,0)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      const disc = document.createElement('canvas');
      disc.width = disc.height = 128;
      const h = disc.getContext('2d');
      const grad2 = h.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad2.addColorStop(0, 'rgba(255,255,255,1)');
      grad2.addColorStop(0.7, 'rgba(255,255,255,0)');
      grad2.addColorStop(1, 'rgba(255,255,255,0)');
      h.fillStyle = grad2;
      h.fillRect(0, 0, 128, 128);
      // A mote is a 3 x 16 streak (seal.css `.fx-mote`): transparent, ink at
      // 55% of the way up, transparent -- drawn upright in a square point sprite.
      const streak = document.createElement('canvas');
      streak.width = streak.height = 32;
      const s = streak.getContext('2d');
      const grad3 = s.createLinearGradient(0, 32, 0, 0);
      grad3.addColorStop(0, 'rgba(255,255,255,0)');
      grad3.addColorStop(0.55, 'rgba(255,255,255,1)');
      grad3.addColorStop(1, 'rgba(255,255,255,0)');
      s.fillStyle = grad3;
      s.beginPath();
      s.ellipse(16, 16, 3, 16, 0, 0, TAU);
      s.fill();
      shared = { pad: canvasTexture(pad), disc: canvasTexture(disc), streak: new THREE.CanvasTexture(streak) };
      return shared;
    }

    /** Bake one turning layer: halo under ink, per path, widths in screen px converted to texels. */
    function bakeLayer(layer, T, texPerPx, ink, halo) {
      const c = document.createElement('canvas');
      c.width = c.height = T;
      const g = c.getContext('2d');
      g.scale(T / 300, T / 300);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      const unitsPerPx = texPerPx * 300 / T;
      for (const p of layer.paths) {
        const path = new Path2D(p.d);
        g.globalAlpha = Math.min(1, p.o * 0.9);
        g.strokeStyle = halo;
        g.lineWidth = (p.w + 1.6) * unitsPerPx;
        g.stroke(path);
        g.globalAlpha = p.o;
        g.strokeStyle = ink;
        g.lineWidth = p.w * unitsPerPx;
        g.stroke(path);
      }
      return c;
    }

    function ghostRing(T, texPerPx, ink) {
      const c = document.createElement('canvas');
      c.width = c.height = T;
      const g = c.getContext('2d');
      g.scale(T / 300, T / 300);
      g.strokeStyle = ink;
      g.lineWidth = 1.2 * texPerPx * 300 / T;
      g.beginPath();
      g.arc(150, 150, 141, 0, TAU);
      g.stroke();
      return c;
    }

    /** Everything a seal's look depends on; a change rebuilds its meshes. */
    function lookOf(d, px) {
      const span = Math.max(24, px * (d.footprint || 1));
      const dpr = opts.pixelRatio ? opts.pixelRatio() : (window.devicePixelRatio || 1);
      const T = bakeSize(span, dpr);
      return {
        key: `${d.school}|${d.footprint || 1}|${T}|${px.toFixed(1)}|${document.documentElement.dataset.palette || ''}`,
        span, T, texPerPx: T / (span * 1.5), detail: window.Seal.detailFor(span),
      };
    }

    function texture(look, name, make) {
      const k = `${look.key}|${name}`;
      let t = cache.get(k);
      if (!t) { t = canvasTexture(make(), opts.anisotropy); cache.set(k, t); }
      t.userData = t.userData || {};
      t.userData.used = true;
      return t;
    }

    function material(map, color, order, opacity) {
      return new THREE.MeshBasicMaterial({
        map, color: color || 0xffffff, transparent: true, opacity: opacity == null ? 1 : opacity,
        depthWrite: false, toneMapped: false,
        polygonOffset: true, polygonOffsetFactor: -1 - order * 0.1, polygonOffsetUnits: -1 - order * 0.1,
      });
    }

    function disposeVisuals(s) {
      if (!s.visual) return;
      s.visual.traverse(o => { if (o.material) o.material.dispose(); if (o.isPoints) o.geometry.dispose(); });
      s.group.remove(s.visual);
      s.visual = null;
    }

    /** (Re)build a seal's meshes for its look: scrim, glow, the inner and shell layers, ghosts, motes. */
    function build(s, px) {
      disposeVisuals(s);
      const d = s.d;
      const look = lookOf(d, px);
      s.look = look;
      const fp = d.footprint || 1;
      const box = 1.5 * fp;
      const inkCss = css(`--fx-${d.school}`) || css('--fx-arcane') || '#c8dc55';
      const halo = rgbaOf('--fx-halo', [12, 9, 7, 0.55]);
      const scrim = rgbaOf('--fx-scrim', [18, 13, 10, 0.42]);
      const haloCss = `rgba(${halo.join(',')})`;
      const ink = new THREE.Color(inkCss);
      const sh = sharedTextures();
      const v = new THREE.Group();
      let lift = 0.008;
      const flat = (map, color, order, size, opacity) => {
        const m = new THREE.Mesh(plane, material(map, color, order, opacity));
        m.scale.set(size, 1, size);
        m.position.y = (lift += 0.0015);
        m.renderOrder = 0.2 + order * 0.05;
        m.frustumCulled = false;
        return m;
      };
      const pad = flat(sh.pad, new THREE.Color(`rgb(${scrim[0]},${scrim[1]},${scrim[2]})`), 0, box * 0.96, scrim[3]);
      v.add(pad);
      const glow = flat(sh.disc, ink, 1, box * 0.48, 0.55);
      v.add(glow);
      const spinning = [];
      const shell = new THREE.Group();
      window.Seal.shellLayers(look.detail).forEach((layer, i) => {
        const pivot = new THREE.Group();
        pivot.add(flat(texture(look, `shell${i}`, () => bakeLayer(layer, look.T, look.texPerPx, inkCss, haloCss)), null, 2, box));
        pivot.userData = { dir: layer.dir, dur: layer.dur };
        spinning.push(pivot);
        shell.add(pivot);
      });
      v.add(shell);
      const inner = new THREE.Group();
      window.Seal.innerLayers(look.detail).forEach((layer, i) => {
        const pivot = new THREE.Group();
        pivot.add(flat(texture(look, `inner${i}`, () => bakeLayer(layer, look.T, look.texPerPx, inkCss, haloCss)), null, 3, box));
        pivot.userData = { dir: layer.dir, dur: layer.dur };
        spinning.push(pivot);
        inner.add(pivot);
      });
      v.add(inner);
      const ghostTex = texture(look, 'ghost', () => ghostRing(look.T, look.texPerPx, inkCss));
      const ghosts = [0, 1, 2].map(() => {
        const m = new THREE.Mesh(plane, material(ghostTex, null, 4, 0));
        m.scale.set(box, 1, box);
        m.renderOrder = 0.5;
        m.frustumCulled = false;
        m.material.polygonOffset = false;
        v.add(m);
        return m;
      });
      // Motes: one point cloud, sized per point, alpha per point.
      const n = window.Seal.MOTES;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      geo.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(n), 1));
      geo.setAttribute('psize', new THREE.BufferAttribute(new Float32Array(n), 1));
      const motes = new THREE.Points(geo, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { map: { value: sh.streak }, color: { value: ink.clone().convertSRGBToLinear() }, scale: { value: 40 }, fade: { value: 1 } },
        vertexShader: 'attribute float alpha; attribute float psize; uniform float scale; varying float vA;'
          + 'void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_PointSize = psize * scale; }',
        fragmentShader: 'uniform sampler2D map; uniform vec3 color; uniform float fade; varying float vA;'
          + 'void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(color, t.a * vA * fade); }',
      }));
      motes.renderOrder = 7;
      motes.frustumCulled = false;
      v.add(motes);
      s.visual = v;
      s.parts = { pad, glow, shell, inner, spinning, ghosts, motes, box, fp, glowBase: 0.55, scrimBase: scrim[3] };
      s.group.add(v);
    }

    const now = () => performance.now();

    /** The seals this render wants. Entries keep their clock and aim transition across calls. */
    function sync(list, o) {
      reduced = Boolean(o && o.reduced);
      const seen = new Set();
      for (const d of list || []) {
        seen.add(d.id);
        let s = seals.get(d.id);
        if (!s) {
          const group = new THREE.Group();
          root.add(group);
          s = { id: d.id, d, group, visual: null, casting: false, changedAt: -Infinity, from: null };
          seals.set(d.id, s);
          // A new seal starts from nothing: an aim blooms out of the ground.
          s.from = { opacity: 0, scale: 0.74, glow: 0.48 };
          s.changedAt = now();
          s.casting = Boolean(d.casting);
          s.opacityIn = 0;
        }
        if (Boolean(d.casting) !== s.casting) {
          s.from = shellAt(s.from, s.casting, now() - s.changedAt, reduced);
          s.casting = Boolean(d.casting);
          s.changedAt = now();
        }
        if (s.fadeAt) { s.fadeAt = null; fading.delete(s); }
        const look = s.d.school !== d.school || (s.d.footprint || 1) !== (d.footprint || 1);
        s.d = d;
        if (look) s.look = null;
      }
      for (const [id, s] of seals) {
        if (seen.has(id)) continue;
        // Gone: an aim that ends with no concentration collapses its shell
        // into the inner mark and then fades; a mark that ends fades.
        seals.delete(id);
        if (s.casting) { s.from = shellAt(s.from, true, now() - s.changedAt, reduced); s.casting = false; s.changedAt = now(); }
        s.fadeAt = now() + (s.from && s.from.opacity > 0.05 ? SHELL_MS * 0.6 : 0);
        fading.add(s);
      }
    }

    function groundY(x, z) {
      const c = board.worldToCell(x, z);
      const top = c ? board.tileTopY(c.x, c.y) : 0;
      return Number.isFinite(top) ? Math.max(top, -0.12) : 0;
    }

    function place(s, t, px) {
      if (!s.look || !s.visual || s.look.key !== lookOf(s.d, px).key) build(s, px);
      const d = s.d;
      const P = s.parts;
      const fp = P.fp;
      // Over the figure as it stands now (a concentrating caster walks with its seal).
      const pos = opts.positionOf && opts.positionOf(s.id);
      const c = pos || board.cellToWorld(d.x, d.y, fp);
      s.group.position.set(c.x, groundY(c.x, c.z), c.z);
      const age = t - (d.start || t);
      for (const pivot of P.spinning) {
        const turns = reduced ? 0 : (age / 1000) / pivot.userData.dur;
        // Clockwise on screen, seen from above, is a negative turn about +Y.
        pivot.rotation.y = (pivot.userData.dir === 'cw' ? -1 : 1) * TAU * (turns % 1);
      }
      const st = shellAt(s.from, s.casting, t - s.changedAt, reduced);
      // A seal on its way out fades as a whole once its shell has folded in.
      const out = s.fadeAt ? 1 - Math.min(1, Math.max(0, (t - s.fadeAt) / 260)) : 1;
      // A new mark (no aim) fades in rather than popping.
      const inK = Math.min(1, Math.max(0, (t - (s.bornAt || (s.bornAt = t))) / 260));
      const whole = out * (s.casting || s.fadeAt ? 1 : inK);
      P.shell.scale.setScalar(st.scale);
      P.shell.traverse(o => { if (o.material) o.material.opacity = st.opacity * whole; });
      P.inner.traverse(o => { if (o.material) o.material.opacity = whole; });
      P.pad.material.opacity = P.scrimBase * whole;
      P.glow.scale.set(P.box * st.glow, 1, P.box * st.glow);
      P.glow.material.opacity = P.glowBase * (reduced ? 1 : breathe(age)) * whole;
      const ghostOn = !reduced && st.opacity > 0.01;
      P.ghosts.forEach((m, i) => {
        m.visible = ghostOn;
        if (!ghostOn) return;
        const g = ghostAt(age, i);
        m.position.y = 0.02 + g.rise * 0.42 * fp;
        m.scale.set(P.box * g.scale, 1, P.box * g.scale);
        m.material.opacity = g.opacity * st.opacity * whole;
      });
      // Motes: 18 while aiming, a third of them while holding, none under reduced motion.
      const geo = P.motes.geometry;
      const count = reduced ? 0 : s.casting ? window.Seal.MOTES : Math.round(window.Seal.MOTES / 3);
      P.motes.visible = count > 0;
      if (count) {
        const pa = geo.attributes.position.array, al = geo.attributes.alpha.array, ps = geo.attributes.psize.array;
        const params = MOTE_PARAMS();
        const k = fp / 200;          // seal units (r = 100 is half a square) to world
        for (let i = 0; i < count; i++) {
          const m = params[i];
          const tt = ((age + m.phase) % m.dur) / m.dur;
          const p = window.Seal.spiral(tt, m.a0, m.r0, m.rise, m.drift);
          pa[i * 3] = p.x * k;
          pa[i * 3 + 1] = 0.03 + p.up * k * 1.3;
          pa[i * 3 + 2] = p.z * k;
          al[i] = p.o;
          ps[i] = 0.16 * fp * p.s;
        }
        geo.setDrawRange(0, count);
        geo.attributes.position.needsUpdate = true;
        geo.attributes.alpha.needsUpdate = true;
        geo.attributes.psize.needsUpdate = true;
        const dpr = opts.pixelRatio ? opts.pixelRatio() : (window.devicePixelRatio || 1);
        P.motes.material.uniforms.scale.value = px * dpr;
        P.motes.material.uniforms.fade.value = whole;
      }
    }

    /**
     * One frame. `pxFn()` is how many screen px a square is drawn at the
     * middle of the view; the bake follows it, re-baked once the zoom has
     * drifted by more than a third and then held still for 200 ms.
     */
    function update(t, pxFn) {
      if (!seals.size && !fading.size) return;
      const raw = Math.max(8, pxFn() || 48);
      if (!bakedPx) bakedPx = raw;
      if (Math.abs(Math.log(raw / bakedPx)) > Math.log(1.34)) {
        if (!pendingPx || Math.abs(Math.log(raw / pendingPx)) > 0.05) { pendingPx = raw; pendingAt = t; }
        else if (t - pendingAt > 200) { bakedPx = raw; pendingPx = 0; }
      } else pendingPx = 0;
      for (const tex of cache.values()) tex.userData.used = false;
      for (const s of seals.values()) place(s, t, bakedPx);
      for (const s of [...fading]) {
        if (t > s.fadeAt + 260) { fading.delete(s); disposeVisuals(s); root.remove(s.group); continue; }
        place(s, t, bakedPx);
      }
      // Textures no seal uses any more (an old zoom, a spell that ended).
      for (const [k, tex] of cache) if (!tex.userData.used) { tex.dispose(); cache.delete(k); }
    }

    /** True while an aim blooms or collapses, or a seal fades: worth drawing at full rate. */
    function busy() {
      if (fading.size) return true;
      const t = now();
      for (const s of seals.values()) if (t - s.changedAt < SHELL_MS || (s.bornAt && t - s.bornAt < 300)) return true;
      return false;
    }

    function dispose() {
      for (const s of seals.values()) disposeVisuals(s);
      for (const s of fading) disposeVisuals(s);
      seals.clear();
      fading.clear();
      for (const t of cache.values()) t.dispose();
      cache.clear();
      plane.dispose();
      if (root.parent) root.parent.remove(root);
    }

    return { root, sync, update, busy, dispose, count: () => seals.size, ids: () => [...seals.keys()] };
  }

  NS.createSeals = createSeals;
})();

;
// --- board3d/quality.js
/**
 * The 3D board's quality tiers, and the rule "3D quality: Auto" uses to
 * step down on a slow device. Pure: no THREE, no DOM -- the combat view
 * (`app/board-3d.js`) applies what `settingsFor` returns to the stage, the
 * map builder and its render loop, and feeds `autoVerdict` the intervals it
 * measured.
 *
 *   high    the desktop default: pixel ratio up to 2, the finish pass (bloom,
 *           grade, vignette), soft shadows, the full scenery.
 *   medium  the phone default, and Auto's first step down on a desktop:
 *           pixel ratio up to 1.5, the lighter scenery on a phone.
 *   low     pixel ratio up to 1.25, no finish pass (one render instead of
 *           two plus a full-screen shader), hard-edged shadows (one shadow
 *           tap per pixel instead of PCF's soft kernel), the lighter scenery
 *           everywhere, and idle scenery -- water, breathing, bobbing, the
 *           seal turning -- drawn at 15 frames a second instead of 30.
 *
 * Every tier renders on demand: anything that moves for a reason (a camera
 * glide, a walk, a strike, a projectile, a drag) draws at the display's rate;
 * with only idle motion left the loop drops to `ambientFps`, and a hidden
 * tab draws nothing.
 */
(() => {
  const NS = window.Board3D || (window.Board3D = {});

  const CHOICES = ['auto', 'high', 'low'];
  const TIERS = ['high', 'medium', 'low'];

  /** What a tier means on this device (`{ mobile, dpr }`). */
  function settingsFor(tier, device) {
    const d = device || {};
    const dpr = d.dpr > 0 ? d.dpr : 1;
    const t = TIERS.includes(tier) ? tier : 'high';
    if (t === 'low') return { tier: t, pixelRatio: Math.min(dpr, 1.25), finish: 'raw', softShadows: false, lite: true, ambientFps: 15 };
    if (t === 'medium') return { tier: t, pixelRatio: Math.min(dpr, 1.5), finish: 'sharp', softShadows: true, lite: Boolean(d.mobile), ambientFps: 30 };
    return { tier: t, pixelRatio: Math.min(dpr, 2), finish: 'sharp', softShadows: true, lite: false, ambientFps: 30 };
  }

  /** Where Auto starts: what each device drew before there was a setting. */
  const autoStart = device => (device && device.mobile ? 'medium' : 'high');

  /** The tier a choice resolves to, given Auto's current step. */
  const tierFor = (choice, autoTier) => (choice === 'high' || choice === 'low' ? choice : TIERS.includes(autoTier) ? autoTier : 'high');

  /**
   * Auto's rule, over the intervals (ms) between frames drawn back to back at
   * full rate -- only while something moved, since idle frames are throttled
   * on purpose and would read as slow. 'wait' until there are `min` of them;
   * 'slow' when the median misses 45 fps or a quarter of them take longer
   * than two 60 Hz frames; else 'ok'. Gaps over 250 ms (a stall, a tab
   * switch, a shader compiling) are not steady-state and are dropped.
   */
  function autoVerdict(intervals, options) {
    const o = Object.assign({ min: 60, slowMedian: 1000 / 45, longFrame: 34, longShare: 0.25 }, options || {});
    const xs = (intervals || []).filter(ms => ms > 0 && ms < 250);
    if (xs.length < o.min) return 'wait';
    const sorted = xs.slice().sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const long = xs.filter(ms => ms > o.longFrame).length / xs.length;
    return median > o.slowMedian || long >= o.longShare ? 'slow' : 'ok';
  }

  /** One step down per 'slow' verdict, never up: high -> medium -> low. */
  function nextTier(tier, verdict) {
    if (verdict !== 'slow') return tier;
    return tier === 'high' ? 'medium' : 'low';
  }

  /** The ☰ menu's label: "3D quality: Auto", or "Auto (low)" once Auto has stepped down. */
  function label(choice, autoTier, device) {
    if (choice === 'high') return '3D quality: High';
    if (choice === 'low') return '3D quality: Low';
    return autoTier && autoTier !== autoStart(device) ? `3D quality: Auto (${autoTier})` : '3D quality: Auto';
  }

  const nextChoice = choice => CHOICES[(CHOICES.indexOf(choice) + 1) % CHOICES.length];

  NS.quality = { CHOICES, TIERS, settingsFor, autoStart, tierFor, autoVerdict, nextTier, label, nextChoice };
})();
