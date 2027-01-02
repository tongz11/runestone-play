// Movement and opportunity attacks (§7.2): committing a move along the path
// the movement field already offered, and the one reaction that fires when a
// mover leaves a threatened square. `opportunityThreats` stays pure (no
// reaction spent, nothing resolved) so `/api/move-preview` can call it on a
// route the player has only hovered or locked.
import { holds } from '../traits.js?v=mye1qhee';
import { armLength, flySpeed, givesAny, ruleOf, unseenBy } from '../effects.js?v=mye1qhee';
import { previewAttack, resolveAttack, rolledHarm } from '../attack.js?v=mye1qhee';
import { canAct } from '../conditions.js?v=mye1qhee';
import { CELL_FEET, bodySees, canStand, canStopAt, costMap, distance, enterCost, idx, inBounds, jumpsIn, movementClass, occupiedCells, pathTo, terrainAt } from '../grid.js?v=mye1qhee';
                                       
                                              
                                                                   
import { attackOptions, canReachInMelee, inRange, occupancy, reachOf } from './targeting.js?v=mye1qhee';
import { uncannyDodge } from './attacks.js?v=mye1qhee';
import { checkConcentration, living, markDown, say, spendMasteryRiders, spent } from './shared.js?v=mye1qhee';
import { playPower, shieldReaction } from './spellcasting.js?v=mye1qhee';
import { zonesEntered } from './zone-effects.js?v=mye1qhee';
import { inOmen } from './omens.js?v=mye1qhee';
import { setOff } from './triggers.js?v=mye1qhee';
import { comersMet } from './answers.js?v=mye1qhee';
import { bestCantrip } from './cantrips.js?v=mye1qhee';
import { answerHurt } from './strike-back.js?v=mye1qhee';
import { creatureDistance } from '../grid.js?v=mye1qhee';
import { hurt } from './sure.js?v=mye1qhee';
import { asPosts, runGauntlet, without } from './walls.js?v=mye1qhee';
                                                 

export function doMove(e           , c           , to       , hover          , round          )       {
  if (!c.position) return;
  const occ = occupancy(round ? { ...e, objects: [...e.objects, ...asPosts(e, c)] } : e);
  const cm = costMap(e.map, c.position, e.turn.movementRemaining, c, occ, e.zones);
  const target = idx(e.map, to.x, to.y);
  if (!Number.isFinite(cm.cost[target])) {
    say(e, c, 'note', `${c.name} cannot reach that square.`);
    return;
  }
  if (!canStopAt(e.map, to, c.footprint, occ, c.id)) {
    say(e, c, 'note', `${c.name} cannot stop there; the space is occupied.`);
    return;
  }

  const path = pathTo(e.map, cm, target);
  if (cm.sprung[target]) for (const b of c.boons ?? []) if (b.leap) b.leap = { ...b.leap, used: true };
  const from = c.position;

  // Opportunity attacks fire when leaving a threatened square (§7.2).
  // `opportunityThreats` honours Disengage itself, so there is nothing left
  // to gate here.
  const stopped = triggerOpportunity(e, c, from, path);

  // An opportunity attack can drop the mover mid-step; it does not arrive.
  if (c.hp <= 0) {
    say(e, c, 'note', `${c.name} falls before completing the move.`);
    return;
  }

  if (stopped) return;

  // Somebody on overwatch may stop it part of the way there (D113).
  let fell = watchersStrike(e, c, path);
  if (fell < 0) fell = comersMet(e, c, path);
  if (fell >= 0) {
    say(e, c, 'move', `${c.name} gets no further than (${path[fell].x}, ${path[fell].y}).`,
      { detail: { from, to: path[fell], path: path.slice(0, fell + 1), cost: cm.cost[idx(e.map, path[fell].x, path[fell].y)] } });
    return;
  }

  if (runGauntlet(e, c, path)) return;
  e.turn.movementRemaining -= cm.cost[target];
  e.turn.moved = (e.turn.moved ?? 0) + path.length * CELL_FEET;
  c.position = to;
  // D80: a flyer ends this move at band 1 (hovering) or band 0, by choice --
  // a no-op for anyone without a fly speed, so nothing here reaches a ground
  // creature's `band`.
  if (flySpeed(c)) c.band = hover ? 1 : 0;
  const jumps = jumpsIn(from, path);
  say(e, c, 'move', `${c.name} moves ${cm.cost[target]} ft to (${to.x}, ${to.y})${jumps.length ? ', jumping the gap' : ''}.`,
    // The path travels with the move so the board can animate an enemy along
    // the route it actually took, arrow and all, rather than sliding it in a
    // straight line through whatever was in the way (D52).
    { detail: { from, to, path, cost: cm.cost[target], remaining: e.turn.movementRemaining, ...(jumps.length ? { jumps } : {}) } });

  // Anything it walked into gets its say (D33).
  zonesEntered(e, c, from);
  if (jumps.length && c.hp > 0) setOff(e, c, 'leaps');
}

