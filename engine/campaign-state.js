// The campaign (D96): who has been hired, what they own, what they have cleared,
// and the mission they are on. docs/CAMPAIGN-DESIGN.md is the design.
//
// Every function here takes a campaign and returns a new one, or the reasons it
// will not. Nothing is changed in place. A refusal is for the player to read;
// asking about a member, item or mission that does not exist is a mistake in the
// caller, and throws (D9).
//
// The campaign owns the characters and a run borrows them. `active.run` stays as
// it was when the fight began until `finishFight` brings the results home, so
// the fight can be saved, reloaded or thrown away without the campaign noticing.
import { isHero } from './encounter/called.js?v=mye1qhee';
import { Rng } from './rng.js?v=mye1qhee';
import { featuresFor } from './packs.js?v=mye1qhee';
import { baseClass, campaignContent, casterOf, catalogued, content, characterOptions, mission, packsHere, spellHere, usePacks, ware } from './content.js?v=mye1qhee';
                                                                 
import { abilityMod, deriveCharacter } from './character.js?v=mye1qhee';
import { MAX_LEVEL } from './build.js?v=mye1qhee';
import { newBook, PAGES_A_LEVEL, spellbookFor, unwritten } from './spellbook.js?v=mye1qhee';
                                                     
import { classRow, hireClasses, savantOf, taught } from './classes.js?v=mye1qhee';
import { featuresOf } from './features.js?v=mye1qhee';
import { knowsMore } from './newcomers.js?v=mye1qhee';
import { featCalled, featTraining, withOrigin } from './feats.js?v=mye1qhee';
import {
  beginEncounter, deserializeRun, finishEncounter, partyAlive, serializeRun, shortRest, startRun,
} from './campaign.js?v=mye1qhee';
                                         
                                                           
import { deserializeEncounter, serializeEncounter } from './encounter.js?v=mye1qhee';
                                                
import { armorProblems, hasProperty, weaponProblems } from './proficiency.js?v=mye1qhee';
import { ATTUNED, BELT, PLACES, riderOf } from './magic.js?v=mye1qhee';
import { RARITIES, usedUp } from './campaign-content.js?v=mye1qhee';
                                                        

/**
 * 2 added what a member wears besides armour (D102). A save from before that opens with nobody wearing any.
 * 3 took the ordinary magic items away (D116), and pays for whichever of them a save has.
 */
export const CAMPAIGN_SCHEMA_VERSION = 3;

/**
 * Fatigue is levels of exhaustion: -2 to d20 rolls and -5 ft of speed for each,
 * and at `gone` the character is lost for good. Building up over defeats is how
 * a campaign is meant to be lost (the owner, 2026-12-23), so it is not capped.
 */
export const FATIGUE = { death: 2, defeat: 1, fades: 1, gone: 6 }         ;

/** One thing somebody owns. Gear is always a record each, so each can be worn; potions stack. */
                                                                    

/** What a member has equipped, as `OwnedItem` ids. The weapons' order is the order they are mastered in. */
                                                                                                                            

/** The choices a character is made of. Level and gear are the campaign's, and are not repeated here. */
                             
               
                                                                                                
  

/** A choice a new level gave that nobody has made yet. `levelUp` in roster.ts collects these. */
                             
                
                                                          
                
 

                         
                 
             
                                                                                
                  
             
                     
 

                                
                     
                                                                   
           
                    
                                                                     
                  
                                                                
                      
 

/** How a mission ended, until the player has seen it. A failure is one of these too, and pays nothing. */
                          
                     
                                              
               
                  
                                                  
                   
                 
                                
                   
                                                                                
                                        
 

                           
                                                
               
                                                                                                                                   
                     
                   
                                                                
                     
                                                                                                                 
                                          
                   
                                                                                              
                
                                               
                  
                                                                  
                         
                
               
                                                                            
                     
                                                                       
                    
                                               
                                                             
                  
                               
                          
 

                                     
                                              
                                     

export const no = (...reasons          )                                   => ({ ok: false, reasons });
export const yes = (campaign          )                                   => ({ ok: true, campaign });

export const AWAY = 'the party is out on a mission';

// ----------------------------------------------------------------- looking

/** The keys of the packs a campaign is played with. */
export const packsOf = (c                 )           => (c?.packs ?? []).map(p => p.key);
/** And those of them this device does not have, by name. */
export const packsGone = (c          )           => (c.packs ?? []).filter(p => !packsHere().some(x => x.key === p.key)).map(p => p.name);

/** What somebody has that no pack in use knows of. It gives nothing until the pack is back, and stays on their sheet. */
export function missingFrom(m                     )           {
  const own = Object.values     (characterOptions().classes).find(x => x.name === m.def.class)?.subclasses ?? [];
  return [
    ...(m.def.subclass && !own.some((s     ) => s.name === m.def.subclass) ? [m.def.subclass] : []),
    ...(m.def.feats ?? []).filter(t => !featCalled(t.feat)).map(t => t.feat),
    ...[...(m.def.spellcasting?.cantrips ?? []), ...(m.def.spellcasting?.prepared ?? [])].filter(n => !spellHere(n)),
  ];
}

