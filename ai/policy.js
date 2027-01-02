// The baseline enemy decision policy (§9.1).
//
// D11: this module drives the fight through the engine's public API only -- the
// same calls the player's UI makes. It has no privileged access, so it cannot
// cheat.
// D12: all outcome maths comes from engine preview(); nothing is recomputed here.
// D13: one scoring function, and a profile is a set of weights over its terms.
// D16: candidates are pruned by target tier, with an explicit approach mode.
import {
  active, attackOptions, attacksPerAction, byId, canAffordUse, canReachInMelee, checkObjectAttack,
  escapableConditions, inRange, living, objectProfile, objectivesView, occupancy, reachOf,
} from '../engine/encounter.js?v=mye0g5ha';
                                                                
import { effectOf, flySpeed, givesAny, ruleOf, typeOf } from '../engine/effects.js?v=mye0g5ha';
                                                        
import { effectiveAc, previewAttack } from '../engine/attack.js?v=mye0g5ha';
import { areaCells, creaturesIn, previewSaveEffect, saveFailChance } from '../engine/saves.js?v=mye0g5ha';
import {
  ABILITY_KEY, areaOf, boonFor, castable, damageOf, healingFor, isSelfCentred, obscures, pushOf, saveEffectFor, costFor, rechargeProblem, slotsRemaining, beamsOf, honedFor, spellData, spellProfile, targetCountFor, TURNED, typedFor,
} from '../engine/spells.js?v=mye0g5ha';
import {
  CELL_FEET, HIGH_GROUND_LEVELS, bodyCover, canStopAt, costMap, creatureDistance, distance, flowField,
  bodySees, idx, climbs, groundDistance, groundLevel, movementClass, occupiedCells, sightCell, speedOf, xy,
} from '../engine/grid.js?v=mye0g5ha';
                                                 
import { jumperOf } from '../engine/grid.js?v=mye0g5ha';
                                              
import { spentLoading } from '../engine/encounter/attacks.js?v=mye0g5ha';
import { burning } from '../engine/encounter/escape.js?v=mye0g5ha';
import { heldUp, inBlast } from '../engine/encounter/blasts.js?v=mye0g5ha';
import { smokeBetween } from '../engine/encounter/targeting.js?v=mye0g5ha';
                                                             
import { asPosts, goesRound } from '../engine/encounter/walls.js?v=mye0g5ha';
import { breach, canBear, drawWall, heatAt, inTheWay } from './walls.js?v=mye0g5ha';
import { beyondHelp, objectAsCombatant, shelterFrom } from '../engine/encounter/shared.js?v=mye0g5ha';
import { canCome, swings, teleportProblem } from '../engine/encounter/movement.js?v=mye0g5ha';
import { foreseen, tooBig } from '../engine/encounter/shove.js?v=mye0g5ha';
import { canGiveUpAttack, shoveOdds, shoveProblem } from '../engine/encounter/unarmed.js?v=mye0g5ha';
import { takes } from '../engine/encounter/sure.js?v=mye0g5ha';
import { inOmen } from '../engine/encounter/omens.js?v=mye0g5ha';
import { hideProblem } from '../engine/encounter/hiding.js?v=mye0g5ha';
import { areaRangeProblem, creatureTargetProblem, healedInArea, preserveLife, unsculpted } from '../engine/encounter/spellcasting.js?v=mye0g5ha';
                                                     
import * as C from '../engine/conditions.js?v=mye0g5ha';
import { charmReady, numbersFor } from '../engine/magic.js?v=mye0g5ha';
                                                                          
import { followsUp } from '../engine/encounter/strike-back.js?v=mye0g5ha';
import { asksAttackRoll } from '../engine/spell-summary.js?v=mye0g5ha';
import { versions } from './alters.js?v=mye0g5ha';
import { markTargets, slotTrades } from '../engine/alters.js?v=mye0g5ha';
import { averageDice } from '../engine/dice.js?v=mye0g5ha';
import { withChoices, worthBeginning, worthBracing, worthKeeping, worthMarking, worthShaping } from './stances.js?v=mye0g5ha';
import { blessTheBlade, bodily, rideTheBlow, tendTo } from './strikes.js?v=mye0g5ha';
import { auraCompany } from '../engine/auras.js?v=mye0g5ha';
import { ORDER, waiting } from '../engine/encounter/called.js?v=mye0g5ha';
import { callPlan, holdWorth, isLasting, lastingPlan, laterWorth, orderPlan, ordersAbout } from './lasting.js?v=mye0g5ha';
import { lulled, mustDo } from '../engine/encounter/orders.js?v=mye0g5ha';
import { lentTo, notYet } from '../engine/again.js?v=mye0g5ha';
import { armsFor, attackerOf, swingAt } from '../engine/encounter/lasting.js?v=mye0g5ha';

                          
                 
               
                   
                      
                       
                                                                         
                  
                                                                   
                       
     
                                                                            
                                                                         
    
                                                                         
                                                                           
                                                                       
                                                                            
                                                  
     
                
     
                                                                        
                                                                           
                                                                             
                                                                             
                                                                            
                                                                        
                            
     
                
     
                                                                             
                                                                         
                                                                       
                                                                          
                                                                            
                                                                       
                                                                           
                                                                             
                                                                       
                                                             
     
                    
     
                                                                           
                                                                             
                                                                             
                                   
     
                  
 

/** Profiles are data, not code paths (D13). Tuning is editing these numbers. */
export const PROFILES                          = {
  default: { damage: 1.0, kill: 6, exposure: -0.35, opportunity: -2.0, selfPreserve: -0.5, cluster: 1.0, friendlyFire: -8, melee: 1.0, focus: 0, objective: 3, shelter: -0.2 },
  // D74: opportunity was only -0.5, weak enough that a few extra points of
  // kill chance on a target across the room outweighed the attack it ate
  // stepping away from whoever it was already fighting. Raised to sit with
  // the other profiles, and `focus` now does the rest of the work: a brute
  // fights what is in front of it rather than pathing to the softest target.
  brute: { damage: 1.2, kill: 7, exposure: -0.05, opportunity: -2.0, selfPreserve: -0.05, cluster: 0.9, friendlyFire: -4, melee: 1.4, focus: -0.3, objective: 0.3, shelter: 0 },
  skirmisher: { damage: 1.0, kill: 6, exposure: -0.60, opportunity: -5.0, selfPreserve: -1.0, cluster: 1.0, friendlyFire: -8, melee: 0.7, focus: 0, objective: 6, shelter: -0.4 },
  swarmer: { damage: 1.1, kill: 8, exposure: -0.20, opportunity: -1.5, selfPreserve: -0.2, cluster: 1.0, friendlyFire: -6, melee: 1.25, focus: 0, objective: 2, shelter: -0.1 },
  // Casters and legendary creatures are the ones with areas worth aiming.
  // A caster in melee is a caster losing, so its melee weight is far below 1.
  caster: { damage: 1.0, kill: 6, exposure: -0.90, opportunity: -4.0, selfPreserve: -1.5, cluster: 1.4, friendlyFire: -10, melee: 0.25, focus: 0, objective: 3, shelter: -0.5 },
  legendary: { damage: 1.1, kill: 7, exposure: -0.30, opportunity: -1.0, selfPreserve: -0.6, cluster: 1.5, friendlyFire: -8, melee: 1.1, focus: 0, objective: 6, shelter: -0.1 },
  // D74: a true animal (build-engine.mjs's `aiProfile`, type === 'beast')
  // reads as simply as a brute -- it goes for whatever is nearest, harder
  // even than a brute, since nothing here is fighting with tactics at all.
  // `objective` is 0: an animal fighting on instinct has no notion of one.
  beast: { damage: 1.1, kill: 6, exposure: -0.05, opportunity: -2.0, selfPreserve: -0.1, cluster: 0.9, friendlyFire: -4, melee: 1.3, focus: -0.4, objective: 0, shelter: 0 },
};

export const weightsFor = (c           )          => PROFILES[c.aiProfile] ?? PROFILES.default;

                           
                 
                
                    
                                                                                
                                                   
 

                     
                                                                              
                                               
                                            
                                                                                                                                                                          
                                                                                             
                             
                                                                                           
                               
                                                            
               
                                                                                      
                                                                                    
              
                   
                    
                         
                     
                
                   
                
 

/**
 * Reward for attacking a creature the AI side's own objectives single out
 * (D9x): the carrier of an item the party must deliver (`retrieve`), and a
 * `protect` target whose death ends the fight outright. Zero with no
 * scenario, or when neither condition names this particular target.
 */
function objectiveTargetBonus(e           , target           )         {
  if (!e.objectives) return 0;
  let bonus = 0;
  for (const c of e.objectives.victory.conditions) {
    if (c.type !== 'retrieve') continue;
    const item = e.items.find(i => i.id === c.item);
    if (item?.carrierId === target.id) bonus += 15;
  }
  for (const c of e.objectives.defeat.conditions) {
    if (c.type === 'protect' && c.who === target.name) bonus += 20;
  }
  return bonus;
}

/**
 * Reward for a destination that stands in a zone the AI side's own
 * objectives care about (D9x): a `hold` zone (contesting it directly denies
 * the party's count -- symmetric, so either side wants a body there), or,
 * for the *enemy* only, the cells a `reach`/`retrieve` objective needs the
 * party in or passing through (a body in the way is the closest this build
 * gets to "blocking the exit"). Never for the party's own attacks in its own
 * destination zone -- there is nothing to gain by fighting from inside the
 * exit rather than wherever the fight actually is. Zero with no scenario.
 */
function objectiveZoneBonus(e           , actorSide                   , dest       )         {
  if (!e.objectives) return 0;
  let bonus = 0;
  for (const c of e.objectives.victory.conditions) {
    if (!c.zone) continue;
    const contestable = c.type === 'hold'
      || ((c.type === 'reach' || c.type === 'retrieve') && actorSide === 'enemy');
    if (!contestable) continue;
    const zone = e.markerZones.find(z => z.id === c.zone);
    if (zone?.cells.some(p => p.x === dest.x && p.y === dest.y)) bonus += 10;
  }
  return bonus;
}

/**
 * What an effect with no save is worth besides its damage (D116): a turn taken
 * away, a refusal spent, somebody thrown off a bridge.
 */
function controlWorth(e           , actor           , t           , data           , from       )         {
  if (!data.sure) return 0;
  const name = saveEffectFor(data, actor, 0)?.conditions?.[0]?.name, push = pushOf(data);
  const holds = name && takes(t, name) === 'yes', moves = push && !tooBig(t);
  if (!holds && !moves) return 0;
  if (t.legendaryResistances) return 1.5;
  let worth = holds ? (name === 'stunned' ? 7 : 3) : 0;
  if (moves) {
    const { fell, swept, into } = foreseen(e, from, t, push .feet);
    worth += swept ? (t.boss || t.side === 'party' ? 10 : Math.min(t.hp, 30) + 8) : fell ? 3 + fell * 0.35 : into ? 1 : 0.5;
  }
  return worth;
}

/**
 * What a push on each hit is worth, or less than nothing where it is better left out: over an edge above all, then off
 * themselves, and not away from a friend's blade. `chance` is of one hit, and there may be several.
 */
