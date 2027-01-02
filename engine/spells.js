// Spellcasting (§8.5): slots, attack and save spells, areas, upcasting,
// cantrip scaling and concentration.
//
// The bundle marks which spells are mechanically resolvable (`auto: true`).
// The rest keep their text and are surfaced as unimplemented (D9) rather than
// silently doing nothing.
                                    
import { parseDice } from './dice.js?v=mye1qhee';
import { spell as lookupSpell, content, spellHere } from './content.js?v=mye1qhee';
import { bestType, damageLessOf, diceFor, effectOf, givesAny, keepsUp, movesOn, ruleOf, stateProblem, typeOf } from './effects.js?v=mye1qhee';
                                                                                                                 
                                                   
import { charmOf, charmReady, insteadOf, numbersFor } from './magic.js?v=mye1qhee';
import { holds } from './traits.js?v=mye1qhee';
import { obscuresFromText } from './zones.js?v=mye1qhee';
import { lentTo, notYet } from './again.js?v=mye1qhee';
import { kinOf, marksOf, slotTrades } from './alters.js?v=mye1qhee';
                                           

                            
              
               
                
                 
                    
                      
                       
                    
                         
                  
                      
                      
                        
                        
                                                             
                             
                                                  
                        
                
                                                                              
                    
                
                    
                     
                      
                                  
                       
                         
    
                              

     
                                                                           
                                                                        
                                                    
     
             
                                                                                    
              
                                                                                            
                                                  
                                                                           
                                       
                                          
                   
               
                                   
                
                                                                
              
                                                                      
                                            
                                                             
                 
                                                           
                   
                                                                    
                
                                                                                                                                            
                                                            
                                                                       
               
                                               
              
                                                          
                
                                                              
                    
                                                                                                          
                     
                
                                                                                                                                    
                                     
                                                                                 
                
                                                                  
               
                                                                                     
                           
                                                                                                                         
               
                                                               
                    
                                                                                            
                 
                                                   
              
                                               
                
                                                                                   
                    
                                                                                                                       
               
                                                                                
                                                  
                     
                    
                                                                                             
                

                                                                                             
                                                                                                                             
                 
              
                                               
                  
                         
                 
                                                                        
                                                                                                                
               
                
                                                      
                 
                                                
               
                                                                                                                              
              
                 
              
 

/** What a spell and its later uses are known by, in the log and on whoever is under it. */
export const castName = (s           )         => s.of ?? s.name;

/** The spellcasting modifier a spell of theirs adds. Somebody with an item and no spellcasting has none. */
export const castingMod = (c           , name        )         =>
  charmOf(c, name)?.lent?.mod ?? charmOf(c, name)?.mod ?? (c.spellSaveDc != null ? c.spellSaveDc - 8 - c.proficiencyBonus : 0);

/** The attack a spell with an attack roll makes. The odds, the computer's sums and the roll all use this. */
export function spellProfile(s           , c           , dice              )                {
  const range = s.melee ? null : rangeFor(s, c);
  return {
    name: castName(s), attackType: range && range > 5 ? 'ranged' : 'melee', toHit: numbersFor(c, s.name).toHit,
    reach: 5, range, longRange: range, damage: dice, extra: [], magic: true,
    ...(s.art || charmOf(c, s.name)?.only ? {} : { own: true          }), ...(s.altered?.seeks ? { seeks: s.altered.seeks } : {}),
  };
}

/** The spell name Turn Undead's conditions carry, which is how they are known when somebody hits the turned. */
export const TURNED = 'Turn Undead';
/** Whether this creature is a kind the spell can touch. */
export const touches = (s           , t           )          => !s.only || typeOf(t) === s.only;

/**
 * Somebody read back from a save, without the powers nothing here knows any more: the pack file they came from was taken off
 * this device, or no longer has them (D133). What is already on them runs its course.
 */
export function withoutGone                              (c   )    {
  const gone = new Set([...(c.spells ?? []), ...(c.cantrips ?? [])].filter(n => !spellHere(n)));
  if (gone.size) {
    c.spells = c.spells?.filter(n => !gone.has(n));
    c.cantrips = c.cantrips?.filter(n => !gone.has(n));
    for (const n of gone) delete c.charms?.[n];
  }
  if (c.triggers?.some(t => t.power && !spellHere(t.power))) c.triggers = c.triggers.filter(t => !t.power || spellHere(t.power));
  for (const b of c.boons ?? []) if (b.lends && !spellHere(b.lends.name)) delete b.lends;
  return c;
}

export const spellData = (name        )            => lookupSpell(name)             ;

/** Why they cannot say it: inside magical silence. */
export const mute = (c           , s           )          =>
  Boolean(s.components?.verbal && !s.art && !charmOf(c, s.name)?.only && givesAny(c, 'silenced') && !hushed(c, s));

/** How their features let them cast it: without a word, and perhaps without a gesture (`Trait.hushes`). */
export const hushed = (c           , s           )                               =>
  c.traits?.find(t => t.hushes && t.hushes.schools.includes(s.school) && (!t.hushes.list || s.classes.includes(t.hushes.list)) && holds(c, t))?.hushes;

/** Why they are in no state to cast it (Rage), or null. What a class or an item does that is no spell is not barred. */
export function tooWild(c           , s           )                {
  const by = s.art ? undefined : c.boons?.find(b => b.gives?.noCasting);
  // What they carry is part of the form, and does nothing until they are themselves again.
  if (c.shape && !s.art && !c.traits?.some(t => t.castsAs?.includes(s.name) && holds(c, t))) return `no spells as a ${c.shape.name}`;
  if (c.shape && c.charms?.[s.name] && !c.charms[s.name].feature) return `not as a ${c.shape.name}`;
  return by ? `no spells during ${by.spell}` : null;
}

