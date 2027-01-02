// Spells altered as they are cast (D129, 3a): Metamagic. A pack says what each option changes
// and costs (`alters` on a feature); here a spell and the options chosen for it become another
// `SpellData`, with a longer range, a Bonus Action for its casting time or another damage type.
// Whatever reads a spell reads the altered one the same way, so the odds on the card, the
// computer's sums and the cast itself are one answer.
//
// What cannot be said in a spell's own fields is in `altered`: who is spared, who saves at
// Disadvantage, and the dice thrown again. Those last are paid for only when they are used.
import { defensesOf, movesOn, ruleOf } from './effects.js?v=mye0g5ha';
import { damageMultiplier } from './attack.js?v=mye0g5ha';
import { charmOf, spendCharm } from './magic.js?v=mye0g5ha';
                                        
import { asksAttackRoll } from './spell-summary.js?v=mye0g5ha';
import { ABILITY_KEY, areaOf, costFor, dealsItsOwnDamage, gainsTargets, isHealing, isScripted, isSelfCentred, rangeFor, slotsRemaining, spendSlot } from './spells.js?v=mye0g5ha';
                                             
import { holds } from './traits.js?v=mye0g5ha';
                                                                    
import { roundsForDuration } from './zones.js?v=mye0g5ha';

/** One option. Exactly one of the fields in `ALTERS` says what it does. */
                        
               
                                                                                
             
               
                                                      
                
                
                                                                                    
                     
                
              
                                                                    
                
                                                                
                  
                                                                
                                             
                                                 
                   
                                                                             
                 
                                                              
                 
                                          
               
                                              
               
                                
                
                                                              
                       
                                                            
                  
                                                                                               
                 
                                                          
                      
                                                                                           
                
                   
 
export const ALTERS = ['spares', 'farther', 'rerolls', 'lasts', 'hinders', 'quick', 'seeks', 'silent', 'types', 'raises', 'lifts', 'into', 'adds', 'hitDice']         ;

/** What was chosen for one casting, and what became of it. */
                          
              
                  
                 
                  
                 
                
                                                                                                        
                   
                
                                               
                          
                
                                                  
                
                    
                    
 

                                                                     
const onceKey = (x       )         => `alter/${x.name}`;
export const diceUnspent = (c           )         => (c.hitDice ? c.hitDice.total - c.hitDice.spent : 0);
const poolOf = (c           , pool        )                    => Object.values(c.charms ?? {}).find(x => x.pool === pool);
export const pointsLeft = (c           , pool         )         => (pool === undefined ? Infinity : poolOf(c, pool)?.left ?? 0);

/** "Transmuted Spell/fire" is the option, and the type that was picked for it. */
const parted = (name        )                               => { const [a, b] = name.split('/'); return [a, b]; };
/** How many options that do not go with others one spell can have just now. */
export const alterLimit = (c           )         => Math.max(1, ...(c.traits ?? []).filter(t => t.alters && holds(c, t)).map(t => t.alters ));

/** The type its dice deal, where it is one and not picked as it is cast. */
const dealt = (s           )                     => (ruleOf(s.name)?.chooses ? undefined : s.damageTypes?.[0]);

