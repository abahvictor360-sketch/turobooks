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
  const j = L.buildBankMatch({ amount: 387, date: '2026-01-05', desc: 'Turo payout' }, { status: 'Posted', net: 387, reference: 'R1' });
  assert.strictEqual(j.ref, 'BANK-R1'); assert.deepStrictEqual(j.lines.map((l) => [l.account, l.debit, l.credit]), [['Business bank account', 387, 0], ['Turo receivable', 0, 387]]);
});
t('bank match refuses withdrawals, unposted transactions and amount mismatches', () => {
  const tx = { status: 'Posted', net: 387, reference: 'R1' };
  assert.throws(() => L.buildBankMatch({ amount: -387 }, tx), /Only deposits/);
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
console.log(`\n${n} passed`);
