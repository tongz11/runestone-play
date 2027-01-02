// Somebody the player makes themself (D131): for a place in a new party, or as a
// mercenary the barkeep finds. `makeHire` fills in whatever was left open, so a
// name and a class are enough; what was chosen is held to the same rules as any
// character (`validate` in build.ts, `takeFeat`, `choose`).
//
// `choicesFor` is the other half: what stands now, and what else it could be, for
// a screen to draw. The screen sends back what it was shown, with one thing changed.
import { Rng } from './rng.js?v=mye1qhee';
import { asCaster, campaignContent, casterOf, characterOptions, content, spell } from './content.js?v=mye1qhee';
import { alwaysPreparedFor, errorsOf, finalAbilities, POINT_BUY, pointBuySpent, spellsFor, toCharacterDef, validate } from './build.js?v=mye1qhee';
                                                 
import { deriveCharacter } from './character.js?v=mye1qhee';
                                                   
import { alwaysOf, chosenKnows, chosenTraining, classRow, hireClasses, optionsFor, taught } from './classes.js?v=mye1qhee';
import { combatantFromCharacter } from './combatant.js?v=mye1qhee';
import { featTraining, kinFeats, originOf, takeFeat, usualChoice } from './feats.js?v=mye1qhee';
                                                       
import { gearFor, looksFor, lookOf, makeHire, worth } from './hires.js?v=mye1qhee';
                                                  
import { choose, pickSlots } from './picks.js?v=mye1qhee';
                                                  
import { hasResolvableEffect, playable, spellData } from './spells.js?v=mye1qhee';
                                                         
                                                  
                                                    

/** A character the player asked for: what they settled, and whose picture they borrow. */
                                      
               
                   
                  
                                                                
                            
                                                                                 
                              
                                                                  
                                   
 

                                                                                                                                      
const no = (...reasons          )       => ({ ok: false, reasons });

/** An answer to a class's question, with what else it changes on the sheet: training, and cantrips still to be chosen. */
export function answer(d              , kind                  , answers          )                                                                               {
  const made = choose(d, kind, answers);
  if ('problem' in made) return made;
  const { order } = made.picks, first = kind === 'order', then = { ...d, picks: made.picks };
  return {
    picks: made.picks,
    training: [...chosenTraining(then), ...(first && order === 'protector' ? ['heavy', 'martial'] : [])],
    cantrips: chosenKnows(then) - chosenKnows(d) + (first && order === 'thaumaturge' ? 1 : 0),
  };
}

const learn = (d              , o                              , from                   )               => {
  const got = o && takeFeat(d, { ...usualChoice(d, o), from });
  return got && 'def' in got ? { ...d, ...got.def } : d;
};

export function overAllowance(armor               , shield         , weapons          )           {
  const most = campaignContent().settings.gearAllowance, cost = worth(armor, shield, weapons);
  return cost > most ? [`their gear is worth ${cost} gold, and nobody starts with more than ${most}`] : [];
}

/** Whether a spell does anything on the board when somebody like this casts it. */
const works = (d              )                              => {
  const c = combatantFromCharacter(deriveCharacter(d));
  return name => { const s = spellData(name); return playable(s, c) || hasResolvableEffect(s, c); };
};

/** Where the class has no list of its own, what was drawn is swapped for spells that do something in a fight. */
function usefulSpells(draft                , want        , rng     )                 {
  if (!asCaster(optionsFor(want.class), draft.subclassKey).spellcasting || classRow(want.class) .spells?.length) return draft;
  const does = works(toCharacterDef(draft)), free = alwaysPreparedFor(draft), out = { ...draft };
  const better = (had          , kind                        )           => {
    const kept = had.filter(n => free.has(n.toLowerCase()) || does(n)), spare = spellsFor(draft, kind).map(s => s.name).filter(n => !had.includes(n) && !free.has(n.toLowerCase()) && does(n));
    while (kept.length < had.length && spare.length) kept.push(...spare.splice(rng.roll(spare.length) - 1, 1));
    return [...kept, ...had.filter(n => !kept.includes(n))].slice(0, had.length);
  };
  if (!want.cantrips) out.cantrips = better(draft.cantrips, 'cantrip');
  if (!want.prepared) out.preparedSpells = better(draft.preparedSpells, 'prepared');
  return out;
}

const texts = (x         )           => (Array.isArray(x) ? x.map(String) : []);

