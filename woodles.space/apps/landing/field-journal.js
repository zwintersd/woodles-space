/* field notes' journal page: carillon's momentary sample, on the front door.
   a classic script — apps/landing has no build step and can't import
   apps/planner, so the keys and shapes below are carillon's, and
   packages/sync/src/landing.test.ts asserts the two agree.

   it writes exactly one thing: a moment into carillon's own ledger
   (planner.observations.v1), under the id carillon would have given it, so
   the sampler there and this page are one record. everything else it reads
   and never touches — carillon's settings and labels, thinking about's shelf,
   data's collections. the stained-glass light at the bottom is only paint. */
(function () {
  'use strict';

  var OBSERVATIONS_KEY = 'planner.observations.v1';
  var SETTINGS_KEY = 'planner.settings.v1';
  var SHELF_KEY = 'thinking-about.shelf.v1';
  var COLLECTIONS_KEY = 'woodles.data.collections.v1';
  var GLASS_KEY = 'woodles-landing-glass-v1';

  var root = document.getElementById('fn-journal');
  if (!root) return;
  var $ = function (id) { return document.getElementById(id); };

  /* ── carillon's vocabulary, as of apps/planner/src/lib/instrument.ts ── */
  var KINDS = [
    { kind: 'clinic', name: 'clinic / sessions', color: '#aa526b' },
    { kind: 'writing', name: 'writing', color: '#8061a8' },
    { kind: 'build', name: 'building', color: '#467f92' },
    { kind: 'movement', name: 'moving', color: '#98702f' },
    { kind: 'care', name: 'care / life', color: '#548068' },
    { kind: 'rest', name: 'resting', color: '#6676a0' }
  ];
  var DEFAULT_TAGS = KINDS.map(function (k) { return { id: k.kind, name: k.name, color: k.color, kind: k.kind }; });
  var KIND_NAMES = KINDS.map(function (k) { return k.kind; }).concat('elsewhere');

  /* ── small helpers ─────────────────────────────────────────────────── */
  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return undefined; }
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function toMinutes(hhmm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm));
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  }
  function timeFor(total) {
    var t = ((total % 1440) + 1440) % 1440;
    return pad(Math.floor(t / 60)) + ':' + pad(t % 60);
  }
  function display(hhmm) {
    var total = toMinutes(hhmm);
    var h = Math.floor(total / 60);
    return ((h % 12) || 12) + ':' + pad(total % 60) + ' ' + (h >= 12 ? 'pm' : 'am');
  }
  function isColor(v) { return typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v); }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  /* ── carillon's settings, read-only ────────────────────────────────── */
  function settings() {
    var saved = readJSON(SETTINGS_KEY);
    saved = saved && typeof saved === 'object' ? saved : {};
    var step = Number(saved.samplingIntervalMinutes);
    var tags = Array.isArray(saved.sampleTags) ? saved.sampleTags.filter(function (t) {
      return t && typeof t.id === 'string' && typeof t.name === 'string' && isColor(t.color);
    }).map(function (t) {
      return { id: t.id, name: t.name, color: t.color, kind: KIND_NAMES.indexOf(t.kind) >= 0 ? t.kind : 'elsewhere' };
    }) : null;
    var rf = saved.rapidFire && typeof saved.rapidFire === 'object' ? saved.rapidFire : {};
    var whole = function (v, max) { return typeof v === 'number' && v % 1 === 0 && v >= 0 && v <= max ? v : 0; };
    var flag = function (v, d) { return typeof v === 'boolean' ? v : d; };
    return {
      step: step >= 1 && step <= 120 && step % 1 === 0 ? step : 15,
      wake: isNaN(toMinutes(saved.wakeAnchor)) ? '07:00' : saved.wakeAnchor,
      sleep: isNaN(toMinutes(saved.sleepAnchor)) ? '22:30' : saved.sleepAnchor,
      tags: tags || DEFAULT_TAGS,
      rapid: {
        size: whole(rf.size, 60), maxPicks: whole(rf.maxPicks, 60),
        refill: flag(rf.refill, true), shuffle: flag(rf.shuffle, true),
        saveOnFinish: flag(rf.saveOnFinish, true), keepPassed: flag(rf.keepPassed, true)
      },
      source: typeof saved.rapidFireSource === 'string' ? saved.rapidFireSource : ''
    };
  }

  /* the row of the sampling day that holds this minute — carillon's
     buildDayIntervals, for "current" only. null outside sampling hours. */
  function currentInterval(now, s) {
    var start = toMinutes(s.wake);
    var end = toMinutes(s.sleep);
    if (end <= start) end += 1440;
    var ref = now.getHours() * 60 + now.getMinutes();
    for (var c = start; c < end; c += s.step) {
      if (ref >= c && ref < c + s.step) {
        return { date: dateKey(now), start: timeFor(c), end: timeFor(Math.min(c + s.step, end)) };
      }
    }
    return null;
  }
  function obsId(date, start) { return 'observation-' + date + '@' + start; }

  /* ── the ledger ────────────────────────────────────────────────────── */
  function ledger() {
    var list = readJSON(OBSERVATIONS_KEY);
    if (list === null) return [];
    return Array.isArray(list) ? list : undefined; /* undefined: unreadable — never write over it */
  }

  /* ── state ─────────────────────────────────────────────────────────── */
  var state = {
    interval: null,
    formKey: '',
    text: '',
    tagId: '',
    endorsement: null,
    dirty: false,
    viewDate: dateKey(new Date()),
    freshId: '',
    rapid: null
  };
  var S = settings();

  var textEl = $('fn-moment-text');
  var statusEl = $('fn-moment-status');
  var saveEl = $('fn-moment-save');
  var labelsEl = $('fn-labels');

  function setStatus(msg) { statusEl.textContent = msg; }
  function idleStatus() {
    if (!state.interval) return 'Outside sampling hours (' + display(S.wake) + ' to ' + display(S.sleep) + ').';
    return 'Your words first. Add a label if it helps.';
  }
  function chosenTag() {
    for (var i = 0; i < S.tags.length; i++) if (S.tags[i].id === state.tagId) return S.tags[i];
    return null;
  }

  /* ── the form ──────────────────────────────────────────────────────── */
  function existingFor(interval) {
    var list = ledger();
    if (!list || !interval) return null;
    var id = obsId(interval.date, interval.start);
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  function adoptInterval(interval) {
    var key = interval ? interval.date + '@' + interval.start : '';
    var changed = key !== state.formKey;
    state.interval = interval;
    if (!changed) return;
    state.formKey = key;
    /* a half-written thought follows you into the next interval; an untouched form takes on what's there */
    if (state.dirty) return;
    var own = existingFor(interval);
    state.text = own && typeof own.label === 'string' ? own.label : '';
    state.tagId = own && own.sampleTag && typeof own.sampleTag.id === 'string' ? own.sampleTag.id : '';
    state.endorsement = own && own.endorsement ? own.endorsement : null;
    textEl.value = state.text;
  }

  function renderForm() {
    var interval = state.interval;
    var timeEl = $('fn-moment-time');
    timeEl.textContent = interval ? display(interval.start) + '–' + display(interval.end) : 'between samples';
    $('fn-moment-q').textContent = 'What’s happening now?';
    var own = existingFor(interval);
    var editing = Boolean(own);
    saveEl.textContent = editing ? 'Save changes' : 'Save moment';
    textEl.disabled = !interval;
    saveEl.disabled = !interval || !(state.text.trim() || state.endorsement);
    renderLabels();
    renderEndorsed();
    var tag = chosenTag();
    root.style.setProperty('--moment-color', tag ? tag.color : 'var(--fn-stamp)');
    if (!statusEl.dataset.hold) setStatus(idleStatus());
  }

  function renderLabels() {
    labelsEl.replaceChildren();
    var none = el('button', 'fn-tag', 'No label');
    none.type = 'button';
    none.setAttribute('aria-pressed', String(!state.tagId));
    none.disabled = !state.interval;
    none.addEventListener('click', function () { state.tagId = ''; state.dirty = true; clearHold(); renderForm(); });
    labelsEl.appendChild(none);
    S.tags.forEach(function (tag) {
      var b = el('button', 'fn-tag');
      b.type = 'button';
      b.style.setProperty('--tag-color', tag.color);
      b.setAttribute('aria-pressed', String(state.tagId === tag.id));
      b.disabled = !state.interval;
      b.appendChild(el('i'));
      b.appendChild(document.createTextNode(tag.name));
      b.addEventListener('click', function () { state.tagId = tag.id; state.dirty = true; clearHold(); renderForm(); });
      labelsEl.appendChild(b);
    });
    var saved = state.tagId && !chosenTag() ? state.tagId : '';
    if (saved) labelsEl.appendChild(el('span', 'fn-tag-retired', 'saved label'));
  }

  function renderEndorsed() {
    var box = $('fn-endorsed');
    var open = $('fn-rapid-open');
    box.replaceChildren();
    if (state.endorsement) {
      box.hidden = false;
      open.hidden = true;
      box.appendChild(el('span', 'fn-endorsed-kicker', 'picked · ' + endorsementSummary(state.endorsement)));
      state.endorsement.picks.forEach(function (p) { box.appendChild(el('span', 'fn-endorsed-pick', p.label)); });
      var remove = el('button', 'fn-link', 'remove');
      remove.type = 'button';
      remove.addEventListener('click', function () { state.endorsement = null; state.dirty = true; clearHold(); renderForm(); });
      box.appendChild(remove);
    } else {
      box.hidden = true;
      open.hidden = !state.interval || rapidSources().length === 0;
    }
  }

  function clearHold() { delete statusEl.dataset.hold; }
  function hold(msg) { statusEl.dataset.hold = '1'; setStatus(msg); }

  textEl.addEventListener('input', function () {
    state.text = textEl.value;
    state.dirty = true;
    clearHold();
    saveEl.disabled = !state.interval || !(state.text.trim() || state.endorsement);
    setStatus(idleStatus());
  });

  /* ── saving: one upsert into carillon's ledger ─────────────────────── */
  function save() {
    var interval = state.interval;
    var text = state.text.trim() || (state.endorsement ? endorsementLabel(state.endorsement) : '');
    if (!interval || !text) return;
    var list = ledger();
    if (list === undefined) { hold('Carillon’s moments couldn’t be read, so nothing was written.'); return; }
    var id = obsId(interval.date, interval.start);
    var tag = chosenTag();
    var index = -1;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) { index = i; break; }
    var existing = index >= 0 ? list[index] : null;
    var now = new Date().toISOString();
    var record = {};
    if (existing) for (var k in existing) record[k] = existing[k];
    record.id = id;
    record.date = interval.date;
    record.intervalStart = interval.start;
    record.source = existing && existing.source ? existing.source : 'live';
    record.kind = tag ? tag.kind : 'elsewhere';
    record.label = text;
    record.sampleTag = tag ? { id: tag.id, name: tag.name, color: tag.color, kind: tag.kind } : null;
    if (state.endorsement) record.endorsement = state.endorsement; else delete record.endorsement;
    record.intervalMinutes = existing && existing.intervalMinutes ? existing.intervalMinutes : S.step;
    record.capturedAt = existing && existing.capturedAt ? existing.capturedAt : now;
    record.updatedAt = now;
    if (existing) list[index] = record; else list.push(record);
    try {
      localStorage.setItem(OBSERVATIONS_KEY, JSON.stringify(list));
    } catch (e) {
      hold('This device is out of room, so the moment wasn’t saved.');
      return;
    }
    state.text = text;
    textEl.value = text;
    state.dirty = false;
    state.freshId = id;
    state.viewDate = interval.date;
    hold(existing ? 'Changes saved.' : 'Moment saved.');
    renderForm();
    renderLog();
  }
  $('fn-moment').addEventListener('submit', function (e) { e.preventDefault(); save(); });

  /* ── rapid fire: carillon's rapidFire.ts, on one page ──────────────── */
  function cleanItems(items) {
    var seen = {};
    return items.reduce(function (out, item) {
      var label = typeof item.label === 'string' ? item.label.trim() : '';
      var key = label.toLowerCase();
      if (!label || seen[key]) return out;
      seen[key] = 1;
      out.push({ id: String(item.id), label: label, color: isColor(item.color) ? item.color : '' });
      return out;
    }, []);
  }
  function rapidSources() {
    var out = [];
    var shelf = readJSON(SHELF_KEY);
    if (shelf && shelf.version === 1 && Array.isArray(shelf.entries)) {
      var items = cleanItems(shelf.entries.map(function (e) { return { id: e.id, label: e.title, color: e.color }; }));
      if (items.length) out.push({ key: 'thinking-about', kind: 'thinking-about', title: 'Thinking About', items: items });
    }
    var blob = readJSON(COLLECTIONS_KEY);
    var collections = blob && blob.woodles === 'woodles-persistence' && blob.data && Array.isArray(blob.data.collections) ? blob.data.collections : [];
    collections.forEach(function (c) {
      if (!c || typeof c.id !== 'string' || !Array.isArray(c.fields) || !Array.isArray(c.records)) return;
      var primary = c.fields.filter(function (f) { return f && f.primary; })[0];
      if (!primary) return;
      var hidden = c.views && c.views.table && Array.isArray(c.views.table.hiddenRecords) ? c.views.table.hiddenRecords : [];
      var items = cleanItems(c.records.filter(function (r) { return r && hidden.indexOf(r.id) < 0; }).map(function (r) {
        var v = r.values ? r.values[primary.id] : '';
        return { id: r.id, label: typeof v === 'string' ? v : '' };
      }));
      if (items.length) out.push({ key: 'collection:' + c.id, kind: 'collection', id: c.id, title: String(c.title || 'Collection'), items: items });
    });
    return out;
  }
  function shuffle(list) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }
  function slotsFor() { return S.rapid.size || 12; }
  function deal(source) {
    var deck = source.items.slice();
    if (S.rapid.shuffle) shuffle(deck);
    var slots = deck.slice(0, Math.max(1, slotsFor()));
    return { source: source, slots: slots, pool: deck.slice(slots.length), picks: [], seen: slots.map(function (i) { return i.id; }), total: deck.length };
  }
  function pickSlot(round, slot) {
    var item = round.slots[slot];
    if (!item) return;
    round.picks.push(item);
    if (!S.rapid.refill) { round.slots[slot] = null; return; }
    var next = round.pool.shift() || null;
    round.slots[slot] = next;
    if (next && round.seen.indexOf(next.id) < 0) round.seen.push(next.id);
  }
  function unpick(round, id) {
    var item = null;
    round.picks = round.picks.filter(function (p) { if (p.id === id) item = p; return p.id !== id; });
    if (!item) return;
    var empty = round.slots.indexOf(null);
    if (empty < 0) round.pool.unshift(item); else round.slots[empty] = item;
  }
  function toEndorsement(round) {
    var seen = round.seen;
    var passed = [];
    round.slots.concat(round.pool).forEach(function (i) { if (i && seen.indexOf(i.id) >= 0) passed.push({ id: i.id, label: i.label }); });
    var src = { kind: round.source.kind, title: round.source.title };
    if (round.source.id) src.id = round.source.id;
    var out = { source: src, picks: round.picks.map(function (p) { return { id: p.id, label: p.label }; }), shown: seen.length, pool: round.total };
    if (S.rapid.keepPassed) out.passed = passed;
    return out;
  }
  function endorsementLabel(e) {
    return e.picks.length ? e.picks.map(function (p) { return p.label; }).join(', ') : 'Nothing fit · ' + e.source.title;
  }
  function endorsementSummary(e) {
    return e.picks.length + ' of ' + e.shown + ' shown · ' + e.source.title;
  }

  function openRapid() {
    var sources = rapidSources();
    if (!sources.length || !state.interval) return;
    var chosen = sources.filter(function (s) { return s.key === S.source; })[0] || sources[0];
    state.rapid = { sources: sources, round: deal(chosen) };
    $('fn-moment-main').hidden = true;
    $('fn-rapid').hidden = false;
    var wrap = $('fn-rapid-source-wrap');
    var select = $('fn-rapid-source');
    wrap.hidden = sources.length < 2;
    select.replaceChildren();
    sources.forEach(function (s) {
      var o = el('option', '', s.title + ' · ' + s.items.length);
      o.value = s.key;
      o.selected = s.key === chosen.key;
      select.appendChild(o);
    });
    renderRapid();
    var first = $('fn-rapid-grid').querySelector('button');
    if (first) first.focus();
  }
  function closeRapid(returnFocus) {
    state.rapid = null;
    $('fn-rapid').hidden = true;
    $('fn-moment-main').hidden = false;
    if (returnFocus) textEl.focus();
  }
  function locked(round) { return S.rapid.maxPicks > 0 && round.picks.length >= S.rapid.maxPicks; }
  function renderRapid() {
    if (!state.rapid) return;
    var round = state.rapid.round;
    var grid = $('fn-rapid-grid');
    grid.setAttribute('aria-label', 'Candidates from ' + round.source.title);
    grid.replaceChildren();
    var isLocked = locked(round);
    round.slots.forEach(function (item, slot) {
      if (!item) { var gap = el('span', 'fn-chip fn-chip-spent'); gap.setAttribute('aria-hidden', 'true'); grid.appendChild(gap); return; }
      var b = el('button', 'fn-chip' + (isLocked ? ' fn-chip-locked' : ''));
      b.type = 'button';
      if (item.color) b.style.setProperty('--chip', item.color);
      b.setAttribute('aria-disabled', String(isLocked));
      b.appendChild(el('span', '', item.label));
      b.addEventListener('click', function () {
        if (locked(round)) return;
        pickSlot(round, slot);
        var next = round.slots[slot];
        $('fn-rapid-live').textContent = 'Picked ' + item.label + '.' + (next ? ' New: ' + next.label + '.' : '');
        renderRapid();
        var again = grid.children[slot];
        if (again && again.tagName === 'BUTTON') { again.classList.add('fn-chip-arrive'); again.focus(); }
        else { var any = grid.querySelector('button'); if (any) any.focus(); else $('fn-rapid-done').focus(); }
      });
      grid.appendChild(b);
    });
    var picked = $('fn-rapid-picked');
    picked.replaceChildren();
    picked.hidden = round.picks.length === 0;
    if (round.picks.length) {
      picked.appendChild(el('span', 'fn-endorsed-kicker', 'picked · ' + round.picks.length));
      round.picks.forEach(function (p) {
        var b = el('button', 'fn-picked-chip', p.label);
        b.type = 'button';
        b.setAttribute('aria-label', 'Put ' + p.label + ' back');
        b.appendChild(el('i', '', '×'));
        b.firstElementChild.setAttribute('aria-hidden', 'true');
        b.addEventListener('click', function () {
          unpick(round, p.id);
          $('fn-rapid-live').textContent = 'Put ' + p.label + ' back.';
          renderRapid();
        });
        picked.appendChild(b);
      });
    }
    var left = round.slots.filter(Boolean).length;
    var tally = isLocked
      ? 'That’s your ' + (S.rapid.maxPicks === 1 ? 'pick' : S.rapid.maxPicks) + '. Put one back to change it.'
      : left === 0 ? 'That’s all of them.'
      : !S.rapid.refill ? 'One page · ' + round.total + ' in the list'
      : round.pool.length ? round.pool.length + ' more behind these' : 'That’s the last of them';
    $('fn-rapid-tally').textContent = tally;
    var done = $('fn-rapid-done');
    done.textContent = isLocked || left === 0
      ? (S.rapid.saveOnFinish ? 'Save moment' : 'Done')
      : (round.picks.length ? 'Nothing left fits' : 'Nothing fits') + ' · ' + (S.rapid.saveOnFinish ? 'save' : 'done');
  }
  function finishRapid() {
    if (!state.rapid) return;
    state.endorsement = toEndorsement(state.rapid.round);
    if (!state.text.trim()) { state.text = endorsementLabel(state.endorsement); textEl.value = state.text; }
    state.dirty = true;
    closeRapid(false);
    if (S.rapid.saveOnFinish) save();
    else { hold('Picks added. Save the moment when you’re ready.'); renderForm(); saveEl.focus(); }
  }
  $('fn-rapid-open').addEventListener('click', openRapid);
  $('fn-rapid-back').addEventListener('click', function () { closeRapid(true); });
  $('fn-rapid-done').addEventListener('click', finishRapid);
  $('fn-rapid-source').addEventListener('change', function (e) {
    if (!state.rapid) return;
    var next = state.rapid.sources.filter(function (s) { return s.key === e.target.value; })[0];
    if (next) { state.rapid.round = deal(next); renderRapid(); }
  });
  $('fn-rapid').addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); closeRapid(true); } });

  /* ── the page: a day of moments, ruled and in order ────────────────── */
  var DAY_FORMAT = { weekday: 'long', month: 'long', day: 'numeric' };
  function dayLabel(key) {
    var today = dateKey(new Date());
    var yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    if (key === today) return 'today';
    if (key === dateKey(yesterday)) return 'yesterday';
    var p = key.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2], 12).toLocaleDateString('en-US', DAY_FORMAT).toLowerCase();
  }
  function shiftDay(key, by) {
    var p = key.split('-').map(Number);
    return dateKey(new Date(p[0], p[1] - 1, p[2] + by, 12));
  }
  /* a moment keeps its own snapshot of the label; older ones fall back to the kind's colour */
  function kindDefault(o) {
    for (var i = 0; i < KINDS.length; i++) if (KINDS[i].kind === o.kind) return KINDS[i];
    return null;
  }
  function tagColor(o) {
    if (o.sampleTag && isColor(o.sampleTag.color)) return o.sampleTag.color;
    if (o.sampleTag === null) return '';
    var d = kindDefault(o);
    return d ? d.color : '';
  }
  function tagName(o) {
    if (o.sampleTag && typeof o.sampleTag.name === 'string') return o.sampleTag.name;
    if (o.sampleTag === null) return '';
    var d = kindDefault(o);
    return d ? d.name : '';
  }
  function renderLog() {
    var list = ledger();
    var today = dateKey(new Date());
    var day = state.viewDate;
    $('fn-log-title').textContent = dayLabel(day);
    $('fn-day-next').disabled = day >= today;
    var log = $('fn-log');
    var empty = $('fn-log-empty');
    log.replaceChildren();
    if (list === undefined) {
      empty.hidden = false;
      empty.textContent = 'Carillon’s moments couldn’t be read on this device.';
      $('fn-log-count').textContent = '';
      return;
    }
    var rows = list.filter(function (o) { return o && o.date === day && typeof o.intervalStart === 'string' && !isNaN(toMinutes(o.intervalStart)); })
      .sort(function (a, b) { return toMinutes(a.intervalStart) - toMinutes(b.intervalStart); });
    $('fn-log-count').textContent = rows.length === 1 ? '1 moment' : rows.length + ' moments';
    empty.hidden = rows.length > 0;
    empty.textContent = day === today ? 'Nothing written on this page yet.' : 'Nothing was written on this day.';
    rows.forEach(function (o) {
      var li = el('li', 'fn-entry' + (o.id === state.freshId ? ' fn-entry-new' : ''));
      var time = el('time', 'fn-entry-time', display(o.intervalStart));
      li.appendChild(time);
      var color = tagColor(o);
      var gem = el('span', 'fn-gem' + (color ? '' : ' fn-gem-bare'));
      gem.setAttribute('aria-hidden', 'true');
      if (color) gem.style.setProperty('--gem', color);
      li.appendChild(gem);
      var body = el('div', 'fn-entry-body');
      body.appendChild(el('p', 'fn-entry-text', typeof o.label === 'string' ? o.label : ''));
      var bits = [];
      var name = tagName(o);
      if (name) bits.push(name);
      if (o.endorsement && Array.isArray(o.endorsement.picks)) {
        bits.push('picked ' + o.endorsement.picks.length + ' of ' + o.endorsement.shown + ' shown · ' + (o.endorsement.source && o.endorsement.source.title || ''));
      }
      if (bits.length) body.appendChild(el('p', 'fn-entry-meta', bits.join(' · ')));
      li.appendChild(body);
      log.appendChild(li);
    });
    state.freshId = '';
  }
  $('fn-day-prev').addEventListener('click', function () { state.viewDate = shiftDay(state.viewDate, -1); renderLog(); });
  $('fn-day-next').addEventListener('click', function () {
    var next = shiftDay(state.viewDate, 1);
    if (next <= dateKey(new Date())) { state.viewDate = next; renderLog(); }
  });

  /* ── stained glass: the light, tinted by carillon's own labels ─────── */
  var glass = $('fn-glass');
  var glassToggle = $('fn-glass-toggle');
  var glassOn = true;
  try { glassOn = localStorage.getItem(GLASS_KEY) !== 'off'; } catch (e) { /* unavailable: default on */ }
  function setGlass(on) {
    glassOn = on;
    glass.hidden = !on;
    glassToggle.setAttribute('aria-pressed', String(on));
  }
  glassToggle.addEventListener('click', function () {
    setGlass(!glassOn);
    try { localStorage.setItem(GLASS_KEY, glassOn ? 'on' : 'off'); } catch (e) { /* not kept */ }
  });

  /* a rhombic quarry lattice, one pane per carillon label colour, with a band
     of light baked in. drawn once on a small canvas and let the compositor
     scale it: the softness is free, and nothing is masked or re-rastered
     while it drifts. the band runs along (x + y), so the tile repeats
     without a seam. */
  function glassTile(colors) {
    var S = 512, W = 128, H = 256;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = S;
    var g = canvas.getContext('2d');
    if (!g) return '';
    for (var iy = -1; iy <= S / H + 1; iy++) {
      for (var ix = -1; ix <= S / W + 1; ix++) {
        for (var half = 0; half < 2; half++) {
          var cx = ix * W + (half ? W / 2 : 0);
          var cy = iy * H + (half ? H / 2 : 0);
          g.beginPath();
          g.moveTo(cx, cy - H / 2); g.lineTo(cx + W / 2, cy); g.lineTo(cx, cy + H / 2); g.lineTo(cx - W / 2, cy);
          g.closePath();
          g.fillStyle = colors[((ix & 3) * 3 + (iy & 1) * 5 + half * 2) % colors.length];
          g.fill();
          var sheen = g.createLinearGradient(cx - W / 2, cy - H / 2, cx + W / 2, cy + H / 2);
          sheen.addColorStop(0, 'rgba(255,255,255,.45)');
          sheen.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = sheen;
          g.fill();
          g.strokeStyle = 'rgba(29,20,36,.4)';
          g.lineWidth = 3;
          g.stroke();
        }
      }
    }
    var image = g.getImageData(0, 0, S, S);
    var px = image.data;
    for (var y = 0; y < S; y++) {
      for (var x = 0; x < S; x++) {
        var phase = ((x + y) / S) % 1;
        var t = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
        var lit = Math.min(1, Math.max(0, (t - 0.55) / 0.4));
        px[(y * S + x) * 4 + 3] *= lit * lit * (3 - 2 * lit);
      }
    }
    g.putImageData(image, 0, 0);
    return 'url("' + canvas.toDataURL('image/png') + '")';
  }
  function paintGlass() {
    var colors = S.tags.map(function (t) { return t.color; });
    if (colors.length < 3) colors = colors.concat(DEFAULT_TAGS.map(function (t) { return t.color; }));
    var tile = glassTile(colors);
    if (tile) glass.style.setProperty('--fn-glass-tile', tile);
  }
  /* where the sun is: low and gold in the morning, rose by evening */
  function sunPosition() {
    var now = new Date();
    var hours = now.getHours() + now.getMinutes() / 60;
    var t = Math.min(1, Math.max(0, (hours - 6) / 15));
    glass.style.setProperty('--sun-x', (t * 2 - 1).toFixed(3));
    glass.style.setProperty('--sun-hue', String(Math.round(t < 0.5 ? 46 - t * 8 : 42 - (t - 0.5) * 48)));
  }

  /* ── keeping up ────────────────────────────────────────────────────── */
  var today = dateKey(new Date());
  function refresh() {
    var now = new Date();
    var current = dateKey(now);
    if (state.viewDate === today || state.viewDate > current) state.viewDate = current;
    today = current;
    adoptInterval(currentInterval(now, S));
    renderForm();
    renderLog();
  }
  function reread() {
    S = settings();
    paintGlass();
    refresh();
  }
  window.addEventListener('storage', function (e) {
    if (e.key === null || e.key === OBSERVATIONS_KEY || e.key === SETTINGS_KEY) reread();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { reread(); sunPosition(); }
  });
  /* the interval turns over, or midnight does: the page follows */
  setInterval(function () {
    sunPosition();
    if (document.visibilityState !== 'visible') return;
    var now = new Date();
    var next = currentInterval(now, S);
    if ((next ? next.date + '@' + next.start : '') !== state.formKey || dateKey(now) !== today) refresh();
  }, 30000);

  setGlass(glassOn);
  paintGlass();
  sunPosition();
  refresh();
})();
