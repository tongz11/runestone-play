// Encounter state and the turn loop (§7).
//
// This is the engine's public surface for playing a fight: getLegalActions,
// preview, apply. D11 requires the AI to drive the fight through exactly these
// calls, so anything a player can do must be expressible as an Intent and
// anything the AI needs to know must be readable from here.
import { Rng } from './rng.js?v=my4ofzn0';
import { rollD20 } from './dice.js?v=my4ofzn0';
import { previewAttack } from './attack.js?v=my4ofzn0';
import * as C from './conditions.js?v=my4ofzn0';
import { resetZoneIds } from './zones.js?v=my4ofzn0';
                                       
import {
  canStopAt, footprintFits, loadMap, movementClass, occupancyOf, speedOf,
} from './grid.js?v=my4ofzn0';
                                           
                                                               
import { loadObjects, loadScenario } from './scenario.js?v=my4ofzn0';
                                                                                                               
import {
  active, byId, checkConcentration, checkFalls, dodgers, dropConcentrationEffects,
  expireMasteryRiders, freshMasteryFlags, freshTurn, hasVex, isSapped, legendaryRescue, living,
  markDown, profileFor, say, slowPenalty, spendMasteryRiders, spiral, vexKey,
} from './encounter/shared.js?v=my4ofzn0';
                                                          
import {
  attackOptions, canReachInMelee, coverFor, getLegalActions, inRange, movementField, occupancy,
  reachableCells, reachOf,
} from './encounter/targeting.js?v=my4ofzn0';
                                                                           
import {
  placeZone, refreshEmanations, turnStamp, zonesEntered, zonesOnTurn,
} from './encounter/zone-effects.js?v=my4ofzn0';
import { heal } from './encounter/shared.js?v=my4ofzn0';
import { doCast } from './encounter/spellcasting.js?v=my4ofzn0';
import { doEscape, escapableConditions } from './encounter/escape.js?v=my4ofzn0';
                                                                
import { doMove, opportunityThreats, swings } from './encounter/movement.js?v=my4ofzn0';
import { attacksPerAction, doAttack } from './encounter/attacks.js?v=my4ofzn0';
import { doShove } from './encounter/unarmed.js?v=my4ofzn0';
import { doSaveAction } from './encounter/save-actions.js?v=my4ofzn0';
import { doDrop, doPickup, doUse } from './encounter/objects.js?v=my4ofzn0';
import {
  evaluateScenarioEnd, initObjectiveProgress, objectivesView,
} from './encounter/objectives.js?v=my4ofzn0';
import { beginWork, hiddenZones, workZones } from './encounter/objectives.js?v=my4ofzn0';
import { callDue, callEarly, wavesView } from './encounter/waves.js?v=my4ofzn0';
                                                     
import { inOmen, omensView } from './encounter/omens.js?v=my4ofzn0';
                                                 
                                                                                                    
import { endTurn } from './encounter/turns.js?v=my4ofzn0';
                                                                     

                    
     
                                                                              
                                                                            
                                                                           
                                                                           
                                                                            
                                                                            
                                                                     
     
                                                
                                                                                   
                                                                                 
                                                                                       
                                                                                   
                                                                    
                                                                            
                                      
                                                                               
                                    
                                                                            
                                                                                  
     
                                                                             
                                                                                
                                                                          
                                                                          
                                                                            
              
     
                                                                                                         
                                     
                                          
                                                                                                   
                   
                     
                                                                                          
                     
                     
                                                                                            
                                                                     
                    

                           
                
                
                    
                                                                              
                                                                                        
               
                    
                                   
 

                            
             
                            
                      
                     
                                                                                  
                           
                   
                      
                                                      
                    
                   
                                                                                                                    
                       
                                                                                   
                   
                                                                              
                 
                   
                                                                 
                  
                                                                                                  
                                  
 

                            
                 
                          
                  
                
                    
                  
           
             
                  
                                                     
                             
                                                                                       
                      
                
                                   
                                                                              
                                                             
                                                                 
                
     
                                                                             
                                                                               
                                                                                
     
                                                                                 
     
                                                                              
                                                                          
                                                                            
                                                                  
                                                                          
          
     
                             
                         
                            
     
                                                                              
                                                                       
                                                                          
            
     
                     
                                                                                       
                                  
                                                                        
                      
                                                                                 
                                                                                                    
                             
                                                                           
                                                        
                                                                      
                 
                     
                                                                                                   
                                        
     
                                                                        
                                                                           
                                                                               
                                                                             
                                                                             
                                                              
     
                                  
 

