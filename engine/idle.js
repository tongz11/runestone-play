// Procedural idle motion for token sprites (D39).
//
// D1: this is engine code -- pure, deterministic, and it never touches the DOM.
// It answers one question, "what transform should this token have at time t",
// and the renderer applies the answer. That keeps the interesting part testable
// under node:test and leaves a canvas renderer free to use it unchanged.
//
// Two properties are structural rather than tested-into-place:
//
//   * **The loop is seamless by construction.** Every base curve is a harmonic
//     of 2*pi*t/LOOP_SECONDS, so f(0) === f(LOOP_SECONDS) exactly, for any
//     phase offset. There is no keyframe list to get wrong.
//   * **Nothing can drift.** The sample is an absolute function of t; no state
//     is integrated, and the output is written into a preallocated object. Run
//     it for an hour and t = 5 still reads identical to t = 0.
                                                                    
import { profileFor } from './idle-profiles.js?v=mye0g5ha';
                                                                                    

                                                                                     

/** The base loop. The transform at this instant equals the one at zero. */
export const LOOP_SECONDS = 5;

/**
 * Amplitudes are authored in pixels against this frame and emitted normalised,
 * so a token drawn at any size moves proportionally (D38 lets a sheet be drawn
 * at any resolution, and the renderer scales by the size actually drawn).
 */
export const REFERENCE_FRAME = Object.freeze({
  width: 128,
  height: 192,
  pivotX: 64,
  pivotY: 180,
});

export const REFERENCE_PIVOT = Object.freeze({
  x: REFERENCE_FRAME.pivotX / REFERENCE_FRAME.width,    // 0.5
  y: REFERENCE_FRAME.pivotY / REFERENCE_FRAME.height,   // 0.9375
});

/** What the renderer is told to do, in fractions of the drawn frame. */
                                
                       
            
            
                   
                 
                 
 

                             
                                                                                   
            
            
                                  
                   
                 
                 
                                                                         
                 
                 
                                                                        
                            
                                        
                            
                                                                               
                 
 

/**
 * Per-token configuration. Everything here is a decision someone made about the
 * token, never something inferred from its pixels -- the system is told what a
 * creature is and does not go looking.
 */
                                         
                  
                             
                                                                           
                       
                                                                 
                             
                                                            
                                                                              
                               
                                                                                 
                         
                                                 
                                               
     
                                                                          
                                                                              
                                                                        
     
                      
                      
 

const TEMPERAMENT_GAIN                         = {
  calm: 0.82,
  steady: 1,
  restless: 1.18,
  skittish: 1.32,
};

const TEMPERAMENT_RATE                         = {
  calm: 0.85,
  steady: 1,
  restless: 1.25,
  skittish: 1.5,
};

/**
 * Runtime state for one token. Allocated once; `sample` is written in place on
 * every frame so an idling board of hundreds allocates nothing.
 */
                                          
                                                  
                                
                                                                 
                         
                        
                        
                                                                                
                                                
                              
                                                                               
                                                              
                                                                          
                          
                          
     
                                                                              
                                                                                
                                                                               
                                                              
     
                      
     
                                                                             
                                                                          
                                                                         
                                                                              
                                                                        
                                                                             
                                                                       
                                                      
     
                  
                 
                       
                                                                               
               
                    
                                                                               
                        
 

// ------------------------------------------------------------------ hashing
/** FNV-1a, the same hash Rng#fork uses, so seeding is consistent project-wide. */
export function hashToken(id        , salt = 0)         {
  let h = 0x811c9dc5 ^ (salt >>> 0);
  for (let i = 0; i < id.length; i++) {
    h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  }
  return h >>> 0;
}

