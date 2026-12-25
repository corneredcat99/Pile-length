/* Reads lettering that CAD drew as pen strokes instead of text.
   CAD draws a character the same way every time, so each shape is compared with a table of known shapes.
   A shape that is not in the table is returned as "?" and never guessed. */
(function () {
  'use strict';
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

  // Every short pen stroke on the page, in drawing order, in page units with the origin at the top left.
  async function strokesOf(page, lib) {
    const o = await page.getOperatorList(), O = lib.OPS, out = [], stack = [];
    let m = page.getViewport({ scale: 1 }).transform;
    o.fnArray.forEach((f, i) => {
      const a = o.argsArray[i];
      if (f === O.save) stack.push(m);
      else if (f === O.restore) m = stack.pop() || m;
      else if (f === O.transform) m = mul(m, a);
      else if (f === O.paintFormXObjectBegin) { stack.push(m); if (a[0]) m = mul(m, a[0]); }
      else if (f === O.paintFormXObjectEnd) m = stack.pop() || m;
      else if (f === O.constructPath && a[0] === O.stroke && a[1][0]) {
        const d = a[1][0]; let p = null;
        for (let k = 0; k < d.length;) {
          const c = d[k++];
          if (c === 0 || c === 1) { const x = d[k++], y = d[k++], q = [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; if (c === 0) { if (p) out.push(p); p = [q]; } else if (p) p.push(q); }
          else if (c === 2) { k += 6; p = null; } else if (c === 3) { k += 4; p = null; } else if (p) p.push(p[0].slice());
        }
        if (p) out.push(p);
      }
    });
    return out.filter(s => s.length > 1).map(pts => { const x = pts.map(p => p[0]), y = pts.map(p => p[1]); return { pts, x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) }; }).filter(s => s.x1 - s.x0 < 9 && s.y1 - s.y0 < 9);
  }
  // Strokes that overlap sideways and follow each other belong to one character.
  function glyphsOf(strokes) {
    const out = [];
    strokes.forEach(s => {
      let g = { s: [s], x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1 };
      for (let l = out[out.length - 1]; l && l.s.length < 6 && l.x1 >= g.x0 - 0.04 && l.x0 <= g.x1 + 0.04 && Math.max(l.y1, g.y1) - Math.min(l.y0, g.y0) < 9 && Math.max(l.x1, g.x1) - Math.min(l.x0, g.x0) < 9; l = out[out.length - 1]) {
        out.pop(); g = { s: l.s.concat(g.s), x0: Math.min(l.x0, g.x0), x1: Math.max(l.x1, g.x1), y0: Math.min(l.y0, g.y0), y1: Math.max(l.y1, g.y1) };
      }
      out.push(g);
    });
    return out;
  }
  // Shape of a character, free of its size and place: stroke lengths, then points on a 0 to 100 grid.
  function shape(g) {
    const w = g.x1 - g.x0, h = g.y1 - g.y0, fx = w < 0.05 ? 0 : 100 / w, fy = h < 0.05 ? 0 : 100 / h;
    return { key: g.s.map(s => s.pts.length).join('.'), p: g.s.flatMap(s => s.pts.flatMap(q => [Math.round((q[0] - g.x0) * fx), Math.round((q[1] - g.y0) * fy)])), r: h < 0.05 ? 99 : w / h };
  }
  // Known shapes: character, stroke lengths, then the points on a 0 to 50 grid. Taken from RyobiG logs (CAD "simplex" lettering).
  const TABLE = 'I2 (Z(( E3.2.2 (Z((Z((@G@(ZZZ 017 ;(4,,3(>(E,P4W;ZGZOWVPZEZ>V3O,G(;( T2.2 A(AZ((Z( S20 Z/S+H(:(/+(/(4,9/;7>LBSEWGZLZSSXHZ:Z/X(S e17 (>Z>Z7V/R,J(=(5,,3(>(E,P5W=ZJZRWZP R11.2 (Z((H(S+W-Z2Z7W;S>H@(@A@ZZ N4 (Z((ZZZ( L3 (((ZZZ P11 (Z((H(S+W-Z2Z9W>S@HB(B -2 ((Z( O21 ;(5+//+4(;(G+N/S5X;ZGZNXTSWNZGZ;W4T/N+G(;( D13 (Z((A(L+S/W4Z;ZGWNSSLXAZ(Z A3.2 (ZA(ZZ2JQJ C18 Z4W/P+J(<(6+//,4(;(G,N/S6X<ZJZPXWSZN a2.14 Z(ZZZ3R,J(=(5,,3(>(E,P5W=ZJZRWZP r2.5 (Z(((>/3;,H(Z( t5.2 ;(;QAXNZZZ(9T9 =2.2 ((Z((ZZZ i5.2 (+A-Z+A((+A9AZ n2.7 (Z(((76,?(M(V,Z7ZZ M5 (Z((AZZ(ZZ (10 Z(L+>0/6(>(D/L>RLWZZ )10 ((7+E0S6Z>ZDSLER7W(Z 14 (2</Z(ZZ /2 (ZZ( 43.2 J((JZJJ(JZ 315 /(W(A;L;S>W@ZGZLWSPXEZ:Z/X,U(Q 214 ,4,2/-3+:(H(P+S-W2W7S;LB(ZZZ s17 Z3V,H(:(-,(3-:6>MAVEZLZPVWHZ:Z-W(P d2.14 Z(ZZZ@R;J9=95;,@(G(L,S5X=ZJZRXZS /2 Z((Z g7.14 Z(ZNVURXJZ=Z5XZ/R+J(=(5+,/(7(;,B5G=JJJRGZB m2.7.7 (Z(((7/,4(:(?,A7AZA7H,M(S(X,Z7ZZ V3 ((AZZ( U10 (((L,S3X>ZEZPXWSZLZ( y2.5 ,(CJZ(CJ8X4Z(Z 623 V/S+G(?(4+,2(>(J,S4X?ZCZOXVSZLZJVBO>C;?;4>,B(J W5 ((5ZA(NZZ( c14 Z3R,J(=(5,,3(>(E,P5W=ZJZRWZP H2.2.2 (Z((Z(ZZ(@Z@ 517 S(/(,>/;:9E9P;W@ZGZLWSPXEZ:Z/X,U(Q ,8 Z1A9(1A(Z1ZAAR(Z h2.7 (Z(((B6;?9M9V;ZBZZ G20 Z4W/P+J(<(6+//,4(;(G,N/S6X<ZJZPXWSZNZGJG B10.10 (Z((H(S+W-Z2Z7W;S>H@(@H@SBWEZJZQWUSXHZ(Z F3.2 (Z((Z((@G@ 923 Z9V@OECG?G4E,@(9(7,/4+?(C(O+V/Z9ZEVQOXCZ;Z0X,S u7.2 (((L-W6ZDZMWZLZ(ZZ :5.5 A((,A/Z,A(AS(WAZZWAS 829 :(/+,/,4/97;E>P@WEZJZQWUSXHZ:Z/X,U(Q(J,E3@>>L;S9W4W/S+H(:( 73 ((Z(7Z b2.14 (Z(((@1;99E9N;V@ZGZLVSNXEZ9Z1X(S k2.2.2 (Z((V9(Q:GZZ Y3.2 ((A@Z(A@AZ %2.16.11 (ZZ(6(<-<29739.9(4(/++1(6(<+D-L-U+Z(OJJLGQGULZRZWXZSZNUJOJ f5.2 Z(N(A+;2;Z(9T9 K2.2.2 (Z((Z((J:>ZZ p2.14 (((Z(/1+9(E(N+V/Z7Z;VBNGEJ9J1G(B Z4 ((Z((ZZZ [4 Z((((ZZZ ]4 ((Z(ZZ(Z Q21.2 ;(5*//+3(:(E+K/O5T;VGVNTTOWKZEZ:W3T/N*G(;(DMWZ j5.5 J*R,Z*R(J*R5RSJX9Z(Z J10 Z(ZNUUPXFZ<Z2X-U(N(J G20 4(/,+2(9(F+M/T4W;ZGZNWSTXMZFZ9X2S,N(G(G9 017 (E+P2W>ZEZQWXPZEZ>X3Q,E(>(2,+3(>(E X2.2 (ZZ(((ZZ &34 Z>Z;X9U9S;P@KLFSAX<Z2Z-X+U(Q(L+G-E?;A9D4D/A+<(7+5/547;<BISNXSZXZZXZU Ø17.2 ;042,7(?(D,K4P;SGSOPVKZDZ?V7O2G0;0S(0Z X2.2 (ZZ(ZZ(( '.trim().split(' ').reduce((a, t, i) => { if (i % 2) a[a.length - 1].p = [...t].map(c => (c.charCodeAt(0) - 40) * 2); else a.push({ c: t[0], key: t.slice(1) }); return a; }, []);
  function letter(g) {
    const w = g.x1 - g.x0, h = g.y1 - g.y0, s = shape(g);
    if (w < 0.6 && h < 0.6) return '.';
    if (g.s.length === 1 && s.key === '2') { if (h < 0.05) return w < 4 ? '-' : '?'; if (w < 0.05) return h < 6 ? 'I' : '?'; }
    if (s.key === '8' && w < 0.8) return ',';
    let best = '?', d = 9;                                        // every point must fit; the closest shape wins
    TABLE.forEach(t => { if (t.key !== s.key || t.c === '-' || t.c === 'I') return; const e = t.p.reduce((m, v, i) => Math.max(m, Math.abs(v - s.p[i])), 0); if (e < d) { d = e; best = t.c; } });
    return best;
  }
  // Depth scale ticks: many equal level strokes in one column. They would otherwise stick to the numbers beside them.
  function dropTicks(st) {
    const n = new Map(), key = s => s.pts.length === 2 && s.y1 - s.y0 < 0.02 ? s.x0.toFixed(1) + ' ' + s.x1.toFixed(1) : '';
    st.forEach(s => { const k = key(s); if (k) n.set(k, (n.get(k) || 0) + 1); });
    return st.filter(s => { const k = key(s); return !(k && n.get(k) >= 15); });
  }
  const LOW = 'gyjpqQ,()[]/';
  // Text items like those of a normal PDF page. "?" stands for a character that is not in the table.
  function toItems(strokes) {
    const words = []; let w = null;
    glyphsOf(dropTicks(strokes)).forEach(g => {
      const c = letter(g), q = { c, x0: g.x0, x1: g.x1, y0: g.y0, y1: g.y1 }, l = w && w[w.length - 1];
      const tall = w ? Math.max(...w.map(k => k.y1 - k.y0), q.y1 - q.y0) : 0;
      if (w && q.x0 >= l.x0 && q.x0 - l.x1 < 1.35 * tall && Math.min(...w.map(k => k.y0)) - 0.6 * tall < q.y0 && Math.max(...w.map(k => k.y1)) + 0.6 * tall > q.y1 && Math.max(...w.map(k => k.y1), q.y1) - Math.min(...w.map(k => k.y0), q.y0) < 1.75 * tall) w.push(q);
      else words.push(w = [q]);
    });
    return words.filter(k => k.some(q => /[A-Za-z0-9]/.test(q.c) && !(k.length === 1 && q.c === 'I')) || k.length < 4 && k.every(q => q.c === "?" && q.y1 - q.y0 > 1.8 && q.y1 - q.y0 < 5)).map(k => {
      const cap = Math.max(...k.filter(q => /[A-Zbdfhklt0-9]/.test(q.c)).map(q => q.y1 - q.y0), 0) || 1.3 * Math.max(...k.map(q => q.y1 - q.y0)), rest = k.filter(q => !LOW.includes(q.c) && !'.-=:'.includes(q.c)), b = (rest.length ? rest : k).map(q => q.y1).sort((x, y) => x - y);
      let s = '';
      k.forEach((q, i) => {
        if (i && q.x0 - k[i - 1].x1 > 0.55 * cap) s += ' ';
        s += '0VWXZ'.includes(q.c) && q.y1 - q.y0 < 0.87 * cap ? (q.c === '0' ? 'o' : q.c.toLowerCase()) : q.c;
      });
      s = s.replace(/(?<=[a-z])I|(?<=[A-Z][a-z]?)I(?=[a-z])|\bI(?=[a-z])(?![nsft]\b)/g, 'l').replace(/lI(?=[a-z])/g, 'll');
      return { s, x: k[0].x0, y: b[b.length >> 1], w: k[k.length - 1].x1 - k[0].x0, h: cap, r: 0 };
    });
  }
  const read = async (page, lib) => toItems(await strokesOf(page, lib));
  window.PLStrokes = { read, strokesOf, glyphsOf, shape, letter, toItems };
})();