export function member(c          , key        )         {
  const found = c.roster.find(m => m.def.key === key);
  if (!found) throw new Error(`nobody on the roster is called ${JSON.stringify(key)}`);
  return found;
}

export function owned(c          , id        )            {
  const found = c.items.find(o => o.id === id);
  if (!found) throw new Error(`the campaign owns nothing with the id ${JSON.stringify(id)}`);
  return found;
}

const worn = (g      )           => [...(g.armor ? [g.armor] : []), ...(g.shield ? [g.shield] : []), ...g.weapons, ...g.wondrous, ...g.belt];

/** Who has this equipped, if anyone. */
export const wearer = (c          , id        )                =>
  c.roster.find(m => worn(m.gear).includes(id)) ?? null;

export const stash = (c          )              => c.items.filter(o => !wearer(c, o.id));

export const sellPrice = (itemKey        )         =>
  Math.floor(ware(itemKey).price * campaignContent().settings.sellShare);

/**
 * Whether the campaign is over: nobody is left, and all the gold there is or
 * could be had by selling everything would not hire anyone.
 */
export function campaignLost(c          )          {
  if (c.active || c.roster.length) return false;
  const coming = c.rewards ? c.rewards.gold + c.rewards.items.reduce((t, key) => t + sellPrice(key), 0) : 0;
  const goods = c.items.reduce((t, o) => t + sellPrice(o.item) * o.qty, 0);
  return c.gold + coming + goods < campaignContent().settings.hirePrice;
}

/** The ability a weapon is used with: the better one for Finesse, Dexterity to shoot, Strength otherwise. */
function weaponAbility(def                              , base        )                {
  if (hasProperty(base, 'Finesse')) return abilityMod(def.abilities.dex) >= abilityMod(def.abilities.str) ? 'dex' : 'str';
  return hasProperty(base, 'Ammunition') ? 'dex' : 'str';
}

/** The items somebody has on. */
const wares = (c          , m        )         => worn(m.gear).map(id => ware(owned(c, id).item));

/** What of theirs they are attuned to. Wearing it is being attuned to it, so there is no second list to keep. */
export const attunedTo = (c          , m        )         => wares(c, m).filter(w => w.attune);

/** Somebody's abilities with what they are wearing, which is what heavy armour and heavy weapons ask about. */
export function wornAbilities(c          , m        )                {
  const out = { ...m.def.abilities };
  for (const { power } of wares(c, m)) {
    for (const [a, n] of Object.entries(power?.scores ?? {})) out[a                       ] = Math.max(out[a                       ], n);
  }
  return out;
}

/** A member as `deriveCharacter` reads them: their choices, the campaign's level, and what they are wearing. */
export function fieldMember(c          , m        )               {
  const gearOf = (id        ) => ware(owned(c, id).item);
  const armor = m.gear.armor ? gearOf(m.gear.armor) : null;
  const shield = m.gear.shield ? gearOf(m.gear.shield) : null;
  const abilities = wornAbilities(c, m);
  const magic = wares(c, m).filter(w => w.power).map(w => ({ item: w.name, power: w.power , ...(usedUp(w.kind) ? { usedUp: true } : {}), ...(w.kind === 'weapon' ? { weapon: true } : {}) }));
  return {
    ...m.def,
    ...(magic.length ? { worn: magic } : {}),
    level: c.level,
    armor: armor?.base ?? null,
    shield: shield !== null,
    ...(armor?.bonus ? { armorBonus: armor.bonus } : {}),
    ...(shield?.bonus ? { shieldBonus: shield.bonus } : {}),
    weapons: m.gear.weapons.map((id)               => {
      const w = gearOf(id);
      return {
        key: w.base ,
        ability: weaponAbility({ abilities }, w.base ),
        // Both hands on it, when there is no shield in one of them.
        ...(hasProperty(w.base , 'Versatile') ? { versatile: !shield } : {}),
        ...(hasProperty(w.base , 'Finesse') ? { finesse: true } : {}),
        ...(w.bonus ? { bonus: w.bonus } : {}),
        ...(w.power ? { named: w.name } : {}),
        ...(w.power?.onHit ? { onHit: w.power.onHit } : {}),
        ...(w.power ? { rider: riderOf(w.power), sweeps: w.power.sweeps, quick: w.power.quick } : {}),
      };
    }),
  };
}

// ---------------------------------------------------------------- starting

function addItems(c          , key        , qty        )           {
  const stacks = usedUp(ware(key).kind);
  const held = stacks ? stash(c).find(o => o.item === key) : undefined;
  if (held) return { ...c, items: c.items.map(o => (o === held ? { ...o, qty: o.qty + qty } : o)) };
  const made = Array.from({ length: stacks ? 1 : qty }, (_, i)            => (
    { id: `item-${c.itemCount + i + 1}`, item: key, qty: stacks ? qty : 1 }));
  return { ...c, items: [...c.items, ...made], itemCount: c.itemCount + made.length };
}

