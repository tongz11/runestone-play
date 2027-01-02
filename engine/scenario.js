// A scenario: the optional `scenario` block an encounter carries in
// `sim/content/encounters.json` (D53, D80). Everything here is pure content
// parsing -- no `Encounter`, no randomness -- the same split `zones.ts` uses
// for the data half of a lingering area, with `encounter/objectives.ts` and
// `encounter/objects.ts` as the `Encounter`-coupled halves that act on what
// this module loads.
//
// D9: a scenario that names something this build does not understand fails
// loudly at load time (`loadScenario` throws), rather than silently playing
// as if the block were absent.
import { idx, inBounds, terrainAt } from './grid.js?v=mye1qhee';
                                           
import { parseEnemyList } from './enemies.js?v=mye1qhee';
                                                                                        

// ------------------------------------------------------------------ objects

                                  
                
                       
                
                     
                                                                                
                       
 

                            
                                    
                                                                   
                
                           
 

                                  
             
               
                  
                    
              
                 
              
                                                      
                  
                                                              
               
                                                                                                                                        
          
                                                                                                                                                         
                                                                                            
    
                                                                             
                  
                  
                                                                                      
                                                                                                                    
                                                                                                           
                                                                                                                                                
                                   
                                                                                                                                   
                                          
 

// -------------------------------------------------------------------- items

                                
             
               
                            
                         
                           
 

// ------------------------------------------------------------ marker zones

/** Named cell sets for objectives (D80). Separate from spell zones (D33). */
                             
             
               
                 
 

// -------------------------------------------------------------- objectives

                                    
                                                                                             

const CONDITION_TYPES                      = new Set([
  'defeat', 'party-down', 'survive', 'reach', 'retrieve', 'hold', 'protect', 'work',
]);

                                     
                               
                                             
               
                                                             
                           
                                                                                                          
                  
                                                                                       
                   
                                                                                        
                 
                                                                              
                   
                                                                    
                  
                
                                                                                                            
                                             
                                                         
                  
                                                     
                
                                         
                 
                                
                
                                                  
                
 

                                
                      
                                   
 

                                     
                         
                        
 

/** Some reinforcements that come in at one place (D117). */
                            
                  
                                                                                         
                 
                                  
                
 

/** Something a boss marks on the ground a round before it does it (D118). */
                           
               
                                                                                                                                                       
                                          
                                                                                  
               
                               
                
                           
                 
                       
                                                      
                                            
                 
                                       
                   
                                                              
                
                                                                                   
                
                
 

                                 
                                                                                                                                     
                                                                              
                                                                                                            
                  
                                                                  
                    
                                 
                             
                         
                            
     
                                                                             
                                                                           
                                                                           
                                                                          
                                                                           
                                                                 
     
                       
                                                                              
                     
 

// --------------------------------------------------------------------- intro

/**
 * One step of a scripted pre-battle intro (D85), exactly the design doc's own
 * shape: a camera move, a line of speech, or the "Combat Begin!" banner.
 * Presentation-only -- nothing here is read by any rule -- but it is still
 * validated at load time (D9), the same as every other scenario field, so an
 * encounter with a typo in its intro fails loudly rather than silently
 * skipping a step or drawing a blank banner.
 */
                       
                                                          
                                                         
                                                                     

function loadIntro(raw         )              {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error('scenario: intro must be a list of steps');

  return raw.map((entry, i) => {
    const s = entry       ;
    const where = `scenario: intro[${i}]`;
    if (!s || typeof s !== 'object') throw new Error(`${where} is not an object`);
    // Left out entirely when absent, rather than an explicit `hold: undefined`,
    // so a step round-trips as written and the client never has to distinguish
    // "no hold given" from "given as undefined".
    const holdProp = s.hold != null ? { hold: Number(s.hold) } : {};

    if ('camera' in s) {
      const at = s.camera;
      if (at === 'enemies' || at === 'party') return { camera: at, ...holdProp };
      if (at && typeof at.x === 'number' && typeof at.y === 'number') {
        return { camera: { x: at.x, y: at.y }, ...holdProp };
      }
      throw new Error(`${where}.camera must be "enemies", "party", or {x, y}`);
    }
    if ('say' in s) {
      const who = s.say?.who;
      const line = s.say?.line;
      if (typeof who !== 'string' || !who) throw new Error(`${where}.say needs a "who"`);
      if (typeof line !== 'string' || !line) throw new Error(`${where}.say needs a "line"`);
      return { say: { who, line }, ...holdProp };
    }
    if ('banner' in s) {
      const title = s.banner?.title;
      if (typeof title !== 'string' || !title) throw new Error(`${where}.banner needs a "title"`);
      const objectiveProp = s.banner?.objective != null ? { objective: String(s.banner.objective) } : {};
      return { banner: { title, ...objectiveProp }, ...holdProp };
    }
    throw new Error(`${where} is none of camera, say or banner`);
  });
}

