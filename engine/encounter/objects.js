// Objects and items (D80): the `use`, `pickup` and `drop` intents, and the
// object half of a regular `attack` (a creature is destructible like a
// creature, through the same `resolveAttack` path -- see
// `attacks.ts`'s `doAttack`, which calls into `attackObject` below when its
// target id names an object rather than a combatant).
//
// Deliberately independent of targeting.ts: it builds its own range/line-of-
// sight checks rather than importing `inRange`, so that targeting.ts can
// import from here (for "attack this object" and "use this object" legal
// actions) with no import cycle either way.
import { resolveAttack } from '../attack.js?v=my86dnuv';
                                                  
import {
  CELL_FEET, coverBetween, groundDistance, hasLineOfSight, occupancyOf,
} from '../grid.js?v=my86dnuv';
                                            
                                                                   
                                                                     
import {
  byId, checkConcentration, markDown, objectAsCombatant, say,
} from './shared.js?v=my86dnuv';
import { breakObject, lights, strikeThing } from './blasts.js?v=my86dnuv';
                                                         

// ------------------------------------------------------------------ helpers

const objectSightCell = (o                 )        => {
  const off = Math.floor((o.footprint - 1) / 2);
  return { x: o.position.x + off, y: o.position.y + off };
};

/** An object's own attack, as an `AttackProfile` `resolveAttack`/`previewAttack` already understand (D81). Exported for Phase B's view (D87's Attack-list rows), not only `doUse`'s own resolve. */
export function objectProfile(o                 )                {
  const a = o.use .attack ;
  return {
    name: o.name, attackType: 'ranged', toHit: a.toHit, reach: CELL_FEET,
    range: a.range, longRange: a.longRange ?? a.range, damage: a.damage, extra: [], mastery: null,
  };
}

/** How close the operator must stand to use `obj` at all. Exported so the view (D87) can say "how far to go" for one still out of reach, not only list the ones already in it. */
export function inOperatingReach(m           , c           , obj                 )          {
  if (!c.position || c.handless) return false;
  return groundDistance(m, c.position, c.footprint, obj.position, obj.footprint) <= obj.use .reach;
}

/**
 * Whether `obj`'s own attack -- fired from its own cell, not the operator's --
 * can reach `target`: range (out to `longRange` when it has one), line of
 * sight (which an unbroken blocking object can itself deny, D80), and
 * `hitsFlyers` against a hovering target.
 */
export function checkObjectAttack(
  e           , obj                 , target           ,
)                                 {
  if (!target.position) return { can: false, why: 'not placed' };
  if (target.band > 0 && !obj.use?.attack?.hitsFlyers) {
    return { can: false, why: `${obj.name} cannot hit a hovering target` };
  }
  const max = obj.use .attack .longRange ?? obj.use .attack .range;
  const d = groundDistance(e.map, obj.position, obj.footprint, target.position, target.footprint);
  if (d > max) return { can: false, why: `beyond ${max} ft` };
  if (!hasLineOfSight(e.map, objectSightCell(obj), target.position, e.objects)) {
    return { can: false, why: 'no line of sight' };
  }
  return { can: true };
}

/** Every operable object (one with a `use.attack`) currently in `c`'s operating reach. */
export function operableObjects(e           , c           )                                                        {
  return e.objects
    .filter(o => !o.broken && o.use?.attack && inOperatingReach(e.map, c, o))
    .map(o => ({ object: o, profile: objectProfile(o) }));
}

/** A Thief's Fast Hands work a thing with the Bonus Action, while there is one (D128). */
const quickly = (e           )          => !e.turn.bonusUsed && Boolean(e.combatants.find(c => c.id === e.turn.id)?.features?.fast);

/** Whether the turn can still pay `cost` (D66: never offer what it cannot afford). */
export function canAffordUse(e           , cost                             )          {
  if (cost === 'action') return !e.turn.actionUsed || quickly(e);
  if (cost === 'bonus') return !e.turn.bonusUsed;
  return !e.turn.objectInteractionUsed;
}

function spendUseCost(e           , cost                             )          {
  if (!canAffordUse(e, cost)) return false;
  if (cost === 'action' && quickly(e)) e.turn.bonusUsed = true;
  else if (cost === 'action') e.turn.actionUsed = true;
  else if (cost === 'bonus') e.turn.bonusUsed = true;
  else e.turn.objectInteractionUsed = true;
  return true;
}

// -------------------------------------------------------------------- use

