/* Pile groups page: block failure of a group compared with its piles acting individually. The calculation is PL.runGroup in engine.js. */
(function () {
  'use strict';
  let A = null, at = 0, soil = '', seen = new Map(), grid = { nx: 2, ny: 2, sx: '', sy: '', id: '' };
  const COLS = [['ref', 'Pile no.', 1, PLPlan.HEADS.ref], ['id', 'Pile ID', 1, PLPlan.HEADS.id], ['x', 'X or easting (m)', 0, PLPlan.HEADS.e], ['y', 'Y or northing (m)', 0, PLPlan.HEADS.n], ['length', 'Length (m)', 0, /length/i]];
  const STATUS = { pass: 'Pass', target: 'Above target UR', fail: 'Fail', error: 'Check input' }, TONE = { pass: 'okt', target: 'wrn', fail: 'err', error: 'err' };
  const urText = v => v >= 1e5 ? 'no resistance' : v.toFixed(3);
  const empty = g => !PL.groupRows(g).length && ['name', 'bh', 'col', 'b', 'l', 'wl', 'c1', 'c2'].every(k => PL.isBlank(g[k]));
  const nameOf = (g, i) => PL.isBlank(g.name) ? 'Group ' + (i + 1) : String(g.name);
  const shapeText = s => s.kind === 'outline' ? 'outline around the piles' : fix(s.B) + ' x ' + fix(s.L) + ' m' + (s.kind === 'entered' ? ' (entered)' : '');
  const fix = (v, d) => A.fix(v, d === undefined ? 2 : d);

  // Results are kept until the group or anything in the project behind it changes.
  function results(P) {
    const key = JSON.stringify(Object.assign({}, P, { cases: 0, groups: 0, pilePlan: 0, info: 0, section: 0 })), next = new Map();
    if (key !== soil) { soil = key; seen = new Map(); }
    const out = P.groups.map(g => { if (empty(g)) return null; const k = JSON.stringify(g), r = seen.get(k) || PL.runGroup(P, g); next.set(k, r); return r; });
    seen = next; return out;
  }
  const place = (g, row, col, text) => PLPlan.placeTable(g.piles, PL.newGroupPile, COLS, row, col, text);

  // ---------- drawing ----------
  function sketch(r) {
    const h = A.h, s = r && r.shape, on = r ? r.piles.filter(q => Number.isFinite(q.x) && Number.isFinite(q.y)) : [];
    if (!on.length || !s) return h('p', { class: 'muted' }, s ? 'Enter pile positions to see the group in plan.' : 'The plan appears once the piles have positions.');
    const pts = (s.points || []).concat(on.flatMap(q => [[q.x - q.d / 2, q.y - q.d / 2], [q.x + q.d / 2, q.y + q.d / 2]])), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), W = 400, M = 22, k = Math.min((W - 2 * M) / (x1 - x0), 420 / (y1 - y0)), H = (y1 - y0) * k + 2 * M, off = (W - (x1 - x0) * k) / 2;
    const X = v => off + (v - x0) * k, Y = v => M + (y1 - v) * k, small = on.some(q => q.d * k < 26);
    return h('svg', { viewBox: '0 0 ' + W + ' ' + H.toFixed(1), role: 'img', 'aria-label': 'Plan of the group: ' + on.length + ' piles, block ' + shapeText(s), style: 'max-height:440px' },
      s.points && h('path', { d: 'M' + s.points.map(p => X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('L') + 'Z', fill: '#f4723014', stroke: '#c2571c', 'stroke-width': 1.6, 'stroke-dasharray': '6 4' }),
      on.map(q => h('g', {}, h('title', {}, 'Pile ' + q.name + ', ' + q.id + (q.L ? ', ' + fix(q.L) + ' m' : '')), h('circle', { cx: X(q.x), cy: Y(q.y), r: q.d / 2 * k, fill: q.over ? '#f4c7c3' : '#dfe5ea', stroke: q.over ? '#b3261e' : '#56636a', 'stroke-width': 1.3 }),
        small ? null : h('text', { x: X(q.x), y: Y(q.y) + 4, 'text-anchor': 'middle', style: 'fill:#1b2126' }, q.name))));
  }

  // ---------- result of one group ----------
  function verdict(r) {
    const { h, T } = A, num = v => h('td', { class: 'num' }, v), kn = v => A.fix(v, 0), s = r.shape, c = r.cases, b = r.result, n = r.piles.length;
    const single = r.over ? r.over + ' of ' + n + ' fail on their own' : r.high ? r.high + ' of ' + n + ' above target UR on their own' : 'All ' + n + ' piles pass on their own';
    const row = (label, x, y, o) => h('tr', o || {}, h('td', {}, T(label)), num(x), num(y)), mark = (k, w) => h('span', { class: c[k].ur[w] > 1 + 1e-9 ? 'err' : c[k].ur[w] > c[k].target + 1e-9 ? 'wrn' : '' }, urText(c[k].ur[w]));
    return [
      h('div', { class: 'verdict-line' }, h('span', { class: 'huge ' + TONE[r.status] }, urText(r.governs.UR)), h('div', {}, h('strong', { class: TONE[r.status] }, STATUS[r.status].toUpperCase()), h('div', { class: 'muted' }, T('Highest group UR, ' + r.governs.name + ', target ' + r.governs.target + '. Lower resistance: ' + (r.governs.lower === 'block' ? 'block failure' : 'individual piles') + '.')))),
      h('div', { class: 'scroll' }, h('table', { class: 'groupcmp' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { class: 'num' }, 'Block'), h('th', { class: 'num' }, 'Individual piles, total of ' + n))),
        h('tbody', {}, row('Qs (kN)', kn(b.Qs), kn(r.sum.Qs)), row('Qb (kN)', kn(b.Qb), kn(r.sum.Qb)), row('NSF (kN)', kn(b.NSF), kn(r.sum.NSF)),
          c.map((q, k) => [row('Rc ' + q.name.replace('Compression ', '') + ' (kN)', kn(q.R.block), kn(q.R.piles)), row('UR ' + q.name.replace('Compression ', '') + ', load ' + kn(q.load) + ' kN, target ' + q.target, mark(k, 'block'), mark(k, 'piles'), { class: 'urrow' })])))),
      h('p', { class: 'msg ' + (r.over ? 'err' : r.high ? 'wrn' : 'muted') }, single + '.'),
      h('p', { class: 'msg muted' }, T('Block: ' + shapeText(s) + ', perimeter ' + fix(s.perimeter) + ' m, area ' + fix(s.area) + ' m2, from COL ' + fix(r.col) + ' to RL ' + fix(r.toe) + ' (' + fix(r.D) + ' m).' + (r.spacing ? ' Closest piles: ' + r.spacing.a + ' and ' + r.spacing.b + ', ' + fix(r.spacing.s) + ' m apart (' + fix(r.spacing.ratio) + ' x diameter).' : ''))),
      A.box('wrn', r.warnings),
      h('details', {}, h('summary', {}, 'Layers along the block sides'), h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['From RL', 'To RL', 'Grade', 'N', 'fs (kPa)', 'Counted (m)', 'Qs (kN)', 'NSF (kPa)', 'NSF (kN)'].map((x, i) => h('th', { class: i === 2 ? '' : 'num' }, T(x))))),
        h('tbody', {}, b.rows.map(x => { const l = x.layer; return h('tr', { class: l.assumed ? 'assumed' : '' }, num(fix(l.top)), num(fix(l.top - x.length)), h('td', {}, l.grade + (l.assumed ? ' (assumed)' : '')), num(l.nLogged + (l.capped ? ' (' + l.n + ')' : '')), num(l.nsf ? '-' : A.fix(l.fs, 1)), num(fix(x.eligible)), num(l.nsf ? '-' : kn(x.qs)), num(l.nsf ? A.fix(l.nsfUnit, 1) : '-'), num(l.nsf ? kn(x.nsf) : '-')); })))),
        h('p', { class: 'msg muted' }, T('Base value qb at the toe: ' + kn(b.qb) + ' kPa, ' + b.toeLayer.grade + '.')))
    ];
  }

  // ---------- page ----------
  function screen(helpers) {
    A = helpers; const { h, T } = A, P = A.project(), head = h('h2', { style: 'margin:0' }, 'Pile groups');
    if (!P.boreholes.length) return h('section', { class: 'panel' }, head, h('p', {}, 'Add boreholes first. Groups of piles can then be checked here for block failure.'), h('button', { class: 'primary', onclick: () => A.go('boreholes') }, 'Go to boreholes'));
    const add = () => { P.groups.push(PL.newGroup()); at = P.groups.length - 1; A.changed(); A.draw(); };
    if (!P.groups.length) return h('section', { class: 'panel' }, head, h('p', {}, 'Checks a group of piles and the soil between them as one block, and compares it with the piles acting individually. The lower resistance is used (SS EN 1997-1 cl. 7.6.2.1).'), h('p', {}, 'Select piles on BH Plan to make a group from them, or add a group here and type its piles.'), h('div', { class: 'toolbar' }, h('button', { class: 'primary', onclick: () => A.go('plan') }, 'Select on BH Plan'), h('button', { onclick: add }, 'Add group')));
    at = Math.min(Math.max(at, 0), P.groups.length - 1); const g = P.groups[at], ids = [...new Set(P.piles.map(p => p.id).filter(Boolean))];
    if (!g.piles.length) g.piles.push(PL.newGroupPile(), PL.newGroupPile());
    if (!grid.id && ids.length) grid.id = ids[0];
    const list = P.groups.map((x, i) => { const n = h('span'), f = h('span', { class: 'msg' }); return { n, f, el: h('button', { 'aria-current': i === at, onclick: () => { at = i; A.draw(); } }, n, f) }; });
    const put = (o, k, l) => { const e = A.numIn(o, k, l); return e; };
    const top = { col: put(g, 'col', 'Group COL RL'), b: put(g, 'b', 'Block B'), l: put(g, 'l', 'Block L'), wl: put(g, 'wl', 'Group working load'), c1: put(g, 'c1', 'Group DA1-1 load'), c2: put(g, 'c2', 'Group DA1-2 load') };
    const rows = g.piles.map((q, i) => {
      const inputs = {}, note = h('td', { class: 'msg' });
      const cells = COLS.map(([k, label, text], j) => { const e = inputs[k] = text ? A.textIn(q, k, label + ' row ' + (i + 1)) : A.numIn(q, k, label + ' row ' + (i + 1)); if (k === 'id') e.setAttribute('list', 'group-id');
        e.addEventListener('paste', x => { const t = (x.clipboardData || window.clipboardData).getData('text'); if (!/[\t\n]/.test(t.trim())) return; x.preventDefault(); const n = place(g, i, j, t); A.changed(); A.draw(); A.toast(n + ' row' + (n === 1 ? '' : 's') + ' pasted. Check the values against your piling plan.'); });
        return h('td', { style: 'min-width:' + ({ ref: 60, id: 100 }[k] || 84) + 'px' }, e); });
      return { q, inputs, note, el: h('tr', {}, h('td', { class: 'muted num' }, i + 1), cells, note, h('td', {}, h('button', { class: 'quiet', 'aria-label': 'Remove pile ' + (i + 1), title: 'Remove pile', onclick: () => { g.piles.splice(i, 1); A.changed(); A.draw(); } }, '\u00d7'))) };
    });
    const out = h('div', { role: 'status' }), plan = h('div'), off = PLPlan.planChanges(P, g), few = a => a.slice(0, 6).join(', ') + (a.length > 6 ? ' and ' + (a.length - 6) + ' more' : '');
    const planNote = [off.moved.length > 0 && h('div', { class: 'box wrn' }, 'Position or pile ID differs from the pile list on BH Plan: ' + few(off.moved) + '. ', h('button', { onclick: () => { off.update(); A.changed(); A.draw(); A.toast('Piles updated from the plan.'); } }, 'Update from plan')), off.gone.length > 0 && h('div', { class: 'box wrn' }, 'No longer in the pile list on BH Plan: ' + few(off.gone) + '.')];
    const refresh = () => {
      const all = results(P), r = all[at];
      list.forEach((x, i) => { const q = all[i]; x.n.textContent = nameOf(P.groups[i], i); x.f.className = 'msg ' + (q ? TONE[q.status] : 'muted'); x.f.textContent = q ? ' - ' + { pass: 'pass', target: 'above target', fail: 'fail', error: 'check' }[q.status] : ''; });
      const done = r && r.status !== 'error', s = r && r.shape;
      top.col.placeholder = done ? r.col : ''; ['wl', 'c1', 'c2'].forEach(k => { top[k].placeholder = done ? r.loads[k] : ''; }); top.b.placeholder = s ? s.B.toFixed(2) : ''; top.l.placeholder = s ? s.L.toFixed(2) : '';
      rows.forEach(x => { const q = r && r.piles.find(z => z.row === x.q), e = q && q.result; x.inputs.length.placeholder = q && q.L ? q.L.toFixed(1) : ''; x.inputs.ref.placeholder = q ? q.name : '';
        const u = e && PL.CASES.filter(c => e.share[c.key] !== undefined).reduce((a, b) => e.share[b.key] > e.share[a.key] ? b : a); x.note.className = 'msg ' + (!e ? '' : q.over ? 'err' : q.pass ? 'okt' : 'wrn'); x.note.textContent = !e ? '' : /^(Founding|Rock)/.test(e.governing) ? e.governing + ' not met' : urText(e.util[u.key]); });
      out.replaceChildren(...(!r ? [h('p', { class: 'muted' }, 'Enter the borehole and the piles to see the result.')] : !done ? [h('div', { class: 'box err' }, T('Check input: ' + r.message))] : verdict(r)).flat(9).filter(Boolean));
      plan.replaceChildren(sketch(r));
    };
    const fill = async () => {
      let made; try { made = PL.gridPiles(grid.id, grid.nx, grid.ny, grid.sx, grid.sy); } catch (e) { A.toast(e.message); return; }
      if (PL.groupRows(g).length && !await PLAsk.ask({ title: 'Replace the piles of ' + nameOf(g, at) + '?', text: 'The ' + PL.groupRows(g).length + ' piles listed are replaced by a grid of ' + made.length + '.', ok: 'Replace piles' })) return;
      g.piles = made; A.changed(); A.draw();
    };
    A.watch(refresh); refresh();
    const lab = (t, e) => h('label', {}, T(t), e), cols = ['', ...COLS.map(c => c[1]), 'UR on its own', ''];
    return h('div', { class: 'bhl groups' },
      h('section', { class: 'panel list' }, h('h2', {}, 'Pile groups'), list.map(x => x.el), h('button', { onclick: add, style: 'border-color:var(--line);text-align:center' }, 'Add group'),
        h('div', { class: 'stack' }, h('button', { onclick: () => A.download(A.fileName('_groups.csv'), csvText(A), 'text/csv') }, 'Export CSV'), h('button', { onclick: () => { buildReport(A); window.print(); } }, 'Print report'))),
      h('div', {}, A.box('err', PL.settingsProblems(P)),
        h('section', { class: 'panel' }, h('div', { class: 'toolbar' }, head, h('button', { class: 'quiet', style: 'margin-left:auto', onclick: () => { const c = JSON.parse(JSON.stringify(g)); c.name = nameOf(g, at) + ' copy'; c.piles.forEach(r => { delete r.plan; }); P.groups.splice(at + 1, 0, c); at++; A.changed(); A.draw(); } }, 'Copy group'), h('button', { class: 'quiet', onclick: async () => { if (!empty(g) && !await PLAsk.ask({ title: 'Delete ' + nameOf(g, at) + '?', text: 'Its piles and loads are removed. Boreholes and pile types stay. This cannot be undone.', ok: 'Delete group', danger: true })) return; P.groups.splice(at, 1); A.changed(); A.draw(); } }, 'Delete group')),
          h('div', { class: 'heads' }, lab('Group name', A.textIn(g, 'name', 'Group name')), lab('Borehole', A.select(g, 'bh', P.boreholes.filter(b => b.id).map(b => b.id), 'Borehole of the group')), lab('COL RL (mSHD)', top.col), lab('Block B (m)', top.b), lab('Block L (m)', top.l), lab('Working load (kN)', top.wl), lab('DA1-1 load (kN)', top.c1), lab('DA1-2 load (kN)', top.c2)),
          h('p', { class: 'muted' }, 'Grey values are used where a cell is blank: COL from the pile type or borehole, B and L from the pile positions, loads from the piles together, and each length from the design at this borehole.'),
          h('details', { open: !PL.groupRows(g).length }, h('summary', {}, 'Fill in a regular grid'), h('div', { class: 'heads', style: 'margin-top:8px' }, lab('Pile ID', (() => { const e = A.textIn(grid, 'id', 'Grid pile ID'); e.setAttribute('list', 'group-id'); return e; })()), lab('Piles along X', put(grid, 'nx', 'Piles along X')), lab('Piles along Y', put(grid, 'ny', 'Piles along Y')), lab('Spacing along X (m)', put(grid, 'sx', 'Spacing along X')), lab('Spacing along Y (m)', put(grid, 'sy', 'Spacing along Y'))), h('button', { onclick: fill }, 'Fill in piles')),
          planNote, h('datalist', { id: 'group-id' }, ids.map(v => h('option', { value: v }))),
          h('div', { class: 'scroll', style: 'margin-top:10px' }, h('table', { class: 'edit' }, h('thead', {}, h('tr', {}, cols.map(t => h('th', {}, t)))), h('tbody', {}, rows.map(r => r.el)))),
          h('button', { style: 'margin-top:8px', onclick: () => { g.piles.push(PL.newGroupPile(g.piles.length ? g.piles[g.piles.length - 1].id : '')); A.changed(); A.draw(); } }, 'Add pile')),
        h('section', { class: 'panel' }, h('h2', {}, 'Block check'), out, h('p', { class: 'msg muted' }, T(NOTES.join(' '))))),
      h('section', { class: 'panel' }, h('h2', {}, 'Plan'), plan, h('p', { class: 'msg muted' }, 'Dashed line: block. Red pile: fails on its own.')));
  }
  const NOTES = ['The group resistance is the lower of the block and the sum of the individual piles (SS EN 1997-1 cl. 7.6.2.1).', 'The block is one large pile: perimeter x fs of each layer, and qb at toe level x plan area, with the same factors and target UR as the piles.', 'NSF on the block acts on its sides only.', 'Weaker soil below the toe, settlement, and tension on the group are not checked. Pile shaft factors do not reduce the block.'];

  // ---------- export ----------
  const HEAD = ['Group', 'Borehole', 'Piles', 'Result', 'COL RL (mSHD)', 'Block toe RL (mSHD)', 'Block', 'Perimeter (m)', 'Area (m2)', 'Closest spacing (x dia.)', 'Working load (kN)', 'DA1-1 load (kN)', 'DA1-2 load (kN)', 'Block Qs (kN)', 'Block Qb (kN)', 'Block NSF (kN)', 'Block Rc DA1-1 (kN)', 'Block Rc DA1-2 (kN)', 'Piles Rc DA1-1 (kN)', 'Piles Rc DA1-2 (kN)', 'Lower', 'UR DA1-1', 'UR DA1-2', 'Piles not passing', 'Remarks'];
  const PILE_HEAD = ['Group', 'Pile', 'Pile ID', 'X (m)', 'Y (m)', 'COL RL (mSHD)', 'Length (m)', 'Length from', 'Toe RL (mSHD)', 'Rc DA1-1 (kN)', 'Rc DA1-2 (kN)', 'Governing', 'Result'];
  function exportRows(P) {
    return results(P).map((r, i) => {
      if (!r) return null; const name = nameOf(P.groups[i], i), k = v => v.toFixed(0);
      if (r.status === 'error') return [name, r.bh, r.piles.length || '', STATUS.error, ...HEAD.slice(4, -1).map(() => ''), r.message];
      const [a, b] = r.cases, s = r.shape;
      return [name, r.bh, r.piles.length, STATUS[r.status], r.col, r.toe.toFixed(3), shapeText(s), s.perimeter.toFixed(2), s.area.toFixed(2), r.spacing ? r.spacing.ratio.toFixed(2) : '', r.loads.wl, r.loads.c1, r.loads.c2, k(r.result.Qs), k(r.result.Qb), k(r.result.NSF), k(a.R.block), k(b.R.block), k(a.R.piles), k(b.R.piles), r.governs.lower === 'block' ? 'Block' : 'Individual piles', urText(a.UR), urText(b.UR), r.over + r.high, r.warnings.join(' ')];
    }).filter(Boolean);
  }
  const pileRows = P => results(P).flatMap((r, i) => !r || r.status === 'error' ? [] : r.piles.map(q => [nameOf(P.groups[i], i), q.name, q.pile.canonical, Number.isFinite(q.x) ? q.x.toFixed(3) : '', Number.isFinite(q.y) ? q.y.toFixed(3) : '', q.col, q.L.toFixed(2), q.designed ? 'Design' : 'Entered', q.toe.toFixed(3), q.result.R.c1.toFixed(0), q.result.R.c2.toFixed(0), q.result.governing, q.over ? 'Fail' : q.pass ? 'Pass' : 'Above target UR']));
  const basisPiles = P => results(P).filter(Boolean).flatMap(r => r.piles).map(q => P.piles.find(p => String(p.id).toUpperCase() === String(q.id).toUpperCase()) || { mode: 'stress', id: q.id }).map(p => Object.assign({}, p, { use: true })).filter((p, i, a) => a.findIndex(x => x.id === p.id) === i);
  const basis = P => A.basis(basisPiles(P)).concat(NOTES);
  function csvText(a) { A = a; const P = A.project(); return A.toCsv([['Site', P.info.site], ['Job no.', P.info.job], ['Designer', P.info.designer], ['App', 'Pile Length v' + PL.VERSION], ...basis(P).map(x => ['Basis', x]), [], HEAD, ...exportRows(P), [], PILE_HEAD, ...pileRows(P)]); }
  function buildReport(a) {
    A = a; const { h, T } = A, P = A.project(), rows = exportRows(P), last = HEAD.length - 1, table = (hd, rs) => h('table', {}, h('thead', {}, h('tr', {}, hd.map(x => h('th', {}, T(x))))), h('tbody', {}, rs.map(r => h('tr', {}, r.map(x => h('td', {}, x))))));
    const plans = results(P).map((r, i) => r && r.shape && r.shape.points ? h('figure', {}, sketch(r), h('figcaption', {}, nameOf(P.groups[i], i))) : null).filter(Boolean);
    document.getElementById('report').replaceChildren(h('h1', {}, 'Pile group block check'), h('p', {}, [P.info.site, P.info.job && 'Job ' + P.info.job, P.info.designer && 'Designer: ' + P.info.designer, new Date().toLocaleDateString('en-GB'), 'Pile Length v' + PL.VERSION].filter(Boolean).join(' | ')),
      table(HEAD.slice(0, last), rows.map(r => r.slice(0, last))), h('div', { class: 'plans' }, plans), h('h3', {}, 'Piles'), table(PILE_HEAD, pileRows(P)),
      h('h3', {}, 'Basis'), h('ul', {}, basis(P).map(x => h('li', {}, A.basisText(x)))), ...(rows.some(r => r[last]) ? [h('h3', {}, 'Remarks'), h('ul', {}, rows.filter(r => r[last]).map(r => h('li', {}, r[0] + ': ', T(r[last]))))] : []));
  }
  window.PLGroup = { screen, results, place, exportRows, pileRows, csvText, buildReport, HEAD, open(i) { at = i; }, reset() { at = 0; } };
})();
