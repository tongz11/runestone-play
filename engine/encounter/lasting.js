// Spells used again on later turns, in a fight (D129, 2d). What is written where:
// ../again.ts makes each later use into something cast like a spell; here is who may use
// one on whom, what stands on the board for it, and how that moves and strikes.
//
// What stands on the board is a `Zone` with a `thing`: a Spiritual Weapon is an area of its
// own square which does nothing to anybody by itself, a Moonbeam one that burns. So both are
// drawn, end with Concentration, and are saved like any other lingering area.
import { damageMultiplier, previewAttack } from '../attack.js?v=my827y9r';
import { lentBy, lentCharm } from '../again.js?v=my827y9r';
import { content } from '../content.js?v=my827y9r';
import { defensesOf, ruleOf, withCasting } from '../effects.js?v=my827y9r';
                                                        
import { CELL_FEET, bodySees, canStand, creatureDistance, groundDistance, occupiedCells, sightCell, xy } from '../grid.js?v=my827y9r';
                                       
import { numbersFor } from '../magic.js?v=my827y9r';
import { areaCells } from '../saves.js?v=my827y9r';
import { areaOf, castName, castingMod, rangeFor } from '../spells.js?v=my827y9r';
                                              
                                                                                     
                                        
import { NO_TRIGGER, newZoneId } from '../zones.js?v=my827y9r';
                                                 
import { endBoon, give, saveWhenHurt } from './effects.js?v=my827y9r';
import { checkConcentration, living, markDown, say } from './shared.js?v=my827y9r';
import { attackOptions, inRange, occupancy } from './targeting.js?v=my827y9r';
import { catchOne, moveZone, victimsIn } from './zone-effects.js?v=my827y9r';

                                                   

/** What of this spell stands on the board. */
export const thingOf = (e           , c           , spell        )                   =>
  e.zones.find(z => z.thing && z.spell === spell && z.casterId === c.id);

/** The damage type, of those a spell offers, that gets most out of the other side as it stands. */
export function pickType(e           , c           , types              )             {
  const foes = living(e).filter(t => t.side !== c.side);
  const worth = (type            )         => foes.reduce((n, t) => n + damageMultiplier(type, defensesOf(t)), 0);
  return types.reduce((best, t) => (worth(t) > worth(best) ? t : best), types[0]);
}

/** What a spell just cast lends for the turns to come. */
export function lending(e           , c           , s           , castAt        , more                              = {})                             {
  const types = s.damageTypes                , { dc, toHit } = numbersFor(c, s.name);
  return {
    name: ruleOf(s.name) .again .name, ...more,
    charm: lentCharm(s, { dc, toHit }, { castAt, mod: castingMod(c, s.name), ...(types.length > 1 ? { type: pickType(e, c, types) } : {}) }),
  };
}

/** Lends the caster the later use of a spell they have just cast, unless it is over already. */
export function lend(e           , c           , s           , castAt        , more                             )       {
  if (c.hp <= 0 || (s.concentration && c.concentration?.spell !== s.name)) return;
  give(e, c, { spell: s.name, source: c.id, appliesTo: [], lends: lending(e, c, s, castAt, more) });
}

/** Whoever saved against a spell that lets nobody be tried twice. */
export function spare(c           , s           , saved             )       {
  if (ruleOf(s.name)?.onceSafe && c.concentration) c.concentration.spared = [...(c.concentration.spared ?? []), ...saved.map(t => t.id)];
}

// ------------------------------------------------------------ a thing that strikes

/** Something of this size standing somewhere, for the rules that measure between bodies. Force has no feet: water does not stop it. */
const ghost = (c           , at       , across        )            =>
  ({ ...c, position: at, footprint: across                          , band: 0, speed: { walk: 30, fly: 30 } });

