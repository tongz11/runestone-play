// Seeded random number generation.
//
// D15: the same seed and the same inputs must yield the same decisions, or the
// test suite and the deferred Monte Carlo balance mode are both worthless.
// Streams are forked by name so that the AI drawing a random number can never
// shift what the engine rolls next -- a player re-rolling must not change enemy
// behaviour.

/** Deterministic 32-bit PRNG (mulberry32). Small, fast, good enough for dice. */
export class Rng {
  #state        ;
           seed        ;
           name        ;

  constructor(seed        , name = 'root') {
    this.seed = seed >>> 0;
    this.name = name;
    this.#state = this.seed;
  }

  /** Next float in [0, 1). */
  next()         {
    this.#state = (this.#state + 0x6d2b79f5) >>> 0;
    let t = this.#state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform integer in [1, sides]. */
  roll(sides        )         {
    if (!Number.isInteger(sides) || sides < 1) {
      throw new RangeError(`die must have a positive integer number of sides, got ${sides}`);
    }
    return 1 + Math.floor(this.next() * sides);
  }

  /**
   * A derived, independent stream. Deterministic in both the parent seed and
   * the label, so `fork('ai')` on seed 42 is always the same stream.
   */
  fork(label        )      {
    let h = 0x811c9dc5;
    for (let i = 0; i < label.length; i++) {
      h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
    }
    return new Rng((this.seed ^ h) >>> 0, `${this.name}/${label}`);
  }

  /** Snapshot for save/replay; restore with `restore()`. */
  save()         { return this.#state; }
  restore(state        )       { this.#state = state >>> 0; }
}
