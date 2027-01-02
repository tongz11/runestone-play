// Reach and targeting, legal actions, and the movement-field overlay (§7.2,
// §10.2): everything that answers "can I reach/hit/stand there", read-only
// and safe for `preview()` to call. Owns `attackOptions`, the one function
// that turns distance, cover, conditions and mastery riders into advantage/
// disadvantage -- `preview` and every attack-resolution site route through it.
import * as C from '../conditions.js?v=mye1qhee';
import {
  CELL_FEET, HIGH_GROUND_BONUS, HIGH_GROUND_LEVELS, bodyCover, bodySees, canStopAt, costMap, creatureDistance,
  TERRAIN, groundDistance, groundLevel, occupancyOf, sightCell, speedOf, xy,
} from '../grid.js?v=mye1qhee';
                                                             
                                                         
                                          
                                                                   
import { boonDice } from '../spells.js?v=mye1qhee';
import { escapableConditions } from './escape.js?v=mye1qhee';
import { SHOVES, canGiveUpAttack, shoveProblem } from './unarmed.js?v=mye1qhee';
import { heldFor, moreHarm } from './company.js?v=mye1qhee';
import {
  behindWall, byId, hasVex, isSapped, living, objectAsCombatant,
} from './shared.js?v=mye1qhee';
import { canAffordUse, checkObjectAttack, operableObjects } from './objects.js?v=mye1qhee';
import { lights } from './blasts.js?v=mye1qhee';
import { holds } from '../traits.js?v=mye1qhee';
import { armLength, hardToCatch, trueEyes, typeOf } from '../effects.js?v=mye1qhee';
import { crosses } from './walls.js?v=mye1qhee';
import { followsUp, guardOf } from './strike-back.js?v=mye1qhee';
import { markDice } from './marks.js?v=mye1qhee';
import { zoneDice } from './zone-effects.js?v=mye1qhee';
import { asTaken, blowDice, blowOf, firstHits } from './stances.js?v=mye1qhee';
                                                         

export function occupancy(e           )            {
  return occupancyOf(e.map, e.combatants, e.objects);
}

/**
 * D20 reserves altitude; D80 fills it in. Bands equal is always fine, exactly
 * as when every band was 0. A mismatch is only reachable with a long enough
 * reach: "a reach 15 ft or more, or it's also flying" -- the "also flying"
 * half is the equal-band case just above, so what is left to gate is reach.
 *
 * Pass the map: a sword reaches one level of ground up or down, not two (D100).
 */
export function canReachInMelee(attacker           , target           , reachFeet        , m            )          {
  if (!attacker.position || !target.position) return false;
  if (attacker.band !== target.band && reachFeet < 15) return false;
  // D22: measured between footprints, not anchors.
  return creatureDistance(attacker, target, m) <= reachFeet;
}

export function reachOf(c           )         {
  let best = CELL_FEET;
  for (const a of c.actions) {
    for (const p of a.attacks ?? []) {
      if (p.attackType !== 'ranged' && p.reach) best = Math.max(best, p.reach);
    }
  }
  return armLength(c, { reach: best });
}

export function coverFor(e           , attacker           , target           )        {
  if (!attacker.position || !target.position) return 'none';
  const occ = occupancy(e);
  // The attacker and target occupy their own cells; only what is between counts.
  return behindWall(e, sightCell(attacker), target, bodyCover(e.map, attacker        , target        , occ, e.objects))         ;
}

/** Whether something that hinders shots does not hinder theirs of this sort (`Trait.shoots`). */
const eased = (c           , p               , what                                      )          =>
  Boolean(c.traits?.some(t => t.shoots?.[what] && (t.shoots.with === 'spell' ? p.magic : !p.magic && p.kinds?.includes(t.shoots.with)) && holds(c, t)));

