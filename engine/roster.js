// Who is in the campaign (D98): founding the party, hiring, choosing who goes,
// and what a new level asks of each of them. Same shape as campaign-state.ts: a
// campaign in, a new one or the reasons out.
import { Rng } from './rng.js?v=my4ofzn0';
import { campaignContent } from './content.js?v=my4ofzn0';
                                                   
                                          
import { errorsOf, toCharacterDef, validate } from './build.js?v=my4ofzn0';
                                                 
import { HIRE_CLASSES, lookOf, looksFor, makeHire, worth } from './hires.js?v=my4ofzn0';
                                                  
                                                  
import { prepare, spellbookFor } from './spellbook.js?v=my4ofzn0';
import {
  AWAY, choicesAt, emptyCampaign, enlist, fieldMember, member, no, sellPrice, withMember, yes,
} from './campaign-state.js?v=my4ofzn0';
                                                                         

export const PARTY_SIZE = 4;
/** More than anyone needs, and few enough to list. */
export const ROSTER_SIZE = 12;
/** Strangers at the bar at any one time, besides those with a written story. */
const STRANGERS = 3;
const WRITTEN = 2;

/** A character the player asked for: what they settled, and whose picture they borrow. */
                                                                                        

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
    const sheet = toCharacterDef(draft);
    return { key: sheet.key, price: priceFor(sheet), sheet, look: lookOf(seed, sheet.class             ), ...extra };
  };
  const written = people.written.filter(h => !c.met.includes(h.key)).slice(0, WRITTEN).map(h => {
    const { seed } = rng.fork(h.key);
    const draft = makeHire(seed, c.level, { name: h.name, class: h.class             , species: h.species });
    return offer({ ...draft, key: h.key }, seed, { about: h.about, pitch: h.pitch });
  });
  const strangers = Array.from({ length: STRANGERS }, (_, i) => {
    const { seed } = rng.fork(`stranger-${c.sorties}-${i}`);
    return offer(makeHire(seed, c.level), seed, {});
  }).filter(o => !c.met.includes(o.key));
  return [...written, ...strangers];
}

/** Somebody new joins at the campaign's level, so the increases they missed on the way are theirs to spend. */
function join(c          , sheet              , look      )          {
  const joined = enlist(c, { ...sheet, look });
  if (!joined.ok) return joined;
  const owed               = [];
  for (let level = campaignContent().heroes[0].level + 1; level <= c.level; level++) {
    owed.push(...choicesAt(sheet.class, level).filter(x => x.kind === 'ability-increase'));
  }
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

/** Turn what a player asked for into a sheet, or say what is wrong with it. */
function customSheet(c          , want        )                                                                                   {
  const name = String(want.name ?? '').trim();
  if (!name) return no('they need a name');
  if (name.length > 28) return no('that name is too long');
  if (!HIRE_CLASSES.includes(want.class)) return no(`nobody can be hired as ${JSON.stringify(want.class)}`);
  if (want.sprite && !looksFor(want.class).includes(want.sprite)) return no('that look does not suit them');
  const { seed } = new Rng(c.seed).fork(`custom-${c.met.length}`);
  const draft = { ...makeHire(seed, c.level, { ...want, name }), key: `custom-${c.met.length + 1}` };
  const wrong = [...errorsOf(validate(draft)).map(i => i.message), ...overAllowance(draft.armor, draft.shield, draft.weapons.map(w => w.key))];
  if (wrong.length) return no(...wrong);
  return { ok: true, sheet: toCharacterDef(draft), look: want.sprite ? { sprite: want.sprite } : lookOf(seed, want.class) };
}

function overAllowance(armor               , shield         , weapons          )           {
  const most = campaignContent().settings.gearAllowance, cost = worth(armor, shield, weapons);
  return cost > most ? [`their gear is worth ${cost} gold, and nobody starts with more than ${most}`] : [];
}

/** What a made-to-order hire would look like and cost, before anyone pays. */
export function customOffer(c          , want        )                                                                {
  const made = customSheet(c, want);
  if (!made.ok) return made;
  const fits = enlist(c, { ...made.sheet, look: made.look });
  if (!fits.ok) return fits;
  return { ok: true, offer: { key: made.sheet.key, price: priceFor(made.sheet), sheet: made.sheet, look: made.look } };
}

export function hireCustom(c          , want        )          {
  const made = customOffer(c, want);
  if (!made.ok) return made;
  const paid = pay(c, made.offer.price);
  return paid.ok ? join(paid.campaign, made.offer.sheet, made.offer.look) : paid;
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
      const made = customSheet(c, slot.custom);
      if (!made.ok) return no(...made.reasons.map(r => `${slot.custom.name || 'Somebody new'}: ${r}`));
      joined = join(c, made.sheet, made.look);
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

/** What the player decided: one entry for each increase, and the whole list of spells when it changes. */
                               
                                                 
                      
                      
 

const HIGHEST = 20;

/**
 * Make some or all of the choices somebody's levels gave them. Changing which
 * spells are prepared is the same thing without a new level, so it is here too.
 */
export function levelUp(c          , key        , choices              )          {
  if (c.active) return no(AWAY);
  const m = member(c, key);
  const increases = choices.increases ?? [];
  const due = m.owed.filter(o => o.kind === 'ability-increase');
  if (increases.length > due.length) return no(`${m.def.name} has ${due.length || 'no'} ability increase${due.length === 1 ? '' : 's'} to spend`);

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

  const spentOn = new Set(due.slice(0, increases.length));
  let next = withMember(c, key, x => ({ ...x, def: { ...x.def, abilities }, owed: x.owed.filter(o => !spentOn.has(o)) }));

  if (choices.cantrips || choices.prepared) {
    const sheet = fieldMember(next, member(next, key));
    const { def, errors } = prepare(sheet, { cantrips: choices.cantrips, prepared: choices.prepared });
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
