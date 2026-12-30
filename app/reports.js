/* FinAcctBook reporting engine — pure functions over journals/accounts/transactions. Tested in Node. */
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

  /* Where an account sits on the balance sheet. A saved `subtype` wins; otherwise it is worked out from the name. */
  const RE = { cash: /cash|bank|chequing|checking|savings|undeposited|clearing|turo receivable/i, ar: /receivable/i, otherCur: /prepaid|inventory|recoverable|deposit|input tax/i,
    veh: /vehicle|motor|\bcars?\b|automobile/i, equip: /equipment/i, furn: /furniture/i, loan: /loan|financ(e|ing)|mortgage|lease/i, accdep: /accumulated\s+depreciation|accum\.?\s*dep/i };
  const isAcc = (a) => a.subtype === 'Accumulated depreciation' || ((a.subtype === 'Property, plant and equipment' || !a.subtype) && RE.accdep.test(a.name));
  const ppeKey = (nm) => (RE.veh.test(nm) ? 'veh' : RE.equip.test(nm) ? 'equip' : RE.furn.test(nm) ? 'furn' : null);
  const assetClass = (a, all) => {
    const st = a.subtype;
    if (isAcc(a)) {   // accumulated depreciation sits in the same group as the asset it depreciates: the one it is linked to, one its name points to, or the only kind of fixed asset there is
      const of = a.contraOf && all && all.find((x) => x.name === a.contraOf); if (of && !isAcc(of)) return assetClass(of);
      const k = ppeKey(a.name); if (k) return k;
      if (all) { const kinds = new Set(); all.forEach((x) => { if (x !== a && x.type === 'Asset' && !isAcc(x)) { const c = assetClass(x); if (c === 'veh' || c === 'equip' || c === 'furn' || c === 'fixed') kinds.add(c); } }); if (kinds.size === 1) return [...kinds][0]; }
      return 'fixed';
    }
    if (st === 'Cash and cash equivalents') return 'cash'; if (st === 'Accounts receivable') return 'ar'; if (st === 'Other current asset') return 'otherCur';
    if (st === 'Property, plant and equipment') return RE.veh.test(a.name) ? 'veh' : RE.equip.test(a.name) ? 'equip' : RE.furn.test(a.name) ? 'furn' : 'fixed';
    if (st === 'Motor vehicles') return 'veh'; if (st === 'Office equipment') return 'equip'; if (st === 'Office furniture') return 'furn'; if (st === 'Other fixed asset') return 'fixed'; if (st === 'Other non-current asset') return 'otherNon';
    if (RE.ar.test(a.name) && !/turo/i.test(a.name)) return 'ar'; if (RE.cash.test(a.name)) return 'cash'; if (RE.otherCur.test(a.name)) return 'otherCur';
    if (RE.veh.test(a.name)) return 'veh'; if (RE.equip.test(a.name)) return 'equip'; if (RE.furn.test(a.name)) return 'furn'; return 'otherNon';
  };
  const liabClass = (a) => {
    const st = a.subtype;
    if (st === 'Credit card') return 'card'; if (st === 'Accounts payable') return 'ap'; if (st === 'Other current liability') return 'otherCur'; if (st === 'Payroll liability') return 'pay'; if (st === 'Loan (non-current)') return 'loan'; if (st === 'Other non-current liability') return 'otherNon';
    if (/^accounts payable/i.test(a.name)) return 'ap'; if (CARD.test(a.name)) return 'card'; if (PAYROLL_L.test(a.name)) return 'pay'; if (RE.loan.test(a.name)) return 'loan'; if (CUR_L.test(a.name)) return 'otherCur'; return 'otherNon';
  };

  /** Balance sheet as of `to` (cumulative), grouped like a full report: Assets > Current / Non-current > groups; Liabilities > Current / Non-current > groups; Equity with retained earnings and profit for the year. */
  function balanceSheet(journals, accounts, to) {
    const bal = L.accountBalances(journals, accounts, null, to), of = (t) => accounts.filter((a) => a.type === t), rows = [];
    const at = (lvl, row) => Object.assign(row, { lvl }), accAt = (lvl, a) => at(lvl, acc(a, bal.get(a.name) || 0));
    const total = (lvl, label, list) => at(lvl, sub(label, sumOf(list, bal)));
    /* A titled group of accounts with its total. `always` keeps the group even when empty (Cash, Receivables, Payables). */
    const grp = (lvl, title, totalLabel, list, always) => { if (!list.length && !always) return; rows.push(at(lvl, sec(title))); list.forEach((a) => rows.push(accAt(lvl + 1, a))); rows.push(total(lvl, totalLabel, list)); };
    const A = of('Asset'), Li = of('Liability'), E = of('Equity'), ac = (k) => A.filter((a) => assetClass(a, A) === k), lc = (k) => Li.filter((a) => liabClass(a) === k);

    rows.push(at(0, sec('Assets'))); rows.push(at(1, sec('Current Assets')));
    const cash = ac('cash'), ar = ac('ar'), oc = ac('otherCur');
    grp(2, 'Cash and Cash Equivalent', 'Total Cash and Cash Equivalent', cash, true); grp(2, 'Accounts Receivable (A/R)', 'Total Accounts Receivable (A/R)', ar, true);
    oc.forEach((a) => rows.push(accAt(2, a))); rows.push(total(1, 'Total Current Assets', [...cash, ...ar, ...oc]));
    rows.push(at(1, sec('Non-current Assets')));
    const costFirst = (l) => [...l.filter((a) => !isAcc(a)), ...l.filter(isAcc)];
    const ppeGroups = [['Motor Vehicles', costFirst(ac('veh'))], ['Office Equipment', costFirst(ac('equip'))], ['Office Furniture', costFirst(ac('furn'))], ['Other fixed assets', costFirst(ac('fixed'))]].filter(([, l]) => l.length), ppe = ppeGroups.flatMap(([, l]) => l), non = ac('otherNon');
    if (ppe.length) { rows.push(at(2, sec('Property, plant and equipment'))); ppeGroups.forEach(([t, l]) => grp(3, t, 'Total ' + t, l)); rows.push(total(2, 'Total Property, plant and equipment', ppe)); }
    non.forEach((a) => rows.push(accAt(2, a))); rows.push(total(1, 'Total Non-current Assets', [...ppe, ...non]));
    const ta = sumOf(A, bal); rows.push(at(0, sub('Total Assets', ta, 'total')));

    rows.push(at(0, sec('Liabilities and Equity'))); rows.push(at(1, sec('Liabilities'))); rows.push(at(2, sec('Current Liabilities')));
    const ap = lc('ap'), cards = lc('card'), pay = lc('pay'), oth = lc('otherCur'), loans = lc('loan'), nonL = lc('otherNon');
    grp(3, 'Accounts Payable (A/P)', 'Total Accounts Payable (A/P)', ap, true); grp(3, 'Credit Cards', 'Total Credit Cards', cards);
    oth.forEach((a) => rows.push(accAt(3, a))); grp(3, 'Payroll Liabilities', 'Total for Payroll Liabilities', pay);
    const curL = [...ap, ...cards, ...oth, ...pay]; rows.push(total(2, 'Total Current Liabilities', curL));
    if (loans.length || nonL.length) { rows.push(at(2, sec('Non-current Liabilities'))); grp(3, 'Loans', 'Total Loans', loans); nonL.forEach((a) => rows.push(accAt(3, a))); rows.push(total(2, 'Total Non-current Liabilities', [...loans, ...nonL])); }
    const tl = sumOf(Li, bal); rows.push(at(1, sub('Total Liabilities', tl)));

    /* Equity: its accounts, then earnings. Profit for the year = this calendar year up to the report date; everything earlier is retained earnings. */
    const net = (from, upTo) => { const b2 = L.accountBalances(journals, accounts, from, upTo); return r2(sumOf(of('Income'), b2) - sumOf(of('Expense'), b2)); };
    const yearStart = ((to || new Date().toISOString().slice(0, 10)).slice(0, 4)) + '-01-01', allNI = net(null, to), profit = net(yearStart, to), retained = r2(allNI - profit);
    rows.push(at(1, sec('Equity'))); E.forEach((a) => rows.push(accAt(2, a)));
    rows.push(at(2, sub('Retained Earnings', retained, 'account'))); rows.push(at(2, sub('Profit for the year', profit, 'account')));
    const te = r2(sumOf(E, bal) + allNI); rows.push(at(1, sub('Total Equity', te)));
    rows.push(at(0, sub('Total Liabilities and Equity', r2(tl + te), 'total')));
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