/** Ranged attacks have disadvantage beyond normal range and while threatened. */
export function attackOptions(e           , attacker           , target           , p               , leaving = false)                {
  const met = coverFor(e, attacker, target), cover = (attacker.features?.threads || eased(attacker, p, 'cover')) && p.attackType !== 'melee' && met !== 'total' ? 'none' : met;
  let disadvantage = false;
  let advantage = false;
  // Short, human-readable reasons the roll is bent one way or the other
  // (stage 4 of the UX integration): the view shows these beside the odds
  // rather than making the player guess why a shot reads as disadvantaged.
  const reasons           = [];

  if (attacker.position && target.position) {
    const d = creatureDistance(attacker, target, e.map);
    if (p.attackType !== 'melee' && p.range && d > p.range && !attacker.features?.longshot && !eased(attacker, p, 'long')) {
      disadvantage = true;
      reasons.push(`long range: ${d} ft, normal ${p.range}`);
    }
    if (p.attackType === 'ranged' && !attacker.features?.closeshot && !eased(attacker, p, 'close')) {
      const threat = living(e)
        .filter(c => c.side !== attacker.side)
        .find(c => canReachInMelee(c, attacker, reachOf(c), e.map));
      if (threat) {
        disadvantage = true;
        reasons.push(`${threat.name} is within reach`);
      }
    }
  }

  // Conditions on either side (§8.4): Blinded, Prone, Restrained, Frightened
  // and the rest all bend the roll, and the rules live in conditions.ts.
  // What they choose with this very attack counts for it (D129).
  const taken = asTaken(e, attacker, p);
  const bias = C.attackBias(taken, target, creatureDistance(attacker, target, e.map), p);
  if (bias.advantage) advantage = true;
  if (bias.disadvantage) disadvantage = true;
  reasons.push(...bias.reasons);

  const veil = smokeBetween(e, attacker, target);
  if (veil) {
    disadvantage = true;
    reasons.push(`${veil} in the way`);
  }

  // Dodging imposes disadvantage until the dodger's next turn.
  if (e.turnFlags.dodging.has(target.id)) {
    disadvantage = true;
    reasons.push('target is Dodging');
  }

  // Weapon mastery riders (D58). Read only -- they are spent at the resolve
  // sites, because this function also serves `preview`, which must stay pure.
  if (hasVex(e, attacker, target)) { advantage = true; reasons.push('Vex against the target'); }
  if (isSapped(e, attacker)) { disadvantage = true; reasons.push('attacker is Sapped'); }

  const grip = heldFor(e, attacker, target);
  if (grip) { advantage = true; reasons.push(`${grip} holds the target`); }

  const guard = guardOf(e, attacker, target) ?? (leaving ? hardToCatch(target) : null);
  if (guard) { disadvantage = true; reasons.push(`target: ${guard}`); }

  const pest = (attacker.boons ?? []).map(b => [b, b.source === target.id ? undefined : e.combatants.find(x => x.id === b.source)]         )
    .find(([b, by]) => by && by.hp > 0 && by.side !== attacker.side && by.traits?.some(t => t.torments === b.spell));
  if (pest) { disadvantage = true; reasons.push(`attacker: ${pest[0].spell}, and this is not ${pest[1] .name}`); }

  if (e.turn.aimed && e.turn.id === attacker.id) { advantage = true; reasons.push('Steady Aim'); }

  const blow = blowOf(e, attacker, p, disadvantage);
  if (blow) {
    if (advantage) reasons.push(`${blow.of}: no Advantage`);
    advantage = false;
  }

  const extra = [savageThrow(e, attacker, p), sneakDice(e, attacker, target, p, advantage, disadvantage), strikeDice(e, attacker, p), ...firstHits(e, taken, target, p), blow && blowDice(attacker, p, blow), ...markDice(attacker, target), ...zoneDice(e, attacker, target)].filter(x => x !== null);
  for (const x of extra) reasons.push(x.twice ? `${x.name}: the better of two damage rolls` : `${x.name}: +${x.count}d${x.die}`);
  // The second of two light weapons hits without the arm behind it, unless they fight that way (D128).
  const weak = !p.by && e.turn.id === attacker.id && e.turn.lightSwing && lastOne(e) && !attacker.features?.pairs && !eased(attacker, p, 'pairs') && !followsUp(e, attacker, target, p);
  const other = offhand(e, attacker) && !p.by, more = moreHarm(e, attacker, target, p);

  const modifiers = bias.penalty ? [{ source: 'Exhaustion', value: bias.penalty }] : [];
  const parry = p.attackType !== 'ranged' && creatureDistance(attacker, target, e.map) <= armLength(attacker, p) ? (target.boons ?? []).reduce((n, b) => Math.max(n, b.gives?.parries ?? 0), 0) : 0;
  if (parry) { modifiers.push({ source: 'Parry', value: -parry }); reasons.push(`target parries: -${parry}`); }
  if (hasHighGround(e.map, attacker, target, p)) {
    modifiers.push({ source: 'High ground', value: HIGH_GROUND_BONUS });
    reasons.push(`high ground: +${HIGH_GROUND_BONUS}`);
  }
  return {
    cover, advantage, disadvantage, modifiers: modifiers.length ? modifiers : undefined,
    autoCrit: bias.autoCrit,
    ...(attacker.traits?.some(t => t.rethrows && t.rethrows === p.damage[0]?.type && !e.turn.fired?.includes(`rethrow/${attacker.id}`)) ? { rethrows: () => { e.turn.fired = [...(e.turn.fired ?? []), `rethrow/${attacker.id}`]; } } : {}),
    ...(extra.length ? { extra } : {}),
    ...(blow ? { blow } : {}),
    ...((weak || other) && (p.abilityMod ?? 0) > 0 ? { less: p.abilityMod } : {}),
    ...(more ? { more } : {}),
    bonusDice: boonDice(attacker, 'attack'),
    ...(canReachInMelee(attacker, target, CELL_FEET, e.map) ? { adjacent: true } : {}),
    reasons,
  };
}

