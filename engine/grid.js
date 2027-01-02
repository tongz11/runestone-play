// The tactical grid: terrain, passability, pathfinding, line of sight and cover.
//
// D4: every step costs 5 ft including diagonals, so distance is Chebyshev and
// the graph is uniform-cost apart from difficult terrain.
// D17: cost maps are rebuilt per turn and thrown away. Wall line of sight is the
// one exception -- walls do not move, so it is memoized for the encounter.
// D20: passability is per-creature, and obstacles carry a height class so that
// flyers clear boulders but not walls.
// D100: the ground may have levels, 5 ft each. A map without them is flat, and
// every function here then answers exactly as it did before levels existed.
import { rawMap } from './content.js?v=mye1qhee';
                                                     
                                                   
import { effectiveSpeed } from './conditions.js?v=mye1qhee';
import { flySpeed, givesAny, jumpFeet, jumpTimes, speedWith } from './effects.js?v=mye1qhee';
// Type-only: Zone is plain data (D33) and this stays erased at compile time,
// so it draws no runtime edge back into zones.ts or the encounter/* modules
// that build one -- grid.ts still imports nothing engine-shaped (D24).
                                       
// Same discipline for D80's objects: EncounterObject is plain content data
// (scenario.ts), imported here as a type only.
                                                     

export const CELL_FEET = 5;

                                                                      
                                                                      

                          
                
               
                      
                                                                                        
               
                       
                                                      
                    
                                                                                           
                     
                                                              
               
 

// Authoring vocabulary for the string-art maps in sim/content/maps.
export const TERRAIN                          = {
  '.': { glyph: '.', name: 'floor', height: 'none', cost: 1, blocksSight: false, cover: 'none' },
  ',': { glyph: ',', name: 'rubble', height: 'none', cost: 2, blocksSight: false, cover: 'none' },
  // The half-blocked square: thick enough to slow you and to shelter you, not
  // thick enough to stop you. Flyers clear it, so it costs them nothing.
  '*': { glyph: '*', name: 'overgrowth', height: 'none', cost: 2, blocksSight: false, cover: 'half', plant: true },
  // Taller than a person (D110): it stops no arrow, but nobody can see what they are shooting at.
  'f': { glyph: 'f', name: 'bracken', height: 'none', cost: 2, blocksSight: false, cover: 'none', obscures: true, plant: true },
  '#': { glyph: '#', name: 'wall', height: 'full', cost: Infinity, blocksSight: true, cover: 'total' },
  'o': { glyph: 'o', name: 'boulder', height: 'low', cost: Infinity, blocksSight: false, cover: 'half' },
  // Low, not full: a canopy stops anything walking but a flyer clears it.
  'T': { glyph: 'T', name: 'tree', height: 'low', cost: Infinity, blocksSight: false, cover: 'three-quarters' },
  '~': { glyph: '~', name: 'water', height: 'water', cost: 2, blocksSight: false, cover: 'none' },
  'x': { glyph: 'x', name: 'chasm', height: 'chasm', cost: Infinity, blocksSight: false, cover: 'none' },
  // D100. Stairs are floor that takes the effort out of a one-level step.
  '/': { glyph: '/', name: 'stairs', height: 'none', cost: 1, blocksSight: false, cover: 'none' },
  // Something to hide behind that is not a building: a standing stone, stacked crates.
  'O': { glyph: 'O', name: 'tall block', height: 'full', cost: Infinity, blocksSight: true, cover: 'total' },
  'c': { glyph: 'c', name: 'low block', height: 'low', cost: Infinity, blocksSight: false, cover: 'half' },
};

                            
              
               
                
                 
                                                         
                  
                                                                             
                    
                                             
                                                                                           
                        
                                                                  
                      
                                                                                                           
                    
                                                                                               
                      
                                                                                       
                              
                                                                        
                                   
 

export function loadMap(key        )            {
  const raw = rawMap(key);
  const rows           = raw.grid;
  const width = Math.max(...rows.map(r => r.length));
  const height = rows.length;

  const cells           = [];
  for (const row of rows) {
    const padded = row.padEnd(width, '.');
    for (const ch of padded) {
      if (!TERRAIN[ch]) throw new Error(`map ${key}: unknown terrain glyph ${JSON.stringify(ch)}`);
      cells.push(ch);
    }
  }
  const levels = parseLevels(key, raw.heights, width, height);
  const ladders = parseLadders(key, raw.ladders, width, height, levels);
  return {
    key, name: raw.name, width, height, cells,
    ...(levels ? { levels } : {}),
    ...(ladders ? { ladders } : {}),
    spawns: raw.spawns,
    backdrop: raw.backdrop,
    ...(raw.torrent ? { torrent: true } : {}),
    ...(raw.theme3d ? { theme3d: raw.theme3d } : {}),
    ...(raw.objects ? { objects: raw.objects } : {}),
    sightCache: new Map(),
  };
}

/** A map's `ladders`: `{ x, y, to }`, the square at the foot and the side (n, e, s, w) it goes up on. */
function parseLadders(key        , list                                                    , width        , height        , levels           )                          {
  if (!list?.length) return undefined;
  const out = new Set        (), n = width * height;
  for (const l of list) {
    const d = ({ n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] }                            )[l.to];
    const tx = l.x + (d?.[0] ?? 0), ty = l.y + (d?.[1] ?? 0);
    if (!d || [l.x, tx].some(x => x < 0 || x >= width) || [l.y, ty].some(y => y < 0 || y >= height)) throw new Error(`map ${key}: a ladder at (${l.x}, ${l.y}) goes nowhere`);
    const a = l.y * width + l.x, b = ty * width + tx;
    if (!levels || levels[b] <= levels[a]) throw new Error(`map ${key}: the ladder at (${l.x}, ${l.y}) does not go up`);
    out.add(a * n + b).add(b * n + a);
  }
  return out;
}

