/**
 * Preparing spells (D62).
 *
 * The character builder could already choose cantrips and prepared spells as
 * part of making a character, but once a character existed there was no way to
 * change its mind: a Wizard was stuck with whatever nine spells it was born
 * with. This is the same decision, reachable at any time.
 *
 * Every rule here is borrowed rather than restated. `maxSpellLevel`,
 * `alwaysPreparedFor` and `spellsFor` all live in `build.ts` and already know
 * what a class may take at a level; reimplementing any of that would give the
 * project two answers to the same question and eventually two different ones.
 * The only new thing is the adapter that lets those draft-shaped functions read
 * a saved character.
 */
import { characterOptions, spell as spellRecord } from './content.js?v=my827y9r';
import { alwaysPreparedFor, maxSpellLevel, spellsFor } from './build.js?v=my827y9r';
                                                 
                                                   
import { abilityMod } from './character.js?v=my827y9r';
import { picksOf } from './picks.js?v=my827y9r';
import { chosenAlways, chosenKnows, classRow, discoverable, discoveriesOf, discoveryOf } from './classes.js?v=my827y9r';
import { rules } from './content.js?v=my827y9r';
import { hasResolvableEffect, playable } from './spells.js?v=my827y9r';
                                             
                                            

                                 
              
               
                
                 
                         
                  
                      
                
                   
                     
                          
                      
                                                                               
                    
                                                                          
                          
                                                                           
                    
 

                            
                       
               
                    
                          
                
                         
                        
                             
                  
                                                   
                        
                                                                               
                        
                                                                   
                   
                             
                           
                                                    
                  
     
                                                                               
                                                                             
                                                
     
                                                 
                                                                                          
                                                                          
                                                                
                      
 

/**
 * Dress a saved character as a draft, so the builder's rules can read it.
 *
 * Only the fields those three functions actually touch are filled in; the rest
 * would be invented data pretending to be a real draft.
 */
function asDraft(def              )                 {
  const classes = characterOptions().classes ?? {};
  const entry = Object.entries     (classes)
    .find(([, c]) => c.name?.toLowerCase() === String(def.class).toLowerCase());
  const classKey = entry?.[0] ?? null;
  const subclassKey = entry?.[1]?.subclasses
    ?.find((s     ) => s.name?.toLowerCase() === String(def.subclass ?? '').toLowerCase())
    ?.key ?? null;

  return {
    key: def.key,
    name: def.name,
    classKey,
    subclassKey,
    level: def.level,
  }                  ;
}

const titleCase = (s        )         => s.replace(/\b[a-z]/g, c => c.toUpperCase());

/** "V, S, M (a ball of bat guano and sulfur)" as the book prints it. */
function componentLine(c     )                                             {
  if (!c) return { short: '—', material: null };
  const parts           = [];
  if (c.verbal) parts.push('V');
  if (c.somatic) parts.push('S');
  if (c.material) parts.push('M');
  return { short: parts.join(', ') || '—', material: c.materialDetail ?? null };
}

function entryFor(raw     , prepared         , alwaysPrepared         )                 {
  const { short, material } = componentLine(raw.components);
  const range = raw.rangeText
    ?? (raw.range === 0 ? 'Self'
      : raw.range ? `${raw.range} ${raw.rangeUnit ?? 'feet'}` : 'Touch');
  return {
    key: raw.key,
    name: raw.name,
    level: raw.level,
    school: titleCase(String(raw.school ?? '')),
    concentration: !!raw.concentration,
    ritual: !!raw.ritual,
    castingTime: raw.castingTime ?? 'Action',
    range,
    duration: titleCase(String(raw.duration ?? 'Instantaneous')),
    components: short,
    material,
    description: String(raw.description ?? '').trim(),
    prepared,
    alwaysPrepared,
  };
}

