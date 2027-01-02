// The campaign's routes (D98), kept apart from the fight's. `sim/api.ts` owns the
// fight on the table and lends it to a campaign through `Table`; everything
// here turns a request into a call on the campaign engine and the result into
// what the screens draw. No rule is decided here (D1): a refusal carries the
// engine's own reasons.
import {
  abandonMission, buy, campaignLost, claimRewards, deserializeCampaign, equip, fieldMember, finishFight, healFatigue,
  emptyCampaign, member, missionProblems, newCampaign, nextFight, restBetweenFights, sell, sellPrice, serializeCampaign, startMission,
  attunedTo, copyPrice, copySpell, libraryFor, missingFrom, packsGone, packsOf, onSaleFrom, savantFree, stash, unequip, FATIGUE,
} from './engine/campaign-state.js?v=mydz9lb8';
                                                                            
import {
  choosePick, customOffer, foundCampaign, hire, hireCustom, levelUp, offers, PARTY_SIZE, recallers, recallSpell, setParty, setPlaying,
} from './engine/roster.js?v=mydz9lb8';
                                                      
import { choicesFor, make } from './engine/making.js?v=mydz9lb8';
                                                 
import { FIRST, gearFor, LAST, looksFor, worth } from './engine/hires.js?v=mydz9lb8';
import { hireClasses, optionsFor } from './engine/classes.js?v=mydz9lb8';
import { featCalled, featOffers, kinFeats, originOf } from './engine/feats.js?v=mydz9lb8';
                                                   
import { art, campaignContent, casterOf, characterOptions, content, item, mission, packsHere, spell, ware } from './engine/content.js?v=mydz9lb8';
import { usedUp } from './engine/campaign-content.js?v=mydz9lb8';
                                                               
import { ATTUNED, BELT, describeArt, describePower } from './engine/magic.js?v=mydz9lb8';
import { picksOwed, pickSlots } from './engine/picks.js?v=mydz9lb8';
import { deriveCharacter } from './engine/character.js?v=mydz9lb8';
                                                          
                                                       
                                                

/** What the fight's half of the API lets the campaign do with the table. */
                        
                            
                                                                                        
                                                      
                                            
                 
 

                                               
const ok = (data         )        => ({ status: 200, data });
const refuse = (reasons          )        => ({ status: 400, data: { error: reasons.join('; '), reasons } });

const GEAR_NAME = (base        )         => item(base).name;

/** The picture for a look, or null for one of the 3D heroes, who are drawn by name. */
export function spriteOf(look      )                {
  if (!('sprite' in look)) return null;
  const sheet = art()?.sheets[look.sprite];
  return sheet ? { key: look.sprite, ...sheet } : null;
}

/** The numbers a person is judged by, from the same derivation the fight uses. */
function numbers(sheet              ) {
  const d = deriveCharacter(sheet);
  return {
    class: sheet.class, subclass: sheet.subclass ?? null, species: sheet.species ?? null, level: sheet.level,
    abilities: sheet.abilities, ac: d.ac, hp: d.maxHp,
    attacks: d.attacks.map(a => ({
      name: a.name, toHit: a.toHit,
      damage: a.damage.map(x => `${x.count}d${x.die}${x.bonus ? (x.bonus > 0 ? `+${x.bonus}` : x.bonus) : ''} ${x.type}`).join(' + '),
    })),
  };
}

function featsView(c          , m        ) {
  const def = { ...fieldMember(c, m), abilities: m.def.abilities };
  const line = (t           )         => [t.ability && `+${featCalled(t.feat)?.raises?.by ?? 1} ${t.ability.toUpperCase()}`, t.list, ...(t.cantrips ?? []), t.spell, ...(t.skills ?? []).map(k => characterOptions().skills.find((s     ) => s.key === k)?.name ?? k)].filter(Boolean).join(', ');
  return {
    feats: (def.feats ?? []).map(t => ({ name: t.feat, chose: line(t), card: featCalled(t.feat)?.card ?? null })),
    offers: m.owed.some(o => o.kind === 'ability-increase') ? featOffers(def) : [], origin: originOf(def), kinFeats: kinFeats(def),
  };
}

