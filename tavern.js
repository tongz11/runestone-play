// --- tavern/dom.js
/** The few helpers the tavern's screens are built with (D98). Text always goes in as text, never as markup. */
(() => {
  const NS = window.Tavern || (window.Tavern = {});
  const add = (el, kid) => { if (kid == null || kid === false) return; if (Array.isArray(kid)) kid.forEach(k => add(el, k)); else el.append(kid.nodeType ? kid : document.createTextNode(String(kid))); };
  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.className = v; else if (k === 'value') el.value = v; else if (v === true) el.setAttribute(k, ''); else el.setAttribute(k, v);
    }
    add(el, kids); return el;
  }
  const fill = (el, ...kids) => { el.replaceChildren(); add(el, kids); return el; };
  /** One of the shared line icons (icons.js), which are ours and so may go in as markup. */
  const icon = name => { const el = h('span', { class: 'tv-icon', 'aria-hidden': 'true' }); el.innerHTML = window.Icon[name]; return el; };
  const HEROES = { sera: 'sera-valen', oram: 'brother-oram', ilvane: 'ilvane-quist', nix: 'nix-harrowgate' };
  /** The board picture of one of the four, which is also how their 3D figure is looked up. */
  const heroFile = figure => (HEROES[figure] ? `creatures/${HEROES[figure]}.png` : null);
  /** Whose figure a board picture is, for somebody standing in one of the four's. */
  const figureOf = file => Object.keys(HEROES).find(f => heroFile(f) === file);
  /** A picture of somebody: their board art, `full` for head to foot or just the head and shoulders. */
  function face(m, full) {
    const s = m.sprite ?? (m.look?.figure ? { file: heroFile(m.look.figure), frameWidth: 256, frameHeight: 384 } : null), el = h('span', { class: full ? 'tv-figure' : 'tv-face', 'aria-hidden': 'true' });
    if (s) el.style.backgroundImage = `url("art/${s.file}")`;
    return el;
  }
  /** What people call them: `Brother Oram` is Oram. */
  const first = name => { const w = name.split(' '); return /^(Brother|Sister|Father|Mother|Sir|Dame|Lady|Lord)$/.test(w[0]) && w[1] ? w[1] : w[0]; };
  NS.dom = { h, fill, icon, face, first, heroFile, figureOf };
})();

;
// --- tavern/walk.js
/**
 * The tavern's pure half (D98): what the stick and the keys ask for, where the
 * camera stands and who is where. No three.js and no DOM, so
 * `sim/test/tavern-walk.test.ts` loads it against a stub `window`; steps.js is
 * the walking itself.
 *
 * The floor is x (east) and z (south), in metres. A heading or a camera angle of
 * 0 faces south, a quarter turn faces east.
 */
(() => {
  const NS = window.Tavern || (window.Tavern = {});
  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  /** The short way round from one heading to another. */
  const turnBy = (from, to) => { const d = (to - from) % TAU; return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d; };

  /**
   * What a stick held (dx, dy) pixels from its middle asks for: a direction on
   * the screen (y up) and how hard, 0 to 1. A small wobble asks for nothing.
   */
  function stick(dx, dy, radius) {
    const d = Math.hypot(dx, dy), rest = 0.16;
    if (d < radius * rest) return { x: 0, y: 0, push: 0, knob: [dx, dy] };
    const k = Math.min(1, d / radius);
    return { x: dx / d, y: -dy / d, push: (k - rest) / (1 - rest), knob: [dx / d * k * radius, dy / d * k * radius] };
  }

  /** A screen direction as one on the floor, for a camera at angle `yaw`: up is away from the viewer. */
  const onFloor = ({ x, y }, yaw) => [x * Math.cos(yaw) - y * Math.sin(yaw), -x * Math.sin(yaw) - y * Math.cos(yaw)];

  const CAMERA = { nearest: 2.2, farthest: 11, lowest: 0.03, highest: 1.35 };
  /** Where the camera stands to look at `at` (x, y, z). A tall phone screen stands back further, or it would show a slice of the room. */
  function cameraAt(view, at, aspect) {
    const d = view.far * stepBack(aspect), c = Math.cos(view.pitch);
    return [at[0] + Math.sin(view.yaw) * c * d, at[1] + Math.sin(view.pitch) * d, at[2] + Math.cos(view.yaw) * c * d];
  }
  /** A tall screen's step back, undone where the distance is worked out for the screen already. */
  const stepBack = aspect => Math.max(1, 1.25 / Math.max(aspect, 0.9)) ** 0.55;
  /**
   * Where the camera stands while a panel is open, so that whoever is being
   * talked to is still seen in what the panel leaves free (D105): in front of
   * them, a little to the side the room is on so the hero is not in the way.
   * `box` is the screen in pixels, with what is covered at each edge. The camera
   * stays inside `walls` (x0, z0, x1, z1), and takes in more from close by
   * instead of stepping back through one (D107).
   */
  function besideCamera({ at, look, up = 2.1 }, box, walls) {
    const free = box.h - box.top - box.bottom, span = 2.2 + free / 420, aspect = box.w / box.h, pitch = 0.3;
    const off = Math.hypot(at[0] - look[0], at[1] - look[1]) > 0.1 ? Math.atan2(at[0] - look[0], at[1] - look[1]) : 0;
    const middle = [(walls[0] + walls[2]) / 2 - look[0], (walls[1] + walls[3]) / 2 - look[1]], toMiddle = a => Math.sin(a) * middle[0] + Math.cos(a) * middle[1];
    const yaw = toMiddle(off + 0.5) > toMiddle(off - 0.5) ? off + 0.5 : off - 0.5, x = Math.sin(yaw), z = Math.cos(yaw);
    const room = Math.min((x > 0 ? walls[2] - look[0] : look[0] - walls[0]) / Math.max(1e-3, Math.abs(x)), (z > 0 ? walls[3] - look[1] : look[1] - walls[1]) / Math.max(1e-3, Math.abs(z))) - 0.35;
    const far = clamp(room / Math.cos(pitch), 1.6, 5.6);
    return { at: [look[0], clamp(up * 0.54, 0.85, 1.35), look[1]], yaw, pitch, far: far / stepBack(aspect), fov: 2 * Math.atan(span * box.h / free / (2 * far)) * 180 / Math.PI };
  }
  /** How far to slide the picture so that its middle is the middle of what is not covered. */
  const slideFor = box => [(box.right - (box.left ?? 0)) / 2, (box.bottom - box.top) / 2];
  const turnCamera = (view, dx, dy) => ({ ...view, yaw: view.yaw - dx * 0.0062, pitch: clamp(view.pitch + dy * 0.0045, CAMERA.lowest, CAMERA.highest) });
  const zoomCamera = (view, by) => ({ ...view, far: clamp(view.far / by, CAMERA.nearest, CAMERA.farthest) });

  /**
   * Who does what while somebody else is being played: the worn-out rest, and
   * the others keep to the order of the party, so nobody changes places because
   * the player changed heroes. Returns member key -> spot key.
   */
  function places(party, spots) {
    const out = {}, free = spots.filter(s => !s.tired), rest = spots.filter(s => s.tired);
    for (const m of party) if (m.fatigue >= 3 && rest.length) out[m.key] = rest.shift().key;
    for (const m of party) if (!out[m.key]) out[m.key] = (free.shift() ?? rest.shift())?.key ?? null;
    return out;
  }

  NS.walk = { turnBy, stick, onFloor, CAMERA, cameraAt, besideCamera, slideFor, turnCamera, zoomCamera, places };
})();

;
// --- tavern/steps.js
// Walking in the tavern (D107): a floor, a gallery over part of it, and a stair between them. No three.js and no DOM,
// so sim/test/tavern-walk.test.ts loads it against a stub `window`. A place is [x, y, z] in metres; `F` is what read()
// makes of hall.json.
(() => {
  const NS = window.Tavern || (window.Tavern = {});

  /** hall.json's runs of closed and open squares as one byte a square. */
  function read(data) {
    const [nx, nz] = data.grid, floors = data.floors.map(f => { const g = new Uint8Array(nx * nz); let k = 0, open = 0; for (const n of f.open.split(' ')) { if (open) g.fill(1, k, k + +n); k += +n; open ^= 1; } return { y: f.y, open: g }; });
    return { nx, nz, from: data.origin ?? [0, 0], step: data.step, climb: data.climb, stair: data.stair, gallery: data.gallery, floors };
  }
  const onStair = ({ stair: s }, x, z) => x > s.top && x < s.foot && z > s.z[0] && z < s.z[1];
  /** How high floor `f` is at a place: the stair is part of the lower one. */
  const heightAt = (F, f, x, z) => (f ? F.floors[1].y : onStair(F, x, z) ? F.gallery.y * (F.stair.foot - x) / (F.stair.foot - F.stair.top) : 0);
  const cellOf = (F, x, z) => [Math.floor((x - F.from[0]) / F.step), Math.floor((z - F.from[1]) / F.step)], inside = (F, a, b) => a >= 0 && b >= 0 && a < F.nx && b < F.nz;
  const openAt = (F, f, x, z) => { const [a, b] = cellOf(F, x, z); return inside(F, a, b) && F.floors[f].open[a + F.nx * b] === 1; };
  /** Which floor somebody at height `y` can stand on here, or -1. */
  function under(F, x, y, z, climb = F.climb) { let best = -1, d = climb; for (let f = 0; f < F.floors.length; f++) { if (!openAt(F, f, x, z)) continue; const e = Math.abs(heightAt(F, f, x, z) - y); if (e < d) { d = e; best = f; } } return best; }

  /** Move by (dx, dz) in steps smaller than a square, stopping at what is in the way and sliding along it. */
  function step(F, [x, y, z], dx, dz) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (F.step * 0.5))), ax = dx / n, az = dz / n;
    const go = (a, b) => { const f = under(F, a, y, b); if (f < 0) return false; x = a; z = b; y = heightAt(F, f, a, b); return true; };
    for (let i = 0; i < n; i++) if (!go(x + ax, z + az) && !(ax && go(x + ax, z)) && !(az && go(x, z + az))) break;
    return [x, y, z];
  }
  /** Whether a straight walk is clear, and where it ends. */
  function clear(F, a, b) { let at = [...a]; const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / (F.step * 0.4))); for (let i = 1; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, z = a[2] + (b[2] - a[2]) * i / n, f = under(F, x, at[1], z); if (f < 0) return false; at = [x, heightAt(F, f, x, z), z]; } return Math.abs(at[1] - b[1]) < F.climb; }

  /** The nearest place to stand on floor `f`, or null when there is none within `far`. */
  function nearestOpen(F, f, x, z, far = 1.6) {
    if (openAt(F, f, x, z)) return [x, heightAt(F, f, x, z), z]; const [cx, cz] = cellOf(F, x, z), r = Math.ceil(far / F.step); let best = null, d = far * far;
    for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const m = F.from[0] + (cx + a + 0.5) * F.step, n = F.from[1] + (cz + b + 0.5) * F.step, e = (m - x) ** 2 + (n - z) ** 2; if (e < d && openAt(F, f, m, n)) { d = e; best = [m, heightAt(F, f, m, n), n]; } }
    return best;
  }

  /** The way from one place to another, up or down the stair if need be, as places to walk to; null when there is none. */
  function path(F, from, to) {
    const N = F.nx * F.nz, f0 = under(F, ...from, 1), f1 = under(F, ...to, 1); if (f0 < 0 || f1 < 0) return null;
    const idOf = (f, x, z) => { const [a, b] = cellOf(F, x, z); return f * N + a + F.nx * b; }, mid = k => { const q = k % N, f = Math.floor(k / N), x = F.from[0] + (q % F.nx + 0.5) * F.step, z = F.from[1] + (Math.floor(q / F.nx) + 0.5) * F.step; return [x, heightAt(F, f, x, z), z]; };
    const start = idOf(f0, from[0], from[2]), end = idOf(f1, to[0], to[2]), cost = new Float32Array(2 * N).fill(Infinity), via = new Int32Array(2 * N).fill(-1), done = new Uint8Array(2 * N), high = new Float32Array(2 * N).fill(-1);
    const H = k => (high[k] < 0 ? (high[k] = mid(k)[1]) : high[k]), e = end % N, guess = k => (Math.abs(Math.floor(k / N) - f1) ? 0 : Math.hypot(k % N % F.nx - e % F.nx, Math.floor(k % N / F.nx) - Math.floor(e / F.nx)));
    const heap = [], put = (v, k) => { let i = heap.push([v, k]) - 1; while (i && heap[(i - 1) >> 1][0] > heap[i][0]) { const p = (i - 1) >> 1; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const take = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top[1]; };
    cost[start] = 0; put(guess(start), start);
    while (heap.length) {
      const k = take(); if (done[k]) continue; done[k] = 1; if (k === end) break; const q = k % N, x = q % F.nx, z = Math.floor(q / F.nx), h = H(k);
      const to_ = (a, b) => { if (!inside(F, x + a, z + b)) return -1; const c = x + a + F.nx * (z + b); for (let f = 0; f < 2; f++) if (F.floors[f].open[c] && Math.abs(H(f * N + c) - h) < F.climb) return f * N + c; return -1; };
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { if (!a && !b) continue; const n = to_(a, b); if (n < 0 || (a && b && (to_(a, 0) < 0 || to_(0, b) < 0))) continue; const c = cost[k] + (a && b ? 1.4142 : 1); if (c < cost[n]) { cost[n] = c; via[n] = k; put(c + guess(n), n); } }
    }
    if (!done[end]) return null; const cells = []; for (let k = end; k !== start; k = via[k]) cells.push(mid(k)); cells.reverse(); const last = [to[0], heightAt(F, f1, to[0], to[2]), to[2]]; if (cells.length) cells[cells.length - 1] = last; else cells.push(last);
    const out = []; let at = from; for (let i = 0; i < cells.length;) { let j = i; while (j + 1 < cells.length && clear(F, at, cells[j + 1])) j++; out.push(cells[j]); at = cells[j]; i = j + 1; } return out;
  }
  /**
   * How far off a thing is, on the same floor: from its own spot or, for one that can be stood all round (`round` its
   * half width), from its edge. A thing's places are [x, z], and `y` its floor's height when that is not the ground.
   */
  const away = (t, [x, y, z]) => (Math.abs((t.y ?? 0) - y) > 1 ? Infinity : Math.min(Math.hypot(t.at[0] - x, t.at[1] - z), t.round ? Math.max(0, Math.hypot(t.look[0] - x, t.look[1] - z) - t.round) : Infinity));
  /** The nearest thing within its own reach, or null. */
  function nearby(things, at) { let best = null, d = Infinity; for (const t of things) { const e = away(t, at); if (e <= t.reach && e < d) { d = e; best = t; } } return best; }

  NS.steps = { read, heightAt, openAt, under, step, clear, nearestOpen, path, away, nearby };
})();

