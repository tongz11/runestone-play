// Who is in the campaign (D98): founding the party, hiring, choosing who goes,
// and what a new level asks of each of them. Same shape as campaign-state.ts: a
// campaign in, a new one or the reasons out.
import { Rng } from './rng.js?v=mydz9lb8';
import { campaignContent } from './content.js?v=mydz9lb8';
                                                   
                                          
import { toCharacterDef } from './build.js?v=mydz9lb8';
                                                 
import { lookOf, makeHire } from './hires.js?v=mydz9lb8';
import { answer, make, overAllowance } from './making.js?v=mydz9lb8';
                                          
import { strangersAre } from './newcomers.js?v=mydz9lb8';
                                            
                                                  
import { prepare, spellbookFor } from './spellbook.js?v=mydz9lb8';
import { featuresOf } from './features.js?v=mydz9lb8';
                                           
import { kinFeats, originOf, takeFeat, withOrigin } from './feats.js?v=mydz9lb8';
                                            
import {
  AWAY, choicesAt, emptyCampaign, enlist, fieldMember, member, no, sellPrice, withMember, yes,
} from './campaign-state.js?v=mydz9lb8';
                                                                         

export const PARTY_SIZE = 4;

/** More than anyone needs, and few enough to list. */
export const ROSTER_SIZE = 12;
/** Strangers at the bar at any one time, besides those with a written story. */
const STRANGERS = 3;
const WRITTEN = 2;

/** Somebody at the bar who would come along. */
                        
              
                
                      
             
                                                 
                 
                 
 

/** One of the four slots a campaign starts with: a hero, perhaps armed differently, or somebody new. */
                                                                                                                      

// ---------------------------------------------------------------- the hiring

const SHIELD = 'srd-2024_shield';

/** The fee, and what their gear would sell for: a hire can never be turned into a profit. */
function priceFor(sheet                                                                       )         {
  const { items, settings } = campaignContent();
  const gear = [sheet.armor, sheet.shield ? SHIELD : null, ...sheet.weapons.map(w => w.key)];
  return gear.reduce((t, base) => t + (base ? sellPrice(items.find(w => w.base === base && !w.rarity) .key) : 0), settings.hirePrice);
}

/**
 * Who is at the bar: the same people after a reload, and new strangers after
 * every mission. Nobody who was ever on the roster is offered again.
 */
export function offers(c          )          {
  const { people } = campaignContent();
  const rng = new Rng(c.seed);
  const offer = (draft                , seed        , extra                )        => {
    const sheet = withOrigin(toCharacterDef(draft));
    return { key: sheet.key, price: priceFor(sheet), sheet, look: lookOf(seed, sheet.class             ), ...extra };
  };
  const among = strangersAre(c);
  const written = people.written.filter(h => !c.met.includes(h.key)).slice(0, WRITTEN).map(h => {
    const { seed } = rng.fork(h.key);
    const draft = makeHire(seed, c.level, { name: h.name, class: h.class             , species: h.species });
    return offer({ ...draft, key: h.key }, seed, { about: h.about, pitch: h.pitch });
  });
  const strangers = Array.from({ length: STRANGERS }, (_, i) => {
    const { seed } = rng.fork(`stranger-${c.sorties}-${i}`);
    return offer(makeHire(seed, c.level, { among }), seed, {});
  }).filter(o => !c.met.includes(o.key));
  return [...written, ...strangers];
}

/** Somebody new joins at the campaign's level, so the increases they missed on the way are theirs to spend. */
function join(c          , sheet              , look      , cantrips = 0)          {
  const joined = enlist(c, { ...sheet, look });
  if (!joined.ok) return joined;
  const owed               = [];
  for (let level = campaignContent().heroes[0].level + 1; level <= c.level; level++) {
    owed.push(...choicesAt(sheet.class, level).filter(x => x.kind === 'ability-increase'));
  }
  if (cantrips) owed.push({ level: c.level, kind: 'cantrip', count: cantrips });
  const next = withMember(joined.campaign, sheet.key, m => ({ ...m, owed }));
  return yes({
    ...next,
    party: next.party.length < PARTY_SIZE ? [...next.party, sheet.key] : next.party,
    playing: next.playing ?? sheet.key,
  });
}

function pay(c          , price        )          {
  if (c.active) return no(AWAY);
  if (c.rewards) return no('the last mission has not been settled yet');
  if (c.roster.length >= ROSTER_SIZE) return no(`there is no room for more than ${ROSTER_SIZE}`);
  if (c.gold < price) return no(`that costs ${price} gold, and there is ${c.gold}`);
  return yes({ ...c, gold: c.gold - price });
}

