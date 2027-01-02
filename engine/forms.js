// Taking the shape of a beast (D129, 3e). This half is the creature: which beasts there are
// to choose from, and what a form changes on whoever takes it. What it costs, where it fits
// and when it ends is a matter of the fight (encounter/shapes.ts).
//
// The numbers of the form are really put on the creature, and its own are kept beside them,
// so that whatever reads an AC, an attack, a size or a speed sees the form without asking.
// All of it is plain data and lives through a copy of the fight and a save.
import { characterOptions, monster } from './content.js?v=mye1qhee';
import { combatantFromMonster } from './combatant.js?v=mye1qhee';
import { ABILITIES } from './types.js?v=mye1qhee';
                                                     
                                                   

/** What a pack says about somebody's known forms: how many, the highest challenge rating by level, from when they may fly, and the usual ones first. */
                                                                                                                      

/** What a subclass makes of its shapes (D134): higher challenge ratings, a hide no softer than this, and so many temporary hit points a level. */
                                                                                                           

                                                                                                                                           

/** What the form's stat block takes the place of. Hit points, mind, spells and features stay theirs. */
const SWAPPED = ['ac', 'abilities', 'mods', 'speed', 'size', 'footprint', 'saves', 'skills', 'actions', 'defenses',
  'seesTrue', 'handless', 'armored', 'heavy', 'shielded', 'bareAc']         ;

const BODY            = ['str', 'dex', 'con'];
const NUMBER                         = { one: 1, two: 2, three: 3, four: 4 };

// ------------------------------------------------------------- what there is to choose from

/** One body, that can get about on dry land and hurt somebody. */
const suits = (m     )          => m.type === 'beast' && !/^swarm/i.test(m.name)
  && (m.speed.fly ?? 0) + (m.speed.walk ?? 0) > 5 && m.actions.some((a     ) => a.kind === 'attack');

const dice = (d     )         => `${d.count}d${d.die}${d.bonus ? `+${d.bonus}` : ''}`;

/** A beast in one line: how big, how hard to hit, how it bites, how fast. */
export function formCard(m     )         {
  const attacks = m.actions.filter((a     ) => a.kind === 'attack').map((a     ) => a.attacks[0]);
  const best = attacks.sort((a     , b     ) => harm(b) - harm(a))[0], times = blowsOf(m);
  const more = m.actions.filter((a     ) => a.kind === 'save').map((a     ) => a.name);
  return [`${m.size[0].toUpperCase()}${m.size.slice(1)}`, `AC ${m.ac}`,
    `${times > 1 ? `${times} × ` : ''}${[...best.damage, ...best.extra].filter((d     ) => d.count).map((d     ) => `${dice(d)} ${d.type}`).join(' + ') || `${best.damage[0]?.average ?? 1} ${best.damage[0]?.type ?? ''}`.trim()}`,
    ...more, `${Math.max(m.speed.walk ?? 0, m.speed.fly ?? 0)} ft${m.speed.fly ? ' flying' : ''}`].join(', ');
}
const harm = (a     )         => [...a.damage, ...a.extra].reduce((n        , d     ) => n + (d.average ?? 0), 0);

/** Every attack its Multiattack names, "one Bite attack and one Claw attack" being two. */
function blowsOf(m     )         {
  const text = m.actions.find((a     ) => a.kind === 'multiattack')?.text?.split('.')[0] ?? '';
  return [...text.matchAll(/\b(one|two|three|four) [A-Z][\w ]*?attacks?\b/g)].reduce((n, x) => n + NUMBER[x[1]], 0) || 1;
}

/** Packs with every list of known forms written out from the stat blocks. */
export function withForms(packs        , monsters       )         {
  const wild = packs.flatMap(p => p.features ?? []).filter(f => f.wilder?.cr && f.subclass);
  return packs.map(p => (p.features?.some(f => f.forms) ? { ...p, features: p.features.map(f => (f.forms ? { ...f, options: { choose: f.forms.choose, changes: 'rest'         , of: formsFor(f.forms, wild.filter(w => w.class === f.class), monsters) } } : f)) } : p));
}

