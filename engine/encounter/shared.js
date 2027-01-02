// Small helpers shared across the encounter/* modules: identity lookups,
// logging, spatial search, the mastery-rider bookkeeping, and the handful of
// cross-cutting functions (freshTurn, profileFor, markDown, checkConcentration,
// dropConcentrationEffects, legendaryRescue) that more than one seam needs.
//
// Everything here depends only on engine primitives (types, conditions,
// spells, saves, zones, grid) and on `Encounter` / `Intent` / `LogEntry` /
// `TurnState` as *types* from encounter.ts -- never as values -- so nothing
// here can form a runtime import cycle with the modules that use it.
import { breakConcentration, concentrationDc, removeBoons } from '../spells.js?v=mye1qhee';
import { rollSave } from '../saves.js?v=mye1qhee';
                                                    
import { dropZonesFor } from '../zones.js?v=mye1qhee';
                                        
import * as C from '../conditions.js?v=mye1qhee';
import { holds } from '../traits.js?v=mye1qhee';
import { roll, rollDamage } from '../dice.js?v=mye1qhee';
import { applyDamage, COVER_AC } from '../attack.js?v=mye1qhee';
                                          
import { bodyCover, canStand, movementClass, occupancyOf, sightCell, speedOf } from '../grid.js?v=mye1qhee';
import { crosses, dropWalls } from './walls.js?v=mye1qhee';
import { TERRAIN } from '../grid.js?v=mye1qhee';
                                                              
                                                                                  
                                                      
                                                                              
import { giveAway, quietKey } from './hiding.js?v=mye1qhee';
import { endStates, standsUp } from './states.js?v=mye1qhee';
import { asChosen } from './tricks.js?v=mye1qhee';
import { flySpeed, givesAny, healDice, steadyAt10 } from '../effects.js?v=mye1qhee';
import { dismiss, vanish } from './called.js?v=mye1qhee';
import { awake } from '../magic.js?v=mye1qhee';
import { afterAttack, dropEffects } from './effects.js?v=mye1qhee';
import { wasHit } from './strike-back.js?v=mye1qhee';
import { shareHarm } from './lasting.js?v=mye1qhee';
import { goHome } from './orders.js?v=mye1qhee';
import { loosen } from './marks.js?v=mye1qhee';
import { feast } from './gifts.js?v=mye1qhee';
import { softened } from './focus.js?v=mye1qhee';

/**
 * What cover adds to a Dexterity save against something that comes from `at`
 * (D119): +2 behind half cover, +5 behind more. An area reaches round a corner
 * here, so whoever is wholly behind something gets the most cover gives.
 */
export function shelterFrom(e           , at       , t           , spell         )         {
  if (!t.position || spell === 'Sacred Flame') return 0;   // which says so itself
  const cover = behindWall(e, at, t, bodyCover(e.map, { position: at, footprint: 1, band: 0 }        , t        , null, e.objects));
  return cover === 'total' ? COVER_AC['three-quarters'] : COVER_AC[cover];
}

/** The cover they have, or that of a wall of blades in between if it is better. */
export const behindWall = (e           , at       , t           , cover            )             =>
  ((cover === 'none' || cover === 'half') && e.zones.some(z => z.cover && crosses(e.map, at, sightCell(t), z.cells)) ? 'three-quarters' : cover);

export const byId = (e           , id        )            =>
  e.combatants.find(c => c.id === id) ;
export const active = (e           )            => byId(e, e.turn.id);
export const living = (e           , side                    )              =>
  e.combatants.filter(c => c.hp > 0 && (!side || c.side === side));

export const say = (e           , c           , kind                  , text        , extra                    = {}) => {
  e.log.push({ round: e.round, actor: c.id, actorName: c.name, kind, text, ...extra });
};

export const dodgers = (e           )              => e.turnFlags.dodging;

/** Cells in rings outward from `centre`, nearest first. */
export function* spiral(m           , centre       )                   {
  const max = Math.max(m.width, m.height);
  for (let r = 0; r <= max; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = centre.x + dx;
        const y = centre.y + dy;
        if (x >= 0 && y >= 0 && x < m.width && y < m.height) yield { x, y };
      }
    }
  }
}

