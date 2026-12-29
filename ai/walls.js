// The computer player and walls (D129, stage 4): what it will not walk into, how it gets past what
// shuts it off, and where it draws one of its own.
import {
  climbs, creatureDistance, flowField, groundDistance, idx, inBounds, jumperOf, movementClass, canStopAt, xy,
} from '../engine/grid.js?v=my827y9r';
                                                 
import { previewSaveEffect } from '../engine/saves.js?v=my827y9r';
import { saveEffectFor } from '../engine/spells.js?v=my827y9r';
                                                     
import { ruleOf } from '../engine/effects.js?v=my827y9r';
import { wallPlan, without } from '../engine/encounter/walls.js?v=my827y9r';
import { willBreak } from '../engine/encounter/blasts.js?v=my827y9r';
import { inRange, occupancy } from '../engine/encounter/targeting.js?v=my827y9r';
import { living, objectAsCombatant } from '../engine/encounter/shared.js?v=my827y9r';
                                                             
                                                           
                                                                

/** What ending a turn on this square costs, by the walls near it. */
export function heatAt(e           , c           , at       )         {
  let worst = 0;
  for (const z of e.zones) {
    if (!z.wall || !z.effect || !z.trigger.onTurnEnd) continue;
    for (let dy = 0; dy < c.footprint; dy++) for (let dx = 0; dx < c.footprint; dx++) {
      const i = idx(e.map, at.x + dx, at.y + dy);
      if (z.cells.includes(i) || z.hot?.includes(i)) worst = Math.max(worst, previewSaveEffect(z.effect, c));
    }
  }
  return worst;
}

/** A wall of their own that has nobody left to burn, while they stand about: it is only in the way. */
export const inTheWay = (e           , c           )          => Boolean(c.concentration && ruleOf(c.concentration.spell)?.wall)
  && !e.turn.moved && !e.turn.actionUsed && !e.combatants.some(t => t.side !== c.side && t.hp > 0 && t.position && heatAt(e, t, t.position) > 0);

/** Whether it can take walking through what is in the way. */
export const canBear = (e           , c           )          =>
  e.zones.every(z => !(z.wall && z.effect && z.trigger.onEnter) || c.hp > 2 * previewSaveEffect(z.effect, c));

/** Shut off from every enemy by a wall that can be broken: up to it, and at it. Null where that is not so. */
export function breach(e           , actor           , cm         )                                               {
  const panels = e.objects.filter(o => o.wall && !o.broken && o.hp != null && e.combatants.find(x => x.id === o.wall .casterId)?.side !== actor.side);
  if (!panels.length || !actor.position) return null;
  const foes = living(e).filter(f => f.side !== actor.side && f.position).map(f => f.position ), here = idx(e.map, actor.position.x, actor.position.y);
  const field = (at                                    , to         ) => flowField(at.map, to, movementClass(actor), actor.footprint, climbs(actor), jumperOf(actor), at.objects);
  if (!foes.length || Number.isFinite(field(e, foes)[here])) return null;
  const past = field(without(e, o => o.hp != null), foes);
  if (!Number.isFinite(past[here])) return null;
  const way = (o                 )         => groundDistance(e.map, actor.position , actor.footprint, o.position, 1) + past[idx(e.map, o.position.x, o.position.y)];
  const target = panels.filter(o => Number.isFinite(way(o))).sort((a, b) => way(a) - way(b) || a.hp  - b.hp )[0];
  if (!target) return null;

  const rationale = `breaking through the ${target.name}`;
  if (e.turn.attacksRemaining > 0 || !e.turn.actionUsed || e.turn.extra) {
    const blows = actor.actions.flatMap(a => (a.kind === 'attack' ? (a.attacks ?? []).map((p, i) => ({ a, p, i })) : []))
      .filter(({ p }) => willBreak(target, [...p.damage, ...p.extra]) && inRange(e, actor, objectAsCombatant(target), p).can)
      .map(x => ({ ...x, n: [...x.p.damage, ...x.p.extra].reduce((n, d) => n + d.count * (d.die + 1) / 2 + d.bonus, 0) })).sort((x, y) => y.n - x.n);
    if (blows[0]) return { intent: { type: 'attack', targetId: target.id, actionName: blows[0].a.name, profileIndex: blows[0].i }, rationale };
  }
  if (e.turn.movementRemaining <= 0) return null;
  const beside          = [];
  for (let dy = -actor.footprint; dy <= 1; dy++) for (let dx = -actor.footprint; dx <= 1; dx++) {
    const p = { x: target.position.x + dx, y: target.position.y + dy };
    if (inBounds(e.map, p.x, p.y) && e.map.cells[idx(e.map, p.x, p.y)] !== '#') beside.push(p);
  }
  const to = field(e, beside), occ = occupancy(e);
  let best = -1, least = to[here];
  for (let i = 0; i < cm.cost.length; i++) if (Number.isFinite(cm.cost[i]) && to[i] < least && canStopAt(e.map, xy(e.map, i), actor.footprint, occ, actor.id)) { least = to[i]; best = i; }
  return best < 0 ? null : { intent: { type: 'move', to: xy(e.map, best) }, rationale };
}

