// Things that go off when they break: powder barrels (D101). One place decides who is caught, so that a barrel
// broken by a sword, by a fireball or by the barrel beside it does the same thing.
import { bodySees, canStopAt, groundDistance, groundLevel, idx, letDown, occupancyOf, occupiedCells, terrainAt } from '../grid.js?v=my825u0j';
                                                  
import { resolveSaveEffect } from '../saves.js?v=my825u0j';
                                             
                                                      
import { newZoneId, NO_TRIGGER } from '../zones.js?v=my825u0j';
import { rollDamage } from '../dice.js?v=my825u0j';
                                              
import { byId, checkConcentration, fallFrom, legendaryRescue, living, markDown, objectAsCombatant, say, shelterFrom } from './shared.js?v=my825u0j';
                                                 
import { breakPanel, panelOf, walled } from './walls.js?v=my825u0j';
import { damageMultiplier } from '../attack.js?v=my825u0j';

/** Whether something standing at `at` is inside `obj`'s blast. A wall in between shelters it, and so does being up on a ledge when it is something falling. */
export function inBlast(m           , obj                 , at                                           , objects                    = [])          {
  if (!obj.blast || !at.position) return false;
  const falls = obj.blast.at, from = falls ? { position: falls, footprint: 1 } : { position: obj.position, footprint: obj.footprint };
  if (falls && groundLevel(m, at.position, at.footprint) > groundLevel(m, falls) + 1) return false;
  return groundDistance(m, from.position, from.footprint, at.position, at.footprint) <= obj.blast.radius
    && bodySees(m, from, at        , objects.filter(o => o.id !== obj.id));
}

/** Break an object. If it goes off, everyone near saves, and whatever else it breaks goes off after it. */
export function breakObject(e           , c           , first                 )       {
  if (first.wall) { breakPanel(e, c, first); return; }
  const queue = [first];
  while (queue.length) {
    const obj = queue.shift() ;
    if (obj.broken) continue;
    obj.broken = true;
    if (obj.hp != null) obj.hp = 0;
    say(e, c, 'note', `  The ${obj.name} ${obj.blast ? obj.blast.says ?? 'explodes' : obj.holds ? 'is cut' : 'is destroyed'}.`,
      { detail: { object: obj.id, broken: true, ...(obj.blast ? { blast: obj.blast.radius, at: obj.blast.at ?? obj.position } : {}) } });
    if (obj.holds) bringDown(e, c, obj);
    if (!obj.blast) continue;

    const { save, dc, damage } = obj.blast;
    const caught = living(e).filter(t => inBlast(e.map, obj, t, e.objects));
    for (const r of resolveSaveEffect(e.rng, { ability: save, dc, damage, conditions: [], onSuccess: 'half', source: c.id }, caught, t => shelterFrom(e, obj.blast .at ?? obj.position, t))) {
      const target = byId(e, r.target);
      const saved = legendaryRescue(e, target, r) || r.save.success;
      say(e, c, saved ? 'miss' : 'damage',
        `  ${target.name} ${saved ? 'succeeds' : 'fails'}${r.applied ? `, takes ${r.applied}` : ''} `
        + `(${r.save.automatic ? 'auto-fail' : r.save.roll.total} vs DC ${dc}). ${target.name}: ${target.hp}/${target.maxHp}.`,
        { roll: r.save.automatic ? undefined : r.save.roll, detail: { target: target.id, damage: r.applied, object: obj.id } });
      if (r.applied > 0) checkConcentration(e, target, r.applied);
      if (target.hp <= 0) markDown(e, target);
    }
    if (obj.blast.burns) leaveFire(e, c, obj);
    if (obj.blast.rubble) leaveRubble(e, c, obj);
    queue.push(...e.objects.filter(o => !o.broken && o.blast && inBlast(e.map, obj, o, e.objects)));
  }
}

/** Who would go down with it: everyone on the ground with every square they stand on held up by `obj`. */
export function heldUp(e                                       , obj                 )              {
  if (!obj.holds || obj.broken) return [];
  const on = new Set(obj.holds.cells);
  return e.combatants.filter(t => t.hp > 0 && t.position && t.band === 0 && occupiedCells(e.map, t.position, t.footprint).every(i => on.has(i)));
}

/** Let down what `obj` held up. Whoever has a foot on firm ground gets back to it; the rest fall. */
function bringDown(e           , c           , obj                 )       {
  const { cells, to } = obj.holds , on = new Set(cells), before = e.map;
  const falling = heldUp({ map: before, combatants: e.combatants }, { ...obj, broken: false });
  // The other end of the same bridge has nothing left to hold.
  for (const o of e.objects) if (o.holds && o.holds.cells.join() === cells.join()) { o.broken = true; if (o.hp != null) o.hp = 0; }
  for (const o of e.objects) if (o.wall && on.has(idx(before, o.position.x, o.position.y))) o.wall.over = '.';
  e.map = walled(letDown(before, cells, to), e.objects);
  for (const t of e.combatants) {
    if (!t.position || t.band > 0 || !occupiedCells(before, t.position, t.footprint).some(i => on.has(i))) continue;
    if (falling.includes(t)) { fallFrom(e, t, (groundLevel(before, t.position, t.footprint) - to) * 5); continue; }
    if (t.hp <= 0 && t.footprint === 1) continue;
    const occ = occupancyOf(e.map, e.combatants.filter(x => x !== t), e.objects), { x, y } = t.position;
    const firm = [-1, 0, 1].flatMap(dy => [-1, 0, 1].map(dx => ({ x: x + dx, y: y + dy }))).filter(p => (p.x !== x || p.y !== y)
      && p.x >= 0 && p.y >= 0 && p.x + t.footprint <= e.map.width && p.y + t.footprint <= e.map.height
      && !occupiedCells(e.map, p, t.footprint).some(i => on.has(i)) && canStopAt(e.map, p, t.footprint, occ, t.id))
      .sort((a, b) => Math.abs(a.x - x) + Math.abs(a.y - y) - Math.abs(b.x - x) - Math.abs(b.y - y))[0];
    if (firm) { t.position = firm; say(e, t, 'note', `  ${t.name} gets back to firm ground.`, { detail: { target: t.id, to: firm } }); }
    else fallFrom(e, t, (groundLevel(before, t.position, t.footprint) - to) * 5);
  }
}