function drivenWorth(e           , actor           , t           , feet        , chance        , beams        )         {
  if (!feet || tooBig(t) || !actor.position) return 0;
  const over = (far        )         => {
    const { fell, swept } = foreseen(e, actor.position , t, far);
    return swept ? (t.boss || t.side === 'party' ? 10 : Math.min(t.hp, 30) + 8) : fell ? 3 + fell * 0.35 : 0;
  };
  const drop = Math.max(over(feet) * (1 - (1 - chance) ** beams), over(feet * beams) * chance ** beams);
  if (drop > 0) return drop;
  if (creatureDistance(actor, t, e.map) <= CELL_FEET) return 1.5;
  return living(e).some(x => x.side === actor.side && x !== actor && x.position && canReachInMelee(x, t, CELL_FEET, e.map)) ? -1 : 0.3;
}

/** What a mark on the ground will cost whoever is still there (D118). */
function omenAt(e           , actor           , at       )         {
  const o = inOmen(e, actor, at);
  return (o ? o.move.damage.reduce((s, d) => s + d.count * (d.die + 1) / 2 + d.bonus, 0) : 0) + heatAt(e, actor, at);
}

/** The nearest square out of whatever is marked, once there is nothing better to do with the movement. */
function stepOut(e           , actor           )                {
  if (!actor.position || !(inOmen(e, actor) || heatAt(e, actor, actor.position)) || e.turn.movementRemaining <= 0) return null;
  const cm = walkable(e, actor), occ = occupancy(e);
  let best = -1, least = Infinity;
  for (let i = 0; i < cm.cost.length; i++) {
    const p = xy(e.map, i);
    if (!Number.isFinite(cm.cost[i]) || !canStopAt(e.map, p, actor.footprint, occ, actor.id) || inOmen(e, actor, p) || heatAt(e, actor, p)) continue;
    const cost = cm.cost[i] + threatAt(e, actor, p);
    if (cost < least) { least = cost; best = i; }
  }
  return best < 0 ? null : { type: 'move', to: xy(e.map, best) };
}

/** Expected incoming damage if the actor stood on `cell` (the exposure term). */
function threatAt(e           , actor           , cell       )         {
  let total = 0;
  for (const foe of living(e).filter(c => c.side !== actor.side)) {
    if (!foe.position) continue;
    if (groundDistance(e.map, foe.position, foe.footprint, cell, actor.footprint) > reachOf(foe)) continue;
    // D84: a melee-reliant foe standing at this range only actually threatens
    // when the bands line up or its reach is 15 ft+ -- a no-op for every
    // ground fight (both bands 0), which is what keeps this a genuine
    // extension rather than a behaviour change for the 24-and-counting
    // catalogue entries with no flyer in them at all.
    if (foe.band !== actor.band && reachOf(foe) < 15) continue;
    let best = 0;
    for (const a of foe.actions) {
      for (const p of a.attacks ?? []) {
        best = Math.max(best, previewAttack(foe, actor, p).expectedDamage);
      }
    }
    total += best;
  }
  return total;
}

/**
 * What the other side could shoot at the actor standing on `cell`, by the
 * cover it would have there: each foe's best ranged attack within its normal
 * range. Foes near enough to use a blade are `threatAt`'s. The previews are
 * worked out once for each kind of cover, so a whole field of squares is cheap.
 */
function shotsAt(e           , actor           )                          {
  const archers = living(e).filter(c => c.side !== actor.side && c.position).map(foe => {
    const shots = foe.actions.flatMap(a => a.attacks ?? []).filter(p => p.attackType !== 'melee' && p.range);
    const worth = (cover                                    ) =>
      shots.reduce((m, p) => Math.max(m, previewAttack(foe, actor, p, { cover }).expectedDamage), 0);
    return {
      foe, reach: reachOf(foe), range: Math.max(0, ...shots.map(p => p.range ?? 0)),
      none: worth('none'), half: worth('half'), 'three-quarters': worth('three-quarters'),
    };
  }).filter(a => a.none > 0);
  return cell => {
    let total = 0;
    for (const a of archers) {
      const d = groundDistance(e.map, a.foe.position , a.foe.footprint, cell, actor.footprint);
      if (d <= a.reach || d > a.range) continue;
      const cover = bodyCover(e.map, a.foe        , { position: cell, footprint: actor.footprint, band: actor.band }, null, e.objects);
      if (cover !== 'total') total += a[cover];
    }
    return total;
  };
}

/**
 * How much an enemy still wants to shoot somebody its friends have shot already
 * this round (D122): two are enough on one hero, and the rest look elsewhere or
 * close in. Creatures with bosses' minds, the party and blades do not care.
 */
function crowded(e           , actor           , target           )         {
  if (actor.side !== 'enemy' || actor.boss) return 1;
  const by = new Set        ();
  for (let i = e.log.length - 1; i >= 0 && e.log[i].round === e.round; i--) {
    const l = e.log[i];
    if (l.detail?.far && l.detail.target === target.id && l.actor !== actor.id) by.add(l.actor);
  }
  return by.size >= 2 ? 0.25 : 1;
}

/** Whether it has anything to do from a distance: a ranged attack, not a blade it might throw. */
const shoots = (actor           )          =>
  actor.actions.some(a => (a.attacks ?? []).some(p => p.attackType === 'ranged'));

/** How many opportunity attacks leaving the current square would provoke. */
function opportunityCost(e           , actor           , dest       )         {
  if (!actor.position) return 0;
  if (dest.x === actor.position.x && dest.y === actor.position.y) return 0;
  let n = 0;
  for (const foe of living(e).filter(c => c.side !== actor.side)) {
    if (e.reactionsUsed.has(foe.id) || givesAny(foe, 'noReactions')) continue;
    const reach = reachOf(foe);
    const wasThreatened = canReachInMelee(foe, actor, reach, e.map);
    const stillThreatened = foe.position
      && groundDistance(e.map, foe.position, foe.footprint, dest, actor.footprint) <= reach;
    if (wasThreatened && !stillThreatened) n++;
  }
  return n;
}

/**
 * Candidate destinations (D16): the current cell, the cheapest cell adjacent to
 * each reachable target, the cheapest cell that brings a ranged target into
 * range, and the cheapest cell outside all enemy threat. Never every cell.
 */
function candidateDestinations(e           , actor           , cm                            )          {
  const seen = new Set        ();
  const out          = [];
  const push = (p       ) => {
    const i = idx(e.map, p.x, p.y);
    if (seen.has(i)) return;
    seen.add(i);
    out.push(p);
  };
  if (actor.position) push(actor.position);

  const occ = occupancy(e);
  const free = (i        ) => canStopAt(e.map, xy(e.map, i), actor.footprint, occ, actor.id);

  const foes = living(e).filter(c => c.side !== actor.side && c.position);
  const reach = reachOf(actor);

  for (const foe of foes) {
    // Cheapest reachable cell within melee reach of this target.
    let bestMelee = -1;
    let bestRanged = -1;
    for (let i = 0; i < cm.cost.length; i++) {
      if (!Number.isFinite(cm.cost[i]) || !free(i)) continue;
      const p = xy(e.map, i);
      const d = groundDistance(e.map, p, actor.footprint, foe.position , foe.footprint);
      if (d <= reach && (bestMelee === -1 || cm.cost[i] < cm.cost[bestMelee])) bestMelee = i;
      if (d <= 60 && d > reach && (bestRanged === -1 || cm.cost[i] < cm.cost[bestRanged])) bestRanged = i;
    }
    if (bestMelee !== -1) push(xy(e.map, bestMelee));
    if (bestRanged !== -1) push(xy(e.map, bestRanged));
  }

  // D9x: also route toward any object worth operating -- a ballista is as
  // good a destination as a target, once it beats the actor's own options
  // (scored identically in `scoreCandidates` below). Not gated on whether the
  // turn can currently afford `use.cost`: a creature two turns out still
  // wants to be walking this way.
  for (const obj of e.objects) {
    if (obj.broken || !obj.use?.attack || actor.handless) continue;
    let bestCell = -1;
    for (let i = 0; i < cm.cost.length; i++) {
      if (!Number.isFinite(cm.cost[i]) || !free(i)) continue;
      const p = xy(e.map, i);
      if (groundDistance(e.map, p, actor.footprint, obj.position, obj.footprint) > obj.use.reach) continue;
      if (bestCell === -1 || cm.cost[i] < cm.cost[bestCell]) bestCell = i;
    }
    if (bestCell !== -1) push(xy(e.map, bestCell));
  }

  // D100: for a creature that shoots, the best-sheltered square it can shoot
  // from, and the one that looks down on the most of them.
  if (weightsFor(actor).shelter < 0 && shoots(actor)) {
    const range = Math.max(...actor.actions.flatMap(a => a.attacks ?? []).filter(p => p.attackType === 'ranged').map(p => p.range ?? 0));
    const shots = shotsAt(e, actor);
    let nest = -1, least = Infinity, clearest = 0, perch = -1, most = 0;
    for (let i = 0; i < cm.cost.length; i++) {
      if (!Number.isFinite(cm.cost[i]) || !free(i)) continue;
      const p = xy(e.map, i);
      const from = { position: p, footprint: actor.footprint, band: actor.band };
      const level = groundLevel(e.map, p, actor.footprint);
      let marks = 0, clear = 0, below = 0;
      for (const f of foes) {
        if (groundDistance(e.map, p, actor.footprint, f.position , f.footprint) > range) continue;
        const cover = bodyCover(e.map, from, f        , null, e.objects);
        if (cover === 'total') continue;
        marks++;
        if (cover === 'none') clear++;
        if (level - groundLevel(e.map, f.position , f.footprint) >= HIGH_GROUND_LEVELS) below++;
      }
      if (!marks) continue;
      const risk = shots(p) + threatAt(e, actor, p);
      // As safe as the best so far: the one with more clear shots, then the nearer.
      const same = Math.abs(risk - least) <= 1e-9;
      if (risk < least - 1e-9 || (same && (clear > clearest || (clear === clearest && cm.cost[i] < cm.cost[nest])))) {
        least = risk; clearest = clear; nest = i;
      }
      if (below > most || (below === most && below > 0 && cm.cost[i] < cm.cost[perch])) { most = below; perch = i; }
    }
    if (nest !== -1) push(xy(e.map, nest));
    if (perch !== -1) push(xy(e.map, perch));
  }

  // The retreat option: cheapest reachable cell nobody threatens.
  let safest = -1;
  for (let i = 0; i < cm.cost.length; i++) {
    if (!Number.isFinite(cm.cost[i]) || !free(i)) continue;
    const p = xy(e.map, i);
    if (threatAt(e, actor, p) > 0) continue;
    if (safest === -1 || cm.cost[i] < cm.cost[safest]) safest = i;
  }
  if (safest !== -1) push(xy(e.map, safest));

  return out;
}