/**
 * A map with some squares let down to another level: a bridge that was cut (D109). A new map, because the old one
 * may be shared with a copy of the fight that the computer player is thinking about.
 */
export function letDown(m           , cells          , to        )            {
  const levels = [...m.levels ?? m.cells.map(() => 0)], glyphs = [...m.cells];
  for (const i of cells) { levels[i] = to; glyphs[i] = '.'; }
  return { ...m, levels, cells: glyphs, sightCache: new Map() };
}

/** A map with other glyphs on some squares: a wall that a spell raised, or the ground again once it is gone. */
export function withGlyphs(m           , changes                    )            {
  const cells = [...m.cells];
  for (const [i, glyph] of changes) cells[i] = glyph;
  return { ...m, cells, sightCache: new Map() };
}

/** The ladders again, as a map file has them: for drawing. */
export function laddersOf(m           )                                         {
  const n = m.cells.length, side                         = { '0,-1': 'n', '1,0': 'e', '0,1': 's', '-1,0': 'w' };
  return [...m.ladders ?? []].map(k => [Math.floor(k / n), k % n]).filter(([a, b]) => m.levels [b] > m.levels [a])
    .map(([a, b]) => ({ x: a % m.width, y: Math.floor(a / m.width), to: side[`${b % m.width - a % m.width},${Math.floor(b / m.width) - Math.floor(a / m.width)}`] }));
}

/** A map's `heights`: rows of digits in the same shape as its grid. All zeros is flat. */
function parseLevels(key        , rows                      , width        , height        )                       {
  if (!rows) return undefined;
  if (rows.length !== height) throw new Error(`map ${key}: heights has ${rows.length} rows, the grid ${height}`);
  const out           = [];
  for (const row of rows) {
    if (row.length > width) throw new Error(`map ${key}: a heights row is longer than the grid`);
    for (const ch of row.padEnd(width, '0')) {
      if (ch < '0' || ch > '9') throw new Error(`map ${key}: unknown height ${JSON.stringify(ch)}`);
      out.push(Number(ch));
    }
  }
  return out.some(n => n > 0) ? out : undefined;
}

export const idx = (m           , x        , y        )         => y * m.width + x;
export const xy = (m           , i        )        => ({ x: i % m.width, y: Math.floor(i / m.width) });
export const inBounds = (m           , x        , y        )          =>
  x >= 0 && y >= 0 && x < m.width && y < m.height;
export const terrainAt = (m           , i        )          => TERRAIN[m.cells[i]];

/** D4: diagonals cost the same as orthogonals, so distance is Chebyshev. */
export function distance(a       , b       )         {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) * CELL_FEET;
}

// ------------------------------------------------------------------ levels

/** A head stands a little over one level up, so a 5 ft bank shelters without hiding. */
const HEAD = 1.2;
/** Tops of what stands on the ground, in levels, for shooting over it from above. */
const LOW_TOP = 0.8;
const TREE_TOP = 3;
/** How many levels up counts as high ground (10 ft), and what it is worth to a shot. */
export const HIGH_GROUND_LEVELS = 2;
export const HIGH_GROUND_BONUS = 2;

/** The level a creature stands at: the highest square under it. */
export function groundLevel(m                       , at       , footprint = 1)         {
  if (!m?.levels) return 0;
  let top = 0;
  for (const i of occupiedCells(m, at, footprint)) top = Math.max(top, m.levels[i]);
  return top;
}

/** How uneven the ground under a footprint is, in levels. */
function levelSpread(m           , at       , footprint        )         {
  if (!m.levels || footprint < 2) return 0;
  const under = occupiedCells(m, at, footprint).map(i => m.levels [i]);
  return Math.max(...under) - Math.min(...under);
}

const onStairs = (m           , at       , footprint        )          =>
  occupiedCells(m, at, footprint).some(i => m.cells[i] === '/');

/**
 * What a change of level adds to a step, in cells. Climbing costs an extra foot
 * per foot, so a 5 ft step up is one more cell and a 10 ft ledge is three (20 ft
 * with the step itself, up or down). Anything higher cannot be climbed in a
 * fight without a Climb Speed, which pays only the distance, or a ladder (D106).
 */
export function climbCost(
  m           , from       , to       , footprint        , cls               , climbs = false,
)         {
  if (!m.levels || cls === 'flying') return 0;
  const up = groundLevel(m, to, footprint) - groundLevel(m, from, footprint);
  if (up === 0 || up === -1) return 0;
  if (climbs) return Math.max(0, Math.abs(up) - 1);
  if (up === 1) return onStairs(m, from, footprint) || onStairs(m, to, footprint) ? 0 : 1;
  if (Math.abs(up) === 2) return 3;
  // A foot more for each foot, as for any climbing, however high it is. Too narrow for anything Large.
  return footprint === 1 && m.ladders?.has(idx(m, from.x, from.y) * m.cells.length + idx(m, to.x, to.y)) ? Math.abs(up) * 2 - 1 : Infinity;
}

export const climbs = (c           )          => (c.speed.climb ?? 0) > 0 || givesAny(c, 'climb');

// ------------------------------------------------------------------ jumping

/**
 * The SRD's long jump (D101), in squares of gap: your Strength score in feet after moving 10 ft, half that from
 * standing. A 10 ft gap therefore takes Strength 10 and a run. Only creatures of one square jump; a bigger one
 * would need its whole body placed at both ends, and no map has asked for it.
 */
                                                                                                                                               
