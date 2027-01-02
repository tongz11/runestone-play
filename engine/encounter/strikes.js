// Unarmed Strikes made with a Bonus Action (D129): a Monk's own, and Flurry of Blows. The
// first one pays, each has its own target, and the rest can wait until after a step or
// another attack. The pack says how many and from which pool (`Strikes`, traits.ts).
//
// Also what a choice made with an attack does once it lands (`Landing`): Stunning Strike,
// and what a flurry does to whoever it hits.
import * as C from '../conditions.js?v=mye1qhee';
import { spendCharm } from '../magic.js?v=mye1qhee';
                                         
import { rollSave, saveFailChance } from '../saves.js?v=mye1qhee';
import { meets } from '../traits.js?v=mye1qhee';
                                                          
                                                            
                                                 
import { give } from './effects.js?v=mye1qhee';
import { SIZE_ORDER } from './shove.js?v=mye1qhee';
import { sneakKey } from './targeting.js?v=mye1qhee';
import { armLength } from '../effects.js?v=mye1qhee';
import { creatureDistance } from '../grid.js?v=mye1qhee';
import { playPower } from './spellcasting.js?v=mye1qhee';
import { canReachInMelee } from './targeting.js?v=mye1qhee';
import { hurt } from './sure.js?v=mye1qhee';
import { living, say, tellAgain } from './shared.js?v=mye1qhee';
import { setOff, thrown } from './triggers.js?v=mye1qhee';

/** The count of uses several powers share, by its name. */
export const poolOf = (c           , pool        )                    => Object.values(c.charms ?? {}).find(x => x.pool === pool);
const holdsOf = (c           , pool        )         => poolOf(c, pool)?.left ?? 0;

/** Strikes of this kind already paid for and not made yet. */
export const strikesLeft = (e           , c           , name        )         =>
  (e.turn.id === c.id && e.turn.flurry?.by === name ? e.turn.flurry.left : 0);

/** Why another strike of this kind cannot be made now, or null. */
export function strikeProblem(e           , c           , x         )                {
  if (e.turn.id !== c.id) return 'only on your own turn';
  if (strikesLeft(e, c, x.name)) return null;
  if (!meets(c, x.needs)) return 'not with armor or a shield';
  if (e.turn.bonusUsed) return 'Bonus Action used';
  return x.pool && holdsOf(c, x.pool) < (x.cost ?? 1) ? `no ${x.pool} left` : null;
}

/** The kinds they could make one of now, those begun first. */
export const strikesNow = (e           , c           )            =>
  (c.strikes ?? []).filter(x => !strikeProblem(e, c, x)).sort((a, b) => strikesLeft(e, c, b.name) - strikesLeft(e, c, a.name));

/** Pays for one, or takes the next of those paid for. False, and said, if it cannot be made. */
export function payStrike(e           , c           , name        )          {
  const x = c.strikes?.find(s => s.name === name), why = x ? strikeProblem(e, c, x) : 'not known';
  if (!x || why) { say(e, c, 'note', `${c.name} cannot use ${name}: ${why}.`); return false; }
  if (!strikesLeft(e, c, name)) {
    e.turn.bonusUsed = true;
    e.turn.flurry = { by: name, left: x.count };
    if (x.pool) {
      spendCharm(c, poolOf(c, x.pool) , x.cost ?? 1);
      say(e, c, 'note', `${c.name}: ${name} (${holdsOf(c, x.pool)} ${x.pool} left).`, { detail: { target: c.id } });
    }
  }
  e.turn.flurry .left--;
  return true;
}

// ------------------------------------------------------------- what a hit does besides

const landDc = (c           , x              )         => 8 + c.mods[x.lands .dc ] + c.proficiencyBonus;
export const landKey = (c           , x              )         => `${x.shares ?? x.name}/${c.id}`;

