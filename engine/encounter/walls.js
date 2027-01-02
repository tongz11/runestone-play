// Walls a spell raises (D129, stage 4): of fire, stone, ice, force, thorns, wind and blades.
//
// One that harms, hides or turns arrows is a lingering area like any other, in a line (zone-effects.ts).
// A solid one goes into the fight's own map as wall squares, so walking, sight, cover, blasts and the
// computer player all meet it as they meet any wall; what can be broken is an object on each square.
import { rollSave } from '../saves.js?v=mye0g5ha';
import { saveEffectFor } from '../spells.js?v=mye0g5ha';
                                              
import { numbersFor } from '../magic.js?v=mye0g5ha';
import { ruleOf } from '../effects.js?v=mye0g5ha';
                                              
import {
  CELL_FEET, bodySees, canStand, costMap, enterCost, groundDistance, idx, inBounds, movementClass, occupiedCells, speedOf, terrainAt, withGlyphs, xy,
} from '../grid.js?v=mye0g5ha';
                                                  
import * as C from '../conditions.js?v=mye0g5ha';
                                                    
                                                      
                                                         
import { newZoneId } from '../zones.js?v=mye0g5ha';
                                        
import { say, spiral } from './shared.js?v=mye0g5ha';
import { occupancy } from './targeting.js?v=mye0g5ha';
import { catchOne, placeZone, zonesEntered } from './zone-effects.js?v=mye0g5ha';
import { saveAndSay } from './spellcasting.js?v=mye0g5ha';

                                                                                     

/** What the player drew, worked out: the squares in order, how far along each is, and which side of it a square is on. */
                                                                                                                      

/** The corners as given: a lone square where nothing else was drawn. */
const corners = (cast      )          => cast.path?.length ? cast.path : cast.at ? [cast.at] : [];

/** Every square from corner to corner, as long as the wall lasts. Diagonals are filled in: nobody slips or sees through a gap. */
function along(path         , squares        )                    {
  const out                    = [[path[0], 0]];
  let at = path[0], n = 0;
  for (const to of path.slice(1)) {
    const from = at, steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    for (let k = 1; k <= steps; k++) {
      if (++n >= squares) return out;
      const p = { x: Math.round(from.x + (to.x - from.x) * k / steps), y: Math.round(from.y + (to.y - from.y) * k / steps) };
      if (p.x !== at.x && p.y !== at.y) out.push([{ x: p.x, y: at.y }, n]);
      out.push([p, n]);
      at = p;
    }
  }
  return out;
}

/** The edge of a square, `across` wide, round a middle. */
function around(at       , across        )                    {
  const x0 = at.x - Math.floor((across - 1) / 2), y0 = at.y - Math.floor((across - 1) / 2), last = across - 1, out          = [];
  for (let i = 0; i < last; i++) out.push({ x: x0 + i, y: y0 });
  for (let i = 0; i < last; i++) out.push({ x: x0 + last, y: y0 + i });
  for (let i = 0; i < last; i++) out.push({ x: x0 + last - i, y: y0 + last });
  for (let i = 0; i < last; i++) out.push({ x: x0, y: y0 + last - i });
  return out.map((p, i) => [p, i]);
}

/** Which side of the line a square is on: more than 0, less than 0, or on it. */
function sideOf(path         , p       )         {
  let best = 0, least = Infinity;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
    if (!len) continue;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
    const d = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    if (d < least - 1e-9) { least = d; best = Math.sign(dx * (p.y - a.y) - dy * (p.x - a.x)); }
  }
  return best;
}