/** A friend burnt is worse than two enemies missed. */
const friendly = -2;
const WAYS = [[1, 0], [0, 1], [1, 1], [1, -1]]         ;

/** Where a wall that harms does most: a line through as many enemies as it can, and no friends. Solid ones are left to the player. */
export function drawWall(e           , actor           , s           , castAt        , foes             )                                                                                                                                {
  const rule = ruleOf(s.name) .wall , effect = rule.solid || actor.concentration ? null : saveEffectFor(s, actor, castAt);
  if (!effect || !actor.position) return null;
  const all = e.combatants.filter(t => t.position && t.hp > 0), l = rule.later, later = l ? { ...effect, damage: [{ count: l.count, die: l.die, bonus: 0, type: l.type }], ...(l.sure ? { sure: true          } : {}) } : effect;
  const inside = (cells          ) => { const on = new Set(cells); return all.filter(t => { for (let y = 0; y < t.footprint; y++) for (let x = 0; x < t.footprint; x++) if (on.has(idx(e.map, t.position .x + x, t.position .y + y))) return true; return false; }); };
  const sum = (ts             , fx               )         => ts.reduce((n, t) => n + previewSaveEffect(fx, t) * (t.side === actor.side ? friendly : 1), 0);
  const fits = (p       )          => inBounds(e.map, p.x, p.y) && groundDistance(e.map, actor.position , actor.footprint, p, 1) <= s.range ;
  const tried = new Map                                                               ();
  for (const f of foes) for (const [dx, dy] of WAYS) for (const back of [Math.floor(rule.squares / 2), 1, rule.squares - 2]) {
    let a = f.position , b = f.position ;
    if (!fits(a)) continue;
    for (let k = 0; k < back && fits({ x: a.x - dx, y: a.y - dy }); k++) a = { x: a.x - dx, y: a.y - dy };
    for (let k = 0; k < rule.squares - 1 - back && fits({ x: b.x + dx, y: b.y + dy }); k++) b = { x: b.x + dx, y: b.y + dy };
    const key = `${a.x},${a.y},${b.x},${b.y}`;
    if (tried.has(key)) continue;
    const plan = wallPlan(e, actor, s, { path: [a, b] }, false), caught = plan.why ? [] : inside(plan.cells);
    tried.set(key, { path: [a, b], caught, score: sum(caught, effect) });
  }
  const best = [...tried.values()].filter(x => x.caught.filter(t => t.side !== actor.side).length >= 2).sort((x, y) => y.score - x.score).slice(0, 3)
    .flatMap(x => (rule.near ? [false, true] : [false]).map(flip => {
      const hot = rule.near ? inside(wallPlan(e, actor, s, { path: x.path, ...(flip ? { flip: true          } : {}) }).hot) : [];
      // Some of them will have walked off by then; friends are not to count on it.
      return { ...x, flip, score: x.score + hot.reduce((n, t) => n + previewSaveEffect(later, t) * (t.side === actor.side ? friendly : 0.4), 0) };
    })).sort((x, y) => y.score - x.score)[0];
  if (!best || best.score <= 0) return null;
  const hit = best.caught.filter(t => t.side !== actor.side).sort((x, y) => creatureDistance(actor, x, e.map) - creatureDistance(actor, y, e.map));
  return { target: hit[0], count: hit.length, expected: sum(hit, effect), score: best.score, cast: { path: best.path, at: best.path[0], ...(best.flip ? { flip: true          } : {}) } };
}