function scoreCandidates(e           , actor           , cm                            )              {
  const w = weightsFor(actor);
  const dests = candidateDestinations(e, actor, cm);
  // Charmed excludes the charmer from the list entirely, rather than letting
  // the AI score an attack the engine will then refuse (§8.4).
  // Whoever has been talked out of the fight is let be while there is anybody else.
  const all = living(e).filter(c => c.side !== actor.side && C.canTarget(actor, c)), awake = all.filter(c => !lulled(c));
  const foes = awake.length ? awake : all;
  const out              = [];
  const shots = w.shelter < 0 ? shotsAt(e, actor) : () => 0;

  // How many swings the Attack action still buys: what is left of one already
  // under way, or the whole thing if it has not started.
  const swings = e.turn.id === actor.id && e.turn.attacksRemaining > 0
    ? e.turn.attacksRemaining
    : null;

  // D74's focus term: how much farther each target is than the nearest one,
  // measured from where the actor actually stands right now -- not from
  // whatever destination is under evaluation, which is chosen to reach a
  // particular target and would make every target look "nearest" to itself.
  // Straight-line feet, same approximation `threatAt` and `opportunityCost`
  // already use; a brute or beast does not path-plan around this, it just
  // goes for whoever is closest.
  const distFromHere = new Map                ();
  for (const f of foes) {
    if (!actor.position || !f.position) continue;
    distFromHere.set(f.id, groundDistance(e.map, actor.position, actor.footprint, f.position, f.footprint));
  }
  const eager = new Map(foes.map(f => [f.id, crowded(e, actor, f)]));
  const shotAlready = (t           )         => eager.get(t.id) ?? 1;
  const nearestFoeDist = distFromHere.size ? Math.min(...distFromHere.values()) : 0;

  for (const dest of dests) {
    const moveCost = cm.cost[idx(e.map, dest.x, dest.y)] ?? 0;
    const exposure = threatAt(e, actor, dest);
    const provoked = opportunityCost(e, actor, dest);
    const shotAt = shots(dest);
    const hpFraction = actor.hp / actor.maxHp;
    // D9x: a per-destination bonus for standing somewhere the AI side's own
    // objectives care about -- zero with no scenario, added once per `dest`
    // rather than per attack so every attack scored from a contested zone
    // reflects "and I'm holding the line" the same way exposure already does.
    const zoneBonus = w.objective * objectiveZoneBonus(e, actor.side, dest) - 0.5 * omenAt(e, actor, dest) + workBonus(e, actor, dest) + Math.min(2, auraCompany(actor, dest));

    // Evaluate from the destination by standing the actor there temporarily.
    const real = actor.position;
    actor.position = dest;

    // D81: "use the ballista from its reach" is a candidate exactly like any
    // attack from a destination -- the object's own profile stands in for
    // the actor's weapon, scored by the same terms below, bounded to objects
    // actually operable from `dest` and affordable this turn (D66).
    const sources                                                                      = [];
    for (const action of actor.actions) {
      if (action.kind !== 'attack') continue;   // D9: prose actions are skipped
      for (const profile of action.attacks ?? []) if (!spentLoading(e, actor, profile)) sources.push({ actionName: action.name, profile });
    }
    for (const obj of e.objects) {
      if (obj.broken || !obj.use?.attack || actor.handless) continue;
      if (!canAffordUse(e, obj.use.cost)) continue;
      if (groundDistance(e.map, dest, actor.footprint, obj.position, obj.footprint) > obj.use.reach) continue;
      sources.push({ actionName: obj.name, profile: objectProfile(obj), objectId: obj.id });
    }

    for (const { actionName, profile, objectId } of sources) {
      for (const target of foes) {
        const legal = objectId
          ? checkObjectAttack(e, e.objects.find(o => o.id === objectId) , target)
          : inRange(e, actor, target, profile);
        if (!legal.can) continue;
        // An object fires from its own cell, not the operator's -- cover and
        // range are already settled by `checkObjectAttack` above, so this is
        // a plain preview with no advantage/disadvantage guesswork, the same
        // simplification `worthClosing` makes for a hypothetical melee swing.
        const opts = objectId ? { cover: 'none'          } : attackOptions(e, actor, target, profile);
        // A long reach through a solid wall can never land; walk round it (D97).
        if (opts.cover === 'total') continue;
        const o = previewAttack(actor, target, profile, opts);
        const killChance = target.hp <= o.averageOnHit ? o.hitChance : 0;
        const farther = Math.max(0, (distFromHere.get(target.id) ?? 0) - nearestFoeDist);
        const objBonus = w.objective * objectiveTargetBonus(e, target);
        const keen = profile.attackType !== 'melee' && groundDistance(e.map, dest, actor.footprint, target.position , target.footprint) > CELL_FEET ? shotAlready(target) : 1;

        // An Attack action is worth every swing it contains, not one (D59).
        // Scoring a three-attack Multiattack as a single swing made spells
        // and breath weapons look better than they are against anything with
        // one. The kill and exposure terms are per-turn and do not scale. An
        // object's own attack fires once, never multiattacks.
        const score =
          keen * (w.damage * o.expectedDamage * (objectId || profile.loading ? 1 : swings ?? attacksPerAction(actor, profile)) + w.kill * killChance)
          + w.exposure * exposure
          + w.shelter * shotAt
          + w.opportunity * provoked
          + w.selfPreserve * exposure * (1 - hpFraction)
          + w.focus * farther
          + objBonus
          + zoneBonus;

        out.push({
          dest, moveCost, target, profile, actionName, score,
          expected: o.expectedDamage,
          label: objectId ? `${profile.name ?? actionName} (use) → ${target.name}` : `${profile.name ?? actionName} → ${target.name}`,
          use: objectId ? { objectId } : undefined,
        });
      }
    }
    // D124: a hero shoves whoever stands at an edge. Elsewhere a blow is worth more.
    if (actor.side === 'party' && canGiveUpAttack(e)) for (const target of foes) {
      if (target.legendaryResistances || shoveProblem(e, actor, target, 'push')) continue;
      const { swept, fell } = foreseen(e, dest, target, CELL_FEET);
      if (!swept && !fell) continue;
      const { chance } = shoveOdds(actor, target), gone = swept && !target.boss;
      const harm = chance * Math.min(target.hp, gone ? target.hp : swept ? 10.5 : 0.35 * fell);
      out.push({
        dest, moveCost, target, profile: null       , actionName: 'Shove', expected: harm, shove: true,
        score: w.damage * harm + w.kill * (gone ? chance : 0) + (w.exposure + w.selfPreserve * (1 - hpFraction)) * exposure
          + w.shelter * shotAt + w.opportunity * provoked + w.objective * objectiveTargetBonus(e, target) + zoneBonus,
        label: `shoves ${target.name} ${swept ? 'over the edge' : `off a ${fell} ft drop`}`,
      });
    }
    // D101: shoot the powder. Worth what the blast does to everyone standing in it, friends and self counted.
    for (const obj of e.objects) {
      if (obj.broken || !(obj.blast || obj.holds) || obj.hp == null) continue;
      const caught = obj.blast ? living(e).filter(t => inBlast(e.map, obj, t, e.objects)) : heldUp(e, obj);
      const hurt = caught.filter(t => t.side !== actor.side);
      if (!hurt.length) continue;
      // Half the time they save, and a save halves it. A fall has no save, costs them their footing and the way back up.
      const each = obj.blast ? 0.75 * obj.blast.damage.reduce((n, d) => n + d.count * (d.die + 1) / 2 + d.bonus, 0)
        : 12 + 1.75 * (groundLevel(e.map, hurt[0].position , hurt[0].footprint) - obj.holds .to);
      const worth = hurt.reduce((n, t) => n + w.damage * w.cluster * Math.min(t.hp, each) + (t.hp <= each ? w.kill : 0), 0)
        + w.friendlyFire * (caught.length - hurt.length);
      const phantom = objectAsCombatant(obj);
      for (const { actionName, profile, objectId } of sources) {
        if (objectId || !inRange(e, actor, phantom, profile).can) continue;
        const o = previewAttack(actor, phantom, profile, attackOptions(e, actor, phantom, profile));
        if (o.averageOnHit < obj.hp) continue;
        out.push({
          dest, moveCost, target: hurt[0], profile, actionName, expected: each * hurt.length * o.hitChance,
          score: worth * o.hitChance + (w.exposure + w.selfPreserve * (1 - hpFraction)) * exposure + w.shelter * shotAt + w.opportunity * provoked,
          label: `${profile.name ?? actionName} → ${obj.name}, under ${hurt.map(t => t.name).join(' and ')}`, burst: { objectId: obj.id },
        });
      }
    }
    actor.position = real;
  }

  // D15: a stable tie-break, so an identical seed replays identically.
  out.sort((a, b) => b.score - a.score
    || a.target.id.localeCompare(b.target.id)
    || a.moveCost - b.moveCost);
  return out;
}

/**
 * Score every save-based action the creature could use from where it stands --
 * a breath weapon, a gaze, a pulse. These are worth far more than a single
 * attack when the party is bunched, which is the whole point of the cluster
 * weight (D13).
 */
function scoreSaveActions(e           , actor           )              {
  const w = weightsFor(actor);
  const out              = [];
  if (!actor.position) return out;

  const foes = living(e).filter(c => c.side !== actor.side && c.position);
  const allies = living(e).filter(c => c.side === actor.side && c.id !== actor.id);
  const origin = sightCell(actor);

  /*
   * What the turn can still pay for (D66).
   *
   * Without this the AI happily proposed a full action it had already spent,
   * the engine refused it with "has already acted", and neither side gave way:
   * a Gladiator in the gladiator pit chose the same save-action 895 times in a
   * row and the fight never ended. Half the level-10 encounters hung this way.
   */
  const mine = e.turn.id === actor.id;
  const canAction = !mine || !e.turn.actionUsed;
  const canBonus = !mine || !e.turn.bonusUsed;

  for (const action of actor.actions) {
    if (action.kind !== 'save' || !action.save) continue;
    if (action.available === false) continue;
    if (action.usesLeft !== undefined && action.usesLeft <= 0) continue;
    if (action.type !== 'action' && action.type !== 'bonus_action') continue;
    if (action.type === 'action' && !canAction) continue;
    if (action.type === 'bonus_action' && !canBonus) continue;

    const effect = {
      ability: action.save.ability,
      dc: action.save.dc,
      damage: action.onFail?.damage ?? [],
      onSuccess: (action.onSuccess?.effect === 'none' ? 'none' : 'half')                   ,
    };

    // Try aiming at each enemy and keep the best facing.
    for (const foe of foes) {
      const toward = sightCell(foe);
      let caught             ;

      if (action.targets?.scope === 'area' && action.targets.area) {
        const cells = areaCells(e.map, {
          shape: action.targets.area.shape       ,
          size: action.targets.area.size,
          length: action.targets.area.length ?? action.targets.area.size,
          width: action.targets.area.width ?? 5,
        }, origin, toward);
        caught = creaturesIn(e.map, cells, living(e)).filter(t => t.id !== actor.id);
      } else {
        const range = action.targets?.range ?? 30;
        if (creatureDistance(actor, foe, e.map) > range) continue;
        if (!bodySees(e.map, actor        , foe        , e.objects)) continue;
        caught = [foe];
      }

      const enemiesHit = caught.filter(t => t.side !== actor.side);
      if (!enemiesHit.length) continue;
      const alliesHit = caught.filter(t => t.side === actor.side).length;

      let value = 0;
      let kills = 0;
      for (const t of enemiesHit) {
        const behind = shelterFrom(e, origin, t), expected = previewSaveEffect(effect, t, behind);
        value += expected;
        if (t.hp <= expected * 1.5) kills += saveFailChance(t, effect.ability, effect.dc, behind);
      }
      // A condition that removes a turn is worth roughly a round of its damage.
      const control = (action.onFail?.conditions?.length ?? 0) > 0 ? enemiesHit.length * 3 : 0;

      const score = w.cluster * w.damage * value
        + w.kill * kills
        + w.friendlyFire * alliesHit
        + control
        + w.exposure * threatAt(e, actor, actor.position);

      out.push({
        dest: actor.position,
        moveCost: 0,
        target: enemiesHit[0],
        profile: null       ,
        actionName: action.name,
        score,
        expected: value,
        label: `${action.name} (${enemiesHit.length} caught)`,
        saveAction: { name: action.name, toward },
      });
    }
  }
  return out;
}

