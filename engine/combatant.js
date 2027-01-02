// Builds runtime combatants (§12). Party members and monsters converge on one
// shape here so that nothing downstream -- resolution, scoring, the UI -- has to
// branch on which side a creature is on.
import { content, item, monster, spell, spellHere } from './content.js?v=mye1qhee';
import { castingOf, freshUses } from './monster-spells.js?v=mye1qhee';
import { deriveCharacter } from './character.js?v=mye1qhee';
                                                       
import { featuresOf } from './features.js?v=mye1qhee';
import { featuresFor } from './packs.js?v=mye1qhee';
import { picksOf } from './picks.js?v=mye1qhee';
import { charmsFrom, triggersFrom } from './magic.js?v=mye1qhee';
import { alwaysOf, chosenAlways, discoveriesOf } from './classes.js?v=mye1qhee';
import { ABILITIES, FOOTPRINT } from './types.js?v=mye1qhee';
             
                                                                                            
                    

let counter = 0;
/** Ids are stable within a run and sortable, which D15 relies on for tie-breaks. */
const nextId = (prefix        )         => `${prefix}#${(++counter).toString(36)}`;

/** Start the count again, after `from` ids that are already taken. */
export function resetIds(from = 0)       { counter = from; }

function attackAction(a     )                  {
  return {
    name: a.name,
    type: a.type,
    kind: a.kind,
    uses: a.uses ?? null,
    text: a.text,
    sequence: a.sequence,
    save: a.save,
    targets: a.targets,
    onFail: a.onFail,
    onSuccess: a.onSuccess,
    staged: a.staged,
    spellcasting: a.kind === 'spellcasting'
      ? {
          ability: a.ability, saveDc: a.saveDc, toHit: a.toHit,
          groups: a.groups, spells: a.spells, inherits: a.inherits,
        }
      : undefined,
    // Recharge abilities start available; per-day abilities start full.
    available: true,
    usesLeft: a.uses?.kind === 'per_day' ? a.uses.count : undefined,
    attacks: a.attacks?.map((x     ) => ({
      name: x.name,
      attackType: x.attackType,
      toHit: x.toHit,
      reach: x.reach,
      range: x.range,
      longRange: x.longRange,
      damage: (x.damage ?? []).filter((d     ) => d.type),
      extra: (x.extra ?? []).filter((d     ) => d.type),
    })),
  };
}

