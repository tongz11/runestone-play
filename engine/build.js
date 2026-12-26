/**
 * The character builder's rules (spec §4.1).
 *
 * A draft is a plain, serialisable record of *what the player chose*. Nothing
 * derived is stored on it — AC, HP, save bonuses and the rest come from
 * `deriveCharacter`, so a change anywhere propagates rather than going stale.
 * That is the same split `character.ts` already makes, extended backwards to
 * cover the choosing.
 *
 * Three functions carry the whole interface:
 *
 * - `decisions(draft)` — what is still open, what may be picked, what is picked.
 * - `validate(draft)`  — every rule the draft currently breaks.
 * - `toCharacterDef(draft)` — the finished character, once it validates.
 *
 * `decisions` and `validate` never throw and never refuse to answer. A draft
 * is expected to be illegal for most of its life: a half-built character is the
 * normal case, not an error, and the UI needs to show the next step while the
 * draft is still wrong. Only `toCharacterDef` insists on a legal draft.
 */
import { characterOptions, content, item, rules } from './content.js?v=my4ofzn0';
import { abilityMod } from './character.js?v=my4ofzn0';
import { ABILITIES } from './types.js?v=my4ofzn0';
                                                         
                                                                 

                                                                      

/** Spec §4.1 said 10; the campaign goes to 12 (D96). */
export const MAX_LEVEL = 12;

                                 
              
               
                                                               
                          
                             
                
                            
                               

                               
                                           
                               
     
                                                                               
                                                                               
                                           
     
                                                           

                                                                                
                         

                                                                    
                                 
                                           

                                                                      
                       
                  
                          

                     
                           
 

                           
             
                
                                                                       
                       
                 
                                                            
                   
                    
                                                        
                     
 

                                  
                
                  
     
                                                                          
                                                                             
                                                                             
                                                                               
                                                  
     
                                
 

// ------------------------------------------------------------------ helpers

const zeroAbilities = ()                =>
  Object.fromEntries(ABILITIES.map(a => [a, 8]))                 ;

export function emptyDraft(key = 'draft', name = '')                 {
  return {
    key,
    name,
    classKey: null,
    subclassKey: null,
    level: 1,
    speciesKey: null,
    backgroundKey: null,
    abilityMethod: 'standard-array',
    baseAbilities: zeroAbilities(),
    backgroundAbilityBonus: {},
    skillChoices: [],
    equipmentChoice: null,
    backgroundEquipmentChoice: null,
    armor: null,
    shield: false,
    weapons: [],
    cantrips: [],
    preparedSpells: [],
  };
}

const opts = () => characterOptions();
const classOf = (d                ) => (d.classKey ? opts().classes[d.classKey] ?? null : null);
const backgroundOf = (d                ) =>
  (d.backgroundKey ? opts().backgrounds[d.backgroundKey] ?? null : null);
const speciesOf = (d                ) =>
  (d.speciesKey ? opts().species[d.speciesKey] ?? null : null);

const skillName = (key        )         =>
  opts().skills.find((s     ) => s.key === key)?.name ?? key;

// ---------------------------------------------------------- ability scores

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

/** 2024 point buy: 8 costs nothing, and 14 and 15 cost two points each. */
export const POINT_BUY = { budget: 27, min: 8, max: 15 }         ;
const POINT_COST                         = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };

export function pointBuyCost(score        )                {
  return POINT_COST[score] ?? null;
}

export function pointBuySpent(abilities               )         {
  return ABILITIES.reduce((sum, a) => sum + (pointBuyCost(abilities[a]) ?? 0), 0);
}

export const pointBuyRemaining = (abilities               )         =>
  POINT_BUY.budget - pointBuySpent(abilities);

/**
 * The background's increases are the only ones in the 2024 rules — species
 * grant traits, not ability scores, which is the change most likely to catch
 * out anyone porting a 2014 character.
 */
export function finalAbilities(draft                )                {
  const out = { ...draft.baseAbilities };
  for (const a of ABILITIES) out[a] += draft.backgroundAbilityBonus[a] ?? 0;
  return out;
}

/** The two legal shapes for spending a background's +2/+1 or +1/+1/+1. */
function abilityBonusShape(bonus                                  )                         {
  const spent = ABILITIES.map(a => bonus[a] ?? 0).filter(n => n > 0).sort((x, y) => y - x);
  if (spent.length === 2 && spent[0] === 2 && spent[1] === 1) return '2-1';
  if (spent.length === 3 && spent.every(n => n === 1)) return '1-1-1';
  return null;
}