// ------------------------------------------------------------- teleports (D129, stage 4)

const isTree = (e           , x        , y        )          => inBounds(e.map, x, y) && terrainAt(e.map, idx(e.map, x, y)).glyph === 'T';
/** The trees beside a square, as cells. */
const treesBy = (e           , p       )           => [-1, 0, 1].flatMap(dy => [-1, 0, 1].flatMap(dx => (isTree(e, p.x + dx, p.y + dy) ? [idx(e.map, p.x + dx, p.y + dy)] : [])));

/** Who could be taken along: a friend within 5 feet. */
export const canCome = (e           , c           )              => e.combatants.filter(t =>
  t !== c && t.side === c.side && t.position && c.position && !t.deathSaves?.dead && (t.hp > 0 || t.deathSaves) && creatureDistance(c, t, e.map) <= CELL_FEET);

/** Whether somebody or something fills any of the squares they would stand on. */
function taken(e           , c           , at       , but             )          {
  const occ = occupancy(e), free = new Set(but.map(x => x.id));
  return occupiedCells(e.map, at, c.footprint).some(i => {
    const who = occ.byCell.get(i), t = terrainAt(e.map, i);
    return (who !== undefined && !free.has(who)) || t.height === 'full' || (t.height === 'low' && !Number.isFinite(enterCost(e.map, i, movementClass(c))));
  });
}

/** The nearest free place within 5 feet of where they land, for whoever comes along. */
function besides(e           , c           , at       , friend           )               {
  const there = { ...c, position: at }             , occ = occupancy({ ...e, combatants: [...e.combatants.filter(x => x !== c && x !== friend), there] });
  for (let r = 1; r <= friend.footprint + c.footprint; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const p = { x: at.x + dx, y: at.y + dy };
    if (inBounds(e.map, p.x, p.y) && canStand(e.map, p, friend, occ) && creatureDistance(there, { ...friend, position: p }             , e.map) <= CELL_FEET) return p;
  }
  return null;
}

/**
 * Why a teleport cannot go to `at`, or null when it can. Teleports do not path, so the movement field
 * is the wrong tool. Asked before anything is spent, and by the aiming screen (D105). `taken` comes back
 * for a spell that may be tried all the same where the place is full: it hurts, and nobody goes.
 */
