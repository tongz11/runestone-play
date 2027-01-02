// Timed effects (D129, block 1a): what is on somebody for a while, and what it changes.
//
// A Boon with `gives` is a bundle of changes. `sim/content/effects.json` says which spell
// gives which, so nothing in code names a spell. Every rule asks here, in the one place
// where that rule already lives, so a preview, the AI and the real roll read one answer.
// Pure: no dice are rolled here but by `rollSigned`, and nothing here needs a fight.
                                                      
import { holds } from './traits.js?v=mye1qhee';
import { content } from './content.js?v=mye1qhee';
import { meets, standing, under } from './traits.js?v=mye1qhee';
import { aurasOn, inHalo } from './auras.js?v=mye1qhee';
                                        
                                    
                                                                                                               

                                                
/** `melee`: only on hits with a melee weapon or an Unarmed Strike. */
                                                                                           

/** The changes a boon can make. A die is signed: -4 takes 1d4 away. */
                        
              
                                          
                     
                                                               
                  
                 
                      
                                                
                 
                                                 
                   
                 
                  
                                                                         
                     
                                                 
                       
                                                       
                        
                                           
                    
                     
                   
                    
                                         
                                              
                                                         
                   
                                                     
                                 
                                          
                                                                                    
                    
                                                             
                               
                                                                                                             
                                                           
                    
                                                                       
                    
                                                                                    
                      
                      
                        
                                                                                                
                           
                                                                                                      
                                           
                                                 
                           
                                                                                                      
                                                                               
                                                                
                         
                                                                                                                   
                   
                     
                                                         
                  
                                           
                   
                                                                    
                     
                                                            
                   
                   
                       
                                                                          
                  
               
                                     
               
                                                                            
                    
                                             
               
                                         
                     
                                           
                    
                                                                                    
                   
                                                                            
               
                                                  
                    
                   
                       
                              
                                                
                  
                                                        
                   
                                                                                                 
                                          
                                                                                                           
                                                                                                                                                                                
                                                                                 
                   
                                                                    
                  
                    
                                                                        
                                                    
                                                                                                        
                      
                                                   
                   
                                                                                                  
                  
                                                                                                              
                                                                                                                                                        
                                                                                                                     
                  
                                                   
                
                                                                            
               
 

/** Away from whoever is behind it; nothing; let go of everything; down on the ground; Confusion's table; their bidding. */
export const ORDERS = ['flee', 'halt', 'drop', 'grovel', 'muddled', 'obey']         ;
                                          

/**
 * Something that goes on only while it is fed: Rage. It lasts to the end of the holder's
 * next turn, and each thing in `kept` done on their turn takes it one turn further, as
 * does the Bonus Action it began with. Being Incapacitated ends it.
 */
                            
                                    
               
 

/** An area a spell leaves on the ground, where its words are not enough to build it from. */
                           
                                                                               
                                                                                     
                                                                        
                    
                                    
                   
                                                                     
               
                                            
                  
                                                                            
                                                                               
                  
                                                                    
              
                                              
                
                                             
                
                                    
                
                                                            
                 
                                                                               
                                                          
                                              
                                          
                
                  
 

export const THINGS = ['weapon', 'sphere', 'beam', 'pack', 'spirit', 'hound', 'fey']         ;
                                              

/** What a spell leaves to do on later turns, until it ends (again.ts). */
                            
                                                      
               
               
                                             
                                    
                                                                  
                               
                                 
                              
                                                                                                                     
                 
              
                                                                  
                
                                        
              
 

                               
               
                                  
               
                                                         
                
                                                                        
                                                           
                                                                              
               
                
 

export const WALLS = ['fire', 'thorns', 'wind', 'blades', 'stone', 'ice', 'force', 'air']         ;
                                            
/** A wall drawn on the board (encounter/walls.ts). What it does to those in it is its `zone`, unless it is solid. */
                           
                 
                               
                  
                  
                                           
                
                                                                                                 
                
               
                    
                                                                                             
                                                                                          
           
                 
                                                                            
                                                                               
                 
                                                                        
                   
                                                                
                    
                                                   
                                                                                                 
    
 

