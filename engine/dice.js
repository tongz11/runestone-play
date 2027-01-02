// The dice service (§8.1). Every roll returns a structured result so the combat
// log can show its components (D3), and nothing else in the engine is allowed
// to call Math.random -- all randomness arrives through an Rng (D15).
                                    
                                                                 

const NOTATION = /^\s*(\d*)d(\d+)\s*(?:([+-])\s*(\d+))?\s*$/i;

                             
                                            
                                                                                                                                        
                                                       
                                                                                       
                  
                                          
                 
 

/** "2d6+3" -> { count: 2, die: 6, bonus: 3 }. Also accepts "d20" and "8d6". */
export function parseDice(notation        )             {
  const m = NOTATION.exec(notation);
  if (!m) throw new SyntaxError(`unrecognised dice notation: ${JSON.stringify(notation)}`);
  return {
    count: m[1] ? Number(m[1]) : 1,
    die: Number(m[2]),
    bonus: m[4] ? (m[3] === '-' ? -Number(m[4]) : Number(m[4])) : 0,
  };
}

export function formatModifier(n        )         {
  return n < 0 ? `- ${Math.abs(n)}` : `+ ${n}`;
}

/** Mean of a single die, used for expected-value maths without rolling. */
export const averageDie = (die        )         => (die + 1) / 2;

export function averageDice(d            )         {
  const most = d.rerolls && !(d.rerolls.once && d.rerolls.used) ? d.rerolls.most : 0;
  return (most || d.bursts ? thrownAgain(d.count, d.die, most, d.bursts ?? 0) : d.count * averageDie(d.die)) + d.bonus;
}

/** How likely each number of `n` dice is to come up a way that one does with chance `p`. */
const spread = (n        , p        )           => {
  let out = [1];
  for (let i = 0; i < n; i++) out = [...out, 0].map((x, k) => x * (1 - p) + (k ? out[k - 1] * p : 0));
  return out;
};
const worked = new Map                ();

/** The mean of dice whose lowest are thrown again and whose highest add more, exactly, so that a card and the roll agree. */
function thrownAgain(count        , die        , most        , bursts        )         {
  const key = [count, die, most, bursts].join();
  const known = worked.get(key);
  if (known !== undefined) return known;
  const mean = averageDie(die), low = Math.floor(die / 2);
  // Dice added by so many highest ones, when so many more may be.
  const added = (open        , left        )         => (!open || !left ? 0 : 1 + added(open, left - 1) / die + added(open - 1, left - 1) * (1 - 1 / die));
  let out = count * mean;
  spread(count, low / die).forEach((chance, k) => {
    const again = Math.min(most, k);
    // What the lowest of k low dice show, each worked out as the chance of showing at least so much.
    for (let i = 1; i <= again; i++) {
      let shows = 0;
      for (let x = 1; x <= low; x++) shows += sum(spread(k, (x - 1) / low).slice(0, i));
      out += chance * (mean - shows);
    }
    if (!bursts) return;
    const high = spread(count - k, 1 / (die - low)), new8 = spread(again, 1 / die);
    high.forEach((p, a) => new8.forEach((q, b) => { out += chance * p * q * added(a + b, bursts) * mean; }));
  });
  worked.set(key, out);
  return out;
}

const sum = (xs          )         => xs.reduce((a, b) => a + b, 0);

/** The mean of the better of two throws of the same dice, none of which counts for less than `least` (Savage Attacker). */
export function bestOfTwo(count        , die        , least = 1)         {
  const key = ['two', count, die, least].join(), known = worked.get(key);
  if (known !== undefined) return known;
  let odds = [1];
  for (let i = 0; i < count; i++) {
    const next = new Array(odds.length + die).fill(0);
    odds.forEach((p, n) => { for (let x = 1; x <= die; x++) next[n + Math.max(least, x)] += p / die; });
    odds = next;
  }
  // Each total counts as often as the better throw is exactly that.
  let below = 0, out = 0;
  odds.forEach((p, n) => { out += n * ((below + p) ** 2 - below ** 2); below += p; });
  worked.set(key, out);
  return out;
}

/**
 * Advantage and disadvantage do not stack, and one of each cancels out
 * (2024 rules). Collapse however many sources into a single mode.
 */
export function resolveMode(advantage         , disadvantage         )           {
  if (advantage === disadvantage) return 'normal';
  return advantage ? 'advantage' : 'disadvantage';
}

