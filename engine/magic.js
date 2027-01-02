// What a magic item does for whoever wears it (D102).
//
// Nothing here is a new rule. An item is written in terms of what the engine
// already does for somebody: a score, a bonus, a resistance, a speed, more dice
// on a weapon, or a spell it lets them cast. `Power` is that list, and an item
// in items.json is a name, a place on the body and one of these.
//
// Attunement is the limit on it, as in the SRD: three attuned items each, some
// of them only for certain classes.
                                                                                                      

/** Attuned items each, the SRD's number. */
export const ATTUNED = 3;
/** Potions and bombs somebody can carry into a mission. Each is used up. */
export const BELT = 3;

/** Where on somebody a wondrous item goes, and how many of each they can wear. */
export const PLACES = { head: 1, eyes: 1, neck: 1, cloak: 1, arms: 1, hands: 1, ring: 2, belt: 1, feet: 1, held: 2 }         ;
                                        

/** A spell an item casts. It takes no slot and no training, and has its own numbers when the item prints them. */
                            
                
                                                                                                 
                
                                                                 
                 
                                                                                                            
              
                 
                                                                                                                
                
                
                                                                                                                 
                
                 
                                                                                                                   
                
               
                 
                                                                
                
                                                                       
                                           
                                                                                                                                
                
                                                                                                          
                   
               
                                                                                                                                        
               
              
                                                                                                               
               
              
                                               
                
                                            
                           
                                                                                                                                   
               
 

                        
                                               
              
                 
                                                      
                  
                                                                                                                                    
                                             
                                                                                           
                                                                  
     
                                                                                                                     
                                                                                                                 
                                                    
     
                                              
                           
     
                                                                                                                             
                                                                                                                                   
     
                                                                     
                      
                                                                                   
                                                                                                          
                                                                                                                     
                                         
                                                             
                     
                                                    
                 
                                                                    
                                  
                                                                 
                 
                        
                           
              
                                                    
                       
                   
                                                       
                     
                                                                                                                       
                                             
                                                                  
                   
                                                                                                                                    
                  
                                    
                                                                        
                   
                                                                                                         
                   
                                                                                    
                  
                       
 

/** A worn thing and what it does, as a character sheet carries it. */
/** When a trigger goes off. 'fall' is dropping to 0 hit points; 'slam' is pushing somebody into a creature or something solid; 'start' is the wearer's turn beginning. */
                                                                                                                                                                                                                                        
export const MOMENTS           = ['hit', 'crit', 'kill', 'cast', 'cantrip', 'hurt', 'fall', 'slam', 'start', 'miss', 'used', 'bloodied', 'end', 'fight', 'spellHit', 'spellCrit', 'harm', 'heals', 'foeFails', 'spends', 'leaps'];
export const REACHES = ['target', 'next', 'near', 'around', 'friend', 'friends', 'ally', 'party', 'marked', 'behind', 'you']         ;

/**
 * Something an item does by itself (D102), once a turn unless it says otherwise.
 * encounter/triggers.ts carries it out. On a weapon it is about that weapon.
 */
                          
             
                                                                                                                        
              
                                                           
                  
                                                                                                     
                   
                
                                                                      
               
                                                                                    
                   
                                                                                                                
                 
               
                                  
                  
                                                                               
                 
                                                             
                  
                                                                              
                 
               
                                                                                                         
                  
                                                                                 
                                                                             
                                   
                                                                   
                 
                
                                                                
              
                                                                                                                       
                        
                 
                   
                                                                                           
              
                                          
                
                                                                                                                         
                   
                                                                                         
                                                                           
                                       
                
                                                              
                 
                                                                                                                 
                                            
                                                                                                                                                                                
               
                                                                        
                                        
                                                                
                           
                                                                                             
                          
                                                                                        
                
                 
                                                                                                      
                 
                
                                                                                             
                    
                                                                                           
                
                                        
                
                                                                                                 
               
                
                                         
               
                                                       
                
                                                                                                                                                     
                               
                  
                
                    
                            
                
                
                                                                                        
             
              
                
                                                      
              
                                                                     
                
              
                                   
               
                                                                                        
                        
                                                               
                                                                              
                            
                  
                                                     
                
 

                                                                                                           