function memberView(c          , m        ) {
  const worn = (id        ) => {
    const w = ware(c.items.find(o => o.id === id) .item);
    return { id, name: w.name, detail: wareDetail(w), rarity: w.rarity ?? null, attuned: Boolean(w.attune) };
  };
  return {
    key: m.def.key, name: m.def.name, ...numbers(fieldMember(c, m)),
    look: m.look, sprite: spriteOf(m.look),
    fatigue: m.fatigue, gone: FATIGUE.gone, owed: m.owed,
    picks: pickSlots(fieldMember(c, m)), undecided: picksOwed(fieldMember(c, m)),
    // `feats` is what they have, `offers` what an increase could be taken as, and `origin` the one their background still owes them.
    ...featsView(c, m),
    subclass: m.def.subclass ?? null, missing: missingFrom(m),
    // What a pack other than the open rules gives them, for their page: there is no book to look it up in.
    added: (content().packs ?? []).slice(1).flatMap(p => p.features).filter(f => f.class === m.def.class && (!f.subclass || f.subclass === m.def.subclass) && f.level <= fieldMember(c, m).level)
      .map(f => ({ name: f.name, card: f.card ?? '', missing: f.missing ?? null })),
    inParty: c.party.includes(m.def.key), caster: Boolean(m.def.spellcasting ?? casterOf(m.def.class, m.def.subclass)?.spellcasting),
    book: m.def.spellcasting?.book ? { written: m.def.spellcasting.book.length, free: m.def.spellcasting.free ?? 0 } : null,
    gear: {
      armor: m.gear.armor ? worn(m.gear.armor) : null,
      shield: m.gear.shield ? worn(m.gear.shield) : null,
      weapons: m.gear.weapons.map(worn),
      wondrous: m.gear.wondrous.map(worn),
      belt: m.gear.belt.map(worn),
      attuned: attunedTo(c, m).length, attunedMost: ATTUNED, beltMost: BELT,
    },
  };
}

/** What the player may still change about somebody they are making. */
function choicesView(c          , want        ) {
  const made = make(c, want);
  return made.ok ? choicesFor(made) : null;
}

function offerView(o       ) {
  return {
    key: o.key, price: o.price, name: o.sheet.name, ...numbers(o.sheet),
    armor: o.sheet.armor ? GEAR_NAME(o.sheet.armor) : null, shield: o.sheet.shield,
    kit: { armor: o.sheet.armor, shield: o.sheet.shield, weapons: o.sheet.weapons.map(w => w.key) }, worth: worth(o.sheet.armor, o.sheet.shield, o.sheet.weapons.map(w => w.key)),
    look: o.look, sprite: spriteOf(o.look), about: o.about ?? null, pitch: o.pitch ?? null,
  };
}

/** "1d8 slashing · Versatile" or "AC 16 · heavy". */
function wareDetail(w      )         {
  const power = w.power ? describePower(w.power, usedUp(w.kind)) : '';
  // What a spell does can be looked up. What only an item does has to be said here.
  const arts = (w.power?.spells ?? []).map(s => spell(s.spell)).filter((s     ) => s.art).map(describeArt);
  return [w.base ? plainDetail(w) : '', power, ...arts].filter(Boolean).join(' · ');
}

function plainDetail(w      )         {
  const it = item(w.base ), plus = w.bonus ? ` +${w.bonus}` : '';
  if (w.kind === 'weapon') {
    const props = (it.properties ?? []).map((p     ) => p.property?.name).filter((n        ) => n && !/^(Cleave|Graze|Nick|Push|Sap|Slow|Topple|Vex)$/.test(n));
    return [`${it.damage_dice}${plus} ${it.damage_type?.name?.toLowerCase() ?? ''}`.trim(), ...props].join(' · ');
  }
  return w.kind === 'shield' ? `+${it.ac_base + (w.bonus ?? 0)} AC` : `AC ${it.ac_display}${plus} · ${it.category}`;
}

