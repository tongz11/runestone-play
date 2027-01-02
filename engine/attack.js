// Attack resolution and its expected-value preview (§8.2).
//
// D12: `previewAttack` is the engine's outcome oracle. The AI scores with it and
// the UI shows "68% to hit" from it, so the maths lives here once and nowhere
// else. It is pure -- it consumes no randomness and mutates nothing.
                                    
import { averageDice, averageDie, bestOfTwo, foreseen, luckOdds, lucky, rethrow, rollD20, rollDamage, resolveMode } from './dice.js?v=mye1qhee';
import { atTable } from './reacts.js?v=mye1qhee';
import { spendCharm } from './magic.js?v=mye1qhee';
import { holds } from './traits.js?v=mye1qhee';
import * as C from './conditions.js?v=mye1qhee';
import { acWith, armed, bestType, damageLessOf, defensesTo, hitDice, imageChance, imagesBetween, meanSigned, rollSigned, strikeFlat } from './effects.js?v=mye1qhee';
import { rollSave, saveFailChance } from './saves.js?v=mye1qhee';
                   
                                                                      
                                                       
                    

                                                                 

export const COVER_AC                        = {
  none: 0, half: 2, 'three-quarters': 5, total: Infinity,
};

                                
                
                      
                         
                                                                          
                         
                                                                            
                     
                                                                                            
                  
                                                                                      
                                            
                                                                                                
                
                                                                                                     
                
                                                                                                  
                        
                                                                      
                                     
                                                                             
                       
                                                                     
                     
     
                                                                              
                                                                
    
                                                                               
                                                                              
                                                                              
                                                                          
     
                                                                              
     
                                                                            
                                                                            
                                                                    
                                                                         
                                                                            
     
                     
 

/** Damage a class adds to one hit a turn: what to call it, and the mark that says it is spent. */
                                                             
                                                                                                           
                 

/** Great Weapon Fighting: a 1 or 2 on a two-handed weapon's own dice counts as 3. */
const floorsOf = (c           , p               ) => (c.traits ?? []).flatMap(t => (t.floors && !p.magic && t.floors.arms.some(k => p.kinds?.includes(k)) && holds(c, t) ? [t.floors] : []));
const leastOf = (c           , p               )         => Math.max(p.twoHanded && c.features?.great ? 3 : 1, ...(c.traits ? floorsOf(c, p).map(f => f.least ?? 1) : []));
/** Whether a 1 on the weapon's own dice is thrown again, once. */
const noOnes = (c           , p               )          => Boolean(c.traits && floorsOf(c, p).some(f => f.again));
/** The mean of a die none of whose faces counts for less than `least`. */
const meanOf = (die        , least        )         => averageDie(die) + (least * (least - 1)) / 2 / die;
/** What a hit is made of: the weapon's own dice, then everything on top. */
export const partsOf = (c           , p               , o               )               => {
  const shift = strikeFlat(c, p, Boolean(o.adjacent)) + (o.more ?? 0) - (o.less ?? 0);
  return [...p.damage.map((d, i) => (i || !shift ? d : { ...d, bonus: d.bonus + shift })), ...p.extra, ...hitDice(c, p), ...(o.extra ?? []).filter(x => !x.twice)];
};
const twice = (o               , i        )          => i === 0 && Boolean(o.extra?.some(x => x.twice));

/** An attack that may deal one of several types deals the one that hurts this target most: Empowered Strikes. */
export function settled(p               , target           , c            )                {
  if (c) p = armed(c, p);
  const more = c?.traits?.flatMap(t => (t.turns && holds(c, t) && (t.turns.with === 'unarmed' ? p.unarmed : t.turns.with === 'shape' ? c.shape : !p.unarmed && !p.magic) ? t.turns.types : []));
  if (more?.length) p = { ...p, types: [...(p.types ?? []), ...more] };
  if (!p.types) return p;
  const [own, ...rest] = p.damage;
  return { ...p, damage: [{ ...own, type: bestType([own.type, ...p.types], target) }, ...rest] };
}

/** The ward on whoever is gone for, if the one going for them has to save against it. */
const wardOn = (attacker           , target           )                   =>
  (attacker.id === target.id ? undefined : target.boons?.find(b => b.gives?.warded));
/** Attacking or casting gives up a ward of one's own. */
export const dropWard = (c           )       => { if (c.boons?.some(b => b.gives?.warded)) c.boons = c.boons.filter(b => !b.gives?.warded); };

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