/** What came in, held to its shape: it is a page's word, and `validate` only judges the rest. */
function tidy(want        )                  {
  const out         = { ...want, name: String(want.name ?? '').trim(), among: undefined };
  for (const k of ['skills', 'cantrips', 'prepared']         ) if (want[k] !== undefined) out[k] = texts(want[k]);
  if (want.scores && !['standard-array', 'point-buy'].includes(want.scores.method)) return 'ability scores come from the standard array or point buy';
  const opts = characterOptions(), called = (list        , name        ) => Object.values     (list).some(x => x.name === name);
  if (want.background !== undefined && !called(opts.backgrounds, want.background)) return `there is no background called ${JSON.stringify(want.background)}`;
  return out;
}

/** Turn what a player asked for into a sheet, or say what is wrong with it. */
export function make(c          , asked        )       {
  if (!hireClasses().includes(asked.class)) return no(`nobody can be hired as ${JSON.stringify(asked.class)}`);
  const want = tidy(asked);
  if (typeof want === 'string') return no(want);
  if (!want.name) return no('they need a name');
  if (want.name.length > 28) return no('that name is too long');
  if (want.sprite && !looksFor(want.class).includes(want.sprite)) return no('that look does not suit them');
  const { seed } = new Rng(c.seed).fork(`custom-${c.met.length}`);
  let draft = { ...makeHire(seed, c.level, want), key: `custom-${c.met.length + 1}` };
  const wrong = [...errorsOf(validate(draft)).map(i => i.message), ...overAllowance(draft.armor, draft.shield, draft.weapons.map(w => w.key))];
  if (wrong.length) return no(...wrong);
  draft = usefulSpells(draft, want, new Rng(seed).fork('spells'));

  let sheet = toCharacterDef(draft), cantrips = 0;
  const own = want.feat && originOf(sheet);
  if (own) {
    const { feat: _f, from: _r, ...chose } = want.feat , usual = usualChoice(sheet, own, chose.list);
    if (chose.list && own.lists && !own.lists.some(l => l.name === chose.list)) return no(`${want.name}'s background does not teach that`);
    const got = takeFeat(sheet, { ...usual, ...chose, feat: own.name, from: 'background' });
    if ('problem' in got) return no(got.problem);
    sheet = { ...sheet, ...got.def };
  } else sheet = learn(sheet, originOf(sheet), 'background');
  const others = kinFeats(sheet), other = others.find(o => o.name === want.second?.feat);
  if (other) {
    const { feat: _f, from: _r, ...chose } = want.second ;
    // What came of the background or their skills since may have taken what was chosen here.
    if (chose.list && !other.lists?.some(l => l.name === chose.list)) for (const k of ['list', 'cantrips', 'spell']         ) delete chose[k];
    if (chose.skills?.some(k => !other.skills?.from.some(s => s.key === k))) delete chose.skills;
    const got = takeFeat(sheet, { ...usualChoice(sheet, other, chose.list), ...chose, feat: other.name, from: 'species' });
    if ('problem' in got) return no(got.problem);
    sheet = { ...sheet, ...got.def };
  } else sheet = learn(sheet, others[0], 'species');
  // Lists first: a skill learned from one may be doubled by another answer.
  for (const [kind, answers] of Object.entries(want.picks ?? {}).sort(([a], [b]) => Number(b.startsWith('options:')) - Number(a.startsWith('options:')))) {
    // The same goes for what their people ask.
    const slot = pickSlots(sheet).find(s => s.kind === kind);
    if (slot?.kin && texts(answers).some(k => !slot.options.some(o => o.key === k))) continue;
    const got = answer(sheet, kind                    , texts(answers));
    if ('problem' in got) return no(got.problem);
    cantrips += got.cantrips;
    sheet = { ...sheet, picks: got.picks, ...(got.training.length ? { training: [...new Set([...(sheet.training ?? []), ...got.training])] } : {}) };
  }
  return { ok: true, draft, sheet, look: want.sprite ? { sprite: want.sprite } : lookOf(seed, want.class), cantrips };
}

// ------------------------------------------------------------- for a screen

                                                                                                        
/** What stands for somebody being made, `now` in the words `Custom` uses, and what each part could be instead. */
                          
                                                                                                                                                                           
                                                                                            
                                                                                                   
                                                                                        
                                                                                                                    
                                                                                                          
                                                                                  
                         
                                                        
                      
                                                 
                                                                
                    
                                                                                               
 

