// What a magic item does by itself when something happens to whoever wears it
// (D102): on a hit, a critical hit, a kill, a spell, a cantrip, or being hit.
// Nobody spends an action on any of it, which is the point: a fighter goes on
// attacking and a wizard goes on casting, and what they wear decides what else
// comes of it.
//
// One table of effects for all of them. An item is a line in items.json, and
// `describeTrigger` in magic.ts reads the same fields to say what it does.
// What a trigger kills or hits sets off no other trigger.
import * as C from '../conditions.js?v=mye1qhee';
import { givesAny, typeOf } from '../effects.js?v=mye1qhee';
import { parseDice, rollDamage } from '../dice.js?v=mye1qhee';
import { CELL_FEET, creatureDistance } from '../grid.js?v=mye1qhee';
import { awake, spendCharm } from '../magic.js?v=mye1qhee';
import { under } from '../traits.js?v=mye1qhee';
                                          
                                                                
import { takes } from './reacts.js?v=mye1qhee';
                                                 
import { give } from './effects.js?v=mye1qhee';
import { fallFrom, giveTemp, heal, beyondHelp, living, markDown, say, vexKey } from './shared.js?v=mye1qhee';
import { shove, tooBig } from './shove.js?v=mye1qhee';
import { playPower } from './spellcasting.js?v=mye1qhee';
import { hurt, takesHold } from './sure.js?v=mye1qhee';
import { zonesEntered } from './zone-effects.js?v=mye1qhee';

                            
                                                                                        
                      
                   
                                                                                         
                      
                   
                                                   
                    
                                                   
                         
                  
                  
                                                
                     
                                                               
                   
                                    
                   
                                          
                
                                               
                  
                               
                  
                                       
                   
                                                         
                
                                                                                                              
                  
               
                   
                                   
               
                                                             
                                         
 

export function setOff(e           , c           , on        , how            = {})       {
  if (!c.triggers?.length || c.hp <= 0 || !c.position) return;
  for (const [i, t] of c.triggers.entries()) {
    if (t.on !== on || (t.weapon && t.weapon !== how.weapon) || !awake(c, t)) continue;
    if (t.melee !== undefined && t.melee !== how.melee) continue;
    if (t.above && !how.above) continue;
    if (t.mastery && how.mastery !== 'Push') continue;
    if ((t.second && !how.second) || (t.offTurn && e.turn.id === c.id)) continue;
    if (t.foes && living(e).filter(x => x.side !== c.side && x.position && creatureDistance(c, x, e.map) <= CELL_FEET).length < t.foes) continue;
    if (t.hampered && !how.hampered) continue;
    if (t.moved && (e.turn.id !== c.id || (e.turn.moved ?? 0) < t.moved)) continue;
    if (t.slot && !how.slot) continue;
    if (t.of && t.of !== (how.used ?? how.by?.name)) continue;
    if (t.school && t.school.toLowerCase() !== (how.school ?? how.by?.school)?.toLowerCase()) continue;
    const spell = how.by && !how.by.art;
    if (t.via && !(t.via !== 'hit' && spell) && !(t.via !== 'spell' && how.rolled)) continue;
    if (t.leveled && !(on === 'cast' ? how.slot : spell && how.by .level > 0) || (t.list && !(spell && how.by .lists.includes(t.list)))) continue;
    if (t.perSlot && !how.slot) continue;
    if (t.bound && !(how.other && C.has(how.other, t.bound)) || (t.wounded && !(how.other && (how.was ?? how.other.hp) < how.other.maxHp))) continue;
    if (t.never && t.never.includes(how.other ? typeOf(how.other) : '')) continue;
    if (t.burns && !spell && !how.other?.boons?.some(b => b.burns && b.source === c.id)) continue;
    if (t.sneak && !how.sneak) continue;
    if (t.bears && !how.other?.boons?.some(b => b.spell === t.bears && b.source === c.id)) continue;
    if (t.kin && !how.types?.includes(t.kin)) continue;
    if (t.arm && !how.kinds?.includes(t.arm)) continue;
    if (t.while && !t.while.every(name => under(c, name))) continue;
    if (t.bloody && !(how.other && (how.was !== undefined || how.other.hp > 0) && (how.was ?? how.other.hp) * 2 <= how.other.maxHp)) continue;
    if (t.frail && c.hp * 2 > c.maxHp) continue;
    const key = `${c.id}/${i}`;
    if (!t.every && e.turn.fired?.includes(key)) continue;
    const all = t.to === 'behind' ? left(e, c, t, how.from) : reached(e, c, t, how.other, how.into, on);
    const who = t.most === undefined ? all : all.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, typeof t.most === 'number' ? t.most : Math.max(1, c.mods[t.most]));
    if (!who.length || !agreed(e, c, t, who[0], on, how)) continue;
    e.turn.fired = [...(e.turn.fired ?? []), key];
    if (t.chance && e.rng.roll(t.chance) !== t.chance) continue;
    if (t.left) t.left--;
    if (t.pool) spendCharm(c, poolNamed(c, t.pool) , 1);
    if (t.ends) c.boons = (c.boons ?? []).filter(b => ![t.ends ].flat().includes(b.spell));
    if (t.clears && how.other?.boons) how.other.boons = how.other.boons.filter(b => !(b.spell === t.bears && b.source === c.id));
    for (const x of who) act(e, c, x, t, how);
  }
}

                                                       
const poolNamed = (c           , pool        ) => Object.values(c.charms ?? {}).find(x => x.pool === pool);
const diceLeft = (c           )         => (c.hitDice ? c.hitDice.total - c.hitDice.spent : 0);

