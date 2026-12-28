// Reinforcements (D117). A group is *called* first: the squares it will come
// from are marked for everybody to see, and there is the rest of the round to
// get ready for it. When the round turns over it is there, and runs to the
// nearest cover -- through whatever overwatch was set for it. It acts after
// everybody else, so nobody is struck by somebody they had no turn to answer.
import { combatantFromMonster, resetIds } from '../combatant.js?v=my7rbcfw';
import { parseEnemyList } from '../enemies.js?v=my7rbcfw';
import { monster } from '../content.js?v=my7rbcfw';
import { CELL_FEET, canStand, canStopAt, costMap, creatureDistance, groundLevel, idx, inBounds, occupancyOf, pathTo, xy } from '../grid.js?v=my7rbcfw';
                                                    
                                                
                                                 
import { living, markDown, say } from './shared.js?v=my7rbcfw';
import { coverFor } from './targeting.js?v=my7rbcfw';
import { watchersStrike } from './movement.js?v=my7rbcfw';
import { zonesEntered } from './zone-effects.js?v=my7rbcfw';
import { sweeps } from './shove.js?v=my7rbcfw';
import { inOmen } from './omens.js?v=my7rbcfw';
import { spreadAuras } from '../auras.js?v=my7rbcfw';

/** Where one lot of reinforcements has got to. */
                            
                                                                                       
                 
                                                  
                
                      
                                       
 

                           
                     
                                                                                             
                    
               
 

const fighting = (e           )              => living(e, 'enemy').filter(c => !c.boss);
const coming = (e           )          => Boolean(e.reserves?.waves.some(w => w.state === 'called'));
/** Whether anybody is still to come, so that an empty field is not a won fight. */
export const moreToCome = (e           )          => Boolean(e.reserves?.waves.some(w => w.state !== 'here' && !w.onWork));

function call(e           , w           )       {
  w.state = 'called';
  const from = w.groups.map(g => g.from).filter(Boolean);
  e.log.push({ round: e.round, actor: 'system', actorName: 'system', kind: 'note', detail: { reinforcements: true },
    text: `Incoming reinforcements${from.length ? `, from ${from.join(' and ')}` : ''}.` });
}

/** Work on an objective has begun, and somebody heard. */
export function callOnWork(e           )       {
  for (const w of e.reserves?.waves ?? []) if (w.onWork && w.state === 'waiting') call(e, w);
}

/**
 * Looked at after everything anybody does. A party that clears the field early
 * is not left standing about: the next lot is on its way at once, and while the
 * objective is not done there is always a next lot.
 */
export function callEarly(e           )       {
  const r = e.reserves;
  if (!r || e.over || coming(e) || fighting(e).length) return;
  const next = r.waves.find(w => w.state === 'waiting' && !w.onWork);
  if (next) { call(e, next); return; }
  if (!r.more.length || living(e, 'enemy').length) return;
  const w            = { groups: [r.more[r.sent++ % r.more.length]], state: 'waiting' };
  r.waves.push(w);
  call(e, w);
}

/** The round has turned over: whoever was called is here, and whoever is due next is called. */
export function wavesOnRound(e           )       {
  const r = e.reserves;
  if (!r) return;
  const here = r.waves.filter(w => w.state === 'called');
  if (here.length) {
    const first = e.log.length;
    e.arrived = { round: e.round, runs: [] };
    for (const w of here) { w.state = 'here'; for (const g of w.groups) arrive(e, g); }
    e.arrived.log = [first, e.log.length];
  }
  callDue(e);
}

/** Whoever is due next round is called now. Also as the fight begins, for those due in its second. */
export function callDue(e           )       {
  for (const w of e.reserves?.waves ?? []) if (w.state === 'waiting' && w.round !== undefined && w.round <= e.round + 1) call(e, w);
}

/** Nobody may be made with a name tag somebody is already wearing. A reload starts the count again. */
function freshIds(e           )       {
  resetIds(Math.max(0, ...e.combatants.map(c => parseInt(c.id.split('#')[1] ?? '0', 36) || 0)));
}