export function jumperOf(c           )                {
  if (movementClass(c) !== 'ground' || c.footprint !== 1) return null;
  // A Thief's Second-Story Work jumps with Dexterity (D128).
  const legs = Math.max(c.abilities?.str ?? 0, c.features?.climbs ? c.abilities.dex : 0) * jumpTimes(c);
  const more = jumpFeet(c), run = Math.floor((legs + more) / CELL_FEET), stand = Math.floor((legs / 2 + more) / CELL_FEET);
  return run > 0 ? { run, stand, ...(c.traits?.some(t => t.springs) ? { up: 1          } : {}) } : null;
}

                                                                                                
const MAX_GAP = 6;
const leapCache = new WeakMap                                                                          ();

/** Every jump the ground offers: over water, a chasm or lower ground, to a square as high as the take-off. Null when there are none. */
function leapsOf(m           )                                                                {
  const known = leapCache.get(m);
  if (known !== undefined) return known;
  const from = new Map                (), to = new Map                ();
  const level = (i        ) => m.levels?.[i] ?? 0;
  const foothold = (i        ) => terrainAt(m, i).height === 'none';
  for (let i = 0; i < m.cells.length; i++) {
    if (!foothold(i)) continue;
    const { x, y } = xy(m, i);
    for (const [dx, dy] of NEIGHBOURS) {
      const over           = [];
      for (let k = 1; k <= MAX_GAP + 1; k++) {
        const nx = x + dx * k, ny = y + dy * k;
        if (!inBounds(m, nx, ny)) break;
        const n = idx(m, nx, ny), t = terrainAt(m, n);
        const top = level(n) + (t.height === 'full' ? Infinity : t.glyph === 'T' ? TREE_TOP : t.height === 'low' ? LOW_TOP : 0);
        if (top > level(i)) break;
        const open = level(n) < level(i) || t.height === 'water' || t.height === 'chasm';
        if (open) { over.push(n); continue; }
        if (over.length && foothold(n)) {
          const leap = { from: i, to: n, dx, dy, gap: over.length, over };
          (from.get(i) ?? from.set(i, []).get(i) ).push(leap);
          (to.get(n) ?? to.set(n, []).get(n) ).push(leap);
        }
        break;
      }
    }
  }
  const out = from.size ? { from, to } : null;
  leapCache.set(m, out);
  return out;
}

                                                             

export function movementClass(c           )                {
  if (flySpeed(c)) return 'flying';
  if (c.speed.swim && !c.speed.walk) return 'swimming';
  return 'ground';
}

/**
 * Whether any part of a creature's footprint falls inside a zone's cells
 * (D33's own `inZone` restated here, in feet-and-cells terms grid.ts already
 * owns, rather than imported -- zone-effects.ts's version takes a whole
 * `Encounter` for its map, which this module may not depend on, D24).
 */
function combatantInZone(m           , z      , c           )          {
  if (!c.position) return false;
  const covered = new Set(z.cells);
  return occupiedCells(m, c.position, c.footprint).some(i => covered.has(i));
}

/**
 * A creature's Speed, before movement is spent: base speed, then conditions
 * (D63's `effectiveSpeed`), then a zone that halves it for "any other
 * creature" standing in it (Spirit Guardians, D77) -- read off the causing
 * spell's own text (D27) rather than hand-coded per spell, in `zones.ts`.
 *
 * `zones`/`m` are optional and default to none, so every existing caller that
 * only wants the base rate (tests included) is unaffected; a caller that
 * knows the encounter passes both.
 */
export function speedOf(c           , zones         = [], m            )         {
  const cls = movementClass(c);
  const base = cls === 'flying' ? flySpeed(c)
    : cls === 'swimming' ? (c.speed.swim ?? 0)
      : (c.speed.walk ?? 0);
  // Restrained, Grappled, and anything Incapacitated (Paralyzed, Petrified,
  // Stunned, Unconscious among them) pin this at 0 -- previously a rule
  // written in conditions.ts (`effectiveSpeed`) with no caller anywhere in
  // the engine (D63), so a Restrained goblin still walked away from the web.
  let speed = speedWith(c, effectiveSpeed(c, base));
  if (speed > 0 && m && !givesAny(c, 'freeMove')) {
    const halved = zones.some(z => z.slowsOthers && !z.exempt.includes(c.id) && combatantInZone(m, z, c));
    if (halved) speed = Math.floor(speed / 2);
  }
  return speed;
}

/**
 * Movement cost of entering a cell for a given movement class, in cells.
 * Infinity means impassable. D20's height classes decide who clears what.
 */
export function enterCost(m           , i        , cls               )         {
  const t = terrainAt(m, i);
  switch (t.height) {
    case 'full': return Infinity;                       // walls stop everyone
    case 'low': return cls === 'flying' ? 1 : Infinity; // boulders, trees: fly over
    case 'chasm': return cls === 'flying' ? 1 : Infinity;
    case 'water': return cls === 'ground' ? 2 : 1;
    default: return cls === 'flying' ? 1 : t.cost;      // flyers ignore rubble
  }
}

/**
 * D22: a creature occupies a square of `footprint` cells per side, anchored at
 * `position` (its top-left cell). Occupancy is keyed by map cell index.
 */
                            
                                       
                              
                                                                                
                                         
 

/** Every cell a creature stands on, given its anchor and footprint. */
export function occupiedCells(m           , anchor       , footprint        )           {
  const out           = [];
  for (let dy = 0; dy < footprint; dy++) {
    for (let dx = 0; dx < footprint; dx++) {
      const x = anchor.x + dx;
      const y = anchor.y + dy;
      if (inBounds(m, x, y)) out.push(idx(m, x, y));
    }
  }
  return out;
}

