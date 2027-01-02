// Dice held and reactions that change a roll (D129). Each is offered only when it
// could change the result: a hero's player is asked (reaction-policy.ts), and an
// enemy, or a hero left to itself, takes it by a simple rule.
import { rethrow, rollD20 } from '../dice.js?v=mye1qhee';
import * as C from '../conditions.js?v=mye1qhee';
import { givesAny } from '../effects.js?v=mye1qhee';
import { charmOf, spendCharm } from '../magic.js?v=mye1qhee';
                                         
                                                                            
import { creatureDistance, bodySees } from '../grid.js?v=mye1qhee';
                                       
import { holds, under } from '../traits.js?v=mye1qhee';
import { lowestSlotFor, spendSlot } from '../spells.js?v=mye1qhee';
                                                                   
                                                 
import { consultReactionPolicy } from './reaction-policy.js?v=mye1qhee';
import { smokeBetween } from './targeting.js?v=mye1qhee';
import { living, say } from './shared.js?v=mye1qhee';
import { swayed, turnAside } from './aside.js?v=mye1qhee';
import { playPower } from './spellcasting.js?v=mye1qhee';
import { hurt } from './sure.js?v=mye1qhee';

const most = (c        )         => (c.count ?? 1) * (c.die ?? 0) + (c.flat ?? 0);
const usual = (c        )         => Math.ceil((c.count ?? 1) * (c.die ? (c.die + 1) / 2 : 0) + (c.flat ?? 0));
const written = (c        )         => (c.half ? 'half the' : c.perSlot ? `${c.perSlot} for each level of the slot in` : c.die ? `${(c.count ?? 1) > 1 ? c.count : ''}d${c.die}${c.flat ? `+${c.flat}` : ''}` : `${c.flat}`);
const shifted = (r            , source        , value        )             =>
  ({ ...r, modifiers: [...r.modifiers, { source, value }], total: r.total + value });
/** The roll as it would be with this on the d20. */
const landed = (r            , natural        )             =>
  ({ ...r, kept: [natural], total: r.total - r.kept[0] + natural, critical: natural === 20, fumble: natural === 1 });
const rolled = (e           , c        )         => (c.die ? Array.from({ length: c.count ?? 1 }, () => e.rng.roll(c.die )).reduce((a, b) => a + b, 0) : 0) + (c.flat ?? 0);
const present = (e           , id        )          => e.combatants.some(c => c.id === id);