/**
 * Where to centre an area spell on a foe: its middle, or the nearest square it
 * fills that the engine would accept. A big creature can be in range at its
 * edge and out of it at its middle (D97).
 */
function aimPoint(e           , actor           , s           , foe           )               {
  const middle = sightCell(foe);
  if (!areaRangeProblem(e, actor, s, middle)) return middle;
  return occupiedCells(e.map, foe.position , foe.footprint).map(i => xy(e.map, i))
    .filter(p => !areaRangeProblem(e, actor, s, p))
    .sort((a, b) => distance(a, middle) - distance(b, middle))[0] ?? null;
}

/** What a spell's rider adds in harm: damage still to come, or a burst, friends caught by it counted against. */
function andThen(e           , actor           , data           , castAt        , target           , chance        )         {
  const fx = ruleOf(data.name), above = Math.max(0, castAt - data.level);
  const mean = (d                                                  )         => (d.count + (d.perSlot ?? 0) * above) * (d.die + 1) / 2;
  let out = fx?.later ? chance * mean(fx.later) : 0;
  const b = fx?.burst;
  if (b) {
    const dc = numbersFor(actor, data.name).dc;
    const by = living(e).filter(t => t.position && (t === target || creatureDistance(target, t, e.map) <= b.feet)), marks = markTargets(actor, data, by).altered;
    for (const t of by) {
      if (!marks?.spared?.includes(t.id)) out += (t.side === actor.side ? -1.5 : 1) * saveFailChance(t, 'dex', dc, 0, [], false, marks?.hindered === t.id) * mean(b);
    }
  }
  return out;
}

/**
 * Whether an effect spell (effects.json) is worth casting now, on whom, and how much. Nobody
 * gets one they already have, and only what the entry gives a worth is ever cast.
 */
function effectPlan(
  e           , actor           , data           , castAt        , fx             , foes             , allies             ,
)                                                                                                                                          {
  const name = data.name, worth = fx.worth ?? 0, gives = fx.gives ?? {};
  if (fx.restores || fx.stabilises) {
    // Mending: whoever it can reach that would gain most by it.
    const amount = fx.restores ? fx.restores.amount + fx.restores.perSlot * Math.max(0, castAt - data.level) : 0;
    const gain = (t           )         => {
      if (fx.stabilises) return t.hp <= 0 && t.deathSaves && !t.deathSaves.dead && !t.deathSaves.stable ? 8 : 0;
      const back = givesAny(t, 'noHealing') ? 0 : Math.min(amount, t.maxHp - t.hp);
      // Not worth a great slot for a scratch.
      return back >= amount / 2 || (t.hp <= 0 && back > 0) ? back * 1.2 + (t.hp <= 0 ? 25 : 0) : 0;
    };
    const t = allies.filter(a => a.position && a !== actor && gain(a) > 0 && !creatureTargetProblem(e, actor, data, a))
      .sort((a, b) => gain(b) - gain(a))[0];
    return t ? { target: t, score: gain(t), expected: fx.restores ? Math.min(amount, t.maxHp - t.hp) : 0, label: `${name} → ${t.name}`, spell: { name, targetIds: [t.id] } } : null;
  }
  // Dice on the blow just landed are for `rideTheBlow` to weigh.
  if (!worth || (fx.strike && fx.strike !== true) || (data.concentration && actor.concentration)) return null;
  const has = (t           )          => Boolean(t.boons?.some(b => b.spell === name) || t.conditions.some(x => x.spell === name));
  const dealt = (types          )          => foes.some(f => f.actions.some(a => [...(a.attacks ?? []).flatMap(x => [...x.damage, ...x.extra]), ...(a.onFail?.damage ?? [])].some(d => types.includes(d.type))));
  const useful = (t           )          => !has(t) && t.hp > 0
    && !(fx.unarmoured && t.armored)
    && !(fx.other && t === actor)
    // One weapon at a time: cast again it only leaves the last one.
    && !(fx.weapon && (!armsFor(actor, t, data, castAt, fx) || allies.some(a => a.boons?.some(b => b.spell === name && b.source === actor.id))))
    && !(fx.held && (t === actor || t.boons?.some(b => b.held)))
    && !(gives.acAtLeast !== undefined && effectiveAc(t) >= gives.acAtLeast)
    && !(gives.against && !foes.some(f => gives.against .includes(typeOf(f))))
    && !(fx.hides && C.has(t, 'invisible'))
    && !(fx.lifts && !fx.lifts.some(n => C.has(t, n)))
    && !(gives.resist && !gives.hurtsBack && !dealt(gives.resist))
    && !(gives.seesInvisible && !foes.some(f => C.has(f, 'invisible')));
  const best = (targets             , score        , more                                    = {}) => ({
    target: targets[0], score, expected: more.expected ?? 0,
    label: targets.length > 1 ? `${name} → ${targets.length} creatures` : `${name} → ${targets[0].name}`,
    spell: { name, ...(more.at ? { at: more.at } : { targetIds: targets.map(t => t.id) }) },
  });
  const count = targetCountFor(data, castAt, actor), area = areaOf(data);

  if (fx.to === 'self' || (fx.to !== 'foe' && !area)) {
    const friends = (fx.to === 'self' ? [actor] : allies.filter(a => a.position))
      .filter(t => useful(t) && !creatureTargetProblem(e, actor, data, t))
      // Whoever is in most danger first, and somebody else before oneself.
      .sort((a, b) => Number(a === actor) - Number(b === actor) || a.hp / a.maxHp - b.hp / b.maxHp)
      .slice(0, count);
    return friends.length ? best(friends, worth * friends.length) : null;
  }

  const ability = ABILITY_KEY[String(data.save ?? '').toLowerCase()];
  const dc = numbersFor(actor, name).dc;
  const harmed = fx.harm ? damageOf(data, castAt, actor).reduce((n, d) => n + averageDice(d), 0) : 0;
  const value = (t           , harder = false)         => {
    if (has(t) || (fx.passes && t.defenses.conditionImmunities.includes(fx.passes)) || (fx.condition && C.has(t, fx.condition))) return 0;
    const fail = ability && !fx.strike ? saveFailChance(t, ability, dc, 0, [], false, harder) : 1;
    return fail * worth + harmed * (1 + fail) / 2;
  };

  if (area) {
    if (fx.to === 'ally') return null;
    let plan                                 = null;
    for (const foe of foes) {
      const toward = aimPoint(e, actor, data, foe);
      if (!toward) continue;
      const caught = creaturesIn(e.map, areaCells(e.map, area, toward, toward), living(e));
      const chosen = caught.filter(t => t.side !== actor.side && value(t) > 0).slice(0, fx.targets ? count : caught.length);
      // Friends in an area that does not choose are a cost.
      const marks = markTargets(actor, data, fx.targets ? chosen : caught).altered;
      const friends = fx.targets || /of your choice/i.test(String(data.description)) ? 0 : caught.filter(t => t.side === actor.side && !marks?.spared?.includes(t.id)).length;
      const score = chosen.reduce((n, t) => n + value(t, marks?.hindered === t.id), 0) - friends * worth;
      if (chosen.length && score > (plan?.score ?? 0)) plan = best(chosen, score, { at: toward });
    }
    return plan;
  }

  const chosen = foes
    .filter(f => (!fx.strike || e.turn.struck?.id === f.id) && value(f) > 0 && !creatureTargetProblem(e, actor, data, f))
    .sort((a, b) => value(b) - value(a)).slice(0, count);
  const harder = chosen.length ? markTargets(actor, data, chosen).altered?.hindered : undefined;
  return chosen.length ? best(chosen, chosen.reduce((n, t) => n + value(t, harder === t.id), 0)) : null;
}

/**
 * Score the spells the actor could cast. Healing is valued by the hit points it
 * would actually restore (so it is worthless at full health and decisive when
 * someone is down), damage spells by expected damage across everyone caught.
 */
