// The reaction policy hook (D75, amending D54/D72): lets a host ask a player
// before a PARTY reaction fires, instead of the engine always casting it the
// instant it would help. `shieldReaction` and `counterspellReaction`
// (spellcasting.ts) consult this, strictly after their existing "would it
// matter" gate -- the policy is only ever asked about a reaction that would
// otherwise be worth casting, so "decline" always means giving something up,
// never wasting a slot that was never going to help.
//
// With no policy installed on the Encounter, both reactions behave exactly as
// they did before this existed: they cast unconditionally once the gate
// passes (today's Auto behaviour). Enemy reactions never consult this at all
// -- they stay AI-decided, always (the owner's decision).
                                             

/** What kind of reaction is asking, and the numbers a prompt would show. */
                              
                                              
                    
                      
                                                                          
                   
                     
                                                                       
                      
              
                                                               
                 
                      
                                                                          
                            
                     
                     
                                                                                                
                
               
               
              
                                                                                         
                
                 
                                                                                                                       
                   
                                                                                       
               
                                                                      
                          
 

/** What a player can say to it. `at:` and a square is yes, and there; plain yes is the best of them. */
                                                                 
                                                      

/**
 * `'ask'` means "pause here and put the question to a player" -- the host is
 * expected to have already replayed this exact step on a throwaway copy to
 * find out whether asking is even necessary (D15's determinism is what makes
 * that replay trustworthy): see `cloneEncounter` in `./clone.ts`.
 */
                                                                    

/**
 * Thrown the instant a policy answers `'ask'`, to unwind the call stack back
 * to whoever called `apply()` -- the engine has no other way to pause a
 * synchronous call partway through. Never reaches a player: the host either
 * discards the copy it was thrown on (nothing was mutated for real), or, if
 * it escapes an application meant to be final, that is a bug in the host's
 * own bookkeeping of which asks it has already answered.
 */
export class ReactionPause extends Error {
           ask             ;
  constructor(ask             ) {
    super(`reaction pause: ${ask.kind} for ${ask.reactorName}`);
    this.name = 'ReactionPause';
    this.ask = ask;
  }
}

/**
 * The one place `shieldReaction`/`counterspellReaction` call into a policy:
 * no policy at all reproduces today's unconditional cast (Auto), and `'ask'`
 * becomes a `ReactionPause` so neither caller has to know how to unwind.
 */
export function consultReactionPolicy(
  policy                            , ask             ,
)                 {
  if (!policy) return 'cast';
  const decision = policy(ask);
  if (decision === 'ask') throw new ReactionPause(ask);
  return decision;
}

/** Cheap expected damage for a Shield ask, when a profile is at hand (D12: the same averaging `previewAttack` uses, not a second copy of it). */
export function expectedDamageOf(profile                                                                                                                     )         {
  const avg = (d                                               ) => d.count * (d.die + 1) / 2 + d.bonus;
  return [...profile.damage, ...profile.extra].reduce((s, d) => s + avg(d), 0);
}

                          