/**
 * A d20 test: attack roll, saving throw or ability check.
 * Natural 20 and natural 1 are reported but not interpreted here -- whether a
 * 20 means a critical hit is the caller's business.
 */
export function rollD20(
  rng     ,
  modifiers             = [],
  mode           = 'normal',
)             {
  const rolls = mode === 'normal' ? [rng.roll(20)] : [rng.roll(20), rng.roll(20)];
  const natural = mode === 'advantage' ? Math.max(...rolls)
    : mode === 'disadvantage' ? Math.min(...rolls)
      : rolls[0];

  const bonus = sum(modifiers.map(m => m.value));
  return {
    notation: modifiers.length ? `1d20 ${formatModifier(bonus)}` : '1d20',
    rolls,
    kept: [natural],
    modifiers,
    total: natural + bonus,
    mode,
    critical: natural === 20,
    fumble: natural === 1,
  };
}

/** A roll whose d20 was rolled long before (D137): that number, whatever else would have been thrown. */
export const foreseen = (modifiers            , natural        )             => {
  const bonus = sum(modifiers.map(m => m.value));
  return { notation: `foretold ${formatModifier(bonus)}`, rolls: [natural], kept: [natural], modifiers, total: natural + bonus, mode: 'normal', critical: natural === 20, fumble: natural === 1 };
};

/** A Halfling's Luck: a 1 on the d20 is thrown again, once, and the new one counts. */
export const lucky = (rng     , c                                 , r            )             => (c.features?.lucky && r.rolls.includes(1) ? rethrow(rng, r) : r);
/** What that adds to the odds, where one die alone would do it this often. */
export const luckOdds = (c                                 , once        , mode          )         => (c.features?.lucky ? once * (mode === 'advantage' ? Math.max(0, 19 - 20 * once) / 200 + 1 / 400 : mode === 'disadvantage' ? once / 10 : 1 / 20) : 0);

/** The same roll with its worst d20 thrown again, and the new one kept whatever it is: Heroic Inspiration (D128). */
export function rethrow(rng     , was            )             {
  const rolls = [...was.rolls], low = rolls.indexOf(Math.min(...rolls));
  rolls[low] = rng.roll(20);
  const natural = was.mode === 'advantage' ? Math.max(...rolls) : Math.min(...rolls);
  return { ...was, rolls, kept: [natural], total: was.total - was.kept[0] + natural, critical: natural === 20, fumble: natural === 1 };
}

/**
 * A damage roll. `critical` doubles the number of dice, not the flat bonus,
 * which is the 5e rule and a common source of quiet bugs.
 */
export function rollDamage(
  rng     ,
  spec            ,
  modifiers             = [],
  critical = false,
  /** No die counts for less than this: Great Weapon Fighting. */
  least = 1,
)             {
  const count = critical ? spec.count * 2 : spec.count;
  least = Math.max(least, spec.least ?? 1);
  const rolls           = [];
  for (let i = 0; i < count; i++) rolls.push(Math.max(least, rng.roll(spec.die)));
  const again = spec.rerolls;
  if (again && !(again.once && again.used)) {
    const low = rolls.map((_, i) => i).filter(i => rolls[i] < averageDie(spec.die)).sort((a, b) => rolls[a] - rolls[b]).slice(0, again.most);
    for (const i of low) rolls[i] = Math.max(least, rng.roll(spec.die));
    if (low.length) again.used = true;
  }
  let open = spec.bursts ? rolls.filter(n => n === spec.die).length : 0;
  for (let left = spec.bursts ?? 0; open > 0 && left > 0; left--) {
    const n = rng.roll(spec.die);
    rolls.push(n);
    if (n !== spec.die) open--;
  }

  const mods = spec.bonus ? [{ source: 'modifier', value: spec.bonus }, ...modifiers] : modifiers;
  const bonus = sum(mods.map(m => m.value));
  const total = sum(rolls) + bonus;

  return {
    notation: `${rolls.length}d${spec.die}${bonus ? ' ' + formatModifier(bonus) : ''}`,
    rolls,
    kept: rolls,
    modifiers: mods,
    // Damage is never negative, however grim the modifiers.
    total: Math.max(0, total),
    mode: 'normal',
  };
}

/** Roll arbitrary notation, e.g. hit dice or a healing spell. */
export function roll(rng     , notation        , modifiers             = [])             {
  return rollDamage(rng, parseDice(notation), modifiers, false);
}