/** Everything the spellbook panel needs for one character. */
export function spellbookFor(def              )            {
  const draft = asDraft(def);
  const classes = characterOptions().classes ?? {};
  const cls = draft.classKey ? classes[draft.classKey] : null;
  const casting = cls?.spellcasting ?? null;

  const base            = {
    characterKey: def.key,
    name: def.name,
    className: def.class,
    subclass: def.subclass ?? null,
    level: def.level,
    ability: casting?.ability ?? null,
    saveDc: null,
    attackBonus: null,
    slots: [],
    cantripsKnown: 0,
    preparedLimit: 0,
    maxLevel: 0,
    cantrips: [],
    spells: [],
    caster: Boolean(casting),
    book: null,
    found: null,
    rule: classRow(def.class)?.changes === 'level' ? 'After setting out, one prepared spell and one cantrip can be replaced with each level.' : null,
  };
  if (!casting) return base;

  const pb         = rules().proficiencyBonusByLevel[def.level] ?? 2;
  const mod = abilityMod(def.abilities[casting.ability                              ]);
  base.saveDc = 8 + pb + mod;
  base.attackBonus = pb + mod;

  const slotTable = cls.casterType === 'FULL' ? rules().spellSlots.full
    : cls.casterType === 'HALF' ? rules().spellSlots.half
      : cls.casterType === 'PACT' ? rules().spellSlots.pact
        : null;
  const row           = slotTable?.[def.level] ?? [];
  base.slots = cls.casterType === 'PACT' ? Array.from({ length: row[1] ?? 0 }, (_, i) => (i + 1 === row[1] ? row[0] : 0)) : row;

  // A Thaumaturge knows one more (D128).
  base.cantripsKnown = (casting.cantripsByLevel?.[def.level] ?? 0) + (picksOf(def).order === 'thaumaturge' ? 1 : 0) + chosenKnows(def);
  base.preparedLimit = casting.preparedByLevel?.[def.level] ?? 0;
  base.maxLevel = maxSpellLevel(draft);

  const granted = alwaysPreparedFor(draft);
  const chosenCantrips = new Set((def.spellcasting?.cantrips ?? []).map(s => s.toLowerCase()));
  const chosenSpells = new Set((def.spellcasting?.prepared ?? []).map(s => s.toLowerCase()));
  const written = def.spellcasting?.book ? new Set(def.spellcasting.book.map(s => s.toLowerCase())) : null;
  if (written) base.book = { written: written.size, free: def.spellcasting .free ?? 0 };

  const lookup = (name        ) => {
    try { return spellRecord(name); } catch { return null; }
  };

  const taught = discoveryOf(def);
  const learned = new Set([...(taught ? discoveriesOf(def) : []), ...chosenAlways(def)]);
  /** A spell a feature taught is locked in the class's own list, and counts for nothing there. */
  const locked = (e                )                 => (learned.has(e.name) ? { ...e, prepared: true, alwaysPrepared: true, discovered: true } : e);
  if (taught) {
    base.found = {
      name: taught.name,
      count: taught.count,
      spells: discoverable(def).map(s => entryFor(s, learned.has(s.name), false)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)),
    };
  }

  for (const opt of spellsFor(draft, 'cantrip')) {
    const raw = lookup(opt.name);
    if (raw) base.cantrips.push(locked(entryFor(raw, chosenCantrips.has(opt.name.toLowerCase()), false)));
  }
  for (const opt of spellsFor(draft, 'prepared')) {
    const raw = lookup(opt.name);
    if (!raw) continue;
    const always = granted.has(opt.name.toLowerCase());
    if (written && !always && !written.has(opt.name.toLowerCase())) continue;
    base.spells.push(locked(entryFor(raw, always || chosenSpells.has(opt.name.toLowerCase()), always)));
  }
  return base;
}

/** A level 1 wizard's book has six spells, and each level after writes two more. */
export const FIRST_PAGES = 6, PAGES_A_LEVEL = 2;

/** A wizard's book as a campaign starts it: what they have prepared, and what is left of the free ones to choose. */
export function newBook(def              )                                          {
  if (!classRow(def.class)?.book || !def.spellcasting) return null;
  const book = [...def.spellcasting.prepared];
  return { book, free: Math.max(0, FIRST_PAGES + PAGES_A_LEVEL * (def.level - 1) - book.length) };
}

/** The spells a wizard could copy next: of a level they can cast, not in the book, and that do something in this build. */
export function unwritten(def              )                   {
  if (!def.spellcasting?.book) return [];
  const have = new Set([...def.spellcasting.book, ...def.spellcasting.prepared].map(s => s.toLowerCase()));
  const reader = { id: def.key, level: def.level, spellSaveDc: 10 }             ;
  return spellsFor(asDraft(def), 'prepared')
    .filter(o => !have.has(o.name.toLowerCase()))
    .map(o => spellRecord(o.name))
    .filter(s => s && (playable(s             , reader) || s.castingTime === 'reaction') && hasResolvableEffect(s             , reader))
    .map(s => entryFor(s, false, false));
}

                                
                                                                             
                    
                   
 

