// Objective evaluation (D80): the `Encounter`-coupled half of scenario.ts's
// data. Owns turning a scenario's authored conditions into `checkEnd`'s
// winner decision and the view's per-condition progress, and the two places
// the design doc says matter: a turn ending inside a zone (`reach`) and a
// round ending with the zone held (`hold`).
import {
  describeCondition,
} from '../scenario.js?v=my4ofzn0';
                                                                                            
import { occupiedCells } from '../grid.js?v=my4ofzn0';
                                             
import { living, say } from './shared.js?v=my4ofzn0';
import { areaCells } from '../saves.js?v=my4ofzn0';
import { hurt } from './sure.js?v=my4ofzn0';
import { callOnWork, moreToCome } from './waves.js?v=my4ofzn0';
                                                 

/** Runtime progress for one condition, parallel to its position in its list. */
                                   
                                                          
                 
                                                                                                                       
                
                                                                                                                                 
               
 

                                    
                              
                             
 

export function initObjectiveProgress(objectives                    )                    {
  const fresh = (list               )                     =>
    list.conditions.map(() => ({ streak: 0, met: false }));
  return { victory: fresh(objectives.victory), defeat: fresh(objectives.defeat) };
}

function inMarkerZone(e           , c           , zoneId                    )          {
  if (!zoneId || !c.position) return false;
  const zone = e.markerZones.find(z => z.id === zoneId);
  if (!zone) return false;
  const covered = new Set(zone.cells.map(p => p.y * e.map.width + p.x));
  return occupiedCells(e.map, c.position, c.footprint).some(i => covered.has(i));
}

                                                               

function statusOf(e           , cond                    , tracker                  )                  {
  switch (cond.type) {
    case 'defeat': {
      if (cond.who) {
        const targets = e.combatants.filter(c => c.name === cond.who);
        if (!targets.length) return { done: false };
        const down = targets.filter(c => c.hp <= 0).length;
        return { done: down === targets.length, progress: `${down}/${targets.length} down` };
      }
      const side = cond.side ?? 'enemy';
      const group = e.combatants.filter(c => c.side === side);
      const down = group.filter(c => c.hp <= 0).length;
      return { done: group.length > 0 && down === group.length && !(side === 'enemy' && moreToCome(e)), progress: `${down}/${group.length} down` };
    }
    case 'party-down': {
      const group = e.combatants.filter(c => c.side === 'party');
      const down = group.filter(c => c.hp <= 0).length;
      return { done: group.length > 0 && down === group.length, progress: `${down}/${group.length} down` };
    }
    case 'protect': {
      const targets = e.combatants.filter(c => c.name === cond.who);
      return { done: targets.length > 0 && targets.some(c => c.hp <= 0) };
    }
    case 'survive': {
      const rounds = cond.rounds ?? 0;
      const soFar = Math.min(Math.max(0, e.round - 1), rounds);
      return { done: e.round > rounds, progress: `${soFar}/${rounds} rounds` };
    }
    case 'reach': {
      const need = cond.count ?? 1;
      const count = living(e, 'party').filter(c => inMarkerZone(e, c, cond.zone)).length;
      return { done: tracker.met, progress: `${count}/${need} in the zone` };
    }
    case 'retrieve': {
      if (tracker.met) return { done: true, progress: 'delivered' };
      const item = e.items.find(i => i.id === cond.item);
      if (!item) return { done: false };
      const carrier = item.carrierId ? e.combatants.find(c => c.id === item.carrierId) ?? null : null;
      const done = Boolean(carrier && carrier.side === 'party' && inMarkerZone(e, carrier, cond.zone));
      const progress = !carrier ? 'not picked up' : done ? 'delivered' : `carried by ${carrier.name}`;
      return { done, progress };
    }
    case 'hold': {
      const rounds = cond.rounds ?? 1;
      return { done: tracker.met, progress: `${tracker.streak}/${rounds} rounds held` };
    }
    case 'work': {
      if (tracker.met) return { done: true, progress: 'done' };
      if (tracker.left === undefined) return { done: false, progress: 'not begun' };
      const n = Math.ceil(tracker.left / paceOf(e, cond));
      return { done: false, progress: `${n} round${n === 1 ? '' : 's'} left` };
    }
    default:
      return { done: false };
  }
}

