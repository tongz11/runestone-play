// The content registry (D8, D24).
//
// This module has no filesystem and no network. A host installs an already
// loaded bundle, and the engine reads it synchronously from there. That is what
// lets the same engine run under Node, in a browser, and in D18's Web Worker:
// only the two small adapters -- load-node.ts and load-web.ts -- know how bytes
// arrive.
import { checkCampaignContent } from './campaign-content.js?v=my825u0j';
import { packProblems,           } from './packs.js?v=my825u0j';
import { effectProblems,                  } from './effects.js?v=my825u0j';
import { withLater } from './again.js?v=my825u0j';
import { powerEffect, powerSpell } from './pack-powers.js?v=my825u0j';
import { withForms } from './forms.js?v=my825u0j';
                                                                                    
                                               
                                                                                   

                              
                        
                   
                  
                                 
                                    
 

/**
 * A painted battle map behind the grid (D35).
 *
 * The image keeps its own resolution; these numbers only say where the playing
 * grid sits on it, so any map can be used whatever it was drawn at.
 */
                           
                                                                 
               
                                                      
                   
                                                                  
                  
                  
                                                                               
                      
                       
                                                  
                  
 

                         
              
               
                 
                                                                                                   
                     
                                                                                                    
                                                   
                                                                                   
                                                                                                         
                      
                      
     
                                                                          
                                                         
                                                                             
                 
     
                                                                          
                    
                      
                                                                                                                                  
                                                                              
    
                       
 

                                
                     
                  
                
                 
                                              
             
     
                                                                             
                                                                          
                                                                      
     
                         
             
                                                                                                    
                          
                                                                                                                  
                             
                               
                                                               
                 
                                                                                      
                                        
                                                                                 
                    
 

                              
                        
               
                                   
 

                           
                                                                            
               
                     
                      
                                                                  
                    
              
                                                                     
                                                          
     
                                                                                
                                                                                
                                                                                
                                               
     
                            
                                                                                                                                    
                                         
     
                                                                            
                                                                            
                                                                          
     
                         
 

/** Declared, never inferred: the system is told what a creature is. */
                                  
                             
                                                     
                   
                                                                 
                    
                                                            
                               
                                                                            
                           
                               
                                                                                 
                      
                      
 

                                         
                                 
                                  
                                
                              
 

let installed                 = null;
/** Every pack on this device, the open rules first; and the character options as the bundle has them. */
let shelf         = [], plainOptions     , using = '';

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
  c.packs = on;
  if (plainOptions) c.characterOptions = { ...plainOptions, classes: Object.fromEntries(Object.entries     (plainOptions.classes).map(([k, cls]) => [k, withSubclasses(cls, on)])) };
}

/** A class with the subclasses of the packs in use after its own. */
function withSubclasses(cls     , packs        )      {
  const more = packs.flatMap(p => p.features.filter(f => f.subclass && f.class === cls.name).map(f => ({ key: `${p.key}:${f.subclass}`, name: f.subclass, alwaysPrepared: null })));
  const names = new Set(cls.subclasses.map((s     ) => s.name)), fresh = more.filter(s => !names.has(s.name) && Boolean(names.add(s.name)));
  return fresh.length ? { ...cls, subclasses: [...cls.subclasses, ...fresh] } : cls;
}

/** Put a pack on this device's shelf, in place of one with the same key; or take one off it. What is in use is asked for again after. */
export function shelve(pack      )       {
  if (shelf[0]?.key === pack.key) throw new Error('the open rules cannot be replaced');
  const [one] = withForms([pack], content().monsters), at = shelf.findIndex(p => p.key === pack.key);
  shelf = at < 0 ? [...shelf, one] : shelf.map((p, i) => (i === at ? one : p));
  using = '';
  // Its powers can be looked up from now on, whether or not it is in use: a fight may still be going on that has them.
  const c = content();
  for (const p of one.powers ?? []) {
    const fx = powerEffect(p);
    c.bySpellName.set(p.name.toLowerCase(), powerSpell(p));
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

export function baseClass(name        ) {
  const found = content().classes.find((c     ) => c.name === name && !c.subclassOf);
  if (!found) throw new Error(`no SRD class called ${JSON.stringify(name)}`);
  return found;
}

/** Sizes come from the bundle as strings; narrow them once, here. */
export const sizeOf = (m     )               => (m.size ?? 'medium')                ;
