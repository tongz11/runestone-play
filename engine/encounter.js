// Encounter state and the turn loop (§7).
//
// This is the engine's public surface for playing a fight: getLegalActions,
// preview, apply. D11 requires the AI to drive the fight through exactly these
// calls, so anything a player can do must be expressible as an Intent and
// anything the AI needs to know must be readable from here.
import { Rng } from './rng.js?v=mye1qhee';
import { rethrow, rollD20 } from './dice.js?v=mye1qhee';
import { previewAttack } from './attack.js?v=mye1qhee';
import * as C from './conditions.js?v=mye1qhee';
import { givesAny } from './effects.js?v=mye1qhee';
import { spreadAuras } from './auras.js?v=mye1qhee';
import { resetZoneIds } from './zones.js?v=mye1qhee';
                                       
import {
  canStopAt, footprintFits, loadMap, movementClass, occupancyOf, speedOf,
} from './grid.js?v=mye1qhee';
                                           
                                                               
import { loadObjects, loadScenario } from './scenario.js?v=mye1qhee';
                                                                                                               
import {
  active, byId, checkConcentration, checkFalls, dodgers, dropConcentrationEffects,
  expireMasteryRiders, freshMasteryFlags, freshTurn, hasVex, isSapped, legendaryRescue, living,
  markDown, profileFor, say, slowPenalty, spendMasteryRiders, spiral, vexKey,
} from './encounter/shared.js?v=mye1qhee';
                                                          
import {
  attackOptions, canReachInMelee, coverFor, getLegalActions, inRange, movementField, occupancy,
  reachableCells, reachOf,
} from './encounter/targeting.js?v=mye1qhee';
                                                                           
import {
  placeZone, refreshEmanations, refreshZoneBoons, turnStamp, zonesEntered, zonesOnTurn,
} from './encounter/zone-effects.js?v=mye1qhee';
import { checkBonds } from './encounter/lasting.js?v=mye1qhee';
import { heal } from './encounter/shared.js?v=mye1qhee';
import { doCast } from './encounter/spellcasting.js?v=mye1qhee';
import { doDouse, doEscape, escapableConditions } from './encounter/escape.js?v=mye1qhee';
                                                                
import { doMove, opportunityThreats, swings } from './encounter/movement.js?v=mye1qhee';
import { attacksPerAction, doAttack } from './encounter/attacks.js?v=mye1qhee';
import { hemmed, riseCost, strideOn } from './encounter/company.js?v=mye1qhee';
import { doShove, loosen } from './encounter/unarmed.js?v=mye1qhee';
import { doSaveAction } from './encounter/save-actions.js?v=mye1qhee';
import { doDrop, doPickup, doUse } from './encounter/objects.js?v=mye1qhee';
import {
  evaluateScenarioEnd, initObjectiveProgress, objectivesView,
} from './encounter/objectives.js?v=mye1qhee';
import { beginWork, hiddenZones, workZones } from './encounter/objectives.js?v=mye1qhee';
import { callDue, callEarly, wavesView } from './encounter/waves.js?v=mye1qhee';
import { mayTrade, trade } from './encounter/trade.js?v=mye1qhee';
                                                     
