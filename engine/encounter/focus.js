// What somebody does with their own body and nerve (D129): several steps taken as one,
// a pool filled as Initiative is rolled, a fall broken, a condition shaken off, and one
// Bonus Action that leads into another. Each is a field of an art or of a `Trait`.
import * as C from '../conditions.js?v=mye1qhee';
import { givesAny } from '../effects.js?v=mye1qhee';
import { speedOf } from '../grid.js?v=mye1qhee';
import { charmOf, spendCharm } from '../magic.js?v=mye1qhee';
                                              
import { holds } from '../traits.js?v=mye1qhee';
                                             
                                                         
import { hemmed, strideOn } from './company.js?v=mye1qhee';
import { endBoon, give } from './effects.js?v=mye1qhee';
import { dodgers, giveTemp, heal, say } from './shared.js?v=mye1qhee';
import { poolOf } from './strikes.js?v=mye1qhee';

const DOES = { disengage: 'Disengages', dash: 'Dashes', dodge: 'Dodges' }         ;

/** An art that is several things at once: Patient Defense, Step of the Wind. */
export function playActs(e           , c           , s           )       {
  for (const act of s.acts ) {
    if (act === 'disengage' && !hemmed(e, c)) { e.turn.disengaged = true; strideOn(e, c, 'disengage'); }
    if (act === 'dodge') { e.turn.dodging = true; dodgers(e).add(c.id); }
    if (act === 'dash') e.turn.movementRemaining += speedOf(c, e.zones, e.map) + strideOn(e, c, 'dash');
    say(e, c, act, `  ${c.name} ${DOES[act]}.`);
  }
  // Counted at the end of their turn, which is this one.
  if (s.jumps) give(e, c, { spell: s.name, source: c.id, appliesTo: [], gives: { jumpTimes: s.jumps }, turns: 1 });
  const charm = charmOf(c, s.name);
  if (charm?.times && charm.die) {
    let n = 0;
    for (let i = 0; i < charm.times; i++) n += e.rng.roll(charm.die);
    giveTemp(e, c, n, s.name);
  }
}

/** Uncanny Metabolism, as Initiative is rolled: taken once half the pool or more is gone. */
export function primeUp(e           , c           )       {
  for (const t of c.traits ?? []) {
    const it = t.primes, own = it && charmOf(c, t.name), pool = it && poolOf(c, it.pool);
    if (!it || !own?.left || !pool || pool.left === null || pool.left * 2 > pool.uses  || c.hp <= 0) continue;
    spendCharm(c, own);
    spendCharm(c, pool, pool.left - pool.uses );
    const back = heal(e, c, e.rng.roll(it.die) + it.flat);
    say(e, c, 'note', `${c.name}: ${t.name}. All ${it.pool} is back${back ? `, and ${back} hit points` : ''}.`, { detail: { target: c.id, healed: back } });
  }
}

/** Slow Fall: what a Reaction takes off a fall that hurts. */
export function softened(e           , c           , hurt        )         {
  const t = hurt > 0 ? c.traits?.find(x => x.softens && holds(c, x)) : undefined;
  if (!t || e.reactionsUsed.has(c.id) || !C.canAct(c) || givesAny(c, 'noReactions')) return 0;
  e.reactionsUsed.add(c.id);
  const off = Math.min(hurt, t.softens .perLevel * (c.level ?? 1));
  say(e, c, 'note', `  ${c.name} uses ${t.name}: ${off} less from the fall.`, { detail: { target: c.id, react: true } });
  return off;
}

/** Self-Restoration, at the end of a turn. */
export function shakeOff(e           , c           )       {
  const t = c.traits?.find(x => x.shakes && holds(c, x)), name = t?.shakes .find(n => C.has(c, n));
  if (!t || !name) return;
  // What held it goes with it; the rest of the condition's sources too.
  for (const b of [...(c.boons ?? [])]) if (b.holds === name) endBoon(e, c, b);
  C.remove(c, name);
  say(e, c, 'note', `${c.name} is no longer ${C.titleOf(name)} (${t.name}).`, { detail: { target: c.id } });
}

/** Whether this is the art that may follow another Bonus Action, in either of its forms. */
const follows = (c           , intent        )          => {
  const next = c.traits?.find(t => t.chains)?.chains;
  return intent.type === 'cast' ? intent.spell === next : intent.type === 'dash' && Boolean(intent.bonus);
};

/** Fleet Step, after each thing done: it stands open right after another Bonus Action, and until anything else is done. */
export function chain(e           , c           , intent        , hadBonus         )       {
  if (!c.traits?.some(t => t.chains) || e.turn.id !== c.id) return;
  const more = intent.type === 'attack' && intent.by && e.turn.flurry?.by === intent.by;
  if (!hadBonus && e.turn.bonusUsed && !follows(c, intent)) e.turn.fleet = true;
  else if (!more) delete e.turn.fleet;
}