/** Why this one cannot be chosen for this attack, or null. */
export function landingProblem(e           , c           , p               , x              )                {
  if (x.by && p.by !== x.by) return `only with ${x.by}`;
  if (x.martial && !p.martial) return 'needs a Monk weapon or an Unarmed Strike';
  if (x.unarmed && !p.unarmed) return 'needs an Unarmed Strike';
  if (x.shield && !c.shielded) return 'needs a shield';
  if (x.melee && p.attackType === 'ranged') return 'needs a melee weapon';
  if (x.moved && (e.turn.moved ?? 0) < x.moved) return `after moving ${x.moved} ft`;
  if (x.bonus && e.turn.bonusUsed) return 'Bonus Action used';
  if (x.sneak && (!p.sneaky || (c.features?.sneak ?? 0) < x.sneak || e.turn.fired?.includes(sneakKey(c)))) return 'needs a Sneak Attack';
  if (x.once && e.turn.fired?.includes(landKey(c, x))) return 'once a turn';
  if (!x.pool) return null;
  // The first of a flurry still has to be paid for out of the same pool.
  const by = p.by && c.strikes?.find(s => s.name === p.by), due = by && by.pool === x.pool && e.turn.flurry?.by !== p.by ? by.cost ?? 1 : 0;
  return holdsOf(c, x.pool) < (x.cost ?? 1) + due ? `no ${x.pool} left` : null;
}

/** How likely it is to take hold of somebody who is hit, for the card and the computer. */
export function landingChance(c           , t           , x              )         {
  const it = x.lands ;
  if (it.condition && t.defenses.conditionImmunities.includes(it.condition)) return 0;
  return it.save ? saveFailChance(t, it.save, landDc(c, x), 0, it.condition ? [it.condition] : []) : 1;
}

/** Carries out what was chosen, the blow having landed. Paid for here, so a miss costs nothing. */
export function playLandings(e           , c           , t           , chosen                )       {
  for (const x of chosen) {
    if (t.hp <= 0 && !x.lands .around) continue;
    if (x.pool) spendCharm(c, poolOf(c, x.pool) , x.cost ?? 1);
    if (x.bonus) e.turn.bonusUsed = true;
    if (x.once) e.turn.fired = [...(e.turn.fired ?? []), landKey(c, x)];
    const paid = x.pool ? `, ${holdsOf(c, x.pool)} ${x.pool} left` : '';
    for (const on of caughtIn(e, c, t, x)) landOn(e, c, on, x, paid);
    const friend = x.lands .calls && living(e).filter(f => f.side === c.side && f.id !== c.id && f.position && C.canAct(f) && !e.reactionsUsed.has(f.id)).sort((a, b) => creatureDistance(c, a, e.map) - creatureDistance(c, b, e.map))[0];
    if (friend) playPower(e, c, friend, x.lands .calls );
  }
  // What follows from having used it, whether or not it was withstood.
  for (const x of chosen) if (t.hp > 0) setOff(e, c, 'used', { used: x.name, other: t });
}

/** Whoever a landing is for: the one who was hit, and those it reaches besides. */
function caughtIn(e           , c           , t           , x              )              {
  const a = x.lands .around, self = t.hp > 0 && !a?.others ? [t] : [];
  if (!a) return self;
  const by = a.of === 'you' ? c : t;
  const near = living(e).filter(o => o.side !== c.side && o.id !== t.id && o.position && creatureDistance(by, o, e.map) <= a.feet && (!a.one || canReachInMelee(c, o, armLength(c), e.map))).sort((p, q) => p.hp - q.hp);
  return [...self, ...(a.one ? near.slice(0, 1) : near)];
}

