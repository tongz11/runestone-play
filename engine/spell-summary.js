// A spell row's one-line summary (stage 3 of the UX integration).
//
// The bundle has no summary text of its own, so this reads only what the
// spell already resolves to -- dice, save/attack, area or range, duration --
// and lays it out the same way every time. `buildSpellSummary` takes a plain
// descriptor, so its layout can be tested with made-up numbers.
// `spellSummaryFor` fills that descriptor from a real spell and caster with
// the same functions the cast uses (D12), and it is what the view calls.
                                                        
import {
  ABILITY_KEY, areaOf, boonFor, damageOf, dealsItsOwnDamage, healingFor, isHealing,
} from './spells.js?v=my825u0j';
import { effectOf, ruleOf } from './effects.js?v=my825u0j';
                                             

                                    
                                                                                  
                              
                                                                                         
                               
                      
                                                                                      
                                                                                                            
                                                                                 
                      
                                                                          
                          
                                                                            
                           
                         
                                                                           
                          
 

/** "2d4+3", "8d6", "1d4-1" -- one or more dice specs, dropping a bare +0. */
export function formatDice(specs                     )                {
  if (!specs?.length) return null;
  return specs.map(d => {
    const base = `${d.count}d${d.die}`;
    if (!d.bonus) return base;
    return d.bonus > 0 ? `${base}+${d.bonus}` : `${base}${d.bonus}`;
  }).join(' + ');
}

export const capitalize = (s        )         => (s.length ? s[0].toUpperCase() + s.slice(1) : s);

/** "120 feet" -> "120 ft": compact enough for a ~45-character row. */
const shortRange = (text        )         => text.replace(/\bfeet\b/i, 'ft').replace(/\bfoot\b/i, 'ft');

/**
 * One line, built from structured fields rather than prose (D9, D27): exact,
 * because it is made of the same numbers the cast itself uses, and short
 * enough to sit under a spell's name in the browser.
 */
export function buildSpellSummary(input                   )         {
  const parts           = [];
  const dmg = formatDice(input.damage);
  const heal = formatDice(input.healing);

  if (dmg) {
    const type = input.damage?.[0]?.type;
    parts.push(type ? `${dmg} ${type}` : dmg);
  } else if (heal) {
    parts.push(`Heals ${heal}`);
  } else if (input.boon) {
    const b = input.boon;
    const amount = b.die ? `+1d${b.die}` : `+${b.flat ?? 0}`;
    const what = b.appliesTo.map(a => (a === 'ac' ? 'AC' : a === 'attack' ? 'attacks'
      : a === 'save' ? 'saves' : 'checks'));
    if (b.leap) parts.push(`Jump ${b.leap.feet} ft once a turn`);
    else parts.push(what.length === 1 && what[0] === 'AC' ? `${amount} AC` : `${amount} to ${what.join(' and ')}`);
  }

  if (input.save) parts.push(`${capitalize(input.save)} save`);
  else if (input.attackRoll) parts.push('spell attack');

  if (input.areaText) parts.push(input.areaText);

  // Nothing to report but where it goes, or nothing at all: a bare range
  // ("Touch") says less than the duration, so lead with that instead.
  if (!parts.length) {
    const duration = input.duration ? capitalize(input.duration) : 'Instantaneous';
    return input.concentration ? `Concentration · ${duration}` : duration;
  }

  if (!input.areaText && input.rangeText) parts.push(shortRange(input.rangeText));
  return parts.join(' · ');
}

/**
 * The summary of a real spell for a real caster: every input read the way the
 * cast reads it. This is what the view calls, so the tests exercise the same
 * path the browser shows.
 *
 * Open5e flags Bless as an attack roll. `castable` asks about a boon before
 * the attack flag for exactly that reason, and so does this, or a buff reads
 * as "spell attack".
 */
export function spellSummaryFor(sp           , caster           , castAt        )         {
  // A timed effect says itself what it does (D129).
  const fx = ruleOf(sp.name);
  if (fx && !fx.follows && !sp.deals) {
    return [
      fx.card, fx.to === 'foe' && sp.save && !fx.strike ? `${capitalize(ABILITY_KEY[String(sp.save).toLowerCase()] ?? '')} save` : null,
      areaPhrase(areaOf(sp)), sp.concentration ? 'Concentration' : null,
    ].filter(Boolean).join(' · ');
  }
  const boon = boonFor(sp, caster);
  let damage = dealsItsOwnDamage(sp) ? damageOf(sp, castAt, caster) : null;
  // A type picked as it is cast is not one to name here.
  if (damage && fx?.chooses) damage = damage.map(d => ({ ...d, type: ''                  }));
  const line = buildSpellSummary({
    damage,
    healing: isHealing(sp) ? healingFor(sp, castAt, caster) : null,
    attackRoll: asksAttackRoll(sp, caster),
    boon,
    save: sp.save && !fx?.burst ? (ABILITY_KEY[String(sp.save).toLowerCase()] ?? null) : null,
    areaText: areaPhrase(areaOf(sp)),
    rangeText: sp.rangeText ?? null,
    concentration: sp.concentration,
    duration: sp.duration ? capitalize(sp.duration) : null,
  });
  return fx ? `${line} · ${fx.card}` : line;
}

/** Whether a spell asks for an attack roll, with the same Bless correction. */
export const asksAttackRoll = (sp           , caster           )          => {
  // The bundle flags some save spells and strikes as attacks too.
  const rule = ruleOf(sp.name);
  return Boolean(sp.attackRoll) && !rule?.strike && rule?.follows !== 'fail' && !effectOf(sp.name) && !boonFor(sp, caster);
};

/** "20-ft sphere", "60-ft cone", "15-ft cube" -- an area, read for a summary or a fact. */
export function areaPhrase(area                                                          )                {
  if (!area) return null;
  switch (area.shape) {
    case 'around': return `within ${area.size ?? 0} ft`;
    case 'line': return `${area.length ?? area.size ?? 0}-ft line`;
    case 'cone': return `${area.size ?? 0}-ft cone`;
    case 'cube':
    case 'square': return `${area.size ?? 0}-ft cube`;
    case 'emanation': return `${area.size ?? 0}-ft emanation`;
    case 'cylinder': return `${area.size ?? 0}-ft radius cylinder`;
    default: return `${area.size ?? 0}-ft sphere`;                 // sphere, radius
  }
}