export function freshTurn(c           , slowedBy = 0, zones         = [], map            )            {
  for (const b of c.boons ?? []) if (b.leap) b.leap = { ...b.leap, used: false };
  // Stunned, held, turned: no action, no bonus action, nothing picked up (D128). Whether they can walk is their Speed's business.
  const helpless = C.incapacitated(c) || givesAny(c, 'inert');
  return {
    id: c.id,
    // Slow's penalty bites here rather than in `speedOf`, because this is the
    // one place a turn's movement is budgeted and Slow lasts exactly one turn.
    // `speedOf` itself folds in Spirit Guardians' halving (D77) when a zone
    // list and map are passed, so a Slowed creature standing in the aura gets
    // both -- halved first, since that is a statement about its Speed stat,
    // then the flat penalty on top.
    movementRemaining: Math.max(0, speedOf(c, zones, map) - slowedBy),
    actionUsed: helpless,
    bonusUsed: helpless,
    attacksRemaining: 0,
    dodging: false,
    disengaged: false,
    cleaved: false,
    nicked: false,
    objectInteractionUsed: helpless,
    ...(!helpless && givesAny(c, 'extraAction') ? { extra: true          } : {}),
  };
}

export function profileFor(c           , intent                                     )                       {
  const action = c.actions.find(a => a.name === intent.actionName);
  const p = action?.attacks?.[intent.profileIndex ?? 0];
  if (intent.by && !(p?.unarmed && c.strikes?.some(x => x.name === intent.by))) return null;
  return p ? asChosen(c, p, intent) : null;
}

/** Give back hit points, and stand somebody up who had none. */
/** Dead, and not only dying. Whoever fights for the other side is slain at 0 and makes no death saves. */
export const beyondHelp = (c           )          => Boolean(c.deathSaves ? c.deathSaves.dead : c.hp <= 0);

export function heal(e           , target           , amount        )         {
  if (beyondHelp(target)) return 0;
  const curse = target.boons?.find(b => b.gives?.noHealing);
  if (curse) {
    say(e, target, 'note', `  ${target.name} cannot regain hit points (${curse.spell}).`, { detail: { target: target.id } });
    return 0;
  }
  const before = target.hp;
  if (amount > 0) for (const die of healDice(target)) amount += e.rng.roll(die);
  target.hp = Math.min(target.maxHp, target.hp + amount);
  const gained = target.hp - before;

  if (before <= 0 && target.hp > 0) {
    C.remove(target, 'unconscious');
    if (target.deathSaves) {
      target.deathSaves = { successes: 0, failures: 0, stable: false, dead: false };
    }
    say(e, target, 'note', `${target.name} is back on their feet.`);
  }
  return gained;
}

/** Temporary hit points do not add up: the larger number counts. Whether they were worth having. */
export function giveTemp(e           , t           , amount        , why        )          {
  if (amount <= t.temporaryHp) return false;
  t.temporaryHp = amount;
  say(e, t, 'note', `  ${why}: ${t.name} has ${amount} temporary hit points.`, { detail: { target: t.id } });
  return true;
}

/** `by` is whoever brought them down, where that is known. */
export function markDown(e           , c           , by            )       {
  if (standsUp(e, c)) return;
  // Fallen, they are nobody's but their own.
  goHome(c);
  // Something they wear may not let them fall (D102).
  const spared = givesAny(c, 'noHealing') ? undefined : c.triggers?.find(t => t.on === 'fall' && awake(c, t) && t.heal);
  if (spared) {
    if (spared.left) spared.left--;
    c.hp = Math.min(c.maxHp, roll(e.rng, spared.heal ).total);
    say(e, c, 'note', `  ${spared.item}: ${c.name} will not go down, and has ${c.hp} hit points.`, { detail: { target: c.id, trigger: spared.item, healed: c.hp } });
    // What it also does waits until the step is over, and everybody is where they end up.
    if (spared.power) e.rose = [...(e.rose ?? []), { who: c.id, item: spared.item, power: spared.power }];
    return;
  }
  C.apply(c, { name: 'unconscious', until: 'permanent' });
  endStates(e, c);
  // Dropping breaks concentration outright (§8.5).
  const lost = breakConcentration(c);
  if (lost) { dropConcentrationEffects(e, c, lost); say(e, c, 'note', `${c.name} loses concentration on ${lost}.`); }

  loosen(e, c);
  feast(e, c, by);

  // D80: a carrier who goes down drops whatever it was carrying on its cell.
  for (const item of e.items ?? []) {
    if (item.carrierId === c.id && c.position) {
      item.carrierId = null;
      item.position = { ...c.position };
      say(e, c, 'note', `  The ${item.name} falls to the ground.`, { detail: { item: item.id } });
    }
  }

  if (c.called) vanish(e, c);
  else if (c.side === 'party') {
    c.deathSaves = { successes: 0, failures: 0, stable: false, dead: false };
    say(e, c, 'down', `${c.name} drops to 0 hit points and falls unconscious.`);
  } else {
    say(e, c, 'down', `${c.name} is slain.`);
  }
}

