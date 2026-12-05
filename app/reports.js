/* Turobook reporting engine — pure functions over journals/accounts/transactions. Tested in Node. */
(function (root) {
  'use strict';
  const L = (typeof require !== 'undefined' && typeof module !== 'undefined') ? require('./ledger.js') : root.Ledger;
  const r2 = L.r2;
  const inR = (d, from, to) => (!from || d >= from) && (!to || d <= to);
  const sec = (label) => ({ kind: 'section', label });
  const acc = (a, amount) => ({ kind: 'account', label: a.name, amount, drill: { type: 'account', key: a.name } });
  const sub = (label, amount, kind) => ({ kind: kind || 'subtotal', label, amount });
  const CUR_A = /cash|bank|receivable|inventory|prepaid|undeposited|recoverable/i, CUR_L = /payable|credit card|line of credit|tax|hst|gst|payroll|loan due/i;
  const CARD = /credit card|line of credit|\bvisa\b|mastercard|\bamex\b/i, PAYROLL_L = /payroll|\bcpp\b|\bei payable|income tax payable|federal|provincial|withholding|deductions payable/i;
  const sumOf = (list, bal) => r2(list.reduce((s, a) => s + (bal.get(a.name) || 0), 0));

  /** Balance sheet as of `to` (cumulative). Net income is rolled into equity. */
  function balanceSheet(journals, accounts, to) {
    const bal = L.accountBalances(journals, accounts, null, to), of = (t) => accounts.filter((a) => a.type === t), rows = [];
    const group = (title, list) => { rows.push(sec(title)); list.forEach((a) => rows.push(acc(a, bal.get(a.name) || 0))); rows.push(sub('Total ' + title, sumOf(list, bal))); };
    const A = of('Asset'), Li = of('Liability'), E = of('Equity');
    rows.push(sec('Assets')); group('Current Assets', A.filter((a) => CUR_A.test(a.name))); group('Non-current Assets', A.filter((a) => !CUR_A.test(a.name)));
    const ta = sumOf(A, bal); rows.push(sub('Total Assets', ta, 'total'));
    /* Liabilities and Equity > Liabilities > Current Liabilities > Accounts Payable, Credit Cards, other, Payroll Liabilities (indented by level). */
    const at = (lvl, row) => Object.assign(row, { lvl }), accAt = (lvl, a) => at(lvl, acc(a, bal.get(a.name) || 0));
    const isAP = (a) => /^accounts payable/i.test(a.name), isCard = (a) => a.subtype === 'Credit card' || (!a.subtype && CARD.test(a.name)), isPay = (a) => PAYROLL_L.test(a.name);
    const isCur = (a) => a.subtype === 'Other current liability' || isCard(a) || (!a.subtype && CUR_L.test(a.name)) || isAP(a);
    const cur = Li.filter(isCur), ap = cur.filter(isAP), cards = cur.filter((a) => !isAP(a) && isCard(a)), pay = cur.filter((a) => !isAP(a) && !isCard(a) && isPay(a)), other = cur.filter((a) => !ap.includes(a) && !cards.includes(a) && !pay.includes(a));
    rows.push(at(0, sec('Liabilities and Equity'))); rows.push(at(1, sec('Liabilities'))); rows.push(at(2, sec('Current Liabilities')));
    rows.push(at(3, sec('Accounts Payable (A/P)'))); ap.forEach((a) => rows.push(accAt(4, a))); rows.push(at(3, sub('Total Accounts Payable (A/P)', sumOf(ap, bal))));
    if (cards.length) { rows.push(at(3, sec('Credit Cards'))); cards.forEach((a) => rows.push(accAt(4, a))); rows.push(at(3, sub('Total Credit Cards', sumOf(cards, bal)))); }
    other.forEach((a) => rows.push(accAt(3, a)));
    if (pay.length) { rows.push(at(3, sec('Payroll Liabilities'))); pay.forEach((a) => rows.push(accAt(4, a))); rows.push(at(3, sub('Total for Payroll Liabilities', sumOf(pay, bal)))); }
    rows.push(at(2, sub('Total Current Liabilities', sumOf(cur, bal))));
    const longT = Li.filter((a) => !cur.includes(a));
    if (longT.length) { rows.push(at(2, sec('Long-term Liabilities'))); longT.forEach((a) => rows.push(accAt(3, a))); rows.push(at(2, sub('Total Long-term Liabilities', sumOf(longT, bal)))); }
    const tl = sumOf(Li, bal); rows.push(at(1, sub('Total Liabilities', tl)));
    rows.push(sec('Equity')); E.forEach((a) => rows.push(acc(a, bal.get(a.name) || 0)));
    const ni = r2(sumOf(of('Income'), bal) - sumOf(of('Expense'), bal)); rows.push(sub('Net Income', ni));
    const te = r2(sumOf(E, bal) + ni); rows.push(sub('Total Equity', te));
    rows.push(sub('Total Liabilities and Equity', r2(tl + te), 'total'));
    return { rows, balanced: Math.abs(ta - (tl + te)) < 0.005, totalAssets: ta, totalLE: r2(tl + te) };
  }

  const COGS = /cost of goods|cogs|selling fee|merchant fee|platform fee/i;
  function profitLoss(journals, accounts, from, to) {
    const bal = L.accountBalances(journals, accounts, from, to), rows = [];
    const groups = [['Income', 'Income', () => true, 'Total Income'], ['Cost of Goods Sold', 'Expense', (a) => COGS.test(a.name), 'Total Cost of Goods Sold'], ['Expenses', 'Expense', (a) => !COGS.test(a.name), 'Total Expenses']];
    const t = {};
    groups.forEach(([title, type, f, subtotal]) => {
      const list = accounts.filter((a) => a.type === type && f(a)); if (!list.length && title !== 'Income') return;
      rows.push(sec(title)); list.forEach((a) => rows.push(acc(a, bal.get(a.name) || 0))); t[title] = sumOf(list, bal); rows.push(sub(subtotal, t[title]));
    });
    const gross = r2((t.Income || 0) - (t['Cost of Goods Sold'] || 0)), net = r2(gross - (t.Expenses || 0));
    rows.push(sub('Gross Profit', gross, 'total')); rows.push(sub('Net Operating Income', net, 'total')); rows.push(sub(net >= 0 ? 'PROFIT' : 'LOSS', net, 'total'));
    return { rows, net };
  }

  /** Posted transactions by vehicle (revenue = income base, expenses = expense base). */
  function vehicleProfitLoss(txs, from, to) {
    const m = new Map();
    txs.filter((t) => t.status === 'Posted' && inR(t.date, from, to)).forEach((t) => {
      const k = t.vehicle || 'Unassigned vehicle', e = m.get(k) || { rev: 0, exp: 0 }; e.rev += t.revenue || 0; e.exp += t.fees || 0; m.set(k, e);
    });
    const rows = [...m].map(([k, e]) => ({ kind: 'party', label: k, revenue: r2(e.rev), expenses: r2(e.exp), amount: r2(e.rev - e.exp), drill: { type: 'vehicle', key: k } }));
    const tot = rows.reduce((a, r) => ({ revenue: a.revenue + r.revenue, expenses: a.expenses + r.expenses }), { revenue: 0, expenses: 0 });
    rows.push({ kind: 'total', label: 'Total', revenue: r2(tot.revenue), expenses: r2(tot.expenses), amount: r2(tot.revenue - tot.expenses) });
    return { rows };
  }

  /** Outstanding receivable/payable by party from posted, unsettled transactions. */
  function openItems(kind, txs, from, to) {
    const ar = kind === 'ar', m = new Map();
    txs.filter((t) => t.status === 'Posted' && inR(t.date, from, to)).forEach((t) => {
      const turo = (t.transactionType || 'turo') === 'turo';
      if (ar ? !(turo || t.transactionType === 'sale') : t.transactionType !== 'expense') return;
      if (t.paid || t.paidFrom || t.settledBy) return;
      const amt = ar ? t.net : -t.net; if (!(amt > 0.004)) return;
      const k = ar ? (turo ? (t.guest ? `${t.guest} (Turo)` : 'Turo (unassigned guest)') : t.customerName || 'Unassigned customer') : t.supplier || 'Unassigned supplier';
      m.set(k, r2((m.get(k) || 0) + amt));
    });
    const rows = [...m].map(([k, v]) => ({ kind: 'party', label: k, amount: v, drill: { type: ar ? 'ar' : 'ap', key: k } }));
    rows.push({ kind: 'total', label: ar ? 'Total receivable' : 'Total payable', amount: r2(rows.reduce((a, r) => a + r.amount, 0)) });
    return { rows };
  }

  /** Direct-method cash flow on the bank account, grouped by the counter-account. */
  function cashFlow(journals, accounts, from, to) {
    const bank = 'Business bank account', type = new Map(accounts.map((a) => [a.name, a.type]));
    let opening = 0; const groups = { Operating: new Map(), Investing: new Map(), Financing: new Map() };
    journals.forEach((j) => {
      const bl = j.lines.filter((l) => l.account === bank); if (!bl.length) return;
      const delta = r2(bl.reduce((a, l) => a + l.debit - l.credit, 0));
      if (to && j.date > to) return; if (from && j.date < from) { opening = r2(opening + delta); return; }
      const other = j.lines.find((l) => l.account !== bank); const name = other ? other.account : 'Other', t = type.get(name);
      const cls = t === 'Equity' ? 'Financing' : (t === 'Asset' && /vehicle|equipment/i.test(name)) ? 'Investing' : 'Operating';
      groups[cls].set(name, r2((groups[cls].get(name) || 0) + delta));
    });
    const rows = []; let net = 0;
    Object.entries(groups).forEach(([title, m]) => {
      if (!m.size && title !== 'Operating') return; rows.push(sec(title + ' activities')); let s = 0;
      [...m].forEach(([n, v]) => { s = r2(s + v); rows.push({ kind: 'account', label: n, amount: v, drill: { type: 'cash', key: n } }); });
      rows.push(sub('Net cash from ' + title.toLowerCase() + ' activities', s)); net = r2(net + s);
    });
    rows.unshift(sub('Opening cash balance', opening, 'subtotal')); rows.push(sub('Net change in cash', net, 'total')); rows.push(sub('Closing cash balance', r2(opening + net), 'total'));
    return { rows, closing: r2(opening + net) };
  }

  /** Sales tax: collected (output accounts) less paid on purchases (input accounts), by tax account. */
  function salesTax(journals, accounts, taxCodes, from, to) {
    const bal = L.accountBalances(journals, accounts, from, to), outN = new Set(taxCodes.map((c) => c.outputTaxAccount)), inN = new Set(taxCodes.map((c) => c.inputTaxAccount));
    const rows = [sec('Tax collected on sales (output)')]; let o = 0, i = 0;
    [...outN].filter(Boolean).forEach((n) => { const v = bal.get(n) || 0; o = r2(o + v); rows.push({ kind: 'account', label: n, amount: v, drill: { type: 'account', key: n } }); });
    rows.push(sub('Total tax collected', o)); rows.push(sec('Tax paid on purchases (input tax credits)'));
    [...inN].filter(Boolean).forEach((n) => { const v = bal.get(n) || 0; i = r2(i + v); rows.push({ kind: 'account', label: n, amount: v, drill: { type: 'account', key: n } }); });
    rows.push(sub('Total input tax credits', i)); rows.push(sub(o - i >= 0 ? 'Net tax owing' : 'Net tax refundable', r2(o - i), 'total'));
    return { rows, net: r2(o - i) };
  }

  const api = { balanceSheet, profitLoss, vehicleProfitLoss, openItems, cashFlow, salesTax };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Reports = api;
})(typeof window !== 'undefined' ? window : globalThis);