function formsFor(rule          , wild                  , monsters       )               {
  const place = (m     )         => (rule.usual.indexOf(m.name) + 1) || rule.usual.length + 1;
  const since = (m     , cr                        )                     => {
    const first = Object.keys(cr).map(Number).sort((a, b) => a - b).find(l => m.cr <= cr[l]);
    return first === undefined ? undefined : m.speed.fly ? Math.max(first, rule.fly) : first;
  };
  return monsters.filter(suits).flatMap(m => {
    const level = since(m, rule.cr), sooner = wild.flatMap(w => {
      const at = since(m, w.wilder .cr );
      return at !== undefined && at < (level ?? 99) ? [[w.subclass , Math.max(at, w.level)]         ] : [];
    });
    return level === undefined && !sooner.length ? [] : [{ m, level: level ?? 99, sooner }];
  }).sort((a, b) => place(a.m) - place(b.m) || b.m.cr - a.m.cr || a.m.name.localeCompare(b.m.name))
    .map(({ m, level, sooner }) => ({ name: m.name, level, card: formCard(m), form: m.name, ...(sooner.length ? { sooner: Object.fromEntries(sooner) } : {}) }));
}

// ------------------------------------------------------------------------ putting it on

/** The same creature in the shape of this beast, as numbers. Its own go into `shape.was`; from one form to another those stay as they were. */
export function takeOn(c           , name        )       {
  const m = monster(name), b = combatantFromMonster(name, { id: 'form' }), own = c.shape ? { ...c, ...c.shape.was } : c;
  const was = c.shape?.was ?? Object.fromEntries(SWAPPED.filter(k => c[k] !== undefined).map(k => [k, structuredClone(c[k])]))                      ;
  const mind =                                    (body   , theirs   )    => ({ ...theirs, ...Object.fromEntries(BODY.map(a => [a, body[a]])) });
  const mods = mind(b.mods, own.mods), pb = c.proficiencyBonus ?? 2;
  const trained            = Object.values     (characterOptions().classes).find(x => x.name === c.identity?.class)?.saveProficiencies ?? [];
  // They keep what they are proficient in, and the beast's printed bonus counts where it is higher.
  const saves = Object.fromEntries(ABILITIES.map(a => [a, Math.max(mods[a] + (trained.includes(a) || c.saves[a] - c.mods[a] >= pb ? pb : 0), b.saves[a] ?? -9)]))                  ;
  const skills                         = { ...own.skills };
  for (const [k, printed] of Object.entries(b.skills)) {
    // A character's own skills are kept without the ability (`abilityCheckBonus`).
    const ability = characterOptions().skills.find((s     ) => s.key === k)?.ability                       ;
    if (ability) skills[k] = Math.max(skills[k] ?? 0, printed - mods[ability]);
  }
  const next                     = {
    ac: Math.max(b.ac, c.wilder?.ac ?? 0), abilities: mind(b.abilities, own.abilities), mods, saves, skills, speed: { ...b.speed, ...(own.speed.fly ? { fly: Math.max(own.speed.fly, b.speed.fly ?? 0) } : {}) },
    size: b.size, footprint: b.footprint, defenses: b.defenses, handless: true,
    actions: b.actions.map(a => (a.kind === 'multiattack' ? { ...a, sequence: [{ ref: '', count: blowsOf(m) }] }
      // Which ability a bite is made with matters to what they bring along (Rage): the one its printed bonus fits.
      : a.attacks ? { ...a, attacks: a.attacks.map(p => ({ ...p, ability: p.toHit - (b.proficiencyBonus ?? 2) === b.mods.dex && b.mods.dex !== b.mods.str ? 'dex'          : 'str'          })) } : a)),
    ...(b.seesTrue ? { seesTrue: b.seesTrue } : {}),
    // A hide is no armour. Whatever starts an AC from a number of its own (Mage Armor) starts it from there.
    ...(b.ac - 10 - b.mods.dex ? { bareAc: b.ac - 10 - b.mods.dex } : {}),
  };
  put(c, next);
  c.shape = { name: m.name, key: m.key, was };
}

/** Back to what they are. Nothing happens to somebody who is themselves. */
export function takeOff(c           )       {
  if (!c.shape) return;
  put(c, c.shape.was);
  delete c.shape;
}

function put(c           , from                    )       {
  for (const k of SWAPPED) if (from[k] === undefined) delete c[k]; else (c       )[k] = from[k];
}