/** Whether the next attack is the one a Bonus Action bought for the other weapon (`PackPower.offhand`), the last of those left. */
export const offhand = (e           , c           )          => e.turn.id === c.id && Boolean(e.turn.offhand) && lastOne(e);
/** The card asks about the next attack, and the roll about the one under way, which is counted off already. */
const lastOne = (e           )          => e.turn.last ?? e.turn.attacksRemaining === 1;

/** Marks this turn's Sneak Attack as made. "Once per turn" is anybody's turn, so an Opportunity Attack can be one too. */
export const sneakKey = (c           )         => `sneak/${c.id}`;

/**
 * Sneak Attack (D112): a Finesse or ranged weapon, and either Advantage or a
 * friend standing by the target who can act. Disadvantage rules it out.
 */
export function sneakDice(e           , c           , target           , p               , advantage         , disadvantage         )               {
  if (!c.features?.sneak || !p.sneaky || disadvantage || e.turn.fired?.includes(sneakKey(c))) return null;
  const flanked = ()          => living(e).some(x => x.side === c.side && x.id !== c.id && x.position && target.position && C.canAct(x) && creatureDistance(x, target, e.map) <= CELL_FEET);
  // Nobody else beside either's own feet: a duel.
  const alone = ()          => Boolean(c.features?.duels) && creatureDistance(c, target, e.map) <= CELL_FEET && !living(e).some(x => x.id !== c.id && x.id !== target.id && x.position && creatureDistance(c, x, e.map) <= CELL_FEET);
  return advantage || flanked() || alone() ? { name: 'Sneak Attack', key: sneakKey(c), count: Math.max(0, c.features.sneak - (p.tricks?.length ?? 0) - (p.chosen ?? []).reduce((n, x) => n + (x.sneak ?? 0), 0)), die: 6, bonus: 0, type: p.damage[0].type } : null;
}