// ---------------------------------------------------------------- helpers

/** "3d10 piercing" / "1d6+2 fire" -> a single DamageSpec. */
export function parseDamageNotation(text        )               {
  const m = /^(\d+)d(\d+)\s*(?:\+\s*(\d+))?\s+([a-z]+)$/i.exec(String(text).trim());
  if (!m) throw new Error(`scenario: unrecognised damage notation ${JSON.stringify(text)}`);
  return [{
    count: Number(m[1]), die: Number(m[2]), bonus: Number(m[3] ?? 0),
    type: m[4].toLowerCase()              ,
  }];
}

function validatePlacement(map           , p       , footprint        , what        )       {
  for (let dy = 0; dy < footprint; dy++) {
    for (let dx = 0; dx < footprint; dx++) {
      const x = p.x + dx;
      const y = p.y + dy;
      if (!inBounds(map, x, y)) throw new Error(`scenario: ${what} at (${p.x}, ${p.y}) is off the map`);
      if (terrainAt(map, map.width * y + x).height === 'full') {
        throw new Error(`scenario: ${what} at (${p.x}, ${p.y}) sits on a wall`);
      }
    }
  }
}

export function loadObjects(map           , raw           )                    {
  const seen = new Set        ();
  return raw.map((entry, i) => {
    const o = entry       ;
    if (!o || typeof o.id !== 'string') throw new Error(`scenario: objects[${i}] needs an id`);
    if (seen.has(o.id)) throw new Error(`scenario: duplicate object id ${JSON.stringify(o.id)}`);
    seen.add(o.id);
    const at = o.at ?? o.position;
    if (!at || typeof at.x !== 'number' || typeof at.y !== 'number') {
      throw new Error(`scenario: object ${o.id} needs an "at" position`);
    }
    const footprint = Math.max(1, Number(o.footprint ?? 1));
    validatePlacement(map, { x: at.x, y: at.y }, footprint, `object ${o.id}`);

    let use                       ;
    if (o.use) {
      const cost = o.use.cost;
      if (cost !== 'action' && cost !== 'bonus' && cost !== 'free') {
        throw new Error(`scenario: object ${o.id} has an unknown use.cost ${JSON.stringify(cost)}`);
      }
      let attack                             ;
      if (o.use.attack) {
        const a = o.use.attack;
        attack = {
          toHit: Number(a.toHit ?? 0),
          damage: typeof a.damage === 'string' ? parseDamageNotation(a.damage) : (a.damage ?? []),
          range: Number(a.range ?? 5),
          longRange: a.longRange != null ? Number(a.longRange) : undefined,
          hitsFlyers: Boolean(a.hitsFlyers),
        };
      }
      use = { cost, reach: Number(o.use.reach ?? 5), attack };
    }

    const b = o.blast;
    if (b && !(Number(b.radius) > 0 && Number(b.dc) > 0)) throw new Error(`scenario: object ${o.id} needs a blast radius and dc`);
    const blast = b ? { damage: parseDamageNotation(b.damage), radius: Number(b.radius), save: (b.save ?? 'dex')           , dc: Number(b.dc),
      ...(b.burns ? { burns: Number(b.burns) } : {}), ...(b.says ? { says: String(b.says) } : {}),
      ...(b.at ? { at: { x: Number(b.at.x), y: Number(b.at.y) } } : {}), ...(b.rubble ? { rubble: true } : {}) } : undefined;
    if (blast?.at && !inBounds(map, blast.at.x, blast.at.y)) throw new Error(`scenario: what object ${o.id} drops lands off the map`);

    let holds                          ;
    if (o.holds) {
      const [x0, y0, x1, y1] = (o.holds.area ?? []).map(Number), cells           = [];
      if (![x0, y0, x1, y1].every(Number.isInteger) || !inBounds(map, x0, y0) || !inBounds(map, x1, y1)) throw new Error(`scenario: object ${o.id} holds up squares off the map`);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.push(idx(map, x, y));
      holds = { cells, to: Number(o.holds.to ?? 0) };
    }

    const hp = o.hp != null ? Number(o.hp) : undefined;
    return {
      id: o.id, name: String(o.name ?? o.id), position: { x: at.x, y: at.y }, footprint,
      hp, maxHp: hp, ac: o.ac != null ? Number(o.ac) : undefined,
      blocks: Boolean(o.blocks), broken: false, use, ...(blast ? { blast } : {}), ...(holds ? { holds } : {}),
    };
  });
}

