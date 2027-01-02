// Creatures somebody calls to their side (D134): by a spell that says so, a power, or a feature they
// have from the start of the fight. Each is a combatant like any other, on the board and in the order,
// so walking, striking, being struck and the computer's play are the same code as for everybody else.
//
// What is its own: numbers that grow with the slot or with its master, a place in the order right
// behind that master, and, for some, waiting to be told. It is nobody's hero: it does not keep a lost
// fight going, does not go home with the party, and is gone when it falls.
import * as C from '../conditions.js?v=mye0g5ha';
import { combatantFromMonster, resetIds } from '../combatant.js?v=mye0g5ha';
import { CELL_FEET, canStand, distance, inBounds, occupancyOf } from '../grid.js?v=mye0g5ha';
import { castingMod } from '../spells.js?v=mye0g5ha';
import { FOOTPRINT } from '../types.js?v=mye0g5ha';
import { ruleOf } from '../effects.js?v=mye0g5ha';
import { numbersFor } from '../magic.js?v=mye0g5ha';
                                                                                                                                            
                                           
                                                 
import { give } from './effects.js?v=mye0g5ha';
import { byId, dodgers, say } from './shared.js?v=mye0g5ha';

/** A number, or one that grows: so much, and `per` for each level `above` one; the caster's modifier, or a part of it; their proficiency bonus. Or a table by level. */
                                                                                                                                   

                       
               
                                
                 
                 
               
              
               
                                                          
                   
                       
                                                          
                                                                     
                 
 

                           
               
                                                                         
               
               
                     
            
            
                                                        
                        
                         
                        
                                   
                           
                
                              
                 
                                                                                        
                                                                              
                                                           
                      
                       
                
                                                                                         
                
 

/** Of the fight's people, the ones who were in the party before it. */
export const isHero = (c                                            )          => (c.own ?? c.side) === 'party' && !c.called;

/** What its master uses to tell it. */
export const ORDER = 'Order Your Creatures';

                                                           
const grown = (g       , m        )         => (typeof g === 'number' ? g
  : !('at' in g) ? Object.entries(g).reduce((n, [l, x]) => (m.level >= Number(l) ? x : n), 0)
  : Math.floor(g.at + (g.per ?? 0) * Math.max(0, m.level - (g.above ?? 0)) + (g.mod ? m.mod * (g.mod === true ? 1 : g.mod) : 0) + (g.pb ? m.pb : 0)));

/** Somebody with no spellcasting calls with the best head they have. */
function numbers(c           , spell        )                                             {
  const best = Math.max(c.mods.int, c.mods.wis, c.mods.cha), charm = c.charms?.[spell];
  if (c.spellSaveDc == null && !charm?.dc) return { dc: 8 + c.proficiencyBonus + best, toHit: c.proficiencyBonus + best, mod: best };
  return { ...numbersFor(c, spell), mod: castingMod(c, spell) };
}