/** `feature` marks what somebody can do themselves, written the same way (features.ts). */
                                                                                                           

/** What somebody wears that goes off by itself. */
export const triggersFrom = (worn        )                => worn.flatMap(({ item, power, weapon, feature }) =>
  (power.when ?? []).map(t => ({ ...t, item, ...(weapon ? { weapon: item } : {}), ...(feature ? { feature: true          } : {}), left: t.uses ?? null })));

/** Whether it can go off now: what somebody carries is part of the form while they are a beast (forms.ts). */
export const awake = (c           , t             )          => t.left !== 0 && (!c.shape || Boolean(t.feature));

/** A spell an item is ready to cast for somebody on the board. */
                        
               
                         
                      
                      
                
                                                                  
                   
                                                                                       
                
                                                                              
                
             
                
                    
                
                
                
                 
                                                                                                                   
                
               
                 
                
                                           
                
                                                                                                          
                   
               
               
              
               
              
                
                           
                                                     
               
                                
                
                                                                                                                                                   
                                                            
 

/** What a weapon with this power does on a hit besides damage. */
export function riderOf(p       )                    {
  if (!p.pushes && !p.strikes && !p.drains) return undefined;
  return {
    ...(p.pushes ? { push: p.pushes } : {}),
    ...(p.strikes ? { condition: p.strikes } : {}),
    ...(p.drains && p.onHit ? { drains: p.onHit.type } : {}),
  };
}

const PLAIN_DC = 13, PLAIN_HIT = 5;

export const charmOf = (c           , spell        )               =>
  c.charms?.[spell] ?? c.boons?.find(b => b.lends?.name === spell)?.lends .charm ?? null;

/** Whether an item will pay for this spell, cast at its own level. */
export const charmReady = (c           , spell        )          => {
  const charm = charmOf(c, spell);
  return charm !== null && (charm.while ?? []).every(name => c.boons?.some(b => b.spell === name)) && (charm.left === null || charm.left >= (charm.cost ?? 1) || insteadOf(c, charm) !== null);
};

/** The other pool that pays for this now that its own uses are gone, or null. */
export function insteadOf(c           , charm       )               {
  const by = charm.left !== null && charm.left < (charm.cost ?? 1) ? charm.instead : undefined;
  // By the name of the pool, or of the one thing that has those uses to itself.
  return (by && (Object.values(c.charms ?? {}).find(x => x.pool === by.pool && (x.left ?? 0) >= by.cost) ?? [c.charms?.[by.pool]].find(x => x && (x.left ?? 0) >= by.cost))) ?? null;
}

/** Take one use, off everything that shares it. */
export function spendCharm(c           , charm       , n = charm.cost ?? 1)       {
  if (charm.left === null) return;
  const other = n > 0 ? insteadOf(c, charm) : null;
  if (other) { spendCharm(c, other, charm.instead .cost); return; }
  charm.left -= n;
  if (charm.pool) for (const other of Object.values(c.charms ?? {})) if (other.pool === charm.pool) other.left = charm.left;
}

/** The save DC and attack bonus this spell has when this creature casts it. */
export function numbersFor(c           , spell        )                                {
  const charm = charmOf(c, spell);
  // Read whether or not a cast is left: a Web goes on asking for saves after the item is spent.
  if (charm?.only) return { dc: charm.dc, toHit: charm.toHit };
  const more = (c.boons ?? []).reduce((n, b) => n + (b.gives?.casting?.dc ?? 0), 0);
  return { dc: (c.spellSaveDc ?? 10) + more, toHit: c.spellAttackBonus ?? 0 };
}