/** Put a character on the roster, with the gear on their sheet as the campaign's own items. */
export function enlist(c          , sheet                               )          {
  const { level: _l, armor, armorBonus: _a, shield, shieldBonus: _s, weapons, masteries: _m, worn: _w, look, ...def } = sheet;
  if (c.roster.some(m => m.def.key === def.key)) throw new Error(`${JSON.stringify(def.key)} is already on the roster`);
  // With the feat their background teaches (feats.ts).
  const { armor: _1, shield: _2, weapons: _3, ...taught } = withOrigin({ ...def, level: c.level, armor, shield, weapons });
  let next           = {
    ...c,
    met: [...c.met, def.key],
    roster: [...c.roster, { def: withBook(taught                                 ), look, fatigue: 0, owed: [], gear: { armor: null, shield: null, weapons: [], wondrous: [], belt: [] } }],
  };
  for (const base of [armor, shield ? 'srd-2024_shield' : null, ...weapons.map(w => w.key)]) {
    if (!base) continue;
    const found = campaignContent().items.find(w => w.base === base && !w.rarity);
    if (!found) throw new Error(`${def.name} carries ${JSON.stringify(base)}, which no item in items.json is`);
    next = addItems(next, found.key, 1);
    const worn = equip(next, def.key, `item-${next.itemCount}`);
    if (!worn.ok) return worn;
    next = worn.campaign;
  }
  return yes(next);
}

/** A campaign with nobody in it yet. `foundCampaign` in roster.ts lets the player choose who is. */
export function emptyCampaign(seed        )           {
  const { heroes, settings } = campaignContent();
  return {
    schemaVersion: CAMPAIGN_SCHEMA_VERSION,
    seed,
    roster: [],
    met: [],
    party: [],
    playing: null,
    level: heroes[0].level,
    gold: settings.startGold,
    items: [],
    itemCount: 0,
    missions: {},
    sorties: 0,
    newcomers: 0,
    classes: hireClasses(),
    packs: (content().packs ?? []).map(({ key, name }) => ({ key, name })),
    active: null,
    rewards: null,
  };
}

export function newCampaign(opts                  )           {
  const { heroes } = campaignContent();
  const c = heroes.reduce((now, hero) => {
    const joined = enlist(now, hero);
    if (!joined.ok) throw new Error(`${hero.name} cannot use the gear they start with: ${joined.reasons.join('; ')}`);
    return joined.campaign;
  }, emptyCampaign(opts.seed));
  return { ...c, party: heroes.map(h => h.key), playing: heroes[0].key };
}

// ---------------------------------------------------------------- the shop

const amount = (qty        )       => {
  if (!Number.isInteger(qty) || qty < 1) throw new Error(`cannot trade ${qty} of something`);
};

/** The campaign level from which the merchant has this. */
export const onSaleFrom = (w      )         => (w.rarity ? RARITIES[w.rarity] : 1);

export function buy(c          , itemKey        , qty = 1)          {
  amount(qty);
  const cost = ware(itemKey).price * qty;
  if (c.active) return no(AWAY);
  const from = onSaleFrom(ware(itemKey));
  if (c.level < from) return no(`nobody here sells a ${ware(itemKey).name} before level ${from}`);
  if (c.gold < cost) return no(`that costs ${cost} gold, and there is ${c.gold}`);
  return yes(addItems({ ...c, gold: c.gold - cost }, itemKey, qty));
}

export function sell(c          , id        , qty = 1)          {
  amount(qty);
  const what = owned(c, id);
  if (c.active) return no(AWAY);
  const by = wearer(c, id);
  if (by) return no(`${by.def.name} has it equipped`);
  if (what.qty < qty) return no(`there ${what.qty === 1 ? 'is' : 'are'} only ${what.qty} to sell`);
  // With nothing to fight with and no gold for more, there would be no way on and no end either.
  const armed = c.items.some(o => ware(o.item).kind === 'weapon' && (o !== what || o.qty > qty));
  if (c.roster.length && ware(what.item).kind === 'weapon' && !armed && !c.roster.some(m => m.def.spellcasting?.cantrips.length)) {
    return no('that is the last weapon you have');
  }
  return yes({
    ...c,
    gold: c.gold + sellPrice(what.item) * qty,
    items: what.qty === qty ? c.items.filter(o => o !== what)
      : c.items.map(o => (o === what ? { ...o, qty: o.qty - qty } : o)),
  });
}

export const withMember = (c          , key        , change                       )           =>
  ({ ...c, roster: c.roster.map(m => (m.def.key === key ? change(m) : m)) });

/** Why somebody cannot use a weapon, armour or shield, counting what else they wear. */
const unfit = (def           , abilities               , w      )           =>
  (!w.base ? [] : (w.kind === 'weapon' ? weaponProblems : armorProblems)({ ...def, abilities, training: [...def.training ?? [], ...featTraining(def), ...taught(def), ...(w.kind === 'weapon' && bondsWith(def, w.base) ? ['martial'] : [])] }, w.base));

