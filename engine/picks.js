// The choices a class asks for besides spells (D128): a Fighting Style, a Divine
// Order, Blessed Strikes, Expertise, a Scholar's subject, skills from a subclass.
// Which class asks what, and from what level, is in the packs (`asks`, D129).
//
// A sheet stores only what somebody chose. What nobody chose yet has a sensible
// answer that already counts, so an old save, a hire and a hero all work from
// the first minute, and the tavern can still ask.
                                                   
import { characterOptions, content, spell } from './content.js?v=mydz9lb8';
import { classFeatures } from './classes.js?v=mydz9lb8';
import { amountAt, featuresFor } from './packs.js?v=mydz9lb8';
                                                          
import { featFeatures, featSkills, featStyles } from './feats.js?v=mydz9lb8';

                                                                          

                        
                   
                                                                                      
                    
                                      
                                
                                                 
                       
                                         
                    
                                                                                                                            
                                     
                                   
 

                                                                     

/** One question: how many answers it takes, what they can be, and what stands until somebody answers. */
                           
                                                                                 
                                    
               
                
                                                         
                
                                                                            
                 
                                                   
             
                                                                                      
                
                                                
                
 

export const STYLES                                                = {
  defense: { name: 'Defense', does: '+1 AC in armour' },
  archery: { name: 'Archery', does: '+2 to hit with bows, crossbows and guns' },
  'great-weapon': { name: 'Great Weapon', does: 'Two hands: no damage die counts below 3' },
  'two-weapon': { name: 'Two-Weapon', does: 'The second weapon hits at full strength' },
};
const ORDERS = {
  protector: { name: 'Protector', does: 'Heavy armour and every weapon' },
  thaumaturge: { name: 'Thaumaturge', does: 'One more cantrip, and learned in Arcana and Religion' },
};
const STRIKES = {
  divine: { name: 'Divine Strike', does: '+1d8 radiant on one weapon hit a turn' },
  potent: { name: 'Potent Spellcasting', does: 'Wisdom added to cantrip damage' },
};
/** The order in which skills are worth learning or doubling, on a battlefield. */
const USEFUL = ['stealth', 'acrobatics', 'perception', 'sleight-of-hand', 'athletics'];

                                                                                               
/** The most of one kind of answer any of their features asks for, and the feature that asks. */
function asked(list               , kind       , level        )      {
  let out      = { count: 0, name: '' };
  for (const f of list) {
    const count = f.asks?.[kind] === undefined ? 0 : amountAt(f.asks[kind] , level);
    if (count > out.count) out = { count, name: f.name, from: f.asks .from, trades: f.asks .trades, usual: f.asks .usual };
  }
  return out;
}

const skillName = (key        )         => key.split('-').map(w => (w === 'of' ? w : w[0].toUpperCase() + w.slice(1))).join(' ');

/** What they learned before any feature added to it: a derived sheet's own list has the additions in. */
const studied = (d              )           => [...((d                            ).sheet?.skills ?? d.skills), ...featSkills(d)];
const learned = (d              )           => [...studied(d), ...skillsOf(d, askers(d))];
const unlearned = (d              , from           )           =>
  characterOptions().skills.map((s     ) => s.key).filter((k        ) => !learned(d).includes(k) && (!from || from.includes(k)));

/** Of these, in this order, as many as they may have: each once what it needs is there as well, on the list or among their cantrips. */
function fitting(f             , names          , count        , known          )           {
  const out           = [];
  for (let more = true; more && out.length < count;) {
    const next = names.find(n => !out.includes(n) && f.options .of.find(o => o.name === n)?.needs?.every(k => out.includes(k) || known.includes(k)) !== false);
    if (next) out.push(next);
    more = Boolean(next);
  }
  return out;
}
const cantripsOf = (d              )           => d.spellcasting?.cantrips ?? [];

/** What of a feature's list somebody of this level can take. */
function openTo(f             , d              )               {
  const had = f.options .of.some(o => o.skill) ? new Set([...studied(d), ...(d.picks?.skills ?? [])]) : null;
  // A skill or a cantrip they have already is nothing to choose.
  return f.options .of.filter(o => (o.sooner?.[d.subclass ?? ''] ?? o.level ?? 1) <= d.level && !o.missing && !(o.skill && had .has(o.skill)) && !(o.grants?.['1']?.includes(o.name) && cantripsOf(d).includes(o.name)));
}
/** What stands from each feature's own list. */
const answersTo = (list               , d              )                           => Object.fromEntries(list.filter(f => f.options).map(f => {
  const open = openTo(f, d).map(o => o.name);
  const mine = fitting(f, d.picks?.options?.[f.name]?.filter(n => open.includes(n)) ?? [], Infinity, cantripsOf(d));
  return [f.name, fitting(f, [...mine, ...open], amountAt(f.options .choose, d.level, undefined, d.class), cantripsOf(d))];
}));
/** Every feature that asks or does something, with the questions another answer brings: a High Elf's cantrip. */
function askers(d              )                {
  const list = classFeatures(d), options = answersTo(list, d);
  return [...list, ...featuresFor(content().packs ?? [], d.class, d.subclass, d.level, { options }                              , d.species).filter(f => f.options && f.if?.options)];
}
const chosenOf = (d              , list               , all = answersTo(list, d))                                         =>
  list.flatMap(from => (from.options?.of ?? []).filter(o => all[from.name]?.includes(o.name)).map(o => ({ from, o })));
