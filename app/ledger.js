/* Turobook accounting rules — pure functions, no DOM. Tested in Node (see tests/ledger.test.js). */
(function (root) {
  'use strict';
  const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

  /* Default configuration (editable later on Chart of accounts / Tax codes pages). */
  const DEFAULT_ACCOUNTS = [
    ['1000', 'Business bank account', 'Asset'], ['1100', 'Turo receivable', 'Asset'], ['1300', 'HST recoverable', 'Asset'], ['1500', 'Vehicles', 'Asset'],
    ['2000', 'Accounts payable', 'Liability'], ['2100', 'Taxes payable', 'Liability'], ['3000', "Owner's equity", 'Equity'],
    ['4000', 'Rental revenue', 'Income'], ['4100', 'Reimbursements', 'Income'],
    ['5000', 'Turo platform fees', 'Expense'], ['5100', 'Vehicle maintenance', 'Expense'], ['5200', 'Vehicle insurance', 'Expense'],
    ['5300', 'Vehicle cleaning', 'Expense'], ['5400', 'Fuel', 'Expense'], ['5500', 'Vehicle depreciation', 'Expense'], ['5600', 'Advertising', 'Expense'],
  ].map(([code, name, type]) => ({ code, name, type }));

  const tc = (code, name, rate, treatment) => ({ code, name, rate, treatment, appliesTo: ['Income', 'Expense', 'Asset', 'Liability'],
    outputTaxAccount: 'Taxes payable', inputTaxAccount: 'HST recoverable', active: true });
  const DEFAULT_TAX_CODES = [tc('NO-TAX', 'No tax', 0, 'none'), tc('GST5', 'GST 5%', 5, 'exclusive'), tc('HST13', 'HST 13%', 13, 'exclusive'),
    tc('HST15', 'HST 15%', 15, 'exclusive'), tc('ZERO', 'Zero-rated', 0, 'none'), tc('EXEMPT', 'Exempt', 0, 'none')];

  const KIND_TYPE = { income: 'Income', expense: 'Expense', asset: 'Asset', liability: 'Liability' };
  const isDebitKind = (k) => k === 'expense' || k === 'asset';

  /** One line item -> base, tax, total. taxMode: exclusive | inclusive | none. */
  function calculateLine(x) {
    const amount = Number(x.amount) || 0, rate = Number(x.rate) || 0;
    let tax = 0, base = amount, total = amount;
    if (x.taxMode === 'exclusive') { tax = r2(amount * rate / 100); total = r2(amount + tax); }
    else if (x.taxMode === 'inclusive' && rate > 0) { tax = r2(amount * rate / (100 + rate)); base = r2(amount - tax); }
    return Object.assign({}, x, { amount, base, tax, total });
  }

  /** Totals for a set of calculated lines. clearing = what Turo owes you (debit to Turo receivable). */
  function summarize(lines) {
    const t = { income: 0, expense: 0, asset: 0, liability: 0, taxIn: 0, taxOut: 0 };
    lines.forEach((x) => { t[x.kind] += x.total; if (isDebitKind(x.kind)) t.taxIn += x.tax; else t.taxOut += x.tax; });
    Object.keys(t).forEach((k) => (t[k] = r2(t[k])));
    t.clearing = r2(t.income + t.liability - t.expense - t.asset);
    return t;
  }

  /** Build the balanced journal for a transaction. Throws if lines are invalid or the journal does not balance. */
  function buildJournal(ref, date, description, rawLines, taxCodes, clearingAccount) {
    clearingAccount = clearingAccount || 'Turo receivable';
    const lines = rawLines.map(calculateLine);
    if (!lines.length) throw new Error('Add at least one line item.');
    for (const x of lines) {
      if (!String(x.name || '').trim() || !x.account) throw new Error('Every line needs a name and an account.');
      if (!Number.isFinite(x.amount) || x.amount < 0) throw new Error(`"${x.name}" has an invalid amount.`);
    }
    const s = summarize(lines), jl = [];
    if (Math.abs(s.clearing) > 0.004) jl.push({ account: clearingAccount, debit: Math.max(0, s.clearing), credit: Math.max(0, -s.clearing), description: 'Net transaction clearing' });
    lines.forEach((x) => {
      const debit = isDebitKind(x.kind);
      if (x.base) jl.push({ account: x.account, debit: debit ? x.base : 0, credit: debit ? 0 : x.base, description: x.name });
      if (x.tax) {
        const code = taxCodes.find((c) => c.code === x.taxCode) || {};
        const account = debit ? (code.inputTaxAccount || 'HST recoverable') : (code.outputTaxAccount || 'Taxes payable');
        jl.push({ account, debit: debit ? x.tax : 0, credit: debit ? 0 : x.tax, description: `${code.name || 'Tax'} — ${x.name}` });
      }
    });
    const deb = r2(jl.reduce((a, x) => a + x.debit, 0)), cred = r2(jl.reduce((a, x) => a + x.credit, 0));
    if (Math.abs(deb - cred) > 0.01) throw new Error('This journal does not balance. Check line types and tax-account mappings.');
    return { journal: { ref, date, description, lines: jl, debit: deb, credit: cred }, lines, summary: s };
  }

  /** Turo-stated figures -> editable starting line items. */
  function linesFromTuro(d) {
    const out = [], n = (v) => Number(v) || 0;
    const income = n(d.tripPrice) - n(d.salesDiscounts) + n(d.otherEarnings);
    if (income) out.push({ name: 'Trip price / earnings', kind: 'income', account: 'Rental revenue', amount: r2(income), taxCode: 'NO-TAX', taxMode: 'none', rate: 0 });
    if (n(d.fees)) out.push({ name: 'Turo platform fees', kind: 'expense', account: 'Turo platform fees', amount: r2(n(d.fees)), taxCode: 'NO-TAX', taxMode: 'none', rate: 0 });
    if (n(d.feeTax)) out.push({ name: 'HST on Turo fees', kind: 'asset', account: 'HST recoverable', amount: r2(n(d.feeTax)), taxCode: 'NO-TAX', taxMode: 'none', rate: 0 });
    return out;
  }

  /** Cross-checks of Turo-stated numbers. Returns human-readable warnings (empty = consistent). */
  function turoChecks(d) {
    const n = (v) => Number(v) || 0, w = [];
    if (n(d.tripTotal)) {
      const calc = r2(n(d.tripPrice) - n(d.salesDiscounts) + n(d.otherEarnings));
      if (Math.abs(calc - n(d.tripTotal)) > 0.01) w.push(`Trip price less discounts plus other earnings is ${calc.toFixed(2)}, but the stated trip total is ${n(d.tripTotal).toFixed(2)}.`);
    }
    if (n(d.hostEarnings)) {
      const calc = r2(n(d.tripTotal) - n(d.fees) - n(d.feeTax));
      if (n(d.tripTotal) && Math.abs(calc - n(d.hostEarnings)) > 0.01) w.push(`Trip total less fees and fee tax is ${calc.toFixed(2)}, but stated host earnings are ${n(d.hostEarnings).toFixed(2)}.`);
    }
    return w;
  }

  /** Bank deposit settles a posted Turo transaction: Dr bank, Cr Turo receivable. Amounts must agree. */
  function buildBankMatch(bank, tx) {
    const amt = r2(bank.amount);
    if (!(amt > 0)) throw new Error('Only deposits can be matched to Turo receivables.');
    if (tx.status !== 'Posted') throw new Error('Post the transaction before matching it to a deposit.');
    if (Math.abs(r2(tx.net) - amt) > 0.01) throw new Error(`The deposit (${amt.toFixed(2)}) must equal the amount due from Turo (${r2(tx.net).toFixed(2)}).`);
    return { ref: 'BANK-' + tx.reference, date: bank.date, description: `Bank deposit · ${tx.reference}`,
      lines: [{ account: 'Business bank account', debit: amt, credit: 0, description: bank.desc || 'Deposit' }, { account: 'Turo receivable', debit: 0, credit: amt, description: `Settles ${tx.reference}` }], debit: amt, credit: amt };
  }

  const api = { buildBankMatch, r2, DEFAULT_ACCOUNTS, DEFAULT_TAX_CODES, KIND_TYPE, isDebitKind, calculateLine, summarize, buildJournal, linesFromTuro, turoChecks };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Ledger = api;
})(typeof window !== 'undefined' ? window : globalThis);
