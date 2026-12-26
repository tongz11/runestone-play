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

export function averageDice({ count, die, bonus }            )         {
  return count * averageDie(die) + bonus;
}

const sum = (xs          )         => xs.reduce((a, b) => a + b, 0);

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

/**
 * A damage roll. `critical` doubles the number of dice, not the flat bonus,
 * which is the 5e rule and a common source of quiet bugs.
 */
export function rollDamage(
  rng     ,
  spec            ,
  modifiers             = [],
  critical = false,
)             {
  const count = critical ? spec.count * 2 : spec.count;
  const rolls           = [];
  for (let i = 0; i < count; i++) rolls.push(rng.roll(spec.die));

  const mods = spec.bonus ? [{ source: 'modifier', value: spec.bonus }, ...modifiers] : modifiers;
  const bonus = sum(mods.map(m => m.value));
  const total = sum(rolls) + bonus;

  return {
    notation: `${count}d${spec.die}${bonus ? ' ' + formatModifier(bonus) : ''}`,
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
