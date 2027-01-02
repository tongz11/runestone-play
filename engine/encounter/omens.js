// What a boss is about to do, marked on the ground a round ahead (D118). It is
// marked as the boss's turn ends and happens as its next one starts, so
// everybody has one turn to get out of it. Nothing is rolled against: standing
// there is the mistake. Stepping out of a mark provokes nobody, the boss's own
// side is not spared, and a boss that cannot act when the time comes does not
// get to finish.
import * as C from '../conditions.js?v=mydz9lb8';
import { flySpeed } from '../effects.js?v=mydz9lb8';
import { creatureDistance, canStand, groundLevel, bodySees, idx, inBounds, occupancyOf, occupiedCells, sightCell, terrainAt, xy, CELL_FEET } from '../grid.js?v=mydz9lb8';
                                       
import { areaCells } from '../saves.js?v=mydz9lb8';
                                               
                                                    
import { newZoneId, NO_TRIGGER } from '../zones.js?v=mydz9lb8';
                                                 
import { batterObjects } from './blasts.js?v=mydz9lb8';
import { byId, living, say } from './shared.js?v=mydz9lb8';
import { hurt, takesHold } from './sure.js?v=mydz9lb8';

                       
             
                   
                 
                  
            
                                                                     
             
 

/** Squares somebody could be standing in; a mark on the inside of a wall says nothing. */
const open = (e           , i        )          => Number.isFinite(terrainAt(e.map, i).cost);
const under = (e           , c           )           => occupiedCells(e.map, c.position , c.footprint);

/** What is still going to happen: a mark means nothing once whoever made it is down. */
const pending = (e           )         => (e.omens ?? []).filter(o => (e.combatants.find(c => c.id === o.casterId)?.hp ?? 0) > 0);

/** Whether somebody is standing in a mark. */
export function inOmen(e           , c           , at               = c.position)              {
  if (!at || !e.omens?.length) return null;
  const on = occupiedCells(e.map, at, c.footprint);
  return pending(e).find(o => o.casterId !== c.id && on.some(i => o.cells.includes(i))) ?? null;
}

/** A band `wide` squares across and `long` feet from end to end, through `at`. */
function band(e           , at       , angle        , long        , wide        )           {
  const out           = [], ux = Math.cos(angle), uy = Math.sin(angle), half = long / CELL_FEET / 2;
  for (let y = 0; y < e.map.height; y++) for (let x = 0; x < e.map.width; x++) {
    const dx = x - at.x, dy = y - at.y;
    if (Math.abs(dx * ux + dy * uy) <= half && Math.abs(dy * ux - dx * uy) <= wide / 2 && open(e, idx(e.map, x, y))) out.push(idx(e.map, x, y));
  }
  return out;
}

const circle = (e           , at       , feet        )           =>
  areaCells(e.map, { shape: 'sphere', size: feet }, at, at).filter(i => open(e, i));

/** The turn is over: mark what comes next, if it is time for it. */
export function plantOmen(e           , boss           )       {
  const moves = boss.bossMoves;
  if (!moves?.length || e.over || boss.hp <= 0 || !C.canAct(boss) || !boss.position) return;
  const due = moves.filter(m => e.round >= m.first && (e.round - m.first) % m.every === 0);
  if (!due.length) return;
  const move = due[e.round % due.length];
  const heroes = living(e, 'party').filter(h => h.position);
  if (!heroes.length) return;
  // Whoever is toe to toe with somebody pays to move, so it is mostly the others who are made to.
  const busy = (h           )          => living(e, 'enemy').some(f => f.position && creatureDistance(f, h, e.map) <= CELL_FEET);
  const want = (cells          )         => {
    const on = new Set(cells);
    return heroes.reduce((s, h) => s + (under(e, h).some(i => on.has(i)) ? (busy(h) ? 0.4 : 1) : 0), 0);
  };
  const free = heroes.filter(h => !busy(h)), first = [...free, ...heroes.filter(busy)];

  let cells           = [], at = sightCell(first[0]), to                   , most = -1;
  if (move.kind === 'pools') {
    const on = new Set        ();
    for (const h of first.slice(0, move.count ?? 1)) for (const i of circle(e, sightCell(h), move.size)) on.add(i);
    cells = [...on];
  } else {
    for (const h of first) {
      const p = sightCell(h);
      const tries                                    = move.kind === 'cone'
        ? [{ cells: areaCells(e.map, { shape: 'cone', size: move.size }, sightCell(boss), p).filter(i => open(e, i)) }]
        : move.kind === 'leap' ? [{ cells: circle(e, p, move.size), to: p }]
          : Array.from({ length: 8 }, (_, k) => {
            const a = (k * Math.PI) / 8, long = move.size / CELL_FEET / 2;
            const ends = [1, -1].map(s => ({ x: Math.round(p.x + s * Math.cos(a) * long), y: Math.round(p.y + s * Math.sin(a) * long) }))
              .sort((q, r) => Math.hypot(r.x - boss.position .x, r.y - boss.position .y) - Math.hypot(q.x - boss.position .x, q.y - boss.position .y));
            return { cells: band(e, p, a, move.size, move.wide ?? 3), to: ends[0] };
          });
      for (const t of tries) {
        const worth = want(t.cells);
        if (worth > most) { most = worth; cells = t.cells; at = p; to = t.to; }
      }
    }
  }
  if (!cells.length) return;
  e.omenCount = (e.omenCount ?? 0) + 1;
  (e.omens ??= []).push({ id: e.omenCount, casterId: boss.id, move, cells, at, ...(to ? { to } : {}) });
  say(e, boss, 'note', move.warns.replace('{who}', boss.name), { detail: { omen: e.omenCount, cells } });
}