/** Savage Attacker: the first hit of a turn with a weapon that throws dice, and nobody's hands are one. */
function savageThrow(e           , c           , p               )               {
  const key = `savage/${c.id}`;
  if (!c.features?.savage || p.abilityMod === undefined || p.unarmed || !p.damage[0]?.count || e.turn.fired?.includes(key)) return null;
  return { name: 'Savage Attacker', key, twice: true, count: 0, die: 1, bonus: 0, type: p.damage[0].type };
}

/** A cleric's Divine Strike (D128): once on each of their own turns, with a weapon. */
function strikeDice(e           , c           , p               )               {
  const key = `strike/${c.id}`;
  if (!c.features?.strikes || p.abilityMod === undefined || e.turn.id !== c.id || e.turn.fired?.includes(key)) return null;
  return { name: 'Divine Strike', key, count: c.features.strikes, die: 8, bonus: 0, type: 'radiant' };
}

const brackens = new WeakMap                        ();
/** The squares of a map under growth nobody sees through (D110). */
function brackenOf(m           )              {
  let set = brackens.get(m);
  if (!set) brackens.set(m, set = new Set(m.cells.flatMap((g, i) => (TERRAIN[g]?.obscures ? [i] : []))));
  return set;
}

/**
 * What smoke, fog, darkness or bracken hides one creature from another: they are more
 * than 5 ft apart and the line between them touches a Heavily Obscured square.
 *
 * The rules make each of the two unseen by the other, which cancels out and
 * leaves the smoke worth nothing. Here it is only ever a hindrance (D102, a
 * house rule): the shot is at Disadvantage, whichever side of the cloud it is from.
 */
export function smokeBetween(e           , a           , b           )                {
  let smoke = e.zones.filter(z => z.obscures);
  const bracken = brackenOf(e.map);
  if ((!smoke.length && !bracken.size) || !a.position || !b.position || creatureDistance(a, b, e.map) <= CELL_FEET) return null;
  // Eyes that see in magical darkness, as far as they do (Devil's Sight).
  const sees = Math.max(trueEyes(a), ...(a.traits ?? []).map(t => t.sees?.dark ?? 0));
  if (sees && creatureDistance(a, b, e.map) <= sees) smoke = smoke.filter(z => !z.dark);
  const hidden = new Set(smoke.flatMap(z => z.cells));
  const from = sightCell(a), to = sightCell(b);
  const steps = 2 * Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) || 1;
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(from.x + (to.x - from.x) * i / steps), y = Math.round(from.y + (to.y - from.y) * i / steps);
    if (hidden.has(y * e.map.width + x)) return smoke.find(z => z.wall && z.cells.includes(y * e.map.width + x))?.spell ?? 'smoke or fog';
    if (bracken.has(y * e.map.width + x)) return 'tall bracken';
  }
  return null;
}

/** A shot from ground 10 ft or more above the target's (D100, a house rule). */
export function hasHighGround(m           , attacker           , target           , p               )          {
  if (!m.levels || p.attackType === 'melee' || !attacker.position || !target.position) return false;
  return groundLevel(m, attacker.position, attacker.footprint)
    - groundLevel(m, target.position, target.footprint) >= HIGH_GROUND_LEVELS;
}

// ------------------------------------------------------------ legal actions

                              
                 
                
                  
                   
 

