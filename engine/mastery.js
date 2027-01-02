/**
 * Weapon mastery (2024 rules, D58).
 *
 * The eight mastery properties were already in the bundle -- every one of the
 * thirty-eight SRD 5.2.1 weapons carries one, printed as a property whose
 * `type` is `"Mastery"` -- and nothing read them. A Longsword has had Sap on
 * its sheet since the first build and has never once imposed it.
 *
 * Nothing here is authored content. The property names, the weapons that carry
 * them and the per-level counts all come out of `data/engine/`; this module
 * only looks them up. That matters because `data/engine/` is SRD-only (D8) and
 * a hand-typed table would have been a second, drifting copy of it.
 *
 * Mastery is a player-side feature. Monsters do not use it -- the 2024 stat
 * blocks bake equivalent riders into their own actions -- so a monster's attack
 * profile never carries a mastery and none of this runs for them.
 */
import { baseClass, item } from './content.js?v=mye1qhee';
import { featMasteries } from './feats.js?v=mye1qhee';
                                            

export const MASTERY_NAMES = [
  'Cleave', 'Graze', 'Nick', 'Push', 'Sap', 'Slow', 'Topple', 'Vex',
]         ;

                                                         

const isMasteryName = (s        )                   =>
  (MASTERY_NAMES                     ).includes(s);

/** One line each, for the tooltip on an attack button. */
export const MASTERY_TEXT                              = {
  Cleave: 'On a hit, strike a second creature within 5 feet for the weapon die.',
  Graze: 'On a miss, still deal damage equal to your ability modifier.',
  Nick: 'Once per turn, the Light weapon’s extra attack costs no Bonus Action.',
  Push: 'On a hit, push a Large or smaller target 10 feet away.',
  Sap: 'On a hit, the target has Disadvantage on its next attack roll.',
  Slow: 'On a hit that deals damage, the target’s Speed drops by 10 feet.',
  Topple: 'On a hit, the target makes a Constitution save or falls Prone.',
  Vex: 'On a hit that deals damage, you have Advantage on your next attack on it.',
};

/** The mastery printed on a weapon, or null for one that has none. */
export function masteryOf(weaponKey        )                     {
  let w;
  try { w = item(weaponKey); } catch { return null; }
  for (const p of w.properties ?? []) {
    const prop = (p       ).property;
    if (prop?.type !== 'Mastery') continue;
    const name = String(prop.name ?? '').trim();
    if (isMasteryName(name)) return name;
  }
  return null;
}

/** Spelled-out counts, as the class feature prints them. */
const WORDS                         = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/**
 * How many weapon kinds a class has mastered at a level.
 *
 * Two shapes in the data: Barbarian and Fighter print a Weapon Mastery column
 * in the class table that grows with level, while Paladin, Ranger and Rogue
 * have a flat count stated in the feature's own text. Everyone else has no
 * such feature and gets nothing.
 */
export function masteryCount(className        , level        )         {
  let cls;
  try { cls = baseClass(className); } catch { return 0; }
  if (!cls) return 0;

  const table = (cls       ).classTable ?? {};
  const column = Object.keys(table).find(k => /weapon mastery/i.test(k));
  if (column) {
    // The table is keyed by level as a string and holds its counts as strings.
    for (let l = level; l >= 1; l--) {
      const cell = table[column]?.[String(l)];
      if (cell !== undefined && cell !== null && String(cell) !== '') return Number(cell) || 0;
    }
    return 0;
  }

  const feature = ((cls       ).features ?? [])
    .find((f     ) => /^weapon mastery$/i.test(f.name ?? ''));
  if (!feature) return 0;
  const m = String(feature.desc ?? '').match(/mastery properties of (\w+) kinds?/i);
  if (!m) return 0;
  return WORDS[m[1].toLowerCase()] ?? Number(m[1]) ?? 0;
}

/** Barbarians may only master melee weapons; the other four classes may not care. */
const meleeOnly = (className        )          => /^barbarian$/i.test(className);

/**
 * Which of a character's own weapons it has mastered.
 *
 * A real character chooses from every weapon it is proficient with and swaps on
 * a long rest. Nothing in this simulator lets a character pick up a weapon
 * mid-fight, so choosing from what it actually carries is the same set, and the
 * carried order is the player's own ranking. An explicit `masteries` list on
 * the sheet overrides all of it.
 */
export function chooseMasteries(
  def                                                                                                         ,
)           {
  const budget = masteryCount(def.class, def.level) + (def.feats ? featMasteries(def) : 0);
  if (budget <= 0) return [];

  if (def.masteries) {
    // Hand-picked, but still capped -- a sheet may not buy extra masteries by
    // listing more of them.
    return def.masteries.filter(k => masteryOf(k)).slice(0, budget);
  }

  const out           = [];
  for (const w of def.weapons) {
    if (out.includes(w.key)) continue;
    if (!masteryOf(w.key)) continue;
    if (meleeOnly(def.class)) {
      let item_;
      try { item_ = item(w.key); } catch { continue; }
      if ((item_.range ?? 0) > 0 && !(item_.properties ?? [])
        .some((p     ) => /thrown/i.test(p.property?.name ?? ''))) continue;
    }
    out.push(w.key);
    if (out.length >= budget) break;
  }
  return out;
}