/** The nearest free place beside a creature that something can get to from `from`. */
function beside(e           , c           , from      , feet        , across        , t           )               {
  const occ = occupancy(e);
  let best               = null, least = Infinity;
  for (let y = t.position .y - across; y <= t.position .y + t.footprint; y++) for (let x = t.position .x - across; x <= t.position .x + t.footprint; x++) {
    const at = { x, y }, far = groundDistance(e.map, from.position, from.footprint                          , at, across                          );
    if (far > feet || far >= least) continue;
    const g = ghost(c, at, across);
    if (!canStand(e.map, at, { ...g, id: 'thing' }, occ) || creatureDistance(g, t, e.map) > CELL_FEET) continue;
    if (!bodySees(e.map, from        , g        , e.objects) || !bodySees(e.map, g        , t        , e.objects)) continue;
    best = at; least = far;
  }
  return best;
}

/** Whoever makes this spell's attack: the caster, or for a thing that strikes, the caster as if standing where it would. Null when it cannot get there. */
export function strikerFor(e           , c           , s           , t           )                   {
  const it = ruleOf(s.name)?.striker;
  if (!it || !c.position || !t.position) return c;
  const across = it.across ?? 1, z = s.of ? thingOf(e, c, s.of) : undefined;
  if (s.of && !z) return null;
  const at = z ? beside(e, c, { position: z.at, footprint: across }, s.moves , across, t) : beside(e, c, c        , rangeFor(s, c) , across, t);
  return at && ghost(c, at, across);
}

/** The same for odds and sums, which are never asked about somebody it cannot get to. */
export const attackerOf = (e           , c           , s           , t           )            => strikerFor(e, c, s, t) ?? c;

/** Puts the thing beside whoever it is about to strike. */
export function sendStriker(e           , c           , s           , t           )       {
  const it = ruleOf(s.name)?.striker, by = it && strikerFor(e, c, s, t);
  if (!it || !by || by === c) return;
  const at = by.position , cells = occupiedCells(e.map, at, by.footprint), spell = castName(s), z = thingOf(e, c, spell);
  if (z) { Object.assign(z, { at, cells }); return; }
  e.zones.push({
    id: newZoneId(), spell, casterId: c.id, casterName: c.name, side: c.side, cells, at, roundsLeft: null, concentration: true,
    trigger: { ...NO_TRIGGER }, effect: null, exempt: [], lastSaved: {}, ongoingEffect: false, difficultTerrain: false, slowsOthers: false,
    thing: { kind: it.thing, across: by.footprint },
  });
}

// --------------------------------------------------------------- who, and where

/** Metal in their hands: a weapon by its name, but for the wooden ones. Heavy armour counts too. */
function hasMetal(c           )          {
  if (c.heavy) return true;
  const names = c.actions.flatMap(a => (a.kind === 'attack' ? (a.attacks ?? []).map(p => `${a.name} ${p.name ?? ''}`) : [])).join(' ').toLowerCase();
  return content().equipment.weapons.some((w     ) => !/club|staff|sling|whip|bow|blowgun/i.test(w.name) && names.includes(w.name.toLowerCase()));
}

/** The weapon an attack made with a spell is swung with, and how: the best one that reaches (True Strike). */
export function swingAt(e           , c           , s           , t           )                       {
  const it = ruleOf(s.name) .swings , mod = castingMod(c, s.name);
  const more = it.more.reduce((n, [level, dice]) => ((c.level ?? 1) >= level ? dice : n), 0);
  let best                       = null, most = 0;
  for (const own of c.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []))) {
    if (own.unarmed || own.magic || !own.damage.length || !inRange(e, c, t, own).can) continue;
    const p = withCasting(c, own, mod);
    const swung = { ...p, types: [...(p.types ?? []), it.type], ...(more ? { extra: [...p.extra, { count: more, die: it.die, bonus: 0, type: it.type }] } : {}) };
    const worth = previewAttack(c, t, swung, attackOptions(e, c, t, swung)).expectedDamage;
    if (worth > most) { best = swung; most = worth; }
  }
  return best;
}