/** The spells somebody's items carry, by name. Two items with the same spell add up. */
export function charmsFrom(
  worn        , own          , numbers                                                                                ,
)                        {
  const known = new Set(own.map(s => s.toLowerCase()));
  const out                        = {};
  for (const { item, power, usedUp, feature } of worn) for (const s of power.spells ?? []) {
    const had = out[s.spell];
    const mod = s.by && numbers.mods?.[s.by], by = mod === undefined ? undefined : (numbers.pb ?? 2) + mod;
    const uses = s.uses == null || had?.uses === null ? null : (had?.uses ?? 0) + s.uses;
    out[s.spell] = {
      ...(usedUp || had?.usedUp ? { usedUp: true } : {}),
      ...(feature ? { feature: true, plus: s.plus ?? 0, back: s.back ?? 0, ...(s.pool ? { pool: s.pool } : {}), ...(s.times ? { times: s.times } : {}),
        ...(s.cost !== undefined ? { cost: s.cost } : {}), ...(s.die ? { die: s.die } : {}), ...(s.least ? { least: s.least } : {}), ...(s.flat ? { flat: s.flat } : {}),
        ...(s.instead ? { instead: s.instead } : {}), ...(s.seldom ? { seldom: true } : {}), ...(s.while ? { while: s.while } : {}), ...(s.quiet ? { quiet: true } : {}), ...(s.opens ? { opens: true } : {}), ...(s.most ? { most: true } : {}), ...(s.loose ? { loose: true } : {}), ...(s.firm ? { firm: true } : {}), ...(s.halves ? { halves: true } : {}), ...(s.quick ? { quick: s.quick } : {}) } : {}),
      ...(usedUp || feature ? (had?.kept ? { kept: had.kept } : {}) : { kept: (had?.kept ?? 0) + (s.uses ?? 0) }),
      item: !had || had.item === item ? item : `${had.item}, ${item}`,
      left: uses,
      uses,
      self: Boolean(s.self) && (!had || had.self),
      only: !known.has(s.spell.toLowerCase()),
      dc: Math.max(had?.dc ?? 0, s.dc ?? (by === undefined ? undefined : 8 + by) ?? numbers.dc ?? PLAIN_DC),
      toHit: Math.max(had?.toHit ?? 0, s.toHit ?? by ?? numbers.toHit ?? PLAIN_HIT),
      ...(mod === undefined ? {} : { mod }),
    };
  }
  return out;
}

/** An hour's rest gives back some of what somebody can do themselves, and nothing an item does. */
export function shortRestCharms(c           )       {
  delete c.risen;
  for (const charm of Object.values(c.charms ?? {})) if (charm.back && charm.left !== null) {
    if (charm.seldom && (charm.rested || charm.uses  - charm.left < charm.back)) continue;
    if (charm.seldom) charm.rested = true;
    charm.left = Math.min(charm.uses , charm.left + charm.back);
  }
}

/** Some pools come back to a minimum as a fight starts (D129). */
export function atLeast(c           )       {
  for (const charm of Object.values(c.charms ?? {})) if (charm.least && charm.left !== null) charm.left = Math.max(charm.left, Math.min(charm.least, charm.uses ));
}

/** A new fight: whatever is worn is ready again, and what was used up stays used up (D116). */
export function readyItems(c           )       {
  for (const charm of Object.values(c.charms ?? {})) {
    if (charm.feature || charm.left === null || !charm.kept) continue;
    charm.left = Math.min(charm.left, charm.uses  - charm.kept) + charm.kept;
  }
  for (const t of c.triggers ?? []) if (!t.feature) t.left = t.uses ?? null;
}

/** A morning's rest: every item is ready again. */
export function refreshCharms(c           )       {
  delete c.risen;
  if (c.features?.eager) c.inspired = true;
  for (const charm of Object.values(c.charms ?? {})) { charm.left = charm.uses; delete charm.rested; }
  for (const t of c.triggers ?? []) t.left = t.uses ?? null;
}

