/* OCR for scanned log pages: finds the form on the page, straightens it to the template,
   then reads each column on its own with only the characters that column can hold. */
(function () {
  'use strict';
  const Z = 5;                                       // pixels per template unit when reading (about 360 dpi)
  // Printed labels used to locate the form: text, left edge, baseline (template units).
  const ANCHORS = [['NORTHING:', 456.5, 114.8], ['EASTING:', 456.5, 129], ['ELEVATION:', 456.5, 143], ['CLIENT:', 25.4, 57.9], ['LOCATION:', 25.4, 72.1], ['BOREHOLE', 25.4, 143.1], ['FLUSHING', 238.1, 114.8], ['CHECKED', 238.1, 157.3], ['CALIBRATION', 238.1, 72.1], ['LEGEND:', 150.2, 752.6], ['REMARKS:', 150.2, 738.3], ['Pressuremeter', 171.6, 764.7], ['Permeability', 171.6, 793], ['Undisturbed', 286.3, 0], ['Attempted', 427.9, 756.3], ['Piston', 427.9, 780.3], ['Mazier', 286.3, 800.7], ['Ground', 24.7, 809.5], ['Description', 182.4, 187]].filter(a => a[2]);
  const COLS = {
    scale: ['0123456789', 28.5, 37.6], elev: ['0123456789.-', 41, 62], depth: ['0123456789.()', 63.6, 84], sample: ['0123456789.SPTCRUDMZWB*', 114.2, 133],
    n: ['0123456789/cm>.', 343.5, 367.7], grade: ['FILS(V)', 397.5, 415.9], desc: ['', 134.2, 270.6]
  };
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };
  async function words(worker, img, psm, chars, rect) {
    await worker.setParameters({ tessedit_pageseg_mode: String(psm), tessedit_char_whitelist: chars || '', user_defined_dpi: '300' });
    const r = await worker.recognize(img, rect ? { rectangle: rect } : {}, { blocks: true, text: false });
    return (r.data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words.map(w => ({ s: w.text, c: w.confidence, b: w.bbox, base: l.baseline })))));
  }
  // Best straight-line map (scale, rotation, shift) from template to image, ignoring labels that do not fit.
  function locate(ws, width) {
    const pts = [];
    ANCHORS.forEach(a => ws.filter(w => w.s.replace(/[^A-Za-z]/g, '').toUpperCase() === a[0].replace(/[^A-Za-z]/g, '').toUpperCase()).forEach(w => pts.push({ a, x: a[1], y: a[2], u: w.b.x0, v: w.b.y1 })));
    let best = null;
    for (let i = 0; i < pts.length; i++) for (let j = 0; j < pts.length; j++) {
      const p = pts[i], q = pts[j], dx = q.x - p.x, dy = q.y - p.y, L = dx * dx + dy * dy; if (L < 40000) continue;
      const du = q.u - p.u, dv = q.v - p.v, m = (du * dx + dv * dy) / L, n = (dv * dx - du * dy) / L;
      if (Math.abs(n / m) > 0.12 || m < width / 900 || m > width / 400) continue;
      const f = { m, n, tx: p.u - m * p.x + n * p.y, ty: p.v - n * p.x - m * p.y };
      const ok = pts.filter(t => Math.hypot(f.m * t.x - f.n * t.y + f.tx - t.u, f.n * t.x + f.m * t.y + f.ty - t.v) < 3 * m);
      if (!best || ok.length > best.ok.length) best = { f, ok };
    }
    if (!best || new Set(best.ok.map(t => t.a[0])).size < 5) return null;
    // Least squares on the labels that agree.
    const o = best.ok, k = o.length, s = f => o.reduce((t, p) => t + f(p), 0) / k, mx = s(p => p.x), my = s(p => p.y), mu = s(p => p.u), mv = s(p => p.v);
    const L = o.reduce((t, p) => t + (p.x - mx) ** 2 + (p.y - my) ** 2, 0);
    const m = o.reduce((t, p) => t + (p.x - mx) * (p.u - mu) + (p.y - my) * (p.v - mv), 0) / L, n = o.reduce((t, p) => t + (p.x - mx) * (p.v - mv) - (p.y - my) * (p.u - mu), 0) / L;
    return { m, n, tx: mu - m * mx + n * my, ty: mv - n * mx - m * my, labels: k };
  }
  // Ruled lines of the form (template units), used to finish the alignment.
  const RULES = { v: [19.88, 39.56, 62.31, 84.94, 101.94, 113.19, 133.19, 368.31, 382.5, 396.94, 416.56, 439.38, 572.56], h: [33.81, 104.6, 161.25, 203.97, 728.4, 742.53, 813.35] };
  // M maps template units to image pixels: u = a x + c y + e, v = b x + d y + f.
  function straighten(img, M) {
    const c = canvas(595 * Z, 842 * Z), g = c.getContext('2d', { willReadFrequently: true }), D = M.a * M.d - M.b * M.c;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
    g.setTransform(Z * M.d / D, -Z * M.b / D, -Z * M.c / D, Z * M.a / D, Z * (M.c * M.f - M.d * M.e) / D, Z * (M.b * M.e - M.a * M.f) / D);
    g.drawImage(img, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0);
    return c;
  }
  // Finds each ruled line in short pieces near where it should be, then fits the remaining tilt, shift and stretch.
  function refine(page, M) {
    const W = page.width, H = page.height, d = page.getContext('2d').getImageData(0, 0, W, H).data, dark = (x, y) => d[(y * W + x) * 4] < 150, R = 5 * Z, seg = 26 * Z, px = [], py = [];
    const seek = (centre, from, at) => { let best = 0, pos = 0, k = 0; for (let o = -R; o <= R; o++) { let n = 0; for (let t = 0; t < seg; t += 2) if (at(centre + o, from + t)) n++; if (n > best) { best = n; pos = o; k = 1; } else if (n === best) { pos += o; k++; } } return best > seg / 2 * 0.6 ? (centre + pos / k) / Z : null; };
    RULES.v.forEach(x => { for (let y = 208; y < 700; y += 41) { const q = seek(Math.round(x * Z), y * Z, (a, b) => dark(a, b)); if (q !== null) px.push({ x, y: y + 13, q: q - x }); } });
    RULES.h.forEach(y => { for (const x of y > 105 && y < 200 ? [446, 480, 520, 545] : [30, 90, 200, 300, 445, 480, 520, 545]) { const q = seek(Math.round(y * Z), x * Z, (a, b) => dark(b, a)); if (q !== null) py.push({ x: x + 13, y, q: q - y }); } });
    const fx = plane(px), fy = plane(py);
    if (!fx || !fy) return null;
    // Corrected template -> old template -> image
    const a = 1 + fx[1], c = fx[2], e = fx[0], b = fy[1], g = 1 + fy[2], f = fy[0];
    return { a: M.a * a + M.c * b, c: M.a * c + M.c * g, e: M.a * e + M.c * f + M.e, b: M.b * a + M.d * b, d: M.b * c + M.d * g, f: M.b * e + M.d * f + M.f, lines: px.length + py.length, left: Math.max(fx.err, fy.err) };
  }
  // Least squares q = k0 + k1 x + k2 y, dropping the worst points until the rest agree.
  function plane(p) {
    p = p.slice();
    while (p.length >= 8) {
      const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]; p.forEach(t => { const r = [1, t.x, t.y, t.q]; for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) A[i][j] += r[i] * r[j]; });
      for (let i = 0; i < 3; i++) { let m = i; for (let j = i + 1; j < 3; j++) if (Math.abs(A[j][i]) > Math.abs(A[m][i])) m = j; [A[i], A[m]] = [A[m], A[i]]; if (Math.abs(A[i][i]) < 1e-9) return null; for (let j = 0; j < 3; j++) if (j !== i) { const f = A[j][i] / A[i][i]; for (let k = i; k < 4; k++) A[j][k] -= f * A[i][k]; } }
      const k = [0, 1, 2].map(i => A[i][3] / A[i][i]), e = p.map(t => Math.abs(k[0] + k[1] * t.x + k[2] * t.y - t.q)), worst = Math.max(...e);
      if (worst < 0.6) { k.err = worst; return k; }
      const lim = Math.max(0.6, worst * 0.6); p = p.filter((t, i) => e[i] < lim);
    }
    return null;
  }
  // Copies part of the page and wipes ruled lines that would be read as characters.
  function clean(src, x0, y0, x1, y1, lines) {
    const w = Math.round((x1 - x0) * Z), h = Math.round((y1 - y0) * Z), pad = 20, c = canvas(w + 2 * pad, h + 2 * pad), g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    const im = src.getContext('2d').getImageData(Math.round(x0 * Z), Math.round(y0 * Z), w, h), d = im.data, dark = (x, y) => d[(y * w + x) * 4] < 150;
    for (let i = 0; i < d.length; i += 4) { const v = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = v; }
    if (lines) {
      const wipe = [];
      for (let y = 0; y < h; y++) { let n = 0, most = 0; for (let x = 0; x < w; x++) { if (dark(x, y)) { n++; if (n > most) most = n; } else n = 0; } if (most > w * 0.5) wipe.push(y); }
      wipe.forEach(y => { for (let t = Math.max(0, y - 1); t <= Math.min(h - 1, y + 1); t++) for (let x = 0; x < w; x++) { const i = (t * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; } });
      for (const from of [0, w - 1]) for (let k = 0; k < 8; k++) { const x = from ? w - 1 - k : k; let n = 0; for (let y = 0; y < h; y++) if (dark(x, y)) n++; if (n > h * 0.4) for (let y = 0; y < h; y++) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; } }
    }
    g.putImageData(im, pad, pad);
    return { c, x: x0 - pad / Z, y: y0 - pad / Z };
  }
  // What a finished value in each column looks like.
  const FORM = { scale: /^\d{1,3}$/, elev: /^-?\d{1,3}\.\d\d$/, depth: /^(\d{1,3}\.\d\d|\(\d{1,3}\.\d\d\))$/, sample: /^(\d{1,3}\.\d\d|(SPT|CR)\d{1,3}|[A-Z]{2,3}\*?\d{1,3})$/, n: /^(\d{1,3}|(>>)?[1-9]\d{0,2}\/\d{1,2}(\.\d+)?cm)$/ };
  function tidy(key, s) {
    s = s.replace(/\s/g, '');
    if (key === 'elev' || key === 'depth') s = s.replace(/^\.+(?=\()/, '').replace(/\.$/, '');
    if (key === 'sample') s = s.replace(/^5PT/, 'SPT').replace(/^SP(?=\d)/, 'SPT');
    if (key === 'n') s = s.replace(/c$/, 'cm').replace(/^>(?=\d)/, '>>');
    return s;
  }
  // Rows of ink in a column, so that a value the OCR skips is still noticed.
  function bands(part) {
    const { c } = part, w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data, out = []; let from = -1;
    for (let y = 0; y <= h; y++) {
      let n = 0; if (y < h) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4] < 140) n++;
      if (n > 1 && from < 0) from = y; else if (n <= 1 && from >= 0) { if (y - from >= 2.6 * Z) out.push([from, y]); from = -1; }
    }
    return out;
  }
  function cut(part, y0, y1, zoom) {
    const m = 1.2 * Z, h = y1 - y0 + 2 * m, c = canvas(part.c.width * zoom + 40, h * zoom + 40), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
    g.drawImage(part.c, 0, y0 - m, part.c.width, h, 20, 20, part.c.width * zoom, h * zoom); return c;
  }
  function inkBox(c, y0, y1) {
    const w = c.width, d = c.getContext('2d').getImageData(0, y0, w, y1 - y0).data; let a = w, b = 0, t = y1 - y0, u = 0;
    for (let y = 0; y < y1 - y0; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4] < 140) { a = Math.min(a, x); b = Math.max(b, x); t = Math.min(t, y); u = Math.max(u, y); }
    return b > a ? { x: a, y: y0 + t, w: b - a + 1, h: u - t + 1 } : null;
  }
  // Grades: compare the cell with each possible grade drawn in the same type.
  const GW = 84, GH = 30; let drawn = null;
  function shape(c, b) { const o = canvas(GW, GH), g = o.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, GW, GH); g.imageSmoothingQuality = 'high'; g.drawImage(c, b.x, b.y, b.w, b.h, 0, 0, GW, GH); const d = g.getImageData(0, 0, GW, GH).data, v = []; for (let i = 0; i < d.length; i += 4) v.push(255 - d[i]); const m = v.reduce((s, x) => s + x, 0) / v.length, k = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0)) || 1; return { v: v.map(x => (x - m) / k), ratio: b.w / b.h }; }
  function matchGrade(c, y0, y1) {
    if (!drawn) drawn = PLReader.GRADES.map(s => { const o = canvas(200, 70), g = o.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, 200, 70); g.fillStyle = '#000'; g.font = 6 * Z + 'px Arial, Helvetica, sans-serif'; g.fillText(s, 10, 45); return Object.assign({ s }, shape(o, inkBox(o, 0, 70))); });
    const b = inkBox(c, y0, y1); if (!b) return null;
    const me = shape(c, b), r = drawn.map(t => ({ s: t.s, k: t.v.reduce((q, x, i) => q + x * me.v[i], 0) - Math.abs(Math.log(t.ratio / me.ratio)) })).sort((p, q) => q.k - p.k);
    return { s: r[0].s, score: r[0].k, lead: r[0].k - r[1].k, b };
  }
  let pen = null;
  function textWidth(s) { if (!pen) { pen = canvas(10, 10).getContext('2d'); pen.font = '60px Arial, Helvetica, sans-serif'; } const m = pen.measureText(s); return (m.actualBoundingBoxRight + m.actualBoundingBoxLeft) / 10; }
  // Reads a column twice: as a whole, then row by row at a larger size. Both must agree to be trusted.
  async function readColumn(worker, key, part) {
    const chars = COLS[key][0], first = await words(worker, part.c, 6, chars), out = [];
    for (const [y0, y1] of bands(part)) {
      const b = inkBox(part.c, y0, y1); if (!b) continue;
      const ws = first.filter(w => { const m = (w.b.y0 + w.b.y1) / 2; return m > y0 - 3 && m < y1 + 3; }).sort((p, q) => p.b.x0 - q.b.x0);
      let s1 = tidy(key, ws.map(w => w.s).join('')), c1 = ws.length ? Math.min(...ws.map(w => w.c)) : 0, s, c;
      const item = (s, c) => out.push({ s, c, r: 0, x: part.x + b.x / Z, y: part.y + (b.y + b.h) / Z, w: b.w / Z, h: b.h / Z });
      if (key === 'grade') {
        const g = matchGrade(part.c, y0, y1), o = PLReader.gradeOf(s1);
        if (!g || g.score < 0.45) { item(o && c1 > 80 ? o : '?', o ? 40 : 0); continue; }
        item(g.s, g.lead > 0.12 || (o === g.s && c1 > 60) ? 90 : 40); continue;
      }
      const ok1 = FORM[key].test(s1);
      if (ok1 && c1 >= 90 && key !== 'n' && Math.abs(b.w / Z - textWidth(s1)) <= 1.7) { item(s1, c1); continue; }
      // In the sample column a row is either a depth or a sample name, never a mix.
      const only = key !== 'sample' ? chars : /\./.test(s1) ? '0123456789.' : chars;
      const w2 = await words(worker, cut(part, y0, y1, 1.7), 7, only), s2 = tidy(key, w2.map(w => w.s).join('')), c2 = w2.length ? Math.min(...w2.map(w => w.c)) : 0, ok2 = FORM[key].test(s2);
      if (ok1 && ok2) { if (s1 === s2) { s = s1; c = Math.max(c1, c2, 75); } else { s = c2 > c1 ? s2 : s1; c = 30; } }
      else if (ok1 || ok2) { s = ok1 ? s1 : s2; c = Math.min(ok1 ? c1 : c2, 65); }
      else {
        const p = [s2, s1].find(x => /^\(?-?\d{3,5}\)?$/.test(x));            // a lost decimal point: always two decimals in these columns
        if (p && key !== 'n') { s = p.replace(/(\d\d)(\)?)$/, '.$1$2'); c = 30; } else { s = key === 'n' && />/.test(s1 + s2) && !/\d/.test(s1 + s2) ? '>>' : '?' + (s2 || s1); c = 0; }
      }
      if (/^>>\d/.test(s)) s = s.slice(2);
      // A lost or extra character shows up as ink that is too wide or too narrow for the text.
      if (s[0] !== '?' && key !== 'scale' && Math.abs(b.w / Z - textWidth(s)) > 1.7) c = Math.min(c, 20);
      item(s, c);
    }
    return out;
  }
  const toItems = (ws, part, drop) => ws.map(w => ({ s: w.s, x: part.x + w.b.x0 / Z, y: part.y + w.b.y1 / Z - (drop || 0), w: (w.b.x1 - w.b.x0) / Z, h: (w.b.y1 - w.b.y0) / Z, c: w.c, r: 0 }));

  async function readImage(img, onStep, slot) {
    const worker = await PLVendor.getOcr(slot);
    if (onStep) onStep('finding the form');
    // A first pass at moderate size is enough to find the labels.
    const k = Math.min(1, 1400 / img.width), small = canvas(img.width * k, img.height * k); small.getContext('2d').drawImage(img, 0, 0, small.width, small.height);
    // The header usually has enough labels; the whole page is searched only if it does not.
    let M = null, page = null, seen = false;
    for (const part of [0.25, 1]) {
      const strip = canvas(small.width, small.height * part); strip.getContext('2d').drawImage(small, 0, 0);
      const f = locate(await words(worker, strip, 11, ''), small.width); if (!f) continue;
      seen = true; M = { a: f.m / k, b: f.n / k, c: -f.n / k, d: f.m / k, e: f.tx / k, f: f.ty / k }; page = straighten(img, M);
      for (let t = 0; t < 2 && M; t++) { const q = refine(page, M); if (q) { M = q; page = straighten(img, M); } else if (!t) M = null; }
      if (M && M.lines >= 100) break; M = null;
    }
    if (!M) return { items: null, reason: seen ? 'The form was found but its ruled lines could not be followed.' : 'The log form was not recognised on this page.' };
    const items = [];
    const add = (ws, part, drop) => items.push(...toItems(ws, part, drop));
    if (onStep) onStep('reading the header');
    let part = clean(page, 440, 58, 577, 163, true); add(await words(worker, part.c, 6, ''), part);
    // Coordinates and ground level have no other check on the page, so each value is read a second time on its own.
    for (const [label, y] of [['NORTHING:', 114.8], ['EASTING:', 129], ['ELEVATION:', 143]]) {
      const cell = clean(page, 505, y - 8.5, 572, y + 3.5, true), w2 = await words(worker, cut(cell, 0, cell.c.height, 1.5), 7, '0123456789.-mSHD '), v2 = /-?\d+\.\d+/.exec(w2.map(w => w.s).join(''));
      const row = items.filter(i => i.x > 441 && Math.abs(i.y - y) < 4), v1 = /-?\d+\.\d+/.exec(row.filter(i => i.x > 500).map(i => i.s).join(''));
      row.forEach(i => items.splice(items.indexOf(i), 1));
      const v = v1 && v2 ? (v1[0] === v2[0] ? [v1[0], 95] : [v1[0], 30]) : v1 || v2 ? [(v1 || v2)[0], 50] : null;
      if (v) items.push({ s: label, x: 456.5, y, w: 45, h: 6, c: 99, r: 0 }, { s: v[0] + ' m', x: 507.4, y, w: 50, h: 6, c: v[1], r: 0 });
    }
    part = clean(page, 500, 21, 580, 36, false); add(await words(worker, part.c, 7, ''), part);
    part = clean(page, 22, 731, 120, 742, false); add(await words(worker, part.c, 7, ''), part);
    for (const key of Object.keys(COLS)) {
      if (onStep) onStep('reading ' + key);
      const [, x0, x1] = COLS[key]; part = clean(page, x0, 204.2, x1, key === 'sample' || key === 'n' ? 733 : 729.5, true);
      if (FORM[key] || key === 'grade') items.push(...await readColumn(worker, key, part)); else add(await words(worker, part.c, 6, COLS[key][0]), part);
    }
    return { items, map: M, page };
  }
  window.PLOcr = { readImage, locate, straighten, clean, words, COLS };
})();
