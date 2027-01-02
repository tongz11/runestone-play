// A cantrip thrown in at once, for nothing but a Reaction (D137): after a spell lands a
// critical hit, or in place of an Opportunity Attack. Only one that is aimed at one creature
// and harms it, and whichever does most to this one.
import { previewAttack } from '../attack.js?v=mydz9lb8';
import { givesAny } from '../effects.js?v=mydz9lb8';
import { previewSaveEffect } from '../saves.js?v=mydz9lb8';
import { areaOf, castable, damageOf, saveEffectFor, spellData, spellProfile } from '../spells.js?v=mydz9lb8';
                                             
                                                 
import { creatureTargetProblem } from './spellcasting.js?v=mydz9lb8';
import { attackOptions } from './targeting.js?v=mydz9lb8';

                                                        

export function bestCantrip(e           , c           , t           )                 {
  if (!c.spells?.length || givesAny(c, 'noCasting') || givesAny(c, 'silenced')) return null;
  let best                 = null;
  for (const known of castable(c)) {
    if (known.level !== 0 || !known.supported || known.reason) continue;
    const s = spellData(known.name);
    if (s.art || s.castingTime !== 'action' || areaOf(s) || !(s.attackRoll || s.save)) continue;
    const dice = damageOf(s, 0, c);
    if (!dice.length || creatureTargetProblem(e, c, s, t)) continue;
    const effect = s.attackRoll ? null : saveEffectFor(s, c, 0), profile = spellProfile(s, c, dice);
    const worth = effect ? previewSaveEffect(effect, t) : previewAttack(c, t, profile, attackOptions(e, c, t, profile)).expectedDamage;
    if (worth > (best?.worth ?? 0)) best = { name: s.name, worth };
  }
  return best;
}
