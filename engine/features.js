// What a class lets somebody do in a fight (D112), by class, subclass and level.
//
// Two kinds. What somebody chooses to do -- Second Wind, Action Surge, Preserve
// Life -- is written like something a magic item casts (magic.ts, arts.json), so
// it is counted, shown and pressed the same way. What is simply true of them --
// Sneak Attack, a critical hit on a 19 -- is a line in `Features`, read by the
// rule it bends.
//
// Who has which of them, and from what level, is data: sim/content/packs/ (D129).
// The open rules are there for the classes that can be played, up to level 12
// (D128). The choices inside a class are in picks.ts.
import { content } from './content.js?v=mye1qhee';
                                       
import { featuresFor, gathered } from './packs.js?v=mye1qhee';
                                          
                                         
                                                                
                                                

                           
                                                              
                  
                                           
                 
                                                                
                 
              
                                                           
                
                                                
                 
                                                                      
                 
                                                               
                
                                                                                                                         
                   
                 
                                                                         
                
                                                        
                 
                                                                          
                    
                                                                                                           
               
               
                                                                                                   
                 
                                                                                                      
                     
                                                                         
                   
                                                                                           
                  
                                                                               
                     
                                                         
                   
                                                                
                
                                                                                  
                       
                                                                                           
                   
                                                       
                
                                                                                                            
                   
                 
                                                                 
               
                                                             
                  
                                                                  
                  
                                                                               
              
                                                               
                
                                              
                
                                                               
                  
                                                                                           
              
                                                                                       
                 
                                                                 
                 
                                                                  
                 
                                                                                                            
                   
                                                                                                                   
                 
                                                                                                  
                  
                
                                                                                                            
                
                                                                        
               
                                                                                                                              
                 
                  
                   
                                                                        
                   
                                                              
                
                                                                      
               
 

/** Every rule a feature can bend, and what it is given as. A pack can use these and no others. */
export const FLAGS                                           = {
  critOn: 'number', sneak: 'number', cunning: 'yes', aims: 'yes', uncanny: 'yes', evasion: 'yes', shifts: 'yes',
  lifegiver: 'yes', blessed: 'yes', potent: 'yes', sculpts: 'yes', recovers: 'number', great: 'yes',
  pairs: 'yes', athlete: 'yes', foretells: 'number', alertness: 'yes', castsBack: 'yes', ambushes: 'yes', breaksFocus: 'yes', thinks: 'yes', indomitable: 'number', masterful: 'yes', heroic: 'yes',
  strikes: 'number', fervent: 'yes', sears: 'yes', tricks: 'number', reliable: 'yes', fast: 'yes', climbs: 'yes',
  unseen: 'yes', empowers: 'yes', jack: 'yes', recalls: 'yes', rallies: 'yes', nimble: 'yes', respite: 'yes', rekindles: 'yes',
  swift: 'number', duels: 'yes', trades: 'yes', savage: 'yes', lucky: 'yes', eager: 'yes', threads: 'yes', longshot: 'yes', closeshot: 'yes', attacks: 'number', weaves: 'yes',
};

/** What somebody's class gives them, out of the packs that are in use (packs.ts). */
export function featuresOf(cls        , subclass                    , level        , picks                             , mods                )                                                                                                                          {
  return gathered(featuresFor(content().packs ?? [], cls, subclass, level, picks), cls, level, mods);
}
