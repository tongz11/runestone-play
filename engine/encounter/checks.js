// Ability checks in a fight: getting loose, hiding (D128). One place, so what a
// class adds to a check is added to all of them.
import { abilityCheckBonus } from '../combatant.js?v=mye1qhee';
import { lucky, rollD20 } from '../dice.js?v=mye1qhee';
import * as C from '../conditions.js?v=mye1qhee';
import { checkAbilities, effectDice, rollSigned, steadyAt10 } from '../effects.js?v=mye1qhee';
import { charmOf } from '../magic.js?v=mye1qhee';
                                                                  
                                                 
import { say } from './shared.js?v=mye1qhee';

const LABEL                         = { athletics: 'Athletics', acrobatics: 'Acrobatics', stealth: 'Stealth' };

/** A d20 with an ability and a skill. */
export function checkRoll(e           , c           , own         , skill        )             {
  // Of the abilities they may use (Primal Knowledge), the one likeliest to do it: Advantage is worth about 4.
  const worth = (a         )         => { const b = C.checkBias(c, a); return abilityCheckBonus(c, a, skill) + (Number(b.advantage) - Number(b.disadvantage)) * 4; };
  const ability = checkAbilities(c, own, skill).reduce((best, a) => (worth(a) > worth(best) ? a : best));
  const bias = C.checkBias(c, ability), better = bias.advantage || (skill === 'athletics' && Boolean(c.features?.athlete));
  const mode = better === bias.disadvantage ? 'normal' : better ? 'advantage' : 'disadvantage';
  const dice = effectDice(c, 'check').map(d => rollSigned(e.rng, d));
  const r = lucky(e.rng, c, rollD20(e.rng, [{ source: LABEL[skill] ?? skill, value: abilityCheckBonus(c, ability, skill) + bias.penalty }, ...dice], mode));
  // Reliable Talent: with a skill they have, nothing under a 10.
  return r.kept[0] < 10 && ((c.features?.reliable && c.skills[skill]) || steadyAt10(c, ability)) ? { ...r, kept: [10], total: r.total - r.kept[0] + 10, fumble: false } : r;
}

/** A fighter's Tactical Mind: a Second Wind goes on a failed check, as 1d10, and is kept if that was not enough. */
export function quickThinking(e           , c           , r            , dc        )             {
  const wind = charmOf(c, 'Second Wind');
  if (r.total >= dc || !c.features?.thinks || !wind?.left || r.total + 10 < dc) return r;
  const more = e.rng.roll(10), total = r.total + more;
  if (total >= dc) wind.left--;
  say(e, c, 'note', `  ${c.name} thinks fast: +${more} (Tactical Mind)${total >= dc ? ', for a Second Wind' : ', and it is not enough'}.`, { detail: { target: c.id } });
  return { ...r, modifiers: [...r.modifiers, { source: 'Tactical Mind', value: more }], total };
}
