// What a magic item does by itself when something happens to whoever wears it
// (D102): on a hit, a critical hit, a kill, a spell, a cantrip, or being hit.
// Nobody spends an action on any of it, which is the point: a fighter goes on
// attacking and a wizard goes on casting, and what they wear decides what else
// comes of it.
//
// One table of effects for all of them. An item is a line in items.json, and
// `describeTrigger` in magic.ts reads the same fields to say what it does.
// What a trigger kills or hits sets off no other trigger.
import * as C from '../conditions.js?v=mydz9lb8';
import { givesAny } from '../effects.js?v=mydz9lb8';
import { parseDice, rollDamage } from '../dice.js?v=mydz9lb8';
import { CELL_FEET, creatureDistance } from '../grid.js?v=mydz9lb8';
import { awake, spendCharm } from '../magic.js?v=mydz9lb8';
import { under } from '../traits.js?v=mydz9lb8';
                                          
                                                    
                                                 
import { fallFrom, heal, beyondHelp, living, markDown, say, vexKey } from './shared.js?v=mydz9lb8';
import { shove, tooBig } from './shove.js?v=mydz9lb8';
import { playPower } from './spellcasting.js?v=mydz9lb8';
import { hurt, takesHold } from './sure.js?v=mydz9lb8';
import { zonesEntered } from './zone-effects.js?v=mydz9lb8';

                            
                                                   
                    
                                                   
                         
                  
                  
                                                
                     
                                                               
                   
                                    
                   
                                          
                
                                               
                  
                               
                  
                                       
                   
                                                         
                
 

export function setOff(e           , c           , on        , how            = {})       {
  if (!c.triggers?.length || c.hp <= 0 || !c.position) return;
  for (const [i, t] of c.triggers.entries()) {
    if (t.on !== on || (t.weapon && t.weapon !== how.weapon) || !awake(c, t)) continue;
    if (t.melee !== undefined && t.melee !== how.melee) continue;
    if (t.above && !how.above) continue;
    if (t.hampered && !how.hampered) continue;
    if (t.moved && (e.turn.id !== c.id || (e.turn.moved ?? 0) < t.moved)) continue;
    if (t.slot && !how.slot) continue;
    if (t.of && t.of !== how.used) continue;
    if (t.school && t.school.toLowerCase() !== how.school?.toLowerCase()) continue;
    if (t.sneak && !how.sneak) continue;
    if (t.bears && !how.other?.boons?.some(b => b.spell === t.bears && b.source === c.id)) continue;
    if (t.kin && !how.types?.includes(t.kin)) continue;
    if (t.arm && !how.kinds?.includes(t.arm)) continue;
    if (t.while && !t.while.every(name => under(c, name))) continue;
    if (t.bloody && !(how.other && how.other.hp > 0 && how.other.hp * 2 <= how.other.maxHp)) continue;
    const key = `${c.id}/${i}`;
    if (!t.every && e.turn.fired?.includes(key)) continue;
    const who = reached(e, c, t, how.other, how.into);
    if (!who.length) continue;
    e.turn.fired = [...(e.turn.fired ?? []), key];
    if (t.chance && e.rng.roll(t.chance) !== t.chance) continue;
    if (t.left) t.left--;
    for (const x of who) act(e, c, x, t, how);
  }
}

                                                       

/** Whoever it works on. Nobody at all, and it is not used up. */
function reached(e           , c           , t      , other            , into            )              {
  const near = (from           , x           )          => creatureDistance(from, x, e.map) <= (t.within ?? CELL_FEET);
  const foes = living(e).filter(x => x.side !== c.side && x.position && x.id !== other?.id);
  const from = other?.position ? other : c;
  switch (t.to) {
    case 'you': return [c];
    case 'target': return [other, into].filter((x)                 => Boolean(x && x.hp > 0 && x.side !== c.side));
    case 'next': return foes.filter(x => near(from, x)).sort((a, b) => creatureDistance(from, a, e.map) - creatureDistance(from, b, e.map)).slice(0, 1);
    case 'near': return foes.filter(x => near(from, x));
    case 'around': return living(e).filter(x => x.side !== c.side && x.position && near(c, x));
    // The worst off, and one who is down counts as that.
    case 'friends': return living(e).filter(x => x.side === c.side && x.id !== c.id && x.position && near(c, x));
    case 'friend': return e.combatants
      .filter(x => x.side === c.side && x.id !== c.id && x.position && !beyondHelp(x) && near(c, x) && (!t.heal || x.hp < x.maxHp))
      .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, 1);
  }
}

function act(e           , c           , x           , t      , how           )       {
  const note = (text        , extra         = {})       => say(e, c, 'note', `  ${t.item}: ${text}`, { detail: { target: x.id, trigger: t.item, ...extra } });

  if (t.heal) {
    const dice = parseDice(t.heal), rolled = rollDamage(e.rng, dice).total;
    const back = heal(e, x, givesAny(x, 'maxHealing') ? dice.count * dice.die + dice.bonus : rolled);
    if (back) note(`${x.name} regains ${back} hit points.`, { healed: back });
  }
  if (t.ac) {
    // The same item twice does not stack, and it is gone by the holder's next turn.
    x.boons = [...(x.boons ?? []).filter(b => b.spell !== t.item), { spell: t.item, source: c.id, flat: t.ac, appliesTo: ['ac'], brief: true }];
    note(`+${t.ac} AC for ${x.name} until their next turn.`);
  }
  if (e.turn.id === c.id) {
    if (t.step) { e.turn.movementRemaining += t.step; note(`${t.step} feet more to move${t.slip ? ', and nobody gets a swing at them' : ''}.`); }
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
    const back = it && it.left !== null ? Math.min(t.regain.count, it.uses  - it.left) : 0;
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

  if (t.dice) hurt(e, c, x, t.item, [{ ...parseDice(t.dice), type: t.type  }]);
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
export function thrown(e           , c           , from       , t           , feet        , weapon         )                                  {
  const was = { ...t.position  }, { moved, fell, into, swept } = shove(e, from, t, feet);
  if (swept) sweptAway(e, c, t, was);
  else if (fell) fallFrom(e, t, fell);
  else if (moved) zonesEntered(e, t, was);
  if (into && t.hp > 0) setOff(e, c, 'slam', { other: t, into: into === 'solid' ? undefined : into, weapon });
  return { moved, fell };
}