/** "Regains 15 Hit Points at the start of each of its turns", and the damage that stops it, out of the stat block's own words (D109). */
function regenerationOf(m     )                                  {
  const text = m.traits?.find((t     ) => t.name === 'Regeneration')?.text ?? '', amount = Number(/regains (\d+) Hit Points/i.exec(text)?.[1] ?? 0);
  if (!amount) return {};
  const stops = (/takes ([\w ,]+?) damage, this trait doesn't/i.exec(text)?.[1] ?? '').toLowerCase().split(/,? or |, /).filter(Boolean);
  return { regeneration: { amount, stops } };
}

export function combatantFromMonster(
  nameOrKey        ,
  /** `id` is for a stat block that is only read, and must not count as one more creature. */
  opts                                                                              = {},
)            {
  const m = monster(nameOrKey);
  // A stat block's spellcasting, read off the printed text (D56). Without this
  // the sixty-five monsters that carry a spell list never cast any of it: the
  // AI reads `spells` and `cantrips`, and nothing filled them in.
  const casting = castingOf(m);
  return {
    id: opts.id ?? nextId(m.name.toLowerCase().replace(/\s+/g, '-')),
    name: opts.label ?? m.name,
    side: opts.side ?? 'enemy',
    sourceKey: m.key,
    abilities: { ...m.abilities }                 ,
    mods: { ...m.mods }                 ,
    proficiencyBonus: m.proficiencyBonus ?? 2,
    ac: m.ac,
    maxHp: m.hp,
    hp: m.hp,
    temporaryHp: 0,
    speed: { ...m.speed },
    band: 0,
    size: (m.size ?? 'medium')                ,
    footprint: FOOTPRINT[(m.size ?? 'medium')                ] ?? 1,
    // A kobold counts as a dragon, and has hands.
    ...(['beast', 'ooze', 'plant'].includes(m.type) || (m.type === 'dragon' && FOOTPRINT[(m.size ?? 'medium')                ] > 1) || m.abilities.int < 6 ? { handless: true          } : {}),
    saves: { ...m.saves }                 ,
    skills: { ...m.skills },
    ...(m.senses?.blindsight || m.senses?.truesight ? { seesTrue: Math.max(m.senses.blindsight ?? 0, m.senses.truesight ?? 0) } : {}),
    defenses: {
      immunities: m.defenses.immunities                ,
      resistances: m.defenses.resistances                ,
      vulnerabilities: m.defenses.vulnerabilities                ,
      conditionImmunities: m.defenses.conditionImmunities                   ,
    },
    conditions: [],
    actions: m.actions.map(attackAction),
    aiProfile: m.aiProfile,
    position: opts.position ?? null,
    initiative: null,
    identity: { type: m.type, cr: m.crText ?? (m.cr !== undefined ? String(m.cr) : undefined) },
    ...regenerationOf(m),
    // The parser records "Legendary Resistance (3/Day)" as a per-day trait.
    legendaryResistances: m.traits?.find((t     ) => /Legendary Resistance/i.test(t.name))
      ?.uses?.count ?? 0,
    concentration: null,

    // Monsters have no slots: a spell is either at will or rationed per day, so
    // `spellUses` carries the ration and an absent entry means unlimited. All
    // of it goes into `spells`, because the distinction the engine cares about
    // downstream is the spell's own level, not where it came from.
    ...(casting ? {
      spells: [...casting.atWill, ...Object.keys(casting.perDay)],
      cantrips: [],
      spellUses: freshUses(casting),
      spellSaveDc: casting.saveDc ?? (8 + (m.proficiencyBonus ?? 2) + (m.mods?.[casting.ability] ?? 0)),
      spellAttackBonus: casting.attackBonus
        ?? ((m.proficiencyBonus ?? 2) + (m.mods?.[casting.ability] ?? 0)),
    } : {}),
  };
}

export function combatantFromCharacter(
  def                                                          ,
  opts                       = {},
)            {
  const c                   = 'maxHp' in def ? def                     : deriveCharacter(def);

  // Extra attacks can come from a pack as well (D133).
  const swings = Math.max(c.attacksPerAction ?? 1, featuresOf(c.class, c.subclass, c.level, picksOf(c), c.mods).features.attacks ?? 1);
  const actions                    = c.attacks.map(a => ({
    name: a.name ?? 'Attack',
    type: 'action',
    kind: 'attack',
    uses: null,
    attacks: [a],
  }));

  // Extra Attack and the like are represented the same way monsters are, so the
  // turn loop never needs a party-specific branch.
  if (swings > 1) {
    actions.unshift({
      name: 'Multiattack',
      type: 'action',
      kind: 'multiattack',
      uses: null,
      text: `${c.name} makes ${swings} weapon attacks.`,
    });
  }

  // Spells a feature taught from another list are theirs like the rest (classes.ts).
  const found = c.spellcasting ? discoveriesOf(c).filter(spellHere) : [];
  const cantrips = [...new Set([...(c.spellcasting?.cantrips ?? []), ...found.filter(n => spell(n).level === 0)])];
  const prepared = [...new Set([...(c.spellcasting?.prepared ?? []), ...(c.spellcasting ? alwaysOf(c) : []), ...found.filter(n => spell(n).level > 0)])];
  // What a choice always has ready, and no spell list knows of (Eldritch Smite, the spells of a Druid's land).
  if (c.spellcasting) for (const n of chosenAlways(c)) {
    const at = spell(n).level === 0 ? cantrips : prepared;
    if (!at.includes(n)) at.push(n);
  }
  // One out of a pack that is not here waits on the sheet until it is back (D134).
  for (const at of [prepared, cantrips]) for (const n of at.filter(n => !spellHere(n))) at.splice(at.indexOf(n), 1);
  const own = [...prepared, ...cantrips];
  const picks = picksOf(c);
  const { features, does, reacts = [], traits, choices, strikes, alters, pools } = featuresOf(c.class, c.subclass, c.level, picks, c.mods);
  const theirs = featuresFor(content().packs ?? [], c.class, c.subclass, c.level, picks), forms = theirs.flatMap(f => f.form ?? []), companions = theirs.flatMap(f => f.companion ?? []);
  const wild = theirs.flatMap(f => f.wilder ?? []), hide = wild.find(w => w.ac)?.ac, temp = Math.max(1, ...wild.map(w => w.temp ?? 1));
  const triggers = triggersFrom([...does, ...(c.worn ?? [])]);
  const charms = charmsFrom([...does, ...(c.worn ?? [])], own, { dc: c.spellSaveDc, toHit: c.spellAttackBonus, pb: c.proficiencyBonus, mods: c.mods });
  // A reaction with uses of its own is counted and rested like anything else they can do.
  for (const { name, costs } of reacts) if (costs?.uses !== undefined) {
    charms[name] = { item: name, left: costs.uses, uses: costs.uses, back: costs.back ?? 0, feature: true, self: true, only: true, dc: 0, toHit: 0 };
  }
  // So is what can be done once a long rest as a fight starts.
  for (const t of traits ?? []) if (t.primes) charms[t.name] = { item: t.name, left: 1, uses: 1, back: 0, feature: true, self: true, only: true, dc: 0, toHit: 0 };
  // A pool with no button of its own; and what names a pool without saying how much is in it has what the pool has.
  for (const p of pools ?? []) charms[p.name] = { item: p.name, left: p.uses, uses: p.uses, back: p.back, pool: p.name, feature: true, self: true, only: true, dc: 0, toHit: 0 };
  for (const x of Object.values(charms)) if (x.feature && x.pool && x.uses === null) {
    const from = Object.values(charms).find(y => y.pool === x.pool && y.uses !== null);
    x.left = x.uses = from?.uses ?? 0;
    if (from?.back) x.back = from.back;
  }
  // Neither is anything they could choose to cast.
  const byItself = new Set([...Object.entries(charms).filter(([, x]) => x.quiet).map(([name]) => ({ name })), ...(pools ?? []), ...reacts, ...(traits ?? []).filter(t => t.primes)].map(x => x.name));

  return {
    id: nextId(c.key),
    name: c.name,
    side: 'party',
    sourceKey: c.key,
    abilities: { ...c.abilities },
    mods: { ...c.mods },
    proficiencyBonus: c.proficiencyBonus,
    ac: c.ac,
    maxHp: c.maxHp,
    hp: c.maxHp,
    temporaryHp: 0,
    speed: { walk: c.speed ?? 30, ...(features.climbs ? { climb: c.speed ?? 30 } : {}) },
    band: 0,
    // Every SRD player species is Small or Medium, so one cell.
    size: 'medium',
    footprint: 1,
    saves: { ...c.saves },
    skills: Object.fromEntries(c.skills.map(s => [s, c.proficiencyBonus * (picks.expertise.includes(s) ? 2 : 1)])),
    defenses: { immunities: [], resistances: [...(c.resistances ?? [])], vulnerabilities: [], conditionImmunities: [] },
    conditions: [],
    actions,
    aiProfile: c.aiProfile ?? 'default',
    position: opts.position ?? null,
    initiative: null,
    deathSaves: { successes: 0, failures: 0, stable: false, dead: false },
    level: c.level,
    ...(c.armor ? { armored: true } : {}),
    ...(c.armor && item(c.armor).category === 'heavy' ? { heavy: true } : {}),
    ...(c.shield ? { shielded: true } : {}),
    ...(c.bareAc ? { bareAc: c.bareAc } : {}),
    identity: { class: c.class, subclass: c.subclass, species: c.species },
    spellSlots: c.spellSlots.length ? [...c.spellSlots] : undefined,
    slotsUsed: c.spellSlots.length ? c.spellSlots.map(() => 0) : undefined,
    spellSaveDc: c.spellSaveDc,
    spellAttackBonus: c.spellAttackBonus,
    ...(Object.keys(charms).length ? { charms } : {}),
    ...(triggers.length ? { triggers } : {}),
    ...(reacts.length ? { reacts } : {}),
    ...(traits ? { traits } : {}),
    ...(choices ? { choices } : {}),
    ...(strikes ? { strikes } : {}),
    ...(alters ? { alters } : {}),
    ...(forms.length ? { forms } : {}),
    ...(wild.length ? { wilder: { ...(hide ? { ac: hide.base + c.mods[hide.add] } : {}), temp } } : {}),
    ...(companions.length ? { companions: structuredClone(companions) } : {}),
    ...(Object.keys(features).length ? { features } : {}),
    ...(features.indomitable ? { unbowed: features.indomitable } : {}),
    ...(features.eager ? { inspired: true } : {}),
    spells: [...prepared, ...Object.keys(charms).filter(s => charms[s].only && !byItself.has(s))],
    cantrips,
    concentration: null,
  };
}

/** Every attack profile a combatant can make, flattened across its actions. */
export function attackProfiles(c           ) {
  return c.actions.flatMap(a => (a.kind === 'attack' ? (a.attacks ?? []) : []));
}

export const isDown = (c           )          => c.hp <= 0;

/**
 * An ability check's total bonus, skill proficiency included when the
 * creature has one for the skill named. `c.skills` carries two different
 * shapes today, by side: a monster's is the whole printed bonus (`Object
 * .fromEntries` never runs for one -- it is `{ ...m.skills }` straight off
 * the stat block, e.g. "Skills Athletics +7"), while a character's carries
 * only the proficiency bonus (`combatantFromCharacter`), meant to be added to
 * the modifier at the point it is actually rolled -- which nothing did until
 * this. `identity.class` is set only on a character-built combatant, so it is
 * what tells the two apart here.
 *
 * Written long before anything called it (D63) -- the escape action (D76) is
 * what finally does, for a Strength (Athletics) or Dexterity (Acrobatics)
 * check.
 */
export function abilityCheckBonus(c           , ability                     , skillKey         )         {
  const raw = skillKey ? c.skills[skillKey] : undefined;
  // Jack of All Trades: a check that uses a skill they have not learned (D129).
  if (raw == null) return c.mods[ability] + (skillKey && c.features?.jack ? Math.floor((c.proficiencyBonus ?? 0) / 2) : 0);
  return c.identity?.class ? c.mods[ability] + raw : raw;
}

export function describe(c           )         {
  return `${c.name} (AC ${c.ac}, ${c.hp}/${c.maxHp} hp)`;
}

export const abilities = ABILITIES;
