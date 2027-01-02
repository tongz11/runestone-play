// A deep copy of a live Encounter (D75), for the replay trick the reaction
// policy hook needs: to find out whether a step would ask anything, the host
// runs it once on a throwaway copy and discards the copy, whatever happens to
// it -- only a clean copy makes that safe, because a copy that quietly shared
// mutable state with the real encounter would leak the replay's side effects
// (a spent slot, an applied hit) into the fight actually being played.
//
// Almost everything an Encounter holds is plain, JSON-shaped data by design
// (types.ts: "deliberately plain and JSON-serializable... state has to cross
// a structured-clone boundary" for the deferred Web Worker, D18) -- combatants,
// the log, zones, the mastery-rider Maps, the reaction Sets. `structuredClone`
// is the right tool for all of that, and it understands Map and Set natively.
//
// The two things it cannot be trusted with are `rng`/`aiRng`: `Rng` keeps its
// current state in a private field behind a class prototype, and
// `structuredClone` has no idea what a `Rng` is -- it either throws or copies
// only the enumerable properties into a bare object with none of the class's
// methods, silently dropping `.roll()`/`.fork()` and breaking every later call
// into it. Cloning those two by hand (a fresh `Rng` on the same seed and name,
// restored to the same internal state) is what keeps the copy's dice stream
// identical to the real one's up to the point they diverge (D15).
//
// `map` is shared by reference rather than cloned: the battle map's terrain
// never changes once a fight starts, so copying it would only cost time for
// no safety.
import { Rng } from '../rng.js?v=mye1qhee';
import { spreadAuras } from '../auras.js?v=mye1qhee';
import { withoutGone } from '../spells.js?v=mye1qhee';
import { letDown, loadMap } from '../grid.js?v=mye1qhee';
import { walled } from './walls.js?v=mye1qhee';
                                                 
                                             
                                                           

function cloneRng(rng     )      {
  const copy = new Rng(rng.seed, rng.name);
  copy.restore(rng.save());
  return copy;
}

/** A deep, independent copy: mutating it can never affect `e`. */
export function cloneEncounter(e           )            {
  const { map, rng, aiRng, reactionPolicy, ...rest } = e;
  const cloned = structuredClone(rest)                                                               ;
  return spreadAuras({
    ...cloned,
    map,
    rng: cloneRng(rng),
    aiRng: cloneRng(aiRng),
    reactionPolicy: undefined,
  });
}

// --------------------------------------------------------- across a reload
//
// A second, JSON-string-shaped sibling of `cloneEncounter`, for surviving a
// page reload rather than a same-process replay. It has to cross an actual
// storage boundary (`localStorage`, D-web), so plain `structuredClone` is not
// an option -- `JSON.stringify`/`JSON.parse` cannot round-trip a `Map` or a
// `Set` on their own (they turn into `{}`), so every one of them is written
// out as an array by hand and rebuilt on the way back in:
//
// - `reactionsUsed` and `turnFlags.dodging` are `Set<string>` -- `[...set]`.
// - `turnFlags.mastery.{vex,sap,slow}` are each a `Map<string, ...>` --
//   `[...map.entries()]`.
// - `rng`/`aiRng` are handled exactly as `cloneEncounter` handles them: a
//   fresh `Rng` on the same seed and name, `restore()`d to the same internal
//   state (D15) -- except the state has to be written out too, since nothing
//   survives a reload otherwise.
// - `map` is written out by `key` alone and reloaded from content
//   (`loadMap`), never copied by value: all that ever changes in it is a
//   bridge that was cut, which the broken object itself remembers (D109), and `key` is
//   already the *resolved* map -- a skirmish's map override
//   (`workspace-menu.js`'s `playEncounter`) is folded into the plan's
//   `mapKey` before `startEncounter` ever runs, so `e.map.key` recovers it
//   with no separate "override" field to track.
// - `reactionPolicy` is a function and is dropped, exactly as in
//   `cloneEncounter` -- a restored fight always starts with no policy
//   installed; the host (`sim/api.ts`) sets one fresh on every call anyway.
// - Everything else (`combatants`, `order`, `round`, `turnIndex`, `turn`,
//   `log`, `over`, `winner`, `zones`, `lastArea`) is plain, JSON-shaped data
//   already (see the header comment above) and needs no special handling.
export const ENCOUNTER_SCHEMA_VERSION = 1;

                         
               
               
                
 

                             
                          
                                                 
                                                                
 

                               
                        
                 
                     
                       
                          
                                                               
                                                                              
                       
 

function serializeRngValue(rng     )                {
  return { seed: rng.seed, name: rng.name, state: rng.save() };
}

function deserializeRngValue(s               )      {
  const rng = new Rng(s.seed, s.name);
  rng.restore(s.state);
  return rng;
}

/**
 * A live Encounter as a JSON string, for `localStorage` (D-web). The
 * round-trip through `deserializeEncounter` must be exact: playing on from
 * the copy must produce a log identical to playing the original on (D15),
 * because the two RNG streams -- and everything else -- have to agree bit
 * for bit, not just look similar.
 */
export function serializeEncounter(e           )         {
  const { map, rng, aiRng, reactionPolicy, reactionsUsed, turnFlags, ...rest } = e;
  const payload                      = {
    ...rest,
    schemaVersion: ENCOUNTER_SCHEMA_VERSION,
    mapKey: map.key,
    rng: serializeRngValue(rng),
    aiRng: serializeRngValue(aiRng),
    reactionsUsed: [...reactionsUsed],
    turnFlags: {
      dodging: [...turnFlags.dodging],
      mastery: {
        vex: [...turnFlags.mastery.vex.entries()],
        sap: [...turnFlags.mastery.sap.entries()],
        slow: [...turnFlags.mastery.slow.entries()],
      },
    },
  };
  return JSON.stringify(payload);
}

/** The other half of `serializeEncounter`. Throws on an unsupported `schemaVersion`. */
export function deserializeEncounter(json        )            {
  const raw = JSON.parse(json)                       ;
  if (raw.schemaVersion !== ENCOUNTER_SCHEMA_VERSION) {
    throw new Error(`encounter schemaVersion ${raw.schemaVersion} is not supported `
      + `(this build reads ${ENCOUNTER_SCHEMA_VERSION})`);
  }

  const {
    schemaVersion: _v, mapKey, rng, aiRng, reactionsUsed, turnFlags, ...rest
  } = raw;

  const mastery               = {
    vex: new Map(turnFlags.mastery.vex),
    sap: new Map(turnFlags.mastery.sap),
    slow: new Map(turnFlags.mastery.slow),
  };

  // A pack file taken off this device takes its powers with it, and not the fight.
  for (const c of rest.combatants               ) if (c.side === 'party') withoutGone(c);

  // A bridge that was cut stays cut (D109): the map file does not know.
  let map = loadMap(mapKey);
  for (const o of rest.objects ?? []) if (o.broken && o.holds) map = letDown(map, o.holds.cells, o.holds.to);
  map = walled(map, rest.objects ?? []);

  return spreadAuras({
    ...rest,
    map,
    rng: deserializeRngValue(rng),
    aiRng: deserializeRngValue(aiRng),
    reactionsUsed: new Set(reactionsUsed),
    turnFlags: { dodging: new Set(turnFlags.dodging), mastery },
    reactionPolicy: undefined,
  }                        );
}