/** Why this option can do nothing for this spell, whatever there is to pay with. Null when it can. */
export function alterFits(c           , s           , x       )                {
  const charm = charmOf(c, s.name), saves = Boolean(s.save) && ABILITY_KEY[String(s.save).toLowerCase()] !== undefined && !s.sure;
  if (s.art || charm?.only || s.castingTime === 'reaction' || movesOn(c, s.name)) return 'only on a spell you cast';
  if ((x.schools && !x.schools.includes(s.school)) || (x.list && !s.classes.includes(x.list))) return 'not on a spell of this kind';
  const harms = dealsItsOwnDamage(s) && !isHealing(s);
  if (x.adds || x.hitDice) return harms ? null : 'rolls no damage';
  if (x.into) return harms && !ruleOf(s.name)?.chooses && openTypes(c, s, x.into).length ? null : 'not a type that can change';
  if (x.lifts) return s.level > 0 && !s.attackRoll && !s.save && !harms ? null : 'makes an attack or asks for a save';
  if (x.spares) return saves && (areaOf(s) && !isSelfCentred(s) || ruleOf(s.name)?.burst) ? null : 'catches no friends';
  if (x.farther) return /^\s*touch/i.test(s.rangeText ?? '') || (s.range ?? 0) >= 5 ? null : 'no range to lengthen';
  if (x.rerolls) return dealsItsOwnDamage(s) && !isHealing(s) ? null : 'rolls no damage';
  if (x.lasts) return /minute|hour|day/i.test(s.duration ?? '') ? null : 'lasts less than a minute';
  if (x.hinders) return saves ? null : 'asks for no save';
  if (x.quick) return s.castingTime === 'action' ? null : 'does not take an action';
  if (x.seeks) return asksAttackRoll(s, c) ? null : 'rolls no attack';
  if (x.silent) return s.components && (s.components.verbal || s.components.somatic || s.components.material) ? null : 'silent already';
  if (x.types) return dealsItsOwnDamage(s) && x.types.includes(dealt(s)              ) ? null : 'not a type that can change';
  if (x.raises) return !isScripted(s) && gainsTargets(s) ? null : 'gains no target from a higher slot';
  return 'does nothing';
}

/** Why it cannot be chosen now, or null. `also` is what else is chosen, itself left out. */
export function alterProblem(c           , s           , x       , turn       , also          = [])                {
  const no = alterFits(c, s, x);
  if (no) return no;
  if (pointsLeft(c, x.pool) < (x.cost ?? 0) + also.reduce((n, y) => n + (y.pool === x.pool ? y.cost ?? 0 : 0), 0)) return `not enough ${x.pool}`;
  if (x.hitDice && !diceUnspent(c)) return 'no Hit Dice left';
  if (x.once && turn?.fired?.includes(onceKey(x))) return 'once a turn';
  if (x.quick && turn?.leveled) return 'a spell with a slot was cast this turn';
  if (x.quick && turn?.bonusUsed) return 'Bonus Action used';
  return !x.beside && also.filter(y => !y.beside && y.of === x.of).length >= alterLimit(c) ? 'one to a spell' : null;
}

/** The type of theirs that is worth more to them: Elemental Affinity. */
export const kinOf = (c           , types           = [])                                            => {
  const all = (c.traits ?? []).filter(x => x.kindles && holds(c, x)), t = (all.find(x => types.includes(x.kindles .type)) ?? all[0])?.kindles;
  return t ? { type: t.type, plus: Math.max(0, c.mods[t.ability]) } : null;
};