/** Marks what a hit used up for this turn: a Sneak Attack, a Divine Strike. */
export function spent(e           , extra          = [])       {
  if (extra.length) e.turn.fired = [...(e.turn.fired ?? []), ...extra.map(x => x.key)];
}

/** Half their Speed more this turn, and nobody gets a swing at them for leaving. */
export function stride(e           , c           , why        )       {
  if (e.turn.id !== c.id) return;
  e.turn.movementRemaining += Math.floor(speedOf(c, e.zones, e.map) / 2);
  e.turn.disengaged = true;
  say(e, c, 'note', `  ${c.name} ${why}: half their Speed more, and nobody gets a swing at them.`);
}

/** Says so when somebody got a second roll at a save (D128). */
export function tellAgain(e           , target           , save                    )       {
  if (save.again) say(e, target, 'note', `  ${target.name} rolls the save again (${save.again}).`, { detail: { target: target.id } });
}

/**
 * §5: a legendary creature can spend a resistance to turn a failed save into a
 * success. Applied after the roll, and it refunds the damage already taken.
 */
export function legendaryRescue(e           , target           , r                  )          {
  tellAgain(e, target, r.save);
  if (r.save.success || !target.legendaryResistances) return false;
  // Only worth spending on something that actually hurt.
  if (r.applied < target.maxHp * 0.1 && !r.conditionsApplied.length) return false;

  target.legendaryResistances--;
  target.hp = Math.min(target.maxHp, target.hp + r.applied - Math.floor(r.applied / 2));
  for (const name of r.conditionsApplied) C.remove(target, name       );
  say(e, target, 'note',
    `  ${target.name} spends a Legendary Resistance to succeed instead `
    + `(${target.legendaryResistances} left).`);
  return true;
}

export function dropConcentrationEffects(e           , c           , spell        )       {
  dropEffects(e, c, spell);
  dismiss(e, c, spell);
  for (const t of e.combatants) {
    removeBoons(t, spell, c.id);
    // Hold Person lets go the moment its caster does.
    t.conditions = t.conditions.filter(x => !(x.spell === spell && x.source === c.id));
  }
  dropWalls(e, c.id, spell);
  for (const z of dropZonesFor(e.zones, c.id, spell)) {
    say(e, c, 'note', `  The ${z.spell} disperses.`, { detail: { zone: z.id } });
  }
}

/** Damage forces a concentration save: DC 10 or half the damage (§8.5). */
export function checkConcentration(e           , c           , damage        , by            )       {
  // Every harm comes past here, so whoever shares it is hurt here too.
  shareHarm(e, c, damage);
  if (!c.concentration) return;
  const held = c.concentration, steady = c.traits?.filter(t => t.steadies && (t.steadies === true || (!t.steadies.school || t.steadies.school === held.school)) && holds(c, t)) ?? [];
  if (held.firm || steady.some(t => t.steadies !== true && t.steadies .never)) return;
  const more = steady.flatMap(t => (t.steadies !== true && t.steadies .adds ? [{ source: t.name, value: Math.max(0, t.steadies .adds === 'spell' ? (c.spellSaveDc ?? 8 + c.proficiencyBonus) - 8 - c.proficiencyBonus : c.mods[t.steadies .adds]) }] : []));
  const dc = concentrationDc(damage);
  const r = rollSave(e.rng, c, 'con', dc, more, false, [], c.concentration.steady || steady.some(t => t.steadies === true), Boolean(by?.features?.breaksFocus), steadyAt10(c, 'concentration') ? 10 : 0);
  if (r.success) {
    say(e, c, 'note', `  ${c.name} holds concentration on ${c.concentration.spell} (${r.roll.total} vs DC ${dc}).`,
      { roll: r.roll });
    return;
  }
  const lost = breakConcentration(c);
  if (lost) dropConcentrationEffects(e, c, lost);
  say(e, c, 'note', `  ${c.name} loses concentration on ${lost} (${r.roll.total} vs DC ${dc}).`,
    { roll: r.roll });
}

