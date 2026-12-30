/* Pile length calculation. No screen or file code in here.
   Units: metres, kPa, kN, MPa for concrete stress. RL in mSHD, positive up. */
(function (root) {
  'use strict';
  const TOL = 1e-6;
  const MAX_LAYERS = 200;

  // ---------- small helpers ----------
  const isBlank = v => v === null || v === undefined || String(v).trim() === '';
  function num(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
    if (isBlank(v)) return NaN;
    const s = String(v).trim();
    return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN;
  }
  const r6 = x => Math.round(x * 1e6) / 1e6;
  // Excel-style FLOOR to 50 kN, tolerant of binary rounding (1.4 x 10750 must give 15050).
  const floor50 = x => Math.floor(x / 50 + 1e-9) * 50;
  const same = (a, b) => String(a).trim().toUpperCase() === String(b).trim().toUpperCase();
  const fail = msg => { throw new Error(msg); };
  function need(v, label, min) {
    const x = num(v);
    if (Number.isNaN(x)) fail(label + ' is missing or not a number.');
    if (min !== undefined && x < min) fail(label + ' cannot be less than ' + min + '.');
    return x;
  }
  function positive(v, label) {
    const x = need(v, label);
    if (x <= 0) fail(label + ' must be greater than zero.');
    return x;
  }

  // ---------- defaults (values taken from the Rev31 workbook) ----------
  function ruleSet(set, a) {
    const [c1, l1, c2, l2, kb, qb2, fs4, qb4, fs3, qb3] = a;
    return [
      { set, grades: 'Fill', nMin: '', nMax: '', material: 'Fill', competent: false, sm: 'None', sc: 0, sl: 0, bm: 'None', bc: 0, bl: 0, rN: '' },
      { set, grades: 'S(VI), S(V)', nMin: 0, nMax: 50, material: 'Soil', competent: false, sm: 'SPT', sc: c1, sl: l1, bm: 'None', bc: 0, bl: 0, rN: '' },
      { set, grades: 'S(V)', nMin: 50, nMax: '', material: 'Soil', competent: false, sm: 'SPT', sc: c2, sl: l2, bm: 'SPT', bc: kb, bl: qb2, rN: '' },
      { set, grades: 'S(IV)', nMin: '', nMax: '', material: 'Soil', competent: false, sm: 'Fixed', sc: 0, sl: fs4, bm: 'Fixed', bc: 0, bl: qb4, rN: '' },
      { set, grades: 'S(III)', nMin: '', nMax: '', material: 'Rock', competent: true, sm: 'Fixed', sc: 0, sl: fs3, bm: 'Fixed', bc: 0, bl: qb3, rN: '' }
    ];
  }
  // Old Alluvium and F1, Set 1 only, as supplied by the designer on 2026-12-22 (saves/added_rules.json). Base method None: no end bearing,
  // although O(C) and O(B) carry 60 x N up to 6000 kPa for use if the method is changed to SPT.
  // O(A) is Fixed 400 kPa and F1 covers N = 30, both confirmed by the designer on 2026-12-22.
  const SUPPLIED = [['O(E), O(D)', 0, 50, 2.5, 250, 0, 0], ['O(C)', '', '', 2.5, 250, 60, 6000], ['O(B)', '', '', 2.5, 250, 60, 6000], ['F1', 0, 31, 1.5, 150, 0, 0]].map(([grades, nMin, nMax, sc, sl, bc, bl]) =>
    ({ set: 'Set 1', grades, nMin, nMax, material: 'Soil', competent: false, sm: 'SPT', sc, sl, bm: 'None', bc, bl, rN: '' })).concat(
    { set: 'Set 1', grades: 'O(A)', nMin: '', nMax: '', material: 'Rock', competent: true, sm: 'Fixed', sc: 0, sl: 400, bm: 'None', bc: 0, bl: 0, rN: '' },
    { set: 'Set 1', grades: 'S(II)', nMin: '', nMax: '', material: 'Rock', competent: true, sm: 'Fixed', sc: 0, sl: 600, bm: 'Fixed', bc: 0, bl: 7500, rN: '' });
  // Beta by soil, from "Negative Skin Friction" slides 14 and 18 (_reusable files).
  // These four are the only defaults, as decided by the designer on 2026-12-25. Any other soil with NSF must be added with its own value.
  const NSF_BETA = [['Fill', 0.35], ['F1', 0.35], ['F2', 0.25], ['M', 0.22]];
  const nsfSoils = () => NSF_BETA.map(([grades, beta]) => ({ grades, beta, cu: '' }));
  const VERSION = '2.0';   // shown in the app, reports, CSV and saved projects
  // Resistance factors for DA1-2 (R4), NA to SS EN 1997-1:2010, with and without explicit verification of SLS.
  const SLS_FACTORS = {
    bored: { with: { gb2: 1.7, gs2: 1.4, gt2: 1.7 }, without: { gb2: 2, gs2: 1.6, gt2: 2 } },
    driven: { with: { gb2: 1.5, gs2: 1.3, gt2: 1.7 }, without: { gb2: 1.7, gs2: 1.5, gt2: 2 } }
  };
  function newProject() {
    return {
      app: 'PileLength', version: 1,
      info: { site: '', job: '', designer: '', notes: '' },
      activeSet: 'Set 1',
      rules: [].concat(
        ruleSet('Set 1', [2, 200, 2.5, 250, 40, 4000, 300, 4000, 450, 6000]),
        SUPPLIED.map(r => Object.assign({}, r)),
        ruleSet('Set 2', [2, 200, 3, 200, 40, 6000, 250, 6000, 400, 7500]),
        ruleSet('Set 3', [2, 200, 2, 200, 60, 6000, 300, 6000, 450, 8000])),
      factors: {
        mfC1: 1.35, mfC2: 1.35, mfT1: 1.55, mfT2: 1.55,
        gb1: 1, gs1: 1, gt1: 1, gb2: 1.7, gs2: 1.4, gt2: 1.7,
        fsShaft: 1.3, nsfMob: 0.67, nsf1: 1.35, nsf2: 1.25
      },
      driven: Object.assign({ gb1: 1, gs1: 1, gt1: 1 }, SLS_FACTORS.driven.with),   // DP piles; factors above serve every other type
      targets: { c1: 0.9, c2: 0.9, shaft: 0.95, t1: 0.95, t2: 0.95 },
      search: { step: 0.2, min: 0.2, extra: 40, significant: 1.5, maxTotal: '' },
      checks: { socketOn: true, socketMult: 1, rockGrade: 'All competent', minRock: 0, founding: 'Any' },
      cap: { on: true, n: 49 },                      // S(VI) logged above every S(VI) rule: use this N instead
      nsf: {
        type: 'beta',                                // 'beta': Beta x sv', not less than min. 'alpha': alpha x cu
        soils: nsfSoils(),
        min: 20, alpha: 1,
        method: 'corrected',                         // how sv' is found, Beta method only
        gammaW: 10, gammaDefault: 19,
        gamma: { 'S(VI)': 19, 'S(V)': 19, 'S(IV)': 20, 'S(III)': 21 }
      },
      classes: [{ code: 'STD', stress: 7.5 }, { code: 'A', stress: 8.75 }, { code: 'B', stress: 6 }, { code: 'C', stress: 4.5 }],
      showStress: true,
      boreholes: [],
      piles: [],
      cases: [],
      groups: [],
      pilePlan: { show: true, names: true, piles: [] }
    };
  }
  const newBorehole = id => ({ id: id || '', e: '', n: '', gl: '', agl: '', wt: '', wts: '', cut: '', start: 0, layers: [], sandwich: {}, ext: { override: false, grade: '', n: '' } });
  const newLayer = () => ({ depth: '', n: '', grade: '', desc: '', nsf: false });
  const newPile = id => ({ use: true, id: id || '', fck: 32, mode: 'stress', wl: '', c1: '', c2: '', t1: '', t2: '', col: '', fel: '', shaftFactor: 1 });

  // A pile to be checked at a given length (Pile Check). Blank loads come from the stress class in the ID.
  const newCase = () => ({ ref: '', bh: '', id: '', length: '', toe: '', wl: '', c1: '', c2: '', t1: '', t2: '', col: '', fel: '', shaftFactor: '' });

  // A pile group for the block check. Positions are in metres, on any grid; B and L replace the block found from them.
  const newGroup = () => ({ name: '', bh: '', col: '', b: '', l: '', wl: '', c1: '', c2: '', piles: [] });
  const newGroupPile = id => ({ ref: '', id: id || '', x: '', y: '', length: '' });

  // A pile on the piling plan: its name and position, with a pile ID or diameter in mm if known.
  const newPlanPile = () => ({ ref: '', e: '', n: '', id: '' });

  // ---------- resistance factors by pile type ----------
  const RESIST = ['gb1', 'gs1', 'gt1', 'gb2', 'gs2', 'gt2'];
  const factorsFor = (project, type) => type === 'DP' ? project.driven : project.factors;
  const agrees = (a, b) => Object.keys(b).every(k => num(a[k]) === num(b[k]));
  const drivenAsBored = p => RESIST.every(k => num(p.driven[k]) === num(p.factors[k]));
  const usesDriven = p => p.piles.some(x => x.use && /^\s*DP/i.test(x.id)) || p.cases.some(c => /^\s*DP/i.test(c.id));
  // The SLS choice is read back from the values, so typing over one shows as the designer's own.
  const slsChoice = p => ['with', 'without'].find(k => agrees(p.factors, SLS_FACTORS.bored[k]) && agrees(p.driven, SLS_FACTORS.driven[k])) || '';
  function setSls(p, k) { Object.assign(p.factors, SLS_FACTORS.bored[k]); Object.assign(p.driven, SLS_FACTORS.driven[k]); }
  function useDrivenFactors(p) {
    const k = ['with', 'without'].find(x => agrees(p.factors, SLS_FACTORS.bored[x])) || 'with';
    p.driven = Object.assign({ gb1: 1, gs1: 1, gt1: 1 }, SLS_FACTORS.driven[k]);
  }
  // Projects saved before driven piles had their own factors: lengths of DP piles must not change on opening.
  function upgradeDriven(saved, p) {
    if (saved) return;
    useDrivenFactors(p);
    if (p.piles.some(x => /^\s*DP/i.test(x.id)) || usesDriven(p)) RESIST.forEach(k => { p.driven[k] = p.factors[k]; });
  }

  // ---------- pile ID: <type><mm>[class][T][G<n>][-S] ----------
  const PILE_TYPES = { BP: 'bored pile', DP: 'driven pile', MP: 'micropile', TP: 'temporary pile', SBP: 'secant bored pile wall', CBP: 'contiguous bored pile wall' };
  const TYPE_CODES = Object.keys(PILE_TYPES), ID_FORM = '<type><diameter mm>[class letter][T][G<number>][-S]';
  const ID_RE = new RegExp('^(' + TYPE_CODES.join('|') + ')\\s*([1-9]\\d{0,5})([A-FH-SU-Z])?(T)?(?:G([1-9]\\d{0,4}))?(-S)?$');
  function parseId(raw) {
    const s = String(raw || '').trim().toUpperCase();
    if (!s) fail('Pile ID is blank.');
    const m = ID_RE.exec(s);
    if (!m) fail('Pile ID "' + raw + '" is not in the form ' + ID_FORM + ', where type is ' + TYPE_CODES.join(', ') + '.');
    return { canonical: s.replace(/\s+/, ''), type: m[1], typeName: PILE_TYPES[m[1]], diameter: Number(m[2]) / 1000, cls: m[3] || 'STD', tension: !!m[4], group: m[5] ? 'G' + m[5] : '', exclude: !!m[6] };
  }

  function resolvePile(project, pile) {
    const d = parseId(pile.id);
    const area = Math.PI * d.diameter * d.diameter / 4;
    const out = Object.assign({}, d, { area, perimeter: Math.PI * d.diameter, warnings: [], stress: null });
    if (pile.mode === 'loads') {
      out.wl = need(pile.wl, 'Working load', 0);
      out.c1 = need(pile.c1, 'DA1-1 compression', 0);
      out.c2 = need(pile.c2, 'DA1-2 compression', 0);
    } else {
      const found = project.classes.filter(c => same(c.code, d.cls));
      if (found.length !== 1) fail(found.length ? 'Stress class ' + d.cls + ' is listed more than once.' : 'Stress class ' + d.cls + ' has no value in Project settings.');
      out.stress = positive(found[0].stress, 'Stress for class ' + d.cls);
      out.wl = floor50(out.stress * area * 1000);
      out.c1 = floor50(1.4 * out.wl);
      out.c2 = floor50(1.12 * out.wl);
    }
    out.t1 = isBlank(pile.t1) ? 0 : need(pile.t1, 'DA1-1 tension', 0);
    out.t2 = isBlank(pile.t2) ? 0 : need(pile.t2, 'DA1-2 tension', 0);
    if (d.tension && out.t1 + out.t2 <= 0) fail('The T flag needs a tension load.');
    if (!d.tension && out.t1 + out.t2 > 0) fail('A tension load is entered, but the pile ID has no T flag.');
    if (out.wl + out.c1 + out.c2 + out.t1 + out.t2 <= 0) fail('No design load.');
    if (d.exclude) out.fel = need(pile.fel, 'FEL RL (needed for -S piles)');
    else if (!isBlank(pile.fel)) fail('FEL RL is entered, but the pile ID has no -S flag.');
    else out.fel = null;
    out.shaftFactor = isBlank(pile.shaftFactor) ? 1 : need(pile.shaftFactor, 'Shaft factor', 0);
    if (out.shaftFactor > 1) fail('Shaft factor cannot exceed 1.');
    // Only the resistance factors of driven piles depend on the type, so the designer is told what was applied.
    const ownFactors = d.type === 'DP' && !drivenAsBored(project);
    if (d.type !== 'BP') out.warnings.push(d.type + ' (' + d.typeName + ') uses the same design parameters' + (ownFactors ? (pile.mode === 'loads' ? ' and model factors' : ', model factors and stress class') + ' as a bored pile. Confirm they suit it. Its resistance factors are the driven pile values.' : ', model factors' + (pile.mode === 'loads' ? '' : ', stress class') + ' and resistance factors as a bored pile. Confirm they suit it.') + (/wall$/.test(d.typeName) ? ' It is calculated as a single pile with friction on its full perimeter, using the load per pile.' : ''));
    if (d.group && out.shaftFactor === 1) out.warnings.push('ID has group flag ' + d.group + ' but the shaft factor is 1.0.');
    out.col = isBlank(pile.col) ? null : need(pile.col, 'COL RL');
    return out;
  }

  // ---------- parameter rules ----------
  const gradesOf = rule => String(rule.grades || '').split(/[,;]/).map(s => s.trim()).filter(Boolean);
  const activeRules = p => p.rules.filter(r => same(r.set, p.activeSet));
  const lower = r => isBlank(r.nMin) ? 0 : num(r.nMin);
  const upper = r => isBlank(r.nMax) ? Infinity : num(r.nMax);
  function parseN(v) {
    const s = String(v === null || v === undefined ? '' : v).trim().toUpperCase();
    if (s === 'R') return { marker: true, n: null };
    const part = /^(\d+)\s*\/\s*\d+/.exec(s);           // 100/150 mm: blow count, no extrapolation
    const n = part ? Number(part[1]) : num(s);
    if (Number.isNaN(n) || n < 0) return null;
    return { marker: false, n };
  }
  function ruleProblems(project) {
    const list = activeRules(project), bad = [];
    if (!list.length) bad.push('Design parameter set "' + project.activeSet + '" is empty.');
    list.forEach((r, i) => {
      const name = 'Design parameters for "' + (r.grades || 'blank') + '"';
      if (!gradesOf(r).length) bad.push(name + ': enter a grade.');
      if (Number.isNaN(lower(r)) || Number.isNaN(upper(r)) || upper(r) <= lower(r)) bad.push(name + ': N maximum must exceed N minimum.');
      if (r.competent && r.material !== 'Rock') bad.push(name + ': only Rock can be competent rock.');
      [['shaft', r.sm, r.sc, r.sl], ['base', r.bm, r.bc, r.bl]].forEach(([w, m, c, l]) => {
        if (!['SPT', 'Fixed', 'None'].includes(m)) bad.push(name + ': choose a ' + w + ' method.');
        if (m === 'SPT' && !(num(c) >= 0)) bad.push(name + ': enter the ' + w + ' coefficient.');
        if (m !== 'None' && !(num(l) >= 0)) bad.push(name + ': enter the ' + w + ' limit.');
      });
      list.slice(i + 1).forEach(q => {
        const shared = gradesOf(r).filter(g => gradesOf(q).some(h => same(g, h)));
        if (shared.length && Math.max(lower(r), lower(q)) < Math.min(upper(r), upper(q))) bad.push('Overlapping N ranges for ' + shared[0] + '.');
      });
    });
    return bad;
  }
  // A design parameter set saved on its own, to reuse in other projects.
  const ROW_KEYS = ['grades', 'nMin', 'nMax', 'material', 'competent', 'sm', 'sc', 'sl', 'bm', 'bc', 'bl', 'rN'];
  const rowOf = (r, set) => ROW_KEYS.reduce((o, k) => { const v = r[k]; o[k] = k === 'competent' ? v === true : typeof v === 'number' || typeof v === 'string' ? v : ''; return o; }, { set });
  const designSetFile = p => ({ app: 'PileLength', kind: 'design-parameter-set', version: 1, set: p.activeSet, rules: activeRules(p).map(r => rowOf(r, p.activeSet)) });
  // Reads a saved set, or every set inside a project file. Nothing is accepted if a set is incomplete.
  function readDesignSets(o) {
    if (!o || o.app !== 'PileLength' || !Array.isArray(o.rules) || !o.rules.length) fail('This file has no design parameter set.');
    const sets = [];
    o.rules.forEach(r => {
      const name = String((r && r.set) || '').trim(); if (!name) fail('A row in this file has no set name.');
      let s = sets.find(x => same(x.name, name)); if (!s) sets.push(s = { name, rows: [] });
      s.rows.push(rowOf(r, s.name));
    });
    sets.forEach(s => { const bad = ruleProblems({ rules: s.rows, activeSet: s.name }); if (bad.length) fail(s.name + ': ' + bad[0]); });
    return sets;
  }
  // What a loaded set would change, row by row.
  function compareSet(project, s) {
    const old = project.rules.filter(r => same(r.set, s.name)); if (!old.length) return { name: s.name, isNew: true, added: [], removed: [], changed: [] };
    const label = r => gradesOf(r).join(', ') + (isBlank(r.nMin) && isBlank(r.nMax) ? '' : ' N ' + (isBlank(r.nMin) ? 0 : r.nMin) + (isBlank(r.nMax) ? ' and above' : ' to below ' + r.nMax));
    // Coefficients that the method does not use make no difference.
    const val = r => JSON.stringify([r.material, !!r.competent, r.sm, r.sm === 'SPT' ? num(r.sc) : 0, r.sm === 'None' ? 0 : num(r.sl), r.bm, r.bm === 'SPT' ? num(r.bc) : 0, r.bm === 'None' ? 0 : num(r.bl), isBlank(r.rN) ? '' : num(r.rN)]);
    const a = new Map(old.map(r => [label(r), val(r)])), b = new Map(s.rows.map(r => [label(r), val(r)]));
    return { name: s.name, isNew: false, added: [...b.keys()].filter(k => !a.has(k)), removed: [...a.keys()].filter(k => !b.has(k)), changed: [...b.keys()].filter(k => a.has(k) && a.get(k) !== b.get(k)) };
  }
  // Sets with the same name are replaced; other sets stay.
  function applyDesignSets(project, sets) {
    sets.forEach(s => {
      const at = project.rules.findIndex(r => same(r.set, s.name)), keep = project.rules.filter(r => !same(r.set, s.name)), name = at < 0 ? s.name : project.rules[at].set;
      keep.splice(at < 0 ? keep.length : at, 0, ...s.rows.map(r => rowOf(r, name))); project.rules = keep;
      if (sets.length === 1) project.activeSet = name;
    });
  }
  const setNames = project => project.rules.map(r => r.set).filter((s, i, a) => a.findIndex(x => same(x, s)) === i);
  // Deletes one set. The project always keeps at least one; if the active set goes, the first one left takes over.
  function deleteSet(project, name) {
    const left = setNames(project).filter(s => !same(s, name));
    if (!left.length) fail('A project needs at least one design parameter set.');
    project.rules = project.rules.filter(r => !same(r.set, name));
    if (!left.some(s => same(s, project.activeSet))) project.activeSet = left[0];
  }
  // Water readings are kept as text, such as "2.30 on 17/1/2026, 2.10". The highest level is the smallest depth.
  const waterReadings = bh => String(bh.wts || '').split(/[,;\n]/).map(s => ({ v: parseFloat(s), text: s.trim() })).filter(x => Number.isFinite(x.v));
  function highestWater(bh) { const w = waterReadings(bh); return w.length ? w.reduce((a, b) => b.v < a.v ? b : a) : null; }
  // The highest recorded level, when the depth used is lower than it.
  function waterBelowHighest(bh) { const w = highestWater(bh); return w && num(bh.wt) > w.v + TOL ? w : null; }

  // Core loss (no recovery) that the designer gives no strength. Built in, so it needs no rule and no N.
  const CORE_LOSS = 'CORE LOSS';
  const LOSS_RULE = { set: '', grades: CORE_LOSS, nMin: '', nMax: '', material: 'Soil', competent: false, sm: 'None', sc: 0, sl: 0, bm: 'None', bc: 0, bl: 0, rN: '' };
  function matchRule(project, grade, nValue) {
    if (isBlank(grade)) fail('Grade is missing.');
    const list = activeRules(project).filter(r => gradesOf(r).some(g => same(g, grade)));
    if (!list.length && same(grade, CORE_LOSS)) return { rule: LOSS_RULE, n: null, capped: false, fs: 0, qb: 0, rock: false, competent: false };
    if (!list.length) fail('Grade ' + grade + ' has no design parameters in ' + project.activeSet + '.');
    const parsed = parseN(nValue);
    if (!parsed) fail('N must be a number or R.');
    let n = parsed.n, hits;
    if (parsed.marker) {
      const ref = list.find(r => !isBlank(r.rN));
      if (ref) n = need(ref.rN, 'R reference N', 0);
    }
    if (n !== null) hits = list.filter(r => n >= lower(r) && n < upper(r));
    else hits = list.filter(r => lower(r) === 0 && upper(r) === Infinity && r.sm !== 'SPT' && r.bm !== 'SPT');
    // The cap fills a gap in the rules only; a rule that covers the logged N always comes first.
    const cap = project.cap; let capped = false;
    if (!hits.length && cap && cap.on && !parsed.marker && same(grade, 'S(VI)') && n > num(cap.n)) {
      const c = num(cap.n), h = list.filter(r => c >= lower(r) && c < upper(r));
      if (h.length === 1) { hits = h; n = c; capped = true; }
    }
    if (hits.length !== 1) {
      if (parsed.marker && n === null) fail('Grade ' + grade + ' logged as R needs an "R reference N" in the design parameter set.');
      fail(grade + ' with N = ' + n + ' matches ' + hits.length + ' rows of the design parameter set; exactly one is needed.');
    }
    const r = hits[0];
    const val = (m, c, l) => m === 'SPT' ? Math.min(num(c) * n, num(l)) : m === 'Fixed' ? num(l) : 0;
    return { rule: r, n, capped, fs: val(r.sm, r.sc, r.sl), qb: val(r.bm, r.bc, r.bl), rock: r.material === 'Rock', competent: r.material === 'Rock' && !!r.competent };
  }

  // ---------- borehole ----------
  function boreholeProblems(project, bh) {
    const head = [], rows = {};
    const add = (i, m) => { (rows[i] = rows[i] || []).push(m); };
    if (isBlank(bh.id)) head.push('Enter a borehole ID.');
    if (project.boreholes.filter(b => !isBlank(b.id) && same(b.id, bh.id)).length > 1) head.push('This borehole ID is used more than once.');
    if (Number.isNaN(num(bh.gl))) head.push('Enter the ground RL.');
    if (!isBlank(bh.agl) && Number.isNaN(num(bh.agl))) head.push('Actual ground RL is not a number.');
    if (!(num(bh.wt) >= 0)) head.push('Enter the water depth below ground (0 or more).');
    if (!isBlank(bh.cut) && Number.isNaN(num(bh.cut))) head.push('Default COL RL is not a number.');
    if (!isBlank(bh.start) && !(num(bh.start) >= 0)) head.push('Log start depth must be 0 or more.');
    if (!bh.layers.length) head.push('Add at least one layer.');
    if (bh.layers.length > MAX_LAYERS) head.push('More than ' + MAX_LAYERS + ' layers.');
    let prev = num(isBlank(bh.start) ? 0 : bh.start);
    bh.layers.forEach((l, i) => {
      const d = num(l.depth);
      if (Number.isNaN(d)) add(i, 'Enter the base depth.');
      else { if (d <= prev) add(i, 'Depth must be greater than the layer above.'); prev = d; }
      try { matchRule(project, l.grade, l.n); } catch (e) { add(i, e.message); }
    });
    return { head, rows, ok: !head.length && !Object.keys(rows).length };
  }
  function boreholeWarnings(project, bh) {
    const out = [];
    bh.layers.forEach((l, i) => {
      const p = parseN(l.n);
      if (same(l.grade, CORE_LOSS)) out.push({ row: i, loss: true, text: 'Core loss: no friction or end bearing is counted.' });
      if (p && p.n !== null && /^S\((IV|III|II|I)\)$/i.test(String(l.grade).trim()) && p.n < 50)
        out.push({ row: i, text: l.grade + ' logged with N = ' + p.n + ' still gets its fixed friction and bearing. Check the grade and N.' });
      try { const m = matchRule(project, l.grade, l.n); if (m.capped) out.push({ row: i, capped: true, text: 'Logged N = ' + l.n + '; N = ' + m.n + ' is used in the calculation.' }); } catch (e) { /* reported by boreholeProblems */ }
    });
    return out;
  }

  // ---------- sandwiched layers ----------
  // A better layer with weaker soil both above and below it. The designer keeps it as logged ('keep') or uses the
  // surrounding layers ('weak'). Weak lenses are never listed: they are always calculated as logged.
  // Choices are stored under a key made from the logged values, so editing the log makes the layer undecided again.
  function sandwiches(project, bh) {
    const none = { list: [], rows: [] }, rows = [];
    let top = num(isBlank(bh.start) ? 0 : bh.start);
    for (const l of bh.layers) {
      const base = num(l.depth); let m;
      if (!(base > top)) return none;
      try { m = matchRule(project, l.grade, l.n); } catch (e) { return none; }
      rows.push({ top, base, grade: String(l.grade).trim(), n: l.n, used: m.n, capped: m.capped, fs: m.fs, qb: m.qb, rule: m.rule, nsf: !!l.nsf });
      top = base;
    }
    // Intervals under one rule form one layer, compared by average fs and qb, so SPT scatter alone is not a sandwich.
    const groups = [];
    rows.forEach((r, i) => {
      let g = groups[groups.length - 1];
      if (!g || g.rule !== r.rule || g.nsf !== r.nsf) groups.push(g = { rule: r.rule, nsf: r.nsf, from: i, t: 0, f: 0, q: 0 });
      const t = r.base - r.top; g.to = i; g.t += t; g.f += t * r.fs; g.q += t * r.qb;
    });
    groups.forEach(g => { g.fs = g.f / g.t; g.qb = g.q / g.t; });
    const weaker = (a, g) => a.rule.material !== 'Rock' && a.rule !== LOSS_RULE && a.fs <= g.fs + TOL && a.qb <= g.qb + TOL && (a.fs < g.fs - TOL || a.qb < g.qb - TOL);
    const id = i => [rows[i].top, rows[i].base, rows[i].grade.toUpperCase(), rows[i].n].join(' ');
    const list = [], owner = {};
    groups.forEach((g, i) => {
      if (g.nsf) return;
      let a = i - 1, b = i + 1;
      while (a >= 0 && !weaker(groups[a], g)) a--;
      while (b < groups.length && !weaker(groups[b], g)) b++;
      if (a < 0 || b >= groups.length) return;
      const above = groups[a].to, below = groups[b].from, own = [];
      for (let j = g.from; j <= g.to; j++) own.push(j);
      const key = [id(above), own.map(id).join(','), id(below)].join('|');
      const s = { key, from: g.from, to: g.to, top: rows[g.from].top, base: rows[g.to].base, above, below, choice: (bh.sandwich || {})[key] || '',
        grade: [...new Set(own.map(j => rows[j].grade))].join(', '), ns: [...new Set(own.map(j => String(rows[j].n)))],
        aboveThick: groups[a].t, belowThick: groups[b].t };
      s.thickness = r6(s.base - s.top); list.push(s); own.forEach(j => { owner[j] = s; });
    });
    // Neighbours are strictly weaker than the layer, so this always ends. A neighbour that is itself changed passes on its changed values.
    const values = i => {
      const r = rows[i], own = { fs: r.fs, qb: r.qb, fsRow: i, qbRow: i };
      if (!owner[i] || owner[i].choice !== 'weak') return own;
      return lowest([own, values(owner[i].above), values(owner[i].below)]);
    };
    const lowest = v => {
      const f = v.reduce((x, y) => y.fs < x.fs - TOL ? y : x), q = v.reduce((x, y) => y.qb < x.qb - TOL || (Math.abs(y.qb - x.qb) <= TOL && y.fs < x.fs - TOL) ? y : x);
      return { fs: f.fs, fsRow: f.fsRow, qb: q.qb, qbRow: q.qbRow };
    };
    list.forEach(s => { s.weak = lowest([values(s.above), values(s.below)]); });
    rows.forEach((r, i) => { const v = values(i); r.changed = !!(owner[i] && owner[i].choice === 'weak'); r.use = v; r.sandwich = owner[i] || null; });
    return { list, rows };
  }
  // Applies the changed values to a calculation layer. It then counts as the soil it borrows from, not as rock.
  function weaken(layer, sw, v) {
    if (v.fs < layer.fs) { layer.fs = v.fs; layer.fsFrom = sw.rows[v.fsRow]; }
    if (v.qb <= layer.qb) { layer.qb = v.qb; layer.qbFrom = sw.rows[v.qbRow]; }
    if (v.qb <= layer.qb || !layer.designGrade) { layer.rule = sw.rows[v.qbRow].rule; layer.designGrade = sw.rows[v.qbRow].grade; }
    layer.competent = false; layer.changed = true;
  }

  // Last significant layer: consecutive intervals of one grade are merged first.
  function lastSignificant(bh, minThickness) {
    const start = num(isBlank(bh.start) ? 0 : bh.start), groups = [];
    let top = start;
    bh.layers.forEach(l => {
      const base = num(l.depth), g = groups[groups.length - 1];
      if (g && same(g.grade, l.grade)) { g.base = base; g.ns.push(l.n); }
      else groups.push({ grade: String(l.grade).trim(), top, base, ns: [l.n], desc: l.desc });
      top = base;
    });
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      if (!same(g.grade, CORE_LOSS) && g.base - g.top > minThickness + TOL) {
        const values = g.ns.map(v => ({ v, p: parseN(v) })).filter(x => x.p);
        const numeric = values.filter(x => x.p.n !== null).sort((a, b) => a.p.n - b.p.n);
        return { grade: g.grade, top: g.top, base: g.base, thickness: r6(g.base - g.top), n: numeric.length ? numeric[0].v : 'R', desc: g.desc };
      }
    }
    return null;
  }
  function extension(project, bh) {
    const extra = isBlank(project.search.extra) ? 0 : need(project.search.extra, 'Search below termination', 0);
    if (extra > 40 + TOL) fail('Search below termination cannot exceed 40 m.');
    if (extra <= 0) return { extra: 0, note: 'Search stops at borehole termination.' };
    const o = bh.ext || {};
    if (o.override) {
      if (isBlank(o.grade) || isBlank(o.n)) fail('Assumed ground override needs a grade and N.');
      return { extra, grade: String(o.grade).trim(), n: o.n, source: 'Set by engineer' };
    }
    const sig = lastSignificant(bh, need(project.search.significant, 'Significant layer thickness', 0));
    if (!sig) return { extra: 0, note: 'No layer is thicker than ' + project.search.significant + ' m, so the log is not extended.' };
    return { extra, grade: sig.grade, n: sig.n, from: sig.top, to: sig.base, source: 'Copied from ' + sig.grade + ', ' + sig.top.toFixed(2) + ' to ' + sig.base.toFixed(2) + ' m depth, lowest N' };
  }

  // Ground between the logged ground level and a higher actual ground level. It copies the top layer: consecutive
  // intervals of one grade, with their lowest N, as below the log. Null when the site is not higher than the log.
  function groundAbove(bh) {
    const gl = num(bh.gl), level = isBlank(bh.agl) ? NaN : num(bh.agl), height = r6(level - gl);
    const at = bh.layers.findIndex(l => !same(l.grade, CORE_LOSS)); if (!(height > TOL) || at < 0) return null;
    const first = bh.layers[at], group = []; for (let i = at; i < bh.layers.length && same(bh.layers[i].grade, first.grade); i++) group.push(bh.layers[i]);
    const ns = group.map(l => ({ v: l.n, p: parseN(l.n) })).filter(x => x.p && x.p.n !== null).sort((a, b) => a.p.n - b.p.n);
    return { height, level, gl, grade: String(first.grade).trim(), n: ns.length ? ns[0].v : first.n, nsf: !!first.nsf };
  }

  // Effective stress at a depth, summed through every logged layer and the water table.
  function stressAt(project, bh, depth) {
    const s = project.nsf, wt = num(bh.wt);
    let total = 0, top = 0;
    const slice = (base, g) => { const b = Math.min(base, depth); if (b > top) { total += (b - top) * g; top = b; } };
    const above = groundAbove(bh);                       // depth is from the logged ground level, so it is negative here
    if (above) total = Math.max(0, Math.min(above.height, above.height + depth)) * unitWeight(project, above.grade);
    const start = num(isBlank(bh.start) ? 0 : bh.start);
    if (start > 0) slice(start, num(s.gammaDefault));
    bh.layers.forEach(l => slice(num(l.depth), unitWeight(project, l.grade)));
    if (depth > top) slice(depth, num(s.gammaDefault));
    return total - num(s.gammaW) * Math.max(0, depth - wt);
  }
  function unitWeight(project, grade) {
    const key = Object.keys(project.nsf.gamma).find(k => same(k, grade));
    return key ? positive(project.nsf.gamma[key], 'Unit weight of ' + key) : positive(project.nsf.gammaDefault, 'Default unit weight');
  }

  function buildProfile(project, bh, col, method) {
    const gl = num(bh.gl), layers = [], sw = sandwiches(project, bh), up = groundAbove(bh), ground = up ? up.level : gl;
    if (col > ground + TOL) fail('COL (' + col + ') is above ground level (' + ground + '). If the site is higher than the log, enter the actual ground RL on the Boreholes page.');
    let prev = num(isBlank(bh.start) ? 0 : bh.start);
    if (r6(gl - prev) < Math.min(col, gl) - TOL) fail('The log starts below COL, so the ground between is unknown.');
    const above = up && col > gl + TOL ? Object.assign({ used: r6(col - gl) }, up) : null;
    if (above) {
      const m = matchRule(project, above.grade, above.n);
      layers.push({ top: col, base: gl, grade: above.grade, nLogged: above.n, n: m.n, capped: m.capped, fs: m.fs, qb: m.qb, competent: false, nsf: above.nsf, rule: m.rule, index: -1, assumed: true, above: true, gamma: unitWeight(project, above.grade) });
    }
    bh.layers.forEach((l, i) => {
      const top = r6(gl - prev), base = r6(gl - num(l.depth));
      prev = num(l.depth);
      if (base >= col - 1e-9) return;
      const m = matchRule(project, l.grade, l.n);
      layers.push({ top: Math.min(col, top), base, grade: String(l.grade).trim(), nLogged: l.n, n: m.n, capped: m.capped, fs: m.fs, qb: m.qb, competent: m.competent, nsf: !!l.nsf, rule: m.rule, index: i, assumed: false, gamma: unitWeight(project, l.grade) });
      if (sw.rows[i] && sw.rows[i].changed) weaken(layers[layers.length - 1], sw, sw.rows[i].use);
    });
    if (!layers.some(l => !l.above)) fail('No logged ground below COL.');
    const termination = layers[layers.length - 1].base;
    const ext = extension(project, bh);
    if (ext.extra > 0) {
      const m = matchRule(project, ext.grade, ext.n);
      layers.push({ top: termination, base: r6(termination - ext.extra), grade: ext.grade, nLogged: ext.n, n: m.n, capped: m.capped, fs: m.fs, qb: m.qb, competent: m.competent, nsf: false, rule: m.rule, index: -1, assumed: true, gamma: unitWeight(project, ext.grade) });
      // Assumed ground copied from a changed layer must not regain its logged strength.
      if (ext.from !== undefined) sw.rows.filter(r => r.changed && r.top >= ext.from - TOL && r.base <= ext.to + TOL).forEach(r => weaken(layers[layers.length - 1], sw, r.use));
    }
    applyNsf(project, bh, layers, col, method);
    return { layers, termination, ext, above, gl, col, sandwiches: sw.list };
  }

  // Beta or cu of a soil for the method in use. There is no value for unlisted soils, so the designer must add one.
  const nsfRow = (project, grade) => project.nsf.soils.find(r => gradesOf(r).some(g => same(g, grade)));
  function nsfValue(project, grade) {
    const alpha = project.nsf.type === 'alpha', row = nsfRow(project, grade), v = row ? row[alpha ? 'cu' : 'beta'] : '', name = alpha ? 'cu' : 'Beta';
    if (isBlank(v)) fail('NSF in ' + grade + ' has no ' + name + '. Add it to the NSF table on the Project page.');
    return need(v, 'NSF ' + name + ' for ' + grade, 0);
  }
  const nsfGrades = project => project.boreholes.flatMap(b => b.layers.filter(l => l.nsf && !isBlank(l.grade)).map(l => String(l.grade).trim())).filter((g, i, a) => a.findIndex(x => same(x, g)) === i);
  // Grades of NSF layers in the project that still need a value for the method in use.
  const nsfMissing = project => nsfGrades(project).filter(g => { const r = nsfRow(project, g); return !r || isBlank(r[project.nsf.type === 'alpha' ? 'cu' : 'beta']); });
  // Lists the missing grades in the table, for the designer to fill in.
  const addNsfSoils = project => nsfMissing(project).filter(g => !nsfRow(project, g)).forEach(g => project.nsf.soils.push({ grades: g, beta: '', cu: '' }));
  // Puts the reference Beta values in the table. Rows for other soils, and any cu, are kept.
  function useReferenceBeta(project) {
    const ref = nsfSoils(), names = ref.flatMap(gradesOf), isRef = g => names.some(x => same(x, g));
    ref.forEach(r => { const old = project.nsf.soils.find(o => !isBlank(o.cu) && gradesOf(o).some(g => gradesOf(r).some(x => same(x, g)))); if (old) r.cu = old.cu; });
    const rest = project.nsf.soils.map(o => ({ o, left: gradesOf(o).filter(g => !isRef(g)) })).filter(x => x.left.length).map(x => Object.assign({}, x.o, { grades: x.left.join(', ') }));
    project.nsf.soils = ref.concat(rest); delete project.nsf.oneBeta;
  }
  // Older projects had one Beta and cu, either for all soils or for soils not in the table. Lengths must not change on
  // opening, so those values are written into the rows of the soils that have NSF layers.
  function upgradeNsf(old, project) {
    if (!old || (Array.isArray(old.soils) && old.beta === undefined && old.cu === undefined)) return;
    const s = project.nsf, had = Array.isArray(old.soils), grades = nsfGrades(project), used = g => project.boreholes.some(b => b.layers.some(l => same(l.grade, g)));
    if (!had) {
      s.soils = nsfSoils(); s.type = 'beta';
      if (num(old.cu) >= 0 && num(old.alpha) >= 0) s.min = r6(num(old.cu) * num(old.alpha));
      if (grades.length) { s.soils.forEach(r => { r.beta = old.beta; }); s.oneBeta = old.beta; }
    } else {
      s.soils = s.soils.flatMap(r => r.grades === 'Fill, F1' ? ['Fill', 'F1'].map(g => Object.assign({}, r, { grades: g })) : [Object.assign({}, r, r.grades === 'Marine Clay, M' && !used('Marine Clay') ? { grades: 'M' } : {})]);
      if (s.oneBeta) s.oneBeta = old.beta;
    }
    grades.forEach(g => {
      let r = nsfRow(project, g); if (!r) s.soils.push(r = { grades: g, beta: '', cu: '' });
      if (isBlank(r.beta)) r.beta = old.beta;
      if (had && s.type === 'alpha' && isBlank(r.cu)) r.cu = old.cu;
    });
    delete s.beta; delete s.cu;
  }
  function applyNsf(project, bh, layers, col, method) {
    const s = project.nsf, gl = num(bh.gl), gw = need(s.gammaW, 'Unit weight of water', 0);
    const min = isBlank(s.min) ? 0 : need(s.min, 'Minimum NSF', 0);
    const up = groundAbove(bh), ground = up ? up.level : gl, wl = gl - num(bh.wt), depthW = ground - wl;   // water stays at its recorded level
    // Workbook method: rows below the first reuse the first layer's half-thickness stress.
    let pTop = ground, pBase = col, pG = 19;
    const f = layers[0], o1 = (f.gamma - gw) * (f.top - f.base) / 2, d1 = f.gamma * (f.top - f.base) / 2;
    layers.forEach(l => {
      if (method === 'workbook') {
        l.sv = wl > l.top ? depthW * 19 + (wl - l.top) * (pG - gw) + o1
          : wl >= l.base ? (pTop - pBase) * pG + (l.top - wl) * l.gamma + (wl - l.base) * (l.gamma - gw)
            : (pTop - pBase) * pG + d1;
      } else l.sv = stressAt(project, bh, gl - (l.top + l.base) / 2);
      l.nsfUnit = 0;
      if (l.nsf) {
        const v = nsfValue(project, l.grade);
        l.nsfValue = v;
        l.nsfUnit = s.type === 'alpha' ? num(s.alpha) * v : Math.max(v * l.sv, min);
        l.nsfAtMin = s.type !== 'alpha' && min > v * l.sv;
      }
      pTop = l.top; pBase = l.base; pG = l.gamma;
    });
  }

  // ---------- capacity at one length ----------
  const ratio = (d, r) => d <= 0 ? 0 : r <= 0 ? 1e6 : d / r;
  const CASES = [
    { key: 'c1', name: 'Compression DA1-1', demand: 'c1' },
    { key: 'c2', name: 'Compression DA1-2', demand: 'c2' },
    { key: 'shaft', name: 'Shaft only (working load)', demand: 'wl' },
    { key: 't1', name: 'Tension DA1-1', demand: 't1' },
    { key: 't2', name: 'Tension DA1-2', demand: 't2' }
  ];
  // Competent ground a layer counts as when socket lengths are listed: rock and S(IV) by grade, other soil with 100
  // blows or more, or R, as one group. Fill, NSF, capped N, ground above the log and layers given weaker values do not count.
  const HARD_SOIL = 'SPT N ≥ 100';
  function rockType(l) {
    if (l.changed || l.above || l.nsf || l.rule.material === 'Fill') return null;
    const p = parseN(l.nLogged), hard = !l.capped && !!p && (p.marker || p.n >= 100);
    if (!l.competent && !hard) return null;
    return l.rule.material === 'Rock' || same(l.grade, 'S(IV)') ? String(l.grade).trim().toUpperCase() : HARD_SOIL;
  }
  // Weakest first: hard soil, S(IV), S(III), S(II), then any other rock grade.
  const rockOrder = [HARD_SOIL, 'S(V)', 'S(IV)', 'S(III)', 'S(II)', 'S(I)'];
  const byRock = (a, b) => { const i = x => { const k = rockOrder.indexOf(x); return k < 0 ? rockOrder.length : k; }; return i(a) - i(b) || a.localeCompare(b); };
  // Export tables: the column at position "at" holds the socket list of each pile; it becomes one column for each type met.
  function socketColumns(head, rows, at) {
    const names = [...new Set(rows.flatMap(r => Array.isArray(r[at]) ? r[at].map(x => x.name) : []))].sort(byRock);
    const put = (r, list) => [...r.slice(0, at), ...list, ...r.slice(at + 1)];
    return { head: put(head, names.map(n => 'Socket in ' + n + ' (m)')),
      rows: rows.map(r => put(r, names.map(n => { if (!Array.isArray(r[at])) return ''; const x = r[at].find(y => y.name === n); return (x ? x.length : 0).toFixed(2); }))) };
  }
  function evaluate(project, prof, pile, L, wantRows) {
    const f = project.factors, g = factorsFor(project, pile.type), k = project.checks, toe = prof.col - L, ly = prof.layers;
    const fel = pile.fel === null ? Infinity : pile.fel;
    let qs = 0, nsf = 0, rock = 0, ti = -1;
    const into = {};
    const rows = wantRows ? [] : null;
    const rockOk = l => l.competent && (k.rockGrade === 'All competent' || same(k.rockGrade, l.designGrade || l.grade));
    for (let i = 0; i < ly.length; i++) {
      const l = ly[i], low = Math.max(l.base, toe);
      const full = Math.max(0, l.top - low), pos = Math.max(0, Math.min(l.top, fel) - low);
      let q = 0, n = 0;
      if (l.nsf) n = l.nsfUnit * full; else q = l.fs * pos;
      qs += q; nsf += n;
      if (rockOk(l)) rock += pos;
      const type = pos > TOL && rockType(l); if (type) into[type] = (into[type] || 0) + pos;
      if (l.top > toe + TOL && l.base <= toe + TOL) ti = i;
      if (rows && full > 0) rows.push({ layer: l, length: full, eligible: l.nsf ? 0 : pos, qs: q * pile.perimeter * pile.shaftFactor, nsf: n * pile.perimeter * f.nsfMob });
    }
    if (ti < 0) return null;
    const t = ly[ti];
    // Rock gives its own base value only when the pile is a full socket length into it. Until then the lowest base
    // value within that length above the toe applies, such as S(III) above a toe that has just entered S(II).
    let qb = t.qb, from = ti;
    if (k.socketOn && t.rule.material === 'Rock' && rockOk(t)) for (let i = ti - 1; i >= 0 && ly[i].base < toe + pile.diameter * k.socketMult - TOL; i--) if (ly[i].qb < qb - TOL) { qb = ly[i].qb; from = i; }
    const baseLimit = from === ti ? null : { grade: t.designGrade || t.grade, own: t.qb, into: t.top - toe, needs: pile.diameter * k.socketMult, from: ly[from].designGrade || ly[from].grade };
    if (baseLimit) for (let i = ti - 1; i >= 0 && same(ly[i].grade, t.grade) && ly[i].qb >= t.qb - TOL; i--) baseLimit.into = ly[i].top - toe;
    const Qs = qs * pile.perimeter * pile.shaftFactor, NSF = nsf * pile.perimeter * f.nsfMob, Qb = qb * pile.area;
    const R = {
      c1: Qb / g.gb1 / f.mfC1 + Qs / g.gs1 / f.mfC1 - f.nsf1 * NSF,
      c2: Qb / g.gb2 / f.mfC2 + Qs / g.gs2 / f.mfC2 - f.nsf2 * NSF,
      shaft: Qs / f.fsShaft - NSF,
      t1: Qs / g.gt1 / f.mfT1, t2: Qs / g.gt2 / f.mfT2
    };
    const util = {}, share = {};
    let worst = 0, governing = CASES[0].name;
    CASES.forEach(c => {
      if (c.key[0] === 't' && pile.t1 + pile.t2 <= 0) return;
      util[c.key] = ratio(pile[c.demand], R[c.key]);
      share[c.key] = util[c.key] / project.targets[c.key];
      if (share[c.key] > worst) { worst = share[c.key]; governing = c.name; }
    });
    // Rock socket, measured from the lower of continuous rockhead and FEL.
    const sock = { status: 'Soil toe', length: null, required: null };
    if (!k.socketOn) sock.status = 'Off';
    else if (t.rule.material === 'Rock') {
      sock.required = pile.diameter * k.socketMult;
      if (!rockOk(t)) { sock.status = 'Rock grade excluded'; sock.length = 0; }
      else {
        let j = ti; while (j > 0 && rockOk(ly[j - 1])) j--;
        sock.rockhead = Math.min(ly[j].top, fel);
        sock.length = Math.max(0, sock.rockhead - toe);
        sock.grades = [...new Set(ly.slice(j, ti + 1).map(l => l.designGrade || l.grade))];
        sock.status = sock.length + TOL < sock.required ? 'Too short' : 'OK';
      }
    }
    let block = '';
    if (k.founding !== 'Any' && !same(t.designGrade || t.grade, k.founding)) block = 'Founding grade';
    else if (rock + TOL < k.minRock) block = 'Rock penetration';
    else if (sock.status === 'Too short' || sock.status === 'Rock grade excluded') block = 'Rock socket';
    return {
      L, toe, Qs, Qb, qb, baseLimit, NSF, R, util, share, worst, governing: block || governing, socket: sock, rock, embed: Object.keys(into).sort(byRock).map(name => ({ name, length: into[name] })), toeLayer: t,
      beyond: Math.max(0, r6(prof.termination - toe)), pass: !block && worst <= 1 + TOL, rows
    };
  }

  function settingsProblems(project) {
    const bad = ruleProblems(project), f = project.factors, t = project.targets, s = project.search, k = project.checks;
    const labels = { mfC1: 'MF compression DA1-1', mfC2: 'MF compression DA1-2', mfT1: 'MF tension DA1-1', mfT2: 'MF tension DA1-2', gb1: 'DA1-1 base factor', gs1: 'DA1-1 shaft factor', gt1: 'DA1-1 tension shaft factor', gb2: 'DA1-2 base factor', gs2: 'DA1-2 shaft factor', gt2: 'DA1-2 tension shaft factor', fsShaft: 'Shaft-only factor' };
    Object.keys(labels).forEach(x => { if (!(num(f[x]) > 0)) bad.push(labels[x] + ' must be greater than zero.'); });
    RESIST.forEach(x => { if (!(num(project.driven[x]) > 0)) bad.push('Driven piles: ' + labels[x] + ' must be greater than zero.'); });
    [['nsfMob', 'NSF mobilisation'], ['nsf1', 'NSF load factor DA1-1'], ['nsf2', 'NSF load factor DA1-2']].forEach(([x, l]) => { if (!(num(f[x]) >= 0)) bad.push(l + ' must be 0 or more.'); });
    CASES.forEach(c => { const v = num(t[c.key]); if (!(v > 0 && v <= 1)) bad.push('Target UR for ' + c.name + ' must be above 0 and no more than 1.'); });
    if (project.cap && project.cap.on && !(num(project.cap.n) >= 0)) bad.push('Enter the N used for S(VI) above its N limit.');
    if (!(num(s.step) >= 0.01)) bad.push('Search step must be at least 0.01 m.');
    if (!(num(s.min) >= 0)) bad.push('Minimum length must be 0 or more.');
    if (!isBlank(s.extra) && !(num(s.extra) >= 0 && num(s.extra) <= 40)) bad.push('Search below termination must be 0 to 40 m.');
    if (!(num(s.significant) >= 0)) bad.push('Significant layer thickness must be 0 or more.');
    if (k.socketOn && !(num(k.socketMult) >= 1 && num(k.socketMult) <= 1.5)) bad.push('Rock socket must be 1.0 to 1.5 pile diameters.');
    if (!(num(k.minRock) >= 0)) bad.push('Minimum rock penetration must be 0 or more.');
    const q = project.nsf, alpha = q.type === 'alpha', key = alpha ? 'cu' : 'beta', seen = [];
    const good = v => num(v) >= 0 && (alpha || num(v) <= 1), must = alpha ? ' must be 0 or more.' : ' must be 0 to 1.', what = alpha ? 'NSF cu for ' : 'NSF Beta for ';
    q.soils.forEach(r => {
      const g = gradesOf(r);
      if (!g.length && !isBlank(r[key])) bad.push('A row in the NSF table has a value but no soil grade.');
      if (g.length && !isBlank(r[key]) && !good(r[key])) bad.push(what + r.grades + must);
      g.forEach(x => { if (seen.some(y => same(x, y))) bad.push(x + ' is listed more than once in the NSF table.'); seen.push(x); });
    });
    if (alpha && !(num(q.alpha) >= 0)) bad.push('NSF Alpha must be 0 or more.');
    if (!alpha && !isBlank(q.min) && !(num(q.min) >= 0)) bad.push('Minimum NSF must be 0 or more.');
    if (!(num(q.gammaW) >= 0)) bad.push('Unit weight of water must be 0 or more.');
    return [...new Set(bad)];
  }
  // Text inputs become numbers once, so the search never works on strings.
  function numeric(project) {
    const p = Object.assign({}, project);
    const conv = o => { const q = {}; Object.keys(o).forEach(k => { const v = num(o[k]); q[k] = Number.isNaN(v) ? o[k] : v; }); return q; };
    p.factors = conv(project.factors); p.driven = conv(project.driven); p.targets = conv(project.targets); p.search = conv(project.search); p.checks = conv(project.checks);
    return p;
  }

  function solve(p, bh, pile, method) {
    const col = pile.col !== null ? pile.col : need(bh.cut, 'COL RL (none on the pile type or the borehole)');
    const prof = buildProfile(p, bh, col, method);
    if (pile.fel !== null && pile.fel > col + TOL) fail('FEL is above COL.');
    const s = p.search, avail = col - prof.termination + prof.ext.extra;
    let max = prof.ext.extra > 0 ? avail : avail - TOL;
    if (!isBlank(s.maxTotal)) max = Math.min(max, positive(s.maxTotal, 'Maximum total length'));
    const lo = Math.max(1, Math.ceil(s.min / s.step - TOL)), hi = Math.floor(max / s.step + TOL);
    if (hi < lo) fail('No length fits within the ground profile.');
    const trials = [];
    let first = -1, laterFails = 0;
    for (let k = lo; k <= hi; k++) {
      const e = evaluate(p, prof, pile, Math.round(k * s.step * 1e8) / 1e8);
      if (!e) continue;
      trials.push(e);
      if (e.pass && first < 0) first = trials.length - 1;
      else if (!e.pass && first >= 0) laterFails++;
    }
    return { prof, col, trials, first, laterFails };
  }

  const aboveText = a => 'Assumed ground above the log: ' + a.used.toFixed(2) + ' m from COL to the logged ground level, as ' + a.grade + ', N ' + a.n + (a.nsf ? ', with NSF' : '') + '.';
  function runCase(project, bh, pileInput) {
    const res = { bh: bh.id, pileId: pileInput.id, status: 'error', message: '', warnings: [] };
    try {
      const setBad = settingsProblems(project);
      if (setBad.length) fail(setBad[0]);
      const bhBad = boreholeProblems(project, bh);
      if (!bhBad.ok) { const k = Object.keys(bhBad.rows)[0]; fail(bh.id + ': ' + (bhBad.head[0] || 'layer ' + (Number(k) + 1) + ': ' + bhBad.rows[k][0])); }
      const p = numeric(project), pile = resolvePile(p, pileInput), method = p.nsf.method;
      const s = solve(p, bh, pile, method);
      Object.assign(res, { pile, col: s.col, prof: s.prof, trials: s.trials, method });
      res.warnings.push(...pile.warnings);
      if (s.prof.above) res.warnings.push(aboveText(s.prof.above));
      if (s.prof.ext.note) res.warnings.push(s.prof.ext.note);
      if (s.first < 0) {
        const last = s.trials[s.trials.length - 1];
        res.status = 'none'; res.result = evaluate(p, s.prof, pile, last.L, true);
        res.message = 'No length up to ' + last.L.toFixed(1) + ' m works. Governing: ' + last.governing + '.';
      } else {
        res.status = 'ok'; res.result = evaluate(p, s.prof, pile, s.trials[s.first].L, true);
        res.previous = s.first > 0 ? s.trials[s.first - 1] : null;
        if (res.result.beyond > TOL) res.warnings.push('Relies on assumed ground: toe is ' + res.result.beyond.toFixed(2) + ' m below borehole termination.');
        if (s.laterFails) res.warnings.push(s.laterFails + ' longer trial length(s) fail after this one. Review the length chart before adopting a longer pile.');
      }
      remarks(res, bh, s.prof);
      const toe = res.result.toe;
      if (p.nsf.type !== 'alpha' && s.prof.layers.some(l => l.nsf && l.top > toe)) {
        const o = method === 'workbook' ? 'corrected' : 'workbook', alt = solve(p, bh, pile, o);
        res.other = { method: o, L: alt.first < 0 ? null : alt.trials[alt.first].L };
        const now = res.status === 'ok' ? res.result.L : null;
        if (res.other.L !== now) res.warnings.push('NSF stress method changes the length: ' + (o === 'workbook' ? 'workbook' : 'corrected') + ' method gives ' + (res.other.L === null ? 'no solution' : res.other.L.toFixed(1) + ' m') + '.');
      }
    } catch (e) { res.status = 'error'; res.message = e.message; }
    return res;
  }
  // Points about the ground that apply to a designed and to a checked length alike.
  function remarks(res, bh, prof) {
    const q = res.result.baseLimit;
    if (q) res.warnings.push('Base value ' + res.result.qb + ' kPa from ' + q.from + ' is used: the toe is ' + q.into.toFixed(2) + ' m into ' + q.grade + ' and needs ' + q.needs.toFixed(2) + ' m for ' + q.own + ' kPa.');
    const w = waterBelowHighest(bh);
    if (w) res.warnings.push('Water depth ' + num(bh.wt).toFixed(2) + ' m is used; the highest recorded level is ' + w.v.toFixed(2) + ' m.');
    const toe = res.result.toe, reached = prof.sandwiches.filter(x => !x.choice && prof.gl - x.top > toe + TOL && prof.gl - x.base < prof.col - TOL);
    res.undecided = reached.length;
    if (reached.length) res.warnings.push('Sandwiched layer not decided, used as logged: ' + reached.map(x => x.grade + ' at ' + x.top.toFixed(2) + '-' + x.base.toFixed(2) + ' m').join(', ') + '.');
  }
  function runAll(project) {
    const piles = project.piles.filter(p => p.use);
    return { piles, rows: project.boreholes.map(b => ({ bh: b, cells: piles.map(p => runCase(project, b, p)) })) };
  }

  // ---------- check of given lengths ----------
  function findBorehole(project, id) {
    const key = s => String(s).replace(/\s/g, '').toUpperCase();
    let found = project.boreholes.filter(b => same(b.id, id)); if (!found.length) found = project.boreholes.filter(b => key(b.id) === key(id));
    if (found.length !== 1) fail(found.length ? 'Borehole ' + id + ' is in the project more than once.' : 'Borehole ' + id + ' is not in the project.');
    return found[0];
  }
  // Ready for the calculation: the borehole, the pile with its loads, COL and the length to check.
  function readCase(project, c) {
    if (isBlank(c.bh)) fail('Enter the borehole.');
    const bh = findBorehole(project, c.bh), has = k => !isBlank(c[k]), entered = has('wl') || has('c1') || has('c2');
    // A plain number is a diameter in mm; its flags follow from the other entries.
    let id = String(isBlank(c.id) ? '' : c.id).trim(); const plain = /^\d+$/.test(id);
    if (plain) id = 'BP' + id + (num(c.t1) > 0 || num(c.t2) > 0 ? 'T' : '') + (has('fel') ? '-S' : '');
    if (plain && !entered) fail('Enter the working load, or a pile ID such as BP1000 to use its stress class.');
    const pile = Object.assign(newPile(id), { mode: entered ? 'loads' : 'stress', wl: c.wl, c1: c.c1, c2: c.c2, t1: c.t1, t2: c.t2, col: c.col, fel: c.fel, shaftFactor: c.shaftFactor });
    let derived = false;
    if (entered) {
      const wl = need(c.wl, 'Working load', 0);
      if (has('c1') !== has('c2')) fail('Enter both DA1-1 and DA1-2 compression, or leave both blank to use 1.4 and 1.12 x working load.');
      if (!has('c1')) { pile.c1 = floor50(1.4 * wl); pile.c2 = floor50(1.12 * wl); derived = true; }
    }
    const r = resolvePile(project, pile), col = r.col !== null ? r.col : need(bh.cut, 'COL RL (none on this pile or the borehole)');
    if (!has('length') && !has('toe')) fail('Enter the pile length or the toe RL.');
    const byToe = has('toe') ? r6(col - need(c.toe, 'Toe RL')) : null, L = has('length') ? need(c.length, 'Pile length') : byToe;
    if (!(L > 0)) fail(has('length') ? 'Pile length must be greater than zero.' : 'Toe RL must be below COL.');
    if (byToe !== null && Math.abs(byToe - L) > 0.051) fail('Length ' + L + ' m and toe RL ' + c.toe + ' do not agree: from COL ' + col + ' the toe RL gives ' + byToe.toFixed(2) + ' m.');
    if (r.fel !== null && r.fel > col + TOL) fail('FEL is above COL.');
    return { bh, id, pile: r, col, L, source: !entered ? 'class' : derived ? 'derived' : 'entered' };
  }
  function runCheck(project, c) {
    const res = { check: true, bh: String(c.bh || ''), pileId: String(c.id || ''), ref: String(c.ref || ''), status: 'error', message: '', warnings: [] };
    try {
      const setBad = settingsProblems(project); if (setBad.length) fail(setBad[0]);
      const p = numeric(project), x = readCase(p, c), bh = x.bh, pile = x.pile, method = p.nsf.method;
      Object.assign(res, { bh: bh.id, pileId: x.id, source: x.source });
      const bhBad = boreholeProblems(project, bh);
      if (!bhBad.ok) { const k = Object.keys(bhBad.rows)[0]; fail(bh.id + ': ' + (bhBad.head[0] || 'layer ' + (Number(k) + 1) + ': ' + bhBad.rows[k][0])); }
      const prof = buildProfile(p, bh, x.col, method), r = evaluate(p, prof, pile, x.L, true);
      if (!r) fail('The toe is below the ground profile, which ends ' + (x.col - prof.termination + prof.ext.extra).toFixed(2) + ' m below COL.');
      const within = Object.keys(r.util).every(k => r.util[k] <= 1 + TOL);
      Object.assign(res, { pile, col: x.col, prof, method, result: r, trials: [], blocked: /^(Founding grade|Rock penetration|Rock socket)$/.test(r.governing) });
      res.status = r.pass ? 'pass' : within && !res.blocked ? 'target' : 'fail';
      res.warnings.push(...pile.warnings);
      if (prof.above) res.warnings.push(aboveText(prof.above));
      if (r.beyond > TOL) res.warnings.push('Relies on assumed ground: toe is ' + r.beyond.toFixed(2) + ' m below borehole termination.');
      if (!isBlank(p.search.maxTotal) && x.L > num(p.search.maxTotal) + TOL) res.warnings.push('Longer than the maximum total length of ' + p.search.maxTotal + ' m set for the project.');
      // The shortest length that works, for comparison. The check itself does not depend on it.
      const find = m => { try { const s = solve(p, bh, pile, m); return { trials: s.trials, L: s.first < 0 ? null : s.trials[s.first].L }; } catch (e) { return { trials: [], L: null }; } };
      const s = find(method); res.trials = s.trials; res.required = s.L;
      if (r.pass) { const later = s.trials.filter(t => t.L > x.L + TOL && !t.pass).length; if (later) res.warnings.push(later + ' longer trial length(s) fail after this one. Review the length chart before adopting a longer pile.'); }
      else if (s.L !== null && s.L < x.L - TOL) res.warnings.push('A shorter pile of ' + s.L.toFixed(1) + ' m passes, but this length does not. See the length chart.');
      remarks(res, bh, prof);
      if (p.nsf.type !== 'alpha' && prof.layers.some(l => l.nsf && l.top > r.toe)) {
        const o = method === 'workbook' ? 'corrected' : 'workbook', alt = evaluate(p, buildProfile(p, bh, x.col, o), pile, x.L);
        res.other = { method: o, L: find(o).L, pass: alt.pass };
        if (alt.pass !== r.pass) res.warnings.push('NSF stress method changes the outcome: this length ' + (alt.pass ? 'passes' : 'does not pass') + ' with the ' + o + ' method.');
      }
    } catch (e) { res.status = 'error'; res.message = e.message; }
    return res;
  }
  // Starting list from the design: each borehole with each pile type in use, at its designed length.
  function casesFromDesign(project) {
    return project.boreholes.flatMap(b => project.piles.filter(p => p.use).map(p => {
      const r = runCase(project, b, p), loads = p.mode === 'loads';
      return Object.assign(newCase(), { bh: b.id, id: p.id, length: r.status === 'ok' ? r.result.L : '', wl: loads ? p.wl : '', c1: loads ? p.c1 : '', c2: loads ? p.c2 : '', t1: p.t1, t2: p.t2, col: p.col, fel: p.fel, shaftFactor: num(p.shaftFactor) === 1 ? '' : p.shaftFactor });
    }));
  }

  // ---------- pile groups: block failure (SS EN 1997-1 cl. 7.6.2.1) ----------
  // Plan of the block around circles { x, y, d }: the smallest rectangle B x L around the outer faces, at any angle.
  // Where the piles do not fill its corners, as in a triangular group, the outline drawn tightly around them is used.
  function blockShape(list) {
    const pts = [];
    list.forEach(c => { for (let i = 0; i < 360; i++) { const a = i * Math.PI / 180; pts.push([c.x + c.d / 2 * Math.cos(a), c.y + c.d / 2 * Math.sin(a)]); } });
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = src => { const o = []; src.forEach(p => { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (p[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (p[0] - o[o.length - 2][0]) <= 1e-12) o.pop(); o.push(p); }); o.pop(); return o; };
    const hull = half(pts).concat(half(pts.slice().reverse()));
    let perimeter = 0, area = 0, best = null;
    hull.forEach((p, i) => {
      const q = hull[(i + 1) % hull.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]); perimeter += len; area += (p[0] * q[1] - q[0] * p[1]) / 2;
      if (len < 1e-9) return;
      const u = [(q[0] - p[0]) / len, (q[1] - p[1]) / len], v = [-u[1], u[0]], span = w => { const at = list.map(c => c.x * w[0] + c.y * w[1]); return [Math.min(...at.map((t, k) => t - list[k].d / 2)), Math.max(...at.map((t, k) => t + list[k].d / 2))]; };
      const a = span(u), b = span(v), A = (a[1] - a[0]) * (b[1] - b[0]);
      if (!best || A < best.A - 1e-9) best = { A, sides: [a[1] - a[0], b[1] - b[0]], corners: [[a[0], b[0]], [a[1], b[0]], [a[1], b[1]], [a[0], b[1]]].map(([s, t]) => [s * u[0] + t * v[0], s * u[1] + t * v[1]]) };
    });
    const B = Math.min(...best.sides), L = Math.max(...best.sides), r = Math.max(...list.map(c => c.d)) / 2;
    const full = best.A - area <= (4 - Math.PI) * r * r * 1.001 + 1e-3;
    return full ? { kind: 'rectangle', B, L, perimeter: 2 * (B + L), area: B * L, points: best.corners } : { kind: 'outline', B, L, perimeter, area, points: hull };
  }
  const groupRows = g => g.piles.filter(x => ['ref', 'id', 'x', 'y', 'length'].some(k => !isBlank(x[k])));
  function runGroup(project, g) {
    const res = { name: String(g.name || ''), bh: String(g.bh || ''), status: 'error', message: '', warnings: [], piles: [], shape: null, spacing: null };
    const warn = t => { if (!res.warnings.includes(t)) res.warnings.push(t); };
    try {
      const rows = groupRows(g), manual = !isBlank(g.b) || !isBlank(g.l);
      if (rows.length < 2) fail('Add at least two piles to this group.');
      const input = id => project.piles.find(x => same(x.id, id)) || newPile(id);
      rows.forEach((x, i) => { const name = isBlank(x.ref) ? String(i + 1) : String(x.ref); let d; try { d = parseId(x.id); } catch (e) { fail('Pile ' + name + ': ' + e.message); } res.piles.push({ name, id: x.id, d: d.diameter, type: d.type, x: num(x.x), y: num(x.y), row: x }); });
      const placed = res.piles.every(q => Number.isFinite(q.x) && Number.isFinite(q.y));
      if (placed) {
        res.piles.forEach((a, i) => res.piles.slice(i + 1).forEach(b => {
          const s = Math.hypot(a.x - b.x, a.y - b.y), d = (a.d + b.d) / 2;
          if (s < d - 1e-4 && a.type !== 'SBP' && b.type !== 'SBP') fail('Piles ' + a.name + ' and ' + b.name + ' overlap: their centres are ' + s.toFixed(2) + ' m apart.');
          if (!res.spacing || s / d < res.spacing.ratio) res.spacing = { s, ratio: s / d, a: a.name, b: b.name };
        }));
        res.shape = blockShape(res.piles);
        // A gap this wide means a mistyped position or another grid, and the block around it would be far too strong.
        const near = [res.piles[0]], rest = res.piles.slice(1);
        while (rest.length && !manual) {
          let best = null; rest.forEach(a => near.forEach(b => { const s = Math.hypot(a.x - b.x, a.y - b.y), d = (a.d + b.d) / 2; if (!best || s / d < best.ratio) best = { a, b, s, ratio: s / d }; }));
          if (best.ratio > 10) { res.shape = null; fail('Piles ' + best.b.name + ' and ' + best.a.name + ' are ' + best.s.toFixed(2) + ' m apart, more than 10 diameters, with none between. Check the positions, in metres and all on one grid, or split the group.'); }
          near.push(best.a); rest.splice(rest.indexOf(best.a), 1);
        }
      }
      if (manual) {
        const s = [positive(g.b, 'Block B'), positive(g.l, 'Block L')], B = Math.min(...s), L = Math.max(...s), old = res.shape;
        if (old && B * L > old.B * old.L * 1.001) warn('The block entered, ' + B.toFixed(2) + ' x ' + L.toFixed(2) + ' m, is larger than the ' + old.B.toFixed(2) + ' x ' + old.L.toFixed(2) + ' m around the piles.');
        res.shape = { kind: 'entered', B, L, perimeter: 2 * (B + L), area: B * L, points: null };
      } else if (!placed) { const q = res.piles.find(z => !Number.isFinite(z.x) || !Number.isFinite(z.y)); fail('Pile ' + q.name + ': enter its position, or enter B and L of the block.'); }

      const setBad = settingsProblems(project); if (setBad.length) fail(setBad[0]);
      if (isBlank(g.bh)) fail('Choose the borehole.');
      const p = numeric(project), bh = findBorehole(project, g.bh), method = p.nsf.method, bhBad = boreholeProblems(project, bh); res.bh = bh.id;
      if (!bhBad.ok) { const k = Object.keys(bhBad.rows)[0]; fail(bh.id + ': ' + (bhBad.head[0] || 'layer ' + (Number(k) + 1) + ': ' + bhBad.rows[k][0])); }
      const profs = new Map(), profile = col => { if (!profs.has(col)) profs.set(col, buildProfile(p, bh, col, method)); return profs.get(col); }, designed = new Map();
      const design = (own, col) => { const k = String(own.id).toUpperCase() + '|' + col; if (!designed.has(k)) designed.set(k, runCase(project, bh, Object.assign({}, own, { col }))); return designed.get(k); };
      // The piles acting individually, each at its own length
      res.piles.forEach(q => {
        try {
          const own = input(q.id), pile = resolvePile(p, own), col = !isBlank(g.col) ? need(g.col, 'COL RL') : pile.col !== null ? pile.col : need(bh.cut, 'COL RL (none on the group, the pile type or the borehole)');
          if (pile.fel !== null && pile.fel > col + TOL) fail('FEL is above COL.');
          q.designed = isBlank(q.row.length);
          if (q.designed) { const c = design(own, col); if (c.status !== 'ok') fail('no designed length at ' + bh.id + '. ' + c.message + ' Enter a length to check it.'); q.L = c.result.L; } else q.L = positive(q.row.length, 'Length');
          const e = evaluate(p, profile(col), pile, q.L); if (!e) fail('the toe is below the ground profile.');
          Object.assign(q, { pile, col, toe: e.toe, result: e, over: Object.keys(e.util).some(k => e.util[k] > 1 + TOL) || /^(Founding grade|Rock penetration|Rock socket)$/.test(e.governing), pass: e.pass });
          pile.warnings.forEach(warn);
          if (pile.t1 + pile.t2 > 0) warn('Tension on the group is not covered by the block check.');
        } catch (e) { fail('Pile ' + q.name + ': ' + e.message); }
      });
      const all = f => res.piles.map(f), sum = f => all(f).reduce((a, b) => a + b, 0);
      // Loads: those of the piles together, unless the column load is given
      res.loads = { wl: sum(q => q.pile.wl), c1: sum(q => q.pile.c1), c2: sum(q => q.pile.c2) }; res.own = Object.assign({}, res.loads);
      if (['wl', 'c1', 'c2'].some(k => !isBlank(g[k]))) {
        const wl = positive(g.wl, 'Group working load');
        if (isBlank(g.c1) !== isBlank(g.c2)) fail('Enter both DA1-1 and DA1-2 group loads, or leave both blank to use 1.4 and 1.12 x working load.');
        res.entered = true; res.loads = isBlank(g.c1) ? { wl, c1: floor50(1.4 * wl), c2: floor50(1.12 * wl) } : { wl, c1: positive(g.c1, 'DA1-1 group load'), c2: positive(g.c2, 'DA1-2 group load') };
        if (res.loads.c1 > res.own.c1 + TOL || res.loads.c2 > res.own.c2 + TOL) warn('The group load entered is more than the design loads of its piles together.');
      }
      // The block as one large pile, from the lowest COL to the highest toe. fs, qb, factors and NSF are those of the piles.
      const col = Math.min(...all(q => q.col)), toe = Math.max(...all(q => q.toe)), D = r6(col - toe), fels = all(q => q.pile.fel).filter(v => v !== null), prof = profile(col);
      if (!(D > 0)) fail('The highest toe is above the lowest COL.');
      if (toe - Math.min(...all(q => q.toe)) > TOL) warn('Toe levels differ. The block is taken down to the highest toe, RL ' + toe.toFixed(2) + '.');
      const first = res.piles.find(q => q.type !== 'DP'), block = evaluate(p, prof, { type: first ? first.type : 'DP', diameter: Math.max(...all(q => q.d)), area: res.shape.area, perimeter: res.shape.perimeter, shaftFactor: 1, fel: fels.length ? Math.min(...fels) : null, wl: res.loads.wl, c1: res.loads.c1, c2: res.loads.c2, t1: 0, t2: 0 }, D, true);
      Object.assign(res, { col, toe, D, prof, result: block, cases: ['c1', 'c2'].map(key => {
        const R = { block: block.R[key], piles: sum(q => q.result.R[key]) }, lower = R.block < R.piles ? 'block' : 'piles', load = res.loads[key], ur = { block: ratio(load, R.block), piles: ratio(load, R.piles) };
        return { key, name: CASES.find(c => c.key === key).name, load, R, ur, lower, UR: ur[lower], target: p.targets[key], share: ur[lower] / p.targets[key] };
      }) });
      res.governs = res.cases[1].share > res.cases[0].share ? res.cases[1] : res.cases[0];
      res.sum = { Qs: sum(q => q.result.Qs), Qb: sum(q => q.result.Qb), NSF: sum(q => q.result.NSF) };
      res.over = res.piles.filter(q => q.over).length; res.high = res.piles.filter(q => !q.pass && !q.over).length;
      const state = f => res.cases.every(c => f(c) <= c.target * (1 + TOL)) ? 'pass' : res.cases.every(c => f(c) <= 1 + TOL) ? 'target' : 'fail', rank = ['pass', 'target', 'fail'];
      res.block = state(c => c.ur.block); res.together = state(c => c.ur.piles); res.single = res.over ? 'fail' : res.high ? 'target' : 'pass';
      res.status = rank[Math.max(...[res.block, res.together, res.single].map(s => rank.indexOf(s)))];
      if (prof.above) warn(aboveText(prof.above));
      const beyond = Math.max(...all(q => q.result.beyond)); if (beyond > TOL) warn('Relies on assumed ground: the deepest toe is ' + beyond.toFixed(2) + ' m below borehole termination.');
      remarks(res, bh, prof);
    } catch (e) { res.status = 'error'; res.message = e.message; }
    return res;
  }
  // Piles on a regular grid, centred on 0, 0 and numbered along each row.
  function gridPiles(id, nx, ny, sx, sy) {
    const n = (v, l) => { const x = num(v); if (!(x >= 1 && x <= 50 && Number.isInteger(x))) fail(l + ' must be a whole number from 1 to 50.'); return x; };
    const a = n(nx, 'Piles along X'), b = n(ny, 'Piles along Y'), s = a > 1 ? positive(sx, 'Spacing along X') : 0, t = b > 1 ? positive(sy, 'Spacing along Y') : 0; parseId(id);
    if (a * b < 2) fail('A group needs at least two piles.');
    const out = []; for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) out.push(Object.assign(newGroupPile(id), { ref: 'P' + (out.length + 1), x: r6((i - (a - 1) / 2) * s), y: r6(((b - 1) / 2 - j) * t) }));
    return out;
  }

  root.PL = { VERSION, newPlanPile, newGroup, newGroupPile, groupRows, blockShape, runGroup, gridPiles, TOL, CASES, CORE_LOSS, num, isBlank, floor50, newProject, newBorehole, newLayer, newPile, newCase, PILE_TYPES, ID_FORM, factorsFor, drivenAsBored, usesDriven, slsChoice, setSls, useDrivenFactors, upgradeDriven, parseId, parseN, resolvePile, gradesOf, activeRules, matchRule, ruleProblems, designSetFile, readDesignSets, compareSet, applyDesignSets, setNames, deleteSet, nsfMissing, addNsfSoils, useReferenceBeta, upgradeNsf, waterReadings, highestWater, waterBelowHighest, settingsProblems, boreholeProblems, boreholeWarnings, lastSignificant, sandwiches, extension, groundAbove, stressAt, runCase, runAll, readCase, runCheck, casesFromDesign, socketColumns };
})(typeof window !== 'undefined' ? window : globalThis);
