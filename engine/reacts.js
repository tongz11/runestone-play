// What a creature may do about a roll just made (D129): the data it is written in,
// what a pack may say, and the hook the rules that roll dice call.
//
// The rules that roll (attack.ts, saves.ts, checks) do not know the fight around
// them, so whoever is playing one sits down here while a step is carried out. With
// nobody sitting, or nothing to react with, no die is rolled that was not before.
                                    
                                                                                            

export const WHEN = ['hit', 'allyHit', 'saveFailed', 'allySaveFailed', 'foeSucceeds', 'hurt', 'missed', 'allyMissed', 'dodged']         ;
export const ROLLS = ['attack', 'check', 'damage']         ;

                                       
                                                   

/** A die, a number, or both. */
                                                                                                    

                        
                                                                
               
             
                                                                       
                              
         
                                             
                 
                                                                                        
                  
                                                           
                               
                                   
                  
                                                                     
                  
    
           
                    
                                                          
                  
                                                 
                  
                                                                      
                  
                  
                                               
                  
    
                 
               
                                             
                   
                                                                                
                     
                                                                                          
                
                                                                                       
                       
     
                                                                                                                  
                                                                                                           
     
                                                                                                                                         
 

/** What a damage roll was: its types, the biggest part first, and whether it came from afar. */
                                                              

                       
                 
                                               
                                     
                                             
               
                                       
                     
                                                                                   
                  
                                                    
                            
 

                        
                    
                                                        
                        
                                                                                      
                                                              
                                                                                      
                                                                                                       
 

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
  only(r, ['when', 'on', 'does', 'costs', 'while', 'range', 'sight', 'against', 'checks', 'types', 'back'], '"reacts"');
  if (r.checks !== undefined && !(r.checks === true && r.when === 'saveFailed')) out.push('"checks" is true, and goes with saveFailed');
  if ((r.types !== undefined || r.back !== undefined) && !(plain(r.does) && r.does.less)) out.push('"types" and "back" go with less');
  if (r.types !== undefined && !(Array.isArray(r.types) && r.types.length)) out.push('"types" lists damage types');
  const b = r.back;
  if (b !== undefined && !(plain(b) && ['pool', 'save', 'dc'].every(k => typeof b[k] === 'string') && ['cost', 'count', 'near', 'far'].every(k => Number.isFinite(b[k])) && amount(b.die) && amount(b.flat))) {
    out.push('"back" needs a pool, cost, save, dc, count, die, flat, near and far');
  }
  if (r.against !== undefined && !(Array.isArray(r.against) && r.against.length && String(r.when).endsWith('aveFailed'))) {
    out.push('"against" lists conditions, and goes with saveFailed or allySaveFailed');
  }
  if (!(WHEN                     ).includes(r.when)) out.push(`"reacts" has to happen when one of ${WHEN.join(', ')}`);
  if (r.on !== undefined && !(r.when === 'foeSucceeds' && Array.isArray(r.on) && r.on.length && r.on.every((x     ) => (ROLLS                     ).includes(x)))) {
    out.push(`"on" goes with foeSucceeds and lists ${ROLLS.join(', ')}`);
  }
  const does = plain(r.does) ? r.does : {};
  const fits                           = { hit: ['take', 'again', 'less'], allyHit: ['take', 'again', 'less'], missed: ['add', 'again'], allyMissed: ['add', 'again'], dodged: ['strike'], saveFailed: ['add', 'again'], allySaveFailed: ['add', 'again'], foeSucceeds: ['take', 'again', 'less'], hurt: ['strike'] };
  if (Object.keys(does).length !== 1) out.push('"reacts" has to do one of add, take, again, less, strike');
  only(does, ['add', 'take', 'again', 'less', 'strike'], '"does"');
  for (const [k, v] of Object.entries(does)) {
    if (fits[r.when] && !fits[r.when].includes(k)) out.push(`"${k}" cannot be done when ${r.when}`);
    if (k === 'again') { if (v !== true && v !== 'advantage') out.push('"again" has to be true or "advantage"'); }
    else if (k === 'strike') { if (v !== true) out.push('"strike" has to be true'); }
    else if (!plain(v) || !Object.keys(v).length || Object.entries(v).some(([x, n]) => (x === 'half' ? k !== 'less' || n !== true : !['die', 'flat'].includes(x) || !amount(n)))) {
      out.push(`"${k}" has to be a "die", a "flat" number or both${k === 'less' ? ', or "half"' : ''}`);
    }
  }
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