/** The boss's turn has come round, and what it marked happens. */
export function fulfilOmens(e           , boss           )       {
  const due = (e.omens ?? []).filter(o => o.casterId === boss.id);
  if (!due.length) return;
  e.omens = e.omens .filter(o => o.casterId !== boss.id);
  for (const o of due) {
    const { move } = o;
    if (!C.canAct(boss)) { say(e, boss, 'note', `${boss.name} is in no state to finish: no ${move.name}.`, { detail: { omenBroken: true } }); continue; }
    e.lastArea = { seq: (e.lastArea?.seq ?? 0) + 1, cells: o.cells, at: o.at, casterId: boss.id };
    say(e, boss, 'note', `${boss.name}: ${move.name}!`, { detail: { omenDone: o.id } });
    if (o.to) goThere(e, boss, o.to);
    const on = new Set(o.cells);
    const caught = living(e).filter(t => t.id !== boss.id && t.position && under(e, t).some(i => on.has(i))
      && !(move.spares && t.side === boss.side)
      && !(move.kind === 'cone' && !bodySees(e.map, boss        , t        , e.objects)));
    if (!caught.length) say(e, boss, 'note', '  Nobody is standing in it.');
    for (const t of caught) {
      hurt(e, boss, t, move.name, move.damage);
      if (move.inflicts) takesHold(e, boss, t, move.name, { condition: move.inflicts });
    }
    batterObjects(e, boss, o.cells, move.damage);
    if (move.lasts) {
      e.zones.push({
        id: newZoneId(), spell: move.name, casterId: boss.id, casterName: boss.name, side: boss.side, cells: o.cells, at: o.at,
        roundsLeft: move.lasts, concentration: false, trigger: { ...NO_TRIGGER, onEnter: true, onTurnEnd: true },
        effect: { ability: 'con', dc: 0, sure: true, damage: move.damage, conditions: [], onSuccess: 'none', source: boss.id },
        exempt: e.combatants.filter(x => move.spares ? x.side === boss.side : x.id === boss.id).map(x => x.id), lastSaved: {},
        ongoingEffect: true, difficultTerrain: false, slowsOthers: false, foul: true,
      });
    }
  }
}

/** Set down as near as it fits to where it was going. */
function goThere(e           , boss           , to       )       {
  const from = boss.position , occ = occupancyOf(e.map, e.combatants, e.objects), off = Math.floor((boss.footprint - 1) / 2);
  let best               = null, near = Infinity;
  for (let i = 0; i < e.map.cells.length; i++) {
    const p = xy(e.map, i), d = Math.hypot(p.x + off - to.x, p.y + off - to.y);
    if (d >= near || d > 5 || !inBounds(e.map, p.x, p.y) || !canStand(e.map, p, boss, occ)) continue;
    if (!flySpeed(boss) && Math.abs(groundLevel(e.map, p) - groundLevel(e.map, from)) > 3) continue;
    best = p; near = d;
  }
  if (!best || (best.x === from.x && best.y === from.y)) return;
  boss.position = best;
  const steps = Math.max(Math.abs(best.x - from.x), Math.abs(best.y - from.y));
  const route = Array.from({ length: steps + 1 }, (_, k) => ({ x: Math.round(from.x + ((best .x - from.x) * k) / steps), y: Math.round(from.y + ((best .y - from.y) * k) / steps) }));
  e.arrived = { round: e.round, runs: [{ id: boss.id, route }], boss: true };
}

/** For the board: what is marked, by whom, and what it will do. */
export const omensView = (e           ) => pending(e).map(o => ({
  id: o.id, name: o.move.name, cells: o.cells, casterId: o.casterId, casterName: byId(e, o.casterId).name,
  damage: o.move.damage.map(d => `${d.count}d${d.die}${d.bonus ? `+${d.bonus}` : ''} ${d.type}`).join(' + '),
  inflicts: o.move.inflicts?.name ?? null, lasts: o.move.lasts ?? null, hides: o.move.kind === 'cone',
}));