export { active, byId, living };

// ------------------------------------------------------------------ setup

export function startEncounter(opts   
                 
                     
                       
               
     
                                                                         
                                                                           
                                                                            
                                                                         
                                                                       
                                                                          
                                                              
     
                     
 )            {
  const map = loadMap(opts.mapKey);
  const rng = new Rng(opts.seed);
  const loaded = opts.scenario ? loadScenario(opts.scenario, map) : null;
  // What the place itself holds (D101), then what this fight brings.
  const objects = [...loadObjects(map, map.objects ?? []), ...(loaded?.objects ?? [])];
  const items = loaded?.items ?? [];
  const markerZones = loaded?.markerZones ?? [];

  // D22: a Large or Huge creature needs room, so a spawn point is a starting
  // suggestion rather than a guarantee. Search outward from it for a cell where
  // the whole footprint fits and nothing is already standing. Objects are
  // placed first (they are static), so combatants never spawn on top of one.
  const combatants = [...opts.party, ...opts.enemies];
  const placed              = [];
  const place = (c           , preferred         , i        ) => {
    if (c.position) { placed.push(c); return; }
    const occ = occupancyOf(map, placed, objects);
    const cls = movementClass(c);
    const start = preferred[i % preferred.length];
    for (const cell of spiral(map, start)) {
      if (!footprintFits(map, cell.x, cell.y, c.footprint, cls, occ, c.id, c.side)) continue;
      if (!canStopAt(map, cell, c.footprint, occ, c.id)) continue;
      c.position = cell;
      placed.push(c);
      return;
    }
    // Nowhere fits: leave it unplaced rather than overlapping, and say so.
    c.position = start;
    placed.push(c);
  };
  opts.party.forEach((c, i) => place(c, map.spawns.party, i));
  const starts = loaded?.starts.length ? loaded.starts : map.spawns.enemy;
  opts.enemies.forEach((c, i) => place(c, starts, i));

  // A scenario may name flyers that start already hovering (scenario.ts's
  // `hoverStart`) -- the AI never initiates hover on its own in Phase A (see
  // policy.ts), so this is the only way a scenario gets a flyer into the air
  // without waiting on a player.
  for (const name of loaded?.hoverStart ?? []) {
    const c = combatants.find(x => x.name === name && x.speed.fly);
    if (c) c.band = 1;
  }

  const e            = {
    map, combatants, order: [], round: 1, turnIndex: 0,
    turn: freshTurn(combatants[0]),
    rng,
    // D15: the AI draws from its own stream so a player's rolls cannot shift it.
    aiRng: rng.fork('ai'),
    log: [], reactionsUsed: new Set(), over: false, winner: null,
    turnFlags: { dodging: new Set        (), mastery: freshMasteryFlags() },
    zones: [],
    lastArea: null,
    objects, items, markerZones,
    intro: loaded?.intro ?? [],
    objectives: loaded?.objectives,
    objectiveProgress: loaded ? initObjectiveProgress(loaded.objectives) : undefined,
    ...(loaded && (loaded.waves.length || loaded.more.length)
      ? { reserves: { waves: loaded.waves.map(w => ({ ...w, state: 'waiting'          })), more: loaded.more, sent: 0 } } : {}),
  };
  for (const c of e.combatants) {
    const lead = c.side === 'enemy' ? loaded?.bosses[c.name] : undefined;
    if (lead) { c.boss = true; c.legendaryResistances = lead.refuses; if (lead.hp) c.hp = c.maxHp = lead.hp; if (lead.moves.length) c.bossMoves = lead.moves; }
  }
  resetZoneIds();

  rollInitiative(e);
  e.turn = freshTurn(byId(e, e.order[0]), 0, e.zones, e.map);
  say(e, active(e), 'turn', `Round 1 — ${active(e).name}'s turn.`);
  callDue(e);
  return e;
}