/** What it would do for each person in the party: their new AC, or why they cannot use it. */
function fits(c          , w      ) {
  // Tried on a copy that owns it and has nobody wearing it, so the answer is the engine's own.
  const trial           = { ...c, items: [...c.items, { id: 'on-trial', item: w.key, qty: 1 }] };
  return c.party.map(key => {
    const m = member(c, key), before = deriveCharacter(fieldMember(c, m)).ac, r = equip(trial, key, 'on-trial');
    // Whoever carries one already is said to have it, rather than left out (B21).
    const has = [m.gear.armor, m.gear.shield, ...m.gear.weapons].some(id => id && c.items.find(i => i.id === id)?.item === w.key);
    if (!r.ok) return { key, name: m.def.name, can: false, has, why: r.reasons.join('; ') };
    const after = deriveCharacter(fieldMember(r.campaign, member(r.campaign, key))).ac;
    return { key, name: m.def.name, can: true, has, ...(w.kind === 'armor' || w.kind === 'shield' || before !== after ? { before, after } : {}) };
  });
}

const wareView = (c          , w      ) =>
  ({ key: w.key, name: w.name, kind: w.kind, magic: Boolean(w.rarity && w.rarity !== 'common'), rarity: w.rarity ?? null, attune: Boolean(w.attune), detail: wareDetail(w), about: w.about ?? null, fits: fits(c, w) });

