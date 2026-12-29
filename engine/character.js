// Derives a character's numbers from its choices (§4.1: "derived stats are
// computed automatically and recomputed on any change"). Nothing derived is
// stored in party.json, so a change to a score or a piece of armor propagates.
//
// This is the seed of the eventual character builder; for the slice it only has
// to serve four hand-authored presets.
import { baseClass, content, item, rules } from './content.js?v=my825u0j';
import { chooseMasteries, masteryOf } from './mastery.js?v=my825u0j';
import { parseDice } from './dice.js?v=my825u0j';
import { ABILITIES } from './types.js?v=my825u0j';
                                                                                           
                                              
import { featuresOf } from './features.js?v=my825u0j';
import { kinSkills, picksOf } from './picks.js?v=my825u0j';
                                        
import { featSkills } from './feats.js?v=my825u0j';
                                            

                               
              
                   
                      
                    
                                                     
                 
                                                                             
                 
                         
                
                   
                         
                  
 

                               
              
               
                
                    
                
                   
                      
                           
                               
                   
                       
                  
                                                         
                      
                       
                          
                                                                                   
                
     
                                                                               
                                                                          
                                  
     
                      
                                                                                                         
                
                                                                                                       
                      
                                                                              
                       
                                                                                         
                            
                                                                                                                       
     
                                                                                                                           
                                        
     
                                                                                                                                                                                                                     
                       
                     
 

                                                        
                                                                                     
                      
                           
                      
                           
             
                   
                                                                                     
                 
                
                  
                       
                           
                                                                         
                      
                             
                                  
                       
                     
                
                            
 

export const abilityMod = (score        )         => Math.floor((score - 10) / 2);

/** 2024 hit points: maximum at level 1, then the die's average (rounded up). */
function hitPoints(level        , die        , conMod        )         {
  const perLevel = Math.ceil((die + 1) / 2);
  return die + conMod + (level - 1) * (perLevel + conMod);
}

/** A thing's name with its magic bonus, the way the rules print it: "Longsword +1". */
const plus = (name        , bonus         )         => (bonus ? `${name} +${bonus}` : name);

function armorClass(def              , dexMod        )                                 {
  const shield = def.shield ? item('srd-2024_shield').ac_base + (def.shieldBonus ?? 0) : 0;
  const withShield = def.shield ? ` + ${plus('shield', def.shieldBonus)}` : '';
  if (!def.armor) {
    return { ac: 10 + dexMod + shield, source: `unarmored${withShield}` };
  }
  const armor = item(def.armor);
  const dex = armor.ac_add_dexmod
    ? (armor.ac_cap_dexmod === null ? dexMod : Math.min(dexMod, armor.ac_cap_dexmod))
    : 0;
  const style = picksOf(def).styles.includes('defense') ? 1 : 0;
  return {
    ac: armor.ac_base + (def.armorBonus ?? 0) + dex + shield + style,
    source: `${plus(armor.name, def.armorBonus)}${withShield}${style ? ' + Defense' : ''}`,
  };
}

function weaponProfile(
  choice              ,
  mods               ,
  pb        ,
  mastered             ,
  bowDamage        ,
  archer         ,
)                {
  const w = item(choice.key);
  const props           = (w.properties ?? []).map((p     ) => p.property?.name ?? '');
  const versatile = props.find(p => /versatile/i.test(p));

  // Versatile weapons print their two-handed die in the property detail.
  const detail = (w.properties ?? []).find((p     ) => /versatile/i.test(p.property?.name ?? ''))?.detail;
  const notation = choice.versatile && versatile && detail ? detail : w.damage_dice;
  const dice = parseDice(notation);

  const thrown = props.some(p => /thrown/i.test(p));
  const ranged = w.range > 0;
  const attackType                              =
    ranged && thrown ? 'melee_or_ranged' : ranged ? 'ranged' : 'melee';

  const mod = mods[choice.ability];
  const magic = choice.bonus ?? 0;
  return {
    name: choice.named ?? plus(w.name, magic),
    attackType,
    toHit: mod + pb + magic + (archer && attackType === 'ranged' ? 2 : 0),
    reach: attackType === 'ranged' ? null : 5,
    range: ranged ? w.range : null,
    longRange: ranged ? w.long_range : null,
    damage: [{ count: dice.count, die: dice.die, bonus: mod + magic + (/^(Shortbow|Longbow)$/.test(w.name) ? bowDamage : 0), type: w.damage_type.key               }],
    extra: choice.onHit ? [{ ...parseDice(choice.onHit.dice), bonus: 0, type: choice.onHit.type }] : [],
    ...(props.includes('Loading') && !choice.quick ? { loading: true } : {}),
    ...(props.some(p => /finesse/i.test(p)) || attackType === 'ranged' ? { sneaky: true } : {}),
    ...(attackType !== 'ranged' && (props.includes('Two-Handed') || (choice.versatile && versatile)) ? { twoHanded: true } : {}),
    ...(magic ? { plus: magic } : {}),
    ...(choice.rider ? { rider: choice.rider } : {}),
    ...(choice.sweeps ? { sweeps: true } : {}),
    kinds: [...props.map(p => p.toLowerCase()), String(w.damage_type.key), ...(attackType !== 'ranged' && !props.includes('Two-Handed') && !(choice.versatile && versatile) ? ['one-handed'] : [])],
    abilityMod: mod,
    ability: choice.ability,
    // A weapon's mastery is printed on every weapon; it only *applies* to a
    // wielder who has mastered that kind, so the profile carries it only then.
    mastery: mastered.has(choice.key) ? masteryOf(choice.key) : null,
  };
}

