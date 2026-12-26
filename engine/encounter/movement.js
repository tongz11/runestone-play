// Movement and opportunity attacks (§7.2): committing a move along the path
// the movement field already offered, and the one reaction that fires when a
// mover leaves a threatened square. `opportunityThreats` stays pure (no
// reaction spent, nothing resolved) so `/api/move-preview` can call it on a
// route the player has only hovered or locked.
import { previewAttack, resolveAttack } from '../attack.js?v=my4ofzn0';
import { canAct } from '../conditions.js?v=my4ofzn0';
import { CELL_FEET, canStopAt, costMap, idx, jumpsIn, pathTo } from '../grid.js?v=my4ofzn0';
                                                                   
import { attackOptions, canReachInMelee, inRange, occupancy, reachOf, sneakDice, sneakKey } from './targeting.js?v=my4ofzn0';
import { uncannyDodge } from './attacks.js?v=my4ofzn0';
import { checkConcentration, hasVex, isSapped, living, markDown, say, spendMasteryRiders } from './shared.js?v=my4ofzn0';
import { shieldReaction } from './spellcasting.js?v=my4ofzn0';
import { zonesEntered } from './zone-effects.js?v=my4ofzn0';
import { inOmen } from './omens.js?v=my4ofzn0';
                                                 

export function doMove(e           , c           , to       , hover          )       {
  if (!c.position) return;
  const occ = occupancy(e);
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
  triggerOpportunity(e, c, from, path);

  // An opportunity attack can drop the mover mid-step; it does not arrive.
  if (c.hp <= 0) {
    say(e, c, 'note', `${c.name} falls before completing the move.`);
    return;
  }

  // Somebody on overwatch may stop it part of the way there (D113).
  const fell = watchersStrike(e, c, path);
  if (fell >= 0) {
    say(e, c, 'move', `${c.name} gets no further than (${path[fell].x}, ${path[fell].y}).`,
      { detail: { from, to: path[fell], path: path.slice(0, fell + 1), cost: cm.cost[idx(e.map, path[fell].x, path[fell].y)] } });
    return;
  }

  e.turn.movementRemaining -= cm.cost[target];
  e.turn.moved = (e.turn.moved ?? 0) + path.length * CELL_FEET;
  c.position = to;
  // D80: a flyer ends this move at band 1 (hovering) or band 0, by choice --
  // a no-op for anyone without a fly speed, so nothing here reaches a ground
  // creature's `band`.
  if (c.speed.fly) c.band = hover ? 1 : 0;
  const jumps = jumpsIn(from, path);
  say(e, c, 'move', `${c.name} moves ${cm.cost[target]} ft to (${to.x}, ${to.y})${jumps.length ? ', jumping the gap' : ''}.`,
    // The path travels with the move so the board can animate an enemy along
    // the route it actually took, arrow and all, rather than sliding it in a
    // straight line through whatever was in the way (D52).
    { detail: { from, to, path, cost: cm.cost[target], remaining: e.turn.movementRemaining, ...(jumps.length ? { jumps } : {}) } });

  // Anything it walked into gets its say (D33).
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
  if (e.turn.id === mover.id && e.turn.disengaged) return [];
  // Getting out of the way of something marked is what everybody expects (D118).
  if (inOmen(e, mover, from)) return [];

  const threats              = [];
  for (const foe of living(e).filter(x => x.side !== mover.side)) {
    if (e.reactionsUsed.has(foe.id)) continue;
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
    if (!c || c.side === mover.side || e.reactionsUsed.has(id) || !canAct(c)) continue;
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
      spendMasteryRiders(e, c, mover);
      if (r.hit && o.extra) e.turn.fired = [...(e.turn.fired ?? []), sneakKey(c)];
      say(e, c, 'opportunity',
        `${c.name} was watching, and strikes ${mover.name} with their ${profile.name ?? 'weapon'}: ${r.hit ? `hits for ${r.appliedDamage}` : 'misses'}.`,
        { roll: r.attackRoll, detail: { target: mover.id, damage: r.appliedDamage, hit: r.hit, watch: profile.name,
          ranged: profile.attackType !== 'melee' && !canReachInMelee(c, mover, profile.reach ?? CELL_FEET, e.map) } });
      if (r.appliedDamage > 0) checkConcentration(e, mover, r.appliedDamage);
      if (mover.hp <= 0) { markDown(e, mover); return best.at; }
    }
    mover.position = home;
  }
  mover.position = home;
  return -1;
}

function triggerOpportunity(e           , mover           , from       , path         )       {
  const foe = opportunityThreats(e, mover, from, path)[0];
  if (!foe) return;

  const profile = (foe.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []))
    .find(p => p.attackType !== 'ranged')) ;

  e.reactionsUsed.add(foe.id);
  const advantage = hasVex(e, foe, mover), disadvantage = isSapped(e, foe);
  const sneak = sneakDice(e, foe, mover, profile, advantage, disadvantage);
  const r = resolveAttack(e.rng, foe, mover, profile, {
    cover: 'none',
    // An opportunity attack is still an attack roll, so a Sap on the reactor
    // bites and a Vex it holds is spent.
    advantage, disadvantage,
    ...(sneak ? { extra: [sneak] } : {}),
    halve: total => uncannyDodge(e, mover, total),
    onWouldHit: ({ attackRoll, targetAc }) => shieldReaction(e, foe, mover, attackRoll, targetAc, profile),
  });
  spendMasteryRiders(e, foe, mover);
  if (r.hit && sneak) e.turn.fired = [...(e.turn.fired ?? []), sneakKey(foe)];
  say(e, foe, 'opportunity',
    `${foe.name} takes an opportunity attack on ${mover.name}: ${r.hit ? `hits for ${r.appliedDamage}` : 'misses'}.`,
    // `hit` rides along structured, not just implied by `damage > 0` (a hit
    // fully absorbed by resistance still hit) -- the view builds its reaction
    // notice from this rather than re-parsing the sentence above.
    { roll: r.attackRoll, detail: { target: mover.id, damage: r.appliedDamage, hit: r.hit } });
  if (mover.hp <= 0) markDown(e, mover);
  // one reaction resolves per move in this build
}