export function hire(c          , key        )          {
  const who = offers(c).find(o => o.key === key);
  if (!who) return no('they have left the tavern');
  const paid = pay(c, who.price);
  return paid.ok ? join(paid.campaign, who.sheet, who.look) : paid;
}

/** What a made-to-order hire would look like and cost, before anyone pays. */
export function customOffer(c          , want        )                                                                {
  const made = make(c, want);
  if (!made.ok) return made;
  const fits = enlist(c, { ...made.sheet, look: made.look });
  if (!fits.ok) return fits;
  return { ok: true, offer: { key: made.sheet.key, price: priceFor(made.sheet), sheet: made.sheet, look: made.look } };
}

export function hireCustom(c          , want        )          {
  const made = customOffer(c, want), whole = make(c, want);
  if (!made.ok) return made;
  if (!whole.ok) return whole;
  const paid = pay(c, made.offer.price);
  return paid.ok ? join(paid.campaign, whole.sheet, whole.look, whole.cantrips) : paid;
}

// --------------------------------------------------------------- the start

/** A new campaign with the party the player put together. The first slot is who they walk around as. */
export function foundCampaign(opts                                 )          {
  const { heroes } = campaignContent();
  if (!opts.slots.length || opts.slots.length > PARTY_SIZE) return no(`a party is one to ${PARTY_SIZE} people`);
  let c = emptyCampaign(opts.seed);
  for (const slot of opts.slots) {
    let joined         ;
    if ('custom' in slot) {
      const made = make(c, slot.custom);
      if (!made.ok) return no(...made.reasons.map(r => `${slot.custom.name || 'Somebody new'}: ${r}`));
      joined = join(c, made.sheet, made.look, made.cantrips);
    } else {
      const hero = heroes.find(h => h.key === slot.hero);
      if (!hero) throw new Error(`no hero called ${JSON.stringify(slot.hero)}`);
      if (c.met.includes(hero.key)) return no(`${hero.name} can only be in the party once`);
      const armor = slot.armor === undefined ? hero.armor : slot.armor, shield = slot.shield ?? hero.shield;
      const weapons = slot.weapons ?? hero.weapons.map(w => w.key);
      const over = overAllowance(armor, shield, weapons);
      if (over.length) return no(...over.map(r => `${hero.name}: ${r}`));
      joined = join(c, { ...hero, armor, shield, weapons: weapons.map(key => ({ key, ability: 'str'            })) }, hero.look);
    }
    if (!joined.ok) return joined;
    c = joined.campaign;
  }
  for (const m of c.roster) {
    if (!m.gear.weapons.length && !m.def.spellcasting?.cantrips.length) return no(`${m.def.name} has nothing to fight with`);
  }
  return yes(c);
}

// ----------------------------------------------------------- who goes along

export function setParty(c          , keys          )          {
  if (c.active) return no(AWAY);
  if (!keys.length) return no('somebody has to go');
  if (keys.length > PARTY_SIZE) return no(`a party is at most ${PARTY_SIZE} people`);
  if (new Set(keys).size !== keys.length) return no('nobody can go twice');
  for (const key of keys) member(c, key);
  return yes({ ...c, party: [...keys], playing: c.playing && keys.includes(c.playing) ? c.playing : keys[0] });
}

/** Walk around as somebody else in the party. */
export function setPlaying(c          , key        )          {
  member(c, key);
  if (!c.party.includes(key)) return no('they are not in the party');
  return yes({ ...c, playing: key });
}

// ------------------------------------------------------------------ levels

/** Answer a question somebody's class asks: a Fighting Style, a Divine Order, Expertise (D128). */
export function choosePick(c          , key        , kind                  , answers          )          {
  if (c.active) return no(AWAY);
  const made = answer(fieldMember(c, member(c, key)), kind, answers);
  if ('problem' in made) return no(made.problem);
  return yes(withMember(c, key, m => ({
    ...m,
    def: { ...m.def, picks: made.picks, ...(made.training.length ? { training: [...new Set([...(m.def.training ?? []), ...made.training])] } : {}) },
    owed: made.cantrips > 0 ? [...m.owed, { level: c.level, kind: 'cantrip'         , count: made.cantrips }] : m.owed,
  })));
}

