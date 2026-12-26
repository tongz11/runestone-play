// Idle profiles: the data half of D39.
//
// A profile is shared, frozen, and read-only. Hundreds of tokens point at the
// same object; nothing here is ever cloned or mutated per token, which is what
// keeps a busy board allocation-free.
//
// Amplitudes are authored in pixels against the 128 x 192 reference frame,
// because that is how the numbers were specified and how they are easiest to
// argue about. The controller normalises them, so a token drawn at any size
// moves proportionally.

                          
                       
                    
               
                      
                     
              
                
                

                         
                                                                      
                                                                          

export const PART_CHANNELS                         = Object.freeze([
  'torso', 'head', 'frontArm', 'backArm', 'frontLeg', 'backLeg',
  'wings', 'tail', 'weapon', 'shield', 'cape', 'backpack', 'eyes',
]);

                           
                                                                            
                                                                                 

/**
 * One occasional flourish. `requires: null` targets the root, which is what
 * lets a flat sprite with no channels at all still show a sign of life.
 */
                                
                               
                           
                                        
                                    
                        
                        
                                                                        
                           
 

/** A part that follows the body rather than driving it: capes, tails, wings. */
                                         
                                
                                   
                       
                       
                                                                            
                            
                         
                                                                        
                       
 

                              
                      
                                   
                             
                                                                   
                              
                                                                         
                               
                                                      
                                
                                                                   
                                         
                               
                             
                                      
                             
                                                       
                                                                                 
                                
                          
                          
                                
                                       
                                       
                                                        
                                                
                                                                          
                                   
                                    
 

const GROUND_PIVOT_X = 64 / 128;
const GROUND_PIVOT_Y = 180 / 192;

/** Defaults every profile starts from, so each one states only its character. */
const BASE = {
  grounded: true,
  rootRisePx: 2,
  rootDriftPx: 0,
  breathAmount: 0.012,
  breathHorizontalRatio: 0.4,
  swayDegrees: 0.3,
  swayPhase: Math.PI / 3,
  headCounterDegrees: 0.18,
  headBobPx: 0.6,
  weightCurve: 'smooth'         ,
  flatScaleCap: 0.019,
  pivotX: GROUND_PIVOT_X,
  pivotY: GROUND_PIVOT_Y,
  blendSeconds: 0.2,
  microIdleMinSeconds: 5,
  microIdleMaxSeconds: 13,
  secondary: []                                     ,
  microIdles: []                            ,
  envelopeWidthPx: 104,
  envelopeHeightPx: 174,
};

const define = (p                                                                )              =>
  Object.freeze({ ...BASE, ...p })               ;

// Micro-idles shared by anything with a face or a spare hand.
const BLINK                = Object.freeze({ kind: 'blink', seconds: 0.14, requires: 'eyes', scaleY: 0.05 });
const LOOK_AROUND                = Object.freeze({ kind: 'look_around', seconds: 1.6, requires: 'head', rotationDegrees: 9 });
const SHIELD_CHECK                = Object.freeze({ kind: 'shield_check', seconds: 0.9, requires: 'shield', rotationDegrees: 4.5, yPx: -2.6 });
const WEAPON_ADJUST                = Object.freeze({ kind: 'weapon_adjust', seconds: 0.8, requires: 'weapon', rotationDegrees: 6, yPx: -2.2 });
/** Root-only, so a flat sprite is never completely inert. */
const WEIGHT_SHIFT                = Object.freeze({ kind: 'weight_shift', seconds: 1.3, requires: null, xPx: 2.2, rotationDegrees: 0.55 });
const TAIL_SWISH                = Object.freeze({ kind: 'tail_swish', seconds: 1.5, requires: 'tail', rotationDegrees: 14 });
const WING_ADJUST                = Object.freeze({ kind: 'wing_adjust', seconds: 1.1, requires: 'wings', rotationDegrees: 10, yPx: -3 });
const EAR_FLICK                = Object.freeze({ kind: 'ear_flick', seconds: 0.35, requires: 'head', rotationDegrees: 3.4 });
const HOOF_SHIFT                = Object.freeze({ kind: 'hoof_shift', seconds: 0.9, requires: null, xPx: 2.6, rotationDegrees: 0.7 });
const FLOAT_DRIFT                = Object.freeze({ kind: 'float_drift', seconds: 2.6, requires: null, xPx: 5, yPx: -3.8 });

