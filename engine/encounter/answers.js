// A Reaction that answers something that has happened, with a blow or with a power (D137):
// an enemy starts its turn close by, comes into reach, strikes a friend or falls; a friend
// is hurt or goes down; they are brought to half themselves. reacts.ts is for the dice; this
// is for what comes once they have been read. What is done is either one attack or a power
// of the pack's own, so what a power can do, an answer can do.
import { previewAttack } from '../attack.js?v=mye1qhee';
import { armLength } from '../effects.js?v=mye1qhee';
import { canStopAt, creatureDistance, idx } from '../grid.js?v=mye1qhee';
import { spendCharm } from '../magic.js?v=mye1qhee';
import { holds, under } from '../traits.js?v=mye1qhee';
                                                
                                                                   
                                                 
import { strike } from './attacks.js?v=mye1qhee';
import { arrive, instead, landings } from './aside.js?v=mye1qhee';
import { bestCantrip } from './cantrips.js?v=mye1qhee';
import { purse, reaches, takes, takesTo } from './reacts.js?v=mye1qhee';
import { beyondHelp, living, say } from './shared.js?v=mye1qhee';
import { playPower } from './spellcasting.js?v=mye1qhee';
import { hurt } from './sure.js?v=mye1qhee';
import { attackOptions, canReachInMelee, inRange, occupancy } from './targeting.js?v=mye1qhee';
import { setOff } from './triggers.js?v=mye1qhee';

                                                          

/** Their best melee attack on this one from where they stand, of one sort of weapon if `arm` says so. */
export function bestBlow(e           , c           , t           , arm           )              {
  let best                                    = null;
  for (const p of c.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []))) {
    if (p.attackType === 'ranged' || (arm && !arm.some(k => p.kinds?.includes(k)))) continue;
    if (!canReachInMelee(c, t, armLength(c, p), e.map) || !inRange(e, c, t, p).can) continue;
    const o = previewAttack(c, t, p, attackOptions(e, c, t, p));
    if (o.expectedDamage > (best?.worth ?? 0)) best = { p, chance: o.hitChance, worth: o.expectedDamage };
  }
  return best;
}

                        
                                                        
               
                                                       
                  
                                       
                       
                                   
                     
                              
                  
 

/** Whom range and sight are measured to. */
const about = (c           , when      , it       )                        =>
  (when === 'allyHurt' || when === 'allyFalls' ? it.friend : when === 'bloodied' ? c : it.foe);

/** One creature's answers to it. At most one is taken, and whether one was. */
export function answers(e           , c           , when      , it       )          {
  if (!c.reacts || c.hp <= 0 || !c.position) return false;
  for (const r of c.reacts) if (r.when === when && answerWith(e, c, r, it)) return true;
  return false;
}

