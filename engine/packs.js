// Packs (D129): what classes and subclasses can do, as data.
//
// A pack is a JSON file with a list of features. Each says who has it, from
// which level, and what it gives in terms of what the engine can already do:
// a rule it bends (`flags`, features.ts), something to press (`spells`) or that
// goes off by itself (`when`, both magic.ts), or numbers on the sheet (`sheet`).
// A pack holds data and never code, so one from a player's own file is safe to
// read, and `packProblems` says in words what in it cannot be used.
//
// sim/content/packs/*.json are ours and go into every build. A file in
// sim/content/packs/private/ is only ever read on this computer.
//
// A pack may also say which classes the campaign can hire, and what is not in
// the rules data about each (classes.ts).
import { FLAGS,               } from './features.js?v=mye1qhee';
import { diceFor, triggerProblems } from './campaign-content.js?v=mye1qhee';
import { givesProblems,            } from './effects.js?v=mye1qhee';
import {                                                     } from './magic.js?v=mye1qhee';
                                                                         
import { baseClass } from './content.js?v=mye1qhee';
import { reactProblems,                         } from './reacts.js?v=mye1qhee';
                                          
import { ALTERS,            } from './alters.js?v=mye1qhee';
                                                   
                                                      
                                                             
                                            
import { FEAT_KEYS, featProblems, withRaised } from './feats.js?v=mye1qhee';
                                                         

/**
 * A number, the level of whoever has it, an ability's modifier (at least 1), or
 * a table: { "1": 2, "4": 3 } is 2 from level 1 and 3 from level 4. Or a column of
 * the class's own printed table: { "column": "Rages" }, where "1d6" is the 6. Or
 * several added up, ability modifiers as they are: ["dex", "level"].
 */
                                                                                                                                         
                                                                                                                                                     
                                                                                                                                                                                                           

                                                                                       

                              
               
                                                                                 
              
                                                                         
                
                
                                                                                                                      
                   
                                                       
                    
                                                                          
                
                                                 
                    
                
                                                                                                                                    
                                                                           
                                                         
                                                                                                         
                                                                                                   
                                   
                                                                                                                
                                                          
                   
                                                                                                         
                                                                                                                                                                                                                                                                           
                                                                                                        
                                                                      
                                                        
                                                           
                
                                                                                                   
                                                                                                                        
                                                           
                
                                                                                                         
                   
                                                                                                                    
              
     
                                                                                                                
                                                                                                                           
     
                                                                             
                                                                                                                                       
                   
                                                                
                  
                                                                 
                      
                                                                           
                       
                                                                                                                            
                 
                      
     
                                                                                                                        
                                                                                       
     
                                                                                                                                
                                                                    
                    
                                                                   
                   
                                                                                                             
                                                                  
                                                          
                  
 

/**
 * One thing that can be chosen. `card` says what it does; `level` is the class level it needs; `needs` names others
 * on the list that have to be chosen as well, or cantrips they have to know. `always` is for what is no spell of a list.
 * `skill` is one it teaches. `grants` is spells by the level they come at: cantrips, and others that are free once a mission.
 */
                                                                                                                                                                                                                                                                                                                                                                                                               

/** A feat (feats.ts): what an option can do, and who may take it. */
                                                                                                                            

/** `trades`: one style can be changed for another each level. `usual`: the styles that stand until somebody chooses. */
                                                                                                                                                                                    

/** A class the campaign can hire: what the rules data does not say about it. */
                            
                
                                                          
                  
                                                                                          
                   
                                                                                                                    
                    
                                                                                    
                     
                                                                                    
                 
                                                                
                                                                   
                                                               
                       
                                       
              
                                                                                                                          
                    
 

                                             
                                                                           
                                                                                          
                                                                                                                          
                                                                                                         
  

/** Where somebody comes from: what it raises, what they learned there, and the Origin feat it teaches. */
                                                                                                                  

/** As the character options keep it. What it owned is sold already: nobody here starts with a calligrapher's tools. */
export const backgroundRow = (pack      , b                ) => ({
  key: `${pack.key}:${b.name}`, name: b.name, abilityOptions: b.raises, skills: b.skills, feat: b.feat, toolProficiency: null, equipment: [{ label: 'A', items: [], gold: 50 }], ...(b.card ? { card: b.card } : {}),
});

                       
            
              
               
                                                
                  
                        
                          
                     
                                 
                                                                         
                       
                                                                                            
                       
                                                                      
             
 