/**
 * `objects` (D80): a blocking, unbroken object's cells are folded into
 * `byCell` under a key (`object:<id>`) that never matches a combatant id and
 * is never added to `sideOf` -- so `footprintFits`'s occupant check
 * (`sideOf.get(occupant) !== moverSide`) reads it as `undefined !==
 * moverSide`, always true, which blocks *both* sides. An object has no side
 * to pass through the way an ally does.
 */
export function occupancyOf(m           , combatants             , objects                    = [])            {
  const byCell = new Map                ();
  const sideOf = new Map                           ();
  for (const c of combatants) {
    sideOf.set(c.id, c.side);
    if (!c.position || c.hp <= 0) continue;
    for (const i of occupiedCells(m, c.position, c.footprint)) byCell.set(i, c.id);
  }
  for (const o of objects) {
    if (!o.blocks || o.broken) continue;
    for (const i of occupiedCells(m, o.position, o.footprint)) byCell.set(i, `object:${o.id}`);
  }
  return { byCell, sideOf };
}

const occupantAt = (occ                  , i        )                =>
  occ?.byCell.get(i) ?? null;

/**
 * Whether a creature's whole footprint fits with its anchor at (x, y): every
 * cell in bounds, passable for its movement class, and not held by an enemy.
 */
export function footprintFits(
  m           ,
  x        ,
  y        ,
  footprint        ,
  cls               ,
  occ                  ,
  moverId        ,
  moverSide                   ,
)          {
  for (let dy = 0; dy < footprint; dy++) {
    for (let dx = 0; dx < footprint; dx++) {
      const cx = x + dx;
      const cy = y + dy;
      if (!inBounds(m, cx, cy)) return false;
      const i = idx(m, cx, cy);
      if (!Number.isFinite(enterCost(m, i, cls))) return false;
      const occupant = occupantAt(occ, i);
      // You may pass through an ally's space but never an enemy's.
      if (occupant && occupant !== moverId && occ .sideOf.get(occupant) !== moverSide) return false;
    }
  }
  // Half way over a 10 ft ledge is somewhere to pass, not to stop (`canStopAt`).
  return cls === 'flying' || levelSpread(m, { x, y }, footprint) <= 2;
}

/**
 * A difficult-terrain zone's cost for entering one cell, for one mover: 2
 * (double, same as rubble) when the cell is covered by a zone that imposes
 * it and the mover is not exempt from it, else 1. Never stacks with terrain
 * that is already difficult -- 5e does not charge twice for two sources of
 * the same slow, so the caller takes the worse of this and the terrain's own
 * cost, not their sum. Flyers pass over it exactly as they pass over rubble
 * (`enterCost`'s own rule), so it never applies to them.
 */
function zoneCostAt(zones        , cell        , moverId        , cls               )         {
  if (!zones.length) return 1;
  let cost = 1;
  for (const z of zones) {
    // A wall is as high as anybody here flies.
    if (cls === 'flying' && !z.wall) continue;
    if (z.difficultTerrain && !z.exempt.includes(moverId) && z.cells.includes(cell)) cost = Math.max(cost, z.moveCost ?? 2);
  }
  return cost;
}

/** The worst terrain cost across a footprint: one foot in rubble slows it all. */
function footprintCost(
  m           , x        , y        , footprint        , cls               ,
  zones         = [], moverId = '',
  /** Freedom of Movement: whatever can be crossed at all costs one. `land`: but for water. */
  free                   = false,
  /** Walks on water. */
  wades = false,
)         {
  let worst = 1;
  for (let dy = 0; dy < footprint; dy++) {
    for (let dx = 0; dx < footprint; dx++) {
      if (!inBounds(m, x + dx, y + dy)) return Infinity;
      const i = idx(m, x + dx, y + dy);
      const ground = wades && terrainAt(m, i).height === 'water' ? 1 : enterCost(m, i, cls);
      worst = Math.max(worst, free && Number.isFinite(ground) && !(free === 'land' && terrainAt(m, i).height === 'water') ? 1 : ground, free ? 1 : zoneCostAt(zones, i, moverId, cls));
    }
  }
  return worst;
}

/** D80: altitude band 1 is treated as ~15 ft up (the owner's "minimum rule"). */
export const BAND_FEET = 15;

/**
 * Distance between two creatures, measuring from the nearest cells of their
 * footprints rather than their anchors (D22). Two adjacent Huge creatures are
 * 5 ft apart, not 15.
 *
 * D80 folds in altitude: a band difference adds vertical feet (15 ft per
 * band), combined with the horizontal distance the way 5e already combines
 * diagonals with orthogonals (D4) -- the larger of the two, not their sum,
 * which is what "include 15 ft of vertical distance in range checks" asks
 * for without inventing a new distance metric. Two band-0 creatures see no
 * change at all (`vert` is 0).
 *
 * D100 adds the level of the ground each stands on, so pass the map: without it
 * the ground is taken to be flat.
 */
export function creatureDistance(a           , b           , m            )         {
  if (!a.position || !b.position) return Infinity;
  const horiz = rectDistance(a.position, a.footprint, b.position, b.footprint);
  const up = (c           ) => (c.band ?? 0) * BAND_FEET + groundLevel(m, c.position , c.footprint) * CELL_FEET;
  return Math.max(horiz, Math.abs(up(a) - up(b)));
}

/** `rectDistance` with the ground's levels counted: for squares nobody stands on yet, and for things. */
export function groundDistance(m           , a       , an        , b       , bn        )         {
  return Math.max(rectDistance(a, an, b, bn), Math.abs(groundLevel(m, a, an) - groundLevel(m, b, bn)) * CELL_FEET);
}

