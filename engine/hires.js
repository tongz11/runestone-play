// Characters made to order (D98): the barkeep's strangers, the few with a
// written story, and the player's own. A wish says what is settled -- a name, a
// class, a weapon -- and the rest is drawn from the seed, so whatever is asked
// for comes out as a legal character. `validate` in build.ts has the last word.
import { Rng } from './rng.js?v=my4ofzn0';
import { alwaysPreparedFor, emptyDraft, finalAbilities, spellsFor } from './build.js?v=my4ofzn0';
                                                 
import { campaignContent, characterOptions, item } from './content.js?v=my4ofzn0';
import { hasProperty } from './proficiency.js?v=my4ofzn0';
                                                         
                                                  

/** The other eight wait for the features they depend on. */
export const HIRE_CLASSES = ['Fighter', 'Cleric', 'Rogue', 'Wizard']         ;
                                                      

/** What a player may settle about somebody. Whatever is left out is drawn. */
                       
                
                    
                                                             
                   
                                                           
                        
                   
                     
 

export const FIRST = ['Aldo', 'Bryn', 'Cass', 'Dorrin', 'Elsbeth', 'Fenn', 'Garrick', 'Hilde', 'Isolde', 'Jory', 'Kestrel', 'Lorne', 'Mirela', 'Nyle', 'Orla', 'Perrin', 'Quill', 'Rhoswen', 'Silas', 'Tamsin', 'Ulric', 'Vesna', 'Wren', 'Yorick', 'Zella', 'Brannoc', 'Corwin', 'Della', 'Edric', 'Maeve'];
export const LAST = ['Ashdown', 'Barleycorn', 'Coppertap', 'Drumhollow', 'Emberlee', 'Foxglove', 'Greymantle', 'Hearthstone', 'Ironwood', 'Kettleby', 'Longstride', 'Mudwater', 'Nettlecombe', 'Oakenshield', 'Pennywhistle', 'Quickfoot', 'Ravenscar', 'Stoutbarrel', 'Thornfield', 'Underhill', 'Vantry', 'Whitlock', 'Yarrow', 'Blackbriar', 'Candlewick'];

const SUBCLASS                            = {
  Fighter: 'champion', Cleric: 'life-domain', Rogue: 'thief', Wizard: 'evoker',
};
const MAIN                               = { Fighter: ['str', 'dex'], Cleric: ['wis'], Rogue: ['dex'], Wizard: ['int'] };

/** Painted enemies who stand in for people, until there is art for them. */
const LOOKS                              = {
  Fighter: ['srd-2024_guard', 'srd-2024_berserker', 'srd-2024_hobgoblin-warrior'],
  Cleric: ['srd-2024_cultist-fanatic', 'srd-2024_vampire-spawn'],
  Rogue: ['srd-2024_bandit', 'srd-2024_vampire-spawn'],
  Wizard: ['srd-2024_cultist', 'srd-2024_cultist-fanatic'],
};
export const looksFor = (cls           )           => LOOKS[cls];

