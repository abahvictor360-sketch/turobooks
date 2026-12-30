const assert = require('assert'); const L = require('../app/ledger.js');
const T = L.DEFAULT_TAX_CODES; let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

t('exclusive tax adds on top', () => { const x = L.calculateLine({ amount: 100, rate: 13, taxMode: 'exclusive' }); assert.deepStrictEqual([x.base, x.tax, x.total], [100, 13, 113]); });
t('inclusive tax splits out of the amount', () => { const x = L.calculateLine({ amount: 113, rate: 13, taxMode: 'inclusive' }); assert.deepStrictEqual([x.base, x.tax, x.total], [100, 13, 113]); });
t('no tax leaves amount', () => { const x = L.calculateLine({ amount: 50, rate: 13, taxMode: 'none' }); assert.deepStrictEqual([x.base, x.tax, x.total], [50, 0, 50]); });
t('cent rounding is stable', () => { const x = L.calculateLine({ amount: 33.33, rate: 5, taxMode: 'exclusive' }); assert.strictEqual(x.tax, 1.67); });

t('Turo trip journal balances and clears to receivable', () => {
  const lines = L.linesFromTuro({ tripPrice: 500, fees: 100, feeTax: 13 });
  const { journal, summary } = L.buildJournal('R1', '2026-01-01', 'trip', lines, T);
  assert.strictEqual(summary.clearing, 387);                       // 500 - 100 - 13
  assert.strictEqual(journal.debit, journal.credit);
  assert.strictEqual(journal.lines[0].account, 'Turo receivable');
  assert.strictEqual(journal.lines[0].debit, 387);
});
t('taxed income posts output tax to Taxes payable', () => {
  const { journal } = L.buildJournal('R2', 'd', 'x', [{ name: 'Rental', kind: 'income', account: 'Rental revenue', amount: 100, taxCode: 'HST13', taxMode: 'exclusive', rate: 13 }], T);
  assert.ok(journal.lines.some((l) => l.account === 'Taxes payable' && l.credit === 13));
  assert.strictEqual(journal.debit, 113);
});
t('taxed expense posts input tax to HST recoverable', () => {
  const { journal } = L.buildJournal('R3', 'd', 'x', [{ name: 'Wash', kind: 'expense', account: 'Vehicle cleaning', amount: 20, taxCode: 'HST13', taxMode: 'exclusive', rate: 13 }], T);
  assert.ok(journal.lines.some((l) => l.account === 'HST recoverable' && l.debit === 2.6));
  assert.strictEqual(journal.lines[0].credit, 22.6);             // payable-side clearing credit
});
t('a loss (expenses > income) clears as a credit', () => {
  const { journal, summary } = L.buildJournal('R4', 'd', 'x', [{ name: 'Fee', kind: 'expense', account: 'Turo platform fees', amount: 40, taxCode: 'NO-TAX', taxMode: 'none', rate: 0 }], T);
  assert.strictEqual(summary.clearing, -40); assert.strictEqual(journal.lines[0].credit, 40);
});
t('rejects empty, unnamed and negative lines', () => {
  assert.throws(() => L.buildJournal('x', 'd', 'x', [], T), /at least one/);
  assert.throws(() => L.buildJournal('x', 'd', 'x', [{ name: ' ', kind: 'income', account: 'a', amount: 1, taxMode: 'none' }], T), /name and an account/);
  assert.throws(() => L.buildJournal('x', 'd', 'x', [{ name: 'a', kind: 'income', account: 'a', amount: -1, taxMode: 'none' }], T), /invalid amount/);
});
t('Turo cross-checks flag inconsistent receipts only', () => {
  assert.deepStrictEqual(L.turoChecks({ tripPrice: 500, tripTotal: 500, fees: 100, feeTax: 13, hostEarnings: 387 }), []);
  assert.strictEqual(L.turoChecks({ tripPrice: 500, tripTotal: 480 }).length, 1);
  assert.strictEqual(L.turoChecks({ tripPrice: 500, tripTotal: 500, fees: 100, feeTax: 13, hostEarnings: 400 }).length, 1);
});
t('expense posts to Accounts payable, not Turo receivable', () => {
  const { journal } = L.buildJournal('E1', 'd', 'x', [{ name: 'Fuel', kind: 'expense', account: 'Fuel', amount: 50, taxCode: 'NO-TAX', taxMode: 'none', rate: 0 }], T, 'Accounts payable');
  assert.deepStrictEqual(journal.lines.map((l) => [l.account, l.debit, l.credit]), [['Accounts payable', 0, 50], ['Fuel', 50, 0]]);
});
t('bank match: Dr bank / Cr receivable for the exact amount', () => {
  const m = L.buildBankMatch({ amount: 387, date: '2026-01-05', desc: 'Turo payout' }, { status: 'Posted', net: 387, reference: 'R1' }), j = m.journal; assert.strictEqual(m.link, false);
  assert.strictEqual(j.ref, 'BANK-R1'); assert.deepStrictEqual(j.lines.map((l) => [l.account, l.debit, l.credit]), [['Business bank account', 387, 0], ['Turo receivable', 0, 387]]);
});
t('bank match refuses wrong direction, unposted transactions and amount mismatches', () => {
  const tx = { status: 'Posted', net: 387, reference: 'R1' };
  assert.throws(() => L.buildBankMatch({ amount: -387 }, tx), /only match/);
  assert.throws(() => L.buildBankMatch({ amount: 387 }, { ...tx, status: 'Pending review' }), /Post the transaction/);
  assert.throws(() => L.buildBankMatch({ amount: 380 }, tx), /must equal/);
});
t('account balances use natural signs and date filters', () => {
  const accts = L.DEFAULT_ACCOUNTS, js = [
    { date: '2026-01-01', lines: [{ account: 'Business bank account', debit: 100, credit: 0 }, { account: 'Rental revenue', debit: 0, credit: 100 }] },
    { date: '2026-02-01', lines: [{ account: 'Fuel', debit: 30, credit: 0 }, { account: 'Business bank account', debit: 0, credit: 30 }] }];
  const b = L.accountBalances(js, accts);
  assert.strictEqual(b.get('Business bank account'), 70); assert.strictEqual(b.get('Rental revenue'), 100); assert.strictEqual(b.get('Fuel'), 30);
  assert.strictEqual(L.accountBalances(js, accts, null, '2026-01-31').get('Business bank account'), 100);
});
t('payments: payable = Dr AP / Cr bank; receivable = Dr bank / Cr AR', () => {
  assert.deepStrictEqual(L.buildPayment('payable', 'B1', '2026-01-02', 113).lines.map((l) => [l.account, l.debit, l.credit]), [['Accounts payable', 113, 0], ['Business bank account', 0, 113]]);
  assert.deepStrictEqual(L.buildPayment('receivable', 'I1', '2026-01-02', 50).lines.map((l) => [l.account, l.debit, l.credit]), [['Business bank account', 50, 0], ['Accounts receivable', 0, 50]]);
  assert.throws(() => L.buildPayment('payable', 'x', '', 5), /payment date/); assert.throws(() => L.buildPayment('payable', 'x', 'd', 0), /greater than zero/);
});
t('manual journal validation', () => {
  const ok = [{ account: 'Fuel', debit: 10 }, { account: 'Business bank account', credit: 10 }];
  assert.strictEqual(L.buildManualJournal('M1', 'd', 'x', ok).debit, 10);
  assert.throws(() => L.buildManualJournal('M1', 'd', 'x', [ok[0]]), /at least two/);
  assert.throws(() => L.buildManualJournal('M1', 'd', 'x', [ok[0], { account: 'Fuel', credit: 9 }]), /out of balance by 1.00/);
  assert.throws(() => L.buildManualJournal('M1', 'd', 'x', [{ account: 'Fuel', debit: 5, credit: 5 }, ok[1]]), /either a debit or a credit/);
  assert.throws(() => L.buildManualJournal('', 'd', 'x', ok), /reference/);
});
const TURO = (o) => ({ status: 'Pending review', reference: '63484884', date: '2026-11-27', desc: 'Turo trip', transactionType: 'turo', tripPrice: 165, salesDiscounts: 4.95, otherEarnings: 62.63, tripTotal: 222.68, fees: 68.27, feeTax: 10.24, hostEarnings: 144.17, ...o });
t('account codes: next free code follows the type range and never collides; labels drop the code when off or blank', () => {
  const acc = [{ code: '1000', type: 'Asset' }, { code: '1500', type: 'Asset' }, { code: '5000', type: 'Expense' }, { code: '', name: 'No code', type: 'Asset' }];
  assert.strictEqual(L.nextAccountCode(acc, 'Asset'), '1510'); assert.strictEqual(L.nextAccountCode(acc, 'Expense'), '5010'); assert.strictEqual(L.nextAccountCode(acc, 'Income'), '4010'); assert.strictEqual(L.nextAccountCode([], 'Equity'), '3010');
  assert.strictEqual(L.nextAccountCode([{ code: '4010', type: 'Expense' }], 'Income'), '4020', 'a code taken by another type is skipped');
  assert.strictEqual(L.accountLabel({ code: '4000', name: 'Rental' }, true), '4000 · Rental'); assert.strictEqual(L.accountLabel({ code: '4000', name: 'Rental' }, false), 'Rental'); assert.strictEqual(L.accountLabel({ name: 'Rental' }, true), 'Rental');
});
t('bulk plan: a consistent parsed receipt is ready and clears to the stated earnings', () => {
  const p = L.planTuroPosting(TURO(), { journals: [], taxCodes: T }); assert.ok(p.ok, p.reason); assert.strictEqual(p.net, 144.17); assert.strictEqual(p.journal.debit, p.journal.credit);
});
t('bulk plan: refuses what a person should look at first', () => {
  const ctx = { journals: [{ ref: 'DUP' }], taxCodes: T }, why = (o) => L.planTuroPosting(TURO(o), ctx);
  assert.match(why({ reference: '' }).reason, /reservation number/); assert.match(why({ reference: ' ' }).reason, /reservation number/); assert.match(why({ date: '' }).reason, /date/);
  assert.match(why({ reference: 'DUP' }).reason, /already exists/); assert.match(why({ status: 'Posted' }).reason, /Already posted/); assert.match(why({ status: 'Rejected' }).reason, /Already rejected/);
  assert.match(why({ settledBy: 'b1' }).reason, /Matched/); assert.match(why({ paid: true }).reason, /paid/);
  assert.match(why({ tripPrice: 0, salesDiscounts: 0, otherEarnings: 0, tripTotal: 0, fees: 0, feeTax: 0, hostEarnings: 0 }).reason, /No figures/);
  assert.match(why({ hostEarnings: 149.17 }).reason, /host earnings/i);     // stated earnings do not equal total - fees - tax
  assert.match(why({ tripTotal: 200 }).reason, /trip total/i);                 // trip price, discounts and extras do not add up
});
t('bulk plan: a receipt read from a photo is never ready until a person has opened it', () => {
  const p = L.planTuroPosting(TURO({ fromPhoto: true }), { journals: [], taxCodes: T }); assert.ok(!p.ok); assert.match(p.reason, /photo/);
});
t('bulk plan: saved line items (edited by hand) are used instead of the parsed figures', () => {
  const p = L.planTuroPosting(TURO({ lineItems: [{ name: 'Trip', kind: 'income', account: 'Rental revenue', amount: 100, taxCode: 'NO-TAX', taxMode: 'none', rate: 0 }] }), { journals: [], taxCodes: T });
  assert.ok(p.ok); assert.strictEqual(p.net, 100);
});
t('bank row posts to any account: deposit and payment, balanced', () => {
  const dep = L.buildBankCategorize({ id: 'b1', date: '2026-01-02', amount: 500, desc: 'Owner top-up' }, "Owner's equity");
  assert.deepStrictEqual(dep.lines.map((l) => [l.account, l.debit, l.credit]), [['Business bank account', 500, 0], ["Owner's equity", 0, 500]]);
  const pay = L.buildBankCategorize({ id: 'b2', date: '2026-01-03', amount: -80.5, desc: 'Fuel' }, 'Fuel');
  assert.deepStrictEqual(pay.lines.map((l) => [l.account, l.debit, l.credit]), [['Fuel', 80.5, 0], ['Business bank account', 0, 80.5]]);
  assert.strictEqual(pay.debit, pay.credit);
  assert.throws(() => L.buildBankCategorize({ id: 'b3', date: 'x', amount: 5 }, ''), /Choose/);
  assert.throws(() => L.buildBankCategorize({ id: 'b3', date: 'x', amount: 5 }, 'Business bank account'), /different/);
});
t('bank row splits tax out of the bank amount', () => {
  const hst = T.find((c) => c.code === 'HST13');
  const pay = L.buildBankCategorize({ id: 'b4', date: '2026-01-03', amount: -113, desc: 'Repairs' }, 'Repairs', null, '', hst);
  assert.deepStrictEqual(pay.lines.map((l) => [l.account, l.debit, l.credit]), [['Repairs', 100, 0], ['HST recoverable', 13, 0], ['Business bank account', 0, 113]]);
  const dep = L.buildBankCategorize({ id: 'b5', date: '2026-01-03', amount: 113, desc: 'Fee' }, 'Rental revenue', null, '', hst);
  assert.deepStrictEqual(dep.lines.map((l) => [l.account, l.debit, l.credit]), [['Business bank account', 113, 0], ['Rental revenue', 0, 100], ['Taxes payable', 0, 13]]);
});
t('bank account list includes banks and credit cards, default first', () => {
  const l = L.bankAccounts([{ name: 'Visa', type: 'Liability', subtype: 'Credit card' }, { name: 'Fuel', type: 'Expense' }, { name: 'Savings', type: 'Asset', subtype: 'Cash and cash equivalents' }, { name: 'Business bank account', type: 'Asset' }]).map((a) => a.name);
  assert.deepStrictEqual(l, ['Business bank account', 'Visa', 'Savings']);
  const j = L.buildBankCategorize({ id: 'b9', date: 'd', amount: -60, desc: 'x' }, 'Fuel', 'Visa');
  assert.deepStrictEqual(j.lines.map((x) => [x.account, x.debit, x.credit]), [['Fuel', 60, 0], ['Visa', 0, 60]]);
});
t('bank row tax excluded adds tax on top', () => {
  const hst = T.find((c) => c.code === 'HST13');
  const pay = L.buildBankCategorize({ id: 'b6', date: 'd', amount: -100, desc: 'Repairs' }, 'Repairs', null, '', hst, 'excluded');
  assert.deepStrictEqual(pay.lines.map((l) => [l.account, l.debit, l.credit]), [['Repairs', 100, 0], ['HST recoverable', 13, 0], ['Business bank account', 0, 113]]);
  assert.strictEqual(pay.debit, 113);
});
t('bank match to a posted expense: already paid links only; open bill posts a payment from the chosen bank', () => {
  const paid = { status: 'Posted', transactionType: 'expense', net: -113, reference: 'E1', paidFrom: 'Visa' };
  assert.deepStrictEqual(L.buildBankMatch({ amount: -113, date: 'd' }, paid, 'Visa'), { link: true });
  const bill = { status: 'Posted', transactionType: 'expense', net: 113, reference: 'E2' };
  const m = L.buildBankMatch({ amount: -113, date: 'd', desc: 'Garage' }, bill, 'Savings');
  assert.strictEqual(m.link, false);
  assert.deepStrictEqual(m.journal.lines.map((l) => [l.account, l.debit, l.credit]), [['Accounts payable', 113, 0], ['Savings', 0, 113]]);
  assert.deepStrictEqual(L.buildBankMatch({ amount: 50, date: 'd' }, { status: 'Posted', transactionType: 'sale', net: 50, reference: 'S1', paid: true }), { link: true });
  assert.throws(() => L.buildBankMatch({ amount: 113 }, bill), /only match/);
});

