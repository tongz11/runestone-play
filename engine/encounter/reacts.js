// Dice held and reactions that change a roll (D129). Each is offered only when it
// could change the result: a hero's player is asked (reaction-policy.ts), and an
// enemy, or a hero left to itself, takes it by a simple rule.
import { rethrow, rollD20 } from '../dice.js?v=my86dnuv';
import * as C from '../conditions.js?v=my86dnuv';
import { givesAny } from '../effects.js?v=my86dnuv';
import { charmOf, spendCharm } from '../magic.js?v=my86dnuv';
                                         
                                                                     
import { creatureDistance, bodySees } from '../grid.js?v=my86dnuv';
                                       
import { under } from '../traits.js?v=my86dnuv';
import { lowestSlotFor, spendSlot } from '../spells.js?v=my86dnuv';
                                                         
                                                 
import { consultReactionPolicy } from './reaction-policy.js?v=my86dnuv';
import { smokeBetween } from './targeting.js?v=my86dnuv';
import { say } from './shared.js?v=my86dnuv';

const most = (c        )         => (c.die ?? 0) + (c.flat ?? 0);
const usual = (c        )         => Math.ceil((c.die ? (c.die + 1) / 2 : 0) + (c.flat ?? 0));
const written = (c        )         => (c.half ? 'half the' : c.die ? `d${c.die}${c.flat ? `+${c.flat}` : ''}` : `${c.flat}`);
const shifted = (r            , source        , value        )             =>
  ({ ...r, modifiers: [...r.modifiers, { source, value }], total: r.total + value });
/** The roll as it would be with this on the d20. */
const landed = (r            , natural        )             =>
  ({ ...r, kept: [natural], total: r.total - r.kept[0] + natural, critical: natural === 20, fumble: natural === 1 });
const rolled = (e           , c        )         => (c.die ? e.rng.roll(c.die) : 0) + (c.flat ?? 0);
const present = (e           , id        )          => e.combatants.some(c => c.id === id);

/** What pays for it, if it can be paid now. */
export function purse(e           , c           , r       )                                           {
  const costs = r.costs ?? {};
  if (costs.reaction && (e.reactionsUsed.has(c.id) || !C.canAct(c) || givesAny(c, 'noReactions'))) return null;
  let charm               = null, slot                = null;
  const n = costs.cost ?? 1;
  if (costs.pool || costs.uses !== undefined) {
    charm = costs.pool ? Object.values(c.charms ?? {}).find(x => x.pool === costs.pool) ?? null : charmOf(c, r.name);
    if (!charm || (charm.left !== null && charm.left < n)) return null;
  }
  if (costs.slot !== undefined && (slot = lowestSlotFor(c, costs.slot)) === null) return null;
  return {
    left: charm && charm.left !== null ? `${charm.left} left` : slot !== null ? `a level ${slot} slot` : 'your Reaction',
    pay: () => {
      if (costs.reaction) e.reactionsUsed.add(c.id);
      if (charm) spendCharm(c, charm, n);
      if (slot !== null) spendSlot(c, slot);
    },
  };
}

/** Whether `who` is near enough and in view, for a reaction that asks it. */
export function reaches(e           , c           , who           , r       )          {
  if (c === who) return true;
  if (!c.position || !who.position) return false;
  if (r.range !== undefined && creatureDistance(c, who, e.map) > r.range) return false;
  return !r.sight || (bodySees(e.map, c        , who        , e.objects) && !smokeBetween(e, c, who));
}

/** Yes or no. `wise` is what somebody with nobody to ask does. */
export function takes(e           , c           , name        , wise         , head        , ask        , yes        , source           )          {
  if (c.side !== 'party' || !e.reactionPolicy) return wise;
  return consultReactionPolicy(e.reactionPolicy, {
    kind: 'feature', reactorId: c.id, reactorName: c.name, sourceId: source.id, sourceName: source.name,
    head, ask, yes, no: 'Leave it',
    // One step can ask the same creature twice; the dice make each asking its own.
    key: `${c.id}:${name}:${e.log.length}:${e.rng.save()}`,
  }) === 'cast';
}

const note = (e           , c           , text        , target           )       =>
  say(e, c, 'note', text, { detail: { target: target.id, react: true } });

                 
                     
               
                                                                              
                   
 

