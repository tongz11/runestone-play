// Saving throws (§8.3) and area-of-effect templates (§8.5).
//
// Both exist here because every save-based effect in the game -- a dragon's
// breath, a Fireball, a Hold Person -- is the same shape: pick an area, find who
// is in it, roll a save each, apply damage and conditions by outcome.
                                    
import { averageDice, foreseen, luckOdds, lucky, rethrow, rollD20, rollDamage } from './dice.js?v=mye1qhee';
import { atTable } from './reacts.js?v=mye1qhee';
import { applyDamage, damageMultiplier, weaken } from './attack.js?v=mye1qhee';
import { boonDice } from './spells.js?v=mye1qhee';
import { defensesOf, meanSigned, rollSigned } from './effects.js?v=mye1qhee';
import * as C from './conditions.js?v=mye1qhee';
import {
  CELL_FEET, hasLineOfSight, idx, inBounds, occupiedCells, sightCell, xy,
} from './grid.js?v=mye1qhee';
                                           
             
                                                                                           
                    

// ------------------------------------------------------------ saving throws

                             
                    
                   
             
                   
                                                                 
                      
                                                     
                
                                            
                                               
                    
 

export function rollSave(
  rng     ,
  c           ,
  ability         ,
  dc        ,
  extra             = [],
  /** Not worth something that comes back only with a night's sleep: being knocked over. */
  minor = false,
  /** What failing it would put on them. */
  against                  = [],
  /** Advantage the thing being saved against gives. */
  eased = false,
  /** Disadvantage it gives: Heightened Spell. */
  harder = false,
  /** A die under this counts as this. */
  floor = 0,
)             {
  const bias = C.saveBias(c, ability, against);
  bias.advantage ||= eased;
  bias.disadvantage ||= harder;

  if (bias.autoFail) {
    return {
      combatant: c.id,
      roll: { notation: 'auto', rolls: [], kept: [], modifiers: [], total: 0, mode: 'normal' },
      dc,
      success: false,
      automatic: true,
      reasons: bias.reasons,
    };
  }

  const mods             = [{ source: ability.toUpperCase(), value: c.saves[ability] }, ...extra];
  if (bias.penalty) mods.push({ source: 'Exhaustion', value: bias.penalty });
  // Bless and friends add a die to every save while they last.
  for (const die of boonDice(c, 'save')) mods.push(rollSigned(rng, die));
  mods.push(...bias.flat);

  const mode = bias.advantage === bias.disadvantage ? 'normal'
    : bias.advantage ? 'advantage' : 'disadvantage';
  const ahead = atTable()?.before(c, { kind: 'save', mode, need: dc, bonus: mods.reduce((n, m) => n + m.value, 0), minor });
  let roll = ahead?.natural ? foreseen(mods, ahead.natural) : lucky(rng, c, rollD20(rng, mods, ahead?.mode ?? mode)), again                     ;
  const lifted = (r            )             => (r.kept[0] < floor ? { ...r, kept: [floor], total: r.total - r.kept[0] + floor, fumble: false } : r);
  roll = lifted(roll);
  // Both are taken by the engine itself, like Uncanny Dodge: what comes back every turn first.
  if (roll.total < dc && c.inspired) {
    c.inspired = false;
    again = 'Heroic Inspiration';
    roll = lifted(rethrow(rng, roll));
  }
  const nerve = { source: 'Indomitable', value: c.level ?? 0 };
  if (roll.total < dc && c.unbowed && !minor && 20 + roll.total - roll.kept[0] + nerve.value >= dc) {
    c.unbowed--;
    again = 'Indomitable';
    roll = lifted(rollD20(rng, [...mods, nerve], mode));
  }
  // A die they were given, or somebody's reaction (D129).
  if (roll.total < dc && atTable()) roll = atTable() .test(c, roll, { kind: 'save', passes: r => r.total >= dc, need: dc, minor, against, ability });
  if (roll.total >= dc && against.length) atTable()?.shrugged(c, against);
  return { combatant: c.id, roll, dc, success: roll.total >= dc, ...(again ? { again } : {}), reasons: bias.reasons };
}

