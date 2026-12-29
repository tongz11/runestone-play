// Sprite lookup (D23). Resolution lives in the engine rather than the renderer,
// so every front end -- the DOM grid today, a canvas later -- resolves art the
// same way and the fallback chain exists in exactly one place.
import { isHero } from './encounter/called.js?v=my86dnuv';
import { art } from './content.js?v=my86dnuv';
                                             
                                            

                            
              
                  
                                                                                  
                                 
 

/**
 * The creature type to try in the middle of the chain.
 *
 * A monster's comes from its stat block. A player character has none, and
 * without one a newly built character fell out of the chain entirely: its key
 * matches no sheet, there is no `size:medium` placeholder, and the type link
 * was skipped for want of a type — so it drew nothing at all, on the board and
 * on its own character sheet. A player character is a humanoid, and saying so
 * here means both callers agree rather than each guessing.
 */
export function typeKeyFor(c           , monsterType         )                     {
  if (isHero(c)) return monsterType ?? 'humanoid';
  return monsterType;
}

/**
 * Exact content key, then creature type, then size. Returns null when nothing
 * matches, and the renderer falls back to a coloured token -- there will never
 * be art for all 331 monsters, so this path stays supported.
 */
export function spriteFor(c           , typeKey         )                   {
  const manifest = art();
  if (!manifest) return null;

  /*
   * An alias names one sheet for another key (D65).
   *
   * The level-10 roster is the same four characters ten levels on, saved under
   * their own keys so the two sheets can coexist. Without this they fell all
   * the way through to a generic humanoid, and the veteran party fought a
   * Troll as four identical grey figures.
   */
  const aliased = (manifest       ).aliases?.[c.sourceKey];

  const candidates                               = [
    [c.sourceKey, 'exact'],
    ...(aliased ? [[aliased, 'exact']                              ] : []),
    ...(typeKey ? [[`type:${typeKey}`, 'type']                              ] : []),
    [`size:${c.size}`, 'size'],
  ];

  // Prefer a sheet drawn at this creature's footprint: a Large ogre wants 64px
  // art, not a 32px humanoid stretched to fill 2x2. Fall back to any match, and
  // let the renderer scale, rather than showing nothing.
  for (const [key, via] of candidates) {
    const sheet = manifest.sheets[key];
    if (sheet && sheet.footprint === c.footprint) return { key, sheet, via };
  }
  for (const [key, via] of candidates) {
    const sheet = manifest.sheets[key];
    if (sheet) return { key, sheet, via };
  }
  return null;
}

/**
 * A picture for the shape of a beast nobody has drawn: one of its own kind ("Giant Wolf Spider"
 * is some spider), or else a wolf of its size, before the giant any Large creature falls back to.
 */
export function beastSprite(shape                               , footprint        )                   {
  const sheets = art()?.sheets ?? {}, kind = shape.name.toLowerCase().split(' ').at(-1) ;
  const key = [shape.key, ...Object.keys(sheets).filter(k => k.endsWith(`-${kind}`)), footprint > 1 ? 'srd-2024_dire-wolf' : '', 'type:beast'].find(k => sheets[k]);
  return key ? { key, sheet: sheets[key], via: key === shape.key ? 'exact' : 'type' } : null;
}

/**
 * A picture for a creature somebody called (called.ts): the one it is said to look like, or the nearest of its kind at any
 * size. Never the ogre any Large creature falls back to: this one stands among the heroes, and is looked at.
 */
export function calledSprite(c           )                   {
  const sheets = art()?.sheets ?? {}, kind = c.identity?.type ?? '', big = c.footprint > 1;
  if (kind === 'beast' && !sheets[c.sourceKey]) return beastSprite({ name: c.name, key: c.sourceKey }, c.footprint);
  const key = [c.sourceKey, kind === 'dragon' && big ? 'srd-2024_young-red-dragon' : '', `type:${kind}`].find(k => sheets[k]);
  return key ? { key, sheet: sheets[key], via: key === c.sourceKey ? 'exact' : 'type' } : null;
}

/** Frames available for a state, falling back to idle (D23). */
export function stateOf(sheet          , wanted        )                                                {
  const hit = sheet.states[wanted];
  if (hit) return { ...hit, name: wanted };
  return { ...sheet.states.idle, name: 'idle' };
}