/** What a spell of this kind does, as effects.json says it. */
                              
                                                                       
                                  
                    
                                                                        
                  
                                                                                                                       
                                                  
                                                                
                
                                                              
                  
                                                                            
                           
                                                                 
                  
                                                                 
                                           
                                                                  
               
                                                 
                  
                                                                                                         
                             
                                                      
                                            
                           
               
                                                                                                                                                                                
                                                                                                                                                                                                                              
                                                                                                      
                                                                       
                                                             
                 
                                                                                                                 
                                         
                                  
               
     
                                                                                  
                                                                                            
     
                           
                                                                                                        
                                                              
                                                                              
                                       
                                                                 
                                                              
                                         
                
                                                                 
                         
                                                                                                               
                
                                                                           
               
                                                                                       
                                                                            
                                                            
                  
                  
                                                                    
                           
                                                                                                             
                   
                  
                                                  
                 
                                                                                                               
                           
     
                                                                                                                       
                                                         
     
                                                                           
                                                                                                                      
                
                 
                                                        
                                                    
                                                                                                             
                 
                      
                                                                                
                 
                                                 
                                                                                                                                
                            
                    
                                                            
                               
                                                                                                  
                                                                                           
                               
               
                
              
                                                                              
                   
                                                          
                
                                                                                                                               
                                      
                                                                                                               
                         
                                                                                  
                            
                          
                                
               
                                                                 
                         
                                       
                                                             
                                                                                               
                                                                                   
                                                                                     
                                                                                     
                                                                                        
               
               
                                              
               
                                                                                 
                
                                                     
                          
                                                                                                                           
                             
                                                                                                             
                       
                                                                                 
                
                                                                             
             
                                            
                    
                    
                                                                                                                                           
                          
                                                                                   
                                                                         
                                                                                         
                 
 

const GIVES = [
  'ac', 'acAtLeast', 'acBare', 'speed', 'speedTimes', 'reach', 'healDie', 'attacks', 'attacked', 'against', 'attacksCaster', 'attackedCaster', 'attacksStr',
  'attackDie', 'saveDie', 'checkDie', 'saves', 'saveFlat', 'saveAll', 'savesAgainst', 'checks', 'checksBest', 'deathSaves', 'hits',
  'weaponLess', 'damageLess', 'resist', 'resistOne', 'less', 'lessOne', 'immune', 'eachTurn', 'hurtsBack', 'warded', 'noReactions', 'oneThing',
  'oneAttack', 'extraAction', 'fumbles', 'deathWard', 'seesInvisible', 'freeMove', 'climb', 'fly', 'trueEyes', 'maxHealing', 'noHealing',
  'noOpportunity', 'immuneDamage', 'silenced', 'noCasting', 'casting', 'strikeFlat', 'initiative', 'checksAs', 'marked', 'onLeaving', 'wades', 'jumpTimes', 'jumpFeet', 'wields', 'inert', 'images', 'arms', 'shared',
  'order', 'oneOf', 'savesCaster', 'steadyTen', 'parries', 'surefoot',
];
const SWAYS = ['attacks', 'attacked', 'attacksCaster', 'attackedCaster', 'attacksStr', 'checksBest', 'deathSaves', 'initiative', 'onLeaving'];
const ENTRY = [
  'inspires', 'rouses', 'to', 'card', 'gives', 'foe', 'targets', 'only', 'saveEnds', 'harm', 'condition', 'worsens', 'wakes', 'passes', 'onSave',
  'then', 'lifts', 'strike', 'unarmoured', 'worth', 'held', 'war', 'purges', 'follows', 'lasts', 'spentBy', 'later', 'miss', 'chooses', 'bursts', 'leaps',
  'burst', 'sameDice', 'zone', 'strikeMore', 'saveNow', 'bigAdvantage', 'escapes', 'restores', 'stabilises', 'rangeAt', 'ends', 'curse', 'state', 'moves', 'temp', 'withTemp',
  'reads', 'again', 'laterUse', 'striker', 'drains', 'orElse', 'onceSafe', 'repeats', 'metal', 'acts', 'other', 'weapon', 'swings', 'answers',
  'words', 'drops', 'bolts', 'eased', 'unseen', 'tends', 'beams', 'bonded', 'topples', 'teleports', 'calls', 'hides', 'wall', 'unmakes',
];
const AGAIN = ['name', 'card', 'cost', 'as', 'rule', 'moves', 'rams', 'from', 'same'];
/** An entry with one of these is resolved some other way than by putting something on somebody. */
const byItself = (x             )          => Boolean(x.laterUse || x.follows || x.zone || x.striker || x.swings || x.answers || x.drains || x.beams || x.teleports || x.calls || x.wall || x.unmakes);