/** Probability of failing a save, for the AI's expected-value maths (D12). */
export function saveFailChance(c           , ability         , dc        , shelter = 0, against                  = [], eased = false, harder = false)         {
  const bias = C.saveBias(c, ability, against);
  bias.advantage ||= eased;
  bias.disadvantage ||= harder;
  if (bias.autoFail) return 1;
  const boon = boonDice(c, 'save').reduce((s, d) => s + meanSigned(d), 0) + bias.flat.reduce((s, m) => s + m.value, 0);
  const need = dc - c.saves[ability] - bias.penalty - boon - (ability === 'dex' ? shelter : 0);
  const p = Math.min(0.95, Math.max(0.05, (21 - need) / 20));   // chance to succeed
  const success = bias.advantage === bias.disadvantage ? p
    : bias.advantage ? 1 - (1 - p) ** 2 : p ** 2;
  return Math.max(0, 1 - success - luckOdds(c, p, bias.advantage === bias.disadvantage ? 'normal' : bias.advantage ? 'advantage' : 'disadvantage'));
}

// ------------------------------------------------------------ area templates

                                                                                                                        

                       
                   
                                                                              
                  
                                                   
                
                   
                  
                 
 

/**
 * Which cells an area covers, given an origin and a direction.
 *
 * Documented rule (§8.5): a cell is affected when its centre lies within the
 * area. Cells with no line of sight from the origin are excluded, so a blast
 * does not curl around a wall.
 */
export function areaCells(
  map           ,
  area      ,
  origin       ,
  toward        = origin,
)           {
  const cells           = [];
  const size = area.size ?? 0;
  const inCells = Math.max(1, Math.round(size / CELL_FEET));

  const dx = toward.x - origin.x;
  const dy = toward.y - origin.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;

  const consider = (x        , y        ) => {
    if (!inBounds(map, x, y)) return;
    if (!hasLineOfSight(map, origin, { x, y })) return;
    cells.push(idx(map, x, y));
  };

  switch (area.shape) {
    case 'sphere':
    case 'radius':
    case 'cylinder':
    case 'emanation': {
      for (let y = origin.y - inCells; y <= origin.y + inCells; y++) {
        for (let x = origin.x - inCells; x <= origin.x + inCells; x++) {
          if (Math.hypot(x - origin.x, y - origin.y) <= inCells + 0.001) consider(x, y);
        }
      }
      break;
    }
    case 'cube':
    case 'square': {
      // Anchored so the origin is a corner of the cube, the common table ruling.
      const sx = ux >= 0 ? 0 : -(inCells - 1);
      const sy = uy >= 0 ? 0 : -(inCells - 1);
      for (let y = 0; y < inCells; y++) {
        for (let x = 0; x < inCells; x++) consider(origin.x + sx + x, origin.y + sy + y);
      }
      break;
    }
    case 'around': {
      // Everything within `size` of something two squares across, or `across`, whose corner the origin is.
      const wide = (area.across ?? 2) - 1;
      for (let y = origin.y - inCells; y <= origin.y + wide + inCells; y++) {
        for (let x = origin.x - inCells; x <= origin.x + wide + inCells; x++) consider(x, y);
      }
      break;
    }
    case 'cone': {
      // A cell is in the cone when it is within range and within 30 degrees of
      // the facing, which approximates the book's width-equals-length cone.
      for (let y = origin.y - inCells; y <= origin.y + inCells; y++) {
        for (let x = origin.x - inCells; x <= origin.x + inCells; x++) {
          const vx = x - origin.x;
          const vy = y - origin.y;
          const d = Math.hypot(vx, vy);
          if (d === 0 || d > inCells + 0.001) continue;
          const dot = (vx * ux + vy * uy) / d;
          if (dot >= Math.cos(Math.PI / 6)) consider(x, y);
        }
      }
      break;
    }
    case 'line': {
      const cellsLong = Math.max(1, Math.round((area.length ?? size) / CELL_FEET));
      const halfWide = Math.max(0, Math.floor(((area.width ?? CELL_FEET) / CELL_FEET - 1) / 2));
      for (let step = 1; step <= cellsLong; step++) {
        const cx = Math.round(origin.x + ux * step);
        const cy = Math.round(origin.y + uy * step);
        for (let w = -halfWide; w <= halfWide; w++) {
          consider(Math.round(cx - uy * w), Math.round(cy + ux * w));
        }
      }
      break;
    }
  }
  return [...new Set(cells)];
}

/** Everyone standing in an area, counting every cell of a big footprint (D22). */
export function creaturesIn(
  map           ,
  cells          ,
  combatants             ,
)              {
  const hit = new Set(cells);
  return combatants.filter(c =>
    c.hp > 0 && c.position && occupiedCells(map, c.position, c.footprint).some(i => hit.has(i)));
}

