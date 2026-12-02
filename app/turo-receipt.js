/* Turo trip receipt reader.
   textFromPdf(file) pulls the text layer out of a PDF in the browser (pdf.js, loaded on first use).
   parse(text) turns a Turo "Trip Receipt" into the figures the review dialog uses. parse() is pure and tested in Node
   (tests/turo-receipt.test.js). Scanned images have no text layer, so they still need typing in. */
(function (root) {
  'use strict';
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const AMOUNT = /(-|−|–)?\s*\(?\s*(?:CA)?\$\s*([\d,]+\.\d{2})\)?\s*$/;
  const ONLY_AMOUNT = /^(-|−|–)?\s*\(?\s*(?:CA)?\$\s*[\d,]+\.\d{2}\)?$/;
  const TAX = /\b(HST|GST|PST|QST|TPS|TVQ|SALES TAX|HARMONIZED)\b/i;
  const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

  function money(s) {
    const m = AMOUNT.exec(s); if (!m) return null;
    const v = Number(m[2].replace(/,/g, ''));
    return (m[1] || /\(\s*(?:CA)?\$/.test(s)) ? -v : v;
  }
  /** "Fri, 27 Nov, 2026; 17:00 AST" / "Nov 27, 2026" / "27 NOV, 2026" -> "2026-11-27" */
  function isoDate(s) {
    let m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})/.exec(s || '');
    if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(s || '');
    if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    return '';
  }
  const isLabel = (s) => /^[A-Z0-9][A-Z0-9 +&/'’.,()-]{2,}$/.test(s) && /[A-Z]{3}/.test(s);

  /** Returns null when the text is not a Turo trip receipt. */
  function parse(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const all = lines.join('\n');
    if (!/trip receipt|reservation id/i.test(all) || !/you earned|trip total/i.test(all)) return null;

    const out = { reservationId: '', vehicle: '', guest: '', host: '', booked: '', tripStart: '', tripEnd: '',
      tripPrice: 0, salesDiscounts: 0, otherEarnings: 0, tripTotal: 0, fees: 0, feeTax: 0, hostEarnings: 0, items: [] };
    const idm = /reservation id\s*#?\s*(\d+)/i.exec(all); if (idm) out.reservationId = idm[1];
    const bm = /booked\s+(.+?)(?:\s+at\s+|$)/im.exec(all); if (bm) out.booked = isoDate(bm[1]);

    // Labelled amounts. A label's amount is on the same line, or on one of the next two lines when the PDF splits them.
    const entries = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (ONLY_AMOUNT.test(l)) continue;
      const v = money(l), label = v === null ? l : l.replace(AMOUNT, '').trim();
      if (!isLabel(label)) continue;
      if (v !== null) { entries.push({ label, amount: v, i }); continue; }
      for (let j = i + 1; j <= i + 2 && j < lines.length; j++) {
        if (ONLY_AMOUNT.test(lines[j])) { entries.push({ label, amount: money(lines[j]), i }); lines[j] = ''; break; }
        if (isLabel(lines[j])) break;
      }
    }
    const find = (re) => entries.find((e) => re.test(e.label));
    const trip = find(/^TRIP PRICE\b/), total = find(/^TRIP TOTAL\b/), earned = find(/^YOU EARNED\b|^TOTAL EARNINGS\b|^HOST EARNINGS\b/);
    if (!total && !earned) return null;
    out.tripPrice = trip ? Math.abs(trip.amount) : 0;
    out.tripTotal = total ? Math.abs(total.amount) : 0;
    out.hostEarnings = earned ? earned.amount : 0;

    const startI = trip ? trip.i : -1, totalI = total ? total.i : -1, earnedI = earned ? earned.i : Infinity;
    for (const e of entries) {
      if (e === trip || e === total || e === earned) continue;
      if (totalI >= 0 && e.i > startI && e.i < totalI) {                 // between trip price and trip total: guest charges
        if (e.amount < 0) out.salesDiscounts = r2(out.salesDiscounts - e.amount);
        else out.otherEarnings = r2(out.otherEarnings + e.amount);
        out.items.push({ label: e.label, amount: e.amount, section: 'trip' });
      } else if (e.i > totalI && e.i < earnedI) {                        // earnings section: Turo's deductions
        const amt = Math.abs(e.amount);
        if (TAX.test(e.label)) out.feeTax = r2(out.feeTax + amt); else out.fees = r2(out.fees + amt);
        out.items.push({ label: e.label, amount: -amt, section: 'earnings' });
      }
    }

    // Header details: vehicle, guest, trip dates.
    const at = (re) => lines.findIndex((l) => re.test(l));
    const g = at(/^GUEST\b/i);
    if (g >= 0) out.guest = lines[g].replace(/^GUEST\s*/i, '').trim() || (lines[g + 1] && !isLabel(lines[g + 1]) ? lines[g + 1] : '');
    const ts = at(/^TRIP START\b/i);
    if (ts >= 0) {
      const dates = lines.slice(ts, ts + 3).join(' ').match(/[A-Za-z]{3},?\s+\d{1,2}\s+[A-Za-z]{3},?\s+\d{4}|[A-Za-z]{3}\s+\d{1,2},?\s+\d{4}/g) || [];
      out.tripStart = isoDate(dates[0]); out.tripEnd = isoDate(dates[1] || dates[0]);
    }
    const bk = at(/^BOOKED\b|\bBOOKED\s+\d/i), rid = at(/reservation id/i);
    for (let i = Math.max(rid, 0) + 1; i < (ts >= 0 ? ts : lines.length) && i < rid + 6; i++) {
      const l = lines[i].replace(/\s*BOOKED .*$/i, '').trim();
      if (!l || i === bk && !l) continue;
      if (/\b(19|20)\d{2}\b/.test(l) && !/BOOKED/i.test(lines[i].slice(0, 6))) { out.vehicle = l; break; }
      if (!out.host) out.host = l;
    }
    return out;
  }

  /** Fill a pending Turo transaction from parsed figures (same field names the review dialog edits). */
  function applyTo(t, p) {
    const pick = ['tripPrice', 'salesDiscounts', 'otherEarnings', 'tripTotal', 'fees', 'feeTax', 'hostEarnings'];
    pick.forEach((k) => { t[k] = p[k] || 0; });
    if (p.reservationId) t.reference = p.reservationId;
    t.date = p.tripEnd || p.tripStart || p.booked || t.date;
    if (p.guest) t.guest = p.guest;
    if (p.vehicle) t.vehicle = p.vehicle;
    const span = p.tripStart && p.tripEnd ? ` · ${p.tripStart} to ${p.tripEnd}` : '';
    t.desc = `Turo trip${p.vehicle ? ' · ' + p.vehicle : ''}${p.guest ? ' · ' + p.guest : ''}${span}`;
    t.extracted = { at: new Date().toISOString(), items: p.items };
    return t;
  }

  /* ---------- Browser: PDF text layer ---------- */
  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/';
  let loading = null;
  function loadPdfJs() {
    if (root.pdfjsLib) return Promise.resolve(root.pdfjsLib);
    if (!loading) loading = new Promise((resolve, reject) => {
      const s = document.createElement('script'); s.src = PDFJS + 'pdf.min.js';
      s.onload = () => { root.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; resolve(root.pdfjsLib); };
      s.onerror = () => { loading = null; reject(new Error('The PDF reader did not load. Check your connection.')); };
      document.head.appendChild(s);
    });
    return loading;
  }
  /** Rebuild visual lines: group text items by their baseline, left to right. */
  function linesFromItems(items) {
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      let row = rows.find((r) => Math.abs(r.y - y) < 3);
      if (!row) { row = { y, parts: [] }; rows.push(row); }
      row.parts.push({ x, s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    return rows.map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(' ')).join('\n');
  }
  async function textFromPdf(file) {
    const lib = await loadPdfJs();
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pages = [];
    for (let n = 1; n <= Math.min(pdf.numPages, 10); n++) pages.push(linesFromItems((await (await pdf.getPage(n)).getTextContent()).items));
    return pages.join('\n');
  }
  /** File -> parsed receipt, or null (not a PDF, no text layer, or not a Turo receipt). Throws only if pdf.js cannot load. */
  async function fromFile(file) {
    if (!/\.pdf$/i.test(file.name || '')) return null;
    return parse(await textFromPdf(file));
  }

  const api = { parse, applyTo, isoDate, linesFromItems, fromFile, textFromPdf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TuroReceipt = api;
})(typeof window !== 'undefined' ? window : globalThis);
