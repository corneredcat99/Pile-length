/* Length check page: a list of piles with given loads and lengths, checked against the project's boreholes. */
(function () {
  'use strict';
  let A = null, at = null, only = 'all', soil = '', seen = new Map();   // at: case opened below the table
  const COLS = [['ref', 'Reference', 1], ['bh', 'Borehole', 1], ['id', 'Pile ID or dia. (mm)', 1], ['length', 'Length (m)'], ['toe', 'or toe RL (mSHD)'], ['wl', 'Working load (kN)'], ['c1', 'DA1-1 comp. (kN)'], ['c2', 'DA1-2 comp. (kN)'], ['t1', 'DA1-1 tension (kN)'], ['t2', 'DA1-2 tension (kN)'], ['col', 'COL RL (mSHD)'], ['fel', 'FEL RL (-S)'], ['shaftFactor', 'Shaft factor']];
  const STATUS = { pass: 'Pass', target: 'Above target UR', fail: 'Fail', error: 'Check input' };
  const SOURCE = { class: 'Stress class', derived: '1.4 and 1.12 x working load', entered: 'Entered' };
  const empty = c => COLS.every(([k]) => PL.isBlank(c[k]));

  // Results are kept until the case or anything in the project behind it changes.
  function results(P) {
    const key = JSON.stringify(Object.assign({}, P, { cases: 0, groups: 0, pilePlan: 0, piles: 0, info: 0, section: 0 })), next = new Map();
    if (key !== soil) { soil = key; seen = new Map(); }
    const out = P.cases.map(c => { if (empty(c)) return null; const k = JSON.stringify(c), r = seen.get(k) || PL.runCheck(P, c); next.set(k, r); return r; });
    seen = next; return out;
  }
  // UR shown for a case: the one closest to, or furthest above, its own target.
  function governing(r) { const k = PL.CASES.filter(x => r.result.share[x.key] !== undefined).reduce((a, b) => r.result.share[b.key] > r.result.share[a.key] ? b : a); return { name: k.name, ur: r.result.util[k.key], target: A.project().targets[k.key] }; }
  const urText = v => v >= 1e5 ? 'no resistance' : v.toFixed(3);
  const countText = list => { const r = list.filter(Boolean), n = s => r.filter(x => x.status === s).length; return r.length + ' case' + (r.length === 1 ? '' : 's') + (r.length ? ': ' : '') + [['pass', 'pass'], ['target', 'above target UR'], ['fail', 'fail'], ['error', 'with input to correct']].filter(([s]) => n(s)).map(([s, t]) => n(s) + ' ' + t).join(', ') + '.'; };

  // Pastes a block from Excel. A heading row is skipped and 5,850 is read as 5850.
  function place(P, shown, row, col, text) {
    const lines = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map(l => l.split('\t'));
    if (lines.length > 1 && !lines[0].some(v => /\d/.test(v.replace(/DA1-[12]|[\d.]+ x/gi, ''))) && lines[0].some(v => /borehole|pile|length|load|toe|DA1/i.test(v))) lines.shift();
    lines.forEach((l, i) => {
      let c = shown[row + i]; if (!c) { c = PL.newCase(); P.cases.push(c); }
      l.forEach((v, j) => { const d = COLS[col + j]; if (!d) return; v = v.trim(); if (!d[2] && /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v)) v = v.replace(/,/g, ''); const n = PL.num(v); c[d[0]] = d[2] || Number.isNaN(n) ? v : n; });
    });
    return lines.length;
  }

  function screen(helpers) {
    A = helpers; const { h, fix } = A, P = A.project();
    if (!P.boreholes.length) return h('section', { class: 'panel' }, h('h2', {}, 'Length check'), h('p', {}, 'Add boreholes first. Piles with given loads and lengths can then be checked here against the same ground.'), h('button', { class: 'primary', onclick: () => A.go('boreholes') }, 'Go to boreholes'));
    if (!P.cases.length) P.cases.push(PL.newCase());
    const first = results(P), shown = P.cases.filter((c, i) => only === 'all' || !first[i] || first[i].status !== 'pass'), designed = P.piles.some(p => p.use);
    if (!P.cases.includes(at)) at = null;
    const sum = h('strong', { role: 'status' }), rows = shown.map((c, i) => {
      const inputs = {}, stat = h('td', { class: 'verdict' }), ur = h('td', { class: 'verdict' }), best = h('td', { class: 'num' }), more = h('button', { onclick: () => { at = at === c ? null : c; A.draw(); const d = document.getElementById('detail'); if (d) d.scrollIntoView({ behavior: 'smooth' }); } });
      const cells = COLS.map(([k, label, text], j) => { const e = inputs[k] = text ? A.textIn(c, k, label + ' row ' + (i + 1)) : A.numIn(c, k, label + ' row ' + (i + 1)); if (k === 'bh') e.setAttribute('list', 'check-bh'); if (k === 'id') e.setAttribute('list', 'check-id');
        e.addEventListener('paste', x => { const t = (x.clipboardData || window.clipboardData).getData('text'); if (!/[\t\n]/.test(t.trim())) return; x.preventDefault(); const n = place(P, shown, i, j, t); A.changed(); A.draw(); A.toast(n + ' row' + (n === 1 ? '' : 's') + ' pasted. Check the values against your source.'); });
        return h('td', { style: 'min-width:' + ({ ref: 74, bh: 82, id: 96 }[k] || 64) + 'px' }, e); });
      const show = r => {
        const hint = {}; let good = null; try { good = r && PL.readCase(P, c); } catch (e) { /* the message is in the result cell */ }
        if (good) { hint.col = good.col; hint.length = good.L.toFixed(2); hint.toe = (good.col - good.L).toFixed(2); ['wl', 'c1', 'c2'].forEach(k => { hint[k] = good.pile[k]; }); hint.shaftFactor = '1'; }
        COLS.forEach(([k]) => { inputs[k].placeholder = hint[k] === undefined ? '' : hint[k]; });
        more.disabled = !r || r.status === 'error'; more.textContent = at === c ? 'Hide' : 'Details'; more.setAttribute('aria-expanded', String(at === c));
        if (!r) { [stat, ur, best].forEach(e => e.replaceChildren()); return; }
        if (r.status === 'error') { stat.replaceChildren(h('span', { class: 'msg err' }, A.T('Check input: ' + r.message))); ur.replaceChildren(); best.replaceChildren(); return; }
        const g = governing(r);
        stat.replaceChildren(h('strong', { class: { pass: 'okt', target: 'wrn', fail: 'err' }[r.status] }, STATUS[r.status]), ...[r.result.beyond > 1e-6 && 'Assumed ground: ' + fix(r.result.beyond, 2) + ' m', r.other && r.other.pass !== r.result.pass && 'NSF stress method changes outcome', r.undecided > 0 && 'Sandwiched layer undecided'].filter(Boolean).map(t => h('div', {}, h('span', { class: 'tag' }, t))));
        ur.replaceChildren(urText(g.ur) + ' / ' + g.target, h('div', { class: 'msg muted' }, g.name), ...(r.blocked ? [h('div', { class: 'msg err' }, r.result.governing + ' not met')] : []));
        best.replaceChildren(r.required === null ? 'None found' : fix(r.required, 1) + ' m');
      };
      return { c, show, el: h('tr', {}, h('td', { class: 'muted num' }, P.cases.indexOf(c) + 1), cells, stat, ur, best, h('td', {}, more), h('td', {}, h('button', { class: 'quiet', 'aria-label': 'Remove row ' + (i + 1), title: 'Remove row', onclick: () => { P.cases.splice(P.cases.indexOf(c), 1); A.changed(); A.draw(); } }, '\u00d7'))) };
    });
    const below = h('div'), refresh = () => { const all = results(P); rows.forEach(r => r.show(all[P.cases.indexOf(r.c)])); sum.textContent = countText(all); const r = at && all[P.cases.indexOf(at)]; below.replaceChildren(...(r && r.status !== 'error' ? [A.detail(r)] : [])); };
    A.watch(refresh); refresh();
    const some = P.cases.some(c => !empty(c));
    return [A.box('err', PL.settingsProblems(P)),
      h('section', { class: 'panel' }, h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, 'Length check'), h('label', { class: 'inline', style: 'margin-left:auto' }, 'Show', h('select', { 'aria-label': 'Cases shown', onchange: e => { only = e.target.value; A.draw(); } }, [['all', 'All cases'], ['not', 'Not passing']].map(([v, t]) => h('option', { value: v, selected: v === only }, t)))),
        h('button', { disabled: !some, onclick: () => A.download(A.fileName('_length_check.csv'), csvText(A), 'text/csv') }, 'Export CSV'), h('button', { disabled: !some, onclick: () => { buildReport(A); window.print(); } }, 'Print report')),
        h('p', { class: 'muted' }, 'Checks piles of a given length and load against the project\'s boreholes, design parameters and target UR. Paste a block from Excel into any cell; columns fill in the order shown.'),
        h('p', { class: 'muted' }, A.T('Grey values are used where a cell is blank: loads from the stress class in the pile ID, or 1.4 and 1.12 x the working load; COL from the borehole. Give a length or a toe RL.')),
        h('p', {}, sum),
        h('datalist', { id: 'check-bh' }, P.boreholes.map(b => h('option', { value: b.id }))), h('datalist', { id: 'check-id' }, [...new Set(P.piles.map(p => p.id).filter(Boolean))].map(v => h('option', { value: v }))),
        h('div', { class: 'scroll' }, h('table', { class: 'edit checks-table' }, h('thead', {}, h('tr', {}, ['', ...COLS.map(c => c[1]), 'Result', 'UR / target', 'Shortest that works', '', ''].map(t => h('th', {}, t)))), h('tbody', {}, rows.map(r => r.el)))),
        only !== 'all' && !shown.length ? h('p', { class: 'muted', style: 'margin-top:8px' }, 'Every case passes.') : null,
        h('div', { class: 'toolbar', style: 'margin:10px 0 0' }, h('button', { onclick: () => { P.cases.push(PL.newCase()); A.changed(); A.draw(); } }, 'Add row'),
          h('button', { disabled: !designed, title: designed ? '' : 'Add pile types first', onclick: () => { const l = PL.casesFromDesign(P); P.cases = P.cases.filter(c => !empty(c)).concat(l); only = 'all'; A.changed(); A.draw(); A.toast(l.length + ' cases added with their designed lengths. Edit the loads or lengths to check.'); } }, 'Add designed piles'),
          h('button', { class: 'quiet', disabled: !some, onclick: async () => { if (!await PLAsk.ask({ title: 'Clear the length check?', text: (P.cases.length === 1 ? 'The only row is' : 'All ' + P.cases.length + ' rows are') + ' removed. Boreholes and pile types stay. This cannot be undone.', ok: 'Clear all', danger: true })) return; P.cases = []; at = null; only = 'all'; A.changed(); A.draw(); } }, 'Clear all')),
        h('p', { class: 'msg muted', style: 'margin-top:10px' }, NOTE)), below];
  }
  const NOTE = 'Uses the same calculation as the Results page, so it checks loads and lengths, not the method itself. Structural capacity is not checked.';

  // ---------- export ----------
  const HEAD = ['No.', 'Reference', 'Borehole', 'Pile', 'Result', 'Diameter (mm)', 'COL RL (mSHD)', 'FEL RL (mSHD)', 'Shaft factor', 'Length (m)', 'Toe RL (mSHD)', 'Toe grade', 'Assumed ground (m)', 'Loads from', 'Working load (kN)', 'DA1-1 comp. (kN)', 'DA1-2 comp. (kN)', 'DA1-1 tension (kN)', 'DA1-2 tension (kN)', 'Qs (kN)', 'Qb (kN)', 'NSF (kN)', 'Rc DA1-1 (kN)', 'Rc DA1-2 (kN)', 'Shaft-only R (kN)', 'Rt DA1-1 (kN)', 'Rt DA1-2 (kN)', 'UR DA1-1', 'UR DA1-2', 'UR shaft', 'UR tension DA1-1', 'UR tension DA1-2', 'Socket (m)', 'Governing', 'Shortest that works (m)', 'Remarks'];
  function exportRows(P) {
    return results(P).map((c, i) => {
      if (!c) return null; const o = HEAD.map(() => ''), put = (k, v) => { o[HEAD.indexOf(k)] = v; };
      put('No.', i + 1); put('Reference', c.ref); put('Borehole', c.bh); put('Pile', c.pileId); put('Result', STATUS[c.status]);
      if (c.status === 'error') { put('Remarks', c.message); return o; }
      const r = c.result, p = c.pile, t = p.t1 + p.t2 > 0, u = k => r.util[k] === undefined ? '' : urText(r.util[k]);
      [['Diameter (mm)', Math.round(p.diameter * 1000)], ['COL RL (mSHD)', c.col], ['FEL RL (mSHD)', p.fel === null ? '' : p.fel], ['Shaft factor', p.shaftFactor], ['Length (m)', r.L.toFixed(2)], ['Toe RL (mSHD)', r.toe.toFixed(3)], ['Toe grade', r.toeLayer.grade], ['Assumed ground (m)', r.beyond.toFixed(2)], ['Loads from', SOURCE[c.source]], ['Working load (kN)', p.wl], ['DA1-1 comp. (kN)', p.c1], ['DA1-2 comp. (kN)', p.c2], ['DA1-1 tension (kN)', p.t1], ['DA1-2 tension (kN)', p.t2],
        ['Qs (kN)', r.Qs.toFixed(0)], ['Qb (kN)', r.Qb.toFixed(0)], ['NSF (kN)', r.NSF.toFixed(0)], ['Rc DA1-1 (kN)', r.R.c1.toFixed(0)], ['Rc DA1-2 (kN)', r.R.c2.toFixed(0)], ['Shaft-only R (kN)', r.R.shaft.toFixed(0)], ['Rt DA1-1 (kN)', t ? r.R.t1.toFixed(0) : ''], ['Rt DA1-2 (kN)', t ? r.R.t2.toFixed(0) : ''], ['UR DA1-1', u('c1')], ['UR DA1-2', u('c2')], ['UR shaft', u('shaft')], ['UR tension DA1-1', u('t1')], ['UR tension DA1-2', u('t2')],
        ['Socket (m)', r.embed], ['Governing', r.governing], ['Shortest that works (m)', c.required === null ? 'None found' : c.required.toFixed(1)], ['Remarks', c.warnings.join(' ')]].forEach(([k, v]) => put(k, v));
      return o;
    }).filter(Boolean);
  }
  // Pile IDs whose loads came from a stress class, for the class note in the basis.
  const classPiles = P => results(P).filter(c => c && c.source === 'class').map(c => ({ use: true, mode: 'stress', id: c.pileId }));
  function csvText(a) { A = a; const P = A.project(), t = PL.socketColumns(HEAD, exportRows(P), HEAD.indexOf('Socket (m)')); return A.toCsv([['Site', P.info.site], ['Job no.', P.info.job], ['Designer', P.info.designer], ['App', 'Pile Length v' + PL.VERSION], ['Summary', countText(results(P))], ...A.basis(classPiles(P)).concat(NOTE).map(x => ['Basis', x]), [], t.head, ...t.rows]); }
  function buildReport(a) {
    A = a; const { h } = A, P = A.project(), rows = exportRows(P), pick = ['No.', 'Reference', 'Borehole', 'Pile', 'COL RL (mSHD)', 'Length (m)', 'Toe RL (mSHD)', 'Toe grade', 'Assumed ground (m)', 'Working load (kN)', 'DA1-1 comp. (kN)', 'DA1-2 comp. (kN)', 'DA1-1 tension (kN)', 'DA1-2 tension (kN)', 'Rc DA1-1 (kN)', 'Rc DA1-2 (kN)', 'UR DA1-1', 'UR DA1-2', 'UR shaft', 'UR tension DA1-1', 'UR tension DA1-2', 'Socket (m)', 'Governing', 'Shortest that works (m)', 'Result'].map(k => HEAD.indexOf(k)).filter(i => !/tension/.test(HEAD[i]) || rows.some(r => PL.num(r[i]) > 0)), last = HEAD.length - 1;
    const t = PL.socketColumns(pick.map(i => HEAD[i]), rows.map(r => pick.map(i => r[i])), pick.indexOf(HEAD.indexOf('Socket (m)')));
    // Tension columns are printed only when a pile has tension, so the table fits the page.
    document.getElementById('report').replaceChildren(h('h1', {}, 'Pile length check'), h('p', {}, [P.info.site, P.info.job && 'Job ' + P.info.job, P.info.designer && 'Designer: ' + P.info.designer, new Date().toLocaleDateString('en-GB'), 'Pile Length v' + PL.VERSION].filter(Boolean).join(' | ')), h('p', {}, countText(results(P))),
      h('table', {}, h('thead', {}, h('tr', {}, t.head.map(x => h('th', {}, A.T(x))))), h('tbody', {}, t.rows.map(r => h('tr', {}, r.map(x => h('td', {}, x)))))),
      h('h3', {}, 'Basis'), h('ul', {}, A.basis(classPiles(P)).concat(NOTE).map(x => h('li', {}, A.basisText(x)))), ...(rows.some(r => r[last]) ? [h('h3', {}, 'Remarks'), h('ul', {}, rows.filter(r => r[last]).map(r => h('li', {}, 'No. ' + r[0] + (r[1] ? ', ' + r[1] : '') + ' (' + r[2] + ' / ' + r[3] + '): ', A.T(r[last]))))] : []));
  }
  window.PLCheck = { screen, results, place, exportRows, csvText, buildReport, HEAD, reset() { at = null; only = 'all'; } };
})();
