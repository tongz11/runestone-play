/**
 * A character sheet, assembled from the same derivation the fight uses.
 *
 * This lives in the engine rather than in the server because it is pure
 * derivation and nothing here touches I/O — and because a sheet that quietly
 * disagreed with the combatant built from the same character would be a
 * miserable bug to find. Both go through `deriveCharacter`, so they cannot.
 *
 * What the sheet adds over `DerivedCharacter` is the arithmetic a player would
 * otherwise do by hand: a skill's bonus rather than the bare fact of
 * proficiency, passive Perception, and the token to draw.
 */
import { deriveCharacter } from './character.js?v=mye0g5ha';
import { combatantFromCharacter, combatantFromMonster } from './combatant.js?v=mye0g5ha';
import { spriteFor, typeKeyFor } from './art.js?v=mye0g5ha';
import { characterOptions, monster as monsterRecord, spell as spellRecord } from './content.js?v=mye0g5ha';
import { discoveriesOf } from './classes.js?v=mye0g5ha';
import { featuresOf } from './features.js?v=mye0g5ha';
import { picksOf } from './picks.js?v=mye0g5ha';
import { ABILITIES } from './types.js?v=mye0g5ha';
                                                         
                                                
                                                   

                             
              
               
                   
                      
                                  
                   
                
 

                                 
              
               
                
                          
                
                         
                            
                
               
             
                   
                
                  
                     
                           
                            
                           
                      
                       
                               
                       
                           
                 
                     
                          
                               
                       
                       
                    
           
                          
                                        
 

/** Every skill, not only the proficient ones: a sheet lists all eighteen. */
function skillsFor(
  proficient             ,
  mods               ,
  proficiencyBonus        ,
  expert          ,
  /** What an unlearned skill gets. */
  half        ,
)               {
  return characterOptions().skills.map((s     ) => ({
    key: s.key,
    name: s.name,
    ability: s.ability           ,
    proficient: proficient.has(s.key),
    ...(expert.includes(s.key) ? { expert: true } : {}),
    bonus: mods[s.ability           ] + (proficient.has(s.key) ? proficiencyBonus * (expert.includes(s.key) ? 2 : 1) : half),
  }));
}

export function characterSheet(def              )                 {
  const d = deriveCharacter(def);
  const options = characterOptions();
  const cls = Object.values     (options.classes).find(c => c.name === def.class) ?? null;
  const species = Object.values     (options.species).find(s => s.name === def.species) ?? null;

  const proficient = new Set(d.skills ?? []), expert = picksOf(def).expertise;
  /** Jack of All Trades. */
  const half = featuresOf(def.class, def.subclass, def.level).features.jack ? Math.floor(d.proficiencyBonus / 2) : 0;
  const found = d.spellcasting ? discoveriesOf(def) : [], known = (cantrip         )           => found.filter(n => (spellRecord(n).level === 0) === cantrip);

  // The token comes from the same fallback chain the board walks (D23), by
  // building the combatant and asking. Resolving it separately here would be a
  // second implementation to keep in step, and would miss the size fallbacks.
  const combatant = combatantFromCharacter(d);
  const sprite = spriteFor(combatant, typeKeyFor(combatant));

  return {
    key: def.key,
    name: def.name,
    class: def.class,
    subclass: def.subclass ?? null,
    level: def.level,
    species: def.species ?? null,
    background: def.background ?? null,
    speed: Math.max(species?.speed ?? 30, d.speed),
    size: species?.size ?? 'medium',
    ac: d.ac,
    acSource: d.acSource,
    maxHp: d.maxHp,
    hitDice: d.hitDice,
    initiative: d.initiative,
    proficiencyBonus: d.proficiencyBonus,
    // Printed on a sheet because it is asked for constantly and is never
    // rolled: 10 plus the Wisdom modifier, plus proficiency if trained.
    passivePerception: 10 + d.mods.wis + (proficient.has('perception') ? d.proficiencyBonus * (expert.includes('perception') ? 2 : 1) : half),
    abilities: d.abilities,
    mods: d.mods,
    saves: d.saves,
    saveProficiencies: d.saveProficiencies,
    skills: skillsFor(proficient, d.mods, d.proficiencyBonus, expert, half),
    attacks: d.attacks,
    spellcasting: d.spellcasting
      ? {
        ability: d.spellcasting.ability,
        saveDc: d.spellSaveDc,
        attackBonus: d.spellAttackBonus,
        cantrips: [...new Set([...d.spellcasting.cantrips, ...known(true)])],
        prepared: [...new Set([...d.spellcasting.prepared, ...known(false)])],
        slots: d.spellSlots,
      }
      : null,
    armorTraining: cls?.armorTraining ?? [],
    token: sprite ? { key: sprite.key, via: sprite.via, ...sprite.sheet } : null,
  };
}

