// What a creature may do about a roll just made (D129): the data it is written in,
// what a pack may say, and the hook the rules that roll dice call.
//
// The rules that roll (attack.ts, saves.ts, checks) do not know the fight around
// them, so whoever is playing one sits down here while a step is carried out. With
// nobody sitting, or nothing to react with, no die is rolled that was not before.
                                    
                                                                                                      

export const WHEN = ['hit', 'allyHit', 'saveFailed', 'allySaveFailed', 'foeSucceeds', 'hurt', 'missed', 'allyMissed', 'dodged',
  // What has happened rather than what was rolled (encounter/answers.ts), and a roll about to be made.
  'foeStarts', 'foeEnds', 'foeNears', 'foeStrikes', 'foeFalls', 'allyHurt', 'allyFalls', 'bloodied', 'foeBloodied', 'shrugs', 'spellCrit', 'before', 'saved', 'initiative']         ;
/** Those that are answered with a blow or a power. */
export const ANSWERED = ['hurt', 'dodged', 'foeStarts', 'foeEnds', 'foeNears', 'foeStrikes', 'foeFalls', 'allyHurt', 'allyFalls', 'bloodied', 'foeBloodied', 'shrugs', 'spellCrit']         ;
export const LEANS = ['advantage', 'disadvantage', 'even']         ;
export const WHOSE = ['foe', 'friend', 'own', 'anybody', 'atFriend']         ;
export const ROLLS = ['attack', 'check', 'damage', 'save']         ;

                                       
                                                   

/** A die, a number, or both. */
                         
               
                
                                             
                 
                                                                                 
              
                   
 

                        
                                                                
               
             
                                                                       
                              
         
                                             
                 
                                                                                        
                  
                                                           
                               
                                   
                  
                                                   
                  
                                                         
                   
                                                                                                              
                   
                                                
                                             
                                                                          
                
                                                                                                                    
                                                              
                                                                                                   
                                                                                                        
                                                                                   
                  
                                                                                                                
                                
    
           
                    
                                                          
                  
                                                 
                  
                                                                      
                  
                  
                                               
                  
    
                                                                                                                                
                                          
                                                          
                 
                                                                                                        
               
                                                                  
                
                                                         
                
                                                                                            
                               
                
                                                                                               
               
                 
               
                                             
                   
                                                                                
                     
                                                                                            
                
                                                          
                    
                                                                                                                                                                                  
               
                 
                 
                                                                                          
                
                                                                                       
                       
     
                                                                                                                  
                                                                                                           
     
                                                                                                                                         
 

/** What a damage roll was: its types, the biggest part first, and whether it came from afar. */
                                                                                                                           

                       
                 
                                               
                                     
                                             
               
                                                                     
                     
                  
                                                                                   
                  
                                                    
                            
                                          
                    
 

/** A d20 test about to be made. */
                                                                                                                                                                                  

                        
                    
                                                        
                        
                                                                                                                   
                                                                         
                                                           
                                                                               
                                                                                      
                                    
                                                                              
                                                           
                                                                                      
                                                              
                                                                                      
                                                                                                       
 

let table                   ;
export const atTable = ()                    => table;
export function seated   (next       , run         )    {
  const was = table;
  table = next;
  try { return run(); } finally { table = was; }
}