/** The spell's range for this caster, where it grows with their level. */
export function rangeFor(s           , c           )                {
  if (s.altered) return s.range;
  const range = (ruleOf(s.name)?.rangeAt ?? []).reduce((range, [level, to]) => ((c.level ?? 1) >= level ? to : range), s.range);
  if (range !== null && s.art && charmOf(c, s.name)?.usedUp) return Math.max(range, ...(c.traits ?? []).map(t => (t.lobs && range > 5 ? t.lobs : 0)));
  return range === null ? null : range + honedFor(s, c).farther;
}

/** What their own features do for this one spell of theirs: Agonizing, Repelling Blast and Eldritch Spear (`Trait.honed`). */
export function honedFor(s           , c           )                                                  {
  const out = { adds: 0, push: 0, farther: 0 };
  if (s.art || s.of || !c.traits || charmOf(c, s.name)?.only) return out;
  for (const t of c.traits) if ((t.honed?.rolls ? s.attackRoll : t.honed?.school === s.school) && (s.range ?? 0) >= 10 && holds(c, t)) out.farther += t.honed .far ?? 0;
  for (const t of c.traits) if (t.honed?.spell === s.name && holds(c, t)) {
    if (t.honed.adds) out.adds += Math.max(0, c.mods[t.honed.adds]);
    out.push = Math.max(out.push, t.honed.push ?? 0);
    out.farther += (t.honed.farther ?? 0) * (c.level ?? 1);
  }
  return out;
}

/** How many attack rolls it makes, each with its own dice, or 0 for a spell that is not made of beams. */
export function beamsOf(s           , castAt         , level = 1)         {
  const b = ruleOf(s.name)?.beams;
  if (!b) return 0;
  return 'at' in b ? b.at.reduce((n, [from, to]) => (level >= from ? to : n), 1) : b.count + (b.perSlot ?? 0) * Math.max(0, (castAt ?? s.level) - s.level);
}

/**
 * What a cast spends, read from the bundle's own `castingTime` rather than
 * guessed per name (stage 3 of the UX integration).
 *
 * Before this, `castScripted` and the main cast path each hard-coded "the
 * action, except Misty Step" -- which quietly mischarged Shield of Faith and
 * Lesser Restoration too, both bonus actions in the 2024 rules. One function
 * so the engine's two cast paths and the UI's cost tag cannot drift apart.
 */
export function spellCost(s           )                                           {
  if (s.castingTime === 'free') return 'free';
  if (s.castingTime === 'reaction') return 'reaction';
  if (s.castingTime === 'bonus-action') return 'bonus';
  return 'action';
}

/** The part of a turn under way that says what can still be paid. */
                                                                                                                     

/** Whether it is a spell of level 1 or higher being cast, and not a power, or something a spell already cast goes on doing. */
export const leveled = (c           , s           )          => !s.art && s.level > 0 && !s.of && !movesOn(c, s.name);
/** After a quickened spell there is no other with a level that turn. */
export const tooFast = (c           , s           , turn        )                => (turn?.hastened && leveled(c, s) ? 'only cantrips after a quickened spell' : null);

/**
 * What a cast spends for this caster. A Thief works an item that takes an
 * action with a Bonus Action, while there is one (D128); a spell cast by Divine
 * Intervention takes the action, whatever it usually takes.
 */
export function costFor(c           , s           , turn        )                               {
  const cost = spellCost(s), charm = charmOf(c, s.name);
  if (givenTo(c, s)) return 'action';
  if (charm?.quick && charmReady(c, s.name)) return charm.quick;
  if (s.name === 'Dispel Magic' && !turn?.bonusUsed && c.traits?.some(t => t.unweaves && holds(c, t))) return 'bonus';
  // Fleet Step: right after another Bonus Action it takes none.
  if (turn?.fleet && c.traits?.some(t => t.chains === s.name)) return 'free';
  return cost === 'action' && c.features?.fast && charm?.only && !charm.feature && !turn?.bonusUsed ? 'bonus' : cost;
}

/**
 * Why a slot cannot buy a use of a pool back just now (Font of Inspiration):
 * nothing is missing from it, or there is no slot to give.
 */
export function rechargeProblem(c           , s           )                {
  if (s.makes) return slotTrades(c, s).length ? null : s.from ? (charmOf(c, s.name)?.left === 0 ? 'used up until a long rest' : `no use of ${s.from} left`) : 'not enough points';
  if (!s.recharges) return null;
  const pool = Object.values(c.charms ?? {}).find(x => x.pool === s.recharges);
  if (s.empty && pool?.left) return `${pool.left} of ${s.recharges} left`;
  if (!pool || pool.left === null || pool.left >= pool.uses ) return `no use of ${s.recharges} is spent`;
  if (s.leastSlot && !slotsRemaining(c).some((n, i) => n > 0 && i + 1 >= s.leastSlot )) return `no slot of level ${s.leastSlot} or higher`;
  return lowestSlotFor(c, 1) === null ? 'no spell slot left' : null;
}

/** Whether Divine Intervention, already called on, is what casts this. */
export const givenTo = (c           , s           )          =>
  Boolean(c.interceding) && !s.art && s.level >= 1 && s.level <= 5 && s.castingTime !== 'reaction' && s.classes.includes('Cleric');

export const knows = (c           , name        )          =>
  [...(c.spells ?? []), ...(c.cantrips ?? [])].some(s => s.toLowerCase() === name.toLowerCase());

/** Slots left at each level; index 0 is level 1. */
export function slotsRemaining(c           )           {
  const total = c.spellSlots ?? [];
  const used = c.slotsUsed ?? [];
  return total.map((n, i) => n - (used[i] ?? 0));
}

