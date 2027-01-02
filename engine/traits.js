// What a feature makes true of somebody for as long as something else holds (D129):
// always, only while a state such as Rage is on, only without heavy armour, only while
// they can act. The changes themselves are `Gives` (effects.ts), read in the same places.
//
// A pack also says here what somebody may choose as they attack (`AttackChoice`):
// Reckless Attack and Brutal Strike. encounter/stances.ts carries those out.
                                          
                                                                                

                        
                                                
               
                
                                                                                       
                                        
                                                                                                
                   
               
     
                                                                                                  
                                                                                                                       
                                                                                                                                     
                                                                                                                       
     
                                                                                                                                                                                                               
                                                                                                                       
                               
                                                           
                         
                                                                                                            
               
                                                                                         
                
                                                                                                                
                                           
                                                                                      
                 
                                                                                                                                          
                                                                            
                                                            
                 
                                                                                                                
                                                       
                                                                      
                       
                                                                                       
                                         
                                                                                                                   
                                              
                                                                                            
                    
                                                                                                      
                        
                                                                           
                                 
                                                                                                   
                           
                                                                                
                  
                                                                                 
                                                   
                                                                          
                  
                                                                                                                                             
                                                                                                                                                                            
                                                        
                          
                                                                                                                               
                                                                               
                                                                                                                         
                                                              
                                                                 
                                            
                                                                                                                           
                                         
                                                                                                    
                 
                   
                                                                                                                                  
                                                                        
                                                                     
                
                                              
                     
                                                                                                    
                  
                 
                                                                                                                 
                                         
 
/** `bare`: neither armour nor a shield. */
                                                     

/** Unarmed Strikes made with a Bonus Action, each aimed as it is made: Flurry of Blows. */
                          
               
               
                
                
                
               
 

/** What a hit does besides, chosen before the roll and carried out once it lands (encounter/strikes.ts). */
                          
                                
                                                                         
                                                                                                       
                 
               
                                                
                
                            
                
                                                                             
                                     
                                                                                                                                         
                                            
 

                               
               
                                                                
             
                                  
               
                                                    
                    
                                                     
               
                                                            
                
                                                       
                
                                                                                                                                  
                                        
                                                                       
                
                                                     
                
                                                                                                  
                
                                                                                                    
              
                 
                                                                                                      
                  
              
                                                                 
                  
                                     
                 
                
                
                                                                                                         
                 
 

                                                                                                                              

/** Whether a spell, a state or a choice of this name is on somebody. */
export const under = (c                          , name        )          => Boolean(c.boons?.some(b => b.spell === name));

// Read off the list itself: conditions.ts asks this module, and must not be asked back.
const HELPLESS = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];
export const meets = (c        , need       )          =>
  (need === 'noHeavyArmour' ? !c.heavy : need === 'bare' ? !c.armored && !c.shielded : need === 'able' ? !c.conditions?.some(x => HELPLESS.includes(x.name)) : true);

export const holds = (c        , t       )          => (t.while ?? []).every(name => under(c, name)) && meets(c, t.needs);

/** The changes their features make now. `about` picks out what is asked for before anything else is looked at. */
export const standing = (c        , about                       )                                   =>
  (c.traits ?? []).flatMap(t => (t.gives && about(t.gives) && holds(c, t) ? [{ gives: t.gives, name: t.name }] : []));