/** What in a bundle of changes the engine cannot use, in words. */
export function givesProblems(where        , g         )           {
  if (g === undefined) return [];
  if (!g || typeof g !== 'object') return [`${where} must be an object.`];
  return Object.entries(g).flatMap(([key, v]) => {
    if (!GIVES.includes(key)) return [`${where} has "${key}", which the engine does not know.`];
    if (key === 'order' && !(ORDERS                      ).includes(v)) return [`${where}.order must be one of ${ORDERS.join(', ')}.`];
    return SWAYS.includes(key) && v !== 'advantage' && v !== 'disadvantage' ? [`${where}.${key} must be "advantage" or "disadvantage".`] : [];
  });
}

/** What in effects.json cannot be used, in words. */
export function effectProblems(file                             , isSpell                           )           {
  const out           = [];
  const bundle = (where        , g         )       => { out.push(...givesProblems(where, g)); };
  for (const [name, entry] of Object.entries(file)) {
    if (!isSpell(name)) out.push(`"${name}" is not a spell in this build.`);
    for (const key of Object.keys(entry)) if (!ENTRY.includes(key)) out.push(`${name} has "${key}", which the engine does not know.`);
    if (!byItself(entry) && !(entry.again && !entry.to) && !['ally', 'self', 'foe', 'either'].includes(entry.to)) out.push(`${name}.to must be ally, self, foe or either.`);
    const a = entry.again;
    if (a) {
      for (const key of Object.keys(a)) if (!AGAIN.includes(key)) out.push(`${name}.again has "${key}", which the engine does not know.`);
      if (!a.name || !a.card) out.push(`${name}.again needs a name and a card.`);
      if (!['action', 'bonus', 'free'].includes(a.cost)) out.push(`${name}.again.cost must be action, bonus or free.`);
    }
    for (const kind of [entry.zone?.thing, entry.striker?.thing]) if (kind && !THINGS.includes(kind)) out.push(`${name} puts a "${kind}" on the board, which cannot be drawn.`);
    if (entry.wall && !(WALLS.includes(entry.wall.look) && Number.isInteger(entry.wall.squares) && Boolean(entry.wall.solid) !== Boolean(entry.zone))) out.push(`${name}.wall needs a look, a length in squares, and either "solid" or a "zone" beside it.`);
    if (entry.follows && !['hit', 'fail'].includes(entry.follows)) out.push(`${name}.follows must be hit or fail.`);
    bundle(`${name}.zone.gives`, entry.zone?.gives);
    if (typeof entry.card !== 'string' || !entry.card) out.push(`${name} needs a "card": plain words for what it does.`);
    bundle(`${name}.gives`, entry.gives);
    for (const [word, w] of Object.entries(entry.words ?? {})) bundle(`${name}.words.${word}`, w.gives);
    bundle(`${name}.foe`, entry.foe);
    bundle(`${name}.onSave.gives`, entry.onSave?.gives);
    bundle(`${name}.then.gives`, entry.then?.gives);
    if (entry.moves && !['now', 'later'].includes(entry.moves)) out.push(`${name}.moves is now or later.`);
    if (entry.temp && !(Number.isInteger(entry.temp.count) && Number.isInteger(entry.temp.die))) out.push(`${name}.temp needs a count and a die.`);
    if (entry.state && !(Array.isArray(entry.state.kept) && entry.state.kept.every(k => ['attack', 'forcedSave'].includes(k)))) out.push(`${name}.state.kept lists attack and forcedSave.`);
  }
  return out;
}

/** Whatever effects.json says about a spell. */
export const ruleOf = (spell        )                          => content().effects?.[spell];
/** A spell that is cast as an effect: not one whose own numbers come first, or that only marks the ground. */
export const effectOf = (spell        )                          => {
  const rule = ruleOf(spell);
  return rule?.to && !byItself(rule) ? rule : undefined;
};

