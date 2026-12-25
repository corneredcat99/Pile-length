/* "LOG OF BORING / Geotechnical study - field investigations" form, as used by Betime and RyobiG.
   Same page structure out as reader.js, so joining, checks and review are shared.
   Positions are in template units: the Betime page, 595 wide. RyobiG prints the same form smaller. */
(function () {
  'use strict';
  const T = { name: 'Log of boring (Betime, RyobiG)', top: 95, bottom: 673, frame: 574.3, last: 670.4,
    cols: { water: [22, 84], n: [165, 212], elev: [255, 286], scale: [287, 302], sample: [300, 338], grade: [352, 374.5], desc: [394, 560] } };
  // Fixed labels of the form, used to find where and how large it is printed.
  const LABELS = { 'NORTHING:': [405.5, 51.3], 'EASTING:': [405.5, 62.8], 'CLIENT:': [29.5, 740.5], 'HOLE TYPE': [29.2, 678.2], 'SHEET NO.': [444.2, 794.2], 'FIELD TESTS': [33.1, 83], 'DRILLER/SUPERVISOR': [324.3, 769], 'LOCATION:': [28.3, 35.3] };
  const squash = s => String(s).toUpperCase().replace(/\s/g, '');
  const conf = i => i.c === undefined ? 100 : i.c, r2 = x => Math.round(x * 100) / 100;

  function isLog(items) { const t = items.filter(i => !i.r).map(i => squash(i.s)); return ['LOGOFBORING', 'NORTHING:', 'EASTING:'].every(k => t.includes(k)); }
  // Size and place of the form on the page: x = m * template + tx. Labels that do not fit are left out.
  function locate(items) {
    const at = []; Object.keys(LABELS).forEach(k => { const f = items.filter(i => !i.r && squash(i.s) === squash(k)); if (f.length === 1) at.push([LABELS[k], [f[0].x, f[0].y]]); });
    let best = null;
    at.forEach((a, i) => at.slice(i + 1).forEach(b => {
      const d = Math.hypot(b[0][0] - a[0][0], b[0][1] - a[0][1]); if (d < 250) return;
      const m = Math.hypot(b[1][0] - a[1][0], b[1][1] - a[1][1]) / d, tx = a[1][0] - m * a[0][0], ty = a[1][1] - m * a[0][1];
      const e = at.map(q => Math.hypot(q[1][0] - m * q[0][0] - tx, q[1][1] - m * q[0][1] - ty)), ok = e.filter(v => v < 2 * m).length, sum = e.reduce((s, v) => s + Math.min(v, 2 * m), 0);
      if (!best || ok > best.ok || (ok === best.ok && sum < best.sum)) best = { ok, sum, m, n: 0, tx, ty };
    }));
    return best && best.ok >= 5 ? best : null;
  }

  const gradeOf = s => { const t = squash(s); return /^(FILL|[A-Z]{1,2}\d?(\((VI|IV|V|I{1,3}|[A-E])\))?)$/.test(t) ? t : null; };
  // "12/300" is N = 12; "100/135" is 100 blows for 135 mm; "Rebound" is no penetration.
  function readN(s) {
    const t = squash(s); if (/^REBOUND$/.test(t)) return '100/0';
    const m = /^(\d{1,3})\/(\d{1,3})$/.exec(t); if (!m || Number(m[1]) > 100 || Number(m[2]) > 300) return null;
    return Number(m[2]) === 300 ? Number(m[1]) : Number(m[1]) + '/' + Number(m[2]);
  }
  const START = /^\W*((very|medium|extremely) )*(soft|firm|stiff|hard|loose|dense|strong|weak)\b/i, PIT = /^\W*(trial pit|hand auger|inspection pit)/i;

  function readPage(items, pageNo) {
    // A word of unknown characters only counts where a column's text starts; elsewhere it is hatching or a symbol.
    const START_X = [174.4, 264.8, 316.5, 362.4], ink = i => !/^[?\s]+$/.test(i.s) || START_X.some(x => Math.abs(i.x - x) < 1.5);
    const up = items.filter(i => !i.r && String(i.s).trim() && ink(i)), C = T.cols, box = a => PLReader.boxOf(a, pageNo);
    const p = { page: pageNo, form: 'LOB', head: {}, src: {}, conf: {}, issues: [] };
    const set = (k, v, i) => { p.head[k] = v; p.src[k] = box([i]); p.conf[k] = conf(i); };
    const head = (y, re) => up.find(i => i.x > 470 && i.x < 555 && Math.abs(i.y - y) < 4.5 && re.test(i.s.trim()));
    const id = head(37, /\d/); if (id) set('id', id.s.trim(), id);
    [['n', 51.2], ['e', 62.7], ['gl', 74]].forEach(([k, y]) => { const i = head(y, /^-?\d+(\.\d+)?\s*(mSHD|m)?$/i); if (i) set(k, parseFloat(i.s), i); });
    const sh = up.find(i => i.x > 455 && i.x < 540 && i.y > 797 && i.y < 818 && /^\d+\s*(\/|of)\s*\d+$/i.test(i.s.trim())), m = sh && sh.s.match(/\d+/g).map(Number);
    p.sheet = m ? m[0] : null; p.sheets = m ? m[1] : null;
    const col = k => up.filter(i => i.y > T.top && i.y < T.bottom && i.x >= C[k][0] && i.x < C[k][1]).sort((a, b) => a.y - b.y);
    p.scale = PLReader.fitScale(col('scale').filter(i => /^\d+$/.test(i.s.trim()) && i.w < 9).map(i => ({ d: Number(i.s), y: i.y })), { frame: T.frame, last: T.last });
    if (!p.scale) { p.issues.push({ text: 'the depth scale could not be read.' }); return p; }
    const { a, b } = p.scale, dep = y => (y - a) / b;
    p.from = p.scale.from; p.to = p.scale.to;
    // Daily water readings, first sheet only.
    const w = col('water'); p.water = w.filter(i => /^\d+\/\d+\/\d+$/.test(i.s.trim())).map(d => { const v = w.find(i => i.x > 58 && Math.abs(i.y - d.y) < 2 && /^-?\d+(\.\d+)?$/.test(i.s.trim())); return v && { date: d.s.trim(), v: Number(v.s), i: [d, v] }; }).filter(Boolean);
    // Boundaries: the form prints the reduced level and grade on the line; depth is worked out and checked against the scale.
    const grades = col('grade').map(i => ({ g: gradeOf(i.s) || gradeOf(i.s.trim().split(/\s+/)[0]), raw: i.s, y: i.y, conf: conf(i), src: box([i]), i }));
    p.bounds = col('elev').filter(i => /\d/.test(i.s) || i.s[0] === '?').map(i => {
      const rl = /^-?\d+\.\d+$/.test(i.s.trim()) ? Number(i.s) : null, g = grades.find(q => !q.used && Math.abs(q.y - i.y) < 2); if (g) g.used = true;
      return { base: rl !== null && typeof p.head.gl === 'number' ? r2(p.head.gl - rl) : null, pos: dep(i.y + 0.8), y: i.y + 0.8, rl, thick: null, conf: conf(i), src: box(g ? [i, g.i] : [i]), g: g || null };
    });
    p.openThick = null; p.grades = grades.filter(q => !q.used);
    // Tests: start depth above the name, end depth below it.
    const sm = col('sample').filter(i => i.x > 303), isDepth = i => /^\d+\.\d\d?$/.test(i.s.trim()), isTest = i => /^S[PT]{2}\d+$/i.test(i.s.trim());
    // The same test label is sometimes printed twice on one spot.
    p.tests = sm.filter(isTest).filter((i, k, all) => !all.slice(0, k).some(j => Math.abs(j.y - i.y) < 1 && j.s.replace(/\D/g, '') === i.s.replace(/\D/g, ''))).map(i => {
      let above = sm.filter(j => isDepth(j) && j.y < i.y && i.y - j.y < 8.5).pop(), below = sm.find(j => isDepth(j) && j.y > i.y && j.y - i.y < 8.5), top = above ? Number(above.s) : null, bottom = below ? Number(below.s) : null;
      if (top === null && bottom !== null && Math.abs(line(bottom) - i.y) < 3.5) top = bottom;            // no penetration: one depth only
      return { name: 'SPT' + i.s.replace(/\D/g, ''), top, bottom, y: i.y, dConf: Math.min(...[i, above, below].map(j => j ? conf(j) : 100)), src: box([i, above, below].filter(Boolean)) };
    });
    function line(d) { return a + b * d; }
    p.cored = sm.filter(i => /^CR\d+$/i.test(i.s.trim())).map(i => dep(i.y));
    // Whole numbers without a penetration in this column are core recovery (SCR %), not N.
    p.ns = col('n').filter(i => !/^\d+$/.test(i.s.trim())).map(i => ({ text: i.s.trim(), v: readN(i.s), y: i.y, conf: conf(i), src: box([i]) }));
    p.tests.forEach(t => {
      const c = p.ns.filter(x => !x.used && Math.abs(x.y - t.y - 2) < 6).sort((q, s) => Math.abs(q.y - t.y - 2) - Math.abs(s.y - t.y - 2))[0];
      if (c) { c.used = true; t.n = c.v; t.nText = c.text; t.conf = c.conf; t.nSrc = c.src; } else t.n = null;
      if (c && c.v === '100/0' && t.bottom === null) t.bottom = t.top;
    });
    p.orphans = p.ns.filter(x => !x.used).map(x => ({ depth: r2(dep(x.y - 4)), v: x.v, text: x.text, src: x.src }));
    sm.filter(i => i.s.includes('?')).forEach(i => p.issues.push({ text: 'unreadable sample or test entry near ' + dep(i.y).toFixed(1) + ' m (looks like "' + i.s + '").', src: box([i]) }));
    // Descriptions: strength or density wording, or a clear gap, starts the next layer.
    p.blocks = []; let prev = null, pit = false;
    for (const i of col('desc')) {
      const s = i.s.trim(), end = /(?:terminated|end of borehole)\s+at\s+([\d.]+)\s*m/i.exec(s);
      if (end) { p.end = Number(end[1]); p.src.end = box([i]); break; }
      if (prev === null || (START.test(s) && !pit)) p.blocks.push({ y: i.y, text: s }); else p.blocks[p.blocks.length - 1].text += ' ' + s;
      pit = PIT.test(s); prev = i.y;
    }
    return p;
  }
  // Grade implied by the description. Old Alluvium classes follow the wording used on these logs.
  function wording(d) {
    const t = d.toLowerCase().replace(/\s+/g, ' ');
    if (/\(made ground\)/.test(t)) return 'FILL';
    if (/bedok formation|old alluvium/.test(t)) { const hit = [['unweathered', 'O(A)'], ['partially weathered', 'O(B)'], ['distinctly weathered', 'O(C)'], ['destructured', 'O(D)'], ['residual', 'O(E)']].filter(x => t.includes(x[0])); return hit.length === 1 ? hit[0][1] : null; }
    if (/ to (completely|highly|moderately|slightly) weathered/.test(t)) return null;
    const hit = [['residual [', 'VI'], ['completely weathered', 'V'], ['highly weathered', 'IV'], ['moderately weathered', 'III'], ['slightly weathered', 'II']].filter(x => t.includes(x[0]));
    return hit.length === 1 ? '(' + hit[0][1] + ')' : null;
  }
  window.PLLob = { T, isLog, locate, readPage, readN, gradeOf, wording };
})();
