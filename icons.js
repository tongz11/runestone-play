/**
 * The line icons every screen shares (D105), drawn rather than fetched (D25).
 * `Icon.sword` is a string of SVG that takes the colour of the text around it.
 */
(() => {
  const svg = (d, more = '') => `<svg class="fc-i" viewBox="0 0 24 24" aria-hidden="true" ${more}>${d}</svg>`;
  const pip = (d, look) => on => svg(d, `style="${look}${on ? '' : ';opacity:.22'}"`);
  window.Icon = {
    sword: svg('<path d="M14.5 4H20v5.5L9.5 20 4 14.5zM4 20l3-3M13 11l-5 5"/>'),
    spark: svg('<path d="M12 3l2 6.5L20.5 12 14 14l-2 7-2-7-6.5-2L10 9.5z"/>'),
    run: svg('<path d="M4 12h13M12 6l6 6-6 6"/>'),
    end: svg('<path d="M5 5v14l8-7zM14 5v14l6-7z"/>'),
    menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
    x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    back: svg('<path d="M14 5l-7 7 7 7"/>'),
    cover: svg('<path d="M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z"/><path d="M12 5l-6 2.5v4c0 4 2.5 6.5 6 8z" fill="currentColor"/>'),
    warn: svg('<path d="M12 4l9 16H3zM12 10v4M12 17v.5"/>'),
    up: svg('<path d="M12 20V5M6 11l6-6 6 6"/>'),
    down: svg('<path d="M12 4v15M6 13l6 6 6-6"/>'),
    board: svg('<rect x="4" y="4" width="16" height="13" rx="1"/><path d="M8 8h4M8 11h7M12 17v4"/>'),
    mug: svg('<path d="M5 7h10v12H5zM15 10h4v6h-4M5 11h10"/>'),
    bag: svg('<path d="M5 9h14l1 11H4zM8 9a4 4 0 018 0"/>'),
    party: svg('<circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="9" r="2.5"/><path d="M3 20c0-4 2-6.5 5-6.5s5 2.5 5 6.5M14.5 14c3.5-.5 6 2 6 6"/>'),
    lock: svg('<rect x="6" y="11" width="12" height="9" rx="1"/><path d="M9 11V8a3 3 0 016 0v3"/>'),
    /** What a turn has left: shape first, colour second. `Icon.pip.action(true)` is one not yet spent. */
    pip: {
      action: pip('<circle cx="12" cy="12" r="9"/>', 'color:#8fd6b1;fill:#8fd6b1'),
      bonus: pip('<path d="M12 4l9 16H3z"/>', 'color:#f4c569;fill:#f4c569'),
      reaction: pip('<path d="M6 8h8a5 5 0 010 10H8M10 4L6 8l4 4"/>', 'color:#8abeff;stroke-width:3.5'),
    },
  };
})();
