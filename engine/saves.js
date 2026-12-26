// Saving throws (§8.3) and area-of-effect templates (§8.5).
//
// Both exist here because every save-based effect in the game -- a dragon's
// breath, a Fireball, a Hold Person -- is the same shape: pick an area, find who
// is in it, roll a save each, apply damage and conditions by outcome.
                                    
import { rollD20, rollDamage } from './dice.js?v=my4ofzn0';
import { applyDamage } from './attack.js?v=my4ofzn0';
import { boonDice } from './spells.js?v=my4ofzn0';
import * as C from './conditions.js?v=my4ofzn0';
import {
  CELL_FEET, hasLineOfSight, idx, inBounds, occupiedCells, sightCell, xy,
} from './grid.js?v=my4ofzn0';
                                           
             
                                                                            
                    

// ------------------------------------------------------------ saving throws

                             
                    
                   
             
                   
                                                                 
                      
                    
 

export function rollSave(
  rng     ,
  c           ,
  ability         ,
  dc        ,
  extra             = [],
)             {
  const bias = C.saveBias(c, ability);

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
  for (const die of boonDice(c, 'save')) mods.push({ source: `1d${die}`, value: rng.roll(die) });

  const mode = bias.advantage === bias.disadvantage ? 'normal'
    : bias.advantage ? 'advantage' : 'disadvantage';
  const roll = rollD20(rng, mods, mode);
  return { combatant: c.id, roll, dc, success: roll.total >= dc, reasons: bias.reasons };
}

/** Probability of failing a save, for the AI's expected-value maths (D12). */
export function saveFailChance(c           , ability         , dc        , shelter = 0)         {
  const bias = C.saveBias(c, ability);
  if (bias.autoFail) return 1;
  const boon = boonDice(c, 'save').reduce((s, d) => s + (d + 1) / 2, 0);
  const need = dc - c.saves[ability] - bias.penalty - boon - (ability === 'dex' ? shelter : 0);
  const p = Math.min(0.95, Math.max(0.05, (21 - need) / 20));   // chance to succeed
  const success = bias.advantage === bias.disadvantage ? p
    : bias.advantage ? 1 - (1 - p) ** 2 : p ** 2;
  return 1 - success;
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
    const save             = effect.sure
      ? { combatant: t.id, roll: { notation: 'sure', rolls: [], kept: [], modifiers: [], total: 0, mode: 'normal' }, dc: 0, success: false, automatic: true, reasons: [] }
      : rollSave(rng, t, effect.ability, effect.dc, effect.ability === 'dex' && shelter(t) ? [{ source: 'Cover', value: shelter(t) }] : []);
    const packets                 = [];
    // Evasion (D112) is about what a made save would halve.
    const evades = Boolean(t.features?.evasion) && effect.ability === 'dex' && (effect.onSuccess ?? 'half') === 'half' && C.canAct(t);

    if (effect.damage?.length) {
      for (const d of effect.damage) {
        const r = rollDamage(rng, { count: d.count, die: d.die, bonus: d.bonus });
        let amount = r.total;
        if (save.success) {
          if ((effect.onSuccess ?? 'half') === 'none' || evades) amount = 0;
          else amount = Math.floor(amount / 2);
        } else if (evades) amount = Math.floor(amount / 2);
        if (amount > 0) packets.push({ amount, type: d.type });
      }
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
          spell: effect.spell,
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
  const fail = effect.sure ? 1 : saveFailChance(target, effect.ability, effect.dc, shelter);
  const onSuccess = (effect.onSuccess ?? 'half') === 'half' ? 0.5 : 0;

  let average = 0;
  for (const d of effect.damage ?? []) {
    const mean = d.count * ((d.die + 1) / 2) + d.bonus;
    const mult = target.defenses.immunities.includes(d.type) ? 0
      : target.defenses.resistances.includes(d.type) ? 0.5
        : target.defenses.vulnerabilities.includes(d.type) ? 2 : 1;
    average += mean * mult;
  }
  return average * (fail + (1 - fail) * onSuccess);
}

export const originFor = (c           )        => sightCell(c);
