// States that go on only while they are fed (D129): Rage. effects.json says what one
// changes and what feeds it (`state`); here is what begins it, keeps it up and ends it.
//
// It is an ordinary boon with `turns` left on it: 2 as it begins, one for the turn under
// way and one for the next, and 2 again whenever it is fed on its holder's own turn.
import * as C from '../conditions.js?v=mydz9lb8';
import { ruleOf } from '../effects.js?v=mydz9lb8';
                                               
import { speedOf } from '../grid.js?v=mydz9lb8';
import { rollSave } from '../saves.js?v=mydz9lb8';
import { breakConcentration } from '../spells.js?v=mydz9lb8';
import { holds } from '../traits.js?v=mydz9lb8';
                                                   
                                                 
import { endBoon } from './effects.js?v=mydz9lb8';
import { dropConcentrationEffects, say } from './shared.js?v=mydz9lb8';

const LASTS = 2;
const states = (c           )                                    =>
  (c.boons ?? []).flatMap(boon => { const rule = ruleOf(boon.spell)?.state; return rule ? [{ boon, rule }] : []; });

/** What comes with a state that has just begun: what it cannot live beside goes, and features that wait for it wake. */
export function begun(e           , c           , boon      )       {
  boon.turns = LASTS;
  if (boon.gives?.noCasting) {
    const lost = breakConcentration(c);
    if (lost) { dropConcentrationEffects(e, c, lost); say(e, c, 'note', `  ${c.name} stops concentrating on ${lost}.`); }
  }
  // Mindless Rage ends what it makes them immune to; without this it would only be held off.
  const immune = (c.traits ?? []).filter(t => t.while?.includes(boon.spell) && holds(c, t)).flatMap(t => t.gives?.immune ?? []);
  for (const x of c.conditions.filter(y => immune.includes(y.name))) {
    C.remove(c, x.name);
    say(e, c, 'note', `  ${c.name} is no longer ${x.name}.`, { detail: { target: c.id } });
  }
  for (const t of c.traits ?? []) if (t.pounces && t.while?.includes(boon.spell) && holds(c, t) && e.turn.id === c.id) {
    const feet = Math.floor(speedOf(c, e.zones, e.map) / 2);
    e.turn.movementRemaining += feet;
    say(e, c, 'note', `  ${t.name}: ${feet} feet more to move.`, { detail: { target: c.id } });
  }
}

/** The Bonus Action it began with, spent again to keep it going. */
export function keepUp(e           , c           , name        )       {
  for (const s of states(c)) if (s.boon.spell === name) s.boon.turns = LASTS;
  say(e, c, 'note', `${c.name} keeps up their ${name}.`, { detail: { target: c.id } });
}

/** Something they did on their own turn that keeps a state going. */
export function feed(e           , c           , how                           )       {
  if (e.turn.id !== c.id) return;
  for (const s of states(c)) if (s.rule.kept.includes(how)) s.boon.turns = LASTS;
}

/** An attack roll was made on their own turn. Against a thing it counts as the turn's first, and feeds nothing. */
export function rolledAttack(e           , c           , foe         )       {
  if (e.turn.id !== c.id) return;
  if (c.choices) e.turn.rolled = true;
  if (foe) feed(e, c, 'attack');
}

/** Relentless Rage: at 0 Hit Points a save, harder each time until a rest, and a success leaves them standing. */
export function standsUp(e           , c           )          {
  const t = c.traits?.find(x => x.getsUp && holds(c, x));
  if (!t) return false;
  const { ability, dc, step, perLevel } = t.getsUp , tried = c.risen?.[t.name] ?? 0, need = dc + step * tried;
  c.risen = { ...c.risen, [t.name]: tried + 1 };
  const save = rollSave(e.rng, c, ability, need);
  if (save.success) c.hp = Math.min(c.maxHp, perLevel * (c.level ?? 1));
  say(e, c, 'note', `  ${t.name}: ${c.name} ${save.success ? `will not go down, and has ${c.hp} hit points` : 'cannot hold on'} (${save.roll.total} vs DC ${need}).`,
    { roll: save.roll, detail: { target: c.id, trigger: t.name, ...(save.success ? { healed: c.hp } : {}) } });
  return save.success;
}

/** Nobody goes on raging who cannot act. */
export function endStates(e           , c           )       {
  if (!c.boons?.length || C.canAct(c)) return;
  for (const s of states(c)) endBoon(e, c, s.boon);
}
