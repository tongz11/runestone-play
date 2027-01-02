// Doing what somebody else decides (D129, 3c): turned, commanded, afraid, confused, dominated.
//
// `Gives.order` says what is asked of whoever is under it. `mustDo` is the one place that
// turns that into the next thing they do: the computer player asks it for everybody, and
// `apply` puts its answer in the place of anything else, so nobody gets out of it. Every
// step is an ordinary intent, so a creature that has to flee pays for its movement and
// draws opportunity attacks like anybody else.
import * as C from '../conditions.js?v=mye1qhee';
import { givesAny } from '../effects.js?v=mye1qhee';
                                           
import { canStopAt, costMap, idx, pathTo, speedOf, xy } from '../grid.js?v=mye1qhee';
import { TURNED } from '../spells.js?v=mye1qhee';
                                                          
import { riseCost } from './company.js?v=mye1qhee';
                                                         
import { crossTo } from './movement.js?v=mye1qhee';
import { byId, living, say } from './shared.js?v=mye1qhee';
import { inRange, occupancy } from './targeting.js?v=mye1qhee';

/** What each of them is called in the log and on screen. */
const SAYS                        = {
  flee: 'has to run', halt: 'cannot do a thing', drop: 'drops what they hold', grovel: 'falls to the ground',
  muddled: 'is confused', obey: 'does as they are told',
};

/** What somebody is made to do now. Nothing while the condition it works through is held off. */
export function orderOn(c           )                                      {
  if (c.hp <= 0) return null;
  const boon = c.boons?.find(b => b.gives?.order && (!b.holds || C.has(c, b.holds)));
  return boon ? { order: boon.gives .order , boon } : null;
}

/** Why a turn is not their own to play, in a few words; null when it is. */
export function orderText(c           )                {
  const on = orderOn(c);
  return on ? `${SAYS[on.order]} (${on.boon.spell})` : null;
}

/** Whether this keeps them out of the fight only until somebody hurts them. */
export const lulled = (c           )          => Boolean(c.boons?.some(b => b.wakes && b.gives?.order === 'flee'));

/** The square they can get to that is furthest from a point, if it is further than where they stand. */
function furthest(e           , c           , from       , budget        )               {
  const cm = costMap(e.map, c.position , budget, c, occupancy(e), e.zones), occ = occupancy(e);
  for (const z of e.zones) if (z.burning) for (const i of z.cells) cm.cost[i] = Infinity;
  const away = (p       )         => Math.hypot(p.x - from.x, p.y - from.y);
  let best = -1, most = away(c.position ) + 0.5;
  for (let i = 0; i < cm.cost.length; i++) {
    const p = xy(e.map, i);
    if (Number.isFinite(cm.cost[i]) && canStopAt(e.map, p, c.footprint, occ, c.id) && away(p) > most) { most = away(p); best = i; }
  }
  return best < 0 ? null : xy(e.map, best);
}

/** Up, then the Dash, then as far as the feet carry. */
function run(e           , c           , from       )         {
  const speed = speedOf(c, e.zones, e.map), left = e.turn.movementRemaining;
  if (C.has(c, 'prone') && speed > 0 && left >= riseCost(e, c)) return { type: 'stand' };
  const far = (p              )         => (p ? Math.hypot(p.x - from.x, p.y - from.y) : 0);
  const to = furthest(e, c, from, left);
  if (!e.turn.actionUsed && speed > 0 && far(furthest(e, c, from, left + speed)) > far(to)) return { type: 'dash' };
  return to ? { type: 'move', to } : { type: 'end' };
}

/** As far as they can the way the die said. */
function stumble(e           , c           , way       )         {
  if (e.turn.moved || !c.position) return { type: 'end' };
  const cm = costMap(e.map, c.position, e.turn.movementRemaining, c, occupancy(e), e.zones), occ = occupancy(e);
  let best = -1, most = 0;
  for (let i = 0; i < cm.cost.length; i++) {
    const p = xy(e.map, i), dx = p.x - c.position.x, dy = p.y - c.position.y;
    const along = dx * way.x + dy * way.y, aside = Math.abs(dx * way.y) + Math.abs(dy * way.x);
    if (along > 0 && along - 2 * aside > most && Number.isFinite(cm.cost[i]) && canStopAt(e.map, p, c.footprint, occ, c.id)) { most = along - 2 * aside; best = i; }
  }
  return best < 0 ? { type: 'end' } : { type: 'move', to: xy(e.map, best) };
}

/** The next thing somebody whose turn is not their own does. Null for anybody who may choose. */
export function mustDo(e           , c           )                {
  // Turned by a cleric: no action, only getting away (D128).
  const by = c.conditions.find(x => x.spell === TURNED)?.source;
  if (by) {
    const from = e.combatants.find(x => x.id === by)?.position;
    const to = from && c.position ? furthest(e, c, from, e.turn.movementRemaining) : null;
    return to ? { type: 'move', to } : { type: 'end' };
  }
  const on = orderOn(c);
  if (!on || on.order === 'obey') return null;
  if (!C.canAct(c) || !c.position) return { type: 'end' };
  if (on.order === 'flee') {
    const from = e.combatants.find(x => x.id === on.boon.source)?.position;
    return from ? run(e, c, from) : { type: 'end' };
  }
  if (on.order !== 'muddled') return { type: 'end' };
  const m = e.turn.muddle;
  // Confused only since their turn began: it is the next one that is rolled for.
  if (!m || m.free) return null;
  if (m.way) return stumble(e, c, m.way);
  return m.attack && !e.turn.actionUsed ? { type: 'attack', ...m.attack } : { type: 'end' };
}