/** A pact makes them trained with the weapon it is made with, any melee weapon there is (Pact of the Blade). */
const bondsWith = (def           , base        )          => !hasProperty(base, 'Ammunition')
  && featuresFor(content().packs ?? [], def.class, def.subclass, 20, { options: def.picks?.options ?? {} }                                     ).some(f => f.sheet?.bond);

/** Why an item cannot be worn along with everything else they have on. `leaving` is what it takes the place of. */
function magicProblems(c          , m        , w      , leaving               )           {
  const out           = [];
  const others = worn(m.gear).filter(id => id !== leaving).map(id => ware(owned(c, id).item));
  if (w.place) {
    const there = others.filter(o => o.place === w.place);
    if (there.some(o => o.key === w.key)) out.push(`${m.def.name} already wears a ${w.name}, and a second does nothing`);
    else if (there.length >= PLACES[w.place]) out.push(`${m.def.name} would have to take off the ${there.map(o => o.name).join(' or the ')} first`);
  }
  if (w.attune === 'spellcaster' && !m.def.spellcasting) out.push(`only a spellcaster can attune to the ${w.name}`);
  const attuned = others.filter(o => o.attune);
  if (w.attune && attuned.length >= ATTUNED) {
    out.push(`${m.def.name} is attuned to ${ATTUNED} things already: the ${attuned.map(o => o.name).join(', the ')}`);
  }
  return out;
}

/** Put one of a stack of potions or bombs on somebody's belt, as an item of its own. */
function pocket(c          , m        , what           )          {
  const by = wearer(c, what.id);
  if (by) return no(`${by.def.name} has it on their belt`);
  if (m.gear.belt.length >= BELT) return no(`${m.def.name} has ${BELT} things on their belt already`);
  const one            = what.qty === 1 ? what : { id: `item-${c.itemCount + 1}`, item: what.item, qty: 1 };
  const next           = what.qty === 1 ? c
    : { ...c, itemCount: c.itemCount + 1, items: [...c.items.map(o => (o === what ? { ...o, qty: o.qty - 1 } : o)), one] };
  return yes(withMember(next, m.def.key, x => ({ ...x, gear: { ...x.gear, belt: [...x.gear.belt, one.id] } })));
}

/** Back from the belt to the pile it came from. */
function restack(c          , id        )           {
  const what = owned(c, id), pile = stash(c).find(o => o.item === what.item && o.id !== id);
  if (!usedUp(ware(what.item).kind) || !pile) return c;
  return { ...c, items: c.items.filter(o => o !== what).map(o => (o === pile ? { ...o, qty: o.qty + what.qty } : o)) };
}

/**
 * Put something on. Armour and shields replace what was there; a weapon joins
 * the ones already carried. Putting on something that asks for attunement is
 * attuning to it, so it needs one of the three to be free.
 */
export function equip(c          , memberKey        , id        )          {
  const m = member(c, memberKey);
  const w = ware(owned(c, id).item);
  if (c.active) return no(AWAY);
  if (usedUp(w.kind)) return pocket(c, m, owned(c, id));

  const reasons           = [];
  const by = wearer(c, id);
  if (by) reasons.push(`${by.def.name} has it equipped`);
  const leaving = w.kind === 'armor' ? m.gear.armor : w.kind === 'shield' ? m.gear.shield : null;
  reasons.push(...unfit(m.def, wornAbilities(c, m), w), ...(by ? [] : magicProblems(c, m, w, leaving)));

  const carried = m.gear.weapons.map(x => ware(owned(c, x).item));
  const twoHanded = w.kind === 'shield' ? carried.find(x => hasProperty(x.base , 'Two-Handed'))
    : w.kind === 'weapon' && m.gear.shield && hasProperty(w.base , 'Two-Handed') ? w : undefined;
  if (twoHanded) reasons.push(`the ${twoHanded.name} takes both hands, so it cannot go with a shield`);
  // The engine has no second attack with the other hand, so a twin would change nothing.
  if (!by && w.kind === 'weapon' && carried.some(x => x.key === w.key)) reasons.push(`${m.def.name} already carries a ${w.name}, and a second does nothing`);
  if (reasons.length) return no(...reasons);

  return yes(withMember(c, memberKey, x => ({
    ...x,
    gear: w.kind === 'weapon' ? { ...x.gear, weapons: [...x.gear.weapons, id] }
      : w.kind === 'wondrous' ? { ...x.gear, wondrous: [...x.gear.wondrous, id] } : { ...x.gear, [w.kind]: id },
  })));
}

export function unequip(c          , memberKey        , id        )          {
  const m = member(c, memberKey);
  owned(c, id);
  if (c.active) return no(AWAY);
  if (!worn(m.gear).includes(id)) return no(`${m.def.name} does not have it equipped`);
  const next = withMember(c, memberKey, x => ({
    ...x,
    gear: {
      armor: x.gear.armor === id ? null : x.gear.armor,
      shield: x.gear.shield === id ? null : x.gear.shield,
      weapons: x.gear.weapons.filter(w => w !== id),
      wondrous: x.gear.wondrous.filter(w => w !== id),
      belt: x.gear.belt.filter(w => w !== id),
    },
  }));
  // Taking off what makes them strong enough for something else they have on.
  const left = member(next, memberKey), abilities = wornAbilities(next, left);
  const heavy = wares(next, left).filter(w => unfit(left.def, abilities, w).length);
  if (heavy.length) return no(`without it ${m.def.name} could not use the ${heavy.map(w => w.name).join(' or the ')}`);
  return yes(restack(next, id));
}

