// Changing places in the Initiative order (Alert, D129): "immediately after you
// roll Initiative, you can swap your Initiative with the Initiative of one willing
// ally in the same combat", unless either of them is Incapacitated.
//
// It is asked before anybody acts, and the first thing anybody does closes it.
import * as C from '../conditions.js?v=mye1qhee';
                                                                   
                                             
import { byId, freshTurn, say } from './shared.js?v=mye1qhee';
import { keepBehind } from './called.js?v=mye1qhee';

/** Who somebody could change places with. */
export const tradesWith = (e           , c           )              => (!C.canAct(c) ? []
  : e.combatants.filter(x => x.id !== c.id && x.side === c.side && !x.called && x.hp > 0 && C.canAct(x) && x.initiative !== c.initiative));

/** Only the player's side is asked. Nobody the computer leads has the feat. */
export function mayTrade(e           )       {
  const can = e.combatants.filter(c => c.side === 'party' && c.features?.trades && tradesWith(e, c).length).map(c => c.id);
  if (can.length) e.trades = can;
}

export function trade(e           , intent                                    )             {
  const before = e.log.length, me = e.trades?.includes(String(intent.who)) ? byId(e, intent.who ) : undefined;
  const other = me && tradesWith(e, me).find(x => x.id === intent.withId);
  // Left as it is: one of them, or everybody when nobody is named.
  e.trades = intent.who === undefined ? [] : (e.trades ?? []).filter(id => id !== intent.who);
  if (!e.trades.length) delete e.trades;
  if (!me || !other) return [];
  const [i, j] = [e.order.indexOf(me.id), e.order.indexOf(other.id)];
  [e.order[i], e.order[j]] = [other.id, me.id];
  [me.initiative, other.initiative] = [other.initiative, me.initiative];
  say(e, me, 'initiative', `${me.name} changes places with ${other.name}: ${me.initiative} and ${other.initiative}.`);
  keepBehind(e);
  const first = byId(e, e.order[e.turnIndex = 0]);
  if (first.id !== e.turn.id) {
    e.turn = freshTurn(first, 0, e.zones, e.map);
    say(e, first, 'turn', `Round 1 — ${first.name}'s turn.`);
  }
  return e.log.slice(before);
}