export function hasSlot(c           , level        )          {
  if (level === 0) return true;                       // cantrips are free
  return slotsRemaining(c).slice(level - 1).some(n => n > 0);
}

/** Lowest slot that can cast a spell of this level, or null. */
export function lowestSlotFor(c           , level        )                {
  if (level === 0) return 0;
  const left = slotsRemaining(c);
  for (let i = level - 1; i < left.length; i++) if (left[i] > 0) return i + 1;
  return null;
}

export function spendSlot(c           , level        )          {
  if (level === 0) return true;
  c.slotsUsed ??= (c.spellSlots ?? []).map(() => 0);
  if ((c.slotsUsed[level - 1] ?? 0) >= (c.spellSlots?.[level - 1] ?? 0)) return false;
  c.slotsUsed[level - 1] = (c.slotsUsed[level - 1] ?? 0) + 1;
  return true;
}

export function restoreAllSlots(c           )       {
  if (c.madeSlots) c.spellSlots = c.spellSlots .map((n, i) => n - (c.madeSlots [i] ?? 0));
  delete c.madeSlots;
  c.slotsUsed = (c.spellSlots ?? []).map(() => 0);
}

/** "dexterity" -> 'dex', for a save both the resolution path and a summary can read the same way. */
export const ABILITY_KEY                          = {
  strength: 'str', dexterity: 'dex', constitution: 'con',
  intelligence: 'int', wisdom: 'wis', charisma: 'cha',
};

/**
 * 2024 cantrip scaling: the damage die count steps up at levels 5, 11 and 17.
 * The bundle stores the level 1 dice, so scale them here.
 */
export function cantripMultiplier(level        )         {
  if (level >= 17) return 4;
  if (level >= 11) return 3;
  if (level >= 5) return 2;
  return 1;
}

const COUNT_WORDS                         = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/**
 * Magic Missile's darts. The bundle prints one dart's damage, so the number of
 * darts (three, and one more a slot level) is read from the text. They all go
 * to one creature here, which the rules allow.
 */
function dartsFor(s           , castAt        )         {
  const text = Array.isArray(s.description) ? s.description.join(' ') : String(s.description ?? '');
  const m = text.match(/\bYou create (\w+) [\w ]*\bdarts\b/i);
  if (!m) return 1;
  const more = /\bone more dart for each (?:spell )?slot level above/i.test(s.higherLevel ?? '');
  return (COUNT_WORDS[m[1].toLowerCase()] ?? 1) + (more ? Math.max(0, castAt - s.level) : 0);
}

/** Damage dice for a spell at a given slot level, including cantrip scaling. */
export function damageFor(s           , castAt        , casterLevel        )               {
  let notation = s.damage;
  if (!notation) return [];

  if (s.level === 0) {
    const base = parseDice(notation);
    // More beams, and not more dice in one.
    const mult = ruleOf(s.name)?.beams ? 1 : cantripMultiplier(casterLevel);
    return [{
      count: base.count * mult, die: base.die, bonus: base.bonus,
      type: (s.damageTypes[0] ?? 'force')              ,
    }];
  }

  // Upcasting: the bundle lists the dice for each higher slot.
  if (castAt > s.level && !ruleOf(s.name)?.sameDice) {
    const hit = s.upcast.find(u => u.at === `slot_level_${castAt}`);
    if (hit?.damage) notation = hit.damage;
  }
  const d = parseDice(notation), darts = dartsFor(s, castAt);
  return [{ count: d.count * darts, die: d.die, bonus: d.bonus * darts, type: (s.damageTypes[0] ?? 'force')               }];
}

/** The same for one caster: with what their class adds to one damage roll (D128), or to its own powers' dice. */
export function damageOf(s           , castAt        , c           )               {
  const charm = charmOf(c, s.name), lent = charm?.lent, times = charm?.times ?? 1, more = addedBy(s, c) + honedFor(s, c).adds + (s.altered?.adds ?? 0) + (s.boost ?? 0) + (s.addsMod ? castingMod(c, s.name) : 0);
  const dice = damageFor(s, lent && s.level ? lent.castAt : castAt, c.level ?? 1).map(d => (lent?.type ? { ...d, type: lent.type } : s.brought && charm?.die ? { ...d, die: charm.die } : d));
  const floor = s.art ? [] : (c.traits ?? []).filter(t => t.least && holds(c, t)).map(t => t.least );
  const leastOf = (type            )                     => { const it = floor.find(x => x.type === type); return it ? { least: it.die } : {}; };
  const again = s.altered?.rerolls, bursts = ruleOf(s.name)?.bursts ? castingMod(c, s.name) : 0;
  return times === 1 && !more && !again && !bursts && !floor.length ? dice : dice.map((d, i) => ({ ...d, ...leastOf(d.type), count: d.count * times, bonus: d.bonus + (i ? 0 : more), ...(again ? { rerolls: again } : {}), ...(bursts > 0 ? { bursts } : {}) }));
}

/** The dice of a spell whose type is picked as it is cast, for this target: the type that gets most out of them, their own (Elemental Affinity) before one no better. */
export function typedFor(s           , c           , dice              , t           , first = true)               {
  const types = ruleOf(s.name)?.chooses;
  if (!types) return dice;
  const kin = s.of || charmOf(c, s.name)?.only ? null : kinOf(c, types), best = bestType(types, t);
  const own = kin && types.includes(kin.type) && bestType([kin.type, best], t) === kin.type;
  const type = own ? kin.type : best, least = s.art ? 0 : Math.max(0, ...(c.traits ?? []).map(x => (x.least?.type === type && holds(c, x) ? x.least.die : 0)));
  return dice.map((d, i) => ({ ...d, type, ...(least ? { least } : {}), bonus: d.bonus + (own && first && !i ? kin.plus : 0) }));
}

