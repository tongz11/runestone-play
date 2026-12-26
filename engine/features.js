// What a class lets somebody do in a fight (D112), by class, subclass and level.
//
// Two kinds. What somebody chooses to do -- Second Wind, Action Surge, Preserve
// Life -- is written like something a magic item casts (magic.ts, arts.json), so
// it is counted, shown and pressed the same way. What is simply true of them --
// Sneak Attack, a critical hit on a 19 -- is a line in `Features`, read by the
// rule it bends.
//
// SRD 5.2.1, for the four classes that can be played, up to level 10. Not here:
// Turn Undead, Hide, Cunning Strike, Indomitable, Fighting Styles.
                                       

                           
                                                              
                  
                                           
                 
                                                                
                 
              
                                                
                 
                                                                      
                 
                                                               
                
                                                                                                                         
                   
                 
                                                                         
                
                                                        
                 
                                                                          
                    
 

export function featuresOf(cls        , subclass                    , level        )                                       {
  const features           = {}, spells                                       = [];
  const from = (at        )          => level >= at;
  if (cls === 'Fighter') {
    spells.push({ spell: 'Second Wind', uses: from(10) ? 4 : from(4) ? 3 : 2, back: 1, self: true, plus: level });
    if (from(2)) spells.push({ spell: 'Action Surge', uses: 1, back: 1, self: true });
    if (from(5)) features.shifts = true;
    if (subclass === 'Champion' && from(3)) features.critOn = 19;
  }
  if (cls === 'Rogue') {
    features.sneak = Math.ceil(level / 2);
    if (from(2)) features.cunning = true;
    if (from(3)) features.aims = true;
    if (from(5)) features.uncanny = true;
    if (from(7)) features.evasion = true;
  }
  if (cls === 'Cleric' && subclass === 'Life Domain') {
    // Channel Divinity, which has only this to spend it on here.
    if (from(3)) spells.push({ spell: 'Preserve Life', uses: from(6) ? 3 : 2, back: 1, self: true });
    if (from(3)) features.lifegiver = true;
    if (from(6)) features.blessed = true;
  }
  if (cls === 'Wizard') {
    features.recovers = Math.ceil(level / 2);
    if (subclass === 'Evoker' && from(3)) features.potent = true;
    if (subclass === 'Evoker' && from(6)) features.sculpts = true;
  }
  return { features, does: spells.length ? [{ item: cls, power: { spells }, feature: true }] : [] };
}
