// What an item does to somebody simply happens (D116). No save is rolled, so a
// plan that sets one thing up for the next does not fail on a die.
//
// Three things stand in its way, and a player can see all of them coming:
//   - a boss refuses it, by spending a Legendary Resistance. It has so many,
//     the number is on the card, and harm gets through regardless;
//   - whoever has just been Stunned (or held, or blinded...) is braced, and
//     cannot be put back in the same state before the end of their next turn;
//   - some creatures are immune.
import { applyDamage } from '../attack.js?v=mye1qhee';
import * as C from '../conditions.js?v=mye1qhee';
import { rollDamage } from '../dice.js?v=mye1qhee';
                                                                        
                                                 
import { checkConcentration, markDown, say } from './shared.js?v=mye1qhee';
import { tooBig } from './shove.js?v=mye1qhee';
import { answerHurt } from './strike-back.js?v=mye1qhee';

/** What a condition would do to somebody just now. */
export function takes(t           , name               )                                      {
  if (t.defenses.conditionImmunities.includes(name)) return 'immune';
  if (C.has(t, name)) return 'has';
  return t.braced?.[name] ? 'braced' : 'yes';
}

/**
 * Put a condition on somebody, or clear the way to move them. Returns whether
 * they can be moved: one refusal covers everything one use of an item does.
 */
export function takesHold(
  e           , c           , t           , item        ,
  what                                                                           ,
)          {
  if (t.hp <= 0) return false;
  const { condition, moves = false } = what;
  const note = (text        )       => say(e, c, 'note', `  ${item}: ${text}`, { detail: { target: t.id } });
  const can = condition ? takes(t, condition.name) : 'has';
  if (can === 'immune') note(`${t.name} cannot be ${C.titleOf(condition .name)}.`);
  if (can === 'braced') note(`${t.name} is braced, and cannot be ${C.titleOf(condition .name)} again yet.`);
  if (can !== 'yes' && !(moves && !tooBig(t))) return moves;   // whoever moves them says that they are too big

  if (t.legendaryResistances) {
    t.legendaryResistances--;
    note(`${t.name} spends a Legendary Resistance and shrugs it off (${t.legendaryResistances} left).`);
    return false;
  }
  if (can === 'yes') {
    const { name, rounds = 1 } = condition ;
    C.apply(t, { name, until: name === 'prone' ? 'permanent' : 'rounds', ...(name === 'prone' ? {} : { rounds }), source: c.id });
    if (C.BRACES.includes(name)) t.braced = { ...t.braced, [name]: rounds + 1 };
    note(`${t.name} is ${C.titleOf(name)}${name === 'prone' ? '' : rounds === 1 ? ' until the end of its next turn' : ` for ${rounds} turns`}.`);
  }
  return moves;
}

/** Harm nobody rolls against. */
export function hurt(e           , c           , t           , item        , damage              )       {
  if (!damage.length || t.hp <= 0) return;
  const { applied, taken } = applyDamage(t, damage.map(d => ({ amount: rollDamage(e.rng, d).total, type: d.type })), c);
  say(e, c, 'damage', `  ${item}: ${t.name} takes ${applied} ${damage[0].type}. ${t.name}: ${t.hp}/${t.maxHp}.`, { detail: { target: t.id, damage: applied } });
  if (applied > 0) checkConcentration(e, t, applied, c);
  if (t.hp <= 0) markDown(e, t, c);
  answerHurt(e, t, c, taken, { types: damage.map(d => d.type) });
}