/** Pay the healer to take one level of fatigue off. */
export function healFatigue(c          , memberKey        )          {
  const m = member(c, memberKey);
  const cost = campaignContent().settings.healPrice;
  if (c.active) return no(AWAY);
  if (!m.fatigue) return no(`${m.def.name} is not fatigued`);
  if (c.gold < cost) return no(`that costs ${cost} gold, and there is ${c.gold}`);
  return yes(withMember({ ...c, gold: c.gold - cost }, memberKey, x => ({ ...x, fatigue: x.fatigue - 1 })));
}

// ---------------------------------------------------------------- missions

/** Why this mission cannot be started now. Empty when it can. */
export function missionProblems(c          , missionKey        )           {
  const out           = [];
  if (c.active) out.push(AWAY);
  if (c.rewards) out.push('the last mission has not been settled yet');
  for (const key of mission(missionKey).requires) {
    if (!c.missions[key]?.clears) out.push(`${mission(key).name} has to be cleared first`);
  }
  if (!c.party.length) out.push('the party is empty');
  for (const key of c.party) {
    const { def, gear } = member(c, key);
    // Only somebody trained in it has an Unarmed Strike; anybody else would stand there.
    if (!gear.weapons.length && !def.spellcasting?.cantrips.length && !featuresOf(def.class, def.subclass, def.level).does.some(w => w.power.unarmed)) out.push(`${def.name} has nothing to fight with`);
  }
  return out;
}

export function startMission(c          , missionKey        )          {
  const problems = missionProblems(c, missionKey);
  if (problems.length) return no(...problems);

  const party = c.party.map(key => member(c, key));
  const run = startRun({
    // Its own dice each time, and the same ones after a reload (D15).
    seed: new Rng(c.seed).fork(`mission-${c.sorties}`).seed,
    roster: party.map(m => deriveCharacter(fieldMember(c, m))),
    plans: mission(missionKey).fights.map(key => {
      const e = catalogued(key);
      return { key, mapKey: e.map, enemies: e.enemies, label: e.name, ...(e.scenario ? { scenario: e.scenario } : {}) };
    }),
    fatigue: Object.fromEntries(party.filter(m => m.fatigue).map(m => [m.def.key, m.fatigue])),
  });
  // Setting out is what fixes the spells of somebody who only changes one a level.
  const roster = c.roster.map(m => (c.party.includes(m.def.key) && !m.def.spellcasting?.was ? { ...m, def: settled(m.def) } : m));
  return yes({ ...c, roster, sorties: c.sorties + 1, active: { missionKey, run, fighting: false, rested: false } });
}

const onMission = (c          )                => {
  if (!c.active) throw new Error('the party is not on a mission');
  return c.active;
};

/** The short rest offered between two fights: once, and not before the first. */
export function restBetweenFights(c          )                               {
  const a = onMission(c);
  if (a.fighting) return no('there is a fight going on');
  if (!a.run.index) return no('nobody has fought yet');
  if (a.rested) return no('the party has already rested here');
  const run = structuredClone(a.run);
  const { lines } = shortRest(run);
  return { ...yes({ ...c, active: { ...a, run, rested: true } }), lines };
}

/** Begin the mission's next fight: the first, or the one after the last that was won. */
export function nextFight(c          )                                {
  const a = onMission(c);
  if (a.fighting) return no('there is a fight going on');
  const fight = beginEncounter(structuredClone(a.run));
  return { ...yes({ ...c, active: { ...a, fighting: true } }), fight };
}

/** Bring a finished fight home. The last one, or a lost one, ends the mission. */
export function finishFight(c          , fight           )          {
  const a = onMission(c);
  if (!a.fighting) throw new Error('the campaign is not in a fight');
  checkSameFight(a.run, fight);
  if (!fight.over) return no('the fight is not over');

  let run = structuredClone(a.run);
  finishEncounter(run, fight);
  run = structuredClone(run);                 // and nothing of the fight's is shared
  if (!run.finished) return yes({ ...c, active: { ...a, run, fighting: false, rested: false, recalled: [] } });
  return yes(comeHome(c, a.missionKey, run, fight.winner === 'party' ? 'cleared' : 'defeat'));
}

/** Turn back between fights. It counts as a failure. */
export function abandonMission(c          )          {
  const a = onMission(c);
  if (a.fighting) return no('there is no leaving in the middle of a fight');
  return yes(comeHome(c, a.missionKey, a.run, 'abandoned'));
}

function checkSameFight(run     , fight           )       {
  const sent = partyAlive(run).map(x => x.sourceKey).sort().join();
  const there = fight.combatants.filter(x => isHero(x)).map(x => x.sourceKey).sort().join();
  if (sent !== there || fight.map.key !== run.plans[run.index].mapKey) throw new Error('that is not the fight this mission is in');
}

