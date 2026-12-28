// A player's own pack file (D129): read as something nobody here wrote.
//
// It is data, and nothing in it is ever run. Everything a file may say is written out below
// with what it may be: a word that is not here is "not supported yet", and only the part that
// asked for it is left out; a known word with a value that cannot be is a mistake, and the
// file is sent back with a sentence that names the feature. So what comes out of here is
// plain, small and bounded, and the engine can read it like a pack of ours.
//
// docs/PACK-FILE.md is the same list for whoever writes a file.
import { characterOptions, content, packsHere, shelve, unshelve } from './content.js?v=my7rbcfw';
import { deriveCharacter,                   } from './character.js?v=my7rbcfw';
import { combatantFromCharacter } from './combatant.js?v=my7rbcfw';
import { FLAGS } from './features.js?v=my7rbcfw';
import { FEAT_KINDS } from './feats.js?v=my7rbcfw';
import { MOMENTS, REACHES } from './magic.js?v=my7rbcfw';
import { packProblems,                             } from './packs.js?v=my7rbcfw';
import { STYLES } from './picks.js?v=my7rbcfw';
import { ROLLS, WHEN } from './reacts.js?v=my7rbcfw';
import { hasResolvableEffect, playable, spellData } from './spells.js?v=my7rbcfw';

/** The longest file that is read, in letters. The whole of the open rules is not much longer. */
export const LONGEST = 200_000;
const DEEPEST = 12, MOST_PARTS = 20_000, MOST_FEATURES = 200, MOST_FEATS = 50, MOST_SAID = 12;

                                                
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
/** Something for each of a few known words. */
const byWord = (words                   , each       )        => shape(Object.fromEntries(words.map(w => [w, each])));

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const DAMAGE = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'];
const CONDITIONS = ['blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'paralyzed', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious'];
const SKILLS = ['acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleight-of-hand', 'stealth', 'survival'];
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

const known = (n         )      => (typeof n === 'string' ? content().bySpellName.get(n.toLowerCase()) : undefined);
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
/** What can be true of somebody. Only what the engine asks of a feature, and not just of a spell. */
const gives = shape({
  ac: whole(-10, 10), acAtLeast: whole(10, 25), speed: whole(-60, 60), speedTimes: needs('0.5, 2 or 3', v => [0.5, 2, 3].includes(v)),
  attacks: sway, attacksStr: sway, attacked: sway, against: many(text(30)), onLeaving: sway, initiative: sway, deathSaves: sway,
  saves: byWord(ABILITIES, sway), saveFlat: byWord(ABILITIES, whole(-10, 10)), saveAll: whole(-10, 10), savesAgainst: many(oneOf(CONDITIONS)), checks: byWord(ABILITIES, sway),
  checksAs: shape({ ability, skills: many(oneOf(SKILLS)) }, ['ability', 'skills']), hits: extra, strikeFlat: shape({ ability, flat: whole(-10, 20) }, ['ability', 'flat']),
  weaponLess: die, damageLess: die, resist: many(damage), immuneDamage: many(damage), immune: many(oneOf(CONDITIONS)),
  freeMove: yes, climb: yes, wades: yes, jumpTimes: whole(2, 5), seesInvisible: yes, noOpportunity: yes, noReactions: yes, noHealing: yes, maxHealing: yes,
});
/** The same round somebody, where the number on every save may be an ability's. */
const auraGives        = (v, at, out) => { const { saveAll, ...rest } = plain(v) ? v : { x: 1 }       ; if (saveAll !== undefined) amount(-10, 10)(saveAll, 'saveAll', out); gives(rest, at, out); };
const holding = oneOf(['noHeavyArmour', 'able', 'bare']);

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
      dc: whole(5, 30), toHit: whole(-5, 20), by: ability, most: yes, opens: yes, seldom: yes, instead: shape({ pool: name, cost: count }, ['pool', 'cost']),
    }, ['spell'])(v, at, out);
    // Something free that is done at will would never let a turn end. Only a cantrip may be.
    const s = known(v?.spell);
    if (s?.key && !castable(s.name)) out.odd.push(`casting ${s.name}`);
    if (s && v.uses === undefined && !(s.level === 0 && s.key)) out.wrong.push(`"${s.name}" needs "uses": how often it can be used`);
  }, 10),
  when: many(shape({
    on: oneOf(MOMENTS), to: oneOf(REACHES), melee: needs('true or false', v => typeof v === 'boolean'), moved: feet, above: yes, hampered: yes, uses: whole(1, 20), within: feet, dice, type: damage,
    condition: oneOf(CONDITIONS), push: whole(5, 60), slow: whole(5, 60), sap: yes, edge: yes, heal: dice, ac: whole(1, 10), step: whole(5, 60), slip: yes,
  }, ['on', 'to']), 10),
  trait: shape({
    gives, aura: shape({ feet: whole(5, 60), gives: auraGives }, ['feet', 'gives']), while: many(name), needs: holding,
    firstHit: shape({ ability, count: amount(1, 20), die, wounded: yes, anyTurn: yes, types: many(damage) }, ['count', 'die']),
    another: shape({ within: feet }, ['within']), guards: yes, getsUp: shape({ ability, dc: whole(5, 30), step: whole(1, 20), perLevel: whole(1, 5) }, ['ability', 'dc', 'step', 'perLevel']),
    softens: shape({ perLevel: whole(1, 10) }, ['perLevel']), shakes: many(oneOf(CONDITIONS)), kindles: shape({ type: damage, ability }, ['type', 'ability']),
    honed: shape({ spell: spellName, adds: ability, push: whole(5, 60), farther: whole(5, 60) }, ['spell']), sees: shape({ dark: feet }, ['dark']), steadies: yes,
    fells: shape({ temp: amount(1, 50), near: feet }, ['temp', 'near']), pounces: yes,
  }),
  choices: many(shape({
    name, card, ability, first: yes, gives, with: name, dice: shape({ count, die }, ['count', 'die']), push: whole(5, 60), stride: yes, slow: whole(5, 60), once: yes, pool: name, cost: count,
    lands: shape({ save: ability, dc: ability, push: whole(5, 60), condition: oneOf(CONDITIONS), gives, until: oneOf(['theirStart', 'yourStart']), onSave: shape({ gives, opening: yes }, ['gives']) }),
  }, ['card']), 10),
  strikes: many(shape({ name, card, count: amount(1, 5), pool: name, cost: count, needs: holding }, ['name', 'card', 'count']), 5),
  sheet: shape({
    ac: whole(-5, 10), bareAc: whole(-5, 10), bareBase: shape({ add: ability, shield: yes }, ['add']), saves: whole(-5, 10), speed: whole(10, 120), hp: amount(0, 100), resist: many(damage),
    faster: shape({ feet: amount(5, 60), without: oneOf(['heavy', 'armour', 'bare']) }, ['feet', 'without']), unarmed: shape({ die: aDie, ability }, ['die', 'ability']), unarmedAs: many(damage),
  }),
  reacts: (v, at, out) => {
    const change = shape({ die: aDie, flat: amount(0, 50) });
    shape({
      when: oneOf(WHEN), on: many(oneOf(ROLLS)), does: shape({ add: change, take: change, less: change, again: needs('true or "advantage"', x => x === true || x === 'advantage'), strike: yes }),
      costs: shape({ reaction: yes, pool: name, cost: amount(1, 20), uses: amount(1, 20), back: amount(0, 20), slot: amount(1, 9) }), range: feet, sight: yes, against: many(oneOf(CONDITIONS)), checks: yes, types: many(damage),
    }, ['when', 'does'])(v, at, out);
    // One that costs nothing would answer every roll there is.
    if (plain(v) && !(plain(v.costs) && Object.keys(v.costs).length)) out.wrong.push('"reacts" needs "costs": a reaction, uses, a pool or a slot');
  },
  alters: many(shape({
    name, card, pool: name, cost: count, beside: yes, spares: amount(1, 10), farther: shape({ times: whole(2, 5), touch: feet }, ['times', 'touch']), rerolls: amount(1, 10), lasts: whole(2, 10),
    hinders: yes, quick: yes, seeks: yes, silent: yes, types: many(damage), raises: whole(1, 3),
  }, ['card', 'pool', 'cost']), 10),
  asks: shape({ styles: amount(1, 5), expertise: amount(1, 8), skills: amount(1, 8), from: many(oneOf(SKILLS)) }),
  always: many(spellName),
  lists: many((v, at, out) => oneOf(classes())(v, at, out)),
  discovers: shape({ count, lists: many((v, at, out) => oneOf(classes())(v, at, out)), usual: many(spellName) }, ['count', 'lists', 'usual']),
};
const classes = ()           => Object.values     (characterOptions().classes).map(c => c.name);