/** Everybody's reactions of one kind, about one creature. */
function offers(e           , when               , about           , who                           )          {
  return e.combatants.filter(c => c.reacts && c.hp > 0 && who(c))
    .flatMap(c => c.reacts .filter(r => r.when === when && (r.while ?? []).every(name => under(c, name)) && reaches(e, c, about, r)).map(react => ({ reactor: c, react, about })));
}

/** One reaction on a d20 test, if it could turn it. */
function onTest(e           , o       , roll            , t      , head        )             {
  const { reactor: c, react: r } = o, { add, take, again } = r.does, passed = t.passes(roll);
  // Countercharm and the like: only a save that would put one of these on.
  if (r.against && !t.against?.some(x => r.against .includes(x))) return roll;
  let wise = true, what        ;
  if (again) {
    // The best a new die can do for them, or the worst it can do to the other side.
    if (t.passes(landed(roll, passed ? 1 : 20)) === passed) return roll;
    what = again === 'advantage' ? 'roll it again with Advantage' : 'roll it again';
  } else {
    const change = passed ? take : add;
    if (!change) return roll;
    const sign = passed ? -1 : 1;
    if (t.passes(shifted(roll, r.name, sign * most(change))) === passed) return roll;
    wise = t.passes(shifted(roll, r.name, sign * usual(change))) !== passed;
    what = `${passed ? '−' : '+'}${written(change)}`;
  }
  const cost = purse(e, c, r);
  if (!cost) return roll;
  // Nothing that needs a rest is thrown after being knocked over.
  if (t.minor && (r.costs?.uses !== undefined || r.costs?.pool || r.costs?.slot !== undefined)) wise = false;
  if (!takes(e, c, r.name, wise, head, `${r.name}: ${what} could ${passed ? 'make it fail' : 'save it'} (${cost.left})`, r.name, o.about)) return roll;
  cost.pay();
  // What the Reaction brings with it waits until the blow is told.
  if (t.target && r.when.endsWith('it')) e.answered = { by: c.id, react: r.name, on: t.target.id };
  let out            ;
  if (again) {
    // Advantage on the new roll; with Disadvantage already, the two cancel.
    out = again === 'advantage' ? rollD20(e.rng, roll.modifiers, roll.mode === 'disadvantage' ? 'normal' : 'advantage') : rethrow(e.rng, roll);
    note(e, c, `  ${c.name}: ${t.kind === 'attack' && r.when.endsWith('it') ? 'the attack is rolled' : `${o.about === c ? '' : `${o.about.name} `}rolls`} again (${r.name}): ${roll.total} becomes ${out.total}.`, o.about);
  } else {
    const n = (passed ? -1 : 1) * rolled(e, (passed ? take : add) );
    out = shifted(roll, r.name, n);
    note(e, c, `  ${c.name} uses ${r.name}: ${n < 0 ? '−' : '+'}${Math.abs(n)}, so ${roll.total} becomes ${out.total}${t.passes(out) === passed ? ', and it is not enough' : ''}.`, o.about);
  }
  return out;
}

/** The die somebody was given, on their own failed roll. */
function heldDie(e           , c           , roll            , t      , head        )             {
  const boon = c.boons?.find(b => b.held);
  if (!boon || t.passes(roll)) return roll;
  const die = boon.held .die;
  if (!t.passes(shifted(roll, boon.spell, die))) return roll;
  let need = 1;
  while (!t.passes(shifted(roll, boon.spell, need))) need++;
  const wise = !t.minor && need <= usual({ die });
  if (!takes(e, c, boon.spell, wise, head, `Add your d${die} (${boon.spell})? Needs ${need}+`, `Add d${die}`, t.target ?? c)) return roll;
  const n = e.rng.roll(die);
  c.boons = c.boons .filter(b => b !== boon);
  const out = shifted(roll, boon.spell, n);
  note(e, c, `  ${c.name} adds ${n} (${boon.spell}): ${roll.total} becomes ${out.total}${t.passes(out) ? '' : ', and it is not enough'}.`, c);
  return out;
}