const ABILITY                          = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const list = (xs          )         => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** What an art does, short enough for a card: "60 ft away, 10-ft sphere: 2d6 thunder, pushed 15 ft". From arts.json's own fields. */
export function describeArt(a     )         {
  const where = [a.range > 5 && `${a.range} ft away`, a.shape && `${a.shape.size}-ft ${a.shape.type}`].filter(Boolean).join(', ');
  const what = [
    a.sure && a.damage && `${a.damage} ${a.damageTypes[0]}`, a.save && `${a.save[0].toUpperCase()}${a.save.slice(1)} save`, a.save && a.damage && `${a.damage} ${a.damageTypes[0]}`, !a.sure && !a.save && a.damage && `heals ${a.damage}`,
    a.card,
    a.intercedes && 'any Cleric spell of level 5 or lower, without a slot',
    a.push && (a.push.feet > 0 ? `thrown ${a.push.feet} ft` : `dragged ${-a.push.feet} ft ${a.push.from === 'you' ? 'to you' : 'to the middle'}`),
    a.inflicts && `${a.inflicts.name[0].toUpperCase()}${a.inflicts.name.slice(1)} for ${a.inflicts.rounds === 1 ? 'a turn' : `${a.inflicts.rounds} turns`}`,
    a.swaps && 'trade places', a.surges && 'one more action this turn', a.preserves && 'friends within 30 ft healed, up to half their health', !a.sure && !a.damage && a.shape && `smoke nobody sees through, ${a.duration}`, a.sure && a.duration !== 'instantaneous' && `and again to whoever enters or ends a turn there, ${a.duration}`,
  ].filter(Boolean).join(', ');
  return `${a.castingTime === 'free' ? 'No action' : a.castingTime === 'bonus-action' ? 'Bonus Action' : 'Action'}${where ? `, ${where}` : ''}: ${what}`;
}

const NAMES                                         = {
  hit: t => `${t.melee === undefined ? 'Hit' : t.melee ? 'Melee hit' : 'Ranged hit'}${t.moved ? ` after moving ${t.moved} ft` : ''}${t.above ? ' from high ground' : ''}${t.hampered ? ' on somebody Stunned, Restrained, Blinded, Frightened or Prone' : ''}`,
  spellHit: t => `Hit with a${t.kin ? ` ${t.kin}` : ''} spell attack`, spellCrit: () => 'Critical hit with a spell', crit: () => 'Critical hit', kill: () => 'Kill', cast: t => `Cast ${t.school ? `a spell of ${t.school}` : 'a spell'} with a slot or an item`, cantrip: () => 'Cast a cantrip',
  hurt: t => (t.melee ? 'Hit in melee' : 'Hit by an attack'), fall: () => 'Drop to 0 hit points',
  slam: () => 'Push somebody into a creature or something solid', start: () => 'Your turn starts', end: () => 'Your turn ends', fight: () => 'The fight begins', bloodied: () => 'Bring an enemy down to half its hit points', miss: () => 'Miss with an attack', used: t => `Use ${t.of}`,
  harm: t => `Deal ${t.kin ? `${t.kin} ` : ''}damage${t.via === 'spell' ? ' with a spell' : t.via === 'hit' ? ' with a hit' : ''}${t.bound ? ` to somebody ${t.bound[0].toUpperCase()}${t.bound.slice(1)}` : ''}`, heals: () => 'Heal somebody', foeFails: () => 'An enemy fails a save', spends: t => `Spend ${t.of}`, leaps: t => `Jump and land${t.foes ? ` beside ${t.foes} enemies or more` : ''}`,
};