/** Ability order, so a caller does not have to import types to lay one out. */
export const SHEET_ABILITIES = ABILITIES;

// -------------------------------------------------------------- stat blocks

                                  
               
                                                             
               
                                                             
               
                      
     
                                                                            
                                                                              
                                                                              
                                      
     
                      
 

                                   
              
               
               
               
                         
                           
             
                          
             
                         
                     
                                
                           
                      
                       
                               
                                 
                                 
                      
             
                 
                    
                           
             
                         
                          
                              
                                  
    
                                                                
                             
                    
                                                                           
                          
                                        
 

/**
 * "3/Day", "Recharge 5-6" — the way a stat block prints a limited use.
 *
 * The bundle stores this structurally (`{kind: 'recharge', min: 5}`), which is
 * right for the engine and wrong for a page: rendered directly it comes out as
 * "[object Object]". Formatting here rather than in the UI keeps the declared
 * `string | null` honest and leaves the renderer with nothing to decide.
 */
export function formatUses(uses     )                {
  if (!uses || typeof uses !== 'object') return uses ?? null;
  if (uses.kind === 'per_day' && uses.count) return `${uses.count}/Day`;
  if (uses.kind === 'recharge' && uses.min) {
    return uses.min >= 6 ? 'Recharge 6' : `Recharge ${uses.min}-6`;
  }
  // An unrecognised shape is reported rather than rendered as an object.
  return uses.kind ? String(uses.kind).replace(/_/g, ' ') : null;
}

/**
 * A monster's stat block, straight out of the engine bundle.
 *
 * This is deliberately *not* the compendium's stat block. The compendium reads
 * a SQLite database of 829 creatures including the Monster Manual, and lives
 * in another app on another port; the simulator only ever fights the 331 in
 * its own bundle, and showing those from the bundle keeps the sim standalone
 * (D25) and guarantees the numbers on screen are the numbers being rolled.
 */
export function monsterStatBlock(nameOrKey        )                   {
  const m = monsterRecord(nameOrKey);
  const combatant = combatantFromMonster(m.name);
  const sprite = spriteFor(combatant, typeKeyFor(combatant, m.type));

  const actions                    = (m.actions ?? []).map((a     ) => ({
    name: a.name,
    type: a.type ?? 'action',
    text: a.text ?? '',
    uses: formatUses(a.uses),
    executable: a.kind !== 'prose',
  }));

  return {
    key: m.key,
    name: m.name,
    size: m.size,
    type: m.type,
    subtype: m.subtype ?? null,
    alignment: m.alignment ?? null,
    ac: m.ac,
    acDetail: m.acDetail ?? null,
    hp: m.hp,
    hitDice: m.hitDice ?? null,
    initiative: m.initiative ?? m.mods.dex,
    speed: m.speed ?? {},
    abilities: m.abilities,
    mods: m.mods,
    saves: m.saves,
    saveProficiencies: m.saveProficiencies ?? [],
    skills: m.skills ?? {},
    senses: m.senses ?? {},
    languages: m.languages ?? [],
    cr: m.cr,
    crText: m.crText ?? String(m.cr),
    xp: m.xp ?? null,
    proficiencyBonus: m.proficiencyBonus,
    defenses: m.defenses ?? {
      immunities: [], resistances: [], vulnerabilities: [], conditionImmunities: [],
    },
    traits: (m.traits ?? []).map((t     ) => ({
      name: t.name, text: t.text ?? '', uses: formatUses(t.uses),
    })),
    actions,
    aiProfile: m.aiProfile ?? 'default',
    unimplemented: actions.filter(a => !a.executable).map(a => a.name),
    token: sprite ? { key: sprite.key, via: sprite.via, ...sprite.sheet } : null,
  };
}