/** The spell as these options make it, or why not. `foes` are whom a damage type is picked for: whoever it is aimed at, or all of them. */
export function alterSpell(c           , s           , names                      , turn                  , foes             )                                         {
  if (!names?.length) return { s };
  const by          = [], out            = { ...s, range: rangeFor(s, c) }, a          = { by };
  for (const [name, type] of [...new Set(names)].map(parted)) {
    const x = c.alters?.find(y => y.name === name);
    const why = x ? alterProblem(c, s, x, turn, by) : 'not known';
    if (!x || why) return { problem: `${name} cannot be used on ${s.name}: ${why}` };
    by.push(x);
    if (x.spares) a.spares = x.spares;
    if (x.hinders) a.hinders = true;
    if (x.raises) a.raises = x.raises;
    if (x.lifts) a.lifts = x.lifts;
    if (x.adds) a.adds = (a.adds ?? 0) + x.adds;
    if (x.hitDice) { a.hitDice = Math.min(x.hitDice, diceUnspent(c)); a.adds = (a.adds ?? 0) + Math.floor(a.hitDice * (c.hitDice .die + 1) / 2); }
    if (x.rerolls) a.rerolls = { most: x.rerolls, ...(asksAttackRoll(s, c) ? { once: true          } : {}) };
    if (x.seeks) a.seeks = {};
    if (x.quick) out.castingTime = 'bonus-action';
    if (x.farther) {
      const touch = /^\s*touch/i.test(s.rangeText ?? '');
      out.range = touch ? x.farther.touch : rangeFor(s, c)  * x.farther.times;
      out.rangeText = `${out.range} feet`;
      // A touch from afar is still a melee spell attack.
      if (touch && s.attackRoll) out.melee = true;
    }
    if (x.lasts) {
      a.steady = true;
      out.duration = String(s.duration).replace(/\d+/, n => String(Number(n) * x.lasts )).replace(/\b(minute|hour|day)\b/, '$1s');
      if ((roundsForDuration(out.duration) ?? 0) > 14400) out.duration = '24 hours';
    }
    if (x.silent) {
      a.silent = true;
      const m = s.components , dear = m.consumed || m.cost;
      out.components = { ...m, verbal: false, somatic: false, ...(dear ? {} : { material: false }) };
    }
    if (x.types || x.into) {
      const open = openTypes(c, s, (x.types ?? x.into) );
      if (type && !open.includes(type              )) return { problem: `${name} cannot make it ${type}` };
      out.damageTypes = [type               ?? bestFor(open, foes), ...(x.into ? [] : s.damageTypes.slice(1))];
    }
  }
  return { s: { ...out, altered: a } };
}

const bestFor = (types              , foes             )             => types.reduce((best, t) => (worthOf(t, foes) > worthOf(best, foes) ? t : best), types[0]);
const worthOf = (type            , foes             )         => foes.reduce((n, t) => n + damageMultiplier(type, defensesOf(t)), 0);
/** What its type could become, their own first. */
const openTypes = (c           , s           , types              )               => {
  const kin = kinOf(c)?.type;
  return types.filter(t => t !== dealt(s)).sort((p, q) => Number(q === kin) - Number(p === kin));
};

/**
 * Who is spared, and who saves at Disadvantage, once it is known whom it catches: the friends
 * nearest to falling, and of the enemies the first one picked, or in an area the one with the
 * most hit points. Asked by the board, the computer and the cast with the same list.
 */
export function markTargets(c           , s           , targets             )            {
  const a = s.altered;
  if (!a || a.marked || !(a.spares || a.hinders)) return s;
  const up = targets.filter(t => t.hp > 0), foes = up.filter(t => t.side !== c.side), wide = Boolean(areaOf(s) || ruleOf(s.name)?.burst);
  const spared = a.spares ? up.filter(t => t.side === c.side && t.id !== c.id).sort((x, y) => x.hp - y.hp).slice(0, a.spares).map(t => t.id) : undefined;
  const one = a.hinders ? (wide ? foes.reduce                       ((best, t) => (!best || t.hp > best.hp ? t : best), undefined) : foes[0]) : undefined;
  return { ...s, altered: { ...a, marked: true, ...(spared?.length ? { spared } : {}), ...(one ? { hindered: one.id } : {}) } };
}

/** For whatever goes on asking for saves after the cast: who has it harder, and who need not roll. */
export const marksOf = (s           )                                           => ({
  ...(s.altered?.hindered ? { hindered: s.altered.hindered } : {}), ...(s.altered?.spared ? { spared: s.altered.spared } : {}),
});
/** Dice as they are dealt again on later turns: what was thrown again as it was cast is over. */
export const plainDice = (dice              )               => dice.map(({ rerolls, ...d }) => d);