// --------------------------------------------------------------- decisions

/**
 * Every open choice, in the order a builder would present them. Decisions that
 * depend on something unchosen are still returned, carrying `blockedBy`, so the
 * UI can show the whole shape of the task rather than revealing it one step at
 * a time.
 */
export function decisions(draft                )             {
  const o = opts();
  const cls = classOf(draft);
  const bg = backgroundOf(draft);
  const out             = [];

  out.push({
    id: 'class',
    label: 'Class',
    kind: 'one',
    choose: 1,
    options: Object.values(o.classes).map((c     ) => ({
      key: c.key,
      name: c.name,
      detail: `d${c.hitDie} · ${c.primaryAbility.map(abilityLabel).join(' or ')}`,
    })),
    chosen: draft.classKey ? [draft.classKey] : [],
    complete: !!draft.classKey,
  });

  out.push({
    id: 'species',
    label: 'Species',
    kind: 'one',
    choose: 1,
    options: Object.values(o.species)
      .filter((s     ) => !s.isSubspecies)
      .map((s     ) => ({ key: s.key, name: s.name, detail: `${s.size} · ${s.speed} ft.` })),
    chosen: draft.speciesKey ? [draft.speciesKey] : [],
    complete: !!draft.speciesKey,
  });

  out.push({
    id: 'background',
    label: 'Background',
    kind: 'one',
    choose: 1,
    options: Object.values(o.backgrounds).map((b     ) => ({
      key: b.key,
      name: b.name,
      detail: `${b.skills.map(skillName).join(', ')} · ${b.feat ?? 'no feat'}`,
    })),
    chosen: draft.backgroundKey ? [draft.backgroundKey] : [],
    complete: !!draft.backgroundKey,
  });

  // A subclass is not a decision at all below its level, so it is omitted
  // rather than shown as permanently incomplete.
  if (cls && draft.level >= cls.subclassLevel) {
    out.push({
      id: 'subclass',
      label: `${cls.name} subclass`,
      kind: 'one',
      choose: 1,
      options: cls.subclasses.map((s     ) => ({ key: s.key, name: s.name })),
      chosen: draft.subclassKey ? [draft.subclassKey] : [],
      complete: !!draft.subclassKey,
    });
  }

  out.push({
    id: 'skills',
    label: cls ? `Skills (choose ${cls.skills?.choose ?? 0})` : 'Skills',
    kind: 'many',
    choose: cls?.skills?.choose ?? 0,
    options: (cls?.skills?.from ?? []).map((k        ) => ({ key: k, name: skillName(k) })),
    chosen: draft.skillChoices,
    complete: !!cls && draft.skillChoices.length === (cls.skills?.choose ?? 0),
    ...(cls ? {} : { blockedBy: 'class' }),
  });

  if (bg) {
    out.push({
      id: 'background-abilities',
      label: 'Background ability increases (+2/+1 or +1/+1/+1)',
      kind: 'many',
      choose: 0, // either shape is legal, so a count would be misleading
      options: bg.abilityOptions.map((a         ) => ({ key: a, name: abilityLabel(a) })),
      chosen: ABILITIES.filter(a => (draft.backgroundAbilityBonus[a] ?? 0) > 0),
      complete: abilityBonusShape(draft.backgroundAbilityBonus) !== null,
    });
  }

  if (cls?.equipment?.length) {
    out.push({
      id: 'equipment',
      label: 'Starting equipment',
      kind: 'one',
      choose: 1,
      options: cls.equipment.map((e     ) => ({
        key: e.label,
        name: describeEquipment(e),
      })),
      chosen: draft.equipmentChoice ? [draft.equipmentChoice] : [],
      complete: !!draft.equipmentChoice,
    });
  }

  if (bg?.equipment?.length) {
    out.push({
      id: 'background-equipment',
      label: `${bg.name} equipment`,
      kind: 'one',
      choose: 1,
      options: bg.equipment.map((e     ) => ({ key: e.label, name: describeEquipment(e) })),
      chosen: draft.backgroundEquipmentChoice ? [draft.backgroundEquipmentChoice] : [],
      complete: !!draft.backgroundEquipmentChoice,
    });
  }

  if (cls?.spellcasting) {
    const cantrips = cls.spellcasting.cantripsByLevel?.[draft.level] ?? 0;
    const prepared = cls.spellcasting.preparedByLevel?.[draft.level] ?? 0;
    const asOption = (s             ) => ({
      key: s.name,
      name: s.name,
      detail: (s.level === 0 ? s.school : `${ordinal(s.level)}-level ${s.school}`)
        + (s.concentration ? ' · concentration' : '')
        + (s.alwaysPrepared ? ' · always prepared' : ''),
    });

    if (cantrips) {
      out.push({
        id: 'cantrips',
        label: `Cantrips (choose ${cantrips})`,
        kind: 'many',
        choose: cantrips,
        options: spellsFor(draft, 'cantrip').map(asOption),
        chosen: draft.cantrips,
        complete: draft.cantrips.length === cantrips,
      });
    }
    if (prepared) {
      // Subclass spells are free, so the count shown is the chargeable one.
      const granted = alwaysPreparedFor(draft);
      const counted = draft.preparedSpells.filter(s => !granted.has(s.toLowerCase()));
      out.push({
        id: 'prepared',
        label: `Prepared spells (choose ${prepared})`,
        kind: 'many',
        choose: prepared,
        options: spellsFor(draft, 'prepared').map(asOption),
        chosen: draft.preparedSpells,
        complete: counted.length === prepared,
      });
    }
  }

  return out;
}