/** How much of the work a round of whoever is in the zone gets done. With nobody there it is reckoned at the usual pace. */
function paceOf(e           , cond                    )         {
  const quick = cond.quick ?? [];
  return living(e, 'party').some(c => inMarkerZone(e, c, cond.zone) && quick.includes(String(c.identity?.class ?? '').toLowerCase())) ? 3 : 2;
}

const works = (e           ) => (e.objectives?.victory.conditions ?? [])
  .map((c, i) => ({ c, t: e.objectiveProgress .victory[i] })).filter(x => x.c.type === 'work');

/** Zones nobody needs to see yet, or any more: where work is done before it has begun, and where it begins after (D117). */
export function hiddenZones(e           )              {
  return new Set(works(e).flatMap(({ c, t }) => (t.left === undefined && !t.met ? [c.zone ] : t.met ? [c.zone , c.start ] : [c.start ])));
}

/** The zones work is being done in now, for the board to mark as safe to stand in. */
export const workZones = (e           )              => new Set(works(e).map(x => x.c.zone ));

/** Whoever steps up to it sets to at once: it costs nothing, and it wakes the neighbours. */
export function beginWork(e           , c           )       {
  if (c.side !== 'party' || c.hp <= 0 || !e.objectives) return;
  for (const { c: cond, t } of works(e)) {
    if (t.met || t.left !== undefined || !inMarkerZone(e, c, cond.start)) continue;
    t.left = (cond.rounds ?? 1) * 2;
    say(e, c, 'note', cond.begins ? cond.begins.replace('{who}', c.name) : `${c.name} sets to work.`, { detail: { work: true } });
    callOnWork(e);
  }
}

/** What was sabotaged goes up, and takes with it whichever enemies are near. The heroes had a long fuse (D117). */
function blowUp(e           , who           , { object, radius }                                    )       {
  const obj = e.objects.find(o => o.id === object) ;
  const cells = areaCells(e.map, { shape: 'sphere', size: radius }, obj.position, obj.position);
  obj.broken = true;
  if (obj.hp != null) obj.hp = 0;
  e.lastArea = { seq: (e.lastArea?.seq ?? 0) + 1, cells, at: obj.position, casterId: who.id };
  e.finale = { cells, at: { ...obj.position }, name: obj.name };
  const on = new Set(cells);
  for (const t of living(e, 'enemy')) {
    if (t.position && occupiedCells(e.map, t.position, t.footprint).some(i => on.has(i))) hurt(e, who, t, `The ${obj.name}`, [{ count: 10, die: 6, bonus: 0, type: 'fire' }]);
  }
}

/** The round is over: somebody in the zone has got on with it. */
export function workOnRoundEnd(e           )       {
  for (const { c: cond, t } of works(e)) {
    if (t.met || t.left === undefined) continue;
    const who = living(e, 'party').find(x => inMarkerZone(e, x, cond.zone));
    if (!who) { e.log.push({ round: e.round, actor: 'system', actorName: 'system', kind: 'note', text: 'Nobody is at the work, and it waits.' }); continue; }
    t.left -= paceOf(e, cond);
    if (t.left > 0) continue;
    t.met = true;
    if (cond.ends) say(e, who, 'note', cond.ends, { detail: { work: 'done' } });
    if (cond.snuffs) e.objects.find(o => o.id === cond.snuffs) .broken = true;
    if (cond.blows) blowUp(e, who, cond.blows);
  }
}

function evaluateList(e           , list               , trackers                    ) {
  const statuses = list.conditions.map((c, i) => {
    const s = statusOf(e, c, trackers[i]);
    if (c.type === 'retrieve' && s.done) trackers[i].met = true;   // what has been brought home stays there
    return s;
  });
  const met = list.conditions.length > 0
    && (list.rule === 'any' ? statuses.some(s => s.done) : statuses.every(s => s.done));
  return { met, statuses };
}

/**
 * Decide whether the fight is over, per the scenario's own objectives
 * (`checkEnd`'s scenario branch). A total party wipe always ends the fight as
 * a defeat, whatever the authored defeat list says -- the same safety net the
 * legacy (no-scenario) rule provides, kept so a scenario author cannot
 * accidentally write a fight with no way to lose.
 */
