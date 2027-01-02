// Feats (D129): what one is, who may take it, and what it asks as it is taken.
//
// A feat is written in a pack like any other feature, with a few terms on top:
// its kind, what it needs, an ability it raises, a Fighting Style, skills, or
// spells from another class's list. What somebody took is kept on their sheet
// with what they chose, and counts wherever a class feature does (picks.ts).
//
// A background teaches one from level 1. A sheet with no `feats` is from before
// there were any: it plays as it always did, and the tavern offers it that one.
import { characterOptions, content } from './content.js?v=mye1qhee';
import { hasResolvableEffect, playable, spellData } from './spells.js?v=mye1qhee';
import { combatantFromCharacter } from './combatant.js?v=mye1qhee';
import { deriveCharacter } from './character.js?v=mye1qhee';
import { classFeatures } from './classes.js?v=mye1qhee';
import { chosenKinSkills, picksOf, STYLES } from './picks.js?v=mye1qhee';
                                        
                                                   
                                                        
                                          

export const FEAT_KINDS = ['Origin', 'General', 'Fighting Style']         ;

/** What a feat says besides what it does. */
                            
                                  
                                                                                 
                                                                                      
                                                                                
               
                                                                    
                                         
                                  
                
                                    
                  
                                                                                                
                      
                   
                                                                                                              
                
                                                                                                                                      
                                                                                    
 
export const FEAT_KEYS = ['kind', 'needs', 'again', 'raises', 'style', 'learns', 'teaches', 'training', 'masters', 'proves', 'card'];

/** A feat somebody took, and what they chose with it. */
                            
               
                                                                                  
                                  
                    
                    
                
                      
                 
 

const HIGHEST = 20;
const MINDS            = ['int', 'wis', 'cha'];

/** Every feat of the packs in use. The first of a name counts. */
export function allFeats()             {
  const seen = new Set        ();
  return (content().packs ?? []).flatMap(p => p.feats ?? []).filter(f => !seen.has(f.name) && Boolean(seen.add(f.name)));
}
export const featCalled = (name        )                       => allFeats().find(f => f.name === name);

/** The ability a feat's spells are cast with: the best of the three it may be, or a spellcaster's own. */
const mindOf = (d              )          => [...MINDS].sort((a, b) => d.abilities[b] - d.abilities[a])[0];

/** Where a feat says "raised" it means the ability it raised for whoever took it. */
export const withRaised =                                           (f   , ability          )    => {
  const said = JSON.stringify(f);
  return said.includes('"raised"') ? JSON.parse(said.replaceAll('"raised"', JSON.stringify(ability ?? f.raises?.of?.[0] ?? 'raised'))) : f;
};

/** What somebody's feats give, as features like those of their class. One this build does not have gives nothing. */
export function featFeatures(d              )                {
  return (d.feats ?? []).flatMap(t => {
    const known = featCalled(t.feat);
    if (!known || known.missing) return [];
    const f = withRaised(known, t.ability);
    const { kind: _k, needs: _n, again: _a, raises: _r, style: _s, learns: _l, training: _t, masters: _m, proves: _p, teaches, card: _c, ...body } = f;
    const out              = { ...body, class: d.class, level: 1, of: f.name };
    if (teaches && t.spell) {
      const cantrips = t.cantrips ?? [];
      // A spellcaster prepares them with the rest, and the spell is free once. Anybody else has nothing but that.
      if (d.spellcasting) Object.assign(out, { always: [...cantrips, t.spell], spells: [{ spell: t.spell, uses: 1 }] });
      else { const by = mindOf(d); out.spells = [...cantrips.map(spell => ({ spell, by })), { spell: t.spell, uses: 1, by }]; }
    }
    return [out];
  });
}
const taken = (d              )             => (d.feats ?? []).flatMap(t => featCalled(t.feat) ?? []);
export const featStyles = (d              )          => [...new Set(taken(d).flatMap(f => f.style ?? []))];
export const featTraining = (d                             )           => (d.feats ?? []).flatMap(t => featCalled(t.feat)?.training ?? []);
export const featMasteries = (d                             )         => (d.feats ?? []).reduce((n, t) => n + (featCalled(t.feat)?.masters ?? 0), 0);
export const featSaves = (d                             )            => (d.feats ?? []).flatMap(t => (t.ability && featCalled(t.feat)?.proves ? [t.ability] : []));
export const featSkills = (d              )           => (d.feats ?? []).flatMap(t => (featCalled(t.feat) ? t.skills ?? [] : []));