function answerWith(e           , c           , r       , it       )          {
  const { strike: blows, power, cantrip, regain, leap, onto } = r.does, whom = about(c, r.when, it);
  if (!(blows || power || cantrip || regain || leap || onto) || !whom || !(r.while ?? []).every(name => under(c, name))) return false;
  if (r.range !== undefined || r.sight ? !reaches(e, c, whom, r) : false) return false;
  if (r.melee && !it.melee) return false;
  const cost = purse(e, c, r);
  if (!cost) return false;

  if (regain) {
    const pool = Object.values(c.charms ?? {}).find(x => x.pool === regain.pool), back = pool && pool.left !== null ? Math.min(regain.count, pool.uses  - pool.left) : 0;
    if (back <= 0 || !takes(e, c, r.name, true, it.told, `${r.name}: ${back} ${regain.pool} back (${cost.left})`, 'Take it', whom)) return false;
    cost.pay();
    spendCharm(c, pool , -back);
    say(e, c, 'note', `${c.name} uses ${r.name}: ${back} ${regain.pool} back.`, { detail: { target: c.id, react: true } });
    return true;
  }

  if (cantrip) {
    // Whoever was hit, or the nearest enemy still standing.
    const foe = it.foe && it.foe.hp > 0 ? it.foe : another(e, c, it.foe, r), best = foe?.position ? bestCantrip(e, c, foe) : null;
    if (!best || !takes(e, c, r.name, true, it.told, `${r.name}: ${best.name} on ${foe .name} (${cost.left})`, `Cast ${best.name}`, foe )) return false;
    cost.pay();
    say(e, c, 'note', `${c.name} uses ${r.name}.`, { detail: { target: foe .id, react: true } });
    playPower(e, c, foe , best.name);
    return true;
  }

  if (onto) {
    const t = it.foe && it.blow && it.blow.attackType !== 'ranged' ? instead(e, c, it.foe, onto, c) : undefined;
    if (!t || !takes(e, c, r.name, true, it.told, `${r.name}: it hits ${t.name} (${cost.left})`, 'Redirect it', t)) return false;
    cost.pay();
    say(e, c, 'note', `${c.name} uses ${r.name}: the blow lands on ${t.name}.`, { detail: { target: t.id, react: true } });
    hurt(e, c, t, r.name, it.blow .damage.map(d => ({ count: d.count, die: d.die, bonus: d.bonus, type: d.type })));
    return true;
  }

  if (leap) {
    const foe = leap.to === 'foe' ? it.foe : undefined;
    if (leap.to === 'foe' && (!foe?.position || foe.hp <= 0)) return false;
    const close = foe && creatureDistance(c, foe, e.map) <= 5, stay = { at: c.position, better: true };
    // Somebody there already can stay where they are. Whoever is asked chooses the square.
    const spots = [...(close ? [stay] : []), ...landings(e, c, leap.feet, foe, leap.walk)];
    if (!spots.length) return false;
    const where = foe ? `beside ${foe.name}` : `up to ${leap.feet} ft`, cells = spots.map(s => idx(e.map, s.at.x, s.at.y));
    const to = takesTo(e, c, r.name, spots[0].better && (Boolean(foe) || c.hp * 2 <= c.maxHp), it.told, `${r.name}: ${leap.walk ? 'move' : 'step'} ${where}${foe ? ', and strike' : ''} (${cost.left})`, 'Go', it.foe ?? c, cells);
    if (to === null) return false;
    const spot = spots[cells.indexOf(to)];
    cost.pay();
    say(e, c, 'note', `${c.name} uses ${r.name}.`, { detail: { target: c.id, react: true } });
    if (spot !== stay) arrive(e, c, spot);
    const blow = foe && c.hp > 0 ? bestBlow(e, c, foe, r.arm) : null;
    if (blow) strike(e, c, foe , blow.p, blow.p.name ?? 'weapon');
    setOff(e, c, 'used', { used: r.name, other: it.foe });
    return true;
  }

  if (blows) {
    const foe = it.foe;
    if (!foe || foe.side === c.side || foe.hp <= 0 || !foe.position) return false;
    const blow = bestBlow(e, c, foe, r.arm);
    if (!blow || !takes(e, c, r.name, true, it.told, `${r.name}: ${blow.p.name ?? 'strike'}, ${Math.round(blow.chance * 100)}% (${cost.left})`, 'Strike back', foe)) return false;
    cost.pay();
    say(e, c, 'note', `${c.name} ${r.when === 'hurt' || r.when === 'dodged' ? 'strikes back' : 'strikes'} (${r.name}).`, { detail: { target: foe.id, react: true } });
    const hit = strike(e, c, foe, blow.p, blow.p.name ?? 'weapon');
    // Somebody whose Opportunity Attacks stop people does it with this one as well.
    if (hit && r.halts && foe.hp > 0 && e.turn.id === foe.id && c.traits?.some(t => t.halts && holds(c, t))) {
      e.turn.movementRemaining = 0;
      say(e, c, 'note', `  ${foe.name} is stopped and goes no further.`, { detail: { target: foe.id } });
    }
    setOff(e, c, 'used', { used: r.name, other: foe });
    return true;
  }

  const on = r.at === 'you' ? c : r.at === 'friend' ? it.friend : r.at === 'other' ? another(e, c, it.foe, r) : it.foe;
  if (!on?.position || (on.hp <= 0 && (on.side !== c.side || beyondHelp(on)))) return false;
  if (!takes(e, c, r.name, true, it.told, `${r.name}: ${power}${on === c ? '' : ` on ${on.name}`} (${cost.left})`, 'Do it', it.foe ?? whom)) return false;
  cost.pay();
  say(e, c, 'note', `${c.name} uses ${r.name}.`, { detail: { target: on.id, react: true } });
  playPower(e, c, on, power );
  setOff(e, c, 'used', { used: r.name, other: it.foe });
  return true;
}