function rollInitiative(e           )       {
  const rolled = e.combatants.map(c => {
    const r = rollD20(e.rng, [{ source: 'Dex', value: c.mods.dex }, ...C.exhaustionModifier(c)]);
    c.initiative = r.total;
    say(e, c, 'initiative', `${c.name} rolls initiative: ${r.total}.`, { roll: r });
    return { c, total: r.total };
  });

  // §7.1 ties: higher Dexterity, then a stable fall-back on id so replays match (D15).
  rolled.sort((a, b) =>
    b.total - a.total
    || b.c.mods.dex - a.c.mods.dex
    || a.c.id.localeCompare(b.c.id));
  e.order = rolled.map(r => r.c.id);
}

// ------------------------------------------------------- reach and targeting
//
// Moved to encounter/targeting.ts: occupancy, canReachInMelee, reachOf,
// coverFor, attackOptions, legal actions (LegalAction, getLegalActions),
// inRange, and the movement-field overlay (MovementField, movementField,
// reachableCells). Re-exported below so the public surface is unchanged.

// ------------------------------------------------------------------ preview

export function preview(e           , intent        ) {
  if (intent.type !== 'attack') return null;
  const c = active(e);
  const target = byId(e, intent.targetId);
  const p = profileFor(c, intent);
  if (!p) return null;
  return previewAttack(c, target, p, attackOptions(e, c, target, p));
}

// -------------------------------------------------------------------- apply

/** Dash and Disengage cost an action, or a Bonus Action for somebody with Cunning Action (D112). */
function payForStep(e           , c           , bonus          )          {
  if (!bonus) { e.turn.actionUsed = true; return true; }
  if (!c.features?.cunning || e.turn.bonusUsed) { say(e, c, 'note', `${c.name} cannot do that as a bonus action now.`); return false; }
  e.turn.bonusUsed = true;
  return true;
}

export function apply(e           , intent        )             {
  if (e.over) return [];
  const before = e.log.length;
  const c = active(e);

  switch (intent.type) {
    case 'move': doMove(e, c, intent.to, intent.hover); break;
    case 'attack': doAttack(e, c, intent); break;
    case 'shove': doShove(e, c, intent); break;
    case 'dash': {
      if (!payForStep(e, c, intent.bonus)) break;
      const gain = speedOf(c, e.zones, e.map);
      e.turn.movementRemaining += gain;
      say(e, c, 'dash', `${c.name} Dashes (+${gain} ft).`);
      break;
    }
    case 'aim':
      if (!c.features?.aims || e.turn.bonusUsed || e.turn.moved) { say(e, c, 'note', `${c.name} cannot take aim now.`); break; }
      e.turn.bonusUsed = true;
      e.turn.movementRemaining = 0;
      e.turn.aimed = true;
      say(e, c, 'note', `${c.name} takes steady aim.`);
      break;
    case 'disengage':
      if (!payForStep(e, c, intent.bonus)) break;
      e.turn.disengaged = true;
      say(e, c, 'disengage', `${c.name} Disengages.`);
      break;
    case 'dodge':
      e.turn.actionUsed = true;
      e.turn.dodging = true;
      dodgers(e).add(c.id);
      say(e, c, 'dodge', `${c.name} Dodges.`);
      break;
    case 'watch':
      if (e.turn.attacksRemaining > 0 || !swings(c).length) { say(e, c, 'note', `${c.name} cannot keep watch now.`); break; }
      e.turn.actionUsed = true;
      e.watching = [...(e.watching ?? []).filter(id => id !== c.id), c.id];
      say(e, c, 'note', `${c.name} keeps watch, ready to strike the first enemy to move within reach.`);
      break;
    case 'stand':
      // Standing up costs half your speed (§7.2).
      if (C.has(c, 'prone')) {
        const cost = Math.floor(speedOf(c, e.zones, e.map) / 2);
        if (e.turn.movementRemaining < cost) {
          say(e, c, 'note', `${c.name} has too little movement left to stand.`);
        } else {
          e.turn.movementRemaining -= cost;
          C.remove(c, 'prone');
          say(e, c, 'note', `${c.name} stands up (${cost} ft).`);
        }
      }
      break;
    case 'save-action': doSaveAction(e, c, intent); break;
    case 'cast': doCast(e, c, intent); break;
    case 'escape': doEscape(e, c, intent.condition); break;
    case 'use': doUse(e, c, intent); break;
    case 'pickup': doPickup(e, c, intent); break;
    case 'drop': doDrop(e, c, intent); break;
    case 'end': endTurn(e); break;
  }
  refreshEmanations(e);
  checkFalls(e);
  beginWork(e, c);
  callEarly(e);
  checkEnd(e);
  return e.log.slice(before);
}