export function teleportProblem(e           , c           , s           , at        , withId         )                                                 {
  const rule = ruleOf(s.name) .teleports , name = s.of ?? s.name;
  if (!at || !c.position) return { why: `${name} needs a square to step to.` };
  const d = distance(c.position, at);
  if (d > rule.feet) return { why: `Too far: ${d} ft, ${name} goes ${rule.feet} ft.` };
  if (at.x === c.position.x && at.y === c.position.y) return { why: 'You are standing there.' };
  if (rule.trees) {
    const from = treesBy(e, c.position), to = treesBy(e, at);
    if (c.footprint > 1) return { why: 'The trees here are too small for you.' };
    if (!from.length) return { why: 'You are not beside a tree.' };
    if (!to.some(i => from.some(j => i !== j))) return { why: 'That square is not beside another tree.' };
    if (e.turn.movementRemaining < rule.walk ) return { why: `It takes ${rule.walk} ft of movement.` };
  }
  const friend = withId ? canCome(e, c).find(t => t.id === withId) : undefined;
  if (withId && !(friend && rule.friend)) return { why: 'They are not beside you.' };
  const going = friend ? [c, friend] : [c];
  if (!occupiedCells(e.map, at, c.footprint).every((_, i, l) => l.length === c.footprint ** 2)) return { why: 'There is no room to stand there.' };
  if (rule.taken && taken(e, c, at, going)) return { taken: true };
  if (!canStand(e.map, at, c, occupancy({ ...e, combatants: e.combatants.filter(x => !going.includes(x)) }))) return { why: 'There is no room to stand there.' };
  // What is only as good as glass can be stepped past.
  const glass = without(e, o => Boolean(o.clear));
  if (rule.sight && !bodySees(glass.map, c        , { position: at, footprint: c.footprint }, glass.objects)) return { why: 'You cannot see that square.' };
  if (!friend) return {};
  const beside = besides(e, c, at, friend);
  return beside ? { beside } : { taken: true };
}

/** Goes there, once it is paid for. */
export function teleport(e           , c           , s           , at       , withId         )       {
  const rule = ruleOf(s.name) .teleports , plan = teleportProblem(e, c, s, at, withId);
  if (plan.why) { say(e, c, 'note', `  ${plan.why}`); return; }
  const friend = withId ? e.combatants.find(t => t.id === withId) : undefined, going                       = [[c, { ...at }], ...(friend ? [[friend, plan.beside ?? at]                      ] : [])];
  if (plan.taken) {
    say(e, c, 'note', '  The place is taken: the teleport fails.');
    for (const [t] of going) hurt(e, c, t, s.name, [{ count: rule.taken .count, die: rule.taken .die, bonus: 0, type: rule.taken .type }]);
    return;
  }
  if (rule.walk) e.turn.movementRemaining -= rule.walk;
  const was = going.map(([t]) => t.position );
  going.forEach(([t, to], i) => {
    t.position = to;
    say(e, c, 'move', `  ${t.name} steps from (${was[i].x}, ${was[i].y}) to (${to.x}, ${to.y}).`, { detail: { from: was[i], to, teleport: true, ...(t === c ? {} : { target: t.id }) } });
  });
  going.forEach(([t], i) => { letSlip(e, t); zonesEntered(e, t, was[i]); });
}

/** Nobody holds on to somebody who is suddenly elsewhere, nor is held on to by them. */
export function letSlip(e           , t           )       {
  for (const x of e.combatants) {
    const gone = x.conditions.filter(y => {
      const by = y.name === 'grappled' && (x === t || y.source === t.id) ? e.combatants.find(z => z.id === y.source) : undefined;
      return by && !canReachInMelee(by, x, reachOf(by), e.map);
    });
    if (gone.length) x.conditions = x.conditions.filter(y => !gone.includes(y));
  }
}

/** Getting away with a Reaction, off one's own turn: anybody left behind has their swing, and what is walked into counts. */
export function crossTo(e           , c           , to       , path         , cost        , slips = false)       {
  const from = c.position ;
  if ((!slips && triggerOpportunity(e, c, from, path)) || c.hp <= 0) return;
  const fell = watchersStrike(e, c, path);
  if (fell >= 0 || comersMet(e, c, path) >= 0 || runGauntlet(e, c, path)) return;
  c.position = to;
  say(e, c, 'move', `${c.name} moves ${cost} ft to (${to.x}, ${to.y}).`, { detail: { from, to, path, cost, target: c.id } });
  zonesEntered(e, c, from);
}