function scoreSpells(e           , actor           )              {
  const w = weightsFor(actor);
  const out              = [];
  if (!actor.position) return out;
  const lent = lentTo(actor);
  if (!actor.spells?.length && !actor.cantrips?.length && !lent.length) return out;
  // A cast costs whatever `spellCost` says -- the action, or the bonus action
  // for Misty Step and friends -- and `doCast` refuses once that is spent
  // (D66). Offering one anyway is how a turn livelocks, so each spell is
  // checked against its own cost, not against the action alone.
  const mine = e.turn.id === actor.id;
  const affordable = (cost        , name        )          => !mine || (cost === 'free' && lent.includes(name))
    || (cost === 'bonus' ? !e.turn.bonusUsed : cost === 'action' ? !e.turn.actionUsed : cost === 'free' && Boolean(spellData(name).brought));
  if (mine && e.turn.actionUsed && e.turn.bonusUsed && !lent.length && !actor.spells?.some(n => { const s = spellData(n); return s.brought && s.castingTime === 'free'; })) return out;

  const foes = living(e).filter(c => c.side !== actor.side && c.position);
  const allies = e.combatants.filter(c => c.side === actor.side && !beyondHelp(c));
  const origin = sightCell(actor);

  for (const { s, data } of versions(e, actor, castable(actor, mine ? e.turn : undefined), foes, allies, out)) {
    if (s.reason) continue;                  // no slot, or unimplemented (D9)
    if (!affordable(s.cost, s.name)) continue;       // the turn cannot pay for it (D66)

    if (ruleOf(s.name)?.wall) {
      const plan = drawWall(e, actor, data, s.castAt, foes);
      if (plan) out.push({ dest: actor.position, moveCost: 0, target: plan.target, profile: null       , actionName: s.name, score: w.cluster * w.damage * plan.score, expected: plan.expected, label: `${s.name} (${plan.count} caught)`, spell: { name: s.name, ...plan.cast } });
      continue;
    }

    // --- timed effects (D129) --------------------------------------------------
    const fx = effectOf(s.name);
    if (fx) {
      // Two slots to a fight are not for a shield with nobody near to hit it.
      if (actor.features?.respite && data.level > 0 && !charmReady(actor, s.name) && fx.to === 'self' && !foes.some(f => creatureDistance(actor, f, e.map) <= 10)) continue;
      const plan = effectPlan(e, actor, data, s.castAt, fx, foes, allies);
      if (plan) out.push({ dest: actor.position, moveCost: 0, profile: null       , actionName: s.name, ...plan });
      continue;
    }

    if (data.bids) continue;
    if (ruleOf(s.name)?.calls) {
      const plan = callPlan(e, actor, data, s.castAt, foes);
      if (plan) out.push({ dest: actor.position, moveCost: 0, profile: null       , actionName: s.name, ...plan });
      continue;
    }

    if (ordersAbout(data) && !areaOf(data)) {
      const plan = orderPlan(e, actor, data, s.castAt, foes);
      if (plan) out.push({ dest: actor.position, moveCost: 0, profile: null       , actionName: s.name, ...plan });
      continue;
    }

    if (isLasting(data)) {
      const plan = lastingPlan(e, actor, data, s.castAt, foes);
      if (plan) out.push({ dest: actor.position, moveCost: 0, profile: null       , actionName: s.name, ...plan });
      continue;
    }
    // Where to mark the ground is a plan, and so is where to go; this only counts harm.
    if (ruleOf(s.name)?.zone || ruleOf(s.name)?.teleports) continue;
    // A spell that goes on is not given up for another.
    if (data.concentration && actor.concentration && (ruleOf(s.name)?.again || ordersAbout(data))) continue;

    // --- healing -------------------------------------------------------------
    // Multi-target healing (D-multi-target: Bless and 17 others share the
    // "up to N creatures" shape) picks the N worst-off allies rather than
    // just one, the same rule `doCast`'s auto-pick fallback uses.
    if (s.healing) {
      const hurt = allies.filter(a => a.hp < a.maxHp && !givesAny(a, 'noHealing')
        && (s.range == null || s.range <= 0 || creatureDistance(actor, a, e.map) <= s.range));
      if (!hurt.length) continue;
      const count = targetCountFor(data, s.castAt);
      let chosen = hurt.slice()
        .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))
        .slice(0, count);
      // Healing with an area reaches whoever stands in it, so centre it on the
      // ally that catches the most of the hurt (D97).
      let at                   ;
      if (s.area && !isSelfCentred(data)) {
        chosen = [];
        for (const ally of hurt) {
          const point = aimPoint(e, actor, data, ally);
          if (!point) continue;
          const healed = healedInArea(e, actor, areaCells(e.map, s.area, point, point), count);
          if (healed.length > chosen.length) { chosen = healed; at = point; }
        }
        if (!chosen.length) continue;
      }
      const dice = healingFor(data, s.castAt, actor);
      const average = dice.reduce((t, d) => t + d.count * ((d.die + 1) / 2) + d.bonus, 0);
      let restored = 0;
      let rescue = 0;
      for (const target of chosen) {
        restored += Math.min(average, target.maxHp - target.hp);
        // Picking someone up off the floor is worth far more than topping up.
        if (target.hp <= 0) rescue += 25;
      }
      out.push({
        dest: actor.position, moveCost: 0, target: chosen[0], profile: null       ,
        actionName: s.name, score: restored * 1.2 + rescue, expected: restored,
        label: chosen.length > 1 ? `${s.name} → ${chosen.length} allies` : `${s.name} → ${chosen[0].name}`,
        spell: { name: s.name, ...(at ? { at } : { targetIds: chosen.map(t => t.id) }) },
      });
      continue;
    }

    // --- buffs -----------------------------------------------------------
    const boon = boonFor(data, actor);
    if (boon) {
      if (boon.leap) continue;   // it would have to plan the jump as well
      const already = allies.some(a => (a.boons ?? []).some(b => b.spell === s.name));
      if (already || actor.concentration) continue;
      const count = targetCountFor(data, s.castAt);
      const others = allies.filter(a => a.hp > 0 && a.id !== actor.id
        && (s.range == null || s.range <= 0 || creatureDistance(actor, a, e.map) <= s.range));
      const chosen = (others.length ? others : [actor]).slice(0, count);
      out.push({
        dest: actor.position, moveCost: 0, target: chosen[0], profile: null       ,
        actionName: s.name, score: 4 * chosen.length, expected: 0,
        label: chosen.length > 1 ? `${s.name} → ${chosen.length} allies` : `${s.name} → ${chosen[0].name}`,
        spell: { name: s.name, targetIds: chosen.map(t => t.id) },
      });
      continue;
    }

    // --- damage ------------------------------------------------------------
    const inRangeFoes = foes.filter(f =>
      (s.range === null || creatureDistance(actor, f, e.map) <= s.range)
      && bodySees(e.map, actor        , f        , e.objects));
    if (!inRangeFoes.length) continue;

    // Where to put a cloud is a plan, and this only counts harm (D102).
    if (obscures(data) && !data.save && !data.sure) continue;
    if (s.area) {
      for (const foe of inRangeFoes) {
        const toward = aimPoint(e, actor, data, foe);
        if (!toward) continue;
        const cells = areaCells(e.map, s.area, s.area.shape === 'cone' || s.area.shape === 'line'
          ? origin : toward, toward);
        const caught = unsculpted(actor, data, s.castAt, creaturesIn(e.map, cells, living(e)).filter(t => t.id !== actor.id && (!data.mends || t.side !== actor.side)));
        const enemiesHit = caught.filter(t => t.side !== actor.side);
        if (!enemiesHit.length) continue;
        const effect = saveEffectFor(markTargets(actor, data, caught), actor, s.castAt);
        const alliesHit = caught.filter(t => t.side === actor.side && !effect?.spared?.includes(t.id)).length;
        const value = effect
          ? enemiesHit.reduce((t, x) => t + holdWorth(data, x, effect) + previewSaveEffect(effect, x, shelterFrom(e, s.area .shape === 'cone' || s.area .shape === 'line' ? origin : toward, x))
            + andThen(e, actor, data, s.castAt, x, saveFailChance(x, effect.ability, effect.dc, 0, [], false, effect.hindered === x.id)), 0)
          : 0;
        // Whoever is worst hurt in it is healed by the same dice (Land's Aid).
        const mended = data.mends ? healedInArea(e, actor, cells, 1)[0] : undefined;
        const mends = mended ? Math.min(mended.maxHp - mended.hp, damageOf(data, s.castAt, actor).reduce((n, d) => n + d.count * (d.die + 1) / 2, 0)) * 1.2 + (mended.hp <= 0 ? 25 : 0) : 0;
        out.push({
          dest: actor.position, moveCost: 0, target: enemiesHit[0], profile: null       ,
          actionName: s.name,
          // What an item does besides harm (D102) is worth what a stat block's own control is.
          score: mends + w.cluster * w.damage * value + laterWorth(data, value, foes) + w.friendlyFire * alliesHit + enemiesHit.reduce((n, x) => n + controlWorth(e, actor, x, data, pushOf(data)?.from === 'middle' ? toward : actor.position ), 0),
          expected: value,
          label: `${s.name} (${enemiesHit.length} caught)`,
          spell: { name: s.name, at: toward },
        });
      }
      continue;
    }

    // Single target: an attack spell or a single-target save.
    for (const foe of inRangeFoes) {
      if (creatureTargetProblem(e, actor, data, foe) || (!data.attackRoll && smokeBetween(e, actor, foe))) continue;
      let value = 0, driven = 0;
      const effect = saveEffectFor(markTargets(actor, data, [foe]), actor, s.castAt);
      if (effect) {
        value = previewSaveEffect(effect, foe, shelterFrom(e, origin, foe, s.name)) + holdWorth(data, foe, effect);
      } else {
        const dice = damageOf(data, s.castAt, actor), swung = ruleOf(s.name)?.swings ? swingAt(e, actor, data, foe) : null;
        if (!dice.length && !swung) continue;
        const profile                = swung ?? spellProfile(data, actor, dice);
        if (!swung) profile.damage = typedFor(data, actor, dice, foe);
        const o = previewAttack(actor, foe, profile, attackOptions(e, attackerOf(e, actor, data, foe), foe, profile));
        // All at one: whatever is left once it falls goes on to the next.
        const beams = Math.max(1, beamsOf(data, s.castAt, actor.level));
        value = o.expectedDamage * beams + andThen(e, actor, data, s.castAt, foe, o.hitChance);
        driven = drivenWorth(e, actor, foe, honedFor(data, actor).push, o.hitChance, beams);
      }
      const control = controlWorth(e, actor, foe, data, actor.position);
      if (value + control <= 0) continue;
      // A slot is a scarce resource: only spend one when it beats a swing.
      // Not so scarce for whoever has them all back after an hour's rest.
      const slotCost = s.level > 0 ? (actor.features?.respite ? 0.5 : 2) : 0;
      out.push({
        dest: actor.position, moveCost: 0, target: foe, profile: null       ,
        actionName: s.name, score: w.damage * value + laterWorth(data, value, foes) + control + Math.max(0, driven) - (data.of ? 0 : slotCost), expected: value,
        label: `${s.name} → ${foe.name}`,
        spell: { name: s.name, targetId: foe.id, ...(driven < 0 ? { still: true          } : {}) },
      });
    }
  }
  return out;
}

/**
 * Find where to go this turn to reach one of `targets` (any cell satisfies
 * it, or within `withinFeet` of one when set) -- the cheapest such cell if
 * one is reachable this turn, or otherwise the reachable cell that makes the
 * most progress along a flow field toward them (D19's own pattern, the one
 * that already lets `approach()` close on a foe across several turns rather
 * than only ever proposing a destination it can reach in one). Without this
 * second half, a target more than one turn's Speed away is never a candidate
 * at all -- not a losing one, simply invisible -- and an actor with nothing
 * else on offer just stands still forever, exactly as a relic carrier did
 * before this existed.
 */
function seekCell(
  e           , actor           , cm                            , targets         , withinFeet = 0,
)                                                         {
  if (!actor.position || !targets.length) return null;
  const occ = occupancy(e);
  const free = (i        ) => canStopAt(e.map, xy(e.map, i), actor.footprint, occ, actor.id);
  const targetSet = new Set(targets.map(p => p.y * e.map.width + p.x));

  let best = -1;
  for (let i = 0; i < cm.cost.length; i++) {
    if (!Number.isFinite(cm.cost[i]) || !free(i)) continue;
    const p = xy(e.map, i);
    const hit = withinFeet > 0
      ? targets.some(t => groundDistance(e.map, p, actor.footprint, t, 1) <= withinFeet)
      : targetSet.has(i);
    if (!hit) continue;
    if (best === -1 || cm.cost[i] < cm.cost[best]) best = i;
  }
  if (best !== -1) return { dest: xy(e.map, best), cost: cm.cost[best], arrived: true };

  const field = flowField(e.map, targets, movementClass(actor), actor.footprint, climbs(actor), jumperOf(actor), e.objects);
  let bestI = -1;
  let bestDist = field[idx(e.map, actor.position.x, actor.position.y)];
  for (let i = 0; i < cm.cost.length; i++) {
    if (!Number.isFinite(cm.cost[i]) || !free(i)) continue;
    if (field[i] < bestDist) { bestDist = field[i]; bestI = i; }
  }
  if (bestI === -1) return null;
  return { dest: xy(e.map, bestI), cost: cm.cost[bestI], arrived: false };
}

/**
 * D9x: candidates whose whole value is objective progress rather than combat
 * -- grabbing a dropped item the party must deliver before they can, and
 * heading for (or holding) a zone this profile's `w.objective` cares about (a
 * `hold` zone, or the cells a `reach`/`retrieve` objective needs the party
 * in). Zero with no scenario, and a genuine no-op for a zero-`objective`
 * profile (`beast`) too, so neither ever generates anything for a catalogue
 * fight. Scored lower while still travelling than once actually there, so a
 * middling attack still wins over a long walk, but "nothing" never does --
 * without this, a carrier several turns from the exit with no enemy left in
 * reach had nothing to spend its turn on at all and simply stood there.
 */
/** Work that is under way needs one hero to stay at it, and no more (D117). */
function workBonus(e           , actor           , at       )         {
  if (actor.side !== 'party' || !e.objectives) return 0;
  let bonus = 0;
  e.objectives.victory.conditions.forEach((c, i) => {
    const t = e.objectiveProgress .victory[i];
    if (c.type !== 'work' || t.met || t.left === undefined) return;
    const cells = e.markerZones.find(z => z.id === c.zone) .cells, on = (p              ) => Boolean(p && cells.some(q => q.x === p.x && q.y === p.y));
    if (on(at) && !living(e, 'party').some(x => x.id !== actor.id && on(x.position))) bonus += 14;
  });
  return bonus;
}

