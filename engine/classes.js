// What a class is to the campaign (D129): who can be hired, and what its
// features say about choices and spell lists. All of it comes from the packs, so
// that no module has a list of classes of its own.
import { casterOf, characterOptions, content, slotsAt } from './content.js?v=mye1qhee';
import { featuresFor } from './packs.js?v=mye1qhee';
                                                         
import { picksOf } from './picks.js?v=mye1qhee';
                                                   

                                                                                 

/** The classes a campaign can hire, in the order the packs list them. That order is what a stranger is drawn by. */
export function classRows()              {
  const seen = new Set        ();
  return (content().packs ?? []).flatMap(p => p.classes ?? []).filter(c => !seen.has(c.class) && Boolean(seen.add(c.class)));
}
export const hireClasses = ()           => classRows().map(c => c.class);
export const classRow = (name        )                        => classRows().find(c => c.class === name);

/** A class as the character options have it, by name. */
export const optionsFor = (name        )      => Object.values     (characterOptions().classes).find(c => c.name === name);

export const classFeatures = (who     )                => featuresFor(content().packs ?? [], who.class, who.subclass, who.level, undefined, who.species);

/** Spell lists besides their own that somebody may prepare from: Magical Secrets. */
export const extraLists = (who     )           => [...new Set(classFeatures(who).flatMap(f => f.lists ?? []))];

/** Spells their features always have prepared: Hunter's Mark. */
export const alwaysOf = (who     )           => [...new Set(classFeatures(who).flatMap(f => f.always ?? []))];

/** And those a choice of theirs brings, as long as it stands: the spells of a Druid's land. */
export const chosenAlways = (def              )           =>
  [...new Set(featuresFor(content().packs ?? [], def.class, def.subclass, def.level, picksOf(def)).filter(f => f.of || f.if).flatMap(f => f.always ?? []))];

/** What a list somebody has chosen from teaches besides: cantrips, and training. What merely stands until they choose teaches nothing yet. */
const chosen = (def              )                =>
  classFeatures(def).flatMap(f => (f.options?.of ?? []).filter(o => def.picks?.options?.[f.name]?.includes(o.name)).map(o => ({ ...o, class: f.class, level: f.level })));
export const chosenKnows = (def              )         => chosen(def).reduce((n, f) => n + (f.knows ?? 0), 0);
export const chosenTraining = (def              )           => chosen(def).flatMap(f => f.training ?? []);

/** Training a class or subclass brings by itself: a College's shields. */
export const taught = (def              )           => featuresFor(content().packs ?? [], def.class, def.subclass, def.level, picksOf(def)).filter(f => !f.of).flatMap(f => f.training ?? []);

/** The school a book takes in for free: an Evoker's Savant. */
export const savantOf = (who     )                => classFeatures(who).find(f => f.savant)?.savant ?? null;

/** Spells a feature lets somebody learn from other lists and always have: Magical Discoveries. */
export function discoveryOf(who     )                                                                           {
  const f = classFeatures(who).find(x => x.discovers);
  return f ? { name: f.name, ...f.discovers  } : null;
}

/** The highest level of spell somebody has slots for. */
export const ceilingOf = (who     )         => slotsAt(casterOf(who.class, who.subclass), who.level).length;

/** Every spell a discovery can take: a cantrip, or one of a level they have slots for. */
export function discoverable(who     )        {
  const d = discoveryOf(who);
  if (!d) return [];
  const top = ceilingOf(who);
  return (content().spells         ).filter(s => s.level <= top && (s.classes ?? []).some((c        ) => d.lists.includes(c)));
}

/**
 * The discoveries somebody has, by name. What they chose, and where they have
 * not chosen, a usual answer that already counts (as picks.ts does).
 */
export function discoveriesOf(def                                          )           {
  const d = discoveryOf(def);
  if (!d) return [];
  const can = new Set(discoverable(def).map(s => s.name));
  const own = new Set([...(def.spellcasting?.cantrips ?? []), ...(def.spellcasting?.prepared ?? [])]);
  const usual = [...d.usual, ...[...can].sort()].filter(n => !own.has(n));
  return [...new Set([...(def.spellcasting?.found ?? []), ...usual])].filter(n => can.has(n)).slice(0, d.count);
}