/**
 * Write a new set of choices onto a character.
 *
 * Refuses rather than truncates. Silently dropping the overflow would leave
 * the player looking at a list they did not choose and no explanation of why.
 */
export function prepare(
  def              ,
  next                                                                ,
)                {
  const found = next.found && [...new Set(next.found)];
  // What is taught decides what is locked and free below, so it is read as it will be.
  const book = spellbookFor(found && def.spellcasting ? { ...def, spellcasting: { ...def.spellcasting, found } } : def);
  const errors           = [];
  if (!book.caster) return { def, errors: [`${def.name} does not cast spells.`] };
  if (found) {
    if (!book.found) return { def, errors: [`${def.name} has no spells to learn that way.`] };
    const can = new Set(book.found.spells.map(s => s.name));
    for (const name of found) if (!can.has(name)) errors.push(`${name} cannot be learned with ${book.found.name}.`);
    if (found.length !== book.found.count) errors.push(`${book.found.name}: choose ${book.found.count}; ${found.length} chosen.`);
  }

  const byName = (list                  ) =>
    new Map(list.map(e => [e.name.toLowerCase(), e]));
  const legalCantrips = byName(book.cantrips);
  const legalSpells = byName(book.spells);

  const cantrips = [...new Set(next.cantrips ?? def.spellcasting?.cantrips ?? [])];
  const prepared = [...new Set(next.prepared ?? def.spellcasting?.prepared ?? [])];

  for (const name of cantrips) {
    if (!legalCantrips.has(name.toLowerCase())) {
      errors.push(`${name} is not a ${def.class} cantrip.`);
    }
  }
  for (const name of prepared) {
    const entry = legalSpells.get(name.toLowerCase());
    if (!entry) errors.push(book.book ? `${name} is not in ${def.name}'s spellbook.` : `${name} is not on the ${def.class} list at level ${def.level}.`);
  }

  const own = cantrips.filter(n => !legalCantrips.get(n.toLowerCase())?.alwaysPrepared);
  if (own.length !== book.cantripsKnown) {
    errors.push(`A ${def.class} of level ${def.level} knows exactly ${book.cantripsKnown} cantrips; ${own.length} chosen.`);
  }

  // The subclass's grants ride along free, so they are not counted against the
  // limit -- the same rule the builder applies.
  const counted = prepared.filter(n => !legalSpells.get(n.toLowerCase())?.alwaysPrepared);
  if (counted.length > book.preparedLimit) {
    errors.push(`A ${def.class} of level ${def.level} prepares at most ${book.preparedLimit} spells; ${counted.length} chosen.`);
  }

  // One replaced a level, counted against the lists as they were when the level came (D129).
  const was = def.spellcasting?.was;
  if (was) {
    const kept = new Set([...cantrips, ...prepared, ...(found ?? def.spellcasting?.found ?? [])]);
    const gone = (list                      , now             ) => (list ?? []).filter(n => !now.has(n)).length;
    if (gone(was.cantrips, kept) > 1) errors.push(`A ${def.class} replaces one cantrip with each level.`);
    if (gone(was.prepared, kept) > 1) errors.push(`A ${def.class} replaces one prepared spell with each level.`);
    if (found && gone(was.found, new Set(found)) > 1) errors.push(`${book.found .name}: one spell can be replaced with each level.`);
  }

  if (errors.length) return { def, errors };

  // Always-prepared spells are stored too, so the combatant can cast them
  // without the caller having to re-derive the subclass's grants.
  const granted = book.spells.filter(e => e.alwaysPrepared && !e.discovered).map(e => e.name);
  const merged = [...new Set([...prepared, ...granted])];

  return {
    def: {
      ...def,
      spellcasting: {
        ...def.spellcasting,
        ability: (def.spellcasting?.ability ?? book.ability)       ,
        cantrips,
        prepared: merged,
        ...(found ? { found } : {}),
      },
    },
    errors: [],
  };
}