/** Whether it can be paid for, and is wanted: nobody's Hit Dice or last use goes without a word. */
function agreed(e           , c           , t      , x           , on        , how           )          {
  const pool = t.pool ? poolNamed(c, t.pool) : undefined, dice = diceLeft(c), lack = x.maxHp - x.hp;
  if (t.pool && !(pool && (pool.left ?? 0) > 0)) return false;
  if (t.hitDice && !dice) return false;
  // Healing nobody needs costs nothing and is not asked about.
  const mends = Boolean(t.heal || t.perSlot?.heal || t.share);
  if (mends && !t.dice && !t.power && lack <= 0) return false;
  if (!t.asks) return true;
  const wise = (!t.hitDice || (c.hitDice .spent * 2 < c.hitDice .total && (!mends || lack >= c.hitDice .die))) && (!pool || !mends || pool.left  > 1 || x.hp * 2 <= x.maxHp);
  const told = on === 'harm' ? `${c.name} deals ${how.amount} damage to ${how.other .name}` : on === 'heals' ? `${c.name} heals ${how.other .name}` : on === 'foeFails' ? `${how.other .name} fails a save` : `${c.name}: ${how.used ?? t.item}`;
  const price = [pool && `${pool.left} ${t.pool} left`, t.hitDice && `${dice} Hit Dice left`, t.left != null && `${t.left} left`].filter(Boolean).join(', ');
  const does = [t.power, t.dice && `${t.dice} ${t.type ?? how.types?.[0] ?? ''}`.trim(), t.heal && `heal ${t.heal}`, t.hitDice && `${Math.min(t.hitDice, dice)}d${c.hitDice .die} of your Hit Dice`, t.condition && C.titleOf(t.condition), t.share && 'some of it heals'].filter(Boolean).join(', ');
  return takes(e, c, t.item, wise, told, `${t.item}: ${does || 'use it'}${price ? ` (${price})` : ''}`, 'Use it', x);
}

/** Somebody dealt harm: by a blow, by a spell, or by what they left on the ground. */
export function harmDone(e           , c           , t           , amount        , how                                                               = {})       {
  if (amount <= 0 || e.harming || c.side === t.side || !c.triggers?.some(x => x.on === 'harm')) return;
  const by = how.by ?? (e.casting?.by === c.id ? e.casting : undefined);
  e.harming = true;
  try { setOff(e, c, 'harm', { other: t, amount, was: Math.min(t.maxHp, t.hp + amount), types: how.types, rolled: how.rolled, by, slot: by?.slot }); } finally { delete e.harming; }
}

/** Somebody restored Hit Points with a spell or a power of theirs. */
export function healingDone(e           , c           , t           , amount        , was        , die         )       {
  const by = e.casting?.by === c.id ? e.casting : undefined;
  if (by && (amount > 0 || was < t.maxHp)) setOff(e, c, 'heals', { other: t, amount, was, die, by, slot: by.slot });
}

/** A save was failed: whoever is against them may have something that waits for it. */
export function saveFailed(e           , t           , by                       , name         )       {
  for (const c of living(e)) if (c.side !== t.side && c.triggers?.some(x => x.on === 'foeFails' && (!x.mine || c === by))) setOff(e, c, 'foeFails', { other: t, used: name });
}

/** Every enemy near where they stood a moment ago. */
const left = (e           , c           , t      , from               )              => (from
  ? living(e).filter(x => x.side !== c.side && x.position && creatureDistance({ ...c, position: from }, x, e.map) <= (t.within ?? CELL_FEET)) : []);

