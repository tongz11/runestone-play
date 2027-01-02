// The 2024 condition set and its mechanical effects (§8.4).
//
// Conditions are the part of 5e that is easy individually and vicious in
// combination -- Paralyzed alone touches attack rolls, saving throws, the action
// economy, movement and critical hits. So every rule lives here as a query the
// rest of the engine asks, rather than being scattered through the call sites.
                                                                                   
import { attackBends, checkBends, givesAny, holdsOff, saveBends, unseenBy } from './effects.js?v=mye1qhee';
import { inHalo } from './auras.js?v=mye1qhee';
import { holds } from './traits.js?v=mye1qhee';

                                  
                      
                                                                     
                  
                          
                                              
                                                 
                  
                                                                              
                        
                  
                                                                 
                
                              
                 
                
     
                                                                         
                                                                             
                                                                           
                                                                              
                                                       
     
                 
                                                                                           
                
                                                                                      
                          
               
                                                                                                                  
              
 

// Conditions that carry others with them (2024). Applied transitively.
const IMPLIES                                                  = {
  paralyzed: ['incapacitated'],
  petrified: ['incapacitated'],
  stunned: ['incapacitated'],
  unconscious: ['incapacitated', 'prone'],
};

export const has = (c           , name               )          => {
  // A protection holds one off for as long as it lasts, and it is felt again after (D129).
  const felt = c.conditions.length && (c.boons?.length || c.traits || inHalo(c)) ? c.conditions.filter(x => !holdsOff(c, x.name, x.from)) : c.conditions;
  return felt.some(x => x.name === name) || felt.some(x => (IMPLIES[x.name] ?? []).includes(name));
};

export const find = (c           , name               )                              =>
  c.conditions.find(x => x.name === name);

export const exhaustionLevel = (c           )         => find(c, 'exhaustion')?.level ?? 0;

/** Condition immunity is checked before anything is applied. */
export function apply(c           , cond                 )          {
  if (c.defenses.conditionImmunities.includes(cond.name) || holdsOff(c, cond.name, cond.from)) return false;

  if (cond.name === 'exhaustion') {
    const existing = find(c, 'exhaustion');
    if (existing) {
      existing.level = Math.min(6, (existing.level ?? 1) + (cond.level ?? 1));
      return true;
    }
  } else if (has(c, cond.name)) {
    return false;   // already suffering it; do not stack
  }
  c.conditions.push({ ...cond });
  return true;
}

export function remove(c           , name               )       {
  c.conditions = c.conditions.filter(x => x.name !== name);
}

/**
 * 2024 exhaustion: -2 per level on every d20 test, and -5 ft of speed per level.
 * At 6 the creature dies.
 */
export const d20Penalty = (c           )         => -2 * exhaustionLevel(c);

/** The same penalty as roll modifiers, for the d20s with no bias of their own: initiative, death saves. */
export const exhaustionModifier = (c           )                                      =>
  (exhaustionLevel(c) ? [{ source: 'Exhaustion', value: d20Penalty(c) }] : []);

export const incapacitated = (c           )          => has(c, 'incapacitated') && !c.willed;

/** Somebody who fights as well lying down (`Trait.lowly`). */
const lowly = (c           )          => Boolean(c.traits?.some(t => t.lowly && holds(c, t)));

/** Whether the creature can take actions, bonus actions or reactions at all. */
export const canAct = (c           )          => c.hp > 0 && !incapacitated(c);

/**
 * Speed after conditions. Several conditions pin a creature at zero.
 *
 * Named one by one on purpose. Incapacitated on its own stops actions, not
 * movement, so it is not in the list even though four of these imply it.
 * This rule was written long before anything called it (D63): `speedOf` now
 * does, which is what finally stopped a Restrained creature walking out of a Web.
 */
export function effectiveSpeed(c           , base        )         {
  if (has(c, 'grappled') || has(c, 'restrained') || has(c, 'paralyzed')
    || has(c, 'stunned') || has(c, 'unconscious') || has(c, 'petrified')) return 0;
  return Math.max(0, base - 5 * exhaustionLevel(c));
}

                           
                     
                        
                                                                          
                     
                                                                            
                     
                  
                    
 

