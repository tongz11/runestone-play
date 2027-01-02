// Powers a pack file describes for itself (D133): something new to press in a fight, put
// together out of what the engine can already do. It becomes the same two things one of our
// own is made of, a row like those in arts.json and an entry like those in effects.json, so
// aiming, odds, the computer's sums and the roll are the same code as any other.
                                                
                                                            

                            
               
               
                                    
                                                     
                 
                                                                                    
                                                                  
                                                       
                
              
                  
                    
                 
                                                   
                                                     
                                                                                
                           
                
                                            
                 
               
                                               
                  
              
                                                                                                                                               
                 
                                                                                                    
                                                                                                              
                                                                                         
                    
                                                                                                                 
               
                                                                                 
                                                                                                                                                                               
                                                                 
                   
                                               
                                
 

/** A spell of a pack's own (D134): the same, and on the lists of classes, prepared and cast with a slot like any other. */
                                              
                                                               
                
                 
                    
                       
                                                                              
              
                                                                                              
                                          
 

const LONG = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' }         ;
const TIME = { action: 'action', bonus: 'bonus-action', free: 'free' }         ;

/** The power as the engine keeps a spell. */
export function powerSpell(p           )      {
  const dice = p.heals ?? p.damage ?? null;
  return {
    key: `own_${p.name.toLowerCase().replace(/\W+/g, '-')}`, name: p.name, level: 1, school: 'Evocation', classes: [], art: true, auto: true, brought: true,
    castingTime: TIME[p.cost], // On a blow just landed there is nothing left to reach.
    range: p.effect?.strike ? null : p.range ?? 0, rangeText: p.effect?.strike ? 'The one you hit' : p.range ? `${p.range} feet` : 'Self', concentration: false, ritual: false,
    attackRoll: Boolean(p.attack), ...(p.attack && (p.range ?? 0) <= 5 ? { melee: true } : {}), save: p.save ? LONG[p.save] : null,
    // Neither a roll nor a save: it simply happens.
    ...(!p.save && !p.attack && (!p.effect || (p.effect.zone && p.damage)) && (p.damage || p.push || p.inflicts || p.swaps) ? { sure: true } : {}),
    damage: dice, damageTypes: p.type ? [p.type] : [], ...(p.damage ? { deals: true } : {}), ...(p.half ? { half: true } : {}), ...(p.heals ? {} : { heals: false }),
    shape: p.area ? { type: p.area.shape, size: p.area.size, unit: 'feet' } : null, targetCount: typeof p.targets === 'number' ? p.targets : 1, upcast: [], higherLevel: null,
    duration: p.lasts ?? 'instantaneous', card: p.card, description: `${p.card}${/[.!?]$/.test(p.card) ? '' : '.'}`,
    ...(p.targets === 'mod' ? { perMod: true } : {}), ...(p.push ? { push: { feet: p.push.feet, from: p.push.from ?? 'you' } } : {}),
    ...(p.inflicts ? { inflicts: { ...p.inflicts } } : {}), ...(p.only ? { only: p.only } : {}), ...(p.acts ? { acts: [...p.acts] } : {}), ...(p.jumps ? { jumps: p.jumps } : {}),
    ...(p.swaps ? { swaps: true } : {}), ...(p.swings ? { swings: p.swings } : {}), ...(p.offhand ? { offhand: true } : {}), ...(p.check ? { check: p.check } : {}), ...(p.once ? { once: true } : {}), ...(p.strikeOf ? { strikeOf: p.strikeOf } : {}), ...(p.medic ? { medic: true } : {}), ...(p.feeds ? { recharges: p.feeds.pool, ...(p.feeds.perLevel ? { perLevel: p.feeds.perLevel } : {}), ...(p.feeds.least ? { leastSlot: p.feeds.least } : {}) } : {}), ...(p.draws ? { draws: [...p.draws] } : {}),
  };
}

/** One of its spells: what sets it apart from a power is that nothing is known of it but that it is a spell. */
export function packSpell(p           )      {
  const { art: _art, ...s } = powerSpell(p), m = /^(\d+)(d\d+(?:\+\d+)?)$/.exec(p.heals ?? p.damage ?? ''), up = p.higher;
  const levels = up?.dice && m ? Array.from({ length: 9 - p.level }, (_, i) => ({ at: `slot_level_${p.level + 1 + i}`, damage: `${+m[1] + up.dice  * (i + 1)}${m[2]}`, targets: null, shapeSize: null, note: null })) : [];
  const more = [up?.dice && m && `${up.dice}${m[2].replace(/\+\d+$/, '')} more`].filter(Boolean).map(w => `${w} for each spell slot level above ${p.level}.`);
  if (up?.targets) more.push(`You can target one additional creature for each spell slot level above ${p.level}.`);
  return {
    ...s, level: p.level, school: p.school, classes: [...p.classes], concentration: Boolean(p.concentration), upcast: levels, higherLevel: more.join(' ') || null,
    components: { verbal: true, somatic: true, material: false, materialDetail: null, consumed: false, cost: null }, ...(p.adds ? { addsMod: true } : {}),
  };
}