const skillsOf = (d              , list               )           => chosenOf(d, list).flatMap(({ o }) => o.skill ?? []);
/** Skills their people taught them, chosen or not. */
export const kinSkills = (d              )           => skillsOf(d, askers(d));

/** And only those they chose, which nothing else should teach again. */
export const chosenKinSkills = (d              )           =>
  askers(d).flatMap(f => (f.options?.of ?? []).filter(o => o.skill && d.picks?.options?.[f.name]?.includes(o.name)).map(o => o.skill ));

/** The spells a lineage grants, as a feature: a spellcaster has them with the rest and once for free, anybody else only that. */
function granted(d              , list               , all                          )                {
  return chosenOf(d, list, all).filter(({ o }) => o.grants).map(({ from, o }) => {
    const names = Object.entries(o.grants ).filter(([l]) => Number(l) <= d.level).flatMap(([, n]) => n), once = names.filter(n => spell(n).level > 0);
    const by = (['int', 'wis', 'cha']         ).reduce((a, b) => (d.abilities[b] > d.abilities[a] ? b : a));
    return {
      name: o.name, class: d.class, level: 1, of: from.name,
      ...(d.spellcasting ? { always: names, spells: once.map(spell => ({ spell, uses: 1 })) } : { spells: names.map(spell => ({ spell, by, ...(once.includes(spell) ? { uses: 1 } : {}) })) }),
    };
  });
}
const NOTES = { rest: 'You can change this between missions.', level: 'You can change one each level.' };

/** What somebody has, chosen or not. */
export function picksOf(d              )                                                                                                                                                                                                         {
  const p = d.picks ?? {}, taken = [...featFeatures(d)], fighting = featStyles(d), fill =    (mine                 , usual     , n        )      => [...new Set([...(mine ?? []), ...usual])].slice(0, n);
  const list = askers(d), options = answersTo(list, d), due = (kind       ) => asked(list, kind, d.level);
  taken.push(...granted(d, list, options));
  const { count: more, from } = due('skills'), open = more ? unlearned(d, from) : [];
  const skills = fill(p.skills?.filter(s => open.includes(s)), [...USEFUL.filter(s => open.includes(s)), ...open], more);
  const have = [...new Set([...learned(d), ...skills])], e = due('expertise'), of = e.from ? have.filter(s => e.from .includes(s)) : have;
  return {
    // A style a feat taught is there besides, and is never the usual answer as well.
    styles: [...fill(p.styles, ((due('styles').usual                       ) ?? ['defense', 'archery', 'great-weapon']).filter(s => !fighting.includes(s)), due('styles').count), ...fighting],
    order: !due('order').count ? null : p.order ?? (d.training?.includes('heavy') ? 'protector' : null),
    strikes: !due('strikes').count ? null : p.strikes ?? 'divine',
    expertise: fill(p.expertise?.filter(s => have.includes(s)), [...USEFUL.filter(s => of.includes(s)), ...of], e.count),
    skills,
    options,
    ...(taken.length ? { feats: taken } : {}),
    ...(d.species ? { species: d.species } : {}),
  };
}

