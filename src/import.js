/* Reads design inputs from the existing Excel workbook, inside the browser.
   Only cell values are read. Macros are never opened or run. */
(function (root) {
  'use strict';
  const MAX_PART = 80 * 1024 * 1024;

  async function inflate(bytes) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const parts = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_PART) { reader.cancel(); throw new Error('A part of this workbook is too large to read.'); }
      parts.push(value);
    }
    const out = new Uint8Array(size); let p = 0;
    parts.forEach(x => { out.set(x, p); p += x.length; });
    return out;
  }
  function openZip(buffer) {
    const b = new Uint8Array(buffer), v = new DataView(buffer), files = new Map();
    let e = b.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This is not an .xlsx or .xlsm workbook.');
    let p = v.getUint32(e + 16, true);
    for (let i = v.getUint16(e + 10, true); i > 0; i--) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('The workbook file is damaged.');
      const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
      files.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)), { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
      p += 46 + nl + xl + cl;
    }
    return async name => {
      const f = files.get(name);
      if (!f) return null;
      const s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = b.subarray(s, s + f.size);
      return new TextDecoder().decode(f.method === 0 ? raw : await inflate(raw));
    };
  }
  const tags = (n, t) => Array.from(n.getElementsByTagNameNS('*', t));
  function colName(i) { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; }
  function colIndex(s) { let n = 0; for (const c of s) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; }

  async function openWorkbook(buffer) {
    const read = openZip(buffer), xml = async n => { const t = await read(n); return t === null ? null : new DOMParser().parseFromString(t, 'application/xml'); };
    const wb = await xml('xl/workbook.xml'), rels = await xml('xl/_rels/workbook.xml.rels');
    if (!wb || !rels) throw new Error('This is not an Excel workbook.');
    const target = {}; tags(rels, 'Relationship').forEach(r => { target[r.getAttribute('Id')] = r.getAttribute('Target'); });
    const sst = await xml('xl/sharedStrings.xml');
    const strings = sst ? tags(sst, 'si').map(si => tags(si, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('')) : [];
    const sheets = {};
    tags(wb, 'sheet').forEach(s => { sheets[s.getAttribute('name')] = target[s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')]; });
    return {
      names: Object.keys(sheets),
      async sheet(name) {
        if (!sheets[name]) return null;
        const t = sheets[name], doc = await xml(t[0] === '/' ? t.slice(1) : 'xl/' + t), cells = {};
        let maxRow = 0, maxCol = 0;
        tags(doc, 'c').forEach(c => {
          const type = c.getAttribute('t'), node = tags(c, type === 'inlineStr' ? 't' : 'v')[0];
          if (!node) return;
          let val = node.textContent;
          if (type === 's') val = strings[Number(val)];
          else if (type === 'e') return;
          else if (type !== 'str' && type !== 'inlineStr') val = Number(val);
          if (val === '') return;
          const ref = c.getAttribute('r'), m = /^([A-Z]+)(\d+)$/.exec(ref);
          cells[ref] = val; maxRow = Math.max(maxRow, Number(m[2])); maxCol = Math.max(maxCol, colIndex(m[1]));
        });
        const at = (c, r) => { const v = cells[(typeof c === 'number' ? colName(c) : c) + r]; return v === undefined ? '' : v; };
        return { at, maxRow, maxCol, find(text) { const k = Object.keys(cells).find(x => String(cells[x]).trim() === text); if (!k) return null; const m = /^([A-Z]+)(\d+)$/.exec(k); return { col: colIndex(m[1]), row: Number(m[2]) }; } };
      }
    };
  }

  // Excel stores 1.1 as 1.1000000000000001; keep what the user typed.
  const tidy = v => typeof v === 'number' ? Number(v.toPrecision(12)) : v;
  const text = v => String(v).trim();
  function gradeList(s) {
    return text(s).replace(/\s+with\s+SPT.*$/i, '').split(/\s+or\s+|,/i).map(x => x.trim()).filter(Boolean).join(', ');
  }

  async function importWorkbook(buffer) {
    const wb = await openWorkbook(buffer), notes = [], P = root.PL.newProject();
    const get = async n => { const s = await wb.sheet(n); if (!s) throw new Error('Sheet "' + n + '" was not found. This importer expects the BP Design Rev31 layout.'); return s; };
    const hub = await get('Design Hub'), setup = await get('Borehole Setup'), logs = await get('Borehole Layers'), prm = await get('PrmtSet');
    const beside = (sheet, label, target, key, optional) => {
      const p = sheet.find(label), v = p ? sheet.at(p.col + 1, p.row) : '';
      if (v === '') { if (!optional) notes.push('"' + label + '" was not found; the default is kept.'); return; }
      target[key] = tidy(v);
    };

    P.activeSet = text(hub.at('C', 3)) || P.activeSet;
    [['NSF mobilisation', 'nsfMob'], ['DA1-1 base factor', 'gb1'], ['DA1-1 shaft factor', 'gs1'], ['DA1-1 compression model factor', 'mfC1'], ['DA1-1 tension shaft factor', 'gt1'], ['DA1-1 tension model factor', 'mfT1'], ['DA1-2 base factor', 'gb2'], ['DA1-2 shaft factor', 'gs2'], ['DA1-2 compression model factor', 'mfC2'], ['DA1-2 tension shaft factor', 'gt2'], ['DA1-2 tension model factor', 'mfT2'], ['Shaft-only factor', 'fsShaft']].forEach(([l, k]) => beside(hub, l, P.factors, k));
    beside(hub, 'Compression utilisation limit', P.targets, 'c1'); P.targets.c2 = P.targets.c1;
    beside(hub, 'Shaft utilisation limit', P.targets, 'shaft');
    beside(hub, 'Tension utilisation limit', P.targets, 't1'); P.targets.t2 = P.targets.t1;
    beside(hub, 'Search increment (m)', P.search, 'step');
    beside(hub, 'Minimum length (m)', P.search, 'min');
    beside(hub, 'Minimum rock penetration (m)', P.checks, 'minRock');
    beside(hub, 'Founding stratum', P.checks, 'founding');
    beside(hub, 'Minimum rock socket (x diameter)', P.checks, 'socketMult');
    beside(hub, 'Qualifying rock grades', P.checks, 'rockGrade');
    const sw = {}; beside(hub, 'Rock socket check', sw, 'v'); P.checks.socketOn = sw.v !== 'Off';

    // Parameter rules
    const rh = prm.find('Set ID');
    if (rh) {
      const heads = {}; for (let c = rh.col; c < rh.col + 14; c++) heads[text(prm.at(c, rh.row))] = c;
      const rules = [];
      for (let r = rh.row + 1; prm.at(rh.col, r) !== ''; r++) {
        const g = h => heads[h] === undefined ? '' : tidy(prm.at(heads[h], r));
        rules.push({ set: text(g('Set ID')), grades: gradeList(g('Grade')), nMin: g('N min (inclusive)'), nMax: g('N max (exclusive)'), material: text(g('Material')), competent: text(g('Competent rock')) === 'Yes', sm: text(g('Shaft method')), sc: g('Shaft coeff.'), sl: g('fs limit (kPa)'), bm: text(g('Base method')), bc: g('Base coeff.'), bl: g('qb limit (kPa)'), rN: g('R reference N') });
      }
      if (rules.length) P.rules = rules;
    } else notes.push('Design parameter sets were not found; the defaults are kept.');

    // Stress classes
    const ch = prm.find('Demand mode'), std = hub.find('Stress band (MPa)');
    if (ch) {
      const list = [];
      for (let r = ch.row + 1; prm.at(ch.col - 1, r) !== ''; r++) {
        const code = text(prm.at(ch.col - 1, r)), mode = text(prm.at(ch.col, r));
        const stress = mode === 'Hub' && std ? hub.at(std.col + 1, std.row) : prm.at(ch.col + 1, r);
        if (stress !== '') list.push({ code, stress: tidy(stress) });
      }
      if (list.length) P.classes = list;
    }

    // Boreholes
    const bh = setup.find('Borehole ID');
    if (!bh) throw new Error('The borehole table was not found on "Borehole Setup".');
    const byId = {};
    for (let r = bh.row + 1; setup.at(bh.col, r) !== ''; r++) {
      const b = root.PL.newBorehole(text(setup.at(bh.col, r)));
      b.gl = tidy(setup.at(bh.col + 1, r)); b.cut = tidy(setup.at(bh.col + 2, r)); b.wt = tidy(setup.at(bh.col + 3, r));
      if (!P.info.site) { P.info.site = text(setup.at(bh.col + 4, r)); P.info.job = text(setup.at(bh.col + 5, r)); P.info.designer = text(setup.at(bh.col + 6, r)); }
      byId[b.id] = b; P.boreholes.push(b);
    }
    for (let c = 0; c <= logs.maxCol; c += 6) {
      const b = byId[text(logs.at(c, 5))];
      if (!b) continue;
      b.start = tidy(logs.at(c, 11)) || 0;
      for (let r = 12; r <= 56 && logs.at(c, r) !== ''; r++)
        b.layers.push({ depth: tidy(logs.at(c, r)), n: tidy(logs.at(c + 1, r)), grade: text(logs.at(c + 2, r)), desc: text(logs.at(c + 3, r)), nsf: text(logs.at(c + 4, r)).toLowerCase() === 'yes' });
    }

    // Group factors, then pile types
    const factors = {}, gh = hub.find('Shaft factor');
    if (gh) for (let r = gh.row + 1; hub.at(gh.col - 1, r) !== ''; r++) factors[text(hub.at(gh.col - 1, r)).toUpperCase()] = tidy(hub.at(gh.col, r));
    const ph = hub.find('Pile case ID'), loadsMode = text(hub.at('C', 10)) === 'Specified loads';
    if (!ph) throw new Error('The pile type table was not found on "Design Hub".');
    for (let r = ph.row + 1; hub.at(ph.col, r) !== ''; r++) {
      const v = k => tidy(hub.at(ph.col + k, r)), p = root.PL.newPile(text(v(0)));
      p.use = text(hub.at(ph.col - 1, r)).toUpperCase() === 'Y';
      p.fck = v(2); p.wl = v(4); p.c1 = v(5); p.c2 = v(6); p.t1 = v(7) || ''; p.t2 = v(8) || ''; p.col = v(10); p.fel = v(11);
      try {
        const d = root.PL.parseId(p.id);
        if (d.group && factors[d.group] !== undefined) p.shaftFactor = factors[d.group];
        if (loadsMode && d.cls === 'STD') p.mode = 'loads';
        else if (p.use) {
          const q = root.PL.resolvePile(P, p);
          if (q.wl !== p.wl || q.c1 !== p.c1 || q.c2 !== p.c2) { p.mode = 'loads'; notes.push(p.id + ': loads in the workbook differ from its stress class, so they were imported as entered loads.'); }
        }
      } catch (e) { notes.push(p.id + ': ' + e.message); }
      P.piles.push(p);
    }
    root.PL.upgradeDriven(null, P);
    notes.push('The workbook\'s 40 m limit on total length was not imported. The search runs to ' + P.search.extra + ' m below borehole termination.');
    if (P.boreholes.some(b => b.layers.some(l => l.nsf))) { const m = PL.nsfMissing(P); notes.push('NSF uses Beta by soil: Fill 0.35, F1 0.35, F2 0.25, M 0.22. The workbook uses 0.25 for every soil.' + (m.length ? ' NSF layers in ' + m.join(', ') + ' have no Beta, so add it under Project > Negative skin friction before using the results.' : '')); }
    return { project: P, notes };
  }
  root.PLImport = { openWorkbook, importWorkbook };
})(window);
