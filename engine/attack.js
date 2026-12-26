// Attack resolution and its expected-value preview (§8.2).
//
// D12: `previewAttack` is the engine's outcome oracle. The AI scores with it and
// the UI shows "68% to hit" from it, so the maths lives here once and nowhere
// else. It is pure -- it consumes no randomness and mutates nothing.
                                    
import { averageDie, rollD20, rollDamage, resolveMode } from './dice.js?v=my4ofzn0';
import * as C from './conditions.js?v=my4ofzn0';
             
                                                                      
                                                       
                    

                                                                 

export const COVER_AC                        = {
  none: 0, half: 2, 'three-quarters': 5, total: Infinity,
};

                                
                
                      
                         
                                                                          
                         
                                                                            
                     
                                                       
                       
                                                                      
                                     
                                                                             
                       
     
                                                                              
                                                                
    
                                                                               
                                                                              
                                                                              
                                                                          
     
                                                                              
     
                                                                            
                                                                            
                                                                    
                                                                         
                                                                            
     
                     
 

/**
 * Probability a single d20 meets `need`, accounting for the two rules that
 * flatten the ends: a natural 1 always misses and a natural 20 always hits.
 */
function d20AtLeast(need        )         {
  return Math.min(0.95, Math.max(0.05, (21 - need) / 20));
}

function applyMode(p        , mode          )         {
  if (mode === 'advantage') return 1 - (1 - p) ** 2;
  if (mode === 'disadvantage') return p ** 2;
  return p;
}

export const averageOf = (d            )         => d.count * averageDie(d.die) + d.bonus;
const diceAverageOf = (d            )         => d.count * averageDie(d.die);

/**
 * Damage multiplier for one type. Immunity beats resistance beats vulnerability,
 * and the halving rounds down (applied at the packet, per 2024 rules).
 */
export function damageMultiplier(type        , defenses          )         {
  if (defenses.immunities.includes(type         )) return 0;
  if (defenses.resistances.includes(type         )) return 0.5;
  if (defenses.vulnerabilities.includes(type         )) return 2;
  return 1;
}

function applyDefenses(amount        , type        , defenses          )         {
  const m = damageMultiplier(type, defenses);
  return m === 0.5 ? Math.floor(amount / 2) : Math.floor(amount * m);
}

export function effectiveAc(target           , cover        = 'none')         {
  // Boons such as Shield of Faith raise AC for as long as they last.
  //
  // This is the only place AC boons are summed. spells.ts used to carry a
  // second copy of the same rule, as boonAc, which nothing ever called: two
  // statements of one rule, one of them dead, waiting to disagree.
  const boon = (target.boons ?? [])
    .filter(b => b.appliesTo.includes('ac'))
    .reduce((s, b) => s + (b.flat ?? 0), 0);
  return target.ac + boon + COVER_AC[cover];
}

/** The lowest roll that is a critical hit: 19 for a Champion with a weapon (D112). Only a weapon has `abilityMod`. */
const critOn = (c           , p               )         => (p.abilityMod === undefined ? 20 : c.features?.critOn ?? 20);

/** Pure expected-value query (D12). */
export function previewAttack(
  attacker           ,
  target           ,
  profile               ,
  opts                = {},
)                {
  const cover = opts.cover ?? 'none';
  const mode = resolveMode(opts.advantage ?? false, opts.disadvantage ?? false);
  const targetAc = effectiveAc(target, cover);

  if (cover === 'total') {
    return { hitChance: 0, critChance: 0, expectedDamage: 0, averageOnHit: 0, targetAc, mode };
  }

  const bonus = profile.toHit
    + (opts.modifiers ?? []).reduce((s, m) => s + m.value, 0)
    + (opts.bonusDice ?? []).reduce((s, d) => s + (d + 1) / 2, 0);
  const hitChance = applyMode(d20AtLeast(targetAc - bonus), mode);
  let critChance = opts.autoCrit ? hitChance : applyMode((21 - critOn(attacker, profile)) / 20, mode);

  const packets = [...profile.damage, ...profile.extra, ...(opts.extra ?? [])];
  let averageOnHit = 0;
  let averageOnCrit = 0;
  for (const d of packets) {
    const mult = damageMultiplier(d.type, target.defenses);
    averageOnHit += averageOf(d) * mult;
    averageOnCrit += (averageOf(d) + diceAverageOf(d)) * mult;
  }

  // A natural 20 always hits, so crits are a subset of hits.
  critChance = Math.min(critChance, hitChance);
  const normalHitChance = Math.max(0, hitChance - critChance);
  return {
    hitChance,
    critChance,
    expectedDamage: normalHitChance * averageOnHit + critChance * averageOnCrit,
    averageOnHit,
    targetAc,
    mode,
  };
}