export function rectDistance(a       , an        , b       , bn        )         {
  const dx = Math.max(0, Math.max(a.x - (b.x + bn - 1), b.x - (a.x + an - 1)));
  const dy = Math.max(0, Math.max(a.y - (b.y + bn - 1), b.y - (a.y + an - 1)));
  return Math.max(dx, dy) * CELL_FEET;
}

/**
 * You may move *through* an ally's space but never *stop* in one, so ending a
 * move needs a stricter check than pathing through does.
 */
export function canStopAt(
  m           ,
  anchor       ,
  footprint        ,
  occ                  ,
  moverId        ,
)          {
  for (const i of occupiedCells(m, anchor, footprint)) {
    const occupant = occupantAt(occ, i);
    if (occupant && occupant !== moverId) return false;
  }
  return levelSpread(m, anchor, footprint) <= 1;
}

/**
 * Whether a creature could be put down at a square it did not walk to: shoved
 * there, or teleported. `canStopAt` alone asks only who is standing there, and
 * both used to end inside walls and off the map.
 */
export function canStand(m           , at       , c           , occ                  )          {
  return footprintFits(m, at.x, at.y, c.footprint, movementClass(c), occ, c.id, c.side)
    && canStopAt(m, at, c.footprint, occ, c.id);
}

/** The cell a creature sees and is seen from: the middle of its footprint. */
export function sightCell(c           )        {
  const off = Math.floor((c.footprint - 1) / 2);
  return { x: c.position .x + off, y: c.position .y + off };
}

                          
                                                                              
                     
                                                                           
                   
                                                                                                     
                   
                                                                                 
                     
                 
                 
 

const NEIGHBOURS = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
]         ;

/**
 * Dijkstra from one origin, capped at a movement budget (D17: one pass per turn
 * answers reachability, approach cells and retreat cells all at once).
 *
 * Only a few small edge weights exist, so a bucket queue keeps this linear rather
 * than paying for a binary heap.
 *
 * Uniform cost means most squares have several equally cheap routes, and the
 * bucket queue would otherwise keep whichever predecessor happened to reach a
 * cell first -- visibly a dog-leg some of the time (a 30 ft move that goes up
 * before it goes across). `dist` breaks that tie: the accumulated Euclidean
 * length of the route so far, alongside its feet cost. It costs nothing to
 * know which destination the player will eventually ask for, because it
 * doesn't need to -- a route that wanders costs strictly more *length* than a
 * direct one for the same *fee*, so minimising it while the fee stays tied is
 * exactly "stay near the straight line" without ever computing one. Movement
 * cost itself is untouched: this only decides which same-cost predecessor
 * wins, one comparison per edge, so it is still the one pass per turn
 * ARCHITECTURE.md asks for.
 */