const AMOUNTS = ['uses', 'plus', 'back', 'times', 'cost', 'die', 'least', 'flat']         ;
const SHEET = ['ac', 'bareAc', 'bareBase', 'faster', 'saves', 'speed', 'resist', 'unarmed', 'unarmedAs', 'hp', 'bond', 'bondSwings', 'fists', 'mediumDex', 'loads', 'blade'];
const TRAIT = ['reaches', 'stillAim', 'unweaves', 'sways', 'hems', 'bands', 'lowly', 'offers', 'squeezes', 'combos', 'floors', 'preys', 'shoots', 'rises', 'springs', 'strides', 'absorbs', 'wills', 'lobs', 'hushes', 'least', 'boosts', 'fullest', 'mendsOnes', 'turns', 'ward', 'castsAs', 'hearty', 'cooks', 'returns', 'defers', 'ricochets', 'torments', 'rethrows', 'pierces', 'halts', 'gives', 'while', 'needs', 'firstHit', 'getsUp', 'pounces', 'another', 'guards', 'spreads', 'reads', 'primes', 'softens', 'shakes', 'chains', 'kindles', 'alters', 'aura', 'honed', 'sees', 'steadies', 'fells'];
const CHOICE = ['name', 'card', 'shares', 'unarmed', 'ability', 'first', 'gives', 'with', 'dice', 'push', 'stride', 'slow', 'by', 'martial', 'lands', 'once', 'pool', 'cost', 'sneak', 'shield', 'melee', 'moved', 'bonus'];
const LANDS = ['sap', 'around', 'calls', 'failed', 'fits', 'wakes', 'dice', 'save', 'dc', 'push', 'condition', 'gives', 'until', 'onSave'];
const GROWS = ['ac', 'speed', 'acAtLeast'];
/** The same with a number wherever one would be worked out, for the check of its shape. */
const settledGives = (g     )      => (g && typeof g === 'object' ? { ...g, ...Object.fromEntries(GROWS.filter(k => g[k] !== undefined && typeof g[k] !== 'number').map(k => [k, 1])),
  ...(g.saveFlat ? { saveFlat: Object.fromEntries(Object.keys(g.saveFlat).map(k => [k, 1])) } : {}), ...(g.strikeFlat && typeof g.strikeFlat.flat !== 'number' ? { strikeFlat: { ...g.strikeFlat, flat: 1 } } : {}) } : g);
const STRIKES = ['name', 'card', 'count', 'pool', 'cost', 'needs'];
const NEEDS = ['noHeavyArmour', 'heavyArmour', 'able', 'bare', 'shield', 'bloodied'];
const KEYS = ['replaces', 'name', 'card', 'class', 'species', 'origin', 'covers', 'subclass', 'level', 'if', 'flags', 'spells', 'when', 'trait', 'choices', 'sheet', 'reacts', 'pools', 'missing', 'asks', 'lists', 'casts', 'discovers', 'savant', 'options', 'always', 'strikes', 'alters', 'forms', 'wilder', 'companion', 'training'];
const OPTION_KEYS = ['name', 'card', 'level', 'needs', 'always', 'flags', 'spells', 'when', 'trait', 'choices', 'sheet', 'reacts', 'pools', 'missing', 'alters', 'knows', 'training', 'form', 'sooner', 'companion', 'skill', 'grants'];
const ASKS = ['styles', 'order', 'strikes', 'expertise', 'skills'];
const CLASS_KEYS = ['class', 'looks', 'cantrip', 'spells', 'scores', 'main', 'kit', 'increases', 'book', 'changes'];
const ABILITY_NAMES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const SPELL_KEYS = ['spell', 'self', 'dc', 'toHit', 'pool', 'instead', 'seldom', 'loose', 'firm', 'halves', 'quick', 'opens', 'most', 'by', 'while', 'quiet', ...AMOUNTS];

/** A cell of a class's own table: "+2" is 2, and "1d6" is a 6-sided die. */
const cell = (cls                    , column        , level        )         =>
  Number(String(cls ? baseClass(cls)?.classTable?.[column]?.[String(level)] ?? 0 : 0).replace(/^\d*d(?=\d+$)/, '')) || 0;

export function amountAt(a        , level        , mods                , cls         )         {
  if (a === 'level') return level;
  if (typeof a === 'number') return a;
  if (typeof a === 'string') return Math.max(1, mods?.[a] ?? 0);
  if (Array.isArray(a)) return a.reduce        ((n, x) => n + (typeof x === 'string' && x !== 'level' ? mods?.[x] ?? 0 : amountAt(x, level)), 0);
  if ('column' in a) return cell(cls, String(a.column), level);
  const reached = Object.keys(a).map(Number).filter(l => l <= level);
  return reached.length ? amountAt(a[Math.max(...reached)], level, mods) : 0;
}