const describeEquipment = (e     )         => {
  const items = e.items.map((i     ) => (i.quantity > 1 ? `${i.quantity} ${i.name}` : i.name));
  if (e.gold) items.push(`${e.gold} GP`);
  return items.join(', ');
};

const ordinal = (n        )         => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};

export const abilityLabel = (a         )         =>
  rules().abilities.find((x     ) => x.key === a)?.name ?? a.toUpperCase();

// -------------------------------------------------------------- validation

/**
 * Everything wrong with the draft, as a flat list. Not short-circuited: a
 * builder should be able to show every problem at once rather than making the
 * player fix them one at a time and rediscover the next.
 */
export function validate(draft                )                    {
  const issues                    = [];
  const say = (field        , message        ) => issues.push({ field, message, severity: 'error' });

  if (!draft.name.trim()) say('name', 'A character needs a name.');

  if (!Number.isInteger(draft.level) || draft.level < 1 || draft.level > MAX_LEVEL) {
    say('level', `Level must be a whole number from 1 to ${MAX_LEVEL}.`);
  }

  const cls = classOf(draft);
  if (!draft.classKey) say('class', 'Choose a class.');
  else if (!cls) say('class', `No class in the bundle with key ${JSON.stringify(draft.classKey)}.`);

  if (!draft.speciesKey) say('species', 'Choose a species.');
  else if (!speciesOf(draft)) say('species', `No species called ${JSON.stringify(draft.speciesKey)}.`);

  const bg = backgroundOf(draft);
  if (!draft.backgroundKey) say('background', 'Choose a background.');
  else if (!bg) say('background', `No background called ${JSON.stringify(draft.backgroundKey)}.`);

  validateAbilities(draft, issues);

  if (bg) {
    const shape = abilityBonusShape(draft.backgroundAbilityBonus);
    if (!shape) {
      say('backgroundAbilityBonus',
        'Background increases must be +2 and +1 to two abilities, or +1 to three.');
    }
    for (const a of ABILITIES) {
      const bonus = draft.backgroundAbilityBonus[a] ?? 0;
      if (bonus > 0 && !bg.abilityOptions.includes(a)) {
        say('backgroundAbilityBonus',
          `${bg.name} increases only ${bg.abilityOptions.map(abilityLabel).join(', ')}, not ${abilityLabel(a)}.`);
      }
    }
  }

  if (cls) {
    validateSubclass(draft, cls, issues);
    validateSkills(draft, cls, bg, issues);
    validateEquipment(draft, cls, bg, issues);
    validateSpells(draft, cls, issues);
    validateArmor(draft, cls, issues);
  }

  return issues;
}