/** The class features that raise the number of attacks in one Attack action, by their SRD names. */
const EXTRA_ATTACKS                         = {
  'Extra Attack': 2, 'Two Extra Attacks': 3, 'Three Extra Attacks': 4,
};

/** Attacks per Attack action, read off the class's own features up to `level`. */
function attacksFor(classRow     , level        )         {
  let most = 1;
  for (const [at, features] of Object.entries       (classRow.featuresByLevel ?? {})) {
    if (Number(at) > level) continue;
    for (const f of features) most = Math.max(most, EXTRA_ATTACKS[f.name] ?? 1);
  }
  return most;
}

/** A Monk weapon, by the rules text: a Simple Melee weapon, or a Martial one with the Light property. A dart is a ranged one. */
function monkWeapon(key        )          {
  const w = item(key), props           = (w.properties ?? []).map((p     ) => p.property?.name ?? '');
  if ((w.range > 0 && !props.includes('Thrown')) || w.name === 'Dart') return false;
  return w.is_simple || props.includes('Light');
}

/** What somebody trained in Martial Arts strikes with: their weapons, and their hands after them (`Power.unarmed`). */
function handsOf(def              , mods               , pb        , arts                               , types              , armed                                    )                  {
  const free = !def.armor && !def.shield;
  const weapons = def.weapons.map(w => {
    if (!monkWeapon(w.key)) return armed(w);
    const p = armed(free && mods[arts.ability] > mods[w.ability] ? { ...w, ability: arts.ability } : w), [own, ...rest] = p.damage;
    // The die is theirs to use in place of the weapon's, so only when it is the better one.
    const better = free && arts.die + 1 > own.count * (own.die + 1);
    return { ...p, martial: true         , damage: [better ? { ...own, count: 1, die: arts.die } : own, ...rest] };
  });
  const ability = free && mods[arts.ability] > mods.str ? arts.ability : 'str', mod = mods[ability];
  return [...weapons, {
    name: 'Unarmed Strike', attackType: 'melee', toHit: mod + pb, reach: 5, range: null, longRange: null,
    // Without the training's leave it is 1 and Strength, as anybody's.
    damage: [free ? { count: 1, die: arts.die, bonus: mod, type: 'bludgeoning' } : { count: 0, die: 1, bonus: Math.max(0, 1 + mod), type: 'bludgeoning' }],
    extra: [], abilityMod: mod, ability, mastery: null, unarmed: true, martial: true, ...(types.length ? { types } : {}),
  }];
}

/**
 * The weapon somebody is bonded to (`Power.bond`): the melee weapon they carry that hits hardest, or one made out of
 * nothing where that is better. With the ability it may use, the types it may deal, and its own number of attacks.
 */
function bonded(def              , own                 , mods               , bond                            , swings        , armed                                    )                  {
  const mean = (p               )         => [...p.damage, ...p.extra].reduce((n, d) => n + d.count * (d.die + 1) / 2 + d.bonus, 0);
  const held = def.weapons.map((w, i) => ({ i, p: armed(mods[bond.ability] > mods[w.ability] ? { ...w, ability: bond.ability } : w) }))
    .filter(x => x.p.attackType !== 'ranged').sort((a, b) => mean(b.p) - mean(a.p))[0];
  const made = armed({ key: bond.conjures, ability: mods[bond.ability] > mods.str ? bond.ability : 'str', versatile: !def.shield });
  const mine = (p               )                => ({ ...p, bonded: true, types: bond.types, ...(swings > 1 ? { swings } : {}) });
  return held && mean(held.p) >= mean(made) ? own.map((p, i) => (i === held.i ? mine(held.p) : p)) : [mine(made), ...own];
}

