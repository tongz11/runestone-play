// Characters made to order (D98): the barkeep's strangers, the few with a
// written story, and the player's own. A wish says what is settled -- a name, a
// class, a weapon -- and the rest is drawn from the seed, so whatever is asked
// for comes out as a legal character. `validate` in build.ts has the last word.
import { Rng } from './rng.js?v=mye1qhee';
import { alwaysPreparedFor, emptyDraft, finalAbilities, spellsFor } from './build.js?v=mye1qhee';
                                                 
import { asCaster, campaignContent, characterOptions, item } from './content.js?v=mye1qhee';
import { chosenAlways, classRow, hireClasses, optionsFor } from './classes.js?v=mye1qhee';
import { hasProperty } from './proficiency.js?v=mye1qhee';
                                                         
                                                  

/** A class the packs say can be hired (classes.ts), by name. */
                               

/** What a player may settle about somebody. Whatever is left out is drawn. */
                       
                
                    
                                                                                                 
                    
                                                             
                   
                                                                      
                      
                                                                                     
                                                                           
                                           
                                                                                                           
                    
                      
                      
                                                                           
                   
                                                           
                        
                   
                     
 

export const FIRST = ['Aldo', 'Bryn', 'Cass', 'Dorrin', 'Elsbeth', 'Fenn', 'Garrick', 'Hilde', 'Isolde', 'Jory', 'Kestrel', 'Lorne', 'Mirela', 'Nyle', 'Orla', 'Perrin', 'Quill', 'Rhoswen', 'Silas', 'Tamsin', 'Ulric', 'Vesna', 'Wren', 'Yorick', 'Zella', 'Brannoc', 'Corwin', 'Della', 'Edric', 'Maeve'];
export const LAST = ['Ashdown', 'Barleycorn', 'Coppertap', 'Drumhollow', 'Emberlee', 'Foxglove', 'Greymantle', 'Hearthstone', 'Ironwood', 'Kettleby', 'Longstride', 'Mudwater', 'Nettlecombe', 'Oakenshield', 'Pennywhistle', 'Quickfoot', 'Ravenscar', 'Stoutbarrel', 'Thornfield', 'Underhill', 'Vantry', 'Whitlock', 'Yarrow', 'Blackbriar', 'Candlewick'];

/** Pictures that stand in for people, until there is art for them. */
export const looksFor = (cls           )           => classRow(cls) .looks;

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
/** `also`: what they are trained in besides, as a Protector is. */
export function gearFor(cls           , also           = [])                                                          {
  const training = [...optionsFor(cls).armorTraining            , ...also];
  const plain = campaignContent().items.filter(w => w.base && !w.rarity);
  return {
    armor: plain.filter(w => w.kind === 'armor' && training.includes(item(w.base ).category)).map(w => w.base ),
    shield: training.includes('shield'),
    weapons: plain.filter(w => w.kind === 'weapon' && (trainedWith(cls, w.base ) || also.includes(item(w.base ).is_simple ? 'simple' : 'martial'))).map(w => w.base ),
  };
}

/** What the class's own weapon training covers: a restriction on martial weapons names the properties it allows. */
function trainedWith(cls           , base        )          {
  const { categories, restriction } = optionsFor(cls).weapons                                                        ;
  if (item(base).is_simple) return categories.includes('simple');
  return categories.includes('martial') && (!restriction || ['Finesse', 'Light'].some(p => restriction.includes(p) && hasProperty(base, p)));
}