// ------------------------------------------------------------ what is on somebody

                                                                                                                                     
/** Every bundle on somebody, with the boon it came in; what their own features give comes as if in one (traits.ts). */
const bundles = (c        , about                        = () => true)                  => [
  ...(c.boons ?? []).flatMap(b => (b.gives && about(b.gives) ? [[b.gives, b]                 ] : [])),
  ...(c.traits ? standing(c, about).map(t => [t.gives, { spell: t.name, source: c.id ?? '', appliesTo: [], gives: t.gives }]                 ) : []),
  ...(inHalo(c) ? aurasOn(c             , about).map(a => [a.gives, { spell: a.name, source: a.source, appliesTo: [], gives: a.gives }]                 ) : []),
];
/** Whether a die under 10 counts as 10 for them, on checks with this ability or to hold Concentration. */
export const steadyAt10 = (c        , on                           )          => bundles(c, g => Boolean(g.steadyTen)).some(([g]) => (on === 'concentration' ? g.steadyTen .concentration : g.steadyTen .checks?.includes(on)));
export const givesAny = (c        , key             )          => bundles(c).some(([g]) => Boolean(g[key]));
/** How far they fly on a turn, by nature or by magic; 0 for somebody who does not. */
export const flySpeed = (c           )         => (c.boons ?? []).reduce((n, b) => Math.max(n, b.gives?.fly ?? 0), c.speed.fly ?? 0);
/** How far a melee attack of theirs reaches, in feet. */
export const armLength = (c        , p                                       )         => (p?.reach ?? 5) + sum(c, 'reach')
  + ((c             ).acting ? ((c             ).traits ?? []).reduce((n, t) => n + (t.reaches?.arms.some(k => p?.kinds?.includes(k)) ? t.reaches.feet : 0), 0) : 0);
export const jumpFeet = (c        )         => sum(c, 'jumpFeet');
export const healDice = (c        )           => bundles(c, g => Boolean(g.healDie)).map(([g]) => g.healDie );
const sum = (c        , key                          )         => bundles(c).reduce((n, [g]) => n + (g[key] ?? 0), 0);

export const typeOf = (c           )         => (c.identity?.type ?? 'humanoid').toLowerCase().split(' ')[0];
const counts = (g       , other         )          => !g.against || (other !== undefined && g.against.includes(other));

/** AC with everything on them, before cover. */
export function acWith(c           )         {
  let ac = c.ac;
  for (const [g] of bundles(c)) {
    // Their own AC is 10 + Dexterity and what they carry; this one starts from a higher number.
    if (g.acBare !== undefined && !c.armored) ac = Math.max(ac, c.ac - (c.bareAc ?? 0) + g.acBare - 10);
  }
  ac += sum(c, 'ac') + (c.boons ?? []).filter(b => !b.gives && b.appliesTo.includes('ac')).reduce((s, b) => s + (b.flat ?? 0), 0);
  for (const [g] of bundles(c)) if (g.acAtLeast !== undefined) ac = Math.max(ac, g.acAtLeast);
  return ac;
}

/** How many times as far as usual they jump. */
export const jumpTimes = (c        )         => bundles(c, g => Boolean(g.jumpTimes)).reduce((n, [g]) => n * g.jumpTimes , 1);

export function speedWith(c           , speed        )         {
  if (speed <= 0) return speed;
  const free = givesAny(c, 'freeMove');
  let out = speed + sum(c, 'speed');
  for (const [g] of bundles(c)) {
    if (g.speedTimes !== undefined && !(free && g.speedTimes < 1)) out = Math.floor(out * g.speedTimes);
  }
  return Math.max(0, out);
}

                                                                                       
const bend = (out       , sway                  , why        )       => {
  if (!sway) return;
  out[sway] = true;
  out.reasons.push(why);
};

/** A hero's sheet says which ability swings a weapon. For the rest it is melee without Finesse. */
const withStrength = (p                           )          =>
  Boolean(p && !p.magic && (p.ability ? p.ability === 'str' : p.attackType !== 'ranged' && !p.sneaky));

/** A number on the damage of every attack made with an ability: Rage's. */
/** Somebody with a light weapon in each hand, as far as what they carry tells. */
const twoLight = (c           , p               )          => Boolean(p.kinds?.includes('light')) && p.attackType !== 'ranged'
  && c.actions.flatMap(a => a.attacks ?? []).filter(x => x.kinds?.includes('light') && x.attackType !== 'ranged').length > 1;

export const strikeFlat = (c           , p               , beside = true)         =>
  (p.magic || !p.damage.length ? 0 : bundles(c, g => Boolean(g.strikeFlat)).reduce((n, [g]) => {
    const { ability, flat, arm, only } = g.strikeFlat ;
    if (only === 'alone' ? twoLight(c, p) : only === 'thrown' && (beside || p.attackType !== 'melee_or_ranged')) return n;
    return n + (typeof flat === 'number' && (!arm || p.kinds?.includes(arm)) && (!ability || (ability === 'str' ? withStrength(p) : p.ability === ability)) ? flat : 0);
  }, 0));

