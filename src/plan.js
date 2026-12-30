/* Borehole and pile plan, and borehole section. Boreholes are drawn at their logged levels and true spacing, with pile toe levels.
   The ground between boreholes is never drawn or inferred. */
(function () {
  'use strict';
  let A = null;
  const isNum = v => typeof v === 'number' && Number.isFinite(v), n = v => PL.num(v);
  const located = b => isNum(n(b.e)) && isNum(n(b.n));
  const idOf = b => String(b.id || '').trim();
  const same = (a, b) => String(a).trim().toUpperCase() === String(b).trim().toUpperCase();
  // View settings live in the project. Boreholes that were renamed or deleted drop out of the section.
  function settings(P) {
    if (!P.section || typeof P.section !== 'object') P.section = {};
    const s = P.section;                              // changed in place: the buttons on screen hold on to it
    if (s.pile === undefined) s.pile = ''; if (s.spacing !== 'equal') s.spacing = 'scale';
    s.order = (Array.isArray(s.order) ? s.order : []).filter((id, i, a) => a.findIndex(x => same(x, id)) === i && P.boreholes.some(b => idOf(b) && same(idOf(b), id)));
    if (!P.piles.some(p => p.use && p.id === s.pile)) s.pile = (P.piles.find(p => p.use && p.id) || { id: '' }).id;
    return s;
  }
  // A hidden borehole is left out of the plan and the section. It keeps its place in the section for when it is shown again.
  const hidden = b => !!b.hide && located(b);
  const inSection = P => settings(P).order.filter(id => !hidden(P.boreholes.find(b => same(idOf(b), id))));
  // Tick-boxes for the boreholes shown on the plan, used here and in the Log reader. A borehole without coordinates cannot be shown.
  function showList(kit, after) {
    const h = kit.h, list = kit.project().boreholes.filter(idOf), can = list.filter(located), count = h('span', { class: 'muted', role: 'status' });
    const all = h('input', { type: 'checkbox', 'data-show': 'all', disabled: !can.length, onchange: e => { can.forEach(b => { b.hide = !e.target.checked; }); done('all'); } });
    const boxes = list.map(b => h('input', { type: 'checkbox', 'data-show': idOf(b), disabled: !located(b), onchange: e => { b.hide = !e.target.checked; done(idOf(b)); } }));
    const sync = () => { const k = can.filter(b => !b.hide).length; boxes.forEach((x, i) => { x.checked = located(list[i]) && !list[i].hide; }); all.checked = k > 0 && k === can.length; all.indeterminate = k > 0 && k < can.length; count.textContent = k + ' of ' + list.length + ' shown'; };
    const done = id => { kit.changed(); sync(); if (after) { after(); const e = [...document.querySelectorAll('[data-show]')].find(x => x.getAttribute('data-show') === id); if (e) e.focus({ preventScroll: true }); } };
    sync();
    return h('div', { class: 'showlist' }, h('div', { class: 'toolbar', style: 'margin-bottom:6px' }, h('label', { class: 'inline' }, all, h('strong', {}, 'Show all')), count),
      h('div', { class: 'ticks' }, list.map((b, i) => h('label', { class: 'inline' + (located(b) ? '' : ' muted'), title: located(b) ? '' : 'Enter its easting and northing to show it' }, boxes[i], idOf(b) + (located(b) ? '' : ' (no coordinates)')))));
  }
  // ---------- piles on the plan ----------
  const HEADS = { ref: /^pile$|^(pile )?(no|name|ref|mark|number)\b/i, id: /\bid\b|type|dia|size/i, e: /east|^x\b/i, n: /north|^y\b/i };
  const PCOLS = [['ref', 'Pile no.', 1, HEADS.ref], ['e', 'Easting (m)', 0, HEADS.e], ['n', 'Northing (m)', 0, HEADS.n], ['id', 'Pile ID or dia. (mm)', 1, HEADS.id]];
  // Pastes a block from Excel into a list of rows. 12,345.67 is read as 12345.67. A heading row is skipped; where its
  // headings are recognised, the columns are taken by name, so northing before easting is read correctly.
  function placeTable(list, make, cols, row, col, text) {
    const lines = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map(l => l.split('\t').map(v => v.trim()));
    let to = j => cols[col + j]; const top = lines[0];
    if (lines.length > 1 && !top.some(v => /\d/.test(v)) && top.some(v => cols.some(c => c[3].test(v)))) {
      lines.shift(); const by = top.map(v => cols.find(c => c[3].test(v))), known = by.filter(Boolean);
      if (known.length > 1 && new Set(known).size === known.length) to = j => by[j];
    }
    lines.forEach((l, i) => {
      if (!list[row + i]) list.push(make());
      l.forEach((v, j) => { const d = to(j); if (!d) return; if (!d[2] && /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v)) v = v.replace(/,/g, ''); const x = PL.num(v); list[row + i][d[0]] = d[2] || Number.isNaN(x) ? v : x; });
    });
    return lines.length;
  }
  const filled = q => PCOLS.some(c => !PL.isBlank(q[c[0]]));
  function sizeOf(id) { const t = String(id === undefined || id === null ? '' : id).trim(); if (/^\d+$/.test(t)) return Number(t) / 1000 || null; try { return t ? PL.parseId(t).diameter : null; } catch (e) { return null; } }
  const pileList = P => P.pilePlan.piles.filter(filled).map((q, i) => ({ row: q, name: PL.isBlank(q.ref) ? 'Row ' + (i + 1) : String(q.ref).trim(), id: String(q.id || '').trim(), e: n(q.e), n: n(q.n), d: sizeOf(q.id), ok: located(q) }));
  // What to check in the list. A note may carry a correction for the whole list.
  function pileNotes(P) {
    const list = pileList(P), on = list.filter(q => q.ok), out = [], some = a => a.slice(0, 6).join(', ') + (a.length > 6 ? ' and ' + (a.length - 6) + ' more' : '');
    const lost = list.filter(q => !q.ok); if (lost.length) out.push({ text: 'Not on the plan, easting or northing missing or not a number: ' + some(lost.map(q => q.name)) + '.' });
    const seen = new Map(), twice = new Set(); list.forEach(q => { const k = q.name.toUpperCase(); if (seen.has(k)) twice.add(q.name); seen.set(k, q); }); if (twice.size) out.push({ text: 'Pile number used more than once: ' + some([...twice]) + '.' });
    const odd = list.filter(q => q.id && !q.d); if (odd.length) out.push({ text: 'Pile ID or diameter not recognised, so drawn as a dot: ' + some(odd.map(q => q.name + ' (' + q.id + ')')) + '.' });
    const near = [], sorted = on.slice().sort((a, b) => a.e - b.e), wide = Math.max(0.1, ...on.map(q => q.d || 0));
    sorted.forEach((a, i) => { for (let j = i + 1; j < sorted.length && sorted[j].e - a.e < wide; j++) { const b = sorted[j], s = Math.hypot(a.e - b.e, a.n - b.n); if (s < (a.d && b.d ? (a.d + b.d) / 2 - 1e-3 : 0.1)) near.push(a.name + ' and ' + b.name + ' (' + s.toFixed(2) + ' m)'); } });
    if (near.length) out.push({ text: 'Piles overlapping, by centre distance: ' + some(near) + '.' });
    // Far from every borehole: usually the two columns are swapped, or the plan is in millimetres
    const bh = P.boreholes.filter(located).map(b => [n(b.e), n(b.n)]), box = a => { const x = a.map(p => p[0]), y = a.map(p => p[1]), q = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]; return { c: [(q[0] + q[1]) / 2, (q[2] + q[3]) / 2], span: Math.max(q[1] - q[0], q[3] - q[2]) }; };
    if (bh.length && on.length) {
      const far = f => { const Q = box(on.map(f)), s = Math.min(...bh.map(p => Math.hypot(Q.c[0] - p[0], Q.c[1] - p[1]))); return s > 3 * Math.max(Q.span, 200) ? s : 0; }, s = far(q => [q.e, q.n]);
      const each = f => () => P.pilePlan.piles.forEach(q => { if (located(q)) f(q); });
      if (s && !far(q => [q.n, q.e])) out.push({ text: 'The piles are far from the boreholes, but match them with easting and northing swapped.', label: 'Swap easting and northing', fix: each(q => { const t = q.e; q.e = q.n; q.n = t; }) });
      else if (s && !far(q => [q.e / 1000, q.n / 1000])) out.push({ text: 'The piles are far from the boreholes, but match them if their coordinates are in millimetres.', label: 'Convert to metres', fix: each(q => { q.e = Math.round(n(q.e) * 1000) / 1e6; q.n = Math.round(n(q.n) * 1000) / 1e6; }) });
      else if (s) out.push({ text: 'The piles are about ' + (s > 5000 ? (s / 1000).toFixed(0) + ' km' : s.toFixed(0) + ' m') + ' from the nearest borehole. Check that both use the same grid.' });
    }
    return out;
  }
  // ---------- pile groups from the plan ----------
  // A group made here copies each pile's number, position and ID, and marks the row "plan" so later changes can be found by pile number.
  const upper = v => String(v).trim().toUpperCase(), asId = v => { const t = String(v || '').trim(); return /^\d+$/.test(t) ? 'BP' + t : t; };
  const groupName = (g, i) => PL.isBlank(g.name) ? 'Group ' + (i + 1) : String(g.name);
  function nextName(P) { let i = 1; while (P.groups.some(g => upper(g.name) === 'PC' + i)) i++; return 'PC' + i; }
  function nearest(P, list) {
    if (!list.length) return null; const e = list.reduce((a, q) => a + q.e, 0) / list.length, m = list.reduce((a, q) => a + q.n, 0) / list.length;
    return P.boreholes.filter(b => idOf(b) && located(b)).map(b => ({ id: idOf(b), dist: Math.hypot(n(b.e) - e, n(b.n) - m) })).sort((a, b) => a.dist - b.dist)[0] || null;
  }
  // The group each plan pile is already in, by pile number
  function grouped(P) { const m = new Map(); P.groups.forEach((g, i) => g.piles.forEach(r => { if (r.plan && !PL.isBlank(r.ref) && !m.has(upper(r.ref))) m.set(upper(r.ref), i); })); return m; }
  function groupFrom(P, list, o) {
    if (!list.length) throw new Error('Select piles on the plan first.');
    const into = o.into === undefined || o.into === 'new' ? null : P.groups[Number(o.into)], every = pileList(P), some = a => a.slice(0, 5).map(q => q.name).join(', ') + (a.length > 5 ? ' and more' : '');
    if (!into && list.length < 2) throw new Error('A group needs at least two piles.');
    const plain = list.filter(q => PL.isBlank(q.row.ref)); if (plain.length) throw new Error('Give every selected pile a pile number first: ' + some(plain) + '.');
    const twice = list.filter(q => every.filter(x => upper(x.name) === upper(q.name)).length > 1); if (twice.length) throw new Error('Pile number used more than once in the pile list: ' + some(twice) + '. Correct it first.');
    const ids = list.map(q => { const id = asId(q.id || o.id); if (!id) throw new Error('Enter the pile ID for the piles without one.'); try { PL.parseId(id); } catch (e) { throw new Error(q.name + ': ' + e.message); } return id; });
    const g = into || Object.assign(PL.newGroup(), { name: PL.isBlank(o.name) ? nextName(P) : o.name, bh: o.bh || (nearest(P, list) || { id: '' }).id }), names = new Set(list.map(q => upper(q.name)));
    P.groups.forEach(x => { if (x !== g) x.piles = x.piles.filter(r => !(r.plan && names.has(upper(r.ref)))); });
    const kept = PL.groupRows(g).filter(r => !(r.plan && names.has(upper(r.ref))));
    g.piles = kept.concat(list.map((q, i) => Object.assign(PL.newGroupPile(ids[i]), { ref: q.name, x: q.e, y: q.n, plan: true })));
    list.forEach((q, i) => { if (!q.id) q.row.id = ids[i]; });
    if (!into) P.groups.push(g);
    return P.groups.indexOf(g);
  }
  // Piles of a group that no longer agree with the pile list, and the correction
  function planChanges(P, g) {
    const by = new Map(pileList(P).map(q => [upper(q.name), q])), moved = [], gone = [];
    g.piles.filter(r => r.plan).forEach(r => { const q = by.get(upper(r.ref)); if (!q) gone.push(String(r.ref)); else if (q.ok && (Math.abs(q.e - n(r.x)) > 5e-4 || Math.abs(q.n - n(r.y)) > 5e-4 || (q.id && upper(asId(q.id)) !== upper(r.id)))) moved.push({ r, q }); });
    return { moved: moved.map(m => m.q.name), gone, update() { moved.forEach(({ r, q }) => { r.x = q.e; r.y = q.n; if (q.id) r.id = asId(q.id); }); } };
  }
  const outlines = P => P.groups.map((g, i) => { const c = g.piles.filter(r => r.plan && isNum(n(r.x)) && isNum(n(r.y)) && sizeOf(r.id)).map(r => ({ x: n(r.x), y: n(r.y), d: sizeOf(r.id) })); return c.length > 1 ? { name: groupName(g, i), points: PL.blockShape(c).points } : null; }).filter(Boolean);
  // Distances along the line joining the boreholes in the chosen order.
  function route(list) {
    let at = 0;
    return list.map((b, i) => { const p = list[i - 1], step = i ? (located(b) && located(p) ? Math.hypot(n(b.e) - n(p.e), n(b.n) - n(p.n)) : NaN) : 0; at += step; return { b, step, at }; });
  }
  // One borehole as levels: layers, water, COL, end of log. Null when the log is incomplete.
  function column(b) {
    const gl = n(b.gl); let top = n(PL.isBlank(b.start) ? 0 : b.start); if (!isNum(gl) || !b.layers.length) return null;
    const layers = [];
    for (const l of b.layers) { const d = n(l.depth); if (!(d > top)) return null; layers.push({ top: gl - top, base: gl - d, grade: String(l.grade || '').trim(), n: l.n, nsf: !!l.nsf }); top = d; }
    const w = n(b.wt), c = n(b.cut);
    return { gl, above: PL.groundAbove(b), layers, end: gl - top, depth: top, water: !PL.isBlank(b.wt) && isNum(w) ? gl - w : null, col: !PL.isBlank(b.cut) && isNum(c) ? c : null };
  }
  function section(P) {
    const s = settings(P), list = inSection(P).map(id => P.boreholes.find(b => same(idOf(b), id))), pile = P.piles.find(p => p.use && p.id === s.pile);
    return route(list).map(r => {
      const o = Object.assign(r, { c: column(r.b), pile: null });
      if (pile) { const c = PL.runCase(P, r.b, pile); o.pile = c.status === 'ok' ? { L: c.result.L, col: c.col, toe: c.result.toe, beyond: c.result.beyond, d: c.pile.diameter } : { bad: c.status === 'none' ? 'No length works' : 'Check input', why: c.message }; }
      return o;
    });
  }

  // ---------- drawings ----------
  // Places each name where it is clear of other names and nearer its own point than any other, so it cannot be
  // read as the wrong borehole. Where space is tight it moves out and gets a leader line.
  function placeNames(pts) {
    const taken = pts.map(p => [p.x - 9, p.y - 9, p.x + 9, p.y + 9]), out = [], all = [[10, 4, 'start'], [-10, 4, 'end'], [0, -12, 'middle'], [0, 20, 'middle']];
    [22, 34, 48].forEach(d => [[1, 0], [-1, 0], [0.7, -0.7], [-0.7, -0.7], [0.7, 0.7], [-0.7, 0.7], [0, -1], [0, 1]].forEach(([a, b]) => all.push([a * d, b * d + 4, a > 0 ? 'start' : a < 0 ? 'end' : 'middle', 1])));
    pts.forEach((p, i) => {
      const w = p.name.length * 6.3 + 4, area = t => { const l = p.x + t[0] - (t[2] === 'end' ? w : t[2] === 'middle' ? w / 2 : 0); return [l, p.y + t[1] - 10, l + w, p.y + t[1] + 3]; };
      const gap = (a, q) => Math.hypot(Math.max(a[0] - q.x, 0, q.x - a[2]), Math.max(a[1] - q.y, 0, q.y - a[3]));
      const cost = t => { const a = area(t), own = gap(a, p); return taken.filter((o, j) => j !== i && a[0] < o[2] && a[2] > o[0] && a[1] < o[3] && a[3] > o[1]).length * 10 + pts.filter(q => q !== p && gap(a, q) < own + 5).length * (t[3] ? 1 : 10); };
      let best = null, low = Infinity; for (const t of all) { const c = cost(t); if (c < low) { low = c; best = t; } if (!c) break; }
      taken.push(area(best)); out.push({ dx: best[0], dy: best[1], anchor: best[2], leader: !!best[3], area: area(best) });
    });
    return out;
  }
  const FONT = 'font-family:Segoe UI,Arial,sans-serif;font-size:11px';
  const nice = x => { const p = Math.pow(10, Math.floor(Math.log10(x))); return [1, 2, 5, 10].map(k => k * p).find(v => v >= x) || 10 * p; };
  // The plan view: scale (px per m) and centre. Kept while the screen redraws; starts again when the boreholes change.
  let view = null;
  const W = 720, H = 470, MID = (W - 40) / 2;
  function fitView(on) {
    const m = 46, es = on.map(b => n(b.e)), ns = on.map(b => n(b.n));
    const e0 = Math.min(...es), e1 = Math.max(...es), n0 = Math.min(...ns), n1 = Math.max(...ns);
    const k = Math.min((W - 2 * m - 40) / Math.max(e1 - e0, 10), (H - 2 * m) / Math.max(n1 - n0, 10));
    return { k, fit: k, e: (e0 + e1) / 2, n: (n0 + n1) / 2 };
  }
  // Zooms about a point of the drawing, which stays where it is on screen.
  function zoomView(v, by, px, py) {
    const k = Math.min(v.fit * 80, Math.max(v.fit / 4, v.k * by)), e = v.e + (px - MID) / v.k, nn = v.n - (py - H / 2) / v.k;
    return Object.assign({}, v, { k, e: e - (px - MID) / k, n: nn + (py - H / 2) / k });
  }
  const panView = (v, dx, dy) => Object.assign({}, v, { e: v.e - dx / v.k, n: v.n + dy / v.k });
  // The drawing with its controls. Symbols and names keep their size, so zooming in separates crowded boreholes.
  function planBox(P, toggle, pick) {
    const h = A.h, all = P.boreholes.filter(b => idOf(b) && located(b)), on = all.filter(b => !hidden(b)), piles = P.pilePlan.show ? pileList(P).filter(q => q.ok) : [], every = on.concat(piles); if (!every.length) return null;
    const key = all.map(b => idOf(b) + n(b.e) + ',' + n(b.n)).join('|') + '|' + piles.length; if (!view || view.key !== key) view = Object.assign(fitView(every), { key });
    const blocks = piles.length ? outlines(P) : [], choose = list => { pick.take(list); paint(); }, ctx = { piles, blocks, has: q => pick.sel.has(q.row), choose };
    const said = h('span', { class: 'msg muted', role: 'status' });
    const svg = h('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, style: FONT, role: 'group', tabindex: 0, 'aria-label': 'Plan of ' + on.length + ' boreholes' + (piles.length ? ' and ' + piles.length + ' piles' : '') + ', north up. Arrow keys move it, plus and minus zoom, 0 fits all.' });
    const paint = v => { if (v) view = v; const d = planParts(P, on, toggle, ctx); svg.replaceChildren(...d.kids.flat(9).filter(Boolean)); said.textContent = piles.length && P.pilePlan.names && d.named < d.inView ? 'Pile names: ' + d.named + ' of ' + d.inView + ' in view. Zoom in to see the rest.' : ''; }, fit = () => paint(Object.assign(fitView(every), { key })), zoom = by => paint(zoomView(view, by, MID, H / 2));
    const at = e => { const m = svg.getScreenCTM(); return [(e.clientX - m.e) / m.a, (e.clientY - m.f) / m.d]; };      // allows for the border and page scaling
    let from = null, moved = false, band = null;
    const drag = e => {
      if (!from) return; const p = at(e);
      if (!moved && Math.hypot(p[0] - from.p[0], p[1] - from.p[1]) < 4) return;            // a small slip is still a click
      moved = true;
      if (from.box) {
        if (!band) { band = h('rect', { fill: '#c2571c22', stroke: '#c2571c', 'stroke-dasharray': '4 3' }); svg.append(band); }
        [['x', Math.min(p[0], from.p[0])], ['y', Math.min(p[1], from.p[1])], ['width', Math.abs(p[0] - from.p[0])], ['height', Math.abs(p[1] - from.p[1])]].forEach(([k, v]) => band.setAttribute(k, v)); from.to = p; return;
      }
      svg.style.cursor = 'grabbing'; paint(panView(from.v, p[0] - from.p[0], p[1] - from.p[1]));
    };
    const drop = e => {
      const f = from; from = null; svg.style.cursor = ''; if (band) { band.remove(); band = null; }
      if (f && f.box && f.to && e && e.type === 'pointerup') {
        const X = q => MID + (q.e - view.e) * view.k, Y = q => H / 2 - (q.n - view.n) * view.k, within = (v, a, b) => v >= Math.min(a, b) && v <= Math.max(a, b);
        const hit = piles.filter(q => within(X(q), f.p[0], f.to[0]) && within(Y(q), f.p[1], f.to[1])); if (hit.length) { pick.add(hit); paint(); }
      } window.removeEventListener('pointermove', drag); window.removeEventListener('pointerup', drop); window.removeEventListener('pointercancel', drop); };
    svg.addEventListener('pointerdown', e => { if (e.button !== 0 && e.button !== 1) return; if (e.button === 1) e.preventDefault(); from = { p: at(e), v: view, box: e.button === 0 && piles.length > 0 && (pick.box || e.shiftKey) }; moved = false; window.addEventListener('pointermove', drag); window.addEventListener('pointerup', drop); window.addEventListener('pointercancel', drop); });
    svg.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
    svg.addEventListener('wheel', e => { e.preventDefault(); const p = at(e); paint(zoomView(view, Math.pow(1.0015, -Math.max(-240, Math.min(240, e.deltaMode ? e.deltaY * 40 : e.deltaY))), p[0], p[1])); }, { passive: false });
    svg.addEventListener('keydown', e => {
      const go = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key]; if (e.target !== svg || e.ctrlKey || e.metaKey) return;
      if (go) paint(panView(view, go[0], go[1])); else if (e.key === '+' || e.key === '=') zoom(1.4); else if (e.key === '-') zoom(1 / 1.4); else if (e.key === '0') fit(); else return;
      e.preventDefault();
    });
    paint();
    const boxed = h('button', { 'aria-pressed': !!pick.box, class: pick.box ? 'on' : '', title: 'Drag a box around piles to select them. Holding Shift does the same.', onclick: () => { pick.box = !pick.box; boxed.className = pick.box ? 'on' : ''; boxed.setAttribute('aria-pressed', String(pick.box)); } }, 'Box select');
    return { svg, paint: () => paint(), tools: h('div', { class: 'maptools' }, h('button', { 'aria-label': 'Zoom in', title: 'Zoom in', onclick: () => zoom(1.4) }, '+'), h('button', { 'aria-label': 'Zoom out', title: 'Zoom out', onclick: () => zoom(1 / 1.4) }, '\u2212'), h('button', { onclick: fit }, 'Zoom to fit'), piles.length ? boxed : null, said) };
  }
  function planParts(P, on, toggle, ctx) {
    const piles = ctx.piles, h = A.h, order = inSection(P), k = view.k, x = e => MID + (e - view.e) * k, y = v => H / 2 - (v - view.n) * k;
    const pts = on.map(b => ({ b, x: x(n(b.e)), y: y(n(b.n)), name: idOf(b), at: order.findIndex(id => same(id, idOf(b))) }));
    const kids = [h('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff' })];
    const line = order.map(id => pts.find(p => same(idOf(p.b), id))).filter(Boolean);
    if (line.length > 1) kids.push(h('path', { d: line.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(''), fill: 'none', stroke: '#2b3a8c', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
    const names = placeNames(pts);
    // Piles at true size where the diameter is known, never smaller than a dot. A name is drawn only where it is clear and its own pile is the nearest.
    const taken = pts.map(p => [p.x - 9, p.y - 9, p.x + 9, p.y + 9]).concat(names.map(t => t.area)), clear = (a, own) => taken.every(o => o === own || a[0] >= o[2] || a[2] <= o[0] || a[1] >= o[3] || a[3] <= o[1]);
    const inView = piles.map(q => ({ q, x: x(q.e), y: y(q.n), r: Math.max(2.5, (q.d || 0) / 2 * k) })).filter(p => p.x > -p.r && p.x < W + p.r && p.y > -p.r && p.y < H + p.r); let named = 0;
    inView.forEach(p => { p.own = [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r]; });
    ctx.blocks.forEach(b => { const q = b.points.map(t => [x(t[0]), y(t[1])]); kids.push(h('path', { class: 'block', d: 'M' + q.map(t => t[0].toFixed(1) + ' ' + t[1].toFixed(1)).join('L') + 'Z', fill: '#2c7a4b14', stroke: '#2c7a4b', 'stroke-width': 1.2 })); });
    const act = (p, e) => { if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); ctx.choose([p.q]); if (e.type === 'keydown') { const c = document.querySelector('[data-pile="' + piles.indexOf(p.q) + '"]'); if (c) c.focus(); } };
    inView.forEach(p => { p.on = ctx.has(p.q); kids.push(h('circle', { class: 'pile pt', 'data-pile': piles.indexOf(p.q), role: 'button', tabindex: 0, 'aria-pressed': p.on, 'aria-label': 'Pile ' + p.q.name, onclick: e => act(p, e), onkeydown: e => act(p, e), cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: (p.on ? Math.max(p.r, 4) : p.r).toFixed(1), fill: p.on ? '#c2571c' : '#fbe3d6', stroke: '#c2571c', 'stroke-width': 1.1 }, h('title', {}, p.q.name + (p.q.id ? ', ' + p.q.id : '') + ': E ' + p.q.e.toFixed(2) + ', N ' + p.q.n.toFixed(2)))); });
    // Group names above their blocks, or below, right or left where that is taken
    ctx.blocks.forEach(b => { const q = b.points.map(t => [x(t[0]), y(t[1])]), X = (Math.min(...q.map(t => t[0])) + Math.max(...q.map(t => t[0]))) / 2, top = Math.min(...q.map(t => t[1])), low = Math.max(...q.map(t => t[1])), side = (Math.max(...q.map(t => t[0])) - Math.min(...q.map(t => t[0]))) / 2, w = b.name.length * 6.6 / 2, mid = (top + low) / 2 + 4;
      const area = s => [s[0] - w, s[1] - 10, s[0] + w, s[1] + 2], s = [[X, top - 4], [X, low + 12], [X + side + w + 4, mid], [X - side - w - 4, mid]].find(t => clear(area(t))); if (!s) return; taken.push(area(s)); kids.push(h('text', { class: 'block-name', x: s[0].toFixed(1), y: s[1].toFixed(1), 'text-anchor': 'middle', 'pointer-events': 'none', style: 'fill:#1f5c38;font-weight:600;stroke:#fff;stroke-width:3px;paint-order:stroke' }, b.name)); });
    if (P.pilePlan.names) {
      const label = (p, X, Y, anchor, inside) => { named++; kids.push(h('text', { class: 'pile-name', x: X.toFixed(1), y: Y.toFixed(1), 'text-anchor': anchor, 'pointer-events': 'none', style: inside && p.on ? 'fill:#fff;font-size:10px;font-weight:600' : 'fill:#8a3b10;font-size:10px;stroke:#fff;stroke-width:2.5px;paint-order:stroke' }, p.q.name)); };
      const outside = inView.filter(p => { const w = p.q.name.length * 5.8; if (w > 2 * p.r - 3) return true; if (clear([p.x - w / 2, p.y - 6, p.x + w / 2, p.y + 6])) label(p, p.x, p.y + 3.5, 'middle', true); return false; });
      inView.forEach(p => taken.push(p.own));
      outside.forEach(p => {
        const w = p.q.name.length * 5.8 + 2, g = p.r + 3, spots = [[p.x + g, p.y - 5, 'start', 0], [p.x - g - w, p.y - 5, 'end', w], [p.x - w / 2, p.y - g - 10, 'middle', w / 2], [p.x - w / 2, p.y + g, 'middle', w / 2]];
        const gap = (t, q) => Math.hypot(Math.max(t[0] - q.x, 0, q.x - t[0] - w), Math.max(t[1] - q.y, 0, q.y - t[1] - 10)) - q.r;
        const s = spots.find(t => clear([t[0], t[1], t[0] + w, t[1] + 10], p.own) && inView.every(q => q === p || gap(t, q) > gap(t, p) + 3)); if (!s) return; taken.push([s[0], s[1], s[0] + w, s[1] + 10]); label(p, s[0] + s[3], s[1] + 8.5, s[2]);
      });
    }
    names.forEach((t, i) => { if (t.leader) kids.push(h('line', { x1: pts[i].x, y1: pts[i].y, x2: pts[i].x + t.dx, y2: pts[i].y + t.dy - 4, stroke: '#8b949c', 'stroke-width': 0.8 })); });
    pts.forEach((p, i) => {
      const t = names[i];
      const act = e => { if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); toggle(idOf(p.b)); }, set = p.at >= 0;
      kids.push(h('g', { class: 'pt', role: 'button', tabindex: 0, 'aria-pressed': set, 'aria-label': idOf(p.b) + (set ? ', number ' + (p.at + 1) + ' in the section' : ', not in the section'), onclick: act, onkeydown: act },
        h('title', {}, idOf(p.b) + ': E ' + n(p.b.e).toFixed(2) + ', N ' + n(p.b.n).toFixed(2)), h('circle', { cx: p.x, cy: p.y, r: 12, fill: 'transparent' }),
        h('circle', { cx: p.x, cy: p.y, r: set ? 8 : 5, fill: set ? '#2b3a8c' : '#fff', stroke: '#2b3a8c', 'stroke-width': 1.5 }), set && h('text', { x: p.x, y: p.y + 3.5, 'text-anchor': 'middle', style: 'fill:#fff;font-size:10px;font-weight:600' }, p.at + 1),
        h('text', { x: p.x + t.dx, y: p.y + t.dy, 'text-anchor': t.anchor, style: 'fill:#1f2a30;stroke:#fff;stroke-width:3px;paint-order:stroke' }, idOf(p.b))));
    });
    const bar = nice(90 / k);
    kids.push(h('path', { d: 'M' + (W - 28) + ' 52V20M' + (W - 34) + ' 30L' + (W - 28) + ' 18L' + (W - 22) + ' 30', fill: 'none', stroke: '#1f2a30', 'stroke-width': 1.5 }), h('text', { x: W - 28, y: 66, 'text-anchor': 'middle' }, 'N'),
      h('path', { d: 'M14 ' + (H - 20) + 'v6h' + (bar * k).toFixed(1) + 'v-6', fill: 'none', stroke: '#1f2a30' }), h('text', { x: 22 + bar * k, y: H - 12 }, bar + ' m'));
    if (piles.length) kids.push(h('rect', { x: 8, y: 8, width: on.length ? 128 : 60, height: 20, fill: '#fff', 'fill-opacity': 0.85 }), h('circle', { cx: 18, cy: 18, r: 5, fill: '#fbe3d6', stroke: '#c2571c', 'stroke-width': 1.1 }), h('text', { x: 28, y: 22 }, 'Pile'), on.length && h('circle', { cx: 66, cy: 18, r: 5, fill: '#fff', stroke: '#2b3a8c', 'stroke-width': 1.5 }), on.length && h('text', { x: 76, y: 22 }, 'Borehole'));
    return { kids, named, inView: inView.length };
  }
  // Horizontal positions in pixels. To scale unless coordinates are missing or coincide.
  function layout(rows, spacing) {
    const GAP = 205, L = 160, gaps = rows.slice(1).map(r => r.step), known = gaps.every(g => g > 0.005);
    if (spacing !== 'scale' || !known || rows.length < 2) return { x: rows.map((r, i) => L + i * GAP), k: null, why: spacing === 'scale' && !known ? 'Some boreholes have no coordinates or share the same position, so equal spacing is used.' : '' };
    const total = rows[rows.length - 1].at, k = Math.max(760 / total, GAP / Math.min(...gaps));
    if (k * total > 9000) return { x: rows.map((r, i) => L + i * GAP), k: null, why: 'These distances are too uneven to draw to scale, so equal spacing is used. True distances are in the table.' };
    return { x: rows.map(r => L + r.at * k), k, why: '' };
  }
  // N down the borehole: one step for each run of equal N. R, part penetration and N of 100 or more sit at the end of the scale.
  function sptSteps(layers) {
    const out = [];
    layers.forEach(l => {
      const p = PL.isBlank(l.n) ? null : PL.parseN(l.n); if (!p) return;
      const text = String(l.n).trim(), q = out[out.length - 1]; if (q && q.text === text && Math.abs(q.base - l.top) < 1e-6) { q.base = l.base; return; }
      const over = p.marker || p.n >= 100 || /\//.test(text); out.push({ top: l.top, base: l.base, text, over, v: over ? 100 : p.n });
    });
    return out;
  }
  function sectionSvg(P, rows) {
    const h = A.h, good = rows.filter(r => r.c); if (!good.length) return null;
    const lay = layout(rows, settings(P).spacing), T = 72, H = 690, B = 80, CW = 34, NW = 50, INK = '#2b3a8c';
    const hi = Math.max(...good.map(r => Math.max(r.c.gl, r.c.above ? r.c.above.level : -Infinity, r.c.col === null ? -Infinity : r.c.col))), lo = Math.min(...good.map(r => Math.min(r.c.end, r.pile && !r.pile.bad ? r.pile.toe : Infinity)));
    let W = Math.max(Math.max(...lay.x) + 130, 900);
    const v = (H - T - B) / Math.max(hi - lo, 1), y = z => T + (hi - z) * v, kids = [h('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff' })];
    const st = nice((hi - lo) / 9); for (let z = Math.ceil(lo / st) * st; z <= hi + 1e-9; z += st) kids.push(h('line', { x1: 48, x2: W - 10, y1: y(z), y2: y(z), stroke: '#e9ecee' }), h('text', { x: 42, y: y(z) + 4, 'text-anchor': 'end' }, +z.toFixed(2)));
    kids.push(h('text', { x: 14, y: (T + H - B) / 2, transform: 'rotate(-90 14 ' + (T + H - B) / 2 + ')', 'text-anchor': 'middle' }, 'Reduced level (mSHD)'));
    rows.forEach((r, i) => {
      const X = lay.x[i], c = r.c, mid = (t, z, o) => h('text', Object.assign({ x: X, y: z, 'text-anchor': 'middle' }, o), t), NX = X + CW / 2 + 8;
      kids.push(mid(idOf(r.b), 18, { style: 'fill:#1f2a30;font-weight:600;font-size:12px' }), mid(isNum(r.at) && lay.k ? A.fix(r.at, 1) + ' m' : r.step && isNum(r.step) ? '+' + A.fix(r.step, 1) + ' m' : '', H - 52));
      if (!c) { kids.push(mid('Check log', T + 14, { style: 'fill:#b3261e' })); return; }
      kids.push(mid('GL ' + (c.above ? c.above.level : c.gl).toFixed(2), y(c.above ? c.above.level : c.gl) - 18));
      if (c.above) { const a = y(c.above.level), z = y(c.gl); kids.push(h('rect', { x: X - CW / 2, y: a, width: CW, height: Math.max(0.5, z - a), fill: A.strataColour(c.above.grade), 'fill-opacity': 0.45, stroke: '#56636a', 'stroke-width': 0.8, 'stroke-dasharray': '3 2' }, h('title', {}, 'Assumed ' + c.above.grade + ' above the log, RL ' + c.above.level.toFixed(2) + ' to ' + c.gl.toFixed(2)))); }
      const g = []; c.layers.forEach(l => { const q = g[g.length - 1]; if (q && q.grade === l.grade) q.base = l.base; else g.push(Object.assign({}, l)); });
      g.forEach(q => { const a = y(q.top), z = y(q.base); kids.push(h('rect', { x: X - CW / 2, y: a, width: CW, height: Math.max(0.5, z - a), fill: A.strataColour(q.grade), stroke: '#8b949c', 'stroke-width': 0.6 }, h('title', {}, (q.grade || 'No grade') + ', RL ' + q.top.toFixed(2) + ' to ' + q.base.toFixed(2)))); if (z - a > 12) kids.push(mid(same(q.grade, PL.CORE_LOSS) ? 'loss' : q.grade, (a + z) / 2 + 4, { style: 'font-size:10px;fill:' + (/S\((III|II|I)\)/i.test(q.grade) ? '#fff' : '#1f2a30') })); });
      // SPT graph: N across, level down.
      const spt = sptSteps(c.layers), nx = q => NX + q.v / 100 * NW, f1 = q => q.toFixed(1);
      if (spt.length) {
        const a = y(c.gl), z = y(c.end), small = { style: 'font-size:9px' };
        kids.push(h('rect', { x: NX, y: a, width: NW, height: z - a, fill: '#fff', stroke: '#c9d0d6', 'stroke-width': 0.8 }), h('line', { x1: NX + NW / 2, x2: NX + NW / 2, y1: a, y2: z, stroke: '#e1e5e8' }));
        [0, 50, 100].forEach(q => kids.push(h('text', Object.assign({ x: NX + q / 100 * NW, y: a - 4, 'text-anchor': 'middle' }, small), q))); kids.push(h('text', Object.assign({ x: NX + NW / 2, y: a - 15, 'text-anchor': 'middle' }, small), 'SPT N'));
        let d = ''; spt.forEach((q, j) => { const u = spt[j - 1], on = u && Math.abs(u.base - q.top) < 1e-6; d += (on ? 'H' + f1(nx(q)) : 'M' + f1(nx(q)) + ' ' + f1(y(q.top))) + 'V' + f1(y(q.base)); });
        kids.push(h('path', { d, fill: 'none', stroke: INK, 'stroke-width': 1.4 }));
        let last = -99; spt.forEach(q => {
          const zz = (y(q.top) + y(q.base)) / 2, xx = nx(q);
          kids.push(h('g', {}, h('title', {}, 'N = ' + q.text + ', RL ' + q.top.toFixed(2) + ' to ' + q.base.toFixed(2)), q.over ? h('path', { d: 'M' + f1(xx - 3) + ' ' + f1(zz - 4) + 'l8 4l-8 4z', fill: INK }) : h('circle', { cx: xx, cy: zz, r: 3, fill: INK })));
          if (zz - last > 11) { kids.push(h('text', { x: NX + NW + 9, y: zz + 4, style: 'fill:#1f2a30' }, q.text)); last = zz; }
        });
      }
      kids.push(mid('End ' + c.depth.toFixed(2) + ' m', Math.max(y(c.end), r.pile && !r.pile.bad && r.pile.toe < c.end ? y(r.pile.toe) : 0) + 13));
      const PX = X - CW / 2 - 15;
      if (c.water !== null) kids.push(h('path', { d: 'M' + (X - CW / 2 - 2) + ' ' + y(c.water) + 'l-4 -7h8z', fill: '#257de0' }, h('title', {}, 'Water, RL ' + c.water.toFixed(2))));
      if (r.pile && r.pile.bad) kids.push(mid(r.pile.bad, 33, { style: 'fill:#b3261e' }));
      else if (r.pile) {
        const q = r.pile, a = y(q.col), t = y(q.toe), stop = y(Math.max(c.end, q.toe));
        kids.push(h('rect', { x: PX - 4, y: a, width: 8, height: Math.max(0, stop - a), fill: '#56636a' }, h('title', {}, 'Pile from COL ' + q.col.toFixed(2) + ' to toe ' + q.toe.toFixed(2))));
        if (t > stop + 0.5) kids.push(h('rect', { x: PX - 4, y: stop, width: 8, height: t - stop, fill: '#fff', stroke: '#56636a', 'stroke-dasharray': '3 2' }));
        kids.push(h('text', { x: PX - 8, y: a + 9, 'text-anchor': 'end', style: 'fill:#1f2a30;font-weight:600' }, settings(P).pile), h('text', { x: PX - 8, y: a + 21, 'text-anchor': 'end' }, 'COL ' + q.col.toFixed(1)));
        kids.push(h('text', { x: PX - 8, y: t - 8, 'text-anchor': 'end', style: 'fill:#1f2a30;font-weight:600' }, A.fix(q.L, 1) + ' m'), h('text', { x: PX - 8, y: t + 4, 'text-anchor': 'end' }, 'Toe ' + q.toe.toFixed(1)));
      }
    });
    const note = lay.k ? 'Horizontal distances to scale; levels drawn ' + (v / lay.k).toFixed(1) + ' times larger.' : 'Equal spacing, not to scale. Distances are between neighbouring boreholes.';
    let kx = 48; const ky = H - 30, item = (mark, w, t) => { kids.push(...mark(kx), h('text', { x: kx + w + 6, y: ky + 4 }, t)); kx += w + 6 + t.length * 5.6 + 18; };
    if (rows.some(r => r.pile && !r.pile.bad)) {
      item(a => [h('rect', { x: a, y: ky - 7, width: 8, height: 14, fill: '#56636a' })], 8, 'Pile, COL to toe');
      if (rows.some(r => r.c && r.pile && !r.pile.bad && r.pile.toe < r.c.end - 1e-6)) item(a => [h('rect', { x: a, y: ky - 7, width: 8, height: 14, fill: '#fff', stroke: '#56636a', 'stroke-dasharray': '3 2' })], 8, 'Pile in assumed ground below the log');
    }
    if (good.some(r => r.c.above)) item(a => [h('rect', { x: a, y: ky - 7, width: 12, height: 14, fill: '#d5d8da', 'fill-opacity': 0.45, stroke: '#56636a', 'stroke-dasharray': '3 2' })], 12, 'Assumed ground above the log');
    item(a => [h('line', { x1: a, x2: a + 16, y1: ky, y2: ky, stroke: INK, 'stroke-width': 1.4 }), h('circle', { cx: a + 8, cy: ky, r: 3, fill: INK })], 16, 'SPT N used for the layer');
    item(a => [h('path', { d: 'M' + a + ' ' + (ky - 4) + 'l8 4l-8 4z', fill: INK })], 8, 'N of 100 or more, part penetration, or R');
    if (good.some(r => r.c.water !== null)) item(a => [h('path', { d: 'M' + (a + 4) + ' ' + (ky + 4) + 'l-4 -7h8z', fill: '#257de0' })], 8, 'Water level');
    W = Math.max(W, kx); kids[0].setAttribute('width', W);
    kids.push(h('text', { x: 48, y: H - 9 }, note + ' Ground between boreholes is not shown.'));
    return { svg: h('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, style: FONT, role: 'img', 'aria-label': 'Borehole section: ' + rows.map(r => idOf(r.b)).join(', ') }, kids), why: lay.why };
  }
  // A file that opens on its own needs the text colour that the page style sheet gives here.
  function svgText(svg) { const c = svg.cloneNode(true); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.prepend(A.h('style', {}, 'text{fill:#56636a}')); return new XMLSerializer().serializeToString(c).replace('<style xmlns="http://www.w3.org/1999/xhtml">', '<style>'); }

  // Remembers how far each part beside the plan is scrolled, so a redraw does not send it back to the top
  const scrolled = {}, hold = (el, key) => { el.setAttribute('data-hold', key); Promise.resolve().then(() => { el.scrollTop = scrolled[key] || 0; }); return el; };
  let toEnd = false; const noteScroll = () => { document.querySelectorAll('[data-hold]').forEach(el => { scrolled[el.getAttribute('data-hold')] = toEnd && el.getAttribute('data-hold') !== 'holes' ? 1e7 : el.scrollTop; }); toEnd = false; };
  let chosen = new Set(), boxMode = false, draft = { into: 'new', name: '', bh: '', id: '' };
  // The bar under the plan: what is selected, and the group to make of it
  function selectionBar(P, bar, repaint) {
    const h = A.h, list = pileList(P).filter(q => q.ok && chosen.has(q.row));
    if (!P.pilePlan.show || !pileList(P).some(q => q.ok)) { bar.replaceChildren(); return; }
    if (!list.length) { bar.replaceChildren(h('p', { class: 'msg muted' }, 'Click piles to select them for a pile group. To take many at once, turn on Box select, or hold Shift, and drag.')); return; }
    if (draft.into !== 'new' && !P.groups[Number(draft.into)]) draft.into = 'new'; if (draft.bh && !P.boreholes.some(b => same(idOf(b), draft.bh))) draft.bh = '';
    const fresh = draft.into === 'new', near = nearest(P, list), noId = list.filter(q => !q.id), at = grouped(P), clear = () => { chosen.clear(); draft = { into: 'new', name: '', bh: '', id: '' }; };
    const name = A.textIn(draft, 'name', 'New group name'); name.placeholder = nextName(P);
    const id = A.textIn(draft, 'id', 'Pile ID for the group'); id.setAttribute('list', 'plan-id');
    const make = async () => {
      const move = list.filter(q => at.has(upper(q.name)) && String(at.get(upper(q.name))) !== String(draft.into)), was = [...new Set(move.map(q => groupName(P.groups[at.get(upper(q.name))], at.get(upper(q.name)))))];
      if (move.length && !await PLAsk.ask({ title: 'Move ' + (move.length === 1 ? 'pile ' + move[0].name : move.length + ' piles') + ' from ' + was.join(', ') + '?', text: 'A pile can be in one group only. ' + (move.length === 1 ? 'It is' : 'They are') + ' taken out of ' + was.join(', ') + ' and put in this group.', ok: 'Move piles' })) return;
      let i; try { i = groupFrom(P, list, draft); } catch (e) { A.toast(e.message); return; }
      const g = P.groups[i], r = PL.runGroup(P, g); clear(); A.changed(); A.draw();
      A.toast(groupName(g, i) + (fresh ? ' made with ' : ' now has ') + PL.groupRows(g).length + ' piles' + (g.bh ? ' at ' + g.bh : '') + '. ' + (r.status === 'error' ? 'Check input: ' + r.message : 'Block check: ' + { pass: 'pass', target: 'above target UR', fail: 'fail' }[r.status] + '.'));
    };
    bar.replaceChildren(h('div', { class: 'selbar' }, h('strong', { role: 'status' }, list.length + (list.length === 1 ? ' pile' : ' piles') + ' selected'),
      h('label', { class: 'inline' }, 'Into', A.select(draft, 'into', [['new', 'New group'], ...P.groups.map((g, i) => [String(i), groupName(g, i)])], 'Group for the selected piles', () => selectionBar(P, bar, repaint))),
      fresh && h('label', { class: 'inline' }, 'Name', name), fresh && h('label', { class: 'inline' }, 'Borehole', A.select(draft, 'bh', [['', near ? 'Nearest: ' + near.id + ' (' + near.dist.toFixed(0) + ' m)' : 'Choose later'], ...P.boreholes.filter(idOf).map(b => idOf(b))], 'Borehole for the group')),
      noId.length > 0 && h('label', { class: 'inline' }, 'Pile ID' + (noId.length < list.length ? ' for ' + noId.length + ' without one' : ''), id),
      h('datalist', { id: 'plan-id' }, [...new Set(P.piles.map(p => p.id).filter(Boolean))].map(v => h('option', { value: v }))),
      h('button', { class: 'primary', onclick: make }, fresh ? 'Make group' : 'Add to group'), h('button', { class: 'quiet', onclick: () => { clear(); repaint(); selectionBar(P, bar, repaint); } }, 'Clear selection')));
  }
  function pilePart(P) {
    const h = A.h, pp = P.pilePlan, count = h('span', { class: 'muted', role: 'status' }), notes = h('div');
    if (!pp.piles.length) for (let i = 0; i < 3; i++) pp.piles.push(PL.newPlanPile());
    const redo = () => { view = null; A.changed(); A.draw(); };
    const row = (q, i) => h('tr', {}, h('td', { class: 'muted num' }, i + 1), PCOLS.map(([k, label, text], j) => {
      const e = text ? A.textIn(q, k, label + ' row ' + (i + 1)) : A.numIn(q, k, label + ' row ' + (i + 1));
      e.addEventListener('paste', x => { const t = (x.clipboardData || window.clipboardData).getData('text'); if (!/[\t\n]/.test(t.trim())) return; x.preventDefault(); const c = placeTable(pp.piles, PL.newPlanPile, PCOLS, i, j, t); redo(); A.toast(c + ' pile' + (c === 1 ? '' : 's') + ' pasted. Check them against your piling plan.'); });
      return h('td', {}, e);
    }), h('td', {}, h('button', { class: 'quiet', 'aria-label': 'Remove pile row ' + (i + 1), title: 'Remove pile', onclick: () => { pp.piles.splice(i, 1); A.changed(); A.draw(); } }, '\u00d7')));
    const refresh = () => {
      const list = pileList(P); count.textContent = list.length ? list.filter(q => q.ok).length + ' of ' + list.length + ' piles have a position' : '';
      notes.replaceChildren(...pileNotes(P).map(x => h('div', { class: 'box wrn' }, x.text + ' ', x.fix && h('button', { onclick: () => { x.fix(); redo(); } }, x.label))));
    };
    A.watch(refresh); refresh();
    const table = [hold(h('div', { class: 'scroll pilelist' }, h('table', { class: 'edit' }, h('thead', {}, h('tr', {}, ['', ...PCOLS.map(c => c[1]), ''].map(t => h('th', {}, t)))), h('tbody', {}, pp.piles.map(row)))), 'list'),
      h('div', { class: 'addpile' }, h('button', { onclick: () => { pp.piles.push(PL.newPlanPile()); toEnd = true; A.changed(); A.draw(); const r = document.querySelectorAll('.pilelist tbody tr'); if (r.length) r[r.length - 1].querySelector('input').focus({ preventScroll: true }); } }, 'Add pile'))];
    const any = pp.piles.some(filled);
    return hold(h('div', { class: 'pilecol' }, h('h3', {}, 'Piles on the plan'), h('div', { class: 'toolbar' },
      h('label', { class: 'inline' }, A.check(pp, 'show', 'Show piles', A.draw), 'Show piles'), h('label', { class: 'inline' }, A.check(pp, 'names', 'Show pile names', A.draw), 'Show names'),
      h('button', { class: 'quiet', disabled: !any, onclick: async () => { if (!await PLAsk.ask({ title: 'Clear the pile list?', text: 'All ' + pileList(P).length + ' piles are removed from the plan. Pile types, groups and results stay. This cannot be undone.', ok: 'Clear list', danger: true })) return; pp.piles = []; redo(); } }, 'Clear list')),
      any ? null : h('p', { class: 'msg muted' }, 'Paste pile numbers and coordinates from Excel into the first cell. With a heading row, the columns can be in any order. Use metres, on the same grid as the boreholes. The pile ID or diameter is optional and draws the true size.'), notes, table, h('p', { class: 'msg' }, count)), 'piles');
  }

  function screen(helpers) {
    A = helpers; noteScroll(); const h = A.h, P = A.project(), named = P.boreholes.filter(idOf), panel = (...k) => h('section', { class: 'panel' }, ...k);
    if (!named.length && !P.pilePlan.piles.some(filled)) return [panel(h('h2', {}, 'BH Plan'), h('p', {}, 'Add boreholes first. Those with an easting and northing then appear on the plan. Piles can be added below.'), pilePart(P))];
    const s = settings(P), order = inSection(P), away = s.order.filter(id => !order.includes(id)), put = o => { s.order = o; A.changed(); A.draw(); }, keep = o => put([...o, ...away]), toggle = id => keep(order.some(x => same(x, id)) ? order.filter(x => !same(x, id)) : [...order, id]);
    const rows = section(P), sec = sectionSvg(P, rows), lost = named.filter(b => !located(b));
    const byE = named.filter(b => located(b) && !hidden(b)).sort((a, b) => n(a.e) - n(b.e)).map(idOf), move = (i, d) => { const o = order.slice(); [o[i], o[i + d]] = [o[i + d], o[i]]; keep(o); };
    const num = v => h('td', { class: 'num' }, v), dash = v => isNum(v) ? A.fix(v, 2) : '-', piles = P.piles.filter(p => p.use && p.id);
    // Drawn again when a pile is edited, without touching the cell being typed in
    let plan = null; const host = h('div', { class: 'map' }), saveBtn = h('button', { style: 'margin-left:auto', onclick: () => A.download(A.fileName('_plan.svg'), svgText(plan), 'image/svg+xml') }, 'Save plan (SVG)');
    const bar = h('div'); let repaint = () => {}; chosen.forEach(r => { if (!P.pilePlan.piles.includes(r)) chosen.delete(r); }); if (!chosen.size) draft = { into: 'new', name: '', bh: '', id: '' };
    const show = () => selectionBar(P, bar, () => repaint()), pick = { sel: chosen, get box() { return boxMode; }, set box(v) { boxMode = v; }, take(l) { l.forEach(q => { if (!chosen.delete(q.row)) chosen.add(q.row); }); show(); }, add(l) { l.forEach(q => chosen.add(q.row)); show(); } };
    show();
    const build = () => { const m = planBox(P, toggle, pick); repaint = m ? m.paint : () => {}; plan = m && m.svg; saveBtn.disabled = !plan; host.replaceChildren(...(m ? [m.tools, m.svg] : [h('p', {}, named.some(located) ? 'All boreholes are hidden. Tick the ones to show.' : 'No borehole has both an easting and a northing yet. Enter them on the Boreholes screen.')])); };
    A.watch(build); build();
    return [
      panel(h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, 'Borehole and pile plan'), saveBtn),
        h('p', { class: 'muted' }, 'Select boreholes in the order they should appear in the section. Select one again to take it out. Scroll the mouse wheel to zoom and drag to move the plan.'),
        h('div', { class: 'planview' }, host,
          h('div', { class: 'planside' }, h('div', { class: 'sidein' }, bar, hold(h('div', { class: 'sidebody' }, hold(h('div', {}, h('h3', {}, 'Boreholes shown'), showList(A, A.draw), h('h3', {}, 'Section line'), away.length ? h('p', { class: 'msg muted' }, 'Hidden, so left out of the section: ' + away.join(', ') + '.') : null, h('div', { class: 'toolbar' }, h('button', { disabled: !byE.length, onclick: () => put(byE) }, 'Add all, west to east'), h('button', { disabled: order.length < 2, onclick: () => keep(order.slice().reverse()) }, 'Reverse'), h('button', { disabled: !s.order.length, onclick: () => put([]) }, 'Clear')),
            P.groups.length ? [h('h3', {}, 'Pile groups'), h('div', { class: 'toolbar' }, P.groups.map((g, i) => h('button', { title: 'Open on the Pile groups page', onclick: () => A.openGroup(i) }, groupName(g, i) + ' (' + PL.groupRows(g).length + ')')))] : null,
            lost.length ? h('div', { class: 'box wrn' }, 'Not on the plan, coordinates missing:', h('div', { class: 'toolbar', style: 'margin:6px 0 0' }, lost.map(b => h('button', { 'aria-pressed': s.order.some(x => same(x, idOf(b))), class: s.order.some(x => same(x, idOf(b))) ? 'on' : '', onclick: () => toggle(idOf(b)) }, idOf(b))))) : null), 'holes'), pilePart(P)), 'side'))))),
      panel(h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, 'Section'),
        h('label', { class: 'inline' }, 'Pile type ', A.select(s, 'pile', piles.length ? piles.map(p => p.id) : [['', 'None']], 'Pile type', A.draw)), h('label', { class: 'inline' }, 'Spacing ', A.select(s, 'spacing', [['scale', 'To scale'], ['equal', 'Equal']], 'Spacing', A.draw)),
        sec && h('button', { style: 'margin-left:auto', onclick: () => A.download(A.fileName('_section.svg'), svgText(sec.svg), 'image/svg+xml') }, 'Save section (SVG)')),
        !rows.length ? h('p', {}, 'No boreholes selected.') : [sec && sec.why ? h('div', { class: 'box wrn' }, sec.why) : null, sec ? h('div', { class: 'scroll' }, sec.svg) : h('p', { class: 'err' }, 'The selected boreholes have incomplete logs.'),
          h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['', 'Borehole', 'From previous (m)', 'Along section (m)', 'Ground RL', 'Log depth (m)', 'Pile length (m)', 'Toe RL', ''].map((x, i) => h('th', { class: i > 1 ? 'num' : '' }, x)))),
            h('tbody', {}, rows.map((r, i) => h('tr', {}, h('td', { class: 'muted num' }, i + 1), h('td', {}, idOf(r.b)), num(i ? dash(r.step) : '-'), num(dash(r.at)), num(r.c ? dash(r.c.gl) : '-'), num(r.c ? dash(r.c.depth) : '-'), num(!r.pile ? '-' : r.pile.bad ? h('span', { class: 'err', title: r.pile.why }, r.pile.bad) : A.fix(r.pile.L, 1)), num(r.pile && !r.pile.bad ? dash(r.pile.toe) : '-'),
              h('td', {}, h('button', { class: 'quiet', disabled: !i, 'aria-label': 'Move ' + idOf(r.b) + ' earlier', onclick: () => move(i, -1) }, 'Earlier'), h('button', { class: 'quiet', disabled: i === rows.length - 1, 'aria-label': 'Move ' + idOf(r.b) + ' later', onclick: () => move(i, 1) }, 'Later'), h('button', { class: 'quiet', 'aria-label': 'Remove ' + idOf(r.b), onclick: () => toggle(idOf(r.b)) }, 'Remove')))))))])
    ];
  }
  window.PLPlan = { screen, groupFrom, planChanges, grouped, nearest, nextName, HEADS, placeTable, pileList, pileNotes, sizeOf, showList, refit() { view = null; }, section, route, column, settings, layout, placeNames, sptSteps, fitView, zoomView, panView };
})();