/** What in a pack's `reacts` cannot be used, each a few plain words. `amount` says what counts as a number there. */
export function reactProblems(r     , amount                         )           {
  const plain = (x         )                           => typeof x === 'object' && x !== null && !Array.isArray(x);
  if (!plain(r)) return ['"reacts" has to say when, what it does and what it costs'];
  const out           = [];
  const only = (o                     , keys          , where        )       => {
    for (const k of Object.keys(o)) if (!keys.includes(k)) out.push(`${where} has a "${k}" that means nothing here`);
  };
  only(r, ['when', 'on', 'does', 'costs', 'while', 'range', 'sight', 'against', 'bloody', 'saves', 'checks', 'types', 'back', 'at', 'arm', 'halts', 'whose', 'shield', 'stays', 'then', 'plus', 'melee', 'holds', 'parries'], '"reacts"');
  if (r.melee !== undefined && !(r.melee === true && ['hit', 'hurt'].includes(r.when))) out.push('"melee" goes with hit or hurt');
  if ((r.holds !== undefined || r.parries !== undefined) && !(r.when === 'hit' && r.does?.take)) out.push('"holds" and "parries" go with take, when hit');
  if (r.checks !== undefined && !(r.checks === true && r.when === 'saveFailed')) out.push('"checks" is true, and goes with saveFailed');
  if ((r.types !== undefined || r.back !== undefined) && !(plain(r.does) && r.does.less)) out.push('"types" and "back" go with less');
  if (r.types !== undefined && !(Array.isArray(r.types) && r.types.length)) out.push('"types" lists damage types');
  const b = r.back;
  if (b !== undefined && !(plain(b) && ['pool', 'save', 'dc'].every(k => typeof b[k] === 'string') && ['cost', 'count', 'near', 'far'].every(k => Number.isFinite(b[k])) && amount(b.die) && amount(b.flat))) {
    out.push('"back" needs a pool, cost, save, dc, count, die, flat, near and far');
  }
  if (r.saves !== undefined && !(Array.isArray(r.saves) && r.saves.length && String(r.when).endsWith('aveFailed'))) out.push('"saves" lists abilities, and goes with saveFailed or allySaveFailed');
  if (r.against !== undefined && !(Array.isArray(r.against) && r.against.length && (String(r.when).endsWith('aveFailed') || r.when === 'shrugs'))) {
    out.push('"against" lists conditions, and goes with saveFailed, allySaveFailed or shrugs');
  }
  if (!(WHEN                     ).includes(r.when)) out.push(`"reacts" has to happen when one of ${WHEN.join(', ')}`);
  if (r.on !== undefined && !((r.when === 'foeSucceeds' || (r.when === 'saveFailed' && r.checks) || (r.when === 'before' && !r.on?.includes?.('damage') && !r.on?.includes?.('check'))) && Array.isArray(r.on) && r.on.length && r.on.every((x     ) => (ROLLS                     ).includes(x)))) {
    out.push(`"on" goes with foeSucceeds or before and lists ${ROLLS.join(', ')}; before, only attack and save`);
  }
  const does = plain(r.does) ? r.does : {};
  const fits                           = { hit: ['take', 'again', 'less', 'turn'], allyHit: ['take', 'again', 'less'], missed: ['add', 'again'], allyMissed: ['add', 'again'], dodged: ['strike', 'power', 'onto', 'leap'], before: ['lean'], ...Object.fromEntries(ANSWERED.filter(w => w !== 'hurt' && w !== 'dodged').map(w => [w, w === 'foeFalls' ? ['power', 'regain'] : w === 'spellCrit' ? ['power', 'cantrip'] : w === 'shrugs' ? ['power'] : ['strike', 'power', 'leap']])), saved: ['none'], initiative: ['add'], saveFailed: ['add', 'again'], allySaveFailed: ['add', 'again'], foeSucceeds: ['take', 'again', 'less'], hurt: ['strike', 'power', 'leap'] };
  if (Object.keys(does).length !== 1) out.push('"reacts" has to do one of add, take, again, less, strike, power, lean, cantrip, regain, none, leap, turn, onto');
  only(does, ['add', 'take', 'again', 'less', 'strike', 'power', 'lean', 'cantrip', 'regain', 'none', 'leap', 'turn', 'onto'], '"does"');
  for (const [k, v] of Object.entries(does)) {
    if (fits[r.when] && !fits[r.when].includes(k)) out.push(`"${k}" cannot be done when ${r.when}`);
    if (k === 'again') { if (v !== true && v !== 'advantage') out.push('"again" has to be true or "advantage"'); }
    else if (k === 'power') { if (typeof v !== 'string' || !v) out.push('"power" has to name a power'); }
    else if (k === 'lean') { if (!(LEANS                  ).includes(v)) out.push(`"lean" is one of ${LEANS.join(', ')}`); }
    else if (k === 'strike' || k === 'cantrip' || k === 'none') { if (v !== true) out.push(`"${k}" has to be true`); }
    else if (k === 'onto') { if (!amount(v)) out.push('"onto" has to be feet'); }
    else if (k === 'leap') { if (!plain(v) || !amount((v       ).feet)) out.push('"leap" needs "feet"'); }
    else if (k === 'turn') { if (!plain(v) || !['wis', 'int', 'cha'].includes((v       ).save) || !((v       ).dc === 'spell' || amount((v       ).dc))) out.push('"turn" needs a "save" (wis, int or cha) and a "dc"'); }
    else if (k === 'regain') { if (!plain(v) || typeof (v       ).pool !== 'string' || !amount((v       ).count)) out.push('"regain" has to have a "pool" and a "count"'); }
    else if (!plain(v) || !Object.keys(v).length || Object.entries(v).some(([x, n]) => (x === 'half' ? k !== 'less' || n !== true : x === 'perSlot' ? k !== 'less' || !r.costs?.slot : !['die', 'flat', 'count'].includes(x) || !amount(n)))) {
      out.push(`"${k}" has to be a "die", a "flat" number or both${k === 'less' ? ', or "half"' : ''}`);
    }
  }
  if (r.at !== undefined && !(does.power && ['foe', 'you', 'friend', 'other'].includes(r.at))) out.push('"at" goes with a power: foe, you, friend or other');
  if (r.at === 'friend' && !['allyHurt', 'allyFalls', 'foeStrikes'].includes(r.when)) out.push('nothing has happened to a "friend" then');
  if ((r.arm !== undefined || r.halts !== undefined) && !does.strike) out.push('"arm" and "halts" go with strike');
  if (r.arm !== undefined && !(Array.isArray(r.arm) && r.arm.length)) out.push('"arm" lists sorts of weapon');
  // A save anybody makes, not only the other side.
  if (r.when === 'shrugs' ? r.stays !== undefined || ![undefined, 'anybody'].includes(r.whose) : (r.whose !== undefined || r.stays !== undefined) && r.when !== 'before') out.push('"whose" and "stays" go with before; with shrugs, "whose" can only be anybody');
  if (r.shield !== undefined && r.when !== 'before' && r.when !== 'saved') out.push('"shield" goes with before or saved');
  if (does.cantrip && !r.costs?.reaction) out.push('"cantrip" costs a reaction');
  if (r.when === 'before' && !(WHOSE                  ).includes(r.whose)) out.push(`before whose roll: ${WHOSE.join(', ')}`);
  if (r.then !== undefined && !(does.less || does.lean)) out.push('"then" goes with less or lean');
  if (r.plus !== undefined && !(does.again && amount(r.plus))) out.push('"plus" is a number, with again');
  const costs = r.costs ?? {};
  if (!plain(costs)) out.push('"costs" has to be an object');
  else {
    only(costs, ['reaction', 'pool', 'cost', 'uses', 'back', 'slot'], '"costs"');
    if (costs.reaction !== undefined && costs.reaction !== true) out.push('"reaction" has to be true');
    if (costs.pool !== undefined && (typeof costs.pool !== 'string' || !costs.pool)) out.push('"pool" has to name a pool');
    if (costs.pool !== undefined && costs.uses !== undefined) out.push('it spends from a pool or has uses of its own, not both');
    for (const k of ['cost', 'uses', 'back', 'slot']) if (costs[k] !== undefined && !amount(costs[k])) out.push(`"${k}" has to be a number, "level" or a table by level`);
    if (!costs.reaction && !costs.pool && costs.uses === undefined && costs.slot === undefined) out.push('"reacts" has to cost something: the Reaction, a pool, a slot or uses');
  }
  if (r.range !== undefined && !(Number.isFinite(r.range) && r.range > 0)) out.push('"range" is in feet');
  if (r.sight !== undefined && r.sight !== true) out.push('"sight" has to be true');
  return out;
}