/**
 * Which foes would get an opportunity attack if `mover` walked `path` from
 * `from` (§7.2). Pure -- it spends no reaction and resolves nothing, so
 * `/api/move-preview` (stage 4 of the UX integration) can call it on a route
 * the player has only hovered or locked, not yet committed to. `triggerOpportunity`
 * below is the only other caller, and only the first threat in the list ever
 * actually swings -- one reaction resolves per move in this build.
 *
 * Disengage is honoured here rather than by the caller: a mover who Disengaged
 * this turn draws nothing, whether this is asked as a real move or a preview.
 */
export function opportunityThreats(e           , mover           , from       , path         )              {
  const slips = e.turn.id === mover.id && e.turn.disengaged;
  if (slips && !living(e).some(x => x.side !== mover.side && x.traits?.some(t => t.halts))) return [];
  // Getting out of the way of something marked is what everybody expects (D118).
  if (inOmen(e, mover, from)) return [];

  const threats              = [];
  for (const foe of living(e).filter(x => x.side !== mover.side)) {
    if (e.reactionsUsed.has(foe.id) || !canAct(foe) || givesAny(foe, 'noReactions') || givesAny(foe, 'noOpportunity')) continue;
    if (slips && !foe.traits?.some(t => t.halts && holds(foe, t))) continue;
    // Goaded, it has eyes for nobody but whoever did it.
    const goad = foe.conditions.find(x => x.name === 'goaded');
    if (goad?.source && goad.source !== mover.id && foe.boons?.some(b => b.holds === 'goaded')) continue;
    // "A creature that you can see."
    if (unseenBy(foe, mover)) continue;
    const reach = reachOf(foe);
    const startedThreatened = canReachInMelee(foe, { ...mover, position: from }             , reach, e.map);
    if (!startedThreatened) continue;

    // Only if the path actually leaves that reach.
    const leaves = path.some(step =>
      !canReachInMelee(foe, { ...mover, position: step }             , reach, e.map));
    if (!leaves) continue;

    const profile = (foe.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []))
      .find(p => p.attackType !== 'ranged'));
    if (!profile) continue;

    threats.push(foe);
  }
  return threats;
}

/** Every weapon attack somebody can make, which is what they can keep watch with. */
export const swings = (c           )                  => c.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []));

/**
 * Overwatch (D113), 5e's Ready action: whoever keeps watch spends their Reaction
 * on one attack at the first enemy to move where they can reach it. They wait
 * for the moment on its way when they would do the most harm, so cover at the
 * end of a dash is no help against somebody who saw it run. Returns the step
 * the mover fell on, or -1.
 */
export function watchersStrike(e           , mover           , path         )         {
  if (!e.watching?.length) return -1;
  const home = mover.position , occ = occupancy(e);
  const stops = path.map((p, i) => i).filter(i => canStopAt(e.map, path[i], mover.footprint, occ, mover.id));
  for (const id of [...e.watching]) {
    const c = living(e).find(x => x.id === id);
    if (!c || c.side === mover.side || e.reactionsUsed.has(id) || !canAct(c) || givesAny(c, 'noReactions')) continue;
    let best                                                               = null;
    for (const at of stops) {
      mover.position = path[at];
      for (const profile of swings(c)) {
        if (!inRange(e, c, mover, profile).can) continue;
        const o = attackOptions(e, c, mover, profile);
        if (o.cover === 'total') continue;
        const worth = previewAttack(c, mover, profile, o).expectedDamage;
        if (worth > (best?.worth ?? 0)) best = { at, profile, worth };
      }
    }
    if (best) {
      mover.position = path[best.at];
      e.watching = e.watching.filter(x => x !== id);
      e.reactionsUsed.add(id);
      const { profile } = best, o = attackOptions(e, c, mover, profile);
      const r = resolveAttack(e.rng, c, mover, profile, {
        ...o,
        halve: total => uncannyDodge(e, mover, total),
        onWouldHit: ({ attackRoll, targetAc }) => shieldReaction(e, c, mover, attackRoll, targetAc, profile),
      });
      spendMasteryRiders(e, c, mover, r.hit);
      if (r.hit) spent(e, o.extra);
      say(e, c, 'opportunity',
        `${c.name} was watching, and strikes ${mover.name} with their ${profile.name ?? 'weapon'}: ${r.hit ? `hits for ${r.appliedDamage}` : 'misses'}.`,
        { roll: r.attackRoll, detail: { target: mover.id, damage: r.appliedDamage, hit: r.hit, watch: profile.name,
          ranged: profile.attackType !== 'melee' && !canReachInMelee(c, mover, armLength(c, profile), e.map) } });
      if (r.appliedDamage > 0) checkConcentration(e, mover, r.appliedDamage);
      if (mover.hp <= 0) markDown(e, mover);
      answerHurt(e, mover, c, r.taken ?? 0, rolledHarm(r));
      if (mover.hp <= 0) return best.at;
    }
    mover.position = home;
  }
  mover.position = home;
  return -1;
}

