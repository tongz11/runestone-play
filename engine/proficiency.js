// What a character may wear and wield (D96): the class's training, plus any the
// character chose inside the class. The builder only warns about this, since it
// has to allow characters whose training the SRD subset cannot see. The campaign
// refuses, so such a character's `training` has to say where it comes from.
import { characterOptions, item } from './content.js?v=mye1qhee';
                                                

                                                                                  

const classRules = (name        )      => {
  const found = Object.values     (characterOptions().classes).find(c => c.name === name);
  if (!found) throw new Error(`no class called ${JSON.stringify(name)}`);
  return found;
};

const properties = (w     )           => (w.properties ?? []).map((p     ) => String(p.property?.name ?? ''));
export const hasProperty = (weaponKey        , name        )          => properties(item(weaponKey)).includes(name);

/** Why this character cannot use the weapon with this SRD key. Empty when they can. */
export function weaponProblems(who         , key        )           {
  const w = item(key);
  const rules = classRules(who.class).weapons;
  const category = w.is_simple ? 'simple' : 'martial';
  const out           = [];

  let trained = (who.training ?? []).includes(category)
    || Boolean(category === 'martial' && who.training?.includes('martial, one hand') && !['Ammunition', 'Two-Handed', 'Heavy'].some(p => properties(w).includes(p)));
  if (!trained && rules.categories.includes(category)) {
    // "Simple weapons and Martial weapons that have the Finesse or Light property"
    const limit           = category === 'martial' && rules.restriction
      ? ['Finesse', 'Light'].filter(p => rules.restriction.includes(p)) : [];
    trained = !limit.length || limit.some(p => properties(w).includes(p));
  }
  if (!trained) out.push(`a ${who.class} is not trained with the ${w.name}`);

  // The rules let the weak swing it at Disadvantage, which the engine does not apply.
  if (properties(w).includes('Heavy')) {
    const ranged = properties(w).includes('Ammunition');
    const score = who.abilities[ranged ? 'dex' : 'str'];
    if (score < 13) out.push(`the ${w.name} is heavy and needs ${ranged ? 'Dexterity' : 'Strength'} 13, not ${score}`);
  }
  return out;
}

/** Why this character cannot wear the armour, or carry the shield, with this SRD key. */
export function armorProblems(who         , key        )           {
  const a = item(key);
  const category = key === 'srd-2024_shield' ? 'shield' : a.category;
  const out           = [];
  if (![...classRules(who.class).armorTraining, ...(who.training ?? [])].includes(category)) {
    out.push(`a ${who.class} is not trained ${category === 'shield' ? 'with shields' : `in ${category} armour`}`);
  }
  // The rules let the weak wear it and be slowed, which the engine does not apply.
  const needs = a.strength_score_required ?? 0;
  if (who.abilities.str < needs) out.push(`the ${a.name} needs Strength ${needs}, not ${who.abilities.str}`);
  return out;
}