function validateAbilities(draft                , issues                   )       {
  const say = (message        ) => issues.push({ field: 'abilities', message, severity: 'error' });
  const base = draft.baseAbilities;

  for (const a of ABILITIES) {
    const score = base[a];
    if (!Number.isInteger(score)) { say(`${abilityLabel(a)} must be a whole number.`); continue; }
  }

  if (draft.abilityMethod === 'standard-array') {
    const used = ABILITIES.map(a => base[a]).sort((x, y) => y - x);
    const want = [...STANDARD_ARRAY].sort((x, y) => y - x);
    if (used.join() !== want.join()) {
      say(`The standard array is ${STANDARD_ARRAY.join(', ')}, each used once.`);
    }
    return;
  }

  if (draft.abilityMethod === 'point-buy') {
    for (const a of ABILITIES) {
      const score = base[a];
      if (score < POINT_BUY.min || score > POINT_BUY.max) {
        say(`Point buy allows ${POINT_BUY.min} to ${POINT_BUY.max}; ${abilityLabel(a)} is ${score}.`);
      }
    }
    const spent = pointBuySpent(base);
    if (spent > POINT_BUY.budget) {
      say(`Point buy allows ${POINT_BUY.budget} points; this spends ${spent}.`);
    }
    return;
  }

  // Manual entry is the power-user escape hatch, so it only checks the bounds
  // an ability score can have at all.
  for (const a of ABILITIES) {
    const score = base[a];
    if (score < 1 || score > 20) say(`${abilityLabel(a)} must be from 1 to 20.`);
  }
}

function validateSubclass(draft                , cls     , issues                   )       {
  const say = (message        ) => issues.push({ field: 'subclass', message, severity: 'error' });

  if (draft.level < cls.subclassLevel) {
    if (draft.subclassKey) {
      say(`A ${cls.name} chooses a subclass at level ${cls.subclassLevel}, not ${draft.level}.`);
    }
    return;
  }
  if (!draft.subclassKey) { say(`Choose a ${cls.name} subclass.`); return; }
  if (!cls.subclasses.some((s     ) => s.key === draft.subclassKey)) {
    say(`${JSON.stringify(draft.subclassKey)} is not a ${cls.name} subclass.`);
  }
}

function validateSkills(draft                , cls     , bg     , issues                   )       {
  const say = (message        ) => issues.push({ field: 'skills', message, severity: 'error' });
  const choose = cls.skills?.choose ?? 0;
  const from           = cls.skills?.from ?? [];

  if (draft.skillChoices.length !== choose) {
    say(`Choose ${choose} skill${choose === 1 ? '' : 's'}; ${draft.skillChoices.length} chosen.`);
  }
  for (const key of draft.skillChoices) {
    if (!from.includes(key)) say(`A ${cls.name} cannot choose ${skillName(key)}.`);
  }
  if (new Set(draft.skillChoices).size !== draft.skillChoices.length) {
    say('The same skill is chosen twice.');
  }
  // The background grants its skills outright, so spending a class choice on
  // one of them wastes it. A warning rather than an error: the rules permit it,
  // and a builder that refused to finish a legal character over it would be
  // wrong. Silence would hide the overlap, which is the actual problem.
  for (const key of draft.skillChoices) {
    if (bg?.skills?.includes(key)) {
      issues.push({
        field: 'skills',
        severity: 'warning',
        message: `${bg.name} already grants ${skillName(key)}; the class choice is wasted.`,
      });
    }
  }
}

/** Class and background each offer their own lettered branch; both are picked. */
function validateEquipment(draft                , cls     , bg     , issues                   )       {
  const check = (field        , source     , chosen               , label        ) => {
    if (!source?.equipment?.length) return;
    if (!chosen) {
      issues.push({ field, severity: 'error', message: `Choose ${label} equipment.` });
      return;
    }
    if (!source.equipment.some((e     ) => e.label === chosen)) {
      issues.push({
        field,
        severity: 'error',
        message: `${source.name} has no equipment option ${JSON.stringify(chosen)}.`,
      });
    }
  };
  check('equipment', cls, draft.equipmentChoice, 'starting');
  check('backgroundEquipment', bg, draft.backgroundEquipmentChoice, `${bg?.name ?? 'background'}`);
}

/**
 * Armour training, as far as the bundle can tell.
 *
 * Only the *base class* list is known. Subclasses can grant more training, and
 * the SRD does not carry those grants: the 2024 PHB's Life Domain gives a
 * Cleric Heavy Armor Training, but SRD 5.2.1's Life Domain has five features
 * and that is not one of them. The party's own Brother Oram is a level 5 Life
 * Domain Cleric in chain mail — legal at the table, unverifiable from here.
 *
 * So this warns rather than errors. A builder that refused to finish a legal
 * character because the bundled subset cannot see the feature that permits it
 * would be wrong, and wrong in a way the player could do nothing about. The
 * warning names the subclass as the thing to check, which is the actual
 * question.
 */