/** A cantrip in place of the blow, where that does more; cast as they leave, like the blow. */
function castBack(e           , foe           , mover           , from       , profile               )          {
  const now = mover.position;
  mover.position = from;
  try {
    const best = bestCantrip(e, foe, mover);
    if (!best || best.worth <= previewAttack(foe, mover, profile, attackOptions(e, foe, mover, profile, true)).expectedDamage) return false;
    say(e, foe, 'note', `${foe.name} casts ${best.name} as ${mover.name} leaves.`, { detail: { target: mover.id, react: true } });
    playPower(e, foe, mover, best.name);
    return true;
  } finally { if (mover.position === from) mover.position = now; }
}

/** True if it was stopped where it stood. */
function triggerOpportunity(e           , mover           , from       , path         )          {
  const foe = opportunityThreats(e, mover, from, path)[0];
  if (!foe) return false;

  const profile = (foe.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []))
    .find(p => p.attackType !== 'ranged')) ;

  e.reactionsUsed.add(foe.id);
  if (foe.features?.castsBack && castBack(e, foe, mover, from, profile)) return false;
  // It is made as they leave, so from where they stood: conditions, Bless and the ground count as in any attack.
  const now = mover.position;
  mover.position = from;
  const o = attackOptions(e, foe, mover, profile, true);
  const r = resolveAttack(e.rng, foe, mover, profile, {
    ...o,
    halve: total => uncannyDodge(e, mover, total),
    onWouldHit: ({ attackRoll, targetAc }) => shieldReaction(e, foe, mover, attackRoll, targetAc, profile),
  });
  // Still an attack roll, so a Sap on the reactor bites and a Vex it holds is spent.
  spendMasteryRiders(e, foe, mover, r.hit);
  if (r.hit) spent(e, o.extra);
  say(e, foe, 'opportunity',
    `${foe.name} takes an opportunity attack on ${mover.name}: ${r.hit ? `hits for ${r.appliedDamage}` : 'misses'}.`,
    // `hit` rides along structured, not just implied by `damage > 0` (a hit
    // fully absorbed by resistance still hit) -- the view builds its reaction
    // notice from this rather than re-parsing the sentence above.
    { roll: r.attackRoll, detail: { target: mover.id, damage: r.appliedDamage, hit: r.hit } });
  if (r.appliedDamage > 0) checkConcentration(e, mover, r.appliedDamage);
  mover.position = now;
  if (mover.hp <= 0) markDown(e, mover);
  // It is answered from where it was made, too.
  mover.position = from;
  answerHurt(e, mover, foe, r.taken ?? 0, rolledHarm(r));
  mover.position = now;
  // one reaction resolves per move in this build
  if (!r.hit || mover.hp <= 0 || !foe.traits?.some(t => t.halts && holds(foe, t))) return false;
  if (e.turn.id === mover.id) e.turn.movementRemaining = 0;
  say(e, foe, 'note', `  ${mover.name} is stopped and goes no further.`, { detail: { target: mover.id } });
  return true;
}