;
// --- tavern/hall.js
// Draws the tavern (D107): the baked room in one paint, its ink, everything that glows, the people in it and their
// shadows. room.js tells it who stands where and where the camera is. Few materials on purpose: each different one has
// to be prepared by the graphics chip before the first picture.
(() => {
  const NS = window.Tavern;
  const LEVELS = { low: { px: 1, ink: false, dust: 0, shadow: false, paint: 512 }, medium: { px: 1.5, ink: true, dust: 0.6, shadow: true, paint: 1024 }, high: { px: 2, ink: true, dust: 1, shadow: true, paint: 1024 } };
  const LAYERS = ['plank', 'beam', 'plaster', 'stone', 'cloth', 'picture', 'brush', 'window'];
  const FIRE = [1.0, 0.47, 0.17], LAMP = [1.0, 0.62, 0.27];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  async function get(path, as) { const r = await fetch(`tavern/${path}`); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r[as](); }

  /** The room's files, asked for once. `prepareRoom` may ask before there is a room, so that it opens sooner. */
  let files = null;
  function prepare() {
    if (files) return files;
    files = { room: get('baked/hall.json', 'json'), bin: get('baked/hall-packed.bin', 'blob').then(b => new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) };
    for (const p of Object.values(files)) p.catch(() => { files = null; }); // so the next try asks again
    return files;
  }

  /** Several pictures of one size as one texture with layers, sent straight to the graphics chip without a copy in between. */
  function layers(renderer, images, { size = null, repeat = true, mips = true } = {}) {
    const gl = renderer.getContext(), t = new THREE.DataTexture2DArray(null, 1, 1, 1), w = size ?? images[0].width, h = size ?? images[0].height, T = gl.TEXTURE_2D_ARRAY, tex = gl.createTexture(), levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(T, tex); gl.texStorage3D(T, levels, gl.RGBA8, w, h, images.length); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    images.forEach((im, i) => gl.texSubImage3D(T, 0, 0, 0, i, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, im)); if (mips) gl.generateMipmap(T);
    gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(T, k, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic'); if (sharp && mips) gl.texParameterf(T, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    const mine = renderer.properties.get(t); mine.__webglTexture = tex; mine.__webglInit = true; t.version = 0; // three.js must not send its own empty picture
    renderer.state.reset(); return t;
  }

  /** What stands between the camera and the hero is thinned out along that line, and whole parts go when they are in the way. */
  const CUT = `
    uniform vec3 who; uniform float shown;
    float left(vec3 p, vec3 eye) { vec3 d = who - eye; float l = length(d); d /= l; float t = dot(p - eye, d), r = length(p - eye - d * t); if (t < 0.0) return 1.0; return max(smoothstep(0.52, 1.0, r * (1.0 + 0.10 * (l - t))), smoothstep(l - 0.95, l - 0.55, t)) * smoothstep(0.7, 1.7, length(p - eye)); }
    // How much of a pixel is left. The chip's own edge smoothing turns that into a soft see-through; fine noise hides its few steps.
    float cut(vec3 p, float tunnel) { float k = min(shown, mix(1.0, left(p, cameraPosition), tunnel)); if (k > 0.995) return 1.0; k += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) * 0.26; if (k < 0.10) discard; return clamp(k, 0.0, 1.0); }`;

  async function create(canvas, { quality = 'high', onStep = () => {} } = {}) {
    let share = 0; const came = (p, worth) => p.then(x => { onStep(share += worth); return x; }), coming = prepare();
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' }); if (!renderer.capabilities.isWebGL2) throw new Error('this browser has no WebGL 2');
    renderer.outputEncoding = THREE.sRGBEncoding; renderer.sortObjects = true; renderer.info.autoReset = true;
    const [R, bin] = await Promise.all([came(coming.room, 0.04), came(coming.bin, 0.5)]);
    const KINDS = { Int8Array, Uint8Array, Int16Array, Uint16Array, Uint32Array, Float32Array }, take = name => { const [kind, at, n] = R.arrays[name]; return new KINDS[kind](bin, at, n); }, stream = (name, size, norm = false) => new THREE.BufferAttribute(take(name), size, norm);
    const bitmap = name => createImageBitmap(new Blob([take(`picture:${name}`)], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), [light, fire, ...paints] = await Promise.all(['light', 'fire', ...LAYERS].map(n => came(bitmap(n), 0.01)));
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, 0.12, 70); scene.background = new THREE.Color(0x120d12); scene.autoUpdate = true;

    // ================================================================= one paint for the whole room
    const clock = { value: 0 }, stoke = { value: 0 }, still_ = { value: new THREE.Matrix4() }, orb = { value: new THREE.Vector3(...(R.orbs[0]?.at ?? [0, -99, 0])) }, flame = { value: 1 }, who = { value: new THREE.Vector3(0, 1.2, 0) }, small = LEVELS[quality].paint;
    const sized = async size => Promise.all(paints.map(p => (p.width === size ? p : createImageBitmap(p, { resizeWidth: size, resizeHeight: size, premultiplyAlpha: 'none', resizeQuality: 'high' }))));
    const paint = { value: layers(renderer, await sized(small), { size: small }) }, lit = { value: layers(renderer, [light, fire], { repeat: false, mips: false }) };
    // Three things shine back from worn wood and metal: the fire and the two wheels of candles.
    const shine = { value: [R.fire, ...R.wheels].map(p => new THREE.Vector3(...p)) };
    const world = { clock, flame, stoke, orb, who, paint, lit, shine, exposure: { value: 1.0 } };
    const VERT = `
      attribute vec4 place; attribute vec2 pic; attribute vec2 lm; attribute vec4 dye; attribute vec4 own; uniform mat4 pose;
      varying vec3 vP; varying vec3 vN; varying vec3 vPic; varying vec2 vLm; varying vec3 vDye; varying vec4 vOwn; varying float vKind;
      void main() { vP = (pose * vec4(place.xyz / ${R.fine.toFixed(1)}, 1.0)).xyz; vN = mat3(pose) * normal; float info = floor(dye.a * 255.0 + 0.5), layer = mod(info, 8.0); vKind = floor(info / 8.0); vPic = vec3(pic / ${R.uvs.toFixed(1)}, layer); vLm = place.w > 0.5 ? vec2(-1.0) : lm; vDye = dye.rgb; vOwn = own; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`;
    const FRAG = `
      precision highp sampler2DArray; uniform sampler2DArray paint; uniform sampler2DArray lit; uniform vec3 shine[3]; uniform vec3 orb; uniform float clock; uniform float flame; uniform float stoke; uniform float tunnel; uniform float exposure;
      varying vec3 vP; varying vec3 vN; varying vec3 vPic; varying vec2 vLm; varying vec3 vDye; varying vec4 vOwn; varying float vKind;
      ${CUT}
      // Painted light falls in soft steps, close together in the dark and wide apart in the light.
      float h3(vec3 p) { return fract(sin(dot(p, vec3(41.3, 289.1, 113.7))) * 43758.5); }
      float cloud(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec2 e = vec2(0.0, 1.0); return mix(mix(mix(h3(i), h3(i + e.yxx), f.x), mix(h3(i + e.xyx), h3(i + e.yyx), f.x), f.y), mix(mix(h3(i + e.xxy), h3(i + e.yxy), f.x), mix(h3(i + e.xyy), h3(i + e.yyy), f.x), f.y), f.z); }
      float steps(float v) { float s = v * 7.0, f = floor(s); return (f + smoothstep(0.18, 0.82, s - f)) / 7.0; }
      void main() {
        float cover = cut(vP, tunnel); float layer = floor(vPic.z + 0.5), kind = floor(vKind + 0.5); vec4 t = texture(paint, vec3(vPic.xy, layer)); if (t.a < 0.5) discard;
        bool own = layer == 4.0 || layer == 5.0 || layer == 7.0; vec3 base = t.rgb * t.rgb * vDye * vDye * (own ? 1.0 : 4.0), n = normalize(vN), eye = normalize(cameraPosition - vP); vec4 l; float glow = 0.0;
        if (kind == 1.0) { glow = 1.0; }
        if (vLm.x < -0.5) l = vOwn; else { l.rgb = texture(lit, vec3(vLm, 0.0)).rgb; l.a = texture(lit, vec3(vLm, 1.0)).g; } l = l * l * ${R.range.toFixed(1)};
        // The fire breathes, a little differently in different places.
        float flick = flame * (1.0 + 0.055 * sin(clock * 5.1 + vP.x * 1.3 + vP.z * 0.8) + 0.05 * sin(clock * 8.7 - vP.z * 2.1 + vP.y * 1.7)); bool books = vP.x < -0.28 && vP.z > 7.0; vec3 sum = l.rgb + vec3(${FIRE.join(',')}) * l.a * flick * 1.15;
        float v = max(max(sum.r, sum.g), max(sum.b, 1e-4)), q = v / (1.0 + v * 0.42); q = mix(q, steps(q), 0.55); vec3 hue = sum / v;
        // Shade keeps its colour: cool, never grey or black. Light is warmer the stronger it is.
        vec3 cool = vec3(0.52, 0.64, 1.10), c = base * mix(hue * mix(cool, vec3(1.0), smoothstep(0.04, 0.42, q)), hue, 0.25) * q * 2.15;
        if (kind == 2.0 || kind == 3.0) { vec3 r = reflect(-eye, n); float up = kind == 2.0 ? 0.30 + 0.70 * pow(1.0 - max(dot(n, eye), 0.0), 3.0) : 0.9, s = 0.0, f = 0.0;
          for (int i = 0; i < 3; i++) { vec3 d = (books ? orb : shine[i]) - vP; if (books && i != 1) continue; float e = length(d); float k = max(dot(r, d / e), 0.0); k = kind == 2.0 ? pow(k, 26.0) * 0.5 : smoothstep(0.80, 0.93, k) * 0.55; k /= 1.0 + e * e * 0.035; if (i == 0) f += k; else s += k; }
          c += ((books ? vec3(0.45, 0.66, 1.0) : vec3(${LAMP.join(',')})) * s * 0.9 + vec3(1.0, 0.5, 0.2) * f * flick * 1.5) * up * (kind == 3.0 ? base * 2.2 + 0.05 : base * 1.3 + 0.03) * smoothstep(0.0, 0.25, v + 0.06); }
        if (glow > 0.0) { if (layer == 7.0) { float cold = n.z > 0.5 ? 1.0 : 0.0; c = base * mix(vec3(1.55, 1.12, 0.86), vec3(0.50, 0.62, 1.0), cold); } else c = base * (books ? vec3(1.5, 1.9, 2.5) : vec3(1.75, 0.86, 0.30)); }
        // Coals and burning logs: black crust, and heat that crawls through the cracks.
        if (kind == 4.0) { float coal = smoothstep(0.575, 0.62, vDye.g), a = cloud(vP * vec3(17.0, 17.0, 17.0) + vec3(0.0, -clock * 0.10, clock * 0.05)), b = cloud(vP * vec3(44.0, 60.0, 30.0)), crack = 1.0 - smoothstep(0.01, 0.10, abs(a - 0.5)), pulse = 0.78 + 0.22 * sin(clock * 1.9 + a * 9.0) + 0.35 * stoke, hot = mix(crack * smoothstep(0.52, 0.80, b) * (0.45 + 0.55 * smoothstep(0.7, -0.3, n.y)) + smoothstep(0.1, -0.8, n.y) * 0.42 * a, 0.34 + 0.75 * smoothstep(0.30, 0.72, a) - 0.45 * smoothstep(0.55, 0.85, b), coal) * pulse;
          hot = clamp(hot, 0.0, 1.25); c = mix(vec3(0.020, 0.012, 0.012) + 0.05 * smoothstep(0.5, 0.9, b), vec3(0.78, 0.10, 0.012), smoothstep(0.08, 0.42, hot)); c = mix(c, vec3(1.0, 0.38, 0.05), smoothstep(0.42, 0.78, hot)); c = mix(c, vec3(1.0, 0.80, 0.36), smoothstep(0.82, 1.15, hot)); }
        // Smoke and dusk between here and there.
        float far = length(cameraPosition - vP), haze = 1.0 - exp(-max(0.0, far - 3.0) * 0.021); c = mix(c, vec3(0.20, 0.115, 0.085), haze * 0.62);
        // The brightest places keep their drawing: they bend towards cream instead of clipping.
        c *= exposure; float most = max(c.r, max(c.g, c.b)); if (most > 0.62) { float to = 0.62 + 0.36 * (1.0 - exp(-(most - 0.62) / 0.75)); c = mix(c * to / most, vec3(to) * vec3(1.0, 0.86, 0.60), smoothstep(0.9, 3.4, most) * 0.55); }
        gl_FragColor = vec4(c, cover);
        #include <encodings_fragment>
      }`;
    const INKV = `attribute vec4 place; uniform float px; uniform mat4 pose; varying vec3 vP; void main() { vP = (pose * vec4(place.xyz / ${R.fine.toFixed(1)}, 1.0)).xyz; vec4 p = viewMatrix * vec4(vP, 1.0); p.xyz += normalize((viewMatrix * pose * vec4(normal, 0.0)).xyz) * max(place.w * 1e-4, -p.z * px); gl_Position = projectionMatrix * p; }`;
    const INKF = `uniform float tunnel; varying vec3 vP; ${CUT} void main() { float cover = cut(vP, tunnel), far = length(cameraPosition - vP); gl_FragColor = vec4(mix(vec3(0.034, 0.014, 0.010), vec3(0.085, 0.045, 0.036), 1.0 - exp(-max(0.0, far - 3.0) * 0.03)), cover);\n#include <encodings_fragment>\n}`;
    const px = { value: 0.0006 }, normals = stream('normal', 4, true), streams = { place: stream('place', 4), normal: normals, pic: stream('uv', 2), lm: stream('lm', 2, true), dye: stream('dye', 4, true), own: stream('own', 4, true) }, lines = { place: stream('ink:place', 4), normal: stream('ink:away', 4, true) };
    const SIDE = R.rooms.filter(r => r.door), roomOfPart = part => SIDE.find(r => part === r.key || part.startsWith(r.key + '-'))?.key ?? 'hall';
    const fades = {}, poses = {}, meshes = [], ORDER = { core: 0, truss: 1, floor: 3, rn: 4, rs: 4 };
    /** One mesh of the room. `when` says at which times it is the one to draw: a side room is one piece from outside and several from inside. */
    function piece(name, id, ink, index, box, when, fine = null) {
      const key = id.replace('+', ''), move = key.startsWith('move-') ? key.slice(5) : null, part = move ? R.movers[move].part : /^z\d/.test(key) ? 'core' : key, room = roomOfPart(part), flat = /floor$/.test(part), fade = fades[part] ??= { value: 1 }, g = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(ink ? lines : streams)) g.setAttribute(k, a); g.setIndex(index);
      const uniforms = { ...(ink ? { px, who } : world), shown: fade, tunnel: { value: flat ? 0 : 1 }, pose: move ? poses[move] ??= { value: new THREE.Matrix4() } : still_ }, m = new THREE.Mesh(g, new THREE.ShaderMaterial(ink ? { uniforms, vertexShader: INKV, fragmentShader: INKF, side: THREE.BackSide, alphaToCoverage: true } : { uniforms, vertexShader: VERT, fragmentShader: FRAG, alphaToCoverage: true }));
      m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = (ORDER[part] ?? (part === room ? 0 : flat ? 3 : 2)) + (ink ? 5 : 0); m.name = name; if (move) box.expandByScalar(move.startsWith('dart') ? 3 : 0.3); m.userData = { part, room, box, when, fine }; scene.add(m); meshes.push(m);
    }
    { const boxOf = n => { const b = R.box[n]; return new THREE.Box3(new THREE.Vector3(...b.slice(0, 3)), new THREE.Vector3(...b.slice(3))); }, both = names => { const o = new Uint32Array(names.reduce((n, k) => n + R.arrays[k][2], 0)); let at = 0; for (const k of names) { o.set(take(k), at); at += R.arrays[k][2]; } return new THREE.BufferAttribute(o, 1); }, around = names => names.map(boxOf).reduce((a, b) => a.union(b));
      const all = Object.keys(R.arrays).filter(n => /^(face|line):/.test(n)), far = {};
      for (const name of all) { const [sort, id] = name.split(':'), ink = sort === 'line', room = id.startsWith('move-') ? null : roomOfPart(id.replace('+', '')), side = room && room !== 'hall'; if (side) (far[`${sort}:${room}`] ??= []).push(name); if (room === 'kitchen') continue; if (ink && id.endsWith('+')) { if (!all.includes(name.slice(0, -1))) piece(name, id, true, both([name]), boxOf(name), side ? 'inside' : 'always', true); continue; }
        const more = ink && all.includes(name + '+') ? [name, name + '+'] : null; piece(name, id, ink, both([name]), boxOf(name), side ? 'inside' : 'always', more ? false : null); if (more) piece(name + '+', id, true, both(more), around(more), side ? 'inside' : 'always', true); }
      for (const [k, names] of Object.entries(far)) { const [sort, room] = k.split(':'), plain = names.filter(n => !n.endsWith('+')), fine = plain.length < names.length; piece(k + '*', room, sort === 'line', both(plain), around(plain), 'outside', fine ? false : null); if (fine) piece(k + '*+', room, true, both(names), around(names), 'outside', true); } }

    // ================================================================= what glows: haloes, flames, embers, light shafts, dust, steam
    const A = [], B = [], C = [], D = [], G = [], I = [], PARTS = ['core', 'n', 'e', 's', 'w', 'truss', 'cloak', 'snug', 'library', 'kitchen', 'cloak-s', 'library-s'], partNo = p => Math.max(0, PARTS.indexOf(p ?? 'core')); let on = 0; let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    /** Four corners that share a place. `look`: kind, two sizes and a seed. */
    const card = (at, look, tint, quad) => { const s = A.length / 3; (quad ?? [at, at, at, at]).forEach((p, i) => { A.push(...p); B.push(...[[-1, -1], [1, -1], [1, 1], [-1, 1]][i]); C.push(...look); D.push(...tint); G.push(on); }); I.push(s, s + 1, s + 2, s, s + 2, s + 3); };
    for (const t of R.stains) { on = partNo(roomOfPart(t.part) === 'hall' ? 'core' : roomOfPart(t.part)); const q = (a, b) => t.at.map((v, i) => v + t.u[i] * a + t.v[i] * b); card(t.at, [7, t.strength, 0, rnd()], t.colour, [q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)]); } on = 0;
    const amber = [1.0, 0.55, 0.20], gold = [1.0, 0.68, 0.32];
    // The fire: a deep red body at the back, orange tongues before it, a white-gold heart low in the middle, licks at the sides.
    { const [x, y, z] = R.fire; card([x + 0.25, y - 0.05, z], [0, 2.3, 0, 0.1], [0.40, 0.115, 0.018]); for (const [dx, dz, w, h, s, hot] of [[-0.20, 0.03, 0.86, 1.30, 0.31, 0.30], [-0.14, -0.30, 0.50, 1.02, 3.17, 0.45], [-0.12, 0.31, 0.52, 1.14, 5.23, 0.45], [-0.05, 0.02, 0.46, 1.26, 8.41, 0.70], [0.02, -0.17, 0.34, 0.74, 11.72, 0.85], [0.03, 0.20, 0.32, 0.68, 14.26, 0.85], [0.10, 0.02, 0.38, 0.50, 17.93, 1.1], [0.05, -0.50, 0.22, 0.44, 21.34, 0.55], [0.05, 0.52, 0.22, 0.48, 25.71, 0.55]]) card([x + dx, 0.19, z + dz], [2, w, h, s], [hot, 0, 0]); for (let i = 0; i < 46; i++) card([x + rnd() * 0.35 - 0.1, 0.42, z + (rnd() - 0.5) * 1.0], [3, 0.006 + rnd() * 0.007, 0.8 + rnd() * 1.1, rnd()], [1, 0.45 + rnd() * 0.2, 0.12]); }
    for (const l of R.lamps) { on = partNo(l.part); card(l.at, [0, 0.62, 0, rnd()], [0.62, 0.33, 0.11]); card([l.at[0], l.at[1] - 0.06, l.at[2]], [1, 0.045, 0.13, rnd()], gold); }
    on = 5; for (const [x, y, z] of R.wheels) { card([x, y + 0.14, z], [0, 1.75, 0, rnd()], [0.20, 0.105, 0.035]); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + 0.2, p = [x + Math.cos(a) * 0.82, y + 0.19, z + Math.sin(a) * 0.82]; card(p, [1, 0.036, 0.13, rnd()], gold); card([p[0], p[1] + 0.05, p[2]], [0, 0.26, 0, rnd()], [0.42, 0.22, 0.07]); } }
    for (const { at: [x, y, z], part } of R.candles) { on = partNo(part); for (const [dx, dz, h] of [[0, 0, 0.168], [0.062, 0.022, 0.113], [-0.045, 0.045, 0.083]]) card(part?.startsWith('cloak') ? [x + dx * 0.62, y + h * 0.62, z + dz * 0.62] : [x + dx, y + h, z + dz], [1, 0.028, 0.09, rnd()], gold); card([x, y + 0.2, z], [0, 0.5, 0, rnd()], [0.42, 0.21, 0.065]); }
    // The library's light hangs in the air by itself, with a few motes that go round it, and the scrolls for sale shine a little.
    for (const l of R.orbs) { on = partNo(l.room); const [x, y, z] = l.at, c = l.colour; card(l.at, [0, 1.25, 0, rnd()], c.map(v => v * 0.42)); card(l.at, [0, 0.34, 0, rnd()], [0.62, 0.80, 1.0]); card(l.at, [8, 0.066, 0, rnd()], [0.93, 0.97, 1.0]); for (let i = 0; i < 26; i++) card([x + (rnd() - 0.5) * 2.2, y - 0.2 + (rnd() - 0.5) * 2.4, z + (rnd() - 0.5) * 2.2], [5, 0.008 + rnd() * 0.009, 0, rnd()], [0.45, 0.68, 1.0]); }
    on = partNo('library-s'); for (const s of R.scrolls) if (!s.empty) card(s.at, [0, 0.20, 0, rnd()], [0.10, 0.22, 0.36]); on = partNo('library'); if (R.quill) card(R.quill, [0, 0.24, 0, rnd()], [0.10, 0.17, 0.32]);
    on = 0;
    const shafts = I.length, S = new THREE.Vector3(...R.sunTo);
    for (const w of R.windows.filter(w => w.part === 's')) { // three sheets through each beam, as wide as the glass
      if (w.at[1] - w.h / 2 > 3) continue; const [x, y, z] = w.at, reach = 6.0, d = [-S.x * reach, -S.y * reach, -S.z * reach], go = p => [p[0] + d[0], p[1] + d[1], p[2] + d[2]], hw = w.w / 2, hh = w.h / 2, tint = [0.33, 0.185, 0.10];
      for (const k of [-0.62, 0, 0.62]) { const a = [x - hw, y + k * hh, z - 0.1], b = [x + hw, y + k * hh, z - 0.1]; card(a, [4, 0, 0, rnd()], tint, [a, b, go(b), go(a)]); } for (const k of [-0.6, 0, 0.6]) { const a = [x + k * hw, y - hh, z - 0.1], b = [x + k * hw, y + hh, z - 0.1]; card(a, [4, 0, 0, rnd()], tint.map(v => v * 0.8), [a, b, go(b), go(a)]); }
      for (let i = 0; i < 26; i++) { const t = 0.08 + rnd() * 0.85; card([x + (rnd() - 0.5) * w.w + d[0] * t, y + (rnd() - 0.5) * w.h + d[1] * t, z + d[2] * t], [5, 0.007 + rnd() * 0.007, 0, rnd()], [0.85, 0.58, 0.34]); }
    }
    for (const [x, y, z, k] of R.steam ?? []) { on = partNo(z < 0 ? 'kitchen' : x < 0 ? 'snug' : 'core'); for (let i = 0; i < 3; i++) card([x, y, z], [6, 0.05 * k, 0.42 * k, (i + rnd() * 0.3) / 3], [0.16, 0.13, 0.11]); }
    on = partNo('cloak'); for (const p of R.drips ?? []) card(p, [9, 0.006, p[1] - 0.02, rnd()], [0.42, 0.50, 0.62]); on = 0;
    const fxGeo = new THREE.BufferGeometry(), F = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n); fxGeo.setAttribute('at', F(A, 3)); fxGeo.setAttribute('arm', F(B, 2)); fxGeo.setAttribute('look', F(C, 4)); fxGeo.setAttribute('tint', F(D, 3)); fxGeo.setAttribute('part', F(G, 1)); fxGeo.setIndex(I);
    const dust = { value: 1 }, fx = new THREE.Mesh(fxGeo, new THREE.ShaderMaterial({
      uniforms: { clock, flame, stoke, dust, who, shown: { value: 1 }, parts: { value: PARTS.map(() => 1) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec3 at; attribute vec2 arm; attribute vec4 look; attribute vec3 tint; attribute float part; uniform float clock; uniform float stoke; uniform float dust; uniform float parts[12]; varying vec2 vArm; varying vec4 vLook; varying vec4 vTint; varying vec3 vP;
        void main() {
          vec3 X = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), Y = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), p = at; float k = look.x, s = look.w; vArm = arm; vLook = look; vTint = vec4(tint, 1.0);
          if (k < 0.5) { p += (X * arm.x + Y * arm.y) * look.y + normalize(cameraPosition - at) * min(0.3, look.y * 0.4); vTint.rgb *= 0.94 + 0.06 * sin(clock * 7.0 + s * 40.0); }
          else if (k < 2.5) { vec3 side = normalize(vec3(X.x, 0.0, X.z)); p += side * arm.x * look.y + vec3(0.0, (arm.y * 0.5 + 0.5) * look.z * (k > 1.5 ? 1.0 + 0.24 * stoke : 1.0), 0.0); if (k < 1.5) p += side * (arm.y + 1.0) * 0.006 * sin(clock * 6.0 + s * 50.0); }
          else if (k < 3.5) { float t = fract(s + clock * (0.22 + 0.2 * fract(s * 7.3))); p += vec3(0.10 * t + 0.35 * stoke * t, t * look.z * (1.0 + 0.5 * stoke), (0.10 + 0.22 * stoke) * sin(t * 9.0 + s * 40.0)) + (X * arm.x + Y * arm.y) * look.y * (1.0 - t * 0.6); vTint.a = (1.0 - t) * smoothstep(0.0, 0.1, t) * step(fract(s * 17.3), 0.36 + 0.7 * stoke); }
          else if (k > 4.5 && k < 5.5) { p += vec3(sin(clock * 0.21 + s * 60.0), sin(clock * 0.16 + s * 90.0) * 0.8, cos(clock * 0.18 + s * 30.0)) * 0.22 + (X * arm.x + Y * arm.y) * look.y; vTint.a = (0.35 + 0.65 * pow(0.5 + 0.5 * sin(clock * 0.7 + s * 80.0), 2.0)) * step(fract(s * 13.7), dust); }
          else if (k > 8.5) { float t = fract(s + clock * 0.45), f = max(0.0, t - 0.35) / 0.65; p += (X * arm.x + Y * arm.y * 2.4) * look.y * smoothstep(0.0, 0.3, t); p.y -= f * f * look.z; }
          else if (k > 7.5) p += (X * arm.x + Y * arm.y) * look.y;
          else if (k > 5.5 && k < 6.5) { float t = fract(s + clock * 0.16); p += vec3(0.03 * sin(t * 7.0 + s * 20.0), t * look.z, 0.0) + (X * arm.x + Y * arm.y) * look.y * (0.6 + 1.6 * t); vTint.a = smoothstep(0.0, 0.25, t) * (1.0 - t); }
          vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); if (parts[int(part + 0.5)] < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
      fragmentShader: `
        uniform float clock; uniform float flame; uniform float stoke; varying vec2 vArm; varying vec4 vLook; varying vec4 vTint; varying vec3 vP; ${CUT}
        float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); } float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
        void main() { float k = vLook.x, r = length(vArm), a = 0.0, solid = 0.0; vec3 c = vTint.rgb;
          if (k < 0.5) { float d = max(0.0, 1.0 - r); a = d * d * 0.75; if (vLook.y > 2.2) a *= flame; else a += pow(d, 6.0) * 0.6; }
          else if (k < 1.5) { float y = vArm.y * 0.5 + 0.5, w = 0.95 * sqrt(max(0.0, y)) * (1.0 - y) * 2.1, e = abs(vArm.x) / max(w, 0.01); if (e > 1.0) discard; c = mix(vec3(1.0, 0.74, 0.34), vec3(1.0, 0.33, 0.05), smoothstep(0.35, 1.0, max(e, y))) * 1.2; a = 1.0; solid = 1.0; }
          else if (k < 2.5) { // one sheet of flame: noise that rises through it bends it, splits its top into tongues and tears licks off
            float s = vLook.w, y = vArm.y * 0.5 + 0.5, t = clock * 1.15, n1 = noise(vec2(vArm.x * 1.3 + s * 7.0, y * 1.7 - t * 1.9 + s)), n2 = noise(vec2(vArm.x * 3.1 + s * 3.0, y * 3.9 - t * 3.3)), n3 = noise(vec2(vArm.x * 7.5 - s, y * 8.5 - t * 5.2)), x = vArm.x + ((n1 - 0.5) * 1.25 + (n2 - 0.5) * 0.6) * y * (1.0 - vArm.x * vArm.x * 0.8);
            float tall = (1.0 - pow(min(1.0, abs(x) * 1.04), 1.9)) * (0.44 + 0.70 * noise(vec2(x * 2.5 + s * 5.0, t * 0.9)) + 0.10 * sin(t * 2.7 + s * 9.0)), heat = tall - y * 1.04 + (n3 - 0.5) * 0.30 * (0.35 + y) + (n2 - 0.5) * 0.34 * y; heat -= smoothstep(0.42, 1.0, abs(vArm.x)) * (0.22 + 0.75 * y); heat *= smoothstep(1.0, 0.90, y); if (heat < 0.015) discard;
            float q = heat * 1.55 + (vTint.r - 0.5) * 0.30 - y * 0.10 + 0.05; c = mix(vec3(0.62, 0.055, 0.010), vec3(0.97, 0.27, 0.025), smoothstep(0.02, 0.26, q)); c = mix(c, vec3(1.0, 0.56, 0.10), smoothstep(0.28, 0.46, q)); c = mix(c, vec3(1.0, 0.83, 0.38), smoothstep(0.54, 0.74, q)); c = mix(c, vec3(1.0, 0.965, 0.80), smoothstep(0.88, 1.12, q));
            a = smoothstep(0.015, 0.15, heat) * mix(0.74, 0.96, smoothstep(0.2, 0.6, q)) * smoothstep(0.0, 0.17, y - 0.10 * noise(vec2(vArm.x * 4.0 + s * 3.0, t * 1.3)) - 0.10 * vArm.x * vArm.x); solid = 2.0; }
          else if (k < 3.5) { if (r > 1.0) discard; a = vTint.a * 1.6; }
          else if (k < 4.5) { float along = vArm.y * 0.5 + 0.5, side = 1.0 - abs(vArm.x); vec3 to = normalize(cameraPosition - vP), n = normalize(cross(dFdx(vP), dFdy(vP))); a = smoothstep(0.0, 0.75, side) * smoothstep(0.0, 0.05, along) * pow(1.0 - along, 1.25) * smoothstep(0.03, 0.42, abs(dot(n, to))) * smoothstep(0.6, 2.4, length(cameraPosition - vP)); a *= 0.62 + 0.38 * noise(vec2(vArm.x * 3.2 + vLook.w * 9.0, along * 1.3 + clock * 0.03)); a *= 0.60 * smoothstep(0.0, 0.25, vP.y); }
          else if (k < 5.5) { a = smoothstep(1.0, 0.2, r) * vTint.a * 0.8; }
          else if (k > 6.5 && k < 7.5) { float e = r * (0.80 + 0.42 * noise(vArm * 2.3 + vLook.w * 31.0)); a = smoothstep(1.0, 0.30, e) * vLook.y * (0.72 + 0.28 * noise(vArm * 6.0 + vLook.w * 17.0)); solid = 3.0; }
          else if (k > 7.5) { if (r > 1.0) discard; a = 1.0; c = k > 8.5 ? c : mix(vec3(1.0, 1.0, 1.0), vec3(0.30, 0.52, 1.0), r * r * r); solid = 1.0; }
          else { float d = max(0.0, 1.0 - r); a = d * d * vTint.a * (0.5 + 0.8 * noise(vArm * 1.6 + vec2(vLook.w * 9.0, -clock * 0.5))); }
          if (k < 1.5) { float l = left(vP, cameraPosition); a *= l; solid *= l; } // candles and lanterns go with whatever stands in front of the hero
          gl_FragColor = vec4(c * a, solid);
          #include <encodings_fragment>
          if (solid < 0.5) gl_FragColor.rgb = c * a; else if (solid > 2.5) gl_FragColor = vec4(sqrt(c) * a, a); else if (solid > 1.5) gl_FragColor = vec4(c * a, a * 0.90); }`,
    }));
    fx.frustumCulled = false; fx.renderOrder = 30; scene.add(fx);

    // ================================================================= how lit a place is, for whoever stands there
    const probe = take('probes'), [PX, PZ] = R.probe.size;
    function litAt(x, y, z) {
      const f = y > 1.9 ? 1 : 0, a = clamp((x - R.origin[0]) / R.probe.gap, 0, PX - 1.001), b = clamp((z - R.origin[1]) / R.probe.gap, 0, PZ - 1.001), i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, out = [0, 0, 0, 0, 0, 0, 0];
      for (const [m, n, w] of [[i, j, (1 - u) * (1 - v)], [i + 1, j, u * (1 - v)], [i, j + 1, (1 - u) * v], [i + 1, j + 1, u * v]]) { const o = 7 * ((f * PZ + n) * PX + m); for (let q = 0; q < 7; q++) out[q] += probe[o + q] * w; } return out;
    }
    /** The light on somebody as a colour for their paint: brighter and warmer by the fire, cooler in the shade, never dark. */
    function tone(to, l, k = 1) { const s = [0, 1, 2].map(q => l[q] + FIRE[q] * l[3] * 1.15), v = Math.max(...s, 1e-4), q = v / (1 + v * 0.42), warm = ease(0.05, 0.5, q), lift = (0.55 + 0.78 * Math.min(1, q * 1.35)) * k; to.setRGB(...s.map((c, i) => lift * ((c / v) * 0.42 + 0.58) * (1 - (1 - warm) * [0.26, 0.17, 0][i]))); }

    // ================================================================= soft shade under everybody's feet
    const MOST = 14, feet = new THREE.BufferGeometry(), feetAt = new Float32Array(MOST * 12), corners = new Float32Array(MOST * 8), tri = []; for (let i = 0; i < MOST; i++) { [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach((q, k) => corners.set(q, (4 * i + k) * 2)); tri.push(4 * i, 4 * i + 2, 4 * i + 1, 4 * i, 4 * i + 3, 4 * i + 2); }
    feet.setAttribute('position', new THREE.BufferAttribute(feetAt, 3).setUsage(THREE.DynamicDrawUsage)); feet.setAttribute('arm', new THREE.BufferAttribute(corners, 2)); feet.setIndex(tri);
    const under = new THREE.Mesh(feet, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexShader: 'attribute vec2 arm; varying vec2 vArm; void main() { vArm = arm; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec2 vArm; void main() { float d = max(0.0, 1.0 - length(vArm)); gl_FragColor = vec4(0.055, 0.024, 0.030, smoothstep(0.0, 0.8, d) * 0.72); }' })); under.frustumCulled = false; under.renderOrder = 20; scene.add(under);
    const foot = (i, x, y, z, w, d = w, slope = 0) => { [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], k) => feetAt.set([x + a * w, y + 0.022 + slope * a * w, z + b * d], (4 * i + k) * 3)); feet.attributes.position.needsUpdate = true; };

    // ================================================================= the locals: pictures painted from the front and the back
    const texture = src => new Promise((ok, no) => new THREE.TextureLoader().load(src, t => { t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; ok(t); }, undefined, () => no(new Error(`no picture at ${src}`))));
    const locals = await Promise.all(R.npcs.map(async (n, i) => {
      const [front, back] = await Promise.all(['front', 'back'].map(side => came(texture(`tavern/people/${n.who}-${side}.webp`), 0.02))), [x, z] = n.at, map = { value: front }, tint = { value: new THREE.Color() }; tone(tint.value, litAt(x, 0, z), 0.95);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(n.tall * n.aspect, n.tall).translate(0, n.tall / 2, 0), new THREE.ShaderMaterial({ alphaToCoverage: true, uniforms: { map, tint, who, shown: { value: 1 } }, vertexShader: 'varying vec2 vUv; varying vec3 vP; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: `uniform sampler2D map; uniform vec3 tint; varying vec2 vUv; varying vec3 vP; ${CUT} void main() { float cover = cut(vP, 1.0) * smoothstep(0.95, 1.75, distance(vP.xz, cameraPosition.xz)); vec4 t = texture2D(map, vUv); if (t.a < 0.45 || cover < 0.05) discard; gl_FragColor = vec4(sRGBToLinear(t).rgb * tint, cover);\n#include <encodings_fragment>\n}` }));
      m.position.set(x, 0.012, z); m.renderOrder = 1; scene.add(m); foot(i + 1, x, 0, z, n.tall * n.aspect * 0.42, n.tall * n.aspect * 0.34); return { ...n, m, map, front, back, face: n.turn * Math.PI / 180, showing: 1, tint: tint.value };
    }));
    /** The pictures turn with the camera and show the side it is on, with a little slack so nobody flickers. */
    function faceCamera() { for (const n of locals) { const yaw = Math.atan2(camera.position.x - n.at[0], camera.position.z - n.at[1]); n.m.rotation.y = yaw; const d = Math.cos(yaw - n.face); if (d * n.showing < -0.06) { n.showing = -n.showing; n.map.value = n.showing > 0 ? n.front : n.back; } } }

    // ================================================================= somebody who walks
    // Whoever is played has ink and a shadow; the others go without, or four of them would cost more than the room.
    // The shadow is the figure once more, pressed flat onto the floor away from the light; the stencil keeps it one even shade.
    const cast = { to: { value: new THREE.Vector3(0, 1, 0) }, ground: { value: 0 }, slope: { value: new THREE.Vector2() }, dark: { value: 0.5 } }, hero = { at: [R.start.at[0], 0, R.start.at[1]] }, want = new THREE.Color(), toLight = new THREE.Vector3(), walkers = new Set();
    function shadowOf(figure) {
      const shadow = new THREE.SkinnedMesh(figure.children.find(c => c.name === 'body').geometry, new THREE.ShaderMaterial({ skinning: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp, uniforms: cast,
        vertexShader: `uniform vec3 to; uniform float ground; uniform vec2 slope; varying float vUp;\n#include <skinning_pars_vertex>\nvoid main() { vec3 transformed = position * 2.0;\n#include <skinbase_vertex>\n#include <skinning_vertex>\nvec4 w = modelMatrix * vec4(transformed, 1.0); float t = max(0.0, (w.y - ground - slope.x * (w.x - slope.y)) / to.y); vUp = t; w.xyz -= to * t; w.y = ground + slope.x * (w.x - slope.y) + 0.024; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: 'uniform float dark; varying float vUp; void main() { gl_FragColor = vec4(0.055, 0.024, 0.040, dark * (1.0 - smoothstep(0.5, 2.6, vUp) * 0.85)); }' }));
      shadow.bindMode = 'detached'; shadow.bind(figure.userData.rig.skeleton, new THREE.Matrix4()); shadow.frustumCulled = false; shadow.renderOrder = 21; return shadow;
    }
    /** A place in the room for somebody: `group` is theirs to fill, `tint` is the colour their paint is to be multiplied by. */
    function walker(slot) {
      const w = { group: new THREE.Group(), tint: null, dir: new THREE.Vector3(0.4, 0.8, 0.2), figure: null, shadow: null, at: [0, 0, 0], fresh: true };
      const no = R.npcs.length + 1 + slot; scene.add(w.group); walkers.add(w);
      /** Stand them there, lit by what is lit there. The one who is played (`main`) is the one everything makes way for. */
      w.set = (at, heading, slope, main, dt) => {
        const [x, y, z] = w.at = at, l = litAt(x, y, z), k = w.fresh ? 1 : 1 - Math.exp(-dt * 6); w.group.position.set(x, y + 0.012, z); if (heading != null) w.group.rotation.y = heading; foot(no, x, y, z, 0.36, 0.36, -slope);
        if (w.tint) { tone(want, l); w.tint.lerp(want, k); w.fresh = false; } w.dir.lerp(toLight.set(l[4], Math.max(l[5], Math.hypot(l[4], l[6]) * 0.62, 0.02), l[6]).normalize(), k);
        if (w.figure) { if (main && !w.shadow) w.group.add(w.shadow = shadowOf(w.figure)); if (w.shadow) w.shadow.visible = main && level.shadow; w.figure.traverse(o => { if (o.name === 'ink') o.visible = main && level.ink; }); }
        if (main) { hero.at = at; cast.to.value.copy(w.dir).normalize(); cast.ground.value = y; cast.slope.value.set(-slope, x); cast.dark.value = 0.30 + 0.28 * Math.min(1, (l[3] + l[0]) * 1.2); }
      };
      w.drop = () => { scene.remove(w.group); walkers.delete(w); foot(no, 0, -50, 0, 0); };
      return w;
    }

    // ================================================================= every picture
    let level = LEVELS[quality]; const frustum = new THREE.Frustum(), sight = new THREE.Matrix4(), [W, D2] = R.size;
    function setQuality(name) { quality = name; level = LEVELS[name]; dust.value = level.dust; size = ''; }
    let size = '', most = 9; function fit() { const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1, s = `${w}x${h}x${level.px}x${most}`; if (s !== size) { size = s; renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, level.px, most)); renderer.setSize(w, h, false); } camera.aspect = w / h; camera.updateProjectionMatrix(); px.value = 0.85 * 2 * Math.tan(camera.fov * Math.PI / 360) / (h * Math.min(1.6, renderer.getPixelRatio())); }
    const E = R.rooms[0].h, RISE = 3.4, roofAt = z => E + (1 - Math.abs(z - D2 / 2) / (D2 / 2)) * RISE, inBox = ([a, b, c, d], x, z, m = 0) => x > a - m && x < c + m && z > b - m && z < d + m;
    /** Which room a place is in; the thickness of a doorway counts as the hall until somebody is through it. */
    const roomAt = (x, z) => SIDE.find(r => r.walk !== false && inBox(r.box, x, z, 0.05))?.key ?? 'hall';
    const doors = Object.fromEntries(SIDE.map(({ key, box, door: d }) => { const a = [d.wall === 'w' ? box[2] : d.lo, d.from ?? 0, d.wall === 'w' ? d.lo : d.wall === 's' ? d.at : box[3]], b = [d.wall === 'w' ? d.at : d.hi, d.top, d.wall === 'w' ? d.hi : d.wall === 's' ? box[1] : d.at]; return [key, new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...b))]; }));
    /** What has to go so that the hero can be seen, and which rooms can be seen at all. */
    function hidden(cam, inn) {
      const { x, y, z } = cam, out = { n: z < 0.45, s: z > D2 - 0.45, w: x < 0.45, e: x > W - 0.45, rn: y > roofAt(z) - 0.5 && z < D2 / 2 + 1.5, rs: y > roofAt(z) - 0.5 && z > D2 / 2 - 1.5, truss: y > E }, see = { hall: true };
      if (inn !== 'hall') for (const k of ['n', 's', 'w', 'e']) out[k] = false;
      for (const { key, box, h, door: d } of SIDE) {
        const beyond = d.wall === 's' ? z > d.at - 0.45 : d.wall === 'n' ? z < d.at + 0.45 : x < d.at + 0.45, mine = inn === key, wall = `${d.wall}-${key}`;
        if (mine) { out[wall] = out[`${key}-door`] = !beyond; out[`${key}-n`] = z < box[1] + 0.12; out[`${key}-s`] = z > box[3] - 0.12; out[`${key}-w`] = x < box[0] + 0.12; out[`${key}-e`] = x > box[2] - 0.12; out[`${key}-top`] = y > h - 0.2; see[key] = true; if (beyond) see.hall = frustum.intersectsBox(doors[key]); }
        else { out[wall] = inn === 'hall' ? out[d.wall] : false; see[key] = !beyond && frustum.intersectsBox(doors[key]); }
      } return { out, see };
    }

    // ================================================================= the few things that move, and what they do when somebody touches them
    const spin = new THREE.Euler(), Q = new THREE.Quaternion(), T1 = new THREE.Matrix4(), T2 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), busy = { stoke: -9, cat: -9, bell: -9, darts: -9 }, thrown = [0, 1, 2].map(() => null); let throws = 0, now_ = 0; const ball = new THREE.Sphere(new THREE.Vector3(), 1.3);
    const pose = (name, [rx, ry, rz], move = [0, 0, 0], size = one) => { const m = poses[name]; if (!m) return; const p = R.movers[name].pivot; T1.compose(new THREE.Vector3(p[0] + move[0], p[1] + move[1], p[2] + move[2]), Q.setFromEuler(spin.set(rx, ry, rz)), size); m.value.multiplyMatrices(T1, T2.makeTranslation(-p[0], -p[1], -p[2])); }, girth = new THREE.Vector3();
    function act(name, from = hero.at) { busy[name] = now_; if (name === 'darts') { const a = Math.random() * 6.283, r = 0.21 * Math.sqrt(Math.random()); thrown[throws % 3] = { from: [from[0] + 0.12, 1.52, from[2] - 0.25], to: [Math.cos(a) * r, Math.sin(a) * r], at: now_ }; throws++; } }
    const STUCK = [[0.07, 0.10], [-0.10, -0.07], [0.03, -0.13]];
    function moveThings(now) {
      now_ = now; const since = k => now - busy[k], pet = ease(0, 0.35, since('cat')) * ease(2.6, 1.7, since('cat')), breath = Math.sin(now * (1.7 + pet * 0.0));
      stoke.value = ease(0, 0.12, since('stoke')) * Math.exp(-Math.max(0, since('stoke') - 0.25) * 1.25) * (since('stoke') < 9 ? 1 : 0);
      pose('cat', [0, 0, 0], [0, 0, 0], girth.set(1 + 0.008 * breath, 1 + 0.030 * breath, 1 + 0.008 * breath)); pose('cathead', [-0.10 * pet, 0.30 * pet * Math.sin(now * 2.4), 0.12 * pet], [0, 0.0025 * breath + 0.055 * pet, 0]);
      const b = since('bell'); pose('bell', [0, 0, b < 3 ? 0.62 * Math.sin(b * 11) * Math.exp(-b * 1.7) : 0]);
      { const t = now * 0.30, row = Math.floor(t) % 6, along = t % 1, back = ease(0.88, 1, along), z = (along < 0.88 ? along / 0.88 : 1 - back) * 0.20 - 0.18, lift = Math.sin(back * Math.PI) * 0.03, jot = along < 0.88 ? 0.006 * Math.sin(now * 23) : 0; pose('quill', [0.10 * Math.sin(now * 11) * (1 - back), 0, 0.10 * Math.sin(now * 6.3)], [0.10 - row * 0.030 + jot, 0.030 - row * 0.009 + lift + jot * 0.6, z]); }
      const board = R.dartboard; thrown.forEach((d, i) => { const [ox, oy] = STUCK[i]; if (!d) return pose(`dart${i}`, [0, 0, 0]); const t = clamp((now - d.at - 0.12) / 0.34, 0, 1), end = [board.at[0] + d.to[0], board.at[1] + d.to[1], board.at[2]], p = d.from.map((v, q) => v + (end[q] - v) * t + (q === 1 ? 0.18 * Math.sin(t * Math.PI) : 0)), shake = t === 1 ? 0.16 * Math.sin((now - d.at) * 60) * Math.exp(-(now - d.at - 0.46) * 9) : 0; pose(`dart${i}`, [shake + (1 - t) * -0.25 + t * 0.12, 0, 0], [p[0] - board.at[0] - ox * 1, p[1] - board.at[1] - oy * 1, p[2] - board.at[2]]); });
      const marga = locals.find(n => n.who === 'barkeep'); if (marga) { const up = b < 2.4 ? ease(0, 0.18, b) * ease(2.4, 1.6, b) : 0; marga.m.scale.set(1 + 0.012 * up, 1 + 0.045 * up + 0.004 * Math.sin(now * 1.6), 1); }
    }
    /** `focus` [x, y, z] is what must not be hidden: whoever is played, or what an open panel is about. */
    function render(dt, now, focus = hero.at, still = false) {
      clock.value = now; moveThings(now); flame.value = (still ? 1 : 1 + 0.085 * Math.sin(now * 7.3) + 0.06 * Math.sin(now * 12.9 + 1) + 0.06 * Math.sin(now * 3.1 + 2)) * (1 + 0.55 * stoke.value); fit(); camera.updateMatrixWorld(); faceCamera(); who.value.set(focus[0], focus[1] + 1.0, focus[2]);
      sight.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(sight); const inn = roomAt(focus[0], focus[2]), { out, see } = hidden(camera.position, inn);
      for (const [k, f] of Object.entries(fades)) { const to = out[k] ? 0 : 1; f.value = still || !dt ? to : f.value + clamp(to - f.value, -dt * 5, dt * 5); }
      PARTS.forEach((k, i) => { fx.material.uniforms.parts.value[i] = see[roomOfPart(k)] ? fades[k]?.value ?? 1 : 0; }); for (const n of locals) n.m.visible = see[n.room ?? 'hall'];
      for (const w of walkers) { ball.center.set(w.at[0], w.at[1] + 1, w.at[2]); w.group.visible = Boolean(see[roomAt(w.at[0], w.at[2])]) && frustum.intersectsSphere(ball); }
      for (const m of meshes) { const u = m.userData; m.visible = see[u.room] && (u.when === 'always' || (u.when === 'inside') === (u.room === inn)) && fades[u.part].value > 0.01 && (u.fine == null || u.fine === level.ink) && frustum.intersectsBox(u.box); }
      renderer.render(scene, camera);
    }
    setQuality(quality); fit(); for (let i = 0; i < MOST; i++) if (i === 0 || i > locals.length) foot(i, 0, -50, 0, 0);
    return { R, renderer, scene, camera, act, roomAt, walker, setQuality, render, locals, texture, get quality() { return quality; }, set ratio(r) { most = r; }, get ratio() { return renderer.getPixelRatio(); } };
  }
  NS.drawHall = create; NS.prepareRoom = prepare;
})();

;
// --- tavern/room.js
/**
 * Everybody in the tavern and the camera on them (D98, D107): the party as 3D
 * figures or, for hired hands, as their board pictures; where they walk and what
 * they do while somebody else is played; and what the camera looks at. `hall.js`
 * draws the room itself, `steps.js` knows where one can walk. It knows nothing
 * about gold or missions: `tavern.js` says who is there and where they go.
 */
(() => {
  const NS = window.Tavern, W = NS.walk, S = NS.steps;
  const WALK = 1.45, RUN = 3.5;
  /** The 3D heroes, by the name a campaign gives their look. */
  const FIGURES = { sera: 'sera-valen-lite', oram: 'brother-oram-lite', ilvane: 'ilvane-quist-lite', nix: 'nix-harrowgate-lite' };
  /** A hired hand's height in metres; the picture's empty edge is allowed for. */
  const TALL = 1.95;
  const facing = (from, to) => Math.atan2(to[0] - from[0], to[1] - from[2]);

  /** `onStep(share)` is told how much of the room has arrived, from 0 to 1. */
  async function create(canvas, { still = false, onStep = () => {} } = {}) {
    const touch = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    const hall = await NS.drawHall(canvas, { quality: touch ? 'medium' : 'high', onStep }), { R, camera } = hall, F = S.read(R);
    const ROOMS = Object.fromEntries(R.rooms.map(r => [r.key, r])), ground = at => (at.length === 3 ? at : [at[0], S.heightAt(F, 0, ...at), at[1]]);
    const SPOTS = [...R.spots, { ...R.rest, tired: true }].map(s => ({ ...s, stand: [s.at[0], S.heightAt(F, s.floor ?? 0, ...s.at), s.at[1]] })), START = ground(R.start.at);

    // -------------------------------------------------------------- the party
    const people = new Map();
    /** Somebody who walks: `model` draws them, everything about where they are is here. */
    function person(m) {
      const taken = new Set([...people.values()].map(p => p.slot)); let slot = 0; while (taken.has(slot)) slot++;
      const body = hall.walker(slot), group = body.group;
      const p = { key: m.key, name: m.name, slot, body, at: [...START], heading: R.start.turn * Math.PI / 180, want: null, way: null, then: null, spot: null, gait: 'idle', tall: 1.8, model: null, ready: Promise.resolve(), act: 0, busy: null, gone: false };
      p.drop = () => { p.gone = true; body.drop(); p.model?.dispose?.(); };
      const figure = FIGURES['figure' in m.look ? m.look.figure : NS.dom.figureOf(m.sprite?.file)], build = figure && window.Board3D.figures?.[figure];
      if (build) {
        const f = build({ pose: 'rest', rim: 0.2 }), rig = f.userData.rig; let playing = '';
        p.ready = f.userData.ready.then(() => {
          if (p.gone) return; group.add(f); body.figure = f; body.tint = f.userData.tint; body.fresh = true;
          p.model = { rig, go(gait) { if (gait !== playing) { rig.play('rest', { gait, fade: playing ? 0.2 : 0 }); playing = gait; } }, act(stance, how) { playing = 'act'; rig.play(stance, how); }, tick: (dt, metres) => rig.tick(dt, metres), dispose() { rig.skeleton.dispose?.(); } }; p.model.go('idle');
        }, err => console.warn('tavern: no figure for', m.name, err.message));
      } else if (m.sprite) {
        const s = m.sprite; p.ready = hall.texture(`art/${s.file}`).then(t => {
          if (p.gone) return;
          const row = s.states?.idle?.row ?? 0, sx = s.frameWidth / t.image.width, sy = s.frameHeight / t.image.height; t.repeat.set(sx, sy); t.offset.set(0, 1 - (row + 1) * sy);
          const h = TALL * 1.12, wide = h * s.frameWidth / s.frameHeight, card = new THREE.Mesh(new THREE.PlaneGeometry(wide, h).translate(0, h * 0.47, 0), new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide })); group.add(card); let stride = 0;
          body.tint = card.material.color; body.fresh = true;
          p.model = { flat: true, go() {}, act() {}, tick(dt, metres) { stride += (metres || 0) * 4.4; card.position.y = Math.abs(Math.sin(stride)) * (metres ? 0.045 : 0); }, face(yaw) { group.rotation.y = yaw; const side = Math.sin(p.heading - yaw); if (Math.abs(side) > 0.15) card.scale.x = side < 0 ? -1 : 1; }, dispose() { t.dispose(); card.geometry.dispose(); card.material.dispose(); } };
        }, err => console.warn('tavern: no picture for', m.name, err.message));
      }
      return p;
    }

    let played = null;
    /** Who is in the tavern, and who the player walks as. Somebody new to the room is put straight in their place. */
    function setParty(party, playing) {
      const spots = W.places(party, SPOTS), keys = new Set(party.map(m => m.key));
      for (const [k, p] of people) if (!keys.has(k)) { p.drop(); people.delete(k); }
      for (const m of party) {
        const fresh = !people.has(m.key); if (fresh) people.set(m.key, person(m));
        const p = people.get(m.key), spot = SPOTS.find(s => s.key === spots[m.key]); p.spot = spot;
        if (m.key === playing) { if (fresh && played != null && spot) p.at = [...spot.stand]; if (played !== m.key) stop(p); continue; }
        if (!spot) continue;
        // Back to what they were doing: on foot when there is a way, at once when there is not.
        if (fresh || Math.hypot(...p.at.map((v, i) => v - spot.stand[i])) > 0.05) { const way = fresh ? null : S.path(F, p.at, spot.stand); if (way) { p.way = way; p.then = null; } else settle(p); }
      }
      if (played !== playing) basis = null;
      played = playing;
    }
    function settle(p) { p.way = null; p.at = [...p.spot.stand]; p.heading = p.want = facing(p.at, p.spot.look); }
    function stop(p) { p.way = null; p.then = null; p.busy = null; }

    /** A throw at the board: by whoever is at it while they wait, or by the player. */
    function throwDart(p) {
      const g = window.Board3D.rig?.GAITS?.bolt; if (!g || !p.model?.rig) { hall.act('darts', p.at); return; }
      p.model.act('cast', { gait: 'bolt', fade: 0.25 }); p.busy = { left: g.seconds, hit: g.hit };
    }

    // ----------------------------------------------------------------- moving
    let view = { ...R.camera }, asked = { x: 0, y: 0, push: 0 }, arrived = null, basis = null;
    /** Up or down the stair: how much it falls for each step along it. */
    const slopeAt = ([x, y, z]) => (x > F.stair.top && x < F.stair.foot && z < F.stair.z[1] && y > 0.02 && y < F.gallery.y - 0.02 ? F.gallery.y / (F.stair.foot - F.stair.top) : 0);
    function advance(p, dt) {
      const from = p.at, mine = p.key === played; let metres = 0, gait = 'idle';
      if (mine && asked.push > 0) {
        p.way = null; arrived = null; const fast = asked.push > 0.78, speed = fast ? RUN : WALK * (0.5 + 0.5 * asked.push / 0.78), [dx, dz] = W.onFloor(asked, basis ?? view.yaw);
        p.at = S.step(F, from, dx * speed * dt, dz * speed * dt); metres = Math.hypot(p.at[0] - from[0], p.at[2] - from[2]); p.want = Math.atan2(dx, dz); gait = metres > speed * dt * 0.2 ? (fast ? 'run' : 'walk') : 'idle';
      } else if (p.way) {
        let left = 0, a = from; for (const q of p.way) { left += Math.hypot(q[0] - a[0], q[2] - a[2]); a = q; }
        const fast = mine && left > 1.6; let go = (fast ? RUN : WALK) * dt; gait = fast ? 'run' : 'walk';
        while (go > 0 && p.way.length) {
          const [x, , z] = p.way[0], d = Math.hypot(x - p.at[0], z - p.at[2]), k = d <= go ? 1 : go / d; if (d > 1e-4) p.want = facing(p.at, [x, z]);
          const to = [p.at[0] + (x - p.at[0]) * k, p.at[2] + (z - p.at[2]) * k]; p.at = [to[0], S.heightAt(F, Math.max(0, S.under(F, to[0], p.at[1], to[1], 0.6)), ...to), to[1]]; go -= d; if (k === 1) p.way.shift();
        }
        metres = Math.hypot(p.at[0] - from[0], p.at[2] - from[2]);
        if (!p.way.length) { p.way = null; const then = p.then; p.then = null; if (mine) { const f = arrived; arrived = null; if (then) p.want = facing(p.at, then); f?.(); } else if (p.spot) p.want = facing(p.at, p.spot.look); }
      }
      if (p.want != null) { const d = W.turnBy(p.heading, p.want), most = (gait === 'idle' ? 5 : 12) * dt; p.heading += Math.abs(d) <= most ? d : Math.sign(d) * most; }
      if (!mine && gait === 'idle' && p.spot?.key === 'darts' && !p.busy && !still) { if (!p.act) p.act = 2 + Math.random() * 3; else if ((p.act -= dt) <= 0) { p.act = 0; throwDart(p); } }
      if (p.busy) { p.busy.left -= dt; p.busy.hit -= dt; if (p.busy.hit <= 0 && !p.busy.thrown) { p.busy.thrown = true; hall.act('darts', p.at); } if (p.busy.left <= 0 || gait !== 'idle') p.busy = null; }
      if (p.model) { if (!p.busy) p.model.go(gait); p.model.tick(dt, gait === 'idle' ? null : metres); if (p.model.flat) p.model.face(shot.yaw); }
      p.body.set(p.at, p.model?.flat ? null : p.heading, slopeAt(p.at), mine, dt);
    }

    // ----------------------------------------------------------------- camera
    // What it shows: the player's own view or, beside an open panel, whoever it is about. It glides from one to the
    // other. A side room is looked into from its doorway: the camera swings round gently, comes closer, and goes back after.
    const eye = [...START], shot = { at: [eye[0], eye[1] + 1.3, eye[2]], yaw: view.yaw, pitch: view.pitch, far: view.far, fov: 38, slide: [0, 0] };
    let beside = null, box = null, glide = 0, inside = 'hall', aim = null, wide = view.far, ratio = 9, slow = 0, shown = 0;
    const lens = () => (canvas.clientWidth < canvas.clientHeight ? 50 : 38);
    function enter(name) {
      if (name === inside) return; inside = name; const v = ROOMS[name].view;
      aim = name === 'hall' ? { far: wide } : { ...v, far: Math.min(v.far, wide) }; if (asked.push && basis == null) basis = view.yaw;
      if (still) { view = { ...view, ...aim }; aim = null; }
    }
    function swing(dt) {
      if (!aim) return; const k = 1 - Math.exp(-dt * 3.6); let left = 0;
      for (const q of Object.keys(aim)) { const d = q === 'yaw' ? W.turnBy(view.yaw, aim.yaw) : aim[q] - view[q]; view = { ...view, [q]: view[q] + d * k }; left += Math.abs(d); }
      if (left < 0.02) aim = null;
    }
    function frameShot(dt) {
      const all = box ?? { w: 1, h: 1, top: 0, right: 0, bottom: 0 }, to = beside ? W.besideCamera(beside, all, ROOMS[beside.room ?? 'hall'].box) : { at: [eye[0], eye[1] + 1.3, eye[2]], yaw: view.yaw, pitch: view.pitch, far: view.far, fov: lens() };
      glide = Math.max(0, glide - dt / 0.8);
      const k = still || !shown || !glide ? 1 : 1 - Math.exp(-dt * (6 + (1 - glide) * 24)), slide = W.slideFor(all);
      for (const i of [0, 1, 2]) shot.at[i] += (to.at[i] - shot.at[i]) * k;
      for (const i of [0, 1]) shot.slide[i] += (slide[i] - shot.slide[i]) * k;
      shot.yaw += W.turnBy(shot.yaw, to.yaw) * k; for (const q of ['pitch', 'far', 'fov']) shot[q] += (to[q] - shot[q]) * k;
      const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1, c = W.cameraAt(shot, shot.at, w / h);
      camera.fov = shot.fov; camera.aspect = w / h; camera.setViewOffset(w, h, shot.slide[0], shot.slide[1], w, h);
      camera.position.set(c[0], Math.max(shot.at[1] - 1.05, c[1]), c[2]); camera.lookAt(...shot.at);
    }

    // ---------------------------------------------------------------- drawing
    function frame(dt, now) {
      if (!asked.push) basis = null;
      for (const p of people.values()) advance(p, dt);
      const me = people.get(played); if (me) { const k = shown ? 1 - Math.exp(-dt * 7) : 1; for (const i of [0, 1, 2]) eye[i] += (me.at[i] - eye[i]) * k; enter(hall.roomAt(me.at[0], me.at[2])); }
      swing(dt); frameShot(dt);
      // Beside a panel, what makes way is what hides the place in front of the counter, not the counter.
      hall.render(dt, now / 1000, beside ? [0, null, 1].map(i => (i == null ? 0 : beside.look[i] * 0.35 + beside.at[i] * 0.65)) : me?.at, still); shown++;
      // A slow device draws fewer pixels rather than fewer frames, and in the end no ink.
      if (shown > 30) { slow = slow * 0.95 + dt * 0.05; if (slow > 0.03) { const now_ = hall.ratio; if (now_ > 1) hall.ratio = ratio = Math.max(1, now_ - 0.25); else if (hall.quality !== 'low') hall.setQuality('low'); slow = 0.016; } }
    }
    let raf = 0, last = 0, onFrame = null, idleRate = false, drawn = 0;
    function loop(t) {
      raf = requestAnimationFrame(loop); if (document.hidden) { last = t; return; }
      if (idleRate && !glide && !people.get(played)?.way && t - drawn < 90) return; drawn = t;
      const dt = Math.min(idleRate ? 0.1 : 0.05, (t - last) / 1000 || 0); last = t; frame(dt, t); onFrame?.();
    }
    const spot = new THREE.Vector3(), ray = new THREE.Raycaster(), level = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const project = (x, y, z) => { spot.set(x, y, z).project(camera); return { x: (spot.x * 0.5 + 0.5) * canvas.clientWidth, y: (-spot.y * 0.5 + 0.5) * canvas.clientHeight, ahead: spot.z < 1 }; };

    return {
      stations: R.stations, things: R.things, locals: hall.locals, people, info: hall.renderer.info, setParty, project, hall,
      /** Settles when everybody in the party can be seen, or cannot be. */
      settled: () => Promise.all([...people.values()].map(p => p.ready)),
      get view() { return view; }, set view(v) { view = v; aim = basis = null; if (inside === 'hall') wide = v.far; }, get played() { return people.get(played) ?? null; }, get ratio() { return hall.ratio; },
      /** Look the way the room is meant to be seen. */
      home() { aim = { ...ROOMS[inside].view }; if (inside === 'hall') wide = aim.far; },
      set onFrame(f) { onFrame = f; },
      /**
       * Show `it` (a station) in what is left free of the screen, or with null
       * the player's own view. `edges` is how much is covered at each edge.
       */
      show(it, edges) { beside = it; box = { w: canvas.clientWidth || 1, h: canvas.clientHeight || 1, ...edges }; glide = 1; },
      /** Draw rarely, while a panel is open and nothing in the room is on its way anywhere. */
      set quiet(q) { idleRate = q; if (!q) slow = 0.016; },
      /** What the stick or the keys ask for this moment. */
      push(v) { asked = v; },
      /** Walk the player to a place ([x, z] on the ground, or [x, y, z]), then do something. False when there is no way. */
      walkTo(at, look, then) { const p = people.get(played), [x, y, z] = ground(at), to = S.nearestOpen(F, y > F.gallery.y - 0.3 ? 1 : 0, x, z), way = p && to && S.path(F, p.at, to); if (!way) return false; p.way = way; p.then = look; arrived = then ?? null; return true; },
      turnTo(x, z) { const p = people.get(played); if (p) p.want = facing(p.at, [x, z]); },
      /** One of the small things to do: the fire, the cat, the bell, the darts. */
      act(key) { const p = people.get(played); if (key === 'darts' && p) { p.way = null; throwDart(p); } else hall.act(key); },
      /** The place to stand under a point of the screen: on the gallery when that is what is seen there, else on the ground. */
      floorAt(x, y) {
        ray.setFromCamera(new THREE.Vector2(x / canvas.clientWidth * 2 - 1, 1 - y / canvas.clientHeight * 2), camera); const hit = h => { level.constant = -h; return ray.ray.intersectPlane(level, new THREE.Vector3()); }, { gallery: g } = F;
        if (camera.position.y > g.y) { const p = hit(g.y); if (p && p.x > g.x[0] && p.x < g.x[1] && p.z > g.z[0] && p.z < g.z[1]) return S.nearestOpen(F, 1, p.x, p.z); }
        const p = hit(0); return p && S.nearestOpen(F, 0, p.x, p.z);
      },
      start() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }, stop() { cancelAnimationFrame(raf); raf = 0; },
      /** One frame by hand, for a check in a hidden window. */
      draw(dt = 0.016) { frame(dt, performance.now()); onFrame?.(); },
      dispose() { this.stop(); for (const p of people.values()) p.drop(); people.clear(); hall.renderer.dispose(); },
    };
  }

  NS.createRoom = create;
})();

;
// --- tavern/lineup.js
/**
 * The party standing side by side on the party screen (D99): the four as their 3D figures, holding the
 * weapon they were given, and anybody else as their full board picture. One canvas behind all the places,
 * so a phone keeps one drawing context for it.
 *
 *   const line = Tavern.lineup(canvas, { places: 4, still, waiting(i, yes) {} })   null without WebGL
 *   line.show([{ id, file, sprite, weapon } | null, ...], chosen)
 *
 * It stops and frees itself once its canvas is no longer on the screen.
 */
(() => {
  const NS = window.Tavern;
  /** World units: the board's squares, in which Sera stands 1.28 tall. */
  const SQUARES = 1.28 / 1.75, FOV = 20, TALLEST = 1.72, NARROWEST = 0.6;
  /** How long a hero's figure may take before their painted picture stands in for it, in milliseconds. */
  const PATIENCE = 4000;

  function lineup(canvas, { places = 4, still = false, waiting = () => {} } = {}) {
    let renderer; try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { return null; }
    renderer.outputEncoding = THREE.sRGBEncoding; renderer.setClearColor(0, 0);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 60), spots = Array.from({ length: places }, () => null);
    const { canvasTexture } = window.Board3D.sculpt, disc = stops => canvasTexture(128, 128, g => { const s = g.createRadialGradient(64, 64, 0, 64, 64, 63); for (const [t, c] of stops) s.addColorStop(t, c); g.fillStyle = s; g.fillRect(0, 0, 128, 128); });
    const flat = (map, size, y) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 0.8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false })); m.position.y = y; return m; };
    const dark = disc([[0, 'rgba(12,6,3,.85)'], [0.5, 'rgba(12,6,3,.5)'], [1, 'rgba(12,6,3,0)']]), gold = disc([[0, 'rgba(255,190,96,.55)'], [0.55, 'rgba(255,176,80,.26)'], [1, 'rgba(255,160,60,0)']]);
    const glow = flat(gold, 1.5, 0.002); scene.add(glow);
    let chosen = 0, raf = 0, last = 0, seen = false, gone = false, across = 1;

    /** Somebody's board picture on a card, sized as it is in the tavern. */
    function card(sprite, done) {
      const group = new THREE.Group(); let mesh = null, over = false;
      new THREE.TextureLoader().load(`art/${sprite.file}`, t => {
        if (over) { t.dispose(); return; } t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
        const row = sprite.states?.idle?.row ?? 0, sx = sprite.frameWidth / t.image.width, sy = sprite.frameHeight / t.image.height, tall = 2.18 * SQUARES; t.repeat.set(sx, sy); t.offset.set(0, 1 - (row + 1) * sy);
        mesh = new THREE.Mesh(new THREE.PlaneGeometry(tall * sprite.frameWidth / sprite.frameHeight, tall).translate(0, tall * 0.47, 0), new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.3 })); mesh.renderOrder = 2; group.add(mesh); done();
      }, undefined, done);
      return { group, update() {}, wield() {}, dispose() { over = true; if (mesh) { mesh.geometry.dispose(); mesh.material.map.dispose(); mesh.material.dispose(); } } };
    }
    function put(i, who) {
      const was = spots[i]; if (was && who && was.id === who.id) { if (who.weapon !== was.weapon) { was.weapon = who.weapon; was.model.wield(who.weapon); } return; }
      if (was) { scene.remove(was.group); was.model.dispose(); was.standIn?.(false); spots[i] = null; }
      waiting(i, Boolean(who)); if (!who) return;
      const group = new THREE.Group(), here = { id: who.id, weapon: who.weapon, group, model: null, step: i === chosen ? 1 : 0, standIn: null }, shown = () => { if (spots[i] === here) waiting(i, false); };
      // On a slow line their painted picture stands there until the figure has come, and stays if it never does.
      if (who.file && who.sprite) { let pic = null; const timer = setTimeout(() => here.standIn(true), PATIENCE); here.standIn = on => { clearTimeout(timer); if (on && !pic && spots[i] === here) { pic = card(who.sprite, shown); group.add(pic.group); } else if (!on && pic) { group.remove(pic.group); pic.dispose(); pic = null; } }; }
      const done = () => { if (spots[i] !== here) return; const came = !who.file || here.model?.ready; if (!came && here.standIn) here.standIn(true); else { here.standIn?.(false); shown(); } };
      spots[i] = here; group.add(flat(dark, 0.95, 0.004)); scene.add(group);
      const F = window.Board3D.boardFigures; here.model = (who.file && F?.make(who.file, { weapon: who.weapon, still, onReady: done })) || (who.sprite ? card(who.sprite, done) : null);
      if (!here.model) { here.standIn?.(false); here.model = { group: new THREE.Group(), update() {}, wield() {}, dispose() {} }; done(); }
      here.model.face?.(0.12, 1, true); group.add(here.model.group);
    }

    function place() {
      const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1, size = renderer.getSize(new THREE.Vector2()), ratio = Math.min(2, window.devicePixelRatio || 1);
      if (size.x !== w || size.y !== h || renderer.getPixelRatio() !== ratio) { renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); }
      // Tall enough for a raised staff, wide enough that each stands over their own name, and low enough
      // to show the feet of whoever has stepped forward.
      const high = Math.max(TALLEST, places * NARROWEST * h / w), away = high / 2 / Math.tan(FOV * Math.PI / 360), middle = high * 0.355;
      camera.aspect = w / h; camera.updateProjectionMatrix(); camera.position.set(0, middle + away * 0.1, away); camera.lookAt(0, middle, 0); across = high * camera.aspect;
      return away;
    }
    function draw(dt) {
      // The canvas reaches past the places at both sides, so that a sword held out is not cut off.
      const away = place(), wide = canvas.clientWidth || 1, row = canvas.nextElementSibling, out = row ? Math.max(0, row.offsetLeft - canvas.offsetLeft) : 0;
      spots.forEach((s, i) => {
        if (!s) return; const to = i === chosen ? 1 : 0; s.step += (to - s.step) * (still ? 1 : 1 - Math.exp(-dt * 9));
        // Whoever is chosen comes a step forward; the nearer they are, the less they have to stand aside.
        const z = s.step * 0.45, x = ((i + 0.5) / places - 0.5) * (1 - 2 * out / wide) * across * (away - z) / away; s.group.position.set(x, 0, z); s.model.update(dt);
      });
      const s = spots[chosen]; glow.visible = Boolean(s); if (s) { glow.position.x = s.group.position.x; glow.position.z = s.group.position.z; glow.material.opacity = s.step; }
      renderer.render(scene, camera);
    }
    function dispose() { if (gone) return; gone = true; cancelAnimationFrame(raf); spots.forEach((s, i) => { if (s) { s.model.dispose(); s.standIn?.(false); } spots[i] = null; }); renderer.dispose(); renderer.forceContextLoss(); }
    function loop(t) {
      if (canvas.offsetParent) seen = true; else if (seen || !canvas.isConnected) { dispose(); return; }
      raf = requestAnimationFrame(loop); if (document.hidden) { last = t; return; }
      const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t; draw(dt);
    }
    raf = requestAnimationFrame(loop);
    return { show(people, at) { if (gone) return; chosen = at; people.forEach((p, i) => put(i, p)); }, draw, dispose, get spots() { return spots; }, get gone() { return gone; } };
  }
  NS.lineup = lineup;
})();

;
// --- tavern/tavern.js
/**
 * Being in the tavern (D98): the stick and the buttons on a phone, the keys and
 * the mouse on a computer, what is close enough to use, and what people say.
 * `room.js` draws; `screens.js` owns the campaign and is told, through `on`,
 * when somebody wants to use something.
 *
 *   move    stick, or W A S D / arrows (Shift walks), or tap where to go
 *   look    drag the room; pinch, wheel, + and - come nearer
 *   use     the gold button, or E; Q or the faces at the top change hero
 *   go      the bar at the bottom walks over and opens the panel at once (D105)
 */
(() => {
  const NS = window.Tavern, W = NS.walk, S = NS.steps, { h, fill, icon, face, first } = NS.dom;
  const reduced = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const NAMES = { bard: 'The bard', 'seated-patron': 'The regular', 'quiet-stranger': 'The stranger' };
  /** Half the width of what can be used from any side. */
  const ROUND = { party: 0.9 };
  /** Half the width of a thing, where it starts and how high it goes, for a tap anywhere on it. */
  const SIZE = { barkeep: [0.45, 0, 2], merchant: [0.45, 0, 2], board: [1, 0.8, 2.3], party: [0.95, 0, 1.2], door: [0.65, 0, 2.3], loadout: [1.6, 0, 2.3], library: [0.7, 0, 1.5], stoke: [0.7, 0, 1.3], cat: [0.3, 0.3, 0.7], darts: [0.35, 1.3, 2], bell: [0.2, 1, 1.5], keepsake: [0.7, 0.9, 2] };
  /** How high over the small things their name hangs. */
  const UP = { stoke: 1.45, cat: 0.95, darts: 2.05, bell: 1.6, keepsake: 2 };
  /** The bar: what it opens, what it is called and its picture. The gold button says the same word. */
  const BAR = [['board', 'Jobs', 'board'], ['barkeep', 'Marga', 'mug'], ['merchant', 'Shop', 'bag'], ['party', 'Party', 'party']];
  const WORD = { ...Object.fromEntries(BAR.map(([key, word]) => [key, word])), door: 'Leave', loadout: 'Gear', library: 'Spells', stoke: 'Stoke', cat: 'Pet', darts: 'Throw', bell: 'Ring', keepsake: 'Look' };

  function open(root, on) {
    const canvas = h('canvas', { class: 'tv-canvas', 'aria-label': 'The tavern. Move with W A S D or the stick, turn the view by dragging.' });
    const marks = h('div', { class: 'tv-marks' }), chips = h('div', { class: 'tv-chips', role: 'group', 'aria-label': 'Party: choose who to walk around as' }), purse = h('div', { class: 'tv-purse' });
    const said = h('div', { class: 'tv-said', role: 'status', hidden: true }), knob = h('i'), pad = h('div', { class: 'tv-stick', 'aria-hidden': 'true' }, knob), zone = h('div', { class: 'tv-zone', 'aria-hidden': 'true' }, pad);
    const use = h('button', { class: 'tv-use', type: 'button', hidden: true, onclick: () => act() });
    const menu = h('button', { class: 'tv-menu', type: 'button', 'aria-label': 'Menu', onclick: () => on.use('menu') }, icon('menu'));
    const dock = Object.fromEntries(BAR.map(([key, word, pic]) => [key, h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => go(key) }, icon(pic), h('span', {}, word), h('i', { class: 'tv-dot', hidden: true }))])), low = h('nav', { class: 'tv-dock', 'aria-label': 'The tavern' }, Object.values(dock));
    const list = h('div', { class: 'tv-list', hidden: true });
    const bar = h('i'), loading = h('div', { class: 'tv-loading', role: 'status' }, h('img', { src: 'tavern/people/barkeep-front.webp', alt: '' }), h('b', {}, 'The Halftusk Tavern'), h('span', {}, 'Lighting the lamps…'), h('div', { class: 'tv-bar' }, bar));
    const step = share => { bar.style.transform = `scaleX(${Math.min(1, share)})`; };
    fill(root, canvas, marks, list, h('div', { class: 'tv-top' }, chips, purse, menu), said, zone, use, low, loading);
    /** Up until there is a room to see. Nothing in the tavern can be used behind it. */
    const opened = () => { loading.classList.add('done'); setTimeout(() => loading.remove(), reduced() ? 0 : 450); };

    let room = null, C = null, lines = {}, looked = 0, target = null, paused = true, gone = false, sayTimer = 0;
    const held = new Set(); let stick = { x: 0, y: 0, push: 0 }, tags = [], panelOf = null;
    const pickLine = who => { const all = who?.idle ?? []; return all.length ? all[Math.floor(Math.random() * all.length)] : null; };

    // ------------------------------------------------------------ in reach
    function things() {
      if (!room) return [];
      const out = room.stations.map(s => ({ ...s, kind: 'station', round: ROUND[s.key] }));
      for (const t of room.things) out.push({ ...t, kind: 'thing', name: t.label, up: UP[t.key] });
      for (const n of room.locals) if (NAMES[n.who]) out.push({ kind: 'local', key: n.who, name: NAMES[n.who], at: n.at, look: n.at, reach: 1.25, tall: n.tall });
      for (const p of room.people.values()) if (p !== room.played) { const at = [p.at[0], p.at[2]]; out.push({ kind: 'person', key: p.key, name: p.name, at, look: at, y: p.at[1], reach: 1.15, tall: 1.8 }); }
      return out;
    }
    const fixed = t => t.kind === 'station' || t.kind === 'thing';
    const labelOf = t => (fixed(t) ? t.label : t.kind === 'local' ? `Listen to ${t.name.replace('The', 'the')}` : `Play as ${first(t.name)}`);
    const wordOf = t => (fixed(t) ? WORD[t.key] : t.kind === 'local' ? 'Listen' : labelOf(t));
    /** The bar: walk over there, and open it without waiting for the walk. Pressed again, it closes. */
    function go(key) {
      if (panelOf === key) { on.leave(); return; }
      const t = room?.stations.find(s => s.key === key);
      if (t && S.away(t, room.played.at) > t.reach) room.walkTo(t.at, t.look); else if (t) room.turnTo(...t.look);
      on.use(key);
    }
    function act(t = target) {
      if (paused || !t) return;
      // At their alcove they turn round, so that a change of gear can be seen.
      if (t.key === 'loadout') room.turnTo(t.at[0], t.at[1] - 3); else if (t.look) room.turnTo(...t.look);
      if (t.kind === 'station') on.use(t.key);
      else if (t.kind === 'thing') { room.act(t.key); if (t.lines) say('On the shelf', t.lines[looked++ % t.lines.length]); }
      else if (t.kind === 'local') { const line = pickLine(lines[t.key]); if (line) say(t.name, line); }
      else change(t.key);
    }
    /** Somebody else in the party takes over from where they are standing. */
    function change(key) {
      if (!C || key === C.playing) return;
      const m = C.roster.find(x => x.key === key);
      if (m && m.look.sprite) { const line = pickLine({ idle: m.fatigue >= 3 ? lines.hire?.tired : lines.hire?.idle }); if (line && Math.random() < 0.5) say(m.name, line); }
      on.play(key);
    }
    /** What the bar and the faces cover when nothing is open. */
    const atRest = () => ({ top: 60, right: 0, bottom: low.offsetHeight });
    const next = () => { if (!C || paused) return; const i = C.party.indexOf(C.playing); change(C.party[(i + 1) % C.party.length]); };

    function say(who, text) {
      fill(said, h('b', {}, who), h('span', {}, text)); said.hidden = false;
      clearTimeout(sayTimer); sayTimer = setTimeout(() => { said.hidden = true; }, 2200 + text.length * 55);
    }

    // ------------------------------------------------------------ each frame
    function frame() {
      const me = room.played; if (!me) return;
      if (!paused) {
        const keys = window.Board3D?.cameraMath?.panVector(held);
        room.push(stick.push ? stick : keys ? { ...keys, push: held.has('shift') ? 0.6 : 1 } : { x: 0, y: 0, push: 0 });
      }
      const all = things(), near = S.nearby(all, me.at);
      if (near?.key !== target?.key) { target = near; use.hidden = !near; if (near) { use.textContent = wordOf(near); use.setAttribute('aria-label', labelOf(near)); } }
      // A name over whatever can be used; the one in reach stands out.
      if (tags.length !== all.length) { tags = all.map(() => h('div', { class: 'tv-mark' })); fill(marks, ...tags); }
      all.forEach((t, i) => {
        const tag = tags[i], up = fixed(t) ? t.up : (t.y ?? 0) + t.tall + 0.18, at = fixed(t) ? t.look : t.at;
        const p = room.project(at[0], up, at[1]), d = Math.hypot(at[0] - me.at[0], at[1] - me.at[2], (t.y ?? 0) - me.at[1]), on = t.key === target?.key;
        const show = !paused && p.ahead && (on || (t.kind === 'thing' ? false : t.kind === 'station' ? d < (t.room ? 4.5 : 9) : d < 2.6));
        tag.style.display = show ? '' : 'none'; if (!show) return;
        if (tag.textContent !== t.name) tag.textContent = t.name; tag.classList.toggle('near', on);
        const half = tag.offsetWidth / 2 + 6, x = Math.min(Math.max(p.x, half), root.clientWidth - half); // a name stays whole at the edge of the screen
        tag.style.transform = `translate(${(p.x < -20 || p.x > root.clientWidth + 20 ? p.x : x).toFixed(1)}px, ${(p.y > 0 ? Math.max(p.y, 88) : p.y).toFixed(1)}px) translate(-50%, -100%)`; tag.style.opacity = on ? 1 : t.kind === 'station' ? Math.max(0.45, 1 - d / 11) : 0.75;
      });
    }

    // --------------------------------------------------------------- the stick
    let stickId = null, middle = [0, 0]; const REACH = 52;
    const letGo = () => { stickId = null; stick = { x: 0, y: 0, push: 0 }; pad.classList.remove('on'); pad.style.transform = knob.style.transform = ''; };
    zone.addEventListener('pointerdown', e => { if (paused || stickId != null) return; stickId = e.pointerId; zone.setPointerCapture(e.pointerId); const r = zone.getBoundingClientRect(), b = pad.getBoundingClientRect(); middle = [e.clientX, e.clientY]; pad.classList.add('on'); pad.style.transform = `translate(${e.clientX - (b.left + b.width / 2)}px, ${e.clientY - (b.top + b.height / 2)}px)`; e.preventDefault(); void r; });
    zone.addEventListener('pointermove', e => { if (e.pointerId !== stickId) return; stick = W.stick(e.clientX - middle[0], e.clientY - middle[1], REACH); knob.style.transform = `translate(${stick.knob[0]}px, ${stick.knob[1]}px)`; });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(t, e => { if (e.pointerId === stickId) letGo(); });

    // ------------------------------------------------- looking, and tapping to go
    const fingers = new Map(); let gap = 0, tap = null;
    canvas.addEventListener('pointerdown', e => { if (paused) { on.leave(); return; } canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); gap = 0; tap = fingers.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; });
    canvas.addEventListener('pointermove', e => {
      if (e.pointerType === 'mouse' && !e.buttons && room && !paused) canvas.style.cursor = thingAt(e.clientX, e.clientY) ? 'pointer' : '';
      const was = fingers.get(e.pointerId); if (!was || !room) return; fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 9) tap = null;
      if (tap) return;
      if (fingers.size === 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) room.view = W.zoomCamera(room.view, d / gap); gap = d; }
      if (fingers.size === 1 || fingers.size === 2) { const k = fingers.size === 2 ? 0.5 : 1; room.view = W.turnCamera(room.view, (e.clientX - was[0]) * k, (e.clientY - was[1]) * k); }
    });
    canvas.addEventListener('pointerup', e => { const t = tap; fingers.delete(e.pointerId); gap = 0; tap = null; if (t && performance.now() - t.t < 450 && !paused) tapped(e.clientX, e.clientY); });
    canvas.addEventListener('pointercancel', e => { fingers.delete(e.pointerId); gap = 0; tap = null; });
    canvas.addEventListener('wheel', e => { e.preventDefault(); if (room && !paused) room.view = W.zoomCamera(room.view, Math.exp(-e.deltaY * 0.0012)); }, { passive: false });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    /** What is under a point: anywhere on a person or a thing, or on its name; the nearest one when two overlap. */
    function thingAt(x, y) {
      let best = null, d = Infinity;
      things().forEach((t, i) => {
        const at = fixed(t) ? t.look : t.at, [wide, low, high] = fixed(t) ? SIZE[t.key] : [0.42, 0, t.tall], up = t.y ?? 0; if (S.away(t, room.played.at) > (t.room ? 5 : 99)) return;
        const foot = room.project(at[0], up + low, at[1]), head = room.project(at[0], up + high, at[1]); if (!foot.ahead || !head.ahead) return;
        const half = Math.max(22, Math.abs(foot.y - head.y) / (high - low) * wide), mid = (foot.x + head.x) / 2;
        let hit = Math.abs(x - mid) <= half && y >= Math.min(head.y, foot.y - 44) - 6 && y <= foot.y + 6;
        const tag = tags[i]; if (!hit && tag && tag.style.display !== 'none') { const r = tag.getBoundingClientRect(); hit = x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 8 && y <= r.bottom + 8; }
        // Lower on the screen is nearer to the viewer.
        const e = -foot.y; if (hit && e < d) { d = e; best = t; }
      });
      return best;
    }
    /** A tap on somebody or something goes there and uses it; a tap on the floor just goes. */
    function tapped(x, y) {
      const best = thingAt(x, y);
      if (best) {
        const me = room.played.at, away = Math.hypot(best.at[0] - me[0], best.at[1] - me[2]) || 1;
        if (S.away(best, me) <= best.reach) { act(best); return; }
        // Stop a step short of a person, and in front of a thing.
        const to = fixed(best) ? best.at : [best.at[0] + (me[0] - best.at[0]) / away * 0.85, best.y ?? 0, best.at[1] + (me[2] - best.at[1]) / away * 0.85];
        if (room.walkTo(to, best.look, () => act(things().find(t => t.key === best.key)))) return;
      }
      const at = room.floorAt(x, y); if (at) room.walkTo(at);
    }

    // ---------------------------------------------------------------- the keys
    const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');
    function keydown(e) {
      if (paused || typing() || !loading.classList.contains('done') || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (window.Board3D?.cameraMath?.panKeyFor(k) || k === 'shift') { held.add(k); if (k !== 'shift') e.preventDefault(); } else if ((k === 'e' || k === 'enter') && !e.repeat && !(k === 'enter' && document.activeElement?.tagName === 'BUTTON')) { e.preventDefault(); act(); } else if (k === 'q' && !e.repeat) next();
      else if (k === '+' || k === '=') { if (room) room.view = W.zoomCamera(room.view, 1.15); } else if (k === '-') { if (room) room.view = W.zoomCamera(room.view, 1 / 1.15); } else if (k === 'home') { room?.home(); } else if (k === '[' || k === ']') { if (room) room.view = { ...room.view, yaw: room.view.yaw + (k === '[' ? -1 : 1) * Math.PI / 8 }; }
    }
    const keyup = e => held.delete(e.key.toLowerCase()), drop = () => { held.clear(); letGo(); };
    const fit = () => { if (!panelOf) room?.show(null, atRest()); };
    window.addEventListener('resize', fit); document.addEventListener('keydown', keydown); document.addEventListener('keyup', keyup); window.addEventListener('blur', drop);

    // -------------------------------------------------------------- the campaign
    function update(c) {
      C = c;
      const party = c.party.map(k => c.roster.find(m => m.key === k));
      fill(chips, ...party.map(m => h('button', { class: 'tv-chip', type: 'button', 'aria-pressed': String(m.key === c.playing), title: m.name, 'aria-label': `${m.name}${m.fatigue ? `, tired ${m.fatigue} of ${m.gone}` : ''}${(m.owed.length || m.undecided) ? ', has a new level' : ''}`, onclick: () => { change(m.key); on.face(m.key); } },
        face(m), h('span', { class: 'tv-rest' }, h('i', { class: m.fatigue >= 4 ? 'a-bad' : m.fatigue ? 'a-low' : '', style: `width:${Math.round(100 * (m.gone - m.fatigue) / m.gone)}%` })), (m.owed.length || m.undecided) ? h('em', {}, '↑') : null)));
      purse.textContent = `${c.gold} gold`;
      dock.board.querySelector('.tv-dot').hidden = !on.news(); dock.party.querySelector('.tv-dot').hidden = !c.roster.some(m => (m.owed.length || m.undecided));
      if (room) { room.setParty(party, c.playing); target = { key: '' }; } else if (!list.hidden) listInstead();
    }
    /** No 3D, or no baked room: everything the tavern offers, as buttons. */
    function listInstead() {
      list.hidden = false; zone.hidden = true;
      fill(list, h('h2', {}, 'The tavern'), h('p', {}, 'The 3D room could not be shown here.'), ...[['board', 'Jobs', 'Choose a mission'], ['barkeep', 'Marga', 'Hire somebody, or have the tired patched up'], ['merchant', 'Shop', 'Buy and sell gear'], ['party', 'Party', 'Gear, spells, levels and who goes'], ['library', 'Library', 'Buy spells for a wizard'], ['door', 'Door', 'Leave for the title screen']].map(([key, name, what]) => h('button', { type: 'button', onclick: () => on.use(key) }, h('b', {}, name), h('span', {}, what))));
    }

    const ready = (async () => {
      try {
        await new Promise(done => setTimeout(done, 40)); // the loading screen is drawn before the work that would hold it up
        const made = await NS.createRoom(canvas, { still: reduced(), onStep: step });
        if (gone) { made.dispose(); return; }
        room = made; room.onFrame = frame; if (C) update(C); room.show(null, atRest());
        await Promise.race([room.settled(), new Promise(done => setTimeout(done, 6000))]); if (gone) return;
        step(1); room.draw(); // the first frame is the slow one, so it is drawn behind the loading screen
        if (root.offsetParent !== null) room.start(); room.quiet = paused; opened();
      } catch (err) { console.warn('tavern: no room, listing it instead:', err.message); canvas.hidden = true; listInstead(); opened(); }
    })();

    return {
      ready, update, say, get room() { return room; }, set lines(l) { lines = l; },
      /**
       * A panel is open about `key` (or null, none is), covering `covered` of the
       * screen: the camera shows whom it is about beside it, and the bar and the
       * faces keep to what is free.
       */
      beside(key, covered = null) {
        panelOf = key; root.classList.toggle('tv-open', Boolean(key));
        for (const [k, b] of Object.entries(dock)) b.setAttribute('aria-pressed', String(k === key));
        room?.show(room.stations.find(s => s.key === key) ?? null, { ...atRest(), ...covered });
      },
      /** Whether the player is walking about, or a panel has their attention. */
      set paused(p) { paused = p; drop(); root.classList.toggle('paused', p); if (room) { room.push({ x: 0, y: 0, push: 0 }); room.quiet = p; } if (p) said.hidden = true; },
      show() { room?.start(); }, hide() { drop(); said.hidden = true; room?.stop(); },
      close() { gone = true; document.removeEventListener('keydown', keydown); document.removeEventListener('keyup', keyup); window.removeEventListener('blur', drop); window.removeEventListener('resize', fit); room?.dispose(); },
    };
  }
  NS.open = open;
})();

;
// --- tavern/packs.js
/**
 * Feats on the hero page, and the screen that says which packs are in use (D129).
 * Everything a pack wrote goes on the page through `h`, as text and never as markup:
 * a pack may be somebody's own file.
 */
(() => {
  const NS = window.Tavern, { h } = NS.dom;
  const SCORE = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
  const btn = (label, onclick, o = {}) => h('button', { type: 'button', onclick, ...o }, label);
  const press = (label, on, does) => btn(label, does, { 'aria-pressed': String(on) });

  // ------------------------------------------------------- which packs are in use
  const ON = 'sim-packs-on';
  /** The packs switched on for new campaigns, by key. Remembered in this browser. */
  NS.packsOn = () => { try { const l = JSON.parse(localStorage.getItem(ON)); return Array.isArray(l) ? l.map(String) : []; } catch { return []; } };
  const setOn = keys => { try { localStorage.setItem(ON, JSON.stringify(keys)); } catch { /* it holds until the page is closed */ } };

  // Their own files. They are kept in this browser and read by the engine on this device, and go nowhere else.
  const OWN = 'sim-own-packs', LONGEST = 600_000;
  const ownFiles = () => { try { const l = JSON.parse(localStorage.getItem(OWN)); return Array.isArray(l) ? l.filter(f => typeof f?.text === 'string') : []; } catch { return []; } };
  const keep = files => { try { localStorage.setItem(OWN, JSON.stringify(files)); return true; } catch { return false; } };
  /** The browser build reads them as it starts (web/boot.ts). A server on this computer has to be told. */
  NS.ownPacks = async call => { if (!window.SIM_WEB) for (const f of ownFiles()) await call('/api/packs/own', { text: f.text }); };

  /** The screen itself, as a list of things to show. `playing()` is the campaign being played, if any, and `changed()` reads it again. */
  NS.packsScreen = ({ call, draw, playing = () => null, changed = () => {} }) => {
    let all = null, said = null;
    const pick = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => { const f = pick.files[0]; pick.value = ''; if (f) read(f); } });
    const load = async () => { await changed(); all = (await call('/api/campaign/packs'))?.packs ?? all; draw(); };
    async function read(file) {
      const name = file.name, sorry = problems => { said = { name, problems }; draw(); };
      if (file.size > LONGEST * 3) return sorry(['The file is too big: 600 thousand letters at most.']);
      const text = await file.text(), r = await call('/api/packs/own', { text });
      if (!r) return;
      if (r.problems) return sorry(r.problems);
      const kept = keep([...ownFiles().filter(f => f.key !== r.key), { key: r.key, text }]);
      // Whoever adds one means to play it.
      if (!NS.packsOn().includes(r.key)) setOn([...NS.packsOn(), r.key]);
      said = { name, done: r.name, notYet: r.notYet, kept };
      await load();
    }
    async function remove(p) {
      await call('/api/packs/remove', { key: p.key });
      keep(ownFiles().filter(f => f.key !== p.key)); setOn(NS.packsOn().filter(k => k !== p.key)); said = null;
      await load();
    }
    const listed = l => h('div', {}, h('b', {}, l.name), h('span', { class: 'fine' }, ` ${l.who}`), h('p', { class: 'fine' }, l.missing ?? l.card));
    load();
    return () => {
      const campaign = playing(), on = NS.packsOn(), flip = key => { setOn(on.includes(key) ? on.filter(k => k !== key) : [...on, key]); draw(); };
      return [
        h('p', { class: 'fine' }, 'What classes and feats there are to choose from. A switch counts for new campaigns; one that has begun keeps the packs it began with.'),
        campaign && h('p', { class: 'fine' }, `This campaign: ${['Open rules', ...campaign.packs.filter(p => p.key !== 'open-rules').map(p => `${p.name}${campaign.packsGone.includes(p.name) ? ' (not on this device)' : ''}`)].join(', ')}.`),
        ...(all ?? []).map(p => h('div', { class: 'card tall' },
          h('div', { class: 'row between' }, h('b', { class: 'a-name' }, p.name), p.always ? h('span', { class: 'fine' }, 'Always on') : btn(on.includes(p.key) ? 'On' : 'Off', () => flip(p.key), { 'aria-pressed': String(on.includes(p.key)), 'aria-label': `${p.name}: ${on.includes(p.key) ? 'on' : 'off'} for new campaigns` })),
          p.credit && h('span', { class: 'fine' }, p.credit),
          p.lines.length ? h('details', {}, h('summary', {}, `What is in it (${p.lines.length})`), p.lines.map(listed)) : null,
          p.own && btn('Remove', () => remove(p), { 'aria-label': `Remove ${p.name}` }))),
        h('div', { class: 'card tall', role: 'status' }, h('b', { class: 'a-name' }, 'Your own file'),
          h('p', { class: 'fine' }, 'A pack you wrote. It is kept in this browser and not sent anywhere. One with the same key is replaced.'),
          said?.problems && [h('p', { class: 'wrong' }, `${said.name} was not added.`), h('ul', { class: 'fine' }, said.problems.map(x => h('li', {}, x)))],
          said?.done && h('p', {}, `${said.done} is added, and on for new campaigns.${said.kept ? '' : ' This browser would not keep it, so it is gone when the page is closed.'}`),
          said?.notYet?.length ? [h('p', { class: 'fine' }, 'Not supported yet, and left out:'), h('ul', { class: 'fine' }, said.notYet.map(x => h('li', {}, x)))] : null,
          pick, btn('Choose a file', () => pick.click())),
      ];
    };
  };

  /** What is being chosen, kept while the page is drawn again. `spend(body)` sends it. */
  NS.feats = ({ draw, spend }) => {
    let at = null, put = {}, of = null;
    const clear = () => { put = {}; };
    /** What a feat asks: an ability, skills, or a list and spells off it. */
    function asks(o, extra) {
      const has = (k, x) => (put[k] ?? []).includes(x), flip = (k, x, most) => () => { put[k] = has(k, x) ? put[k].filter(y => y !== x) : [...(put[k] ?? []), x].slice(-most); draw(); };
      const row = (label, kids) => h('div', { class: 'a-field' }, label, h('div', { class: 'row pills', role: 'group', 'aria-label': label }, kids));
      const l = o.lists?.find(x => x.name === put.list) ?? (o.lists?.length === 1 ? o.lists[0] : null);
      const ready = (!o.abilities || put.ability) && (!o.skills || put.skills?.length === o.skills.count) && (!o.lists || (l && put.cantrips?.length === l.count && put.spell));
      return [
        o.abilities && row(`Up by ${o.raises}`, o.abilities.map(a => press(SCORE[a], put.ability === a, () => { put.ability = a; draw(); }))),
        o.skills && row(`${o.skills.count} skills`, o.skills.from.map(s => press(s.name, has('skills', s.key), flip('skills', s.key, o.skills.count)))),
        o.lists && o.lists.length > 1 && row('List', o.lists.map(x => press(x.name, l === x, () => { put = { list: x.name }; draw(); }))),
        l && row(`${l.count} cantrips`, l.cantrips.map(n => press(n, has('cantrips', n), flip('cantrips', n, l.count)))),
        l && row('A spell', l.spells.map(n => press(n, put.spell === n, () => { put.spell = n; draw(); }))),
        btn(`Take ${o.name}`, async () => { if (await spend({ feats: [{ ...put, ...(l ? { list: l.name } : {}), feat: o.name, ...extra }] })) { at = null; clear(); } }, { class: 'primary', disabled: !ready }),
      ];
    }
    return {
      /** For an increase: raising abilities comes first, and each feat after it. `raise` is what is under the first. */
      choice(m, raise) {
        if (of !== m.key) { of = m.key; at = null; clear(); }
        const o = m.offers.find(x => x.name === at && !x.closed);
        return [
          h('div', { class: 'row pills', role: 'group', 'aria-label': 'Take' }, press('Raise abilities', !o, () => { at = null; clear(); draw(); }), m.offers.filter(x => !x.closed).map(x => press(x.name, o === x, () => { at = x.name; clear(); draw(); }))),
          ...(o ? [h('p', { class: 'fine' }, `${o.card}.`), ...asks(o)] : raise()),
        ];
      },
      /** What they have; and for a hero from before there were feats, the one their background teaches. */
      list(m) {
        const o = m.origin;
        return [
          m.missing.length ? h('p', { class: 'wrong' }, `${m.missing.join(' and ')} ${m.missing.length > 1 ? 'are' : 'is'} not on this device, and does nothing until the pack is back. It stays on the sheet.`) : null,
          o && h('div', { class: 'owed settled' }, h('b', {}, `${o.name}, from their background`), h('p', { class: 'fine' }, `${o.card}.`), at === 'origin' && of === m.key ? asks(o, { from: 'background' }) : btn('Take it', () => { of = m.key; at = 'origin'; clear(); draw(); })),
          ...(m.kinFeats?.length ? [h('div', { class: 'owed settled' }, h('b', {}, `An Origin feat, for being ${m.species}`), h('div', { class: 'row pills', role: 'group', 'aria-label': 'Origin feat' }, m.kinFeats.map(f => press(f.name, at === `kin:${f.name}` && of === m.key, () => { of = m.key; at = `kin:${f.name}`; clear(); draw(); }))), ...m.kinFeats.filter(f => at === `kin:${f.name}` && of === m.key).flatMap(f => [h('p', { class: 'fine' }, `${f.card}.`), ...asks(f, { from: 'species' })]))] : []),
          ...m.feats.map(f => h('div', { class: 'row between' }, h('b', {}, f.name), h('span', { class: 'fine' }, f.chose || f.card || 'Not on this device'))),
          ...m.added.map(f => h('div', {}, h('b', {}, f.name), h('p', { class: 'fine' }, f.missing ?? f.card))),
        ];
      },
    };
  };
})();

;
// --- tavern/maker.js
/**
 * Making a character (D131), the same few steps for a place in a new party and for
 * a mercenary Marga is asked to find. Every step is filled in already, so any can be
 * skipped. The order and the short facts are Solasta 2's (D132): class, ancestry, background,
 * abilities, skills, spells; one longer text at a time, for what was tapped. The engine says what stands and what else it could be (making.ts); this
 * sends back what was shown with one thing changed, so nothing else moves.
 */
(() => {
  const NS = window.Tavern, { h, face } = NS.dom;
  const SCORE = [['str', 'Strength'], ['dex', 'Dexterity'], ['con', 'Constitution'], ['int', 'Intelligence'], ['wis', 'Wisdom'], ['cha', 'Charisma']], called = Object.fromEntries(SCORE);
  const btn = (label, onclick, o = {}) => h('button', { type: 'button', onclick, ...o }, label);
  const press = (label, on, does, o = {}) => btn(label, does, { 'aria-pressed': String(on), ...o });
  const pills = (label, kids) => h('div', { class: 'row pills', role: 'group', 'aria-label': label }, kids);
  const fine = text => h('p', { class: 'fine' }, text);
  /** The rules' text as plain words: its marks for bold and lists say nothing here. */
  const plain = text => text.replace(/[*_#]+/g, '').replace(/\n{2,}/g, '\n').trim();
  const signed = n => (n < 0 ? `−${-n}` : `+${n}`), mod = n => Math.floor((n - 10) / 2);
  const cost = n => (n < 14 ? n - 8 : n === 14 ? 7 : 9);
  /** What the engine is told besides a name, a class and a picture. */
  const KEPT = ['subclass', 'species', 'background', 'scores', 'bonus', 'skills', 'cantrips', 'prepared', 'feat', 'second', 'picks'], WORN = ['armor', 'shield', 'weapons'];

  const kept = new WeakMap();
  /** What a form remembers while the page is drawn again: the step, what was tapped, choices only half made. */
  const stateOf = want => { if (!kept.has(want)) kept.set(want, { step: 'class', part: {}, hand: new Set(), wait: new Set(), last: null, level: null, told: null }); return kept.get(want); };

  /** Why this one cannot go yet: something half chosen. The engine's own reasons are shown apart from it. */
  NS.unfinished = want => { const p = Object.values(stateOf(want).part)[0]; return p ? `Choose ${p.count - p.now.length} more: ${p.name}` : null; };

  /** `seen` is what the engine made of `want`, or null when it would not. `changed` asks it again, `draw` only shows the page anew. */
  NS.maker = ({ setup, want, seen, changed, draw, gear, say }) => {
    const st = stateOf(want), all = setup.classes;
    if (seen?.choices && seen !== st.last) { st.last = seen; st.wait.clear(); }
    const was = st.last?.class === want.class ? st.last : null, x = was?.choices, val = k => want[k] ?? x?.now[k];

    /** Change something and keep the rest as it is shown, except `drop`, which followed from what was there. */
    function set(o, drop = []) {
      for (const k of [...KEPT, ...WORN]) {
        if (drop.includes(k)) { delete want[k]; st.wait.add(k); continue; }
        const now = WORN.includes(k) ? was?.[k] : x?.now[k];
        if (want[k] === undefined && now !== undefined && !st.wait.has(k)) want[k] = now;
      }
      if (!want.sprite && was?.look?.sprite) want.sprite = was.look.sprite;
      Object.assign(want, o); st.part = {}; changed();
    }
    const kin = k => x?.picks.some(p => p.kin && p.kind === k);
    /** The answers that stand when skills change; and when the subclass or the people do, less the ones off its own lists. */
    const answers = of => Object.fromEntries(Object.entries(val('picks') ?? {}).filter(([k]) => k !== 'skills' && k !== 'expertise' && !(of && k.startsWith('options:') && kin(k) === (of === 'people'))));
    const anew = o => { for (const k of [...KEPT, ...WORN]) if (k !== 'species') delete want[k]; Object.assign(want, o); Object.assign(st, { part: {}, hand: new Set(), wait: new Set(), last: null, level: null, told: null }); changed(); };
    const surprise = () => { const n = setup.names, r = a => a[Math.floor(Math.random() * a.length)], c = r(Object.keys(all)); delete want.species; anew({ name: `${r(n.first)} ${r(n.last)}`, class: c, species: r(setup.species), sprite: r(all[c].looks).key }); };

    /** So many out of a list. Half made it stays here; whole, `take` gets it. */
    function some(id, name, count, now, options, take) {
      const half = st.part[id], on = half?.now ?? now;
      const flip = o => () => {
        st.told = o.does || o.note ? { id, ...o } : null;
        if (count === 1) { take([o.key]); return; }
        const next = on.includes(o.key) ? on.filter(k => k !== o.key) : [...on, o.key];
        if (next.length > count) { say(`That is all ${count}. Take one away first.`); draw(); return; }
        if (next.length < count) { st.part[id] = { name, count, now: next }; draw(); return; }
        delete st.part[id]; take(next);
      };
      return { on, left: count - on.length, row: list => pills(name, list.map(o => press(o.name, on.includes(o.key), flip(o), { class: o.works === false ? 'dim' : '' }))), all: options };
    }
    const told = (id, also) => { const t = st.told?.id === id ? st.told : also; return t ? h('div', { class: 'a-about' }, h('b', {}, t.name), t.note && h('span', { class: 'fine' }, ` ${t.note}`), t.does && h('p', { class: 'fine' }, plain(t.does)), t.works === false && h('p', { class: 'fine' }, 'It does nothing in a fight here yet.')) : null; };
    const head = (name, left, count) => h('div', { class: 'row between' }, h('b', {}, name), count > 1 ? h('span', { class: left ? 'a-left' : 'fine' }, left ? `Choose ${left} more` : `${count} chosen`) : null);

    /** Short facts, each with what it is about. */
    const facts = rows => h('div', { class: 'a-facts' }, rows.filter(r => r && r[1]).map(([name, text]) => [h('b', {}, name), h('span', {}, text)]).flat());
    /** Names only; the text of the one that was tapped is under them. */
    const names = (id, label, list) => [pills(label, list.map(f => press(f.label ?? f.name, st.told?.id === id && st.told.name === f.name, () => { st.told = st.told?.id === id && st.told.name === f.name ? null : { id, name: f.name, does: f.does }; draw(); }, { class: 'a-name' }))), told(id)];
    const cap = text => text.charAt(0).toUpperCase() + text.slice(1), and = list => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

    /** A question their class or people ask. Left alone, the usual answer counts and the tavern asks again. */
    function question(p) {
      // Carrying more than their class can comes of an answer: with another one, their gear is chosen afresh.
      const more = !p.kin && x.gear && x.gear.weapons.length + x.gear.armor.length > all[want.class].weapons.length + all[want.class].armor.length;
      const id = `pick:${p.kind}`, mine = want.picks?.[p.kind], s = some(id, p.name, p.count, mine ?? p.now, p.options, now => set({ picks: { ...val('picks'), [p.kind]: now } }, more ? WORN : []));
      const one = p.count === 1 && p.options.find(o => o.key === s.on[0]);
      return h('div', { class: 'a-ask' }, mine || s.left ? head(p.name, s.left, p.count) : h('div', { class: 'row between' }, h('b', {}, p.name), h('span', { class: 'a-left' }, p.count > 1 ? `Choose ${p.count}` : 'Not chosen')), s.row(p.options), told(id, mine && one && one.does ? one : null));
    }
    const learns = p => p.kind === 'skills' || p.kind === 'expertise';

    /** What a feat asks: skills, or a list with cantrips and a spell. `id` keeps a Human's two apart. */
    function feat(id, f, got, take) {
      const l = f.lists?.find(o => o.name === got.list) ?? f.lists?.[0], as = list => list.map(n => ({ key: n, name: n }));
      const give = o => take({ ...(l ? { list: l.name, cantrips: got.cantrips, spell: got.spell } : {}), ...(f.skills ? { skills: got.skills } : {}), ...o });
      const cantrips = l && some(`${id}-cantrips`, `${f.name} cantrips`, l.count, got.cantrips ?? [], l.cantrips, now => give({ cantrips: now })), skills = f.skills && some(`${id}-skills`, `${f.name} skills`, f.skills.count, got.skills ?? [], f.skills.from, now => give({ skills: now }));
      return [
        f.lists?.length > 1 && pills(`${f.name} list`, f.lists.map(o => press(o.name, o === l, () => { if (o !== l) take({ list: o.name }); }))),
        cantrips && [head('Cantrips', cantrips.left, l.count), cantrips.row(as(l.cantrips))],
        l && [h('b', {}, 'Spell'), pills(`${f.name} spell`, l.spells.map(n => press(n, got.spell === n, () => give({ spell: n }))))],
        skills && [head('Skills', skills.left, f.skills.count), skills.row(f.skills.from)],
      ];
    }

    const looks = all[want.class].looks, worn = want.sprite ?? was?.look?.sprite ?? looks[0].key;
    const steps = {
      class: ['Class', () => {
        const mine = val('subclass'), sub = x?.subclasses.find(s => s.name === mine), f = all[want.class].facts, armor = f.armor.filter(a => a !== 'shield');
        return [
          pills('Class', Object.keys(all).map(c => press(c, c === want.class, () => { if (c !== want.class) anew({ class: c, sprite: all[c].looks[0].key }); }))),
          head('Look'), h('div', { class: 'row looks' }, looks.map((l, i) => h('button', { type: 'button', 'aria-pressed': String(worn === l.key), 'aria-label': `Look ${i + 1} of ${looks.length}`, onclick: () => set({ sprite: l.key }) }, face(l, true)))),
          facts([
            ['Main ability', f.main.map(a => called[a]).join(' or ')], ['Hit die', `d${f.die}`], ['Saves', and(f.saves.map(a => called[a]))],
            ['Armour', armor.length || f.armor.length ? cap(and([...armor, ...(f.armor.includes('shield') ? ['shields'] : [])])) : 'None'], ['Weapons', f.only ?? cap(and(f.weapons))],
          ]),
          x && h('b', {}, 'Subclass'), x && pills('Subclass', x.subclasses.map(s => press(s.name, s === sub, () => { if (s !== sub) set({ subclass: s.name, picks: answers('subclass') }, ['prepared']); }))),
          sub && names('sub', `What a ${sub.name} learns`, sub.features.map(o => ({ ...o, label: `${o.level} · ${o.name}` }))),
          x?.picks.filter(p => !learns(p) && !p.kin).map(question),
        ];
      }],
      people: ['Ancestry', () => {
        const sort = val('species') ?? setup.species[0], s = x.species.find(o => o.name === sort), got = x.now.second ?? {}, f = !st.wait.has('second') && x.second.find(o => o.name === got.feat);
        const asks = [...x.picks.filter(p => p.kin).map(p => p.name), ...(x.second.length ? ['Versatile'] : [])];
        return [
          pills('Ancestry', setup.species.map(n => press(n, n === sort, () => { if (n !== sort) set({ species: n, picks: answers('people') }, ['second']); }))),
          // What is asked about below is not told twice.
          s && s.traits.some(t => !asks.includes(t.name)) && facts(s.traits.filter(t => !asks.includes(t.name)).map(t => [t.name, t.does])), s?.idle.length ? fine(`Not used in this game: ${s.idle.join(', ')}.`) : null,
          st.wait.has('second') ? null : [
            x.picks.filter(p => p.kin).map(question),
            f && h('div', { class: 'a-ask' }, h('b', {}, 'Second Origin feat'), pills('Second Origin feat', x.second.map(o => press(o.name, o === f, () => { if (o !== f) set({ second: { feat: o.name } }); }))), fine(`${f.card}.`), feat('second', f, got, o => set({ second: { feat: f.name, ...o } }))),
          ],
        ];
      }],
      background: ['Background', () => {
        const mine = val('background'), b = x.backgrounds.find(o => o.name === mine), f = x.feat, got = val('feat') ?? {};
        const take = name => { st.hand.delete('bonus'); set({ background: name, picks: answers() }, ['bonus', 'skills', 'feat']); };
        return [
          // With a pack's on top there are too many for buttons: what one does would be far below them.
          x.backgrounds.length > 20
            ? h('select', { class: 'a-long', 'aria-label': 'Background', onchange: e => take(e.target.value) }, x.backgrounds.map(o => h('option', { value: o.name, selected: o === b }, o.name)))
            : pills('Background', x.backgrounds.map(o => press(o.name, o === b, () => { if (o !== b) take(o.name); }))),
          b?.card && fine(`${b.card}.`),
          b && facts([['Raises', and(b.abilities.map(a => called[a]))], ['Skills', and(b.skills)], ['Origin feat', b.feat], ['', b.does && `${b.does}.`]]),
          b && f && !st.wait.has('feat') && feat('feat', f, got, o => set({ feat: o })),
        ];
      }],
      scores: ['Abilities', () => {
        const now = val('scores'), { base, method } = now, bonus = val('bonus') ?? {}, array = method === 'standard-array', to = x.backgrounds.find(b => b.name === val('background'))?.abilities ?? x.scores.bonusTo;
        const spent = SCORE.reduce((t, [a]) => t + cost(base[a]), 0), left = x.scores.budget - spent;
        const put = next => { st.hand.add('scores'); set({ scores: next }); }, raise = next => { st.hand.add('bonus'); st.hand.add('scores'); set({ bonus: next }); };
        /** Up or down by one step: a point bought or sold, or the array's next number, traded with whoever has it. */
        const move = (a, d) => {
          if (!array) return () => put({ method, base: { ...base, [a]: base[a] + d } });
          const other = SCORE.map(([k]) => k).filter(k => (base[k] - base[a]) * d > 0).sort((p, q) => (base[p] - base[q]) * d)[0];
          return () => put({ method, base: { ...base, [a]: base[other], [other]: base[a] } });
        };
        const can = (a, d) => (d < 0 ? base[a] > 8 : base[a] < 15 && (array || cost(base[a] + 1) - cost(base[a]) <= left));
        const ranked = () => { const by = SCORE.map(([a]) => a).sort((p, q) => base[q] - base[p]); return Object.fromEntries(by.map((a, i) => [a, [15, 14, 13, 12, 10, 8][i]])); };
        const two = to.find(a => bonus[a] === 2), one = to.find(a => bonus[a] === 1) ?? to.find(a => a !== two);
        return [
          pills('How', [press('Standard array', array, () => { if (!array) put({ method: 'standard-array', base: ranked() }); }), press('Point buy', !array, () => { if (array) put({ method: 'point-buy', base }); })]),
          fine(array ? 'Moving one up trades it with the next.' : `${left} of ${x.scores.budget} points left.`),
          h('div', { class: 'a-scores' }, SCORE.map(([a, name]) => { const total = base[a] + (bonus[a] ?? 0); return h('div', {}, h('span', { class: 'grow' }, name, x.scores.primary.includes(a) ? h('span', { class: 'a-main' }, `${want.class}'s main`) : null), btn('−', move(a, -1), { 'aria-label': `Lower ${name}`, disabled: !can(a, -1) }), h('b', {}, base[a]), btn('+', move(a, 1), { 'aria-label': `Raise ${name}`, disabled: !can(a, 1) }), h('span', { class: 'a-total' }, h('b', {}, total), ` ${signed(mod(total))}`)); })),
          h('b', {}, `From ${val('background')}`),
          pills('How it is raised', [press('+2 and +1', Boolean(two), () => { if (!two) raise({ [to[0]]: 2, [to[1]]: 1 }); }), press('+1 to all three', !two, () => { if (two) raise(Object.fromEntries(to.map(a => [a, 1]))); })]),
          two && [h('div', { class: 'row' }, h('span', { class: 'a-by' }, '+2'), pills('+2 to', to.map(a => press(called[a], a === two, () => { if (a !== two) raise({ [a]: 2, [a === one ? two : one]: 1 }); })))),
            h('div', { class: 'row' }, h('span', { class: 'a-by' }, '+1'), pills('+1 to', to.map(a => press(called[a], a === one, () => { if (a !== one) raise(a === two ? { [one]: 2, [a]: 1 } : { [two]: 2, [a]: 1 }); }))))],
        ];
      }],
      skills: ['Skills', () => {
        const { count, from, had } = x.skills, s = some('skills', 'Skills', count, val('skills') ?? [], from, now => set({ skills: now, picks: answers() }));
        return [facts([['Known already', and([...had, ...x.picks.filter(p => p.kin && p.options.every(o => !o.does)).flatMap(p => p.now)])]]), head(`Skills of a ${want.class}`, s.left, count), s.row(from), st.part.skills ? null : x.picks.filter(learns).map(question)];
      }],
      spells: ['Spells', () => {
        const { from, always } = x.spells, clash = (names, o) => { const f = val('feat'); return [...(f?.cantrips ?? []), f?.spell].some(n => names.includes(n)) ? set(o, ['feat']) : set(o); }, opt = s => ({ ...s, key: s.name }), order = list => [...list.filter(s => s.works), ...list.filter(s => !s.works)].map(opt);
        const zero = order(from.filter(s => !s.level)), rest = from.filter(s => s.level), levels = [...new Set(rest.map(s => s.level))], at = levels.includes(st.level) ? st.level : levels[0], shown = order(rest.filter(s => s.level === at));
        const a = x.spells.cantrips ? some('cantrips', 'Cantrips', x.spells.cantrips, val('cantrips') ?? [], zero, now => clash(now, { cantrips: now })) : null, b = some('prepared', 'Spells', x.spells.prepared, val('prepared') ?? [], shown, now => clash(now, { prepared: now }));
        return [
          a && [head('Cantrips', a.left, x.spells.cantrips), a.row(zero), told('cantrips')],
          head('Spells', b.left, x.spells.prepared), fine(b.on.join(', ')), always.length ? facts([['Always ready', always.join(', ')]]) : null,
          levels.length > 1 && pills('Spell level', levels.map(l => press(`Level ${l}`, l === at, () => { st.level = l; draw(); }))), told('prepared'), b.row(shown),
          [...zero, ...shown].some(s => !s.works) && fine('The faded ones do nothing in a fight here yet.'),
        ];
      }],
      // A bow asks for quick hands: until the scores are touched, they follow what is carried.
      gear: ['Gear', () => gear(want.class, want, was, () => set({}, ['scores', 'bonus'].filter(k => !st.hand.has(k) && !st.hand.has('scores'))))],
    };
    const keys = Object.keys(steps).filter(k => k !== 'spells' || !x || x.spells); if (!keys.includes(st.step)) st.step = 'class';
    const next = keys[keys.indexOf(st.step) + 1], last = keys[keys.indexOf(st.step) - 1], go = k => e => { const from = e.currentTarget.closest('.edit'); st.step = k; st.told = null; draw(); from?.querySelector('.a-step')?.scrollIntoView({ block: 'start' }); };
    const name = h('input', { type: 'text', maxlength: '28', value: want.name, 'aria-label': 'Name', placeholder: 'Name' }); name.onchange = () => { want.name = name.value; changed(); };
    return [
      h('div', { class: 'a-who' },
        h('button', { type: 'button', class: 'a-face', 'aria-label': 'Change look', onclick: go('class') }, face(looks.find(l => l.key === worn) ?? looks[0])),
        h('div', { class: 'grow' }, h('div', { class: 'row' }, name, btn('Random', surprise)), h('span', { class: 'fine' }, [`${want.class}${seen ? ` ${seen.level}` : ''}`, val('species'), val('background')].filter(Boolean).join(' · ')))),
      seen && h('div', { class: 'scores' }, SCORE.map(([k]) => h('span', { title: called[k] }, k.toUpperCase(), h('b', {}, seen.abilities[k])))),
      h('div', { class: 'a-steps', role: 'group', 'aria-label': 'What to choose' }, keys.map(k => press(steps[k][0], k === st.step, go(k)))),
      h('div', { class: 'a-step' }, x || st.step === 'class' ? steps[st.step][1]() : fine('One moment.')),
      h('div', { class: 'row between' }, last ? btn('Previous', go(last)) : h('span'), next && btn(`Next: ${steps[next][0]}`, go(next))),
    ];
  };
})();