function scoreObjectiveActions(e           , actor           , cm                            )              {
  const w = weightsFor(actor);
  const out              = [];
  if (!e.objectives || w.objective <= 0 || !actor.position) return out;
  // The party goes for what it came for once few are left to stop it: more keep coming until it does (D117).
  const drive = w.objective * (actor.side === 'party' && living(e, 'enemy').length <= 4 ? 4 : 1);

  const mine = e.turn.id === actor.id;

  // Grab a dropped item the party needs before they can (denying `retrieve`).
  const canPickup = !mine || !e.turn.objectInteractionUsed || !e.turn.actionUsed;
  if (canPickup) {
    for (const [i, c] of e.objectives.victory.conditions.entries()) {
      if (c.type !== 'retrieve' || e.objectiveProgress .victory[i].met) continue;
      const item = e.items.find(i => i.id === c.item);
      if (!item || item.carrierId || !item.position) continue;   // carried, or gone
      const seek = seekCell(e, actor, cm, [item.position], CELL_FEET);
      if (!seek) continue;
      out.push({
        dest: seek.dest, moveCost: seek.cost, target: actor, profile: null       ,
        actionName: 'pickup', expected: 0,
        score: drive * (seek.arrived ? 15 : 6) - seek.cost * 0.01,
        label: seek.arrived ? `moves to grab the ${item.name} first` : `heads for the ${item.name}`,
        objective: { kind: 'pickup', itemId: item.id },
      });
    }
  }

  // Already carrying an item this side's `retrieve` wants delivered: head for
  // its own zone (checked separately from the generic zone-occupy search
  // below, and worth more, so the carrier reliably prioritises finishing the
  // job over standing still once it happens to already be somewhere useful).
  const todo = objectivesView(e).filter(o => o.kind === 'victory' && !o.done).length;
  for (const [i, c] of e.objectives.victory.conditions.entries()) {
    if (c.type !== 'retrieve' || !c.zone || e.objectiveProgress .victory[i].met) continue;
    const item = e.items.find(i => i.id === c.item);
    if (!item || item.carrierId !== actor.id) continue;
    const zone = e.markerZones.find(z => z.id === c.zone);
    if (!zone) continue;
    const seek = seekCell(e, actor, cm, zone.cells);
    if (!seek) continue;
    out.push({
      dest: seek.dest, moveCost: seek.cost, target: actor, profile: null       ,
      actionName: 'deliver', expected: 0,
      // Nothing left but to bring it home.
      score: (actor.side === 'party' && todo === 1 ? 100 : drive) * (seek.arrived ? 20 : 10) - seek.cost * 0.01,
      label: seek.arrived ? `delivers the ${item.name}` : `carries the ${item.name} toward the ${zone.name}`,
      objective: { kind: 'zone', zoneId: c.zone },
    });
  }

  // Head for (or hold) a zone this side's own objectives care about. `hold`
  // is symmetric -- a body in it directly moves the count either way, so both
  // sides want to be there. `reach`/`retrieve` are not: only the *enemy* has
  // a reason to plant itself in the party's own destination zone at all
  // (denying or blocking it) -- a party member with nothing better to do has
  // no reason to camp there, and unconditionally rewarding it is what
  // stranded an undelivered relic once every non-carrier decided holding the
  // exit outscored ever walking over to fetch the thing.
  const zoneIds = new Set        ();
  if (actor.side === 'party') e.objectives.victory.conditions.forEach((c, i) => {
    const t = e.objectiveProgress .victory[i];
    if (c.type !== 'work' || t.met) return;
    // Begun: somebody has to be there. Not begun: once most of them are down, or it has gone on long enough.
    const others = living(e, 'enemy').filter(x => !x.boss).length;
    if (t.left !== undefined ? workBonus(e, actor, e.markerZones.find(z => z.id === c.zone) .cells[0]) > 0 : others <= 2 || e.round >= 3) zoneIds.add(t.left !== undefined ? c.zone  : c.start );
  });
  for (const c of e.objectives.victory.conditions) {
    if (!c.zone) continue;
    const contestable = c.type === 'hold'
      || ((c.type === 'reach' || c.type === 'retrieve') && actor.side === 'enemy');
    if (contestable) zoneIds.add(c.zone);
  }
  for (const zoneId of zoneIds) {
    const zone = e.markerZones.find(z => z.id === zoneId);
    if (!zone) continue;
    const seek = seekCell(e, actor, cm, zone.cells);
    if (!seek) continue;
    // Standing in it does nothing while as many of them stand in it too: fight.
    const inside = (side        ) => living(e).filter(x => x.side === side && x.id !== actor.id && inZone(e, x, zone.cells)).length;
    if (actor.side === 'party' && inside('enemy') > inside('party')) continue;
    const already = seek.arrived && actor.position.x === seek.dest.x && actor.position.y === seek.dest.y;
    out.push({
      dest: seek.dest, moveCost: seek.cost, target: actor, profile: null       ,
      actionName: 'hold-position', expected: 0,
      score: w.objective * (already ? 12 : seek.arrived ? 8 : 4) - seek.cost * 0.01,
      label: seek.arrived ? `holds the ${zone.name}` : `heads for the ${zone.name}`,
      objective: { kind: 'zone', zoneId },
    });
  }
  return out;
}

/**
 * D9x: whether this actor should be hovering (band 1) right now, replacing
 * Phase A's conservative `preferHover` (true only for a flyer with no melee
 * attack at all) with a genuine scored choice. Compares the best thing this
 * actor could do this turn from each altitude, through the exact same
 * `scoreCandidates`/`scoreSaveActions` pipeline everything else here uses --
 * `inRange`'s own D84 band gate makes a melee attack simply not a candidate
 * from band 1 unless reach is 15 ft+, so a flyer whose whole kit is melee
 * always comes back with nothing to do while hovering and never chooses to
 * (this is what keeps the Wyvern, and every other flyer in the 24-and-
 * counting catalogue, exactly as flat as Phase A left them: `bandBestScore`
 * for band 1 is `-Infinity` whenever a flyer has no ranged option and no
 * save-based action, so `hoverValue` returns `false` before it ever compares
 * anything). A flyer that carries a breath weapon or a ranged option keeps
 * hovering across a turn its breath is still recharging -- there is nothing
 * to be gained by landing to wait it out, and everything to lose if the
 * party's melee can reach it on the ground -- landing only when this turn's
 * grounded option is clearly better: a kill in hand that hovering would pass
 * up entirely.
 */
function canOffendFromAir(actor           )          {
  return actor.actions.some(a =>
    (a.kind === 'attack' && (a.attacks ?? []).some(p => p.attackType === 'ranged'))
    || a.kind === 'save');
}

function bandBest(e           , actor           , cm                            , band        )                   {
  const savedBand = actor.band;
  actor.band = band;
  const scored = [...scoreCandidates(e, actor, cm), ...scoreSaveActions(e, actor)];
  actor.band = savedBand;
  return scored.length ? scored.reduce((a, b) => (b.score > a.score ? b : a)) : null;
}

function hoverValue(e           , actor           , cm                            )          {
  if (!flySpeed(actor)) return false;
  if (!canOffendFromAir(actor)) return false;   // melee-only: hovering only strands it

  const grounded = bandBest(e, actor, cm, 0);
  const hovering = bandBest(e, actor, cm, 1);
  if (!grounded) return true;    // nothing to do on the ground either: stay up
  if (!hovering) {
    // The breath is still recharging and there is no ranged option either:
    // keep hovering and wait for it, unless the grounded option would drop
    // the target outright -- a kill in hand beats a wait for the recharge.
    const killsNow = grounded.target.hp > 0 && grounded.target.hp <= grounded.expected;
    return !killsNow;
  }
  return hovering.score >= grounded.score;
}

const inZone = (e           , c           , cells         )          =>
  Boolean(c.position) && occupiedCells(e.map, c.position , c.footprint).some(i => cells.some(p => idx(e.map, p.x, p.y) === i));

/** Where this creature can walk this turn, leaving out the squares that are on fire (D104). */
function walkable(e           , actor           )          {
  const cm = costMap(e.map, actor.position , e.turn.movementRemaining, actor, occupancy({ ...e, objects: [...e.objects, ...asPosts(e, actor)] }), e.zones);
  for (const z of e.zones) if (z.burning) for (const i of z.cells) cm.cost[i] = Infinity;
  return cm;
}

/** D16 approach mode: nothing is attackable, so close the distance. */
function approach(e           , actor           )         {
  const foes = living(e).filter(c => c.side !== actor.side && c.position);
  if (!foes.length || !actor.position) return { type: 'end' };

  const posts = asPosts(e, actor), here = idx(e.map, actor.position.x, actor.position.y);
  const way = (objects                   ) => flowField(e.map, foes.map(f => f.position ), movementClass(actor), actor.footprint, climbs(actor), jumperOf(actor), objects);
  let field = way([...e.objects, ...posts]), cm = walkable(e, actor);
  // Round a wall of fire if there is a way round, and through it if there is none and they can take it.
  if (posts.length && !Number.isFinite(field[here]) && canBear(e, actor)) {
    field = way(e.objects);
    cm = costMap(e.map, actor.position, e.turn.movementRemaining, actor, occupancy(e), e.zones);
  }
  const occ = occupancy(e);

  let best = -1;
  let bestDist = field[idx(e.map, actor.position.x, actor.position.y)];
  for (let i = 0; i < cm.cost.length; i++) {
    if (!Number.isFinite(cm.cost[i])) continue;
    const p = xy(e.map, i);
    if (!canStopAt(e.map, p, actor.footprint, occ, actor.id)) continue;
    if (field[i] < bestDist && !heatAt(e, actor, p)) { bestDist = field[i]; best = i; }
  }

  // D100: a creature that minds being shot gives up as much as 10 ft of the
  // way to end the walk behind something.
  if (best !== -1 && weightsFor(actor).shelter < 0) {
    const start = field[idx(e.map, actor.position.x, actor.position.y)];
    const shots = shotsAt(e, actor);
    let least = shots(xy(e.map, best));
    for (let i = 0; i < cm.cost.length && least > 0; i++) {
      if (!Number.isFinite(cm.cost[i]) || field[i] > bestDist + 10 || field[i] >= start) continue;
      if (!canStopAt(e.map, xy(e.map, i), actor.footprint, occ, actor.id)) continue;
      const risk = shots(xy(e.map, i));
      if (risk < least - 1e-9) { least = risk; best = i; }
    }
  }

  // Unreachable (a chasm between the sides, say): stop trying to path (D19).
  if (best === -1) {
    return e.turn.actionUsed ? { type: 'end' } : { type: 'dodge' };
  }
  const to = xy(e.map, best);
  return hoverValue(e, actor, cm) ? { type: 'move', to, hover: true } : { type: 'move', to };
}

/**
 * Whether the best thing on offer is a shot from beyond its normal range.
 *
 * Such a shot is taken at disadvantage, and it will be at disadvantage every
 * turn the distance stays the same. Closing costs one bad shot and buys good
 * ones for the rest of the fight, so it is worth more than taking it.
 *
 * This has to be asked explicitly because the scores cannot see it: from 125 ft
 * away a 30 ft step still leaves a long shot, so every reachable square scores
 * identically, and the `moveCost` tie-break then picks the cheapest -- standing
 * still. The archer shoots from across the map forever.
 */