export function costMap(
  m           ,
  origin       ,
  budgetFeet        ,
  mover           ,
  occ                   = null,
  /** Difficult-terrain zones (Web, D77): read for `zoneCostAt`, ignored by
   * anyone who does not pass any -- every pre-existing call site (and test)
   * still gets plain terrain cost. */
  zones         = [],
)          {
  const n = m.width * m.height;
  const cost = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const leap = new Int32Array(n).fill(-1);
  const jumper = jumperOf(mover), leaps = jumper && leapsOf(m);
  // The Jump spell: anywhere in sight within its feet, up or down, once.
  const sprung = new Uint8Array(n), spring = (mover.boons ?? []).find(b => b.leap && !b.leap.used)?.leap;
  // Not part of the public CostMap: only ever compared against itself, while
  // building this one field.
  const dist = new Float64Array(n).fill(Infinity);
  const cls = movementClass(mover);
  const climber = climbs(mover), wades = givesAny(mover, 'wades');
  const sure = givesAny(mover, 'freeMove') ? true : givesAny(mover, 'surefoot') ? 'land' : false;
  const start = idx(m, origin.x, origin.y);

  cost[start] = 0;
  dist[start] = 0;
  // Buckets indexed by cost in cells; the weights are small, so the queue is dense.
  const buckets             = [[start]];

  /** What it takes to land `l`, in feet, or Infinity: somebody is in the way, or there is no room. */
  const landing = (l      )         => {
    const at = xy(m, l.to);
    if (!footprintFits(m, at.x, at.y, 1, cls, occ, mover.id, mover.side)) return Infinity;
    const level = m.levels?.[l.from] ?? 0;
    for (const i of l.over) {
      const who = occupantAt(occ, i);
      if (who && level - (m.levels?.[i] ?? 0) < 2 && occ .sideOf.get(who) !== mover.side) return Infinity;
    }
    return (l.gap + 1) * CELL_FEET;
  };
  const jump = (cur        , l      , before        , steps        ) => {
    const nd = cost[cur] + before + landing(l), far = dist[cur] + steps + (l.gap + 1);
    if (!(nd <= budgetFeet) || nd > cost[l.to] || (nd === cost[l.to] && far >= dist[l.to])) return;
    const tie = nd === cost[l.to];
    cost[l.to] = nd; dist[l.to] = far; from[l.to] = cur; leap[l.to] = l.from; sprung[l.to] = sprung[cur];
    if (!tie) (buckets[nd / CELL_FEET] ??= []).push(l.to);
  };

  for (let d = 0; d < buckets.length; d++) {
    const bucket = buckets[d];
    if (!bucket) continue;
    for (let k = 0; k < bucket.length; k++) {
      const cur = bucket[k];
      if (cost[cur] * (1 / CELL_FEET) < d) continue; // stale entry
      const { x, y } = xy(m, cur);

      if (leaps) {
        for (const l of leaps.from.get(cur) ?? []) if (l.gap <= jumper .stand) jump(cur, l, 0, 0);
        // Two squares in a straight line and off: the run-up is part of the one step, so the way back is known.
        for (const [dx, dy] of NEIGHBOURS) {
          const up = jumper .up ?? 2;
          if (!inBounds(m, x + dx * up, y + dy * up)) continue;
          const edge = leaps.from.get(idx(m, x + dx * up, y + dy * up))?.find(l => l.dx === dx && l.dy === dy);
          if (!edge || edge.gap <= jumper .stand || edge.gap > jumper .run) continue;
          let before = 0;
          for (let k = 1; k <= up && Number.isFinite(before); k++) {
            const at = { x: x + dx * k, y: y + dy * k };
            before += footprintFits(m, at.x, at.y, 1, cls, occ, mover.id, mover.side)
              ? (footprintCost(m, at.x, at.y, 1, cls, zones, mover.id, sure, wades) + climbCost(m, { x: at.x - dx, y: at.y - dy }, at, 1, cls, climber)) * CELL_FEET
              : Infinity;
          }
          jump(cur, edge, before, up);
        }
      }

      if (spring && !sprung[cur] && cost[cur] + spring.cost <= budgetFeet) {
        const far = Math.floor(spring.feet / CELL_FEET), nd = cost[cur] + spring.cost;
        for (let dy = -far; dy <= far; dy++) {
          for (let dx = -far; dx <= far; dx++) {
            const to = { x: x + dx, y: y + dy }, long = Math.max(Math.abs(dx), Math.abs(dy));
            if (long < 2 || !inBounds(m, to.x, to.y)) continue;
            const t = idx(m, to.x, to.y);
            if (nd >= cost[t] || !canStand(m, to, mover, occ)) continue;
            // Seen from the top of the jump, a head above the higher end.
            const peak = Math.max(m.levels?.[cur] ?? 0, m.levels?.[t] ?? 0) + 1;
            if (groundDistance(m, { x, y }, mover.footprint, to, mover.footprint) > spring.feet || !hasLineOfSight(m, { x, y }, to, [], peak - (m.levels?.[cur] ?? 0), peak - (m.levels?.[t] ?? 0))) continue;
            cost[t] = nd; dist[t] = dist[cur] + Math.hypot(dx, dy); from[t] = cur; leap[t] = cur; sprung[t] = 1;
            (buckets[nd / CELL_FEET] ??= []).push(t);
          }
        }
      }

      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(m, nx, ny)) continue;
        const next = idx(m, nx, ny);

        // D22: the anchor may only move where the whole footprint fits.
        if (!footprintFits(m, nx, ny, mover.footprint, cls, occ, mover.id, mover.side)) continue;

        const step = footprintCost(m, nx, ny, mover.footprint, cls, zones, mover.id, sure, wades)
          + climbCost(m, { x, y }, { x: nx, y: ny }, mover.footprint, cls, climber);
        if (!Number.isFinite(step)) continue;

        const nd = cost[cur] + step * CELL_FEET;
        if (nd > budgetFeet || nd > cost[next]) continue;
        // A genuine tie is only worth taking when it is also the straighter
        // route in; anything strictly cheaper is always taken.
        const tie = nd === cost[next];
        const nDist = dist[cur] + (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1);
        if (tie && nDist >= dist[next]) continue;

        cost[next] = nd;
        dist[next] = nDist;
        from[next] = cur;
        leap[next] = -1;
        sprung[next] = sprung[cur];
        // A tie changes only which predecessor wins, never the cost -- `next`
        // is already queued from whichever arrival first made it finite, so
        // re-queuing here would only process it twice.
        if (!tie) {
          const bd = nd / CELL_FEET;
          (buckets[bd] ??= []).push(next);
        }
      }
    }
  }
  return { cost, from, leap, sprung, origin: start, budget: budgetFeet };
}