export function attackBends(attacker           , target           , p                )        {
  const out        = { advantage: false, disadvantage: false, reasons: [] };
  for (const [g, b] of bundles(attacker)) {
    bend(out, g.attacks, `attacker: ${b.spell}`);
    if (withStrength(p)) bend(out, g.attacksStr, `attacker: ${b.spell}`);
    if (p?.own) bend(out, g.casting?.attacks, `attacker: ${b.spell}`);
    if (b.source === target.id) bend(out, g.attacksCaster, `attacker: ${b.spell}`);
  }
  for (const [g, b] of bundles(target)) {
    if (counts(g, typeOf(attacker))) bend(out, g.attacked, `target: ${b.spell}`);
    if (b.source === attacker.id) bend(out, g.attackedCaster, `target: ${b.spell}`);
  }
  return out;
}

export function saveBends(c           , ability         , against                  = [])                                                        {
  const out = { advantage: false, disadvantage: false, reasons: []            , flat: []                                        };
  for (const [g, b] of bundles(c)) {
    bend(out, g.saves?.[ability], b.spell);
    if (g.savesAgainst?.some(n => against.includes(n))) bend(out, 'advantage', b.spell);
    if (g.saveFlat?.[ability]) out.flat.push({ source: b.spell, value: g.saveFlat[ability]  });
  }
  out.flat.push(...onEverySave(c));
  return out;
}

/** What goes on every saving throw they make, whatever it is made with. */
export const onEverySave = (c           )                                      =>
  bundles(c, g => Boolean(g.saveAll)).map(([g, b]) => ({ source: b.spell, value: g.saveAll  }));

/** The abilities a check with this skill can be made with. */
export const checkAbilities = (c           , ability         , skill        )            =>
  [...new Set([ability, ...bundles(c, g => Boolean(g.checksAs?.skills.includes(skill))).map(([g]) => g.checksAs .ability)])];

export function checkBends(c           , ability          )        {
  const out        = { advantage: false, disadvantage: false, reasons: [] };
  for (const [g, b] of bundles(c)) if (ability) bend(out, g.checks?.[ability], b.spell);
  return out;
}

/** Every die that goes on a kind of roll: Bless's and Bane's alike. Negative ones are taken away. */
export function diceFor(c        , kind                             )           {
  const key = `${kind}Die`         ;
  return (c.boons ?? []).flatMap(b => {
    const die = b.gives ? b.gives[key] : b.appliesTo.includes(kind) ? b.die : undefined;
    return die ? [die] : [];
  });
}

export const meanSigned = (die        )         => Math.sign(die) * (Math.abs(die) + 1) / 2;
export const rollSigned = (rng     , die        )                                    => ({
  source: `${die < 0 ? '-' : ''}1d${Math.abs(die)}`, value: Math.sign(die) * rng.roll(Math.abs(die)),
});

/** Their defences, with what is on them now. */
/** The same to somebody whose harm goes through some kinds of Resistance (D133). */
export function defensesTo(c           , from            )           {
  const d = defensesOf(c), through = from?.traits?.length ? from.traits.flatMap(t => (t.pierces && holds(from, t) ? t.pierces : [])) : [];
  return through.length ? { ...d, resistances: d.resistances.filter(r => !through.includes(r)) } : d;
}

export function defensesOf(c           )           {
  const more = bundles(c).flatMap(([g]) => g.resist ?? []), none = bundles(c).flatMap(([g]) => g.immuneDamage ?? []);
  return more.length || none.length
    ? { ...c.defenses, resistances: [...c.defenses.resistances, ...more], immunities: [...c.defenses.immunities, ...none] }
    : c.defenses;
}

/** The damage type of a spell's that hurts this creature most; the first where nothing tells them apart. */
export function bestType(types              , target           )             {
  const d = defensesOf(target);
  const worth = (t            )         => (d.immunities.includes(t) ? 0 : (d.resistances.includes(t) ? 0.5 : 1) * (d.vulnerabilities.includes(t) ? 2 : 1));
  return types.reduce((best, t) => (worth(t) > worth(best) ? t : best), types[0]);
}

/** Extra dice on a weapon hit. */
export function hitDice(c           , p               )                                                                    {
  if (p.magic || !p.damage.length) return [];
  return bundles(c).flatMap(([g]) => (g.hits && !(g.hits.melee && p.attackType === 'ranged') ? [{ count: g.hits.count, die: g.hits.die, bonus: 0, type: g.hits.type ?? p.damage[0].type }] : []));
}