function addedBy(s           , c           )         {
  const f = c.features, charm = charmOf(c, s.name);
  if (s.of) return 0;
  if (s.brought && s.art) return charm?.plus ?? 0;
  if (s.art) return charm?.feature && charm.mod === undefined && s.save && s.damage && !s.mends ? Math.max(0, c.mods.wis) : 0;   // Divine Spark
  if (charm?.only) return 0;
  // Not where it lies on the ground and burns turn after turn: it is for one damage roll.
  const kin = kinOf(c, s.damageTypes);
  if (kin && s.damageTypes.includes(kin.type) && !ruleOf(s.name)?.chooses && !ruleOf(s.name)?.zone) return kin.plus;
  if (f?.empowers && s.school === 'Evocation' && s.classes.includes('Wizard')) return Math.max(0, c.mods.int);
  return f?.fervent && s.level === 0 && s.classes.includes(c.identity?.class ?? '') ? Math.max(0, c.mods.wis) : 0;
}

/**
 * Open5e stores healing dice in the same `damage_roll` field as damage, so a
 * Cure Wounds looks identical to a damage spell until you read the text.
 */
export function isHealing(s           )          {
  if (s.heals === false) return false;
  if (s.brought) return true;
  const text = Array.isArray(s.description) ? s.description.join(' ') : String(s.description ?? '');
  // Not Chill Touch's "it can't regain Hit Points".
  return /(?<!(?:can't|cannot|can’t) )\bregains?\b[^.]*\bHit Points\b/i.test(text);
}

/** Healing dice plus the caster's spellcasting modifier, as the spells print it. */
export function healingFor(s           , castAt        , caster           )               {
  const dice = damageFor(s, castAt, caster.level ?? 1);
  if (!dice.length) return [];
  const text = Array.isArray(s.description) ? s.description.join(' ') : String(s.description ?? '');
  const addsMod = s.addsMod || /spellcasting ability modifier/i.test(text);
  // Somebody with no spellcasting of their own, healing with an item, adds nothing.
  const charm = charmOf(caster, s.name);
  const mod = !addsMod ? 0 : charm?.mod ?? (caster.spellSaveDc != null ? caster.spellSaveDc - 8 - caster.proficiencyBonus : 0);
  return [{ ...dice[0], ...(s.art && charm?.die ? { die: charm.die } : {}), count: dice[0].count * (charm?.times ?? 1), bonus: dice[0].bonus + mod + (charm?.plus ?? 0) }];
}

/**
 * How many creatures a spell may pick, at a given cast level.
 *
 * Bless used to be stuck at one target forever: the base count read the
 * description's own "up to three creatures" correctly, but nothing scaled it
 * when cast at a higher slot, and the raw bundle's per-level `upcast[].targets`
 * cannot be trusted for this -- it is Open5e's `casting_options`, unrelated to
 * the "one additional creature" text and off by exactly the base count for
 * Bless (2 at slot level 2, not 4). The printed rule -- "you can target/affect
 * one additional creature for each spell slot level above N" -- is consistent
 * enough across the bundle (18 spells) to read directly instead, the same way
 * `boonFor` and `isHealing` read their own rules from the text. Hold Person says
 * "Humanoid" there and means the same.
 */
export const gainsTargets = (s           )         => Number((s.higherLevel ?? '').match(/\b(?:target|affect) one additional (?:creature|humanoid) for each (?:spell )?slot level above (\d+)/i)?.[1] ?? 0);

export function targetCountFor(s           , castAt         , caster            )         {
  if (s.perMod) return caster ? Math.max(1, castingMod(caster, s.name)) : 1;
  const beams = beamsOf(s, castAt, caster?.level);
  if (beams) return beams;
  const text = Array.isArray(s.description) ? s.description.join(' ') : String(s.description ?? '');
  const m = text.match(/\bUp to (one|two|three|four|five|six|\d+) creatures\b/i);
  const words                         = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const base = effectOf(s.name)?.targets ?? (m && !s.brought ? (words[m[1].toLowerCase()] ?? Number(m[1]) ?? 1) : (s.targetCount ?? 1));

  const from = gainsTargets(s);
  if (from && castAt != null) {
    const above = from - (s.altered?.raises ?? 0);
    if (castAt > above) return base + (castAt - above);
  }
  return base;
}

/**
 * What a player must click to cast this: an ally, an enemy, either, a point,
 * or nothing (self). Read once here so `castable()` and the engine's own
 * target validation in `doCast` cannot drift apart -- they used to be two
 * copies of the same ternary.
 *
 * The boon test comes *before* the attack-roll test on purpose: Open5e flags
 * Bless as an attack roll (see `boonFor`), so asking about rolls first sends
 * every buff hunting for an enemy.
 */
export function needsTargetFor(s           , caster           )                                                 {
  const area = areaOf(s);
  if (area) return area.shape === 'emanation' ? 'self' : 'point';
  const fx = effectOf(s.name);
  if (fx) return fx.to === 'foe' ? 'creature' : fx.to === 'either' ? 'any' : fx.to;
  // Its range is Self, but what the player picks is the square to land on.
  if (ruleOf(s.name)?.teleports || ruleOf(s.name)?.wall || ruleOf(s.name)?.calls) return 'point';
  if (/^\s*self\b/i.test(s.rangeText ?? '')) return 'self';
  if (isHealing(s)) return 'ally';
  if (boonFor(s, caster)) return 'ally';
  if (s.attackRoll || s.save || dealsItsOwnDamage(s)) return 'creature';
  return 'any';
}

/**
 * Buff spells. Open5e stores Bless's 1d4 in `damage_roll` and even flags it as
 * an attack roll, so without this a Bless would resolve as an attack that
 * "misses" its own ally. Recognised from the printed text instead.
 */
export function boonFor(s           , caster           )              {
  // What effects.json describes is cast from there, whatever its words look like (D129).
  if (s.brought || ruleOf(s.name)) return null;
  const text = Array.isArray(s.description) ? s.description.join(' ') : String(s.description ?? '');
  if (isHealing(s)) return null;

  // "+2 bonus to AC" and similar.
  const ac = text.match(/\+\s*(\d+)\s*bonus to (?:its |their |your )?(?:AC|Armor Class)/i);
  if (ac) {
    return { spell: s.name, source: caster.id, flat: Number(ac[1]), appliesTo: ['ac'] };
  }

  // "that creature can jump up to 30 feet by spending 10 feet of movement" (Jump).
  const leap = text.match(/\bjump up to (\d+) feet by spending (\d+) feet/i);
  if (leap) return { spell: s.name, source: caster.id, leap: { feet: Number(leap[1]), cost: Number(leap[2]) }, appliesTo: [] };

  // "the target adds 1d4 to the attack roll or save" (Bless, Guidance).
  //
  // This has to be read tightly. Merely finding a die somewhere near the words
  // "roll" and "attack" matched a third of the bundle, including spells that do
  // the opposite: Bane tells its targets to *subtract* 1d4, and used to hand
  // them a bonus instead. So the die must be explicitly added to a named d20
  // roll, within one sentence, and anything phrased as a penalty is refused.
  //
  // No \b before the d: in "1d4" the d follows a digit, so a word boundary
  // never matches there.
  const added = text.match(
    /[^.]*\badds?\b[^.]{0,40}?\b\d*d(\d+)\b[^.]{0,80}?\bto\b[^.]*?(attack roll|saving throw|ability check)[^.]*\./i,
  );
  if (!added) return null;

  const sentence = added[0];
  if (/\bsubtracts?\b|\bpenalt(y|ies)\b|\breduces?\b|\bminus\b/i.test(sentence)) return null;

  // Read what it applies to from the sentence that grants it, not the whole
  // spell -- most descriptions mention every kind of roll somewhere.
  const appliesTo                    = [];
  if (/attack roll/i.test(sentence)) appliesTo.push('attack');
  if (/saving throw|\bor save\b/i.test(sentence)) appliesTo.push('save');
  if (/ability check/i.test(sentence)) appliesTo.push('check');
  if (!appliesTo.length) return null;

  return { spell: s.name, source: caster.id, die: Number(added[1]), appliesTo };
}

/** Boon dice that apply to a kind of roll, for the resolution path. */
export function boonDice(c           , kind                             )           {
  return diceFor(c, kind);
}

/** Flat AC from boons, added on top of the printed armour class. */
export function boonAc(c           )         {
  return (c.boons ?? []).filter(b => b.appliesTo.includes('ac')).reduce((s, b) => s + (b.flat ?? 0), 0);
}

export function removeBoons(target           , spell        , source         )       {
  target.boons = (target.boons ?? []).filter(b => b.spell !== spell || (source !== undefined && b.source !== source));
}

/**
 * "in a 15-foot Emanation" -- the 2024 keyword for an aura centred on the
 * caster. Only Emanation counts: a "20-foot radius" in one of these spells is
 * always the Bright Light it sheds, never an area of effect.
 */
const EMANATION = /\b(\d+)\s*-?\s*foot\s+Emanation\b/i;

export function areaOf(s           )              {
  const marked = ruleOf(s.moves ? castName(s) : s.name)?.zone?.area;
  if (marked) return marked;
  if (!s.shape) {
    // The source records cones, cubes and lines but drops Emanation entirely,
    // so every aura spell arrives shapeless -- Spirit Guardians came through
    // with no area at all and was asking for a single enemy to hit. Read the
    // shape back out of the text (D27).
    const m = s.brought ? null : EMANATION.exec(textOf(s));
    return m ? { shape: 'emanation', size: Number(m[1]) } : null;
  }
  const shape = s.shape.type.toLowerCase();
  if (shape === 'line') return { shape: 'line', length: s.shape.size, width: 5 };
  return { shape: shape                 , size: s.shape.size };
}

/**
 * Whether the area is fixed to the caster rather than aimed somewhere.
 *
 * An Emanation surrounds you and moves with you, so there is nothing to click:
 * a cone or a cube with Self range still needs a direction, but an aura does
 * not.
 */
export function isSelfCentred(s           )          {
  return areaOf(s)?.shape === 'emanation';
}

export function saveEffectFor(
  s           ,
  caster           ,
  castAt        ,
)                    {
  if (s.sure) {
    return { ability: 'con', dc: 0, sure: true, damage: dealsItsOwnDamage(s) ? s.brought ? damageOf(s, castAt, caster) : damageFor(s, castAt, caster.level ?? 1) : [], onSuccess: 'none', conditions: conditionsFromText(s), source: caster.id, spell: s.name };
  }
  // A spell that bursts after its attack asks the save of the burst, not of the target first.
  if (!s.save || ruleOf(s.name)?.burst) return null;
  // Sear Undead: whoever fails against Turn Undead burns as well, and stays turned.
  const sear = s.name === TURNED && caster.features?.sears ? [{ count: Math.max(1, caster.mods.wis), die: 8, bonus: 0, type: 'radiant'               }] : [];
  return {
    ability: ABILITY_KEY[s.save.toLowerCase()] ?? 'dex',
    dc: numbersFor(caster, s.name).dc,
    damage: dealsItsOwnDamage(s) ? damageOf(s, castAt, caster) : sear,
    onSuccess: halvesOnSuccess(s) ? 'half' : 'none',
    conditions: conditionsFromText(s),
    source: caster.id,
    spell: castName(s),
    sourceType: typeOf(caster),
    less: damageLessOf(caster, false),
    ...(ruleOf(s.name)?.eased ? { eased: true          } : {}),
    ...marksOf(s),
  };
}

// ---------------------------------------------------- whose damage is it? (D27)
/*
 * `damage_roll` in the bundle is the first damage-looking expression Open5e
 * found in a spell's text, which is often not the spell's own damage at all.
 * Web carries `2d4 fire` from its flammable-webs clause -- "Any 5-foot Cube of
 * webs exposed to fire burns away... dealing 2d4 Fire damage" -- and so used to
 * burn everyone it caught. Bane carries the `1d4` it tells targets to subtract
 * from their rolls. Teleport carries `1d100`, the outcome table.
 *
 * The bundle is a faithful record of its source (D8), so the reading happens
 * here: a spell's damage is its own when the text ties that roll to the spell's
 * own saving throw or attack, or when the spell needs neither and simply deals
 * it. Of the 119 spells carrying a damage roll, 88 pass and 31 do not.
 */

                           
                 
                                                                               
                                      
                                                                     
                                                          

const SAVE_OUTCOME = /fail(s|ed|ure)?\b|saving throw,? or|on a successful save|Success:|Failure:/i;
const HIT = /\bon a hit\b|\bhits?\b[^.]*\btakes?\b|automatically hits/i;
const HALF_ON_SAVE = /half as much damage|half the damage|half damage/i;

const textOf = (s           )         =>
  (Array.isArray(s.description) ? s.description.join(' ') : String(s.description ?? ''));

/** The printed dice, as a pattern tolerant of the spacing the text uses. */
function diceRe(notation        )                {
  const m = String(notation).match(/(\d+)\s*d\s*(\d+)(?:\s*\+\s*(\d+))?/i);
  if (!m) return null;
  const tail = m[3] ? String.raw`(\s*\+\s*` + m[3] + ')?' : '';
  return new RegExp(String.raw`\b` + m[1] + String.raw`\s*d\s*` + m[2] + String.raw`\b` + tail, 'i');
}

/** Whether a roll is called damage, which the text puts on either side of it. */
function readsAsDamage(sentence        , re        )          {
  const at = sentence.search(re);
  if (at < 0) return false;
  // "takes 8d6 Fire damage", and also "takes Force damage equal to 4d12".
  return /\bdamage\b/i.test(sentence.slice(at, at + 70))
    || /\bdamage\b[^.]{0,30}equal to\s*$/i.test(sentence.slice(Math.max(0, at - 70), at));
}

const verdicts = new Map                       ();

export function spellDamageVerdict(s           )                {
  if (s.deals) return { own: true };
  const cached = verdicts.get(s.name);
  if (cached) return cached;

  const decide = ()                => {
    if (!s.damage) return { own: false, kind: 'not-damage' };
    const re = diceRe(s.damage);
    if (!re) return { own: false, kind: 'not-damage' };

    const mentions = textOf(s).split(/(?<=[.:])\s+/).filter(x => re.test(x));
    if (!mentions.length) return { own: false, kind: 'not-damage' };

    for (const sentence of mentions) {
      if (!readsAsDamage(sentence, re)) continue;
      if (s.save && SAVE_OUTCOME.test(sentence)) return { own: true };
      if (s.attackRoll && HIT.test(sentence)) return { own: true };
      if (!s.save && !s.attackRoll) return { own: true };
    }

    const asDamage = mentions.find(x => readsAsDamage(x, re));
    return asDamage
      ? { own: false, kind: 'conditional', sentence: asDamage.trim() }
      : { own: false, kind: 'not-damage' };
  };

  const v = decide();
  verdicts.set(s.name, v);
  return v;
}

export const dealsItsOwnDamage = (s           )          => spellDamageVerdict(s).own;

/**
 * Whether a successful save halves the damage or avoids it outright.
 *
 * Treating every save spell as save-for-half was its own bug: "must succeed on
 * a Dexterity saving throw or take 1d8 Radiant damage" gives a successful
 * target nothing, and a Disintegrate that still lands 35 on a save it made is
 * badly wrong. Only 44 of the 57 damaging save spells say a success halves it.
 */
export function halvesOnSuccess(s           )          {
  return dealsItsOwnDamage(s) && (s.brought ? Boolean(s.half) : HALF_ON_SAVE.test(textOf(s)));
}

/**
 * Whether casting this would actually do anything.
 *
 * `auto` in the bundle means "has a save, an attack or a damage roll", which is
 * not the same as "the engine can resolve it". Once damage that is not the
 * spell's own is discounted, a Slow or a Counterspell is left with a saving
 * throw and no consequence to attach to it -- rolling that save and reporting
 * the result would read as if the spell had worked. D9 says show the gap, so
 * these are refused up front with the slot intact.
 */
/**
 * Spells this build resolves with code rather than from their numbers (D54).
 *
 * The bundle's `auto` flag means "has an attack roll, a save or damage", which
 * is not the same question as "can the engine do anything with it". Shield,
 * Misty Step, Counterspell and the rest have none of those three and were
 * therefore refused -- which greyed out 11 of the party's 28 spells, including
 * most of what makes a wizard a wizard.
 *
 * A name is on this list only when `castScripted` actually implements it, and a
 * test asserts the two agree. That keeps the honesty D9 asks for: a spell is
 * either implemented or it says plainly that it is not.
 */
export const SCRIPTED_SPELLS                      = new Set([
  'Shield', 'Counterspell',                       // reactions
  'Misty Step',                                   // movement
  'Shield of Faith', 'Aid',                       // buffs
  'Lesser Restoration', 'Revivify',               // repair
  'Light', 'Mage Hand', 'Prestidigitation',       // utility with no combat effect
]);

export const isScripted = (s           )          => SCRIPTED_SPELLS.has(s.name);

/** "is pushed 10 feet away from you" on a failed save: Thunderwave and Gust of Wind. */
export function pushOf(s           )                                                  {
  if (s.push) return s.push;
  const m = s.save && !s.brought ? /\bpushed (\d+) feet away from you\b/i.exec(textOf(s)) : null;
  return m ? { feet: Number(m[1]), from: 'you' } : null;
}

/** Whether casting it does anything in this build. The bundle's `auto` means a roll or damage; the rest is ours. */
export const playable = (s           , c           )          =>
  Boolean(s.auto || isScripted(s) || ruleOf(s.name) || boonFor(s, c)?.leap || obscures(s));

/** Leaves a cloud nobody sees through, on a patch of ground. */
export const obscures = (s           )          => Boolean(areaOf(s)) && Boolean(ruleOf(s.name)?.zone?.obscures || (!s.brought && obscuresFromText(textOf(s))));

export function hasResolvableEffect(s           , caster           )          {
  return isScripted(s) || Boolean(ruleOf(s.name))
    || Boolean(pushOf(s) || s.bids || s.swaps || s.swings || s.surges || s.acts || s.preserves || s.intercedes || s.recharges || s.makes || s.shapes || obscures(s))
    // A healing match is only resolvable when there is a die to roll. Beacon
    // of Hope reads as healing ("regains the maximum number of Hit Points
    // possible from any healing") but carries no damage/healing notation of
    // its own -- `s.damage` is "" -- so `healingFor` always returns no dice
    // and casting it used to silently do nothing while `castable()` reported
    // it as supported (D79).
    || (isHealing(s) && Boolean(s.damage))
    || dealsItsOwnDamage(s)
    || conditionsFromText(s).length > 0
    || Boolean(boonFor(s, caster));
}

// Conditions are prose in the SRD text, so recognise the common ones rather
// than leaving every control spell inert. Anything unrecognised is left alone.
const CONDITION_WORDS = [
  'blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated',
  'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained',
  'stunned', 'unconscious',
]         ;

/**
 * Language that inflicts a condition, and language that does the opposite.
 *
 * Spotting the word alone was not enough. Calm Emotions grants "Immunity to the
 * Charmed and Frightened conditions" and used to charm the whole party; Freedom
 * of Movement, which lets you escape a grapple, grappled everyone; Heal, which
 * "ends the Blinded, Deafened, and Poisoned conditions", blinded the ally it
 * healed. The earlier guard looked for "ends ... condition" and missed every
 * one of them, because the text says "conditions" and `\bcondition\b` will not
 * match the plural.
 *
 * Inflicting text is strikingly consistent -- "or have the Restrained
 * condition", "or it has the Blinded ... condition" -- so read a window either
 * side of the word rather than the whole spell.
 */
const INFLICTS = /\b(has|have|gains?|gaining|is|are|becomes?|suffers?|inflicts?|imposes?)\b/i;
const SPARES = new RegExp(
  ['immunity to', 'immune to', "can't be", 'cannot be', 'ends? the', 'remove[sd]?',
    'removing', 'protect(s|ed|ion)?', 'suppress(es|ed)?', 'no longer', 'escape',
    'freed? from', 'prevents?', "isn't", 'is not', "doesn't", 'instead of',
    'ignores?', 'immune', '\\bnor\\b', 'neither',
  ].join('|'), 'i');

/**
 * Which condition a spell inflicts.
 *
 * Read the same way as its damage: a condition is the spell's own only when the
 * text ties it to the spell's own saving throw. That single rule does the work
 * of a pile of special cases -- Freedom of Movement's "nor cause the target to
 * have the Paralyzed ... conditions", Mass Heal's "have the Blinded ...
 * conditions removed", Haste's "when the spell ends, the target is
 * Incapacitated", See Invisibility's "creatures that have the Invisible
 * condition" -- none of which sits anywhere near a save outcome.
 *
 * It is deliberately strict. A spell with no saving throw infers no condition
 * at all, because there is nothing in the structure to anchor the reading to
 * and guessing lands the mistake on an ally: Calm Emotions used to charm the
 * whole party, Heal used to blind the person it healed.
 */
export function conditionsFromText(s           )                                                     {
  // What stands on the board for it is only moved.
  if (s.moves) return [];
  if (s.inflicts) return [s.inflicts.name, s.inflicts.also].filter(n => n !== undefined).map(name => ({ name, until: 'rounds'         , rounds: s.inflicts .rounds }));
  // Open5e gives description as a string; the PHB parser gives an array.
  const text = Array.isArray(s.description) ? s.description.join(' ') : String(s.description ?? '');
  if (!s.save || s.brought) return [];
  const found                  = [];

  for (const word of CONDITION_WORDS) {
    // Every mention, not just the first: a spell often names a condition once
    // while protecting against it and again somewhere harmless.
    const re = new RegExp(`\\b${word}\\b`, 'gi');
    let m                        ;
    while ((m = re.exec(text)) !== null) {
      const at = m.index;
      const before = text.slice(Math.max(0, at - 130), at);
      const after = text.slice(at, at + 90);
      // A spell that cures, prevents or grants immunity to a condition must
      // never inflict it -- that mistake lands on an ally.
      // "...conditions removed", "...condition, that condition ends" -- the
      // removal has to attach to the condition itself. Matching any nearby
      // "end" would swallow "at the end of each of its turns", which is how
      // half the control spells describe repeating their save.
      const cured = /\bconditions?\s*,?\s*(that condition\s+)?(is |are )?(removed|ends?)\b/i;
      if (SPARES.test(before) || cured.test(after)) continue;
      if (!INFLICTS.test(text.slice(Math.max(0, at - 70), at))) continue;
      // The save is what makes it this spell's doing rather than a mention.
      if (!SAVE_OUTCOME.test(before)) continue;
      found.push({ name: word });
      break;
    }
  }
  return found.slice(0, 1);
}

                                
                    
                       
               
                
                 
                 
                
                         
                       
                    
                                                              
                    
                                                                                  
                        
                                                                             
                                                                                                                                                                                              
                                                                                    
                                                 
                                                                                    
                      
                                                                        
                   
                                                                         
                     
                  
 

/** Everything this creature could cast right now, with why not when it cannot. */
export function castable(c           , turn        )                  {
  const out                  = [];
  // While a god is listening, every Cleric spell up to level 5 is there for the asking.
  const names = [...new Set([...(c.cantrips ?? []), ...(c.spells ?? []), ...lentTo(c), ...(c.interceding ? content().spells.filter((s           ) => givenTo(c, s)).map((s           ) => s.name) : [])])];

  for (const name of names) {
    let s           ;
    try { s = spellData(name); } catch { continue; }

    // Monsters have no slots: a spell is either at will or rationed per day
    // (D56). An absent entry in `spellUses` means at will, so availability is a
    // different question from a slot, and `castAt` is the spell's own level.
    const rationed = Boolean(c.spellUses) && name in c.spellUses ;
    // An item casts at the spell's own level, before any slot is touched (D102).
    const charm = charmOf(c, s.name), byItem = charmReady(c, s.name), given = givenTo(c, s);
    const slot = given || c.spellUses || byItem || charm?.only || movesOn(c, s.name) ? null : lowestSlotFor(c, s.level);
    const moving = movesOn(c, s.name);
    const unavailable = moving ? undefined : mute(c, s) ? 'no sound here (Silence)' : tooWild(c, s) ?? stateProblem(c, s.name) ?? rechargeProblem(c, s) ?? notYet(s, turn, c) ?? tooFast(c, s, turn) ?? (given || keepsUp(c, s.name) ? undefined : c.spellUses
      ? (rationed && c.spellUses [name] <= 0 ? 'no casts left today' : undefined)
      : byItem ? undefined
        : charm?.only ? charm.feature ? 'used up until a rest' : `${charm.item} is ${charm.usedUp ? 'used up' : 'spent until you are home again'}`
          : (slot === null ? 'no spell slot left' : undefined));
    const area = areaOf(s);
    const cost = costFor(c, s, turn);
    const supported = hasResolvableEffect(s, c);
    // Going back is only for somebody who is something else.
    if (s.shapes === 'own' && !c.shape) continue;
    // Of the borrowed ones, only what this build can carry out.
    if (given && !(playable(s, c) && supported)) continue;
    const trade = s.bySlot || s.makes ? slotTrades(c, s) : [];
    const castAt = trade.length ? trade[s.makes ? trade.length - 1 : 0].level : c.spellUses ? s.level : (slot ?? s.level);
    out.push({
      name: s.name,
      level: s.level,
      school: s.school,
      castAt,
      ...(charm ? { item: { name: charm.item, left: charm.left, uses: charm.uses, only: charm.only, ...(charm.feature ? { feature: true } : {}), ...(charm.pool ? { pool: charm.pool } : {}), ...(charm.lent ? { lent: true          } : {}), ...(insteadOf(c, charm) ? { pays: `${charm.instead .cost} ${charm.instead .pool}` } : {}) } } : {}),
      ...(moving ? { moving: true } : {}),
      auto: s.auto,
      concentration: s.concentration,
      range: rangeFor(s, c),
      rangeText: s.rangeText,
      cost,
      castingTime: s.castingTime,
      supported,
      // What the player has to click. Decided by the spell's *range* rather
      // than by whether it happens to roll: the old fallback treated anything
      // with no attack roll and no save as self-cast, which made 112 spells
      // fire on the caster -- Magic Missile among them, and Guidance, which
      // has a range of Touch and is meant for somebody else.
      //
      // An Emanation is still centred on the caster, so there is nothing to
      // click; a spell whose range literally reads "Self" is the only other
      // one that needs no target.
      //
      // Anything left over cannot hurt anyone -- no roll, no save, no healing,
      // no boon -- so it is not restricted to one side. That is 'any'.
      needsTarget: charm?.only && charm.self ? 'self' : needsTargetFor(s, c),
      area,
      selfCentred: area?.shape === 'emanation',
      healing: isHealing(s),
      // At the *currently offered* slot; the UI re-asks (`/api/spell-preview`
      // carries no count today, so the aim card reads this field) whenever the
      // player picks a different slot, the same way the odds are re-fetched.
      targetCount: targetCountFor(s, castAt, c),
      // A reaction is cast by the engine itself, when it matters (D54), and is
      // never offered from the list -- checked before "not implemented" so a
      // reaction the engine cannot yet resolve still reads as a reaction first.
      // The bundle's `auto` flag means "has a roll or damage"; a scripted spell
      // has neither and is implemented anyway (D54).
      reason: unavailable
        ?? (cost === 'reaction' ? 'reaction'
          // The bundle knows nothing of Jump's leap either, and the board does (D101).
          : !playable(s, c) ? 'not implemented in this build'
            : !supported ? 'no effect this build can apply'
              : undefined),
    });
  }
  return out.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

// ------------------------------------------------------------ concentration

/** DC 10, or half the damage taken, whichever is higher (§8.5). */
export const concentrationDc = (damage        )         => Math.min(30, Math.max(10, Math.floor(damage / 2)));

export function breakConcentration(c           )                {
  const was = c.concentration?.spell ?? null;
  c.concentration = null;
  return was;
}