// --------------------------------------------------------- weapon mastery

/**
 * The three mastery riders that outlive the turn that imposed them (D58).
 *
 * They cannot live on the combatant, because each one expires relative to the
 * *attacker's* next turn rather than the sufferer's, and a condition only knows
 * how to count down against whoever carries it. Each entry therefore records
 * the round it was granted in and who granted it, and expiry is checked when
 * that creature's turn comes round again -- the same shape as `dodging`.
 */
                               
                                                                                 
                           
                                                                                
                                                  
                                                                          
                                                                 
 

export function freshMasteryFlags()               {
  return { vex: new Map(), sap: new Map(), slow: new Map() };
}

export const vexKey = (attacker        , target        )         => `${attacker}>${target}`;

/** Does this attacker hold a Vex against this target? Pure: preview calls it. */
export function hasVex(e           , attacker           , target           )          {
  return e.turnFlags.mastery.vex.has(vexKey(attacker.id, target.id));
}

/** Is this creature Sapped? Pure. */
export function isSapped(e           , c           )          {
  return e.turnFlags.mastery.sap.has(c.id);
}

/**
 * Spend the riders an attack roll consumes. Called after the roll is made, at
 * each of the three sites that roll one -- never from `attackOptions`, which
 * has to stay pure for `preview` (D12).
 */
export function spendMasteryRiders(e           , attacker           , target           , hit = false)       {
  afterAttack(e, attacker);
  if (hit) wasHit(e, attacker, target);
  if (target.boons?.some(b => b.onceOn)) target.boons = target.boons.filter(b => !b.onceOn);
  e.turnFlags.mastery.vex.delete(vexKey(attacker.id, target.id));
  e.turnFlags.mastery.sap.delete(attacker.id);
  // An attack gives away whoever made it from hiding.
  if (!e.turn.fired?.includes(quietKey(attacker))) giveAway(e, attacker, 'they attacked');
}

/**
 * Drop the riders a creature's own turn ends. Vex lasts "before the end of your
 * next turn", so it survives the turn it was granted on and dies at the end of
 * the following one; Sap and Slow both end at the start of the imposer's next
 * turn, which for this purpose is the same boundary.
 */
export function expireMasteryRiders(e           , c           )       {
  const f = e.turnFlags.mastery;
  for (const [key, round] of f.vex) {
    if (key.startsWith(`${c.id}>`) && e.round > round) f.vex.delete(key);
  }
  for (const [id, held] of f.sap) if (held.by === c.id && e.round > held.round) f.sap.delete(id);
  for (const [id, held] of f.slow) if (held.by === c.id && e.round > held.round) f.slow.delete(id);
}

/** Speed lost to Slow on this creature's turn, in feet. */
export function slowPenalty(e           , c           )         {
  return e.turnFlags.mastery.slow.get(c.id)?.feet ?? 0;
}

// -------------------------------------------------------------------- D80

const ZERO_ABILITIES                = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
const ZERO_MODS                = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };

/**
 * A destructible object, wearing just enough of the `Combatant` shape to run
 * through the same attack/targeting machinery a creature does (D12: one
 * oracle, not a second one forked for objects). Never added to
 * `e.combatants` -- built fresh whenever something needs to target or be
 * targeted by an object, and never mutated in place (attacks.ts copies its
 * `hp` back onto the real `EncounterObject` afterwards). `side` is set but
 * unused for targeting: nothing filters an attack or a use by an object's
 * side, since neither side owns one.
 */
