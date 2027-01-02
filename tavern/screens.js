/**
 * The campaign's screens (D98): the title, putting a party together, the
 * tavern's panels, and what comes between fights and after a mission. Every
 * number and every refusal is the engine's, by way of `/api/campaign` and its
 * neighbours; nothing here decides a rule.
 *
 * `window.Adventure` is what the fight page knows of it: whether it covers the
 * board, and that a campaign's fight has ended.
 */
(() => {
  const NS = window.Tavern, { h, fill, icon, face, first, heroFile, figureOf } = NS.dom;
  const root = $('adv'), page = $('advPage'), panel = $('advPanel'), hall = $('advHall');
  const ABILITIES = [['str', 'Strength'], ['dex', 'Dexterity'], ['con', 'Constitution'], ['int', 'Intelligence'], ['wis', 'Wisdom'], ['cha', 'Charisma']];
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const pick = a => (a?.length ? a[Math.floor(Math.random() * a.length)] : '');
  const signed = n => (n >= 0 ? `+${n}` : String(n));

  let C = null, phase = 'title', lines = null, setup = null, tavern = null, open = null, busy = false, ending = false;

  // ---------------------------------------------------------------- plumbing
  const btn = (label, onclick, o = {}) => h('button', { type: 'button', onclick, ...o }, label);
  /** One request at a time; a refusal is shown in the engine's words and gives null. */
  async function call(path, body) {
    if (busy) return null; busy = true; root.classList.add('busy');
    try { return await api(path, body); } catch (err) { showToast(err.message); return null; } finally { busy = false; root.classList.remove('busy'); }
  }
  /** A button that asks again before it does something that cannot be taken back. */
  function sure(label, { ask, yes, no }, action) {
    const b = btn(label, () => {
      const stay = btn(no, () => { box.replaceWith(b); b.focus(); });
      const box = h('div', { class: 'a-warn a-ask', role: 'group', 'aria-label': label }, h('p', {}, ask), h('div', { class: 'row' }, stay, btn(yes, action, { class: 'ask' })));
      b.replaceWith(box); stay.focus({ preventScroll: true }); box.scrollIntoView({ block: 'nearest' });
    });
    return b;
  }
  const covering = () => !root.hidden;
  function cover(on) {
    root.hidden = !on; document.body.classList.toggle('adv-open', on); $('app').inert = on;
    document.body.classList.toggle('in-campaign', !on && phase === 'fight');
    if (!on) tavern?.hide();
  }
  /** A whole page over everything: title, set-up, between fights, rewards. */
  function show(name, ...kids) {
    cover(true); shut(); hall.hidden = true; tavern?.hide(); page.hidden = false; page.dataset.name = name; fill(page, h('div', { class: 'adv-inner' }, ...kids)); page.scrollTop = 0;
    (page.querySelector('[data-first]') ?? page.querySelector('button, input'))?.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------ where to
  /** Every answer from a campaign route says where the campaign is; this is what goes there. */
  async function go(v, { fresh = false } = {}) {
    if (!v) return;
    C = v.campaign; phase = v.phase;
    if (phase === 'fight') return fight(v, fresh);
    if (phase === 'between') return between(v.rest);
    if (phase === 'rewards') return rewards();
    if (phase === 'tavern') return C.over ? lost() : enter();
    return title();
  }

  async function fight(v, fresh) {
    page.hidden = hall.hidden = true; shut(); cover(false);
    forgetTokenState(); closePrebattle();
    state.inspectId = null; state.view = v; state.busy = true;
    try {
      state.view = await resolveReactionLoop(v); render();
      if (fresh) { await setScene(v); await beginBattle(); } else await runEnemyTurns();
    } catch (err) { showToast(`Error: ${err.message}`); } finally { state.busy = false; render(); }
  }
  /** The words before a fight (D111): on the loading screen where the board has one, else on a page of their own. */
  function setScene(v) {
    const text = C.story?.before; if (!text) return null;
    if (boardVeil.isUp()) return boardVeil.tell(text);
    return new Promise(done => show('scene', h('h1', {}, v.map.name), h('p', { class: 'lead' }, text), h('div', { class: 'adv-foot' }, btn('Begin', () => { page.hidden = true; cover(false); done(); }, { class: 'primary', 'data-first': true }))));
  }
  /** On from a decided fight. The card announces it and has the button (card.js). */
  async function onward() { go(await call('/api/mission/next', {})); }

  // -------------------------------------------------------------------- title
  let told = null;
  /** What to say when a campaign was begun with a pack this device does not have now, or null. */
  const goneLine = names => (names?.length ? `${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} not on this device. You can play on, but heroes go without what came from ${names.length > 1 ? 'them' : 'it'}. To have it back, add the file again under Packs.` : null);
  async function title() {
    phase = 'title'; await (told ??= NS.ownPacks(call)); const home = await call('/api/home'); if (!home) return;
    const c = home.campaign; if (c && !c.onMission) ahead();
    show('title',
      h('h1', {}, 'The Halftusk Tavern'), h('p', { class: 'lead' }, 'Gather a party, take the jobs on the board, and come back alive.'),
      h('div', { class: 'adv-menu' },
        c && h('button', { type: 'button', class: 'primary', 'data-first': true, onclick: async () => go(await call('/api/campaign/state')) }, h('b', {}, 'Continue'), h('span', {}, `Level ${c.level}, ${c.gold} gold, ${c.onMission ? 'out on a mission' : 'at the tavern'}`)),
        goneLine(c?.packsGone) && h('p', { class: 'wrong', role: 'alert' }, goneLine(c.packsGone)),
        c ? sure('New campaign', { ask: `Start a new campaign? Your level ${c.level} party is kept until you begin with the new one, and then it is gone.`, yes: 'Choose a new party', no: 'Keep this one' }, founding) : btn('New campaign', founding, { class: 'primary', 'data-first': true }),
        btn('Single battle', skirmishing),
        btn('Saves', () => saves(Boolean(c))), btn('Packs', packsPage)),
      window.SIM_WEB ? h('p', { class: 'fine' }, 'The campaign is kept in this browser. Save it to a file now and then, in case the browser clears it.') : null);
  }
  /** Which packs new campaigns are played with: from here, and from the tavern's menu. */
  function packsPage() {
    const box = h('div', { class: 'a-packs' }), kids = NS.packsScreen({ call, draw: () => fill(box, ...kids()) });
    show('packs', h('h1', {}, 'Packs'), box, h('div', { class: 'adv-foot' }, btn('Back', title, { 'data-first': true })));
  }
  /** The room is a few megabytes, so it is asked for while the player is still reading. */
  const ahead = () => { Object.values(NS.prepareRoom()).forEach(p => p.catch(() => {})); new Image().src = 'tavern/people/barkeep-front.webp'; };
  async function skirmishing() {
    const home = await call('/api/home/skirmish', {}); if (!home) return;
    phase = 'skirmish'; C = null; page.hidden = true; cover(false); forgetTokenState();
    try { state.view = await resolveReactionLoop(await api('/api/state')); render(); openPrebattle(); render(); } catch (err) { showToast(`Could not load: ${err.message}`); }
  }
  /** The file, and the same text to copy, since some pages may not start a download. */
  async function keep() {
    const save = await call('/api/campaign/save'); if (!save) return; const text = JSON.stringify(save.data);
    try { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: save.filename }); a.click(); URL.revokeObjectURL(a.href); } catch { /* the text below still works */ }
    openTextDlg({ title: 'Save campaign', hint: `If ${save.filename} did not download, copy this and keep it somewhere.`, value: text, readOnly: true, actions: [copyAction(text), { label: 'Close', onClick: closeTextDlg }] });
  }
  async function restore(text) { let data; try { data = JSON.parse(text); } catch { showToast('That is not a saved campaign.'); return; } const v = await call('/api/campaign/load', { data }); if (v) { closeTextDlg(); if (v.campaign?.packsGone?.length) title(); else go(v); } }
  /** Everything about saves in one place: to a file, from a file, or pasted. Opening one replaces the campaign there is. */
  const saves = have => openTextDlg({ title: 'Saves', hint: `${have ? 'Opening a save replaces the campaign you have. ' : ''}A save can also be pasted here:`, actions: [have && { label: 'Save to a file', onClick: () => { closeTextDlg(); keep(); } }, { label: 'Open a file', onClick: () => { closeTextDlg(); $('advFile').click(); } }, { label: 'Load what is pasted', primary: true, onClick: () => restore($('textDlgArea').value) }].filter(Boolean) });
  $('advFile').onchange = async ev => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) restore(await f.text()); };

  // ------------------------------------------------------- somebody made to order
  function gearForm(cls, want, seen, changed) {
    const may = seen?.choices?.gear, gear = may ? { armor: may.armor.map(k => setup.wares[k]), shield: may.shield, weapons: may.weapons.map(k => setup.wares[k]) } : setup.classes[cls], now = { armor: want.armor !== undefined ? want.armor : seen?.armor ?? null, shield: want.shield ?? seen?.shield ?? false, weapons: want.weapons ?? seen?.weapons ?? [] };
    // Once anything is chosen by hand, the rest stays as it is shown.
    const set = o => { Object.assign(want, now, o); changed(); };
    const armor = h('select', { 'aria-label': 'Armour' }, h('option', { value: '' }, 'No armour'), gear.armor.map(a => h('option', { value: a.key }, `${a.name} (${a.detail}${a.needsStr ? `, Str ${a.needsStr}` : ''}), ${a.price} gold`))); armor.value = now.armor ?? ''; armor.onchange = () => set({ armor: armor.value || null });
    const add = h('select', { 'aria-label': 'Add a weapon' }, h('option', { value: '' }, 'Add a weapon…'), gear.weapons.filter(w => !now.weapons.includes(w.key)).map(w => h('option', { value: w.key }, `${w.name} (${w.detail}), ${w.price} gold`))); add.onchange = () => { if (add.value) set({ weapons: [...now.weapons, add.value] }); };
    const shield = h('input', { type: 'checkbox' }); shield.checked = now.shield; shield.onchange = () => set({ shield: shield.checked });
    return h('div', { class: 'gear' }, h('label', { class: 'a-field' }, 'Armour', armor), gear.shield && h('label', { class: 'check' }, shield, 'Shield'),
      h('div', { class: 'a-field' }, 'Weapons', h('div', { class: 'row' }, now.weapons.map(k => h('button', { type: 'button', class: 'a-tag', title: 'Take away', onclick: () => set({ weapons: now.weapons.filter(x => x !== k) }) }, `${setup.wares[k]?.name ?? k} ✕`)), !now.weapons.length && h('span', { class: 'fine' }, 'None'))), now.weapons.length < 4 && add,
      seen?.worth != null && h('p', { class: 'fine' }, `Their gear is worth ${seen.worth} of at most ${setup.gearAllowance} gold.`));
  }
  const numbers = m => h('div', { class: 'stats' }, h('span', {}, h('b', {}, m.ac), ' armour class'), h('span', {}, h('b', {}, m.hp), ' hit points'), ...m.attacks.slice(0, 4).map(a => h('span', {}, h('b', {}, a.name), ` ${signed(a.toHit)}, ${a.damage}`)));
  const scores = m => h('div', { class: 'scores' }, ABILITIES.map(([k, name]) => h('span', { title: name }, k.toUpperCase(), h('b', {}, m.abilities[k]))));
  const whoLine = m => `Level ${m.level} ${m.species ?? ''} ${m.class}`.replace(/ +/g, ' ');

  // --------------------------------------------------------- putting a party together
  async function founding() {
    const packs = NS.packsOn(); setup = await call('/api/campaign/setup', { packs }); if (!setup) return;
    const seed = Math.floor(Math.random() * 2 ** 31), slots = setup.heroes.map(x => ({ hero: x.key })); let at = 0, seen = null, turn = 0;
    const wide = h('div', { class: 'a-slots', role: 'group', 'aria-label': 'Party' }), canvas = h('canvas', { 'aria-hidden': 'true' }), stage = h('div', { class: 'a-stage' }, canvas, wide), waits = new Set();
    const line = NS.lineup(canvas, { places: slots.length, still: Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches), waiting(i, yes) { if (yes) waits.add(i); else waits.delete(i); wide.children[i]?.classList.toggle('waiting', yes); if (!waits.size) ahead(); } }); // the room comes after the heroes, or both crawl
    if (!line) { canvas.remove(); ahead(); }
    /** Who stands in a place: one of the four as their figure, anybody else as their picture, with their first weapon. */
    const standing = s => { if (!s) return null; const cls = setup.classes[s.hero ? heroOf(s).class : s.custom.class], m = seenAt(slots.indexOf(s)), weapon = setup.wares[((s.custom ?? s).weapons ?? m?.weapons ?? (s.hero && heroOf(s).weapons))?.[0]]?.name; if (s.hero) return { id: s.hero, file: heroFile(heroOf(s).look.figure), sprite: { file: heroFile(heroOf(s).look.figure), frameWidth: 256, frameHeight: 384 }, weapon }; const look = cls.looks.find(l => l.key === s.custom.sprite) ?? cls.looks[0]; return { id: look.key, ...(figureOf(look.sprite?.file) ? { file: look.sprite.file } : {}), sprite: look.sprite, weapon }; }; edit = h('div', { class: 'edit' }), foot = h('div', { class: 'adv-foot' });
    const filled = () => slots.filter(Boolean), seenAt = i => (slots[i] ? seen?.people[filled().indexOf(slots[i])] : null);
    async function check() {
      const mine = ++turn; let v; try { v = await api('/api/campaign/preview', { seed, slots: filled(), packs }); } catch (err) { showToast(err.message); return; }
      if (mine === turn) { seen = v; draw(); }
    }
    const heroOf = s => setup.heroes.find(x => x.key === s.hero);
    const free = () => setup.heroes.find(x => !slots.some(s => s?.hero === x.key));
    const anew = () => { const n = setup.names, r = a => a[Math.floor(Math.random() * a.length)], cls = r(Object.keys(setup.classes)); return { custom: { name: `${r(n.first)} ${r(n.last)}`, class: cls, species: r(setup.species), sprite: setup.classes[cls].looks[0].key } }; };
    function draw() {
      line?.show(slots.map(standing), at);
      fill(wide, slots.map((s, i) => { const m = seenAt(i), name = !s ? 'Empty' : s.hero ? heroOf(s).name : s.custom.name || 'No name'; return h('button', { type: 'button', class: `slot${s && m && !m.ok ? ' wrong' : ''}${line && waits.has(i) ? ' waiting' : ''}`, 'aria-pressed': String(i === at), onclick: () => { at = i; draw(); } }, s && line ? h('span', { class: 'tv-figure' }) : s ? face(s.hero ? heroOf(s) : m?.ok ? m : { sprite: setup.classes[s.custom.class].looks.find(l => l.key === s.custom.sprite)?.sprite }, true) : h('span', { class: 'tv-figure none' }, '+'), h('b', {}, name), h('span', {}, !s ? 'Nobody here' : s.hero ? heroOf(s).class : s.custom.class)); }));
      const s = slots[at], m = seenAt(at), spare = free(); stage.classList.toggle('making', Boolean(s?.custom));
      if (!s) fill(edit, h('h2', {}, 'An empty place'), h('div', { class: 'row' }, btn('Create a character', () => { slots[at] = anew(); check(); }), spare && btn(`Bring ${spare.name}`, () => { slots[at] = { hero: spare.key }; check(); })));
      else {
        const hero = s.hero && heroOf(s);
        fill(edit, h('div', { class: 'row between' }, h('h2', {}, hero ? hero.name : 'Your own character'), h('div', { class: 'row' }, hero ? btn('New hero', () => { slots[at] = anew(); check(); }) : spare && btn(`Bring ${spare.name} instead`, () => { slots[at] = { hero: spare.key }; check(); }), filled().length > 1 && btn('Leave empty', () => { slots[at] = null; check(); }))),
          m && !m.ok && h('p', { class: 'wrong' }, m.reasons.join('. ')),
          m?.ok && [hero && h('p', { class: 'fine' }, whoLine(m)), numbers(m), hero && scores(m)],
          hero ? gearForm(hero.class, s, m?.ok ? m : { armor: s.armor ?? null, shield: s.shield, weapons: s.weapons }, check) : NS.maker({ setup, want: s.custom, seen: m?.ok ? m : null, changed: check, draw, gear: gearForm, say: showToast }));
      }
      const half = slots.map(s => s?.custom && NS.unfinished(s.custom)).find(Boolean);
      fill(foot, btn('Back', title), half ? h('span', { class: 'wrong' }, half) : seen && !seen.ready && h('span', { class: 'wrong' }, 'Somebody is not ready yet'), btn('Begin', begin, { class: 'primary', disabled: !seen?.ready || Boolean(half) }));
    }
    async function begin() { const v = await call('/api/campaign/new', { seed, slots: filled(), packs }); if (!v) return; tavern?.close(); tavern = null; const told = v.campaign.story?.opening; if (!told) { go(v); return; } show('scene', h('h1', {}, 'The valley road'), h('p', { class: 'lead' }, told), h('div', { class: 'adv-foot' }, btn('Go in', () => go(v), { class: 'primary', 'data-first': true }))); }
    show('party', h('h1', {}, 'Who is going?'), stage, edit, foot);
    draw(); check();
  }

  // --------------------------------------------------------------- the tavern
  async function enter() {
    cover(true); page.hidden = true; hall.hidden = false; phase = 'tavern';
    tavern = tavern ?? NS.open(hall, {
      use, leave: shut, news: () => fresh().length > 0,
      play: async key => { const v = await call('/api/party/play', { key }); if (v) took(v); },
      /** A face was tapped: the party's page follows it, and one with a new level to take opens it. */
      face: key => { if (['party', 'loadout'].includes(open?.key) || owes(C.roster.find(m => m.key === key))) partyTable(key, undefined, open?.key === 'loadout' ? 'loadout' : 'party'); },
    });
    tavern.update(C); tavern.paused = Boolean(open); tavern.show();
    lines = lines ?? await api('/api/campaign/people').catch(() => ({})); if (tavern) tavern.lines = lines;
  }
  /** Jobs that can be taken, were never done and have not been looked at: the dot on the bar. Remembered in the browser, for this campaign. */
  const seenJobs = () => { try { const s = JSON.parse(localStorage.getItem('sim-jobs-seen')); return s?.seed === C.seed ? s.keys : []; } catch { return []; } };
  const fresh = () => C.missions.filter(m => !m.problems.length && !m.clears && !seenJobs().includes(m.key));
  const lookedAtJobs = () => { try { localStorage.setItem('sim-jobs-seen', JSON.stringify({ seed: C.seed, keys: [...seenJobs(), ...fresh().map(m => m.key)] })); } catch { /* the dot stays */ } };
  /** Take in an answer without leaving the tavern, and redraw what is open. */
  function took(v) { if (!v) return false; C = v.campaign; tavern?.update(C); if (open) open.draw(v); return true; }

  function shut() { if (!open) return false; open = null; panel.hidden = true; panel.replaceChildren(); if (tavern) { tavern.beside(null); tavern.paused = false; } return true; }
  /** How much of the screen the panel covers: a side of it, or the bottom. */
  function beside() {
    if (!open || !tavern) return; const r = panel.getBoundingClientRect(), all = root.getBoundingClientRect();
    tavern.beside(open.key, r.width < all.width * 0.9 ? { right: r.width } : { bottom: all.bottom - r.top });
  }
  window.addEventListener('resize', beside);
  /**
   * A panel under the room, or beside it on a wide screen, about one place in
   * it (`key`). `body(v)` gives its contents, again after every change; what
   * the person there has to say is said in the room, where they can be seen.
   */
  function sheet(key, name, body, { who, line } = {}) {
    const inside = h('div', { class: 'adv-body' }), again = open?.key === key;
    open = { key, back: null, draw(v) { const y = inside.scrollTop; fill(inside, body(v)); inside.scrollTop = y; } };
    panel.hidden = false; panel.setAttribute('aria-label', name);
    fill(panel, h('header', {}, h('h2', {}, name), h('button', { type: 'button', class: 'x', 'aria-label': 'Close', onclick: shut }, icon('x'))), inside);
    open.draw(); beside(); panel.querySelector('.x').focus({ preventScroll: true });
    if (tavern) { tavern.paused = true; if (line && !again) tavern.say(who, line); }
  }
  const pips = m => h('span', { class: `pips${m.fatigue >= 4 ? ' a-bad' : ''}`, title: `${m.fatigue} of ${m.gone} fatigue` }, Array.from({ length: m.gone }, (_, i) => h('i', { class: i < m.fatigue ? 'on' : '' })));
  const tired = m => (m.fatigue >= m.gone - 1 ? 'If they die on the next mission, they are gone for good' : m.fatigue >= m.gone - 2 ? 'If they die on a mission that fails, they are gone for good' : `Tired, −${2 * m.fatigue} to rolls`);

  let asked = null;
  function use(key) {
    asked = key;
    if (key === 'barkeep') return barkeep(); if (key === 'merchant') return merchant(); if (key === 'board') return board(); if (key === 'party') return partyTable(); if (key === 'loadout') return partyTable(undefined, 'gear', 'loadout'); if (key === 'library') return library(); if (key === 'menu') return menu();
    return sheet('door', 'Leave?', () => [h('p', {}, 'Your game is saved.'), h('div', { class: 'row a-two' }, btn('Stay', shut), btn('Leave', title, { class: 'primary' }))]);
  }
  /** ☰. Pressed again, it closes. */
  function menu() {
    if (open?.key === 'menu') { shut(); return; }
    const line = (label, does, now) => h('button', { type: 'button', class: 'a-line', onclick: does }, h('b', {}, label), now && h('span', { class: 'fine' }, now));
    const sound = async () => { await $('musicBtn').onclick(); open?.draw(); };
    sheet('menu', 'Menu', () => [line('Keep playing', shut), line('Save to a file', keep), line('Sound', sound, window.Music?.isOn() ? 'On' : 'Off'), line('Packs', () => { const kids = NS.packsScreen({ call, draw: () => open?.key === 'packs' && open.draw(), playing: () => C, changed: async () => { C = (await call('/api/campaign/state'))?.campaign ?? C; } }); sheet('packs', 'Packs', kids); }), line('Title screen', title)]);
  }

  // ---------------------------------------------------------------- Marga
  async function barkeep() {
    const list = await call('/api/hire/list'); if (!list || asked !== 'barkeep') return; let offers = list.offers, wanted = null;
    const L = lines.barkeep ?? {}, worn = C.roster.filter(m => m.fatigue >= 4);
    const line = pick(C.lately === 'lost' ? L['hero-lost'] : worn.length ? L['warn-tired'] : C.lately === 'win' ? (C.story?.home.length ? C.story.home : L['greeting-after-win']) : C.lately === 'defeat' ? L['greeting-after-defeat'] : L.greeting);
    const heal = async m => { if (took(await call('/api/party/heal', { key: m.key }))) tavern.say('Marga', pick(L.healing)); };
    const take = async (body, name) => { const v = await call('/api/hire/take', body); if (!v) return; offers = v.offers; wanted = null; if (open) open.back = null; took(v); showToast(`${name} joins you.${C.party.length === C.partySize && !C.party.includes(C.roster.at(-1).key) ? ' The party is full, so they wait here: choose who goes at the party table.' : ''} “${pick(lines.hire?.hired)}”`); };
    sheet('barkeep', 'Marga', v => {
      if (v?.offers) offers = v.offers; if (wanted) return [wanted.box];
      const hurt = C.roster.filter(m => m.fatigue);
      return [
        h('h3', {}, 'Rest'), hurt.length ? hurt.map(m => h('div', { class: 'card' }, face(m), h('div', { class: 'grow' }, h('b', {}, m.name), pips(m), h('span', { class: 'fine' }, tired(m))), btn(`${C.prices.heal} gold`, () => heal(m), { 'aria-label': `Heal one of ${m.name}'s fatigue for ${C.prices.heal} gold`, disabled: C.gold < C.prices.heal }))) : h('p', { class: 'fine' }, 'Nobody is worn out.'),
        h('h3', {}, 'Hire'), h('p', { class: 'fine' }, `“${pick(L['offer-hire'])}”`),
        offers.map(o => h('div', { class: 'card tall' }, h('div', { class: 'row' }, face(o), h('div', { class: 'grow' }, h('b', {}, o.name), h('span', { class: 'fine' }, `${whoLine(o)}, ${o.armor ?? 'no armour'}${o.shield ? ' and shield' : ''}`)), btn(`Hire, ${o.price} gold`, () => (C.gold < o.price ? showToast(`“${pick(L['cannot-afford'])}”`) : take({ key: o.key }, o.name)), { class: C.gold < o.price ? 'dim' : 'primary' })), o.about && h('p', {}, o.about), (o.pitch ?? pickFor(o)) ? h('p', { class: 'say' }, `“${o.pitch ?? pickFor(o)}”`) : null, numbers(o))),
        h('h3', {}, 'Somebody in particular'), h('p', { class: 'fine' }, 'Tell her who you are after, and she will find them. The price is her fee and what their gear is worth second-hand.'), btn('Describe them', async () => { setup = await call('/api/campaign/setup', { packs: C.packs.map(p => p.key) }); if (setup) describe(); }),
      ];
    }, { who: 'Marga', line });
    function describe() {
      const r = a => a[Math.floor(Math.random() * a.length)], cls = r(Object.keys(setup.classes)), want = { name: '', class: cls, species: r(setup.species), sprite: setup.classes[cls].looks[0].key }, box = h('div', { class: 'edit' }); let turn = 0, seen = null; wanted = { box }; open.back = () => { wanted = null; open.back = null; open.draw(); };
      const see = async () => { const mine = ++turn; const res = await window.apiFetch('/api/hire/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...want, name: want.name || 'Nobody Yet' }) }), v = await res.json(); if (mine !== turn) return; if (v.offer) seen = { ...v.offer, ...v.offer.kit }; draw(v.error); };
      const draw = wrong => fill(box, h('div', { class: 'row between' }, h('h3', {}, 'Who are you after?'), btn('Back', () => open.back())), wrong && h('p', { class: 'wrong' }, wrong), seen && !wrong && numbers(seen), NS.maker({ setup, want, seen: wrong ? null : seen, changed: see, draw: () => draw(wrong), gear: gearForm, say: showToast }), NS.unfinished(want) && h('p', { class: 'wrong' }, `${NS.unfinished(want)}.`),
        btn(seen && !wrong ? `Hire ${want.name || 'them'}, ${seen.price} gold` : 'Hire', () => (!want.name.trim() ? showToast('They need a name.') : C.gold < seen.price ? showToast(`“${pick(L['cannot-afford'])}”`) : take({ custom: want }, want.name)), { class: seen && C.gold < seen.price ? 'dim' : 'primary', disabled: !seen || Boolean(wrong || NS.unfinished(want)) }));
      see(); open.draw();
    }
  }
  const pitches = new Map();
  /** The same stranger says the same thing for as long as they are here. */
  const pickFor = o => { if (!pitches.has(o.key)) pitches.set(o.key, pick(lines.hire?.[`${o.class.toLowerCase()}-pitch`])); return pitches.get(o.key); };

  const RARITY = { uncommon: 'Uncommon', rare: 'Rare', 'very-rare': 'Very rare' };
  /** "Rare, attuned": what a magic item is, before what it does. */
  const grade = w => { const g = [RARITY[w.rarity], w.attune && 'attuned'].filter(Boolean).join(', '); return g ? h('span', { class: `fine rarity ${w.rarity}` }, g) : null; };

  // --------------------------------------------------------------- the merchant
  async function merchant() {
    let shop = await call('/api/shop/list'), tab = 'buy', kind = 'weapon'; if (!shop || asked !== 'merchant') return; const L = lines.merchant ?? {};
    const KINDS = [['weapon', 'Weapons'], ['armor', 'Armour'], ['shield', 'Shields'], ['wondrous', 'Magic items'], ['belt', 'Potions and bombs']], kindOf = w => (KINDS.some(([k]) => k === w.kind) ? w.kind : 'belt');
    const who = w => { const can = w.fits.filter(f => f.can || f.has); if (!w.fits.length) return null; return h('span', { class: 'fine' }, !can.length ? 'Nobody in the party can use it' : can.map(f => `${first(f.name)}${f.has ? ' has it' : f.after == null ? '' : ` AC ${f.before} → ${f.after}`}`).join(', ')); };
    const give = o => { const can = o.fits.filter(f => f.can); return can.length ? h('div', { class: 'row' }, h('span', { class: 'fine' }, 'Give to'), can.map(f => btn(first(f.name), async () => { const v = await call('/api/party/equip', { key: f.key, id: o.id }); if (v) { shop = await call('/api/shop/list') ?? shop; took(v); } }))) : null; };
    const buy = async w => { if (C.gold < w.price) { showToast(`“${pick(L['cannot-afford'])}”`); return; } const v = await call('/api/shop/buy', { item: w.key }); if (v) { took(v); tab = w.fits.length ? 'yours' : tab; open.draw(v); showToast(`Bought ${w.name}. “${pick(L.sold)}”`); } };
    const sell = async o => { const v = await call('/api/shop/sell', { id: o.id }); if (v) { took(v); showToast(`Sold ${o.name} for ${o.sells} gold. “${pick(L.bought)}”`); } };
    sheet('merchant', 'Shop', v => {
      if (v?.shop) shop = v.shop; const again = () => open.draw();
      return [h('div', { class: 'row pills', role: 'group' }, [['buy', 'For sale'], ['yours', `Your spare gear${shop.stash.length ? ` (${shop.stash.length})` : ''}`]].map(([k, name]) => btn(name, () => { tab = k; again(); }, { 'aria-pressed': String(k === tab) }))),
        tab === 'buy' && h('div', { class: 'row pills a-small', role: 'group' }, KINDS.map(([k, name]) => btn(name, () => { kind = k; again(); }, { 'aria-pressed': String(k === kind) }))),
        tab === 'buy' ? shop.wares.filter(w => kindOf(w) === kind).sort((a, b) => a.price - b.price).map(w => h('div', { class: 'card' }, h('div', { class: 'grow' }, h('b', { class: w.magic ? 'magic' : '' }, w.name), grade(w), h('span', { class: 'fine' }, w.detail), who(w)), btn(w.from ? `From level ${w.from}` : `${w.price} gold`, () => buy(w), { disabled: Boolean(w.from), class: C.gold < w.price ? 'dim' : '', 'aria-label': `Buy ${w.name} for ${w.price} gold` })))
          : shop.stash.length ? shop.stash.map(o => h('div', { class: 'card tall' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('b', { class: o.magic ? 'magic' : '' }, o.name, o.qty > 1 ? ` ×${o.qty}` : ''), grade(o), h('span', { class: 'fine' }, o.detail)), btn(`Sell, ${o.sells} gold`, () => sell(o))), give(o))) : h('p', { class: 'fine' }, 'Nothing spare. What people are wearing is not listed; take it off under Party first.')];
    }, { who: 'The merchant', line: pick(L.greeting) });
  }

  // ---------------------------------------------------------- the notice board
  function board() {
    let sure4 = null; lookedAtJobs(); tavern?.update(C); const warn = key => { sure4 = key; open.back = key ? () => warn(null) : null; open.draw(); panel.querySelector('.a-warn')?.scrollIntoView({ block: 'nearest' }); }; const start = async m => { const v = await call('/api/mission/start', { mission: m.key }); if (v) { shut(); go(v, { fresh: true }); } };
    sheet('board', 'Jobs', () => {
      const party = C.party.map(k => C.roster.find(m => m.key === k)), risk = party.filter(m => m.fatigue >= 4);
      return [h('div', { class: 'going' }, party.map(m => h('span', {}, face(m), h('b', {}, first(m.name)), m.fatigue ? pips(m) : null)), btn('Change who goes', () => { shut(); use('party'); })),
        // What is new first, and what has been cleared last, the latest of it on top.
        [...C.missions.filter(m => !m.clears), ...C.missions.filter(m => m.clears).reverse()].map(m => h('div', { class: `card tall${m.problems.length ? ' closed' : ''}` }, h('div', { class: 'row between' }, h('b', { class: 'a-name' }, m.name), h('span', { class: 'fine' }, `Level ${m.level}, ${plural(m.fights, 'fight')}${m.clears ? `, cleared ${m.clears === 1 ? 'once' : `${m.clears} times`}` : ''}`)), !m.ahead && h('p', {}, m.brief), h('p', { class: 'fine' }, [`${m.gold} gold`, ...m.items, m.choose.length && `a pick of ${m.choose.length} magic items`, m.givesLevel && 'a new level'].filter(Boolean).join(', ')),
          m.problems.length ? h('p', { class: 'wrong' }, `${m.problems.join('. ')}.`) : sure4 === m.key ? h('div', { class: 'a-warn' }, h('p', {}, `“${pick(lines.barkeep?.['warn-tired'])}”`), h('p', {}, `${risk.map(x => x.name).join(' and ')} could be lost for good.`), h('div', { class: 'row' }, btn('Stay here', () => warn(null)), btn('Go anyway', () => start(m), { class: 'primary' }))) : btn('Set out', () => { if (risk.length) warn(m.key); else start(m); }, { class: 'primary' })))];
    });
  }

  /** Something about them waits for an answer: on the hero page, or anywhere. */
  const heroOwes = m => Boolean(m && (m.undecided || m.owed.some(o => o.kind === 'ability-increase')));
  const owes = m => Boolean(m && (m.undecided || m.owed.length));

  // ----------------------------------------------------------- the party table
  /** The places on the body, and what goes in them. The engine says what fits, and why not. */
  const PLACES = [['armor', 'Armour', g => [g.armor]], ['shield', 'Shield', g => [g.shield]], ['weapon', 'Weapons', g => g.weapons], ['wondrous', 'Magic', g => g.wondrous], ['belt', 'Belt', g => g.belt]];
  const placeOf = o => (PLACES.some(([k]) => k === o.kind) ? o.kind : 'belt');
  /** Two pages about one person: what they take with them, and who they are. A choice to make opens the second. */
  function partyTable(key, page, place = 'party') {
    asked = 'party'; let at = key ?? C.playing, spend = null, shop = null, slot = null, picked = {}, all = {}, tab = page ?? (heroOwes(C.roster.find(m => m.key === at)) ? 'hero' : 'gear');
    const load = async () => { shop = await api('/api/shop/list').catch(() => shop); if (open?.key === place) open.draw(); };
    const turn = async on => { const party = on ? [...C.party, at] : C.party.filter(k => k !== at); if (took(await call('/api/party/set', { party }))) load(); };
    /** Put something on. With `off`, that comes off first, and goes back on if the new thing will not go. */
    const wear = async (id, off) => {
      const who = at, step = (item, away) => call('/api/party/equip', { key: who, id: item, off: away });
      let v = off ? await step(off, true) : null; if (off && !v) return;
      if (id) { const on = await step(id); if (!on && off) { const back = await step(off); v = back ?? v; } else v = on; if (!on && !off) return; }
      slot = null; if (took(v)) load();
    };
    const feats = NS.feats({ draw: () => open?.draw(), spend: async body => { if (!took(await call('/api/party/level-up', { key: at, ...body }))) return false; load(); return true; } });
    const book = m => window.Spellbook.open(m.key, { onError: showToast, onSaved: async () => took(await call('/api/campaign/state')) });
    sheet(place, 'Party', () => {
      const m = C.roster.find(x => x.key === at) ?? C.roster[0]; at = m.key; const increases = m.owed.filter(o => o.kind === 'ability-increase').length, spells = m.owed.filter(o => o.kind !== 'ability-increase');
      if (spend && (spend.key !== at || !increases)) spend = null; if (!spend && increases) spend = { key: at, put: {} };
      const left = spend ? 2 - Object.values(spend.put).reduce((t, n) => t + n, 0) : 0;
      return [
        h('div', { class: 'people', role: 'group', 'aria-label': 'Everybody' }, C.roster.map(x => h('button', { type: 'button', 'aria-pressed': String(x.key === at), class: x.inParty ? '' : 'bench', onclick: () => { at = x.key; spend = null; slot = null; open.draw(); } }, face(x), h('b', {}, first(x.name)), h('span', {}, x.inParty ? 'Going' : 'Staying'), owes(x) ? h('em', { title: 'Has a choice to make' }, '↑') : null))),
        h('div', {}, h('h3', {}, m.name), h('span', { class: 'fine' }, `${whoLine(m)} · AC ${m.ac} · ${m.hp} HP`)),
        h('div', { class: 'row between' }, h('div', { class: 'row pills', role: 'group' }, [['gear', 'Loadout'], ['hero', heroOwes(m) ? 'Hero ↑' : 'Hero']].map(([k, name]) => btn(name, () => { tab = k; slot = null; open.draw(); }, { 'aria-pressed': String(k === tab) }))), m.inParty ? C.party.length > 1 && btn('Going', () => turn(false), { 'aria-pressed': 'true' }) : btn('Going', () => (C.party.length >= C.partySize ? showToast(`Only ${C.partySize} can go. Leave somebody here first.`) : turn(true)), { 'aria-pressed': 'false' })),
        m.fatigue ? h('div', { class: 'row' }, pips(m), h('span', { class: 'fine' }, `${tired(m)}. Marga can help.`)) : null,
        ...(tab === 'hero' ? [
        increases ? h('div', { class: 'owed' }, h('b', {}, `Level ${m.level}${increases > 1 ? ` (${increases} times)` : ''}`), feats.choice(m, () => [h('p', { class: 'fine' }, `Raise one ability by 2, or two by 1. ${left ? `${left} to place.` : ''}`), h('div', { class: 'row' }, ABILITIES.map(([k, name]) => btn(`${name} ${m.abilities[k]}${spend.put[k] ? ` + ${spend.put[k]}` : ''}`, () => { if (left) spend.put[k] = (spend.put[k] ?? 0) + 1; else if (spend.put[k]) delete spend.put[k]; open.draw(); }, { 'aria-pressed': String(Boolean(spend.put[k])), disabled: !spend.put[k] && (!left || m.abilities[k] >= 20) }))), h('div', { class: 'row' }, btn('Undo', () => { spend.put = {}; open.draw(); }, { disabled: left === 2 }), btn('Done', async () => { const put = spend.put; spend = null; if (!took(await call('/api/party/level-up', { key: at, increases: [put] }))) { spend = { key: at, put }; open.draw(); } }, { class: 'primary', disabled: left > 0 }))])) : null,
          ...m.picks.map(p => pickCard(m, p)),
          ...feats.list(m),
          numbers(m), scores(m), btn('Full sheet', () => window.CharacterSheet.open(m.key)),
        ] : [
          h('div', { class: 'a-kit' }, PLACES.map(([kind, name, of]) => place(m, kind, name, of(m.gear).filter(Boolean)))),
          m.caster ? h('div', { class: spells.length ? 'owed' : 'row' }, spells.length ? h('p', {}, `${spells.map(o => plural(o.count, o.kind === 'cantrip' ? 'new cantrip' : 'new spell')).join(' and ')} to choose.`) : null, h('div', { class: 'row' }, btn(spells.length ? 'Choose spells' : 'Spells', () => book(m), { class: spells.length ? 'primary' : '' }), m.book ? btn(m.book.free ? `Library, ${m.book.free} free` : 'Library', () => library(m.key)) : null)) : null,
        ]),
      ];
    }); load();

    /** A question their class asks (D128): what stands, and while it is open, what else it could be. */
    function pickCard(m, p) {
      const id = `${m.key}/${p.kind}`, many = p.options.length > 14, now = picked[id] ?? p.now, same = p.now.length === now.length && p.now.every(k => now.includes(k)), due = p.chosen < p.count, told = p.options.filter(o => now.includes(o.key));
      if (!p.open) return h('div', { class: 'row between' }, h('b', {}, p.name), h('span', { class: 'fine' }, told.map(o => o.name).join(', ')));
      const flip = k => { picked[id] = now.includes(k) ? (p.count > 1 ? now.filter(x => x !== k) : now) : [...now, k].slice(-p.count); open.draw(); };
      return h('div', { class: due ? 'owed' : 'owed settled' }, h('b', {}, p.name), due || !p.note ? null : h('span', { class: 'fine' }, p.note),
        h('div', { class: 'row pills', role: 'group', 'aria-label': p.name }, (!many || all[id] ? p.options : p.options.filter((o, i) => i < 4 || now.includes(o.key))).map(o => btn(o.name, () => flip(o.key), { 'aria-pressed': String(now.includes(o.key)) })), many && !all[id] ? btn('More', () => { all[id] = true; open.draw(); }) : null),
        told.filter(o => o.does).map(o => h('span', { class: 'fine' }, `${o.name}: ${o.does}.`)),
        due || !same ? btn(now.length < p.count ? `Choose ${p.count - now.length} more` : due && same ? 'Keep' : 'Choose', async () => { if (took(await call('/api/party/choose', { key: m.key, kind: p.kind, answers: now }))) { delete picked[id]; load(); } }, { class: 'primary', disabled: now.length !== p.count }) : null);
    }

    /** One place: what is in it, a way to add to it, and under it whatever was tapped. */
    function place(m, kind, name, has) {
      const spare = (shop?.stash ?? []).filter(o => placeOf(o) === kind && o.fits.length), one = kind === 'armor' || kind === 'shield', most = kind === 'wondrous' ? m.gear.attunedMost : kind === 'belt' ? m.gear.beltMost : 0, used = kind === 'wondrous' ? m.gear.attuned : has.length;
      const at_ = slot?.kind === kind ? slot : null, now = at_ && has.find(g => g.id === at_.id), pressed = id => ({ 'aria-pressed': String(Boolean(at_) && at_.id === id) }), tap = id => () => { slot = at_ && at_.id === id ? null : { kind, id }; open.draw(); panel.querySelector('.a-chosen')?.scrollIntoView({ block: 'nearest' }); };
      const add = !one || !has.length ? h('button', { type: 'button', class: `a-slot a-empty${spare.length ? '' : ' dim'}`, onclick: tap(null), 'aria-label': `Add to ${name}, ${spare.length} spare`, ...pressed(null) }, spare.length ? `+ ${spare.length} spare` : has.length ? '+' : 'Empty') : null;
      const other = spare.filter(o => !now || o.key !== now.key);
      return h('div', { class: 'a-place' }, h('div', { class: 'a-place-name' }, h('b', {}, name), most ? h('span', { class: 'pips', title: `${kind === 'wondrous' ? 'Attuned to' : 'Carrying'} ${used} of ${most}` }, Array.from({ length: most }, (_, i) => h('i', { class: i < used ? 'on' : '' }))) : null),
        h('div', { class: 'a-worn' }, has.map(g => h('button', { type: 'button', class: `a-slot${RARITY[g.rarity] ? ' magic' : ''}`, onclick: tap(g.id), ...pressed(g.id) }, g.name)), add),
        at_ && (now || at_.id === null) ? h('div', { class: 'a-chosen' }, now ? h('div', { class: 'row between' }, h('div', { class: 'grow' }, grade({ rarity: now.rarity, attune: now.attuned }), h('span', { class: 'fine' }, now.detail)), btn('Take off', () => wear(null, now.id))) : null,
          other.map(o => { const f = o.fits.find(x => x.key === m.key), swap = Boolean(now), no = f && !f.can && !swap; return h('div', { class: 'row between' }, h('div', { class: 'grow' }, h('b', { class: o.magic ? 'magic' : '' }, o.name, o.qty > 1 ? ` ×${o.qty}` : ''), grade(o), h('span', { class: 'fine' }, no ? f.why : !o.magic && !swap && f?.after != null ? `AC ${f.before} → ${f.after}` : o.detail)), btn(swap ? 'Swap' : 'Use', () => wear(o.id, now?.id), { disabled: Boolean(no) })); }),
          !other.length && !now ? h('div', { class: 'row between' }, h('span', { class: 'fine' }, 'Nothing spare.'), btn('Shop', () => use('merchant'))) : null) : null);
    }
  }

  // --------------------------------------------------------------- the library
  /** Where a wizard copies spells into their book: the free ones of each level first, then for gold. */
  async function library(key) {
    asked = 'library'; let all = (await call('/api/library/list'))?.library, at = key, level = null, told = null; if (!all || asked !== 'library') return;
    const copy = async (w, s) => { if (C.gold < s.price) { showToast(`That costs ${s.price} gold, and you have ${C.gold}.`); return; } const v = await call('/api/library/copy', { key: w.key, spell: s.name }); if (!v) return; all = v.library ?? all; took(v); showToast(`${s.name} is in ${first(w.name)}'s book.`); };
    sheet('library', 'Library', () => {
      const w = all.find(x => x.key === at) ?? all[0]; if (!w) return [h('p', { class: 'fine' }, 'Nobody here keeps a spellbook. A wizard would.')]; at = w.key;
      const levels = [...new Set(w.spells.map(s => s.level))].sort((a, b) => a - b); if (!levels.includes(level)) level = levels.at(-1);
      return [
        all.length > 1 ? h('div', { class: 'people', role: 'group', 'aria-label': 'Wizards' }, all.map(x => h('button', { type: 'button', 'aria-pressed': String(x.key === at), onclick: () => { at = x.key; open.draw(); } }, face(x), h('b', {}, first(x.name))))) : null,
        h('div', { class: 'row between' }, h('div', {}, h('h3', {}, `${first(w.name)}'s book`), h('span', { class: 'fine' }, `${plural(w.written.length, 'spell')}${w.free ? `, ${w.free} more for free` : ''}${w.savant ? `, ${w.savant} Evocation free` : ''}`)), btn('Prepare spells', () => window.Spellbook.open(w.key, { onError: showToast, onSaved: async () => took(await call('/api/campaign/state')) }))),
        levels.length ? h('div', { class: 'row pills', role: 'group' }, levels.map(l => btn(`Level ${l}`, () => { level = l; told = null; open.draw(); }, { 'aria-pressed': String(l === level) }))) : h('p', { class: 'fine' }, 'Everything the library has is in the book.'),
        w.spells.filter(s => s.level === level).map(s => h('div', { class: 'card tall' }, h('div', { class: 'row' }, h('button', { type: 'button', class: 'a-tell grow', 'aria-expanded': String(told === s.name), onclick: () => { told = told === s.name ? null : s.name; open.draw(); } }, h('b', {}, s.name), h('span', { class: 'fine' }, [s.school, { action: null, 'bonus-action': 'Bonus action', reaction: 'Reaction' }[s.castingTime] ?? (s.castingTime === 'action' ? null : s.castingTime), s.range, s.concentration && 'Concentration'].filter(Boolean).join(' · '))), btn(s.price ? `${s.price} gold` : 'Copy, free', () => copy(w, s), { class: C.gold < s.price ? 'dim' : '', 'aria-label': `Copy ${s.name}, ${s.price ? `${s.price} gold` : 'free'}` })), told === s.name ? h('p', { class: 'fine' }, s.description) : null)),
      ];
    });
  }

  // ------------------------------------------------------ out on a mission, and home
  function between(rested) {
    const a = C.active;
    show('between', h('h1', {}, a.mission), C.story?.after && h('p', { class: 'lead' }, C.story.after), h('p', { class: 'fine' }, `Fight ${a.fight} of ${a.fights} is next.`),
      h('div', { class: 'cards' }, a.party.map(p => h('div', { class: `card${p.dead ? ' closed' : ''}` }, h('b', { class: 'grow' }, p.name), p.dead ? h('span', { class: 'wrong' }, 'Dead until the mission ends') : h('span', { class: 'hp' }, h('i', { style: `width:${Math.round(100 * p.hp / p.maxHp)}%` }), h('span', {}, `${p.hp} / ${p.maxHp}`))))),
      rested?.length ? h('div', { class: 'fine' }, rested.map(l => h('div', {}, l))) : null,
      (a.recall ?? []).map(recallCard),
      h('div', { class: 'adv-foot' }, sure('Turn back', { ask: 'Turn back now? It counts as a failed mission: no pay, and no rest.', yes: 'Turn back', no: 'Keep going' }, async () => go(await call('/api/mission/abandon', {}))), btn(a.rested ? 'Already rested' : 'Take a short rest', async () => go(await call('/api/mission/rest', {})), { disabled: a.rested }), btn('Go on', async () => go(await call('/api/mission/next', {}), { fresh: true }), { class: 'primary', 'data-first': true })));
  }
  /** A wizard's Memorize Spell, at the rest between fights: one prepared spell for another in the book. */
  function recallCard(r) {
    const list = (names, what) => h('select', { 'aria-label': what }, names.map(n => h('option', { value: n }, n))), out = list(r.out, 'Forget'), into = list(r.into, 'Prepare');
    return h('div', { class: 'card tall' }, h('b', {}, `${first(r.name)} can change one spell`), h('div', { class: 'row' }, out, h('span', {}, 'becomes'), into, btn('Change', async () => { const v = await call('/api/mission/recall', { key: r.key, out: out.value, into: into.value }); if (v) { showToast(`${into.value} instead of ${out.value}.`); go(v); } })));
  }
  function rewards(pick) {
    const r = C.rewards, won = r.outcome === 'cleared', wait = r.choose.length > 0 && !pick;
    show('rewards', h('h1', {}, won ? `${r.mission}: done` : `${r.mission}: failed`), h('p', { class: 'lead' }, won ? C.story?.after ?? 'The road home feels shorter.' : 'Whoever could still walk carried the rest.'),
      won ? h('ul', { class: 'loot' }, h('li', {}, h('b', {}, `${r.gold} gold`)), r.items.map(i => h('li', {}, i)), r.newLevel && h('li', { class: 'magic' }, `Everybody reaches level ${r.newLevel}`)) : h('p', {}, 'No pay for this one, and nobody got any rest out of it.'),
      r.choose.length ? [h('h3', {}, 'Choose one to keep'), h('div', { class: 'cards' }, r.choose.map(w => h('button', { type: 'button', class: 'card tall pick', 'aria-pressed': String(w.key === pick), onclick: () => rewards(w.key) }, h('b', { class: 'magic' }, w.name), grade(w), h('span', { class: 'fine' }, w.detail), w.about && h('span', { class: 'say' }, w.about), h('span', { class: 'fine' }, `For ${w.fits.filter(f => f.can).map(f => first(f.name)).join(', ') || 'nobody in the party yet'}`))))] : null,
      r.fallen.length ? h('p', { class: 'wrong' }, `${r.fallen.join(' and ')} fell. They will recover, but they are worn out.`) : null, r.lost.length ? h('p', { class: 'wrong big' }, `${r.lost.join(' and ')} will not be coming back. Their gear is with you.`) : null,
      h('div', { class: 'adv-foot' }, btn(wait ? 'Choose one first' : 'Back to the tavern', async () => go(await call('/api/rewards/claim', pick ? { pick } : {})), { class: 'primary', 'data-first': true, disabled: wait })));
  }
  const lost = () => show('lost', h('h1', {}, 'The campaign is over'), h('p', { class: 'lead' }, 'Nobody is left to send, and there is not enough gold to hire anyone.'), h('p', { class: 'say' }, `“${pick(lines?.barkeep?.['hero-lost']) || 'I remember every one.'}”`), h('div', { class: 'adv-foot' }, btn('Title screen', title), btn('Start again', founding, { class: 'primary', 'data-first': true })));

  /** Escape and the phone's Back, over the tavern and its pages: shut the panel, or take the question back. */
  function back() {
    if (!covering()) return false;
    const ask = page.hidden ? null : page.querySelector('.a-ask button'); if (ask) { ask.click(); return true; }
    if (open?.back) { open.back(); return true; }
    if (shut()) return true;
    if (!page.hidden && page.dataset.name === 'party') { title(); return true; }
    return page.hidden || page.dataset.name !== 'title';
  }
  window.Adventure = { title, onward, back, covering, get phase() { return phase; }, get tavern() { return tavern; }, inFight: () => phase === 'fight', begin: go };
})();