/** Whoever it works on. Nobody at all, and it is not used up. */
function reached(e           , c           , t      , other            , into            , on         )              {
  const near = (from           , x           )          => creatureDistance(from, x, e.map) <= (t.within ?? CELL_FEET);
  const foes = living(e).filter(x => x.side !== c.side && x.position && x.id !== other?.id);
  const from = other?.position ? other : c;
  switch (t.to) {
    case 'you': return [c];
    case 'target': if (on === 'heals') return other && (!t.within || other === c || near(c, other)) ? [other] : [];
      // Somebody at any distance can fail a save.
      if (on === 'foeFails' && !(other?.position && near(c, other))) return [];
      return [other, into].filter((x)                 => Boolean(x && x.hp > 0 && x.side !== c.side));
    case 'next': return foes.filter(x => near(from, x)).sort((a, b) => creatureDistance(from, a, e.map) - creatureDistance(from, b, e.map)).slice(0, 1);
    case 'near': return foes.filter(x => near(from, x));
    case 'around': return living(e).filter(x => x.side !== c.side && x.position && near(c, x));
    // The worst off, and one who is down counts as that.
    case 'ally': return living(e).filter(x => x.side === c.side && x.position && (x === c || near(c, x)))
      .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, 1);
    case 'party': return living(e).filter(x => x.side === c.side && x.position && (x === c || near(c, x)));
    case 'marked': return e.combatants.filter(x => x.side === c.side && x !== other && x.position && !beyondHelp(x) && x.boons?.some(b => b.spell === t.mark && b.source === c.id));
    case 'friends': return living(e).filter(x => x.side === c.side && x.id !== c.id && x.position && near(c, x));
    case 'friend': return e.combatants
      .filter(x => x.side === c.side && x.id !== c.id && x.position && !beyondHelp(x) && near(c, x) && (!t.heal || x.hp < x.maxHp))
      .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, 1);
  }
}

