// Escaping a grapple or a Web (D76).
//
// 2024: a Grappled creature can use its action to make a Strength (Athletics)
// or Dexterity (Acrobatics) check against the grapple's escape DC. Web's own
// text narrows this for its Restrained: "A creature Restrained by the webs
// can take an action to make a Strength (Athletics) check against your spell
// save DC. If it succeeds, it is no longer Restrained."
//
// Both read off `ActiveCondition.saveDc` -- the escape DC for a grapple, the
// caster's spell save DC for Web -- which the condition already carried
// (`saveDc`, set by `resolveSaveEffect`) before anything here existed. If a
// condition carries no DC, there is nothing to roll against and this build
// does not invent one (D9): it is skipped rather than offered.
import * as C from '../conditions.js?v=mye0g5ha';
                                                        
import { spellData } from '../spells.js?v=mye0g5ha';
import { atTable } from '../reacts.js?v=mye0g5ha';
                                                                     
import { dropConcentrationEffects, say } from './shared.js?v=mye0g5ha';
import { ruleOf } from '../effects.js?v=mye0g5ha';
import { checkRoll, quickThinking } from './checks.js?v=mye0g5ha';
                                                 

/** Conditions this build knows how to try to break free of. */
const ESCAPABLE                           = ['grappled', 'restrained'];

const SKILL_FOR                                = { str: 'athletics', dex: 'acrobatics' };
const LABEL_FOR                                = { str: 'Strength (Athletics)', dex: 'Dexterity (Acrobatics)' };

/** Which ability(ies) may attempt the escape, read off the causing spell's own text when there is one. */
export function escapeAbilities(cond                 )            {
  if (cond.name === 'grappled') return ['str', 'dex'];   // the core rule always offers the choice
  if (cond.spell) {
    try { return C.escapeAbilitiesFromText(spellData(cond.spell).description); } catch { /* unknown name */ }
  }
  return ['str', 'dex'];
}

                                     
                      
             
                       
                                                                                                           
                 
 

/**
 * Every condition on `c` this build can offer an escape attempt for right
 * now: one this build recognises (`ESCAPABLE`) and that actually carries a
 * recorded DC. A condition with no DC on it -- every monster grapple in the
 * bundle today; see HANDOFF -- is skipped rather than given an invented one.
 */
export function escapableConditions(c           )                       {
  const out                       = [];
  for (const name of ESCAPABLE) {
    const cond = C.find(c, name);
    if (!cond || cond.saveDc == null) continue;
    out.push({ name, dc: cond.saveDc, abilities: escapeAbilities(cond), spell: cond.spell });
  }
  return out;
}

/**
 * Spend the action trying to break free of one condition. Rolls every
 * ability the escape allows and keeps the better result (2024: the creature
 * chooses which to use, so nothing is lost by trying both), logs the roll
 * (D3), and removes the condition on success.
 */
export function doEscape(e           , c           , condition               )       {
  if (e.turn.actionUsed) { say(e, c, 'note', `${c.name} has already acted.`); return; }
  const cond = C.find(c, condition);
  if (!cond || cond.saveDc == null) {
    say(e, c, 'note', `${c.name} has nothing to escape.`);
    return;
  }
  e.turn.actionUsed = true;

  const abilities = escapeAbilities(cond);
  const attempts = abilities.map(ability => {
    return { ability, roll: checkRoll(e, c, ability, SKILL_FOR[ability]) };
  });
  const best = attempts.reduce((a, b) => (b.roll.total > a.roll.total ? b : a));
  best.roll = quickThinking(e, c, best.roll, cond.saveDc);
  best.roll = atTable()?.test(c, best.roll, { kind: 'check', passes: r => r.total >= cond.saveDc , need: cond.saveDc }) ?? best.roll;
  const success = best.roll.total >= cond.saveDc;
  const rolledBoth = attempts.length > 1
    ? ` (also rolled ${attempts.filter(a => a !== best).map(a => `${LABEL_FOR[a.ability]} ${a.roll.total}`).join(', ')})`
    : '';

  const name = condition === 'restrained' ? 'Restrained' : 'Grappled';
  if (success) {
    C.remove(c, condition);
    // Breaking out of Ensnaring Strike's vines ends the spell.
    const caster = cond.spell && ruleOf(cond.spell)?.escapes && e.combatants.find(x => x.id === cond.source);
    if (caster) {
      if (caster.concentration?.spell === cond.spell) caster.concentration = null;
      dropConcentrationEffects(e, caster, cond.spell );
    }
    say(e, c, 'note',
      `${c.name} escapes ${name} with a ${LABEL_FOR[best.ability]} check: ${best.roll.total} vs DC ${cond.saveDc}${rolledBoth}.`,
      { roll: best.roll, detail: { escape: true, condition, success: true } });
  } else {
    say(e, c, 'note',
      `${c.name} fails to escape ${name}: ${best.roll.total} vs DC ${cond.saveDc}${rolledBoth}.`,
      { roll: best.roll, detail: { escape: true, condition, success: false } });
  }
}

/** How much burns on them, on the average of a turn. */
export const burning = (c           )         => (c.boons ?? []).reduce((n, b) => n + (b.burns ? b.gives .eachTurn .dice .count * (b.gives .eachTurn .dice .die + 1) / 2 : 0), 0);

/** An action and lying down put out whatever burns on them. */
export function doDouse(e           , c           )       {
  const why = e.turn.actionUsed ? 'has already acted' : !burning(c) ? 'is not on fire' : null;
  if (why) { say(e, c, 'note', `${c.name} ${why}.`); return; }
  e.turn.actionUsed = true;
  c.boons = c.boons .filter(b => !b.burns);
  C.apply(c, { name: 'prone', until: 'permanent' });
  say(e, c, 'note', `${c.name} rolls on the ground and puts the flames out.`, { detail: { target: c.id } });
}
