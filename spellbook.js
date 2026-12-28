/**
 * The spellbook panel (D62).
 *
 * An open book: the class list down the left leaf, the chosen spell's text on
 * the right. Clicking a spell's name reads it; clicking its mark prepares or
 * unprepares it.
 *
 * Everything the panel knows comes from `/api/spellbook/<key>`, and every rule
 * -- how many cantrips, how many prepared, which spells a class may take -- is
 * the engine's. The panel counts locally only so the budget can turn red
 * before the save is attempted; the server decides, and refuses.
 *
 * The panel owns its own DOM and is never parented to a token, so `render()`
 * rebuilding the board cannot destroy it.
 */
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ORDINAL = ['Cantrips', '1st Level', '2nd Level', '3rd Level', '4th Level',
    '5th Level', '6th Level', '7th Level', '8th Level', '9th Level'];

  /** Open state. Null when the book is shut. */
  let state = null;

  const $ = (root, sel) => root.querySelector(sel);

  /** Leaving with changes keeps them (B18): saved, and only then shut. A refusal stays on screen, and leaving again drops it. */
  async function leave() {
    if (!state) return;
    if (!state.dirty || state.refused) { close(); return; }
    const mine = state;
    const ok = await save();
    if (state !== mine) return;
    if (ok) close(); else state.refused = true;
  }

  function close() {
    state?.scrim.remove();
    document.removeEventListener('keydown', onKey);
    state = null;
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); leave(); }
  }

  const taken = list => new Set((list ?? []).filter(s => s.prepared).map(s => s.name.toLowerCase()));

  /** The two counters, recomputed from the working set on every change. */
  function counts() {
    const { book, chosen } = state;
    const cantrips = book.cantrips
      .filter(s => !s.alwaysPrepared && chosen.has(s.name.toLowerCase())).length;
    // A subclass's grants ride along free and are not counted, matching the
    // engine's own rule.
    const prepared = book.spells
      .filter(s => !s.alwaysPrepared && chosen.has(s.name.toLowerCase())).length;
    return { cantrips, prepared };
  }

  function paintBudgets() {
    const { book, scrim } = state;
    const n = counts();
    const c = $(scrim, '#sb2-c');
    const p = $(scrim, '#sb2-p');
    c.innerHTML = `Cantrips <b>${n.cantrips}</b> / ${book.cantripsKnown}`;
    p.innerHTML = `Prepared <b>${n.prepared}</b> / ${book.preparedLimit}`;
    // Under is as wrong as over for cantrips, which are known exactly.
    c.classList.toggle('sb2-over', n.cantrips !== book.cantripsKnown);
    p.classList.toggle('sb2-over', n.prepared > book.preparedLimit);
    // Spells a feature teaches from other lists sit at the end of the list, so the counter goes to them.
    const f = $(scrim, '#sb2-f');
    f.hidden = !book.found;
    if (book.found) {
      f.innerHTML = `${esc(book.found.name)} <b>${state.found.size}</b> / ${book.found.count}`;
      f.classList.toggle('sb2-over', state.found.size !== book.found.count);
    }
  }

  function matches(spell, query) {
    if (!query) return true;
    const q = query.toLowerCase();
    return spell.name.toLowerCase().includes(q)
      || spell.school.toLowerCase().includes(q)
      || spell.description.toLowerCase().includes(q);
  }

  function paintList() {
    const { book, scrim, query } = state;
    const list = $(scrim, '#sb2-list');
    list.textContent = '';

    const all = [...book.cantrips, ...book.spells].filter(s => matches(s, query))
      .map(s => [s, state.chosen]);
    const found = (book.found?.spells ?? []).filter(s => matches(s, query)).map(s => [s, state.found]);
    let level = -1, section = false;
    for (const [spell, chosen] of [...all, ...found]) {
      if (chosen === state.found && !section) {
        section = true;
        level = -1;
        const title = document.createElement('li');
        title.className = 'sb2-level sb2-found';
        title.textContent = `${book.found.name}: choose ${book.found.count}`;
        list.appendChild(title);
      }
      if (spell.level !== level) {
        level = spell.level;
        const head = document.createElement('li');
        head.className = 'sb2-level';
        head.textContent = ORDINAL[level] ?? `Level ${level}`;
        list.appendChild(head);
      }

      const on = chosen.has(spell.name.toLowerCase());
      const li = document.createElement('li');
      const row = document.createElement('div');
      row.className = 'sb2-row'
        + (on ? ' sb2-on' : '')
        + (spell.alwaysPrepared ? ' sb2-locked' : '')
        + (state.reading === spell.name ? ' sb2-open' : '');

      /*
       * Two jobs, so two buttons.
       *
       * This started as one button that decided which job it was doing from
       * the click's `offsetX`, which does not work: `offsetX` is measured
       * against whichever child was hit, not against the row, so clicking a
       * spell's name near its first letter silently unprepared it. Real
       * buttons also give each job its own label and its own tab stop.
       */
      const mark = document.createElement('button');
      mark.type = 'button';
      mark.className = 'sb2-mark';
      mark.disabled = spell.alwaysPrepared;
      mark.setAttribute('aria-pressed', on ? 'true' : 'false');
      mark.title = spell.alwaysPrepared
        ? `${spell.name} is always prepared ${spell.discovered ? 'by ' + book.found.name : 'by your subclass'}`
        : on ? `Unprepare ${spell.name}` : `Prepare ${spell.name}`;
      mark.setAttribute('aria-label', mark.title);
      mark.onclick = () => { if (!spell.alwaysPrepared) toggle(spell, chosen); };
      row.appendChild(mark);

      const name = document.createElement('button');
      name.type = 'button';
      name.className = 'sb2-name';
      name.textContent = spell.name;
      name.title = `Read ${spell.name}`;
      name.onclick = () => read(spell);
      row.appendChild(name);

      const tags = [];
      if (spell.concentration) tags.push('conc');
      if (spell.ritual) tags.push('ritual');
      if (tags.length) {
        const meta = document.createElement('span');
        meta.className = 'sb2-meta';
        meta.textContent = tags.join(' · ');
        row.appendChild(meta);
      }

      li.appendChild(row);
      list.appendChild(li);
    }

    if (!list.childElementCount) {
      const none = document.createElement('li');
      none.className = 'sb2-empty';
      none.textContent = 'No spell of that name.';
      list.appendChild(none);
    }
  }

  function toggle(spell, chosen) {
    const key = spell.name.toLowerCase(), { book } = state;
    if (chosen.has(key)) chosen.delete(key);
    else if (chosen === state.found) {
      if (chosen.size >= book.found.count) { note(`Only ${book.found.count} from ${book.found.name}. Take one off first.`, true); return; }
      chosen.add(key);
    } else {
      // Too many is refused at the tap, not when saving (B18).
      const n = counts();
      if (spell.level === 0 && n.cantrips >= book.cantripsKnown) { note(`Only ${book.cantripsKnown} cantrips. Take one off first.`, true); return; }
      if (spell.level > 0 && n.prepared >= book.preparedLimit) { note(`Only ${book.preparedLimit} spells. Take one off first.`, true); return; }
      chosen.add(key);
    }
    state.dirty = true;
    state.refused = false;
    paintList();
    paintBudgets();
    note('');
  }

  function read(spell) {
    state.reading = spell.name;
    const read = $(state.scrim, '#sb2-read');
    const material = spell.material ? ` (${spell.material})` : '';
    const levelLine = spell.level === 0
      ? `${spell.school} cantrip`
      : `Level ${spell.level} ${spell.school.toLowerCase()}`;

    read.innerHTML = `
      <h3>${esc(spell.name)}</h3>
      <p class="sb2-school">${esc(levelLine)}${spell.ritual ? ' (ritual)' : ''}</p>
      <div class="sb2-stats">
        <div><b>Casting Time</b> ${esc(spell.castingTime)}</div>
        <div><b>Range</b> ${esc(spell.range)}</div>
        <div><b>Components</b> ${esc(spell.components)}${esc(material)}</div>
        <div><b>Duration</b> ${spell.concentration ? 'Concentration, ' : ''}${esc(spell.duration)}</div>
      </div>
      <hr class="tapered">
      <div class="sb2-text">${esc(spell.description)}</div>`;
    read.scrollTop = 0;
    paintList();
  }

  function note(text, bad = false) {
    const el = $(state.scrim, '#sb2-note');
    el.textContent = text;
    el.classList.toggle('sb2-bad', bad);
  }

  async function save() {
    const { book, chosen } = state;
    const pick = (list, of = chosen) => list
      .filter(s => of.has(s.name.toLowerCase()))
      .map(s => s.name);

    note('Saving…');
    try {
      const res = await window.apiFetch(`/api/spellbook/${encodeURIComponent(book.characterKey)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          cantrips: pick(book.cantrips.filter(s => !s.alwaysPrepared)),
          // Always-prepared spells are the engine's to add back; sending them
          // would be the panel asserting a rule it does not own.
          prepared: pick(book.spells.filter(s => !s.alwaysPrepared)),
          ...(book.found ? { found: pick(book.found.spells, state.found) } : {}),
        }),
      });
      const body = await res.json();
      if (!res.ok) { note(body.error ?? 'The book refused that.', true); return false; }

      state.book = body.book;
      state.chosen = taken([...body.book.cantrips, ...body.book.spells]);
      state.found = taken(body.book.found?.spells);
      state.dirty = false;
      paintList();
      paintBudgets();
      note('Saved');
      state.onSaved?.();
      return true;
    } catch (err) {
      note(`Could not save: ${err.message}`, true);
      return false;
    }
  }

  /** Open the book for one party member. */
  async function open(characterKey, opts = {}) {
    close();
    let book;
    try {
      const res = await window.apiFetch(`/api/spellbook/${encodeURIComponent(characterKey)}`);
      book = await res.json();
      if (book.error) throw new Error(book.error);
    } catch (err) {
      opts.onError?.(err.message);
      return;
    }
    if (!book.caster) { opts.onError?.(`${book.name} does not cast spells.`); return; }

    const scrim = document.createElement('div');
    scrim.className = 'sb2-scrim';
    scrim.innerHTML = `
      <div class="sb2" role="dialog" aria-modal="true" aria-label="Spellbook">
        <button class="sb2-close" id="sb2-close" title="Close (Esc)">✕</button>
        <div class="sb2-leaf">
          <div class="sb2-head">
            <h2 class="sb2-title">${esc(book.name)}</h2>
            <p class="sb2-sub">${esc(book.className)}${book.subclass ? ` · ${esc(book.subclass)}` : ''}
              · level ${book.level} · save DC ${book.saveDc} · spell attack +${book.attackBonus}</p>
            <div class="sb2-budgets">
              <span class="sb2-budget" id="sb2-c"></span>
              <span class="sb2-budget" id="sb2-p"></span>
              <button type="button" class="sb2-budget" id="sb2-f" hidden></button>
            </div>
            ${book.rule ? `<p class="sb2-sub">${esc(book.rule)}</p>` : ''}
            <div class="sb2-filter">
              <input type="search" id="sb2-q" placeholder="Search by name, school or text" aria-label="Search spells">
            </div>
          </div>
          <ul class="sb2-list" id="sb2-list"></ul>
        </div>
        <div class="sb2-leaf">
          <div class="sb2-read" id="sb2-read">
            
          </div>
          <div class="sb2-foot">
            <span class="sb2-note" id="sb2-note"></span>
            <button id="sb2-save" class="primary">Prepare</button>
          </div>
        </div>
      </div>`;

    document.body.appendChild(scrim);
    state = {
      book,
      scrim,
      query: '',
      reading: null,
      dirty: false,
      onSaved: opts.onSaved,
      chosen: taken([...book.cantrips, ...book.spells]),
      found: taken(book.found?.spells),
    };

    $(scrim, '#sb2-close').onclick = leave;
    $(scrim, '#sb2-save').onclick = save;
    $(scrim, '#sb2-f').onclick = () => $(scrim, '.sb2-found')?.scrollIntoView({ block: 'start' });
    $(scrim, '#sb2-q').oninput = e => { state.query = e.target.value.trim(); paintList(); };
    // Clicking the darkened page behind the book shuts it; clicking the book
    // does not, or every mark would close it.
    scrim.onclick = e => { if (e.target === scrim) leave(); };
    document.addEventListener('keydown', onKey);

    paintList();
    paintBudgets();
    $(scrim, '#sb2-q').focus();
  }

  window.Spellbook = { open, close: leave, isOpen: () => state !== null };
})();