// ------------------------------------------------------- resolving an effect

                             
                   
             
                        
                                                
                                                                                    
                                                                                              
              
                                                                             
                              
                  
                                                                                        
                 
                                                                                       
                      
                  
                                                                                                   
                    
                                                            
                       
                                                                        
                    
                                       
               
                    
 

                                   
                 
                     
                   
                         
                  
                              
                  
 

export function resolveSaveEffect(
  rng     ,
  effect            ,
  targets             ,
  /** What cover adds to each one's Dexterity save (D119). */
  shelter                           = () => 0,
)                     {
  const out                     = [];

  for (const t of targets) {
    const spared = effect.spared?.includes(t.id), lost = effect.lostOn?.includes(t.id);
    const save             = effect.sure || spared || lost
      ? { combatant: t.id, roll: { notation: 'sure', rolls: [], kept: [], modifiers: [], total: 0, mode: 'normal' }, dc: 0, success: Boolean(spared), automatic: true, ...(spared ? { spared: true          } : {}), reasons: [] }
      : rollSave(rng, t, effect.ability, effect.dc, effect.ability === 'dex' && shelter(t) ? [{ source: 'Cover', value: shelter(t) }] : [], false, effect.conditions?.map(x => x.name), effect.eased, effect.hindered === t.id || Boolean(effect.harderFor?.includes(t.id)));
    const packets                 = [];
    // Evasion (D112) is about what a made save would halve.
    const halves = effect.ability === 'dex' && (effect.onSuccess ?? 'half') === 'half' && Boolean(effect.damage?.length) && !effect.sure && !spared;
    const evades = halves && ((Boolean(t.features?.evasion) && C.canAct(t)) || (save.success && Boolean(atTable()?.unharmed(t))));

    if (effect.damage?.length && !spared) {
      for (const [i, d] of effect.damage.entries()) {
        // One reaction to a damage roll, taken off its first part, and none for a blow that will not land.
        const lands = !save.success || (!evades && (effect.onSuccess ?? 'half') !== 'none');
        const r = rollDamage(rng, lands ? d : { count: d.count, die: d.die, bonus: d.bonus });
        let amount = i || !lands ? r.total : r.total - (atTable()?.damage(effect.source, t, r.total) ?? 0);
        if (save.success) {
          if ((effect.onSuccess ?? 'half') === 'none' || evades) amount = 0;
          else amount = Math.floor(amount / 2);
        } else if (evades) amount = Math.floor(amount / 2);
        if (amount > 0) packets.push({ amount, type: d.type });
      }
      weaken(rng, packets, effect.less ?? []);
    }

    const { applied } = packets.length
      ? applyDamage(t, packets)
      : { applied: 0 };

    const conditionsApplied           = [];
    if (!save.success && !effect.sure) {
      for (const cond of effect.conditions ?? []) {
        const ok = C.apply(t, {
          name: cond.name,
          source: effect.source,
          until: cond.until ?? C.defaultDuration(cond.name),
          rounds: cond.rounds,
          saveAbility: effect.ability,
          saveDc: effect.dc,
          ...(effect.hindered === t.id ? { harder: true          } : {}),
          spell: effect.spell,
          ...(effect.sourceType ? { from: effect.sourceType } : {}),
        });
        if (ok) conditionsApplied.push(cond.name);
      }
    }

    out.push({
      target: t.id,
      targetName: t.name,
      save,
      damage: packets,
      applied,
      conditionsApplied,
      hpAfter: t.hp,
    });
  }
  return out;
}

/** Expected damage from a save effect against one target, for AI scoring (D12). */
export function previewSaveEffect(effect            , target           , shelter = 0)         {
  if (effect.spared?.includes(target.id)) return 0;
  const fail = effect.sure ? 1 : saveFailChance(target, effect.ability, effect.dc, shelter, effect.conditions?.map(x => x.name), effect.eased, effect.hindered === target.id);
  const defenses = defensesOf(target);
  const onSuccess = (effect.onSuccess ?? 'half') === 'half' ? 0.5 : 0;

  let average = 0;
  for (const d of effect.damage ?? []) {
    average += averageDice(d) * damageMultiplier(d.type, defenses);
  }
  for (const die of effect.less ?? []) average = Math.max(Math.min(1, average), average - (die + 1) / 2);
  return average * (fail + (1 - fail) * onSuccess);
}

export const originFor = (c           )        => sightCell(c);