/** The questions somebody's class has asked by their level. */
export function pickSlots(d              )             {
  const p = d.picks ?? {}, has = picksOf(d), out             = [];
  const list = (of                                                ) => Object.entries(of).map(([key, o]) => ({ key, ...o }));
  const asSkills = (keys          ) => keys.map(key => ({ key, name: skillName(key), does: '' }));
  const features = askers(d), due = (kind       ) => asked(features, kind, d.level);
  const styles = due('styles'), order = due('order'), strikes = due('strikes'), more = due('skills'), expert = due('expertise');
  if (styles.count) {
    const chosen = Math.min(p.styles?.length ?? 0, styles.count);
    out.push({ kind: 'styles', name: styles.count > 1 ? 'Fighting Styles' : 'Fighting Style', count: styles.count, options: list(STYLES).filter(o => !featStyles(d).includes(o.key         )), now: has.styles.slice(0, styles.count), chosen, open: chosen < styles.count || Boolean(styles.trades && (p.styledAt ?? 0) < d.level), ...(styles.trades ? { note: NOTES.level } : {}) });
  }
  if (order.count) {
    const chosen = has.order ? 1 : 0;
    out.push({ kind: 'order', name: order.name, count: 1, options: list(ORDERS), now: has.order ? [has.order] : [], chosen, open: !chosen });
  }
  if (strikes.count && has.strikes) out.push({ kind: 'strikes', name: strikes.name, count: 1, options: list(STRIKES), now: [has.strikes], chosen: p.strikes ? 1 : 0, open: !p.strikes });
  if (more.count) {
    const from = unlearned(d, more.from), chosen = Math.min(p.skills?.length ?? 0, more.count);
    out.push({ kind: 'skills', name: more.name, count: more.count, options: asSkills(from), now: has.skills, chosen, open: chosen < more.count });
  }
  if (expert.count && has.expertise.length) {
    const all = [...new Set([...learned(d), ...has.skills])], from = expert.from ? all.filter(s => expert.from .includes(s)) : all, count = Math.min(expert.count, from.length);
    const chosen = Math.min(p.expertise?.length ?? 0, count);
    out.push({ kind: 'expertise', name: expert.name, count, options: asSkills(from), now: has.expertise, chosen, open: chosen < count });
  }
  for (const f of features) if (f.options) {
    const options = openTo(f, d), now = has.options[f.name], count = now.length;
    if (!count) continue;
    const chosen = Math.min(p.options?.[f.name]?.filter(n => options.some(o => o.name === n)).length ?? 0, count), when = f.options.changes, without = (o            ) => o.needs?.filter(k => !now.includes(k) && !cantripsOf(d).includes(k)) ?? [];
    out.push({
      kind: `options:${f.name}`, name: f.name, count, options: options.map(o => ({ key: o.name, name: o.name, does: without(o).length ? `${o.card}. Needs ${without(o).join(' and ')}` : o.skill ? '' : o.card })), now, chosen, ...(f.species ? { kin: true          } : {}),
      open: chosen < count || when === 'rest' || (when === 'level' && (p.changed?.[f.name] ?? 0) < d.level), ...(when ? { note: NOTES[when] } : {}),
    });
  }
  return out;
}

/** Whether somebody still has a first answer to give. Trading a style is an offer, not a debt. */
export const picksOwed = (d              )         => pickSlots(d).filter(s => s.chosen < s.count).length;

/**
 * Answer one question. All of the answers come at once, and what was chosen
 * before stays, except a Fighter's style: one can be traded each level.
 */
export function choose(d              , kind                  , answers          )                                         {
  const slot = pickSlots(d).find(s => s.kind === kind), was = d.picks ?? {};
  if (!slot) return { problem: `${d.name} has no such choice to make` };
  if (!slot.open) return { problem: `${d.name} has already chosen` };
  const want = [...new Set(answers)];
  if (want.length !== slot.count || want.some(k => !slot.options.some(o => o.key === k))) return { problem: `${slot.name}: choose ${slot.count}` };
  if (kind === 'order') return { picks: { ...was, order: want[0]                   } };
  if (kind === 'strikes') return { picks: { ...was, strikes: want[0]                     } };
  if (kind.startsWith('options:')) {
    const name = slot.name, had = was.options?.[name]?.filter(k => slot.options.some(o => o.key === k)) ?? [], left = had.filter(k => !want.includes(k)).length;
    const f = askers(d).find(x => x.name === name) , when = f.options .changes;
    const lost = want.find(n => !fitting(f, want, Infinity, cantripsOf(d)).includes(n));
    if (lost) return { problem: `${lost} needs ${f.options .of.find(o => o.name === lost) .needs .join(' and ')}` };
    if (left && when !== 'rest' && (when !== 'level' || left > 1 || (was.changed?.[name] ?? 0) >= d.level)) return { problem: when ? `${name}: one can change each level` : `${name} was chosen already` };
    return { picks: { ...was, options: { ...was.options, [name]: want }, ...(left && when === 'level' ? { changed: { ...was.changed, [name]: d.level } } : {}) } };
  }
  const before           = (kind === 'styles' ? was.styles : was[kind            ]) ?? [], gone = before.filter(k => !want.includes(k));
  if (kind === 'expertise' || kind === 'skills') return gone.length ? { problem: `${skillName(gone[0])} was chosen already` } : { picks: { ...was, [kind]: want } };
  if (gone.length > 1 || (gone.length && (was.styledAt ?? 0) >= d.level)) return { problem: 'One Fighting Style can change each level' };
  // The first answer is not a trade, and leaves this level's trade alone.
  return { picks: { ...was, styles: want           , ...(gone.length || before.length === slot.count ? { styledAt: d.level } : {}) } };
}