function isLongShot(e           , actor           , c           )          {
  if (c.saveAction || c.spell || c.objective || !c.profile) return false;
  if (c.profile.attackType !== 'ranged') return false;
  const normal = c.profile.range;
  if (!normal || !c.target.position) return false;
  return groundDistance(e.map, c.dest, actor.footprint, c.target.position, c.target.footprint) > normal;
}

/**
 * Would closing to melee beat the best thing on offer from here (D59)?
 *
 * The scoring loop only ever evaluates squares the actor can both reach *and*
 * attack from this turn, so a melee swing two moves away is not a candidate at
 * all -- it never appears, not even as a losing option. The measured result was
 * a fighter throwing javelins thirteen times to one sword swing, and a goblin
 * with a bow and a scimitar that never once drew the scimitar.
 *
 * This asks the question the candidate list cannot: if this creature were
 * standing next to its target, would its melee weapon be worth more than what
 * it is about to do from over here? The profile's `melee` weight decides how
 * much better it has to be, so a brute closes eagerly and a caster never does.
 */
function worthClosing(e           , actor           , best           )                   {
  if (best.spell || best.saveAction || best.objective || best.shove) return null;
  const w = weightsFor(actor);
  if (w.melee <= 0) return null;

  const melee = actor.actions
    .filter(a => a.kind === 'attack')
    .flatMap(a => a.attacks ?? [])
    .filter(p => p.attackType !== 'ranged');
  if (!melee.length) return null;

  const reach = reachOf(actor);
  const foes = living(e).filter(c => c.side !== actor.side && c.position);
  // Already in melee with something: there is nothing to close.
  if (foes.some(f => canReachInMelee(actor, f, reach, e.map))) return null;

  let bestFoe                   = null;
  let bestValue = 0;
  for (const foe of foes) {
    for (const p of melee) {
      // Scored as if standing adjacent, which is the whole point: cover and
      // range penalties that apply from here are not what melee would face.
      const o = previewAttack(actor, foe, p, { cover: 'none' });
      const value = o.expectedDamage * w.melee;
      if (value > bestValue) { bestValue = value; bestFoe = foe; }
    }
  }
  return bestValue > best.expected ? bestFoe : null;
}

/**
 * One decision at a time; the turn loop calls this until it returns `end`,
 * exactly as a player clicks one thing at a time.
 */
/**
 * What a hero's class offers that no score covers (D112): another action while
 * there is somebody left to hit from here, and Preserve Life once it would not
 * be half wasted. A Second Wind is a healing spell to `scoreSpells`.
 */
function knackFor(e           , actor           )                  {
  const use = (spell        , rationale        )           => ({ intent: { type: 'cast', spell, targetId: actor.id }, score: 1000, rationale, alternatives: [] });
  if (charmReady(actor, 'Action Surge') && e.turn.actionUsed && e.turn.attacksRemaining <= 0) {
    const swings = actor.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []));
    const foe = living(e).find(t => t.side !== actor.side && t.position && swings.some(p => inRange(e, actor, t, p).can));
    if (foe) return use('Action Surge', `Action Surge: ${foe.name} is still in reach`);
  }
  if (charmReady(actor, 'Preserve Life') && !e.turn.actionUsed) {
    const back = preserveLife(e, actor);
    if (back.some(x => x.target.hp <= 0) || back.reduce((n, x) => n + x.amount, 0) >= 3 * (actor.level ?? 1)) return use('Preserve Life', 'Preserve Life: friends are badly hurt');
  }
  // The last Bardic Inspiration is gone and there are slots to spare: one buys another.
  // Nobody buys either as a beast: there is nothing to cast, and a shape is on already.
  for (const name of actor.shape ? [] : actor.spells ?? []) {
    if (!charmReady(actor, name) || e.turn.bonusUsed) continue;
    const s = spellData(name);
    if (notYet(s, e.turn, actor)) continue;
    // No slot left at all, and points enough for one.
    if (s.swings && !ruleOf(s.name)?.teleports && !e.turn.bonusUsed && e.turn.actionUsed && e.turn.attacksRemaining <= 0 && canSwing(e, actor)) return use(name, `${name}: one more blow to strike`);
    if (s.makes && !slotsRemaining(actor).some(n => n > 0) && slotTrades(actor, s).length && living(e).filter(t => t.side !== actor.side).reduce((n, t) => n + t.hp, 0) >= 3 * (actor.level ?? 1)) return use(name, `${name}: no slot left`);
    const pool = !s.bySlot && s.recharges && Object.values(actor.charms ?? {}).find(x => x.pool === s.recharges);
    if (pool && pool.left === 0 && slotsRemaining(actor).reduce((t, n) => t + n, 0) > 2 && !rechargeProblem(actor, s)) return use(name, `${name}: none left, and slots to spare`);
  }
  if (!e.turn.bonusUsed && e.turn.actionUsed && e.turn.attacksRemaining <= 0 && waiting(e, actor).length && living(e).some(t => t.side !== actor.side)) return use(ORDER, 'their creatures are waiting for a word');
  const shape = actor.forms ? worthShaping(e, actor) : null;
  if (shape) return { intent: shape.intent, score: 1000, rationale: shape.why, alternatives: [] };
  const state = worthBeginning(e, actor);
  if (state) return use(state, `${state}: there is a fight to be had`);
  const actsFree = !e.turn.actionUsed;
  if (charmReady(actor, TURNED) && actsFree) {
    const undead = living(e).filter(t => t.side !== actor.side && t.position && t.identity?.type === 'undead' && !C.incapacitated(t) && creatureDistance(actor, t, e.map) <= 30);
    if (undead.length >= 3 || (undead.length === 2 && living(e).filter(t => t.side !== actor.side).length === 2)) return use(TURNED, `Turn Undead: ${undead.length} within reach`);
  }
  // A rogue with a shot to make hides first: it is Advantage, and so a Sneak Attack.
  if (actor.features?.cunning && !e.turn.bonusUsed && actsFree && actor.skills.stealth && shoots(actor) && !hideProblem(e, actor)) {
    return { intent: { type: 'hide', bonus: true }, score: 1000, rationale: 'nobody is looking: hiding', alternatives: [] };
  }
  return null;
}

/** The Cunning Strike worth a die of a rogue's Sneak Attack: poison on somebody who will live to feel it. */
function withTricks(e           , id        , d          )           {
  const actor = byId(e, id);
  if (!actor.features?.tricks || d.intent.type !== 'attack') return d;
  const target = e.combatants.find(t => t.id === (d.intent       ).targetId);
  if (!target || target.hp < 7 * (actor.features.sneak ?? 0) || C.has(target, 'poisoned') || target.defenses.conditionImmunities.includes('poisoned')) return d;
  return { ...d, intent: { ...d.intent, tricks: ['poison'] } };
}

/** A walk that can keep clear of a wall that harms says so, or the shortest way would lead through it. */
function roundWalls(e           , actor           , d          )           {
  const to = d.intent.type === 'move' ? d.intent.to : null;
  return to && goesRound(e, actor, to) ? { ...d, intent: { ...d.intent, round: true }           } : d;
}

/** Whether somebody stands where a weapon in their hands reaches them. */
const canSwing = (e           , c           )          => living(e).some(t => t.side !== c.side && t.position && c.actions.some(a => a.attacks?.some(p => !spentLoading(e, c, p) && inRange(e, c, t, p).can)));

export function decide(e           , id        )           {
  const must = mustDo(e, byId(e, id));
  if (must) return { intent: must, score: 0, rationale: 'has no choice', alternatives: [] };
  // Flames worth an action to be rid of: a few more turns of them would be the end of whoever burns.
  const burnt = byId(e, id), heat = burning(burnt);
  if (heat >= 5 && heat * 3 >= burnt.hp && !e.turn.actionUsed && !e.turn.attacksRemaining && burnt.hp > 0 && C.canAct(burnt)) return { intent: { type: 'douse' }, score: 0, rationale: 'putting out the flames', alternatives: [] };
  const actor = byId(e, id), first = roundWalls(e, actor, withTricks(e, id, consider(e, id)));
  const body = actor.strikes && actor.hp > 0 && C.canAct(actor) ? bodily(e, actor, first.intent, { threat: at => threatAt(e, actor, at), walk: () => walkable(e, actor) }) : null;
  const d = body ? { ...first, ...body } : first;
  if (d.intent.type === 'attack') return { ...d, intent: withChoices(e, actor, d.intent) };
  const letDown           = { ...d, intent: { type: 'release' }, rationale: 'the wall is only in the way' };
  if (d.intent.type === 'dodge' && d.score <= 0 && inTheWay(e, actor)) return letDown;
  if (d.intent.type !== 'end') return d;
  const state = actor.hp > 0 && C.canAct(actor) ? worthKeeping(e, actor) : null;
  if (state) return { ...d, intent: { type: 'cast', spell: state, targetId: actor.id }, rationale: `keeping up their ${state}` };
  const out = actor.hp > 0 && C.canAct(actor) ? stepOut(e, actor) : null;
  if (out) return roundWalls(e, actor, { ...d, intent: out, rationale: 'getting out of what is marked' });
  return inTheWay(e, actor) ? letDown : d;
}

/** Badly hurt, with somebody at their throat: a spell that goes far takes them out of it, and a friend who is no better off. */
function getAway(e           , actor           )                                                {
  if (e.turn.actionUsed || e.turn.attacksRemaining > 0 || !actor.position || !actor.spells?.length || actor.hp > actor.maxHp * 0.35) return null;
  const s = castable(actor, e.turn).find(x => !x.reason && x.cost === 'action' && ruleOf(x.name)?.teleports?.friend);
  if (!s || !threatAt(e, actor, actor.position)) return null;
  const data = spellData(s.name), foes = living(e).filter(f => f.side !== actor.side && f.position);
  const friend = canCome(e, actor).filter(t => t.hp <= t.maxHp * 0.35).sort((a, b) => a.hp - b.hp)[0];
  const far = (p       )         => Math.min(...foes.map(f => groundDistance(e.map, f.position , f.footprint, p, actor.footprint)));
  const spots = e.map.cells.map((_, i) => xy(e.map, i)).filter(p => canStopAt(e.map, p, actor.footprint, occupancy(e), actor.id))
    .map(p => ({ p, n: far(p) })).filter(x => x.n > Math.max(30, far(actor.position ))).sort((a, b) => b.n - a.n);
  for (const t of friend ? [friend, undefined] : [undefined]) {
    const spot = spots.find(x => { const plan = teleportProblem(e, actor, data, x.p, t?.id); return !plan.why && !plan.taken; });
    if (spot) return { intent: { type: 'cast', spell: s.name, at: spot.p, ...(t ? { with: t.id } : {}) }, rationale: `away from the blades${t ? `, with ${t.name}` : ''}` };
  }
  return null;
}