t('account types: Property, plant and equipment has Cost and Accumulated depreciation sub-types, both Asset accounts', () => {
  const asset = L.ACCOUNT_KINDS.find(([g]) => g === 'Asset')[1].map(([v, label]) => [v, label]);
  assert.ok(asset.some(([v, l]) => v === 'Property, plant and equipment' && /Cost/.test(l)));
  assert.ok(asset.some(([v, l]) => v === 'Accumulated depreciation' && /Accumulated depreciation/.test(l)));
  assert.strictEqual(L.typeOfSub('Accumulated depreciation'), 'Asset');
  assert.strictEqual(L.subOf({ type: 'Asset', name: 'Accumulated Depreciation - trucks' }), 'Accumulated depreciation');
  assert.strictEqual(L.subOf({ type: 'Asset', name: 'Trucks', subtype: 'Property, plant and equipment' }), 'Property, plant and equipment');
});
t('line types follow the account, and stay on the same side of the entry', () => {
  assert.deepStrictEqual(L.sideKinds('expense'), ['expense', 'asset']); assert.deepStrictEqual(L.sideKinds('asset'), ['asset', 'expense']); assert.deepStrictEqual(L.sideKinds('income'), ['income', 'liability']);
  assert.strictEqual(L.kindOfAccount({ type: 'Asset' }), 'asset'); assert.strictEqual(L.kindOfAccount({ type: 'Equity' }), ''); assert.strictEqual(L.kindOfAccount(undefined), '');
});
t('an asset bought on a receipt debits the asset, recovers the tax and credits the bank', () => {
  const { journal } = L.buildJournal('E9', 'd', 'x', [{ name: 'Lift', kind: 'asset', account: 'Equipment', amount: 1000, taxCode: 'HST-13', taxMode: 'exclusive', rate: 13 }], L.DEFAULT_TAX_CODES, 'Business bank account');
  const by = Object.fromEntries(journal.lines.map((l) => [l.account, l.debit - l.credit])); assert.deepStrictEqual(by, { 'Business bank account': -1130, Equipment: 1000, 'HST recoverable': 130 });
});
t('manual journal: warns when accumulated depreciation is not matched by an expense', () => {
  const A = [...L.DEFAULT_ACCOUNTS, { name: 'Tools', type: 'Asset', subtype: 'Property, plant and equipment' }, { name: 'Tools dep', type: 'Asset', subtype: 'Accumulated depreciation' }, { name: 'Vans dep', type: 'Asset', subtype: 'Accumulated depreciation' }];
  const w = (...ls) => L.depreciationWarning(ls.map(([account, debit, credit]) => ({ account, debit, credit })), A);
  assert.match(w(['Tools', 100, 0], ['Tools dep', 0, 100]), /debit is on Tools, which is an asset/);
  assert.match(w(['Vehicle depreciation', 40, 0], ['Tools', 60, 0], ['Tools dep', 0, 100]), /only 40\.00/);
  assert.strictEqual(w(['Vehicle depreciation', 100, 0], ['Tools dep', 0, 100]), '');
  assert.strictEqual(w(['Vehicle depreciation', 100, 0], ['Tools dep', 0, 60], ['Vans dep', 0, 40]), '');
  assert.strictEqual(w(['Vans dep', 100, 0], ['Tools dep', 0, 100]), '');                                             // moved between two depreciation accounts
  assert.strictEqual(w(['Tools dep', 80, 0], ['Business bank account', 20, 0], ['Tools', 0, 100]), '');               // asset sold
  assert.strictEqual(w(['Tools', 100, 0], ['Business bank account', 0, 100]), ''); assert.strictEqual(w(['', 0, 0], ['', 0, 0]), '');
});
t('manual journal: locked while reconciled or matched to the bank, and only that journal', () => {
  const recs = [{ keys: ['MJ-1#0', 'MJ#2#1'] }], bank = [{ matchedJournal: 'MJ-5' }];
  assert.match(L.journalLock('MJ-1', recs, bank), /reconciliation/); assert.match(L.journalLock('MJ#2', recs, bank), /reconciliation/); assert.match(L.journalLock('MJ-5', recs, bank), /Unmatch/);
  assert.strictEqual(L.journalLock('MJ-10', recs, bank), ''); assert.strictEqual(L.journalLock('MJ', recs, bank), ''); assert.strictEqual(L.journalLock('MJ-1', undefined, undefined), '');
});
t('journal history: keeps the earlier version, follows a changed reference, and skips saves that change nothing', () => {
  const j = (ref, n) => ({ ref, date: 'd', description: 'x', manual: true, source: 'Manual', lines: [{ account: 'Fuel', debit: n, credit: 0 }, { account: 'Business bank account', debit: 0, credit: n }] });
  assert.strictEqual(L.journalChange(j('A', 1), j('A', 1), 't'), null); assert.strictEqual(L.journalChange(null, null, 't'), null);
  const src = j('A', 1), e1 = L.journalChange(src, j('A', 2), 't1'); src.lines[0].debit = 99; assert.strictEqual(e1.before.lines[0].debit, 1);   // a copy, not the live journal
  const log = [e1, L.journalChange(j('Z', 5), null, 't2'), L.journalChange(j('A', 2), j('B', 2), 't3'), L.journalChange(j('B', 2), null, 't4'), L.journalChange(null, j('B', 2), 't5')];
  assert.deepStrictEqual(log.map((e) => e.action), ['Edited', 'Deleted', 'Edited', 'Deleted', 'Restored']);
  assert.deepStrictEqual(L.journalHistory(log, 'B').map((e) => e.at), ['t5', 't4', 't3', 't1']); assert.deepStrictEqual(L.journalHistory(log, 'A').map((e) => e.at), ['t1']); assert.deepStrictEqual(L.journalHistory(undefined, 'A'), []);
});
t('receipts and payments use the chosen bank account, and the business account by default', () => {
  const by = (j) => Object.fromEntries(j.lines.map((l) => [l.account, l.debit - l.credit]));
  assert.deepStrictEqual(by(L.buildPayment('receivable', 'I', 'd', 50, '', 'Savings')), { Savings: 50, 'Accounts receivable': -50 });
  assert.deepStrictEqual(by(L.buildPayment('payable', 'I', 'd', 50, '', 'Visa')), { Visa: -50, 'Accounts payable': 50 });
  assert.deepStrictEqual(by(L.buildPayment('receivable', 'I', 'd', 50)), { 'Business bank account': 50, 'Accounts receivable': -50 });
});
console.log(`\n${n} passed`);