const firstOf = (text         )         => String(text ?? '').trim();
/** A subclass's own features, with a pack's plain words for each or else the rules' text. */
function featuresIn(cls        , subclass        )                                            {
  const book = (content().classes         ).find(x => x.name === subclass && x.subclassOf === cls), out                                            = [], seen = new Set        ();
  const put = (level        , name        , does        ) => { if (!seen.has(name)) { seen.add(name); out.push({ level, name, does }); } };
  for (const [level, list] of Object.entries       (book?.featuresByLevel ?? {})) for (const f of list) if (Number(level) <= 12) put(Number(level), f.name, firstOf(book.features?.find((x     ) => x.key === f.key)?.desc));
  if (!book) for (const f of (content().packs ?? []).flatMap(p => p.features)) if (f.class === cls && f.subclass === subclass && f.level <= 12) put(f.level, f.name, firstOf(f.missing ?? f.card));
  return out.sort((a, b) => a.level - b.level);
}

/** What being one of a people does here, from the packs; and of what the rules give them, what nothing here uses. */
function kinOf(s     )                             {
  const own = (content().packs ?? []).flatMap(p => p.features).filter(f => f.species === s.name && !f.if), played = new Set(own.flatMap(f => [f.name, ...(f.covers ?? [])]));
  return {
    name: s.name,
    traits: own.map(f => ({ name: f.level > 1 ? `${f.name}, from level ${f.level}` : f.name, does: firstOf(f.card) })),
    idle: (s.traits ?? []).map((t     ) => t.name).filter((n        ) => !played.has(n)),
  };
}

/** What a background's feat does, or that there is none of that name here. */
const taughtBy = (feat               )         => {
  const f = (content().packs ?? []).flatMap(p => p.feats ?? []).find(x => x.name === String(feat).replace(/ \(.+\)$/, ''));
  return !f || f.missing ? 'This feat is not part of the game' : f.card ?? '';
};

export function choicesFor(made                             )          {
  const { draft, sheet } = made, opts = characterOptions(), cls = casterOf(sheet.class, sheet.subclass), bg = opts.backgrounds[draft.backgroundKey ];
  const called = (key        )         => opts.skills.find((s     ) => s.key === key)?.name ?? key;
  const free = alwaysPreparedFor(draft), own = sheet.feats?.find(t => t.from === 'background'), other = sheet.feats?.find(t => t.from === 'species');
  const does = cls.spellcasting ? works(sheet) : () => true;
  const asSpell = (s                                 )              => {
    const raw = spell(s.name);
    return { name: s.name, level: s.level, does: firstOf(raw.description), works: does(s.name), note: [raw.school, raw.rangeText, raw.concentration && 'Concentration'].filter(Boolean).join(' · ') };
  };
  const { feats: _f, picks: _p, ...untaught } = sheet;
  const slots = pickSlots(sheet);
  return {
    now: {
      subclass: sheet.subclass , species: sheet.species , background: bg.name, scores: { method: draft.abilityMethod                                  , base: draft.baseAbilities }, bonus: draft.backgroundAbilityBonus,
      skills: draft.skillChoices, cantrips: draft.cantrips, prepared: draft.preparedSpells.filter(n => !free.has(n.toLowerCase())),
      ...(own ? { feat: own } : {}), ...(other ? { second: other } : {}), ...(sheet.picks ? { picks: Object.fromEntries(slots.filter(p => p.chosen >= p.count).map(p => [p.kind, p.now])) } : {}),
    },
    subclasses: cls.subclasses.map((s     ) => ({ name: s.name, features: featuresIn(sheet.class, s.name) })),
    species: Object.values     (opts.species).filter(s => !s.isSubspecies).map(kinOf),
    backgrounds: Object.values     (opts.backgrounds).map(b => ({ name: b.name, card: b.card ?? '', feat: b.feat ?? '', does: taughtBy(b.feat), skills: b.skills.map(called), abilities: b.abilityOptions })),
    scores: { final: finalAbilities(draft), primary: cls.primaryAbility, budget: POINT_BUY.budget, spent: pointBuySpent(draft.baseAbilities), bonusTo: bg.abilityOptions },
    skills: { count: cls.skills.choose, from: cls.skills.from.filter((k        ) => !bg.skills.includes(k)).map((key        ) => ({ key, name: called(key) })), had: bg.skills.map(called) },
    feat: originOf(untaught),
    second: other ? kinFeats({ ...sheet, feats: sheet.feats .filter(t => t !== other) }) : [],
    gear: gearFor(sheet.class, [...sheet.training ?? [], ...featTraining(sheet), ...taught(sheet)]),
    picks: slots,
    spells: cls.spellcasting ? {
      cantrips: draft.cantrips.length, prepared: cls.spellcasting.preparedByLevel[draft.level],
      always: [...new Set([...draft.preparedSpells.filter(n => free.has(n.toLowerCase())), ...alwaysOf(sheet)])],
      from: [...spellsFor(draft, 'cantrip'), ...spellsFor(draft, 'prepared').filter(s => !s.alwaysPrepared)].map(asSpell),
    } : null,
  };
}