export function objectAsCombatant(obj                 )            {
  return {
    id: obj.id, name: obj.name, side: 'enemy', sourceKey: `object:${obj.id}`,
    abilities: ZERO_ABILITIES, mods: ZERO_MODS, proficiencyBonus: 0,
    ac: obj.ac ?? 10, maxHp: obj.maxHp ?? obj.hp ?? 1, hp: obj.hp ?? 1, temporaryHp: 0,
    speed: {}, band: 0, size: 'medium', footprint: obj.footprint,
    saves: ZERO_MODS, skills: {},
    defenses: { immunities: obj.wall?.immune ?? [], resistances: [], vulnerabilities: obj.wall?.vulnerable ?? [], conditionImmunities: [] },
    conditions: [], actions: [], aiProfile: 'default', position: { ...obj.position }, initiative: null,
  };
}

/** The SRD's fall: 1d6 bludgeoning per 10 ft, and Prone if any of it hurt (D100). */
export function fallFrom(e           , c           , feet        )       {
  const count = Math.min(20, Math.floor(feet / 10));
  if (count < 1 || c.hp <= 0) return;
  const dmg = rollDamage(e.rng, { count, die: 6, bonus: 0 });
  const { applied } = applyDamage(c, [{ amount: dmg.total - softened(e, c, dmg.total), type: 'bludgeoning' }]);
  if (applied > 0) C.apply(c, { name: 'prone', until: 'permanent' });
  say(e, c, 'note', `  ${c.name} falls ${feet} feet for ${applied} damage${applied > 0 ? ' and lands Prone' : ''}.`,
    { roll: dmg, detail: { fall: true, damage: applied } });
  if (applied > 0) checkConcentration(e, c, applied);
  if (c.hp <= 0) markDown(e, c);
}

/** How far down a gap is, in feet, where no map says: what the edge of one already costs whoever is thrown over it (D117). */
const GAP_FEET = 30;

/**
 * Magic held them over a place they cannot stand, and has gone. Over a gap they fall into it, and
 * climb out at the nearest free place; from the top of a tree or a rock they only come down.
 */
export function setDown(e           , c           )       {
  if (!c.position || movementClass(c) === 'flying' || canStand(e.map, c.position, c, null)) return;
  const under = c.position, occ = occupancyOf(e.map, e.combatants, e.objects);
  const gap = TERRAIN[e.map.cells[under.y * e.map.width + under.x]]?.height === 'chasm';
  for (const p of spiral(e.map, under)) if (canStand(e.map, p, c, occ)) { c.position = p; break; }
  say(e, c, 'note', gap ? `  ${c.name} is left over the gap.` : `  ${c.name} comes down.`, { detail: { target: c.id, to: c.position } });
  c.band = 0;
  if (gap) fallFrom(e, c, GAP_FEET);
}

/**
 * Altitude band 1 (D20, D80): a hovering creature that turns Prone, becomes
 * Incapacitated, or loses its fly speed falls. This bundle's `rules.json`
 * carries no general movement-chapter text (it holds only proficiency,
 * spell slots, conditions, damage types, abilities, skills and sizes), so
 * this cites the published SRD 5.2.1 falling rule directly: "At the end of
 * a fall, a creature takes 1d6 Bludgeoning damage for every 10 feet it
 * fell, to a maximum of 20d6... The creature lands Prone, unless it avoids
 * taking damage from the fall." Band 1 is ~15 ft up, one increment of ten
 * rounded down, so the fall is a flat 1d6.
 *
 * Swept over every combatant after every `apply()` (not just the actor's),
 * so a fall triggers no matter what caused the grounding -- an attack that
 * knocks a hovering creature prone, a save that incapacitates it, anything
 * that strips its fly speed -- rather than only from the handful of call
 * sites that happen to apply those conditions today.
 */
export function checkFalls(e           )       {
  for (const c of e.combatants) {
    if (c.hp <= 0 || c.band <= 0) continue;
    const stillAirborne = Boolean(flySpeed(c)) && !C.has(c, 'prone') && !C.incapacitated(c);
    if (stillAirborne) continue;

    c.band = 0;
    const dmg = rollDamage(e.rng, { count: 1, die: 6, bonus: 0 });
    const { applied } = applyDamage(c, [{ amount: dmg.total, type: 'bludgeoning' }]);
    C.apply(c, { name: 'prone', until: 'permanent' });
    say(e, c, 'note',
      `${c.name} falls from the air, taking ${applied} bludgeoning damage and landing Prone.`,
      { roll: dmg, detail: { fall: true, damage: applied } });
    if (c.hp <= 0) markDown(e, c);
  }
}