/** Cheapest path to a cell as a list of points, excluding the origin. A jump is one long step: its two ends, and nothing between. */
export function pathTo(m           , cm         , target        )          {
  if (!Number.isFinite(cm.cost[target])) return [];
  const out          = [];
  let cur = target;
  while (cur !== cm.origin && cur !== -1) {
    out.push(xy(m, cur));
    const off = cm.leap[cur], back = cm.from[cur];
    if (off !== -1 && off !== back) {
      const a = xy(m, back), b = xy(m, off);
      out.push(b, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
    cur = back;
  }
  return out.reverse();
}

/** The jumps in a path, as pairs of squares: the only steps longer than one square. */
export function jumpsIn(from       , path         )                               {
  return path.map((to, i) => ({ from: i ? path[i - 1] : from, to })).filter(s => rectDistance(s.from, 1, s.to, 1) > CELL_FEET);
}

/**
 * Uncapped distance-to-nearest-origin field (D19). One pass serves every monster
 * of a movement class: walk downhill to approach, uphill to retreat, and an
 * infinity means the target genuinely cannot be reached.
 */
export function flowField(
  m           ,
  origins         ,
  cls               ,
  footprint = 1,
  climber = false,
  jumper                = null,
  /** What stands on the board for good, to be walked round: a post, a barrel, a cart. Creatures move, so they are left out. */
  objects                    = [],
)               {
  const leaps = jumper && leapsOf(m), things = objects.some(o => o.blocks && !o.broken) ? occupancyOf(m, [], objects).byCell : null;
  const n = m.width * m.height;
  const cost = new Float64Array(n).fill(Infinity);
  const buckets             = [[]];

  for (const o of origins) {
    if (!inBounds(m, o.x, o.y)) continue;
    const i = idx(m, o.x, o.y);
    cost[i] = 0;
    buckets[0].push(i);
  }

  for (let d = 0; d < buckets.length; d++) {
    const bucket = buckets[d];
    if (!bucket) continue;
    for (let k = 0; k < bucket.length; k++) {
      const cur = bucket[k];
      if (cost[cur] / CELL_FEET < d) continue;
      const { x, y } = xy(m, cur);
      for (const l of leaps?.to.get(cur) ?? []) {
        if (l.gap > jumper .run) continue;
        let at = l.from, step = l.gap + 1;
        if (l.gap > jumper .stand) {   // back along the run-up
          const off = xy(m, l.from);
          for (let k = 1; k <= (jumper .up ?? 2) && Number.isFinite(step); k++) {
            const a = { x: off.x - l.dx * k, y: off.y - l.dy * k }, b = { x: a.x + l.dx, y: a.y + l.dy };
            if (!inBounds(m, a.x, a.y) || !Number.isFinite(enterCost(m, idx(m, a.x, a.y), cls))) { step = Infinity; break; }
            step += enterCost(m, idx(m, b.x, b.y), cls) + climbCost(m, a, b, 1, cls, climber);
            at = idx(m, a.x, a.y);
          }
        }
        const nd = cost[cur] + step * CELL_FEET;
        if (nd < cost[at]) { cost[at] = nd; (buckets[nd / CELL_FEET] ??= []).push(at); }
      }
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(m, nx, ny)) continue;
        const next = idx(m, nx, ny);
        if (things && occupiedCells(m, { x: nx, y: ny }, footprint).some(i => things.has(i))) continue;
        // `footprintFits`'s rule: nobody large hangs over a drop of 15 ft or more on the way.
        if (footprint > 1 && cls !== 'flying' && levelSpread(m, { x: nx, y: ny }, footprint) > 2) continue;
        // Footprint-aware, so a Large creature is not routed through a gap it
        // cannot fit through and left oscillating against the wall.
        // The field spreads out from the goal, so the step it stands for is the
        // one back: out of `next` and into this square.
        const step = (footprint > 1
          ? footprintCost(m, nx, ny, footprint, cls)
          : enterCost(m, next, cls))
          + climbCost(m, { x: nx, y: ny }, { x, y }, footprint, cls, climber);
        if (!Number.isFinite(step)) continue;
        const nd = cost[cur] + step * CELL_FEET;
        if (nd >= cost[next]) continue;
        cost[next] = nd;
        (buckets[nd / CELL_FEET] ??= []).push(next);
      }
    }
  }
  return cost;
}

/**
 * Line of sight between two cells, blocked only by walls -- a tree gives
 * three-quarters cover without hiding what is behind it.
 * Memoized per map for the whole encounter (D17) -- walls do not move.
 *
 * `objects` (D80): a blocking, unbroken object also blocks sight, checked on
 * top of and never instead of the memoized wall-only result -- objects can be
 * destroyed mid-fight, so this half is recomputed every call rather than
 * cached with the walls. Defaults to none, so every pre-existing call site
 * (and test) sees exactly the old, wall-only behaviour.
 */
export function hasLineOfSight(
  m           , a       , b       , objects                    = [],
  /** How far each end is above its own ground, in levels: a hovering flyer (D84). Only matters where the map has levels. */
  aloftA = 0, aloftB = 0,
)          {
  const ia = idx(m, a.x, a.y);
  const ib = idx(m, b.x, b.y);
  if (m.levels && (aloftA || aloftB)) {
    const clear = ia < ib ? traceSight(m, a, b, aloftA, aloftB) : traceSight(m, b, a, aloftB, aloftA);
    return clear && !(objects.length && blockedByObjects(m, a, b, objects));
  }
  const key = ia < ib ? ia * 1_000_003 + ib : ib * 1_000_003 + ia;
  let wallsClear = m.sightCache.get(key);
  if (wallsClear === undefined) {
    // Always traced from the same end: the line between two cells can clip a
    // corner one way and not the other. Traced from whoever asked first, the
    // answer hung on the order of the asking, which a reload forgets (D96).
    wallsClear = ia < ib ? traceSight(m, a, b) : traceSight(m, b, a);
    m.sightCache.set(key, wallsClear);
  }
  if (!wallsClear) return false;
  if (!objects.length) return true;
  return !blockedByObjects(m, a, b, objects);
}

/** The object-blocking half of `hasLineOfSight`, unmemoized (see there). */
function blockedByObjects(m           , a       , b       , objects                   )          {
  const blocking = new Set        ();
  for (const o of objects) {
    if (!o.blocks || o.broken) continue;
    for (const i of occupiedCells(m, o.position, o.footprint)) blocking.add(i);
  }
  if (!blocking.size) return false;

  let x0 = a.x, y0 = a.y;
  const x1 = b.x, y1 = b.y;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    if (!(x0 === a.x && y0 === a.y) && !(x0 === x1 && y0 === y1)) {
      if (blocking.has(idx(m, x0, y0))) return true;
    }
    if (x0 === x1 && y0 === y1) return false;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
  }
}

function traceSight(m           , a       , b       , aloftA = 0, aloftB = 0)          {
  // Supercover line between cell centres; a blocking cell strictly between the
  // endpoints breaks sight, and so does ground that rises above the line
  // between the two heads (D100).
  const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  const eyeA = groundLevel(m, a) + aloftA + HEAD;
  const eyeB = groundLevel(m, b) + aloftB + HEAD;
  let k = 0;
  let x0 = a.x, y0 = a.y;
  const x1 = b.x, y1 = b.y;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  for (;;) {
    if (!(x0 === a.x && y0 === a.y) && !(x0 === x1 && y0 === y1)) {
      const i = idx(m, x0, y0);
      if (terrainAt(m, i).blocksSight) return false;
      if (m.levels && m.levels[i] >= eyeA + (eyeB - eyeA) * k / steps) return false;
    }
    if (x0 === x1 && y0 === y1) return true;
    k++;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
  }
}