export function evaluateScenarioEnd(e           )       {
  if (e.over || !e.objectives || !e.objectiveProgress) return;

  const defeatEval = evaluateList(e, e.objectives.defeat, e.objectiveProgress.defeat);
  const partyWiped = living(e, 'party').length === 0;
  if (defeatEval.met || partyWiped) {
    e.over = true;
    e.winner = 'enemy';
    const i = defeatEval.statuses.findIndex(s => s.done);
    const cond = i >= 0 ? e.objectives.defeat.conditions[i] : null;
    const text = cond ? (cond.text ?? describeCondition(cond)) : 'The party is defeated.';
    e.log.push({ round: e.round, actor: 'system', actorName: 'system', kind: 'note', text: `Defeat: ${text}` });
    return;
  }

  const victoryEval = evaluateList(e, e.objectives.victory, e.objectiveProgress.victory);
  if (victoryEval.met) {
    e.over = true;
    e.winner = 'party';
    const i = victoryEval.statuses.findIndex(s => s.done);
    const cond = i >= 0 ? e.objectives.victory.conditions[i] : null;
    const text = cond ? (cond.text ?? describeCondition(cond)) : 'The party wins.';
    e.log.push({ round: e.round, actor: 'system', actorName: 'system', kind: 'note', text: `Victory: ${text}` });
  }
}

                                
             
               
                             
                
                   
                    
 

/** The view's `objectives` list (§ design doc: "reports each one's progress"). */
export function objectivesView(e           )                  {
  if (!e.objectives || !e.objectiveProgress) return [];
  const out                  = [];
  const build = (list               , trackers                    , kind                      ) => {
    list.conditions.forEach((c, i) => {
      const s = statusOf(e, c, trackers[i]);
      out.push({
        id: `${kind}-${i}`,
        text: c.text ?? describeCondition(c),
        kind,
        done: s.done,
        failed: kind === 'defeat' ? s.done : undefined,
        progress: s.progress,
      });
    });
  };
  build(e.objectives.victory, e.objectiveProgress.victory, 'victory');
  build(e.objectives.defeat, e.objectiveProgress.defeat, 'defeat');
  return out;
}

/**
 * `reach`'s trigger: "count party members end a turn inside zone". Checked
 * only when a party member's own turn ends, and only sets the sticky flag --
 * never clears it -- so a mid-turn pass-through can never satisfy it (the
 * count is read fresh, but `met` only latches here) and reaching it once is
 * not undone by wandering back out later.
 */
export function updateReachOnTurnEnd(e           , finishing           )       {
  if (!e.objectives || !e.objectiveProgress || finishing.side !== 'party') return;
  for (const kind of ['victory', 'defeat']         ) {
    const list = e.objectives[kind];
    const trackers = e.objectiveProgress[kind];
    list.conditions.forEach((c, i) => {
      if (c.type !== 'reach' || trackers[i].met) return;
      const need = c.count ?? 1;
      const count = living(e, 'party').filter(x => inMarkerZone(e, x, c.zone)).length;
      if (count >= need) trackers[i].met = true;
    });
  }
}

/**
 * `hold`'s trigger: "the party has more creatures than the enemy in zone at
 * the end of `rounds` consecutive rounds". Checked once per round, at the
 * instant the round turns over, using whatever the zone's occupants were as
 * that round ended.
 */
export function updateHoldOnRoundEnd(e           )       {
  if (!e.objectives || !e.objectiveProgress) return;
  for (const kind of ['victory', 'defeat']         ) {
    const list = e.objectives[kind];
    const trackers = e.objectiveProgress[kind];
    list.conditions.forEach((c, i) => {
      if (c.type !== 'hold') return;
      const tracker = trackers[i];
      if (tracker.met) return;
      const partyIn = living(e, 'party').filter(x => inMarkerZone(e, x, c.zone)).length;
      const enemyIn = living(e, 'enemy').filter(x => inMarkerZone(e, x, c.zone)).length;
      tracker.streak = partyIn > enemyIn ? tracker.streak + 1 : c.pauses ? tracker.streak : 0;
      if (tracker.streak >= (c.rounds ?? 1)) tracker.met = true;
    });
  }
}
