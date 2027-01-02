// Death saves (§7.3) and the turn loop (§7.1): start-of-turn recharge and
// death saves, end-of-turn condition ticks, and advancing to the next living
// (or dying) combatant in initiative order, wrapping the round and clearing
// what only lives for one.
import { lucky, rollD20 } from '../dice.js?v=mye1qhee';
import * as C from '../conditions.js?v=mye1qhee';
import { atTable } from '../reacts.js?v=mye1qhee';
import { foesAnswer } from './answers.js?v=mye1qhee';
import { comesDue } from './aside.js?v=mye1qhee';
import { rollSave } from '../saves.js?v=mye1qhee';
import { tickZones } from '../zones.js?v=mye1qhee';
import { TURNED, removeBoons } from '../spells.js?v=mye1qhee';
import { givesAny, onEverySave } from '../effects.js?v=mye1qhee';
import { effectsOnTurn, lapseFor, sourceTick } from './effects.js?v=mye1qhee';
                                             
import {
  active, byId, dodgers, expireMasteryRiders, freshTurn, heal, say, slowPenalty, stride, tellAgain,
} from './shared.js?v=mye1qhee';
import { lookAbout, settleQuiet } from './hiding.js?v=mye1qhee';
import { ripen } from './marks.js?v=mye1qhee';
import { shakeOff } from './focus.js?v=mye1qhee';
import { takeOrders } from './orders.js?v=mye1qhee';
import { guardsBite, zonesOnTurn } from './zone-effects.js?v=mye1qhee';
import { setOff } from './triggers.js?v=mye1qhee';
import { pushOn, squeeze } from './company.js?v=mye1qhee';
import { hurt } from './sure.js?v=mye1qhee';
import { holdBack } from './called.js?v=mye1qhee';
import { fulfilOmens, plantOmen } from './omens.js?v=mye1qhee';
import { updateHoldOnRoundEnd, updateReachOnTurnEnd, workOnRoundEnd } from './objectives.js?v=mye1qhee';
import { wavesOnRound } from './waves.js?v=mye1qhee';
                                                 

/** §7.3: three successes stabilise, three failures kill. */
function rollDeathSave(e           , c           )       {
  const d = c.deathSaves ;
  if (d.dead || d.stable || c.hp > 0) return;

  let r = lucky(e.rng, c, rollD20(e.rng, [...C.exhaustionModifier(c), ...onEverySave(c)], givesAny(c, 'deathSaves') ? 'advantage' : 'normal'));
  if (!r.critical) r = atTable()?.test(c, r, { kind: 'save', passes: x => !x.fumble && x.total >= 10, need: 10 }) ?? r;
  if (r.critical && !givesAny(c, 'noHealing')) {
    c.hp = 1;
    C.remove(c, 'unconscious');
    Object.assign(d, { successes: 0, failures: 0, stable: false });
    say(e, c, 'note', `${c.name} rolls a natural 20 and regains 1 hit point.`, { roll: r });
    return;
  }
  if (r.fumble) d.failures += 2;
  else if (r.total >= 10) d.successes++;
  else d.failures++;

  if (d.successes >= 3) {
    d.stable = true;
    say(e, c, 'note', `${c.name} stabilises.`, { roll: r });
  } else if (d.failures >= 3) {
    d.dead = true;
    say(e, c, 'down', `${c.name} dies.`, { roll: r });
  } else {
    say(e, c, 'note',
      `${c.name} rolls a death save: ${r.total} (${d.successes} success, ${d.failures} failure).`,
      { roll: r });
  }
}

/** Start-of-turn bookkeeping: recharge abilities, death saves (§7.1). */
function startTurn(e           , c           )       {
  for (const a of c.actions) {
    if (a.uses?.kind !== 'recharge' || a.available) continue;
    const r = e.rng.roll(6);
    if (r >= a.uses.min) {
      a.available = true;
      say(e, c, 'note', `${a.name} recharges (rolled ${r}).`);
    }
  }
  ripen(c);
  if (c.hp <= 0 && c.side === 'party') rollDeathSave(e, c);
  if (c.features?.heroic && c.hp > 0) c.inspired = true;
  // A troll heals unless something burned it since its last turn (D109).
  if (c.regeneration && c.hp > 0) {
    if (c.seared) { if (c.hp < c.maxHp) say(e, c, 'note', `${c.name} is burned, and does not heal this turn.`); }
    else { const back = heal(e, c, c.regeneration.amount); if (back) say(e, c, 'note', `${c.name} heals ${back}.`, { detail: { target: c.id, healed: back } }); }
    delete c.seared;
  }
  if (C.canAct(c)) lookAbout(e, c);
  if (c.hp > 0 && c.boss) fulfilOmens(e, c);
  effectsOnTurn(e, c, 'start');
  if (c.hp > 0) { zonesOnTurn(e, c, 'start'); guardsBite(e, c); }
  if (c.roused) { delete c.roused; if (C.canAct(c)) stride(e, c, 'was urged on'); }
  holdBack(e, c);
  takeOrders(e, c);
  squeeze(e, c, (t, die, name) => hurt(e, c, t, name, [{ count: 1, die, bonus: 0, type: 'bludgeoning' }]));
  if (C.canAct(c)) setOff(e, c, 'start');
  if (c.hp > 0) foesAnswer(e, 'foeStarts', c, `${c.name} starts its turn`);
}