/** What an option of a list, or a feat, has besides its blocks. */
const ITS_OWN                        = { level: whole(1, 20), needs: many(name), knows: whole(1, 4) };
const IN_OPTION = ['flags', 'spells', 'when', 'trait', 'choices', 'sheet', 'reacts', 'alters', 'always'], IN_FEAT = [...IN_OPTION, 'strikes'];
const FEAT                        = {
  kind: oneOf(FEAT_KINDS), again: yes, raises: shape({ of: many(ability, 6), by: whole(1, 2) }, ['of', 'by']), learns: whole(1, 6), style: oneOf(Object.keys(STYLES)),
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
    for (const k of Object.keys(file)) if (!['format', 'key', 'name', 'credit', 'features', 'feats'].includes(k)) out.odd.push(`"${short(k)}"`);
  });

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
  function whole1(x     , who        , blocks          , its                       )      {
    if (!plain(x)) { problems.push(`${who} has to be a group in { }.`); return null; }
    const odd = look(who, out => {
      name(x.name, 'name', out); card(x.card, 'card', out);
      if (x.missing !== undefined) card(x.missing, 'missing', out);
      for (const [k, v] of Object.entries(x)) {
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
    const who = called(f, `Feat ${i + 1}`), it = whole1(f, who, IN_FEAT, FEAT);
    if (it && !it.missing && it.kind === undefined) problems.push(`${who}: it needs a "kind", one of ${FEAT_KINDS.join(', ')}.`);
    if (it) feats.push({ ...it, kind: it.kind ?? 'General' });
    if (seen.has(who)) problems.push(`${who}: there are two feats of that name.`);
    seen.add(who);
  }
  if (!problems.length && !features.length && !feats.length) problems.push('There is nothing in it: neither features nor feats.');
  if (problems.length) return no(...problems);

  const pack       = { format: 1, key: file.key, name: file.name, ...(file.credit ? { credit: file.credit } : {}), features, ...(feats.length ? { feats } : {}), own: true };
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
