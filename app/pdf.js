'use strict';
/* Tiny dependency-free PDF writer for text reports (Letter, Helvetica). Exposes window.TBPdf.report(opts) -> Uint8Array. */
(function () {
  const W = 612, H = 792, M = 50, LH = 15;
  const WIN = { '—': 0x97, '–': 0x96, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '€': 0x80 };
  const bytes = (s) => { const o = []; for (const ch of String(s)) { const c = ch.codePointAt(0); o.push(WIN[ch] || (c < 256 ? c : 63)); } return o; };
  const esc = (s) => bytes(s).map((c) => (c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c < 32 || c > 126 ? '\\' + c.toString(8).padStart(3, '0') : String.fromCharCode(c))).join('');
  // Helvetica widths (1/1000 em): digits and most symbols exact, letters approximated.
  const cw = (ch, bold) => {
    let w = /\d/.test(ch) ? 556 : ' ,.:;/'.includes(ch) ? 278 : '-()'.includes(ch) ? 333 : ch === '$' ? 556 : ch === '%' ? 889 : /[A-Z]/.test(ch) ? 680 : /[mw]/.test(ch) ? 800 : /[ijl']/.test(ch) ? 240 : 540;
    return bold && !/[\d,.]/.test(ch) ? w * 1.06 : w;
  };
  const width = (s, size, bold) => [...String(s)].reduce((a, ch) => a + cw(ch, bold), 0) * size / 1000;
  const fit = (s, size, bold, max) => {
    s = String(s); if (width(s, size, bold) <= max) return s;
    while (s.length > 1 && width(s + '...', size, bold) > max) s = s.slice(0, -1);
    return s + '...';
  };

  function report({ title, business, period, rows, cols, footer }) {
    const pages = [[]];
    let y = H - M;
    const cur = () => pages[pages.length - 1];
    const text = (x, yy, s, size, bold, align) => {
      const xx = align === 'r' ? x - width(s, size, bold) : align === 'c' ? x - width(s, size, bold) / 2 : x;
      cur().push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${xx.toFixed(2)} ${yy.toFixed(2)} Td (${esc(s)}) Tj ET`);
    };
    const rule = (x1, x2, yy, wd) => cur().push(`${wd || 0.6} w ${x1} ${yy.toFixed(2)} m ${x2} ${yy.toFixed(2)} l S`);
    const right = W - M, n = cols.length;
    const colX = cols.map((_, i) => right - (n - 1 - i) * 95);
    const labelMax = (colX[0] - 90) - M;
    const head = () => {
      y = H - M;
      text(W / 2, y, business, 14, true, 'c'); y -= 18;
      text(W / 2, y, title, 12, true, 'c'); y -= 15;
      text(W / 2, y, period, 10, false, 'c'); y -= 24;
      cols.forEach((c, i) => text(colX[i], y, c, 9, true, 'r'));
      rule(M, right, y - 5, 0.8); y -= 20;
    };
    head();
    for (const r of rows) {
      if (y < M + 30) { pages.push([]); head(); }
      const bold = r.kind !== 'account', x = M + (r.lvl || 0) * 14 + (r.kind === 'account' && !r.lvl ? 12 : 0);
      if (r.kind === 'total' || r.kind === 'subtotal') rule(colX[0] - 60 > M ? colX[0] - 70 : M, right, y + LH - 4, r.kind === 'total' ? 0.9 : 0.4);
      text(x, y, fit(r.label, 10, bold, labelMax - (x - M)), 10, bold);
      r.vals.forEach((v, i) => { if (v !== '' && v != null) text(colX[i], y, v, 10, bold, 'r'); });
      y -= LH;
    }
    const total = pages.length;
    pages.forEach((p, i) => { pages.cur = p; p.push(`BT /F1 8 Tf ${M} 28 Td (${esc(footer)}) Tj ET`); const t = `${i + 1}/${total}`; p.push(`BT /F1 8 Tf ${(right - width(t, 8)).toFixed(2)} 28 Td (${t}) Tj ET`); });
    // assemble objects
    const objs = [];
    const add = (s) => { objs.push(s); return objs.length; };
    add('<< /Type /Catalog /Pages 2 0 R >>');
    add('PAGES');
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const kids = [];
    pages.forEach((p) => {
      const body = p.join('\n');
      const c = add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`));
    });
    objs[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] >>`;
    let out = '%PDF-1.4\n'; const off = [];
    objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    // all content is ASCII (non-ASCII is octal-escaped), so char codes == bytes
    return Uint8Array.from(out, (ch) => ch.charCodeAt(0));
  }
  window.TBPdf = { report, width };
})();