export const IDLE_PROFILES                                        = Object.freeze({
  // An unarmoured person, standing. The reference the numbers were written for.
  humanoid_standard: define({
    id: 'humanoid_standard',
    archetype: 'humanoid_standard',
    rootRisePx: 5,
    breathAmount: 0.028,
    swayDegrees: 0.7,
    secondary: Object.freeze([
      { channel: 'cape', rotationDegrees: 3, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 0.7 },
      { channel: 'backArm', rotationDegrees: 1.1, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 0.45 },
      { channel: 'frontArm', rotationDegrees: 1.3, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 0.5 },
    ]),
    microIdles: Object.freeze([BLINK, LOOK_AROUND, WEAPON_ADJUST, WEIGHT_SHIFT]),
  }),

  // Plate and a shield. Slower-feeling, smaller, and emphatically not elastic:
  // the flat cap is half the standard one because a scaling suit of armour is
  // the single most obvious way to make this look cheap.
  humanoid_heavy: define({
    id: 'humanoid_heavy',
    archetype: 'humanoid_heavy',
    rootRisePx: 2.6,
    breathAmount: 0.015,
    breathHorizontalRatio: 0.25,
    swayDegrees: 0.36,
    headCounterDegrees: 0.24,
    headBobPx: 0.85,
    weightCurve: 'heavy',
    flatScaleCap: 0.010,
    microIdleMinSeconds: 7,
    microIdleMaxSeconds: 17,
    secondary: Object.freeze([
      { channel: 'shield', rotationDegrees: 1.1, xPx: 0, yPx: 0.8, harmonic: 1, phase: 0, lag: 0.85 },
      { channel: 'weapon', rotationDegrees: 1, xPx: 0, yPx: 0.7, harmonic: 1, phase: 0, lag: 0.8 },
      { channel: 'cape', rotationDegrees: 2, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 1 },
      { channel: 'backpack', rotationDegrees: 0.7, xPx: 0, yPx: 0.5, harmonic: 1, phase: 0, lag: 0.9 },
    ]),
    microIdles: Object.freeze([BLINK, SHIELD_CHECK, WEAPON_ADJUST, WEIGHT_SHIFT]),
  }),

  quadruped: define({
    id: 'quadruped',
    archetype: 'quadruped',
    rootRisePx: 3.4,
    breathAmount: 0.030,
    breathHorizontalRatio: 0.2,
    swayDegrees: 0.3,
    headCounterDegrees: 0.6,
    headBobPx: 2.4,
    secondary: Object.freeze([
      { channel: 'tail', rotationDegrees: 6.5, xPx: 0, yPx: 0, harmonic: 1, phase: 0.4, lag: 0.9 },
      { channel: 'head', rotationDegrees: 0.9, xPx: 0, yPx: 0, harmonic: 2, phase: 0, lag: 0.3 },
    ]),
    microIdles: Object.freeze([BLINK, EAR_FLICK, TAIL_SWISH, HOOF_SHIFT]),
  }),

  winged_quadruped: define({
    id: 'winged_quadruped',
    archetype: 'winged_quadruped',
    rootRisePx: 3.8,
    breathAmount: 0.032,
    swayDegrees: 0.34,
    headCounterDegrees: 0.55,
    headBobPx: 2.6,
    microIdleMinSeconds: 4,
    microIdleMaxSeconds: 11,
    secondary: Object.freeze([
      { channel: 'wings', rotationDegrees: 5, xPx: 0, yPx: 2.4, harmonic: 1, phase: 0, lag: 0.25 },
      { channel: 'tail', rotationDegrees: 8, xPx: 0, yPx: 0, harmonic: 1, phase: 0.6, lag: 1 },
    ]),
    microIdles: Object.freeze([BLINK, TAIL_SWISH, WING_ADJUST, HOOF_SHIFT]),
  }),

  winged_humanoid: define({
    id: 'winged_humanoid',
    archetype: 'winged_humanoid',
    rootRisePx: 5.2,
    breathAmount: 0.026,
    swayDegrees: 0.62,
    secondary: Object.freeze([
      { channel: 'wings', rotationDegrees: 6.5, xPx: 0, yPx: 3.2, harmonic: 2, phase: 0, lag: 0.2 },
      { channel: 'cape', rotationDegrees: 2.6, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 0.7 },
    ]),
    microIdles: Object.freeze([BLINK, LOOK_AROUND, WING_ADJUST, WEIGHT_SHIFT]),
  }),

  // Nothing is standing on anything, so the pivot moves to the middle and the
  // root is free to wander.
  floating: define({
    id: 'floating',
    archetype: 'floating',
    grounded: false,
    rootRisePx: 8,
    rootDriftPx: 5,
    breathAmount: 0.024,
    breathHorizontalRatio: 0.5,
    swayDegrees: 1.1,
    weightCurve: 'buoyant',
    flatScaleCap: 0.022,
    pivotY: 0.5,
    microIdleMinSeconds: 4,
    microIdleMaxSeconds: 10,
    secondary: Object.freeze([
      { channel: 'cape', rotationDegrees: 4.5, xPx: 0, yPx: 0, harmonic: 1, phase: 0.3, lag: 1.1 },
      { channel: 'tail', rotationDegrees: 5.2, xPx: 0, yPx: 0, harmonic: 1, phase: 0.8, lag: 1.2 },
    ]),
    microIdles: Object.freeze([BLINK, LOOK_AROUND, FLOAT_DRIFT]),
  }),

  serpentine: define({
    id: 'serpentine',
    archetype: 'serpentine',
    rootRisePx: 3,
    rootDriftPx: 3,
    breathAmount: 0.022,
    swayDegrees: 1.2,
    headCounterDegrees: 1,
    headBobPx: 3,
    secondary: Object.freeze([
      { channel: 'tail', rotationDegrees: 9, xPx: 0, yPx: 0, harmonic: 1, phase: 1.1, lag: 1.3 },
      { channel: 'head', rotationDegrees: 1.5, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 0.2 },
    ]),
    microIdles: Object.freeze([BLINK, LOOK_AROUND, TAIL_SWISH]),
  }),

  // The one archetype where squash is the point rather than a mistake.
  amorphous: define({
    id: 'amorphous',
    archetype: 'amorphous',
    rootRisePx: 3.4,
    breathAmount: 0.05,
    breathHorizontalRatio: 0.9,
    swayDegrees: 0.25,
    weightCurve: 'buoyant',
    flatScaleCap: 0.05,
    headCounterDegrees: 0,
    headBobPx: 0,
    microIdleMinSeconds: 6,
    microIdleMaxSeconds: 15,
    microIdles: Object.freeze([WEIGHT_SHIFT]),
  }),
});