/** Applies damage to a combatant, spending temporary hit points first. */
export function applyDamage(target           , packets                )   
                                                 
  {
  const before = target.hp;
  let applied = 0;

  for (const p of packets) {
    let amount = applyDefenses(p.amount, p.type, target.defenses);
    // Petrified halves everything, on top of any resistance (§8.4). The rule
    // was written in conditions.ts and never called from anywhere, so a
    // petrified creature has been taking full damage since it was added.
    amount = Math.floor(amount * C.damageMultiplierFor(target));
    if (target.temporaryHp > 0) {
      const absorbed = Math.min(target.temporaryHp, amount);
      target.temporaryHp -= absorbed;
      amount -= absorbed;
    }
    applied += amount;
    if (amount > 0 && target.regeneration?.stops.includes(p.type)) target.seared = true;
  }

  target.hp = Math.max(0, target.hp - applied);
  return { applied, before, after: target.hp };
}

/** Rolls and applies one attack. Mutates the target's hit points. */
export function resolveAttack(
  rng     ,
  attacker           ,
  target           ,
  profile               ,
  opts                = {},
)               {
  const cover = opts.cover ?? 'none';
  const mode = resolveMode(opts.advantage ?? false, opts.disadvantage ?? false);
  const targetAc = effectiveAc(target, cover);

  const modifiers             = [
    { source: profile.name ?? 'attack', value: profile.toHit },
    ...(opts.modifiers ?? []),
  ];
  for (const die of opts.bonusDice ?? []) {
    modifiers.push({ source: `1d${die}`, value: rng.roll(die) });
  }
  const attackRoll = rollD20(rng, modifiers, mode);

  // A natural 1 always misses and a natural 20 always hits, whatever the AC.
  let hit = cover !== 'total'
    && !attackRoll.fumble
    && (attackRoll.critical || attackRoll.total >= targetAc);

  // The window a Shield is cast in: the roll is known, the damage has not
  // landed. A natural 20 is past saving, which is why the critical is excluded
  // rather than merely losing the comparison.
  let ac = targetAc;
  if (hit && !attackRoll.critical && opts.onWouldHit) {
    const extra = opts.onWouldHit({ attackRoll, targetAc });
    if (extra > 0 && attackRoll.total < targetAc + extra) {
      hit = false;
      ac = targetAc + extra;
    }
  }
  const critical = hit && (attackRoll.kept[0] >= critOn(attacker, profile) || Boolean(opts.autoCrit));

  const damage                 = [];
  const damageRolls               = [];
  if (hit) {
    for (const d of [...profile.damage, ...profile.extra, ...(opts.extra ?? [])]) {
      const r = rollDamage(rng, { count: d.count, die: d.die, bonus: d.bonus }, [], critical);
      damageRolls.push(r);
      damage.push({ amount: r.total, type: d.type });
    }
  }

  if (hit && opts.halve?.(damage.reduce((n, d) => n + d.amount, 0))) for (const d of damage) d.amount = Math.floor(d.amount / 2);

  const { applied, before, after } = hit
    ? applyDamage(target, damage)
    : { applied: 0, before: target.hp, after: target.hp };

  return {
    attacker: attacker.id,
    target: target.id,
    attackRoll,
    hit,
    critical,
    damage,
    damageRolls,
    totalDamage: damage.reduce((s, d) => s + d.amount, 0),
    appliedDamage: applied,
    targetHpBefore: before,
    targetHpAfter: after,
  };
}