export function getLegalActions(e           , id        )                {
  const c = byId(e, id);
  const out                = [];
  if (c.hp <= 0 || e.over || e.turn.id !== id) return out;

  const midAttack = e.turn.attacksRemaining > 0, spent = e.turn.actionUsed && !e.turn.extra;

  for (const action of c.actions) {
    if (action.kind === 'prose') {
      out.push({
        intent: { type: 'attack', targetId: '', actionName: action.name },
        label: action.name,
        enabled: false,
        // D9: visible and explained, never silently missing.
        reason: 'not implemented in this build',
      });
      continue;
    }
    if (action.kind !== 'attack') continue;

    for (const target of living(e).filter(t => t.side !== c.side)) {
      for (const [i, p] of (action.attacks ?? []).entries()) {
        const ok = inRange(e, c, target, p);
        if (!ok.can && !midAttack && spent) continue;
        out.push({
          intent: { type: 'attack', targetId: target.id, actionName: action.name, profileIndex: i },
          label: `${action.name} → ${target.name}`,
          enabled: ok.can && (midAttack || !spent || followsUp(e, c, target, p)),
          reason: ok.can ? undefined : ok.why,
        });
      }
    }

    // D80: a destructible object is a legal target for a creature's own
    // weapon, exactly like a creature -- through the same `inRange`, via a
    // phantom `Combatant` wrapper (D12).
    for (const obj of e.objects.filter(o => !o.broken && (o.hp != null || o.blast))) {
      const phantom = objectAsCombatant(obj);
      for (const [i, p] of (action.attacks ?? []).entries()) {
        if (obj.hp == null && !lights([...p.damage, ...p.extra])) continue;   // straw only burns (D120)
        const ok = inRange(e, c, phantom, p);
        if (!ok.can && !midAttack && spent) continue;
        out.push({
          intent: { type: 'attack', targetId: obj.id, actionName: action.name, profileIndex: i },
          label: `${action.name} → ${obj.name}`,
          enabled: ok.can && (midAttack || !spent),
          reason: ok.can ? undefined : ok.why,
        });
      }
    }
  }

  // D124: a hero can give up an attack for a shove.
  if (c.side === 'party' && canGiveUpAttack(e)) {
    for (const target of living(e).filter(t => t.side !== c.side)) for (const how of SHOVES) {
      const why = shoveProblem(e, c, target, how);
      if (why !== 'out of reach') out.push({ intent: { type: 'shove', targetId: target.id, how }, label: `${how === 'push' ? 'Shove' : how === 'prone' ? 'Knock down' : 'Grapple'} → ${target.name}`, enabled: !why, reason: why ?? undefined });
    }
  }

  // D80: an operable object's own attack, offered like a weapon so Phase B
  // can list it beside the creature's own (design doc: "the Attack list
  // shows 'Ballista (use): ...' beside the creature's own weapons").
  for (const { object } of operableObjects(e, c)) {
    const affordable = canAffordUse(e, object.use .cost);
    for (const target of living(e).filter(t => t.side !== c.side)) {
      const range = checkObjectAttack(e, object, target);
      out.push({
        intent: { type: 'use', objectId: object.id, targetId: target.id },
        label: `${object.name} (use) → ${target.name}`,
        enabled: range.can && affordable,
        reason: !range.can ? range.why : (affordable ? undefined : 'nothing left to use it with'),
      });
    }
  }

  // D80: pick up a nearby, uncarried item (free, or the action if the free
  // interaction is already spent), and drop whatever this creature carries.
  for (const item of e.items.filter(i => !i.carrierId && i.position)) {
    if (!c.position || groundDistance(e.map, c.position, c.footprint, item.position , 1) > CELL_FEET) continue;
    const affordable = !e.turn.objectInteractionUsed || !e.turn.actionUsed;
    out.push({
      intent: { type: 'pickup', itemId: item.id },
      label: `Pick up ${item.name}`,
      enabled: affordable,
      reason: affordable ? undefined : 'nothing left to pick it up with',
    });
  }
  for (const item of e.items.filter(i => i.carrierId === c.id)) {
    out.push({ intent: { type: 'drop', itemId: item.id }, label: `Drop ${item.name}`, enabled: true });
  }

  if (!e.turn.actionUsed) {
    out.push({ intent: { type: 'dash' }, label: 'Dash', enabled: true });
    out.push({ intent: { type: 'disengage' }, label: 'Disengage', enabled: true });
    out.push({ intent: { type: 'dodge' }, label: 'Dodge', enabled: true });
    out.push({ intent: { type: 'watch' }, label: 'Overwatch', enabled: true });
    // D76: offered only for a condition this build actually recorded a DC
    // for -- a Web's Restrained does; a monster's grapple attack does not
    // yet carry one through to the condition (see HANDOFF), so nothing
    // appears for that until the parser closes that separate gap.
    for (const esc of escapableConditions(c)) {
      const abilities = esc.abilities.map(a => (a === 'str' ? 'Strength' : 'Dexterity')).join(' or ');
      const label = esc.spell ? `Escape the ${esc.spell}` : `Escape ${esc.name}`;
      out.push({
        intent: { type: 'escape', condition: esc.name },
        label: `${label} (${abilities} check vs DC ${esc.dc})`,
        enabled: true,
      });
    }
  }
  out.push({ intent: { type: 'end' }, label: 'End turn', enabled: true });
  return out;
}