/** What it leaves on somebody, for one that does. */
export const powerEffect = (p           )                     => (p.effect ? { worth: 3, ...structuredClone(p.effect), card: p.card }                : null);

/** What is left out or contradicts itself, in words. The shape of each field is looked at where the file is read. */
export function powerProblems(p           )           {
  const out           = [], fx = p.effect;
  const zone = fx?.zone, does = p.damage || p.heals || p.push || p.inflicts || p.acts || p.swaps || p.swings || p.draws || p.feeds || fx;
  if (!does) out.push('it does nothing');
  if (p.draws && (p.damage || p.heals || p.push || p.inflicts || p.acts || p.swaps || p.swings || p.save || p.attack || p.area || fx)) out.push('one that "draws" another does nothing of its own');
  if (Boolean(p.damage) !== Boolean(p.type)) out.push('"damage" and "type" go together');
  if (p.heals && (p.damage || p.save || p.attack || fx)) out.push('one that heals does nothing else');
  if (p.medic && !p.heals) out.push('"medic" goes with "heals"');
  if (p.strikeOf && p.cost !== 'free') out.push('what is done in place of a strike costs nothing else');
  if (p.feeds && (p.damage || p.heals || p.save || p.attack || fx)) out.push('one that "feeds" a pool does nothing else');
  if (p.save && p.attack) out.push('it has a save or an attack, not both');
  if (p.half && !(p.save && p.damage)) out.push('"half" is for damage with a save');
  if (p.inflicts && p.attack) out.push('after an attack a condition goes in "effect", with "follows": "hit"');
  if (p.attack && p.area) out.push('an attack has no area');
  if (p.offhand && p.swings !== 1) out.push('"offhand" goes with "swings": 1');
  if (p.swings && p.cost === 'action') out.push('"swings" are on top of the action');
  if ((p.damage || p.heals) && !p.area && !p.range && !fx?.strike && !p.heals) out.push('it needs a range or an area');
  if (p.area && p.area.shape === 'emanation' && p.range) out.push('an emanation goes out from whoever uses it, and has no range');
  const s = p                      ;
  if (s.level !== undefined) {
    if (p.cost === 'free') out.push('a spell costs an action or a Bonus Action');
    if (s.level === 0 && s.higher) out.push('a cantrip is cast with no slot, so there is no "higher"');
    if (s.higher?.dice && !p.damage && !p.heals) out.push('"higher" adds dice where there are none');
    if (s.higher?.targets && (p.area || !p.range)) out.push('"higher" adds a creature to a spell that picks none');
    if (s.concentration && !p.lasts) out.push('one with "concentration" needs how long it "lasts"');
  }
  if (!fx) return out;
  if (!fx.to && !fx.follows && !zone && !fx.teleports && !fx.calls) out.push('"effect" needs "to", "follows", "zone", "teleports" or "calls"');
  if (fx.words && !fx.calls) out.push('"words" are for what "calls" a creature');
  if (fx.calls && (p.damage || p.save || p.attack || p.area || p.heals)) out.push('what "calls" a creature does nothing else');
  if (fx.follows === 'fail' && !p.save) out.push('what follows a failed save needs a "save"');
  if (fx.follows === 'hit' && !p.attack) out.push('what follows a hit needs an "attack"');
  if ((fx.to === 'foe' || fx.to === 'either' || fx.to === 'ally') && !p.range && !p.area && !fx.strike) out.push('it needs a range or an area');
  if (fx.to && (p.damage || p.push || p.inflicts || p.attack)) out.push('damage, a push or a condition goes with "follows", and not with "to"');
  if (fx.strike && !(p.cost === 'free' || p.cost === 'bonus')) out.push('what follows a blow costs a Bonus Action or nothing');
  if (fx.saveEnds && !p.save) out.push('"saveEnds" needs a "save"');
  if (fx.condition && !p.save && !fx.follows) out.push('a condition needs a "save"');
  if (zone && !p.area) out.push('a "zone" needs an "area"');
  return out;
}