function arrive(e           , g           )       {
  freshIds(e);
  let n = 0;
  for (const { name, count } of parseEnemyList(g.enemies)) {
    const key = monster(name).key, had = e.combatants.filter(c => c.sourceKey === key).length;
    for (let i = 0; i < count; i++, n++) {
      const c = combatantFromMonster(name, { label: had + count > 1 ? `${name} ${had + i + 1}` : undefined });
      const at = roomNear(e, c, g.cells[n % g.cells.length]);
      if (!at) continue;                       // nowhere to stand at all: they stay out of it
      c.position = at;
      c.initiative = Math.min(...e.order.map(id => e.combatants.find(x => x.id === id)?.initiative ?? 0)) - 1;
      e.combatants.push(c);
      e.order.push(c.id);
      runIn(e, c, n % 2 === 0);
      spreadAuras(e);
    }
  }
}

function roomNear(e           , c           , at       )               {
  const occ = occupancyOf(e.map, e.combatants, e.objects);
  for (let r = 0; r <= 5; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const p = { x: at.x + dx, y: at.y + dy };
      if (inBounds(e.map, p.x, p.y) && canStand(e.map, p, c, occ)) return p;
    }
  }
  return null;
}

/** A square with a long way down, or fast water, right beside it. */
function byAnEdge(e           , p       )          {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = p.x + dx, y = p.y + dy;
    if (inBounds(e.map, x, y) && (sweeps(e.map, idx(e.map, x, y)) || groundLevel(e.map, p) - groundLevel(e.map, { x, y }) >= 2)) return true;
  }
  return false;
}

const WORTH = { none: 0, half: 1, 'three-quarters': 1.6, total: 1.8 }         ;

/** Off the edge of the map and into cover, or as near the heroes as it can get. `edge`: does not mind where it stands. */
function runIn(e           , c           , edge         )       {
  const from = c.position , foes = living(e, 'party').filter(f => f.position), occ = occupancyOf(e.map, e.combatants, e.objects);
  const cm = costMap(e.map, from, Math.max(c.speed.walk ?? 0, c.speed.fly ?? 0), c, occ, e.zones);
  const shoots = c.actions.some(a => a.kind === 'attack' && a.attacks?.some(p => p.attackType === 'ranged'));
  let best = -1, most = -Infinity;
  for (let i = 0; i < cm.cost.length; i++) {
    if (!Number.isFinite(cm.cost[i])) continue;
    const p = xy(e.map, i);
    if (!canStopAt(e.map, p, c.footprint, occ, c.id)) continue;
    c.position = p;
    const far = foes.map(f => creatureDistance(c, f, e.map)), near = Math.min(...far, 999);
    const cover = foes.length ? foes.reduce((s, f) => s + WORTH[coverFor(e, f, c)], 0) / foes.length : 0;
    const worth = cover * (shoots ? 2 : 1.2) - near / (shoots ? 60 : 25) + (edge && byAnEdge(e, p) ? 0.7 : 0)
      - (near <= CELL_FEET ? 2 : 0) - (e.zones.some(z => z.cells.includes(i)) || inOmen(e, c, p) ? 3 : 0) - cm.cost[i] * 1e-4;
    if (worth > most) { most = worth; best = i; }
  }
  c.position = from;
  const path = best >= 0 ? pathTo(e.map, cm, best) : [];
  const fell = path.length ? watchersStrike(e, c, path) : -1;
  const walked = fell >= 0 ? path.slice(0, fell + 1) : path;
  if (walked.length) c.position = walked[walked.length - 1];
  e.arrived .runs.push({ id: c.id, route: [from, ...walked].map(p => ({ x: p.x, y: p.y })) });
  say(e, c, 'note', `${c.name} runs in.`, { detail: { arrives: true } });
  if (c.hp <= 0) markDown(e, c);
  else if (walked.length) zonesEntered(e, c, from);
}

/** What is known to be on its way: the squares, how many, and what they are. */
export function wavesView(e           )                                                                          {
  return (e.reserves?.waves ?? []).filter(w => w.state === 'called').flatMap(w => w.groups.map(g => ({
    cells: g.cells, count: parseEnemyList(g.enemies).reduce((s, x) => s + x.count, 0), names: g.enemies, from: g.from ?? null,
  })));
}