export function createCampaignRoutes(table       ) {
  let campaign                  = null;
  /** The last result, kept so the barkeep can say something fitting. */
  let lately                                   = null;

  const phaseOf = (c          )                                             =>
    (c.rewards ? 'rewards' : c.active ? (c.active.fighting ? 'fight' : 'between') : 'tavern');

  function rewardsView(c          ) {
    if (!c.rewards) return null;
    const r = c.rewards;
    return {
      ...r, mission: mission(r.missionKey).name,
      items: r.items.map(k => ware(k).name),
      choose: r.choose.map(k => wareView(c, ware(k))),
      fallen: r.fallen.map(key => c.roster.find(m => m.def.key === key)?.def.name).filter(Boolean),
      lost: r.lost.map(x => x.name),
      newLevel: r.level ? c.level + 1 : null,
    };
  }

  /** What there is to tell just now (D111): the fight ahead, what the last one turned up, and what the barkeep makes of it all. */
  function storyView(c          ) {
    const { story, missions } = campaignContent();
    const plans = c.active?.run.plans ?? [], at = c.active?.run.index ?? 0, told = (key         ) => (key ? story.fights[key] : undefined);
    const cleared = c.rewards?.outcome === 'cleared' ? mission(c.rewards.missionKey) : null;
    const furthest = missions.filter(m => c.missions[m.key]?.clears).at(-1);
    return {
      opening: story.opening,
      before: told(plans[at]?.key)?.before ?? null,
      after: told(cleared ? cleared.fights.at(-1) : c.active && !c.active.fighting && at > 0 ? plans[at - 1]?.key : undefined)?.after ?? null,
      home: furthest ? story.missions[furthest.key].marga : [],
    };
  }

  /** Everything the tavern and the screens around a mission show, short of the lists that take work. */
  function campaignView(c          ) {
    const { healPrice, hirePrice, gearAllowance } = campaignContent().settings;
    const a = c.active;
    return {
      phase: phaseOf(c), seed: c.seed, level: c.level, gold: c.gold, over: campaignLost(c), lately,
      prices: { heal: healPrice, hire: hirePrice, gear: gearAllowance }, partySize: PARTY_SIZE,
      party: c.party, playing: c.playing,
      packs: c.packs ?? [], packsGone: packsGone(c),
      roster: c.roster.map(m => memberView(c, m)),
      missions: campaignContent().missions.map(m => ({
        key: m.key, name: m.name, level: m.level, brief: m.brief, fights: m.fights.length,
        gold: m.rewards.gold, clears: c.missions[m.key]?.clears ?? 0,
        // Only the first clear gives these.
        items: c.missions[m.key]?.clears ? [] : m.rewards.items.map(k => ware(k).name),
        choose: c.missions[m.key]?.clears ? [] : (m.rewards.choose ?? []).map(k => ware(k).name),
        givesLevel: m.rewards.level && !c.missions[m.key]?.clears,
        problems: missionProblems(c, m.key),
        /** Not to be told about yet: it would give the story away. */
        ahead: m.requires.some(k => !c.missions[k]?.clears),
      })),
      active: a && {
        mission: mission(a.missionKey).name, fight: a.run.index + 1, fights: a.run.plans.length, rested: a.rested, recall: recallers(c),
        party: a.run.party.map(x => ({ name: x.name, hp: Math.max(0, x.hp), maxHp: x.maxHp, dead: Boolean(x.deathSaves?.dead) })),
      },
      rewards: rewardsView(c), story: storyView(c),
    };
  }

  /** The one answer every route here gives: where the campaign is, and the fight when there is one. */
  function view(extra         = {})        {
    if (!campaign) return ok({ phase: 'title', campaign: null, ...extra });
    const phase = phaseOf(campaign);
    return ok({ ...(phase === 'fight' ? table.view() : {}), phase, campaign: campaignView(campaign), ...extra });
  }

  function put(r              , extra         = {})        {
    if (!r.ok) return refuse(r.reasons);
    campaign = r.campaign;
    return view(extra);
  }

  function home()           {
    if (!campaign) throw new Error('there is no campaign yet');
    return campaign;
  }

  /** What the first screen needs to offer the four heroes and somebody new. */
  function setup() {
    const { heroes, settings } = campaignContent();
    const priced = (base        ) => {
      const w = campaignContent().items.find(x => x.base === base && !x.rarity) ;
      return { key: base, name: w.name, price: w.price, detail: wareDetail(w), needsStr: item(base).strength_score_required ?? null };
    };
    return {
      gearAllowance: settings.gearAllowance, partySize: PARTY_SIZE,
      heroes: heroes.map(h => ({
        key: h.key, name: h.name, look: h.look, ...numbers(h),
        armor: h.armor, shield: h.shield, weapons: h.weapons.map(w => w.key),
      })),
      species: Object.values     (characterOptions().species).map(s => s.name),
      names: { first: FIRST, last: LAST },
      // Everything plain there is to carry: a Protector may have more of it than their class.
      wares: Object.fromEntries(campaignContent().items.filter(w => w.base && !w.rarity).map(w => [w.base, priced(w.base )])),
      classes: Object.fromEntries(hireClasses().map(cls => {
        const gear = gearFor(cls), { primaryAbility, hitDie, saveProficiencies, skills, armorTraining, weapons } = optionsFor(cls);
        const facts = { main: primaryAbility, die: hitDie, saves: saveProficiencies, skills: skills.choose, armor: armorTraining, weapons: weapons.categories, only: weapons.restriction };
        return [cls, { facts, subclasses: optionsFor(cls).subclasses.map((s     ) => s.name), armor: gear.armor.map(priced), shield: gear.shield, weapons: gear.weapons.map(priced), looks: looksFor(cls).map(k => ({ key: k, sprite: spriteOf({ sprite: k }) })) }];
      })),
    };
  }

  /** The party a set of slots would make, with what is wrong with each, before anything is started. */
  function preview(seed        , slots        ) {
    const r = foundCampaign({ seed, slots });
    // One at a time, so one bad slot does not hide the others or get them blamed for it. Who a custom slot
    // draws depends on its place, so a bad one before it is stood in for rather than left out.
    const before         = [];
    const people = slots.map((slot, i) => {
      const alone = r.ok ? r : foundCampaign({ seed, slots: 'custom' in slot ? [...before, slot] : [slot] });
      const soFar = !('custom' in slot) || !alone.ok ? null : before.length ? foundCampaign({ seed, slots: [...before] }) : { ok: true         , campaign: emptyCampaign(seed) };
      const choices = soFar?.ok && 'custom' in slot ? choicesView(soFar.campaign, slot.custom) : null;
      before.push(alone.ok ? slot : 'hero' in slot ? { hero: slot.hero } : { custom: { name: `Nobody ${i}`, class: slot.custom.class } });
      if (!alone.ok) return { ok: false, reasons: alone.reasons };
      const m = r.ok ? r.campaign.roster[i] : alone.campaign.roster.at(-1) , def = fieldMember(alone.campaign, m);
      const weapons = def.weapons.map(w => w.key);
      return { ok: true, name: def.name, ...numbers(def), look: m.look, sprite: spriteOf(m.look), armor: def.armor, shield: def.shield, weapons, choices, worth: worth(def.armor, def.shield, weapons), caster: Boolean(def.spellcasting) };
    });
    return { ready: r.ok, reasons: r.ok ? [] : r.reasons, people };
  }

  function shop(c          ) {
    return {
      wares: campaignContent().items.map(w => ({ ...wareView(c, w), price: w.price, from: onSaleFrom(w) > c.level ? onSaleFrom(w) : null })),
      stash: stash(c).map(o => ({ ...wareView(c, ware(o.item)), id: o.id, qty: o.qty, sells: sellPrice(o.item) })),
    };
  }

  /** The library: every wizard on the roster, and what each could copy next. */
  function library(c          ) {
    return c.roster.filter(m => m.def.spellcasting?.book).map(m => ({
      key: m.def.key, name: m.def.name, look: m.look, sprite: spriteOf(m.look), written: m.def.spellcasting .book, free: m.def.spellcasting .free ?? 0, savant: savantFree(c, m),
      spells: libraryFor(c, m.def.key).map(s => ({ ...s, price: copyPrice(c, m, s) })),
    }));
  }

  /** The fight that was just decided comes home; anything else moves on to the next one. */
  function next()        {
    const c = home(), fight = table.fight();
    if (c.active?.fighting) {
      if (!fight?.over) return refuse(['the fight is not over']);
      const r = finishFight(c, fight);
      if (!r.ok) return refuse(r.reasons);
      campaign = r.campaign;
      table.set(null, campaign.active?.run ?? null);
      return view();
    }
    const r = nextFight(c);
    if (!r.ok) return refuse(r.reasons);
    campaign = r.campaign;
    table.set(r.fight, r.campaign.active .run);
    return view();
  }

  function load(text        )       {
    const loaded = deserializeCampaign(text);        // throws, by name, before anything is touched
    campaign = loaded.campaign;
    lately = null;
    table.set(loaded.fight, campaign.active?.run ?? null);
  }

  const save = ()                => campaign && serializeCampaign(campaign, campaign.active?.fighting ? table.fight() : null);

  /** Every pack on this device, for the screen that switches them on. */
  const packList = () => packsHere().map((p, i) => ({ key: p.key, name: p.name, credit: p.credit ?? null, always: !i, own: Boolean(p.own),
    // What is in it. The open rules are what everybody has, and are not read out.
    lines: i ? [
      ...p.features.map(f => ({ name: f.name, who: `${f.subclass ?? f.class}, level ${f.level}`, card: f.card ?? null, missing: f.missing ?? null })),
      ...(p.feats ?? []).map(f => ({ name: f.name, who: `${f.kind} feat`, card: f.card, missing: f.missing ?? null })),
    ] : [],
  }));

  /** Answers a campaign route, or null when the path is somebody else's. */
  function handle(method        , path        , body     )               {
    const post = method === 'POST', b = body ?? {};
    switch (path) {
      case '/api/campaign/setup': return ok(setup());
      case '/api/campaign/packs': return ok({ packs: packList() });
      case '/api/campaign/people': return ok(campaignContent().people.lines);
      case '/api/campaign/state': return view();
      case '/api/campaign/save':
        return ok({ filename: `campaign-seed-${home().seed}.json`, data: JSON.parse(save() ) });
      case '/api/shop/list': return ok(shop(home()));
      case '/api/library/list': return ok({ library: library(home()) });
      case '/api/hire/list': return ok({ offers: offers(home()).map(offerView) });
    }
    if (!post) return null;
    switch (path) {
      case '/api/campaign/preview': return ok(preview(Number(b.seed), b.slots          ));
      case '/api/campaign/new': {
        const seed = Number(b.seed ?? Math.floor(Math.random() * 2 ** 31));
        const r          = Array.isArray(b.slots) ? foundCampaign({ seed, slots: b.slots           }) : { ok: true, campaign: newCampaign({ seed }) };
        if (!r.ok) return refuse(r.reasons);
        lately = null;
        table.set(null, null);
        return put(r);
      }
      case '/api/campaign/load':
        try { load(JSON.stringify(b.data ?? b)); } catch (err     ) { return refuse([`could not load that campaign: ${err.message}`]); }
        return view();
      case '/api/mission/start': {
        const r = startMission(home(), String(b.mission));
        if (!r.ok) return refuse(r.reasons);
        campaign = r.campaign;
        return next();
      }
      case '/api/mission/next': return next();
      case '/api/mission/rest': {
        const r = restBetweenFights(home());
        return r.ok ? put(r, { rest: r.lines }) : refuse(r.reasons);
      }
      case '/api/mission/recall': return put(recallSpell(home(), String(b.key), String(b.out), String(b.into)));
      case '/api/mission/abandon': return put(abandonMission(home()));
      case '/api/rewards/claim': {
        const was = home().rewards, r = claimRewards(home(), b.pick === undefined ? undefined : String(b.pick));
        if (r.ok && was) lately = was.lost.length ? 'lost' : was.outcome === 'cleared' ? 'win' : 'defeat';
        return put(r);
      }
      case '/api/library/copy': {
        const r = copySpell(home(), String(b.key), String(b.spell));
        return r.ok ? put(r, { library: library(r.campaign) }) : refuse(r.reasons);
      }
      case '/api/shop/buy': {
        const r = buy(home(), String(b.item), Number(b.qty ?? 1));
        return r.ok ? put(r, { shop: shop(r.campaign) }) : refuse(r.reasons);
      }
      case '/api/shop/sell': {
        const r = sell(home(), String(b.id), Number(b.qty ?? 1));
        return r.ok ? put(r, { shop: shop(r.campaign) }) : refuse(r.reasons);
      }
      case '/api/hire/preview': {
        const r = customOffer(home(), b);
        return r.ok ? ok({ offer: { ...offerView(r.offer), choices: choicesView(home(), b) } }) : refuse(r.reasons);
      }
      case '/api/hire/take': {
        const r = b.custom ? hireCustom(home(), b.custom) : hire(home(), String(b.key));
        return r.ok ? put(r, { offers: offers(r.campaign).map(offerView) }) : refuse(r.reasons);
      }
      case '/api/party/set': return put(setParty(home(), (b.party ?? []).map(String)));
      case '/api/party/play': return put(setPlaying(home(), String(b.key)));
      case '/api/party/equip':
        return put(b.off ? unequip(home(), String(b.key), String(b.id)) : equip(home(), String(b.key), String(b.id)));
      case '/api/party/heal': return put(healFatigue(home(), String(b.key)));
      case '/api/party/choose': return put(choosePick(home(), String(b.key), b.kind, Array.isArray(b.answers) ? b.answers.map(String) : []));
      case '/api/party/level-up':
        return put(levelUp(home(), String(b.key), { increases: b.increases, feats: b.feats, cantrips: b.cantrips, prepared: b.prepared, found: b.found }));
    }
    return null;
  }

  return {
    handle, load, save, view,
    get campaign() { return campaign; },
    /** The packs its campaign is played with. */
    get packs()           { return packsOf(campaign); },
    /** A roster member's sheet at the campaign's level, for the sheet and the spellbook. */
    sheet(key        )                                           {
      const m = campaign?.roster.find(x => x.def.key === key);
      return m ? { def: fieldMember(campaign , m), look: m.look } : null;
    },
    prepare(key        , wanted                                                                )          {
      const r = levelUp(home(), key, wanted);
      if (r.ok) campaign = r.campaign;
      return r;
    },
  };
}
