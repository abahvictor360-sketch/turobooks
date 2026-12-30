const assert = require('assert'), S = require('../app/setup.js'), L = require('../app/ledger.js'), P = require('../app/payroll.js'), R = require('../app/reports.js'), E = require('../app/expense-receipt.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const fresh = () => ({ transactions: [], accounts: L.DEFAULT_ACCOUNTS.map((a) => ({ ...a })) });
t('every type has valid accounts: unique names and codes, known sub-types, the accounts the engine posts to', () => S.TYPES.forEach(({ id }) => {
  const a = S.starterAccounts(id), all = [...a, ...P.PAYROLL_ACCOUNTS.map(([code, name]) => ({ code, name }))];
  assert.strictEqual(new Set(all.map((x) => x.name)).size, all.length, id); assert.strictEqual(new Set(all.map((x) => x.code)).size, all.length, id + ' codes');
  a.forEach((x) => { if (x.subtype) assert.strictEqual(L.subOf(x), x.subtype, x.name); if (x.contraOf) assert.ok(a.some((y) => y.name === x.contraOf)); });
  L.SYSTEM_ACCOUNTS.filter((s) => s !== 'Turo receivable' || id === 'vehicles').forEach((s) => assert.ok(a.some((x) => x.name === s), id + ' ' + s));
  assert.ok(a.some((x) => x.type === 'Income'));
}));
t('only car rental gets Turo accounts, and it keeps the original list', () => {
  assert.deepStrictEqual(S.starterAccounts('vehicles'), L.DEFAULT_ACCOUNTS); assert.deepStrictEqual(S.starterAccounts(undefined), L.DEFAULT_ACCOUNTS);
  S.TYPES.filter((x) => x.id !== 'vehicles').forEach((x) => assert.ok(!S.starterAccounts(x.id).some((a) => /turo|rental/i.test(a.name)), x.id));
});
t('pages: older workspaces see everything; existing records are never hidden', () => {
  assert.deepStrictEqual(S.features(undefined, fresh()), { turo: true, vehicles: true }); assert.deepStrictEqual(S.features('services', fresh()), { turo: false, vehicles: false });
  assert.deepStrictEqual(S.features('trades', fresh()), { turo: false, vehicles: true }); assert.deepStrictEqual(S.features('vehicles', fresh()), { turo: true, vehicles: true });
  assert.strictEqual(S.features('services', { transactions: [{ transactionType: 'turo' }] }).turo, true); assert.strictEqual(S.features('services', { transactions: [{ transactionType: 'sale' }] }).turo, false);
  assert.strictEqual(S.features('services', { transactions: [], vehicles: [{ name: 'Van' }] }).vehicles, true);
});
t('starter accounts are swapped only in an untouched workspace', () => {
  assert.ok(S.isPristine(fresh())); const a = fresh(); a.accounts.push({ name: 'Mine', type: 'Expense' }); assert.ok(!S.isPristine(a));
  const b = fresh(); b.accounts[3].name = 'Renamed'; assert.ok(!S.isPristine(b)); assert.ok(!S.isPristine({ ...fresh(), customers: [{}] }));
});
t('switching to car rental later adds only what is missing, with free codes', () => {
  const have = S.starterAccounts('retail'), add = S.missingAccounts('vehicles', have), all = [...have, ...add];
  assert.ok(add.some((a) => a.name === 'Turo platform fees') && !add.some((a) => a.name === 'Advertising')); assert.strictEqual(new Set(all.map((a) => a.code)).size, all.length); assert.strictEqual(new Set(all.map((a) => a.name)).size, all.length);
});
t('form defaults: the usual account when it exists, else the first of its type', () => {
  assert.strictEqual(S.defaultAccount(L.DEFAULT_ACCOUNTS, 'Income', ['Rental revenue']), 'Rental revenue'); assert.strictEqual(S.defaultAccount(S.starterAccounts('retail'), 'Income', ['Rental revenue']), 'Sales'); assert.strictEqual(S.defaultAccount([], 'Income', []), '');
});
t('equipment and its depreciation sit together on the balance sheet', () => {
  const A = S.starterAccounts('services'), j = L.buildManualJournal ? [{ ref: 'a', date: '2026-01-01', lines: [{ account: 'Equipment', debit: 100, credit: 0 }, { account: "Owner's equity", debit: 0, credit: 100 }] }, { ref: 'b', date: '2026-01-02', lines: [{ account: 'Depreciation', debit: 10, credit: 0 }, { account: 'Equipment - Accumulated depreciation', debit: 0, credit: 10 }] }] : [];
  const bs = R.balanceSheet(j, A); assert.ok(bs.balanced); assert.strictEqual(bs.totalAssets, 90);
});
t('a receipt with no matching account goes to General expenses, not cost of goods sold', () => {
  const tx = {}, p = { account: 'Vehicle cleaning', label: 'Cleaning', net: 10, tax: 0, total: 10, warnings: [] }; E.applyTo(tx, p, { accounts: S.starterAccounts('retail'), taxCodes: L.DEFAULT_TAX_CODES }); assert.strictEqual(tx.lineItems[0].account, 'General expenses');
  E.applyTo(tx, { ...p, account: 'Vehicle insurance' }, { accounts: S.starterAccounts('retail'), taxCodes: L.DEFAULT_TAX_CODES }); assert.strictEqual(tx.lineItems[0].account, 'Insurance');
});
console.log(`\n${n} passed`);