/** What this cast would raise, and why it cannot. Asked before anything is spent, by the board and by the computer. */
export function wallPlan(e           , c           , s           , cast      , heat = true)           {
  const rule = ruleOf(s.name) .wall , path = corners(cast), none = (why        )           => ({ cells: [], step: [], hot: [], far: () => false, why });
  if (!path.length || !c.position) return none(`${s.name} needs a place.`);
  if (path.length > 12 || path.some(p => !Number.isInteger(p.x) || !Number.isInteger(p.y) || !inBounds(e.map, p.x, p.y))) return none('That is off the board.');
  if (cast.ring && !rule.ring) return none(`${s.name} does not close in a ring.`);
  if (!cast.ring && rule.straight && path.length > 2) return none(`${s.name} is straight.`);
  const reach = (p       )         => groundDistance(e.map, c.position , c.footprint, p, 1);
  const line = (cast.ring ? around(path[0], rule.ring ) : along(path, rule.squares)).filter(([p]) => inBounds(e.map, p.x, p.y));
  const far = cast.ring ? path[0] : line.map(([p]) => p).find(p => reach(p) > s.range ) ?? path[0];
  if (reach(far) > s.range ) return none(`Out of range: ${reach(far)} ft, range ${s.range} ft.`);
  if (![path[0], ...line.map(([p]) => p)].some(p => bodySees(e.map, c        , { position: p, footprint: 1 }, e.objects))) return none('No line of sight to any of it.');

  // What is solid already stays as it is, and the wall stands against it.
  const solid = new Set(e.objects.filter(o => o.blocks && !o.broken).flatMap(o => occupiedCells(e.map, o.position, o.footprint))), seen = new Set        ();
  const cells           = [], step           = [];
  for (const [p, n] of line) {
    const i = idx(e.map, p.x, p.y);
    if (seen.has(i) || solid.has(i) || terrainAt(e.map, i).height === 'full') continue;
    seen.add(i); cells.push(i); step.push(n);
  }
  if (!cells.length) return none('There is no room for it there.');

  // The far side is the one away from the caster, unless they turn it round.
  const at = path[0], me = c.position;
  const drawn = path.some(p => p.x !== at.x || p.y !== at.y) ? path : [at, { x: at.x - (at.y - me.y || (at.x === me.x ? 1 : 0)), y: at.y + (at.x - me.x) }];
  const inside = (p       )          => { const x0 = at.x - Math.floor((rule.ring  - 1) / 2), y0 = at.y - Math.floor((rule.ring  - 1) / 2); return p.x > x0 && p.y > y0 && p.x < x0 + rule.ring  - 1 && p.y < y0 + rule.ring  - 1; };
  const side = (p       )         => (cast.ring ? (inside(p) ? 1 : -1) : sideOf(drawn, p)), mine = side(me) || -1;
  const beyond = (p       )          => side(p) === (cast.flip ? mine : -mine);
  const near = heat ? rule.near ?? 0 : 0, hot = !near ? [] : e.map.cells.flatMap((_, i) => {
    const p = xy(e.map, i);
    if (seen.has(i) || !beyond(p) || terrainAt(e.map, i).height === 'full') return [];
    return cells.some(j => { const q = xy(e.map, j); return Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) <= near && bodySees(e.map, { position: q, footprint: 1 }, { position: p, footprint: 1 }, e.objects); }) ? [i] : [];
  });
  return { cells, step, hot, far: beyond };
}

/** Whoever stands on any of these squares, the fallen too. */
export const standingOn = (e           , cells          )              =>
  e.combatants.filter(t => t.position && occupiedCells(e.map, t.position, t.footprint).some(i => cells.includes(i)));

/** Raises it, once it is paid for. */
export function raiseWall(e           , c           , s           , castAt        , cast      )       {
  const entry = ruleOf(s.name) , rule = entry.wall , plan = wallPlan(e, c, s, cast);
  if (plan.why) { say(e, c, 'note', `  ${plan.why}`); return; }
  const at = corners(cast)[0];
  if (rule.solid) { build(e, c, s, castAt, rule, plan); return; }
  const zone = placeZone(e, c, s, plan.cells, at, castAt, {
    wall: rule.look, ...(plan.hot.length ? { hot: plan.hot } : {}), ...(rule.cover ? { cover: true          } : {}), ...(rule.turnsShots ? { turnsShots: true          } : {}),
  });
  // What it does as it appears is not what it does from then on.
  if (zone?.effect && rule.later) {
    const { count, die, type, perSlot = 0, sure } = rule.later;
    zone.effect = { ...zone.effect, damage: [{ count: count + perSlot * (castAt - s.level), die, bonus: 0, type }], ...(sure ? { sure: true          } : {}) };
  }
}

