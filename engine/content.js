// The content registry (D8, D24).
//
// This module has no filesystem and no network. A host installs an already
// loaded bundle, and the engine reads it synchronously from there. That is what
// lets the same engine run under Node, in a browser, and in D18's Web Worker:
// only the two small adapters -- load-node.ts and load-web.ts -- know how bytes
// arrive.
import { checkCampaignContent } from './campaign-content.js?v=mye1qhee';
import { backgroundRow, packProblems,           } from './packs.js?v=mye1qhee';
import { effectProblems,                  } from './effects.js?v=mye1qhee';
import { withLater } from './again.js?v=mye1qhee';
import { packSpell, powerEffect, powerSpell } from './pack-powers.js?v=mye1qhee';
import { withForms } from './forms.js?v=mye1qhee';
                                                                                    
                                               
                                                                                   

                              
                        
                   
                  
                                 
                                    
 

/**
 * A painted battle map behind the grid (D35).
 *
 * The image keeps its own resolution; these numbers only say where the playing
 * grid sits on it, so any map can be used whatever it was drawn at.
 */
                           
                                                                 
               
                                                      
                   
                                                                  
                  
                  
                                                                               
                      
                       
                                                  
                  
 

                         
              
               
                 
                                                                                                   
                     
                                                                                                    
                                                   
                                                                                   
                                                                                                         
                      
                      
     
                                                                          
                                                         
                                                                             
                 
     
                                                                          
                    
                      
                                                                                                                                  
                                                                              
    
                       
 

                                
                     
                  
                
                 
                                              
             
     
                                                                             
                                                                          
                                                                      
     
                         
             
                                                                                                    
                          
                                                                                                                  
                             
                               
                                                               
                 
                                                                                      
                                        
                                                                                 
                    
 

                              
                        
               
                                   
 

                           
                                                                            
               
                     
                      
                                                                  
                    
              
                                                                     
                                                          
     
                                                                                
                                                                                
                                                                                
                                               
     
                            
                                                                                                                                    
                                         
     
                                                                            
                                                                            
                                                                          
     
                         
 

/** Declared, never inferred: the system is told what a creature is. */
                                  
                             
                                                     
                   
                                                                 
                    
                                                            
                               
                                                                            
                           
                               
                                                                                 
                      
                      
 

                                         
                                 
                                  
                                
                              
 

let installed                 = null;
/** Every pack on this device, the open rules first; and the character options as the bundle has them. */
let shelf         = [], plainOptions     , plainSpells        = [], using = '';

/** Drop the installed bundle so an adapter can load it again (D35). */
export function uninstall()       { installed = null; }

/** Install a loaded bundle. Called by whichever adapter the host uses. */
export function install(bundle               )       {
  if (bundle.index.schemaVersion !== 1) {
    throw new Error(`engine bundle schemaVersion ${bundle.index.schemaVersion} is not supported`);
  }
  checkCampaignContent(bundle);
  const spells = new Set([...bundle.spells, ...(bundle.campaign?.arts ?? [])].map(s => s.name));
  for (const p of bundle.packs ?? []) {
    const wrong = packProblems(p, name => spells.has(name));
    if (wrong.length) throw new Error(`pack ${JSON.stringify(p?.name)}: ${wrong.join(' ')}`);
  }
  const amiss = effectProblems(bundle.effects ?? {}, name => spells.has(name) || Boolean(bundle.effects [name].laterUse));
  if (amiss.length) throw new Error(`effects.json: ${amiss.join(' ')}`);
  const later = withLater([...bundle.spells, ...(bundle.campaign?.arts ?? [])], bundle.effects ?? {});
  shelf = withForms(bundle.packs ?? [], bundle.monsters);
  plainOptions = bundle.characterOptions;
  plainSpells = bundle.spells;
  installed = {
    ...bundle,
    effects: later.effects,
    byMonsterKey: new Map(bundle.monsters.map(m => [m.key, m])),
    byMonsterName: new Map(bundle.monsters.map(m => [m.name.toLowerCase(), m])),
    bySpellName: new Map(later.spells.map(s => [s.name.toLowerCase(), s])),
    byItemKey: new Map([...bundle.equipment.weapons, ...bundle.equipment.armor].map(i => [i.key, i])),
  };
  using = '';
  if (bundle.packs) usePacks([]);
}

