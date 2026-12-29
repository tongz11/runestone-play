// The Hide action (D128). Out of every enemy's sight, a Dexterity (Stealth)
// check against DC 15 makes somebody Invisible until they attack, cast a spell
// out loud, or are found. Being found is each enemy's passive Perception
// against what was rolled, at the start of its turn, once nothing much stands
// between the two.
import { abilityCheckBonus } from '../combatant.js?v=my86dnuv';
import * as C from '../conditions.js?v=my86dnuv';
import { atTable } from '../reacts.js?v=my86dnuv';
                                             
                                                 
import { checkRoll, quickThinking } from './checks.js?v=my86dnuv';
import { without } from './walls.js?v=my86dnuv';
import { living, say } from './shared.js?v=my86dnuv';
import { coverFor, smokeBetween } from './targeting.js?v=my86dnuv';

export const HIDE_DC = 15;
const HIDDEN = 'Hide';

export const isHidden = (c           )          => c.conditions.some(x => x.spell === HIDDEN);

/** Whether this enemy has a clear enough look at somebody that they could not be hiding from it. */
const looksAt = (now           , foe           , c           , e            = { ...now, ...without(now, o => Boolean(o.clear)) })          =>
  Boolean(foe.position && c.position) && C.canAct(foe) && !C.has(foe, 'blinded')
  && !['three-quarters', 'total'].includes(coverFor(e, foe, c)) && !smokeBetween(e, foe, c);

/** Who sees them too well for hiding, or null when nobody does. */
export const watcherOf = (e           , c           )                   =>
  living(e).find(x => x.side !== c.side && looksAt(e, x, c)) ?? null;

export function hideProblem(e           , c           )                {
  if (C.has(c, 'invisible')) return 'already hidden';
  return watcherOf(e, c) ? 'an enemy can see you' : null;
}

export function doHide(e           , c           )       {
  let r = quickThinking(e, c, checkRoll(e, c, 'dex', 'stealth'), HIDE_DC);
  r = atTable()?.test(c, r, { kind: 'check', passes: x => x.total >= HIDE_DC, need: HIDE_DC }) ?? r;
  if (r.total < HIDE_DC) { say(e, c, 'note', `${c.name} tries to hide, and is noticed (${r.total} vs DC ${HIDE_DC}).`, { roll: r, detail: { target: c.id } }); return; }
  C.apply(c, { name: 'invisible', until: 'permanent', spell: HIDDEN, saveDc: r.total });
  say(e, c, 'note', `${c.name} hides (${r.total} vs DC ${HIDE_DC}).`, { roll: r, detail: { target: c.id } });
}

export function giveAway(e           , c           , why        )       {
  if (!isHidden(c)) return;
  c.conditions = c.conditions.filter(x => x.spell !== HIDDEN);
  say(e, c, 'note', `  ${c.name} is hidden no longer: ${why}.`, { detail: { target: c.id } });
}

/** At the start of a creature's turn: whoever it can now see, and is sharp enough to notice. */
export function lookAbout(e           , foe           )       {
  const sharp = 10 + abilityCheckBonus(foe, 'wis', 'perception');
  for (const c of living(e)) {
    const dc = c.conditions.find(x => x.spell === HIDDEN)?.saveDc;
    if (c.side !== foe.side && dc !== undefined && sharp >= dc && looksAt(e, foe, c)) giveAway(e, c, `${foe.name} has seen them`);
  }
}

/** A Thief's Supreme Sneak keeps them hidden through an attack, if the turn ends behind something. */
export const quietKey = (c           )         => `quiet/${c.id}`;
export function settleQuiet(e           , c           )       {
  if (e.turn.fired?.includes(quietKey(c)) && watcherOf(e, c)) giveAway(e, c, 'nothing to hide behind');
}
