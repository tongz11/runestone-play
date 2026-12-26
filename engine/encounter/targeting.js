// Reach and targeting, legal actions, and the movement-field overlay (§7.2,
// §10.2): everything that answers "can I reach/hit/stand there", read-only
// and safe for `preview()` to call. Owns `attackOptions`, the one function
// that turns distance, cover, conditions and mastery riders into advantage/
// disadvantage -- `preview` and every attack-resolution site route through it.
import * as C from '../conditions.js?v=my4ofzn0';
import {
  CELL_FEET, HIGH_GROUND_BONUS, HIGH_GROUND_LEVELS, bodyCover, bodySees, canStopAt, costMap, creatureDistance,
  TERRAIN, groundDistance, groundLevel, occupancyOf, sightCell, speedOf, xy,
} from '../grid.js?v=my4ofzn0';
                                                             
                                                         
                                                                               
import { boonDice } from '../spells.js?v=my4ofzn0';
import { escapableConditions } from './escape.js?v=my4ofzn0';
import { canGiveUpAttack, shoveProblem } from './unarmed.js?v=my4ofzn0';
import {
  byId, hasVex, isSapped, living, objectAsCombatant,
} from './shared.js?v=my4ofzn0';
import { canAffordUse, checkObjectAttack, operableObjects } from './objects.js?v=my4ofzn0';
import { lights } from './blasts.js?v=my4ofzn0';
                                                         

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
  return best;
}

export function coverFor(e           , attacker           , target           )        {
  if (!attacker.position || !target.position) return 'none';
  const occ = occupancy(e);
  // The attacker and target occupy their own cells; only what is between counts.
  return bodyCover(e.map, attacker        , target        , occ, e.objects)         ;
}

/** Ranged attacks have disadvantage beyond normal range and while threatened. */
export function attackOptions(e           , attacker           , target           , p               )                {
  const cover = coverFor(e, attacker, target);
  let disadvantage = false;
  let advantage = false;
  // Short, human-readable reasons the roll is bent one way or the other
  // (stage 4 of the UX integration): the view shows these beside the odds
  // rather than making the player guess why a shot reads as disadvantaged.
  const reasons           = [];

  if (attacker.position && target.position) {
    const d = creatureDistance(attacker, target, e.map);
    if (p.attackType !== 'melee' && p.range && d > p.range) {
      disadvantage = true;
      reasons.push(`long range: ${d} ft, normal ${p.range}`);
    }
    if (p.attackType === 'ranged') {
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
  const bias = C.attackBias(attacker, target, creatureDistance(attacker, target, e.map));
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

  if (e.turn.aimed && e.turn.id === attacker.id) { advantage = true; reasons.push('Steady Aim'); }

  const sneak = sneakDice(e, attacker, target, p, advantage, disadvantage);
  if (sneak) reasons.push(`Sneak Attack: +${sneak.count}d${sneak.die}`);

  const modifiers = bias.penalty ? [{ source: 'Exhaustion', value: bias.penalty }] : [];
  if (hasHighGround(e.map, attacker, target, p)) {
    modifiers.push({ source: 'High ground', value: HIGH_GROUND_BONUS });
    reasons.push(`high ground: +${HIGH_GROUND_BONUS}`);
  }
  return {
    cover, advantage, disadvantage, modifiers: modifiers.length ? modifiers : undefined,
    autoCrit: bias.autoCrit,
    ...(sneak ? { extra: [sneak] } : {}),
    bonusDice: boonDice(attacker, 'attack'),
    reasons,
  };
}

/** Marks this turn's Sneak Attack as made. "Once per turn" is anybody's turn, so an Opportunity Attack can be one too. */
export const sneakKey = (c           )         => `sneak/${c.id}`;

/**
 * Sneak Attack (D112): a Finesse or ranged weapon, and either Advantage or a
 * friend standing by the target who can act. Disadvantage rules it out.
 */
export function sneakDice(e           , c           , target           , p               , advantage         , disadvantage         )                    {
  if (!c.features?.sneak || !p.sneaky || disadvantage || e.turn.fired?.includes(sneakKey(c))) return null;
  const flanked = ()          => living(e).some(x => x.side === c.side && x.id !== c.id && x.position && target.position && C.canAct(x) && creatureDistance(x, target, e.map) <= CELL_FEET);
  return advantage || flanked() ? { count: c.features.sneak, die: 6, bonus: 0, type: p.damage[0].type } : null;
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
export function smokeBetween(e           , a           , b           )                                         {
  const smoke = e.zones.filter(z => z.obscures), bracken = brackenOf(e.map);
  if ((!smoke.length && !bracken.size) || !a.position || !b.position || creatureDistance(a, b, e.map) <= CELL_FEET) return null;
  const hidden = new Set(smoke.flatMap(z => z.cells));
  const from = sightCell(a), to = sightCell(b);
  const steps = 2 * Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) || 1;
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(from.x + (to.x - from.x) * i / steps), y = Math.round(from.y + (to.y - from.y) * i / steps);
    if (hidden.has(y * e.map.width + x)) return 'smoke or fog';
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

  const midAttack = e.turn.attacksRemaining > 0;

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
        if (!ok.can && !midAttack && e.turn.actionUsed) continue;
        out.push({
          intent: { type: 'attack', targetId: target.id, actionName: action.name, profileIndex: i },
          label: `${action.name} → ${target.name}`,
          enabled: ok.can && (midAttack || !e.turn.actionUsed),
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
        if (!ok.can && !midAttack && e.turn.actionUsed) continue;
        out.push({
          intent: { type: 'attack', targetId: obj.id, actionName: action.name, profileIndex: i },
          label: `${action.name} → ${obj.name}`,
          enabled: ok.can && (midAttack || !e.turn.actionUsed),
          reason: ok.can ? undefined : ok.why,
        });
      }
    }
  }

  // D124: a hero can give up an attack for a shove.
  if (c.side === 'party' && canGiveUpAttack(e)) {
    for (const target of living(e).filter(t => t.side !== c.side)) for (const how of ['push', 'prone']         ) {
      const why = shoveProblem(e, c, target, how);
      if (why !== 'out of reach') out.push({ intent: { type: 'shove', targetId: target.id, how }, label: `${how === 'push' ? 'Shove' : 'Knock down'} → ${target.name}`, enabled: !why, reason: why ?? undefined });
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
    return canReachInMelee(attacker, target, p.reach ?? CELL_FEET, e.map)
      ? { can: true }
      : { can: false, why: `out of reach (${d} ft)` };
  }
  const max = p.longRange ?? p.range ?? 0;
  if (d > max) return { can: false, why: `beyond ${max} ft` };
  if (!bodySees(e.map, attacker        , target        , e.objects)) {
    return { can: false, why: 'no line of sight' };
  }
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