export const averageOf = (d            )         => averageDice(d);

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
  // Boons such as Shield of Faith, and every effect on them (effects.ts).
  return acWith(target) + COVER_AC[cover];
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
  profile = settled(profile, target, attacker);
  const cover = opts.cover ?? 'none';
  const mode = resolveMode(opts.advantage ?? false, opts.disadvantage ?? false);
  const targetAc = effectiveAc(target, cover);

  if (cover === 'total') {
    return { hitChance: 0, critChance: 0, expectedDamage: 0, averageOnHit: 0, targetAc, mode };
  }

  const bonus = profile.toHit
    + (opts.modifiers ?? []).reduce((s, m) => s + m.value, 0)
    + (opts.bonusDice ?? []).reduce((s, d) => s + meanSigned(d), 0);
  const once = d20AtLeast(targetAc - bonus);
  let hitChance = applyMode(once, mode) + luckOdds(attacker, once, mode);
  // Heroic Inspiration throws one die of a miss again: no use when the other die missed as well at Disadvantage.
  if (attacker.inspired) hitChance += once * (mode === 'disadvantage' ? 2 * once * (1 - once) : 1 - hitChance);
  // Seeking Spell does the same after it.
  const found = !profile.seeks || profile.seeks.used ? 0 : once * (mode === 'disadvantage' ? (attacker.inspired ? 3 * once * (1 - once) ** 2 : 2 * once * (1 - once)) : 1 - hitChance);
  hitChance += found;
  let critChance = opts.autoCrit ? hitChance : applyMode((21 - critOn(attacker, profile)) / 20, mode);
  if (found && mode !== 'disadvantage' && !opts.autoCrit) critChance += found * (21 - critOn(attacker, profile)) / 20 / once;

  const packets = partsOf(attacker, profile, opts), least = leastOf(attacker, profile), defenses = defensesTo(target, attacker);
  let averageOnHit = 0;
  let averageOnCrit = 0;
  packets.forEach((d, i) => {
    const mult = damageMultiplier(d.type, defenses), odd = d.rerolls || d.bursts;
    const again = twice(opts, i), own = i < profile.damage.length ? least : 1;
    const ones = own < 2 && i < profile.damage.length && noOnes(attacker, profile) ? d.count * (d.die - 1) / 2 / d.die : 0;
    const dice = ones + (again ? bestOfTwo(d.count, d.die, own) : odd ? averageDice({ ...d, bonus: 0 }) : d.count * meanOf(d.die, own));
    averageOnHit += (dice + d.bonus) * mult;
    averageOnCrit += ((again ? bestOfTwo(2 * d.count, d.die, own) : odd ? averageDice({ ...d, count: 2 * d.count, bonus: 0 }) : 2 * dice) + d.bonus) * mult;
  });

  for (const die of damageLessOf(attacker, !profile.magic)) {
    averageOnHit = Math.max(Math.min(1, averageOnHit), averageOnHit - (die + 1) / 2);
    averageOnCrit = Math.max(Math.min(1, averageOnCrit), averageOnCrit - (die + 1) / 2);
  }

  const ward = wardOn(attacker, target);
  if (ward) {
    const through = 1 - saveFailChance(attacker, ward.gives .warded , ward.dc );
    hitChance *= through;
    critChance *= through;
  }

  const images = imagesBetween(attacker, target);
  if (images) {
    const past = 1 - imageChance(images.gives .images );
    hitChance *= past;
    critChance *= past;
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

/** Takes dice off a damage roll, never leaving a hit that did something with nothing. */
export function weaken(rng     , damage                , dice          )       {
  for (const die of dice) {
    let off = rng.roll(die);
    const total = damage.reduce((n, d) => n + d.amount, 0);
    off = Math.min(off, Math.max(0, total - 1));
    for (const d of damage) { const n = Math.min(off, d.amount); d.amount -= n; off -= n; }
  }
}

/** Takes a number off a damage roll, down to nothing. */
export function shave(damage                , off        )       {
  for (const d of damage) { const n = Math.min(off, d.amount); d.amount -= n; off -= n; }
}

/** Applies damage to a combatant, spending temporary hit points first. `taken` counts those too. */
export function applyDamage(target           , packets                , from            )   
                                                                
  {
  const before = target.hp;
  let applied = 0, taken = 0;
  const defenses = defensesTo(target, from);
  const defers = !target.deferring && packets.some(p => p.amount > 0) ? target.traits?.find(t => t.defers)?.defers : undefined;
  if (defers) { shave(packets, defers.less); target.deferred = (target.deferred ?? 0) + 1; }

  // Resistance, the cantrip: a die off one type of damage, once a turn, before anything halves it.
  const table = atTable();
  let spared                                               = null;
  const ward = table && target.boons?.find(b => b.gives?.less && b.lessAt !== table.turn && packets.some(p => p.type === b.gives .less .type && p.amount > 0));
  if (ward) {
    ward.lessAt = table .turn;
    spared = { packet: packets.find(p => p.type === ward.gives .less .type && p.amount > 0) , off: table .rng.roll(ward.gives .less .die) };
  }

  for (const p of packets) {
    let amount = applyDefenses(p === spared?.packet ? Math.max(0, p.amount - spared.off) : p.amount, p.type, defenses);
    // Petrified halves everything, on top of any resistance (§8.4). The rule
    // was written in conditions.ts and never called from anywhere, so a
    // petrified creature has been taking full damage since it was added.
    amount = Math.floor(amount * C.damageMultiplierFor(target));
    taken += amount;
    const back = amount > 0 ? target.traits?.find(t => t.returns === p.type) : undefined;
    if (back) atTable()?.mirror(target, back.name, amount, p.type);
    const pool = amount > 0 ? target.traits?.find(t => t.ward && holds(target, t))?.ward : undefined, shell = pool && Object.values(target.charms ?? {}).find(x => x.pool === pool);
    if (shell && shell.left) {
      const held = Math.min(shell.left, amount);
      spendCharm(target, shell, held);
      target.shelled = { by: pool , held: (target.shelled?.held ?? 0) + held, left: shell.left };
      amount -= held;
    }
    if (target.temporaryHp > 0) {
      const absorbed = Math.min(target.temporaryHp, amount);
      target.temporaryHp -= absorbed;
      amount -= absorbed;
    }
    applied += amount;
    if (amount > 0 && target.regeneration?.stops.includes(p.type)) target.seared = true;
  }

  // Death Ward: the first fall leaves them on 1, and the ward is gone.
  const warded = before > 0 && applied >= before && target.boons?.find(b => b.gives?.deathWard);
  if (warded) {
    applied = before - 1;
    target.boons = target.boons .filter(b => b !== warded);
  }
  target.hp = Math.max(0, target.hp - applied);
  if (applied > 0 && target.conditions.some(x => x.wakes)) target.conditions = target.conditions.filter(x => !x.wakes);
  if (target.temporaryHp <= 0 && target.boons?.some(b => b.withTemp)) target.boons = target.boons.filter(b => !b.withTemp);
  if (applied > 0 && target.boons?.some(b => b.wakes)) target.boons = target.boons.filter(b => !b.wakes);
  // Any harm breaks a turning (D128).
  if (applied > 0) target.conditions = target.conditions.filter(x => x.spell !== 'Turn Undead');
  return { applied, before, after: target.hp, taken };
}

/** What a hit was made of, for what harm sets off. */
export const rolledHarm = (r                              )                                    => ({ types: r.damage.filter(d => d.amount > 0).map(d => d.type), rolled: true });

/** Rolls and applies one attack. Mutates the target's hit points. */
export function resolveAttack(
  rng     ,
  attacker           ,
  target           ,
  profile               ,
  opts                = {},
)               {
  profile = settled(profile, target, attacker);
  const cover = opts.cover ?? 'none';
  const mode = resolveMode(opts.advantage ?? false, opts.disadvantage ?? false);
  const targetAc = effectiveAc(target, cover);

  dropWard(attacker);
  const ward = wardOn(attacker, target);
  if (ward && !rollSave(rng, attacker, ward.gives .warded , ward.dc ).success) {
    attacker.struckBack = { by: target.id, spell: ward.spell, amount: 0 };
    return {
      attacker: attacker.id, target: target.id, hit: false, critical: false,
      attackRoll: { notation: ward.spell, rolls: [], kept: [], modifiers: [], total: 0, mode },
      damage: [], damageRolls: [], totalDamage: 0, appliedDamage: 0, targetHpBefore: target.hp, targetHpAfter: target.hp,
    };
  }

  const modifiers             = [
    { source: profile.name ?? 'attack', value: profile.toHit },
    ...(opts.modifiers ?? []),
  ];
  for (const die of opts.bonusDice ?? []) {
    modifiers.push(rollSigned(rng, die));
  }
  const ahead = cover === 'total' ? undefined : atTable()?.before(attacker, { kind: 'attack', mode, need: targetAc, bonus: modifiers.reduce((n, m) => n + m.value, 0), target });
  let attackRoll = ahead?.natural ? foreseen(modifiers, ahead.natural) : lucky(rng, attacker, rollD20(rng, modifiers, ahead?.mode ?? mode));

  // A natural 1 always misses and a natural 20 always hits, whatever the AC.
  const lands = (r            )          => cover !== 'total' && !r.fumble && (r.critical || r.total >= targetAc);
  let hit = lands(attackRoll), inspired = false;
  if (!hit && attacker.inspired && cover !== 'total') {
    attacker.inspired = false;
    inspired = true;
    attackRoll = rethrow(rng, attackRoll);
    hit = lands(attackRoll);
  }
  if (!hit && profile.seeks && !profile.seeks.used && cover !== 'total') {
    profile.seeks.used = true;
    attackRoll = rethrow(rng, attackRoll);
    hit = lands(attackRoll);
  }

  // Whoever holds a die or a reaction for this roll has their say first (D129).
  if (cover !== 'total' && atTable()) {
    attackRoll = atTable() .test(attacker, attackRoll, { kind: 'attack', passes: lands, need: targetAc, target, melee: profile.attackType === 'melee' || (profile.attackType !== 'ranged' && Boolean(opts.adjacent)) });
    hit = lands(attackRoll);
  }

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
  // An image takes it in their place, and is gone.
  const fooled = hit ? imagesBetween(attacker, target) : undefined;
  let imaged = false;
  if (fooled) {
    let gone = false;
    for (let i = 0; i < fooled.gives .images ; i++) if (rng.roll(6) >= 3) gone = true;
    if (gone) {
      hit = false;
      imaged = true;
      const images = --fooled.gives .images ;
      if (!images) target.boons = target.boons .filter(b => b !== fooled);
      attacker.struckBack = { by: target.id, spell: fooled.spell, amount: 0, images };
    }
  }
  const critical = hit && (attackRoll.kept[0] >= critOn(attacker, profile) || Boolean(opts.autoCrit));

  const damage                 = [];
  const damageRolls               = [];
  if (hit) {
    for (const [i, d] of partsOf(attacker, profile, opts).entries()) {
      const least = i < profile.damage.length ? leastOf(attacker, profile) : 1;
      let r = rollDamage(rng, d, [], critical, least);
      if (twice(opts, i)) { const other = rollDamage(rng, d, [], critical, least); if (other.total > r.total) r = other; }
      if (least < 2 && i < profile.damage.length && r.rolls.includes(1) && noOnes(attacker, profile)) {
        const rolls = r.rolls.map(n => (n === 1 ? rng.roll(d.die) : n)), sum = (xs          )         => xs.reduce((a, b) => a + b, 0);
        r = { ...r, rolls, kept: rolls, total: r.total - sum(r.rolls) + sum(rolls) };
      }
      const low = i === 0 && opts.rethrows && r.rolls.length ? Math.min(...r.rolls) : 0;
      if (low && low * 2 <= d.die) {
        opts.rethrows ();
        const fresh = Math.max(least, rng.roll(d.die)), rolls = [...r.rolls];
        rolls[rolls.indexOf(low)] = fresh;
        r = { ...r, rolls, total: r.total - low + fresh };
      }
      damageRolls.push(r);
      damage.push({ amount: r.total, type: d.type });
    }
    weaken(rng, damage, damageLessOf(attacker, !profile.magic));
  }

  // Taken off before it is halved.
  if (hit) shave(damage, atTable()?.damage(attacker, target, damage.reduce((n, d) => n + d.amount, 0),
    { types: [...damage].sort((a, b) => b.amount - a.amount).map(d => d.type), ranged: profile.attackType === 'ranged' || !opts.adjacent && profile.attackType !== 'melee', magic: Boolean(profile.magic), parts: damage.map(d => ({ ...d })) }) ?? 0);

  if (hit && opts.halve?.(damage.reduce((n, d) => n + d.amount, 0))) for (const d of damage) d.amount = Math.floor(d.amount / 2);

  const { applied, before, after, taken } = hit
    ? applyDamage(target, damage, attacker)
    : { applied: 0, before: target.hp, after: target.hp, taken: 0 };

  const shield = hit && opts.adjacent && profile.attackType !== 'ranged' && target.boons?.find(b => b.gives?.hurtsBack);
  if (shield) {
    const d = shield.gives .hurtsBack ;
    const back = applyDamage(attacker, [{ amount: rollDamage(rng, { count: d.count, die: d.die, bonus: 0 }).total, type: d.type  }]);
    attacker.struckBack = { by: target.id, spell: shield.spell, amount: back.applied };
  }

  return {
    attacker: attacker.id,
    target: target.id,
    attackRoll,
    hit,
    critical,
    ...(inspired ? { inspired } : {}),
    ...(imaged ? { imaged } : {}),
    damage,
    damageRolls,
    totalDamage: damage.reduce((s, d) => s + d.amount, 0),
    appliedDamage: applied,
    taken,
    targetHpBefore: before,
    targetHpAfter: after,
  };
}
