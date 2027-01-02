// Spells that leave something to do on later turns (D129, 2d): Call Lightning's next bolt,
// moving a Moonbeam, another swing of a Spiritual Weapon.
//
// The later use is written in effects.json under `again`, and becomes something cast like a
// spell which is none (an art), so aiming, odds, the computer's sums and the roll are the
// same code as any other. Whoever holds the spell has it lent to them by a boon
// (`Boon.lends`), so whatever ends the spell takes the button away with it.
                                                           
                                        
                                             
                                                           

const TIME = { action: 'action', bonus: 'bonus-action', free: 'free' }         ;

function laterUse(s     , a           )      {
  return {
    ...s, key: `${s.key}-again`, name: a.name, of: s.name, art: true, auto: true, classes: [],
    castingTime: TIME[a.cost], concentration: false, duration: 'instantaneous',
    ...(a.moves ? { moves: a.moves } : {}), ...(a.rams ? { rams: true } : {}), ...a.as,
  };
}

/** The spells with what the bundle has wrong put right, and every later use beside them. */
export function withLater(spells       , effects                             )                                                          {
  // A bundle taken from what is installed has the later uses in it already.
  effects = Object.fromEntries(Object.entries(effects).filter(([, fx]) => !fx.laterUse));
  const out = spells.map(s => (effects[s.name]?.reads ? { ...s, ...effects[s.name].reads } : s)), rules = { ...effects };
  const names = new Set(out.map(s => s.name.toLowerCase()));
  for (const [name, fx] of Object.entries(effects)) {
    const s = fx.again && out.find(x => x.name === name);
    if (!s) continue;
    if (names.has(fx.again .name.toLowerCase())) throw new Error(`effects.json: ${fx.again .name} is a spell already.`);
    out.push(laterUse(s, fx.again ));
    // A spell put on somebody only lends; one that does something at once does the same again.
    const { again, reads, worth, zone, to, card, ...same } = fx;
    rules[fx.again .name] = { ...(to ? {} : same), ...fx.again .rule, card: fx.again .card, laterUse: true }               ;
  }
  return { spells: out, effects: rules };
}

/** The boon that lends somebody this later use. */
export const lentBy = (c           , name        ) => c.boons?.find(b => b.lends?.name === name);

/** The names of everything lent to them just now. */
export const lentTo = (c           )           => (c.boons ?? []).flatMap(b => (b.lends ? [b.lends.name] : []));

/** What pays for a later use: nothing, with the numbers the spell was cast with. */
export const lentCharm = (s           , numbers                               , lent                            )        =>
  ({ item: s.name, left: null, uses: null, self: false, only: true, feature: true, ...numbers, lent });

/** Whether this is a second melee weapon beside the light one they attacked with, not one for two hands. */
export const otherHand = (c           , p               , first        )          => !p.unarmed && !p.magic && p.attackType !== 'ranged' && Boolean(p.damage.length) && !p.kinds?.includes('two-handed')
  && (p.name !== first || c.actions.flatMap(a => a.attacks ?? []).filter(x => x.name === first).length > 1);

/** Moving something along with yourself costs nothing: once a turn, and only after you have moved. */
export function notYet(s           , turn                                                                                                                   , c            )                {
  if (s.offhand && c && turn) {
    if (!turn.light) return 'after attacking with a light weapon';
    if (!c.actions.some(a => a.attacks?.some(p => otherHand(c, p, turn.light )))) return 'no other melee weapon for one hand';
  }
  if (s.strikeOf && turn && !(turn.flurry?.by === s.strikeOf && turn.flurry.left > 0)) {
    // The first of them pays for them all.
    const x = c?.strikes?.find(y => y.name === s.strikeOf), pool = x?.pool && Object.values(c .charms ?? {}).find(y => y.pool === x.pool);
    if (!x || turn.bonusUsed || (x.pool && !(pool && (pool.left ?? 0) >= (x.cost ?? 1)))) return `in place of a strike of ${s.strikeOf}`;
  }
  if (!(s.of || s.once) || s.castingTime !== 'free' || !turn) return null;
  if (turn.fired?.includes(`again/${s.name}`)) return 'once a turn';
  return turn.moved || s.once || !s.moves ? null : 'only after you move';
}
