// The content a campaign is made of (D96): its missions, what can be owned, the
// heroes who start one, and the table that says how hard a fight is.
//
// `checkCampaignContent` runs once, when the bundle is installed, and lists every
// bad entry by file and name (D9). A typo in a mission must not wait for someone
// to reach that mission. Nothing here imports the registry, which imports this.
import { givesProblems } from './effects.js?v=mye1qhee';
import { parseEnemyList } from './enemies.js?v=mye1qhee';
                                                  
                                                   
import { MOMENTS, PLACES, REACHES } from './magic.js?v=mye1qhee';
                                                        

                                                                                      
/** Carried on the belt, stacked in the stash, and gone once used. */
export const usedUp = (kind          )          => kind === 'potion' || kind === 'bomb';

/** How rare a magic item is, and the campaign level at which the merchant has one to sell. */
export const RARITIES = { common: 1, uncommon: 3, rare: 5, 'very-rare': 7 }         ;
                                           

/** Something a campaign can own. `item()` in content.ts is the SRD entry its `base` names. */
                       
              
               
                 
                                                                                            
                
                                                     
                 
                                       
                
                                       
                
                                                                                                         
                                
                                  
                  
                                                             
              
                 
                
 

                          
              
               
                
                
                                             
                     
                                                   
                   
                                                                            
                                                                                
 

/** Who a member looks like: one of the 3D heroes, or a flat picture. */
                                                           

/** Someone for hire whose name and story are written; the rest is drawn like anyone's. */
                                                                                                                        

/** Lines by who says them and when, plus the written hires. */
                                                                                                         

                                                                       

/** story.json: what is told round the missions (D111). */
                        
                                           
                  
                                                                                   
                                                
                                                                                   
                                                            
 

                                  
                                                                                                                                     
                                                                                        
                       
               
                                            
                
                                                                                                                     
                                                                            
                                                                    
              
                      
                                     
                                 
                                                                              
                    
 

const whole = (n         , least        )          => Number.isInteger(n) && (n          ) >= least;
const text = (s         )          => typeof s === 'string' && s.trim() !== '';

