/* Turns positioned text from a borehole log page into borehole data.
   Works the same for text taken from the PDF and for text found by OCR.
   Positions are in template units: page 595 wide, origin at the top left, y = text baseline. */
(function () {
  'use strict';
  // Contractor template: Ground Instrumentation & Engineering (GIE) gINT boring log.
  const GIE = {
    name: 'GIE boring log', width: 595, height: 842, bodyTop: 203.9, bodyBottom: 730,
    cols: { scale: [19.8, 40], elev: [40, 62.8], depth: [62.8, 84.6], sample: [109, 134], desc: [134, 271], n: [326, 368], grade: [396.4, 416] },
    head: { x: 440, idTop: 70, idBottom: 112, top: 108, bottom: 163 }, sheet: [500, 22, 578, 36]
  };
  const mid = i => i.x + i.w / 2, round2 = x => Math.round(x * 100) / 100, near = (a, b, t) => Math.abs(a - b) <= (t || 0.0151);
  const GRADES = ['FILL', 'S(VI)', 'S(V)', 'S(IV)', 'S(III)', 'S(II)', 'S(I)'];
  const LOSS = /^\W*(core\s+loss|no\s+recovery)\W*$/i;
  const num2 = s => /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;

  function linesOf(items, tol) {
    const out = [];
    items.slice().sort((a, b) => a.y - b.y).forEach(i => { const l = out[out.length - 1]; if (l && Math.abs(l.y - i.y) <= (tol || 3)) l.items.push(i); else out.push({ y: i.y, items: [i] }); });
    out.forEach(l => { l.items.sort((a, b) => a.x - b.x); l.text = l.items.map(i => i.s).join(' '); l.conf = Math.min(...l.items.map(i => i.c === undefined ? 100 : i.c)); });
    return out;
  }
  const boxOf = (items, page) => ({ page, x0: Math.min(...items.map(i => i.x)) - 2, x1: Math.max(...items.map(i => i.x + i.w)) + 2, y0: Math.min(...items.map(i => i.y - i.h)) - 2, y1: Math.max(...items.map(i => i.y)) + 3 });

  // Pairs two top-to-bottom lists in order, allowing gaps on either side. Labels of thin layers are
  // printed away from their line, so order matters more than exact position.
  function align(a, b, skip) {
    const n = a.length, m = b.length, D = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) if (i || j) D[i][j] = Math.min(i ? D[i - 1][j] + skip : Infinity, j ? D[i][j - 1] + skip : Infinity, i && j ? D[i - 1][j - 1] + Math.abs(a[i - 1] - b[j - 1]) : Infinity);
    const out = Array(n).fill(-1);
    for (let i = n, j = m; i && j;) { if (D[i][j] === D[i - 1][j - 1] + Math.abs(a[i - 1] - b[j - 1])) { out[--i] = --j; } else if (D[i][j] === D[i - 1][j] + skip) i--; else j--; }
    return out;
  }

  // Is this page a log this template can read?
  function isLog(items) { const t = items.map(i => i.s).join(' '); return /BORING\s*LOG/i.test(t) && /NORTHING/i.test(t) && /EASTING/i.test(t); }

  function readPage(items, pageNo, T) {
    T = T || GIE;
    const up = items.filter(i => !i.r && String(i.s).trim()), C = T.cols;
    const p = { page: pageNo, head: {}, src: {}, conf: {}, issues: [] };
    const set = (k, v, l) => { p.head[k] = v; p.src[k] = boxOf(l.items, pageNo); p.conf[k] = l.conf; };
    // Header
    const idLines = linesOf(up.filter(i => /[A-Za-z0-9]/.test(i.s) && i.h >= 5.5 && mid(i) > T.head.x + 3 && i.y > T.head.idTop && i.y < T.head.idBottom)).filter(l => !/BORING\s*LOG/i.test(l.text));
    if (idLines.length) set('id', idLines.map(l => l.text).join(' ').trim(), idLines[0]);
    linesOf(up.filter(i => i.x > T.head.x && i.y > T.head.top && i.y < T.head.bottom)).forEach(l => {
      let m;
      if ((m = /NORTHING\W*\s*(-?\d+\.\d+)/i.exec(l.text))) set('n', Number(m[1]), l);
      else if ((m = /EASTING\W*\s*(-?\d+\.\d+)/i.exec(l.text))) set('e', Number(m[1]), l);
      else if ((m = /ELEVATION\W*?\s*(-?\d+(?:\.\d+)?)\s*m/i.exec(l.text))) set('gl', Number(m[1]), l);
      else if (/dated/i.test(l.text) || /WL/i.test(l.text)) { m = /(-?\d+(?:\.\d+)?)\s*m\b/i.exec(l.text.replace(/^.*?WL\W*/i, '')); set('wt', m ? Number(m[1]) : '', l); p.head.wlText = l.text.replace(/^.*?WL\W*/i, ''); }
    });
    const sheet = linesOf(up.filter(i => i.x > T.sheet[0] && i.y > T.sheet[1] && i.y < T.sheet[3])).map(l => l.text).join(' ').match(/(\d+)\s*of\s*(\d+)/i);
    p.sheet = sheet ? Number(sheet[1]) : null; p.sheets = sheet ? Number(sheet[2]) : null;
    p.continued = up.some(i => i.y > T.bodyBottom && i.y < T.bodyBottom + 18 && /CONTINUED/i.test(i.s));
    // Body
    const col = (k, extra) => up.filter(i => i.y > T.bodyTop && i.y < T.bodyBottom + (extra || 0) && mid(i) > C[k][0] && mid(i) < C[k][1]).sort((a, b) => a.y - b.y);
    const sc = col('scale').map(i => ({ d: num2(i.s.trim()), y: i.y })).filter(i => Number.isInteger(i.d) && i.d >= 0);
    p.scale = fitScale(sc, { frame: 525, last: 728 });
    if (!p.scale) { p.issues.push({ text: 'the depth scale could not be read.' }); return p; }
    const dep = y => (y - p.scale.a) / p.scale.b;                        // scale numbers and boundary values share the same offset from their line
    const line = d => p.scale.a + p.scale.b * d;
    p.from = p.scale.from; p.to = p.scale.to;
    // Boundaries: base depth with its reduced level; thickness belongs to the boundary that follows it.
    const elev = col('elev').map(i => ({ v: num2(i.s.trim()), i })).filter(e => !Number.isNaN(e.v));
    p.bounds = []; let thick = null;
    const depths = col('depth'), isBase = i => !Number.isNaN(num2(i.s.replace(/\s/g, ''))), bases = depths.filter(isBase);
    const pair = new Map(); (bases.length === elev.length ? bases.map((x, i) => i) : align(bases.map(i => i.y), elev.map(e => e.i.y), 9)).forEach((j, k) => { if (j >= 0) pair.set(bases[k], elev[j]); });
    depths.forEach(i => {
      const s = i.s.replace(/\s/g, ''), t = /^[([{]?(\d+\.\d+)[)\]}]$|^[([{](\d+\.\d+)[)\]}]?$/.exec(s);
      if (t) { thick = { v: Number(t[1] || t[2]), i }; return; }
      const v = num2(s), e = pair.get(i);
      if (Number.isNaN(v)) return;
      p.bounds.push({ base: v, y: i.y, rl: e ? e.v : null, thick: thick ? thick.v : null, conf: Math.min(i.c === undefined ? 100 : i.c, e && e.i.c !== undefined ? e.i.c : 100), src: boxOf(e ? [i, e.i] : [i], pageNo) });
      if (e) e.used = true; thick = null;
    });
    elev.filter(e => !e.used).forEach(e => p.bounds.push({ base: null, y: e.i.y, rl: e.v, thick: null, conf: 0, src: boxOf([e.i], pageNo) }));
    p.bounds.sort((a, b) => a.y - b.y);
    p.openThick = thick ? thick.v : null;
    p.grades = col('grade').map(i => ({ g: gradeOf(i.s), raw: i.s, y: i.y, conf: i.c === undefined ? 100 : i.c, src: boxOf([i], pageNo) }));
    // Tests
    const sm = col('sample', 6);
    const isDepth = i => /^\d+\.\d\d$/.test(i.s.trim());
    p.tests = sm.filter(i => /^SPT\d+$/i.test(i.s.replace(/[\s*]/g, ''))).map(i => {
      const above = sm.filter(j => isDepth(j) && j.y < i.y && i.y - j.y < 9).pop(), below = sm.find(j => isDepth(j) && j.y > i.y && j.y - i.y < 9);
      return { name: i.s.replace(/\s/g, '').toUpperCase(), top: above ? Number(above.s) : null, bottom: below ? Number(below.s) : null, y: i.y, dConf: Math.min(...[i, above, below].map(j => j && j.c !== undefined ? j.c : 100)), src: boxOf([i, above, below].filter(Boolean), pageNo) };
    });
    // A test at the very top of a sheet has its start depth cut off; it starts at the sheet's first depth.
    p.tests.forEach(t => { if (t.top === null && t.y < T.bodyTop + 9 && (t.bottom === null || (t.bottom >= p.from && t.bottom - p.from < 0.46))) { t.top = p.from; t.topCut = true; } });
    p.cored = sm.filter(i => /^CR\d+$/i.test(i.s.replace(/\s/g, ''))).map(i => dep(i.y));
    p.ns = linesOf(col('n', 6)).map(l => { const v = readN(l.items.filter(i => !/^>+$/.test(i.s.trim())).map(i => i.s).join('')); return { text: l.text, v, y: l.y, conf: l.conf, src: boxOf(l.items, pageNo) }; 
    }).filter(x => /[\d?]/.test(x.text));
    // Ink that could not be read is reported, never dropped.
    [['depth', 'depth'], ['sample', 'sample or test']].forEach(([k, l]) => col(k, k === 'sample' ? 6 : 0).filter(i => i.s[0] === '?' && !/^\?CR/.test(i.s)).forEach(i => p.issues.push({ text: 'unreadable ' + l + ' entry near ' + round2(dep(i.y - (k === 'sample' ? 6 : 0))).toFixed(1) + ' m (looks like "' + i.s.slice(1) + '").', src: boxOf([i], pageNo) })));
    // N is printed about 3.7 below the line of its test depth.
    p.tests.forEach(t => {
      const y = t.top === null ? t.y - 6 : line(t.top) + 3.7, c = p.ns.filter(x => !x.used && Math.abs(x.y - y) < (t.top === null || t.topCut ? 9 : 5)).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0];
      if (c) { c.used = true; t.n = c.v; t.nText = c.text; t.conf = c.conf; t.nSrc = c.src; } else t.n = null;
    });
    p.orphans = p.ns.filter(x => !x.used).map(x => ({ depth: round2(dep(x.y - 3.7)), v: x.v, text: x.text, src: x.src }));
    // Descriptions: a wider line gap starts the next layer's text.
    p.blocks = []; let prev = null;
    linesOf(col('desc'), 2).forEach(l => {
      const end = /terminated\s+at\s+([\d.]+)\s*m/i.exec(l.text);
      if (end) { p.end = Number(end[1]); p.src.end = boxOf(l.items, pageNo); prev = null; return; }
      if (LOSS.test(l.text)) { p.blocks.push({ y: l.y, text: l.text, src: boxOf(l.items, pageNo) }); prev = null; return; }   // always a note of its own
      if (prev === null || l.y - prev > 9.4) p.blocks.push({ y: l.y, text: l.text }); else p.blocks[p.blocks.length - 1].text += ' ' + l.text;
      prev = l.y;
    });
    return p;
  }
  function gradeOf(s) {
    const t = String(s).toUpperCase().replace(/\s/g, '').replace(/[1L|!]/g, 'I').replace(/^FIII$|^FIII?$/, 'FILL').replace(/[\[{]/g, '(').replace(/[\]}]/g, ')');
    return GRADES.includes(t) ? t : /^F[IL]{2,3}$/.test(t) ? 'FILL' : null;
  }
  // "8" -> 8; "100/7cm" -> "100/70" (blows / mm), the form the calculation accepts.
  function readN(s) {
    const t = s.replace(/[\s>»]/g, ''); let m;
    if (/^\d{1,3}$/.test(t)) return Number(t) <= 100 ? Number(t) : null;
    if ((m = /^([1-9]\d{0,2})\/(\d{1,2}(?:\.\d+)?)cm$/i.exec(t)) && Number(m[1]) <= 100 && Number(m[2]) <= 45) return m[1] + '/' + Math.round(Number(m[2]) * 10);
    return null;
  }
  // Straight-line fit of printed scale numbers; numbers off the line are ignored.
  function fitScale(pts, form) {
    form = form || { frame: 525, last: 728 };
    let best = null;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      if (pts[j].d <= pts[i].d) continue;
      const b = (pts[j].y - pts[i].y) / (pts[j].d - pts[i].d), a = pts[i].y - b * pts[i].d;
      if (b < 15) continue;
      const ok = pts.filter(p => Math.abs(p.y - a - b * p.d) < 1.2);
      if (!best || ok.length > best.ok.length) best = { ok, b };
    }
    if (!best || best.ok.length < 4) return null;
    const o = best.ok, n = o.length, sx = o.reduce((s, p) => s + p.d, 0), sy = o.reduce((s, p) => s + p.y, 0), sxx = o.reduce((s, p) => s + p.d * p.d, 0), sxy = o.reduce((s, p) => s + p.d * p.y, 0);
    const b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n, per = Math.round(form.frame / b);
    // The page shows a whole number of metres and its last scale number sits at the bottom line.
    const to = Math.round((form.last - a) / b), from = to - per;
    return { a, b, from: Math.max(0, from), to, read: n, expected: per };
  }

  // Joins the pages of each borehole. Same ID with different coordinates stays separate.
  function group(pages) {
    const out = [];
    pages.forEach(p => {
      const last = out[out.length - 1], h = p.head;
      const spot = b => typeof h.e === 'number' && typeof h.n === 'number' && near(b.e, h.e) && near(b.n, h.n);   // same place, ID misread on one sheet
      const same = b => spot(b) || b.id === h.id && (h.e === undefined || b.e === undefined || near(b.e, h.e)) && (h.n === undefined || b.n === undefined || near(b.n, h.n));
      let g = out.find(b => same(b) && !(p.sheet && b.pages.some(q => q.sheet === p.sheet)));
      if (!g && !h.id && last && p.sheet > 1) g = last;
      if (!g) out.push(g = { id: h.id, e: h.e, n: h.n, pages: [] });
      g.pages.push(p);
    });
    return out.map(join);
  }
  function join(g) {
    const ps = g.pages.sort((a, b) => (a.sheet || 0) - (b.sheet || 0) || a.page - b.page);
    const b = { id: '', e: '', n: '', gl: '', wt: '', wts: '', end: null, strata: [], tests: [], src: {}, checks: [], notes: [], pages: ps.map(p => p.page) };
    const check = (key, text, src) => b.checks.push({ key, text, src: src || null, done: false });
    // Header values must agree on every sheet.
    [['id', 'Borehole ID'], ['n', 'Northing'], ['e', 'Easting'], ['gl', 'Ground RL'], ['wt', 'Water depth']].forEach(([k, l]) => {
      const seen = ps.filter(p => p.head[k] !== undefined && p.head[k] !== '');
      if (!seen.length) { check('head.' + k, l + ' was not found on the log.' + (k === 'wt' && ps[0].head.wlText ? ' The log says: ' + ps[0].head.wlText : ''), ps.map(p => p.src[k]).find(Boolean)); return; }
      const count = new Map(); seen.forEach(p => count.set(p.head[k], (count.get(p.head[k]) || 0) + 1));
      const v = k === 'wt' ? Math.min(...count.keys()) : [...count].sort((x, y) => y[1] - x[1])[0][0]; b[k] = v; if (k === 'wt' && count.size > 1) b.wts = [...count.keys()].map(x => x.toFixed(2)).join(', ');
      const from = seen.find(p => p.head[k] === v); b.src[k] = from.src[k];
      if (count.size > 1) check('head.' + k, l + ' differs between sheets: ' + [...count.keys()].join(', ') + '.' + (k === 'wt' ? ' The highest level is used, as recommended.' : ''), from.src[k]);
      else if (k === 'id' && !/^([A-Z]{1,4}[- ]?){1,3}\d+[A-Z]?$/i.test(v)) check('head.id', 'Borehole ID "' + v + '" looks unusual. Check it.', from.src[k]);
      else if (seen.every(p => p.conf[k] < 70)) check('head.' + k, l + ' was hard to read.', from.src[k]);
    });
    const water = ps.flatMap(p => (p.water || []).map(x => ({ x, p })));
    if (water.length) {                                   // several daily readings: the highest level is recommended, the engineer decides
      const top = water.reduce((x, y) => y.x.v < x.x.v ? y : x);
      b.wt = top.x.v; b.src.wt = boxOf(top.x.i, top.p.page); b.wts = water.map(q => q.x.v.toFixed(2) + ' on ' + q.x.date).join(', '); b.checks = b.checks.filter(c => c.key !== 'head.wt');
      check('head.wt', water.length > 1 ? 'Water depth: the highest of ' + water.length + ' recorded levels is used, ' + b.wt.toFixed(2) + ' m on ' + top.x.date + '. This is recommended.' + (b.wt <= 0 ? ' A reading at ground level can be drilling water; check it.' : '') : 'Water depth: one reading, ' + b.wts + '.', b.src.wt);
    }
    const total = Math.max(0, ...ps.map(p => p.sheets || 0)), have = new Set(ps.map(p => p.sheet));
    for (let s = 1; s <= total; s++) if (!have.has(s)) check('sheet.' + s, 'Sheet ' + s + ' of ' + total + ' is missing.');
    if (ps.some(p => p.sheet === null)) check('sheet', 'A sheet number could not be read. Check that the pages are in order.');
    const endPage = ps.find(p => p.end); if (endPage) { b.end = endPage.end; b.src.end = endPage.src.end; }
    // Strata
    let open = null, prevBase = 0; const losses = [];
    ps.forEach((p, pi) => {
      p.issues.forEach((t, j) => check('page.' + p.page + '.' + j, 'Sheet ' + (p.sheet || '?') + ': ' + t.text, t.src));
      if (!p.scale) return;
      if (p.scale.read < p.scale.expected - 2 && p.scale.read < 6) check('scale.' + p.page, 'Sheet ' + (p.sheet || '?') + ': few depth scale numbers were read.');
      const n = p.bounds.length, lastB = n ? p.bounds[n - 1] : null, stop = b.end !== null && b.end <= p.to + 0.01 ? b.end : p.to;
      const tail = !(lastB && lastB.base !== null && lastB.base >= stop - 0.02), segs = n + (tail ? 1 : 0);
      const yAt = d => p.scale.a + p.scale.b * d, tops = [], mids = [];
      for (let k = 0; k < segs; k++) { const y0 = k ? p.bounds[k - 1].y : yAt(p.from), y1 = p.bounds[k] ? p.bounds[k].y : yAt(stop); tops.push(y0 + (p.form === 'LOB' ? 7 : 8.7)); mids.push((y0 + y1) / 2 + 3.6); }
      const lob = p.form === 'LOB', gAt = lob ? [] : align(mids, p.grades.map(x => x.y), 14), found = p.grades.filter((x, j) => !gAt.includes(j));
      // Core run notes are not layer descriptions.
      let blocks = p.blocks.filter(x => !/^CR\s?\d+\b/.test(x.text));
      const cont = blocks.findIndex(x => /\(continued\)/i.test(x.text)); if (cont > 0) blocks = blocks.slice(cont);   // text above it has spilled over from the previous sheet
      const loss = blocks.filter(x => LOSS.test(x.text)); blocks = blocks.filter(x => !loss.includes(x));
      loss.forEach(x => losses.push({ d: (x.y - 8.7 - p.scale.a) / p.scale.b, key: p.page + '.' + Math.round(x.y), sheet: p.sheet, text: x.text.trim(), src: x.src || { page: p.page, x0: 134, x1: 271, y0: x.y - 9, y1: x.y + 4 } }));
      const tAt = blocks.length === segs ? blocks.map((x, j) => j) : align(tops, blocks.map(x => x.y), 25);
      found.forEach(x => check('grade.' + p.page + '.' + Math.round(x.y), 'Sheet ' + (p.sheet || '?') + ': grade ' + x.raw + ' near ' + ((x.y - 3.6 - p.scale.a) / p.scale.b).toFixed(1) + ' m has no layer of its own.', x.src));
      for (let k = 0; k < segs; k++) {
        const bd = p.bounds[k], g = lob ? bd && bd.g : p.grades[gAt[k]], text = tAt[k] >= 0 ? blocks[tAt[k]].text : '';
        const s = open || { grade: null, desc: '', bad: [], src: null, gradeSrc: null };
        if (g) {
          if (g.g === null) s.bad.push('Grade "' + g.raw + '" is not recognised.');
          else if (s.grade && s.grade !== g.g) s.bad.push('Grade changes from ' + s.grade + ' to ' + g.g + ' at a page break with no boundary printed.');
          else s.grade = g.g;
          if (!s.gradeSrc) s.gradeSrc = g.src;
          if (g.conf < 60) s.bad.push('Grade was hard to read.');
        }
        if (text && !s.desc) s.desc = text.replace(/\s+/g, ' ').trim();
        const th = bd ? bd.thick : p.openThick; if (th !== null && s.thick === undefined) s.thick = th;
        if (!bd) { open = s; continue; }
        open = null; s.top = prevBase; s.src = bd.src;
        if (!lob) splitLoss(b, s, bd, losses);
        if (lob) settleLob(s, bd); else settle(s, bd, b.gl);
        // Position on the page is an independent, coarse check of the printed depth.
        if (s.base !== null && n < 60 && !lob && Math.abs((bd.y - p.scale.a) / p.scale.b - s.base) > 0.6) s.bad.push('Printed depth does not agree with its position on the depth scale.');
        // The log of boring form repeats a layer that runs over a page break; it is still one layer.
        const up = b.strata[b.strata.length - 1], start = x => x.desc.replace(/\W/g, '').slice(0, 40);
        if (lob && pi && !k && up && s.base !== null && near(up.base, p.from) && up.grade === s.grade && start(up) === start(s)) { up.base = s.base; up.src = s.src; up.bad.push(...s.bad); up.verified = up.verified && s.verified; }
        else b.strata.push(s);
        if (s.base !== null) prevBase = s.base;
      }
    });
    if (open) {
      const last = b.end !== null && b.end > prevBase + 0.01 ? b.end : null;
      if (last !== null && !open.grade && last - prevBase < 0.151) prevBase = Math.max(prevBase, 0);   // a few cm below the last printed layer: reported below, not a layer
      else if (last !== null || open.grade) { open.top = prevBase; open.base = last; open.src = b.src.end || open.gradeSrc; open.bad.push(last === null ? 'Base of the last layer was not found.' : 'Base depth taken from the termination note.'); b.strata.push(open); if (last !== null) prevBase = last; }
    }
    losses.filter(x => !x.used).forEach(x => check('loss.' + x.key, 'Sheet ' + (x.sheet || '?') + ': ' + x.text.toLowerCase() + ' is noted near ' + x.d.toFixed(1) + ' m, but its depths could not be worked out. Decide how to treat it.', x.src));
    if (b.end === null) check('end', 'No termination depth was found.');
    else if (!near(prevBase, b.end, 0.151)) check('end', 'The last layer ends at ' + prevBase.toFixed(2) + ' m but the log says it terminated at ' + b.end + ' m.', b.src.end);
    else if (!near(prevBase, b.end)) b.notes.push('The last layer ends at ' + prevBase.toFixed(2) + ' m; the termination note says ' + b.end + ' m.');
    b.strata.forEach((s, i) => {
      if (s.loss) { check('lossrow.' + i, s.top.toFixed(2) + ' to ' + s.base.toFixed(2) + ' m: ' + s.desc.toLowerCase() + '. Its base is worked out from the base and thickness printed for the layer below. Choose how to treat it.', s.src); b.checks[b.checks.length - 1].loss = i; return; }
      if (!s.grade) s.bad.push('No grade is printed. Choose the grade.');

      if (s.base !== null && !(s.base > s.top)) s.bad.push('Depth does not increase.');
      const lob = ps[0].form === 'LOB', w = lob ? PLLob.wording(s.desc) : weathering(s.desc); if (s.grade && w && w !== s.grade && !(lob && w[0] === '(' && s.grade.endsWith(w))) s.bad.push('Grade is ' + s.grade + ' but the description suggests ' + (w[0] === '(' ? 'grade ' + w : w) + '.');
      [...new Set(s.bad)].forEach((t, j) => check('strata.' + i + '.' + j, (s.top === undefined ? '' : s.top.toFixed(2)) + ' to ' + (s.base === null ? '?' : s.base.toFixed(2)) + ' m: ' + t, /[Gg]rade/.test(t) ? s.gradeSrc || s.src : s.src));
    });
    // Tests
    const all = ps.flatMap(p => (p.tests || []).map(t => ({ no: Number(t.name.slice(3)), t })));
    all.forEach((x, i) => { if (x.no !== (i ? all[i - 1].no + 1 : 1)) check('order.' + i, 'Test numbers are not in sequence at ' + x.t.name + '. A test may be missing.', x.t.src); });
    ps.forEach(p => {
      (p.tests || []).forEach(t => {
        if (t.topCut) b.notes.push(t.name + ' starts at the top of its sheet; its depth is taken as ' + t.top.toFixed(2) + ' m.');
        const at = t.name + (t.top === null ? '' : ' at ' + t.top.toFixed(2) + ' m');
        const sc = p.scale; if (t.top !== null && !t.topCut && t.dConf < 100 && (t.dConf < 40 || Math.abs(t.y - 10.4 - sc.a - sc.b * t.top) > 14)) check('test.' + p.page + t.name + 'd', at + ': test depth was hard to read or does not fit its position.', t.src);
        if (t.top === null) check('test.' + p.page + t.name, t.name + ': test depth could not be read.', t.src);
        if (t.n === null) check('test.' + p.page + t.name + 'n', at + ': no readable N value' + (t.nText ? ' (read as "' + t.nText + '")' : '') + '.', t.nSrc || t.src);
        else if (t.conf < 60) check('test.' + p.page + t.name + 'c', at + ': N was hard to read (' + t.nText + ').', t.nSrc);
        if (t.top !== null && t.n !== null) {
          b.tests.push({ name: t.name, depth: t.top, n: t.n, src: t.nSrc, page: p.page });
          const pen = String(t.n).split('/')[1];
          if (pen && Number(String(t.n).split('/')[0]) < 50) check('test.' + p.page + t.name + 'r', at + ': N = ' + t.n + ' is too few blows for a test stopped short.', t.nSrc);
          if (p.form === 'LOB' && pen && Number(pen) && Number(String(t.n).split('/')[0]) < 100) check('test.' + p.page + t.name + 'q', at + ': N is printed as ' + t.nText + ', fewer than 100 blows and less than 300 mm.', t.nSrc);
          if (p.form === 'LOB' && t.bottom !== null && pen && t.bottom - t.top < Number(pen) / 1000 - 0.0101) check('test.' + p.page + t.name + 'p', at + ': the test is ' + (t.bottom - t.top).toFixed(2) + ' m long but N = ' + t.n + ' needs at least ' + pen + ' mm.', t.nSrc);
          if (t.bottom === null) check('test.' + p.page + t.name + 'b', at + ': end of test could not be read.', t.src);
          else if (t.bottom < t.top || (!pen && !near(t.bottom - t.top, 0.45, 0.02)) || (pen && t.bottom - t.top > 0.451)) check('test.' + p.page + t.name + 'l', at + ': test length ' + (t.bottom - t.top).toFixed(2) + ' m does not suit N = ' + t.n + '.', t.src);
        }
      });
      (p.orphans || []).forEach((o, i) => check('orphan.' + p.page + i, 'N value "' + o.text + '" near ' + o.depth.toFixed(1) + ' m has no matching test.', o.src));
    });
    b.tests.sort((x, y) => x.depth - y.depth);

    if (typeof b.wt === 'number' && b.end !== null && b.wt > b.end) check('head.wt2', 'Water depth is below the end of the borehole.', b.src.wt);
    const cr = ps.flatMap(p => p.cored || []); b.coredFrom = cr.length ? Math.min(...cr) : null;
    return b;
  }
  // Core loss has no base depth of its own: the layer below starts at its printed base less its printed thickness.
  // It is split out only where the log prints the note there and the reduced level confirms the base.
  function splitLoss(b, s, bd, losses) {
    if (bd.base === null || bd.rl === null || s.thick === undefined || typeof b.gl !== 'number' || !near(round2(b.gl - bd.rl), bd.base, 0.0201)) return;
    const from = round2(bd.base - s.thick); if (!(from > s.top + 0.0201)) return;
    const x = losses.find(q => !q.used && q.d > s.top - 0.7 && q.d < from + 0.7); if (!x) return;
    x.used = true; b.strata.push({ top: s.top, base: from, grade: null, desc: x.text, bad: [], loss: true, verified: true, src: x.src, gradeSrc: null }); s.top = from;
  }
  // Depth, thickness and reduced level are printed separately, so any one can be checked by the others.
  function settle(s, bd, gl) {
    s.base = bd.base; const byRl = bd.rl !== null && typeof gl === 'number' ? round2(gl - bd.rl) : null, byTh = s.thick !== undefined ? round2(s.top + s.thick) : null;
    if (s.base === null) {
      if (byRl !== null) { s.base = byRl; s.bad.push('Base depth could not be read; ' + byRl.toFixed(2) + ' m was worked out from the reduced level.'); } else s.bad.push('Base depth could not be read.');
      return;
    }
    const a = byRl === null ? null : near(byRl, s.base, 0.0201), c = byTh === null ? null : near(byTh, s.base, 0.0201);
    s.verified = a === true || c === true;
    if (a === false) s.bad.push('Depth ' + s.base.toFixed(2) + ' m does not agree with the printed reduced level (gives ' + byRl.toFixed(2) + ' m).');
    if (c === false) s.bad.push('Thickness printed as ' + s.thick.toFixed(2) + ' m, but the depths give ' + (s.base - s.top).toFixed(2) + ' m.');
    if (a === null && c === null) s.bad.push('Depth could not be cross-checked.');
  }
  // This form prints no base depth: it comes from the reduced level and must agree with the line's place on the depth scale.
  function settleLob(s, bd) {
    s.base = bd.base;
    if (s.base === null) { s.bad.push('Base depth could not be worked out; the line is near ' + bd.pos.toFixed(1) + ' m.'); return; }
    s.verified = Math.abs(bd.pos - s.base) < 0.08;
    if (!s.verified) s.bad.push('Reduced level ' + bd.rl.toFixed(2) + ' gives a base at ' + s.base.toFixed(2) + ' m, but the line is drawn at about ' + bd.pos.toFixed(2) + ' m.');
  }
  function weathering(d) {
    let m = /S\s?\((VI|V|IV|III|II|I)\)/.exec(d); if (m) return 'S(' + m[1] + ')';
    const t = d.toLowerCase(); if (/ to (completely|highly|moderately|slightly) weathered/.test(t)) return null;
    const hit = [['residual soil', 'S(VI)'], ['completely weathered', 'S(V)'], ['highly weathered', 'S(IV)'], ['moderately weathered', 'S(III)'], ['slightly weathered', 'S(II)'], ['made ground', 'FILL'], ['(fill)', 'FILL']].filter(x => t.includes(x[0]));
    return hit.length === 1 ? hit[0][1] : null;
  }

  // Splits strata at test depths and gives each part an N value.
  // mode 'down': N applies from its test down to the next test (as in the workbook). 'lower': the lower of the tests above and below.
  function toRows(b, mode) {
    const blows = n => Number(String(n).split('/')[0]);
    // The first 150 mm of a test is seating, so a test starting just above a boundary measures the layer below it.
    const tests = b.tests.map(t => { const s = b.strata.find(x => x.base !== null && x.base > t.depth && x.base - t.depth <= 0.1501); return Object.assign({ at: s ? s.base : t.depth }, t); });
    const rows = [];
    b.strata.forEach((s, si) => {
      if (s.base === null) { rows.push({ top: s.top, depth: '', grade: s.grade || '', n: '', desc: s.desc, why: 'Base depth missing.', si }); return; }
      if (s.loss) { rows.push({ top: s.top, depth: s.base, grade: '', n: '', desc: s.desc, why: s.desc + ': choose how to treat it above.', loss: true, si }); return; }
      const cuts = [s.top, ...tests.map(t => t.at).filter(d => d > s.top + 0.001 && d < s.base - 0.001), s.base].filter((d, i, a) => i === 0 || d > a[i - 1]);
      const inside = tests.some(t => t.at >= s.top - 0.001 && t.at < s.base - 0.001);
      const rock = /^[A-Z]{1,2}\((III|II|I)\)$/.test(s.grade || '');
      for (let i = 1; i < cuts.length; i++) {
        const above = tests.filter(t => t.at <= cuts[i - 1] + 0.001).pop(), below = tests.find(t => t.at > cuts[i - 1] + 0.001);
        const r = { top: cuts[i - 1], depth: cuts[i], grade: s.grade || '', desc: s.desc, si };
        if (s.grade === 'FILL' && !inside) { r.n = 0; r.why = 'No test in the fill; N set to 0.'; }
        else if (rock && !inside) { r.n = 'R'; r.why = 'Rock with no test.'; }
        else if (above) {
          r.n = above.n; r.test = above; r.why = above.name + ' at ' + above.depth.toFixed(2) + ' m';
          if (above.at < s.top - 0.001) { const from = b.strata.find(x => x.base !== null && above.at >= x.top - 0.001 && above.at < x.base - 0.001); if (from && from.grade !== s.grade) { r.why += ', in ' + from.grade; r.carried = true; } }
          if (mode === 'lower' && below && blows(below.n) < blows(above.n)) { r.n = below.n; r.test = below; r.why = below.name + ' at ' + below.depth.toFixed(2) + ' m (lower than ' + above.name + ')'; r.carried = false; }
        } else if (below) { r.n = below.n; r.test = below; r.why = 'No test above; ' + below.name + ' at ' + below.depth.toFixed(2) + ' m'; r.guess = true; }
        else { r.n = ''; r.why = 'No SPT in this borehole.'; r.guess = true; }
        rows.push(r);
      }
    });
    // Neighbouring parts with the same grade, layer and N are one row.
    return rows.filter(r => { const q = rows[rows.indexOf(r) + 1]; if (q && q.si === r.si && q.n === r.n && q.grade === r.grade && q.test === r.test && !!q.guess === !!r.guess && r.depth !== '') { q.top = r.top; return false; } return true; });
  }

  // Forms this reader knows, by the words printed on the page.
  const formOf = items => isLog(items) ? 'GIE' : PLLob.isLog(items) ? 'LOB' : null;
  const readAny = (items, pageNo) => PLLob.isLog(items) ? PLLob.readPage(items, pageNo) : readPage(items, pageNo);
  window.PLReader = { TEMPLATE: GIE, GRADES, isLog, formOf, boxOf, readPage: readAny, group, toRows, gradeOf, readN, fitScale };
})();