const COVER_RANK                             = {
  none: 0, half: 1, 'three-quarters': 2, total: 3,
};

/**
 * Cover the target enjoys against an attacker at `from` (§8.6). Terrain cover
 * and intervening creatures both count; the best one applies.
 *
 * On ground with levels (D100) a lip of ground that hides the target's feet is
 * half cover, and an attacker 10 ft or more above sees over what stands low
 * between them, unless the target is right behind it.
 *
 * Whoever stands right behind something low shoots over it (D100): it shelters
 * them and not their target, or cover would never be worth taking. When the
 * target is right behind the same thing, it shelters both.
 */
export function coverBetween(
  m           ,
  from       ,
  to       ,
  occ                   = null,
  objects                    = [],
  aloftFrom = 0,
  aloftTo = 0,
)             {
  if (!hasLineOfSight(m, from, to, objects, aloftFrom, aloftTo)) return 'total';

  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  const eye = groundLevel(m, from) + aloftFrom + HEAD;
  const feet = groundLevel(m, to) + aloftTo;
  const above = eye - HEAD - feet >= HIGH_GROUND_LEVELS;
  /** The height, on step `k`, of the line from the attacker's eyes to the target's feet. */
  const lineAt = (k        ) => eye + (feet - eye) * k / steps;
  const overIt = (i        , top        , k        ) =>
    Boolean(m.levels) && above && steps - k > 1 && lineAt(k) > m.levels [i] + top;
  let k = 0;

  let best             = 'none';
  let x0 = from.x, y0 = from.y;
  const x1 = to.x, y1 = to.y;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  for (;;) {
    const isEnd = (x0 === from.x && y0 === from.y) || (x0 === x1 && y0 === y1);
    if (!isEnd) {
      const i = idx(m, x0, y0);
      const t = terrainAt(m, i);
      const leaning = k === 1 && steps > 2 && t.cover === 'half';
      if (COVER_RANK[t.cover] > COVER_RANK[best] && !leaning && !overIt(i, t.glyph === 'T' ? TREE_TOP : LOW_TOP, k)) best = t.cover;
      // A creature in the way grants half cover (2024).
      if (occ && occ.byCell.has(i) && COVER_RANK.half > COVER_RANK[best] && !overIt(i, HEAD, k)) {
        best = 'half';
      }
      if (m.levels && COVER_RANK.half > COVER_RANK[best] && m.levels[i] > lineAt(k)) best = 'half';
    }
    if (x0 === x1 && y0 === y1) return best;
    k++;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
  }
}

/** Anything that fills squares: a creature, or where one would stand. */
                                                                                                                         

const aloft = (b      )         => (b.band ?? 0) * BAND_FEET / CELL_FEET;

/** The middle first, since it settles nearly every question, then the rest. */
function* sightLines(a      , b      )                            {
  const cells = (o      )          => {
    const mid = Math.floor((o.footprint - 1) / 2);
    const out = [{ x: o.position.x + mid, y: o.position.y + mid }];
    for (let y = 0; y < o.footprint; y++) {
      for (let x = 0; x < o.footprint; x++) {
        if (x !== mid || y !== mid) out.push({ x: o.position.x + x, y: o.position.y + y });
      }
    }
    return out;
  };
  const to = cells(b);
  for (const from of cells(a)) for (const t of to) yield [from, t];
}

/**
 * Whether two bodies can see each other from any square they fill (D97). Judged
 * from the middle alone, a Large creature and a hero side by side round a
 * pillar's corner were each fully hidden from the other, and fought for ever.
 */
export function bodySees(m           , a      , b      , objects                    = [])          {
  for (const [p, q] of sightLines(a, b)) if (hasLineOfSight(m, p, q, objects, aloft(a), aloft(b))) return true;
  return false;
}

/**
 * Cover between two bodies: the middle's answer, unless that is total. Then it
 * is the least cover from any other pair of squares (D97).
 */
export function bodyCover(
  m           , a      , b      , occ                   = null, objects                    = [],
)             {
  let best             = 'total';
  let middle = true;
  for (const [p, q] of sightLines(a, b)) {
    const c = coverBetween(m, p, q, occ, objects, aloft(a), aloft(b));
    if (middle && c !== 'total') return c;
    middle = false;
    if (COVER_RANK[c] < COVER_RANK[best]) best = c;
    if (best === 'none') break;
  }
  return best;
}

/** Cells a creature threatens with a melee reach, for opportunity attacks. */
export function threatenedCells(m           , from       , reachFeet        )           {
  const r = Math.max(1, Math.round(reachFeet / CELL_FEET));
  const out           = [];
  for (let y = from.y - r; y <= from.y + r; y++) {
    for (let x = from.x - r; x <= from.x + r; x++) {
      if (!inBounds(m, x, y)) continue;
      if (x === from.x && y === from.y) continue;
      out.push(idx(m, x, y));
    }
  }
  return out;
}

export function renderAscii(m           , occ                      )           {
  const rows           = [];
  for (let y = 0; y < m.height; y++) {
    let row = '';
    for (let x = 0; x < m.width; x++) {
      const i = idx(m, x, y);
      row += occ?.get(i) ?? m.cells[i];
    }
    rows.push(row);
  }
  return rows;
}