/** Takes the points, and says so: at once for most, and for what is thrown again only once it was. */
export function payAlters(c           , s           , when                 , turn       )           {
  const a = s.altered;
  if (when === 'now' && turn) for (const x of a?.by ?? []) if (x.once) turn.fired = [...(turn.fired ?? []), onceKey(x)];
  return (a?.by ?? []).filter(x => (when === 'now' ? !x.beside : x.beside && Boolean(x.rerolls ? a .rerolls?.used : a .seeks?.used))).flatMap(x => {
    if (!x.pool) return [`  ${x.name}.`];
    spendCharm(c, poolOf(c, x.pool) , x.cost ?? 1);
    return `  ${x.name}: ${pointsLeft(c, x.pool)} ${x.pool} left.`;
  });
}

/** The options for the card: what each does to this spell, and why one is off. Those that never could are left out. The types that get most out of these foes come first. */
export const altersFor = (c           , s           , turn                  , foes             )                                                                                                                                                               =>
  (c.alters ?? []).filter(x => !alterFits(c, s, x)).map(x => {
    const off = alterProblem(c, s, x, turn);
    return { name: x.name, of: x.of, cost: x.pool ? x.cost ?? 1 : 0, ...(x.pool ? { pool: x.pool, left: pointsLeft(c, x.pool) } : {}), card: x.card, ...(off ? { off } : {}), ...(x.beside ? { beside: true          } : {}), ...(x.raises || x.lifts ? { raises: x.raises ?? x.lifts } : {}), ...(x.types || x.into ? { types: openTypes(c, s, (x.types ?? x.into) ).sort((a, b) => worthOf(b, foes) - worthOf(a, foes)) } : {}) };
  });

/** Whether only an option that makes it a Bonus Action can still pay for it this turn, and which. */
export function hastenedBy(c           , s           , turn                                )               {
  if (!c.alters || !turn.actionUsed || costFor(c, s) !== 'action') return null;
  return c.alters.find(x => x.quick && !alterProblem(c, s, x, turn)) ?? null;
}

// ------------------------------------------------------------- slots for points, and points for slots

/** What a trade between slots and points can be made for now: a slot of each level, and the points it gives or costs. The cheapest first. */
export function slotTrades(c           , s           )                                      {
  if (s.bySlot) return slotsRemaining(c).flatMap((left, i) => (left > 0 ? [{ level: i + 1, points: i + 1 }] : []));
  const charm = charmOf(c, s.name), pool = s.from ?? charm?.pool, left = pool && !(s.from && charm?.left === 0) ? pointsLeft(c, pool) : 0;
  return (s.makes ?? []).filter(([, cost, from]) => (c.level ?? 1) >= from && left >= cost).map(([level, points]) => ({ level, points }));
}

/** Makes the trade: `at` is the slot's level, or left out for the cheapest slot given and the best one made. Says what came of it, or null if it cannot be. */
export function tradeSlot(c           , s           , at         )                {
  const can = slotTrades(c, s), it = at === undefined ? can[s.makes ? can.length - 1 : 0] : can.find(x => x.level === at);
  const pool = poolOf(c, s.recharges ?? s.from ?? charmOf(c, s.name)?.pool ?? '');
  if (!it || !pool) return null;
  if (s.bySlot) {
    spendSlot(c, it.level);
    spendCharm(c, pool, -Math.min(it.points, pool.uses  - pool.left ));
    return `  A level ${it.level} slot becomes ${pool.pool}: ${pool.left} of ${pool.uses}.`;
  }
  spendCharm(c, pool, it.points);
  if (s.from) spendCharm(c, charmOf(c, s.name) , 1);
  // A spent one comes back, or there is one more than there should be until a long rest.
  if ((c.slotsUsed?.[it.level - 1] ?? 0) > 0) c.slotsUsed [it.level - 1]--;
  else {
    c.spellSlots [it.level - 1]++;
    c.madeSlots ??= c.spellSlots .map(() => 0);
    c.madeSlots[it.level - 1]++;
  }
  return `  ${it.points} ${pool.pool} become a level ${it.level} slot: ${pool.left} left.`;
}