export function checkCampaignContent(bundle               )       {
  const c = bundle.campaign;
  if (!c) return;
  const bad           = [];

  /** Unknown fields are refused too: a misspelt one would otherwise do nothing, in silence. */
  const fields = (say                     , entry        , allowed          ) => {
    for (const k of Object.keys(entry)) if (!allowed.includes(k)) say(`has an unknown field ${JSON.stringify(k)}`);
  };
  const entries =                            (file        , list     , check                                          ) => {
    const seen = new Set        ();
    list.forEach((x, i) => {
      const say = (m        ) => bad.push(`${file}: ${text(x.key) ? JSON.stringify(x.key) : `entry ${i + 1}`} ${m}`);
      if (!text(x.key)) say('has no key');
      else if (seen.has(x.key)) say('is listed twice');
      seen.add(x.key);
      if (!text((x       ).name)) say('has no name');
      check(x, say);
    });
  };

  const { startGold, healPrice, hirePrice, sellShare, gearAllowance } = c.settings;
  if (!whole(startGold, 0)) bad.push('campaign.json: startGold must be a whole number');
  if (!whole(healPrice, 1)) bad.push('campaign.json: healPrice must be a whole number above 0');
  if (!whole(hirePrice, 1)) bad.push('campaign.json: hirePrice must be a whole number above 0');
  if (!whole(c.settings.copyPrice, 1)) bad.push('campaign.json: copyPrice must be a whole number, 1 or more');
  if (!whole(gearAllowance, 100)) bad.push('campaign.json: gearAllowance must be a whole number, 100 or more');
  if (!(sellShare >= 0 && sellShare <= 1)) bad.push('campaign.json: sellShare must be from 0 to 1');

  // ---------------------------------------------------------------- items
  const classNames = new Set        (bundle.classes.filter((k     ) => !k.subclassOf).map((k     ) => k.name));
  const weapons = new Set(bundle.equipment.weapons.map(w => w.key));
  const armor = new Set(bundle.equipment.armor.map(a => a.key).filter(k => k !== 'srd-2024_shield'));
  const bases                                            = {
    weapon: k => weapons.has(k),
    armor: k => armor.has(k),
    shield: k => k === 'srd-2024_shield',
    wondrous: k => k === undefined,
    potion: k => k === undefined,
    bomb: k => k === undefined,
  };
  const spells = new Set([...bundle.spells, ...c.arts].map((s     ) => s.name));
  entries('items.json', c.items, (x, say) => {
    fields(say, x, ['key', 'name', 'kind', 'base', 'bonus', 'place', 'power', 'attune', 'rarity', 'ours', 'about', 'price']);
    if (!Object.hasOwn(bases, x.kind)) { say(`has an unknown kind ${JSON.stringify(x.kind)}`); return; }
    // The equipment bundle also carries 2014 entries, whose rules this game does not use.
    if (!bases[x.kind](x.base) || (x.base && !x.base.startsWith('srd-2024_'))) {
      say(`names a base that is no SRD 5.2.1 ${x.kind}: ${JSON.stringify(x.base)}`);
    }
    if (x.bonus !== undefined && (!x.base || !whole(x.bonus, 1) || x.bonus > 3)) say('has a bonus that is not 1, 2 or 3 on a weapon, armour or shield');
    if ((x.kind === 'wondrous') !== Boolean(x.place) || (x.place && !Object.hasOwn(PLACES, x.place))) say(`has the wrong place to be worn: ${JSON.stringify(x.place)}`);
    if ((x.kind === 'wondrous' || usedUp(x.kind)) && !x.power) say('does nothing: it needs a power');
    if (usedUp(x.kind) && !(x.power?.spells?.length === 1 && x.power.spells[0].uses === 1)) say('is used up, so it has to do one thing, once');
    if (Boolean(x.bonus || x.power) !== Boolean(x.rarity) || (x.rarity && !Object.hasOwn(RARITIES, x.rarity))) say(`has the wrong rarity: ${JSON.stringify(x.rarity)}`);
    if (x.attune !== undefined && x.attune !== true && x.attune !== 'spellcaster') say(`can be attuned to by nobody known: ${JSON.stringify(x.attune)}`);
    if (x.power) {
      fields(m => say(`has a power that ${m}`), x.power, ['ac', 'saves', 'bareAc', 'scores', 'speed', 'resist', 'spellAttack', 'spellDc', 'bowDamage', 'onHit', 'drains', 'pushes', 'strikes', 'sweeps', 'quick', 'when', 'spells']);
      for (const t of x.power.when ?? []) triggerProblems(t).forEach(p => say(`goes off by itself and ${p}`));
      if (x.power.onHit && (x.kind !== 'weapon' || !/^\d+d\d+$/.test(x.power.onHit.dice))) say('has dice on a hit that are not on a weapon, or not dice');
      if ((x.power.drains || x.power.pushes || x.power.strikes || x.power.sweeps) && x.kind !== 'weapon') say('does something on a hit, and is no weapon');
      if (x.power.drains && !x.power.onHit) say('drains nothing: it needs dice on a hit');
      for (const s of x.power.spells ?? []) {
        if (!spells.has(s.spell)) say(`casts a spell nobody knows: ${JSON.stringify(s.spell)}`);
        if (s.uses !== undefined && !whole(s.uses, 1)) say(`casts ${s.spell} an odd number of times`);
        if (s.dc !== undefined) say(`asks for a save against ${s.spell}: items have none (D116)`);
      }
    }
    if (!whole(x.price, 1)) say('needs a price in whole gold pieces, 1 or more');
  });
  const items = new Set(c.items.map(x => x.key));
  for (const [key, r] of Object.entries(c.retired)) {
    if (items.has(key) || !whole(r.gold, 1) || (r.becomes && !items.has(r.becomes))) bad.push(`items.json: the retired ${JSON.stringify(key)} is still here, is worth nothing, or becomes nothing known`);
  }

  // --------------------------------------------------------------- heroes
  const plain = new Set(c.items.filter(x => !x.rarity).map(x => x.base));
  entries('party-level3.json', c.heroes, (h, say) => {
    if (!classNames.has(h.class)) say(`has an unknown class ${JSON.stringify(h.class)}`);
    if (!whole(h.level, 1) || h.level !== c.heroes[0].level) say(`is level ${h.level}, but the whole party must start at one level`);
    if (!h.look || !(('figure' in h.look && text(h.look.figure)) || ('sprite' in h.look && text(h.look.sprite)))) say('has no look');
    for (const base of [h.armor, h.shield ? 'srd-2024_shield' : null, ...h.weapons.map(w => w.key)]) {
      if (base && !plain.has(base)) say(`carries ${JSON.stringify(base)}, which items.json does not list`);
    }
  });
  if (!whole(c.heroes.length, 1) || c.heroes.length > 4) bad.push('party-level3.json: a party is one to four heroes');

  // --------------------------------------------------------------- people
  for (const [who, says] of Object.entries(c.people.lines)) {
    for (const [when, lines] of Object.entries(says)) {
      if (!Array.isArray(lines) || !lines.length || !lines.every(text)) bad.push(`tavern-people.json: ${who} needs something to say for ${JSON.stringify(when)}`);
    }
  }
  const species = new Set(Object.values     (bundle.characterOptions?.species ?? {}).map(s => s.name));
  entries('tavern-people.json', c.people.written, (h, say) => {
    fields(say, h, ['key', 'name', 'class', 'species', 'about', 'pitch']);
    if (!bundle.packs?.some(p => p.classes?.some(k => k.class === h.class))) say(`has a class nobody can be hired as: ${JSON.stringify(h.class)}`);
    if (!species.has(h.species)) say(`has an unknown species ${JSON.stringify(h.species)}`);
    if (!text(h.about) || !text(h.pitch)) say('needs an about and a pitch');
  });

  // --------------------------------------------------------------- budget
  for (let level = 1; level <= 20; level++) {
    const b = c.budget[level];
    if (!b || !whole(b.low, 1) || !(b.low < b.moderate && b.moderate < b.high)) bad.push(`encounter-budget.json: level ${level} needs low < moderate < high`);
  }

  // ------------------------------------------------------------- missions
  const fights = new Map(c.encounters.map(e => [e.key, e]));
  const monsters = new Set(bundle.monsters.flatMap((m     ) => [m.key, m.name.toLowerCase()]));
  const missions = new Map(c.missions.map(m => [m.key, m]));
  /** Whether clearing `key` first needs `key` itself. */
  const circular = (key        )          => {
    const seen = new Set        ();
    const queue = [...(missions.get(key)?.requires ?? [])];
    while (queue.length) {
      const next = queue.pop() ;
      if (next === key) return true;
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(...(missions.get(next)?.requires ?? []));
    }
    return false;
  };
  entries('missions.json', c.missions, (m, say) => {
    fields(say, m, ['key', 'name', 'level', 'brief', 'requires', 'fights', 'rewards']);
    if (!whole(m.level, 1) || m.level > 20) say('needs a level from 1 to 20');
    if (!text(m.brief)) say('has no brief');
    const wanted = fightsAt(m.level);
    if (m.fights?.length !== wanted) say(`needs ${wanted} fight${wanted === 1 ? '' : 's'} at level ${m.level}`);
    for (const key of m.fights ?? []) {
      const fight = fights.get(key);
      if (!fight) { say(`has a fight encounters.json does not: ${JSON.stringify(key)}`); continue; }
      if (!bundle.maps[fight.map]) say(`has a fight, ${key}, on a map that does not exist: ${JSON.stringify(fight.map)}`);
      for (const { name } of parseEnemyList(fight.enemies)) {
        if (!monsters.has(name) && !monsters.has(name.toLowerCase())) say(`has a fight, ${key}, with an unknown monster ${JSON.stringify(name)}`);
      }
    }
    if (!Array.isArray(m.requires)) say('needs a list of the missions it requires, which may be empty');
    for (const key of m.requires ?? []) if (!missions.has(key)) say(`requires an unknown mission ${JSON.stringify(key)}`);
    if (circular(m.key)) say('requires itself, directly or through another mission');
    if (!m.rewards) { say('has no rewards'); return; }
    fields(say, m.rewards, ['gold', 'items', 'choose', 'level']);
    if (!whole(m.rewards.gold, 0)) say('needs a reward of whole gold pieces');
    if (typeof m.rewards.level !== 'boolean') say('must say whether it gives a level: true or false');
    if (!Array.isArray(m.rewards.items)) say('needs a list of reward items, which may be empty');
    for (const key of [...(m.rewards.items ?? []), ...(m.rewards.choose ?? [])]) if (!items.has(key)) say(`rewards an item items.json does not list: ${JSON.stringify(key)}`);
  });

  // --------------------------------------------------------------- story
  if (!text(c.story?.opening)) bad.push('story.json: has no opening');
  for (const m of c.missions) {
    const home = c.story?.missions?.[m.key]?.marga;
    if (!Array.isArray(home) || !home.length || !home.every(text)) bad.push(`story.json: the barkeep has nothing to say after "${m.key}"`);
    for (const key of m.fights ?? []) {
      const told = c.story?.fights?.[key];
      if (!text(told?.before) || !text(told?.after)) bad.push(`story.json: the fight "${key}" needs a before and an after`);
    }
  }

  if (bad.length) throw new Error(`the campaign content has ${bad.length} problem${bad.length === 1 ? '' : 's'}:\n  ${bad.join('\n  ')}`);
}

