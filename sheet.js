/**
 * The character sheet panel, shared by the combat view and the builder.
 *
 * One implementation because it is one thing: the same character, opened from
 * two places. The combat view passes what only the fight knows -- current hit
 * points, conditions, slots already spent -- and everything else comes from
 * `/api/sheet/:key`, computed by the same derivation that built the combatant.
 * A sheet therefore cannot disagree with the token standing on the board.
 *
 * The token inside it breathes, driven by the shared idle loop
 * (sim/ui/idle-driver.js) off the same profile the board uses.
 */
(() => {
  const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const ABILITY_NAMES = {
    str: 'Strength', dex: 'Dexterity', con: 'Constitution',
    int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
  };

  /** The sheet draws its token at this width; the height follows the art. */
  const TOKEN_WIDTH = 168;

  let root = null;
  /** The idle-driver key for whatever token is on screen, so it can be freed. */
  let trackedKey = null;

  const el = (tag, props = {}, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    for (const k of kids.flat()) if (k != null) node.append(k);
    return node;
  };

  const signed = n => (n >= 0 ? `+${n}` : String(n));

  // ------------------------------------------------------------- the token

  /**
   * A standalone sprite, sized to the panel rather than to a grid square.
   *
   * The board's sprites are laid out against `--cell`; here there is no grid,
   * so the frame is sized directly and the same CSS custom properties carry
   * the idle transform.
   */
  function tokenElement(token) {
    if (!token) return null;

    const cols = Math.max(...Object.values(token.states ?? { idle: { frames: 1 } }).map(s => s.frames));
    const rows = Object.keys(token.states ?? { idle: {} }).length;
    const aspect = (token.frameHeight || token.frameWidth) / token.frameWidth;
    const idle = token.states?.idle ?? { row: 0, frames: 1 };

    const sprite = el('div', { className: 'cs-sprite' });
    sprite.style.width = `${TOKEN_WIDTH}px`;
    sprite.style.height = `${Math.round(TOKEN_WIDTH * aspect)}px`;
    sprite.style.backgroundImage = `url("art/${token.file}")`;
    sprite.style.backgroundSize = `${TOKEN_WIDTH * cols}px ${TOKEN_WIDTH * rows * aspect}px`;
    sprite.style.backgroundPosition = `0px ${-(idle.row ?? 0) * TOKEN_WIDTH * aspect}px`;

    // Downscaling a 1024px sheet to 168px with nearest-neighbour throws away
    // pixels and can drop a one-pixel line outright, so it is resampled (D23).
    if (TOKEN_WIDTH < token.frameWidth) sprite.classList.add('smooth');
    return sprite;
  }

  // ------------------------------------------------------------- rendering

  function statBlock(sheet, live) {
    const hp = live?.hp != null ? `${live.hp}/${sheet.maxHp}` : String(sheet.maxHp);
    const cells = [
      ['AC', live?.ac ?? sheet.ac, sheet.acSource],
      ['Hit points', hp, sheet.hitDice],
      ['Speed', `${sheet.speed} ft.`, sheet.size],
      ['Initiative', signed(sheet.initiative), ''],
      ['Proficiency', signed(sheet.proficiencyBonus), ''],
      ['Passive Perception', sheet.passivePerception, ''],
    ];
    return el('div', { className: 'cs-stats' }, cells.map(([k, v, note]) =>
      el('div', { className: 'cs-stat' },
        el('div', { className: 'cs-stat-v', textContent: String(v) }),
        el('div', { className: 'cs-stat-k', textContent: k }),
        note ? el('div', { className: 'cs-stat-n', textContent: note }) : null)));
  }

  function abilityBlock(sheet) {
    return el('div', { className: 'cs-abilities' }, ABILITIES.map(a => {
      const proficient = sheet.saveProficiencies.includes(a);
      return el('div', { className: 'cs-ability' },
        el('div', { className: 'cs-ab-name', textContent: a.toUpperCase(), title: ABILITY_NAMES[a] }),
        el('div', { className: 'cs-ab-mod', textContent: signed(sheet.mods[a]) }),
        el('div', { className: 'cs-ab-score', textContent: String(sheet.abilities[a]) }),
        el('div', {
          className: `cs-ab-save${proficient ? ' proficient' : ''}`,
          title: proficient ? 'Proficient saving throw' : 'Saving throw',
          textContent: `save ${signed(sheet.saves[a])}`,
        }));
    }));
  }

  function skillBlock(sheet) {
    return el('div', { className: 'cs-skills' }, sheet.skills.map(s =>
      el('div', { className: `cs-skill${s.proficient ? ' proficient' : ''}` },
        el('span', { className: 'cs-skill-dot' }),
        el('span', { className: 'cs-skill-name', textContent: s.name }),
        el('span', { className: 'cs-skill-ab', textContent: s.ability.toUpperCase() }),
        el('span', { className: 'cs-skill-b', textContent: signed(s.bonus) }))));
  }

  function attackBlock(sheet) {
    if (!sheet.attacks?.length) return null;
    return el('div', { className: 'cs-list' }, sheet.attacks.map(a => {
      const dmg = a.damage
        .map(d => `${d.count}d${d.die}${d.bonus ? signed(d.bonus) : ''} ${d.type}`)
        .join(' + ');
      // A thrown weapon has both, and a sheet that showed only the reach
      // would hide the fact that a javelin can be thrown 30 feet at all.
      const parts = [];
      if (a.reach) parts.push(`reach ${a.reach} ft.`);
      if (a.range) parts.push(`range ${a.range}${a.longRange ? `/${a.longRange}` : ''} ft.`);
      const reach = parts.join(', ');
      return el('div', { className: 'cs-row' },
        el('span', { className: 'cs-row-name', textContent: a.name }),
        el('span', { className: 'cs-row-v', textContent: signed(a.toHit) }),
        el('span', { className: 'cs-row-d', textContent: `${dmg}${reach ? ` · ${reach}` : ''}` }));
    }));
  }

  /**
   * Spells, with slots shown as pips so spent ones read at a glance during a
   * fight. Outside a fight every slot is full, which is also the truth.
   */
  function spellBlock(sheet, live) {
    const sc = sheet.spellcasting;
    if (!sc) return null;

    const out = [el('div', { className: 'cs-spell-head' },
      el('span', { textContent: `${ABILITY_NAMES[sc.ability]} · save DC ${sc.saveDc} · attack ${signed(sc.attackBonus)}` }))];

    if (sc.slots?.length) {
      const pips = el('div', { className: 'cs-slots' });
      sc.slots.forEach((max, i) => {
        const left = live?.slots ? (live.slots[i] ?? max) : max;
        const row = el('div', { className: 'cs-slot-row' },
          el('span', { className: 'cs-slot-lvl', textContent: `L${i + 1}` }));
        for (let n = 0; n < max; n++) {
          row.append(el('span', { className: `cs-pip${n < left ? '' : ' spent'}` }));
        }
        pips.append(row);
      });
      out.push(pips);
    }

    const named = (label, list) => (list?.length
      ? el('div', { className: 'cs-spell-group' },
        el('div', { className: 'cs-spell-label', textContent: label }),
        el('div', { className: 'cs-chips' }, list.map(n => el('span', { className: 'cs-chip', textContent: n }))))
      : null);

    out.push(named('Cantrips', sc.cantrips));
    out.push(named('Prepared', sc.prepared));
    return el('div', {}, out.filter(Boolean));
  }

  function section(title, body) {
    return body ? el('section', { className: 'cs-section' },
      el('h3', { textContent: title }), body) : null;
  }

  /**
   * Start the token breathing once it is in the document, so the driver can
   * measure it and work out the display gain.
   *
   * The engine arrives as a deferred module, so a panel opened in the first
   * moments after load has to wait for it rather than silently ending up
   * still.
   */
  function startIdle(sprite, trackKey, tokenId, token) {
    if (!sprite) return;
    const begin = () => {
      if (!sprite.isConnected || !window.IdleDriver) return;
      if (!window.Idle) {
        window.addEventListener('idle-ready', begin, { once: true });
        return;
      }
      window.IdleDriver.track(trackKey, sprite, window.IdleDriver.metaFor(tokenId, token), {
        // Always idle: nothing on a panel is walking or swinging.
        isIdle: () => true,
        // A higher floor than the board's 4.5px. A token on the grid is one of
        // a dozen things moving and wants to stay calm; here it is a portrait
        // the size of a playing card and the motion is the point. At the
        // board's floor a heavy profile came to 2.8px of travel on a 252px
        // figure, which is a twitch rather than a breath.
        minTravelPx: 7,
        drawnHeight: sprite.getBoundingClientRect().height,
      });
    };
    queueMicrotask(begin);
    trackedKey = trackKey;
  }

  // -------------------------------------------------------- monster blocks

  const titleCase = s => String(s ?? '').replace(/\b[a-z]/g, m => m.toUpperCase());

  /**
   * Casing is done here rather than with `text-transform: capitalize`, which
   * capitalises every word and turns "30 ft." into "30 Ft.".
   */
  const cap = s => String(s ?? '').replace(/^[a-z]/, m => m.toUpperCase());

  /** "Walk 30 ft., Fly 80 ft." — the whole speed line, not just walking. */
  const speedLine = speed => Object.entries(speed ?? {})
    .map(([mode, feet]) => `${cap(mode)} ${feet} ft.`)
    .join(', ') || '—';

  const sensesLine = senses => {
    const parts = Object.entries(senses ?? {})
      .filter(([k]) => k !== 'passivePerception')
      .map(([k, v]) => `${cap(k)} ${v} ft.`);
    if (senses?.passivePerception != null) parts.push(`passive Perception ${senses.passivePerception}`);
    return parts.join(', ') || '—';
  };




  /**
   * A creature, in the book's own layout.
   *
   * This deliberately does not look like the character sheet beside it. A
   * stat block is a printed form with a shape people already read fluently --
   * one narrow column, tapered rules between its bands, small caps, serif --
   * and matching the compendium means the same creature looks the same
   * wherever it is met (D49).
   */
  function renderStatBlock(block, live) {
    const panel = el('div', {
      className: 'cs-panel cs-statblock',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': `${block.name}, stat block`,
    });

    const close = el('button', { className: 'cs-close', type: 'button', title: 'Close (Esc)', textContent: '×' });
    close.onclick = hide;
    panel.append(close);

    const rule = () => el('div', { className: 'cs-sb-rule' });
    /** The book's bold-label line: **AC** 15 (natural armor). */
    const sbLine = (label, value) => (value == null || value === '' || value === '—'
      ? null
      : el('p', { className: 'cs-sb-line' },
        el('b', { textContent: `${label} ` }),
        String(value)));

    // Art sits at the top of the block, where the compendium puts it.
    const sprite = tokenElement(block.token);
    if (sprite) {
      panel.append(el('div', { className: 'cs-sb-art' },
        sprite, el('div', { className: 'cs-plinth' })));
    }

    panel.append(
      el('div', { className: 'cs-sb-source', textContent: `SRD 5.2.1 · ${cap(block.aiProfile)} AI` }),
      el('h2', { className: 'cs-sb-name', textContent: block.name }),
      el('div', {
        className: 'cs-sb-kind',
        textContent: [
          `${cap(block.size)} ${block.type}${block.subtype ? ` (${block.subtype})` : ''}`,
          block.alignment,
        ].filter(Boolean).join(', '),
      }),
    );

    // Fight-only state, kept visually apart from the printed block so it is
    // never mistaken for part of the creature.
    const chips = [
      ...(live?.conditions ?? []).map(c => el('span', { className: 'cs-cond', textContent: c })),
      live?.legendaryResistances
        ? el('span', {
          className: 'cs-cond legendary',
          textContent: `${live.legendaryResistances} legendary resistances left`,
        })
        : null,
    ].filter(Boolean);
    if (chips.length) panel.append(el('div', { className: 'cs-sb-live' }, chips));

    const hp = live?.hp != null ? `${live.hp}/${block.hp}` : String(block.hp);
    panel.append(
      rule(),
      sbLine('AC', `${live?.ac ?? block.ac}${block.acDetail ? ` (${block.acDetail})` : ''}`),
      sbLine('HP', `${hp}${block.hitDice ? ` (${block.hitDice})` : ''}`),
      sbLine('Speed', speedLine(block.speed)),
      sbLine('Initiative', signed(block.initiative)),
      rule(),
      abilityTable(block),
      rule(),
    );

    const skills = Object.entries(block.skills ?? {})
      .map(([k, v]) => `${titleCase(k.replace(/-/g, ' '))} ${signed(v)}`).join(', ');
    const d = block.defenses ?? {};

    panel.append(...[
      sbLine('Skills', skills),
      sbLine('Resistances', d.resistances?.map(cap).join(', ')),
      sbLine('Immunities', [d.immunities?.map(cap).join(', '), d.conditionImmunities?.map(cap).join(', ')]
        .filter(Boolean).join('; ')),
      sbLine('Vulnerabilities', d.vulnerabilities?.map(cap).join(', ')),
      sbLine('Senses', sensesLine(block.senses)),
      sbLine('Languages', block.languages?.map(titleCase).join(', ') || '—'),
      sbLine('CR', `${block.crText}${block.xp ? ` (${block.xp.toLocaleString()} XP)` : ''}`
        + ` · PB ${signed(block.proficiencyBonus)}`),
    ].filter(Boolean));

    if (block.traits.length) {
      panel.append(el('h3', { className: 'cs-sb-section', textContent: 'Traits' }));
      panel.append(...block.traits.map(t => entry(t.name, t.text, t.uses, true)));
    }

    for (const [type, label] of [
      ['action', 'Actions'],
      ['bonus_action', 'Bonus Actions'],
      ['reaction', 'Reactions'],
      ['legendary', 'Legendary Actions'],
    ]) {
      const list = block.actions.filter(a => a.type === type);
      if (!list.length) continue;
      panel.append(el('h3', { className: 'cs-sb-section', textContent: label }));
      panel.append(...list.map(a => entry(a.name, a.text, a.uses, a.executable)));
    }

    startIdle(sprite, `statblock:${block.key}`, block.key, block.token);
    return panel;
  }

  /** The six abilities as the book's table: score, modifier, save. */
  function abilityTable(block) {
    const head = el('tr', {},
      el('th', { textContent: '' }),
      el('th', { textContent: 'Score' }),
      el('th', { textContent: 'Mod' }),
      el('th', { textContent: 'Save' }));

    const rows = ABILITIES.map(a => {
      const proficient = (block.saveProficiencies ?? []).includes(a);
      return el('tr', {},
        el('td', { textContent: a.toUpperCase(), title: ABILITY_NAMES[a] }),
        el('td', { textContent: String(block.abilities[a]) }),
        el('td', { textContent: signed(block.mods[a]) }),
        el('td', {
          className: proficient ? 'prof' : '',
          textContent: signed(block.saves[a]),
          title: proficient ? 'Proficient saving throw' : '',
        }));
    });

    return el('table', { className: 'cs-sb-abilities' },
      el('thead', {}, head),
      el('tbody', {}, rows));
  }

  /**
   * One trait or action: an italic bold name, then its printed text.
   *
   * An action this build cannot execute keeps its text and gains a flag.
   * Dropping it would misrepresent the creature; leaving it unmarked would
   * misrepresent the fight (D9).
   */
  function entry(name, text, uses, executable) {
    return el('p', { className: `cs-sb-entry${executable ? '' : ' cs-unimplemented'}` },
      el('span', { className: 'cs-sb-entry-name', textContent: `${name}.` }),
      uses ? el('span', { className: 'cs-entry-uses', textContent: ` (${uses})` }) : null,
      executable ? null : el('span', {
        className: 'cs-flag',
        textContent: 'not implemented',
        title: 'This build cannot execute this action; it is in the stat block but will not be used.',
      }),
      ` ${text}`);
  }

  // ------------------------------------------------------------ the panel

  function render(sheet, live) {
    const panel = el('div', { className: 'cs-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${sheet.name}, character sheet` });

    const close = el('button', { className: 'cs-close', type: 'button', title: 'Close (Esc)', textContent: '×' });
    close.onclick = hide;

    panel.append(el('header', { className: 'cs-head' },
      el('div', {},
        el('div', { className: 'cs-name', textContent: sheet.name }),
        el('div', {
          className: 'cs-sub',
          textContent: [
            `Level ${sheet.level}`,
            sheet.species,
            sheet.subclass ? `${sheet.subclass} ${sheet.class}` : sheet.class,
            sheet.background,
          ].filter(Boolean).join(' · '),
        })),
      close));

    const body = el('div', { className: 'cs-body' });

    const left = el('div', { className: 'cs-left' });
    const sprite = tokenElement(sheet.token);
    if (sprite) {
      // The plinth gives the figure somewhere to stand, so the idle rise reads
      // as breathing rather than as drifting in a void.
      left.append(el('div', { className: 'cs-token' }, sprite, el('div', { className: 'cs-plinth' })));
    }
    left.append(statBlock(sheet, live));

    if (live?.conditions?.length) {
      left.append(el('div', { className: 'cs-conditions' },
        live.conditions.map(c => el('span', { className: 'cs-cond', textContent: c }))));
    }

    const right = el('div', { className: 'cs-right' });
    // Filtered, because `append` turns a null into the literal text "null" --
    // which is exactly what a non-caster's missing Spellcasting section did.
    right.append(...[
      section('Abilities and saves', abilityBlock(sheet)),
      section('Skills', skillBlock(sheet)),
      section('Attacks', attackBlock(sheet)),
      section('Spellcasting', spellBlock(sheet, live)),
    ].filter(Boolean));

    body.append(left, right);
    panel.append(body);

    startIdle(sprite, `sheet:${sheet.key}`, sheet.key, sheet.token);
    return panel;
  }

  function hide() {
    if (!root) return;
    if (trackedKey) window.IdleDriver?.untrack(trackedKey);
    root.remove();
    root = null;
    trackedKey = null;
    document.removeEventListener('keydown', onKey);
  }

  const onKey = e => { if (e.key === 'Escape') hide(); };

  /** The modal shell, identical whichever kind of panel goes inside it. */
  function show(panel) {
    root = el('div', { className: 'cs-backdrop' });
    root.onclick = e => { if (e.target === root) hide(); };
    root.append(panel);
    document.body.append(root);
    document.addEventListener('keydown', onKey);
    root.querySelector('.cs-close')?.focus();
  }

  /** Fetch, reporting a failure to the console rather than opening blank. */
  async function load(url) {
    const res = await window.apiFetch(url);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
    return data;
  }

  /**
   * Open the sheet for a party character.
   *
   * `live` is optional and carries only what the encounter knows: `hp`, `ac`,
   * `conditions` and `slots`. Anything absent falls back to the character as
   * written, which is what the builder wants.
   */
  async function open(key, live = null) {
    hide();
    try {
      show(render(await load(`/api/sheet/${encodeURIComponent(key)}`), live));
    } catch (err) {
      console.warn('character sheet:', err.message);
    }
  }

  /**
   * Open a monster's stat block, from the simulator's own bundle.
   *
   * `live` carries the same fight-only facts a character's does, plus
   * `legendaryResistances` — the one resource a legendary creature spends
   * that nothing else on the block would show.
   */
  async function openMonster(key, live = null) {
    hide();
    try {
      show(renderStatBlock(await load(`/api/statblock/${encodeURIComponent(key)}`), live));
    } catch (err) {
      console.warn('stat block:', err.message);
    }
  }

  window.CharacterSheet = { open, openMonster, close: hide, isOpen: () => !!root };
})();