import { inOmen, omensView } from './encounter/omens.js?v=mye1qhee';
                                                 
                                                                                                    
import { endTurn } from './encounter/turns.js?v=mye1qhee';
import { seated } from './reacts.js?v=mye1qhee';
import { foretell, purse, tableFor } from './encounter/reacts.js?v=mye1qhee';
import { lateAnswers } from './encounter/answers.js?v=mye1qhee';
import { atLeast } from './magic.js?v=mye1qhee';
import { doHide, hideProblem } from './encounter/hiding.js?v=mye1qhee';
import { endStates } from './encounter/states.js?v=mye1qhee';
import { endShapes } from './encounter/shapes.js?v=mye1qhee';
import { chain, primeUp } from './encounter/focus.js?v=mye1qhee';
import { openUp } from './encounter/gifts.js?v=mye1qhee';
import { bringCompanions } from './encounter/called.js?v=mye1qhee';
import { setOff } from './encounter/triggers.js?v=mye1qhee';
import { goHome, mustDo, settleSides } from './encounter/orders.js?v=mye1qhee';
import { breakConcentration } from './spells.js?v=mye1qhee';
import { letGoOfNobody } from './encounter/effects.js?v=mye1qhee';
                                                                     

                    
     
                                                                              
                                                                            
                                                                           
                                                                           
                                                                            
                                                                            
                                                                     
     
                                                                             
                                                                 
                                                                                                                              
                                                                                                                       
                                                                             
                 
                                                    
                                     
                                                                                 
                                                                                       
                                                                                   
                                                  
                     
                                                                    
                                                                            
                                      
                                                                               
                                    
                                                                            
                                                                                  
     
                                                                             
                                                                                
                                                                          
                                                                          
                                                                            
              
     
                                                                                                                                                                  
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             
                                     
                                          
                                                                                                   
                   
                     
                                                                                          
                     
                     
                                                                                                          
                                                    
                                                                                
                       
                                                                                            
                                                                     
                    

                           
                
                
                    
                                                                              
                                                                                        
               
                    
                                   
 

                            
             
                            
                      
                     
                                                                                  
                           
                   
                      
                                                      
                    
                   
                                                                                                                    
                       
                                                                                                                              
                   
                 
                                                                                                   
                 
                                                                     
              
                                                                                   
                   
                                                                              
                 
                   
                                                                 
                  
                                                                                                  
                                  
                                                      
               
                                                                                
                                                        
                                                                                                         
               
                                                                                                      
                
                                                                                                                         
                                                                
                                                                                                
                                        
                                                                                      
               
                                                                                                                
                 
                  
                                                                                       
                     
                                                                                                                      
                                                                                                                 
 

                            
                 
                          
                  
                
                    
                  
           
             
                  
                                                     
                             
                                                                                       
                      
                                                                                                          
                    
                
                                   
                                                                              
                                                             
                                                                 
                
     
                                                                             
                                                                               
                                                                                
     
                                                                                 
     
                                                                              
                                                                          
                                                                            
                                                                  
                                                                          
          
     
                             
                         
                            
     
                                                                              
                                                                       
                                                                          
            
     
                     
                                                                                       
                                  
                                                                        
                      
                                                                                 
                                                                                                    
                             
                                                                           
                                                        
                                                                      
                 
                     
                                                                                                   
                                        
     
                                                                        
                                                                           
                                                                               
                                                                             
                                                                             
                                                              
     
                                  
                                                                                                            
                                                                                              
                                                       
                                                                                                              
                                                                                                                       
                                                                                  
                 
                                                                                
                                                                                                 
                                                                        
                 
                                                                                                 
                                                                           
                                                        
                                                                              
                                                                                                 
 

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
  spreadAuras(e);
  for (const c of e.combatants) {
    const lead = c.side === 'enemy' ? loaded?.bosses[c.name] : undefined;
    if (lead) { c.boss = true; c.legendaryResistances = lead.refuses; if (lead.hp) c.hp = c.maxHp = lead.hp; if (lead.moves.length) c.bossMoves = lead.moves; }
  }
  resetZoneIds();

  for (const c of e.combatants) atLeast(c);

  rollInitiative(e);
  for (const c of e.combatants) foretell(e, c);
  for (const c of [...e.combatants]) { bringCompanions(e, c); primeUp(e, c); openUp(e, c); setOff(e, c, 'fight'); }
  e.turn = freshTurn(byId(e, e.order[0]), 0, e.zones, e.map);
  say(e, active(e), 'turn', `Round 1 — ${active(e).name}'s turn.`);
  callDue(e);
  mayTrade(e);
  return e;
}