/** What pays for it, if it can be paid now. */
export function purse(e           , c           , r       )                                                         {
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
    slot: slot ?? 0,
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
export const takes = (e           , c           , name        , wise         , head        , ask        , yes        , source           )          =>
  takesTo(e, c, name, wise, head, ask, yes, source) !== null;

/** The same for what takes them somewhere: which of `cells`, the best of them first, or null for no. */
export function takesTo(e           , c           , name        , wise         , head        , ask        , yes        , source           , cells           )                {
  const best = cells?.[0] ?? 0;
  if (c.side !== 'party' || !e.reactionPolicy) return wise ? best : null;
  const said = consultReactionPolicy(e.reactionPolicy, {
    kind: 'feature', reactorId: c.id, reactorName: c.name, sourceId: source.id, sourceName: source.name,
    head, ask, yes, no: 'Leave it', name, wise, ...(cells ? { cells } : {}),
    // One step can ask the same creature twice; the dice make each asking its own.
    key: `${c.id}:${name}:${e.log.length}:${e.rng.save()}`,
  });
  if (said === 'decline') return null;
  const at = Number(said.slice(3));
  return said !== 'cast' && cells?.includes(at) ? at : best;
}

const note = (e           , c           , text        , target           )       =>
  say(e, c, 'note', text, { detail: { target: target.id, react: true } });

                 
                     
               
                                                                              
                   
 

/** Everybody's reactions of one kind, about one creature. */
function offers(e           , when               , about           , who                           )          {
  return e.combatants.filter(c => c.reacts && c.hp > 0 && who(c))
    .flatMap(c => c.reacts .filter(r => r.when === when && (r.while ?? []).every(name => under(c, name)) && reaches(e, c, about, r)).map(react => ({ reactor: c, react, about })));
}

/** One reaction on a d20 test, if it could turn it. */
function onTest(e           , o       , roll            , t      , head        , whoRolls           )             {
  const { reactor: c, react: r } = o, { add, take, again } = r.does, passed = t.passes(roll);
  // Countercharm and the like: only a save that would put one of these on.
  if (r.against && !t.against?.some(x => r.against .includes(x))) return roll;
  if (r.bloody && o.about.hp * 2 > o.about.maxHp) return roll;
  // Hit themselves, it is whoever hit them that has to be near or in view.
  if (r.when === 'hit' && !reaches(e, c, whoRolls, r)) return roll;
  if (r.saves && !(t.ability && r.saves.includes(t.ability))) return roll;
  if (r.melee && !t.melee) return roll;
  if (r.holds && !c.actions.some(a => a.attacks?.some(p => p.kinds?.includes(r.holds )))) return roll;
  let wise = true, what        ;
  if (r.does.turn) {
    const { save } = r.does.turn, dc = r.does.turn.dc === 'spell' ? c.spellSaveDc ?? 10 : r.does.turn.dc, cost = t.target ? purse(e, c, r) : null, chance = cost ? swayed(c, whoRolls, save, dc) : 0;
    if (!cost || !takes(e, c, r.name, chance >= 0.35, head, `${r.name}: ${Math.round(chance * 100)}% to turn it onto somebody else (${cost.left})`, r.name, whoRolls)) return roll;
    cost.pay();
    return turnAside(e, c, whoRolls, r.name, save, dc, roll) ? { ...roll, critical: false, fumble: true } : roll;
  }
  if (again) {
    // The best a new die can do for them, or the worst it can do to the other side.
    if (t.passes(shifted(landed(roll, passed ? 1 : 20), r.name, r.plus ?? 0)) === passed) return roll;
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
    if (r.plus) out = shifted(out, r.name, r.plus);
    note(e, c, `  ${c.name}: ${t.kind === 'attack' && r.when.endsWith('it') ? 'the attack is rolled' : `${o.about === c ? '' : `${o.about.name} `}rolls`} again (${r.name}): ${roll.total} becomes ${out.total}.`, o.about);
  } else {
    const n = (passed ? -1 : 1) * rolled(e, (passed ? take : add) );
    if (r.parries) c.boons = [...(c.boons ?? []).filter(b => b.spell !== r.name), { spell: r.name, source: c.id, appliesTo: [], gives: { parries: -n }, untilSource: true }];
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

/** A die that can also be spent on Armor Class, with a Reaction. */
function onGuard(e           , c           , by           , roll            , t      , head        )             {
  const boon = c.boons?.find(b => b.held?.war), die = boon?.held .die ?? 0;
  if (!boon || roll.critical || e.reactionsUsed.has(c.id) || !C.canAct(c) || givesAny(c, 'noReactions') || t.passes(shifted(roll, boon.spell, -die))) return roll;
  let need = 1;
  while (t.passes(shifted(roll, boon.spell, -need))) need++;
  if (!takes(e, c, boon.spell, need <= usual({ die }), head, `Add your d${die} (${boon.spell}) to your Armor Class? Needs ${need}+ (your Reaction)`, `Add d${die}`, by)) return roll;
  e.reactionsUsed.add(c.id);
  c.boons = c.boons .filter(b => b !== boon);
  const n = e.rng.roll(die), out = shifted(roll, `${boon.spell} on AC`, -n);
  note(e, c, `  ${c.name} adds ${n} to their Armor Class (${boon.spell})${t.passes(out) ? ', and it is not enough' : ''}.`, c);
  return out;
}

/** Or on the damage of a hit of their own: where it would bring them down, or nobody is asked. */
export function warDie(e           , c           , target           , crit         )       {
  const boon = c.boons?.find(b => b.held?.war), die = boon?.held .die ?? 0;
  if (!boon || target.hp <= 0 || target.side === c.side || (target.hp > die && !crit)) return;
  if (!takes(e, c, boon.spell, target.hp <= die, `${c.name} hits ${target.name}, who has ${target.hp} hit points left`, `Add your d${die} (${boon.spell}) to the damage?`, `Add d${die}`, target)) return;
  c.boons = c.boons .filter(b => b !== boon);
  hurt(e, c, target, boon.spell, [{ count: 1, die, bonus: 0, type: 'force' }]);
}

function test(e           , who           , roll            , t      )             {
  // Somebody swinging at a barrel or a rope has nobody against them.
  if (t.target && !present(e, t.target.id)) return roll;
  const line = (r            )         => {
    if (t.kind === 'attack') return `${who.name} ${t.passes(r) ? 'hits' : 'misses'} ${t.target .name} (${r.total} vs AC ${t.need})`;
    return `${who.name} ${t.passes(r) ? 'makes' : 'fails'} a ${t.kind === 'save' ? 'save' : 'check'} (${r.total} vs DC ${t.need})`;
  };
  const run = (list         )       => { for (const o of list) roll = onTest(e, o, roll, t, line(roll), who); };
  const mine = (c           )          => c.id === who.id;

  roll = heldDie(e, who, roll, t, line(roll));
  if (t.kind === 'save') {
    if (!t.passes(roll)) run(offers(e, 'saveFailed', who, mine).filter(o => (o.react.on ?? ['save']).includes('save')));
    if (!t.passes(roll)) run(offers(e, 'allySaveFailed', who, c => c.side === who.side && !mine(c)));
    return roll;
  }
  if (t.kind === 'check' && !t.passes(roll)) run(offers(e, 'saveFailed', who, mine).filter(o => o.react.checks));
  if (t.kind === 'attack' && !t.passes(roll)) run(offers(e, 'missed', who, mine));
  if (t.kind === 'attack' && !t.passes(roll)) run(offers(e, 'allyMissed', who, c => c.side === who.side && !mine(c)));
  const rolls = t.kind;
  if (t.passes(roll)) run(offers(e, 'foeSucceeds', who, c => c.side !== who.side).filter(o => (o.react.on ?? [rolls]).includes(rolls)));
  if (t.target && t.passes(roll)) roll = onGuard(e, t.target, who, roll, t, line(roll));
  if (t.target && t.passes(roll)) run(offers(e, 'hit', t.target, c => c.id === t.target .id));
  if (t.target && t.passes(roll)) run(offers(e, 'allyHit', t.target, c => c.side === t.target .side && c.id !== t.target .id));
  return roll;
}

/** What comes off by itself, for nothing (`Trait.absorbs`): a die off a spell's harm, or so much off the blows heavy armour turns. */
function soaked(e           , c           , total        , hit       )         {
  let off = 0;
  for (const t of c.traits ?? []) {
    const it = t.absorbs, key = `absorbs/${t.name}/${c.id}`;
    if (!it || !holds(c, t) || (it.once && e.turn.fired?.includes(key))) continue;
    if (it.magic && !(hit ? hit.magic : e.casting && !e.casting.art)) continue;
    if (it.types && !hit) continue;
    const open = Math.min(total - off, it.types ? hit .parts?.filter(p => it.types .includes(p.type         )).reduce((n, p) => n + p.amount, 0) ?? 0 : total);
    if (open <= 0) continue;
    const n = Math.min(open, (it.die ? e.rng.roll(it.die) : 0) + (it.pb ? c.proficiencyBonus : 0));
    if (it.once) e.turn.fired = [...(e.turn.fired ?? []), key];
    off += n;
    note(e, c, `  ${t.name}: ${n} less damage to ${c.name}.`, c);
  }
  return off;
}

function damage(e           , dealer                                , target           , total        , hit       )         {
  const from = typeof dealer === 'string' ? e.combatants.find(c => c.id === dealer) : dealer;
  if (!present(e, target.id)) return 0;
  const list = [
    ...(from ? offers(e, 'foeSucceeds', from, c => c.side !== from.side).filter(o => (o.react.on ?? ['damage']).includes('damage')) : []),
    ...(hit ? offers(e, 'hit', target, c => c.id === target.id) : []),
    ...(hit ? offers(e, 'allyHit', target, c => c.side === target.side && c.id !== target.id) : []),
  ];
  let off = soaked(e, target, total, hit);
  for (const o of list) {
    const { reactor: c, react: r } = o;
    // `take` on a hit is for the roll that hit; only foeSucceeds, which can be a damage roll itself, takes off damage.
    const change = r.does.less ?? (r.when === 'foeSucceeds' ? r.does.take : undefined);
    if (!change || total - off <= 0) continue;
    if (r.bloody && target.hp * 2 > target.maxHp) continue;
    if (r.when === 'hit' && from && !reaches(e, c, from, r)) continue;
    if (r.types && !hit?.types.some(t => r.types .includes(t))) continue;
    const cost = purse(e, c, r);
    if (!cost) continue;
    // Kept for a blow worth a tenth of their health, as Uncanny Dodge is.
    const left = total - off, wise = left >= target.hp || left * 10 >= target.maxHp;
    if (!takes(e, c, r.name, wise, `${from?.name ?? 'Something'} rolls ${left} damage on ${target.name}`,
      `${r.name}: ${change.half ? '' : '−'}${written(change)} damage (${cost.left})`, r.name, o.about)) continue;
    cost.pay();
    const n = change.half ? Math.ceil(left / 2) : Math.min(left, change.perSlot ? change.perSlot * cost.slot : rolled(e, change));
    off += n;
    note(e, c, `  ${c.name} uses ${r.name}: ${n} less damage to ${target.name}.`, target);
    if (r.then) playPower(e, c, target, r.then);
    // Nothing left of it: it can go on to somebody else once the blow is told.
    if (hit && r.when.endsWith('it')) e.answered = { by: c.id, react: r.name, on: target.id };
    if (r.back && hit && off >= total) e.caught = { by: c.id, react: r.name, ranged: hit.ranged, type: hit.types[0] };
  }
  // What a healing left round them takes some of it, for a Reaction of whoever healed them.
  for (const b of hit ? (target.boons ?? []).filter(x => x.wrap) : []) {
    const by = e.combatants.find(c => c.id === b.source), left = total - off;
    if (!by || by.hp <= 0 || left <= 0 || e.reactionsUsed.has(by.id) || !C.canAct(by) || givesAny(by, 'noReactions')) continue;
    if (!takes(e, by, b.spell, left >= target.hp || b.wrap  >= 4, `${from?.name ?? 'Something'} rolls ${left} damage on ${target.name}`, `${b.spell}: −${b.wrap} damage (your Reaction)`, b.spell, target)) continue;
    e.reactionsUsed.add(by.id);
    target.boons = target.boons .filter(x => x !== b);
    const n = Math.min(left, b.wrap );
    off += n;
    note(e, by, `  ${b.spell}: ${n} less damage to ${target.name}.`, target);
  }
  return off;
}

/** The chance that this roll comes off, with one die or two. */
const comesOff = (t       , mode          )         => {
  const one = Math.min(0.95, Math.max(t.kind === 'attack' ? 0.05 : 0, (21 - t.need + t.bonus) / 20));
  return mode === 'advantage' ? 1 - (1 - one) ** 2 : mode === 'disadvantage' ? one ** 2 : one;
};
const leant = (mode          , lean                                       )           =>
  (lean === 'even' ? 'normal' : mode === 'normal' ? lean : mode === lean ? mode : 'normal');

/** d20s rolled ahead of a fight, if they have that and have slept since they last did. */
export function foretell(e           , c           )       {
  if (!c.features?.foretells || c.foretold) return;
  c.foretold = Array.from({ length: c.features.foretells }, () => e.rng.roll(20));
  say(e, c, 'note', `${c.name} has foreseen ${c.foretold.join(' and ')}.`);
}

/** Before a d20 test: who would change how it is rolled, or already knows what it will be. */
function before(e           , who           , t       )                                       {
  let mode = t.mode;
  if (!present(e, who.id) || (t.target && !present(e, t.target.id))) return { mode };
  const what = t.kind === 'attack' ? `${who.name} attacks ${t.target .name}` : `${who.name} has to make a save`;
  const odds = (m          )         => `${Math.round(comesOff(t, m) * 100)}%`;
  for (const c of living(e)) {
    if (!c.position || (!c.reacts && !c.foretold?.length)) continue;
    const mine = c.side === who.side, sign = mine ? 1 : -1;
    for (const r of c.reacts ?? []) {
      if (r.when !== 'before' || (r.on && !(r.on            ).includes(t.kind)) || !(r.while ?? []).every(name => under(c, name))) continue;
      if (r.whose === 'atFriend' ? !(t.target && t.target !== c && t.target.side === c.side && !mine) : r.whose === 'own' ? c !== who : r.whose !== 'anybody' && (r.whose === 'friend') !== mine) continue;
      if (r.shield && !c.shielded) continue;
      if (!reaches(e, c, r.whose === 'atFriend' ? t.target  : who, r)) continue;
      // Either may be given to anybody, so it is the one that helps.
      const lean = r.whose === 'anybody' && r.does.lean !== 'even' ? (mine ? 'advantage' : 'disadvantage') : r.does.lean , next = leant(mode, lean);
      const gain = sign * (comesOff(t, next) - comesOff(t, mode));
      if (next === mode || gain <= 0) continue;
      const cost = purse(e, c, r);
      if (!cost || !takes(e, c, r.name, gain >= 0.15 && !t.minor, what, `${r.name}: ${odds(mode)} becomes ${odds(next)} (${cost.left})`, r.name, who)) continue;
      cost.pay();
      mode = next;
      note(e, c, `  ${c.name} uses ${r.name}: ${next === 'normal' ? 'neither Advantage nor Disadvantage' : `${next === 'advantage' ? 'Advantage' : 'Disadvantage'}`} for ${who.name}.`, who);
      if (r.stays && t.target) t.target.boons = [...(t.target.boons ?? []).filter(b => b.spell !== r.name), { spell: r.name, source: c.id, appliesTo: [], gives: { attacked: 'disadvantage' }, untilSource: true }];
      if (r.then && t.target) playPower(e, c, t.target, r.then);
    }
    // One of the dice they have seen, where it settles the matter, and no more than one a turn.
    const key = `foretold/${c.id}`, good = (n        )          => (n + t.bonus >= t.need || (t.kind === 'attack' && n === 20)) && !(t.kind === 'attack' && n === 1);
    if (!c.foretold?.length || e.turn.fired?.includes(key)) continue;
    const die = [...c.foretold].filter(n => good(n) === mine).sort((a, b) => a - b)[mine ? 0 : c.foretold.filter(n => !good(n)).length - 1], lost = mine ? 1 - comesOff(t, mode) : comesOff(t, mode);
    if (die === undefined || lost < 0.3 || t.minor) continue;
    if (!takes(e, c, 'Foretold', lost >= 0.5, what, `Put your ${die} in place of the roll: it ${mine ? 'succeeds' : 'fails'} for certain (now ${odds(mode)})`, `Use the ${die}`, who)) continue;
    c.foretold.splice(c.foretold.indexOf(die), 1);
    e.turn.fired = [...(e.turn.fired ?? []), key];
    note(e, c, `  ${c.name} had foreseen it: the die shows ${die} for ${who.name}.`, who);
    return { mode, natural: die };
  }
  return { mode };
}

/** A Dexterity save made for half: a shield put in the way makes it nothing. */
function unharmed(e           , c           )          {
  for (const r of c.reacts ?? []) {
    if (r.when !== 'saved' || (r.shield && !c.shielded) || !present(e, c.id)) continue;
    const cost = purse(e, c, r);
    if (!cost || !takes(e, c, r.name, true, `${c.name} makes the save, for half damage`, `${r.name}: no damage at all (${cost.left})`, r.name, c)) continue;
    cost.pay();
    note(e, c, `  ${c.name} uses ${r.name}: no damage.`, c);
    return true;
  }
  return false;
}

/** The fight, sat down where the dice can find it. */
export const tableFor = (e           )        => ({
  get rng() { return e.rng; },
  get turn() { return `${e.round}:${e.turn.id}`; },
  before: (who, t) => before(e, who, t),
  mirror: (who, name, amount, type) => { if (present(e, who.id) && !e.echoing) e.mirrored = { on: who.id, name, amount, type }; },
  unharmed: who => unharmed(e, who),
  shrugged: (who, against) => { if (e.combatants.some(c => c.reacts?.some(r => r.when === 'shrugs'))) e.shrugged = [...(e.shrugged ?? []), { who: who.id, against }]; },
  test: (who, roll, t) => test(e, who, roll, t),
  damage: (dealer, target, total, hit) => damage(e, dealer, target, total, hit),
});