/** End-of-turn bookkeeping: tick conditions and roll the save-ends ones. */
function endOfTurnEffects(e           , c           )       {
  // "or ends its turn there" -- before the conditions tick, so an area that
  // inflicts one is not immediately ticked off again.
  zonesOnTurn(e, c, 'end');
  if (C.canAct(c)) setOff(e, c, 'end');

  const { expired, saves } = C.tickConditions(c);
  for (const name of expired) say(e, c, 'note', `${c.name} is no longer ${name}.`);

  for (const cond of saves) {
    if (!cond.saveAbility || !cond.saveDc) continue;
    const r = rollSave(e.rng, c, cond.saveAbility, cond.saveDc, [], false, [cond.name], false, cond.harder);
    tellAgain(e, c, r);
    if (!r.success && cond.worsens) {
      // Sleep: a second failed save, and they are under until something wakes them.
      C.remove(c, cond.name);
      if (C.apply(c, { name: cond.worsens, source: cond.source, spell: cond.spell, until: 'permanent', ...(cond.wakes ? { wakes: true          } : {}) })) {
        say(e, c, 'note', `${c.name} is ${cond.worsens}.`, { roll: r.roll, detail: { target: c.id } });
      }
    } else if (r.success) {
      C.remove(c, cond.name);
      say(e, c, 'note', `${c.name} shakes off ${cond.name} (${r.roll.total} vs DC ${cond.saveDc}).`,
        { roll: r.roll });
    }
  }
  effectsOnTurn(e, c, 'end');
  if (c.hp > 0) shakeOff(e, c);
}

/** A turning ends when whoever did it is down or helpless (D128). */
function turnedLoose(e           , c           )       {
  const by = c.conditions.find(x => x.spell === TURNED)?.source, cleric = by && e.combatants.find(x => x.id === by);
  if (!cleric || (cleric.hp > 0 && C.canAct(cleric))) return;
  c.conditions = c.conditions.filter(x => x.spell !== TURNED);
  say(e, c, 'note', `${c.name} is no longer turned.`, { detail: { target: c.id } });
}

export function endTurn(e           )       {
  const finishing = active(e);
  if (finishing.interceding) {   // called on, and nothing asked for
    finishing.interceding = false;
    const plea = finishing.charms?.['Divine Intervention'];
    if (plea) plea.left = plea.uses;
  }
  settleQuiet(e, finishing);
  if (finishing.hp > 0) endOfTurnEffects(e, finishing);
  delete finishing.willed;
  delete finishing.acting;
  if (finishing.hp > 0) comesDue(e, finishing);
  if (finishing.hp > 0) foesAnswer(e, 'foeEnds', finishing, `${finishing.name} ends its turn`);
  sourceTick(e, finishing);
  plantOmen(e, finishing);
  // D80's `reach`: "count party members end a turn inside zone" -- checked
  // exactly here, once, so a mid-turn pass-through through the zone (a move
  // that is not the last one this turn) can never satisfy it early.
  if (finishing.hp > 0) updateReachOnTurnEnd(e, finishing);
  say(e, finishing, 'end', `${finishing.name}'s turn ends.`);

  for (let guard = 0; guard < e.order.length + 1; guard++) {
    e.turnIndex++;
    if (e.turnIndex >= e.order.length) {
      e.turnIndex = 0;
      e.round++;
      // D80's `hold`: "at the end of `rounds` consecutive rounds" -- checked
      // once per round, right as it turns over, on whatever the zone's
      // occupants were as that round ended.
      updateHoldOnRoundEnd(e);
      workOnRoundEnd(e);
      e.reactionsUsed.clear();
      for (const z of tickZones(e.zones)) {
        e.zones.splice(e.zones.indexOf(z), 1);
        const caster = e.combatants.find(x => x.id === z.casterId);
        if (caster) say(e, caster, 'note', `The ${z.spell} fades.`, { detail: { zone: z.id } });
      }
      wavesOnRound(e);
    }
    const next = byId(e, e.order[e.turnIndex]);

    // A downed party member still takes a turn, but only to roll death saves.
    const dying = next.side === 'party' && next.hp <= 0
      && next.deathSaves && !next.deathSaves.dead && !next.deathSaves.stable;

    if (next.hp > 0 || dying) {
      // A Dodge lasts until the start of the dodger's next turn, and so does
      // Shield's +5 AC.
      dodgers(e).delete(next.id);
      if (e.watching?.includes(next.id)) e.watching = e.watching.filter(id => id !== next.id);
      removeBoons(next, 'Shield');
      lapseFor(e, next);
      if (next.boons?.some(b => b.brief)) next.boons = next.boons.filter(b => !b.brief);
      // Read the penalty before expiring anything: Slow is imposed by someone
      // else and ends on *their* next turn, so it is still live on this one.
      turnedLoose(e, next);
      const slowed = slowPenalty(e, next);
      expireMasteryRiders(e, next);
      pushOn(e, next);
      if (next.traits?.some(t => t.reaches)) next.acting = true;
      e.turn = freshTurn(next, slowed, e.zones, e.map);
      if (next.hp > 0) say(e, next, 'turn', `Round ${e.round} — ${next.name}'s turn.`);
      startTurn(e, next);
      if (next.hp <= 0) { endTurn(e); return; }    // the dying only roll and pass
      return;
    }
    // Somebody who gets no turn still lets go of what would have ended on it.
    lapseFor(e, next);
    sourceTick(e, next);
  }
  e.over = true;
}