/** Whoever lets go of everything: what they carry falls where they stand. Their weapons are back in hand by their next blow. */
export function letFall(e           , c           )       {
  for (const item of e.items) if (item.carrierId === c.id && c.position) {
    item.carrierId = null;
    item.position = { ...c.position };
    say(e, c, 'note', `  The ${item.name} falls to the ground.`, { detail: { item: item.id } });
  }
}

/** Confusion's table: what the d10 makes of this turn. */
function muddle(e           , c           , spend                        )         {
  const n = e.rng.roll(10);
  if (n >= 9) { e.turn.muddle = { free: true }; return `(${n}) and acts as they like`; }
  e.turn.muddle = {};
  if (n === 1) {
    const d = e.rng.roll(4), way = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }][d - 1];
    e.turn.muddle = { way };
    e.turn.actionUsed = true;
    return `(1) and wanders off ${['north', 'east', 'south', 'west'][d - 1]}`;
  }
  if (n <= 6) { spend(true); return `(${n}) and does nothing`; }
  e.turn.movementRemaining = 0;
  const blows = c.actions.flatMap(a => (a.kind === 'attack' ? (a.attacks ?? []).map((p, profileIndex) => ({ p, profileIndex, actionName: a.name })) : []))
    .filter(x => x.p.attackType !== 'ranged').map(x => ({ ...x, p: { ...x.p, attackType: 'melee'          } }));
  const near = living(e).filter(t => t.id !== c.id && blows.some(x => inRange(e, c, t, x.p).can));
  if (!near.length) { spend(true); return `(${n}) and strikes at nothing`; }
  const t = near[e.rng.roll(near.length) - 1], blow = blows.find(x => inRange(e, c, t, x.p).can) ;
  e.turn.muddle = { attack: { targetId: t.id, actionName: blow.actionName, profileIndex: blow.profileIndex } };
  return `(${n}) and strikes at ${t.name}`;
}

/** The start of a turn under orders: what it takes from the turn, and why it is played for them. */
export function takeOrders(e           , c           )       {
  const on = orderOn(c);
  if (!on || !C.canAct(c)) return;
  const spend = (all         )       => {
    e.turn.bonusUsed = true;
    if (!all) return;
    e.turn.actionUsed = true;
    e.turn.movementRemaining = 0;
    delete e.turn.extra;
  };
  // Told what to do, they keep the whole of their turn.
  if (on.order === 'obey') { say(e, c, 'note', `${c.name} ${SAYS.obey} (${on.boon.spell}).`, { detail: { ordered: c.id } }); return; }
  const more = on.order === 'muddled' ? ` ${muddle(e, c, spend)}` : '';
  say(e, c, 'note', `${c.name} ${SAYS[on.order]}${more} (${on.boon.spell}).`, { detail: { ordered: c.id } });
  if (on.order === 'drop') letFall(e, c);
  if (on.order === 'grovel') C.apply(c, { name: 'prone', until: 'permanent' });
  spend(['drop', 'grovel', 'halt'].includes(on.order));
}

/** Dissonant Whispers: a Reaction, if they have one, to get away as far as their feet carry them. */
export function bolt(e           , c           , from           )       {
  if (e.reactionsUsed.has(c.id) || !C.canAct(c) || givesAny(c, 'noReactions') || !c.position || !from.position) return;
  const speed = speedOf(c, e.zones, e.map), to = furthest(e, c, from.position, speed);
  if (!to) return;
  e.reactionsUsed.add(c.id);
  say(e, c, 'note', `  ${c.name} runs, with their Reaction.`, { detail: { target: c.id } });
  const cm = costMap(e.map, c.position, speed, c, occupancy(e), e.zones), at = idx(e.map, to.x, to.y);
  crossTo(e, c, to, pathTo(e.map, cm, at), cm.cost[at]);
}

/** Back on their own side: they fall, wake up, or the fight ends. */
export function goHome(c           )       {
  if (!c.own) return;
  c.side = c.own;
  delete c.own;
}

/**
 * Whoever is dominated fights for the side of whoever holds them, for as long as it lasts.
 * Worked out afresh after everything that happens, so nothing that ends it can forget to.
 */
export function settleSides(e           )       {
  for (const c of e.combatants) {
    const on = c.own || c.boons ? orderOn(c) : null, by = on?.order === 'obey' ? byId(e, on.boon.source) : null;
    const home = c.own ?? c.side, side = by ? by.own ?? by.side : home;
    if (side === c.side) continue;
    if (side === home) { goHome(c); say(e, c, 'note', `${c.name} is their own again.`, { detail: { target: c.id } }); }
    else {
      c.own = home;
      c.side = side;
      say(e, c, 'note', `${c.name} fights for ${by .name} now.`, { detail: { target: c.id } });
    }
  }
}
