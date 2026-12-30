/* Screens. All calculation is in engine.js. */
(function () {
  'use strict';
  const STORE = 'pile-length-project', $ = id => document.getElementById(id);
  let P = PL.newProject(), tab = 'project', bhAt = 0, picked = null, refreshers = [], notices = [];

  // ---------- page building ----------
  function h(tag, props, ...kids) {
    const svg = ['svg', 'g', 'path', 'line', 'rect', 'text', 'circle', 'title'].includes(tag);
    const e = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k.startsWith('aria-') && typeof v === 'boolean') v = String(v);
      if (v === null || v === undefined || v === false) return;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (!svg && ['value', 'checked', 'disabled'].includes(k)) e[k] = v;
      else e.setAttribute(k, v === true ? '' : v);
    });
    kids.flat(9).forEach(c => { if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : String(c)); });
    return e;
  }
  // Typesets variables in wording written by the app: Beta becomes β, fs becomes f with a subscript s. {γ|Rd} gives any other symbol.
  // Not for text the user typed, nor for CSV, where cells stay plain.
  const SYMBOLS = { "sv'": ['σ′', 'v'], Beta: ['β'], Alpha: ['α'], fs: ['f', 's'], qb: ['q', 'b'], Qs: ['Q', 's'], Qb: ['Q', 'b'], cu: ['c', 'u'], Rc: ['R', 'c'], Rt: ['R', 't'], MF: ['γ', 'Rd'] };
  const T = t => typeof t !== 'string' ? t : t.split(/(sv'|\b(?:Beta|Alpha|fs|qb|Qs|Qb|cu|Rc|Rt|MF)\b|\{[^{}|]+\|[^{}]*\}|kN\/m3|\bm2\b|\bDA1-[12]\b| x (?=\S)|\(x )/).map(x => {
    if (/^DA1-[12]$/.test(x)) return h('span', { class: 'sym' }, x);   // never split at the hyphen
    const own = /^\{(.+)\|(.*)\}$/.exec(x), v = own ? [own[1], own[2]] : Object.prototype.hasOwnProperty.call(SYMBOLS, x) ? SYMBOLS[x] : null;
    return v ? h('span', { class: 'sym' }, v[0], v[1] && h('sub', {}, v[1])) : { 'kN/m3': 'kN/m³', m2: 'm²', ' x ': ' × ', '(x ': '(×\u00a0' }[x] || x;
  });
  const fix = (x, d) => Number(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const kN = x => fix(x, 0), m2 = x => fix(x, 2);
  const URtext = x => x >= 1e5 ? 'no resistance' : fix(x, 3);
  function toast(t) { const o = $('toast'); if (o) o.remove(); const e = h('div', { id: 'toast', role: 'status' }, t); document.body.append(e); setTimeout(() => e.remove(), 5000); }

  function save() { try { localStorage.setItem(STORE, JSON.stringify(P)); } catch (e) { /* storage may be blocked for local files */ } }
  function changed() { save(); refreshers.forEach(f => f()); }
  // Keeps typed text when it is not a number, so the error message can point at it.
  const typed = v => { const n = PL.num(v); return Number.isNaN(n) ? v.trim() : n; };
  function input(o, k, extra) {
    return h('input', Object.assign({ value: o[k] === undefined || o[k] === null ? '' : o[k], spellcheck: 'false', autocomplete: 'off', onchange: e => { o[k] = (extra && extra['data-text']) ? e.target.value.trim() : typed(e.target.value); changed(); } }, extra));
  }
  const textIn = (o, k, label) => input(o, k, { 'data-text': '1', 'aria-label': label });
  const numIn = (o, k, label) => input(o, k, { inputmode: 'decimal', class: 'num', 'aria-label': label });
  function select(o, k, options, label, after) {
    const list = options.map(x => Array.isArray(x) ? x : [x, x]);
    if (!list.some(x => String(x[0]) === String(o[k]))) list.unshift([o[k], o[k] === '' ? 'Choose' : o[k] + ' (not available)']);
    return h('select', { 'aria-label': label, onchange: e => { o[k] = e.target.value; changed(); if (after) after(); } }, list.map(x => h('option', { value: x[0], selected: String(x[0]) === String(o[k]) }, x[1])));
  }
  const check = (o, k, label, after) => h('input', { type: 'checkbox', checked: !!o[k], 'aria-label': label, onchange: e => { o[k] = e.target.checked; changed(); if (after) after(); } });
  const field = (label, control) => h('label', { class: 'field' }, h('span', {}, T(label)), control);
  const live = fn => { const e = h('div'); const f = () => e.replaceChildren(...[fn()].flat(9).filter(Boolean)); refreshers.push(f); f(); return e; };
  // As live, but the content is replaced only when it differs, so a click right after typing is not lost.
  const steady = fn => { const e = h('div'); const f = () => { const n = h('div', {}, fn()); if (n.innerHTML !== e.innerHTML) e.replaceChildren(...n.childNodes); }; refreshers.push(f); f(); return e; };
  const box = (kind, items) => items.length ? h('div', { class: 'box ' + kind }, items.length === 1 ? T(items[0]) : h('ul', {}, items.map(x => h('li', {}, T(x))))) : null;
  const allGrades = () => [...new Set(PL.activeRules(P).flatMap(PL.gradesOf))];
  const rockGrades = () => [...new Set(PL.activeRules(P).filter(r => r.competent).flatMap(PL.gradesOf))];

  // ---------- project settings ----------
  // Fills the DA1-2 resistance factors of both groups. Reads "Own values" once any of them is typed over.
  function slsField() {
    const now = PL.slsChoice(P), pick = h('select', { 'aria-label': 'DA1-2 resistance factors', onchange: e => { PL.setSls(P, e.target.value); changed(); draw(); toast('DA1-2 resistance factors set for bored and driven piles.'); } },
      !now && h('option', { value: '', selected: true, disabled: true }, 'Own values'), [['with', 'With explicit verification of SLS'], ['without', 'Without explicit verification of SLS']].map(([v, l]) => h('option', { value: v, selected: v === now }, l)));
    return h('label', { class: 'inline sls' }, 'DA1-2 resistance factors', pick);
  }
  const drivenNote = () => PL.usesDriven(P) && PL.drivenAsBored(P) ? h('div', { class: 'box info' }, 'Driven piles in this project use the same resistance factors as bored piles. Projects saved before driven piles had their own are kept this way, so that lengths do not change on opening. ', h('button', { onclick: () => { PL.useDrivenFactors(P); changed(); draw(); toast('Driven pile factors set. DP lengths are recalculated.'); } }, 'Use driven pile factors')) : null;
  // One row per demand case: its target UR and the factors that apply to it.
  function factorTable() {
    const f = P.factors, d = P.driven, na = () => h('span', { class: 'muted', title: 'Does not apply' }, '\u2013');
    const rows = { c1: ['mfC1', 'gb1', 'gs1'], c2: ['mfC2', 'gb2', 'gs2'], shaft: [null, null, 'fsShaft'], t1: ['mfT1', null, 'gt1'], t2: ['mfT2', null, 'gt2'] }, num = 'num', edge = 'num edge';
    const cell = (o, k, label, cls) => h('td', { class: cls }, k ? numIn(o, k, label) : na());
    return h('div', { class: 'scroll' }, h('table', { class: 'edit factors' }, h('thead', {},
      h('tr', {}, h('th', { rowspan: 2 }, 'Demand case'), h('th', { rowspan: 2, class: num }, 'Target UR'), h('th', { rowspan: 2, class: num }, T('Model factor MF')), h('th', { colspan: 2, class: 'group edge' }, 'Bored and other piles'), h('th', { colspan: 2, class: 'group edge' }, 'Driven piles (DP)')),
      h('tr', {}, ['Base {γ|b}', 'Shaft {γ|s}', 'Base {γ|b}', 'Shaft {γ|s}'].map((x, i) => h('th', { class: i % 2 ? num : edge }, T(x))))),
      h('tbody', {}, PL.CASES.map(c => h('tr', {}, h('td', {}, c.name), h('td', {}, numIn(P.targets, c.key, 'Target UR ' + c.name)),
        cell(f, rows[c.key][0], 'Model factor ' + c.name, num), cell(f, rows[c.key][1], 'Bored piles, base resistance factor ' + c.name, edge), cell(f, rows[c.key][2], 'Bored piles, shaft resistance factor ' + c.name, num),
        cell(d, rows[c.key][1], 'Driven piles, base resistance factor ' + c.name, edge), c.key === 'shaft' ? h('td', { class: num, title: 'One value for all pile types' }, live(() => h('span', { class: 'muted' }, f.fsShaft))) : cell(d, rows[c.key][2], 'Driven piles, shaft resistance factor ' + c.name, num))))));
  }
  // Partial factors to look up. Nothing here is read by the calculation; the SLS choice has its own copy in engine.js.
  // Values run A1 M1 R1 | A2 M1 M2 R4 (without explicit SLS verification) | A2 M1 M2 R4 (with it).
  const PARTIAL = [
    ['Action', [['Permanent', 'Unfav.', '1.35,,,1.00,,,,1.00,,,'], ['', 'Fav.', '1.00,,,1.00,,,,1.00,,,'], ['Variable', 'Unfav.', '1.50,,,1.30,,,,1.30,,,']]],
    ['Soil', [["tan φ'", '', ',1.00,,,1.00,1.25,,,1.00,1.25,'], ["c'", '', ',1.00,,,1.00,1.25,,,1.00,1.25,'], ['cu', '', ',1.00,,,1.00,1.40,,,1.00,1.40,'], ['Unit weight', '', ',1.00,,,1.00,1.00,,,1.00,1.00,']]],
    ['Driven piles', [['Base', '', ',,1.00,,,,1.70,,,,1.50'], ['Shaft', '', ',,1.00,,,,1.50,,,,1.30'], ['Total', '', ',,1.00,,,,1.70,,,,1.50'], ['Shaft in tension', '', ',,1.00,,,,2.00,,,,1.70']]],
    ['Bored piles and CFA', [['Base', '', ',,1.00,,,,2.00,,,,1.70'], ['Shaft', '', ',,1.00,,,,1.60,,,,1.40'], ['Total', '', ',,1.00,,,,2.00,,,,1.70'], ['Shaft in tension', '', ',,1.00,,,,2.00,,,,1.70']]]
  ];
  let partialOpen = false;
  function partialFactors() {
    const edge = i => i === 0 || i === 3 || i === 7 ? ' edge' : '', label = () => (partialOpen ? 'Hide' : 'Show') + ' partial factor table';
    const body = h('div', { id: 'partial-factors', hidden: !partialOpen }, h('h3', {}, 'Summary of partial factors (NA to SS EN 1997-1:2010)'),
      h('p', { class: 'muted msg' }, 'For reference only. R1 goes with DA1-1 and R4 with DA1-2. The choice above fills in the R4 values for base, shaft and shaft in tension; you can type over them.'),
      h('div', { class: 'scroll' }, h('table', { class: 'partial' }, h('thead', {},
        h('tr', {}, h('th', { colspan: 3, rowspan: 3 }), h('th', { colspan: 3, rowspan: 2, class: 'edge' }, 'Combination 1'), h('th', { colspan: 8, class: 'edge' }, 'Combination 2')),
        h('tr', {}, h('th', { colspan: 4, class: 'edge' }, 'Without explicit verification of SLS'), h('th', { colspan: 4, class: 'edge' }, 'With explicit verification of SLS')),
        h('tr', {}, 'A1 M1 R1 A2 M1 M2 R4 A2 M1 M2 R4'.split(' ').map((x, i) => h('th', { class: 'num' + edge(i) }, x)))),
        PARTIAL.map(([group, rows]) => h('tbody', {}, rows.map(([name, sub, v], i) => h('tr', {}, !i && h('th', { rowspan: rows.length, scope: 'rowgroup' }, group), h('td', { colspan: sub ? 1 : 2 }, T(name)), sub && h('td', {}, sub), v.split(',').map((x, k) => h('td', { class: 'num' + edge(k) }, x)))))))));
    const btn = h('button', { 'aria-expanded': String(partialOpen), 'aria-controls': 'partial-factors', onclick: () => { partialOpen = !partialOpen; body.hidden = !partialOpen; btn.textContent = label(); btn.setAttribute('aria-expanded', String(partialOpen)); } }, label());
    return [h('div', { class: 'toolbar', style: 'margin:10px 0 0' }, btn), body];
  }
  // Method choice and its values by soil.
  function nsfMethod() {
    const f = P.factors, s = P.nsf, alpha = s.type === 'alpha', key = alpha ? 'cu' : 'beta', name = alpha ? 'cu (kPa)' : 'Beta';
    return h('div', { class: 'parts' }, h('div', {}, h('h3', {}, 'Method and factors'),
      field('NSF method', select(s, 'type', [['beta', 'β method'], ['alpha', 'α method']], 'NSF method', draw)),
      h('p', { class: 'muted msg' }, T(alpha ? 'Total stress: fs = Alpha x cu. Use the final cu after consolidation, not the value straight from the site investigation.' : "Effective stress: fs = Beta x sv', with sv' the average effective vertical stress in the layer.")),
      alpha && field('Alpha', numIn(s, 'alpha', 'Alpha')),
      !alpha && [field('Minimum fs (kPa)', numIn(s, 'min', 'Minimum NSF')), field("How sv' is found", select(s, 'method', [['corrected', 'Corrected'], ['workbook', 'Workbook']], 'Effective stress method'))],
      field('Mobilisation factor {η|}', numIn(f, 'nsfMob', 'Mobilisation factor')), field('Load factor {γ|F}, DA1-1', numIn(f, 'nsf1', 'NSF load factor DA1-1')), field('Load factor {γ|F}, DA1-2', numIn(f, 'nsf2', 'NSF load factor DA1-2'))),
      h('div', {}, h('h3', {}, 'Values by soil'),
      !alpha && live(() => s.oneBeta !== undefined && s.soils.every(r => PL.num(r.beta) === PL.num(s.oneBeta)) ? h('div', { class: 'box info' }, T('This project was saved with one Beta, ' + s.oneBeta + ', for all soils. It is kept so that lengths do not change on opening. Use reference values, or edit the table, to give Beta by soil.')) : null),
      h('table', { class: 'edit', style: 'width:100%;margin-bottom:8px' }, h('thead', {}, h('tr', {}, h('th', {}, 'Soil grades'), h('th', { class: 'num', style: 'width:92px' }, T(name)), h('th', {}))),
        h('tbody', {}, s.soils.map((r, i) => h('tr', {}, h('td', {}, textIn(r, 'grades', 'NSF soil grades, row ' + (i + 1))), h('td', {}, input(r, key, { inputmode: 'decimal', class: 'num', 'aria-label': name + ' for ' + (r.grades || 'row ' + (i + 1)) })), h('td', {}, h('button', { class: 'quiet', 'aria-label': 'Remove ' + (r.grades || 'row ' + (i + 1)), onclick: () => { s.soils.splice(i, 1); changed(); draw(); } }, 'Remove')))))),
      h('div', { class: 'toolbar', style: 'margin:0' }, h('button', { onclick: () => { s.soils.push({ grades: '', beta: '', cu: '' }); changed(); draw(); } }, 'Add soil'),
        !alpha && h('button', { title: 'Fill 0.35, F1 0.35, F2 0.25, M (Marine Clay) 0.22', onclick: () => { PL.useReferenceBeta(P); changed(); draw(); toast('Reference β values set.'); } }, 'Use reference values')),
      live(() => { const o = PL.nsfMissing(P), add = o.some(g => !s.soils.some(r => PL.gradesOf(r).some(x => x.toUpperCase() === g.toUpperCase()))); return o.length ? h('div', { class: 'box err' }, 'NSF layers in ' + o.join(', ') + ' have no ', T(alpha ? 'cu' : 'Beta'), '. Piles there get no length until you enter it. ', add && h('button', { onclick: () => { PL.addNsfSoils(P); changed(); draw(); } }, 'Add to table')) : null; })),
      !alpha && h('div', {}, h('h3', {}, 'Unit weights'),
        field('Water {γ|w} (kN/m3)', numIn(s, 'gammaW', 'Unit weight of water')), field('Other ground {γ|} (kN/m3)', numIn(s, 'gammaDefault', 'Default unit weight')),
        Object.keys(s.gamma).map(g => field(g + ' {γ|} (kN/m3)', numIn(s.gamma, g, 'Unit weight ' + g)))));
  }
  function nsfText() {
    const s = P.nsf, alpha = s.type === 'alpha', key = alpha ? 'cu' : 'beta', list = s.soils.filter(r => PL.gradesOf(r).length && !PL.isBlank(r[key])).map(r => r.grades + ' ' + r[key]).join('; ') || 'none entered';
    return alpha ? 'NSF: Alpha method, Alpha ' + s.alpha + ', cu in kPa: ' + list + '.' : 'NSF: Beta method, Beta: ' + list + '. Minimum ' + (PL.isBlank(s.min) ? 0 : s.min) + " kPa. sv' method: " + s.method + '.';
  }
  function projectScreen() {
    const sets = [...new Set(P.rules.map(r => r.set))];
    const list = P.rules.filter(r => r.set === P.activeSet);
    const del = r => { P.rules.splice(P.rules.indexOf(r), 1); changed(); draw(); };
    return [
      live(() => box('err', PL.settingsProblems(P))),
      h('div', { class: 'board' },
        h('section', { class: 'panel full' }, h('h2', {}, 'Project'),
          h('div', { class: 'job-info' }, [['site', 'Site'], ['job', 'Job no.'], ['designer', 'Designer'], ['notes', 'Notes']].map(([k, l]) => h('label', {}, l, textIn(P.info, k, l))))),
        h('section', { class: 'panel factors-card' }, h('h2', {}, 'Target UR and factors'), live(drivenNote), steady(slsField), factorTable(), partialFactors()),
        h('section', { class: 'panel' }, h('h2', {}, 'Length search'),
          field('Length step (m)', numIn(P.search, 'step', 'Length step')), field('Minimum length (m)', numIn(P.search, 'min', 'Minimum length')),
          field('Limit on total length (m, optional)', numIn(P.search, 'maxTotal', 'Limit on total length')),
          field('Search below termination (m, max 40)', numIn(P.search, 'extra', 'Search below termination')), field('Significant layer: thicker than (m)', numIn(P.search, 'significant', 'Significant layer thickness'))),
        h('section', { class: 'panel' }, h('h2', {}, 'Toe checks'),
          h('label', { class: 'field tick' }, h('span', {}, 'Check rock socket when the toe is in rock'), check(P.checks, 'socketOn', 'Rock socket check')),
          field('Minimum socket (x diameter)', numIn(P.checks, 'socketMult', 'Minimum socket')),
          field('Rock grades that count', select(P.checks, 'rockGrade', ['All competent', ...rockGrades()], 'Rock grades that count')),
          field('Minimum rock penetration (m)', numIn(P.checks, 'minRock', 'Minimum rock penetration')),
          field('Founding grade', select(P.checks, 'founding', ['Any', ...allGrades()], 'Founding grade')),
          h('p', { class: 'muted msg' }, "A rock's own base value also needs the minimum socket.")),
      h('section', { class: 'panel classes-card' }, h('h2', {}, 'Stress classes'),
        h('p', { class: 'muted' }, 'Values are selected and approved by the professional engineer. The app only applies them. STD is used when a pile ID has no class letter.'),
        h('div', { class: 'scroll' }, h('table', { class: 'edit wide' }, h('thead', {}, h('tr', {}, ['Class', 'Stress (MPa)', ''].map(x => h('th', { class: x.includes('MPa') ? 'num' : '' }, x)))),
          h('tbody', {}, P.classes.map((c, i) => h('tr', {}, h('td', {}, textIn(c, 'code', 'Class code')), h('td', {}, numIn(c, 'stress', 'Stress')), h('td', {}, h('button', { class: 'quiet', onclick: () => { P.classes.splice(i, 1); changed(); draw(); } }, 'Remove'))))))),
        h('button', { style: 'margin-top:8px', onclick: () => { P.classes.push({ code: '', stress: '' }); draw(); } }, 'Add class')),
      h('section', { class: 'panel nsf-card' }, h('h2', {}, 'Negative skin friction (NSF)'), nsfMethod()),
      h('section', { class: 'panel full' }, h('h2', {}, 'Design parameter sets'),
        h('div', { class: 'halves' }, h('div', {}, h('div', { class: 'toolbar' }, h('label', { class: 'inline' }, 'Active set', select(P, 'activeSet', sets, 'Active set', draw)),
          h('button', { onclick: () => { let n = sets.length + 1; while (sets.includes('Set ' + n)) n++; const name = 'Set ' + n; P.rules.push(...list.map(r => Object.assign({}, r, { set: name }))); P.activeSet = name; changed(); draw(); } }, 'Copy to a new set'),
          h('button', { onclick: () => { const bad = PL.ruleProblems(P); if (bad.length) { toast('Not saved. ' + bad[0]); return; } download(P.activeSet.replace(/[^\w.-]+/g, '_') + '.params.json', JSON.stringify(PL.designSetFile(P), null, 1), 'application/json'); toast(P.activeSet + ' saved to your downloads folder.'); } }, 'Save this set'),
          h('button', { onclick: () => pickFile('.json', async x => loadSets(await x.text())) }, 'Load a set')),
        h('div', { class: 'toolbar', style: 'gap:6px 18px' }, h('span', { class: 'muted' }, 'Sets in this project:'), PL.setNames(P).map((s, i, all) => h('span', {}, h('strong', {}, s), s.toUpperCase() === P.activeSet.toUpperCase() ? ' (active)' : '',
          h('button', { class: 'quiet', disabled: all.length < 2, title: all.length < 2 ? 'A project needs at least one set' : '', 'aria-label': 'Delete ' + s, onclick: () => deleteSet(s) }, 'Delete')))),
        h('p', { class: 'muted' }, 'Save a set to reuse it in another project. Only the table below is saved. Loading also accepts a project file and takes only its sets.')),
        h('div', {}, h('label', { class: 'check' }, check(P.cap, 'on', 'Cap N in S(VI)', draw), 'Where S(VI) is logged with N above its design parameters, calculate with a capped N. The logged N is kept and reported.'),
        P.cap.on && field('N used for those S(VI) layers', numIn(P.cap, 'n', 'Capped N for S(VI)')),
        h('p', { class: 'muted' }, T('fs and qb: SPT = coefficient x N up to the limit; Fixed = the limit value. N minimum is included, N maximum is not. Separate several grades with commas.')))),
        h('div', { class: 'scroll' }, h('table', { class: 'edit wide sets' }, h('thead', {}, h('tr', {}, ['Grades', 'N min', 'N max', 'Material', 'Competent rock', 'Shaft', 'Coeff.', 'fs limit (kPa)', 'Base', 'Coeff.', 'qb limit (kPa)', 'R reference N', ''].map(x => h('th', { class: /^(N m|Coeff|fs|qb|R ref)/.test(x) ? 'num' : /^Comp/.test(x) ? 'mid' : '' }, T(x))))),
          h('tbody', {}, list.map(r => h('tr', {}, h('td', {}, textIn(r, 'grades', 'Grades')), h('td', {}, numIn(r, 'nMin', 'N min')), h('td', {}, numIn(r, 'nMax', 'N max')), h('td', {}, select(r, 'material', ['Fill', 'Soil', 'Rock'], 'Material')), h('td', {}, check(r, 'competent', 'Competent rock')),
            h('td', {}, select(r, 'sm', ['SPT', 'Fixed', 'None'], 'Shaft method')), h('td', {}, numIn(r, 'sc', 'Shaft coefficient')), h('td', {}, numIn(r, 'sl', 'fs limit')), h('td', {}, select(r, 'bm', ['SPT', 'Fixed', 'None'], 'Base method')), h('td', {}, numIn(r, 'bc', 'Base coefficient')), h('td', {}, numIn(r, 'bl', 'qb limit')), h('td', {}, numIn(r, 'rN', 'R reference N')),
            h('td', {}, h('button', { class: 'quiet', onclick: () => del(r) }, 'Remove'))))))),
        h('button', { style: 'margin-top:8px', onclick: () => { P.rules.push({ set: P.activeSet, grades: '', nMin: '', nMax: '', material: 'Soil', competent: false, sm: 'SPT', sc: '', sl: '', bm: 'None', bc: 0, bl: 0, rN: '' }); draw(); } }, 'Add row')))
    ];
  }

  // ---------- boreholes ----------
  const STRATA = { 'FILL': '#d5d8da', 'S(VI)': '#f3e3c3', 'S(V)': '#e6c894', 'S(IV)': '#cfa566', 'S(III)': '#a87a42', 'S(II)': '#855c2d', 'S(I)': '#64431e', 'O(E)': '#f0dcc8', 'O(D)': '#e8c5a4', 'O(C)': '#dba97c', 'O(B)': '#c98d5b', 'O(A)': '#b07443', 'CORE LOSS': '#f4c7c3' };
  const strataColour = g => STRATA[String(g).trim().toUpperCase()] || '#dfe5ea';
  function strataPlot(b, marks) {
    const start = PL.num(PL.isBlank(b.start) ? 0 : b.start), ds = b.layers.map(l => PL.num(l.depth));
    if (!ds.length || ds.some((d, i) => !(d > (i ? ds[i - 1] : start)))) return h('p', { class: 'muted' }, 'The strata plot appears once the depths are complete.');
    const add = PL.groundAbove(b), up = add ? add.height : 0, max = ds[ds.length - 1], H = 560, y = d => 14 + (d + up) / (max + up) * (H - 30), gl = PL.num(b.gl), kids = [];
    if (add) { kids.push(h('rect', { x: 46, y: y(-up), width: 62, height: Math.max(0.5, y(0) - y(-up) - 1), fill: strataColour(add.grade), 'fill-opacity': 0.45, stroke: '#56636a', 'stroke-dasharray': '3 2' })); if (y(0) - y(-up) > 13) kids.push(h('text', { x: 77, y: (y(0) + y(-up)) / 2 + 4, 'text-anchor': 'middle', style: 'fill:#1b2126' }, add.grade)); }
    const groups = [];
    b.layers.forEach((l, i) => { const g = groups[groups.length - 1]; if (g && g.grade === l.grade) g.base = ds[i]; else groups.push({ grade: l.grade, top: i ? ds[i - 1] : start, base: ds[i] }); });
    groups.forEach(g => {
      kids.push(h('rect', { x: 46, y: y(g.top), width: 62, height: Math.max(0.5, y(g.base) - y(g.top) - 1), fill: strataColour(g.grade) }));
      if (y(g.base) - y(g.top) > 13) kids.push(h('text', { x: 77, y: (y(g.top) + y(g.base)) / 2 + 4, 'text-anchor': 'middle', style: 'fill:' + (/S\((III|II|I)\)/i.test(g.grade) ? '#fff' : '#1b2126') }, g.grade));
    });
    (marks || []).forEach(s => kids.push(h('line', { x1: 43, x2: 43, y1: y(s.top), y2: y(s.base), stroke: '#f47230', 'stroke-width': 3 })));
    let last = -99;
    b.layers.forEach((l, i) => { const t = i ? ds[i - 1] : start, mid = (y(t) + y(ds[i])) / 2; if (l.nsf) kids.push(h('line', { x1: 111, x2: 111, y1: y(t), y2: y(ds[i]), stroke: '#b3261e', 'stroke-width': 2 })); if (mid - last > 11) { kids.push(h('text', { x: 118, y: mid + 4 }, PL.isBlank(l.n) ? 'no N' : 'N ' + l.n)); last = mid; } });
    const stepD = max > 30 ? 10 : 5;
    for (let d = 0; d <= max; d += stepD) kids.push(h('text', { x: 40, y: y(d) + 4, 'text-anchor': 'end' }, d + ' m'));
    const w = PL.num(b.wt), c = PL.num(b.cut);
    const mark = (d, t, col) => { if (d >= -up && d <= max) kids.push(h('line', { x1: 44, x2: 150, y1: y(d), y2: y(d), stroke: col, 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }), h('text', { x: 153, y: y(d) + 4 }, t)); };
    mark(w, 'Water', '#257de0'); if (!Number.isNaN(c)) mark(gl - c, 'COL', '#1b2126');
    return h('svg', { viewBox: '0 0 190 ' + H, role: 'img', 'aria-label': 'Strata for borehole ' + b.id }, kids);
  }
  function pasteTable(e, b, row, col) {
    const t = (e.clipboardData || window.clipboardData).getData('text');
    if (!/[\t\n]/.test(t.trim())) return;
    e.preventDefault();
    const keys = ['depth', 'n', 'grade', 'desc', 'nsf'];
    t.replace(/\r/g, '').replace(/\n+$/, '').split('\n').forEach((line, i) => {
      if (!b.layers[row + i]) b.layers.push(PL.newLayer());
      line.split('\t').forEach((v, j) => { const k = keys[col + j]; if (!k) return; b.layers[row + i][k] = k === 'nsf' ? /^(y|yes|true|1)$/i.test(v.trim()) : k === 'desc' || k === 'grade' ? v.trim() : typed(v); });
    });
    changed(); draw(); toast('Pasted. Check the values against the log.');
  }
  // What is assumed between the logged and the actual ground level.
  function abovePart(b) {
    const a = PL.groundAbove(b), gl = PL.num(b.gl), agl = PL.num(b.agl), cut = PL.num(b.cut), blank = PL.isBlank(b.agl);
    const high = cut > (a ? a.level : gl) + 1e-6 && h('div', { class: 'box wrn' }, 'COL ' + m2(cut) + ' is above the ' + (a ? 'actual' : 'logged') + ' ground level. Enter the actual ground RL above to calculate this borehole.');
    if (!a) return [h('p', {}, blank || Number.isNaN(agl) ? 'None. If the site is now higher than when it was logged, enter the actual ground RL above.' : 'The actual ground RL is not above the logged ground RL, so nothing is added. COL sets the top of the pile.'), high];
    const others = P.boreholes.filter(x => x !== b && PL.num(x.agl) !== a.level);
    return [h('p', {}, 'Assumed for ' + m2(a.height) + ' m, RL ' + m2(gl) + ' to ' + m2(a.level) + ': ' + a.grade + ', N = ' + a.n + (a.nsf ? ', with NSF' : '') + '. Copied from the top layer, lowest N.'),
      h('p', { class: 'muted' }, 'Its weight is added to the stress used for NSF. New fill can cause NSF in soft layers below it, so check which layers are ticked.'), high,
      others.length > 0 && h('button', { onclick: async () => { const differ = others.filter(x => !PL.isBlank(x.agl)).length; if (differ && !await PLAsk.ask({ title: 'Use RL ' + m2(a.level) + ' for all boreholes?', text: differ + (differ > 1 ? ' boreholes have' : ' borehole has') + ' a different actual ground RL, which will be replaced.', ok: 'Use for all' })) return; P.boreholes.forEach(x => { x.agl = a.level; }); changed(); draw(); toast('Actual ground RL ' + m2(a.level) + ' set for all boreholes. Those logged at or above it are not changed by it.'); } }, 'Use RL ' + m2(a.level) + ' for all boreholes')];
  }
  function boreholeScreen() {
    const add = () => { P.boreholes.push(PL.newBorehole()); bhAt = P.boreholes.length - 1; changed(); draw(); };
    bhAt = Math.min(bhAt, Math.max(0, P.boreholes.length - 1));
    const b = P.boreholes[bhAt];
    if (!b) return h('section', { class: 'panel' }, h('h2', {}, 'Boreholes'), h('p', {}, 'No boreholes yet. Read them from log PDFs, add one by hand, or use Import workbook.'), h('div', { class: 'toolbar' }, h('button', { class: 'primary', onclick: () => { tab = 'logs'; draw(); } }, 'Read log PDFs'), h('button', { onclick: add }, 'Add borehole')));
    b.ext = b.ext || { override: false, grade: '', n: '' };
    // Buttons stay in place while their text updates, so a click right after typing is not lost.
    const listBox = P.boreholes.map((x, i) => {
      const name = h('span'), flag = h('span', { class: 'msg err' });
      const f = () => { const ok = PL.boreholeProblems(P, x).ok, n = ok ? undecided(x) : 0; name.textContent = x.id || 'New borehole'; flag.className = 'msg ' + (ok ? 'wrn' : 'err'); flag.textContent = ok ? (n ? ' - ' + n + ' to decide' : '') : ' - check'; };
      refreshers.push(f); f();
      return h('button', { 'aria-current': i === bhAt, onclick: () => { bhAt = i; draw(); } }, name, flag);
    });
    const rowMsg = b.layers.map(() => h('td', { class: 'msg' }));
    const refresh = () => {
      const p = PL.boreholeProblems(P, b), w = PL.boreholeWarnings(P, b);
      rowMsg.forEach((c, i) => { const e = p.rows[i], x = w.find(y => y.row === i); c.className = 'msg ' + (e ? 'err' : 'wrn'); c.textContent = e ? e.join(' ') : x ? x.text : ''; });
    };
    refreshers.push(refresh); refresh();
    const cell = (l, k, i, j) => { const e = k === 'desc' ? textIn(l, k, 'Description') : k === 'grade' ? input(l, k, { 'data-text': '1', list: 'grades', 'aria-label': 'Grade' }) : numIn(l, k, k === 'n' ? 'SPT N or R' : 'Base depth'); e.addEventListener('paste', x => pasteTable(x, b, i, j)); return h('td', { style: k === 'desc' ? 'min-width:170px' : k === 'grade' ? 'min-width:90px' : '' }, e); };
    const head = (k, l, t) => h('label', {}, l, t ? textIn(b, k, l) : numIn(b, k, l));
    return h('div', { class: 'bhl' },
      h('section', { class: 'panel list' }, h('h2', {}, 'Boreholes'), listBox, h('button', { onclick: add, style: 'border-color:var(--line);text-align:center' }, 'Add borehole')),
      h('div', {}, h('section', { class: 'panel' },
        h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, live(() => b.id || 'New borehole')), h('button', { class: 'quiet', style: 'margin-left:auto', onclick: async () => { if (await PLAsk.ask({ title: 'Delete borehole ' + (b.id || '') + '?', text: 'Its levels and layers are removed from the project. This cannot be undone.', ok: 'Delete borehole', danger: true })) { P.boreholes.splice(bhAt, 1); changed(); draw(); } } }, 'Delete borehole')),
        live(() => box('err', PL.boreholeProblems(P, b).head)),
        steady(() => { const n = undecided(b); return n > 0 && h('div', { class: 'box wrn' }, n + (n > 1 ? ' sandwiched layers are' : ' sandwiched layer is') + ' not decided yet. ', h('button', { onclick: toSandwich }, 'Go to sandwiched layers')); }),
        h('div', { class: 'heads' }, head('id', 'Borehole ID', 1), head('gl', 'Ground RL in log (mSHD)'), head('agl', 'Actual ground RL, if higher'), head('cut', 'Default COL RL (mSHD)'), head('wt', 'Water depth below GL (m)'), head('start', 'Log start depth (m)'), head('e', 'Easting'), head('n', 'Northing')),
        h('label', { class: 'field wide' }, 'All water depths', input(b, 'wts', { 'data-text': '1', 'aria-label': 'All recorded water depths (m)', placeholder: 'Every recorded depth in m, separated by commas' })),
        live(() => { const w = PL.waterBelowHighest(b), top = PL.highestWater(b); return h('div', {}, w ? h('div', { class: 'box wrn' }, 'The highest recorded water level is ' + m2(w.v) + ' m below ground. It is recommended over ' + m2(PL.num(b.wt)) + ' m. ', h('button', { onclick: () => { b.wt = w.v; changed(); draw(); } }, 'Use highest level')) : null, top && b.layers.some(l => l.nsf) ? h('p', { class: 'msg muted' }, 'With NSF layers, a higher water level lowers the calculated NSF. Check a lower level too.') : null); }),
        h('p', { class: 'muted' }, 'Enter the depth at the base of each interval. You can paste a block copied from Excel into any cell; columns fill in the order shown.'),
        h('datalist', { id: 'grades' }, [...allGrades(), PL.CORE_LOSS].map(g => h('option', { value: g }))),
        h('div', { class: 'scroll' }, h('table', { class: 'edit layers' }, h('thead', {}, h('tr', {}, ['', 'Base depth (m)', 'SPT N / R', 'Grade', 'Description', 'NSF', '', ''].map(x => h('th', {}, x)))),
          h('tbody', {}, b.layers.map((l, i) => h('tr', {}, h('td', { class: 'muted num' }, i + 1), cell(l, 'depth', i, 0), cell(l, 'n', i, 1), cell(l, 'grade', i, 2), cell(l, 'desc', i, 3), h('td', {}, check(l, 'nsf', 'NSF')), h('td', {}, h('button', { class: 'quiet', 'aria-label': 'Remove layer ' + (i + 1), onclick: () => { b.layers.splice(i, 1); changed(); draw(); } }, 'Remove')), rowMsg[i]))))),
        h('button', { style: 'margin-top:8px', onclick: () => { b.layers.push(PL.newLayer()); changed(); draw(); const r = document.querySelectorAll('.bhl table.edit tbody tr'); r[r.length - 1].querySelector('input').focus(); } }, 'Add layer'),
        h('h3', {}, 'Ground above the log'), steady(() => abovePart(b)),
        h('h3', {}, 'Ground below borehole termination'),
        live(() => { try { const x = PL.extension(P, b); return h('p', {}, x.extra ? 'Assumed for ' + x.extra + ' m: ' + x.grade + ', N = ' + x.n + '. ' + x.source + '.' : x.note); } catch (e) { return h('p', { class: 'err' }, e.message); } }),
        h('label', { class: 'check' }, check(b.ext, 'override', 'Set assumed ground', draw), 'Set the assumed ground myself'),
        b.ext.override && h('div', { class: 'heads' }, h('label', {}, 'Grade', select(b.ext, 'grade', allGrades(), 'Assumed grade')), h('label', {}, 'SPT N / R', numIn(b.ext, 'n', 'Assumed N')))),
        h('div', { id: 'sandwiched' }, steady(() => sandwichPart(b)))),
      h('section', { class: 'panel' }, live(() => strataPlot(b, PL.sandwiches(P, b).list)), h('p', { class: 'msg muted' }, 'Orange bar: sandwiched layer. Red bar: NSF layer. Dashed box: assumed ground above the log.')));
  }

  // ---------- sandwiched layers (on the Boreholes page) ----------
  const toSandwich = () => window.scrollTo(0, window.scrollY + $('sandwiched').getBoundingClientRect().top - document.querySelector('header.bar').offsetHeight - 16);
  const undecided = b => PL.sandwiches(P, b).list.filter(s => !s.choice).length;
  function lengthWith(b, s, choice, pile) {
    const c = PL.runCase(P, Object.assign({}, b, { sandwich: Object.assign({}, b.sandwich, { [s.key]: choice }) }), pile);
    return c.status === 'ok' ? c.result.L : c.status === 'none' ? 'No length works' : null;
  }
  const lengthText = v => v === null ? 'Check input' : typeof v === 'number' ? fix(v, 1) + ' m' : v;
  const fromRow = r => r.grade + ', N ' + r.n + (r.capped ? ' (' + r.used + ' used)' : '');
  function sandwichPart(b) {
    const S = PL.sandwiches(P, b), okLog = PL.boreholeProblems(P, b).ok, piles = P.piles.filter(p => p.use);
    b.sandwich = b.sandwich || {};
    const set = (list, v) => { list.forEach(s => { b.sandwich[s.key] = v; }); changed(); };
    const card = s => {
      const td = v => h('td', { class: 'num' }, v), line = (name, top, base, n, fs, qb, strong) => h('tr', strong ? { style: 'font-weight:600' } : {}, h('td', {}, name), td(m2(top) + ' to ' + m2(base)), h('td', {}, n), td(fs), td(qb));
      const own = S.rows.slice(s.from, s.to + 1), span = k => { const v = own.map(r => r[k]), a = Math.min(...v), z = Math.max(...v); return a === z ? fix(a, 0) : fix(a, 0) + ' to ' + fix(z, 0); };
      const A = S.rows[s.above], B = S.rows[s.below], w = s.weak;
      const opt = (v, t, sub) => h('label', { class: 'check', style: 'align-items:start' }, h('input', { type: 'radio', name: 'sw' + s.from, checked: s.choice === v, style: 'width:16px;height:16px;margin:2px 0 0;flex:none', onchange: () => set([s], v) }), h('span', {}, t, h('span', { class: 'msg muted', style: 'display:block' }, T(sub))));
      const lengths = okLog && piles.map(p => ({ p, a: lengthWith(b, s, 'keep', p), z: lengthWith(b, s, 'weak', p) }));
      return h('section', { class: 'panel', 'data-key': s.key + ' ' + s.choice },
        h('div', { class: 'toolbar', style: 'margin-bottom:4px' }, h('h2', { style: 'margin:0' }, m2(s.top) + ' to ' + m2(s.base) + ' m: ' + s.grade + ', ' + m2(s.thickness) + ' m thick'), !s.choice && h('span', { class: 'tag' }, 'Not decided')),
        h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['', 'Depth (m)', 'Grade and N', 'fs (kPa)', 'qb (kPa)'].map((x, i) => h('th', { class: i === 1 || i > 2 ? 'num' : '' }, T(x))))), h('tbody', {},
          line('Weaker soil above', A.top, A.base, fromRow(A), fix(A.fs, 0), fix(A.qb, 0)),
          line('This layer', s.top, s.base, s.grade + ', N ' + s.ns.join(', '), span('fs'), span('qb'), true),
          line('Weaker soil below', B.top, B.base, fromRow(B), fix(B.fs, 0), fix(B.qb, 0))))),
        h('div', { style: 'margin:12px 0 4px' },
          opt('keep', 'Keep as logged', 'Uses the logged grade and N.'),
          opt('weak', 'Use the surrounding soil', 'fs up to ' + fix(w.fs, 0) + ' kPa from ' + fromRow(S.rows[w.fsRow]) + '; qb up to ' + fix(w.qb, 0) + ' kPa from ' + fromRow(S.rows[w.qbRow]) + '.' + (own.some(r => r.rule.material === 'Rock') ? ' No longer counts as rock.' : ''))),
        lengths && lengths.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Pile type', 'Length as logged', 'With surrounding soil', 'Change'].map((x, i) => h('th', { class: i ? 'num' : '' }, x)))), h('tbody', {}, lengths.map(x => h('tr', {}, h('td', {}, x.p.id), td(lengthText(x.a)), td(lengthText(x.z)), td(typeof x.a === 'number' && typeof x.z === 'number' ? (Math.abs(x.z - x.a) < 1e-6 ? 'none' : (x.z > x.a ? '+' : '') + fix(x.z - x.a, 1) + ' m') : '-'))))))
          : h('p', { class: 'muted' }, okLog ? 'Add pile types to see the effect on length.' : 'Correct the errors above to see the effect on length.'));
    };
    return [h('section', { class: 'panel' }, h('h2', {}, 'Sandwiched layers'),
        h('p', { class: 'muted' }, 'A better layer with weaker soil above and below. Weak lenses are not listed because they are always calculated as logged. Undecided layers are calculated as logged and marked in the results.'),
        !okLog && h('p', {}, 'This borehole has input errors. Correct them above first.'),
        S.list.length ? h('div', { class: 'toolbar', style: 'margin:0' }, h('button', { onclick: () => set(S.list, 'keep') }, 'Keep all as logged'), h('button', { onclick: () => set(S.list, 'weak') }, 'Use surrounding soil for all'), h('span', { class: 'msg muted' }, 'Applies to this borehole only. Each length table assumes the other layers stay as now chosen.')) : okLog && h('p', {}, 'No sandwiched layers found.')),
      S.list.map(card)];
  }
  function sandwichNotes() {
    const part = { weak: [], keep: [], '': [] };
    P.boreholes.forEach(b => PL.sandwiches(P, b).list.forEach(s => part[s.choice].push(b.id + ' ' + m2(s.top) + '-' + m2(s.base) + ' m (' + s.grade + ', N ' + s.ns.join('/ ') + (s.choice === 'weak' ? '; fs up to ' + fix(s.weak.fs, 0) + ' kPa, qb up to ' + fix(s.weak.qb, 0) + ' kPa' : '') + ')')));
    return [part.weak.length && 'Sandwiched layers given the values of the surrounding soil: ' + part.weak.join('; ') + '.',
      part.keep.length && 'Sandwiched layers kept as logged by the designer: ' + part.keep.join('; ') + '.',
      part[''].length && 'Sandwiched layers NOT YET DECIDED, calculated as logged: ' + part[''].join('; ') + '.'];
  }

  // ---------- pile types ----------
  function pileScreen() {
    const cols = ['Use', 'Pile ID', 'Loads from', 'Working load (kN)', 'DA1-1 comp. (kN)', 'DA1-2 comp. (kN)', 'DA1-1 tension (kN)', 'DA1-2 tension (kN)', 'COL RL (blank = borehole)', 'FEL RL (-S only)', 'Shaft factor', ''];
    const row = p => {
      const loads = live(() => { try { const r = PL.resolvePile(P, p); return [h('span', { class: 'msg muted' }, r.typeName.charAt(0).toUpperCase() + r.typeName.slice(1) + ', D = ' + fix(r.diameter * 1000, 0) + ' mm, class ' + r.cls + (r.tension ? ', tension' : '') + (r.group ? ', group ' + r.group : '') + (r.exclude ? ', no positive friction above FEL' : '')), r.warnings.map(w => h('div', { class: 'msg wrn' }, w))]; } catch (e) { return h('span', { class: 'msg err' }, e.message); } });
      const load = (k, l) => h('td', {}, p.mode === 'loads' ? numIn(p, k, l) : live(() => { try { return h('div', { class: 'num', style: 'padding:0 8px' }, kN(PL.resolvePile(P, Object.assign({}, p, { t1: '', t2: '', id: p.id.replace(/T(?=(G\d+)?(-S)?$)/i, '') }))[k])); } catch (e) { return '-'; } }));
      return [h('tr', { class: 'entry' }, h('td', {}, check(p, 'use', 'Use')), h('td', { style: 'min-width:130px' }, textIn(p, 'id', 'Pile ID')), h('td', { style: 'min-width:125px' }, select(p, 'mode', [['stress', 'Stress class'], ['loads', 'Entered loads']], 'Loads from', draw)),
        load('wl', 'Working load'), load('c1', 'DA1-1 compression'), load('c2', 'DA1-2 compression'), h('td', {}, numIn(p, 't1', 'DA1-1 tension')), h('td', {}, numIn(p, 't2', 'DA1-2 tension')), h('td', {}, numIn(p, 'col', 'COL RL')), h('td', {}, numIn(p, 'fel', 'FEL RL')), h('td', {}, numIn(p, 'shaftFactor', 'Shaft factor')),
        h('td', {}, h('button', { class: 'quiet', onclick: () => { P.piles.splice(P.piles.indexOf(p), 1); changed(); draw(); } }, 'Remove'))), h('tr', {}, h('td'), h('td', { colspan: cols.length - 1 }, loads))];
    };
    return h('section', { class: 'panel' }, h('h2', {}, 'Pile types'),
      h('p', { class: 'muted' }, 'ID form: ' + PL.ID_FORM + '. Types: ' + Object.entries(PL.PILE_TYPES).map(([k, v]) => k + ' = ' + v).join(', ') + '. T = tension pile, G = group, -S = no positive shaft friction above FEL. Example: BP1800AG1-S.'),
      h('p', { class: 'muted' }, 'Shaft factor reduces positive shaft friction, for example for group effect. It is entered by the engineer; 1.0 means no reduction.'),
      h('div', { class: 'scroll' }, h('table', { class: 'edit piles' }, h('thead', {}, h('tr', {}, cols.map(x => h('th', {}, x)))), h('tbody', {}, P.piles.map(row)))),
      h('button', { style: 'margin-top:8px', class: P.piles.length ? '' : 'primary', onclick: () => { P.piles.push(PL.newPile()); changed(); draw(); } }, 'Add pile type'));
  }

  // ---------- results ----------
  const usedClasses = (piles) => { const s = new Set(); piles.filter(p => p.use).forEach(p => { try { if (p.mode !== 'loads') s.add(PL.parseId(p.id).cls); } catch (e) { /* shown on the pile screen */ } }); return [...s].filter(c => c !== 'STD').sort(); };
  function classNote(piles = P.piles) {
    const u = usedClasses(piles);
    if (P.showStress) {
      const all = P.classes.filter(c => u.includes(String(c.code).toUpperCase()) || (String(c.code).toUpperCase() === 'STD' && piles.some(p => { try { return p.use && p.mode !== 'loads' && PL.parseId(p.id).cls === 'STD'; } catch (e) { return false; } })));
      return all.length ? 'Pile stress: ' + all.map(c => (String(c.code).toUpperCase() === 'STD' ? 'no suffix' : c.code) + ' = ' + c.stress + ' MPa').join('; ') + '.' : '';
    }
    return !u.length ? '' : u.length === 1 ? 'Suffix ' + u[0] + ' refers to a different stress class.' : 'Suffixes ' + u.join(', ') + ' refer to different stress classes.';
  }
  const SCOPE = 'Geotechnical length only. Structural capacity is not checked, and group effect is included only through the entered shaft factor.';

  function resultCell(c) {
    if (c.status === 'error') return h('span', { class: 'msg err' }, T('Check input: ' + c.message));
    if (c.status === 'none') return [h('div', { class: 'err' }, h('strong', {}, 'No length works')), h('div', { class: 'msg muted' }, 'Governing: ' + c.result.governing), c.undecided > 0 && h('span', { class: 'tag' }, 'Sandwiched layer undecided')];
    const r = c.result;
    return [h('div', { class: 'big' }, fix(r.L, 1) + ' m'), h('div', { class: 'msg muted' }, 'Toe ' + m2(r.toe) + ' mSHD, ' + r.toeLayer.grade), h('div', { class: 'msg muted' }, r.governing),
      c.prof.above && h('span', { class: 'tag' }, 'Assumed ground above log: ' + m2(c.prof.above.used) + ' m'), r.beyond > 1e-6 && h('span', { class: 'tag' }, 'Assumed ground: ' + m2(r.beyond) + ' m'), c.other && c.other.L !== r.L && h('span', { class: 'tag' }, 'NSF stress method changes length'), c.undecided > 0 && h('span', { class: 'tag' }, 'Sandwiched layer undecided')];
  }
  function resultsScreen() {
    if (!P.boreholes.length || !P.piles.some(p => p.use)) return h('section', { class: 'panel' }, h('h2', {}, 'Results'), h('p', {}, 'Add at least one borehole and one pile type in use. Results then appear here.'));
    const R = PL.runAll(P);
    let sel = null;
    if (picked) R.rows.forEach(r => r.cells.forEach((c, i) => { if (c.bh === picked.bh && R.piles[i].id === picked.pile) sel = c; }));
    return [
      box('err', PL.settingsProblems(P)),
      R.rows.some(r => r.cells.some(c => c.undecided)) && h('div', { class: 'box wrn' }, 'Some lengths depend on sandwiched layers that are not decided yet. ', h('button', { onclick: () => { bhAt = R.rows.findIndex(r => r.cells.some(c => c.undecided)); tab = 'boreholes'; draw(); toSandwich(); } }, 'Decide now')),
      h('section', { class: 'panel' },
        h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, 'Shortest pile length'),
          h('label', { style: 'display:flex;gap:7px;align-items:center;margin-left:auto' }, check(P, 'showStress', 'Show stress values', draw), 'Show stress values in results and reports'),
          h('button', { onclick: exportCsv }, 'Export CSV'), h('button', { onclick: printReport }, 'Print report')),
        h('p', { class: 'muted' }, 'Length is measured from COL. Select a result to see the checks behind it.'),
        h('div', { class: 'scroll' }, h('table', { class: 'matrix' }, h('thead', {}, h('tr', {}, h('th', {}, 'Borehole'), R.piles.map(p => h('th', {}, p.id, pileSub(p))))),
          h('tbody', {}, R.rows.map(r => h('tr', {}, h('th', {}, r.bh.id), r.cells.map((c, i) => h('td', {}, h('button', { 'aria-pressed': c === sel, onclick: () => { picked = { bh: c.bh, pile: R.piles[i].id }; draw(); const d = $('detail'); if (d) d.scrollIntoView({ behavior: 'smooth' }); } }, resultCell(c))))))))),
        h('p', { class: 'msg muted', style: 'margin-top:10px' }, [classNote(), SCOPE].filter(Boolean).join(' '))),
      sel && sel.status !== 'error' && detail(sel)
    ];
  }
  function pileSub(p) { try { const r = PL.resolvePile(P, p); return h('div', { class: 'msg muted', style: 'font-weight:400' }, 'WL ' + kN(r.wl) + ' kN' + (P.showStress && r.stress !== null ? ', ' + r.stress + ' MPa' : '')); } catch (e) { return null; } }

  // Socket length in each type of competent ground, never one lumped figure.
  const socketRows = r => r.embed.length ? r.embed.map(x => ['Socket in ' + x.name, m2(x.length) + ' m']) : [['Socket in competent rock', 'None']];
  const socketNeed = s => (s.status === 'Too short' ? 'Only ' + m2(s.length) + ' m' + (s.grades.length > 1 ? ' in ' + s.grades.join(' + ') : '') + ', needs ' : 'Needs ') + m2(s.required) + ' m' + (s.status === 'OK' ? ' in ' + s.grades.join(' + ') : '');

  // Beside the case detail: the governing UR, the outcome and every check in one list.
  function checkSummary(c) {
    const r = c.result, k = P.checks, s = r.socket, cases = PL.CASES.filter(x => r.share[x.key] !== undefined), top = cases.reduce((a, b) => r.share[b.key] > r.share[a.key] ? b : a);
    const blocked = !PL.CASES.some(x => x.name === r.governing), pass = c.status === 'ok' || c.status === 'pass', tone = pass ? 'okt' : c.status === 'target' ? 'wrn' : 'err';
    const row = (name, sub, value, good, governs) => h('li', { class: governs ? 'governs' : null }, h('div', {}, name, governs && h('span', { class: 'gov' }, 'Governs'), h('small', {}, sub)), h('strong', { class: good === null ? 'muted' : good ? 'okt' : 'err' }, value));
    return h('aside', { class: 'summary', 'aria-label': 'Check summary' }, h('h3', {}, 'Check'),
      h('div', { class: 'verdict-line' }, h('span', { class: 'huge ' + (blocked ? '' : tone) }, URtext(r.util[top.key])), h('div', {}, h('strong', { class: tone }, pass ? 'PASS' : c.status === 'target' ? 'ABOVE TARGET' : 'FAIL'), h('div', { class: 'msg muted' }, blocked ? 'Highest UR' : 'Governing UR'), h('div', { class: 'msg muted' }, top.name))),
      blocked && h('p', { class: 'msg err' }, r.governing + ' not met.'),
      h('ul', {}, cases.map(x => row(x.name, 'Target UR ' + P.targets[x.key], URtext(r.util[x.key]), r.share[x.key] <= 1 + 1e-6, r.governing === x.name)),
        socketRows(r).map(([name, v]) => row(name, null, v, null)),
        row('Rock socket check', s.required === null ? 'No length required' : socketNeed(s), s.status, s.required === null ? null : s.status === 'OK', r.governing === 'Rock socket'),
        PL.num(k.minRock) > 0 && row('Rock penetration', m2(r.rock) + ' m, needs ' + m2(PL.num(k.minRock)) + ' m', r.rock + 1e-6 >= k.minRock ? 'OK' : 'Too short', r.rock + 1e-6 >= k.minRock, r.governing === 'Rock penetration'),
        k.founding !== 'Any' && row('Founding grade', 'Toe in ' + r.toeLayer.grade + ', needs ' + k.founding, r.governing === 'Founding grade' ? 'Not met' : 'OK', r.governing !== 'Founding grade', r.governing === 'Founding grade')));
  }

  function detail(c) {
    const r = c.result, p = c.pile, tile = (l, v) => h('div', {}, h('span', {}, l), h('strong', {}, v));
    const ok = b => b ? h('span', { style: 'color:var(--good)' }, 'Pass') : h('strong', { class: 'err' }, 'Fail');
    const s = r.socket;
    const th = a => h('thead', {}, h('tr', {}, a.map((x, i) => h('th', { class: i ? 'num' : '' }, T(x)))));
    return h('section', { class: 'panel', id: 'detail' }, h('h2', {}, c.bh + ' / ' + c.pileId),
      box('wrn', c.warnings), c.status === 'none' && box('err', [c.message + ' Values below are at the longest trial length.']),
      c.status === 'fail' && box('err', ['This length fails. Governing: ' + r.governing + '.']), c.status === 'target' && box('wrn', ['This length is above the target UR, but no UR exceeds 1.0. Governing: ' + r.governing + '.']),
      c.source === 'derived' && box('info', ['DA1-1 and DA1-2 compression are 1.4 and 1.12 x the working load, rounded down to 50 kN as in the design.']),
      h('div', { class: 'case' }, checkSummary(c), h('div', {},
      h('div', { class: 'tiles' }, tile('Length', fix(r.L, c.check ? 2 : 1) + ' m'), tile('COL', m2(c.col) + ' mSHD'), tile('Toe', m2(r.toe) + ' mSHD, ' + r.toeLayer.grade), c.check && tile('Shortest that works', c.required === null ? 'None found' : fix(c.required, 1) + ' m'), tile('Diameter', fix(p.diameter * 1000, 0) + ' mm'), p.fel !== null && tile('FEL', m2(p.fel) + ' mSHD'), p.shaftFactor !== 1 && tile('Shaft factor', p.shaftFactor), P.showStress && p.stress !== null && tile('Pile stress', p.stress + ' MPa')),
      h('div', { class: 'cols' },
        h('div', {}, h('h3', {}, 'Demand cases'), h('div', { class: 'scroll' }, h('table', {}, th(['Case', 'MF', '{γ|b}', '{γ|s}', 'Demand (kN)', 'Resistance (kN)', 'UR', 'Target', '']),
          h('tbody', {}, PL.CASES.filter(k => r.util[k.key] !== undefined).map(k => h('tr', {}, h('td', {}, k.name), h('td', { class: 'num' }, { c1: P.factors.mfC1, c2: P.factors.mfC2, t1: P.factors.mfT1, t2: P.factors.mfT2 }[k.key] || '-'), ...((g, s) => [{ c1: g.gb1, c2: g.gb2 }[k.key], { c1: g.gs1, c2: g.gs2, shaft: s, t1: g.gt1, t2: g.gt2 }[k.key]])(PL.factorsFor(P, p.type), P.factors.fsShaft).map(v => h('td', { class: 'num' }, v || '-')), h('td', { class: 'num' }, kN(p[k.demand])), h('td', { class: 'num' }, kN(r.R[k.key])), h('td', { class: 'num' }, URtext(r.util[k.key])), h('td', { class: 'num' }, P.targets[k.key]), h('td', { class: 'num' }, ok(r.share[k.key] <= 1 + 1e-6)))))))),
        h('div', {}, h('h3', {}, 'Components'), h('table', {}, h('tbody', {},
          [['Shaft, Qs', kN(r.Qs) + ' kN'], ['Base, Qb', kN(r.Qb) + ' kN (qb ' + kN(r.qb) + ' kPa' + (r.baseLimit ? ' from ' + r.baseLimit.from : '') + ')'], ['NSF (mobilised, unfactored)', kN(r.NSF) + ' kN'], ['Perimeter / base area', fix(p.perimeter, 3) + ' m / ' + fix(p.area, 3) + ' m2'], ...socketRows(r), ['Rock socket check', s.required === null ? s.status : socketNeed(s) + ': ' + s.status], c.previous && ['One step shorter (' + fix(c.previous.L, 1) + ' m)', 'fails: ' + c.previous.governing], c.other && [(c.check ? 'Shortest that works by ' : 'Length by ') + c.other.method + ' NSF stress method', c.other.L === null ? 'no solution' : fix(c.other.L, 1) + ' m']].filter(Boolean).map(x => h('tr', {}, h('td', {}, T(x[0])), h('td', { class: 'num' }, T(x[1])))))))),
      h('div', { class: c.trials.length > 0 ? 'pair' : '' }, c.trials.length > 0 && h('div', {}, h('h3', {}, 'Reached UR / target UR against pile length'), chart(c)),
      h('div', {}, h('h3', {}, 'Layers at this length'), h('div', { class: 'scroll' }, h('table', {}, th(['From RL', 'To RL', 'Grade', 'N', 'fs (kPa)', 'Length (m)', 'Counted for Qs (m)', 'Qs (kN)', "sv' (kPa)", P.nsf.type === 'alpha' ? 'cu (kPa)' : 'Beta', 'NSF (kPa)', 'NSF (kN)']),
        h('tbody', {}, r.rows.map(x => { const l = x.layer, n = v => h('td', { class: 'num' }, v); return h('tr', { class: l.assumed ? 'assumed' : '' }, h('td', {}, m2(l.top)), n(m2(l.top - x.length)), n(l.grade + (l.assumed ? ' (assumed)' : '')), h('td', { class: 'num' }, l.nLogged + (l.capped ? ' (' + l.n + ' used)' : ''), l.changed && h('div', { class: 'msg wrn' }, T([l.fsFrom && 'fs from ' + fromRow(l.fsFrom), l.qbFrom && 'qb from ' + fromRow(l.qbFrom)].filter(Boolean).join('; ')))), n(l.nsf ? '-' : fix(l.fs, 1)), n(m2(x.length)), n(m2(x.eligible)), n(kN(x.qs)), n(l.nsf ? fix(l.sv, 1) : '-'), n(l.nsf ? String(l.nsfValue) : '-'), n(l.nsf ? fix(l.nsfUnit, 1) + (l.nsfAtMin ? ' (minimum)' : '') : '-'), n(l.nsf ? kN(x.nsf) : '-')); })))))))));
  }

  // UR divided by its own target, so one limit line at 1.0 serves every case.
  // A line runs to the top edge where its UR goes above the range, so a rise in UR never looks like missing data.
  function chart(c) {
    const W = 900, H = 320, L = 58, R = 18, T = 14, B = 40, T2 = c.trials, top = 2.5;
    const keys = PL.CASES.filter(k => T2[0].share[k.key] !== undefined), colour = { c1: 'var(--s1)', c2: 'var(--s2)', shaft: 'var(--s3)', t1: 'var(--s4)', t2: 'var(--s5)' };
    const maxL = Math.max(T2[T2.length - 1].L, c.result.L), x = v => L + v / maxL * (W - L - R), y = v => T + (1 - Math.min(v, top) / top) * (H - T - B), kids = [];
    const logged = c.col - c.prof.termination;
    if (maxL > logged) kids.push(h('rect', { x: x(logged), y: T, width: x(maxL) - x(logged), height: H - T - B, fill: '#faf3e0' }), h('text', x(maxL) - x(logged) > 95 ? { x: x(logged) + 6, y: T + 14 } : { x: W - R - 4, y: T + 14, 'text-anchor': 'end' }, 'Assumed ground'));
    [0, 0.5, 1, 1.5, 2, 2.5].forEach(v => { kids.push(h('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: v === 1 ? '#1f2a30' : '#dce1df', 'stroke-width': 1 }), h('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, v.toFixed(1))); });
    kids.push(h('text', { x: W - R - 6, y: y(1) - 5, 'text-anchor': 'end' }, 'Limit'));
    const st = maxL > 40 ? 10 : 5; for (let v = 0; v <= maxL; v += st) kids.push(h('text', { x: x(v), y: H - B + 16, 'text-anchor': 'middle' }, v));
    kids.push(h('text', { x: (L + W - R) / 2, y: H - 6, 'text-anchor': 'middle' }, 'Pile length from COL (m)'), h('text', { transform: `translate(16 ${(T + H - B) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, 'Reached UR / target UR'));
    keys.forEach(k => { let d = '', pen = false; T2.forEach((t, i) => { const v = t.share[k.key], q = T2[i - 1], qv = q && q.share[k.key], edge = () => x(t.L - (top - v) / (qv - v) * (t.L - q.L)).toFixed(1) + ' ' + y(top); if (v > top) { if (pen) d += 'L' + edge(); pen = false; return; } if (!pen && q) { d += 'M' + edge(); pen = true; } d += (pen ? 'L' : 'M') + x(t.L).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; }); kids.push(h('path', { d: d || 'M0 0', fill: 'none', stroke: colour[k.key], 'stroke-width': 2, 'stroke-linejoin': 'round' })); });
    if (c.status === 'ok' || c.check) kids.push(h('line', { x1: x(c.result.L), x2: x(c.result.L), y1: T, y2: H - B, stroke: '#1f2a30', 'stroke-dasharray': '4 3' }), h('text', x(c.result.L) > W - R - 50 ? { x: x(c.result.L) - 5, y: T + 32, 'text-anchor': 'end' } : { x: x(c.result.L) + 5, y: H - B - 6 }, fix(c.result.L, c.check ? 2 : 1) + ' m'));
    const cross = h('line', { y1: T, y2: H - B, stroke: '#56636a', visibility: 'hidden' }), tip = h('div', { class: 'tip', hidden: true });
    kids.push(cross);
    const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Reached UR divided by target UR, against pile length from COL. The table above gives the values at the chosen length.' }, kids);
    const wrap = h('div', { class: 'chart' }, svg, tip);
    svg.addEventListener('pointermove', e => {
      const b = svg.getBoundingClientRect(), v = ((e.clientX - b.left) / b.width * W - L) / (W - L - R) * maxL;
      if (v < 0 || v > maxL) { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); return; }
      const t = T2.reduce((a, q) => Math.abs(q.L - v) < Math.abs(a.L - v) ? q : a), px = x(t.L);
      cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
      tip.replaceChildren(h('strong', {}, fix(t.L, 1) + ' m, toe ' + m2(t.toe)), ...keys.map(k => h('div', {}, k.name + ': UR ' + URtext(t.util[k.key]) + ' / ' + P.targets[k.key])), h('div', {}, t.pass ? 'All checks pass' : 'Fails: ' + t.governing));
      tip.hidden = false; const left = px / W * b.width; tip.style.top = '20px'; if (left > b.width / 2) { tip.style.left = 'auto'; tip.style.right = (b.width - left + 12) + 'px'; } else { tip.style.right = 'auto'; tip.style.left = (left + 12) + 'px'; }
    });
    svg.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
    return [h('p', { class: 'muted msg' }, 'Each line is the reached UR divided by its own target UR; at or below 1.0 passes. Steps show where the toe enters a layer with a different base resistance. Values above 2.5 are not drawn.'), h('div', { class: 'legend' }, keys.map(k => h('span', {}, h('i', { style: 'border-color:' + colour[k.key] }), k.name))), wrap];
  }

  // ---------- files ----------
  function download(name, text, type) { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  const fileName = ext => ((P.info.job || P.info.site || 'pile-length').replace(/[^\w.-]+/g, '_') || 'pile-length') + ext;
  const COLS = ['Borehole', 'Pile type', 'Status', 'Diameter (mm)', 'COL RL (mSHD)', 'FEL RL (mSHD)', 'Shaft factor', 'Length (m)', 'Toe RL (mSHD)', 'Toe grade', 'Assumed ground (m)', 'Working load (kN)', 'DA1-1 comp. (kN)', 'DA1-2 comp. (kN)', 'DA1-1 tension (kN)', 'DA1-2 tension (kN)', 'Qs (kN)', 'Qb (kN)', 'NSF (kN)', 'Rc DA1-1 (kN)', 'Rc DA1-2 (kN)', 'Shaft-only R (kN)', 'UR DA1-1', 'UR DA1-2', 'UR shaft', 'UR tension DA1-1', 'UR tension DA1-2', 'Socket (m)', 'Governing', 'Remarks'];
  function resultRows() {
    const R = PL.runAll(P);
    return { R, rows: R.rows.flatMap(b => b.cells.map((c, i) => {
      if (c.status === 'error') { const e = COLS.map(() => ''); e[0] = b.bh.id; e[1] = R.piles[i].id; e[2] = 'Check input'; e[29] = c.message; return e; }
      const r = c.result, p = c.pile, u = k => r.util[k] === undefined ? '' : r.util[k] >= 1e5 ? 'no resistance' : r.util[k].toFixed(3), v = c.status === 'ok';
      return [c.bh, c.pileId, v ? 'OK' : 'No length works', Math.round(p.diameter * 1000), c.col, p.fel === null ? '' : p.fel, p.shaftFactor, v ? r.L.toFixed(1) : '', v ? r.toe.toFixed(3) : '', v ? r.toeLayer.grade : '', v ? r.beyond.toFixed(2) : '', p.wl, p.c1, p.c2, p.t1, p.t2, ...(v ? [r.Qs, r.Qb, r.NSF, r.R.c1, r.R.c2, r.R.shaft].map(x => x.toFixed(0)) : Array(6).fill('')), ...(v ? ['c1', 'c2', 'shaft', 't1', 't2'].map(u) : Array(5).fill('')), v ? r.embed : '', r.governing, [v ? '' : c.message, ...c.warnings].filter(Boolean).join(' ')];
    })) };
  }
  // Lists every logged layer whose N was capped, so the change is never hidden.
  function capNote() {
    const hit = P.boreholes.map(b => { const w = PL.boreholeWarnings(P, b).filter(x => x.capped).map(x => { const i = x.row; return m2(i ? PL.num(b.layers[i - 1].depth) : PL.num(b.start) || 0) + '-' + m2(PL.num(b.layers[i].depth)) + ' m (logged N ' + b.layers[i].n + ')'; }); return w.length ? b.id + ' ' + w.join(', ') : null; }).filter(Boolean);
    return hit.length ? 'N capped at ' + P.cap.n + ' in S(VI) where the logged N is above its design parameters: ' + hit.join('; ') + '.' : null;
  }
  // Core loss changes the capacity, so the report says how each interval was treated.
  function lossNote() {
    const is = l => String(l.grade).trim().toUpperCase() === PL.CORE_LOSS, hit = P.boreholes.flatMap(b => b.layers.map((l, i) => (l.loss || is(l)) && b.id + ' ' + m2(i ? PL.num(b.layers[i - 1].depth) : PL.num(b.start) || 0) + '-' + m2(PL.num(l.depth)) + ' m: ' + (is(l) ? 'no friction or bearing' : 'treated as ' + (l.grade || 'no grade') + ', N ' + l.n)).filter(Boolean));
    return hit.length ? 'Core loss: ' + hit.join('; ') + '.' : null;
  }
  function waterNote() {
    const hit = P.boreholes.map(b => { const w = PL.waterBelowHighest(b); return w && b.id + ' uses ' + m2(PL.num(b.wt)) + ' m, highest ' + m2(w.v) + ' m'; }).filter(Boolean);
    return hit.length ? 'Water depth lower than the highest recorded level: ' + hit.join('; ') + '.' : null;
  }
  function aboveNote() {
    const hit = P.boreholes.map(b => { const a = PL.groundAbove(b); return a && b.id + ' to RL ' + m2(a.level) + ' (' + m2(a.height) + ' m of ' + a.grade + ', N ' + a.n + (a.nsf ? ', with NSF' : '') + ')'; }).filter(Boolean);
    return hit.length ? 'Actual ground higher than the log, filled with the properties of the top layer: ' + hit.join('; ') + '.' : null;
  }
  function basis(piles) {
    const f = P.factors, t = P.targets, s = P.search, dp = PL.usesDriven(P), sls = PL.slsChoice(P);
    const resist = g => 'DA1-1 base ' + g.gb1 + ', shaft ' + g.gs1 + ', tension ' + g.gt1 + '; DA1-2 base ' + g.gb2 + ', shaft ' + g.gs2 + ', tension ' + g.gt2;
    return ['Design parameter set: ' + P.activeSet + '.', nsfText(),
      'Model factors: compression DA1-1 ' + f.mfC1 + ', DA1-2 ' + f.mfC2 + '; tension DA1-1 ' + f.mfT1 + ', DA1-2 ' + f.mfT2 + '.',
      (dp ? 'Resistance factors, piles other than driven: ' : 'Resistance factors: ') + resist(f) + '; shaft-only ' + f.fsShaft + (dp ? ' for all piles.' : '.'), dp && 'Resistance factors, driven piles (DP): ' + resist(P.driven) + '.',
      sls && 'DA1-2 resistance factors are those ' + sls + ' explicit verification of SLS (NA to SS EN 1997-1:2010).',
      'Target UR: ' + PL.CASES.map(c => c.name + ' ' + t[c.key]).join('; ') + '.',
      'Search: ' + s.step + ' m steps to ' + (s.extra || 0) + ' m below borehole termination' + (PL.isBlank(s.maxTotal) ? '' : ', total length limited to ' + s.maxTotal + ' m') + '.', P.checks.socketOn && 'Rock base value: the toe must be at least ' + P.checks.socketMult + ' x diameter into a rock grade to use its base value; until then the lower value above applies.', aboveNote(), waterNote(), capNote(), lossNote(), ...sandwichNotes(), classNote(piles), SCOPE].filter(Boolean);
  }
  const basisText = x => x.startsWith('Design parameter set: ') ? x : T(x);   // a set keeps the name the user gave it
  function toCsv(rows) {
    // A leading = + - @ would be run as a formula by Excel; plain negative numbers are safe.
    const q = v => { let s = String(v); if (/^[=+\-@\t]/.test(s) && Number.isNaN(PL.num(s))) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n');
  }
  function csvText() {
    const t = PL.socketColumns(COLS, resultRows().rows, 27);
    return toCsv([['Site', P.info.site], ['Job no.', P.info.job], ['Designer', P.info.designer], ['App', 'Pile Length v' + PL.VERSION], ...basis().map(x => ['Basis', x]), [], t.head, ...t.rows]);
  }
  function exportCsv() { download(fileName('_results.csv'), csvText(), 'text/csv'); }
  function buildReport() {
    const { R, rows } = resultRows(), tension = rows.some(r => PL.num(r[14]) > 0 || PL.num(r[15]) > 0);
    // Tension columns are printed only when a pile has tension.
    const pick = [0, 1, 4, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 22, 23, 24, 25, 26, 27, 28].filter(i => tension || ![14, 15, 25, 26].includes(i));
    // One line where a pile type has the same remark at several boreholes.
    const notes = []; R.piles.forEach((p, i) => R.rows.forEach(({ bh, cells }) => [cells[i].status === 'ok' ? '' : cells[i].message, ...(cells[i].status === 'error' ? [] : cells[i].warnings)].filter(Boolean).forEach(text => {
      const same = notes.find(n => n.at === i && n.text === text); if (same) same.bh.push(bh.id); else notes.push({ at: i, pile: p.id, text, bh: [bh.id] }); })));
    const t = PL.socketColumns(pick.map(i => COLS[i]), rows.map(r => pick.map(i => i === 7 && r[2] !== 'OK' ? r[2] : r[i])), pick.indexOf(27));
    $('report').replaceChildren(h('h1', {}, 'Pile length summary'), h('p', {}, [P.info.site, P.info.job && 'Job ' + P.info.job, P.info.designer && 'Designer: ' + P.info.designer, new Date().toLocaleDateString('en-GB'), 'Pile Length v' + PL.VERSION].filter(Boolean).join(' | ')), P.info.notes && h('p', {}, P.info.notes),
      h('table', {}, h('thead', {}, h('tr', {}, t.head.map(x => h('th', {}, T(x))))), h('tbody', {}, t.rows.map(r => h('tr', {}, r.map(x => h('td', {}, x)))))),
      h('h3', {}, 'Design basis'), h('ul', {}, basis().map(x => h('li', {}, basisText(x)))), ...(notes.length ? [h('h3', {}, 'Remarks'), h('ul', {}, notes.map(n => h('li', {}, n.pile + ' at ' + n.bh.join(', ') + ': ', T(n.text))))] : []));
  }
  function printReport() { buildReport(); window.print(); }
  async function deleteSet(name) {
    const active = PL.setNames(P).find(s => s.toUpperCase() === P.activeSet.toUpperCase()) === name, next = PL.setNames(P).find(s => s !== name);
    if (!await PLAsk.ask({ title: 'Delete ' + name + '?', text: [active ? name + ' is the active set. ' + next + ' will become active, and all lengths will be calculated with it.' : 'It is not the active set, so results do not change.', 'This cannot be undone. To keep a copy, cancel' + (active ? '' : ', make it the active set') + ' and use Save this set first.'], ok: 'Delete set', danger: true })) return;
    PL.deleteSet(P, name); changed(); draw(); toast(name + ' deleted.' + (active ? ' ' + P.activeSet + ' is now the active set.' : ''));
  }
  // Shows what would change before anything is replaced.
  async function loadSets(text) {
    const sets = PL.readDesignSets(JSON.parse(text)), diff = sets.map(s => PL.compareSet(P, s)), names = (l, a) => a.length ? l + ' ' + a.join('; ') : '';
    const lines = diff.map(d => d.name + ': ' + (d.isNew ? 'new set' : [names('adds', d.added), names('changes', d.changed), names('removes', d.removed)].filter(Boolean).join(', ') || 'no change'));
    if (diff.some(d => !/no change$/.test(lines[diff.indexOf(d)])) && !await PLAsk.ask({ title: 'Load ' + (sets.length > 1 ? 'these design parameter sets?' : 'this design parameter set?'), text: 'Other sets and the rest of the project stay as they are.', list: lines, ok: 'Load' })) return;
    PL.applyDesignSets(P, sets); changed(); draw(); toast('Design parameters loaded. ' + lines.join('. ') + '.');
  }
  function normalise(o) {
    if (o && o.kind === 'design-parameter-set') throw new Error('this is a design parameter set. Load it on the Project screen, under Design parameter sets.');
    if (!o || o.app !== 'PileLength' || !Array.isArray(o.boreholes) || !Array.isArray(o.piles) || !Array.isArray(o.rules) || !Array.isArray(o.classes)) throw new Error('This is not a pile length project file.');
    const d = PL.newProject(), out = Object.assign({}, d, o);
    ['info', 'factors', 'driven', 'targets', 'search', 'checks', 'nsf', 'cap'].forEach(k => { out[k] = Object.assign({}, d[k], o[k]); });
    out.boreholes = o.boreholes.map(b => Object.assign(PL.newBorehole(), b, { layers: (b.layers || []).map(l => Object.assign(PL.newLayer(), l)) }));
    PL.upgradeNsf(o.nsf, out);
    out.piles = o.piles.map(p => Object.assign(PL.newPile(), p));
    out.cases = (Array.isArray(o.cases) ? o.cases : []).map(c => Object.assign(PL.newCase(), c));
    out.groups = (Array.isArray(o.groups) ? o.groups : []).map(g => Object.assign(PL.newGroup(), g, { piles: (Array.isArray(g.piles) ? g.piles : []).map(q => Object.assign(PL.newGroupPile(), q)) }));
    const pp = o.pilePlan && typeof o.pilePlan === 'object' ? o.pilePlan : {};
    out.pilePlan = { show: pp.show !== false, names: pp.names !== false, piles: (Array.isArray(pp.piles) ? pp.piles : []).map(q => Object.assign(PL.newPlanPile(), q)) };
    PL.upgradeDriven(o.driven, out);
    return out;
  }
  function pickFile(accept, fn) { const i = h('input', { type: 'file', accept, style: 'display:none', onchange: async () => { const f = i.files[0]; i.remove(); if (!f) return; try { await fn(f); } catch (e) { toast('Could not open ' + f.name + ': ' + e.message); } } }); document.body.append(i); i.click(); }
  const hasWork = () => P.boreholes.length || P.piles.length || P.cases.length || P.groups.length || P.pilePlan.piles.some(q => ['ref', 'e', 'n', 'id'].some(k => !PL.isBlank(q[k])));
  const replaceOk = async (title, ok) => !hasWork() || PLAsk.ask({ title, text: 'The project now on screen is replaced. Cancel and use Save first if you need to keep it.', ok, danger: true });
  const load = (p, n) => { P = p; bhAt = 0; picked = null; notices = n || []; PLCheck.reset(); PLGroup.reset(); save(); };

  const logScreen = () => PLLogs.screen({ h, draw: () => { if (tab === 'logs') draw(); }, changed, toast, project: () => P, go: t => { tab = t; draw(); window.scrollTo(0, 0); } });
  const planScreen = () => PLPlan.screen({ h, draw, changed, select, textIn, numIn, check, toast, openGroup: i => { PLGroup.open(i); tab = 'groups'; draw(); window.scrollTo(0, 0); }, watch: f => refreshers.push(f), fix, strataColour, download, fileName, project: () => P });
  const checkKit = { h, T, select, basisText, fix, box, textIn, numIn, changed, toast, download, fileName, basis, toCsv, detail, draw: () => draw(), watch: f => refreshers.push(f), project: () => P, go: t => { tab = t; draw(); window.scrollTo(0, 0); } };
  function draw() {
    const y = window.scrollY; refreshers = [];
    const nav = [['project', 'Project'], ['logs', 'Log reader'], ['plan', 'BH Plan'], ['boreholes', 'Boreholes'], ['piles', 'Pile types'], ['results', 'Results'], ['check', 'Length check'], ['groups', 'Pile groups']];
    $('app').replaceChildren(
      h('header', { class: 'bar' }, h('h1', {}, 'Pile Length', h('small', {}, 'v' + PL.VERSION)), h('nav', {}, nav.map(([k, l]) => h('button', { 'aria-current': tab === k ? 'page' : null, onclick: () => { tab = k; draw(); window.scrollTo(0, 0); } }, l))),
        h('div', { class: 'actions' }, h('button', { onclick: async () => { if (await replaceOk('Start a new project?', 'Start new project')) { load(PL.newProject()); tab = 'project'; draw(); } } }, 'New'),
          h('button', { onclick: async () => { if (await replaceOk('Open another project?', 'Choose a file')) pickFile('.json,.pile.json', async f => { load(normalise(JSON.parse(await f.text()))); draw(); toast('Opened ' + f.name); }); } }, 'Open'),
          h('button', { onclick: () => { download(fileName('.pile.json'), JSON.stringify(Object.assign({}, P, { appVersion: PL.VERSION }), null, 1), 'application/json'); toast('Project file saved to your downloads folder.'); } }, 'Save'),
          h('button', { onclick: async () => { if (await replaceOk('Import a workbook?', 'Choose a workbook')) pickFile('.xlsm,.xlsx', async f => { const r = await PLImport.importWorkbook(await f.arrayBuffer()); load(r.project, r.notes); tab = 'boreholes'; draw(); toast('Imported ' + r.project.boreholes.length + ' boreholes and ' + r.project.piles.length + ' pile types.'); }); } }, 'Import workbook'))),
      h('main', {}, notices.length ? h('div', { class: 'box info' }, h('strong', {}, 'Import notes'), h('ul', {}, notices.map(x => h('li', {}, T(x)))), h('button', { class: 'quiet', onclick: () => { notices = []; draw(); } }, 'Dismiss')) : '',
        ...[{ project: projectScreen, logs: logScreen, boreholes: boreholeScreen, piles: pileScreen, results: resultsScreen, check: () => PLCheck.screen(checkKit), groups: () => PLGroup.screen(checkKit), plan: planScreen }[tab]()].flat(9).filter(Boolean)));
    document.documentElement.style.setProperty('--bar', document.querySelector('header.bar').offsetHeight + 'px');
    window.scrollTo(0, y);
  }
  try { const s = localStorage.getItem(STORE); if (s) P = normalise(JSON.parse(s)); } catch (e) { /* start empty */ }
  window.PLApp = { load(p) { load(normalise(p)); draw(); }, loadSets, csvText, buildReport, checkKit, get project() { return P; } };
  draw();
})();
