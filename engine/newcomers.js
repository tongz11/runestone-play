// Which classes the strangers at the bar are drawn from (D129). Who is there is worked
// out from the seed and not stored, so a new class in the game would change everybody at
// the bar of a campaign already under way. A save says which classes it knew, and goes on
// drawing from those until the party has been out again.
import { hireClasses } from './classes.js?v=my7rbcfw';
                                                    

/** Before saves said anything, and in the ones that only said that there were more. */
const FIRST = ['Fighter', 'Cleric', 'Rogue', 'Wizard'], SECOND = [...FIRST, 'Bard'];

                                                                           

/** A save just read: if there are classes it did not know, its bar stays as it was for now. */
export function knowsMore(raw       )       {
  const waiting = raw.newcomers === undefined || raw.sorties < raw.newcomers;
  const drawn = waiting ? raw.among ?? FIRST : raw.classes ?? SECOND, all = hireClasses();
  if (drawn.join() !== all.join()) { raw.among = drawn; raw.newcomers = raw.sorties + 1; }
  raw.classes = all;
}

/** The classes a stranger can be now, or undefined for every one there is. */
export function strangersAre(c       )                       {
  if (c.newcomers !== undefined && c.sorties >= c.newcomers) return undefined;
  const all = hireClasses();
  return (c.among ?? FIRST).filter(x => all.includes(x));
}