/** The packs there are here, in use or not. The first is the open rules. */
export const packsHere = ()                  => shelf;

/**
 * Which packs count from now on (D129): the open rules always do, and of the others those that are named and are here.
 * A campaign is played with the ones it was begun with, so this is asked again whenever what is being played changes.
 */
export function usePacks(keys                   )       {
  const c = content(), on = shelf.filter((p, i) => !i || keys.includes(p.key)), now = on.map(p => p.key).join();
  if (now === using) return;
  using = now;
  // Written out again when one of them changes a druid's shapes: its beasts are on the list of the open rules.
  c.packs = on.some(p => p.features.some(f => f.wilder?.cr)) ? withForms(on, c.monsters) : on;
  // The very same rows its powers are looked up by.
  c.spells = [...plainSpells, ...on.flatMap(p => (p.spells ?? []).map(s => c.bySpellName.get(s.name.toLowerCase())))];
  if (plainOptions) c.characterOptions = { ...plainOptions, classes: Object.fromEntries(Object.entries     (plainOptions.classes).map(([k, cls]) => [k, withSubclasses(cls, on)])), ...(plainOptions.backgrounds ? { backgrounds: withBackgrounds(plainOptions.backgrounds, on) } : {}) };
}

/** The backgrounds of the packs in use after those of the rules. A name that is taken stays whose it was. */
function withBackgrounds(rules                     , packs        )                      {
  const out = { ...rules }, names = new Set(Object.values(rules).map(b => b.name));
  for (const p of packs) for (const b of p.backgrounds ?? []) if (!names.has(b.name) && names.add(b.name)) out[`${p.key}:${b.name}`] = backgroundRow(p, b);
  return out;
}

/** A class with the subclasses of the packs in use after its own. */
function withSubclasses(cls     , packs        )      {
  const more = packs.flatMap(p => p.features.filter(f => f.subclass && f.class === cls.name).map(f => ({ key: `${p.key}:${f.subclass}`, name: f.subclass, alwaysPrepared: null })));
  const casts = new Map(packs.flatMap(p => p.features.flatMap(f => (f.subclass && f.class === cls.name && f.casts && !f.missing ? [[f.subclass, { ...f.casts, from: f.level }]         ] : []))));
  const names = new Set(cls.subclasses.map((s     ) => s.name)), fresh = more.filter(s => !names.has(s.name) && Boolean(names.add(s.name)));
  return fresh.length ? { ...cls, subclasses: [...cls.subclasses, ...fresh.map(s => (casts.has(s.name ) ? { ...s, casts: casts.get(s.name ) } : s))] } : cls;
}

/** Put a pack on this device's shelf, in place of one with the same key; or take one off it. What is in use is asked for again after. */
export function shelve(pack      )       {
  if (shelf[0]?.key === pack.key) throw new Error('the open rules cannot be replaced');
  const [one] = withForms([pack], content().monsters), at = shelf.findIndex(p => p.key === pack.key);
  shelf = at < 0 ? [...shelf, one] : shelf.map((p, i) => (i === at ? one : p));
  using = '';
  // Its powers can be looked up from now on, whether or not it is in use: a fight may still be going on that has them.
  const c = content();
  for (const [p, row] of [...(one.powers ?? []).map(p => [p, powerSpell(p)]         ), ...(one.spells ?? []).map(p => [p, packSpell(p)]         )]) {
    const fx = powerEffect(p);
    c.bySpellName.set(p.name.toLowerCase(), row);
    c.effects ??= {};
    if (fx) c.effects[p.name] = fx; else delete c.effects[p.name];
  }
}
export function unshelve(key        )       {
  shelf = shelf.filter((p, i) => !i || p.key !== key);
  using = '';
}

export const isInstalled = ()          => installed !== null;

export function content()          {
  if (!installed) {
    throw new Error(
      'content has not been installed. Call installFromDisk() from engine/load-node.ts '
      + 'under Node, or installFromFetch() from engine/load-web.ts in a browser.',
    );
  }
  return installed;
}

export function monster(nameOrKey        ) {
  const c = content();
  const found = c.byMonsterKey.get(nameOrKey) ?? c.byMonsterName.get(nameOrKey.toLowerCase());
  if (!found) throw new Error(`no monster in the bundle called ${JSON.stringify(nameOrKey)}`);
  return found;
}