/** How many fights a mission has (D99): one for the campaign's first two levels, two for the next two, three after that. */
export const fightsAt = (level        )         => (level <= 4 ? 1 : level <= 6 ? 2 : 3);

/**
 * arts.json as the engine keeps it: every field a spell in the bundle has, so
 * that nothing downstream has to ask which of the two it was given.
 */
export function readArts(file     )        {
  return file.arts.map((a     ) => ({
    key: `art_${a.name.toLowerCase().replace(/\W+/g, '-')}`, name: a.name, level: 1, school: 'Evocation', classes: [], art: true, auto: true,
    castingTime: a.cost, range: a.range, rangeText: a.range ? `${a.range} feet` : 'Self', concentration: false, ritual: false,
    attackRoll: false, save: a.save ?? null, ...(a.sure ? { sure: true } : {}), damage: a.damage ?? null, damageTypes: a.type ? [a.type] : [],
    shape: a.shape ? { type: a.shape[0], size: a.shape[1], unit: 'feet' } : null, targetCount: 1, upcast: [], higherLevel: null,
    duration: 'instantaneous', description: a.text,
    ...Object.fromEntries(['push', 'inflicts', 'swaps', 'surges', 'bids', 'preserves', 'only', 'intercedes', 'recharges', 'bySlot', 'makes', 'card', 'acts', 'jumps', 'perMod', 'once', 'from', 'empty', 'shapes', 'mends', 'deals'].filter(k => a[k]).map(k => [k, a[k]])),
    // A die more for each level of the slot that pays for it (Eldritch Smite).
    ...(a.perSlot ? { upcast: Array.from({ length: 8 }, (_, i) => ({ at: `slot_level_${i + 2}`, damage: a.damage.replace(/^\d+/, (n        ) => String(Number(n) + i + 1)) })) } : {}),
    ...(a.lasts ? { duration: a.lasts } : {}),
  }));
}