function shuffle   (rng     , items              )      {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const pick =    (rng     , items              )    => items[rng.roll(items.length) - 1];

/** What a plain piece of gear costs in the shop. */
const priceOf = (base        )         => {
  const found = campaignContent().items.find(w => w.base === base && !w.rarity);
  if (!found) throw new Error(`no item in items.json is a plain ${JSON.stringify(base)}`);
  return found.price;
};
/** What everything on this list costs together. */
export const worth = (armor               , shield         , weapons          )         =>
  [armor, shield ? 'srd-2024_shield' : null, ...weapons].reduce((t, base) => t + (base ? priceOf(base) : 0), 0);

const needs = (base        )         => Number(item(base).strength_score_required ?? 0);

/** The gear a class can choose from, with what it costs, for a screen to list. */
export function gearFor(cls           )                                                          {
  const training = optionsOf(cls).armorTraining            ;
  const plain = campaignContent().items.filter(w => w.base && !w.rarity);
  return {
    armor: plain.filter(w => w.kind === 'armor' && training.includes(item(w.base ).category)).map(w => w.base ),
    shield: training.includes('shield'),
    weapons: plain.filter(w => w.kind === 'weapon' && trainedWith(cls, w.base )).map(w => w.base ),
  };
}

const optionsOf = (cls           )      => characterOptions().classes[`srd-2024_${cls.toLowerCase()}`];
const trainedWith = (cls           , base        )          => Boolean(item(base).is_simple) || cls === 'Fighter'
  || (cls === 'Rogue' && (hasProperty(base, 'Finesse') || hasProperty(base, 'Light')));

/** The same seed, level and wish always give the same character. */
export function makeHire(seed        , level        , wish       = {})                 {
  const rng = new Rng(seed).fork('hire');
  const opts = characterOptions();
  const drawnName = `${pick(rng, FIRST)} ${pick(rng, LAST)}`;
  const draft = emptyDraft(`hire-${seed}`, wish.name ?? drawnName);
  const drawnClass = pick(rng, HIRE_CLASSES);
  const cls = wish.class ?? drawnClass;
  const info = optionsOf(cls);
  draft.classKey = info.key ?? `srd-2024_${cls.toLowerCase()}`;
  draft.level = level;
  draft.subclassKey = `srd-2024_${SUBCLASS[cls]}`;
  const drawnSpecies = pick(rng, Object.keys(opts.species));
  draft.speciesKey = Object.keys(opts.species).find(k => opts.species[k].name === wish.species) ?? drawnSpecies;

  // Somebody asking for a bow or a rapier is quick rather than strong.
  const quick = wish.weapons?.length ? wish.weapons.some(w => hasProperty(w, 'Ammunition') || hasProperty(w, 'Finesse')) : null;
  const drawnMain = pick(rng, MAIN[cls]);
  const main = cls !== 'Fighter' || quick === null ? drawnMain : quick && !(wish.armor && needs(wish.armor)) ? 'dex' : 'str';
  const bgKey = pick(rng, Object.keys(opts.backgrounds).filter(k => (opts.backgrounds[k].abilityOptions             ).includes(main)));
  const bg = opts.backgrounds[bgKey];
  draft.backgroundKey = bgKey;

  const others = shuffle(rng, (['str', 'dex', 'con', 'int', 'wis', 'cha']             ).filter(a => a !== main));
  // Constitution comes second: nobody sells their sword arm and faints at the first blow.
  others.sort((a, b) => (a === 'con' ? -1 : b === 'con' ? 1 : 0));
  // Nothing but quick feet keeps a blade off somebody with no armour.
  if (!(info.armorTraining            ).length) others.sort((a, b) => (a === 'dex' ? -1 : b === 'dex' ? 1 : 0));
  // Heavy armour that was asked for has to be bearable.
  if (wish.armor && needs(wish.armor) && main !== 'str') others.sort((a, b) => (a === 'str' ? -1 : b === 'str' ? 1 : 0));
  const scores = {}                 ;
  scores[main] = 15;
  [14, 13, 12, 10, 8].forEach((v, i) => { scores[others[i]] = v; });
  draft.abilityMethod = 'standard-array';
  draft.baseAbilities = scores;
  const second = pick(rng, (bg.abilityOptions             ).filter(a => a !== main));
  draft.backgroundAbilityBonus = { [main]: 2, [second]: 1 };

  const granted = bg.skills            ;
  draft.skillChoices = shuffle(rng, (info.skills.from            ).filter(s => !granted.includes(s))).slice(0, info.skills.choose);
  draft.equipmentChoice = pick(rng, info.equipment                       ).label;
  draft.backgroundEquipmentChoice = pick(rng, bg.equipment                       ).label;

  // Gear: what was asked for, else something they can use and could have afforded.
  const final = finalAbilities(draft);
  const { armor, shield, weapons } = gearFor(cls);
  let purse = campaignContent().settings.gearAllowance;
  const spend = (base        )         => { purse -= priceOf(base); return base; };

  const wearable = armor.filter(a => final.str >= needs(a) && priceOf(a) <= purse - 60);
  const drawnArmor = wearable.length ? pick(rng, wearable) : null;
  const armorOn = wish.armor !== undefined ? wish.armor : drawnArmor;
  draft.armor = armorOn && spend(armorOn);
  const drawnShield = shield && rng.next() < 0.5;
  const bothHands = (wish.weapons ?? []).some(w => hasProperty(w, 'Two-Handed'));
  draft.shield = wish.shield ?? (drawnShield && !bothHands);
  if (draft.shield) spend('srd-2024_shield');

  const usable = weapons.filter(w => (!hasProperty(w, 'Heavy') || (hasProperty(w, 'Ammunition') ? final.dex : final.str) >= 13)
    && !(hasProperty(w, 'Two-Handed') && draft.shield));
  // They fight with what suits their best score, so a quick fighter does not turn up with a maul.
  const suits = usable.filter(w => (hasProperty(w, 'Finesse') || hasProperty(w, 'Ammunition')) === (main === 'dex'));
  const drawn           = [];
  for (const w of shuffle(rng, main === 'str' || main === 'dex' ? suits : usable).slice(0, rng.roll(3))) if (priceOf(w) <= purse) drawn.push(spend(w));
  draft.weapons = (wish.weapons ?? drawn).map(key => {
    const finesse = hasProperty(key, 'Finesse');
    return {
      key,
      ability: finesse ? (final.dex > final.str ? 'dex' : 'str') : hasProperty(key, 'Ammunition') ? 'dex' : 'str',
      ...(finesse ? { finesse: true } : {}),
      ...(hasProperty(key, 'Versatile') ? { versatile: !draft.shield } : {}),
    };
  });

  const casting = info.spellcasting;
  if (casting) {
    const cantrips = shuffle(rng, spellsFor(draft, 'cantrip').map(s => s.name));
    const attack = cls === 'Cleric' ? 'Sacred Flame' : 'Fire Bolt';   // everybody can fight with something
    draft.cantrips = [...new Set([...cantrips.filter(n => n === attack), ...cantrips])].slice(0, casting.cantripsByLevel[level]);
    const free = alwaysPreparedFor(draft);
    const names = [...new Set(spellsFor(draft, 'prepared').map(s => s.name))];
    const isFree = (n        ) => free.has(n.toLowerCase());
    draft.preparedSpells = [
      ...names.filter(isFree),
      ...shuffle(rng, names.filter(n => !isFree(n))).slice(0, casting.preparedByLevel[level]),
    ];
  }
  return draft;
}

/** Who they look like. */
export const lookOf = (seed        , cls           )       => ({ sprite: pick(new Rng(seed).fork('look'), LOOKS[cls]) });