function validateArmor(draft                , cls     , issues                   )       {
  const training           = cls.armorTraining ?? [];
  const warn = (message        ) => issues.push({ field: 'armor', message, severity: 'warning' });

  if (draft.armor) {
    let armor     ;
    try {
      armor = item(draft.armor);
    } catch {
      // An unknown key is a different kind of problem: nothing can use it.
      issues.push({
        field: 'armor',
        severity: 'error',
        message: `No armor in the bundle with key ${JSON.stringify(draft.armor)}.`,
      });
      return;
    }
    if (!training.includes(armor.category)) {
      warn(`A ${cls.name} is not trained in ${armor.category} armor (${armor.name})`
        + `${draft.subclassKey ? '; check whether the subclass grants it' : ''}.`);
    }
  }
  if (draft.shield && !training.includes('shield')) {
    warn(`A ${cls.name} is not trained with Shields.`);
  }
}

// ----------------------------------------------------------------- spells

                              
              
               
                
                 
                         
                  
                                                                         
                           
 

/**
 * The highest spell level this character can cast, from the slot table.
 *
 * Pact Magic is shaped differently from the others — `[slots, atLevel]` rather
 * than a slot count per level — because a Warlock's slots are all the same
 * level. Reading it like a full caster's row would say a level 5 Warlock casts
 * 2nd-level spells when they actually cast 3rd.
 */
export function maxSpellLevel(draft                )         {
  const cls = classOf(draft);
  if (!cls?.spellcasting) return 0;
  const table = rules().spellSlots;

  if (cls.casterType === 'PACT') {
    const row = table.pact?.[draft.level];
    return row ? row[1] : 0;
  }
  const row = cls.casterType === 'FULL' ? table.full?.[draft.level]
    : cls.casterType === 'HALF' ? table.half?.[draft.level]
      : null;
  return row ? row.length : 0;
}

/**
 * The spells this character may choose from, as the builder should list them.
 *
 * `kind: 'cantrip'` is level 0; `'prepared'` is everything from 1 up to what
 * the slots reach. Subclass spells are marked rather than hidden: they are on
 * the list, already prepared, and the player should see why they cannot
 * unpick them.
 */