export function spell(name        ) {
  const found = content().bySpellName.get(name.toLowerCase());
  if (!found) throw new Error(`no spell in the bundle called ${JSON.stringify(name)}`);
  return found;
}

/** Whether there is a spell or power of this name here. One out of a pack taken off this device is not. */
export const spellHere = (name        )          => content().bySpellName.has(name.toLowerCase());

export function item(key        ) {
  const found = content().byItemKey.get(key);
  if (!found) throw new Error(`no weapon or armor in the bundle with key ${JSON.stringify(key)}`);
  return found;
}

export function campaignContent()                  {
  const found = content().campaign;
  if (!found) throw new Error('this bundle has no campaign content (missions, items, heroes, budget)');
  return found;
}

const listed =                            (list     , what        , key        )    => {
  const found = list.find(x => x.key === key);
  if (!found) throw new Error(`no ${what} called ${JSON.stringify(key)}`);
  return found;
};

/** Something a campaign can own, by its key in items.json. */
export const ware = (key        )       => listed(campaignContent().items, 'item', key);
export const mission = (key        )          => listed(campaignContent().missions, 'mission', key);
/** A fight in the encounter catalogue. */
export const catalogued = (key        )      => listed(campaignContent().encounters, 'encounter', key);
/** The XP a fight may spend per hero at this party level. */
export function xpBudget(level        )         {
  const found = campaignContent().budget[level];
  if (!found) throw new Error(`no encounter budget for level ${level}`);
  return found;
}

export function rawMap(key        )         {
  const found = content().maps[key];
  if (!found) throw new Error(`no map called ${JSON.stringify(key)}`);
  return found;
}

export const mapKeys = ()           => Object.keys(content().maps).sort();
export const party = () => content().party;
export const rules = () => content().rules;
export const art = ()                          => content().art;
export const classes = () => content().classes;

/**
 * Parsed builder options. Unlike the other accessors this one explains what to
 * do about it, because a bundle built before the parser existed simply has no
 * such file and the fix is to rebuild rather than to change any code.
 */
export function characterOptions() {
  const found = content().characterOptions;
  if (!found) {
    throw new Error(
      'this engine bundle has no character-options.json. Run `npm run engine:build` to generate it.',
    );
  }
  return found;
}

/** A table with gaps, filled in: each level has what the last one written gave. */
const everyLevel = (table                        )                         => {
  let now = 0;
  return Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, now = table[i + 1] ?? now]));
};

/**
 * A class as somebody of this subclass (its name or its key) has it: one that does not cast, and whose
 * subclass teaches it to, reads as a class that does (D134). Everything that asks about casting asks this.
 */
export function asCaster(cls     , subclass                           )      {
  const casts = subclass && !cls?.spellcasting && cls?.subclasses?.find((s     ) => s.name === subclass || s.key === subclass)?.casts;
  if (!casts) return cls;
  return { ...cls, casterType: 'PART', slotsEvery: casts.slots, slotsFrom: casts.from,
    spellcasting: { ability: casts.ability, lists: [casts.list], cantripsByLevel: everyLevel(casts.cantrips ?? {}), preparedByLevel: everyLevel(casts.prepared) } };
}
export const casterOf = (name        , subclass                           )      =>
  asCaster(Object.values     (characterOptions().classes).find(c => c.name === name), subclass);

/** The spell slots of a class at a level, by spell level. Part of a caster has a full one's at a half or a third of the level, rounded up. */
export function slotsAt(cls     , level        )           {
  const t = rules().spellSlots;
  if (cls?.casterType === 'PACT') {
    // So many slots, all of one level (Pact Magic).
    const [n, at] = t.pact?.[level] ?? [0, 0];
    return Array.from({ length: at }, (_, i) => (i + 1 === at ? n : 0));
  }
  return (cls?.casterType === 'FULL' ? t.full?.[level] : cls?.casterType === 'HALF' ? t.half?.[level]
    : cls?.casterType === 'PART' && level >= cls.slotsFrom ? t.full?.[Math.ceil(level / cls.slotsEvery)] : null) ?? [];
}

export function baseClass(name        ) {
  const found = content().classes.find((c     ) => c.name === name && !c.subclassOf);
  if (!found) throw new Error(`no SRD class called ${JSON.stringify(name)}`);
  return found;
}

/** Sizes come from the bundle as strings; narrow them once, here. */
export const sizeOf = (m     )               => (m.size ?? 'medium')                ;