/** "Kill: attack once more." Made from the same fields that make it happen. */
export function describeTrigger(t         )         {
  const w = t.within ?? 5;
  const whom = {
    target: t.on === 'hurt' ? 'the attacker' : t.on === 'slam' ? 'everybody in the crash' : 'the target', next: `the nearest other enemy within ${w} ft`, near: `every other enemy within ${w} ft of them`,
    around: `every enemy within ${w} ft of you`, friend: `your worst-off friend within ${w} ft`, friends: `every friend within ${w} ft`, ally: `whoever of you is worst off within ${w} ft`, party: `you and every friend within ${w} ft`, marked: `everybody with ${t.mark}`, behind: `every enemy within ${w} ft of where you were`, you: 'you',
  }[t.to];
  const bad = [
    t.dice && `${t.dice} ${t.type ?? 'more'}`, t.burns && `set on fire (1d${t.burns.die}, more each time)`, t.condition && (t.condition === 'prone' ? 'knocked Prone' : `${t.condition[0].toUpperCase()}${t.condition.slice(1)} for a turn`),
    t.leaves && t.to !== 'you' && t.leaves.attacked === 'advantage' && 'attacks against them have Advantage until your next turn', t.leaves && t.to !== 'you' && t.leaves.attacks === 'disadvantage' && 'Disadvantage on their attacks until your next turn',
    t.push && (t.push > 0 ? `pushed ${t.push} ft` : `dragged ${-t.push} ft to you`), t.slow && `${t.slow} ft slower`, t.sap && 'Disadvantage on their next attack',
  ].filter(Boolean)            ;
  const good = [
    t.power, t.edge && 'Advantage on your next attack on them', t.heal && (t.on === 'fall' ? `get up with ${t.heal} hit points` : `${t.to === 'you' ? 'heal' : `${whom} heals`} ${t.heal}`),
    t.temp && `${t.temp} temporary hit points${t.to === 'you' ? '' : ` for ${whom}`}`, t.share && 'some of it heals', t.hitDice && `spend up to ${t.hitDice} Hit Dice`, t.wraps && 'a mist that softens the next hit',
    t.tempRolled && 'temporary hit points, as many as the weapon\'s dice show', t.leaves && t.to === 'you' && t.leaves.attacked === 'disadvantage' && 'attacks against you have Disadvantage until your next turn',
    t.ac && `+${t.ac} AC${t.to === 'you' ? '' : ` for ${whom}`} until the next turn`, t.step && `move ${t.step} ft more`, t.slip && 'no Opportunity Attacks',
    t.swing && 'attack once more', t.slot && (t.slot === 'lower' ? 'get a lower slot back' : 'keep the slot'), t.regain && `${t.regain.count} ${t.regain.pool} back`, t.inspires && `Heroic Inspiration for ${whom}`, t.refill && 'every other item gets a use back',
  ].filter(Boolean)            ;
  const limit = t.uses ? ` (${t.uses === 1 ? 'once' : `${t.uses} times`} a fight)` : t.every || t.on === 'fall' ? '' : ' (once a turn)';
  return `${NAMES[t.on](t)}: ${[...(bad.length ? [`${whom}: ${list(bad)}`] : []), ...good].join(', ')}${limit}`;
}

/** What it does, in a line for a card. Made from the numbers, so the two cannot disagree. */
export function describePower(p       , usedUp = false)         {
  const out           = [];
  if (p.ac && p.ac === p.saves) out.push(`+${p.ac} AC and saving throws`);
  else {
    if (p.ac) out.push(`+${p.ac} AC`);
    if (p.saves) out.push(`+${p.saves} to saving throws`);
  }
  if (p.bareAc) out.push(`+${p.bareAc} AC without armour or a shield`);
  for (const [a, n] of Object.entries(p.scores ?? {})) out.push(`${ABILITY[a           ]} ${n}`);
  if (p.speed) out.push(`Speed ${p.speed} ft`);
  if (p.resist?.length) out.push(`Half damage from ${list(p.resist)}`);
  if (p.spellAttack) out.push(`+${p.spellAttack} to spell attacks`);
  if (p.spellDc) out.push(`+${p.spellDc} to spell save DC`);
  if (p.bowDamage) out.push(`+${p.bowDamage} damage with bows`);
  if (p.onHit) out.push(`+${p.onHit.dice} ${p.onHit.type} on a hit${p.drains ? ', and it heals you for that much' : ''}`);
  if (p.pushes) out.push(p.pushes > 0 ? `Every hit pushes ${p.pushes} ft` : `Every hit drags them ${-p.pushes} ft to you`);
  if (p.strikes) out.push(p.strikes.name === 'prone' ? 'Every hit knocks them Prone' : `Every hit: ${p.strikes.name[0].toUpperCase()}${p.strikes.name.slice(1)} for a turn`);
  if (p.quick) out.push('Loads itself');
  if (p.sweeps) out.push('First hit each turn carries on into every enemy in reach');
  for (const t of p.when ?? []) out.push(describeTrigger(t));
  for (const s of p.spells ?? []) out.push(`${s.spell}${s.self ? ' on yourself' : ''}${usedUp ? ', then it is gone' : s.uses == null ? ' at will' : s.uses > 1 ? ` ${s.uses} times a fight` : ' once a fight'}${s.dc ? ` (DC ${s.dc})` : s.toHit ? ` (+${s.toHit})` : ''}`);
  return out.join(' · ');
}
