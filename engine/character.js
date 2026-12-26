// Derives a character's numbers from its choices (§4.1: "derived stats are
// computed automatically and recomputed on any change"). Nothing derived is
// stored in party.json, so a change to a score or a piece of armor propagates.
//
// This is the seed of the eventual character builder; for the slice it only has
// to serve four hand-authored presets.
import { baseClass, content, item, rules } from './content.js?v=my4ofzn0';
import { chooseMasteries, masteryOf } from './mastery.js?v=my4ofzn0';
import { parseDice } from './dice.js?v=my4ofzn0';
import { ABILITIES } from './types.js?v=my4ofzn0';
                                                                                           
                                              

                               
              
                   
                      
                    
                                                     
                 
                                                                             
                 
                         
                
                   
                         
                  
 

                               
              
               
                
                    
                
                   
                      
                           
                               
                   
                       
                  
                                                         
                      
                       
                          
                                                                                   
                
     
                                                                               
                                                                          
                                  
     
                      
                                                                              
                       
                                                                                         
                            
                                                                                                                       
                                                                                                              
                       
                     
 

                                                        
                                                                                     
                      
                           
                      
                           
             
                   
                
                  
                       
                           
                                                                         
                      
                             
                                  
                       
                     
                
                            
 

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
  return {
    ac: armor.ac_base + (def.armorBonus ?? 0) + dex + shield,
    source: `${plus(armor.name, def.armorBonus)}${withShield}`,
  };
}

function weaponProfile(
  choice              ,
  mods               ,
  pb        ,
  mastered             ,
  bowDamage        ,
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
    toHit: mod + pb + magic,
    reach: attackType === 'ranged' ? null : 5,
    range: ranged ? w.range : null,
    longRange: ranged ? w.long_range : null,
    damage: [{ count: dice.count, die: dice.die, bonus: mod + magic + (/^(Shortbow|Longbow)$/.test(w.name) ? bowDamage : 0), type: w.damage_type.key               }],
    extra: choice.onHit ? [{ ...parseDice(choice.onHit.dice), bonus: 0, type: choice.onHit.type }] : [],
    ...(props.includes('Loading') && !choice.quick ? { loading: true } : {}),
    ...(props.some(p => /finesse/i.test(p)) || attackType === 'ranged' ? { sneaky: true } : {}),
    ...(choice.rider ? { rider: choice.rider } : {}),
    ...(choice.sweeps ? { sweeps: true } : {}),
    abilityMod: mod,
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

export function deriveCharacter(def              )                   {
  const classRow = baseClass(def.class);

  const powers = (def.worn ?? []).map(w => w.power);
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
  const acFrom = (def.worn ?? []).map(({ item: name, power }) => ({ name, n: (power.ac ?? 0) + (!def.armor && !def.shield ? power.bareAc ?? 0 : 0) })).filter(x => x.n);
  const ac = plainAc + acFrom.reduce((t, x) => t + x.n, 0);
  const mastered = new Set(chooseMasteries(def));

  const saves = Object.fromEntries(
    ABILITIES.map(a => [a, mods[a] + (def.saveProficiencies.includes(a) ? pb : 0) + sum(p => p.saves)]),
  )                 ;

  const casting = def.spellcasting;
  const slotTable = classRow.casterType === 'FULL' ? r.spellSlots.full
    : classRow.casterType === 'HALF' ? r.spellSlots.half
      : null;

  return {
    ...def,
    abilities,
    sheet: def,
    attacksPerAction: def.attacksPerAction ?? attacksFor(classRow, def.level),
    mods,
    proficiencyBonus: pb,
    ac,
    acSource: [source, ...acFrom.map(x => x.name)].join(' + '),
    maxHp: hitPoints(def.level, die, mods.con),
    hitDice: `${def.level}d${die}`,
    saves,
    attacks: def.weapons.map(w => weaponProfile(w, mods, pb, mastered, sum(p => p.bowDamage))),
    masteries: [...mastered],
    spellSaveDc: casting ? 8 + pb + mods[casting.ability] + sum(p => p.spellDc) : null,
    spellAttackBonus: casting ? pb + mods[casting.ability] + sum(p => p.spellAttack) : null,
    spellSlots: slotTable ? (slotTable[def.level] ?? []) : [],
    initiative: mods.dex,
    speed: Math.max(30, ...powers.map(p => p.speed ?? 0)),
    resistances: [...new Set(powers.flatMap(p => p.resist ?? []))],
  };
}

export function deriveParty()                     {
  return content().party.characters.map(deriveCharacter);
}
