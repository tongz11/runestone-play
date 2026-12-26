// Core data shapes (spec §12). Every persisted object carries a schemaVersion;
// runtime-only shapes do not.
//
// These are deliberately plain and JSON-serializable: D1 requires the engine to
// stay portable, and D18 puts heavy work in a Web Worker, which means state has
// to cross a structured-clone boundary.

export const SCHEMA_VERSION = 1;

                                                                    
export const ABILITIES                     = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

                                                    

                                                                                         

/** D22: the square a creature occupies, in cells per side. */
export const FOOTPRINT                               = {
  tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4,
};

                        
                                                                                 
                                                                           

                           
                                                                                 
                                                                          
                                                      
                                                                                                       
             

/** Advantage and disadvantage cancel rather than stack (2024 rules). */
                                                               

                           
                 
                
 

/**
 * Every roll the engine makes, in a form the combat log can render (D3, §8.1).
 * `rolls` holds everything rolled including discarded dice; `kept` holds what
 * counted, so the UI can grey out the dropped d20 under advantage.
 */
                             
                   
                  
                 
                        
                
                 
                                                  
                     
                   
 

                               
                 
                   
 

/** One die group, as it appears in a stat block: 2d6 + 3 slashing. */
                             
                
              
                
                   
 

                           
                           
                            
                                
                                       
 

/**
 * A creature in an encounter (spec §12, "combatant runtime state"). Party
 * members and monsters share this shape so the engine never branches on side.
 */
                            
             
               
                          
                                                                     
                    

                           
                      
                           

             
                
             
                      

                                
                                                                             
               

                                                                          
                     
     
                                                                           
                                                                          
     
                    
                                                                                                                         
                                                     
                                                           
                   
                                                                                        
                  

                       
                                 
                     
                                                                          
                                                          

                             
                    

                         
                            

                                                                           
                                                                                       

                                                        
                        
                       
     
                                                                           
                                                                               
     
                                     
                                                                                                      
                                                      
                                                                                                                
                                              
                      
                              
                                   
                                                                         
                    
                      
                                    
                 

     
                                                                               
                                                                               
                                                                        
     
              
                   
                      
                     
                  
                
    

                                                        
                                                

                                                                            
                 

                                                    
                                                                                                

                                                                                  
                                
                                                                                          
              
                                                 
                                                                                          
                                                  

                                                                     
                                                          
 

                                                

/**
 * An ongoing bonus from a buff spell. `die` is rolled each time it applies
 * (Bless is 1d4 per roll, not a fixed +2); `flat` is a constant (Shield of
 * Faith is +2 AC).
 */
                       
                
                 
               
                
                                                                                                        
                                                        
                                                    
                                                                  
               
 

/**
 * A thing a combatant can do. `kind: 'prose'` is content the engine cannot
 * execute (D9) -- it must be surfaced to the player as unimplemented, and
 * skipped by the AI, never silently dropped.
 */
                                  
               
                                                             
                                                                                    
                            
                                                             
                                              
                                                                                       
                

                                                                                
                                          
             
                                          
                                                                                            
                   
                          
    
                                                                                       
                                                                   
                                                                                
                   

                                                                          
                  
                             
                           
                          
                                      
                      
                       
    

                                                
                      
                    
 

                                
                      
                                                     
                
                       
                       
                           
                       
                      
     
                                                                              
                                                                          
     
                      
     
                                                                             
                                                                         
     
                                                      
                                                                                 
                   
                                                                   
                    
                                                                                                                           
                
                   
 

                        
                
                                      
                                                      
                      
 

/** What `preview()` returns (D12). Pure: consumes no randomness. */
                                
                    
                     
                                                                                   
                         
                       
                   
                 
 

                               
                   
                 
                         
               
                    
                         
                            
                      
                                                                              
                        
                         
                        
 