/** A stable float in [0, 1) from a hash and an index. No allocation. */
function hashedFloat(hash        , index        )         {
  let t = (hash + Math.imul(index + 1, 0x6d2b79f5)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ------------------------------------------------------------------- curves
const TAU = Math.PI * 2;

/** 0 -> 1 -> 0 across one loop. Smooth, and exactly zero at both ends. */
const swell = (theta        )         => 0.5 - 0.5 * Math.cos(theta);

/** Smoothstep applied to a swell: dwells at the extremes, so it reads heavy. */
const heavySwell = (theta        )         => {
  const s = swell(theta);
  return s * s * (3 - 2 * s);
};

/** Rises fast and settles slowly, the way a breath actually goes. */
const buoyantSwell = (theta        )         => {
  const s = swell(theta);
  return Math.sqrt(s);
};

function shaped(curve                            , theta        )         {
  if (curve === 'heavy') return heavySwell(theta);
  if (curve === 'buoyant') return buoyantSwell(theta);
  return swell(theta);
}

// -------------------------------------------------------------- constructing
const IDENTITY_CHANNEL = (channel             )                => ({
  channel, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1,
});

/**
 * Build a controller. Does all the allocation and all the filtering, so that
 * `sampleIdle` can be a pure arithmetic walk with no branches on missing data.
 */
export function createIdleController(meta                        )                          {
  const profile = profileFor(meta.idleProfile ?? meta.rigArchetype);
  const channels = meta.availablePartChannels ?? [];
  const hash = hashToken(meta.tokenId, meta.animationSeed ?? 0);

  const channelIndex                                       = {};
  const samples                  = [];
  for (const c of channels) {
    if (channelIndex[c] !== undefined) continue;          // declared twice; harmless
    channelIndex[c] = samples.length;
    samples.push(IDENTITY_CHANNEL(c));
  }

  // A micro-idle that needs a channel this token does not have is dropped once,
  // here, rather than being checked every frame. Root-targeted ones always
  // survive, which is what keeps a flat sprite from going completely still.
  const allowed = meta.allowedMicroIdles;
  const usable = profile.microIdles.filter(spec =>
    (allowed === undefined || allowed.includes(spec.kind))
    && (spec.requires === null || channelIndex[spec.requires] !== undefined));

  const temperament = meta.temperament ?? 'steady';
  const gain = (meta.intensityMultiplier ?? 1) * (TEMPERAMENT_GAIN[temperament] ?? 1);

  const pivotX = meta.footPivotX ?? profile.pivotX;
  const pivotY = meta.footPivotY ?? profile.pivotY;

  return {
    meta: Object.freeze({ ...meta }),
    profile,
    pivotX,
    pivotY,
    phase: hashedFloat(hash, 0) * TAU,
    gain,
    hash,
    microIdles: Object.freeze(usable),
    channelIndex,
    sample: {
      x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1,
      pivotX, pivotY,
      channels: samples,
      activeMicroIdle: null,
      microIdleProgress: 0,
      weight: 0,
    },
    displayGain: 1,
    airLift: 0,
    weight: 0,
    targetWeight: 0,
    slot: 0,
    slotStart: 0,
    microProgress: 0,
  };
}

// ------------------------------------------------------------- micro-idles
/**
 * The schedule is a pure function of the token's hash: slot n waits
 * `gapFor(n)` and then plays `kindFor(n)`. Deterministic, reproducible from the
 * tokenId alone, and different for every token.
 */
function gapFor(ctrl                         , slot        )         {
  const p = ctrl.profile;
  const rate = TEMPERAMENT_RATE[ctrl.meta.temperament ?? 'steady'] ?? 1;
  const min = p.microIdleMinSeconds / rate;
  const max = p.microIdleMaxSeconds / rate;
  return min + hashedFloat(ctrl.hash, slot * 2 + 1) * (max - min);
}

function specFor(ctrl                         , slot        )                       {
  const n = ctrl.microIdles.length;
  if (n === 0) return null;
  return ctrl.microIdles[Math.floor(hashedFloat(ctrl.hash, slot * 2 + 2) * n) % n];
}

/**
 * A slot is a wait followed by a play: `[start, start + gap)` is quiet and
 * `[start + gap, start + gap + seconds)` is the micro-idle. The slot is only
 * over once the play window has finished, or the schedule would step straight
 * over every flourish and nothing would ever fire.
 */
function slotLength(ctrl                         , slot        )         {
  const spec = specFor(ctrl, slot);
  return gapFor(ctrl, slot) + (spec ? spec.seconds : 0);
}

/**
 * Walk the cursor to the slot covering `t`. Monotonic time costs O(1); a test
 * rewinding the clock rewinds the cursor and pays O(slots), which is fine.
 */
function seekSlot(ctrl                         , t        )       {
  if (t < ctrl.slotStart) { ctrl.slot = 0; ctrl.slotStart = 0; }
  // Bounded so a wild time jump cannot hang the frame.
  for (let guard = 0; guard < 4096; guard++) {
    const len = slotLength(ctrl, ctrl.slot);
    if (t < ctrl.slotStart + len) return;
    ctrl.slotStart += len;
    ctrl.slot++;
  }
}

/**
 * Which micro-idle is playing at t, written into the controller rather than
 * returned in a fresh object -- this runs once per token per frame, and an
 * object literal here is 180,000 allocations a minute on a busy board.
 */
function resolveMicroIdle(ctrl                         , t        )                       {
  ctrl.microProgress = 0;
  seekSlot(ctrl, t);
  const spec = specFor(ctrl, ctrl.slot);
  if (!spec) return null;
  const into = t - (ctrl.slotStart + gapFor(ctrl, ctrl.slot));
  if (into < 0 || into >= spec.seconds) return null;
  ctrl.microProgress = into / spec.seconds;
  return spec;
}

/** The same question, in a shape that reads well from a test. Allocates. */
export function microIdleAt(
  ctrl                         ,
  t        ,
)                                                   {
  const spec = resolveMicroIdle(ctrl, t);
  return { spec, progress: ctrl.microProgress };
}
// ----------------------------------------------------------------- blending
/**
 * Ease idle in and out. The caller says whether the token is idle and how much
 * time passed; the weight scales every offset, so a weight of zero is exactly
 * the token's original transform and nothing has to be "undone".
 */
export function advanceBlend(ctrl                         , dt        , idle         )       {
  ctrl.targetWeight = idle ? 1 : 0;
  const step = dt / Math.max(1e-4, ctrl.profile.blendSeconds);
  if (ctrl.weight < ctrl.targetWeight) ctrl.weight = Math.min(ctrl.targetWeight, ctrl.weight + step);
  else if (ctrl.weight > ctrl.targetWeight) ctrl.weight = Math.max(ctrl.targetWeight, ctrl.weight - step);
}

/** Drop straight back to the untouched transform, e.g. on a state change. */
export function resetIdle(ctrl                         )       {
  ctrl.weight = 0;
  ctrl.targetWeight = 0;
  ctrl.slot = 0;
  ctrl.slotStart = 0;
  sampleIdle(ctrl, 0);
}

// ----------------------------------------------------------------- sampling
/**
 * The whole system, in one allocation-free pass. Writes into `ctrl.sample` and
 * returns it; the object is the same one every time, so callers must read it
 * before the next call rather than holding on to it.
 */
export function sampleIdle(ctrl                         , t        )             {
  const p = ctrl.profile;
  const out = ctrl.sample;
  const w = ctrl.weight * ctrl.gain * ctrl.displayGain;

  // Identity first, so a missing channel or a zero weight is simply nothing.
  out.x = 0; out.y = 0; out.rotation = 0; out.scaleX = 1; out.scaleY = 1;
  out.pivotX = ctrl.pivotX; out.pivotY = ctrl.pivotY;
  out.activeMicroIdle = null;
  out.microIdleProgress = 0;
  out.weight = ctrl.weight;
  for (let i = 0; i < out.channels.length; i++) {
    const c = out.channels[i];
    c.x = 0; c.y = 0; c.rotation = 0; c.scaleX = 1; c.scaleY = 1;
  }
  if (w === 0) return out;

  // Wrap the loop clock rather than letting theta grow. t=5 then reduces to
  // exactly t=0 and the seam is bit-identical, not merely close. Micro-idles
  // below deliberately keep absolute time -- they ride on top of the loop.
  const u = ((t % LOOP_SECONDS) + LOOP_SECONDS) % LOOP_SECONDS;
  const theta = (TAU * u) / LOOP_SECONDS + ctrl.phase;
  const rise = shaped(p.weightCurve, theta);
  const sway = Math.sin(theta + p.swayPhase);

  // Root. Negative y is up: the body lifts as the breath fills.
  out.y = -(p.rootRisePx / REFERENCE_FRAME.height) * rise * w;
  // D88: a flyer's persistent altitude, layered on top of the same root the
  // breath already moves -- scaled by the same `w` (weight * gain *
  // displayGain) as everything else here, so it blends in and out with idle
  // exactly like the rest of the transform, and is boosted the same way a
  // tiny authored breath is when the token is drawn small (`displayGainFor`).
  if (ctrl.airLift !== 0) out.y -= (ctrl.airLift / REFERENCE_FRAME.height) * w;
  if (p.rootDriftPx !== 0) {
    out.x = (p.rootDriftPx / REFERENCE_FRAME.width) * Math.sin(theta * 0.5 + p.swayPhase) * w;
  }
  out.rotation = p.swayDegrees * sway * w;

  // Breathing. With a torso channel the chest expands and the silhouette holds
  // its shape; without one the whole sprite scales, which has to stay tiny or
  // an armoured figure starts behaving like rubber.
  const torso = ctrl.channelIndex.torso;
  if (torso !== undefined) {
    const c = out.channels[torso];
    c.scaleY = 1 + p.breathAmount * rise * w;
    c.scaleX = 1 - p.breathAmount * p.breathHorizontalRatio * rise * w;
  } else {
    const cap = Math.min(p.breathAmount, p.flatScaleCap);
    out.scaleY = 1 + cap * rise * w;
    out.scaleX = 1 - cap * p.breathHorizontalRatio * rise * w;
  }

  // Head counter-motion: only when there is a head to move.
  const head = ctrl.channelIndex.head;
  if (head !== undefined) {
    const c = out.channels[head];
    c.rotation = -p.headCounterDegrees * sway * w;
    c.y = -(p.headBobPx / REFERENCE_FRAME.height) * rise * w;
  }

  // Secondary channels trail the root by their own lag, which is what makes a
  // cape or a tail read as following the body rather than being part of it.
  for (let i = 0; i < p.secondary.length; i++) {
    const s = p.secondary[i];
    const at = ctrl.channelIndex[s.channel];
    if (at === undefined) continue;                       // channel not on this token
    const c = out.channels[at];
    const a = Math.sin(theta * s.harmonic + s.phase - s.lag);
    c.rotation += s.rotationDegrees * a * w;
    c.x += (s.xPx / REFERENCE_FRAME.width) * a * w;
    c.y += (s.yPx / REFERENCE_FRAME.height) * a * w;
  }

  // Micro-idles ride on top of the loop rather than inside it, so they never
  // disturb the five-second seam.
  const spec = resolveMicroIdle(ctrl, t);
  if (spec) {
    const env = Math.sin(Math.PI * ctrl.microProgress);   // 0 -> 1 -> 0, no snap
    const m = env * w;
    out.activeMicroIdle = spec.kind;
    out.microIdleProgress = ctrl.microProgress;
    const at = spec.requires === null ? undefined : ctrl.channelIndex[spec.requires];
    if (spec.requires === null) {
      out.x += ((spec.xPx ?? 0) / REFERENCE_FRAME.width) * m;
      out.y += ((spec.yPx ?? 0) / REFERENCE_FRAME.height) * m;
      out.rotation += (spec.rotationDegrees ?? 0) * m;
    } else if (at !== undefined) {
      const c = out.channels[at];
      c.x += ((spec.xPx ?? 0) / REFERENCE_FRAME.width) * m;
      c.y += ((spec.yPx ?? 0) / REFERENCE_FRAME.height) * m;
      c.rotation += (spec.rotationDegrees ?? 0) * m;
      if (spec.scaleY !== undefined) c.scaleY *= 1 - (1 - spec.scaleY) * m;
    }
  }
  return out;
}

/**
 * Peak-to-peak vertical travel of the token's crown across one loop, as a
 * fraction of frame height, measured **at unit gain** so the gain can be
 * derived from it without being circular. This is the number that decides whether
 * anyone can see the idle: it folds in the root rise, the breath and the sway,
 * and multiplied by the drawn height it gives the motion in screen pixels.
 *
 * Authored amplitudes are deliberately tiny -- an armoured figure lifts one
 * pixel on a 192px frame -- so a board drawing tokens smaller than the
 * reference lands below a pixel and looks frozen. The renderer uses this to
 * work out a `displayGain`; see `displayGainFor`.
 */
export function peakTravel(ctrl                         , steps = 180)         {
  const w0 = ctrl.weight;
  const g0 = ctrl.displayGain;
  const l0 = ctrl.airLift;
  ctrl.weight = 1;
  ctrl.displayGain = 1;
  // D88: a flyer's persistent lift is deliberate altitude, not a tiny
  // authored amplitude the display-gain floor exists to rescue -- measuring
  // it here would make a hovering creature's own lift inflate `travel` and
  // shrink its `displayGain`, damping the very breathing this floor is meant
  // to keep visible. Zeroed for the measurement and restored after.
  ctrl.airLift = 0;

  // Track the top of a neutral body, which is where the motion shows most.
  const crownY = (REFERENCE_FRAME.pivotY - 160) / REFERENCE_FRAME.height;
  const pivotY = REFERENCE_FRAME.pivotY / REFERENCE_FRAME.height;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= steps; i++) {
    const s = sampleIdle(ctrl, (i / steps) * LOOP_SECONDS);
    const rel = (crownY - pivotY) * s.scaleY;
    const rad = (s.rotation * Math.PI) / 180;
    const y = pivotY + rel * Math.cos(rad) + s.y;
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  ctrl.weight = w0;
  ctrl.displayGain = g0;
  ctrl.airLift = l0;
  return hi - lo;
}

/**
 * How much to multiply a token's motion by so it stays perceptible when drawn
 * smaller than the reference frame. Proportional scaling is right up to the
 * point where it falls under a pixel, below which "proportional" stops meaning
 * anything because the display quantises it away.
 *
 * Capped, so a tiny token does not end up flailing.
 */
export function displayGainFor(
  ctrl                         ,
  drawnHeightPx        ,
  minTravelPx = 4.5,
  maxGain = 8,
)         {
  const travel = peakTravel(ctrl) * drawnHeightPx;
  if (travel <= 0) return 1;
  return Math.min(maxGain, Math.max(1, minTravelPx / travel));
}

// ------------------------------------------------------------------- bounds
/**
 * The largest box the token can occupy across a whole loop, in reference
 * pixels. Sampled rather than solved: the curves are smooth and the step is
 * fine, and a closed form would have to be re-derived every time a profile
 * gains a term.
 */
export function idleEnvelope(
  ctrl                         ,
  neutralWidth = 90,
  neutralHeight = 160,
  steps = 240,
)                                    {
  const w0 = ctrl.weight;
  ctrl.weight = 1;
  let width = 0;
  let height = 0;
  const halfW = neutralWidth / 2;
  const pivotY = REFERENCE_FRAME.pivotY;
  const top = pivotY - neutralHeight;

  for (let i = 0; i <= steps; i++) {
    const s = sampleIdle(ctrl, (i / steps) * LOOP_SECONDS);
    const dx = s.x * REFERENCE_FRAME.width;
    const dy = s.y * REFERENCE_FRAME.height;
    // The corners of the neutral box, taken about the foot pivot.
    const rad = (s.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    for (const cx of [-halfW, halfW]) {
      for (const cy of [0, top - pivotY]) {
        const sx = cx * s.scaleX;
        const sy = cy * s.scaleY;
        const rx = sx * cos - sy * sin + dx;
        const ry = sx * sin + sy * cos + dy;
        width = Math.max(width, Math.abs(rx) * 2);
        height = Math.max(height, Math.abs(ry));
      }
    }
  }
  ctrl.weight = w0;
  return { width, height };
}
