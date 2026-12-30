/* Borehole plan and section. Boreholes are drawn at their logged levels and true spacing, with pile toe levels.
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
  function planBox(P, toggle) {
    const h = A.h, all = P.boreholes.filter(b => idOf(b) && located(b)), on = all.filter(b => !hidden(b)); if (!on.length) return null;
    const key = all.map(b => idOf(b) + n(b.e) + ',' + n(b.n)).join('|'); if (!view || view.key !== key) view = Object.assign(fitView(on), { key });
    const svg = h('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, style: FONT, role: 'group', tabindex: 0, 'aria-label': 'Borehole plan, north up. Arrow keys move it, plus and minus zoom, 0 fits all.' });
    const paint = v => { if (v) view = v; svg.replaceChildren(...planParts(P, on, toggle).flat(9).filter(Boolean)); }, fit = () => paint(Object.assign(fitView(on), { key })), zoom = by => paint(zoomView(view, by, MID, H / 2));
    const at = e => { const m = svg.getScreenCTM(); return [(e.clientX - m.e) / m.a, (e.clientY - m.f) / m.d]; };      // allows for the border and page scaling
    let from = null, moved = false;
    const drag = e => {
      if (!from) return; const p = at(e);
      if (!moved && Math.hypot(p[0] - from.p[0], p[1] - from.p[1]) < 4) return;            // a small slip is still a click
      moved = true; svg.style.cursor = 'grabbing'; paint(panView(from.v, p[0] - from.p[0], p[1] - from.p[1]));
    };
    const drop = () => { from = null; svg.style.cursor = ''; window.removeEventListener('pointermove', drag); window.removeEventListener('pointerup', drop); window.removeEventListener('pointercancel', drop); };
    svg.addEventListener('pointerdown', e => { if (e.button !== 0 && e.button !== 1) return; if (e.button === 1) e.preventDefault(); from = { p: at(e), v: view }; moved = false; window.addEventListener('pointermove', drag); window.addEventListener('pointerup', drop); window.addEventListener('pointercancel', drop); });
    svg.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
    svg.addEventListener('wheel', e => { e.preventDefault(); const p = at(e); paint(zoomView(view, Math.pow(1.0015, -Math.max(-240, Math.min(240, e.deltaMode ? e.deltaY * 40 : e.deltaY))), p[0], p[1])); }, { passive: false });
    svg.addEventListener('keydown', e => {
      const go = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key]; if (e.target !== svg || e.ctrlKey || e.metaKey) return;
      if (go) paint(panView(view, go[0], go[1])); else if (e.key === '+' || e.key === '=') zoom(1.4); else if (e.key === '-') zoom(1 / 1.4); else if (e.key === '0') fit(); else return;
      e.preventDefault();
    });
    paint();
    return { svg, tools: h('div', { class: 'maptools' }, h('button', { 'aria-label': 'Zoom in', title: 'Zoom in', onclick: () => zoom(1.4) }, '+'), h('button', { 'aria-label': 'Zoom out', title: 'Zoom out', onclick: () => zoom(1 / 1.4) }, '\u2212'), h('button', { onclick: fit }, 'Zoom to fit')) };
  }
  function planParts(P, on, toggle) {
    const h = A.h, order = inSection(P), k = view.k, x = e => MID + (e - view.e) * k, y = v => H / 2 - (v - view.n) * k;
    const pts = on.map(b => ({ b, x: x(n(b.e)), y: y(n(b.n)), name: idOf(b), at: order.findIndex(id => same(id, idOf(b))) }));
    const kids = [h('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff' })];
    const line = order.map(id => pts.find(p => same(idOf(p.b), id))).filter(Boolean);
    if (line.length > 1) kids.push(h('path', { d: line.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(''), fill: 'none', stroke: '#2b3a8c', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
    const names = placeNames(pts);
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
    return kids;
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

  function screen(helpers) {
    A = helpers; const h = A.h, P = A.project(), named = P.boreholes.filter(idOf), panel = (...k) => h('section', { class: 'panel' }, ...k);
    if (!named.length) return panel(h('h2', {}, 'BH Plan'), h('p', {}, 'Add boreholes first. Those with an easting and northing then appear on the plan.'));
    const s = settings(P), order = inSection(P), away = s.order.filter(id => !order.includes(id)), put = o => { s.order = o; A.changed(); A.draw(); }, keep = o => put([...o, ...away]), toggle = id => keep(order.some(x => same(x, id)) ? order.filter(x => !same(x, id)) : [...order, id]);
    const rows = section(P), map = planBox(P, toggle), plan = map && map.svg, sec = sectionSvg(P, rows), lost = named.filter(b => !located(b));
    const byE = named.filter(b => located(b) && !hidden(b)).sort((a, b) => n(a.e) - n(b.e)).map(idOf), move = (i, d) => { const o = order.slice(); [o[i], o[i + d]] = [o[i + d], o[i]]; keep(o); };
    const num = v => h('td', { class: 'num' }, v), dash = v => isNum(v) ? A.fix(v, 2) : '-', piles = P.piles.filter(p => p.use && p.id);
    return [
      panel(h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, 'Borehole plan'), plan && h('button', { style: 'margin-left:auto', onclick: () => A.download(A.fileName('_plan.svg'), svgText(plan), 'image/svg+xml') }, 'Save plan (SVG)')),
        h('p', { class: 'muted' }, 'Select boreholes in the order they should appear in the section. Select one again to take it out. Scroll the mouse wheel to zoom and drag to move the plan.'),
        h('div', { class: 'planview' }, plan ? h('div', { class: 'map' }, map.tools, plan) : h('p', {}, named.some(located) ? 'All boreholes are hidden. Tick the ones to show.' : 'No borehole has both an easting and a northing yet. Enter them on the Boreholes screen.'),
          h('div', {}, h('h3', { style: 'margin-top:0' }, 'Boreholes shown'), showList(A, A.draw), h('h3', {}, 'Section line'), away.length ? h('p', { class: 'msg muted' }, 'Hidden, so left out of the section: ' + away.join(', ') + '.') : null, h('div', { class: 'toolbar' }, h('button', { disabled: !byE.length, onclick: () => put(byE) }, 'Add all, west to east'), h('button', { disabled: order.length < 2, onclick: () => keep(order.slice().reverse()) }, 'Reverse'), h('button', { disabled: !s.order.length, onclick: () => put([]) }, 'Clear')),
            lost.length ? h('div', { class: 'box wrn' }, 'Not on the plan, coordinates missing:', h('div', { class: 'toolbar', style: 'margin:6px 0 0' }, lost.map(b => h('button', { 'aria-pressed': s.order.some(x => same(x, idOf(b))), class: s.order.some(x => same(x, idOf(b))) ? 'on' : '', onclick: () => toggle(idOf(b)) }, idOf(b))))) : null))),
      panel(h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, 'Section'),
        h('label', { class: 'inline' }, 'Pile type ', A.select(s, 'pile', piles.length ? piles.map(p => p.id) : [['', 'None']], 'Pile type', A.draw)), h('label', { class: 'inline' }, 'Spacing ', A.select(s, 'spacing', [['scale', 'To scale'], ['equal', 'Equal']], 'Spacing', A.draw)),
        sec && h('button', { style: 'margin-left:auto', onclick: () => A.download(A.fileName('_section.svg'), svgText(sec.svg), 'image/svg+xml') }, 'Save section (SVG)')),
        !rows.length ? h('p', {}, 'No boreholes selected.') : [sec && sec.why ? h('div', { class: 'box wrn' }, sec.why) : null, sec ? h('div', { class: 'scroll' }, sec.svg) : h('p', { class: 'err' }, 'The selected boreholes have incomplete logs.'),
          h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['', 'Borehole', 'From previous (m)', 'Along section (m)', 'Ground RL', 'Log depth (m)', 'Pile length (m)', 'Toe RL', ''].map((x, i) => h('th', { class: i > 1 ? 'num' : '' }, x)))),
            h('tbody', {}, rows.map((r, i) => h('tr', {}, h('td', { class: 'muted num' }, i + 1), h('td', {}, idOf(r.b)), num(i ? dash(r.step) : '-'), num(dash(r.at)), num(r.c ? dash(r.c.gl) : '-'), num(r.c ? dash(r.c.depth) : '-'), num(!r.pile ? '-' : r.pile.bad ? h('span', { class: 'err', title: r.pile.why }, r.pile.bad) : A.fix(r.pile.L, 1)), num(r.pile && !r.pile.bad ? dash(r.pile.toe) : '-'),
              h('td', {}, h('button', { class: 'quiet', disabled: !i, 'aria-label': 'Move ' + idOf(r.b) + ' earlier', onclick: () => move(i, -1) }, 'Earlier'), h('button', { class: 'quiet', disabled: i === rows.length - 1, 'aria-label': 'Move ' + idOf(r.b) + ' later', onclick: () => move(i, 1) }, 'Later'), h('button', { class: 'quiet', 'aria-label': 'Remove ' + idOf(r.b), onclick: () => toggle(idOf(r.b)) }, 'Remove')))))))])
    ];
  }
  window.PLPlan = { screen, showList, refit() { view = null; }, section, route, column, settings, layout, placeNames, sptSteps, fitView, zoomView, panView };
})();
