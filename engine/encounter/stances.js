// What somebody chooses as they attack (D129): Reckless Attack, and the Brutal Strikes
// that go with it. The pack says what each does (`AttackChoice`, traits.ts), and the names
// chosen travel with the attack where a Cunning Strike's do.
//
// `attackOptions` asks here before the choice is made, so that the odds shown, the
// computer's sums and the roll are one answer.
                                          
import { bestType } from '../effects.js?v=my827y9r';
import { holds, under } from '../traits.js?v=my827y9r';
                                                 
                                                                  
                                                 
import { give } from './effects.js?v=my827y9r';
import { say, stride } from './shared.js?v=my827y9r';
import { landingProblem } from './strikes.js?v=my827y9r';
import { thrown } from './triggers.js?v=my827y9r';

const blowKey = (c           , x              )         => `${x.of}/${c.id}`;

/** Why this cannot be chosen for this attack, whatever the dice are doing, or null. `also` is what else is chosen. */
export function choiceProblem(e           , c           , p               , x              , also                 = [])                {
  if (e.turn.id !== c.id) return 'only on your own turn';
  if (under(c, x.name)) return 'on already';
  if (x.ability && p.ability !== x.ability) return 'needs a Strength attack';
  if (x.first && e.turn.rolled) return 'only with your first attack';
  const barred = landingProblem(e, c, p, x);
  if (barred) return barred;
  if (x.with && !under(c, x.with) && !also.some(o => o.name === x.with && !choiceProblem(e, c, p, o))) return `goes with ${x.with}`;
  if (x.dice && e.turn.fired?.includes(blowKey(c, x))) return 'once a turn';
  return null;
}

/** For the card: why each choice is off for this attack, and every set of them that is not. */
export function choiceSets(e           , c           , p               )                                                          {
  const off                         = {}, all = c.choices ?? [], sets                   = [];
  for (const x of all) {
    const why = p.magic ? 'not with a spell' : choiceProblem(e, c, p, x, all);
    if (why) { off[x.name] = why; continue; }
    const first = x.with && !under(c, x.with) ? all.filter(o => o.name === x.with) : [];
    sets.push([...first, x]);
  }
  return { off, sets };
}

const usable = (e           , c           , p               )                 =>
  (p.chosen ?? []).filter(x => !choiceProblem(e, c, p, x, p.chosen));

/** What was chosen for a hit to do besides, if it may still be done. */
export const landingsOf = (e           , c           , p               )                 =>
  (p.chosen?.some(x => x.lands) ? usable(e, c, p).filter(x => x.lands) : []);

const boonOf = (c           , x              )       => ({ spell: x.name, source: c.id, appliesTo: [], gives: x.gives, brief: true });

/** The attacker as they will be once what is chosen with this attack is on them. A copy: nothing is changed. */
export function asTaken(e           , c           , p               )            {
  if (!p.chosen?.length) return c;
  const fresh = usable(e, c, p).filter(x => x.gives);
  return fresh.length ? { ...c, boons: [...(c.boons ?? []), ...fresh.map(x => boonOf(c, x))] } : c;
}

/** Puts on what was chosen, just before the roll. */
export function takeUp(e           , c           , p               )       {
  if (!p.chosen?.length) return;
  for (const x of usable(e, c, p)) if (x.gives) {
    give(e, c, boonOf(c, x));
    say(e, c, 'note', `${c.name}: ${x.name}.`, { detail: { target: c.id, stance: x.name } });
  }
}

/** The blow that gives up its Advantage for more harm, if one was chosen and the roll allows it. */
export const blowOf = (e           , c           , p               , disadvantage         )                      =>
  (disadvantage || !p.chosen?.length ? null : usable(e, c, p).find(x => x.dice) ?? null);

export const blowDice = (c           , p               , x              )        =>
  ({ name: x.name, key: blowKey(c, x), ...x.dice , bonus: 0, type: p.damage[0].type });

/** It is one roll a turn, hit or miss. */
export function blowSpent(e           , c           , x              )       {
  e.turn.fired = [...(e.turn.fired ?? []), blowKey(c, x)];
}

/** What such a blow does once it lands, besides the dice. */
export function playBlow(e           , c           , t           , x              )       {
  if (x.push && c.position && t.position && t.hp > 0) {
    const { moved, fell } = thrown(e, c, c.position, t, x.push);
    say(e, c, 'note', moved ? `  ${x.name}: ${t.name} is driven back ${moved} feet${fell ? ' and over the edge' : ''}.` : `  ${x.name}: there is no room behind ${t.name}.`, { detail: { target: t.id, shoved: moved } });
  }
  if (x.stride) stride(e, c, 'presses on');
  if (x.slow && t.hp > 0) {
    // One at a time on anybody, whoever dealt it: `give` takes the last one off.
    give(e, t, { spell: x.name, source: c.id, appliesTo: [], gives: { speed: -x.slow }, untilSource: true });
    say(e, c, 'note', `  ${x.name}: ${t.name} is slower by ${x.slow} feet.`, { detail: { target: t.id } });
  }
}

/** Dice a feature adds to the first hit of a turn: Frenzy, Colossus Slayer. `c` is the attacker with this attack's choices on. */
export const firstHits = (e           , c           , target           , p               )          =>
  (!p.damage.length || p.magic ? [] : (c.traits ?? []).flatMap(t => {
    if (t.firstHit?.arm && !p.kinds?.includes(t.firstHit.arm)) return [];
    const key = `${t.name}/${c.id}`;
    if (!t.firstHit || (t.firstHit.melee !== undefined && t.firstHit.melee !== (p.attackType === 'melee')) || (e.turn.id !== c.id && !t.firstHit.anyTurn) || (t.firstHit.ability && p.ability !== t.firstHit.ability)) return [];
    if ((t.firstHit.wounded && target.hp >= target.maxHp) || (t.firstHit.bonded && !p.bonded) || (!t.firstHit.every && e.turn.fired?.includes(key)) || !holds(c, t)) return [];
    return [{ name: t.name, key, count: t.firstHit.count, die: t.firstHit.die, bonus: t.firstHit.plus ?? 0, type: t.firstHit.types ? bestType(t.firstHit.types, target) : p.damage[0].type }];
  }));
