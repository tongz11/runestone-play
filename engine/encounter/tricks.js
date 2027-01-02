// What a rogue does with a Sneak Attack besides the harm (D128): Cunning Strike.
// Each costs one of the Sneak Attack's dice, taken off before they are rolled
// (`sneakDice`), and happens once the blow has landed.
import * as C from '../conditions.js?v=mye1qhee';
import { rollSave } from '../saves.js?v=mye1qhee';
                                                            
                                                 
import { quietKey, isHidden } from './hiding.js?v=mye1qhee';
import { say, stride, tellAgain } from './shared.js?v=mye1qhee';
import { tooBig } from './shove.js?v=mye1qhee';

                                                               
/** The masteries a fighter's Tactical Master can put in place of a weapon's own. */
export const SWAPS = ['Push', 'Sap', 'Slow']         ;

export const trickDc = (c           )         => 8 + c.mods.dex + c.proficiencyBonus;

/** What they know, and why one is no use just now. */
export function tricksOf(c           )                                         {
  if (!c.features?.tricks) return [];
  return [
    { trick: 'poison', off: null }, { trick: 'trip', off: null }, { trick: 'withdraw', off: null },
    ...(c.features.unseen ? [{ trick: 'stealth'         , off: isHidden(c) ? null : 'only from hiding' }] : []),
  ];
}

/** An attack as chosen: with the tricks and the mastery picked for it, whatever of them this creature may use. */
export function asChosen(c           , p               , want                                                      )                {
  if (want.by) p = { ...p, by: want.by };
  const known = tricksOf(c).filter(t => !t.off).map(t => t.trick);
  const tricks = p.sneaky ? [...new Set(want.tricks ?? [])].filter((t)             => known.includes(t         )).slice(0, c.features?.tricks ?? 0) : [];
  const mastery = p.mastery && c.features?.masterful && SWAPS.find(m => m === want.mastery);
  // Of the choices one feature gives, one at a time: the last that was asked for.
  const named = p.magic ? [] : (want.tricks ?? []).flatMap(n => c.choices?.find(x => x.name === n) ?? []);
  const chosen = named.filter((x, i) => !named.slice(i + 1).some(y => y.of === x.of));
  return tricks.length || mastery || chosen.length
    ? { ...p, ...(tricks.length ? { tricks } : {}), ...(chosen.length ? { chosen } : {}), ...(mastery ? { mastery } : {}) } : p;
}

/** Before the roll: Supreme Sneak has to be in force when the attack would give them away. */
export function keepQuiet(e           , c           , p               , sneaking         )       {
  if (sneaking && p.tricks?.includes('stealth')) e.turn.fired = [...(e.turn.fired ?? []), quietKey(c)];
}

export function playTricks(e           , c           , target           , p               )       {
  const dc = trickDc(c);
  for (const t of p.tricks ?? []) {
    if (t === 'withdraw') { stride(e, c, 'slips away'); continue; }
    if (t === 'stealth') { say(e, c, 'note', `  ${c.name} strikes unseen (Supreme Sneak).`, { detail: { target: c.id } }); continue; }
    if (target.hp <= 0) continue;
    const what = { detail: { target: target.id, trick: t } };
    if (t === 'trip' && tooBig(target)) { say(e, c, 'note', `  ${target.name} is too big to trip.`, what); continue; }
    if (t === 'poison' && target.defenses.conditionImmunities.includes('poisoned')) { say(e, c, 'note', `  Poison does nothing to ${target.name}.`, what); continue; }
    const save = rollSave(e.rng, target, t === 'trip' ? 'dex' : 'con', dc, [], true);
    tellAgain(e, target, save);
    if (!save.success) C.apply(target, t === 'trip' ? { name: 'prone', until: 'permanent', source: c.id } : { name: 'poisoned', until: 'save-ends', saveAbility: 'con', saveDc: dc, source: c.id });
    say(e, c, 'note', `  ${t === 'trip' ? 'Trip' : 'Poison'}: ${target.name} ${save.success ? 'is not caught' : t === 'trip' ? 'falls Prone' : 'is Poisoned'} (${save.roll.total} vs DC ${dc}).`, { roll: save.roll, ...what });
  }
}