const blank = ()           => ({ advantage: false, disadvantage: false, penalty: 0, reasons: [] });

/** Whether these eyes see somebody Invisible all the same. */
const found = (who           , eyes           )          =>
  givesAny(eyes, 'seesInvisible') || (Boolean(who.boons?.some(b => b.holds === 'invisible')) && !unseenBy(eyes, who));

/** How conditions bend an attack roll from `attacker` at `target`. */
export function attackBias(attacker           , target           , distanceFeet        , profile                )           {
  const b = blank();
  const note = (s        ) => b.reasons.push(s);

  // The attacker's own state.
  if (has(attacker, 'blinded')) { b.disadvantage = true; note('attacker is Blinded'); }
  if (has(attacker, 'poisoned')) { b.disadvantage = true; note('attacker is Poisoned'); }
  if (has(attacker, 'prone') && !lowly(attacker)) { b.disadvantage = true; note('attacker is Prone'); }
  if (has(attacker, 'restrained')) { b.disadvantage = true; note('attacker is Restrained'); }
  if (has(attacker, 'frightened')) { b.disadvantage = true; note('attacker is Frightened'); }
  if (has(attacker, 'invisible') && !found(attacker, target)) { b.advantage = true; note('attacker is Invisible'); }

  // 2024: whoever is held has Disadvantage against anybody but the one holding them.
  const grip = find(attacker, 'grappled');
  if (grip?.source && grip.source !== target.id) { b.disadvantage = true; note('attacker is Grappled by somebody else'); }
  const prey = attacker.traits?.find(t => t.preys && has(target, t.preys) && holds(attacker, t));
  if (prey) { b.advantage = true; note(`${prey.name}: target is ${titleOf(prey.preys )}`); }

  const goad = find(attacker, 'goaded');
  if (goad && goad.source !== target.id) { b.disadvantage = true; note('attacker is Goaded by somebody else'); }

  // The target's state.
  if (has(target, 'blinded')) { b.advantage = true; note('target is Blinded'); }
  if (has(target, 'restrained')) { b.advantage = true; note('target is Restrained'); }
  if (has(target, 'paralyzed')) { b.advantage = true; note('target is Paralyzed'); }
  if (has(target, 'stunned')) { b.advantage = true; note('target is Stunned'); }
  if (has(target, 'unconscious')) { b.advantage = true; note('target is Unconscious'); }
  if (has(target, 'petrified')) { b.advantage = true; note('target is Petrified'); }
  if (has(target, 'invisible') && !found(target, attacker)) { b.disadvantage = true; note('target is Invisible'); }

  // Prone is a special case: easier in melee, harder at range.
  if (has(target, 'prone')) {
    if (distanceFeet <= 5) { if (!lowly(target)) { b.advantage = true; note('target is Prone and adjacent'); } }
    else { b.disadvantage = true; note('target is Prone and distant'); }
  }

  if ((has(target, 'paralyzed') || has(target, 'unconscious')) && distanceFeet <= 5) {
    b.autoCrit = true;
    note('a hit within 5 ft of a helpless target is a critical');
  }

  const fx = attackBends(attacker, target, profile);
  b.advantage ||= fx.advantage;
  b.disadvantage ||= fx.disadvantage;
  b.reasons.push(...fx.reasons);

  b.penalty = d20Penalty(attacker);
  if (b.penalty) note(`Exhaustion ${exhaustionLevel(attacker)}`);
  return b;
}

/** How conditions bend a saving throw. */
export function saveBias(c           , ability         , against                  = [])                                                           {
  const fx = saveBends(c, ability, against);
  const b = { ...blank(), advantage: fx.advantage, disadvantage: fx.disadvantage, reasons: [...fx.reasons], flat: fx.flat };
  const note = (s        ) => b.reasons.push(s);

  const helpless = has(c, 'paralyzed') || has(c, 'stunned') || has(c, 'unconscious')
    || has(c, 'petrified');
  if (helpless && (ability === 'str' || ability === 'dex')) {
    b.autoFail = true;
    note('automatically fails Strength and Dexterity saves');
  }
  if (has(c, 'restrained') && ability === 'dex') { b.disadvantage = true; note('Restrained'); }

  b.penalty = d20Penalty(c);
  if (b.penalty) note(`Exhaustion ${exhaustionLevel(c)}`);
  return b;
}