/** Named example creatures, on top of the eight archetypes. */
export const EXAMPLE_PROFILES                                        = Object.freeze({
  dragon: define({
    ...IDLE_PROFILES.winged_quadruped,
    id: 'dragon',
    archetype: 'winged_quadruped',
    rootRisePx: 5,
    breathAmount: 0.034,
    weightCurve: 'heavy',
    swayDegrees: 0.28,
    microIdleMinSeconds: 6,
    microIdleMaxSeconds: 16,
    secondary: Object.freeze([
      { channel: 'wings', rotationDegrees: 3.6, xPx: 0, yPx: 2.8, harmonic: 1, phase: 0, lag: 0.35 },
      { channel: 'tail', rotationDegrees: 7, xPx: 0, yPx: 0, harmonic: 1, phase: 0.7, lag: 1.15 },
      { channel: 'head', rotationDegrees: 1.1, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 0.4 },
    ]),
    microIdles: Object.freeze([BLINK, TAIL_SWISH, WING_ADJUST]),
  }),

  fairy: define({
    ...IDLE_PROFILES.winged_humanoid,
    id: 'fairy',
    // The 104 x 174 envelope is the figure for a standing medium humanoid.
    // Something that hovers or has no skeleton is not that, and needs the room.
    envelopeWidthPx: 112,
    envelopeHeightPx: 182,
    archetype: 'winged_humanoid',
    grounded: false,
    rootRisePx: 9,
    rootDriftPx: 6,
    swayDegrees: 1.6,
    weightCurve: 'buoyant',
    pivotY: 0.5,
    microIdleMinSeconds: 3,
    microIdleMaxSeconds: 8,
    secondary: Object.freeze([
      // Three beats a loop: still exactly seam-safe, because 3 is an integer.
      { channel: 'wings', rotationDegrees: 11, xPx: 0, yPx: 4, harmonic: 3, phase: 0, lag: 0.1 },
    ]),
    microIdles: Object.freeze([BLINK, LOOK_AROUND, WING_ADJUST, FLOAT_DRIFT]),
  }),

  unicorn: define({
    ...IDLE_PROFILES.quadruped,
    id: 'unicorn',
    archetype: 'quadruped',
    rootRisePx: 3.2,
    swayDegrees: 0.28,
    headCounterDegrees: 0.68,
    microIdles: Object.freeze([BLINK, EAR_FLICK, TAIL_SWISH, HOOF_SHIFT]),
  }),

  slime: define({
    ...IDLE_PROFILES.amorphous,
    id: 'slime',
    archetype: 'amorphous',
    rootRisePx: 3,
    breathAmount: 0.07,
    breathHorizontalRatio: 1,
    flatScaleCap: 0.07,
    envelopeWidthPx: 112,
    envelopeHeightPx: 180,
  }),

  ghost: define({
    ...IDLE_PROFILES.floating,
    id: 'ghost',
    // The 104 x 174 envelope is the figure for a standing medium humanoid.
    // Something that hovers or has no skeleton is not that, and needs the room.
    envelopeWidthPx: 108,
    envelopeHeightPx: 180,
    archetype: 'floating',
    rootRisePx: 9.5,
    rootDriftPx: 6,
    breathAmount: 0.03,
    swayDegrees: 1.5,
    microIdles: Object.freeze([LOOK_AROUND, FLOAT_DRIFT]),
  }),

  // Nix Harrowgate. Studded leather and daggers: light, quick, and never quite
  // still. The liveliness is in the *rate* as much as the amplitude -- a thief
  // fidgets more often rather than more widely.
  rogue_light: define({
    ...IDLE_PROFILES.humanoid_standard,
    id: 'rogue_light',
    archetype: 'humanoid_standard',
    rootRisePx: 5.5,
    breathAmount: 0.026,
    swayDegrees: 0.95,
    headCounterDegrees: 0.5,
    headBobPx: 1.6,
    microIdleMinSeconds: 3.5,
    microIdleMaxSeconds: 9,
    secondary: Object.freeze([
      { channel: 'cape', rotationDegrees: 3.4, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 0.6 },
      { channel: 'backArm', rotationDegrees: 1.4, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 0.4 },
      { channel: 'frontArm', rotationDegrees: 1.6, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 0.45 },
      { channel: 'weapon', rotationDegrees: 1.2, xPx: 0, yPx: 0.4, harmonic: 1, phase: 0, lag: 0.7 },
    ]),
    microIdles: Object.freeze([BLINK, LOOK_AROUND, WEAPON_ADJUST, WEIGHT_SHIFT]),
  }),

  // Ilvane Quist. No armour at all, so the loose cloth is the whole character:
  // a deeper breath than a body in plate, and a robe that keeps moving after
  // the body has stopped.
  wizard_robed: define({
    ...IDLE_PROFILES.humanoid_standard,
    id: 'wizard_robed',
    archetype: 'humanoid_standard',
    rootRisePx: 4.6,
    breathAmount: 0.030,
    breathHorizontalRatio: 0.45,
    swayDegrees: 0.6,
    headCounterDegrees: 0.35,
    headBobPx: 1.3,
    microIdleMinSeconds: 6,
    microIdleMaxSeconds: 15,
    secondary: Object.freeze([
      { channel: 'cape', rotationDegrees: 4, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 1.2 },
      { channel: 'backArm', rotationDegrees: 1.2, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 0.6 },
      { channel: 'frontArm', rotationDegrees: 1.3, xPx: 0, yPx: 0, harmonic: 1, phase: 0, lag: 0.65 },
    ]),
    microIdles: Object.freeze([BLINK, LOOK_AROUND, WEIGHT_SHIFT]),
  }),

  // Brother Oram. Plate, shield and mace -- the channels are listed on the
  // token, and the ones the art does not actually have are dropped when the
  // controller is built, leaving the flat-sprite fallback.
  cleric_heavy: define({
    ...IDLE_PROFILES.humanoid_heavy,
    id: 'cleric_heavy',
    archetype: 'humanoid_heavy',
    rootRisePx: 2.6,
    breathAmount: 0.015,
    flatScaleCap: 0.010,
    swayDegrees: 0.34,
    weightCurve: 'heavy',
    microIdleMinSeconds: 8,
    microIdleMaxSeconds: 18,
    secondary: Object.freeze([
      { channel: 'shield', rotationDegrees: 1, xPx: 0, yPx: 0.7, harmonic: 1, phase: 0, lag: 0.9 },
      { channel: 'weapon', rotationDegrees: 0.9, xPx: 0, yPx: 0.65, harmonic: 1, phase: 0, lag: 0.85 },
    ]),
    microIdles: Object.freeze([BLINK, SHIELD_CHECK, WEAPON_ADJUST, WEIGHT_SHIFT]),
  }),
});

const ALL                              = { ...IDLE_PROFILES, ...EXAMPLE_PROFILES };

/** Look a profile up by id or archetype. Unknown names fall back, never throw. */
export function profileFor(idOrArchetype        )              {
  return ALL[idOrArchetype] ?? IDLE_PROFILES.humanoid_standard;
}

export const profileIds = ()           => Object.keys(ALL);
