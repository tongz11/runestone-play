// What a Reaction or a blow does to where people stand and to whom it goes on to (D137):
// gone in a step from whoever hurt them, or there beside whoever was just hurt; an attack
// turned onto somebody else; one that missed thrown at another; harm sent back, or put off.
import { effectiveAc } from '../attack.js?v=mye0g5ha';
import { givesAny } from '../effects.js?v=mye0g5ha';
import { canStopAt, costMap, creatureDistance, bodySees, idx, pathTo } from '../grid.js?v=mye0g5ha';
                                       
import { holds } from '../traits.js?v=mye0g5ha';
import { rollSave, saveFailChance } from '../saves.js?v=mye0g5ha';
                                                                               
                                                 
import { strike } from './attacks.js?v=mye0g5ha';
import { crossTo, letSlip } from './movement.js?v=mye0g5ha';
import { takes } from './reacts.js?v=mye0g5ha';
import { living, say, tellAgain } from './shared.js?v=mye0g5ha';
import { hurt } from './sure.js?v=mye0g5ha';
import { inRange, occupancy } from './targeting.js?v=mye0g5ha';
import { zonesEntered } from './zone-effects.js?v=mye0g5ha';

/** How far off their nearest enemy is from there. */
function room(e           , c           , at       )         {
  const ghost = { ...c, position: at };
  return Math.min(Infinity, ...living(e).filter(x => x.side !== c.side && x.position).map(x => creatureDistance(ghost, x, e.map)));
}

                                                                                                                                                    

/** Every square it can take them to, the best first: furthest from every enemy, or the nearest beside one. */
export function landings(e           , c           , feet        , beside            , walk = false)            {
  if (!c.position || (walk && givesAny(c, 'noReactions'))) return [];
  const occ = occupancy(e), cm = walk ? costMap(e.map, c.position, feet, c, occ, e.zones) : null;
  const ghost = { ...c }, reach = Math.ceil(feet / 5) + 1, here = room(e, c, c.position);
  const out                                  = [];
  for (let y = c.position.y - (beside ? e.map.height : reach); y <= c.position.y + (beside ? e.map.height : reach); y++) {
    for (let x = c.position.x - (beside ? e.map.width : reach); x <= c.position.x + (beside ? e.map.width : reach); x++) {
      if (x < 0 || y < 0 || x >= e.map.width || y >= e.map.height || (x === c.position.x && y === c.position.y)) continue;
      const at = { x, y };
      if (!canStopAt(e.map, at, c.footprint, occ, c.id)) continue;
      ghost.position = at;
      const far = creatureDistance(c, ghost, e.map), cell = idx(e.map, x, y);
      if (cm ? !(cm.cost[cell] <= feet) : !beside && far > feet) continue;
      if (beside && creatureDistance(ghost, beside, e.map) > 5) continue;
      if (!cm && !bodySees(e.map, c        , ghost        , e.objects)) continue;
      const worth = beside ? -far : Math.min(60, room(e, c, at)) - far / 100;
      out.push({ at, worth, better: Boolean(beside) || worth > here + 1, ...(cm ? { path: pathTo(e.map, cm, cell), cost: cm.cost[cell] } : {}) });
    }
  }
  return out.sort((a, b) => b.worth - a.worth);
}

/** Goes there: in one step from here to there, or on foot with nobody getting a swing. */
export function arrive(e           , c           , to         )       {
  const from = c.position ;
  if (to.path) {
    crossTo(e, c, to.at, to.path, to.cost , true);
    return;
  }
  c.position = to.at;
  say(e, c, 'move', `  ${c.name} steps from (${from.x}, ${from.y}) to (${to.at.x}, ${to.at.y}).`, { detail: { from, to: to.at, teleport: true, target: c.id } });
  letSlip(e, c);
  zonesEntered(e, c, from);
}

// ------------------------------------------------------------ onto somebody else