export function rollInitiative(e           )       {
  const rolled = e.combatants.map(c => {
    const r = rollD20(e.rng, [{ source: 'Dex', value: c.mods.dex }, ...(c.features?.swift ? [{ source: 'Alert', value: c.features.swift }] : []), ...C.exhaustionModifier(c)], c.features?.athlete || givesAny(c, 'initiative') ? 'advantage' : 'normal');
    const s = c.features?.alertness && r.kept[0] <= 9 ? rethrow(e.rng, r) : r;
    c.initiative = s.total;
    say(e, c, 'initiative', `${c.name} rolls initiative: ${s.total}${s === r ? '' : `, again after a ${r.kept[0]}`}.`, { roll: s });
    return { c, total: s.total };
  });

  // A die for the whole side before anybody acts (D137).
  for (const c of e.combatants) for (const r of c.reacts ?? []) {
    const cost = r.when === 'initiative' ? purse(e, c, r) : null, { die = 0, flat = 0 } = r.does.add ?? {};
    if (!cost) continue;
    cost.pay();
    const n = (die ? e.rng.roll(die) : 0) + flat;
    for (const x of rolled) if (x.c.side === c.side) { x.total += n; x.c.initiative = x.total; }
    say(e, c, 'note', `${c.name} uses ${r.name}: +${n} to Initiative for everybody on their side.`);
  }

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

/** Dash and Disengage cost an action, or a Bonus Action for somebody with Cunning Action (D112) or a Monk's Focus. */
function payForStep(e           , c           , bonus          , step                       )          {
  if (!bonus) { if (e.turn.actionUsed) delete e.turn.extra; e.turn.actionUsed = true; return true; }
  // Fleet Step: the Dash of a Step of the Wind follows another Bonus Action for nothing.
  if (e.turn.fleet && step) return true;
  if (!(c.features?.cunning || (step && c.features?.nimble)) || e.turn.bonusUsed) { say(e, c, 'note', `${c.name} cannot do that as a bonus action now.`); return false; }
  e.turn.bonusUsed = true;
  return true;
}

export function apply(e           , intent        )             {
  // Sat down so that dice held and reactions can be asked about any roll (D129).
  return seated(tableFor(e), () => carryOut(e, intent));
}

function carryOut(e           , intent        )             {
  if (e.over) return [];
  if (intent.type === 'trade') return trade(e, intent);
  delete e.trades;
  const before = e.log.length;
  const c = active(e), hadBonus = e.turn.bonusUsed;
  // Somebody else decides: whatever was asked for, this is what they do.
  const must = intent.type === 'end' ? null : mustDo(e, c);
  if (must) intent = must;

  switch (intent.type) {
    case 'move': doMove(e, c, intent.to, intent.hover, intent.round); break;
    case 'attack': doAttack(e, c, intent); break;
    case 'shove': doShove(e, c, intent); break;
    case 'dash': {
      if (!payForStep(e, c, intent.bonus, 'dash')) break;
      const gain = speedOf(c, e.zones, e.map) + strideOn(e, c, 'dash');
      e.turn.movementRemaining += gain;
      say(e, c, 'dash', `${c.name} Dashes (+${gain} ft).`);
      break;
    }
    case 'aim':
      if (!c.features?.aims || e.turn.bonusUsed || e.turn.moved) { say(e, c, 'note', `${c.name} cannot take aim now.`); break; }
      e.turn.bonusUsed = true;
      if (!c.traits?.some(t => t.stillAim)) e.turn.movementRemaining = 0;
      e.turn.aimed = true;
      say(e, c, 'note', `${c.name} takes steady aim.`);
      break;
    case 'disengage':
      if (hemmed(e, c)) { say(e, c, 'note', `${c.name} cannot Disengage: ${hemmed(e, c)}.`); break; }
      if (!payForStep(e, c, intent.bonus, 'disengage')) break;
      e.turn.disengaged = true;
      strideOn(e, c, 'disengage');
      say(e, c, 'disengage', `${c.name} Disengages.`);
      break;
    case 'hide': {
      const why = hideProblem(e, c) ?? (!intent.bonus && e.turn.actionUsed && !e.turn.extra ? 'the action is spent' : null);
      if (why) { say(e, c, 'note', `${c.name} cannot hide now: ${why}.`); break; }
      if (payForStep(e, c, intent.bonus)) doHide(e, c);
      break;
    }
    case 'dodge':
      if (e.turn.actionUsed) { say(e, c, 'note', `${c.name} has already acted.`); break; }
      e.turn.actionUsed = true;
      e.turn.dodging = true;
      dodgers(e).add(c.id);
      say(e, c, 'dodge', `${c.name} Dodges.`);
      break;
    case 'watch':
      if (e.turn.actionUsed || e.turn.attacksRemaining > 0 || !swings(c).length) { say(e, c, 'note', `${c.name} cannot keep watch now.`); break; }
      e.turn.actionUsed = true;
      e.watching = [...(e.watching ?? []).filter(id => id !== c.id), c.id];
      say(e, c, 'note', `${c.name} keeps watch, ready to strike the first enemy to move within reach.`);
      break;
    case 'stand':
      // Standing up costs half your speed (§7.2).
      if (C.has(c, 'prone')) {
        const cost = riseCost(e, c);
        if (e.turn.movementRemaining < cost) {
          say(e, c, 'note', `${c.name} has too little movement left to stand.`);
        } else {
          e.turn.movementRemaining -= cost;
          C.remove(c, 'prone');
          say(e, c, 'note', `${c.name} stands up (${cost} ft).`);
        }
      }
      break;
    case 'release': {
      const lost = breakConcentration(c);
      if (lost) { say(e, c, 'note', `${c.name} stops concentrating on ${lost}.`); dropConcentrationEffects(e, c, lost); }
      break;
    }
    case 'save-action': doSaveAction(e, c, intent); break;
    case 'cast': doCast(e, c, intent); break;
    case 'escape': doEscape(e, c, intent.condition); break;
    case 'douse': doDouse(e, c); break;
    case 'use': doUse(e, c, intent); break;
    case 'pickup': doPickup(e, c, intent); break;
    case 'drop': doDrop(e, c, intent); break;
    case 'end': endTurn(e); break;
  }
  delete e.caught;
  delete e.turned;
  delete e.mirrored;
  lateAnswers(e);
  chain(e, c, intent, hadBonus);
  // Slowed: once one of the two is spent, so is the other.
  if (e.turn.id === c.id && givesAny(c, 'oneThing') && (e.turn.actionUsed || e.turn.bonusUsed)) e.turn.actionUsed = e.turn.bonusUsed = true;
  // Too afraid for more than one thing: it has to choose.
  if (e.turn.id === c.id && givesAny(c, 'oneOf')) {
    if (e.turn.moved || e.turn.actionUsed || e.turn.bonusUsed) {
      if (e.turn.moved) delete e.turn.extra; else e.turn.movementRemaining = 0;
      e.turn.actionUsed = e.turn.bonusUsed = true;
    }
  }
  refreshEmanations(e);
  refreshZoneBoons(e);
  checkFalls(e);
  loosen(e);
  for (const x of e.combatants) endStates(e, x);
  checkBonds(e);
  beginWork(e, c);
  callEarly(e);
  letGoOfNobody(e);
  settleSides(e);
  checkEnd(e);
  // It is over, and everybody is counted where they belong.
  if (e.over) for (const x of e.combatants) goHome(x);
  endShapes(e);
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
export { loadScenario } from './scenario.js?v=mye1qhee';
             
                                                                                                               
                       
export {
  canAffordUse, checkObjectAttack, inOperatingReach, objectProfile, operableObjects,
} from './encounter/objects.js?v=mye1qhee';
export { hiddenZones, inOmen, objectivesView, omensView, wavesView, workZones };
                                                                                                    
// D75: the reaction policy hook's own types, and the deep-copy helper a host
// uses to find out -- on a throwaway copy, never the real encounter -- whether
// a step would ask anything before applying it for real.
                                                                                                                    
export { ReactionPause } from './encounter/reaction-policy.js?v=mye1qhee';
export { cloneEncounter, deserializeEncounter, serializeEncounter } from './encounter/clone.js?v=mye1qhee';
export { openingRoutes, shelterOf } from './encounter/stations.js?v=mye1qhee';
                                                       

function checkEnd(e           )       {
  if (e.over) return;
  // D80: a scenario's own objectives decide the fight, evaluated where the
  // legacy rule used to be checked. With no scenario, this is exactly the
  // legacy rule -- kill everything or lose everyone -- untouched.
  if (e.objectives) { evaluateScenarioEnd(e); return; }
  const party = living(e, 'party').filter(c => !c.called).length;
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
