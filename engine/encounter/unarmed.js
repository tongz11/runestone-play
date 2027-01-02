// Shoving somebody by hand (D124): the Shove option of the SRD's Unarmed Strike.
//
// It takes the place of one attack of the Attack action. No roll to hit and no
// damage: the target makes a Strength or Dexterity save, whichever it is better
// at, against 8 + Strength + proficiency, or is pushed 5 feet or knocked Prone.
// It cannot be done to anybody more than one size bigger.
import * as C from '../conditions.js?v=mye0g5ha';
import { rollSave, saveFailChance } from '../saves.js?v=mye0g5ha';
import { CELL_FEET } from '../grid.js?v=mye0g5ha';
                                                      
                                                         
import { attacksPerAction, nickBonus } from './attacks.js?v=mye0g5ha';
import { byId, say } from './shared.js?v=mye0g5ha';
import { SIZE_ORDER } from './shove.js?v=mye0g5ha';
import { feed } from './states.js?v=mye0g5ha';
import { canReachInMelee } from './targeting.js?v=mye0g5ha';
import { thrown } from './triggers.js?v=mye0g5ha';

                                        

/** Whether there is an attack left this turn to give up for a shove. The Light property's extra swing is not one. */
export const canGiveUpAttack = (e           )          =>
  (e.turn.attacksRemaining > 0 ? e.turn.attacksRemaining > (e.turn.lightSwing ? 1 : 0) : !e.turn.actionUsed);

/** Give one attack up for something else, beginning the Attack action with it where there is none under way. */
export function giveUpAttack(e           , c           )       {
  if (e.turn.attacksRemaining <= 0) {
    const swings = attacksPerAction(c, {});
    delete e.turn.bound;
    e.turn.actionUsed = true;
    e.turn.loosed = false;
    // With nothing but this in it, the action holds no swing of a Light weapon to add another to.
    e.turn.lightSwing = swings > 1 && nickBonus(e, c);
    e.turn.attacksRemaining = swings + (e.turn.lightSwing ? 1 : 0);
  }
  e.turn.attacksRemaining--;
}

/** Whether a cantrip can be cast now in place of one attack, by somebody taught to (D134). Once in each Attack action. */
export const weaves = (e           , c           , s                                         , cost        )          =>
  Boolean(c.features?.weaves && s && s.level === 0 && !s.art && cost === 'action' && !e.turn.wove && canGiveUpAttack(e) && (e.turn.attacksRemaining > 0 || attacksPerAction(c, {}) > 1));

/** Why this one cannot be shoved from here, or null. */
export function shoveProblem(e           , c           , t           , how          )                {
  if (!c.position || !t.position || t.hp <= 0 || t.id === c.id) return 'not there';
  if (!C.canTarget(c, t)) return `Charmed by ${t.name}`;
  if (!canReachInMelee(c, t, CELL_FEET, e.map)) return 'out of reach';
  if (SIZE_ORDER.indexOf(t.size) > SIZE_ORDER.indexOf(c.size) + 1) return 'too big';
  if (how === 'prone' && C.has(t, 'prone')) return 'already down';
  if (how === 'prone' && t.defenses.conditionImmunities.includes('prone')) return 'cannot be knocked down';
  return null;
}

/** The save it asks for: the target picks, so the one it is likelier to make. */
export function shoveOdds(c           , t           )                                                   {
  // Martial Arts: their Unarmed Strike's own ability, which is Strength for anybody else.
  const mod = c.strikes ? c.actions.flatMap(a => a.attacks ?? []).find(p => p.unarmed)?.abilityMod : undefined;
  const dc = 8 + Math.max(c.mods.str, mod ?? c.mods.str) + c.proficiencyBonus;
  const str = saveFailChance(t, 'str', dc), dex = saveFailChance(t, 'dex', dc);
  return dex < str ? { dc, ability: 'dex', chance: dex } : { dc, ability: 'str', chance: str };
}

export function doShove(e           , c           , intent                                    )       {
  const t = byId(e, intent.targetId), { how } = intent;
  const problem = shoveProblem(e, c, t, how);
  if (problem) { say(e, c, 'note', `${c.name} cannot shove ${t.name}: ${problem}.`); return; }
  if (!canGiveUpAttack(e)) { say(e, c, 'note', `${c.name} has no attack left to shove with.`); return; }
  giveUpAttack(e, c);

  const { dc, ability } = shoveOdds(c, t), save = rollSave(e.rng, t, ability, dc, [], true);
  feed(e, c, 'forcedSave');
  const detail = { target: t.id, shove: how }, against = save.automatic ? '' : ` (${save.roll.total} vs DC ${dc})`;
  if (save.success) { say(e, c, 'miss', `${c.name} shoves ${t.name}, who stands firm${against}.`, { roll: save.roll, detail }); return; }
  if (t.legendaryResistances) {
    t.legendaryResistances--;
    say(e, c, 'miss', `${c.name} shoves ${t.name}, who spends a Legendary Resistance and stands firm (${t.legendaryResistances} left).`, { roll: save.roll, detail });
    return;
  }
  if (how === 'prone') {
    C.apply(t, { name: 'prone', until: 'permanent', source: c.id });
    say(e, c, 'attack', `${c.name} knocks ${t.name} down${against}.`, { roll: save.roll, detail });
    return;
  }
  say(e, c, 'attack', `${c.name} shoves ${t.name} back${against}.`, { roll: save.roll, detail });
  const { moved, fell } = thrown(e, c, c.position , t, CELL_FEET);
  if (!moved && !fell && t.hp > 0) say(e, c, 'note', `  There is no room behind ${t.name}.`, { detail });
}