/** Who else an attack could go to: anybody near enough to whoever makes it, or to whom it missed, and never a friend of theirs. */
export function instead(e           , c           , dealer           , feet        , from           )                        {
  return living(e).filter(x => x !== dealer && x !== c && x.side !== c.side && x.position && creatureDistance(from, x, e.map) <= feet)
    .sort((a, b) => a.hp - b.hp)[0];
}

/** The chance that whoever attacks is made to go for somebody else. */
export const swayed = (c           , dealer           , save                       , dc        )         => saveFailChance(dealer, save, dc);

/** They save, or the attack is for somebody else. */
export function turnAside(e           , c           , dealer           , name        , save                       , dc        , roll            )          {
  const r = rollSave(e.rng, dealer, save, dc);
  tellAgain(e, dealer, r);
  say(e, c, 'note', `  ${dealer.name} ${r.success ? 'is not swayed' : 'is made to miss'} (${name}: ${r.automatic ? 'auto-fail' : r.roll.total} vs DC ${dc}).`, { roll: r.automatic ? undefined : r.roll, detail: { target: dealer.id, react: true } });
  if (!r.success) e.turned = { by: c.id, name, total: roll.total, natural: roll.kept[0] };
  return !r.success;
}

/** Once the miss is told, the same attack on whoever it was turned to. */
export function goesOn(e           , c           , dealer           , p                )       {
  const it = e.turned;
  delete e.turned;
  if (!it || !p || it.by !== c.id || dealer.hp <= 0) return;
  const t = living(e).filter(x => x !== dealer && x !== c && x.side === dealer.side && x.position && inRange(e, dealer, x, p).can).sort((a, b) => a.hp - b.hp)[0];
  if (!t) return;
  const hit = it.natural === 20 || (it.natural !== 1 && it.total >= effectiveAc(t, 'none'));
  say(e, c, 'note', `  It goes for ${t.name} instead, and ${hit ? 'hits' : 'misses'}.`, { detail: { target: t.id, react: true } });
  if (hit) hurt(e, c, t, it.name, p.damage.map(d => ({ count: d.count, die: d.die, bonus: d.bonus, type: d.type })));
}

/** A shot that went wide, turned with a Bonus Action onto somebody else near the first. */
export function ricochet(e           , c           , first           , p               )       {
  const it = c.traits?.find(x => x.ricochets && holds(c, x));
  if (!it || e.turn.id !== c.id || e.turn.bonusUsed || p.attackType !== 'ranged' || p.by || !p.kinds?.includes(it.ricochets .arm)) return;
  const t = living(e).filter(x => x !== first && x.side !== c.side && x.position && first.position && creatureDistance(first, x, e.map) <= it.ricochets .within && inRange(e, c, x, p).can)
    .sort((a, b) => a.hp - b.hp)[0];
  if (!t || !takes(e, c, it.name, true, `${c.name} misses ${first.name}`, `${it.name}: at ${t.name} instead (your Bonus Action)`, 'Turn it', t)) return;
  e.turn.bonusUsed = true;
  say(e, c, 'note', `  ${it.name}: it goes on to ${t.name}.`, { detail: { target: t.id } });
  strike(e, c, t, p, p.name ?? 'weapon');
}

// ------------------------------------------------------------ sent back, and put off

/** Harm of some sorts is dealt to whoever dealt it as well. */
export function sendBack(e           , c           , dealer                       )       {
  const it = e.mirrored;
  if (it?.on !== c.id) return;
  delete e.mirrored;
  if (!dealer || dealer.side === c.side || dealer.hp <= 0) return;
  // Once there and back, however many can do it.
  e.echoing = true;
  hurt(e, c, dealer, it.name, [{ count: 0, die: 1, bonus: it.amount, type: it.type }]);
  delete e.echoing;
}

/** At the end of their turn, what was put off comes due. */
export function comesDue(e           , c           )       {
  const n = c.deferred ?? 0;
  if (!n) return;
  c.deferred = 0;
  const it = c.traits?.find(x => x.defers);
  c.deferring = true;
  hurt(e, c, c, it?.name ?? 'Put off', [{ count: n, die: it?.defers .die ?? 6, bonus: 0, type: 'force' }]);
  delete c.deferring;
}