function loadItems(map           , raw           )                  {
  const seen = new Set        ();
  return raw.map((entry, i) => {
    const it = entry       ;
    if (!it || typeof it.id !== 'string') throw new Error(`scenario: items[${i}] needs an id`);
    if (seen.has(it.id)) throw new Error(`scenario: duplicate item id ${JSON.stringify(it.id)}`);
    seen.add(it.id);
    const at = it.at ?? it.position;
    if (!at || typeof at.x !== 'number' || typeof at.y !== 'number') {
      throw new Error(`scenario: item ${it.id} needs an "at" position`);
    }
    validatePlacement(map, { x: at.x, y: at.y }, 1, `item ${it.id}`);
    return { id: it.id, name: String(it.name ?? it.id), position: { x: at.x, y: at.y }, carrierId: null };
  });
}

function loadZones(map           , raw           )               {
  const seen = new Set        ();
  return raw.map((entry, i) => {
    const z = entry       ;
    if (!z || typeof z.id !== 'string') throw new Error(`scenario: zones[${i}] needs an id`);
    if (seen.has(z.id)) throw new Error(`scenario: duplicate zone id ${JSON.stringify(z.id)}`);
    seen.add(z.id);
    const cells          = (z.cells ?? []).map((c     ) => (Array.isArray(c) ? { x: Number(c[0]), y: Number(c[1]) } : { x: Number(c.x), y: Number(c.y) }));
    if (!cells.length) throw new Error(`scenario: zone ${z.id} has no cells`);
    for (const c of cells) {
      if (!inBounds(map, c.x, c.y)) {
        throw new Error(`scenario: zone ${z.id} cell (${c.x}, ${c.y}) is out of bounds`);
      }
    }
    return { id: z.id, name: String(z.name ?? z.id), cells };
  });
}

function loadBosses(raw     )                           {
  return Object.fromEntries(Object.entries(raw ?? {}).map(([name, b]               ) => {
    if (!Number.isInteger(b?.refuses)) throw new Error(`scenario: the boss ${name} needs a number of refusals`);
    const moves = (b.moves ?? []).map((m     ) => {
      if (!['run', 'pools', 'cone', 'leap'].includes(m.kind) || !(m.size > 0) || !(m.first > 0) || !(m.every > 1) || !m.name || !m.warns) throw new Error(`scenario: ${name} has a move that is not finished: ${JSON.stringify(m.name)}`);
      return { ...m, damage: parseDamageNotation(m.damage) }            ;
    });
    if (b.hp !== undefined && !(b.hp > 0)) throw new Error(`scenario: ${name} cannot have ${b.hp} hit points`);
    return [name, { refuses: b.refuses, ...(b.hp ? { hp: Number(b.hp) } : {}), moves }];
  }));
}

function loadGroups(map           , raw         , where        )              {
  if (!Array.isArray(raw) || !raw.length) throw new Error(`scenario: ${where} needs at least one group`);
  return raw.map((g     ) => {
    if (typeof g?.enemies !== 'string') throw new Error(`scenario: ${where} has a group with no enemies`);
    parseEnemyList(g.enemies);
    const cells          = (g.cells ?? []).map(([x, y]          ) => ({ x, y }));
    if (!cells.length) throw new Error(`scenario: ${where} has a group that comes from nowhere`);
    for (const p of cells) {
      if (!inBounds(map, p.x, p.y) || terrainAt(map, idx(map, p.x, p.y)).cost === Infinity) throw new Error(`scenario: ${where} comes in at (${p.x}, ${p.y}), where nobody can stand`);
    }
    return { enemies: g.enemies, cells, ...(g.from ? { from: String(g.from) } : {}) };
  });
}