/** How conditions bend an ability check. */
export function checkBias(c           , ability          )           {
  const fx = checkBends(c, ability);
  const b           = { ...blank(), advantage: fx.advantage, disadvantage: fx.disadvantage, reasons: [...fx.reasons] };
  if (has(c, 'poisoned')) { b.disadvantage = true; b.reasons.push('Poisoned'); }
  if (has(c, 'frightened')) { b.disadvantage = true; b.reasons.push('Frightened'); }
  b.penalty = d20Penalty(c);
  return b;
}

/** Petrified halves everything; some conditions add damage interactions. */
export function damageMultiplierFor(c           )         {
  return has(c, 'petrified') ? 0.5 : 1;
}

/** A Charmed creature cannot attack whoever charmed it. */
export function canTarget(attacker           , target           )          {
  const charm = has(attacker, 'charmed') ? find(attacker, 'charmed') : undefined;
  return !(charm && charm.source === target.id);
}

/**
 * End-of-turn bookkeeping: tick durations down and report which save-ends
 * conditions need a roll. The caller rolls them, because rolling needs the RNG.
 */
export function tickConditions(c           )                                                         {
  const expired                  = [];
  const saves                    = [];

  for (const [name, left] of Object.entries(c.braced ?? {})) {
    if (left  > 1) c.braced [name                 ] = left  - 1; else delete c.braced [name                 ];
  }
  for (const cond of [...c.conditions]) {
    if (cond.until === 'rounds') {
      cond.rounds = (cond.rounds ?? 1) - 1;
      if (cond.rounds <= 0) { remove(c, cond.name); expired.push(cond.name); }
    } else if (cond.until === 'save-ends') {
      saves.push(cond);
    }
  }
  return { expired, saves };
}

export const describe = (c           )         =>
  c.conditions
    .map(x => (x.name === 'exhaustion' ? `Exhaustion ${x.level}` : title(x.name)))
    .join(', ');

const title = (s        ) => s.charAt(0).toUpperCase() + s.slice(1);
export const titleOf = title;

/** What takes enough of a turn away that nobody can be kept in it for good (D116). */
export const BRACES                  = ['stunned', 'paralyzed', 'petrified', 'incapacitated', 'restrained', 'blinded', 'frightened'];
/** The states an item can ask for before it does more. */
export const HAMPERED                  = ['stunned', 'paralyzed', 'restrained', 'blinded', 'frightened', 'prone'];
export const hampered = (c           )          => HAMPERED.some(n => has(c, n));

/** Condition names the parser produces, mapped to how long they last by default. */
export function defaultDuration(name               )                           {
  return name === 'prone' || name === 'grappled' ? 'permanent' : 'save-ends';
}

/**
 * Which ability(ies) an action can use to escape a condition (D76), read off
 * the causing spell's own text (D27) rather than assumed. The core 2024
 * grapple rule -- "a Strength (Athletics) or Dexterity (Acrobatics) check
 * against the grapple's escape DC" -- is the default and covers a plain
 * Grappled condition (no spell involved) and any spell whose text does not
 * say otherwise. Web narrows it: "can take an action to make a Strength
 * (Athletics) check against your spell save DC" names only one ability, so a
 * spell that names exactly one and never the other is read strictly, the
 * same rule D31's damage/condition readers use -- tie the reading to what
 * the text actually says, not to what would usually be true.
 */
export function escapeAbilitiesFromText(text        )            {
  const t = String(text ?? '');
  const str = /Strength \(Athletics\)/i.test(t);
  const dex = /Dexterity \(Acrobatics\)/i.test(t);
  if (str && !dex) return ['str'];
  if (dex && !str) return ['dex'];
  return ['str', 'dex'];
}
