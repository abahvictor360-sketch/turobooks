/* FinAcctBook accounting rules — pure functions, no DOM. Tested in Node (see tests/ledger.test.js). */
(function (root) {
  'use strict';
  const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

  /* Default configuration (editable later on Chart of accounts / Tax codes pages). */
  const DEFAULT_ACCOUNTS = [
    ['1000', 'Business bank account', 'Asset'], ['1100', 'Turo receivable', 'Asset'], ['1200', 'Accounts receivable', 'Asset'], ['1300', 'HST recoverable', 'Asset'], ['1500', 'Vehicles', 'Asset'],
    ['2000', 'Accounts payable', 'Liability'], ['2100', 'Taxes payable', 'Liability'], ['3000', "Owner's equity", 'Equity'],
    ['4000', 'Rental revenue', 'Income'], ['4100', 'Reimbursements', 'Income'],
    ['5000', 'Turo platform fees', 'Expense'], ['5100', 'Vehicle maintenance', 'Expense'], ['5200', 'Vehicle insurance', 'Expense'],
    ['5300', 'Vehicle cleaning', 'Expense'], ['5400', 'Fuel', 'Expense'], ['5500', 'Vehicle depreciation', 'Expense'], ['5600', 'Advertising', 'Expense'],
  ].map(([code, name, type]) => ({ code, name, type }));

  const tc = (code, name, rate, treatment) => ({ code, name, rate, treatment, appliesTo: ['Income', 'Expense', 'Asset', 'Liability'],
    outputTaxAccount: 'Taxes payable', inputTaxAccount: 'HST recoverable', active: true });
  const DEFAULT_TAX_CODES = [tc('NO-TAX', 'No tax', 0, 'none'), tc('GST5', 'GST 5%', 5, 'exclusive'), tc('HST13', 'HST 13%', 13, 'exclusive'),
    tc('HST15', 'HST 15%', 15, 'exclusive'), tc('ZERO', 'Zero-rated', 0, 'none'), tc('EXEMPT', 'Exempt', 0, 'none')];

  /* Account types as people pick them: the main category is only a heading, accounts are created under a sub-type. [stored value, label] */
  const ACCOUNT_KINDS = [
    ['Asset', [['Cash and cash equivalents', 'Bank'], ['Accounts receivable', 'Accounts receivable (A/R)'], ['Other current asset', 'Current assets'], ['Property, plant and equipment', 'Property, plant and equipment: Cost'], ['Accumulated depreciation', 'Property, plant and equipment: Accumulated depreciation'], ['Other non-current asset', 'Long-term Assets']]],
    ['Liability', [['Credit card', 'Credit Card'], ['Accounts payable', 'Accounts payable (A/P)'], ['Other current liability', 'Other Current Liabilities'], ['Other non-current liability', 'Long-term Liabilities']]],
    ['Equity', [['Equity', 'Equity']]],
    ['Income', [['Income', 'Income'], ['Other income', 'Other Income']]],
    ['Expense', [['Cost of goods sold', 'Cost of Goods Sold'], ['Expenses', 'Expenses'], ['Other expense', 'Other Expense']]],
  ];
  const SUB_ALIAS = { 'Motor vehicles': 'Property, plant and equipment', 'Office equipment': 'Property, plant and equipment', 'Office furniture': 'Property, plant and equipment', 'Other fixed asset': 'Property, plant and equipment', 'Payroll liability': 'Other current liability', 'Loan (non-current)': 'Other non-current liability' };
  const typeOfSub = (v) => (ACCOUNT_KINDS.find(([, l]) => l.some(([x]) => x === v)) || [])[0];
  /** The sub-type shown for an account: its saved one, or a best guess from its type and name. */
  function subOf(a) {
    const st = SUB_ALIAS[a.subtype] || a.subtype;
    if (st && typeOfSub(st) === a.type) return st;
    const n = a.name || '';
    if (a.type === 'Asset') return /accumulated\s+depreciation|accum\.?\s*dep/i.test(n) ? 'Accumulated depreciation' : /cash|bank|chequing|checking|savings|undeposited|clearing/i.test(n) ? 'Cash and cash equivalents' : /receivable/i.test(n) ? 'Accounts receivable' : /vehicle|equipment|furniture/i.test(n) ? 'Property, plant and equipment' : 'Other current asset';
    if (a.type === 'Liability') return /^accounts payable/i.test(n) ? 'Accounts payable' : /credit card|line of credit|visa|mastercard|amex/i.test(n) ? 'Credit card' : /loan|mortgage|lease/i.test(n) ? 'Other non-current liability' : 'Other current liability';
    return { Equity: 'Equity', Income: 'Income', Expense: 'Expenses' }[a.type] || '';
  }
  /** Accounts a bank or card statement can belong to: bank accounts and credit cards (the default business account first). */
  const bankAccounts = (accounts) => accounts.filter((a) => (a.type === 'Asset' && subOf(a) === 'Cash and cash equivalents') || (a.type === 'Liability' && subOf(a) === 'Credit card'))
    .sort((a, b) => (b.name === 'Business bank account') - (a.name === 'Business bank account'));
  const KIND_TYPE = { income: 'Income', expense: 'Expense', asset: 'Asset', liability: 'Liability' };
  const isDebitKind = (k) => k === 'expense' || k === 'asset';
  /** Line types that sit on the same side as `kind`, itself first: a line can move between these without turning money out into money in. */
  const sideKinds = (kind) => { const side = isDebitKind(kind) ? ['expense', 'asset'] : ['income', 'liability']; return [kind, ...side.filter((k) => k !== kind)]; };
  const kindOfAccount = (a) => (a && Object.keys(KIND_TYPE).find((k) => KIND_TYPE[k] === a.type)) || '';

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
  /** Match a bank row to an already-posted transaction.
   *  - Already settled (paid from a bank account, or a payment/receipt journal exists): link only, no journal.
   *  - Open bill: payment, Dr Accounts payable / Cr bank. Open sale or Turo trip: receipt, Dr bank / Cr receivable.
   *  Returns { link: true } or { link: false, journal }. Throws when the amounts differ. */
  function buildBankMatch(bank, tx, bankAccount) {
    const amt = r2(Math.abs(bank.amount)), dep = bank.amount > 0, isExp = tx.transactionType === 'expense', bk = bankAccount || 'Business bank account';
    if (tx.status !== 'Posted') throw new Error('Post the transaction before matching it to a bank row.');
    if (dep === isExp) throw new Error(isExp ? 'A bank payment can only match an expense or bill.' : 'A bank deposit can only match a sale or Turo trip.');
    if (Math.abs(r2(Math.abs(tx.net)) - amt) > 0.01) throw new Error(`The bank amount (${amt.toFixed(2)}) must equal the transaction amount (${r2(Math.abs(tx.net)).toFixed(2)}).`);
    if (tx.paidFrom || tx.paid) return { link: true };
    const other = isExp ? 'Accounts payable' : tx.transactionType === 'sale' ? 'Accounts receivable' : 'Turo receivable', d = bank.desc || (dep ? 'Deposit' : 'Payment');
    const lines = isExp ? [{ account: other, debit: amt, credit: 0, description: `Settles ${tx.reference}` }, { account: bk, debit: 0, credit: amt, description: d }]
      : [{ account: bk, debit: amt, credit: 0, description: d }, { account: other, debit: 0, credit: amt, description: `Settles ${tx.reference}` }];
    return { link: false, journal: { ref: 'BANK-' + tx.reference, date: bank.date, description: `Bank ${dep ? 'deposit' : 'payment'} · ${tx.reference}`, lines, debit: amt, credit: amt } };
  }

  /** Post an imported bank row to any account. Deposit: Dr bank / Cr account. Withdrawal: Dr account / Cr bank. */
  function buildBankCategorize(bank, account, bankAccount, description, taxCode, taxMode) {
    let amt = r2(Math.abs(bank.amount));
    if (!account) throw new Error('Choose the account this belongs to.');
    if (!(amt > 0)) throw new Error('The bank row has no amount.');
    const bk = bankAccount || 'Business bank account';
    if (account === bk) throw new Error('Choose a different account from the bank account itself.');
    const dep = bank.amount > 0, d = description || bank.desc || (dep ? 'Deposit' : 'Payment');
    /* Tax included (default): the bank amount already contains the tax, so split it out. Tax excluded: add the tax on top. Deposits owe output tax, payments recover input tax. */
    const rate = taxCode && taxCode.rate > 0 ? Number(taxCode.rate) : 0, excl = taxMode === 'excluded';
    let tax = rate ? (excl ? r2(amt * rate / 100) : r2(amt * rate / (100 + rate))) : 0, base = excl ? amt : r2(amt - tax);
    if (excl) amt = r2(base + tax);          // tax excluded: the amount is before tax, the tax is added on top of it
    const taxAcc = dep ? (taxCode && taxCode.outputTaxAccount) || 'Taxes payable' : (taxCode && taxCode.inputTaxAccount) || 'HST recoverable';
    const mk = (acct, debit, credit, desc) => ({ account: acct, debit, credit, description: desc || d });
    const lines = [mk(bk, dep ? amt : 0, dep ? 0 : amt), mk(account, dep ? 0 : base, dep ? base : 0)];
    if (tax) lines.push(mk(taxAcc, dep ? 0 : tax, dep ? tax : 0, `${taxCode.name || taxCode.code} on ${d}`));
    if (!dep) lines.push(lines.shift());       // payments list the debits first, the bank credit last
    return { ref: 'BANK-' + bank.id, date: bank.date, description: `Bank ${dep ? 'deposit' : 'payment'} · ${d}`, lines, debit: amt, credit: amt };
  }

  /** Accounts the engine itself posts to. They can be renamed only by changing code, so the UI locks them. */
  const SYSTEM_ACCOUNTS = ['Business bank account', 'Turo receivable', 'Accounts receivable', 'Accounts payable', 'Taxes payable', 'HST recoverable'];
  const CREDIT_NORMAL = { Liability: 1, Equity: 1, Income: 1 };

  /** Natural-sign balance per account name: debit-normal (Asset, Expense) = debit - credit; others = credit - debit. */
  function accountBalances(journals, accounts, from, to) {
    const type = new Map(accounts.map((a) => [a.name, a.type])), out = new Map();
    journals.forEach((j) => {
      if ((from && j.date < from) || (to && j.date > to)) return;
      j.lines.forEach((l) => {
        const sign = CREDIT_NORMAL[type.get(l.account)] ? l.credit - l.debit : l.debit - l.credit;
        out.set(l.account, r2((out.get(l.account) || 0) + sign));
      });
    });
    return out;
  }

  /** Full payment of a posted payable/receivable. kind: 'payable' (Dr AP, Cr bank) | 'receivable' (Dr bank, Cr AR). */
  function buildPayment(kind, ref, date, amount, description, bankAccount) {
    const amt = r2(amount);
    if (!(amt > 0)) throw new Error('Enter a payment amount greater than zero.');
    if (!date) throw new Error('Choose a payment date.');
    const bk = bankAccount || 'Business bank account', ap = kind === 'payable', other = ap ? 'Accounts payable' : 'Accounts receivable';
    return { ref: 'PAY-' + ref, date, description: description || (ap ? 'Payment · ' : 'Receipt · ') + ref,
      lines: [{ account: ap ? other : bk, debit: amt, credit: 0, description: ref }, { account: ap ? bk : other, debit: 0, credit: amt, description: ref }], debit: amt, credit: amt };
  }

  /** A manual journal: >= 2 lines, each line debit XOR credit, totals equal. */
  function buildManualJournal(ref, date, description, lines) {
    if (!ref) throw new Error('Enter a journal reference.');
    if (!date) throw new Error('Choose a journal date.');
    const ls = lines.filter((l) => l.account || Number(l.debit) || Number(l.credit)).map((l) => ({ account: l.account, debit: r2(l.debit || 0), credit: r2(l.credit || 0), description: l.description || description || '' }));
    if (ls.length < 2) throw new Error('A journal needs at least two lines.');
    for (const l of ls) {
      if (!l.account) throw new Error('Every line needs an account.');
      if (l.debit < 0 || l.credit < 0) throw new Error('Amounts cannot be negative.');
      if ((l.debit > 0) === (l.credit > 0)) throw new Error('Each line must have either a debit or a credit, not both or neither.');
    }
    const debit = r2(ls.reduce((a, l) => a + l.debit, 0)), credit = r2(ls.reduce((a, l) => a + l.credit, 0));
    if (Math.abs(debit - credit) > 0.004) throw new Error(`The journal is out of balance by ${Math.abs(debit - credit).toFixed(2)}.`);
    return { ref, date, description, lines: ls, debit, credit, source: 'Manual', manual: true };
  }

  /** One entry for the journal history: what a journal was (`before`) and became (`after`; null when removed). null when nothing changed. */
  function journalChange(before, after, at) {
    const snap = (j) => (j ? { ref: j.ref, date: j.date, description: j.description || '', source: j.source || '', ...(j.manual ? { manual: true } : {}), lines: j.lines.map((l) => ({ account: l.account, description: l.description || '', debit: r2(l.debit || 0), credit: r2(l.credit || 0) })) } : null);
    const b = snap(before), a = snap(after); if ((!a && !b) || JSON.stringify(a) === JSON.stringify(b)) return null;
    return { at, action: !a ? 'Deleted' : !b ? 'Restored' : 'Edited', before: b, after: a };
  }
  /** History of the journal now called `ref`, newest first, followed back through changes of its reference. */
  function journalHistory(log, ref) {
    const out = []; let cur = ref;
    for (let i = (log || []).length - 1; i >= 0; i--) { const e = log[i]; if ((e.after || e.before).ref !== cur) continue; out.push(e); if (e.before) cur = e.before.ref; }
    return out;
  }

  /** Why a manual journal cannot be edited or deleted right now, or '' when it can. Reconciliations and bank matches point at its lines. */
  function journalLock(ref, reconciliations, bank) {
    if ((reconciliations || []).some((r) => (r.keys || []).some((k) => k.slice(0, k.lastIndexOf('#')) === ref))) return 'This journal is part of a finished bank reconciliation. Undo that reconciliation first (Bank reconciliation, history).';
    if ((bank || []).some((b) => b.matchedJournal === ref)) return 'This journal is matched to a bank transaction. Unmatch it on Bank Transactions first.';
    return '';
  }

  /** Depreciation is Dr expense / Cr accumulated depreciation. Returns a warning when a journal adds to accumulated depreciation without that
      much expense, else ''. Only a warning: opening balances and corrections can be right without an expense. */
  function depreciationWarning(lines, accounts) {
    const acc = (l) => accounts.find((a) => a.name === l.account), net = (ls) => r2(ls.reduce((s, l) => s + (Number(l.debit) || 0) - (Number(l.credit) || 0), 0));
    const isDep = (a) => !!a && a.type === 'Asset' && (subOf(a) === 'Accumulated depreciation' || /accumulated\s+depreciation|accum\.?\s*dep/i.test(a.name));
    const added = r2(-net(lines.filter((l) => isDep(acc(l))))), expense = net(lines.filter((l) => (acc(l) || {}).type === 'Expense'));
    if (added <= 0 || expense >= r2(added - 0.004)) return '';
    const wrong = lines.find((l) => Number(l.debit) > 0 && acc(l) && acc(l).type === 'Asset' && !isDep(acc(l)));
    return `This adds ${added.toFixed(2)} to accumulated depreciation, but ${expense > 0 ? `only ${expense.toFixed(2)} is` : 'nothing is'} recorded as an expense, so Profit and Loss will not show the full depreciation. `
      + (wrong ? `The debit is on ${wrong.account}, which is an asset. ` : '') + 'To record depreciation, debit a depreciation expense account instead.';
  }

  /** Can this pending Turo transaction be posted without opening it? Used by bulk posting. Strict on purpose: a receipt whose
      figures do not agree with each other, or that has no reservation number or figures, is never posted unseen.
      Returns { ok:true, lines, net, journal } or { ok:false, reason } (reason is written for the person reading it). */
  function planTuroPosting(t, ctx) {
    const journals = (ctx && ctx.journals) || [], taxCodes = (ctx && ctx.taxCodes) || [];
    if (t.status !== 'Pending review') return { ok: false, reason: `Already ${String(t.status || 'processed').toLowerCase()}.` };
    if (t.fromPhoto) return { ok:false, reason:'Read from a photo: open it, check the figures, then post.' };
    if (t.settledBy || t.paid) return { ok: false, reason: 'Matched to a deposit or paid: open it to change it.' };
    if (!String(t.reference || '').trim()) return { ok: false, reason: 'No reservation number yet. Open it and enter one.' };
    if (!t.date) return { ok: false, reason: 'No date yet. Open it and choose one.' };
    if (journals.some((j) => j.ref === t.reference)) return { ok: false, reason: 'A journal already exists for this reservation number.' };
    const raw = t.lineItems && t.lineItems.length ? t.lineItems : linesFromTuro(t);
    if (!raw.length || !raw.some((x) => Number(x.amount) > 0)) return { ok: false, reason: 'No figures yet. Open it and enter them.' };
    const warn = turoChecks(t);
    if (warn.length) return { ok: false, reason: warn[0] };
    let out; try { out = buildJournal(t.reference, t.date, t.desc, raw, taxCodes, 'Turo receivable'); } catch (e) { return { ok: false, reason: e.message }; }
    return { ok: true, lines: raw, net: out.summary.clearing, journal: out.journal };
  }

  /* Account codes are optional. nextAccountCode suggests the next free code in the type's range so nobody has to remember the last one. */
  const CODE_BASE = { Asset: 1000, Liability: 2000, Equity: 3000, Income: 4000, Expense: 5000 };
  function nextAccountCode(accounts, type) {
    const taken = new Set(accounts.map((a) => String(a.code || '')));
    const same = accounts.filter((a) => a.type === type).map((a) => parseInt(a.code, 10)).filter((n) => Number.isFinite(n));
    let n = same.length ? Math.floor(Math.max(...same) / 10) * 10 + 10 : (CODE_BASE[type] || 9000) + 10;
    while (taken.has(String(n))) n += 10;
    return String(n);
  }
  const accountLabel = (a, useCodes) => (useCodes !== false && a.code ? `${a.code} · ${a.name}` : a.name);
  const api = { journalChange, journalHistory, journalLock, depreciationWarning, sideKinds, kindOfAccount, buildBankCategorize, nextAccountCode, accountLabel, planTuroPosting, SYSTEM_ACCOUNTS, accountBalances, buildPayment, buildManualJournal, buildBankMatch, r2, DEFAULT_ACCOUNTS, DEFAULT_TAX_CODES, KIND_TYPE, ACCOUNT_KINDS, bankAccounts, SUB_ALIAS, typeOfSub, subOf, isDebitKind, calculateLine, summarize, buildJournal, linesFromTuro, turoChecks };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Ledger = api;
})(typeof window !== 'undefined' ? window : globalThis);