/** Their attack as a spell on the weapon has it: a bonus, or the caster's ability and another die (`Gives.arms`). */
export function armed(c           , p               )                {
  if (p.magic || p.unarmed || !p.damage.length) return p;
  for (const [g] of bundles(c, x => Boolean(x.wields))) if (c.mods[g.wields ] > (p.abilityMod ?? 0)) p = withCasting(c, p, c.mods[g.wields ]);
  if (!c.boons) return p;
  for (const [g] of bundles(c, x => Boolean(x.arms))) {
    const a = g.arms ;
    if (a.weapon !== p.name) continue;
    if (a.mod !== undefined) p = withCasting(c, p, a.mod);
    const [own, ...rest] = p.damage, plus = a.plus ?? 0;
    p = { ...p, toHit: p.toHit + plus + (a.aim ?? 0), damage: [{ ...own, ...a.dice, bonus: own.bonus + plus }, ...rest], ...(a.types ? { types: [...(p.types ?? []), ...a.types] } : {}) };
  }
  return p;
}

/** A weapon attack made with the spellcasting modifier in place of its own. */
export function withCasting(c           , p               , mod        )                {
  const [own, ...rest] = p.damage, more = mod - (p.abilityMod ?? 0);
  const ability = (['wis', 'int', 'cha']             ).find(a => c.mods[a] === mod) ?? p.ability;
  return { ...p, toHit: p.toHit + more, damage: [{ ...own, bonus: own.bonus + more }, ...rest], abilityMod: mod, ...(ability ? { ability } : {}) };
}

/** How likely one of so many images takes a hit meant for their holder: any die of 3 or more. */
export const imageChance = (n        )         => (n > 0 ? 1 - (1 / 3) ** n : 0);
const squares = (a           , b           )         =>
  (a.position && b.position ? Math.max(Math.abs(a.position.x - b.position.x), Math.abs(a.position.y - b.position.y)) * 5 : 0);
/** How far a spell has them see truly. */
export const trueEyes = (c           )         => (c.boons ?? []).reduce((n, b) => Math.max(n, b.gives?.trueEyes ?? 0), 0);
const seesTruly = (c           , t           )          => { const far = Math.max(c.seesTrue ?? 0, trueEyes(c)); return far > 0 && squares(c, t) <= far; };
/** A spell keeps them from these eyes. Somebody who only hides is not meant: being found has rules of its own (hiding.ts). */
export const unseenBy = (watcher           , t           )          =>
  Boolean(t.boons?.some(b => b.holds === 'invisible')) && !givesAny(watcher, 'seesInvisible') && !seesTruly(watcher, t);

/** The boon whose images stand between these two. Whoever cannot be fooled by the eye is not. */
export function imagesBetween(attacker           , target           )                   {
  const b = target.boons?.find(x => x.gives?.images);
  if (!b || attacker.conditions.some(x => x.name === 'blinded')) return undefined;
  return seesTruly(attacker, target) ? undefined : b;
}

/** The dice taken from a damage roll of theirs. `weapon`: it is a weapon's. */
export function damageLessOf(c           , weapon         )           {
  return bundles(c).flatMap(([g]) => [g.damageLess, weapon ? g.weaponLess : undefined].filter((d)              => Boolean(d)));
}

/** What makes them hard to hit as they walk away, by name. */
export const hardToCatch = (c           )                => bundles(c, g => g.onLeaving === 'disadvantage')[0]?.[1].spell ?? null;

/** A condition something on them holds off, whether they already had it or not. */
export function holdsOff(c           , name               , from         )          {
  return bundles(c, g => Boolean(g.immune?.includes(name))).some(([g]) => counts(g, from));
}

/** Why a state (Rage) cannot be begun, or kept up, now. Null when it can, and for whatever is not one. */
export function stateProblem(c           , name        )                {
  const rule = ruleOf(name)?.state;
  if (!rule) return ruleOf(name)?.gives?.casting && under(c, name) ? 'it goes on already' : null;
  const on = c.boons?.find(b => b.spell === name);
  if (on) return (on.turns ?? 0) > 1 ? 'it goes on already' : null;
  return meets(c, rule.needs) ? null : 'not in heavy armour';
}
/** A mark whose bearer has fallen: casting it again only moves it, and costs a Bonus Action. */
export const movesOn = (c           , name        )          => c.concentration?.spell === name && c.concentration.loose === 'now';
/** A state that is on already, and would only be kept up. */
export const keepsUp = (c           , name        )          => Boolean(ruleOf(name)?.state) && under(c, name);

/** The dice that come from effects alone. */
export const effectDice = (c        , kind                             )           =>
  bundles(c).flatMap(([g]) => g[`${kind}Die`] ?? []);