/** A short teleport that leaves the action free: out of reach for somebody who fights from afar, or to a foe no walk would get to. */
function stepAcross(e           , actor           )                                                {
  if (e.turn.bonusUsed || e.turn.actionUsed || e.turn.attacksRemaining > 0 || !actor.position || !actor.spells?.length) return null;
  const s = castable(actor, e.turn).find(x => !x.reason && x.cost === 'bonus' && ruleOf(x.name)?.teleports);
  const foes = living(e).filter(f => f.side !== actor.side && f.position);
  if (!s || !foes.length) return null;
  const data = spellData(s.name), far = (p       )         => Math.min(...foes.map(f => groundDistance(e.map, f.position , f.footprint, p, actor.footprint)));
  // A javelin on the belt makes nobody an archer: what counts is the better of the two.
  const blow = (type        )         => Math.max(0, ...actor.actions.flatMap(a => a.attacks ?? []).filter(p => (p.attackType === 'ranged') === (type === 'ranged')).map(p => previewAttack(actor, foes[0], p).expectedDamage));
  const here = far(actor.position), afar = Boolean(actor.cantrips?.length) || blow('ranged') > blow('melee');
  const away = afar && here <= 5 && actor.hp <= actor.maxHp * 0.6;
  // Twice what they can walk is a Dash, which is the whole action.
  const across = !afar && here > e.turn.movementRemaining + 5;
  if (!away && !across) return null;
  const spot = e.map.cells.map((_, i) => xy(e.map, i)).filter(p => canStopAt(e.map, p, actor.footprint, occupancy(e), actor.id) && !omenAt(e, actor, p))
    .map(p => ({ p, n: far(p) })).filter(x => (away ? x.n > 10 : x.n <= e.turn.movementRemaining + 5)).map(x => ({ ...x, risk: threatAt(e, actor, x.p) }))
    .sort((a, b) => (away ? a.risk - b.risk || b.n - a.n : a.n - b.n || a.risk - b.risk)).find(x => { const plan = teleportProblem(e, actor, data, x.p); return !plan.why && !plan.taken; });
  return spot ? { intent: { type: 'cast', spell: s.name, at: spot.p }, rationale: away ? 'out of their reach, with the action still to come' : 'straight to them' } : null;
}

function consider(e           , id        )           {
  const actor = byId(e, id);
  const nothing           = { intent: { type: 'end' }, score: 0, rationale: 'nothing worth doing', alternatives: [] };
  if (actor.hp <= 0 || !actor.position) return nothing;

  const quick = rideTheBlow(e, actor) ?? getAway(e, actor) ?? stepAcross(e, actor) ?? tendTo(e, actor) ?? blessTheBlade(e, actor);
  if (quick) return { ...quick, score: 1000, alternatives: [] };
  const knack = knackFor(e, actor);
  if (knack) return knack;

  const budget = e.turn.movementRemaining;
  const cm = walkable(e, actor);
  const ranked = [
    ...scoreCandidates(e, actor, cm),
    ...scoreSaveActions(e, actor),
    ...scoreSpells(e, actor),
    ...scoreObjectiveActions(e, actor, cm),
  ]
    // With only one thing to do this turn, a step towards somebody is the whole of it.
    .filter((c, _, l) => !givesAny(actor, 'oneOf') || !l.some(x => x.moveCost === 0 && x.score > 0) || c.moveCost === 0)
    .sort((a, b) => b.score - a.score
      || a.target.id.localeCompare(b.target.id)
      || a.moveCost - b.moveCost);

  const midAttack = e.turn.attacksRemaining > 0;
  const canAct = midAttack || !e.turn.actionUsed || Boolean(e.turn.extra);

  // With the action spent, only what costs the bonus action is still on offer
  // (D66). Spells and save-actions are already filtered to what the turn can
  // pay for; weapon attacks are not, so the action gate stays for those.
  const bonusOnly = (c           )          => (c.spell
    ? Boolean(c.spell.quick) || costFor(actor, spellData(c.spell.name), e.turn) === 'bonus' || Boolean(spellData(c.spell.name).of && spellData(c.spell.name).castingTime === 'free')
    : c.saveAction
      ? actor.actions.find(a => a.name === c.saveAction .name)?.type === 'bonus_action'
      : false);
  const swing = (c           )          => Boolean(c.profile && !c.spell && !c.saveAction && !c.use && !c.burst && !c.shove && !c.objective);
  // One more attack a feature gives (Horde Breaker) is there once the action is spent, too.
  const pool = canAct ? ranked : ranked.filter(c => bonusOnly(c) || (swing(c) && followsUp(e, actor, c.target, c.profile)));

  // The mark goes on whoever the next attack is for, before it is made.
  const next = ranked.find(c => swing(c) || (c.spell && asksAttackRoll(spellData(c.spell.name), actor)));
  const mark = canAct && next === ranked[0] ? worthMarking(e, actor, next?.target) : null;
  if (mark) return { ...nothing, intent: mark, rationale: `${mark.spell} on ${next .target.name}, then the attack` };

  const hole = ranked.length ? null : breach(e, actor, cm);
  if (hole) return { ...nothing, ...hole };

  if (!pool.length) {
    // A Restrained or Grappled creature with nothing to attack, cast or use
    // should spend its action trying to break free rather than pass (D76).
    // Gated the same way every other candidate is (D66): only while the
    // action is genuinely still unspent, so this cannot repeat mid-turn once
    // the engine has already refused it once, and midAttack (still owed
    // swings from a started Multiattack) never reaches here either.
    // Nobody in sight: a creature that shoots watches the way they must come (D113, D119).
    const brace = !e.turn.actionUsed && !midAttack && !ranked.length ? worthBracing(e, actor) : null;
    const waits           = brace ? { ...nothing, intent: brace, rationale: `nobody to go for; ${brace.spell}` } : !e.turn.actionUsed && !midAttack && shoots(actor) && !actor.handless && swings(actor).length && !e.reactionsUsed.has(actor.id)
      ? { ...nothing, intent: { type: 'watch' }, rationale: 'nobody to shoot at; keeping watch' } : nothing;
    if (!e.turn.actionUsed) {
      const esc = escapableConditions(actor)[0];
      if (esc) {
        return {
          intent: { type: 'escape', condition: esc.name },
          score: 0,
          rationale: `trying to break free of ${esc.name} (DC ${esc.dc})`,
          alternatives: [],
        };
      }
    }
    // Tiers 0-3 empty (or the action is spent): close the distance instead.
    if (budget > 0 && !ranked.length) {
      const move = approach(e, actor);
      if (move.type === 'move') {
        return { intent: move, score: 0, rationale: 'no target in reach; closing the distance', alternatives: [] };
      }
      return waits !== nothing ? waits : { ...nothing, intent: move };
    }
    return waits;
  }

  const best = pool[0];
  const alternatives = pool.slice(1, 3).map(c => ({ label: c.label, score: Number(c.score.toFixed(2)) }));
  const here = best.dest.x === actor.position.x && best.dest.y === actor.position.y;

  // Spend the movement closing before taking a long shot. `approach` only
  // returns a move when it genuinely gets nearer, and once the budget is gone
  // this falls through and the shot is taken from wherever the actor ended up.
  if (budget > 0 && !best.burst && isLongShot(e, actor, best)) {
    const move = approach(e, actor);
    if (move.type === 'move') {
      return {
        intent: move,
        score: best.score,
        rationale: `closing on ${best.target.name}; ${best.label} is beyond normal range`,
        alternatives,
      };
    }
  }

  // The same trade one step earlier: not a bad shot, just a worse one than the
  // blade this creature is carrying (D59). Only before the Attack action has
  // begun -- walking off mid-multiattack would throw away the swings left.
  if (budget > 0 && !midAttack && !best.burst) {
    const closeOn = worthClosing(e, actor, best);
    if (closeOn) {
      const move = approach(e, actor);
      if (move.type === 'move') {
        return {
          intent: move,
          score: best.score,
          rationale: `closing to melee on ${closeOn.name} rather than ${best.label}`,
          alternatives,
        };
      }
    }
  }

  if (!here && budget > 0) {
    const to = best.dest;
    return {
      intent: hoverValue(e, actor, cm) ? { type: 'move', to, hover: true } : { type: 'move', to },
      score: best.score,
      rationale: (best.use || best.objective)
        ? best.label
        : `moving to attack ${best.target.name} (${best.expected.toFixed(1)} expected damage)`,
      alternatives,
    };
  }

  // D9x: a flyer's altitude for what it is about to do here, chosen even
  // when no move is needed to reach it -- the branch above already threads
  // `hoverValue` into a move that was going to happen anyway, but a creature
  // already standing where it wants to fight (or already at the altitude it
  // wants) would otherwise never get a chance to lift off or land at all.
  // Skipped mid-Multiattack for the same reason `worthClosing` is: changing
  // altitude between swings would throw away whatever is left of it.
  if (!midAttack && flySpeed(actor)) {
    const wantsHover = hoverValue(e, actor, cm);
    if (wantsHover !== (actor.band > 0)) {
      return {
        intent: { type: 'move', to: actor.position, hover: wantsHover },
        score: best.score,
        rationale: wantsHover
          ? `${actor.name} takes to the air`
          : `${actor.name} lands`,
        alternatives,
      };
    }
  }

  if (best.use) {
    return {
      intent: { type: 'use', objectId: best.use.objectId, targetId: best.target.id },
      score: best.score,
      rationale: `${best.label}: ${best.expected.toFixed(1)} expected damage`,
      alternatives,
    };
  }

  if (best.shove) {
    return { intent: { type: 'shove', targetId: best.target.id, how: 'push' }, score: best.score, rationale: best.label, alternatives };
  }

  if (best.objective?.kind === 'pickup') {
    return {
      intent: { type: 'pickup', itemId: best.objective.itemId },
      score: best.score,
      rationale: best.label,
      alternatives,
    };
  }

  if (best.objective?.kind === 'zone') {
    return {
      intent: !e.turn.actionUsed ? { type: 'dodge' } : { type: 'end' },
      score: best.score,
      rationale: best.label,
      alternatives,
    };
  }

  if (best.spell) {
    return {
      intent: {
        type: 'cast',
        spell: best.spell.name,
        targetId: best.spell.targetId,
        targetIds: best.spell.targetIds,
        at: best.spell.at,
        ...(best.spell.alter ? { alter: best.spell.alter } : {}),
        ...(best.spell.word ? { word: best.spell.word } : {}),
        ...(best.spell.still ? { still: true } : {}),
        ...(best.spell.path ? { path: best.spell.path, ...(best.spell.flip ? { flip: true } : {}) } : {}),
      },
      score: best.score,
      rationale: `casts ${best.label}${best.spell.alter ? ` with ${best.spell.alter.join(', ')}` : ''}`
        + (best.expected > 0 ? ` (${best.expected.toFixed(1)} expected)` : ''),
      alternatives,
    };
  }

  if (best.saveAction) {
    return {
      intent: {
        type: 'save-action',
        actionName: best.saveAction.name,
        toward: best.saveAction.toward,
      },
      score: best.score,
      rationale: `${best.label}: ${best.expected.toFixed(1)} expected damage across the area`,
      alternatives,
    };
  }

  return {
    intent: {
      type: 'attack',
      targetId: best.burst?.objectId ?? best.target.id,
      actionName: best.actionName,
      profileIndex: profileIndexOf(actor, best),
    },
    score: best.score,
    rationale: `${best.label}: ${best.expected.toFixed(1)} expected damage`
      + (best.target.hp <= best.expected * 2 ? `, ${best.target.name} is nearly down` : ''),
    alternatives,
  };
}

function profileIndexOf(actor           , c           )         {
  const action = actor.actions.find(a => a.name === c.actionName);
  return Math.max(0, (action?.attacks ?? []).indexOf(c.profile));
}