/** The potions and bombs somebody used up, by id. What they wear that does the same thing was used first. */
function usedOnTheWay(c          , x           )           {
  const { gear } = member(c, x.sourceKey), out           = [];
  const powerOf = (id        ) => ware(owned(c, id).item).power;
  for (const [spell, charm] of Object.entries(x.charms ?? {})) {
    if (!charm.usedUp || charm.left === null || charm.uses === null) continue;
    const kept = worn(gear).filter(id => !gear.belt.includes(id))
      .reduce((n, id) => n + (powerOf(id)?.spells?.find(s => s.spell === spell)?.uses ?? 0), 0);
    const gone = Math.max(0, charm.uses - charm.left - kept);
    out.push(...gear.belt.filter(id => powerOf(id)?.spells?.some(s => s.spell === spell)).slice(0, gone));
  }
  return out;
}

/**
 * The end of a mission, however it ended. Coming home is the long rest, so of
 * everything the run did to them the characters keep only fatigue. What they
 * set out with fades first; otherwise a defeat's one level would be gone
 * before anyone felt it. Whoever reaches `FATIGUE.gone` leaves the roster, and
 * what they wore goes to the stash.
 */
function comeHome(c          , missionKey        , run     , outcome                    )           {
  const won = outcome === 'cleared';
  const fallen = run.party.filter(x => x.deathSaves?.dead).map(x => x.sourceKey);
  const went = new Set(run.party.map(x => x.sourceKey));
  const clears = c.missions[missionKey]?.clears ?? 0;
  const { gold, items, choose, level } = mission(missionKey).rewards;
  const first = won && clears === 0;

  const tired = c.roster.map(m => {
    const gained = (fallen.includes(m.def.key) ? FATIGUE.death : 0) + (!won && went.has(m.def.key) ? FATIGUE.defeat : 0);
    return { ...m, fatigue: Math.max(0, m.fatigue - FATIGUE.fades) + gained };
  });
  const emptied = new Set(run.party.flatMap(x => usedOnTheWay(c, x)));
  const spent = tired.map(m => ({ ...m, gear: { ...m.gear, belt: m.gear.belt.filter(id => !emptied.has(id)) } }));
  const roster = spent.filter(m => m.fatigue < FATIGUE.gone);
  const lost = tired.filter(m => m.fatigue >= FATIGUE.gone).map(m => ({ key: m.def.key, name: m.def.name }));
  const stays = (key               )          => roster.some(m => m.def.key === key);
  const party = c.party.filter(stays);

  return {
    ...c,
    active: null,
    items: c.items.filter(o => !emptied.has(o.id)),
    roster,
    party,
    playing: stays(c.playing) ? c.playing : party[0] ?? roster[0]?.def.key ?? null,
    missions: won ? { ...c.missions, [missionKey]: { clears: clears + 1 } } : c.missions,
    rewards: {
      missionKey, outcome, fallen, lost,
      gold: won ? gold : 0,
      items: first ? [...items] : [],
      choose: first ? [...(choose ?? [])] : [],
      level: first && level && c.level < MAX_LEVEL,
    },
  };
}

/** Take what the last mission earned: gold, items and the roster's new level. After a failure, just move on. */
export function claimRewards(c          , pick         )          {
  const r = c.rewards;
  if (!r) return no('there is nothing to claim');
  let next           = { ...c, rewards: null, gold: c.gold + r.gold };
  if (r.choose.length && !r.choose.includes(pick )) return no(`choose one: the ${r.choose.map(k => ware(k).name).join(', the ')}`);
  for (const key of [...r.items, ...(r.choose.length ? [pick ] : [])]) next = addItems(next, key, 1);
  return yes(r.level ? gainLevel(next) : next);
}

// ------------------------------------------------------------------ levels

/** The choices reaching this level gives a class. */
export function choicesAt(className        , level        , subclass         )               {
  const features        = baseClass(className).featuresByLevel?.[level] ?? [];
  const casting = casterOf(className, subclass)?.spellcasting;
  const more = (table                                    )         => (table?.[level] ?? 0) - (table?.[level - 1] ?? 0);
  // The pack adds the ones the bundle's class table leaves out, like a Rogue's at 10 (D27).
  const increase = features.some(f => f.name === 'Ability Score Improvement') || classRow(className)?.increases?.includes(level);
  const all               = [
    { level, kind: 'ability-increase', count: increase ? 1 : 0 },
    { level, kind: 'cantrip', count: more(casting?.cantripsByLevel) },
    { level, kind: 'prepared-spell', count: more(casting?.preparedByLevel) },
  ];
  return all.filter(x => x.count > 0);
}

/** Their choices, with the spells the subclass always has prepared by the campaign's level. Those are nobody's choice. */
function withGranted(c          , m        )            {
  if (!m.def.spellcasting) return m.def;
  const granted = spellbookFor(fieldMember(c, m)).spells.filter(s => s.alwaysPrepared && !s.discovered).map(s => s.name);
  const { prepared } = m.def.spellcasting;
  return { ...m.def, spellcasting: { ...m.def.spellcasting, prepared: [...new Set([...prepared, ...granted])] } };
}