/** The squares a blast covers that somebody could stand on, no more than a step above or below where it lands. */
export function blastCells(e                                    , obj                 )           {
  const m = e.map, cells           = [], home = groundLevel(m, obj.blast .at ?? obj.position);
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
    const at = { position: { x, y }, footprint: 1 }, t = terrainAt(m, idx(m, x, y));
    if (t.height !== 'water' && t.height !== 'chasm' && Number.isFinite(t.cost) && Math.abs(groundLevel(m, at.position) - home) <= 1 && inBlast(m, obj, at, e.objects)) cells.push(idx(m, x, y));
  }
  return cells;
}

/** Fallen rock: slow going for everybody, for the rest of the fight. */
function leaveRubble(e           , c           , obj                 )       {
  e.zones.push({
    id: newZoneId(), spell: 'rubble', casterId: c.id, casterName: c.name, side: c.side, cells: blastCells(e, obj), at: obj.blast .at ?? obj.position,
    roundsLeft: 999, concentration: false, trigger: { ...NO_TRIGGER }, effect: null, exempt: [], lastSaved: {},
    ongoingEffect: false, difficultTerrain: true, slowsOthers: false, rubble: true,
  });
}

/**
 * Fire left on the ground where something burning broke (D104): whoever walks
 * in or ends a turn there saves against the same blast. It burns either side.
 */
function leaveFire(e           , c           , obj                 )       {
  const cells = blastCells(e, obj);
  const { save, dc, damage, burns } = obj.blast ;
  e.zones.push({
    id: newZoneId(), spell: 'fire', casterId: c.id, casterName: c.name, side: c.side, cells, at: obj.position,
    roundsLeft: burns , concentration: false, trigger: { ...NO_TRIGGER, onEnter: true, onTurnEnd: true },
    effect: { ability: save, dc, damage, conditions: [], onSuccess: 'half', source: c.id }, exempt: [], lastSaved: {},
    ongoingEffect: true, difficultTerrain: false, slowsOthers: false, burning: true,
  });
  say(e, c, 'note', `  Fire spreads over the floor and burns for ${burns} rounds.`);
}

/** What damages a thing. Poison, holy light, decay and harsh words do nothing to a barrel. */
const BREAKS = new Set        (['fire', 'force', 'thunder', 'lightning', 'acid', 'cold', 'bludgeoning', 'piercing', 'slashing']);

/** Fire needs no more than a touch, whatever the thing can take. */
export const lights = (dice              )          => dice.some(d => d.type === 'fire');

/** Whether damage of this kind can ever set a thing off or bring it down. Loose straw only burns. */
export const willBreak = (o                 , dice              )          =>
  (!o.wall && lights(dice)) || (o.hp != null && dice.some(d => BREAKS.has(d.type) && !o.wall?.immune?.includes(d.type)));

/** Take `dealt` off a thing. True when that is the end of it. */
export function strikeThing(e           , o                 , dealt        , burning         )          {
  if (burning && !o.wall) return true;
  if (o.hp == null) return false;
  o.hp = Math.max(0, o.hp - dealt);
  if (o.wall) for (const x of panelOf(e, o)) x.hp = o.hp;
  return o.hp <= 0;
}

/** An area that does damage does it to whatever stands in it that could go off or come down (D120). */
export function batterObjects(e           , c           , cells          , dice              )       {
  if (!e.objects.length || !dice.length) return;
  const hit = new Set(cells), panels = new Set        ();
  for (const o of [...e.objects]) {
    if (o.broken || !(o.blast || o.holds || o.wall) || !willBreak(o, dice) || !occupiedCells(e.map, o.position, o.footprint).some(i => hit.has(i))) continue;
    // One panel is hit once, however much of it stands in the blast.
    if (o.wall && (panels.has(o.wall.part) || !panels.add(o.wall.part))) continue;
    const times = (d            )         => (o.wall ? damageMultiplier(d.type, objectAsCombatant(o).defenses) : 1);
    const burning = !o.wall && lights(dice), dealt = burning ? 0 : dice.filter(d => BREAKS.has(d.type)).reduce((n, d) => n + Math.floor(rollDamage(e.rng, d).total * times(d)), 0);
    if (strikeThing(e, o, dealt, burning)) breakObject(e, c, o);
    else say(e, c, 'note', `  The ${o.name} takes ${dealt}: ${o.hp}/${o.maxHp}.`, { detail: { object: o.id, damage: dealt } });
  }
}

/** Everything that would go with `first`: itself, and whatever its blast sets off, and theirs. */
export function chainOf(e                                    , first                 )                    {
  const out = [first];
  for (const o of out) if (o.blast) out.push(...e.objects.filter(x => !x.broken && x.blast && !out.includes(x) && inBlast(e.map, o, x, e.objects)));
  return out;
}

/** Everybody it would hurt if it went now. */
export const wouldCatch = (e           , first                 )              => {
  const all = chainOf(e, first);
  return living(e).filter(t => all.some(o => inBlast(e.map, o, t, e.objects) || heldUp(e, o).includes(t)));
};