/** One creature as its master makes it, standing nowhere yet. */
export function creatureOf(c           , spell        , x          , level        , label = x.name)            {
  const n = numbers(c, spell), m         = { level, mod: n.mod, pb: c.proficiencyBonus };
  const mods = Object.fromEntries(Object.entries(x.scores).map(([k, v]) => [k, Math.floor((v - 10) / 2)]))                            ;
  const blow = (b      )                => ({
    name: b.name, attackType: b.range ? 'ranged' : 'melee', toHit: n.toHit, reach: b.range ? null : b.reach ?? CELL_FEET, range: b.range ?? null, longRange: b.range ?? null,
    damage: [{ count: grown(b.count, m), die: b.die, bonus: grown(b.plus ?? 0, m), type: b.type }], extra: b.also ? [{ ...b.also, bonus: 0 }] : [],
    kinds: [b.name.toLowerCase()], ...(b.types ? { types: b.types } : {}),
  });
  const swings = Math.max(1, grown(x.swings ?? 1, m)), hp = Math.max(1, grown(x.hp, m));
  const actions                    = x.blows.map(b => ({ name: b.name, type: 'action', kind: 'attack', uses: null, available: true, attacks: [blow(b)] })                   );
  if (swings > 1) actions.unshift({ name: 'Multiattack', type: 'action', kind: 'multiattack', uses: null, available: true, text: `It makes ${swings} attacks.`, sequence: [{ ref: x.blows[0].name, count: swings }] }                   );
  const triggers = x.blows.filter(b => b.slows).map(b => ({ item: b.name, on: 'hit', to: 'target', arm: b.name.toLowerCase(), slow: b.slows })                              );
  const charms = Object.fromEntries((x.powers ?? []).map(p => [p.name, {
    item: p.name, left: p.uses ?? null, uses: p.uses ?? null, self: false, only: true, feature: true, dc: n.dc, toHit: n.toHit, mod: n.mod, plus: grown(p.plus ?? 0, m),
    ...(p.type ? { lent: { castAt: 1, mod: n.mod, type: p.type } } : {}),
  }]));
  const { regeneration: _r, seesTrue: _s, spellUses: _u, handless: _h, triggers: _t, ...body } = combatantFromMonster(x.look, { side: c.side, label });
  return {
    ...body, abilities: { ...x.scores }, mods, saves: { ...mods }, skills: {}, proficiencyBonus: c.proficiencyBonus,
    ac: grown(x.ac, m), hp, maxHp: hp, speed: { ...x.speed }                      , size: x.size, footprint: FOOTPRINT[x.size] ?? 1, handless: true,
    defenses: { immunities: [...(x.immune ?? [])], resistances: [...(x.resists ?? [])], vulnerabilities: [], conditionImmunities: [...(x.spared ?? [])] },
    actions, legendaryResistances: 0, identity: { type: x.kind }, level, spells: Object.keys(charms), cantrips: [], spellSaveDc: n.dc, spellAttackBonus: n.toHit,
    ...(Object.keys(charms).length ? { charms } : {}), ...(triggers.length ? { triggers } : {}),
    called: { by: c.id, spell, ...(x.orders ? { orders: true          } : {}) },
  }             ;
}

/** Nobody may be made with a name tag somebody is already wearing. A reload starts the count again. */
export function freshIds(e           )       {
  resetIds(Math.max(0, ...e.combatants.map(c => parseInt(c.id.split('#')[1] ?? '0', 36) || 0)));
}

/** The nearest square to one where somebody can stand. */
export function roomNear(e           , c           , at       )               {
  const occ = occupancyOf(e.map, e.combatants, e.objects);
  for (let r = 0; r <= 5; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const p = { x: at.x + dx, y: at.y + dy };
      if (inBounds(e.map, p.x, p.y) && canStand(e.map, p, c, occ)) return p;
    }
  }
  return null;
}

/** What a spell or a power calls, with the word that was picked for it. */
export function calledBy(spell        , word         )                  {
  const rule = ruleOf(spell);
  if (!rule?.calls) return null;
  const pick = rule.words && (rule.words[word ?? ''] ?? Object.values(rule.words)[0]);
  return { ...rule.calls, ...(pick?.calls ?? {}) }            ;
}

const theirs = (e           , by        )              => e.combatants.filter(x => x.called?.by === by && x.hp > 0);

/** Why it cannot come to `at`, or null; and where the first of them would stand. */
export function callProblem(e           , c           , spell        , range               , at        , word         )                                                 {
  const x = calledBy(spell, word);
  if (!x || !c.position) return { why: 'Nothing comes.' };
  if (!at) return { why: `${spell} needs a square for it to stand on.` };
  if (distance(c.position, at) > Math.max(range ?? 0, CELL_FEET)) return { why: `Too far: ${distance(c.position, at)} ft, ${spell} reaches ${Math.max(range ?? 0, CELL_FEET)} ft.` };
  const body = { ...c, id: 'called#0', footprint: FOOTPRINT[x.size] ?? 1, size: x.size, speed: x.speed, position: null }             , room = roomNear(e, body, at);
  return room ? { body, at: room } : { why: 'There is no room for it there.' };
}

/** Behind their masters in the order, each lot as it came; whoever's turn it is keeps it. */
export function keepBehind(e           )       {
  const now = e.order[e.turnIndex], of = (id        )                        => e.combatants.find(x => x.id === id);
  const out = e.order.filter(id => { const x = of(id); return !x?.called || !e.order.includes(x.called.by); });
  for (const id of e.order) {
    const x = of(id);
    if (!x?.called || out.includes(id)) continue;
    let i = out.indexOf(x.called.by) + 1;
    while (i < out.length && of(out[i])?.called?.by === x.called.by) i++;
    out.splice(i, 0, id);
    x.initiative = of(x.called.by) .initiative;
  }
  e.order = out;
  e.turnIndex = Math.max(0, out.indexOf(now));
}