/** Two more spells for the book, with every level. */
const morePages = (def           )            => (def.spellcasting?.book
  ? { ...def, spellcasting: { ...def.spellcasting, free: (def.spellcasting.free ?? 0) + PAGES_A_LEVEL } } : def);

/**
 * The lists as they stand, for a class that may only replace one spell with each
 * level (spellbook.ts). Nobody else's choices are remembered.
 */
function settled(def           )            {
  const s = def.spellcasting;
  if (!s || classRow(def.class)?.changes !== 'level') return def;
  return { ...def, spellcasting: { ...s, was: { cantrips: [...s.cantrips], prepared: [...s.prepared], ...(s.found ? { found: [...s.found] } : {}) } } };
}

/** A wizard who joins brings a spellbook. */
function withBook(def                                )            {
  const { level, ...rest } = def, book = level && !def.spellcasting?.book && newBook(def                );
  return book ? { ...rest, spellcasting: { ...rest.spellcasting , ...book } } : rest;
}

/** An Evoker's Evocation Savant: two Evocation spells for the book at level 3, and one with each new level of slot, free (D128). */
export function savantFree(c          , m        )         {
  if (!savantOf({ ...m.def, level: c.level })) return 0;
  return Math.max(0, 1 + Math.min(9, Math.floor((c.level - 1) / 2)) - (m.def.spellcasting?.savant ?? 0));
}
const bySavant = (c          , m        , s                    )          =>
  savantFree(c, m) > 0 && s.school.toLowerCase() === savantOf({ ...m.def, level: c.level }) .toLowerCase();

/** What a spell costs a wizard to copy: nothing while they have a level's free ones to choose. */
export function copyPrice(c          , m        , s                                   )         {
  return m.def.spellcasting?.free || bySavant(c, m, s) ? 0 : campaignContent().settings.copyPrice * s.level;
}

/** What the library has for one wizard. */
export const libraryFor = (c          , key        )                   => unwritten(fieldMember(c, member(c, key)));

/** Copy a spell into a wizard's book. */
export function copySpell(c          , key        , name        )          {
  if (c.active) return no(AWAY);
  const m = member(c, key), casting = m.def.spellcasting;
  if (!casting?.book) return no(`${m.def.name} keeps no spellbook`);
  if (casting.book.includes(name)) return no(`${name} is in ${m.def.name}'s book already`);
  const found = libraryFor(c, key).find(s => s.name === name);
  if (!found) return no(`the library has no ${name} that ${m.def.name} could cast`);
  const cost = copyPrice(c, m, found), savant = bySavant(c, m, found);
  if (c.gold < cost) return no(`that costs ${cost} gold, and there is ${c.gold}`);
  return yes(withMember({ ...c, gold: c.gold - cost }, key, x => ({
    ...x, def: { ...x.def, spellcasting: { ...x.def.spellcasting , book: [...casting.book , name], ...(savant ? { savant: (casting.savant ?? 0) + 1 } : { free: Math.max(0, (casting.free ?? 0) - 1) }) } },
  })));
}

/** Everyone on the roster, on the bench or not. */
function gainLevel(c          )           {
  const level = Math.min(MAX_LEVEL, c.level + 1);
  if (level === c.level) return c;
  const up = { ...c, level };
  return {
    ...up,
    roster: c.roster.map(m => {
      const def = morePages(withGranted(up, m));
      // A new level is a new swap, for whoever has set out before.
      return { ...m, def: def.spellcasting?.was ? settled(def) : def, owed: [...m.owed, ...choicesAt(m.def.class, level, m.def.subclass)] };
    }),
  };
}

// ------------------------------------------------------------- persistence

/**
 * The whole campaign as text. A fight in progress is part of it, so it has to
 * be handed in: a save that said "fighting" without the fight would let a
 * reload take back a fight that was going badly.
 */
export function serializeCampaign(c          , fight                   = null)         {
  if (Boolean(c.active?.fighting) !== Boolean(fight)) {
    throw new Error(fight ? 'the campaign is not in a fight, but was given one to save'
      : 'the campaign is in a fight, which has to be saved with it');
  }
  return JSON.stringify({
    ...c,
    active: c.active && { ...c.active, run: JSON.parse(serializeRun(c.active.run)) },
    fight: fight && JSON.parse(serializeEncounter(fight)),
  });
}

export function deserializeCampaign(json        )                                                  {
  const { fight: savedFight, ...raw } = JSON.parse(json);
  if (raw.schemaVersion === 1) {
    raw.schemaVersion = 2;
    for (const m of raw.roster) { m.gear.wondrous = []; m.gear.belt = []; m.def = withBook({ ...m.def, level: raw.level }); }
    if (raw.rewards) raw.rewards.choose = [];
  }
  if (raw.schemaVersion === 2) { raw.schemaVersion = 3; tradeIn(raw); }
  if (raw.schemaVersion !== CAMPAIGN_SCHEMA_VERSION) {
    throw new Error(`campaign schemaVersion ${raw.schemaVersion} is not supported (this build reads ${CAMPAIGN_SCHEMA_VERSION})`);
  }
  usePacks(Array.isArray(raw.packs) ? raw.packs.map((p     ) => p?.key) : []);
  // Who is at the bar is worked out, not stored: a save from before there were more classes keeps its strangers until the next mission.
  knowsMore(raw);
  const campaign           = {
    ...raw, active: raw.active && { ...raw.active, run: deserializeRun(JSON.stringify(raw.active.run)) },
  };
  const fight = savedFight ? deserializeEncounter(JSON.stringify(savedFight)) : null;
  checkCampaign(campaign, fight);
  return { campaign, fight };
}