/** What one of them gets: the harm, the save, and whatever comes of failing it. */
function landOn(e           , c           , t           , x              , paid        )       {
    const it = x.lands , detail = { target: t.id, stance: x.name };
    // Its own dice are part of the hit, saved against or not.
    const harm = ()       => { if (it.dice) hurt(e, c, t, x.name, [{ count: it.dice.count, die: it.dice.die, bonus: it.dice.plus ?? 0, type: it.dice.type }]); };
    if (!it.failed) harm();
    if (t.hp <= 0) return;
    if (it.save) {
      const dc = landDc(c, x), r = rollSave(e.rng, t, it.save, dc, [], !x.pool, it.condition ? [it.condition] : []);
      tellAgain(e, t, r);
      let made = r.success;
      if (!made && t.legendaryResistances) {
        t.legendaryResistances--;
        made = true;
        say(e, t, 'note', `  ${t.name} spends a Legendary Resistance to succeed instead (${t.legendaryResistances} left).`, { detail });
      }
      say(e, c, 'note', `  ${x.name}: ${t.name} ${made ? 'withstands it' : 'fails the save'} (${r.automatic ? 'auto-fail' : r.roll.total} vs DC ${dc}${paid}).`,
        { roll: r.automatic ? undefined : r.roll, detail });
      if (made) {
        const less = it.onSave;
        if (less) {
          give(e, t, { spell: x.name, source: c.id, appliesTo: [], gives: structuredClone(less.gives), untilSource: true });
          // A boon of its own: it is gone after one attack, and the other is not.
          if (less.opening) give(e, t, { spell: `${x.name}: opening`, source: c.id, appliesTo: [], gives: { attacked: 'advantage' }, untilSource: true, onceOn: true });
        }
        return;
      }
    }
    if (it.failed) { harm(); if (t.hp <= 0) return; }
    // To the start of their next turn, of the attacker's, or to the end of that one: this turn's end is not it.
    const lasts = it.until === 'saved' ? { turns: 10, save: { at: 'end'         , ability: it.save , dc: landDc(c, x) } } : it.until === 'yourStart' ? { untilSource: true          } : it.until === 'yourEnd' ? { sourceTurns: e.turn.id === c.id ? 2 : 1 } : { brief: true          };
    if (it.condition) {
      const stays = !it.until;
      if (C.apply(t, { name: it.condition, source: c.id, until: 'permanent', ...(stays ? {} : { spell: x.name }), ...(it.wakes ? { wakes: true          } : {}) })) {
        if (!stays) give(e, t, { spell: x.name, source: c.id, appliesTo: [], holds: it.condition, ...lasts });
        say(e, c, 'note', `  ${t.name} is ${C.titleOf(it.condition)}.`, { detail });
      } else say(e, c, 'note', `  ${t.name} cannot be ${C.titleOf(it.condition)}${C.has(t, it.condition) ? ' twice' : ''}.`, { detail });
    }
    if (it.sap) { e.turnFlags.mastery.sap.set(t.id, { by: c.id, round: e.round }); say(e, c, 'note', `  ${t.name} has Disadvantage on its next attack roll.`, { detail }); }
    if (it.gives && it.until === 'saved' && it.condition) {
      const b = t.boons?.find(y => y.spell === x.name && y.source === c.id);
      if (b) b.gives = structuredClone(it.gives);
    } else if (it.gives) {
      give(e, t, { spell: x.name, source: c.id, appliesTo: [], gives: structuredClone(it.gives), ...lasts });
      say(e, c, 'note', `  ${x.name}: ${t.name}, until ${it.until === 'yourEnd' ? `the end of ${c.name}'s` : it.until === 'yourStart' ? `${c.name}'s` : 'its'} next turn.`, { detail });
    }
    if (it.push && it.fits && SIZE_ORDER.indexOf(t.size) > SIZE_ORDER.indexOf(c.size) + 1) say(e, c, 'note', `  ${t.name} is too big to shift.`, { detail });
    else if (it.push && t.hp > 0 && c.position && t.position) {
      const { moved, fell } = thrown(e, c, c.position, t, it.push);
      say(e, c, 'note', moved ? `  ${t.name} is ${it.push < 0 ? 'dragged' : 'driven back'} ${moved} feet${fell ? ' and over the edge' : ''}.` : `  There is no room behind ${t.name}.`, { detail: { ...detail, shoved: moved } });
    }
}