/** The features somebody has, in the order the packs list them. */
export function featuresFor(packs        , cls        , subclass                    , level        , picks                             , species = picks?.species)                {
  const chose = (f             )          => Object.entries(f.if ?? {}).every(([kind, key]) => {
    if (kind === 'options') return Object.values(picks?.options ?? {}).some(l => l.includes(key));
    const has = picks?.[kind                                  ];
    return Array.isArray(has) ? (has            ).includes(key) : has === key;
  });
  return packs.flatMap(p => p.features).filter(f =>
    (f.species ? f.species === species : f.class === cls && (!f.subclass || f.subclass === subclass)) && level >= f.level && !f.missing && chose(f))
    // What was chosen from a list is a feature like any other, after the one that offers it.
    .flatMap(f => [f, ...(f.options?.of ?? []).filter(o => picks?.options[f.name]?.includes(o.name) && !o.missing).map(o => ({ ...o, class: cls, level: f.level, of: f.name }))])
    // And so is a feat (feats.ts), and what a lineage grants (picks.ts).
    .concat(picks?.feats ?? [])
    // What a subclass has in place of something of its class.
    .filter((f, _, all) => !all.some(x => x.replaces?.includes(f.name) || (x.replaces && f.of && x.replaces.includes(f.of))));
}

                                                                  

/** Those features as what the engine reads: rules bent, things to press, things that happen by themselves, sheet numbers. */
export function gathered(list               , cls        , level        , mods                )                                                                                                                                                            {
  const alters          = [], pools         = [];
  const features                          = {}, spells              = [], does         = [], reacts          = [], traits          = [], choices                 = [], strikes            = [];
  // What a trait gives may grow with level, or be an ability.
  const grown = (g     )      => (g ? { ...g, ...Object.fromEntries(GROWS.filter(k => g[k] !== undefined).map(k => [k, amountAt(g[k], level, mods, cls)])), ...(g.saveFlat ? { saveFlat: Object.fromEntries(Object.entries        (g.saveFlat).map(([k, v]) => [k, amountAt(v, level, mods, cls)])) } : {}),
    ...(g.strikeFlat ? { strikeFlat: { ...g.strikeFlat, flat: g.strikeFlat.flat === true ? true : amountAt(g.strikeFlat.flat, level, mods, cls) } } : {}) } : g);
  const at = (o         = {})      => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === true || typeof v === 'string' && v !== 'level' ? v : amountAt(v          , level, Array.isArray(v) ? mods : undefined, cls)]));
  for (const f of list) {
    for (const [k, v] of Object.entries(f.flags ?? {})) features[k] = v === true ? true : amountAt(v          , level, mods, cls);
    for (const s of f.spells ?? []) {
      const out                          = { ...s };
      for (const k of AMOUNTS) if (s[k] !== undefined) out[k] = amountAt(s[k] , level, mods, cls);
      spells.push(out                        );
    }
    for (const x of f.pools ?? []) pools.push({ name: x.name, uses: amountAt(x.uses, level, mods, cls), back: x.back === undefined ? 0 : amountAt(x.back, level, mods, cls) });
    for (const x of f.reacts ? [f.reacts].flat() : []) {
      const does = Object.fromEntries(Object.entries(x.does).map(([k, v]) => [k, typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([y, n]) => [y, n === true || y === 'pool' || y === 'to' || y === 'save' || n === 'spell' ? n : amountAt(n          , level, mods, cls)])) : v]));
      reacts.push({ ...x, name: f.name, does, ...(x.plus !== undefined ? { plus: amountAt(x.plus          , level, mods, cls) } : {}), ...(x.costs ? { costs: Object.fromEntries(Object.entries(x.costs).map(([k, v]) => [k, v === true || k === 'pool' ? v : amountAt(v          , level, mods, cls)])) } : {}), ...(x.back ? { back: at(x.back) } : {}) }         );
    }
    if (f.trait) {
      const { firstHit, primes, aura, fells, ...rest } = f.trait;
      const { saveAll, ...gives } = aura?.gives ?? {};
      traits.push({ ...rest, ...(rest.gives ? { gives: grown(rest.gives) } : {}), name: f.name, ...(rest.defers ? { defers: { ...rest.defers, less: Math.max(1, amountAt(rest.defers.less       , level, mods, cls)) } } : {}), ...(aura ? { aura: { feet: aura.feet, gives: { ...gives, ...(saveAll !== undefined ? { saveAll: amountAt(saveAll, level, mods, cls) } : {}) } } } : {}), ...(primes ? { primes: at(primes) } : {}), ...(fells ? { fells: { ...fells, temp: Math.max(1, amountAt(fells.temp, level, mods, cls)) } } : {}), ...(firstHit ? { firstHit: { ...firstHit, ...(firstHit.plus !== undefined ? { plus: amountAt(firstHit.plus          , level, mods, cls) } : {}), die: amountAt(firstHit.die          , level, mods, cls), count: amountAt(firstHit.count, level, mods, cls) } } : {}) });
    }
    for (const x of f.choices ?? []) choices.push({ ...x, ...(x.lands?.dice ? { lands: { ...x.lands, dice: { type: x.lands.dice.type, ...Object.fromEntries((['count', 'die', 'plus']         ).flatMap(k => (x.lands .dice [k] === undefined ? [] : [[k, amountAt(x.lands .dice [k]          , level, mods, cls)]]))) } } } : {}), name: x.name ?? f.name, of: f.name }                );
    for (const x of f.strikes ?? []) strikes.push({ ...x, count: amountAt(x.count, level, mods, cls) });
    // An option of a list goes by the list's name on the card.
    for (const x of f.alters ?? []) alters.push({ ...x, name: x.name ?? f.name, of: f.of ?? f.name, ...Object.fromEntries((['spares', 'rerolls', 'adds', 'hitDice']         ).flatMap(k => (x[k] === undefined ? [] : [[k, amountAt(x[k] , level, mods, cls)]]))) }         );
    if (f.when || f.sheet) does.push({ item: f.name, power: { ...sheetAt(f.sheet, level, cls), ...(f.when ? { when: f.when.map(t => ({ ...t, ...(t.uses === undefined ? {} : { uses: amountAt(t.uses          , level, mods, cls) }), ...Object.fromEntries((['heal', 'dice', 'temp']         ).filter(k => t[k] !== undefined).map(k => [k, diceFor(t[k], level, mods)])) })) } : {}) }, feature: true });
  }
  if (spells.length) does.unshift({ item: cls, power: { spells }, feature: true });
  return { features: features            , does, ...(reacts.length ? { reacts } : {}), ...(traits.length ? { traits } : {}), ...(choices.length ? { choices } : {}), ...(strikes.length ? { strikes } : {}), ...(alters.length ? { alters } : {}), ...(pools.length ? { pools } : {}) };
}