function giveOrders(e           , c           )       {
  const has = theirs(e, c.id).some(x => x.called .orders);
  if (has && !c.charms?.[ORDER]) {
    c.charms = { ...(c.charms ?? {}), [ORDER]: { item: ORDER, left: null, uses: null, self: true, only: true, feature: true, dc: 0, toHit: 0 } };
    c.spells = [...(c.spells ?? []), ORDER];
  } else if (!has && c.charms?.[ORDER]) {
    const { [ORDER]: _gone, ...rest } = c.charms;
    c.charms = rest;
    c.spells = c.spells?.filter(n => n !== ORDER);
  }
}

/** How many come. */
export const howMany = (c           , spell        , x          , level        )         =>
  Math.max(1, grown(x.count ?? 1, { level, mod: numbers(c, spell).mod, pb: c.proficiencyBonus }));

/** Puts them on the board beside each other, as near to `at` as there is room. */
export function callUp(e           , c           , spell        , x          , level        , at       , halves = false)              {
  dismiss(e, c, spell);
  freshIds(e);
  const count = howMany(c, spell, x, level), out              = [];
  for (let i = 0; i < count; i++) {
    const body = creatureOf(c, spell, x, level, count > 1 ? `${x.name} ${i + 1}` : x.name), room = roomNear(e, body, at);
    if (!room) continue;
    body.position = room;
    if (halves) body.hp = body.maxHp = Math.max(1, Math.floor(body.maxHp / 2));
    e.combatants.push(body);
    e.order.push(body.id);
    out.push(body);
    say(e, body, 'note', `  ${body.name} is here, and fights for ${c.name}: AC ${body.ac}, ${body.hp} hit points.`, { detail: { target: body.id, called: c.id } });
  }
  if (x.shares && out.length) give(e, c, { spell, source: c.id, appliesTo: [], gives: { resist: [x.shares] } });
  keepBehind(e);
  giveOrders(e, c);
  if (!out.length) say(e, c, 'note', '  There is no room for it.');
  return out;
}

/** Off the board, wherever it was and whatever it was doing. */
function leave(c           )       {
  c.hp = 0;
  c.position = null;
  c.called .gone = true;
  delete c.deathSaves;
}

const unlend = (c           , spell        )       => { if (c.boons) c.boons = c.boons.filter(b => !(b.spell === spell && b.source === c.id)); };

/** It fell. */
export function vanish(e           , c           )       {
  say(e, c, 'down', `${c.name} falls, and is gone.`);
  leave(c);
  const by = e.combatants.find(x => x.id === c.called .by);
  if (!by) return;
  if (!theirs(e, by.id).some(x => x.called .spell === c.called .spell)) unlend(by, c.called .spell);
  giveOrders(e, by);
}

/** What called them is over, or calls them somewhere else. */
export function dismiss(e           , c           , spell        )       {
  for (const x of theirs(e, c.id)) if (x.called .spell === spell) {
    say(e, x, 'note', `  ${x.name} is gone.`, { detail: { target: x.id } });
    leave(x);
  }
  unlend(c, spell);
  giveOrders(e, c);
}

/** As the fight begins: whoever has a companion has it at their side. */
export function bringCompanions(e           , c           )       {
  giveOrders(e, c);
  for (const x of c.companions ?? []) if (c.position && c.hp > 0) callUp(e, c, x.name, x, c.level ?? 1, c.position);
}

/** Those of somebody's creatures that are still waiting to be told. */
export const waiting = (e           , c           )              => theirs(e, c.id).filter(x => x.called .orders && !x.called .told);

/** The word is given: on their next turn they do as they, or whoever plays them, like. */
export function tell(e           , c           )       {
  const to = waiting(e, c);
  for (const x of to) x.called .told = true;
  say(e, c, 'note', to.length ? `  ${to.map(x => x.name).join(', ')} will act.` : '  Nobody is waiting for a word.');
}

/** The start of its turn. Not told, it Dodges and may walk; with a master past telling, it looks after itself. */
export function holdBack(e           , c           )       {
  if (!c.called?.orders || c.hp <= 0) return;
  const by = byId(e, c.called.by);
  if (c.called.told || by.hp <= 0 || !C.canAct(by)) { delete c.called.told; return; }
  if (!C.canAct(c)) return;
  dodgers(e).add(c.id);
  e.turn.dodging = true;
  e.turn.actionUsed = true;
  e.turn.bonusUsed = true;
  say(e, c, 'note', `  ${c.name} was not told what to do: it Dodges, and can move.`, { detail: { target: c.id } });
}