// ---------------------------------------------------------------- taking one

/** What a feat asks of whoever takes it. */
                            
               
               
               
                                                
                  
                        
                  
                                                                    
                                                                                  
 

/** Of a class's list, what the board can play for them, the usual ones first; the rest only where that is too few. */
function teachable(d              , f          , list        , level       )           {
  const c = combatantFromCharacter(deriveCharacter(d)), usual = f.teaches .usual?.[list] ?? [];
  const has = new Set([...(d.spellcasting?.cantrips ?? []), ...(d.spellcasting?.prepared ?? []), ...(d.feats ?? []).flatMap(t => [...(t.cantrips ?? []), t.spell ?? ''])]);
  const names           = (content().spells         ).filter(s => s.level === level && s.classes?.includes(list) && !has.has(s.name)).map(s => s.name).sort();
  // Somebody without spell slots has nothing to answer a blow with (Shield).
  const works = (n        )          => { const s = spellData(n); return playable(s, c) && hasResolvableEffect(s, c) && (Boolean(d.spellcasting) || !/reaction/i.test(s.castingTime)); };
  const good = names.filter(works), need = level ? 1 : f.teaches .cantrips;
  const rank = (n        )         => usual.indexOf(n) + 1 || 99;
  return [...good.sort((a, b) => rank(a) - rank(b)), ...(good.length < need ? names.filter(n => !good.includes(n)) : [])];
}

const SCORES                          = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

const raisable = (d              , f          )            => {
  const known = f.proves ? [...d.saveProficiencies, ...featSaves(d)] : [];
  return f.raises .of.filter(a => d.abilities[a] + f.raises .by <= HIGHEST && !known.includes(a));
};

/** Why somebody cannot take a feat, or null. */
function closedTo(d              , f          )                {
  const { level = 1, scores, style } = f.needs ?? {}, able = Object.entries(scores ?? {})                       ;
  if (f.missing) return f.missing;
  if (d.level < level) return `from level ${level}`;
  if (able.length && !able.some(([a, n]) => d.abilities[a] >= n)) return `needs ${able.map(([a, n]) => `${SCORES[a]} ${n}`).join(' or ')}`;
  if ((style || f.kind === 'Fighting Style') && !classFeatures(d).some(x => x.asks?.styles !== undefined)) return 'needs the Fighting Style feature';
  if (f.style && [...(d.picks?.styles ?? []), ...featStyles(d)].includes(f.style)) return 'they fight that way already';
  if (!f.again && d.feats?.some(t => t.feat === f.name)) return 'taken already';
  if (f.raises && !raisable(d, f).length) return f.proves ? 'every save it could teach is known' : `no ability goes above ${HIGHEST}`;
  return null;
}

/** One feat as it stands for somebody: why not, or what there is to choose. */
export function offerOf(d              , f          )            {
  const closed = closedTo(d, f), out            = { name: f.name, kind: f.kind, card: f.card };
  if (closed) return { ...out, closed };
  if (f.raises) Object.assign(out, { raises: f.raises.by, abilities: raisable(d, f) });
  if (f.learns) {
    const has = new Set([...((d                            ).sheet?.skills ?? d.skills), ...picksOf(d).skills, ...featSkills(d), ...chosenKinSkills(d)]);
    const from = characterOptions().skills.filter((s     ) => !has.has(s.key)).map((s     ) => ({ key: s.key, name: s.name }));
    if (from.length < f.learns) return { ...out, closed: 'too few skills left to learn' };
    out.skills = { count: f.learns, from };
  }
  if (f.teaches) {
    const had = new Set(d.feats?.filter(t => t.feat === f.name).map(t => t.list));
    out.lists = f.teaches.lists.filter(l => !had.has(l)).map(name => ({ name, count: f.teaches .cantrips, cantrips: teachable(d, f, name, 0), spells: teachable(d, f, name, 1) }))
      .filter(l => l.cantrips.length >= l.count && l.spells.length);
    if (!out.lists.length) return { name: f.name, kind: f.kind, card: f.card, closed: 'every list was taken' };
  }
  return out;
}

