// What somebody is given without asking for it (D129): spells that are on them before a
// fight begins because they cost nothing, half their slots back, strength out of an enemy's
// fall, and life out of a blow. Each is a field of a `Trait`, of a feature's spell or of `Features`.
import { rollDamage } from '../dice.js?v=mydz9lb8';
                                          
import { effectOf } from '../effects.js?v=mydz9lb8';
import { creatureDistance } from '../grid.js?v=mydz9lb8';
import { holds, under } from '../traits.js?v=mydz9lb8';
                                             
                                                 
import { give } from './effects.js?v=mydz9lb8';
import { giveTemp, heal, living, say } from './shared.js?v=mydz9lb8';

/** As a fight begins: Magical Cunning if half the slots are gone, then what they cast on themselves at will and lasts for hours. */
export function openUp(e           , c           )       {
  if (c.hp <= 0) return;
  if (c.features?.rekindles && !c.rekindled && c.slotsUsed) {
    let n = Math.ceil((c.spellSlots ?? []).reduce((t, x) => t + x, 0) / 2);
    if (n > 0 && c.slotsUsed.reduce((t, x) => t + x, 0) >= n) {
      say(e, c, 'note', `${c.name} had a minute for a rite: ${n} spell slot${n > 1 ? 's' : ''} back.`, { detail: { target: c.id } });
      for (let i = c.slotsUsed.length - 1; i >= 0 && n > 0; i--) { const back = Math.min(n, c.slotsUsed[i]); c.slotsUsed[i] -= back; n -= back; }
      c.rekindled = true;
    }
  }
  for (const [name, charm] of Object.entries(c.charms ?? {})) {
    const fx = charm.opens ? effectOf(name) : undefined;
    if (!fx || (charm.left !== null && charm.left <= 0)) continue;
    if (fx.temp) giveTemp(e, c, fx.temp.count * fx.temp.die + (fx.temp.flat ?? 0), charm.item === name ? name : `${name}, cast beforehand`);
    if (!fx.gives || under(c, name) || (fx.unarmoured && c.armored)) continue;
    give(e, c, { spell: name, source: c.id, appliesTo: [], gives: structuredClone(fx.gives) });
    say(e, c, 'note', `${c.name} is under ${name}, cast beforehand.`, { detail: { target: c.id } });
  }
}

/** An enemy fell: whoever brought it down, or stands near enough, draws strength from it (Dark One's Blessing). */
export function feast(e           , fallen           , by            )       {
  for (const c of e.combatants) {
    if (!c.traits || c.hp <= 0 || (c.own ?? c.side) === (fallen.own ?? fallen.side)) continue;
    const t = c.traits.find(x => x.fells && holds(c, x));
    if (t && (by === c || (c.position && fallen.position && creatureDistance(c, fallen, e.map) <= t.fells .near))) giveTemp(e, c, t.fells .temp, t.name);
  }
}

/** A hit that heals: one of their Hit Point Dice, once they lack as much as it gives on the average (Lifedrinker). */
export function drinkDeep(e           , c           , extra          )       {
  const it = extra?.find(x => c.traits?.some(t => t.firstHit?.drinks && t.name === x.name)), dice = c.hitDice;
  if (!it || !dice || dice.spent >= dice.total || c.maxHp - c.hp < (dice.die + 1) / 2 + c.mods.con) return;
  dice.spent++;
  const back = heal(e, c, Math.max(1, rollDamage(e.rng, { count: 1, die: dice.die, bonus: c.mods.con, type: it.type }).total));
  say(e, c, 'note', `  ${it.name}: ${c.name} regains ${back} hit points. ${c.name}: ${c.hp}/${c.maxHp}.`, { detail: { target: c.id, healed: back } });
}