function test(e           , who           , roll            , t      )             {
  // Somebody swinging at a barrel or a rope has nobody against them.
  if (t.target && !present(e, t.target.id)) return roll;
  const line = (r            )         => {
    if (t.kind === 'attack') return `${who.name} ${t.passes(r) ? 'hits' : 'misses'} ${t.target .name} (${r.total} vs AC ${t.need})`;
    return `${who.name} ${t.passes(r) ? 'makes' : 'fails'} a ${t.kind === 'save' ? 'save' : 'check'} (${r.total} vs DC ${t.need})`;
  };
  const run = (list         )       => { for (const o of list) roll = onTest(e, o, roll, t, line(roll)); };
  const mine = (c           )          => c.id === who.id;

  roll = heldDie(e, who, roll, t, line(roll));
  if (t.kind === 'save') {
    if (!t.passes(roll)) run(offers(e, 'saveFailed', who, mine));
    if (!t.passes(roll)) run(offers(e, 'allySaveFailed', who, c => c.side === who.side && !mine(c)));
    return roll;
  }
  if (t.kind === 'check' && !t.passes(roll)) run(offers(e, 'saveFailed', who, mine).filter(o => o.react.checks));
  if (t.kind === 'attack' && !t.passes(roll)) run(offers(e, 'missed', who, mine));
  if (t.kind === 'attack' && !t.passes(roll)) run(offers(e, 'allyMissed', who, c => c.side === who.side && !mine(c)));
  const rolls = t.kind;
  if (t.passes(roll)) run(offers(e, 'foeSucceeds', who, c => c.side !== who.side).filter(o => (o.react.on ?? [rolls]).includes(rolls)));
  if (t.target && t.passes(roll)) run(offers(e, 'hit', t.target, c => c.id === t.target .id));
  if (t.target && t.passes(roll)) run(offers(e, 'allyHit', t.target, c => c.side === t.target .side && c.id !== t.target .id));
  return roll;
}

function damage(e           , dealer                                , target           , total        , hit       )         {
  const from = typeof dealer === 'string' ? e.combatants.find(c => c.id === dealer) : dealer;
  if (!present(e, target.id)) return 0;
  const list = [
    ...(from ? offers(e, 'foeSucceeds', from, c => c.side !== from.side).filter(o => (o.react.on ?? ['damage']).includes('damage')) : []),
    ...(hit ? offers(e, 'hit', target, c => c.id === target.id) : []),
    ...(hit ? offers(e, 'allyHit', target, c => c.side === target.side && c.id !== target.id) : []),
  ];
  let off = 0;
  for (const o of list) {
    const { reactor: c, react: r } = o;
    // `take` on a hit is for the roll that hit; only foeSucceeds, which can be a damage roll itself, takes off damage.
    const change = r.does.less ?? (r.when === 'foeSucceeds' ? r.does.take : undefined);
    if (!change || total - off <= 0) continue;
    if (r.types && !hit?.types.some(t => r.types .includes(t))) continue;
    const cost = purse(e, c, r);
    if (!cost) continue;
    // Kept for a blow worth a tenth of their health, as Uncanny Dodge is.
    const left = total - off, wise = left >= target.hp || left * 10 >= target.maxHp;
    if (!takes(e, c, r.name, wise, `${from?.name ?? 'Something'} rolls ${left} damage on ${target.name}`,
      `${r.name}: ${change.half ? '' : '−'}${written(change)} damage (${cost.left})`, r.name, o.about)) continue;
    cost.pay();
    const n = change.half ? Math.ceil(left / 2) : Math.min(left, rolled(e, change));
    off += n;
    note(e, c, `  ${c.name} uses ${r.name}: ${n} less damage to ${target.name}.`, target);
    // Nothing left of it: it can go on to somebody else once the blow is told.
    if (hit && r.when.endsWith('it')) e.answered = { by: c.id, react: r.name, on: target.id };
    if (r.back && hit && off >= total) e.caught = { by: c.id, react: r.name, ranged: hit.ranged, type: hit.types[0] };
  }
  return off;
}

/** The fight, sat down where the dice can find it. */
export const tableFor = (e           )        => ({
  get rng() { return e.rng; },
  get turn() { return `${e.round}:${e.turn.id}`; },
  test: (who, roll, t) => test(e, who, roll, t),
  damage: (dealer, target, total, hit) => damage(e, dealer, target, total, hit),
});