export function inRange(
  e           , attacker           , target           , p               ,
)                                 {
  if (!attacker.position || !target.position) return { can: false, why: 'not placed' };
  // A Charmed creature cannot attack its charmer (§8.4). Asked here, where
  // every caller -- the view, the legal-action list and the AI -- already
  // asks "can I attack this", rather than only at commit time in `doAttack`,
  // which left the swing offered and then quietly refused.
  if (!C.canTarget(attacker, target)) return { can: false, why: `Charmed by ${target.name}` };
  const d = creatureDistance(attacker, target, e.map);

  if (p.attackType === 'melee') {
    return canReachInMelee(attacker, target, armLength(attacker, p), e.map)
      ? { can: true }
      : { can: false, why: `out of reach (${d} ft)` };
  }
  const max = p.longRange ?? p.range ?? 0;
  if (d > max) return { can: false, why: `beyond ${max} ft` };
  if (!bodySees(e.map, attacker        , target        , e.objects)) {
    return { can: false, why: 'no line of sight' };
  }
  // "Arrows, bolts, and other ordinary projectiles"; a giant's boulder is none, and a spell is none.
  const wind = !p.magic && d > armLength(attacker, p) && typeOf(attacker) !== 'giant' && e.zones.find(z => z.turnsShots && crosses(e.map, sightCell(attacker), sightCell(target), z.cells));
  if (wind) return { can: false, why: `${wind.spell} turns it aside` };
  return { can: true };
}

/** Cells this combatant can reach with its remaining movement (§10.2 overlay). */
                                
                                          
                 
     
                                                                             
                                                                              
                                                                  
     
                 
                                                                                               
                 
     
                                                                              
                                                                                
     
                 
                                                                                    
                                         
 

/**
 * One Dijkstra pass, returned whole. The UI reconstructs a route to any hovered
 * cell from `from` without asking the server again (D17: one pass per turn).
 */
export function movementField(e           , id        )                       {
  const c = byId(e, id);
  if (!c.position) return null;
  const occ = occupancy(e);
  const budget = e.turn.id === id ? e.turn.movementRemaining : speedOf(c, e.zones, e.map);
  const cm = costMap(e.map, c.position, budget, c, occ, e.zones);
  const cells                                  = [];
  for (let i = 0; i < cm.cost.length; i++) {
    if (!Number.isFinite(cm.cost[i])) continue;
    const p = xy(e.map, i);
    if (cm.cost[i] > 0 && !canStopAt(e.map, p, c.footprint, occ, c.id)) continue;
    cells.push({ cell: p, cost: cm.cost[i] });
  }
  return { origin: cm.origin, from: Array.from(cm.from), leap: Array.from(cm.leap), cost: Array.from(cm.cost), cells };
}

export function reachableCells(e           , id        )                                  {
  return movementField(e, id)?.cells ?? [];
}