export function deriveCharacter(def              )                   {
  const classRow = baseClass(def.class);
  // With what a feature let them add to their skills (Bonus Proficiencies).
  const skills = [...new Set([...def.skills, ...picksOf(def).skills, ...featSkills(def), ...kinSkills(def)])];

  /** What they wear, and what their class gives them that is a number on the sheet. */
  const own = featuresOf(def.class, def.subclass, def.level, picksOf(def)), bearing = [...(def.worn ?? []), ...own.does];
  const powers = bearing.map(w => w.power);
  const sum = (of                                  )         => powers.reduce((t, p) => t + (of(p) ?? 0), 0);
  /** With what they wear: a pair of gauntlets sets a score, and does nothing for somebody stronger. */
  const abilities = Object.fromEntries(
    ABILITIES.map(a => [a, Math.max(def.abilities[a], ...powers.map(p => p.scores?.[a] ?? 0))]),
  )                 ;
  const mods = Object.fromEntries(ABILITIES.map(a => [a, abilityMod(abilities[a])]))                 ;

  const r = rules();
  const pb         = r.proficiencyBonusByLevel[def.level];
  if (!pb) throw new Error(`no proficiency bonus for level ${def.level}`);

  const die = Number(String(classRow.hitDice).replace(/\D/g, ''));
  const { ac: plainAc, source } = armorClass(def, mods.dex);
  const acFrom = bearing.map(({ item: name, power }) => ({ name, n: (power.ac ?? 0) + (!def.armor && !def.shield ? power.bareAc ?? 0 : 0) })).filter(x => x.n);
  // Without armour an ability may count beside Dexterity: the best of them, never two.
  const bare = bearing.flatMap(({ item: name, power: { bareBase: b } }) => (b && !def.armor && (!def.shield || b.shield) && mods[b.add] > 0 ? [{ name, n: mods[b.add] }] : []))
    .sort((a, b) => b.n - a.n).slice(0, 1);
  acFrom.unshift(...bare);
  const ac = plainAc + acFrom.reduce((t, x) => t + x.n, 0);
  const light = (without                                         )          => (without === 'bare' && def.shield ? false : !def.armor) || (without === 'heavy' && item(def.armor).category !== 'heavy');
  const mastered = new Set(chooseMasteries(def));

  const saves = Object.fromEntries(
    ABILITIES.map(a => [a, mods[a] + (def.saveProficiencies.includes(a) ? pb : 0) + sum(p => p.saves)]),
  )                 ;

  const armed = (w              )                => weaponProfile(w, mods, pb, mastered, sum(p => p.bowDamage), picksOf(def).styles.includes('archery'));
  const arts = powers.find(p => p.unarmed)?.unarmed, bond = powers.find(p => p.bond)?.bond;
  const attacks = arts ? handsOf(def, mods, pb, arts, powers.flatMap(p => p.unarmedAs ?? []), armed) : def.weapons.map(armed);

  const casting = def.spellcasting;
  const slotTable = classRow.casterType === 'FULL' ? r.spellSlots.full
    : classRow.casterType === 'HALF' ? r.spellSlots.half
      // So many slots, all of one level (Pact Magic).
      : classRow.casterType === 'PACT' ? r.spellSlots.pact
        : null;
  const [slots, slotLevel] = classRow.casterType === 'PACT' ? r.spellSlots.pact?.[def.level] ?? [0, 0] : [0, 0];

  return {
    ...def,
    abilities,
    skills,
    sheet: def,
    attacksPerAction: def.attacksPerAction ?? attacksFor(classRow, def.level),
    mods,
    proficiencyBonus: pb,
    ac,
    acSource: [source, ...acFrom.map(x => x.name)].join(' + '),
    bareAc: (bare[0]?.n ?? 0) + (!def.armor && !def.shield ? bearing.reduce((t, x) => t + (x.power.bareAc ?? 0), 0) : 0),
    maxHp: hitPoints(def.level, die, mods.con) + sum(p => p.hp),
    hitDice: `${def.level}d${die}`,
    saves,
    attacks: bond ? bonded(def, attacks, mods, bond, Math.max(1, ...powers.map(p => p.bondSwings ?? 1)), armed) : attacks,
    masteries: [...mastered],
    spellSaveDc: casting ? 8 + pb + mods[casting.ability] + sum(p => p.spellDc) : null,
    spellAttackBonus: casting ? pb + mods[casting.ability] + sum(p => p.spellAttack) : null,
    spellSlots: slotLevel ? Array.from({ length: slotLevel }, (_, i) => (i + 1 === slotLevel ? slots : 0)) : slotTable ? (slotTable[def.level] ?? []) : [],
    initiative: mods.dex + (own.features.swift ?? 0),
    speed: Math.max(30, ...powers.map(p => p.speed ?? 0)) + sum(p => (p.faster && light(p.faster.without) ? p.faster.feet : 0)),
    resistances: [...new Set(powers.flatMap(p => p.resist ?? []))],
  };
}

export function deriveParty()                     {
  return content().party.characters.map(deriveCharacter);
}