export const featOffers = (d              )              => allFeats().map(f => offerOf(d, f));

/** The order skills are worth learning in, for somebody who does not choose. */
const USEFUL = ['athletics', 'perception', 'acrobatics', 'stealth', 'insight', 'persuasion'];

/** What somebody sensible chooses with a feat, where nothing else is said. */
export function usualChoice(d              , o           , list         )            {
  const l = o.lists?.find(x => x.name === list) ?? o.lists?.find(x => x.name === d.class) ?? o.lists?.[0];
  const keys = o.skills?.from.map(s => s.key) ?? [], best = o.abilities && [...o.abilities].sort((a, b) => d.abilities[b] - d.abilities[a])[0];
  const mine = new Set([...d.spellcasting?.cantrips ?? [], ...d.spellcasting?.prepared ?? []]), knows = (n        )          => mine.has(n);
  return {
    feat: o.name,
    ...(best ? { ability: best } : {}),
    ...(o.skills ? { skills: [...USEFUL.filter(k => keys.includes(k)), ...keys.filter(k => !USEFUL.includes(k))].slice(0, o.skills.count) } : {}),
    // Something they do not know already, as long as there is any.
    ...(l ? { list: l.name, cantrips: [...l.cantrips].sort((a, b) => Number(knows(a)) - Number(knows(b))).slice(0, l.count), spell: l.spells.find(n => !knows(n)) ?? l.spells[0] } : {}),
  };
}

/** Take a feat with what was chosen, or say what is wrong. The sheet that comes back has the raised score on it. */
export function takeFeat(d              , want           )                                                                           {
  const f = featCalled(String(want?.feat)), o = f && offerOf(d, f), bad = (problem        ) => ({ problem });
  if (!f || !o) return bad(`there is no feat called ${JSON.stringify(want?.feat)} here`);
  if (o.closed) return bad(`${f.name}: ${o.closed}`);
  const got            = { feat: f.name, ...(want.from === 'background' || want.from === 'species' ? { from: want.from } : {}) };
  let abilities = d.abilities;
  if (o.abilities) {
    if (!o.abilities.includes(want.ability )) return bad(`${f.name}: choose ${o.abilities.map(a => SCORES[a]).join(' or ')}`);
    got.ability = want.ability;
    abilities = { ...abilities, [want.ability ]: abilities[want.ability ] + o.raises  };
  }
  if (o.skills) {
    got.skills = [...new Set(Array.isArray(want.skills) ? want.skills : [])];
    if (got.skills.length !== o.skills.count || got.skills.some(k => !o.skills .from.some(s => s.key === k))) return bad(`${f.name}: choose ${o.skills.count} skills`);
  }
  if (o.lists) {
    const l = o.lists.find(x => x.name === want.list), cantrips = [...new Set(Array.isArray(want.cantrips) ? want.cantrips : [])];
    if (!l) return bad(`${f.name}: choose ${o.lists.map(x => x.name).join(' or ')}`);
    if (cantrips.length !== l.count || cantrips.some(n => !l.cantrips.includes(n)) || !l.spells.includes(want.spell )) return bad(`${f.name}: choose ${l.count} cantrips and a spell`);
    Object.assign(got, { list: l.name, cantrips, spell: want.spell });
  }
  return { def: { abilities, feats: [...(d.feats ?? []), got] } };
}

/** The feat a background teaches, if it is one there is here and they do not have it from there yet: "Magic Initiate (Cleric)". */
export function originOf(d              )                   {
  if (d.feats?.some(t => t.from === 'background')) return null;
  const said = Object.values     (characterOptions().backgrounds ?? {}).find(b => b.name === d.background)?.feat;
  const m = /^(.+?)(?: \((.+)\))?$/.exec(said ?? ''), f = m && featCalled(m[1]);
  if (!f) return null;
  const o = offerOf(d, f), lists = m[2] ? o.lists?.filter(l => l.name === m[2]) : o.lists;
  return o.closed || (o.lists && !lists .length) ? null : { ...o, ...(lists ? { lists } : {}) };
}

