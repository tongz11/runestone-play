// A player's own pack file (D129): read as something nobody here wrote.
//
// It is data, and nothing in it is ever run. Everything a file may say is written out below
// with what it may be: a word that is not here is "not supported yet", and only the part that
// asked for it is left out; a known word with a value that cannot be is a mistake, and the
// file is sent back with a sentence that names the feature. So what comes out of here is
// plain, small and bounded, and the engine can read it like a pack of ours.
//
// docs/PACK-FILE.md is the same list for whoever writes a file.
import { characterOptions, content, packsHere, shelve, unshelve } from './content.js?v=mye1qhee';
import { deriveCharacter,                   } from './character.js?v=mye1qhee';
import { combatantFromCharacter } from './combatant.js?v=mye1qhee';
import { FLAGS } from './features.js?v=mye1qhee';
import { FEAT_KINDS, withRaised } from './feats.js?v=mye1qhee';
import { MOMENTS, REACHES } from './magic.js?v=mye1qhee';
import { ORDERS } from './effects.js?v=mye1qhee';
import { packSpell, powerProblems, powerSpell,                                } from './pack-powers.js?v=mye1qhee';
import { packProblems,                                                  } from './packs.js?v=mye1qhee';
import { STYLES } from './picks.js?v=mye1qhee';
import { sumOfDice } from './campaign-content.js?v=mye1qhee';
import { LEANS, ROLLS, WHEN, WHOSE } from './reacts.js?v=mye1qhee';
import { hasResolvableEffect, playable, spellData } from './spells.js?v=mye1qhee';

/** The longest file that is read, in letters. */
export const LONGEST = 600_000;
const DEEPEST = 12, MOST_PARTS = 60_000, MOST_FEATURES = 600, MOST_FEATS = 200, MOST_SAID = 12;

                                                
/** Looks at one value. What is unknown goes to `odd`, what is a mistake to `wrong`. */
                                                      

const plain = (x         )                           => typeof x === 'object' && x !== null && !Array.isArray(x);
const needs = (what        , fine                     )        => (v, at, out) => { if (!fine(v)) out.wrong.push(`"${at}" has to be ${what}`); };
const whole = (least        , most        )        => needs(`a whole number from ${least} to ${most}`, v => Number.isInteger(v) && v >= least && v <= most);
const yes = needs('true', v => v === true);
const oneOf = (list                   )        => (v, at, out) => {
  if (typeof v !== 'string') out.wrong.push(`"${at}" has to be a word`);
  else if (!list.includes(v)) out.odd.push(`"${at}": "${short(v)}"`);
};
const many = (each       , most = 20)        => (v, at, out) => {
  if (!Array.isArray(v) || !v.length || v.length > most) out.wrong.push(`"${at}" has to be a list of 1 to ${most}`);
  else for (const x of v) each(x, at, out);
};
/** An object with these fields and no others. `must` are the ones it cannot do without. */
const shape = (fields                       , must           = [])        => (v, at, out) => {
  if (!plain(v)) { out.wrong.push(`"${at}" has to be a group in { }`); return; }
  for (const k of must) if (!(k in v)) out.wrong.push(`"${at}" needs "${k}"`);
  for (const [k, x] of Object.entries(v)) if (Object.hasOwn(fields, k)) fields[k](x, k, out); else out.odd.push(`"${short(k)}" in "${at}"`);
};
const both = (...checks         )        => (v, at, out) => { for (const c of checks) c(v, at, out); };
/** Something for each of a few known words. */
const byWord = (words                   , each       )        => shape(Object.fromEntries(words.map(w => [w, each])));

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const DAMAGE = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'];
const CONDITIONS = ['blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'paralyzed', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious', 'goaded'];
const SKILLS = ['acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleight-of-hand', 'stealth', 'survival'];
const SCHOOLS = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation'];
const ability = oneOf(ABILITIES), damage = oneOf(DAMAGE), sway = oneOf(['advantage', 'disadvantage']), feet = whole(0, 300);

/**
 * A number, or one that depends on who has it (`Amount`, packs.ts). `most` holds for each number written, and for
 * "level" (20 at most) and an ability (5): where that would be too many, neither can be used.
 */
const amount = (least        , most        )        => (v, at, out) => {
  const one = (x         )          => (x === 'level' && most >= 20) || (ABILITIES.includes(x          ) && most >= 5) || (Number.isInteger(x) && (x          ) >= least && (x          ) <= most);
  if (one(v) || (Array.isArray(v) && v.length > 0 && v.length <= 6 && v.every(one))) return;
  if (plain(v) && Object.keys(v).length === 1 && 'column' in v) { text(40)(v.column, 'column', out); return; }
  const rows = plain(v) ? Object.entries(v) : [];
  if (rows.length && rows.length <= 20 && rows.every(([l, n]) => /^([1-9]|1\d|20)$/.test(l) && one(n) && n !== 'level')) return;
  out.wrong.push(`"${at}" has to be a whole number from ${least} to ${most}, "level", an ability, or a table by level`);
};
/** Dice as they are written: "2d6" or "1d8+2". */
const dice = needs('dice like "1d6" or "2d8+3", 20 of them at most', v => {
  if (v === 'pb') return true;
  const m = typeof v === 'string' && /^(\d{1,2})d(\d{1,2})(?:\+(\d{1,2}))?$/.exec(v);
  return Boolean(m && +m[1] >= 1 && +m[1] <= 20 && +m[2] >= 2 && +m[2] <= 20);
});
const die = whole(2, 20), aDie = amount(1, 20), count = whole(1, 20);