function act(e           , c           , x           , t      , how           )       {
  const note = (text        , extra         = {})       => say(e, c, 'note', `  ${t.item}: ${text}`, { detail: { target: x.id, trigger: t.item, ...extra } });

  const slot = how.slot ?? 0, mends = Boolean(t.heal || t.perSlot?.heal);
  let spent = 0;
  for (let n = Math.min(t.hitDice ?? 0, diceLeft(c)); n > 0; n--) { c.hitDice .spent++; spent += e.rng.roll(c.hitDice .die); }
  if (spent) note(`${c.name} spends Hit Dice for ${spent} (${diceLeft(c)} left).`);
  if (mends || t.share) {
    const dice = t.heal ? parseDice(t.heal) : { count: 0, die: 1, bonus: 0 }, rolled = rollDamage(e.rng, dice).total;
    const back = heal(e, x, (givesAny(x, 'maxHealing') ? dice.count * dice.die + dice.bonus : rolled) + (t.perSlot?.heal ?? 0) * slot + Math.floor((t.share ?? 0) * (how.amount ?? 0)) + spent);
    if (back) note(`${x.name} regains ${back} hit points.`, { healed: back });
  }
  if (t.temp || t.perSlot?.temp) giveTemp(e, x, (t.temp ? rollDamage(e.rng, parseDice(t.temp)).total : 0) + (t.perSlot?.temp ?? 0) * slot, t.item);
  if (t.tempRolled && how.weaponDice) giveTemp(e, c, how.weaponDice, t.item);
  if (t.leaves && x.hp > 0) give(e, x, { spell: t.item, source: c.id, appliesTo: [], gives: structuredClone(t.leaves), untilSource: true });
  if (t.wraps && how.die) {
    const wrap = e.rng.roll(how.die);
    x.boons = [...(x.boons ?? []).filter(b => b.spell !== t.item), { spell: t.item, source: c.id, appliesTo: [], wrap }];
    note(`${x.name} is wrapped in it (${wrap}).`);
  }
  if (t.ac) {
    // The same item twice does not stack, and it is gone by the holder's next turn.
    x.boons = [...(x.boons ?? []).filter(b => b.spell !== t.item), { spell: t.item, source: c.id, flat: t.ac, appliesTo: ['ac'], brief: true }];
    note(`+${t.ac} AC for ${x.name} until their next turn.`);
  }
  if (e.turn.id === c.id) {
    const step = (t.step ?? 0) + (t.perSlot?.step ?? 0) * slot;
    if (step) { e.turn.movementRemaining += step; note(`${step} feet more to move${t.slip ? ', and nobody gets a swing at them' : ''}.`); }
    if (t.slip) e.turn.disengaged = true;
    if (t.swing) { e.turn.attacksRemaining++; note(`${c.name} can attack once more.`); }
  }
  if (t.refill) {
    const back = Object.values(c.charms ?? {}).filter(x => !x.usedUp && !x.feature && x.left !== null && x.left < x.uses );
    for (const x of back) x.left ++;
    if (back.length) note(`${back.map(x => x.item).join(' and ')} can be used once more.`);
  }
  if (t.regain) {
    const all = Object.values(c.charms ?? {}), it = all.find(x => x.pool === t.regain .pool) ?? c.charms?.[t.regain.pool];
    const back = it && it.left !== null ? Math.min(t.regain.count + (t.regain.die ? e.rng.roll(t.regain.die) : 0) + (t.perSlot?.back ?? 0) * slot, it.uses  - it.left) : 0;
    if (back > 0) { spendCharm(c, it , -back); note(`${back} ${t.regain.pool} back.`); }
  }
  if (t.inspires && !x.inspired) { x.inspired = true; note(`${x.name} has Heroic Inspiration.`); }
  if (t.slot === 'lower') {
    for (let i = (how.slot ?? 0) - 2; i >= 0; i--) if (c.slotsUsed?.[i]) { c.slotsUsed[i]--; note(`a level ${i + 1} slot is back.`); break; }
  } else if (t.slot && how.slot) {
    c.slotsUsed [how.slot - 1]--;
    note(`the level ${how.slot} slot is not spent.`);
  }
  if (t.power) playPower(e, c, x, t.power);
  if (x.id === c.id || x.side === c.side) return;

  const type = (t.type ?? t.kin ?? how.types?.[0])              ;
  const before = x.hp;
  if (t.dice || (spent && !mends)) hurt(e, c, x, t.item, [{ ...(t.dice ? parseDice(t.dice) : { count: 0, die: 1, bonus: 0 }), ...(spent && !mends ? { bonus: (t.dice ? parseDice(t.dice).bonus : 0) + spent } : {}), type }]);
  if (t.drains && before > x.hp) {
    const back = heal(e, c, before - x.hp);
    if (back) note(`${c.name} regains ${back} hit points.`, { healed: back });
  }
  if (x.hp > 0 && t.burns) {
    const was = x.boons?.find(b => b.burns && b.source === c.id), dice = was?.gives?.eachTurn?.dice;
    if (dice) dice.count++;
    else x.boons = [...(x.boons ?? []), { spell: t.item, source: c.id, appliesTo: [], burns: true, gives: { eachTurn: { at: 'start', dice: { count: 1, die: t.burns.die, type: t.burns.type } } } }];
    note(`${x.name} burns: ${(dice?.count ?? 1)}d${t.burns.die} ${t.burns.type} at the start of each of its turns.`);
  }
  if (x.hp <= 0) return;

  const f = e.turnFlags.mastery;
  if (t.edge) { f.vex.set(vexKey(c.id, x.id), e.round); note(`Advantage on the next attack on ${x.name}.`); }
  if (t.sap) { f.sap.set(x.id, { by: c.id, round: e.round }); note(`${x.name} has Disadvantage on its next attack roll.`); }
  if (t.slow) { f.slow.set(x.id, { by: c.id, round: e.round, feet: t.slow }); note(`${x.name} is slower by ${t.slow} feet.`); }
  if (!t.condition && !t.push) return;
  const holds = takesHold(e, c, x, t.item, { condition: t.condition && { name: t.condition }, moves: Boolean(t.push) });
  if (t.push && holds && !tooBig(x)) {
    const { moved, fell } = thrown(e, c, c.position , x, t.push);
    if (moved) note(`${x.name} is ${t.push > 0 ? 'thrown back' : 'dragged'} ${moved} feet${fell ? ' and over the edge' : ''}.`, { shoved: moved });
  }
}

/** Over the edge for good. A hero or a boss gets a hand to something, and it costs them. */
function sweptAway(e           , c           , t           , was       )       {
  if (t.side === 'party' || t.boss) {
    t.position = was;
    say(e, c, 'note', `  ${t.name} goes over the edge, and catches hold of it.`, { detail: { target: t.id } });
    hurt(e, c, t, 'The fall', [{ count: 3, die: 6, bonus: 0, type: 'bludgeoning' }]);
    if (t.hp > 0) C.apply(t, { name: 'prone', until: 'permanent' });
    return;
  }
  t.hp = 0;
  say(e, c, 'note', `  ${t.name} goes over the edge and is gone.`, { detail: { target: t.id, swept: true } });
  markDown(e, t, c);
}

/**
 * Push or drag somebody, and everything that comes of it: the fall, whatever
 * is burning where they end up, and what the pusher wears for when they are
 * driven into something (D116). `weapon` is what did it, for a weapon whose
 * own trigger that is.
 */
export function thrown(e           , c           , from       , t           , feet        , weapon         , mastery         )                                  {
  const was = { ...t.position  }, { moved, fell, into, swept } = shove(e, from, t, feet);
  if (swept) sweptAway(e, c, t, was);
  else if (fell) fallFrom(e, t, fell);
  else if (moved) zonesEntered(e, t, was);
  if (into && t.hp > 0) setOff(e, c, 'slam', { other: t, into: into === 'solid' ? undefined : into, weapon, mastery });
  return { moved, fell };
}