/** The nearest other enemy in reach of it. */
const another = (e           , c           , but                       , r       )                        =>
  living(e).filter(x => x.side !== c.side && x !== but && x.position && reaches(e, c, x, r)).sort((a, b) => creatureDistance(c, a, e.map) - creatureDistance(c, b, e.map))[0];

/** Everybody on the other side from `foe` who has an answer to what it did. `friend` has a say of their own elsewhere. */
export function foesAnswer(e           , when      , foe           , told        , friend            )       {
  for (const c of living(e)) if (c.side !== foe.side && c !== friend && foe.hp > 0) answers(e, c, when, { told, foe, friend });
}

/** What follows from somebody being harmed, besides their own answer to it. */
export function harmAnswered(e           , t           , dealer                       , taken        )       {
  if (taken <= 0) return;
  const foe = dealer && dealer.side !== t.side && dealer.hp > 0 ? dealer : undefined;
  const friends = living(e).filter(c => c.side === t.side && c !== t);
  if (t.hp > 0) {
    if (t.hp * 2 <= t.maxHp && (t.hp + taken) * 2 > t.maxHp) {
      answers(e, t, 'bloodied', { told: `${t.name} is down to half`, foe });
      foesAnswer(e, 'foeBloodied', t, `${t.name} is down to half`);
    }
    for (const c of friends) answers(e, c, 'allyHurt', { told: `${foe?.name ?? 'Something'} deals ${taken} damage to ${t.name}`, foe, friend: t });
    return;
  }
  for (const c of friends) { if (t.hp > 0) break; answers(e, c, 'allyFalls', { told: `${t.name} goes down`, foe, friend: t }); }
  if (t.hp <= 0) for (const c of living(e)) if (c.side !== t.side) answers(e, c, 'foeFalls', { told: `${t.name} falls`, foe: t });
}

/** Saves made against something that would have taken hold, answered once the step is over and everybody has been told. */
export function lateAnswers(e           )       {
  const rose = e.rose ?? [];
  delete e.rose;
  for (const { who, item, power } of rose) {
    const c = e.combatants.find(x => x.id === who);
    if (!c || c.hp <= 0 || !c.position) continue;
    say(e, c, 'note', `${item}: ${power}.`, { detail: { target: c.id, trigger: item } });
    playPower(e, c, c, power);
  }
  const was = e.shrugged ?? [];
  delete e.shrugged;
  for (const { who, against } of was) {
    const foe = e.combatants.find(x => x.id === who);
    if (!foe || foe.hp <= 0) continue;
    for (const c of living(e)) {
      for (const r of c.reacts ?? []) if (r.when === 'shrugs' && (c.side !== foe.side || r.whose === 'anybody') && (!r.against || r.against.some(x => against.includes(x))) && answerWith(e, c, r, { told: `${foe.name} shakes it off`, foe })) break;
    }
  }
}

/**
 * Somebody coming into the reach of a weapon held ready for that. Each such blow falls at the first square
 * of the way where they could stand and it can reach. Returns the step they fell on, or -1.
 */
export function comersMet(e           , mover           , path         )         {
  const ready = living(e).filter(c => c.side !== mover.side && c.reacts?.some(r => r.when === 'foeNears'));
  if (!ready.length) return -1;
  const home = mover.position , occ = occupancy(e);
  try {
    for (const c of ready) {
      mover.position = home;
      const arm = c.reacts .find(r => r.when === 'foeNears') .arm;
      if (bestBlow(e, c, mover, arm)) continue;
      for (const [i, at] of path.entries()) {
        if (!canStopAt(e.map, at, mover.footprint, occ, mover.id)) continue;
        mover.position = at;
        if (!bestBlow(e, c, mover, arm)) continue;
        answers(e, c, 'foeNears', { told: `${mover.name} comes within reach of ${c.name}`, foe: mover });
        if (mover.hp <= 0) return i;
        break;
      }
    }
    mover.position = home;
    return -1;
  } finally { if (mover.hp > 0) mover.position = home; }
}