function build(e           , c           , s           , castAt        , rule          , plan          )       {
  const solid = rule.solid , on = standingOn(e, plan.cells), id = newZoneId();
  const before = new Map(solid.encloses ? e.combatants.filter(t => t.position && t.hp > 0).map(t => [t.id, regionOf(e, t)]) : []);
  plan.cells.forEach((cell, n) => e.objects.push({
    id: `${id}-${n}`, name: solid.name, position: xy(e.map, cell), footprint: 1, blocks: true, broken: false,
    ...(solid.hp ? { ac: solid.ac, hp: solid.hp, maxHp: solid.hp } : {}), ...(solid.clear ? { clear: true          } : {}),
    // A panel is ten feet: two squares that stand or break as one.
    wall: {
      spell: s.name, casterId: c.id, part: `${id}/${Math.floor(plan.step[n] / 2)}`, look: rule.look, over: e.map.cells[cell],
      ...(solid.immune ? { immune: solid.immune } : {}), ...(solid.vulnerable ? { vulnerable: solid.vulnerable } : {}),
      ...(solid.leaves ? { leaves: { ...solid.leaves, count: solid.leaves.count + solid.leaves.perSlot * (castAt - s.level), dc: numbersFor(c, s.name).dc } } : {}),
    },
  }));
  e.map = walled(e.map, e.objects);
  say(e, c, 'note', `  ${s.name}: ${ruleOf(s.name) .card}.`, { detail: { wall: plan.cells } });

  // "The creature is pushed to one side of the wall (you choose which side)."
  for (const t of on) {
    const was = t.position , occ = occupancy(e), spots = [...spiral(e.map, was)].filter(p => canStand(e.map, p, t, occ));
    const near = (p       )         => Math.max(Math.abs(p.x - was.x), Math.abs(p.y - was.y));
    const to = spots.find(p => near(p) <= 4 && plan.far(p)) ?? spots[0];
    if (!to) continue;
    t.position = to;
    say(e, c, 'note', `  ${t.name} is pushed aside, to (${to.x}, ${to.y}).`, { detail: { target: t.id, from: was, to, shoved: near(to) * CELL_FEET } });
    zonesEntered(e, t, was);
  }
  if (solid.strikes) {
    const effect = saveEffectFor(s, c, castAt), hit = on.filter(t => t.hp > 0);
    if (effect && hit.length) saveAndSay(e, c, effect, hit, () => 0);
  }
  if (solid.encloses) for (const t of e.combatants) if (t.position && t.hp > 0 && t.side !== c.side) slipOut(e, c, s, t, before.get(t.id) ?? null);
}

/** More squares than this is not being shut in, only being cut off. */
const CELL_ROOM = 40;
/** The squares somebody can walk to from where they are, or null when there are many. */
function regionOf(e           , t           )                     {
  const occ = new Set(e.objects.filter(o => o.blocks && !o.broken).flatMap(o => occupiedCells(e.map, o.position, o.footprint))), cls = movementClass(t);
  const start = idx(e.map, t.position .x, t.position .y), seen = new Set([start]), todo = [start];
  while (todo.length) {
    const p = xy(e.map, todo.pop() );
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!inBounds(e.map, p.x + dx, p.y + dy)) continue;
      const i = idx(e.map, p.x + dx, p.y + dy);
      if (seen.has(i) || occ.has(i) || !Number.isFinite(enterCost(e.map, i, cls))) continue;
      seen.add(i); todo.push(i);
      if (seen.size > CELL_ROOM) return null;
    }
  }
  return seen;
}

/** Shut in on all sides: a Dexterity save, and they are out again with their Reaction before it closes. */
function slipOut(e           , c           , s           , t           , before                    )       {
  const pen = regionOf(e, t);
  if (!pen || before) return;
  const r = rollSave(e.rng, t, 'dex', numbersFor(c, s.name).dc);
  const occ = occupancy(e), most = speedOf(t, e.zones, e.map), was = t.position ;
  const ready = r.success && !e.reactionsUsed.has(t.id) && C.canAct(t) && most > 0;
  const to = ready ? [...spiral(e.map, was)].find(p => !pen.has(idx(e.map, p.x, p.y)) && Math.max(Math.abs(p.x - was.x), Math.abs(p.y - was.y)) * CELL_FEET <= most && canStand(e.map, p, t, occ)) : undefined;
  say(e, c, 'note', `  ${t.name} ${to ? 'gets out before it closes' : 'is shut in'} (${r.automatic ? 'auto-fail' : r.roll.total} vs DC ${numbersFor(c, s.name).dc}).`,
    { roll: r.automatic ? undefined : r.roll, detail: { target: t.id, ...(to ? { from: was, to } : {}) } });
  if (!to) return;
  e.reactionsUsed.add(t.id);
  t.position = to;
  zonesEntered(e, t, was);
}

/** The map with every wall that stands put into it. */
export function walled(m           , objects                   )            {
  const up = objects.filter(o => o.wall && !o.broken).map(o => [idx(m, o.position.x, o.position.y), '#']                    );
  return up.length ? withGlyphs(m, up) : m;
}

/** The map as it is without the walls `out` picks: the ground under them, for looking through or thinking past them. */
export function without(e                                    , out                                 )                                     {
  const gone = e.objects.filter(o => o.wall && !o.broken && out(o));
  return gone.length ? { map: withGlyphs(e.map, gone.map(o => [idx(e.map, o.position.x, o.position.y), o.wall .over])), objects: e.objects.filter(o => !gone.includes(o)) } : e;
}

