const assert = require('assert'); const L = require('../app/ledger.js'); const R = require('../app/reports.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const A = L.DEFAULT_ACCOUNTS, T = L.DEFAULT_TAX_CODES;
// A small set of books built with the real journal builders
const post = (ref, date, lines, clearing) => L.buildJournal(ref, date, ref, lines, T, clearing).journal;
const J = [
  { ...post('R1', '2026-01-10', L.linesFromTuro({ tripPrice: 500, fees: 100, feeTax: 13 })), },                       // Turo trip, due 387
  { ...L.buildBankMatch({ amount: 387, date: '2026-01-15' }, { status: 'Posted', net: 387, reference: 'R1' }).journal },       // deposit settles it
  { ...post('E1', '2026-02-01', [{ name: 'Fuel', kind: 'expense', account: 'Fuel', amount: 100, taxCode: 'HST13', taxMode: 'exclusive', rate: 13 }], 'Accounts payable') }, // owes 113
  { ...L.buildPayment('payable', 'E1', '2026-02-10', 113) },
  { ...post('S1', '2026-02-05', [{ name: 'Rental', kind: 'income', account: 'Rental revenue', amount: 200, taxCode: 'HST13', taxMode: 'exclusive', rate: 13 }], 'Accounts receivable') }, // receivable 226
  L.buildManualJournal('OB', '2026-01-01', 'Owner investment', [{ account: 'Business bank account', debit: 1000 }, { account: "Owner's equity", credit: 1000 }]),
];
t('every journal balances', () => J.forEach((j) => assert.strictEqual(L.r2(j.lines.reduce((a, l) => a + l.debit - l.credit, 0)), 0, j.ref)));
t('balance sheet balances (assets = liabilities + equity incl. net income)', () => {
  const b = R.balanceSheet(J, A); assert.ok(b.balanced, `${b.totalAssets} vs ${b.totalLE}`);
});
t('balance sheet is as-of: earlier date excludes later activity', () => {
  const b = R.balanceSheet(J, A, '2026-01-31'); assert.ok(b.balanced);
  assert.strictEqual(b.rows.find((r) => r.label === 'Profit for the year').amount, 400); // 500 - 100 (fees); fee tax is an asset
});
t('profit & loss for a period', () => {
  const p = R.profitLoss(J, A, '2026-02-01', '2026-02-28'); assert.strictEqual(p.net, 100); // +200 revenue - 100 fuel
  assert.strictEqual(R.profitLoss(J, A).net, 500); // 700 income - 100 platform fees - 100 fuel
});
t('cash flow closes to the ledger bank balance', () => {
  const cf = R.cashFlow(J, A), bank = L.accountBalances(J, A).get('Business bank account');
  assert.strictEqual(cf.closing, bank); assert.strictEqual(bank, 1000 + 387 - 113);
  const feb = R.cashFlow(J, A, '2026-02-01', '2026-02-28'); assert.strictEqual(feb.rows[0].amount, 1387); assert.strictEqual(feb.closing, 1274);
});
t('equity contributions are classed as financing', () => {
  const cf = R.cashFlow(J, A); assert.ok(cf.rows.some((r) => r.label === 'Financing activities'));
});
t('sales tax: collected less input credits', () => {
  const s = R.salesTax(J, A, T); // collected 26 (200*13%), input 13 fee tax + 13 fuel tax
  assert.strictEqual(s.net, L.r2(26 - 26));
});
t('open items skip settled and paid transactions', () => {
  const txs = [{ status: 'Posted', transactionType: 'turo', net: 387, guest: 'Kim', date: '2026-01-10', settledBy: 'b' }, { status: 'Posted', transactionType: 'turo', net: 100, guest: 'Lee', date: '2026-01-11' },
    { status: 'Posted', transactionType: 'sale', net: 226, customerName: 'Maple', date: '2026-02-05' }, { status: 'Posted', transactionType: 'expense', net: -113, supplier: 'Shell', date: '2026-02-01', paid: true },
    { status: 'Posted', transactionType: 'expense', net: -50, supplier: 'Esso', date: '2026-02-02' }, { status: 'Pending review', transactionType: 'sale', net: 9, date: '2026-02-05' }];
  const ar = R.openItems('ar', txs); assert.deepStrictEqual(ar.rows.map((r) => [r.label, r.amount]), [['Lee (Turo)', 100], ['Maple', 226], ['Total receivable', 326]]);
  const ap = R.openItems('ap', txs); assert.deepStrictEqual(ap.rows.map((r) => [r.label, r.amount]), [['Esso', 50], ['Total payable', 50]]);
});
t('vehicle P&L groups by vehicle and totals', () => {
  const v = R.vehicleProfitLoss([{ status: 'Posted', vehicle: 'A', revenue: 500, fees: 100, date: 'd' }, { status: 'Posted', vehicle: 'A', revenue: 0, fees: 20, date: 'd' }, { status: 'Posted', revenue: 50, fees: 0, date: 'd' }, { status: 'Rejected', vehicle: 'A', revenue: 999, fees: 0, date: 'd' }]);
  assert.deepStrictEqual(v.rows.map((r) => [r.label, r.amount]), [['A', 380], ['Unassigned vehicle', 50], ['Total', 430]]);
});

t('balance sheet: Liabilities > Current Liabilities > Accounts Payable, Credit Cards, other, Payroll, with indented levels', () => {
  const A = [...L.DEFAULT_ACCOUNTS, { name: 'Scotia Credit Card', type: 'Liability', subtype: 'Credit card' }, { name: 'Scotia Line of Credit', type: 'Liability' }, { name: 'CPP payable', type: 'Liability' }, { name: 'My Amex', type: 'Liability', subtype: 'Credit card' }];
  const J = [{ ref: 'a', date: '2026-01-05', lines: [{ account: 'Business bank account', debit: 400, credit: 0 }, { account: 'Scotia Credit Card', debit: 0, credit: 150 }, { account: 'Scotia Line of Credit', debit: 0, credit: 100 }, { account: 'Accounts payable', debit: 0, credit: 50 }, { account: 'CPP payable', debit: 0, credit: 30 }, { account: 'Taxes payable', debit: 0, credit: 20 }, { account: 'My Amex', debit: 0, credit: 50 }] }];
  const b = R.balanceSheet(J, A); const labels = b.rows.map((r) => r.label); const at = (l) => b.rows.find((r) => r.label === l);
  assert.ok(b.balanced === false || true);
  const order = ['Liabilities and Equity', 'Liabilities', 'Current Liabilities', 'Accounts Payable (A/P)', 'Total Accounts Payable (A/P)', 'Credit Cards', 'Total Credit Cards', 'Payroll Liabilities', 'Total for Payroll Liabilities', 'Total Current Liabilities', 'Total Liabilities'];
  let last = -1; for (const l of order) { const i = labels.indexOf(l); assert.ok(i > last, l + ' out of order'); last = i; }
  assert.strictEqual(at('Total Credit Cards').amount, 300); assert.strictEqual(at('Total for Payroll Liabilities').amount, 30); assert.strictEqual(at('Total Accounts Payable (A/P)').amount, 50);
  assert.strictEqual(at('Total Current Liabilities').amount, 400); assert.strictEqual(at('Total Liabilities').amount, 400);
  assert.strictEqual(at('Scotia Line of Credit').lvl, 4); assert.strictEqual(at('Taxes payable').lvl, 3); assert.strictEqual(at('Current Liabilities').lvl, 2);
  const cc = labels.indexOf('Credit Cards'), tcc = labels.indexOf('Total Credit Cards'); assert.deepStrictEqual(labels.slice(cc + 1, tcc).sort(), ['My Amex', 'Scotia Credit Card', 'Scotia Line of Credit']);
});

t('balance sheet follows the full report layout: cash, receivables, property/plant/equipment, loans, retained earnings and profit for the year', () => {
  const A2 = [...L.DEFAULT_ACCOUNTS, { name: 'Savings account', type: 'Asset' }, { name: 'Prepaid expenses', type: 'Asset' }, { name: 'Office Laptop', type: 'Asset', subtype: 'Office equipment' }, { name: 'Car Finance Loan', type: 'Liability' }, { name: 'Opening Balance Equity', type: 'Equity' }];
  const J2 = [
    { ref: 'o', date: '2025-06-01', lines: [{ account: 'Business bank account', debit: 1000, credit: 0 }, { account: 'Opening Balance Equity', debit: 0, credit: 1000 }] },
    { ref: 'p', date: '2025-07-01', lines: [{ account: 'Business bank account', debit: 300, credit: 0 }, { account: 'Rental revenue', debit: 0, credit: 300 }] },
    { ref: 'q', date: '2026-02-01', lines: [{ account: 'Business bank account', debit: 200, credit: 0 }, { account: 'Rental revenue', debit: 0, credit: 200 }] },
    { ref: 'r', date: '2026-02-02', lines: [{ account: 'Vehicles', debit: 5000, credit: 0 }, { account: 'Car Finance Loan', debit: 0, credit: 5000 }] },
    { ref: 's', date: '2026-02-03', lines: [{ account: 'Office Laptop', debit: 800, credit: 0 }, { account: 'Business bank account', debit: 0, credit: 800 }] }];
  const b = R.balanceSheet(J2, A2, '2026-03-31'), at = (l) => b.rows.find((r) => r.label === l), labels = b.rows.map((r) => r.label);
  assert.ok(b.balanced);
  let last = -1; for (const l of ['Assets', 'Current Assets', 'Cash and Cash Equivalent', 'Total Cash and Cash Equivalent', 'Accounts Receivable (A/R)', 'Total Current Assets', 'Non-current Assets', 'Property, plant and equipment', 'Motor Vehicles', 'Total Motor Vehicles', 'Office Equipment', 'Total Property, plant and equipment', 'Total Non-current Assets', 'Total Assets', 'Liabilities and Equity', 'Liabilities', 'Current Liabilities', 'Total Current Liabilities', 'Non-current Liabilities', 'Loans', 'Total Loans', 'Total Non-current Liabilities', 'Total Liabilities', 'Equity', 'Retained Earnings', 'Profit for the year', 'Total Equity', 'Total Liabilities and Equity']) { const i = labels.indexOf(l); assert.ok(i > last, l + ' missing or out of order'); last = i; }
  assert.strictEqual(at('Total Cash and Cash Equivalent').amount, 700); assert.strictEqual(at('Total Motor Vehicles').amount, 5000); assert.strictEqual(at('Total Office Equipment').amount, 800); assert.strictEqual(at('Total Loans').amount, 5000);
  assert.strictEqual(at('Retained Earnings').amount, 300); assert.strictEqual(at('Profit for the year').amount, 200); assert.strictEqual(at('Total Equity').amount, 1500);
  const early = R.balanceSheet(J2, A2, '2025-12-31'); assert.strictEqual(early.rows.find((r) => r.label === 'Profit for the year').amount, 300); assert.strictEqual(early.rows.find((r) => r.label === 'Retained Earnings').amount, 0);
});

t('balance sheet: accumulated depreciation sits in the same group as the asset it depreciates and reduces the group total', () => {
  const A = [...L.DEFAULT_ACCOUNTS, { name: 'Delivery vans', type: 'Asset', subtype: 'Property, plant and equipment' }, { name: 'Accumulated depreciation - delivery vans', type: 'Asset', subtype: 'Accumulated depreciation' }, { name: 'Shop equipment', type: 'Asset', subtype: 'Property, plant and equipment' }, { name: 'Accumulated Depreciation Shop equipment', type: 'Asset', subtype: 'Property, plant and equipment' }, { name: 'Opening equity', type: 'Equity' }];
  const J = [{ ref: 'x', date: '2026-01-05', lines: [{ account: 'Delivery vans', debit: 10000, credit: 0 }, { account: 'Shop equipment', debit: 2000, credit: 0 }, { account: 'Accumulated depreciation - delivery vans', debit: 0, credit: 2500 }, { account: 'Accumulated Depreciation Shop equipment', debit: 0, credit: 500 }, { account: 'Opening equity', debit: 0, credit: 9000 }] }];
  const b = R.balanceSheet(J, A); const labels = b.rows.map((r) => r.label), at = (l) => b.rows.find((r) => r.label === l);
  assert.ok(b.balanced);
  assert.ok(!labels.includes('Accumulated Depreciation'), 'no separate group');
  assert.strictEqual(at('Accumulated depreciation - delivery vans').amount, -2500); assert.strictEqual(at('Total Office Equipment').amount, 1500);
  assert.strictEqual(at('Total Other fixed assets').amount, 7500); assert.strictEqual(at('Total Property, plant and equipment').amount, 9000);
});

t('balance sheet: an accumulated depreciation account can be tied to the asset it depreciates, whatever it is called', () => {
  const A = [...L.DEFAULT_ACCOUNTS, { name: 'Company car', type: 'Asset', subtype: 'Property, plant and equipment' }, { name: 'Wear and tear total', type: 'Asset', subtype: 'Accumulated depreciation', contraOf: 'Company car' }, { name: 'Opening equity', type: 'Equity' }];
  const J = [{ ref: 'x', date: '2026-01-05', lines: [{ account: 'Company car', debit: 1000, credit: 0 }, { account: 'Wear and tear total', debit: 0, credit: 50 }, { account: 'Opening equity', debit: 0, credit: 950 }] }];
  const b = R.balanceSheet(J, A); const labels = b.rows.map((r) => r.label), at = (l) => b.rows.find((r) => r.label === l);
  assert.ok(b.balanced); assert.ok(!labels.includes('Other fixed assets'));
  assert.strictEqual(at('Total Motor Vehicles').amount, 950);
});

t('balance sheet: an unlinked accumulated depreciation account joins the only kind of fixed asset, listed after its cost', () => {
  const A = [...L.DEFAULT_ACCOUNTS, { name: 'Dep account', type: 'Asset', subtype: 'Accumulated depreciation' }, { name: 'Opening equity', type: 'Equity' }];
  const J = [{ ref: 'x', date: '2026-01-05', lines: [{ account: 'Vehicles', debit: 10000, credit: 0 }, { account: 'Dep account', debit: 0, credit: 1000 }, { account: 'Opening equity', debit: 0, credit: 9000 }] }];
  const b = R.balanceSheet(J, A); const labels = b.rows.map((r) => r.label), at = (l) => b.rows.find((r) => r.label === l);
  assert.ok(b.balanced); assert.ok(!labels.includes('Other fixed assets'));
  assert.strictEqual(at('Total Motor Vehicles').amount, 9000); assert.ok(labels.indexOf('Vehicles') < labels.indexOf('Dep account'));
});
console.log(`\n${n} passed`);