export function doUse(e           , c           , intent                                  )       {
  const obj = e.objects.find(o => o.id === intent.objectId);
  if (!obj || obj.broken) { say(e, c, 'note', `${c.name} finds nothing there to use.`); return; }
  if (!obj.use) { say(e, c, 'note', `${obj.name} cannot be used.`); return; }
  if (!inOperatingReach(e.map, c, obj)) {
    say(e, c, 'note', `${c.name} is not close enough to use the ${obj.name}.`);
    return;
  }

  if (!obj.use.attack) {
    // open/toggle/heal etc. are out of Phase A's scope (design doc). Refused
    // honestly (D9) rather than silently doing nothing.
    say(e, c, 'unimplemented', `${obj.name} has no usable effect in this build.`);
    return;
  }

  if (!intent.targetId) { say(e, c, 'note', `${c.name} has nothing to aim the ${obj.name} at.`); return; }
  const target = byId(e, intent.targetId);
  if (target.hp <= 0) return;

  const range = checkObjectAttack(e, obj, target);
  if (!range.can) {
    say(e, c, 'note', `${c.name} cannot use the ${obj.name} on ${target.name}: ${range.why}.`);
    return;
  }
  if (!spendUseCost(e, obj.use.cost)) {
    say(e, c, 'note', `${c.name} has nothing left to use the ${obj.name} with.`);
    return;
  }

  const profile = objectProfile(obj);
  const occ = occupancyOf(e.map, e.combatants, e.objects);
  const cover = coverBetween(e.map, objectSightCell(obj), target.position , occ, e.objects);
  // Credited to the operator: `c`, not the object, is `resolveAttack`'s
  // attacker, so the log, the RNG draw and `AttackResult.attacker` all read
  // as the operator's doing.
  const r = resolveAttack(e.rng, c, target, profile, { cover: cover        });

  if (!r.hit) {
    say(e, c, 'miss', `${c.name} uses the ${obj.name} on ${target.name} and misses.`,
      { roll: r.attackRoll, detail: { target: target.id, object: obj.id } });
    return;
  }
  say(e, c, 'attack',
    `${c.name} uses the ${obj.name} on ${target.name}${r.critical ? ' (critical!)' : ''} `
    + `for ${r.appliedDamage} damage. ${target.name}: ${r.targetHpAfter}/${target.maxHp}.`,
    { roll: r.attackRoll, detail: { target: target.id, object: obj.id, damage: r.appliedDamage, critical: r.critical } });
  if (r.appliedDamage > 0) checkConcentration(e, target, r.appliedDamage);
  if (target.hp <= 0) markDown(e, target);
}

// ---------------------------------------------------------------- pickup

const itemFootprint = 1;

export function doPickup(e           , c           , intent                                     )       {
  const item = e.items.find(i => i.id === intent.itemId);
  if (!item || item.carrierId || !item.position) {
    say(e, c, 'note', `${c.name} finds nothing there to pick up.`);
    return;
  }
  if (!c.position || groundDistance(e.map, c.position, c.footprint, item.position, itemFootprint) > CELL_FEET) {
    say(e, c, 'note', `${c.name} is not close enough to pick up the ${item.name}.`);
    return;
  }

  // The free object interaction first; the action if that is already spent
  // this turn (design doc: "the free object interaction, or an action if
  // already used").
  if (!e.turn.objectInteractionUsed) {
    e.turn.objectInteractionUsed = true;
  } else if (!e.turn.actionUsed) {
    e.turn.actionUsed = true;
  } else {
    say(e, c, 'note', `${c.name} has nothing left to pick up the ${item.name} with.`);
    return;
  }

  item.carrierId = c.id;
  item.position = null;
  say(e, c, 'note', `${c.name} picks up the ${item.name}.`, { detail: { item: item.id, carrier: c.id } });
}

/**
 * Dropping what you carry costs nothing and has no limit (2024: dropping a
 * held item is free), unlike pickup -- so it is never gated on the turn's
 * free-interaction budget.
 */
export function doDrop(e           , c           , intent                                   )       {
  const item                            = e.items.find(i => i.id === intent.itemId && i.carrierId === c.id);
  if (!item || !c.position) {
    say(e, c, 'note', `${c.name} is not carrying that.`);
    return;
  }
  item.carrierId = null;
  item.position = { ...c.position };
  say(e, c, 'note', `${c.name} drops the ${item.name}.`, { detail: { item: item.id } });
}

// --------------------------------------------------------- attack-an-object

/**
 * A regular Attack action against an object rather than a creature: the
 * attacker's own weapon profile against the object's own AC, resolved
 * through the same `resolveAttack` a creature target uses, via a phantom
 * `Combatant` wrapper (D12) -- and its `hp` copied back onto the real
 * `EncounterObject` afterwards, since the phantom is thrown away.
 */
export function attackObject(
  e           , c           , obj                 , profile               , actionName        , swings = 1, opts                ,
)       {
  const burning = Boolean(obj.blast || obj.holds) && lights([...profile.damage, ...profile.extra]);
  if (obj.hp == null && !burning) { say(e, c, 'note', obj.blast ? `Only fire will light the ${obj.name}.` : `${obj.name} cannot be damaged.`); return; }
  const phantom = objectAsCombatant(obj);

  if (e.turn.attacksRemaining <= 0) {
    // Haste's action is one attack and no more, as in `doAttack`.
    const hasted = e.turn.actionUsed && e.turn.extra;
    if (e.turn.actionUsed && !hasted) { say(e, c, 'note', `${c.name} has already acted.`); return; }
    if (hasted) delete e.turn.extra;
    e.turn.actionUsed = true;
    e.turn.attacksRemaining = hasted ? 1 : swings;
  }
  e.turn.attacksRemaining--;

  const r = resolveAttack(e.rng, c, phantom, profile,
    opts ?? { cover: coverBetween(e.map, c.position , phantom.position , occupancyOf(e.map, e.combatants, e.objects), e.objects)        });
  const name = profile.name ?? actionName;

  if (!r.hit) {
    say(e, c, 'miss', `${c.name} attacks the ${obj.name} with ${name} and misses.`,
      { roll: r.attackRoll, detail: { target: obj.id, object: obj.id } });
    return;
  }
  const gone = strikeThing(e, obj, r.appliedDamage, burning);
  say(e, c, 'attack',
    `${c.name} hits the ${obj.name} with ${name}${r.critical ? ' (critical!)' : ''} `
    + `for ${r.appliedDamage} damage.${gone || obj.hp == null ? '' : ` ${obj.name}: ${obj.hp}/${obj.maxHp}.`}`,
    { roll: r.attackRoll, detail: { target: obj.id, object: obj.id, damage: r.appliedDamage, critical: r.critical } });
  if (gone) breakObject(e, c, obj);
}
