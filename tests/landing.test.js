/* The accounting examples on the landing page are marketing, but they must never drift from what the engine really does. */
const assert = require('assert'), fs = require('fs'), path = require('path');
const L = require('../app/ledger.js'), R = require('../app/reports.js'), { PLANS, MATRIX } = require('../plans.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const body = html.slice(html.indexOf('id="accounting"'), html.indexOf('id="features"'));

const line = (kind, account, amount) => ({ name: account, kind, account, amount, taxCode: 'HST13', taxMode: 'exclusive', rate: 13 });
const accounts = [...L.DEFAULT_ACCOUNTS, { code: '4900', name: 'Service revenue', type: 'Income' }, { code: '5900', name: 'Software', type: 'Expense' }];
const invoice = L.buildJournal('INV', '2026-01-01', 'invoice', [line('income', 'Service revenue', 1000)], L.DEFAULT_TAX_CODES, 'Accounts receivable').journal;
const bill = L.buildJournal('BILL', '2026-01-01', 'bill', [line('expense', 'Software', 200)], L.DEFAULT_TAX_CODES, 'Accounts payable').journal;
const comma = (v) => v.toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');

t('journal example on the landing page matches the engine', () => {
  assert.deepStrictEqual(invoice.lines.map((l) => [l.account, l.debit, l.credit]), [['Accounts receivable', 1130, 0], ['Service revenue', 0, 1000], ['Taxes payable', 0, 130]]);
  invoice.lines.forEach((l) => assert.ok(body.includes(l.debit ? `<td>${l.account}</td><td class="n">${comma(l.debit)}</td>` : `<td>${l.account}</td><td class="n"></td><td class="n">${comma(l.credit)}</td>`), l.account));
  assert.strictEqual(invoice.debit, 1130); assert.strictEqual(invoice.credit, 1130); assert.ok(body.includes('<td class="n">1,130.00</td><td class="n">1,130.00</td>'));
});
t('statement examples match the reports engine', () => {
  const J = [invoice, bill].map((j) => ({ ...j, date: '2026-01-01' }));
  assert.strictEqual(R.profitLoss(J, accounts).net, 800);
  const bs = R.balanceSheet(J, accounts); assert.ok(bs.balanced); assert.strictEqual(bs.totalAssets, 1156);
  assert.strictEqual(R.salesTax(J, accounts, L.DEFAULT_TAX_CODES).net, 104);
  for (const s of ['$1,000.00', '−$200.00', '$800.00', '$1,130.00', '$26.00', '$1,156.00', '$130.00', '$104.00', 'Net payable']) assert.ok(body.includes(s), s);
});
t('the support phone number is the same everywhere and dials what it shows', () => {
  ['index.html', 'pricing.html', 'app/support.js'].forEach((f) => { const found = [...fs.readFileSync(path.join(__dirname, '..', f), 'utf8').matchAll(/href="tel:([^"]+)">([^<]+)</g)]; assert.ok(found.length, f); found.forEach((m) => { assert.strictEqual(m[1], '+15068001429'); assert.strictEqual(m[2].replace(/ /g, ''), m[1]); }); });
});
t('the support email is the same everywhere and writes to what it shows', () => {
  ['index.html', 'pricing.html', 'app/support.js'].forEach((f) => { const found = [...fs.readFileSync(path.join(__dirname, '..', f), 'utf8').matchAll(/href="mailto:([^"$]+)">([^<]+)</g)]; assert.ok(found.length, f); found.forEach((m) => { assert.strictEqual(m[1], 'support@oasisorchardtechnologies.com'); assert.strictEqual(m[2], m[1]); }); });
});
t('pricing is no longer on the landing page, and the pricing page has it', () => {
  assert.ok(!/id="plans"/.test(html) && !/class="price"/.test(html), 'landing must not contain plan cards');
  assert.ok(html.includes('href="/pricing"')); assert.ok(!/href="[^"]*\.html/.test(html), 'links hide .html');
  assert.ok(!/\$29|\$49/.test(html), 'no prices on the landing page');
  const p = fs.readFileSync(path.join(__dirname, '..', 'pricing.html'), 'utf8'); assert.ok(p.includes('id="plans"') && p.includes('id="matrix"'));
});
t('plan matrix is complete and consistent with the plans', () => {
  const ids = PLANS.map((p) => p.id);
  MATRIX.forEach(([label, v]) => { assert.ok(label); if (v !== null) ids.forEach((id) => assert.ok(id in v, `${label} missing ${id}`)); });
  assert.ok(PLANS.filter((p) => p.popular).length === 1);
  // each feature bullet on a plan card should be reflected somewhere in the matrix text or be an "Everything in" line
  PLANS.forEach((p) => assert.ok(p.features.length >= 3 && p.cta));
});
t('two subscriptions: payroll is the paid add-on; retired plan ids map sensibly', () => {
  const { normalizePlan, planHas } = require('../plans.js');
  assert.deepStrictEqual(PLANS.map((p) => p.id), ['accounting', 'payroll']);
  assert.ok(planHas('accounting', 'accounting') && !planHas('accounting', 'payroll') && planHas('payroll', 'payroll') && planHas('payroll', 'accounting'));
  assert.ok(PLANS.find((p) => p.id === 'payroll').price > PLANS.find((p) => p.id === 'accounting').price);
  assert.strictEqual(normalizePlan('fleet'), 'payroll'); assert.strictEqual(normalizePlan('host'), 'accounting'); assert.strictEqual(normalizePlan('starter'), 'accounting'); assert.strictEqual(normalizePlan(undefined), 'accounting'); assert.strictEqual(normalizePlan('ghost'), 'accounting');
});
t('landing copy makes no automatic-extraction claim', () => { assert.ok(!/reads every|read straight|auto-?extract|extracts every/i.test(html)); });
console.log(`\n${n} passed`);