const sheetAt = ({ faster, unarmed, fists, hp, bondSwings, ...rest }        = {}, level        , cls        )        => ({
  ...rest, ...(bondSwings !== undefined ? { bondSwings: amountAt(bondSwings, level, undefined, cls) } : {}), ...(hp !== undefined ? { hp: amountAt(hp, level, undefined, cls) } : {}), ...(faster ? { faster: { ...faster, feet: amountAt(faster.feet, level, undefined, cls) } } : {}),
  ...(fists ? { fists: { die: amountAt(fists.die, level, undefined, cls), ...(fists.bare === undefined ? {} : { bare: amountAt(fists.bare, level, undefined, cls) }) } } : {}),
  ...(unarmed ? { unarmed: { ...unarmed, die: amountAt(unarmed.die, level, undefined, cls) } } : {}),
});

/** Everything in a pack that this build cannot use, each as a sentence. Empty means it can all be played. */
export function packProblems(pack     , spellKnown                           )           {
  const out           = [], plain = (x         )                           => typeof x === 'object' && x !== null && !Array.isArray(x);
  if (!plain(pack) || !Array.isArray(pack.features)) return ['This is not a pack: it has no list of features.'];
  if (pack.format !== 1) out.push(`It is written in format ${JSON.stringify(pack.format)}, and this build reads format 1.`);
  if (typeof pack.key !== 'string' || !/^[a-z0-9-]+$/.test(pack.key)) out.push('Its key has to be small letters, digits and dashes.');
  if (typeof pack.name !== 'string' || !pack.name) out.push('It has no name.');
  const number = (a         )          => a === 'level' || Number.isFinite(a) || (Array.isArray(a) && a.length > 0 && a.every(x => x === 'level' || ABILITY_NAMES.includes(x) || Number.isFinite(x))) || (plain(a) && Object.keys(a).length === 1 && typeof a.column === 'string')
    || (plain(a) && Object.keys(a).length > 0 && Object.entries(a).every(([l, n]) => Number(l) >= 1 && Number(l) <= 20 && Number.isFinite(n)));
  // A count of uses may also be an ability's modifier, on its own or in a table.
  const ability = (a         )          => ABILITY_NAMES.includes(a          );
  const amount = (a         )          => ability(a) || number(a)
    || (plain(a) && Object.keys(a).length > 0 && Object.entries(a).every(([l, n]) => Number(l) >= 1 && Number(l) <= 20 && (ability(n) || Number.isFinite(n))));
  const names = (a         )          => Array.isArray(a) && a.length > 0 && a.every(x => typeof x === 'string' && x !== '');
  for (const c of pack.classes ?? []) {
    const say = (what        )       => { out.push(`${typeof c?.class === 'string' ? c.class : 'A class'}: ${what}.`); };
    if (!plain(c) || typeof c.class !== 'string') { say('does not say which class it is'); continue; }
    for (const k of Object.keys(c)) if (!CLASS_KEYS.includes(k)) say(`nothing here knows what "${k}" is`);
    if (!names(c.looks)) say('needs a list of looks');
    for (const s of [...(c.spells ?? []), ...(c.cantrip ? [c.cantrip] : [])]) if (!spellKnown(s)) say(`no spell here is called ${JSON.stringify(s)}`);
    if (c.scores !== undefined && !(names(c.scores) && c.scores.every(ability))) say('"scores" lists abilities');
    if (c.main !== undefined && !ability(c.main)) say('"main" is an ability');
    if (c.changes !== undefined && c.changes !== 'level') say('"changes" can only be "level"');
  }
  // `otherwise`: an option does something in a way of its own.
  const each = (f     , i        , otherwise = false)       => {
    if (!plain(f)) { out.push(`Feature ${i + 1} is not a feature.`); return; }
    const say = (what        )       => { out.push(`${typeof f.name === 'string' && f.name ? f.name : `Feature ${i + 1}`}: ${what}.`); };
    if (typeof f.name !== 'string' || !f.name) say('it has no name');
    if (typeof (f.species ?? f.class) !== 'string' || !(f.species ?? f.class)) say('it does not say whose it is');
    if (f.covers !== undefined && !names(f.covers)) say('"covers" lists names');
    if (f.replaces !== undefined && !(names(f.replaces) && typeof f.subclass === 'string')) say('"replaces" is for a subclass, and lists features of its class');
    if (f.origin !== undefined && f.origin !== true) say('"origin" can only be true');
    if (f.card !== undefined && typeof f.card !== 'string') say('its "card" is plain words');
    if (!Number.isInteger(f.level) || f.level < 1 || f.level > 20) say('its level has to be 1 to 20');
    for (const k of Object.keys(f)) if (!KEYS.includes(k)) say(`nothing here knows what "${k}" is`);
    for (const k of Object.keys(f.if ?? {})) if (!['styles', 'order', 'strikes', 'options'].includes(k)) say(`nobody is asked to choose "${k}"`);
    for (const [k, v] of Object.entries(f.flags ?? {})) {
      const kind = Object.hasOwn(FLAGS, k) ? FLAGS[k                  ] : null;
      if (!kind) say(`no rule here is called "${k}"`);
      else if (kind === 'yes' ? v !== true : !number(v) && !ability(v)) say(`"${k}" has to be ${kind === 'yes' ? 'true' : 'a number, "level", an ability or a table by level'}`);
    }
    if (f.casts !== undefined && !(typeof f.subclass === 'string' && ability(f.casts?.ability) && [2, 3].includes(f.casts?.slots) && typeof f.casts?.list === 'string' && plain(f.casts?.prepared))) say('"casts" is for a subclass, and needs an ability, a list, "slots" of 2 or 3 and how many are "prepared"');
    for (const s of f.spells ?? []) {
      if (typeof s?.spell !== 'string' || !spellKnown(s.spell)) { say(`no spell or power here is called ${JSON.stringify(s?.spell)}`); continue; }
      for (const k of Object.keys(s)) if (!SPELL_KEYS.includes(k)) say(`${s.spell} has a "${k}" that means nothing here`);
      if (s.by !== undefined && !ability(s.by)) say(`${s.spell} is cast "by" an ability`);
      for (const k of AMOUNTS) if (s[k] !== undefined && !amount(s[k])) say(`the "${k}" of ${s.spell} has to be a number, "level" or a table by level`);
    }
    for (const p of f.pools ?? []) if (typeof p?.name !== 'string' || !p.name || !amount(p.uses) || (p.back !== undefined && !amount(p.back))) say('a pool needs a name and how many "uses" are in it');
    for (const t of f.when ?? []) {
      for (const wrong of triggerProblems(t ?? {})) say(`something it does by itself ${wrong}`);
      if (t?.uses !== undefined && !amount(t.uses)) say('how often something "uses" is a number or a table by level');
    }
    for (const k of Object.keys(f.sheet ?? {})) if (!SHEET.includes(k)) say(`the sheet has no "${k}"`);
    if (f.sheet?.bareBase !== undefined && !ability(f.sheet.bareBase?.add)) say('"bareBase" needs an ability to "add"');
    if (f.sheet?.faster !== undefined && !(number(f.sheet.faster?.feet) && ['heavy', 'armour', 'bare'].includes(f.sheet.faster.without))) say('"faster" needs "feet", and to be "without" heavy, armour or bare');
    if (f.sheet?.unarmed !== undefined && !(number(f.sheet.unarmed?.die) && ability(f.sheet.unarmed.ability))) say('"unarmed" needs a die and an ability');
    const bond = f.sheet?.bond;
    if (bond !== undefined && !(ability(bond?.ability) && names(bond.types) && typeof bond.conjures === 'string')) say('"bond" needs an ability, types and the weapon it "conjures"');
    if (f.sheet?.bondSwings !== undefined && !number(f.sheet.bondSwings)) say('"bondSwings" is a number of attacks');
    if (f.sheet?.unarmedAs !== undefined && !names(f.sheet.unarmedAs)) say('"unarmedAs" lists damage types');
    if (f.trait !== undefined) {
      const t = plain(f.trait) ? f.trait : {};
      if (!TRAIT.some(k => k !== 'while' && k !== 'needs' && k in t)) say('"trait" gives nothing');
      for (const k of Object.keys(t)) if (!TRAIT.includes(k)) say(`"trait" has a "${k}" that means nothing here`);
      for (const wrong of givesProblems('trait.gives', settledGives(t.gives))) say(wrong.replace(/\.$/, ''));
      if (t.aura !== undefined) {
        if (!Number.isFinite(t.aura?.feet) || !plain(t.aura?.gives)) say('"aura" needs feet, and what it gives');
        if (t.aura?.gives?.saveAll !== undefined && !amount(t.aura.gives.saveAll)) say('"saveAll" is a number, or an ability');
        for (const wrong of givesProblems('trait.aura.gives', t.aura?.gives)) say(wrong.replace(/\.$/, ''));
      }
      if (t.while !== undefined && !names(t.while)) say('"while" lists what has to be on them');
      if (t.needs !== undefined && !NEEDS.includes(t.needs)) say(`"needs" is one of ${NEEDS.join(', ')}`);
      if (t.primes !== undefined && !(typeof t.primes?.pool === 'string' && number(t.primes.die) && number(t.primes.flat))) say('"primes" needs a pool, a die and a flat number');
      if (t.softens !== undefined && !Number.isFinite(t.softens?.perLevel)) say('"softens" needs how much perLevel');
      if (t.shakes !== undefined && !names(t.shakes)) say('"shakes" lists conditions');
      if (t.chains !== undefined && !(typeof t.chains === 'string' && spellKnown(t.chains))) say('"chains" names a power');
      if (t.firstHit !== undefined && !((t.firstHit?.ability === undefined || ability(t.firstHit.ability)) && number(t.firstHit?.count) && number(t.firstHit.die))) say('"firstHit" needs a count and a die, and an ability if it names one');
      if (t.kindles !== undefined && !(typeof t.kindles?.type === 'string' && ability(t.kindles.ability))) say('"kindles" needs a damage type and an ability');
      if (t.alters !== undefined && !Number.isInteger(t.alters)) say('"alters" in a trait is a number');
      if (t.honed !== undefined && !((typeof t.honed?.school === 'string' || t.honed?.rolls === true) && Number.isFinite(t.honed.far)) && !(typeof t.honed?.spell === 'string' && spellKnown(t.honed.spell) && (t.honed.adds === undefined || ability(t.honed.adds)))) say('"honed" names a spell, and an ability if it "adds" one');
      if (t.sees !== undefined && !Number.isFinite(t.sees?.dark)) say('"sees" needs how far in the "dark"');
      if (t.steadies !== undefined && t.steadies !== true && !((typeof t.steadies?.school === 'string' || t.steadies?.school === undefined) && (t.steadies.never === true || t.steadies.adds === 'spell' || ability(t.steadies.adds)))) say('"steadies" is true, or a school with what it "adds" or "never"');
      if (t.fells !== undefined && !(amount(t.fells?.temp) && Number.isFinite(t.fells.near))) say('"fells" needs "temp" and how "near"');
      if (t.another !== undefined && !Number.isFinite(t.another?.within)) say('"another" needs how far "within"');
      if (t.spreads !== undefined && !(typeof t.spreads?.mark === 'string' && Number.isFinite(t.spreads.feet))) say('"spreads" needs a mark and feet');
      if (t.reads !== undefined && typeof t.reads !== 'string') say('"reads" names a mark');
      if (t.getsUp !== undefined && !(ability(t.getsUp?.ability) && ['dc', 'step', 'perLevel'].every(k => Number.isFinite(t.getsUp[k])))) say('"getsUp" needs an ability, a dc, a step and hit points perLevel');
    }
    for (const x of f.choices ?? []) {
      for (const k of Object.keys(x ?? {})) if (!CHOICE.includes(k)) say(`a choice has a "${k}" that means nothing here`);
      for (const wrong of givesProblems('a choice\'s gives', x?.gives)) say(wrong.replace(/\.$/, ''));
      if (typeof x?.card !== 'string' || !x.card) say('a choice needs a "card": plain words for what it does');
      if (x?.dice !== undefined && !(Number.isInteger(x.dice?.count) && Number.isInteger(x.dice?.die))) say('a choice\'s "dice" need a count and a die');
      const l      = x?.lands;
      if (l !== undefined) {
        for (const k of Object.keys(l ?? {})) if (!LANDS.includes(k)) say(`"lands" has a "${k}" that means nothing here`);
        if (l?.save !== undefined && !(ability(l.save) && ability(l.dc))) say('"lands" with a save needs the ability of its "dc"');
        for (const wrong of [...givesProblems('lands.gives', l?.gives), ...givesProblems('lands.onSave.gives', l?.onSave?.gives)]) say(wrong.replace(/\.$/, ''));
      }
    }
    for (const x of f.strikes ?? []) {
      for (const k of Object.keys(x ?? {})) if (!STRIKES.includes(k)) say(`"strikes" has a "${k}" that means nothing here`);
      if (typeof x?.name !== 'string' || typeof x?.card !== 'string' || !number(x?.count)) say('"strikes" needs a name, a card and a count');
      if (x?.needs !== undefined && !NEEDS.includes(x.needs)) say('"needs" is noHeavyArmour, able or bare');
    }
    for (const x of f.alters ?? []) {
      for (const k of Object.keys(x ?? {})) if (!['name', 'card', 'pool', 'cost', 'beside', 'schools', 'list', 'once', ...ALTERS].includes(k)) say(`"alters" has a "${k}" that means nothing here`);
      if (typeof x?.card !== 'string' || (typeof x?.pool === 'string') !== Number.isInteger(x?.cost)) say('"alters" needs a card, and a pool and a cost or neither');
      if (ALTERS.filter(k => k in (x ?? {})).length !== 1) say('"alters" does one thing to a spell');
    }
    for (const x of f.reacts === undefined ? [] : [f.reacts].flat()) {
      for (const wrong of reactProblems(x, amount)) say(wrong);
      if (typeof x?.does?.power === 'string' && !spellKnown(x.does.power)) say(`no power here is called ${JSON.stringify(x.does.power)}`);
    }
    for (const [k, v] of Object.entries(f.asks ?? {})) {
      if (k === 'from' || k === 'usual') { if (!names(v)) say(`"${k}" is a list`); } else if (k === 'trades') { if (v !== true) say('"trades" can only be true'); } else if (!ASKS.includes(k) || !number(v)) say(`nobody is asked to choose "${k}" that way`);
    }
    if (f.lists !== undefined && !names(f.lists)) say('"lists" names spell lists');
    const d = f.discovers;
    if (d !== undefined && !(plain(d) && Number.isInteger(d.count) && names(d.lists) && names(d.usual) && d.usual.every(spellKnown))) say('"discovers" needs a count, lists and usual spells');
    if (f.savant !== undefined && typeof f.savant !== 'string') say('"savant" names a school');
    if (f.always !== undefined && !(names(f.always) && f.always.every(spellKnown))) say('"always" names spells');
    if (f.wilder !== undefined && !(typeof f.subclass === 'string' && plain(f.wilder) && (f.wilder.cr === undefined || (plain(f.wilder.cr) && number(f.wilder.cr))) && (f.wilder.ac === undefined || (number(f.wilder.ac?.base) && ability(f.wilder.ac.add))))) say('"wilder" is for a subclass: challenge ratings by level, an "ac", or how many "temp" a level');
    const beasts = f.forms;
    if (beasts !== undefined && !(plain(beasts) && plain(beasts.choose) && number(beasts.choose) && plain(beasts.cr) && number(beasts.cr) && Number.isInteger(beasts.fly) && names(beasts.usual))) say('"forms" needs how many to "choose" and the highest "cr" by level, the level they "fly" from, and the "usual" ones');
    const o = f.options;
    if (o !== undefined) {
      if (!plain(o) || !number(o.choose) || !Array.isArray(o.of) || !o.of.length) say('"options" needs how many to "choose", and a list "of" them');
      else {
        if (o.changes !== undefined && !['rest', 'level'].includes(o.changes)) say('"changes" is rest or level');
        o.of.forEach((x     , n        ) => {
          for (const k of Object.keys(x ?? {})) if (!OPTION_KEYS.includes(k)) say(`${x.name ?? 'an option'} has a "${k}" that means nothing here`);
          if (typeof x?.card !== 'string' || !x.card) say('an option needs a "card": plain words for what it does');
          if (!plain(x)) return;
          const { card, needs, knows, training, form, skill, grants, ...rest } = x;
          if (skill !== undefined && (typeof skill !== 'string' || !skill)) say(`${x.name}: "skill" is one skill`);
          if (grants !== undefined && !(plain(grants) && Object.entries(grants).every(([l, n]) => Number(l) >= 1 && Number(l) <= 20 && names(n) && (n            ).every(spellKnown)))) say(`${x.name}: "grants" lists spells by level`);
          if (knows !== undefined && !(Number.isInteger(knows) && knows > 0)) say(`${x.name}: "knows" is a number of cantrips`);
          if (training !== undefined && !names(training)) say(`${x.name}: "training" lists kinds of armour and weapons`);
          if (needs !== undefined && !(names(needs) && needs.every((k        ) => spellKnown(k) || o.of.some((y     ) => y?.name === k)))) say(`${x.name} needs something that is neither on the list nor a spell`);
          each({ ...rest, class: f.class ?? f.species, level: x.level ?? f.level }, n, Boolean(knows || training || form || skill || grants || pack.features.some((y     ) => y?.if?.options === x.name)));
        });
      }
    }
    const does = f.flags || f.spells || f.when || f.trait || f.choices || f.strikes || f.alters || f.sheet || f.training || f.reacts || f.pools || f.asks || f.lists || f.casts || d || f.savant || f.always || f.forms || f.wilder || f.companion || f.origin || o || otherwise;
    if (!f.missing && !does) say('it does nothing, and does not say it is missing');
  };
  pack.features.forEach((f     , i        ) => each(f, i));
  for (const b of Array.isArray(pack.backgrounds) ? pack.backgrounds : []) {
    const names = (x         , n        )          => Array.isArray(x) && x.length === n && new Set(x).size === n && x.every(y => typeof y === 'string');
    if (!plain(b) || typeof b.name !== 'string' || !b.name) { out.push('A background has no name.'); continue; }
    if (!names(b.raises, 3) || !b.raises.every((a        ) => ABILITY_NAMES.includes(a))) out.push(`${b.name}: "raises" names three abilities.`);
    if (!names(b.skills, 2)) out.push(`${b.name}: "skills" names two skills.`);
    if (typeof b.feat !== 'string' || !b.feat) out.push(`${b.name}: "feat" names an Origin feat.`);
    for (const k of Object.keys(b)) if (!['name', 'card', 'raises', 'skills', 'feat'].includes(k)) out.push(`${b.name}: nothing here knows what "${k}" is.`);
  }
  (Array.isArray(pack.feats) ? pack.feats : []).forEach((f     , i        ) => {
    if (!plain(f)) { out.push(`Feat ${i + 1} is not a feat.`); return; }
    out.push(...featProblems(f, spellKnown).map(p => `${typeof f.name === 'string' && f.name ? f.name : `Feat ${i + 1}`}: ${p}.`));
    // The rest of it is what any feature can be.
    const body = Object.fromEntries(Object.entries(withRaised(f       )).filter(([k]) => !FEAT_KEYS.includes(k)));
    each({ ...body, name: f.name, class: 'any', level: 1 }, i, true);
  });
  return out;
}
