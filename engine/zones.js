// Lingering spell areas: the patch of ground a Web or a Spike Growth leaves
// behind, as opposed to an instantaneous blast like Fireball which is over the
// moment it resolves.
//
// A zone is an expiring, concentration-linked piece of encounter state that the
// board draws and the rules act on. Most of the interesting ones keep working
// after the casting: a Spirit Guardians aura catches whoever walks into it and
// whoever ends their turn in it, and it drags along behind the cleric carrying
// it. Those triggers are read off the spell's own text (D33).
//
// A zone whose text describes no trigger this build understands carries
// `ongoingEffect: false`, and the view says so rather than implying an effect
// that never lands (D9).

                                        
                                             

/**
 * When a lingering area acts on somebody. Read from the spell's text; the
 * dominant 2024 phrasing is "whenever the Emanation enters a creature's space
 * and whenever a creature enters the Emanation or ends its turn there".
 */
                              
                                        
                   
                                                                               
                   
                                                                
                     
                                          
                       
 

export const NO_TRIGGER              = {
  onEnter: false, onSweep: false, onTurnEnd: false, onTurnStart: false,
};

export const triggersAnything = (t             )          =>
  t.onEnter || t.onSweep || t.onTurnEnd || t.onTurnStart;

/**
 * Read the triggers out of a spell's description.
 *
 * Deliberately narrow. Spike Growth charges "2d4 for every 5 feet it travels",
 * which is a different model entirely and is not pretended at here.
 */
export function triggersFromText(text        )              {
  const t = String(text ?? '');
  const AREA = '(Emanation|Sphere|Cube|area|webs|cloud|fog)';
  return {
    onEnter: new RegExp(`enters? (the|this) ${AREA}`, 'i').test(t)
      || /enters the webs/i.test(t),
    onSweep: new RegExp(`${AREA}[^.]{0,40}(enters|moves into)`, 'i').test(t),
    onTurnEnd: /ends? its turn (there|in)/i.test(t),
    onTurnStart: /starts? its turn (there|in)/i.test(t),
  };
}

/**
 * Movement effects a lingering area's own text describes (D77), read the same
 * way `triggersFromText` reads its triggers -- narrowly, off the printed
 * words, rather than guessed at per spell.
 *
 * `difficultTerrain` catches every phrasing the bundle actually uses ("are
 * Difficult Terrain", "is Difficult Terrain", "into Difficult Terrain");
 * `slowsOthers` catches Spirit Guardians' "Speed is halved" and nothing
 * weaker, so a spell that merely reduces Speed by a flat amount (Ray of
 * Frost) is not mistaken for this, quite different, effect -- and in any
 * case a single-target ray leaves no zone to carry the flag on.
 */
export function movementEffectsFromText(text        )                                                      {
  const t = String(text ?? '');
  return {
    difficultTerrain: /\bDifficult Terrain\b/i.test(t),
    slowsOthers: /Speed is halved/i.test(t),
  };
}

                       
             
                
                   
                     
                          
                                                                             
                  
                                                                  
            
     
                                                                            
                                             
     
                    
                                                                                   
                      
                                                                            
                            
                         
                                                                               
                         
                                                        
                       
                                                                                  
                            
     
                                                                            
                                                                            
                                                                             
                                                       
     
                   
                                                                                    
                                    
     
                                                                              
                                                                             
                                                                              
                                                                              
                                                                           
                                                                             
                         
     
                            
                                                                        
                    
                                                                 
                                       
                                                                                                                  
                                                                     
               
                  
                                                                                  
                                                                   
                  
                                                       
                
                  
     
                                                                           
                                                                           
                                                                          
                                                                            
                                                                  
     
                       
                                                                                                               
                     
              
                                                                                                        
                                         
                                                                                        
                 
                                                       
               
                                                
                    
                                                                                             
                    
                                         
                 
                                                                                         
                   
 

/** "The Sphere is Heavily Obscured", and "making it Heavily Obscured". */
export const obscuresFromText = (text        )          => /\bHeavily Obscured\b/i.test(String(text ?? ''));

const ROUND_SECONDS = 6;

/**
 * How many rounds a printed duration lasts.
 *
 * Returns 0 for something instantaneous, which leaves no zone at all, and null
 * for a duration with no fixed end -- those run until concentration drops or the
 * fight does.
 */
export function roundsForDuration(text                           )                {
  const s = String(text ?? '').trim().toLowerCase();
  if (!s || s.startsWith('instant')) return 0;

  const m = /(\d+)\s*(round|second|minute|hour|day)/.exec(s);
  if (!m) return null;                       // "until dispelled", "special", ...

  const n = Number(m[1]);
  switch (m[2]) {
    case 'round': return n;
    case 'second': return Math.max(1, Math.round(n / ROUND_SECONDS));
    case 'minute': return n * 10;
    case 'hour': return n * 600;
    case 'day': return n * 14400;
    default: return null;
  }
}

/**
 * Zone ids.
 *
 * Reset with the encounter, so a replayed seed produces the same ids and a log
 * from one run can be compared against another (D15).
 */
let nextZoneId = 1;

export function resetZoneIds()       {
  nextZoneId = 1;
}

export function newZoneId()         {
  return `zone#${nextZoneId++}`;
}

/**
 * Count a round off every timed zone and hand back the ones that just ran out.
 * Zones waiting on concentration are untouched; they end when it does.
 */
export function tickZones(zones        )         {
  const expired         = [];
  for (const z of zones) {
    if (z.roundsLeft === null) continue;
    z.roundsLeft -= 1;
    if (z.roundsLeft <= 0) expired.push(z);
  }
  return expired;
}

/** Drop the zones a caster was sustaining with a given spell. */
export function dropZonesFor(zones        , casterId        , spell        )         {
  const dropped = zones.filter(z => z.casterId === casterId && z.spell === spell);
  for (const z of dropped) zones.splice(zones.indexOf(z), 1);
  return dropped;
}