/** Why this creature cannot be picked, for a rule of the spell's own. Null: it can, and nothing else need be asked. Undefined: the usual questions. */
export function pickProblem(e           , c           , s           , t           )                            {
  const rule = ruleOf(s.name);
  if (!rule) return undefined;
  const on = s.of && lentBy(c, s.name)?.lends .on;
  if (on && on !== t.id) return 'it was cast on somebody else';
  if (rule.onceSafe && s.of && c.concentration?.spared?.includes(t.id)) return 'has shaken it off already';
  if (rule.metal && !hasMetal(t)) return 'carries no metal';
  if (rule.swings) return swingAt(e, c, s, t) ? null : 'no weapon reaches';
  if (rule.striker && !strikerFor(e, c, s, t)) return s.of ? `more than ${s.moves} ft from it` : 'no room beside them';
  return rule.striker && s.of ? null : undefined;
}

/** Why the later use of a spell cannot be aimed at a square: null when it can, undefined for anything else. */
export function aimProblem(e           , c           , s           , at       )                            {
  if (!s.of || !c.position) return undefined;
  const name = s.of;
  if (s.moves) {
    const z = thingOf(e, c, name), across = areaOf(s)?.across ?? 2, own = areaOf(s)?.shape === 'around' ? across : 1;
    if (!z) return `There is no ${name} to move.`;
    const d = groundDistance(e.map, z.at, own                          , at, own                          );
    if (d > s.moves) return `Too far: ${d} ft, it moves ${s.moves} ft.`;
    if (at.x === z.at.x && at.y === z.at.y) return 'It is there already.';
    const g = { ...ghost(c, at, own), id: 'thing' };
    if (areaOf(s)?.shape === 'around' && !canStand(e.map, at, g, s.rams ? occupancy({ ...e, combatants: [] }             ) : occupancy(e))) return 'There is no room there.';
    return bodySees(e.map, { position: z.at, footprint: 1 }, { position: at, footprint: 1 }, e.objects) ? null : 'Something solid is in the way.';
  }
  const lent = lentBy(c, s.name)?.lends, feet = ruleOf(name)?.again?.from;
  if (!lent?.at || !feet) return undefined;
  const d = groundDistance(e.map, lent.at, 1, at, 1);
  if (d > feet) return `Too far: ${d} ft from where it was cast, ${feet} ft at most.`;
  return bodySees(e.map, c        , { position: at, footprint: 1 }, e.objects) ? null : 'No line of sight to that point.';
}

/** Where a rolling thing ends up, and whom it runs into: the square before the first creature in its way. */
function rollTo(e           , z      , to       )                                  {
  const { byCell } = occupancy(e), n = Math.max(Math.abs(to.x - z.at.x), Math.abs(to.y - z.at.y));
  let last = z.at;
  for (let i = 1; i <= n; i++) {
    const p = { x: Math.round(z.at.x + (to.x - z.at.x) * i / n), y: Math.round(z.at.y + (to.y - z.at.y) * i / n) };
    const id = byCell.get(p.y * e.map.width + p.x), into = e.combatants.find(x => x.id === id && x.hp > 0);
    if (into) return { at: last, into };
    if (id === undefined) last = p;
  }
  return { at: last };
}

/** Moves what stands on the board for a spell, and whoever that hurts is hurt. */
export function moveThing(e           , c           , s           , to       )       {
  const z = thingOf(e, c, s.of ) , from = z.at, { at, into } = s.rams ? rollTo(e, z, to) : { at: to, into: undefined };
  say(e, c, 'move', `  The ${z.spell} moves to (${at.x}, ${at.y}).`, { detail: { zone: z.id, from, to: at, thing: true } });
  moveZone(e, z, at, areaCells(e.map, areaOf(s) , at, at));
  if (into) catchOne(e, z, into, 'runs into them');
}