/** What is wrong with something an item does by itself. */
/**
 * Dice as a pack writes them (`1d10+wis`): dice, numbers, `pb` (Proficiency Bonus), `level`, `twiceLevel` or an ability,
 * and `pbd4` for so many dice. They are numbers before anybody has them (`diceFor`). Or a table of those by level.
 */
const PART = /^(\d{1,2}d\d{1,2}|pbd\d{1,2}|\d{1,3}|pb|level|twiceLevel|str|dex|con|int|wis|cha)$/;
export const sumOfDice = (v         )          => (typeof v === 'object' && v !== null && !Array.isArray(v)
  ? Object.keys(v).length > 0 && Object.entries(v).every(([l, x]) => /^([1-9]|1\d|20)$/.test(l) && typeof x === 'string' && sumOfDice(x))
  : typeof v === 'string' && v.split('+').length <= 4 && v.split('+').every(p => PART.test(p)) && v.split('+').filter(p => /d\d/.test(p)).length <= 1);
export function diceFor(v         , level        , mods                                  )         {
  if (typeof v === 'object' && v !== null) {
    const reached = Object.keys(v).map(Number).filter(l => l <= level);
    return reached.length ? diceFor((v                          )[Math.max(...reached)], level, mods) : '1d1';
  }
  const pb = 2 + Math.floor((level - 1) / 4);
  let dice = '', flat = 0;
  for (const p of String(v).split('+')) {
    if (/d\d/.test(p)) dice = p.replace('pb', String(pb));
    else flat += p === 'pb' ? pb : p === 'level' ? level : p === 'twiceLevel' ? 2 * level : mods?.[p] ?? (Number(p) || 0);
  }
  flat = Math.max(flat, dice ? 0 : 1);
  return dice ? `${dice}${flat ? `+${flat}` : ''}` : `${flat}d1`;
}