/** Takes wall squares away, and gives the ground back. */
function clearAway(e           , gone                   )       {
  e.map = without(e, o => gone.includes(o)).map;
  for (const o of gone) o.broken = true;
  e.objects.splice(0, e.objects.length, ...e.objects.filter(o => !gone.includes(o)));
}

/** Nobody holds it up any more. */
export function dropWalls(e           , casterId        , spell        )       {
  const gone = e.objects.filter(o => o.wall && o.wall.casterId === casterId && o.wall.spell === spell);
  if (!gone.length) return;
  clearAway(e, gone);
  const c = e.combatants.find(x => x.id === casterId) ;
  say(e, c, 'note', `  The ${spell} is gone.`, { detail: { wall: gone.map(o => idx(e.map, o.position.x, o.position.y)) } });
}

/** Everything that stands or falls with one square of a wall. */
export const panelOf = (e           , o                 )                    => e.objects.filter(x => x.wall && x.wall.part === o.wall?.part);

/** A panel is broken; the cold of an ice wall stays in the gap. A wall with no hit points goes all at once. */
export function breakPanel(e           , c           , obj                 )       {
  const w = obj.wall , gone = obj.hp == null ? e.objects.filter(o => o.wall?.casterId === w.casterId && o.wall.spell === w.spell) : panelOf(e, obj);
  const cells = gone.map(o => idx(e.map, o.position.x, o.position.y));
  clearAway(e, gone);
  say(e, c, 'note', `  ${obj.hp == null ? `The ${obj.name} is destroyed` : `A panel of the ${obj.name} breaks`}.`, { detail: { object: obj.id, broken: true, wall: cells } });
  if (!w.leaves) return;
  const by = e.combatants.find(x => x.id === w.casterId) ?? c, { ability, count, die, type, dc } = w.leaves;
  e.zones.push({
    id: newZoneId(), spell: w.spell, casterId: by.id, casterName: by.name, side: by.side, cells, at: obj.position,
    roundsLeft: null, concentration: true, trigger: { onEnter: true, onSweep: false, onTurnStart: false, onTurnEnd: false },
    effect: { ability, dc, damage: [{ count, die, bonus: 0, type }], conditions: [], onSuccess: 'half', source: by.id, spell: w.spell },
    exempt: [], lastSaved: {}, ongoingEffect: true, difficultTerrain: false, slowsOthers: false, wall: 'air',
  });
  say(e, by, 'note', '  Freezing air hangs in the gap.');
}

/** Whether the straight line between two squares passes through any of these, its ends left out. */
export function crosses(m           , a       , b       , cells          )          {
  const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)), on = new Set(cells);
  for (let k = 1; k < n; k++) if (on.has(idx(m, Math.round(a.x + (b.x - a.x) * k / n), Math.round(a.y + (b.y - a.y) * k / n)))) return true;
  return false;
}

/** Squares of a wall that it hurts to set foot in, as things to walk round. The ones underfoot are no way in. */
export function asPosts(e           , c           )                    {
  const own = occupiedCells(e.map, c.position , c.footprint);
  return e.zones.flatMap(z => (z.wall && z.effect && z.trigger.onEnter ? z.cells : [])).filter(i => !own.includes(i))
    .map((i, n) => ({ id: `bite-${n}`, name: '', position: xy(e.map, i), footprint: 1, blocks: true, broken: false }));
}

/** Whether they can get there without setting foot in one: then that is the way they go. */
export function goesRound(e           , c           , to       )          {
  const posts = c.position ? asPosts(e, c) : [];
  return posts.length > 0 && Number.isFinite(costMap(e.map, c.position , e.turn.movementRemaining, c, occupancy({ ...e, objects: [...e.objects, ...posts] }), e.zones).cost[idx(e.map, to.x, to.y)]);
}

/** Walks through whatever harms on the way. True when that is as far as they get. */
export function runGauntlet(e           , c           , path         )          {
  const lines = e.zones.filter(z => z.wall && z.trigger.onEnter), home = c.position ;
  if (!lines.length) return false;
  let from = home;
  for (const p of path.slice(0, -1)) {
    c.position = p;
    for (const z of lines) if (touchesZone(e, z, c, p) && !touchesZone(e, z, c, from)) catchOne(e, z, c, 'catches them as they pass');
    if (c.hp <= 0) {
      say(e, c, 'move', `${c.name} gets no further than (${p.x}, ${p.y}).`, { detail: { from: home, to: p, path: path.slice(0, path.indexOf(p) + 1) } });
      return true;
    }
    from = p;
  }
  c.position = home;
  return false;
}
const touchesZone = (e           , z      , c           , at       )          => occupiedCells(e.map, at, c.footprint).some(i => z.cells.includes(i));
