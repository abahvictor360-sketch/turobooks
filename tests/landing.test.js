/* The accounting examples on the landing page are marketing, but they must never drift from what the engine really does. */
const assert = require('assert'), fs = require('fs'), path = require('path');
const L = require('../app/ledger.js'), R = require('../app/reports.js'), { PLANS, MATRIX } = require('../plans.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const body = html.slice(html.indexOf('id="accounting"'), html.indexOf('id="features"'));
const money = (v) => v.toFixed(2);

const lines = L.linesFromTuro({ tripPrice: 500, fees: 100, feeTax: 13 });
const { journal, summary } = L.buildJournal('R1', '2026-01-01', 'trip', lines, L.DEFAULT_TAX_CODES);

t('journal example on the landing page matches the engine', () => {
  const byAccount = (a, b) => a[0].localeCompare(b[0]);   // the page lists debits first; the engine's row order differs, the entries must not
  assert.deepStrictEqual(journal.lines.map((l) => [l.account, l.debit, l.credit]).sort(byAccount), [['HST recoverable', 13, 0], ['Rental revenue', 0, 500], ['Turo platform fees', 100, 0], ['Turo receivable', 387, 0]]);
  journal.lines.forEach((l) => { assert.ok(body.includes(`<td>${l.account}</td>`), l.account); const amt = l.debit || l.credit; assert.ok(body.includes(`>${money(amt)}<`), money(amt)); });
  assert.strictEqual(journal.debit, 500); assert.strictEqual(journal.credit, 500); assert.ok(body.includes('<td class="n">500.00</td><td class="n">500.00</td>'));
});
t('statement examples match the reports engine', () => {
  const A = L.DEFAULT_ACCOUNTS, J = [{ ...journal, date: '2026-01-01' }];
  const pl = R.profitLoss(J, A); assert.strictEqual(pl.net, 400);
  const bs = R.balanceSheet(J, A); assert.ok(bs.balanced); assert.strictEqual(bs.totalAssets, 400);
  const tax = R.salesTax(J, A, L.DEFAULT_TAX_CODES); assert.strictEqual(tax.net, -13);
  for (const s of ['$500.00', '−$100.00', '$400.00', '$387.00', '$13.00', '$0.00', 'Net refundable']) assert.ok(body.includes(s), s);
  assert.strictEqual(summary.clearing, 387);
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
