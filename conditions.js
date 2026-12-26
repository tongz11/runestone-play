/**
 * Condition badges on a token (D57).
 *
 * The board already knew every condition a creature was under and said so only
 * in a tooltip, which meant the single most decision-relevant fact on the
 * screen -- this one is Prone, that one is Restrained -- was invisible until
 * you went looking for it.
 *
 * Drawn as glyphs rather than words because a token is one square wide: at the
 * default zoom that is 64 pixels, which holds four small marks and not one
 * legible label. Each carries its name in a `title`, so the words are still a
 * hover away.
 *
 * The glyphs are inline SVG paths rather than emoji. Emoji render differently
 * on every platform, cannot be recoloured to match a theme, and several of the
 * obvious choices are not in the standard set at all.
 */
(() => {
  const NS = 'http://www.w3.org/2000/svg';

  /*
   * One entry per condition the engine can apply. `d` is drawn in a 24x24 box.
   *
   * `bad` marks the ones that are bad for whoever carries them, which is all of
   * them except Invisible -- an invisible creature is usually pleased about it,
   * and colouring it like a wound would read as the opposite of what it means.
   */
  const GLYPHS = {
    blinded: {
      label: 'Blinded', bad: true,
      d: 'M2 12c3-5 6.5-7.5 10-7.5S19 7 22 12c-3 5-6.5 7.5-10 7.5S5 17 2 12z M12 9a3 3 0 100 6 3 3 0 000-6z M4 20L20 4',
    },
    charmed: {
      label: 'Charmed', bad: true,
      d: 'M12 20s-7-4.6-7-9.3A3.7 3.7 0 0112 8a3.7 3.7 0 017 2.7c0 4.7-7 9.3-7 9.3z',
    },
    deafened: {
      label: 'Deafened', bad: true,
      d: 'M4 10h3l4-3.5v11L7 14H4v-4z M4 20L20 4',
    },
    exhaustion: {
      label: 'Exhaustion', bad: true,
      d: 'M6 5h12 M6 19h12 M8 5c0 4 8 6 8 7s-8 3-8 7 M16 5c0 4-8 6-8 7s8 3 8 7',
    },
    frightened: {
      label: 'Frightened', bad: true,
      d: 'M12 3l9 16H3l9-16z M12 9v5 M12 16v.8',
    },
    grappled: {
      label: 'Grappled', bad: true,
      d: 'M10 5v14 M14 5v14 M2 12h6 M16 12h6 M5 9l-3 3 3 3 M19 9l3 3-3 3',
    },
    incapacitated: {
      label: 'Incapacitated', bad: true,
      d: 'M12 3a9 9 0 100 18 9 9 0 000-18z M6 6l12 12',
    },
    invisible: {
      label: 'Invisible', bad: false,
      d: 'M3 12c3-5 6-7 9-7s6 2 9 7c-3 5-6 7-9 7s-6-2-9-7z M7 12h2 M15 12h2 M11 12h2',
    },
    paralyzed: {
      label: 'Paralyzed', bad: true,
      d: 'M13 2L5 13h5l-1 9 8-11h-5l1-9z',
    },
    petrified: {
      label: 'Petrified', bad: true,
      d: 'M5 10l4-6h6l4 6-4 9H9l-4-9z M9 4l2 7-2 3 3 5 M13 11h6',
    },
    poisoned: {
      label: 'Poisoned', bad: true,
      d: 'M9 3h6v3l3 6v6a3 3 0 01-3 3H9a3 3 0 01-3-3v-6l3-6V3z M6 14h12 M11 17h2',
    },
    prone: {
      label: 'Prone', bad: true,
      d: 'M12 3v10 M7 9l5 5 5-5 M3 20h18',
    },
    goaded: {
      label: 'Goaded', bad: true,
      d: 'M4 10v4h3l7 4V6l-7 4H4z M17 9c1.500 2 1.500 4 0 6 M20 7c2.500 3 2.500 7 0 10',
    },
    restrained: {
      label: 'Restrained', bad: true,
      d: 'M4 6h16 M4 18h16 M8 6v12 M16 6v12 M4 12h16',
    },
    stunned: {
      label: 'Stunned', bad: true,
      d: 'M6 8a2 2 0 103 2 2 2 0 10-3-2z M15 8a2 2 0 103 2 2 2 0 10-3-2z M7 17c2-2 8-2 10 0',
    },
    unconscious: {
      label: 'Unconscious', bad: true,
      d: 'M6 14h5l-5 5h5 M14 6h6l-6 7h6 M4 21h16',
    },
  };

  /** A badge for one condition, or null when the name is unknown. */
  function badge(name, detail) {
    const glyph = GLYPHS[String(name).toLowerCase()];
    if (!glyph) return null;

    const el = document.createElement('span');
    el.className = `cnd${glyph.bad ? '' : ' cnd-good'}`;
    // The caller's detail is often the engine's own summary of the condition,
    // which for a single condition is just its name -- and "Unconscious —
    // Unconscious" is worse than no tooltip at all.
    const extra = detail && detail.trim().toLowerCase() !== glyph.label.toLowerCase()
      ? detail.trim()
      : '';
    el.title = extra ? `${glyph.label} — ${extra}` : glyph.label;

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', glyph.d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2.2');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    el.appendChild(svg);
    return el;
  }

  /**
   * The strip that sits under a token.
   *
   * Capped, because a creature can collect more conditions than a square has
   * room for and a row that overflows its cell reads as belonging to the
   * neighbour. Past the cap it counts the rest, which is the honest summary.
   */
  function strip(conditions, { max = 4, describe = null } = {}) {
    const names = [...new Set((conditions ?? []).map(c => String(c).toLowerCase()))];
    if (!names.length) return null;

    const row = document.createElement('div');
    row.className = 'cnd-row';
    for (const name of names.slice(0, max)) {
      const el = badge(name, describe?.(name));
      if (el) row.appendChild(el);
    }
    if (names.length > max) {
      const more = document.createElement('span');
      more.className = 'cnd cnd-more';
      more.textContent = `+${names.length - max}`;
      more.title = names.slice(max).join(', ');
      row.appendChild(more);
    }
    return row.childElementCount ? row : null;
  }

  window.Conditions = { badge, strip, GLYPHS };
})();