// --------------------------------------------------------------- re-exports
//
// Everything below lived in this file before the split; each is now defined
// in one of the encounter/* modules imported above and re-exported here so
// the public surface -- everything importable from `./engine/encounter.ts`
// today -- stays importable from it unchanged. See ARCHITECTURE.md for what
// each module owns.
                                                          
export { hasVex, isSapped, markDown };
                                                                           
export {
  attackOptions, canReachInMelee, coverFor, getLegalActions, inRange, movementField, occupancy,
  reachableCells, reachOf,
};
export { opportunityThreats, swings };
export { attacksPerAction };
export { refreshEmanations };
export { heal };
export { endTurn };
export { doEscape, escapableConditions };
                                   
// D80: scenario loading, objects/items, and objective evaluation/view.
export { loadScenario } from './scenario.js?v=my4ofzn0';
             
                                                                                                               
                       
export {
  canAffordUse, checkObjectAttack, inOperatingReach, objectProfile, operableObjects,
} from './encounter/objects.js?v=my4ofzn0';
export { hiddenZones, inOmen, objectivesView, omensView, wavesView, workZones };
                                                                                                    
// D75: the reaction policy hook's own types, and the deep-copy helper a host
// uses to find out -- on a throwaway copy, never the real encounter -- whether
// a step would ask anything before applying it for real.
                                                                                                    
export { ReactionPause } from './encounter/reaction-policy.js?v=my4ofzn0';
export { cloneEncounter, deserializeEncounter, serializeEncounter } from './encounter/clone.js?v=my4ofzn0';
export { openingRoutes, shelterOf } from './encounter/stations.js?v=my4ofzn0';
                                                       

function checkEnd(e           )       {
  if (e.over) return;
  // D80: a scenario's own objectives decide the fight, evaluated where the
  // legacy rule used to be checked. With no scenario, this is exactly the
  // legacy rule -- kill everything or lose everyone -- untouched.
  if (e.objectives) { evaluateScenarioEnd(e); return; }
  const party = living(e, 'party').length;
  const enemy = living(e, 'enemy').length;
  if (party === 0 || enemy === 0) {
    e.over = true;
    e.winner = party > 0 ? 'party' : 'enemy';
    e.log.push({
      round: e.round, actor: 'system', actorName: 'system', kind: 'note',
      text: party > 0 ? 'The party wins.' : 'The party is defeated.',
    });
  }
}

export function summary(e           )         {
  const fmt = (c           ) => `${c.name} ${Math.max(0, c.hp)}/${c.maxHp}`;
  return [
    `Round ${e.round}${e.over ? ' — over' : ''}`,
    `  party: ${e.combatants.filter(c => c.side === 'party').map(fmt).join(', ')}`,
    `  enemy: ${e.combatants.filter(c => c.side === 'enemy').map(fmt).join(', ')}`,
  ].join('\n');
}
