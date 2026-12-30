/* Opens log PDFs, reads them, and lets the engineer check each borehole beside the page.
   Nothing reaches the project until the engineer confirms that borehole. */
(function () {
  'use strict';
  let S = null, A = null;                            // S: current reading session, A: helpers from app.js
  const VIEW = 1.5;
  const fresh = () => ({ files: [], pages: new Map(), bhs: [], skipped: [], at: 0, page: null, box: null, busy: '', stop: false, mode: 'down' });

  // Text of a page in template units, whatever the paper size.
  async function pageText(page, lib) {
    const v = page.getViewport({ scale: 1 }), t = await page.getTextContent(), M = v.transform; let how = 'PDF text';
    let items = t.items.filter(i => i.str && i.str.trim()).map(i => { const q = v.convertToViewportPoint(i.transform[4], i.transform[5]); return { s: i.str, x: q[0], y: q[1], w: i.width, h: Math.hypot(i.transform[2], i.transform[3]), r: Math.abs(M[1] * i.transform[0] + M[3] * i.transform[1]) > Math.abs(M[0] * i.transform[0] + M[2] * i.transform[1]) ? 1 : 0 }; });
    const count = items.length;
    // Some logs draw their lettering as pen strokes; only the filled-in header is text.
    if (!PLReader.formOf(items)) { const s = await PLStrokes.read(page, lib); if (PLReader.formOf(items.concat(s))) { items = items.concat(s); how = 'CAD lettering'; } }
    const form = PLReader.formOf(items);
    if (!form) return { count, items: null };
    const f = form === 'LOB' ? PLLob.locate(items) : PLOcr.locate(items.filter(i => !i.r).map(i => ({ s: i.s, b: { x0: i.x, y1: i.y } })), v.width);
    if (!f) return { count, items: null };
    const d = f.m * f.m + f.n * f.n, k = Math.sqrt(d);
    if (Math.abs(k - 1) < 0.004 && Math.hypot(f.tx, f.ty) < 1.5) return { count, how, form, items };
    return { count, how, form, map: f, items: items.map(i => { const u = i.x - f.tx, w = i.y - f.ty; return Object.assign({}, i, { x: (f.m * u + f.n * w) / d, y: (f.m * w - f.n * u) / d, w: i.w / k, h: i.h / k }); }) };
  }
  async function render(page, scale) {
    const v = page.getViewport({ scale }), c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
    await page.render({ canvas: c, viewport: v, intent: 'print' }).promise; return c;   // 'print' keeps going when the browser tab is hidden
  }
  const shrink = c => { const o = document.createElement('canvas'); o.width = 595 * VIEW; o.height = 842 * VIEW; const g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height); return o; };

  async function open(files, useOcr) {
    const s = S = fresh(); s.busy = 'Opening'; A.draw();
    const say = t => { s.busy = t; const e = document.getElementById('log-busy'); if (e) e.textContent = t; };
    const read = [], scans = [];
    try {
      const lib = await PLVendor.getPdf();
      for (const f of files) {
        let doc;
        try { doc = await lib.getDocument({ data: await f.arrayBuffer() }).promise; } catch (e) { s.skipped.push(f.name + ' could not be opened: ' + e.message); continue; }
        s.files.push(f.name);
        for (let n = 1; n <= doc.numPages && !s.stop; n++) {
          say('Reading ' + f.name + ', page ' + n + ' of ' + doc.numPages);
          const key = read.length + scans.length + s.skipped.length + 1, page = await doc.getPage(n), t = await pageText(page, lib).then(q => useOcr && q.form !== 'LOB' ? { count: 0, items: null } : q), id = s.files.length * 10000 + n;
          const info = { id, file: f.name, n, page, doc, how: 'PDF text' }; s.pages.set(id, info);
          const p = t.items ? PLReader.readPage(t.items, id) : null;
          if (p && p.scale) { info.map = t.map; info.how = t.how; read.push(p); }
          else if (p || t.count < 40) scans.push(info);
          else { s.pages.delete(id); s.skipped.push(f.name + ', page ' + n + ': not a borehole log this app recognises.'); }
        }
      }
      // Pages without usable text are read as images, a few at a time.
      let at = 0, done = 0; const team = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1), scans.length);
      const one = async slot => {
        while (at < scans.length && !s.stop) {
          const info = scans[at++]; say('Reading scanned pages: ' + done + ' of ' + scans.length + ' done');
          const w = info.page.getViewport({ scale: 1 }).width;
          const o = await PLOcr.readImage(await render(info.page, Math.min(5, 2000 / w)), null, slot); done++;
          if (!o.items) { s.pages.delete(info.id); s.skipped.push(info.file + ', page ' + info.n + ': ' + o.reason + ' Scanned pages can be read for the GIE form only.'); continue; }
          info.how = 'OCR'; info.canvas = shrink(o.page); read.push(PLReader.readPage(o.items, info.id));
        }
      };
      if (scans.length) { say('Starting OCR'); await Promise.all(Array.from({ length: team }, (x, i) => one(i))); await PLVendor.stopOcr(); }
      if (s.stop) s.skipped.push('Reading was stopped before the end. Boreholes may be incomplete.');
      say('Joining sheets');
      s.bhs = PLReader.group(read.sort((a, b) => a.page - b.page)).map(b => prepare(b, s));
      s.busy = '';
      if (S === s) { if (s.bhs.length) select(0); else A.draw(); }
    } catch (e) { s.busy = ''; s.skipped.push('Reading stopped: ' + (e.message || e)); await PLVendor.stopOcr(); if (S === s) A.draw(); }
  }
  // A borehole ready for review: editable values, rows for the calculation, and the points to check.
  function prepare(r, s) {
    const b = { read: r, state: 'open', edited: false, v: { id: r.id || '', e: r.e, n: r.n, gl: r.gl, wt: r.wt, wts: r.wts || '' }, checks: r.checks.map(c => Object.assign({}, c)), notes: r.notes, rows: [] };
    if (r.pages.some(p => s.pages.get(p).how === 'OCR')) b.checks.unshift({ key: 'ocr', text: 'Read by OCR from a scan. Compare every value with the page.', src: null, done: false });
    build(b, s.mode); return b;
  }
  function build(b, mode) { b.edited = false; b.checks.forEach(c => { if (c.loss !== undefined) { c.done = false; c.choice = ''; } }); b.rows = PLReader.toRows(b.read, mode).map(r => ({ top: r.top, depth: r.depth, n: r.n, grade: r.grade, desc: r.desc, nsf: false, why: r.why, si: r.si, loss: !!r.loss, soft: !!(r.guess || r.carried), src: b.read.strata[r.si].src, tsrc: r.test ? r.test.src : null })); }
  // True when a borehole no longer holds what was first read. Ticks alone do not count once it is confirmed.
  function isChanged(b, mode) {
    const of = x => JSON.stringify([x.v, x.rows.map(r => [r.depth, r.n, r.grade, r.nsf]), x.checks.map(c => [c.choice || '', b.state === 'done' || c.done])]);
    return b.state === 'skip' || of(b) !== of(prepare(b.read, Object.assign({}, S, { mode })));
  }
  // Puts boreholes back to the values first read from the log. Boreholes already in the project are not touched.
  function reset(list, mode) { S.mode = mode; list.forEach(b => { delete b.pick; Object.assign(b, prepare(b.read, S)); }); S.report = null; }
  const inProjectNote = l => l.some(b => b.state === 'done') ? 'What is already in the project stays as it is until you confirm again.' : '';
  async function resetOne(b) {
    if (!isChanged(b, S.mode)) { A.toast('Nothing to reset. These are the values read from the log.'); return; }
    if (!await PLAsk.ask({ title: 'Reset ' + (b.v.id || 'this borehole') + ' to the log reading?', text: ['Your edits, added or removed rows, core loss choices and ticks for it are lost.', inProjectNote([b])], ok: 'Reset', danger: true })) return;
    reset([b], S.mode); A.toast((b.v.id || 'Borehole') + ' is back to the log reading.'); A.draw();
  }
  async function resetAll() {
    const l = S.bhs.filter(b => isChanged(b, 'down'));
    if (!l.length && S.mode === 'down') { A.toast('Nothing to reset. These are the values read from the logs.'); return; }
    if (!await PLAsk.ask({ title: 'Reset ' + l.length + ' changed borehole' + (l.length === 1 ? '' : 's') + ' to the log reading?', text: ['Your edits, added or removed rows, core loss choices and ticks for them are lost, and "N between tests" returns to its default.', inProjectNote(l)], ok: 'Reset all', danger: true })) return;
    reset(l, 'down'); S.water = false; A.toast(l.length + ' borehole' + (l.length === 1 ? ' is' : 's are') + ' back to the log reading.'); A.draw();
  }
  // Core loss: the engineer decides what the interval counts as.
  const LOSS_WAYS = [['', 'Choose'], ['none', 'No friction or bearing'], ['above', 'Same as the layer above'], ['below', 'Same as the layer below'], ['own', 'Grade and N typed in the table']];
  function treatLoss(b, c, way) {
    const i = b.rows.findIndex(r => r.loss && r.si === c.loss), r = b.rows[i], q = b.rows[way === 'above' ? i - 1 : i + 1];
    c.choice = way; c.done = way !== ''; b.edited = true; if (!r || way === 'own') return;
    if (way === 'none' || way === '') { r.grade = way ? PL.CORE_LOSS : ''; r.n = ''; }
    else if (q) { r.grade = q.grade; r.n = q.n; } else { c.choice = ''; c.done = false; return; }
    r.why = r.desc + (way === 'none' ? ': no friction or bearing.' : way ? ': treated as the layer ' + way + '.' : ': choose how to treat it above.');
  }
  function select(i) { S.at = i; const b = S.bhs[i]; S.page = b.read.pages[0]; S.box = null; A.draw(); }

  // ---------- page picture ----------
  async function picture(holder, id) {
    const info = S.pages.get(id); if (!info) return;
    if (!info.canvas) {
      const c = await render(info.page, 3 * 595 / info.page.getViewport({ scale: 1 }).width);
      if (info.map) { const f = info.map, k = c.width / info.page.getViewport({ scale: 1 }).width; info.canvas = shrink(PLOcr.straighten(c, { a: f.m * k, b: f.n * k, c: -f.n * k, d: f.m * k, e: f.tx * k, f: f.ty * k })); } else info.canvas = shrink(c);
    }
    if (S && S.page === id) { holder.querySelectorAll('canvas').forEach(x => x.remove()); holder.prepend(info.canvas); }
  }
  let mark = () => {};
  function show(src) { if (!src) return; const turn = S.page !== src.page; S.box = src; if (turn) { S.page = src.page; A.draw(); } else mark(true); }

  function pagePane(b) {
    const h = A.h, spot = h('div', { class: 'spot' }), holder = h('div', { class: 'sheet' }, spot), frame = h('div', { class: 'sheet-frame' }, holder);
    mark = scroll => {
      const s = S.box; spot.style.display = s && s.page === S.page ? 'block' : 'none'; if (!s || s.page !== S.page) return;
      spot.style.left = s.x0 / 5.95 + '%'; spot.style.width = (s.x1 - s.x0) / 5.95 + '%'; spot.style.top = s.y0 / 8.42 + '%'; spot.style.height = (s.y1 - s.y0) / 8.42 + '%';
      if (scroll) { const t = s.y0 / 842 * holder.offsetHeight; if (t < frame.scrollTop + 30 || t > frame.scrollTop + frame.clientHeight - 60) frame.scrollTop = Math.max(0, t - frame.clientHeight / 3); }
    };
    picture(holder, S.page).then(() => mark(true)).catch(e => holder.append(h('p', { class: 'err' }, 'The page could not be drawn: ' + e.message)));
    const info = S.pages.get(S.page);
    return h('div', {}, h('div', { class: 'toolbar' }, b.read.pages.map((p, i) => h('button', { 'aria-pressed': p === S.page, class: p === S.page ? 'on' : '', onclick: () => { S.page = p; S.box = null; A.draw(); } }, 'Sheet ' + (i + 1))), h('span', { class: 'muted' }, info.file + ', page ' + info.n + ' (' + info.how + ')')), frame);
  }

  // ---------- review ----------
  const asBorehole = b => Object.assign(PL.newBorehole(), { id: String(b.v.id || '').trim(), e: b.v.e, n: b.v.n, gl: b.v.gl, wt: b.v.wt, wts: b.v.wts, start: 0, layers: b.rows.map(r => ({ depth: r.depth, n: r.n, grade: r.grade, desc: r.desc, nsf: r.nsf, ...(r.loss ? { loss: true } : {}) })) });
  const idKey = id => String(id || '').replace(/\s/g, '').toUpperCase();
  const inProject = b => A.project().boreholes.findIndex(y => idKey(y.id) === idKey(b.v.id));
  // Puts one checked borehole into the project. A borehole already there keeps its COL, actual ground level, assumed ground and sandwich choices.
  function addToProject(b) {
    const P = A.project(), x = asBorehole(b), info = b.read.pages.map(p => S.pages.get(p)), old = inProject(b);
    x.source = info[0].file + ', pages ' + info.map(i => i.n).join(', ') + ' (' + [...new Set(info.map(i => i.how))].join(', ') + ')';
    if (old >= 0) { const o = P.boreholes[old]; Object.assign(x, { id: o.id, cut: o.cut, agl: PL.isBlank(o.agl) ? '' : o.agl, ext: o.ext, sandwich: o.sandwich || {} }, o.hide ? { hide: true } : {}); P.boreholes[old] = x; } else P.boreholes.push(x);
    b.state = 'done'; b.edited = false; return x;
  }
  async function confirmBh(b) {
    const old = inProject(b);
    if (old >= 0 && !await PLAsk.ask({ title: 'Replace ' + A.project().boreholes[old].id + ' in the project?', text: 'It is already in the project. Its layers and levels are replaced with this log. Its COL level is kept.', ok: 'Replace', danger: true })) return;
    const x = addToProject(b); A.changed();
    const next = S.bhs.findIndex(y => y.state === 'open'); A.toast(x.id + ' added to the project.');
    if (next >= 0) select(next); else A.draw();
  }

  // Grades offered for a layer: those of the active design parameter set, then any others, which give no length yet.
  function gradeChoices(P, rows) {
    const key = g => String(g).trim().toUpperCase(), seen = new Set(), take = l => l.filter(g => g && !seen.has(key(g)) && seen.add(key(g)));
    const set = take(PL.activeRules(P).flatMap(PL.gradesOf)), loss = take(rows.some(r => r.loss || key(r.grade) === key(PL.CORE_LOSS)) ? [PL.CORE_LOSS] : []);
    return { set: set.concat(loss), other: take([...rows.map(r => r.grade), ...PLReader.GRADES]) };
  }

  // ---------- batch confirm ----------
  // A listed water reading can be accepted for many boreholes at once. A reading at ground level, and every other
  // point, still has to be settled on the borehole's own page.
  const bulkWater = (b, c) => c.key === 'head.wt' && PL.waterReadings(b.v).length > 0 && PL.num(b.v.wt) > 0;
  function batchStatus(bhs, water) {
    return bhs.map(b => {
      const open = b.checks.filter(c => !c.done), hard = open.filter(c => !bulkWater(b, c)), id = idKey(b.v.id), r = { b, open, replaces: inProject(b) >= 0 };
      if (b.state === 'skip') return Object.assign(r, { kind: 'skip', text: 'Left out' });
      if (b.state === 'done' && !b.edited) return Object.assign(r, { kind: 'done', text: 'Confirmed' });
      if (!id) return Object.assign(r, { kind: 'review', text: 'No borehole ID' });
      const twin = bhs.find(y => y !== b && y.state !== 'skip' && idKey(y.v.id) === id), more = hard.map(c => c.text);
      if (twin) more.unshift('Another borehole has the same ID, in ' + S.pages.get(twin.read.pages[0]).file + '. Change one ID or leave one out.');
      if (more.length) return Object.assign(r, { kind: 'review', text: more.join(' ') });
      if (open.length && !water) return Object.assign(r, { kind: 'water', text: 'Water level to accept' });
      return Object.assign(r, { kind: 'ready', text: (b.state === 'done' ? 'Ready, changed since it was confirmed' : 'Ready') + (r.replaces ? '. Replaces the one in the project' : '') });
    });
  }
  async function confirmMany(rows) {
    const go = rows.filter(r => r.kind === 'ready' && r.b.pick !== false); if (!go.length) return null;
    const over = go.filter(r => r.replaces);
    if (over.length && !await PLAsk.ask({ title: 'Replace ' + over.length + ' borehole' + (over.length > 1 ? 's' : '') + ' in the project?', text: ['Already in the project: ' + over.map(r => r.b.v.id).join(', ') + '.', 'Their layers and levels are replaced with these logs. COL levels are kept.'], ok: 'Replace and confirm', danger: true })) return null;
    const added = go.map(r => { r.b.checks.forEach(c => { c.done = true; }); return addToProject(r.b); }); A.changed();
    return S.report = { ids: added.map(x => x.id), replaced: over.length };
  }
  function batchPane() {
    const h = A.h, rows = batchStatus(S.bhs, S.water), P = A.project(), ready = rows.filter(r => r.kind === 'ready'), chosen = ready.filter(r => r.b.pick !== false);
    const waterAsk = rows.filter(r => r.b.state !== 'skip' && r.open.some(c => bulkWater(r.b, c))).length, num = v => h('td', { class: 'num' }, typeof v === 'number' ? v.toFixed(2) : v || '-');
    const all = on => { ready.forEach(r => { r.b.pick = on; }); A.draw(); };
    const report = () => {
      const R = S.report; if (!R) return null; const now = P.boreholes.filter(x => R.ids.includes(x.id)), noCol = P.piles.length && P.piles.every(p => !PL.isBlank(p.col)) ? 0 : now.filter(x => PL.isBlank(x.cut)).length, bad = now.filter(x => !PL.boreholeProblems(P, x).ok);
      return h('div', { class: 'box info', role: 'status' }, h('strong', {}, R.ids.length + ' borehole' + (R.ids.length > 1 ? 's are' : ' is') + ' now in the project' + (R.replaced ? ', ' + R.replaced + ' replaced' : '') + '.'), ' Results, sandwiched layers and the plan use them from now on.',
        noCol ? h('p', { class: 'msg wrn' }, noCol + ' of them ' + (noCol > 1 ? 'have' : 'has') + ' no COL level yet. Enter it on the Boreholes screen, or on the pile type.') : null,
        bad.length ? h('p', { class: 'msg wrn' }, 'These give no length until corrected: ' + bad.map(x => x.id).join(', ') + '.') : null,
        h('div', { class: 'toolbar', style: 'margin:8px 0 0' }, h('button', { onclick: () => A.go('boreholes') }, 'See boreholes'), h('button', { onclick: () => A.go('results') }, 'See results')));
    };
    return h('section', { class: 'panel' }, h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, 'Batch confirm'), h('button', { style: 'margin-left:auto', onclick: () => { S.batch = false; A.draw(); } }, 'Back to one by one')),
      h('p', { class: 'muted' }, 'Confirms several boreholes together. Compare these values with the logs first. Boreholes with other points to settle must be reviewed one by one.'), report(),
      waterAsk ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!S.water, onchange: e => { S.water = e.target.checked; A.draw(); } }), 'I accept the water levels shown (' + waterAsk + ' borehole' + (waterAsk > 1 ? 's' : '') + ' with recorded readings)') : null,
      h('div', { class: 'toolbar', style: 'margin-top:10px' }, h('button', { class: 'primary', disabled: !chosen.length, onclick: async () => { const r = await confirmMany(rows); if (r) { A.toast(r.ids.length + ' boreholes added to the project.'); A.draw(); } } }, 'Confirm ' + chosen.length + ' borehole' + (chosen.length === 1 ? '' : 's')),
        h('button', { disabled: chosen.length === ready.length, onclick: () => all(true) }, 'Select all ready'), h('button', { disabled: !chosen.length, onclick: () => all(false) }, 'Select none'),
        h('span', { class: 'muted' }, [['ready', 'ready'], ['water', 'waiting for the water level'], ['review', 'to review'], ['done', 'confirmed'], ['skip', 'left out']].map(([k, t]) => { const n = rows.filter(r => r.kind === k).length; return n ? n + ' ' + t : ''; }).filter(Boolean).join(', '))),
      h('div', { class: 'scroll' }, h('table', { class: 'batch' }, h('thead', {}, h('tr', {}, ['', 'Borehole', 'Ground RL', 'Water depth (m)', 'Log depth (m)', 'Layers', 'Grades', 'Status', ''].map((t, i) => h('th', { class: i > 1 && i < 6 ? 'num' : '' }, t)))),
        h('tbody', {}, rows.map((r, i) => {
          const b = r.b, x = asBorehole(b), top = PL.highestWater(b.v), wt = PL.num(b.v.wt), many = PL.waterReadings(b.v).length, p = PL.boreholeProblems(Object.assign({}, P, { boreholes: [x] }), x), bad = r.kind === 'ready' || r.kind === 'water' ? Object.keys(p.rows).map(k => 'Row ' + (Number(k) + 1) + ': ' + p.rows[k][0]).concat(p.head) : [];
          return h('tr', {}, h('td', {}, h('input', { type: 'checkbox', disabled: r.kind !== 'ready', checked: r.kind === 'ready' && b.pick !== false, 'aria-label': 'Confirm ' + (b.v.id || 'borehole without an ID'), onchange: e => { b.pick = e.target.checked; A.draw(); } })),
            h('td', {}, b.v.id || 'No ID'), num(b.v.gl), h('td', { class: 'num' }, Number.isNaN(wt) ? '-' : wt.toFixed(2), many > 1 ? h('div', { class: 'msg ' + (wt > top.v ? 'wrn' : 'muted') }, wt > top.v ? 'highest is ' + top.v.toFixed(2) : 'highest of ' + many) : null),
            num(b.rows.length ? PL.num(b.rows[b.rows.length - 1].depth) : ''), h('td', { class: 'num' }, b.rows.length), h('td', {}, [...new Set(b.rows.map(q => q.grade || 'blank'))].join(', ')),
            h('td', { class: 'msg ' + ({ ready: 'okt', done: 'okt', review: 'wrn', water: 'wrn' }[r.kind] || 'muted') }, r.text, bad.length ? h('div', { class: 'wrn' }, 'No length until corrected. ' + bad[0] + (bad.length > 1 ? ' (+' + (bad.length - 1) + ' more)' : '')) : null),
            h('td', {}, h('button', { class: 'quiet', 'aria-label': 'Review ' + (b.v.id || 'borehole'), onclick: () => { S.batch = false; select(i); } }, 'Review')));
        })))));
  }
  // Every borehole in the project, with the choice of showing it on the plan.
  function showPanel() {
    const h = A.h, named = A.project().boreholes.filter(b => idKey(b.id)); if (!named.length) return null;
    const wait = S && !S.busy ? S.bhs.filter(b => b.state !== 'skip' && idKey(b.v.id) && inProject(b) < 0).map(b => b.v.id) : [];
    const go = h('button', { class: 'primary', onclick: () => { PLPlan.refit(); A.go('plan'); } }, 'Visualize'), list = h('div'), sync = () => { go.disabled = !list.querySelector('.ticks input:checked'); };
    list.append(PLPlan.showList(A)); list.addEventListener('change', sync); sync();
    return h('section', { class: 'panel' }, h('div', { class: 'toolbar', style: 'margin-bottom:6px' }, h('h2', { style: 'margin:0' }, 'Boreholes on plan'), go),
      h('p', { class: 'muted' }, 'Tick the boreholes to show, then choose Visualize to draw them on the BH Plan page. Hiding a borehole does not remove it from the design.'), list,
      wait.length ? h('p', { class: 'msg muted', style: 'margin-top:8px' }, 'Not confirmed yet, so not on the plan: ' + wait.join(', ') + '.') : null);
  }
  function screen(helpers) {
    A = helpers; const h = A.h;
    const force = h('input', { type: 'checkbox', 'aria-label': 'Read pages as images' });
    const pick = h('div', { class: 'toolbar' }, h('button', { class: S && S.bhs.length ? '' : 'primary', disabled: !!(S && S.busy), onclick: async () => {
      if (S && S.bhs.some(b => b.state === 'open' && b.edited) && !await PLAsk.ask({ title: 'Read other logs?', text: 'Boreholes you edited but did not confirm will be lost.', ok: 'Choose log PDFs', danger: true })) return;
      const i = h('input', { type: 'file', accept: '.pdf', multiple: true, style: 'display:none', onchange: () => { const f = [...i.files]; i.remove(); if (f.length) open(f, force.checked); } }); document.body.append(i); i.click();
    } }, 'Choose log PDFs'), h('label', { class: 'check' }, force, 'Ignore the PDF text and read pages as images (OCR)'));
    const intro = [h('section', { class: 'panel' }, h('h2', {}, 'Borehole log reader'), h('p', { class: 'muted' }, 'Reads GIE, Betime and RyobiG boring logs on this computer. Nothing is sent out. Each borehole must be checked and confirmed before it is used.'), pick), showPanel()];
    if (!S) return intro;
    const skipped = S.skipped.length ? h('details', { class: 'box wrn' }, h('summary', {}, S.skipped.length + ' message' + (S.skipped.length > 1 ? 's' : '') + ' about pages not read'), h('ul', {}, S.skipped.map(t => h('li', {}, t)))) : null;
    if (S.busy) return [intro, h('section', { class: 'panel' }, h('p', { id: 'log-busy', role: 'status' }, S.busy), h('button', { onclick: () => { S.stop = true; } }, 'Stop'))];
    if (!S.bhs.length) return [intro, skipped, h('p', {}, 'No borehole logs were found in these files.')];
    if (S.bhs.length > 1) pick.append(h('button', { onclick: resetAll }, 'Reset all boreholes'));
    if (S.batch) return [intro, skipped, batchPane()];
    if (S.bhs.length > 1) pick.append(h('button', { onclick: () => { S.batch = true; S.report = null; A.draw(); } }, 'Batch confirm'));

    const b = S.bhs[S.at], left = () => b.checks.filter(c => !c.done).length;
    const list = h('nav', { class: 'list', 'aria-label': 'Boreholes read' }, S.bhs.map((x, i) => { const n = x.checks.filter(c => !c.done).length; return h('button', { 'aria-current': i === S.at, onclick: () => select(i) }, x.v.id || 'No ID', h('span', { class: 'msg ' + (x.state === 'done' ? 'okt' : n ? 'wrn' : 'muted') }, x.state === 'done' ? ' confirmed' : x.state === 'skip' ? ' left out' : n ? ' ' + n + ' to check' : '')); }));
    const go = h('button', { class: 'primary', onclick: () => confirmBh(b) }), rowMsg = b.rows.map(() => h('div', { class: 'msg err' })), head = h('div'), lowMsg = h('p', { class: 'msg wrn' });
    const refresh = () => {
      const n = left(), P = A.project(), x = asBorehole(b), p = PL.boreholeProblems(Object.assign({}, P, { boreholes: [x] }), x);
      go.disabled = n > 0 || !x.id; go.textContent = n ? n + ' point' + (n > 1 ? 's' : '') + ' still to check' : b.state === 'done' ? 'Confirm again' : 'Confirm ' + (x.id || 'borehole');
      const w = PL.boreholeWarnings(P, x);
      const low = PL.waterBelowHighest(b.v); lowMsg.textContent = low ? 'The highest recorded water level is ' + low.v.toFixed(2) + ' m. It is recommended over ' + PL.num(b.v.wt).toFixed(2) + ' m.' : '';
      rowMsg.forEach((e, i) => { const bad = p.rows[i]; e.className = 'msg ' + (bad ? 'err' : 'wrn'); e.textContent = (bad || w.filter(q => q.row === i).map(q => q.text)).join(' '); }); head.replaceChildren(...p.head.map(t => h('p', { class: 'msg err' }, t)));
    };
    const put = (o, k, label, text, src) => h('input', { value: o[k] === undefined || o[k] === null ? '' : o[k], 'aria-label': label, class: text ? '' : 'num', spellcheck: 'false', autocomplete: 'off', onfocus: () => show(src), onchange: e => { const v = e.target.value.trim(), q = PL.num(v); o[k] = text || Number.isNaN(q) ? v : q; b.edited = true; refresh(); } });
    const grades = gradeChoices(A.project(), b.rows);
    const src = b.read.src;
    const heads = h('div', { class: 'heads' }, [['id', 'Borehole', 1], ['e', 'Easting'], ['n', 'Northing'], ['gl', 'Ground RL (mSHD)'], ['wt', 'Water depth (m)']].map(([k, l, t]) => h('label', {}, l, put(b.v, k, l, t, src[k]))));
    // Recorded water levels, highest first in rank. Another level stays the engineer's choice.
    const waterPick = () => { const w = PL.waterReadings(b.v), top = PL.highestWater(b.v); return w.length < 2 ? null : h('select', { 'aria-label': 'Water level used', style: 'display:block;width:auto;margin-top:4px', onchange: e => { if (e.target.value === '') return; b.v.wt = w[e.target.value].v; b.edited = true; A.draw(); } }, w.some(x => x.v === PL.num(b.v.wt)) ? null : h('option', { value: '', selected: true }, b.v.wt + ' m, typed'), w.map((x, i) => h('option', { value: i, selected: i === w.findIndex(y => y.v === PL.num(b.v.wt)) }, x.text.replace(' on ', ' m on ') + (x.v === top.v ? ' (highest, recommended)' : '')))); };
    const checks = b.checks.length ? h('div', { class: 'box wrn' }, h('strong', {}, 'Check these against the page'), h('ul', { class: 'checks' }, b.checks.map(c => h('li', {}, c.loss !== undefined ? h('div', {}, c.text, h('select', { 'aria-label': 'How to treat the core loss', style: 'display:block;width:auto;margin-top:4px', onchange: e => { treatLoss(b, c, e.target.value); A.draw(); } }, LOSS_WAYS.map(([v, t]) => h('option', { value: v, selected: v === (c.choice || '') }, t)))) : h('label', {}, h('input', { type: 'checkbox', checked: c.done, onchange: e => { c.done = e.target.checked; refresh(); } }), h('span', {}, c.text, c.key === 'head.wt' ? waterPick() : null)), c.src ? h('button', { class: 'quiet', onclick: () => show(c.src) }, 'Show') : null)))) : h('div', { class: 'box info' }, 'Depths, thicknesses and levels agree, and the tests are in sequence. Compare the values with the page, then confirm.');
    const table = h('div', { class: 'scroll' }, h('table', { class: 'edit' }, h('thead', {}, h('tr', {}, ['Base depth (m)', 'N', 'Grade', 'NSF', 'Where N comes from', ''].map(t => h('th', {}, t)))), h('tbody', {}, b.rows.map((r, i) => h('tr', { title: r.desc, onclick: () => { if (!S.box || S.box.page !== S.page) mark(false); } },
      h('td', {}, put(r, 'depth', 'Base depth row ' + (i + 1), 0, r.src)), h('td', {}, put(r, 'n', 'N row ' + (i + 1), 0, r.tsrc || r.src)),
      h('td', {}, h('select', { 'aria-label': 'Grade row ' + (i + 1), onfocus: () => show(r.src), onchange: e => { r.grade = e.target.value; b.edited = true; refresh(); } }, h('option', { value: '' }, 'Choose'), [['set', 'In the design parameter set'], ['other', 'No design parameters yet']].map(([k, t]) => grades[k].length ? h('optgroup', { label: t }, grades[k].map(g => h('option', { value: g, selected: g.toUpperCase() === String(r.grade || '').trim().toUpperCase() }, g))) : null))),
      h('td', {}, h('input', { type: 'checkbox', checked: r.nsf, 'aria-label': 'NSF row ' + (i + 1), onchange: e => { r.nsf = e.target.checked; b.edited = true; refresh(); } })),
      h('td', { class: 'msg ' + (r.soft ? 'wrn' : 'muted') }, r.why || '', rowMsg[i]),
      h('td', {}, h('button', { class: 'quiet', 'aria-label': 'Remove row ' + (i + 1), onclick: () => { b.rows.splice(i, 1); b.edited = true; A.draw(); } }, 'Remove')))))));
    const mode = h('select', { 'aria-label': 'How N is applied between tests', onchange: async e => { const m = e.target.value; if (S.bhs.some(x => x.state === 'open' && x.edited) && !await PLAsk.ask({ title: 'Change N between tests?', text: 'The rows are rebuilt, so your edits to boreholes not yet confirmed are lost.', ok: 'Change', danger: true })) { A.draw(); return; } S.mode = m; S.bhs.filter(x => x.state !== 'done').forEach(x => build(x, m)); A.draw(); } }, [['down', 'Each test applies down to the next test'], ['lower', 'Lower of the tests above and below']].map(([v, t]) => h('option', { value: v, selected: v === S.mode }, t)));
    refresh();
    return [intro, skipped, h('div', { class: 'review' }, list,
      h('section', { class: 'panel' }, h('h2', {}, b.v.id || 'Borehole without an ID'), heads, lowMsg, head, checks,
        b.notes.length ? h('ul', { class: 'msg muted' }, b.notes.map(t => h('li', {}, t))) : null,
        h('label', { class: 'field wide' }, 'N between tests', mode), table,
        h('div', { class: 'toolbar', style: 'margin:12px 0 0' }, h('button', { onclick: () => { b.rows.push({ depth: '', n: '', grade: '', desc: '', nsf: false, why: 'Added by hand', src: null }); b.edited = true; A.draw(); } }, 'Add row'), h('button', { onclick: () => { b.state = b.state === 'skip' ? 'open' : 'skip'; A.draw(); } }, b.state === 'skip' ? 'Bring back' : 'Leave out'), h('button', { onclick: () => resetOne(b) }, 'Reset to log reading'), go)),
      pagePane(b))];
  }
  window.PLLogs = { screen, open, pageText, treatLoss, isChanged, resetOne, resetAll, gradeChoices, batchStatus, confirmMany, get session() { return S; }, select: i => select(i), attach: a => { A = a; } };
})();