/** Who can still put one prepared spell in place of another at this rest, and which (Memorize Spell, D128). */
export function recallers(c          )                                                                 {
  const a = c.active;
  if (!a?.rested || a.fighting) return [];
  const recalls = (x                              )          => Boolean(featuresOf(x.identity?.class ?? '', x.identity?.subclass, x.level ?? 0).features.recalls);
  return a.run.party.filter(x => x.hp > 0 && recalls(x) && !a.recalled?.includes(x.id)).flatMap(x => {
    const m = c.roster.find(r => r.def.name === x.name);
    if (!m) return [];
    const own = spellbookFor(fieldMember(c, m)).spells.filter(s => !s.alwaysPrepared);
    const into = own.filter(s => !s.prepared).map(s => s.name);
    return into.length ? [{ key: m.def.key, name: x.name, out: own.filter(s => s.prepared).map(s => s.name), into }] : [];
  });
}

export function recallSpell(c          , key        , out        , into        )          {
  const who = recallers(c).find(r => r.key === key), a = c.active;
  if (!a || !who) return no('nobody can change a spell now');
  if (!who.out.includes(out) || !who.into.includes(into)) return no('that spell cannot be changed');
  const swap = (list          ) => list.map(s => (s === out ? into : s)), run = structuredClone(a.run), x = run.party.find(p => p.name === who.name) ;
  x.spells = swap(x.spells ?? []);
  const next = withMember({ ...c, active: { ...a, run, recalled: [...(a.recalled ?? []), x.id] } }, key, m => ({ ...m, def: { ...m.def, spellcasting: { ...m.def.spellcasting , prepared: swap(m.def.spellcasting .prepared) } } }));
  return yes(next);
}

/** What the player decided: one entry for each increase, and the whole list of spells when it changes. */
                               
                                                 
                                                                                                                                        
                      
                      
                      
                                                                        
                   
 

const HIGHEST = 20;

/**
 * Make some or all of the choices somebody's levels gave them. Changing which
 * spells are prepared is the same thing without a new level, so it is here too.
 */
export function levelUp(c          , key        , choices              )          {
  if (c.active) return no(AWAY);
  const m = member(c, key);
  const increases = choices.increases ?? [], feats = choices.feats ?? [];
  const due = m.owed.filter(o => o.kind === 'ability-increase');
  const instead = feats.filter(f => f?.from !== 'background' && f?.from !== 'species').length;
  if (increases.length + instead > due.length) return no(`${m.def.name} has ${due.length || 'no'} ability increase${due.length === 1 ? '' : 's'} to spend`);

  const abilities = { ...m.def.abilities };
  for (const one of increases) {
    const spent = Object.entries(one).filter(([, n]) => n)                       ;
    if (spent.some(([a, n]) => !(a in abilities) || !Number.isInteger(n) || n < 1) || spent.reduce((t, [, n]) => t + n, 0) !== 2) {
      return no('an increase is +2 to one ability, or +1 to two');
    }
    for (const [a, n] of spent) abilities[a] += n;
  }
  const over = Object.entries(abilities).find(([a, n]) => n > HIGHEST && n !== m.def.abilities[a           ]);
  if (over) return no(`no ability goes above ${HIGHEST}`);

  const spentOn = new Set(due.slice(0, increases.length + instead));
  let next = withMember(c, key, x => ({ ...x, def: { ...x.def, abilities }, owed: x.owed.filter(o => !spentOn.has(o)) }));
  for (const want of feats) {
    // Raised by nothing they wear: a feat asks for their own scores.
    const now = { ...fieldMember(next, member(next, key)), abilities: member(next, key).def.abilities }, own = want?.from === 'background' ? originOf(now) : null;
    if (want?.from === 'background' && (own?.name !== want.feat || (own.lists && !own.lists.some(l => l.name === want.list)))) return no(`${m.def.name}'s background does not teach that`);
    if (want?.from === 'species' && !kinFeats(now).some(o => o.name === want.feat)) return no(`${m.def.name}'s people do not teach that`);
    const made = takeFeat(now, want);
    if ('problem' in made) return no(made.problem);
    next = withMember(next, key, x => ({ ...x, def: { ...x.def, ...made.def } }));
  }

  if (choices.cantrips || choices.prepared || choices.found) {
    const sheet = fieldMember(next, member(next, key));
    const { def, errors } = prepare(sheet, { cantrips: choices.cantrips, prepared: choices.prepared, found: choices.found });
    if (errors.length) return no(...errors);
    const book = spellbookFor(def);
    const left = book.preparedLimit - book.spells.filter(s => s.prepared && !s.alwaysPrepared).length;
    next = withMember(next, key, x => ({
      ...x,
      def: { ...x.def, spellcasting: def.spellcasting },
      owed: [
        ...x.owed.filter(o => o.kind === 'ability-increase'),
        ...(left > 0 ? [{ level: c.level, kind: 'prepared-spell'         , count: left }] : []),
      ],
    }));
  }
  return yes(next);
}