/** The Origin feats somebody's people let them choose one of (a Human's Versatile), the usual one first. Empty once it is taken. */
export function kinFeats(d              )              {
  if (d.feats?.some(t => t.from === 'species') || !classFeatures(d).some(f => f.origin)) return [];
  // Skilled is what the rules recommend. Alert would ask something before every fight.
  const usual = d.spellcasting ? ['Skilled'] : ['Savage Attacker', 'Skilled'], rank = (o           ) => usual.indexOf(o.name) + 1 || 9;
  return allFeats().filter(f => f.kind === 'Origin').map(f => offerOf(d, f)).filter(o => !o.closed).sort((a, b) => rank(a) - rank(b));
}

/** Somebody new, with what their background and their people taught them. */
export function withOrigin                        (d   )    {
  const learn = (x   , o                              , from                   )    => {
    const made = o && takeFeat(x, { ...usualChoice(x, o), from });
    return made && 'def' in made ? { ...x, ...made.def } : x;
  };
  const taught = learn(d, originOf(d), 'background');
  return learn(taught, kinFeats(taught)[0], 'species');
}

/** What is wrong with a feat's own terms, each a few plain words. */
export function featProblems(f     , spellKnown                           )           {
  const out           = [], plain = (x         )                           => typeof x === 'object' && x !== null && !Array.isArray(x);
  const names = (a         )          => Array.isArray(a) && a.length > 0 && a.every(x => typeof x === 'string' && x !== '');
  const whole = (n         , most        )          => Number.isInteger(n) && (n          ) >= 1 && (n          ) <= most;
  if (!FEAT_KINDS.includes(f.kind)) out.push(`its "kind" is one of ${FEAT_KINDS.join(', ')}`);
  if (typeof f.card !== 'string' || !f.card) out.push('it needs a "card": plain words for what it does');
  for (const k of ['options', 'asks', 'forms', 'lists', 'casts', 'discovers', 'savant', 'if', 'class', 'subclass', 'level', 'species', 'origin']) if (k in f) out.push(`a feat has no "${k}"`);
  if (f.needs !== undefined) {
    const n = plain(f.needs) ? f.needs : { odd: 1 };
    for (const k of Object.keys(n)) if (!['level', 'scores', 'style'].includes(k)) out.push(`"needs" has a "${k}" that means nothing here`);
    if (n.level !== undefined && !whole(n.level, 20)) out.push('the level it "needs" is 1 to 20');
    if (n.scores !== undefined && !(plain(n.scores) && Object.entries(n.scores).every(([a, v]) => a in SCORES && whole(v, 30)))) out.push('the "scores" it needs are abilities, each with a number');
    if (n.style !== undefined && n.style !== true) out.push('"style" in "needs" can only be true');
  }
  if (f.again !== undefined && f.again !== true) out.push('"again" can only be true');
  if (f.raises !== undefined && !(plain(f.raises) && names(f.raises.of) && f.raises.of.every((a        ) => Object.hasOwn(SCORES, a)) && whole(f.raises.by, 2))) out.push('"raises" needs abilities "of" which one goes up, "by" 1 or 2');
  if (f.style !== undefined && !Object.hasOwn(STYLES, String(f.style))) out.push(`"style" is one of ${Object.keys(STYLES).join(', ')}`);
  if (f.learns !== undefined && !whole(f.learns, 18)) out.push('"learns" is a number of skills');
  if (f.training !== undefined && !names(f.training)) out.push('"training" lists sorts of armour and weapons');
  if (f.masters !== undefined && !whole(f.masters, 3)) out.push('"masters" is a number of weapons');
  if (f.proves !== undefined && !(f.proves === true && f.raises)) out.push('"proves" is true, and goes with "raises"');
  const t = f.teaches;
  if (t !== undefined && !(plain(t) && names(t.lists) && whole(t.cantrips, 4) && Object.values(t.usual ?? {}).every(l => names(l) && (l            ).every(spellKnown)))) out.push('"teaches" needs class "lists" and a number of "cantrips"');
  return out;
}
