/* Expense receipt reader.
   parse(text, {filename}) turns the text of a till receipt or supplier invoice into supplier, date, total, tax and a suggested category.
   It is pure and tested in Node (tests/expense-receipt.test.js), including on real OCR output with its mistakes.
   fromFile(file) gets that text in the browser: the text layer of a PDF (pdf.js, via turo-receipt.js) or OCR of a photo (tesseract.js,
   loaded from jsDelivr on first use). A photo is read on this device; nothing is uploaded to a reading service.
   Whatever is read is only a suggestion: the transaction stays "Pending review" until a person posts it. */
(function (root) {
  'use strict';
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const AMT = /(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?!\d)/g;
  const amounts = (s) => [...String(s).matchAll(AMT)].map((m) => Number(m[1].replace(/,/g, '') + '.' + m[2]));
  const lastAmount = (s) => { const a = amounts(s); return a.length ? a[a.length - 1] : null; };
  const TAXES = ['HST', 'GST', 'PST', 'QST', 'TPS', 'TVQ'];

  function validDate(y, m, d) { y = +y; m = +m; d = +d; return y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : ''; }
  function findDate(text, filename) {
    let m = /(20\d{2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})(?!\d)/.exec(text); let d = m && validDate(m[1], m[2], m[3]); if (d) return d;
    m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(20\d{2})/.exec(text); if (m && MONTHS[m[2].toLowerCase()]) { d = validDate(m[3], MONTHS[m[2].toLowerCase()], m[1]); if (d) return d; }
    m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})/.exec(text); if (m && MONTHS[m[1].toLowerCase()]) { d = validDate(m[3], MONTHS[m[1].toLowerCase()], m[2]); if (d) return d; }
    m = /(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})(?!\d)/.exec(text);        // day-first and month-first both exist: only trust it when one reading is impossible
    if (m) { const a = +m[1], b = +m[2]; if (a > 12 && b <= 12) return validDate(m[3], b, a); if (b > 12 && a <= 12) return validDate(m[3], a, b); }
    m = /(20\d{2})[-_]?(\d{2})[-_]?(\d{2})[-_ T]\d{4,6}/.exec(filename || '') || /(20\d{2})-(\d{2})-(\d{2})/.exec(filename || '');   // phone photos: 20261127_170719.jpg
    return (m && validDate(m[1], m[2], m[3])) || '';
  }

  const SKIP_TOP = /^(transaction|receipt|invoice|tax invoice|customer|copy|welcome|thank|duplicate|merchant|sales|order|print|page|date|time|store|tel|phone)\b/i;
  function findSupplier(lines) {
    for (const l of lines.slice(0, 9)) {
      const letters = (l.match(/[A-Za-z]/g) || []).length, digits = (l.match(/\d/g) || []).length;
      if (letters < 3 || digits > 3 || /[$@]/.test(l) || SKIP_TOP.test(l) || letters / l.replace(/\s/g, '').length < 0.75) continue;
      return l.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bLtd\b|\bInc\b/g, (s) => s + '.').replace(/\.\.$/, '.');
    }
    return '';
  }

  const CATEGORIES = [
    ['Fuel', 'Fuel', /\b(fuel|gasoline|diesel|petro|petrol|shell|esso|irving|ultramar|sunoco|husky|pioneer|co-?op gas|unleaded|litres?|bronze|regular)\b|\d[\d.]*\s*[lL]\s*@|@\s*\$?\s*\d\.\d{3}/i],
    ['Vehicle cleaning', 'Cleaning', /\b(car ?wash|detail(ing)?|vacuum|valet)\b/i],
    ['Vehicle maintenance', 'Maintenance', /\b(oil change|tires?|brakes?|repair|mechanic|garage|auto ?parts|canadian tire|napa|wiper|battery|alignment|service)\b/i],
    ['Vehicle insurance', 'Insurance', /\b(insurance|assurance|premium|policy)\b/i],
    ['Advertising', 'Advertising', /\b(advertis\w*|google ads|facebook ads|meta ads|promo)\b/i],
  ];

  /** Returns null when no total can be found. */
  function parse(text, opts = {}) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!lines.length) return null;
    const all = lines.join('\n'), warnings = [];

    let total = null, sub = null;
    for (const l of lines) {
      if (/sub\s*-?\s*total/i.test(l)) { const a = lastAmount(l); if (a !== null && sub === null) sub = a; continue; }
      if (/\btotal\b/i.test(l) && !/total\s+(savings|discount|points)|tax/i.test(l)) { const a = lastAmount(l); if (a !== null) total = a; }
    }
    if (total === null) for (const l of lines) if (/\b(amount|debit|credit|balance due|amt|visa|mastercard|interac)\b[^\d]{0,12}\$?\s*\d/i.test(l)) { const a = lastAmount(l); if (a !== null && a > 0) { total = a; break; } }
    if (total === null || !(total > 0)) return null;

    /* Tax: the amount printed beside HST/GST/PST/QST, one figure per tax so a summary line is not counted twice. If the amount is
       unreadable but the rate and "includes" are, compute it from the rate. */
    const found = {}, rates = {}, includes = /\bincludes?\b|\binclusive\b|\bincl\b/i.test(all);
    for (const l of lines) {
      const code = TAXES.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(l)); if (!code) continue;
      const rm = /(\d{1,2}(?:\.\d+)?)\s*%/.exec(l); if (rm && Number(rm[1]) > 0) rates[code] = Number(rm[1]);
      if (/registration|\bno\.?\s*\d|#\s*\d|\d{9}\s*rt/i.test(l) && !/%/.test(l)) continue;
      const a = amounts(l.replace(/\d{1,2}(?:\.\d+)?\s*%/g, ' ')); const v = a.length ? a[a.length - 1] : 0;
      if (v > 0) found[code] = Math.max(found[code] || 0, v);
    }
    const taxIncluded = sub !== null && Math.abs(sub - total) <= 0.01;
    for (const [code, rate] of Object.entries(rates)) {
      if (found[code] || !(includes || taxIncluded)) continue;
      const guess = r2((total * rate) / (100 + rate)); if (guess > 0 && guess < total) { found[code] = guess; warnings.push(`The ${code} amount was hard to read, so it was worked out from the ${rate}% rate.`); }
    }
    let tax = r2(Object.values(found).reduce((a, b) => a + b, 0));
    if (tax >= total || tax > total * 0.3) { tax = 0; warnings.push('The tax on this receipt could not be read reliably.'); }

    /* Net amount (before tax). A receipt either lists tax on top of the subtotal, or shows tax already inside the total. */
    let net, taxOnTop = false;
    if (tax > 0 && sub !== null && Math.abs(sub + tax - total) <= 0.02) { net = sub; taxOnTop = true; }
    else if (tax > 0) net = r2(total - tax);
    else net = total;
    const rate = tax > 0 ? r2((tax / net) * 100) : 0;

    const cat = CATEGORIES.find(([, , re]) => re.test(all)) || [null, 'Expense'];
    const inv = /(?:invoice\s*(?:number|no\.?|#)|receipt\s*(?:number|no\.?|#))\s*[:.]?\s*([A-Z0-9-]{4,})/i.exec(all);
    return { supplier: findSupplier(lines), date: findDate(all, opts.filename), total, subtotal: sub, tax, net, taxOnTop, taxRate: rate, taxCodes: Object.keys(found),
      account: cat[0], label: cat[1], invoiceNo: inv ? inv[1] : '', warnings, confident: tax === 0 ? sub === null || Math.abs(sub - total) <= 0.01 : true };
  }

  /** Fill a pending expense transaction. ctx: { accounts, taxCodes } so it only picks what the books actually have. */
  function applyTo(t, p, ctx = {}) {
    const accounts = (ctx.accounts || []).filter((a) => a.type === 'Expense'), codes = (ctx.taxCodes || []).filter((c) => c.active !== false);
    const account = (accounts.find((a) => a.name === p.account) || accounts.find((a) => a.name !== 'Turo platform fees') || accounts[0] || {}).name || '';
    let code = null;
    if (p.tax > 0) code = codes.find((c) => Math.abs(Number(c.rate) - p.taxRate) <= 0.6 && c.treatment === 'exclusive' && (c.appliesTo || []).includes('Expense'));
    const warnings = p.warnings.slice();
    let amount = p.net, taxCode = 'NO-TAX', taxMode = 'none', rate = 0;
    if (code) { taxCode = code.code; taxMode = 'exclusive'; rate = Number(code.rate); }
    else if (p.tax > 0) { amount = p.total; warnings.push(`Tax of ${p.tax.toFixed(2)} was found but matches none of your tax codes, so the full total is entered with no tax.`); }
    t.lineItems = [{ name: p.label, kind: 'expense', account, amount, taxCode, taxMode, rate }];
    if (p.date) t.date = p.date;
    if (p.supplier) t.supplier = p.supplier;
    t.desc = [p.supplier, p.label].filter(Boolean).join(' · ') || t.desc;
    if (p.invoiceNo) t.receiptNo = p.invoiceNo;
    t.receiptTotal = p.total;
    t.extracted = { at: new Date().toISOString(), via: p.via || '', confidence: p.ocrConfidence || null, warnings };
    return t;
  }

  /* ---------- Browser: PDF text layer, or OCR of a photo ---------- */
  const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/', LANG = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int';
  let loading = null, worker = null, idle = null;
  function loadTesseract() {
    if (root.Tesseract) return Promise.resolve(root.Tesseract);
    if (!loading) loading = new Promise((resolve, reject) => {
      const s = document.createElement('script'); s.src = TESS + 'tesseract.min.js';
      s.onload = () => resolve(root.Tesseract); s.onerror = () => { loading = null; reject(new Error('The photo reader did not load. Check your connection.')); };
      document.head.appendChild(s);
    });
    return loading;
  }
  async function getWorker() {
    clearTimeout(idle);
    if (!worker) { const T = await loadTesseract(); worker = await T.createWorker('eng', 1, { langPath: LANG, gzip: true }); }
    return worker;
  }
  const release = () => { clearTimeout(idle); idle = setTimeout(() => { if (worker) { worker.terminate(); worker = null; } }, 60000); };
  /* Phone photos are huge: shrink them (keeping the receipt's orientation), and boost contrast, which helps thermal paper. */
  async function prepare(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }), max = 3000, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.filter = 'grayscale(1) contrast(1.35)'; g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
    return c;
  }
  const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('The photo took too long to read.')), ms))]);
  async function ocr(file) {
    const w = await getWorker(), img = await prepare(file); let text = '', conf = 0;
    try {
      await w.setParameters({ tessedit_pageseg_mode: '4' });                                      // one column: the shape of a till receipt
      const a = (await within(w.recognize(img), 90000)).data; text = a.text; conf = a.confidence;
      const first = parse(text, { filename: file.name });
      if (!first || !first.confident || !first.date) {                                            // second look, a different layout guess, then read both together
        await w.setParameters({ tessedit_pageseg_mode: '3' });
        const b = (await within(w.recognize(img), 90000)).data; text += '\n' + b.text; conf = Math.max(conf, b.confidence);
      }
    } finally { release(); }
    return { text, conf };
  }
  /* OCR a photo with several layout guesses, one pass at a time, stopping at the first whose text `accept` likes (returns that pass's text alone). */
  async function photoText(file, accept) {
    const w = await getWorker(), img = await prepare(file); let text = '', conf = 0;
    try {
      for (const psm of ['4', '3', '6']) {
        await w.setParameters({ tessedit_pageseg_mode: psm });
        const a = (await within(w.recognize(img), 90000)).data; text = a.text; conf = a.confidence;
        if (!accept || accept(text)) break;
      }
    } finally { release(); }
    return { text, conf };
  }
  /** File -> parsed receipt (with .via), or null when nothing usable was found. Throws if a reader cannot load or the photo cannot be opened. */
  async function fromFile(file) {
    const name = file.name || '';
    if (/\.pdf$/i.test(name)) {
      const text = root.TuroReceipt ? await root.TuroReceipt.textFromPdf(file) : '';
      const p = parse(text, { filename: name }); if (p) p.via = 'pdf'; return p;
    }
    if (!/\.(jpe?g|png|webp)$/i.test(name)) return null;
    const { text, conf } = await ocr(file), p = parse(text, { filename: name });
    if (p) { p.via = 'photo'; p.ocrConfidence = Math.round(conf); }
    return p;
  }

  const api = { parse, applyTo, findDate, fromFile, photoText, release };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ExpenseReceipt = api;
})(typeof window !== 'undefined' ? window : globalThis);