function parseConditionList(raw         , def               , where        )                {
  if (raw == null) return { rule: def, conditions: [] };
  const isArray = Array.isArray(raw);
  const source = isArray ? raw : ((raw       ).conditions ?? (raw       ).list ?? []);
  const rule                = isArray
    ? def
    : ((raw       ).rule === 'any' || (raw       ).rule === 'all' ? (raw       ).rule : def);

  const conditions = (source             ).map((entry, i) => {
    const c = entry       ;
    if (!c || typeof c.type !== 'string' || !CONDITION_TYPES.has(c.type)) {
      throw new Error(`scenario: ${where}[${i}] has an unknown objective type ${JSON.stringify(c?.type)}`);
    }
    return { ...c }                      ;
  });
  return { rule, conditions };
}

/**
 * Load and validate a `scenario` block against the map it will run on.
 * Throws a clear, specific error for anything this build cannot play: an
 * unknown objective type, an object off the map or on a wall, a zone cell out
 * of bounds, or a condition naming a zone or item that does not exist.
 */
export function loadScenario(raw         , map           )                 {
  const s = (raw ?? {})       ;
  const objects = loadObjects(map, s.objects ?? []);
  const items = loadItems(map, s.items ?? []);
  const markerZones = loadZones(map, s.zones ?? []);
  const zoneIds = new Set(markerZones.map(z => z.id));
  const itemIds = new Set(items.map(i => i.id));

  // With nothing said, a fight is won by winning it.
  const victory = parseConditionList(s.objectives?.victory ?? [{ type: 'defeat', side: 'enemy' }], 'all', 'objectives.victory');
  const defeat = parseConditionList(s.objectives?.defeat ?? [{ type: 'party-down' }], 'any', 'objectives.defeat');
  for (const list of [victory, defeat]) {
    for (const c of list.conditions) {
      if (c.zone && !zoneIds.has(c.zone)) {
        throw new Error(`scenario: condition references unknown zone ${JSON.stringify(c.zone)}`);
      }
      if (c.type === 'work' && !(c.start && zoneIds.has(c.start) && c.zone && c.rounds)) throw new Error('scenario: work needs a start, a zone and rounds');
      if (c.snuffs && !objects.some(o => o.id === c.snuffs)) throw new Error(`scenario: there is no ${JSON.stringify(c.snuffs)} to put out`);
      if (c.blows && !objects.some(o => o.id === c.blows .object)) throw new Error(`scenario: there is no ${JSON.stringify(c.blows.object)} to blow up`);
      if (c.item && !itemIds.has(c.item)) {
        throw new Error(`scenario: condition references unknown item ${JSON.stringify(c.item)}`);
      }
    }
  }

  const hoverStart = Array.isArray(s.hoverStart) ? s.hoverStart.map((x         ) => String(x)) : [];
  const intro = loadIntro(s.intro);
  const waves = (s.waves ?? []).map((w     , i        ) => {
    if (Boolean(w.round) === Boolean(w.onWork)) throw new Error(`scenario: waves[${i}] needs a round, or to come when the work begins`);
    if (w.round && !(w.round >= 2)) throw new Error(`scenario: waves[${i}] cannot be marked before the fight starts`);
    return { ...(w.round ? { round: Number(w.round) } : { onWork: true          }), groups: loadGroups(map, w.groups, `waves[${i}]`) };
  });
  const more = s.more ? loadGroups(map, s.more, 'more') : [];

  const starts          = (s.starts ?? []).map(([x, y]          ) => ({ x, y }));
  for (const p of starts) if (!inBounds(map, p.x, p.y)) throw new Error(`scenario: somebody starts at (${p.x}, ${p.y}), off the map`);

  return { objectives: { victory, defeat }, objects, items, markerZones, hoverStart, intro, starts, bosses: loadBosses(s.bosses), waves, more };
}

/** A human-readable line for a condition with no author-supplied `text`. */
export function describeCondition(c                    )         {
  switch (c.type) {
    case 'defeat': return c.who ? `Defeat ${c.who}` : `Defeat every ${c.side ?? 'enemy'} creature`;
    case 'party-down': return 'Survive';
    case 'protect': return `${c.who ?? 'The prisoner'} must survive`;
    case 'survive': return `Survive ${c.rounds ?? 0} rounds`;
    case 'reach': return `Get ${c.count ?? 1} party member(s) to the zone`;
    case 'retrieve': return 'Carry the item to the zone';
    case 'hold': return `Hold the zone for ${c.rounds ?? 1} rounds`;
    case 'work': return `Finish the work, ${c.rounds ?? 1} rounds`;
    default: return c.type;
  }
}