/** Whom an area would hurt by being moved to these squares, beyond those it holds already. */
export function newlyIn(e           , c           , s           , to       )              {
  const z = thingOf(e, c, s.of );
  if (!z) return [];
  if (s.rams) { const { into } = rollTo(e, z, to); return into ? [into] : []; }
  const before = victimsIn(e, z), cells = areaCells(e.map, areaOf(s) , to, to);
  return victimsIn(e, { ...z, cells }).filter(t => !before.includes(t));
}

/** Where aiming at a creature puts it: its middle, or as near as it can get. */
export function stopsFor(e           , c           , s           , foe           )          {
  const m = sightCell(foe), out          = [];
  for (let y = m.y - 2; y <= m.y + 2; y++) for (let x = m.x - 2; x <= m.x + 2; x++) {
    if (x >= 0 && y >= 0 && x < e.map.width && y < e.map.height && aimProblem(e, c, s, { x, y }) === null) out.push({ x, y });
  }
  return out.sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y));
}

// ------------------------------------------------------------ a weapon, and a bond

/** The weapon a spell like Magic Weapon or Shillelagh goes on, and what it does to it. Null when they hold none that will do. */
export function armsFor(c           , t           , s           , castAt        , fx             )                                    {
  const it = fx.weapon , mean = (p               )         => p.toHit + p.damage.reduce((n, d) => n + d.count * (d.die + 1) / 2 + d.bonus, 0);
  const [p] = t.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []))
    .filter(x => x.name && !x.magic && !x.unarmed && (!x.plus || it.aims) && x.damage.length && (!it.only || it.only.includes(x.name)) && !(it.melee && x.attackType === 'ranged'))
    .sort((a, b) => mean(b) - mean(a));
  if (!p) return null;
  const at =                     (rows                 , n        )                => rows?.filter(([from]) => n >= from).at(-1);
  const dice = at(it.dice, c.level ?? 1), plus = at(it.plus, castAt)?.[1];
  return {
    weapon: p.name , ...(plus ? { plus } : {}), ...(it.casts ? { mod: castingMod(c, s.name) } : {}), ...(it.aims ? { aim: Math.max(1, castingMod(c, s.name)) } : {}),
    ...(dice ? { dice: { count: dice[1], die: dice[2] } } : {}), ...(it.types ? { types: it.types } : {}),
  };
}

const bondOf = (t           )                   => t.boons?.find(b => b.gives?.shared);

/** One bond each: a new one ends whatever either of the two was in. */
export function unbind(e           , a           , b           )       {
  for (const t of e.combatants) {
    const bond = bondOf(t);
    if (bond && [a.id, b.id].some(id => id === t.id || id === bond.source)) endBoon(e, t, bond);
  }
}

/** Warding Bond: whoever cast it takes the same damage. Nothing takes any of it off, for it is an amount and no blow. */
export function shareHarm(e           , t           , amount        )       {
  if (amount > 0) saveWhenHurt(e, t);
  const bond = bondOf(t), c = bond && e.combatants.find(x => x.id === bond.source);
  if (!c || c.hp <= 0 || amount <= 0) return;
  const soaked = Math.min(c.temporaryHp, amount), taken = amount - soaked;
  c.temporaryHp -= soaked;
  c.hp = Math.max(0, c.hp - taken);
  say(e, c, 'damage', `  ${bond .spell}: ${c.name} takes ${amount} as well. ${c.name}: ${c.hp}/${c.maxHp}.`, { detail: { target: c.id, damage: taken } });
  if (taken > 0) checkConcentration(e, c, taken);
  if (c.hp <= 0) markDown(e, c);
}

/** A bond breaks when whoever cast it falls, or the two are too far apart. */
export function checkBonds(e           )       {
  for (const t of e.combatants) {
    const bond = bondOf(t), c = bond && e.combatants.find(x => x.id === bond.source);
    if (bond && (!c || c.hp <= 0 || !c.position || !t.position || creatureDistance(c, t, e.map) > bond.gives .shared )) endBoon(e, t, bond);
  }
}
