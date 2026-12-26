/**
 * Procedural battle music (D60).
 *
 * Synthesised, not sampled. There is no audio file anywhere in this project and
 * there is not going to be one: the repo has no dependencies, the build ships
 * no binaries, and D25 forbids anything reaching the network at runtime. A few
 * oscillators and a scheduler cost nothing to ship and can react to the fight
 * in a way a looping track cannot.
 *
 * Three things govern the design.
 *
 * It must survive `render()`. The board destroys and rebuilds every cell and
 * token on every action, so anything parented to the DOM is thrown away
 * several times a second. The audio graph therefore lives here, in a module
 * singleton, and `render()` only ever tells it what mood the fight is in --
 * the same pattern `idle-driver.js` uses to keep animations alive.
 *
 * It must not autoplay. Browsers suspend an AudioContext created without a
 * user gesture, so nothing starts until the listener presses the button. A
 * suspended context is not an error and is not worth reporting.
 *
 * It must be scheduled ahead of time. `setTimeout` is not accurate enough to
 * place a note on a beat -- it drifts, and a throttled tab stops firing it
 * altogether. The standard fix, used here: a slow timer that wakes a few times
 * a second and books every note falling inside the next window directly on the
 * audio clock, which keeps running whatever the timer does.
 */
(() => {
  // ---------------------------------------------------------------- theory
  //
  // Everything is built from one scale, transposed. Minor and its modes carry
  // the fight; the party's victory is the one place a major third appears.
  const SCALES = {
    // Aeolian: the default, unresolved and patient.
    calm: [0, 2, 3, 5, 7, 8, 10],
    // Phrygian -- a flattened second, which is the sound of something wrong.
    tense: [0, 1, 3, 5, 7, 8, 10],
    // Locrian-ish: a diminished fifth, and nowhere to rest.
    dire: [0, 1, 3, 5, 6, 8, 10],
    victory: [0, 2, 4, 5, 7, 9, 11],
  };

  /**
   * One entry per mood. `root` is a MIDI note, `bpm` the pulse, `voices` which
   * layers play. Moods are data so that changing the score is editing this
   * table rather than editing the synthesiser.
   */
  const MOODS = {
    /*
     * Levels were measured at the destination, not guessed. The first pass had
     * `calm` reading louder than `battle` (-27.9 dBFS RMS against -37.9),
     * because a sustained drone is always sounding while an arpeggio is mostly
     * decay -- so the quiet moment was the loud one. The fight now carries more
     * of its weight in the layers that actually ring.
     */
    // Before the first blow: a drone and nothing else.
    calm: { scale: 'calm', root: 45, bpm: 64, drone: 0.09, pad: 0.05, arp: 0.0, pulse: 0.0 },
    // An ordinary fight.
    battle: { scale: 'tense', root: 45, bpm: 88, drone: 0.10, pad: 0.09, arp: 0.08, pulse: 0.10 },
    // Someone on the party side is badly hurt.
    pressed: { scale: 'tense', root: 43, bpm: 104, drone: 0.11, pad: 0.10, arp: 0.09, pulse: 0.13 },
    // Someone is down, or the last enemy is nearly dead. Either way, the end.
    dire: { scale: 'dire', root: 41, bpm: 116, drone: 0.12, pad: 0.11, arp: 0.10, pulse: 0.15 },
    victory: { scale: 'victory', root: 48, bpm: 96, drone: 0.08, pad: 0.12, arp: 0.09, pulse: 0.0 },
    defeat: { scale: 'dire', root: 38, bpm: 52, drone: 0.12, pad: 0.07, arp: 0.0, pulse: 0.0 },
  };

  const MOOD_NAMES = Object.keys(MOODS);

  const hz = midi => 440 * (2 ** ((midi - 69) / 12));

  // --------------------------------------------------------------- scheduler
  const LOOKAHEAD_MS = 120;   // how often the timer wakes
  const HORIZON_S = 0.45;     // how far ahead notes are booked

  let ctx = null;
  let master = null;
  let bus = null;            // everything musical goes through here
  let timer = null;
  let nextBeat = 0;          // audio-clock time of the next beat
  let beat = 0;              // beat counter, for deciding what plays when
  let mood = 'calm';
  let enabled = false;
  let volume = 0.55;
  /** Deterministic per-session wander, so the arpeggio is not the same bar twice. */
  let seed = (Date.now() & 0xffff) || 1;

  function rand() {
    // xorshift: small, fast, and does not need a library.
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return ((seed >>> 0) % 10000) / 10000;
  }

  const pick = arr => arr[Math.floor(rand() * arr.length) % arr.length];

  function ensureContext() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    master = ctx.createGain();
    master.gain.value = volume;

    // A gentle low-pass keeps the square and sawtooth voices from sounding
    // thin and electronic through laptop speakers.
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2600;
    tone.Q.value = 0.4;

    /*
     * Makeup gain, then a limiter.
     *
     * The per-voice gains in MOODS are deliberately small so that four layers
     * can sound at once without the sum running away, but the envelopes decay
     * fast enough that the mix never approaches those numbers: measured at the
     * destination it peaked at -16 dBFS with the volume at maximum, which is
     * inaudible background on laptop speakers.
     *
     * Rather than inflate every entry in the table and lose the balance
     * between them, the whole bus is lifted and a limiter catches the rare bar
     * where every layer happens to peak together. One compressor node costs
     * nothing and makes clipping impossible whatever the table says.
     */
    const makeup = ctx.createGain();
    makeup.gain.value = 3.0;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 3;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.18;

    bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(tone);
    tone.connect(makeup);
    makeup.connect(limiter);
    limiter.connect(master);
    master.connect(ctx.destination);
    return true;
  }

  /**
   * One note. Built, played and discarded -- an oscillator is single-use by
   * design, and the browser collects it once it has stopped.
   */
  function note(at, freq, dur, gain, type = 'triangle', detune = 0) {
    if (gain <= 0.0005) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = detune;

    const env = ctx.createGain();
    // A short attack and an exponential tail. Exponential because gain is
    // perceived logarithmically, and a linear fade sounds like it stops early.
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.06, dur * 0.3));
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);

    osc.connect(env);
    env.connect(bus);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  /** The percussive pulse: filtered noise, short enough to read as a hit. */
  function hit(at, gain) {
    if (gain <= 0.0005) return;
    const len = Math.floor(ctx.sampleRate * 0.12);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      // Decaying noise. The exponent shapes it into a drum rather than a hiss.
      data[i] = (Math.random() * 2 - 1) * ((1 - i / len) ** 3);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const band = ctx.createBiquadFilter();
    band.type = 'lowpass';
    band.frequency.value = 220;

    const env = ctx.createGain();
    env.gain.value = gain;

    src.connect(band);
    band.connect(env);
    env.connect(bus);
    src.start(at);
  }

  /** Book every beat that falls inside the next window. */
  function schedule() {
    if (!ctx || !enabled) return;
    const m = MOODS[mood] ?? MOODS.calm;
    const scale = SCALES[m.scale] ?? SCALES.calm;
    const spb = 60 / m.bpm;

    while (nextBeat < ctx.currentTime + HORIZON_S) {
      const at = Math.max(nextBeat, ctx.currentTime + 0.02);
      const bar = Math.floor(beat / 8);

      // The drone: one long low note every two bars, so it overlaps itself.
      if (beat % 16 === 0) {
        note(at, hz(m.root - 12), spb * 17, m.drone, 'sine');
        note(at, hz(m.root - 12), spb * 17, m.drone * 0.5, 'triangle', 6);
      }

      // The pad: a slow chord on the first beat of each bar, built from the
      // scale's first, third and fifth degrees so it stays inside the mode.
      if (beat % 8 === 0) {
        const shift = bar % 4 === 3 ? 3 : 0;   // a lift on the fourth bar
        for (const degree of [0, 2, 4]) {
          const step = scale[(degree + shift) % scale.length];
          const octave = 12 * Math.floor((degree + shift) / scale.length);
          note(at, hz(m.root + step + octave), spb * 7.5, m.pad, 'sawtooth', rand() * 8 - 4);
        }
      }

      // The arpeggio: eighth notes wandering up the scale, skipping some so it
      // does not sound like an exercise.
      if (m.arp > 0 && beat % 2 === 0 && rand() > 0.25) {
        const step = pick(scale);
        const octave = rand() > 0.6 ? 24 : 12;
        note(at, hz(m.root + step + octave), spb * 0.9, m.arp, 'triangle');
      }

      // The pulse: a heartbeat on the beat, doubled as the fight gets worse.
      if (m.pulse > 0) {
        if (beat % 4 === 0) hit(at, m.pulse);
        else if (m.pulse > 0.07 && beat % 4 === 2) hit(at, m.pulse * 0.5);
      }

      nextBeat += spb;
      beat++;
    }
  }

  function startClock() {
    if (timer) return;
    // Back to the top of the bar, always.
    //
    // The drone lands on beats divisible by sixteen and the pad on beats
    // divisible by eight, so resuming from wherever the counter stopped can
    // leave the listener in silence for most of a phrase -- measured at 3.5
    // seconds after one toggle, and up to about fourteen at the calm tempo.
    // Pressing play has to make a sound.
    beat = 0;
    nextBeat = ctx.currentTime + 0.1;
    timer = setInterval(schedule, LOOKAHEAD_MS);
    schedule();
  }

  function stopClock() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  // ------------------------------------------------------------------- api

  /**
   * Turn the music on. Must be called from a user gesture -- a click or a key
   * -- or the browser will create the context already suspended.
   */
  async function enable() {
    if (!ensureContext()) return false;
    enabled = true;
    try { await ctx.resume(); } catch { /* a suspended context is not an error */ }
    master.gain.setTargetAtTime(volume, ctx.currentTime, 0.4);
    startClock();
    return ctx.state === 'running';
  }

  function disable() {
    enabled = false;
    stopClock();
    if (!ctx) return;
    // Fade rather than cut: stopping a drone dead makes a click.
    master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.15);
  }

  const isOn = () => enabled;

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, v));
    if (ctx && enabled) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.2);
  }

  /**
   * Change what is playing. Cheap and idempotent: the scheduler reads `mood`
   * on its next wake, so this may be called on every render.
   */
  function setMood(next) {
    if (!MOOD_NAMES.includes(next) || next === mood) return;
    mood = next;
    // Re-align the bar so a mood change lands on a downbeat rather than
    // halfway through a phrase.
    beat = 0;
  }

  /**
   * Read the mood off the fight.
   *
   * Kept here rather than in `app.js` so that the rule -- what counts as dire,
   * what counts as merely pressed -- sits beside the table it selects from.
   * Takes the view the server already sends; computes nothing new.
   */
  function moodFor(v) {
    if (!v) return 'calm';
    if (v.over) return v.winner === 'party' ? 'victory' : 'defeat';

    const party = (v.combatants ?? []).filter(c => c.side === 'party');
    const foes = (v.combatants ?? []).filter(c => c.side === 'enemy' && c.hp > 0);
    if (!foes.length) return 'calm';

    const down = party.filter(c => c.hp <= 0).length;
    const bloodied = party.filter(c => c.hp > 0 && c.hp <= c.maxHp * 0.4).length;
    if (down > 0) return 'dire';
    if (bloodied > 0) return 'pressed';

    // The first round of a fight nobody has been hurt in is still approach.
    if ((v.round ?? 1) <= 1 && party.every(c => c.hp === c.maxHp)) return 'calm';
    return 'battle';
  }

  window.Music = {
    enable, disable, isOn, setMood, setVolume, moodFor, MOODS, SCALES,
  };
})();