/** The same seed, level and wish always give the same character. */
export function makeHire(seed        , level        , wish       = {})                 {
  const rng = new Rng(seed).fork('hire');
  const opts = characterOptions();
  const drawnName = `${pick(rng, FIRST)} ${pick(rng, LAST)}`;
  const draft = emptyDraft(`hire-${seed}`, wish.name ?? drawnName);
  const drawnClass = pick(rng, wish.among ?? hireClasses());
  const cls = wish.class ?? drawnClass;
  const info = optionsFor(cls), row = classRow(cls) ;
  draft.classKey = info.key;
  draft.level = level;
  draft.subclassKey = (info.subclasses.find((s     ) => s.name === wish.subclass) ?? info.subclasses[0]).key;
  const drawnSpecies = pick(rng, Object.keys(opts.species));
  draft.speciesKey = Object.keys(opts.species).find(k => opts.species[k].name === wish.species) ?? drawnSpecies;

  // Somebody asking for a bow or a rapier is quick rather than strong.
  const quick = wish.weapons?.length ? wish.weapons.some(w => hasProperty(w, 'Ammunition') || hasProperty(w, 'Finesse')) : null;
  const mains = info.primaryAbility             ;
  const rolledMain = pick(rng, mains), drawnMain = row.main ?? rolledMain;
  const main = !mains.includes('str') || !mains.includes('dex') || quick === null ? drawnMain : quick && !(wish.armor && needs(wish.armor)) ? 'dex' : 'str';
  const drawnBg = pick(rng, Object.keys(opts.backgrounds).filter(k => (opts.backgrounds[k].abilityOptions             ).includes(main)));
  const bgKey = Object.keys(opts.backgrounds).find(k => opts.backgrounds[k].name === wish.background) ?? drawnBg;
  const bg = opts.backgrounds[bgKey];
  draft.backgroundKey = bgKey;

  const others = shuffle(rng, (['str', 'dex', 'con', 'int', 'wis', 'cha']             ).filter(a => a !== main));
  // Constitution comes second: nobody sells their sword arm and faints at the first blow.
  others.sort((a, b) => (a === 'con' ? -1 : b === 'con' ? 1 : 0));
  const wanted = row.scores;
  if (wanted) others.sort((a, b) => (wanted.indexOf(a) + 1 || 9) - (wanted.indexOf(b) + 1 || 9));
  // Nothing but quick feet keeps a blade off somebody with no armour.
  if (!(info.armorTraining            ).length) others.sort((a, b) => (a === 'dex' ? -1 : b === 'dex' ? 1 : 0));
  // Heavy armour that was asked for has to be bearable.
  if (wish.armor && needs(wish.armor) && main !== 'str') others.sort((a, b) => (a === 'str' ? -1 : b === 'str' ? 1 : 0));
  const scores = {}                 ;
  scores[main] = 15;
  [14, 13, 12, 10, 8].forEach((v, i) => { scores[others[i]] = v; });
  draft.abilityMethod = wish.scores?.method ?? 'standard-array';
  draft.baseAbilities = wish.scores ? Object.fromEntries((Object.keys(scores)             ).map(a => [a, Number(wish.scores .base?.[a])]))                  : scores;
  const second = pick(rng, (bg.abilityOptions             ).filter(a => a !== main));
  // A background that was asked for may not suit the class: then it raises the best of what it can.
  const best = (bg.abilityOptions             ).includes(main) ? [main, second] : [...bg.abilityOptions             ].sort((a, b) => draft.baseAbilities[b] - draft.baseAbilities[a]);
  draft.backgroundAbilityBonus = wish.bonus ?? { [best[0]]: 2, [best[1]]: 1 };

  const granted = bg.skills            ;
  const drawnSkills = shuffle(rng, (info.skills.from            ).filter(s => !granted.includes(s))).slice(0, info.skills.choose);
  draft.skillChoices = wish.skills ?? drawnSkills;
  draft.equipmentChoice = pick(rng, info.equipment                       ).label;
  draft.backgroundEquipmentChoice = pick(rng, bg.equipment                       ).label;

  // Gear: what was asked for, else something they can use and could have afforded.
  const final = finalAbilities(draft);
  const { armor, shield, weapons } = gearFor(cls);
  let purse = campaignContent().settings.gearAllowance;
  const spend = (base        )         => { purse -= priceOf(base); return base; };

  const wearable = armor.filter(a => final.str >= needs(a) && priceOf(a) <= purse - 60);
  const drawnArmor = row.kit ? row.kit.armor : wearable.length ? pick(rng, wearable) : null;
  const armorOn = wish.armor !== undefined ? wish.armor : drawnArmor;
  draft.armor = armorOn && spend(armorOn);
  const drawnShield = shield && rng.next() < 0.5;
  const bothHands = (wish.weapons ?? row.kit?.weapons ?? []).some(w => hasProperty(w, 'Two-Handed'));
  draft.shield = wish.shield ?? ((drawnShield || Boolean(row.kit?.shield)) && !bothHands);
  if (draft.shield) spend('srd-2024_shield');

  const usable = weapons.filter(w => (!hasProperty(w, 'Heavy') || (hasProperty(w, 'Ammunition') ? final.dex : final.str) >= 13)
    && !(hasProperty(w, 'Two-Handed') && draft.shield));
  // They fight with what suits their best score, so a quick fighter does not turn up with a maul.
  const suits = usable.filter(w => (hasProperty(w, 'Finesse') || hasProperty(w, 'Ammunition')) === (main === 'dex'));
  const drawn           = [];
  for (const w of row.kit?.weapons.filter(k => !(draft.shield && hasProperty(k, 'Two-Handed'))) ?? shuffle(rng, main === 'str' || main === 'dex' ? suits : usable).slice(0, rng.roll(3))) if (priceOf(w) <= purse) drawn.push(spend(w));
  draft.weapons = (wish.weapons ?? drawn).map(key => {
    const finesse = hasProperty(key, 'Finesse');
    return {
      key,
      ability: finesse ? (final.dex > final.str ? 'dex' : 'str') : hasProperty(key, 'Ammunition') ? 'dex' : 'str',
      ...(finesse ? { finesse: true } : {}),
      ...(hasProperty(key, 'Versatile') ? { versatile: !draft.shield } : {}),
    };
  });

  const casting = asCaster(info, draft.subclassKey).spellcasting;
  if (casting) {
    // What their people teach them anyway is not one of those they choose.
    const kin = chosenAlways({ class: cls, subclass: info.subclasses.find((s     ) => s.key === draft.subclassKey)?.name, level, species: opts.species[draft.speciesKey].name, abilities: final, skills: [...granted, ...draft.skillChoices], spellcasting: { ability: casting.ability, cantrips: [], prepared: [] } }       );
    const free = alwaysPreparedFor(draft), isFree = (n        ) => free.has(n.toLowerCase());
    const cantrips = shuffle(rng, spellsFor(draft, 'cantrip').map(s => s.name)).filter(n => !isFree(n) && !kin.includes(n));
    // Everybody can fight with something.
    draft.cantrips = [...new Set([...cantrips.filter(n => n === row.cantrip), ...(row.spells ?? []).filter(n => cantrips.includes(n)), ...cantrips])].slice(0, casting.cantripsByLevel?.[level] ?? 0);
    const names = [...new Set(spellsFor(draft, 'prepared').map(s => s.name))];
    // A class with a list of its own takes what works, in that order, and the dice fill the rest.
    const first = (row.spells ?? []).filter(n => names.includes(n) && !isFree(n));
    draft.preparedSpells = [
      ...names.filter(isFree),
      ...[...first, ...shuffle(rng, names.filter(n => !isFree(n) && !first.includes(n)))].slice(0, casting.preparedByLevel[level]),
    ];
    if (wish.cantrips) draft.cantrips = wish.cantrips;
    if (wish.prepared) draft.preparedSpells = [...names.filter(isFree), ...wish.prepared.filter(n => !isFree(n))];
  }
  return draft;
}

/** Who a stranger looks like: nobody turns up as the double of one of the four heroes unless a player asks for it (D136). */
export const lookOf = (seed        , cls           )       => {
  const all = looksFor(cls), own = all.filter(k => !k.startsWith('pregen-'));
  return { sprite: pick(new Rng(seed).fork('look'), own.length ? own : all) };
};