/**
 * What a save from before D116 has of the items that are gone: gold for each,
 * and the ordinary weapon or armour in its place, still worn. Whoever is then
 * attuned to too much, because more things ask for it now, takes the last off.
 */
function tradeIn(raw     )       {
  const { retired, items } = campaignContent(), wareOf = (id        ) => items.find(w => w.key === raw.items.find((o           ) => o.id === id)?.item);
  const gone = new Set        ();
  for (const o of raw.items               ) {
    const was = retired[o.item];
    if (!was) continue;
    raw.gold += was.gold * o.qty;
    if (was.becomes) o.item = was.becomes; else gone.add(o.id);
  }
  raw.items = raw.items.filter((o           ) => !gone.has(o.id));
  for (const m of raw.roster) {
    const g       = m.gear, seen = new Set        ();
    g.wondrous = g.wondrous.filter(id => !gone.has(id) && !(wareOf(id)?.attune === 'spellcaster' && !m.def.spellcasting));
    // Two swords that were different are the same one now.
    g.weapons = g.weapons.filter(id => { const k = wareOf(id) .key; return !seen.has(k) && Boolean(seen.add(k)); });
    const attuned = () => [g.armor, g.shield, ...g.weapons, ...g.wondrous].filter(id => id && wareOf(id)?.attune).length;
    while (attuned() > ATTUNED && g.wondrous.some(id => wareOf(id)?.attune)) g.wondrous.splice(g.wondrous.findLastIndex(id => wareOf(id)?.attune), 1);
  }
  if (raw.rewards) {
    const now = mission(raw.rewards.missionKey).rewards;
    raw.rewards.items = raw.rewards.items.filter((k        ) => !retired[k]);
    if (raw.rewards.choose.some((k        ) => retired[k])) raw.rewards.choose = [...(now.choose ?? [])];
  }
}

/** Everything a save names has to exist, or it is refused now and by name (D9). */
function checkCampaign(c          , fight                  )       {
  const wrong = (what        )        => { throw new Error(`this campaign save is not usable: ${what}`); };
  if (!Number.isInteger(c.level) || c.level < 1 || c.level > MAX_LEVEL) wrong(`level ${c.level}`);
  if (!Number.isInteger(c.gold) || c.gold < 0) wrong(`${c.gold} gold`);
  if (new Set(c.items.map(o => o.id)).size !== c.items.length) wrong('two items share an id');
  for (const o of c.items) ware(o.item);
  if (new Set(c.roster.map(m => m.def.key)).size !== c.roster.length) wrong('two members share a key');

  const all = c.roster.flatMap(m => worn(m.gear));
  if (new Set(all).size !== all.length) wrong('one item is equipped twice');
  for (const m of c.roster) {
    const kindOf = (id        ) => ware(owned(c, id).item).kind;
    const { armor, shield, weapons, wondrous, belt } = m.gear;
    if ((armor && kindOf(armor) !== 'armor') || (shield && kindOf(shield) !== 'shield') || weapons.some(id => kindOf(id) !== 'weapon') || wondrous.some(id => kindOf(id) !== 'wondrous') || belt.some(id => !usedUp(kindOf(id)))) {
      wrong(`${m.def.name} has something in the wrong place`);
    }
    if (attunedTo(c, m).length > ATTUNED) wrong(`${m.def.name} is attuned to more than ${ATTUNED} things`);
    if (!(m.fatigue >= 0 && m.fatigue < FATIGUE.gone)) wrong(`${m.def.name} has ${m.fatigue} levels of fatigue`);
    deriveCharacter(fieldMember(c, m));       // throws for a class or a base nobody knows
  }
  if (!Array.isArray(c.met) || c.roster.some(m => !c.met.includes(m.def.key))) wrong('somebody on the roster was never met');
  if (c.party.length > 4 || new Set(c.party).size !== c.party.length) wrong('the party is not one to four different members');
  for (const key of c.party) member(c, key);
  if (c.playing !== null) member(c, c.playing);
  else if (c.roster.length) wrong('nobody is being played');

  for (const key of Object.keys(c.missions)) mission(key);
  if (c.active) mission(c.active.missionKey);
  if (c.rewards) { mission(c.rewards.missionKey); [...c.rewards.items, ...c.rewards.choose].forEach(ware); }
  if (Boolean(c.active?.fighting) !== Boolean(fight)) wrong('its fight is missing');
  if (c.active && fight) checkSameFight(c.active.run, fight);
}