const text = (most        )        => needs(`words, ${most} letters at most`, v => typeof v === 'string' && v.length > 0 && v.length <= most && !/[\u0000-\u001f\u007f]/.test(v));
/** What things go by: shown, looked up and sent back by the page, so it is held to plain writing. */
const name        = needs('a name of 1 to 60 letters, without < > " \\ / or line breaks', v => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= 60 && !/[<>"\\/\u0000-\u001f\u007f]/.test(v) && !forbidden(v));
const card = text(300);
/** Words that mean something to every object there is. Never a name, and never a key. */
const forbidden = (k        )          => k in Object.prototype || k === 'prototype';
const short = (s        )         => (s.length > 40 ? `${s.slice(0, 40)}…` : s);

/** The powers of the file being read, which nothing else knows of yet. */
let theirs = new Map             ();
const theirFx = new Map             ();
/** The features of it that answer something with a Reaction. */
let theirReacts = new Set         ();
/** And the pools something is spent from. */
let theirPools = new Set         ();
const known = (n         )      => (typeof n === 'string' ? theirs.get(n.toLowerCase()) ?? content().bySpellName.get(n.toLowerCase()) : undefined);
const spellName        = (v, at, out) => {
  if (typeof v !== 'string') out.wrong.push(`"${at}" has to name a spell or a power`);
  else if (known(v)?.name !== v) out.odd.push(`the spell or power "${short(v)}"`);
};

/** Whether this build can play a spell at all, asked for somebody who casts. */
const castable = (n        )          => {
  const s = spellData(n), c = combatantFromCharacter(deriveCharacter(content().party.characters.find((d     ) => d.spellcasting)                ));
  return playable(s, c) && hasResolvableEffect(s, c);
};

const extra = shape({ count, die, type: damage, melee: yes }, ['count', 'die']);
const arm = oneOf(['heavy', 'light', 'finesse', 'thrown', 'reach', 'two-handed', 'one-handed', 'versatile', 'loading', 'slashing', 'piercing', 'bludgeoning', 'polearm', 'ammunition', 'crossbow', 'unarmed']);
/** What can be true of somebody. Only what the engine asks of a feature, and not just of a spell. */
const gives = shape({
  ac: amount(-10, 10), acAtLeast: whole(10, 25), speed: amount(-60, 60), reach: whole(5, 30), healDie: die, speedTimes: needs('0.5, 2 or 3', v => [0.5, 2, 3].includes(v)),
  attacks: sway, attacksStr: sway, attacked: sway, against: many(text(30)), onLeaving: sway, initiative: sway, deathSaves: sway,
  saves: byWord(ABILITIES, sway), saveFlat: byWord(ABILITIES, amount(-10, 10)), saveAll: whole(-10, 10), savesAgainst: many(oneOf(CONDITIONS)), checks: byWord(ABILITIES, sway),
  checksAs: shape({ ability, skills: many(oneOf(SKILLS)) }, ['ability', 'skills']), hits: extra, strikeFlat: shape({ ability, arm, flat: amount(-10, 20), only: oneOf(['alone', 'thrown']) }, ['flat']), surefoot: yes, attackedCaster: sway, jumpFeet: whole(5, 30), wields: ability, inert: yes,
  weaponLess: die, damageLess: die, resist: many(damage), immuneDamage: many(damage), immune: many(oneOf(CONDITIONS)),
  freeMove: yes, climb: yes, wades: yes, jumpTimes: whole(2, 5), seesInvisible: yes, savesCaster: oneOf(['disadvantage']), steadyTen: shape({ checks: many(ability), concentration: yes }), noOpportunity: yes, noReactions: yes, noHealing: yes, maxHealing: yes,
});
/** The same round somebody, where the number on every save may be an ability's. */
const auraGives        = (v, at, out) => { const { saveAll, ...rest } = plain(v) ? v : { x: 1 }       ; if (saveAll !== undefined) amount(-10, 10)(saveAll, 'saveAll', out); gives(rest, at, out); };
const holding = oneOf(['noHeavyArmour', 'heavyArmour', 'able', 'bare', 'shield', 'bloodied']);

/** How many, by class level: { "3": 2, "10": 3 }. */
const levels = (most        )        => needs(`a count, ${most} at most, for each level it changes at`, v => plain(v) && Object.keys(v).length > 0 && Object.entries(v).every(([l, n]) => Number(l) >= 1 && Number(l) <= 20 && Number.isInteger(n) && (n          ) >= 0 && (n          ) <= most));
/** Dice with what depends on who has them: "1d10+wis", "pbd4", or a table of those by level. 20 dice and +99 at most. */
const sum        = needs('dice like "1d10+wis", "pbd4" or "level+cha", or a table of them by level', v => sumOfDice(v) && [v].flatMap(x => (plain(x) ? Object.values(x) : [x])).every(x => String(x).split('+').every(p => { const m = /^(\d+)d(\d+)$/.exec(p) ?? /^()pbd(\d+)$/.exec(p); return m ? +(m[1] || 1) >= 1 && +(m[1] || 1) <= 20 && +m[2] >= 2 && +m[2] <= 20 : !/^\d/.test(p) || +p <= 99; })));
/** A power of this file that can be carried out without anybody aiming it. */
const powerToSetOff        = (v, at, out) => {
  spellName(v, at, out);
  const s = known(v), fx = theirFx.get(String(v).toLowerCase());
  if (s && (!s.brought || !s.art || s.swings || s.acts || fx?.strike || fx?.teleports)) out.wrong.push(`${short(String(v))} cannot be set off: only a power of this file, without a strike, a teleport, acts or swings`);
};
/** One reaction. */
function oneReact(v     , at        , out                      )       {
  const change = shape({ die: aDie, flat: amount(0, 50), count: amount(1, 10) });
  shape({
    when: oneOf(WHEN), on: many(oneOf(ROLLS)), does: shape({ add: change, take: change, less: shape({ die: aDie, flat: amount(0, 50), half: yes, count: amount(1, 10), perSlot: whole(1, 10) }), cantrip: yes, none: yes, leap: shape({ feet: amount(5, 120), to: oneOf(['away', 'foe']), walk: yes }, ['feet']), turn: shape({ save: oneOf(['wis', 'int', 'cha']), dc: (x, a, o) => { if (x !== 'spell') amount(5, 30)(x, a, o); } }, ['save', 'dc']), onto: amount(5, 60), regain: shape({ pool: name, count }, ['pool', 'count']), again: needs('true or "advantage"', x => x === true || x === 'advantage'), strike: yes, power: powerToSetOff, lean: oneOf(LEANS) }),
    costs: shape({ reaction: yes, pool: name, cost: amount(1, 20), uses: amount(1, 20), back: amount(0, 20), slot: amount(1, 9) }), range: feet, sight: yes, while: many(name), against: many(oneOf(CONDITIONS)), bloody: yes, saves: many(ability), checks: yes, types: many(damage),
    at: oneOf(['foe', 'you', 'friend', 'other']), arm: many(arm), halts: yes, whose: oneOf(WHOSE), shield: yes, stays: yes, then: powerToSetOff, plus: amount(0, 20), melee: yes, holds: arm, parries: yes,
  }, ['when', 'does'])(v, at, out);
  // One that costs nothing would answer every roll there is.
  if (plain(v) && !(plain(v.costs) && Object.keys(v.costs).length)) out.wrong.push('"reacts" needs "costs": a reaction, uses, a pool or a slot');
}

const BLOCKS                        = {
  flags: (v, at, out) => {
    if (!plain(v)) { out.wrong.push(`"${at}" has to be a group in { }`); return; }
    const most                                   = { critOn: [2, 20], swift: [-10, 20], tricks: [1, 5] };
    for (const [k, x] of Object.entries(v)) {
      if (!Object.hasOwn(FLAGS, k)) out.odd.push(`the rule "${short(k)}"`);
      else if (FLAGS[k                      ] === 'yes') yes(x, k, out); else amount(...(most[k] ?? [0, 20]                    ))(x, k, out);
    }
  },
  spells: many((v, at, out) => {
    shape({
      spell: spellName, uses: amount(0, 20), back: amount(0, 20), pool: name, cost: amount(1, 20), self: yes, plus: amount(0, 50), times: amount(1, 10), die: aDie, least: amount(0, 20), flat: amount(0, 20),
      dc: whole(5, 30), toHit: whole(-5, 20), by: ability, most: yes, opens: yes, seldom: yes, loose: yes, firm: yes, halves: yes, quick: oneOf(['bonus', 'free']), quiet: yes, while: many(name), instead: shape({ pool: name, cost: count }, ['pool', 'cost']),
    }, ['spell'])(v, at, out);
    // Something free that is done at will would never let a turn end. Only a cantrip may be.
    const s = known(v?.spell);
    if (s?.key && !s.brought && !castable(s.name)) out.odd.push(`casting ${s.name}`);
    // A power of theirs that costs a Bonus Action or an action ends by itself; one paid from a pool has what is in the pool.
    const ends = s?.brought && (s.castingTime !== 'free' || s.once);
    if (s && v.quiet && !s.brought) out.wrong.push(`"quiet" is for a power that something else sets off`);
    if (s && v.uses === undefined && !v.quiet && !ends && !(s.brought && v.pool) && !(s.level === 0 && s.key)) out.wrong.push(`"${s.name}" needs "uses": how often it can be used`);
  }, 10),
  when: many(both(shape({
    bears: name, sneak: yes,
    of: (v, at, out) => { if (!theirReacts.has(v) && !theirPools.has(v)) spellName(v, at, out); }, school: oneOf(SCHOOLS), swing: yes, inspires: yes,
    slot: needs('true or "lower"', v => v === true || v === 'lower'), regain: shape({ pool: name, count: whole(0, 20), die }, ['pool', 'count']), while: many(name), bloody: yes, arm, power: powerToSetOff, every: yes,
    via: oneOf(['spell', 'hit', 'either']), leveled: yes, list: (v, at, out) => oneOf(classes())(v, at, out), mine: yes, bound: oneOf(CONDITIONS), wounded: yes, frail: yes, drains: yes, never: many((v, at, out) => oneOf(CREATURES)(v, at, out)), asks: yes, pool: name, hitDice: whole(1, 5),
    perSlot: shape({ heal: whole(1, 10), temp: whole(1, 10), step: whole(5, 30), back: whole(1, 5) }), temp: sum, share: needs('a part, from 0.1 to 1', v => typeof v === 'number' && v >= 0.1 && v <= 1), burns: shape({ die, type: damage }, ['die', 'type']), wraps: yes, mark: name, clears: yes,
    kin: damage, chance: whole(2, 100), on: oneOf(MOMENTS), to: oneOf(REACHES), melee: needs('true or false', v => typeof v === 'boolean'), moved: feet, above: yes, hampered: yes, uses: whole(1, 20), within: feet, dice: sum, type: damage,
    condition: oneOf(CONDITIONS), push: whole(5, 60), slow: whole(5, 60), sap: yes, edge: yes, heal: sum, ac: whole(1, 10), step: whole(5, 60), slip: yes, leaves: gives, ends: (v, at, out) => (Array.isArray(v) ? many(name) : name)(v, at, out), most: (v, at, out) => (typeof v === 'string' ? ability : whole(1, 10))(v, at, out), second: yes, offTurn: yes, mastery: yes, foes: whole(1, 8), tempRolled: yes,
  }, ['on', 'to']), (v, at, out) => {
    // An attack for every hit would never end, and a slot for every spell never run out.
    if (plain(v) && v.every) for (const k of ['swing', 'slot', ...(v.perSlot ? [] : ['regain'])]) if (k in v) out.odd.push(`"every" with "${k}"`);
  }), 10),
  pools: many(shape({ name, uses: amount(0, 100), back: amount(0, 100) }, ['name', 'uses']), 5),
  trait: shape({
    reaches: shape({ arms: many(arm), feet: whole(5, 30) }, ['arms', 'feet']), stillAim: yes, unweaves: yes, sways: shape({ spell: spellName, to: oneOf(CONDITIONS) }, ['spell', 'to']), hems: name,
    bands: yes, lowly: yes, offers: yes, squeezes: die, combos: yes, floors: shape({ arms: many(arm), least: whole(2, 4), again: yes }, ['arms']), preys: oneOf(CONDITIONS), wills: yes, lobs: whole(10, 120), rises: yes, springs: yes,
    shoots: shape({ with: (v, at, out) => { if (v !== 'spell') arm(v, at, out); }, close: yes, long: yes, cover: yes, pairs: yes }, ['with']),
    strides: shape({ on: oneOf(['dash', 'disengage']), feet: whole(5, 60), clears: yes }, ['on']), absorbs: shape({ die, pb: yes, magic: yes, types: many(damage), once: yes }),
    gives, aura: shape({ feet: whole(5, 60), gives: auraGives, company: yes }, ['feet', 'gives']), while: many(name), needs: holding,
    firstHit: shape({ ability, count: amount(1, 20), die: aDie, plus: amount(0, 20), melee: needs('true or false', v => typeof v === 'boolean'), every: yes, arm, wounded: yes, anyTurn: yes, types: many(damage) }, ['count', 'die']),
    returns: damage, defers: shape({ less: amount(0, 20), die: aDie }, ['less', 'die']), ricochets: shape({ arm, within: feet }, ['arm', 'within']), torments: name, rethrows: damage,
    pierces: many(damage), halts: yes,
    another: shape({ within: feet }, ['within']), guards: yes, getsUp: shape({ ability, dc: whole(5, 30), step: whole(1, 20), perLevel: whole(1, 5) }, ['ability', 'dc', 'step', 'perLevel']),
    softens: shape({ perLevel: whole(1, 10) }, ['perLevel']), shakes: many(oneOf(CONDITIONS)), kindles: shape({ type: damage, ability }, ['type', 'ability']),
    honed: shape({ spell: spellName, adds: ability, push: whole(5, 60), farther: whole(5, 60), school: oneOf(SCHOOLS), rolls: yes, far: whole(5, 120) }), sees: shape({ dark: feet }, ['dark']),
    steadies: (v, at, out) => { if (v !== true) shape({ school: oneOf(SCHOOLS), adds: oneOf([...ABILITIES, 'spell']), never: yes })(v, at, out); },
    hushes: shape({ schools: many(oneOf(SCHOOLS)), list: (v, at, out) => oneOf(classes())(v, at, out), still: yes }, ['schools']), least: shape({ type: damage, die: whole(2, 4) }, ['type', 'die']),
    boosts: shape({ list: (v, at, out) => oneOf(classes())(v, at, out), die }, ['list', 'die']), fullest: yes, mendsOnes: yes, turns: shape({ types: many(damage), with: oneOf(['unarmed', 'shape', 'weapon']) }, ['types', 'with']),
    ward: name, castsAs: many(spellName), hearty: whole(2, 6), cooks: die,
    fells: shape({ temp: amount(1, 50), near: feet }, ['temp', 'near']), pounces: yes,
  }),
  choices: many((v, at, out) => {
    // What these would do is carried out with the dice, and paid for as a hit lands.
    if (plain(v) && !v.dice) for (const k of ['push', 'stride', 'slow']) if (k in v) out.wrong.push(`"${k}" in a choice goes with "dice"; without them write it inside "lands"`);
    if (plain(v) && v.pool && !v.lands) out.wrong.push('a choice paid from a "pool" needs "lands": what a hit does');
    shape({
    name, card, by: name, shares: name, unarmed: yes, ability, first: yes, gives, with: name, dice: shape({ count, die }, ['count', 'die']), push: whole(5, 60), stride: yes, slow: whole(5, 60), once: yes, pool: name, cost: count, sneak: whole(1, 6), shield: yes, melee: yes, moved: feet, bonus: yes,
    lands: shape({ dice: shape({ count: amount(1, 10), die: aDie, plus: amount(0, 20), type: damage }, ['count', 'die', 'type']), save: ability, dc: ability, push: whole(-60, 60), condition: oneOf(CONDITIONS), gives, until: oneOf(['theirStart', 'yourStart', 'yourEnd', 'saved']), sap: yes, calls: powerToSetOff, around: shape({ feet: whole(5, 60), of: needs('"you"', x => x === 'you'), one: yes, others: yes }, ['feet']), failed: yes, fits: yes, wakes: yes, onSave: shape({ gives, opening: yes }, ['gives']) }),
    }, ['card'])(v, at, out);
  }, 10),
  strikes: many(shape({ name, card, count: amount(1, 5), pool: name, cost: count, needs: holding }, ['name', 'card', 'count']), 5),
  sheet: shape({
    ac: whole(-5, 10), bareAc: whole(-5, 10), bareBase: shape({ add: ability, shield: yes }, ['add']), saves: whole(-5, 10), speed: whole(10, 120), hp: amount(0, 100), resist: many(damage),
    faster: shape({ feet: amount(5, 60), without: oneOf(['heavy', 'armour', 'bare']) }, ['feet', 'without']), unarmed: shape({ die: aDie, ability }, ['die', 'ability']), unarmedAs: many(damage),
    fists: shape({ die: aDie, bare: aDie }, ['die']), mediumDex: whole(2, 5), loads: arm, blade: shape({ name, die: aDie, type: damage, range: whole(10, 120), far: whole(10, 600), mastery: oneOf(['Vex', 'Nick', 'Sap', 'Slow', 'Push', 'Topple']) }, ['name', 'die', 'type']),
  }),
  reacts: (v, at, out) => (Array.isArray(v) ? many(oneReact, 4) : oneReact)(v, at, out),
  alters: many(shape({
    name, card, pool: name, cost: count, beside: yes, spares: amount(1, 10), farther: shape({ times: whole(2, 5), touch: feet }, ['times', 'touch']), rerolls: amount(1, 10), lasts: whole(2, 10),
    hinders: yes, quick: yes, seeks: yes, silent: yes, types: many(damage), raises: whole(1, 3),
    schools: many(oneOf(SCHOOLS)), list: (v, at, out) => oneOf(classes())(v, at, out), once: yes, lifts: whole(1, 3), into: many(damage), adds: amount(1, 20), hitDice: whole(1, 5),
  }, ['card']), 10),
  asks: shape({ styles: amount(1, 5), expertise: amount(1, 8), skills: amount(1, 8), from: many(oneOf(SKILLS)) }),
  always: many((v, at, out) => { spellName(v, at, out); if (known(v)?.brought && known(v).art) out.wrong.push(`${short(v)} is a power: name it under "spells"`);
    else if (known(v)?.name === v && !known(v).brought && !castable(v          )) out.odd.push(`casting ${v}`); }),
  savant: oneOf(SCHOOLS),
  wilder: shape({ cr: needs('a challenge rating, 6 at most, for each level it changes at', v => plain(v) && Object.keys(v).length > 0 && Object.entries(v).every(([l, n]) => /^([1-9]|1\d|20)$/.test(l) && typeof n === 'number' && n >= 0 && n <= 6)), ac: shape({ base: whole(8, 18), add: ability }, ['base', 'add']), temp: whole(1, 5) }),
  lists: many((v, at, out) => oneOf(classes())(v, at, out)),
  casts: shape({ ability, list: (v, at, out) => oneOf(classes())(v, at, out), slots: needs('2 or 3', v => v === 2 || v === 3), cantrips: levels(6), prepared: levels(15) }, ['ability', 'list', 'slots', 'prepared']),
  discovers: shape({ count, lists: many((v, at, out) => oneOf(classes())(v, at, out)), usual: many(spellName) }, ['count', 'lists', 'usual']),
};
const classes = ()           => Object.values     (characterOptions().classes).map(c => c.name);

// ---------------------------------------------------------------- powers of their own (pack-powers.ts)
const CREATURES = ['aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental', 'fey', 'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'undead'];
const effectDice = shape({ count, die, type: damage, melee: yes }, ['count', 'die']), typedDice = shape({ count, die, type: damage }, ['count', 'die', 'type']);
/** What a power can put on somebody: everything a feature can give, and what only makes sense for a while. */
const lends        = (v, at, out) => {
  if (!plain(v)) { out.wrong.push(`"${at}" has to be a group in { }`); return; }
  const rest                      = {};
  for (const [k, x] of Object.entries(v)) if (Object.hasOwn(FOR_A_WHILE, k)) FOR_A_WHILE[k](x, k, out); else rest[k] = x;
  gives(rest, at, out);
};
const signed = needs('a die, 4 to 12, with a minus to take it away', v => Number.isInteger(v) && [4, 6, 8, 10, 12].includes(Math.abs(v)));
const FOR_A_WHILE                        = {
  attackDie: signed, saveDie: signed, checkDie: signed, fly: whole(5, 120), acBare: whole(10, 20), attacksCaster: sway, attackedCaster: sway, checksBest: sway,
  resistOne: many(damage), eachTurn: shape({ at: oneOf(['start', 'end']), temp: (v, at, out) => { if (v !== 'mod') count(v, at, out); }, dice: typedDice }, ['at']),
  hurtsBack: typedDice, warded: ability, extraAction: yes, oneAttack: yes, oneThing: yes, oneOf: yes, deathWard: yes, trueEyes: feet, silenced: yes, noCasting: yes,
  casting: shape({ dc: whole(0, 5), attacks: sway }, ['dc', 'attacks']), marked: effectDice, order: oneOf(ORDERS),
  strikeFlat: shape({ ability, flat: (v, at, out) => { if (v !== true) whole(-10, 20)(v, at, out); } }, ['ability', 'flat']),
};
/** A creature that is called, or a companion (called.ts). Its numbers may grow with the slot, or with its master's level. */
const grows = (least        , most        )        => (v, at, out) => {
  if (Number.isInteger(v)) { whole(least, most)(v, at, out); return; }
  if (plain(v) && Object.keys(v).length && Object.keys(v).every(k => /^([1-9]|1\d|20)$/.test(k))) { for (const n of Object.values(v)) whole(least, most)(n, at, out); return; }
  const part = needs('a number from 0 to 20', x => typeof x === 'number' && x >= 0 && x <= 20);
  shape({ at: whole(0, most), per: part, above: whole(0, 20), mod: needs('true, or a part of it from 0 to 5', x => x === true || (typeof x === 'number' && x > 0 && x <= 5)), pb: yes }, ['at'])(v, at, out);
};
const look        = (v, at, out) => { if (typeof v !== 'string') out.wrong.push(`"${at}" has to name a monster of the game`); else if (!content().monsters.some((m     ) => m.name === v)) out.odd.push(`the look of "${short(v)}"`); };
const CREATURE                        = {
  name, look, kind: oneOf(CREATURES), size: oneOf(['tiny', 'small', 'medium', 'large', 'huge']), ac: grows(5, 30), hp: grows(1, 400), speed: shape({ walk: whole(0, 120), fly: whole(0, 120), climb: whole(0, 120) }, ['walk']),
  scores: (v, at, out) => { byWord(ABILITIES, whole(1, 30))(v, at, out); if (plain(v)) for (const a of ABILITIES) if (!(a in v)) out.wrong.push(`"${at}" needs "${a}"`); },
  resists: many(damage), immune: many(damage), spared: many(oneOf([...CONDITIONS, 'exhaustion'])), shares: damage, swings: grows(1, 5), count: grows(1, 8), orders: yes,
  blows: many(shape({ name, reach: whole(5, 30), range: whole(10, 300), count: grows(0, 12), die, plus: grows(0, 40), type: damage, types: many(damage), also: typedDice, slows: whole(5, 200) }, ['name', 'count', 'die', 'type']), 4),
  powers: many(shape({ name: spellName, uses: whole(1, 10), plus: grows(0, 60), type: damage }, ['name']), 6),
};
const WHOLE = ['name', 'look', 'kind', 'size', 'ac', 'hp', 'speed', 'scores', 'blows'], creature = shape(CREATURE, WHOLE);
BLOCKS.companion = creature;
BLOCKS.replaces = many(name);
BLOCKS.training = many(oneOf(['light', 'medium', 'heavy', 'shield', 'simple', 'martial', 'martial, one hand']));
const lasting = oneOf(['theirStart', 'theirEnd', 'yourStart', 'yourEnd']), forGood = byWord(['conditions', 'curses', 'spells', 'exhaustion'], () => {});
const effect = shape({
  calls: creature, words: (v, at, out) => {
    if (!plain(v) || !Object.keys(v).length || Object.keys(v).length > 8) { out.wrong.push(`"${at}" has to be a group of 1 to 8`); return; }
    for (const [k, x] of Object.entries(v)) { name(k, at, out); shape({ card, calls: shape(CREATURE) }, ['card', 'calls'])(x, k, out); }
  },
  to: oneOf(['self', 'ally', 'foe', 'either']), gives: lends, foe: lends, follows: oneOf(['hit', 'fail']), lasts: lasting, spentBy: oneOf(['attackOnIt', 'itsAttack']),
  condition: oneOf(CONDITIONS), orElse: many(oneOf(CONDITIONS)), worsens: oneOf(CONDITIONS), saveEnds: oneOf(['start', 'end', 'hurt']), wakes: yes, unseen: yes, passes: oneOf(CONDITIONS),
  onSave: shape({ gives: lends, once: yes, untilCaster: yes }, ['gives']), later: typedDice, miss: oneOf(['half']), chooses: many(damage),
  temp: shape({ count: whole(0, 20), die, flat: whole(0, 50) }, ['count', 'die']), teleports: shape({ feet: whole(5, 300), sight: yes, friend: yes }, ['feet']), hides: oneOf(['once', 'stays']),
  lifts: many(oneOf(CONDITIONS)), ends: (v, at, out) => { forGood(v, at, out); if (plain(v)) { for (const k of ['curses', 'spells', 'exhaustion']) if (k in v) yes(v[k], k, out); if ('conditions' in v) many(oneOf(CONDITIONS))(v.conditions, 'conditions', out); } },
  inspires: yes, rouses: oneOf(['strike', 'step']), strike: typedDice, topples: yes, saveNow: yes, moves: oneOf(['now', 'later']), held: (v, at, out) => { if (v !== true) die(v, at, out); }, war: yes, purges: yes, other: yes, unarmoured: yes, drains: yes, acts: many(oneOf(['dash', 'disengage', 'dodge'])),
  weapon: shape({ melee: yes, aims: yes, types: many(damage) }), zone: shape({ everybody: yes, foesOnly: yes, obscures: yes, dark: yes, gives: lends, cost: whole(1, 4), on: many(oneOf(['enter', 'start', 'end', 'appear'])) }),
  worth: whole(0, 10), stabilises: yes, withTemp: yes,
});
const POWER                        = {
  name, card, cost: oneOf(['action', 'bonus', 'free']), range: whole(5, 300), area: shape({ shape: oneOf(['sphere', 'cone', 'line', 'cube', 'emanation']), size: whole(5, 120) }, ['shape', 'size']),
  save: ability, attack: yes, half: yes, damage: dice, type: damage, heals: dice, push: shape({ feet: whole(-60, 60), from: oneOf(['you', 'middle']) }, ['feet']),
  inflicts: shape({ name: oneOf(CONDITIONS), rounds: whole(1, 10) }, ['name', 'rounds']), targets: (v, at, out) => { if (v !== 'mod') whole(1, 10)(v, at, out); }, only: oneOf(CREATURES),
  acts: many(oneOf(['dash', 'disengage', 'dodge'])), jumps: whole(2, 5), swaps: yes, draws: many(powerToSetOff, 20), swings: whole(1, 3), once: yes, offhand: yes, check: shape({ ability, skill: oneOf(SKILLS), dc: whole(5, 30), die }, ['ability', 'skill', 'dc']), strikeOf: name, medic: yes, feeds: shape({ pool: name, perLevel: whole(1, 5), least: whole(1, 9) }, ['pool']), lasts: oneOf(['1 minute', '10 minutes', '1 hour']), effect,
};
const SPELL                        = {
  level: whole(0, 9), school: oneOf(SCHOOLS), classes: (v, at, out) => { if (!Array.isArray(v) || v.length) many((x, a, o) => oneOf(classes())(x, a, o), 12)(v, at, out); }, concentration: yes, adds: yes,
  higher: shape({ dice: whole(1, 6), targets: needs('1', v => v === 1) }),
};
const MOST_POWERS = 400;

/** What an option of a list, or a feat, has besides its blocks. */
const ITS_OWN                        = { level: whole(1, 20), needs: many(name), knows: whole(1, 4) };
const IN_OPTION = ['flags', 'pools', 'spells', 'when', 'trait', 'choices', 'sheet', 'reacts', 'alters', 'always', 'companion'], IN_FEAT = [...IN_OPTION, 'strikes'];
const FEAT                        = {
  kind: oneOf(FEAT_KINDS), again: yes, raises: shape({ of: many(ability, 6), by: whole(1, 2) }, ['of', 'by']), learns: whole(1, 6), style: oneOf(Object.keys(STYLES)),
  training: many(oneOf(['light', 'medium', 'heavy', 'shield', 'simple', 'martial'])), masters: whole(1, 3), proves: yes,
  needs: shape({ level: whole(1, 20), scores: byWord(ABILITIES, whole(1, 20)), style: yes }),
  teaches: shape({ lists: many((v, at, out) => oneOf(classes())(v, at, out), 12), cantrips: whole(1, 4), usual: (v, at, out) => byWord(classes(), many(spellName))(v, at, out) }, ['lists', 'cantrips']),
};

                                                                                                     

/** Read a file somebody chose. Either a pack that can be played, or what is wrong with it in sentences. */
export function readOwnPack(source         )          {
  const no = (...problems          )          => ({ ok: false, problems: problems.length > MOST_SAID ? [...problems.slice(0, MOST_SAID), `And ${problems.length - MOST_SAID} more like these.`] : problems });
  if (typeof source !== 'string' || !source.trim()) return no('The file is empty.');
  if (source.length > LONGEST) return no(`The file is too big: ${LONGEST / 1000} thousand letters at most.`);
  let file     ;
  try { file = JSON.parse(source.replace(/^\uFEFF/, '')); } catch (err) {
    // The browser says where, one way or another.
    const said = String((err         )?.message), at = /position (\d+)/.exec(said), near = /, (?:\.\.\.)?"([\s\S]+?)"(?:\.\.\.)? is not/.exec(said);
    return no(`The file cannot be read as JSON${at ? `: look near line ${source.slice(0, +at[1]).split('\n').length}` : near ? `: look near ${near[1].replace(/\s+/g, ' ').trim()}` : ''}. A comma or a quotation mark is often what is missing.`);
  }
  const amiss = tooMuch(file);
  if (amiss) return no(amiss);
  if (!plain(file) || !Array.isArray(file.features ?? [])) return no('This is not a pack: it has no list of features.');
  const problems           = [], notYet           = [];
  /** What `run` found, as sentences about `who`; and the parts nothing here can do. */
  const look = (who        , run                      )           => {
    const out        = { odd: [], wrong: [] };
    run(out);
    problems.push(...out.wrong.map(w => `${who}: ${w}.`));
    if (out.odd.length) notYet.push(`${who}: ${out.odd.join(', ')}.`);
    return out.odd;
  };
  const called = (x     , or        )         => (typeof x?.name === 'string' && x.name ? short(x.name) : or);
  const notHere = (odd          )         => `Not supported yet: ${odd.join(', ')}`.slice(0, 200);

  look('The file', out => {
    if (file.format !== 1) out.wrong.push('"format" has to be 1');
    needs('small letters, digits and dashes, 40 at most', v => typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v) && !forbidden(v))(file.key, 'key', out);
    name(file.name, 'name', out);
    if (file.credit !== undefined) text(300)(file.credit, 'credit', out);
    for (const k of Object.keys(file)) if (!['format', 'key', 'name', 'credit', 'features', 'feats', 'backgrounds', 'powers', 'spells'].includes(k)) out.odd.push(`"${short(k)}"`);
  });

  // Before the features, which name them. One that is not supported whole is not there, and what asks for it says so.
  theirs = new Map();
  // Besides spells and powers, a reaction or a choice made with an attack can be followed: theirs, or one of ours.
  const ours = packsHere().filter(p => !p.own).flatMap(p => p.features), sent = [...(file.features ?? []), ...(Array.isArray(file.feats) ? file.feats : [])];
  theirReacts = new Set([...sent, ...ours].flatMap((f     ) => (!plain(f) ? [] : [...(f.reacts ? [f.name] : []), ...(Array.isArray(f.choices) ? f.choices.map((x     ) => x?.name ?? f.name) : [])])));
  theirPools = new Set([...sent, ...ours].flatMap((f     ) => (!plain(f) ? [] : [f.pools, f.spells].flatMap(l => (Array.isArray(l) ? l.map((x     ) => x?.pool ?? x?.name) : [])))));
  theirFx.clear();
  const powers              = [], spells              = [];
  const lists = (['powers', 'spells']         ).filter(k => file[k] !== undefined && !(Array.isArray(file[k]) && file[k].length <= MOST_POWERS));
  for (const k of lists) problems.push(`"${k}" has to be a list, ${MOST_POWERS} at most.`);
  const both                           = lists.length ? [] : [...(file.powers ?? []).map((p     , i        ) => [p, i, false]), ...(file.spells ?? []).map((p     , i        ) => [p, i, true])];
  for (const [p, i, real] of both) {
    const who = called(p, `${real ? 'Spell' : 'Power'} ${i + 1}`), before = problems.length;
    const odd = look(who, out => shape(real ? { ...POWER, ...SPELL } : POWER, ['name', 'card', 'cost', ...(real ? ['level', 'school', 'classes'] : [])])(p, real ? 'spell' : 'power', out));
    if (problems.length > before || odd.length) continue;
    problems.push(...powerProblems(p).map(w => `${who}: ${w}.`));
    const taken = content().bySpellName.get(p.name.toLowerCase());
    if (theirs.has(p.name.toLowerCase())) problems.push(`${who}: there are two powers or spells of that name.`);
    else if (taken && !(taken.brought && packsHere().every(x => x.key === file.key || ![...(x.powers ?? []), ...(x.spells ?? [])].some(y => y.name.toLowerCase() === p.name.toLowerCase())))) problems.push(`${who}: the game has a spell or a power of that name already.`);
    theirs.set(p.name.toLowerCase(), real ? packSpell(p) : powerSpell(p));
    theirFx.set(p.name.toLowerCase(), p.effect);
    if (real) spells.push(p); else powers.push(p);
  }

  const features                = [], seen = new Set        ();
  if ((file.features ?? []).length > MOST_FEATURES) problems.push(`There are more than ${MOST_FEATURES} features.`);
  else (file.features ?? []).forEach((f     , i        ) => {
    const who = called(f, `Feature ${i + 1}`);
    if (!plain(f)) { problems.push(`${who} has to be a group in { }.`); return; }
    const head      = { name: f.name, class: f.class, level: f.level };
    // Whose it is, and when: without one of these the rest means nothing.
    const lost = look(who, out => {
      name(f.name, 'name', out); whole(1, 20)(f.level, 'level', out);
      if (f.class === undefined) out.wrong.push('it does not say whose "class" it is for'); else oneOf(classes())(f.class, 'class', out);
      if (f.subclass !== undefined) { name(f.subclass, 'subclass', out); head.subclass = f.subclass; }
      if (f.card !== undefined) { card(f.card, 'card', out); head.card = f.card; }
      if (f.if !== undefined) { shape({ styles: oneOf(Object.keys(STYLES)), options: name })(f.if, 'if', out); head.if = f.if; }
      if (f.missing !== undefined) card(f.missing, 'missing', out);
    });
    if (f.missing !== undefined || lost.length) { const { if: _if, ...rest } = head; features.push({ ...rest, missing: lost.length ? notHere(lost) : f.missing }); return; }
    const out      = {}, odd           = [];
    for (const [k, v] of Object.entries(f)) {
      if (['name', 'class', 'subclass', 'level', 'card', 'if', 'missing'].includes(k)) continue;
      if (k === 'options') { out.options = optionsOf(v, who); continue; }
      const wants = look(who, o => (Object.hasOwn(BLOCKS, k) ? BLOCKS[k](v, k, o) : o.odd.push(`"${short(k)}"`)));
      if (wants.length) odd.push(...wants); else out[k] = v;
    }
    if (Object.keys(out).length) features.push({ ...head, ...out });
    else if (!odd.length) problems.push(`${who}: it does nothing. Give it something to do, or say in "missing" what it would.`);
    if (odd.length) { const { if: _if, ...rest } = head; features.push({ ...rest, missing: notHere(odd) }); }
  });

  /** One option or feat: all of it, or none of it where a part is not supported, since its card promises the whole. */
  function whole1(x     , who        , blocks          , its                       , meant      = x)      {
    if (!plain(x)) { problems.push(`${who} has to be a group in { }.`); return null; }
    const odd = look(who, out => {
      name(x.name, 'name', out); card(x.card, 'card', out);
      if (x.missing !== undefined) card(x.missing, 'missing', out);
      for (const [k, v] of Object.entries(meant)) {
        if (['name', 'card', 'missing'].includes(k)) continue;
        if (Object.hasOwn(its, k)) its[k](v, k, out); else if (blocks.includes(k)) BLOCKS[k](v, k, out); else out.odd.push(`"${short(k)}"`);
      }
    });
    if (!odd.length) return x;
    return { name: x.name, card: x.card, ...(x.kind && FEAT_KINDS.includes(x.kind) ? { kind: x.kind } : {}), missing: notHere(odd) };
  }
  function optionsOf(v     , who        )      {
    look(who, out => shape({ choose: amount(1, 10), changes: needs('"rest" or "level"', x => x === 'rest' || x === 'level'), of: needs('a list of 1 to 40', x => Array.isArray(x) && x.length > 0 && x.length <= 40) }, ['choose', 'of'])(v, 'options', out));
    if (!plain(v) || !Array.isArray(v.of) || v.of.length > 40) return v;
    return { ...v, of: v.of.map((x     , i        ) => whole1(x, `${who}, ${called(x, `option ${i + 1}`)}`, IN_OPTION, ITS_OWN)) };
  }

  const feats        = [];
  if (file.feats !== undefined && !(Array.isArray(file.feats) && file.feats.length <= MOST_FEATS)) problems.push(`"feats" has to be a list, ${MOST_FEATS} at most.`);
  else for (const [i, f] of (file.feats ?? []).entries()) {
    const who = called(f, `Feat ${i + 1}`), it = whole1(f, who, IN_FEAT, FEAT, plain(f) ? withRaised(f       ) : f);
    if (it && !it.missing && it.kind === undefined) problems.push(`${who}: it needs a "kind", one of ${FEAT_KINDS.join(', ')}.`);
    if (it) feats.push({ ...it, kind: it.kind ?? 'General' });
    if (seen.has(who)) problems.push(`${who}: there are two feats of that name.`);
    seen.add(who);
  }
  const backgrounds                   = [];
  if (file.backgrounds !== undefined && !(Array.isArray(file.backgrounds) && file.backgrounds.length <= MOST_FEATS)) problems.push(`"backgrounds" has to be a list, ${MOST_FEATS} at most.`);
  else for (const [i, b] of (file.backgrounds ?? []).entries()) {
    const who = called(b, `Background ${i + 1}`);
    if (look(who, out => shape({ name, card, raises: many(ability, 3), skills: many(oneOf(SKILLS), 2), feat: name }, ['name', 'raises', 'skills', 'feat'])(b, 'background', out)).length) continue;
    if (backgrounds.some(x => x.name === b?.name)) problems.push(`${who}: there are two backgrounds of that name.`);
    backgrounds.push(b);
  }
  if (!problems.length && !features.length && !feats.length && !backgrounds.length && !spells.length) problems.push('There is nothing in it: no features, feats, backgrounds or spells.');
  if (problems.length) return no(...problems);

  const pack       = { format: 1, key: file.key, name: file.name, ...(file.credit ? { credit: file.credit } : {}), features, ...(feats.length ? { feats } : {}), ...(backgrounds.length ? { backgrounds } : {}), ...(powers.length ? { powers } : {}), ...(spells.length ? { spells } : {}), own: true };
  // And the check every pack goes through, ours as well.
  const { own: _own, ...asAny } = pack;
  let more          ;
  try { more = packProblems(asAny, n => Boolean(known(n))); } catch { more = ['Something in it is not written the way a pack is.']; }
  return more.length ? no(...more) : { ok: true, pack, notYet };
}

/** Why something read from a file is not looked at any further: how deep it goes, how much there is, or a word it uses. */
function tooMuch(file         )                {
  let parts = 0;
  const walk = (x         , deep        )                => {
    if (typeof x !== 'object' || x === null) return null;
    if (deep > DEEPEST || (parts += Object.keys(x).length) > MOST_PARTS) return 'There is too much in the file, one thing inside another.';
    for (const [k, v] of Object.entries(x)) {
      if (!Array.isArray(x) && forbidden(k)) return `"${k}" cannot be used as a word here.`;
      const wrong = walk(v, deep + 1);
      if (wrong) return wrong;
    }
    return null;
  };
  return walk(file, 0);
}

/** Put a file on this device's shelf, in place of one of their own with the same key. */
export function addOwnPack(source         )          {
  const read = readOwnPack(source);
  if (!read.ok) return read;
  if (packsHere().some(p => p.key === read.pack.key && !p.own)) return { ok: false, problems: [`The file: its "key", ${read.pack.key}, is taken by a pack that comes with the game.`] };
  shelve(read.pack);
  return read;
}

/** Take one of their own off it. Ours stay. */
export function removeOwnPack(key         )          {
  const p = packsHere().find(x => x.key === key && x.own);
  if (p) unshelve(p.key);
  return Boolean(p);
}