export function triggerProblems(t         )           {
  const out           = [];
  const known = ['on', 'of', 'kin', 'chance', 'bears', 'sneak', 'while', 'bloody', 'arm', 'power', 'melee', 'moved', 'above', 'hampered', 'every', 'uses', 'to', 'within', 'dice', 'type', 'condition', 'push', 'slow', 'sap', 'edge', 'heal', 'ac', 'step', 'slip', 'swing', 'slot', 'refill', 'school', 'regain', 'inspires',
    'via', 'leveled', 'list', 'mine', 'bound', 'wounded', 'never', 'asks', 'pool', 'hitDice', 'perSlot', 'temp', 'share', 'burns', 'wraps', 'mark', 'clears', 'frail', 'drains', 'leaves', 'ends', 'mastery', 'foes', 'tempRolled', 'most', 'second', 'offTurn'];
  const extra = Object.keys(t).filter(k => !known.includes(k));
  if (extra.length) out.push(`has unknown fields: ${extra.join(', ')}`);
  if (!MOMENTS.includes(t.on)) out.push(`never does: ${JSON.stringify(t.on)}`);
  if (!REACHES.includes(t.to)) out.push(`reaches nobody: ${JSON.stringify(t.to)}`);
  // "pb" in a pack is their Proficiency Bonus and "twiceLevel" twice their level: both are numbers before anybody has them.
  if ([t.dice, t.heal, t.temp].some(x => x !== undefined && !sumOfDice(x))) out.push('has dice that are not dice');
  if (Boolean(t.dice || t.hitDice && !t.heal && !t.perSlot?.heal) !== Boolean(t.type) && t.on !== 'harm') out.push('has dice without a damage type, or the other way about');
  if (t.school && !['cast', 'cantrip', 'harm', 'heals'].includes(t.on)) out.push('names a school of magic with no spell cast');
  if (t.slot && t.on !== 'cast') out.push('gives back a slot when none was spent');
  if (t.on === 'fall' && !(t.heal && t.uses && t.to === 'you')) out.push('stops a fall without healing its wearer so many times a fight');
  if ((t.on === 'used' || t.on === 'spends') !== Boolean(t.of) && t.on !== 'foeFails' && t.on !== 'harm' && t.on !== 'heals') out.push('names no spell or power to follow, or names one for nothing');
  if ((t.to === 'marked') !== Boolean(t.mark)) out.push('"mark" and "to": "marked" go together');
  out.push(...givesProblems('what it leaves', t.leaves).map(w => `is wrong: ${w}`));
  if (t.mastery && t.on !== 'slam') out.push('"mastery" goes with slam');
  if (t.foes && t.on !== 'leaps') out.push('"foes" goes with leaps');
  if (t.tempRolled && t.on !== 'hit') out.push('"tempRolled" goes with hit');
  if (t.clears && !t.bears) out.push('"clears" needs the mark it "bears"');
  if (t.slot === true && !t.uses) out.push('gives back every slot there is');
  return out;
}

/** tavern-people.json as the engine keeps it: the lines on one side, the written hires on the other. */
export function tavernPeople(file     )               {
  const { schemaVersion: _v, note: _n, written, ...lines } = file;
  return { lines, written };
}