export function spellsFor(draft                , kind                        )                {
  const cls = classOf(draft);
  if (!cls?.spellcasting) return [];

  const ceiling = maxSpellLevel(draft);
  const granted = alwaysPreparedFor(draft);

  return (content().spells         )
    .filter(s => (s.classes ?? []).includes(cls.name))
    .filter(s => (kind === 'cantrip' ? s.level === 0 : s.level >= 1 && s.level <= ceiling))
    .map(s => ({
      key: s.key,
      name: s.name,
      level: s.level,
      school: s.school,
      concentration: !!s.concentration,
      ritual: !!s.ritual,
      ...(granted.has(s.name.toLowerCase()) ? { alwaysPrepared: true } : {}),
    }))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

/**
 * Spells the subclass grants outright by this level, lowercased for matching.
 *
 * These are always prepared and do not count against the class's limit, so
 * they have to come off the total before it is compared. Missing this is how a
 * legal Life Domain Cleric ends up looking three spells over.
 */
export function alwaysPreparedFor(draft                )              {
  const out = new Set        ();
  const cls = classOf(draft);
  const subclass = cls?.subclasses?.find((s     ) => s.key === draft.subclassKey);
  const table = subclass?.alwaysPrepared;
  if (!table) return out;

  for (const [level, spells] of Object.entries(table)) {
    if (Number(level) > draft.level) continue;
    for (const name of spells            ) out.add(name.toLowerCase());
  }
  return out;
}

function validateSpells(draft                , cls     , issues                   )       {
  const casting = cls.spellcasting;
  if (!casting) {
    if (draft.cantrips.length || draft.preparedSpells.length) {
      issues.push({ field: 'spells', message: `A ${cls.name} does not cast spells.`, severity: 'error' });
    }
    return;
  }

  const allowedCantrips = casting.cantripsByLevel?.[draft.level] ?? 0;
  const allowedPrepared = casting.preparedByLevel?.[draft.level] ?? 0;

  if (draft.cantrips.length !== allowedCantrips) {
    issues.push({
      field: 'cantrips',
      severity: 'error',
      message: `A level ${draft.level} ${cls.name} knows ${allowedCantrips} cantrips; ${draft.cantrips.length} chosen.`,
    });
  }
  // §4.1 names this one explicitly: you cannot prepare more than allowed.
  // Subclass spells are always prepared and are free, so they come off first.
  const granted = alwaysPreparedFor(draft);
  const counted = draft.preparedSpells.filter(s => !granted.has(s.toLowerCase()));
  if (counted.length > allowedPrepared) {
    const free = draft.preparedSpells.length - counted.length;
    issues.push({
      field: 'prepared',
      severity: 'error',
      message: `A level ${draft.level} ${cls.name} prepares ${allowedPrepared} spells; ${counted.length} chosen`
        + `${free ? ` (${free} more are always prepared and do not count)` : ''}.`,
    });
  }

  // §4.1: "validated against class rules and level". A count alone would let a
  // level 1 Wizard prepare Fireball, or a Cleric prepare a Wizard spell.
  const known = (kind                        ) =>
    new Set(spellsFor(draft, kind).map(s => s.name.toLowerCase()));

  const offList = (chosen          , kind                        , field        ) => {
    const allowed = known(kind);
    for (const name of chosen) {
      if (allowed.has(name.toLowerCase())) continue;
      // Say which of the two reasons it is, because they need different fixes.
      const elsewhere = (content().spells         ).find(
        s => s.name.toLowerCase() === name.toLowerCase());
      const reason = !elsewhere ? 'is not in the bundle'
        : !(elsewhere.classes ?? []).includes(cls.name) ? `is not a ${cls.name} spell`
          : `is ${ordinal(elsewhere.level)} level, above what a level ${draft.level} ${cls.name} can cast`;
      issues.push({ field, severity: 'error', message: `${name} ${reason}.` });
    }
  };

  offList(draft.cantrips, 'cantrip', 'cantrips');
  offList(draft.preparedSpells, 'prepared', 'prepared');

  for (const [chosen, field] of [[draft.cantrips, 'cantrips'], [draft.preparedSpells, 'prepared']]         ) {
    const seen = new Set(chosen.map(s => s.toLowerCase()));
    if (seen.size !== chosen.length) {
      issues.push({ field, severity: 'error', message: 'The same spell is chosen twice.' });
    }
  }
}

/** Only errors block; warnings are advice. */
export const errorsOf = (issues                   )                    =>
  issues.filter(i => i.severity === 'error');

export const warningsOf = (issues                   )                    =>
  issues.filter(i => i.severity === 'warning');

export const isComplete = (draft                )          => errorsOf(validate(draft)).length === 0;

// ------------------------------------------------------------------ finish

/**
 * The finished character, in the shape `deriveCharacter` already consumes.
 *
 * This throws on an invalid draft rather than producing a character that
 * quietly breaks a rule. Callers that want to show problems should call
 * `validate` — which never throws — and only come here once it is empty.
 */
export function toCharacterDef(draft                )               {
  const issues = errorsOf(validate(draft));
  if (issues.length) {
    throw new Error(
      `this draft is not a legal character:\n  ${issues.map(i => `${i.field}: ${i.message}`).join('\n  ')}`,
    );
  }

  const cls = classOf(draft) ;
  const bg = backgroundOf(draft) ;
  const species = speciesOf(draft) ;
  const subclass = draft.subclassKey
    ? cls.subclasses.find((s     ) => s.key === draft.subclassKey)
    : null;

  // Class choices and background grants both end up as plain proficiencies;
  // the distinction matters while choosing and not afterwards.
  const skills = [...new Set([...draft.skillChoices, ...bg.skills])];

  return {
    key: draft.key,
    name: draft.name.trim(),
    class: cls.name,
    subclass: subclass?.name,
    level: draft.level,
    species: species.name,
    background: bg.name,
    abilities: finalAbilities(draft),
    saveProficiencies: cls.saveProficiencies,
    skills,
    armor: draft.armor,
    shield: draft.shield,
    weapons: draft.weapons,
    spellcasting: cls.spellcasting
      ? {
        ability: cls.spellcasting.ability,
        cantrips: draft.cantrips,
        prepared: draft.preparedSpells,
      }
      : undefined,
  };
}

/**
 * Ability modifiers for a draft, so a builder can show them changing before the
 * character is legal enough to derive.
 */
export function draftMods(draft                )                {
  const finals = finalAbilities(draft);
  return Object.fromEntries(ABILITIES.map(a => [a, abilityMod(finals[a])]))                 ;
}
