/* Stripe billing helpers (supabase/functions/_shared/billing.js). Run: node tests/billing.test.js */
const assert = require('assert');
(async () => {
  const B = await import('../supabase/functions/_shared/billing.js'); let n = 0;
  const t = async (name, fn) => { try { await fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL ' + name + '\n' + e.stack); process.exit(1); } };
  await t('lookup keys round-trip and reject anything else', () => {
    for (const p of B.PLAN_IDS) for (const i of B.INTERVALS) assert.deepStrictEqual(B.parseLookupKey(B.lookupKey(p, i)), { plan: p, interval: i });
    ['', null, 'turobook_fleet_monthly', 'x_accounting_monthly', 'turobook_payroll_weekly'].forEach((k) => assert.strictEqual(B.parseLookupKey(k), null));
  });
  await t('form encoding nests, indexes arrays and skips empties', () => {
    const f = B.stripeForm({ mode: 'subscription', line_items: [{ price: 'price_1', quantity: 1 }], subscription_data: { metadata: { owner: 'u' }, trial_period_days: 14 }, nothing: undefined, none: null });
    const p = new URLSearchParams(f); assert.strictEqual(p.get('line_items[0][price]'), 'price_1'); assert.strictEqual(p.get('subscription_data[metadata][owner]'), 'u');
    assert.strictEqual(p.get('subscription_data[trial_period_days]'), '14'); assert.ok(!p.has('nothing') && !p.has('none'));
  });
  await t('webhook signature: valid passes; tampered body, wrong secret, stale and missing fail', async () => {
    const body = '{"id":"evt_1"}', now = 1_800_000_000_000, ts = now / 1000, good = await B.signForTest(body, 'whsec_a', ts);
    assert.ok(await B.verifyStripeSignature(body, good, 'whsec_a', now));
    assert.ok(!(await B.verifyStripeSignature(body + ' ', good, 'whsec_a', now)));
    assert.ok(!(await B.verifyStripeSignature(body, good, 'whsec_b', now)));
    assert.ok(!(await B.verifyStripeSignature(body, await B.signForTest(body, 'whsec_a', ts - 1000), 'whsec_a', now)), 'older than 5 minutes');
    assert.ok(!(await B.verifyStripeSignature(body, '', 'whsec_a', now)) && !(await B.verifyStripeSignature(body, good, '', now)) && !(await B.verifyStripeSignature('', good, 'whsec_a', now)));
    assert.ok(!(await B.verifyStripeSignature(body, 't=abc,v1=00', 'whsec_a', now)));
    assert.ok(await B.verifyStripeSignature(body, good + ',v1=deadbeef', 'whsec_a', now), 'any matching v1 is enough (key rotation)');
  });
  const OWNER = '11111111-2222-3333-4444-555555555555';
  const sub = (o = {}) => ({ id: 'sub_1', customer: 'cus_1', status: 'trialing', trial_end: 1_800_000_000, current_period_end: 1_800_086_400, cancel_at_period_end: false, metadata: { owner: OWNER },
    items: { data: [{ price: { lookup_key: 'turobook_payroll_yearly' } }] }, ...o });
  await t('subscription maps to the plan from the PRICE, never from client-supplied metadata', () => {
    const a = B.subscriptionArgs(sub({ metadata: { owner: OWNER, plan: 'accounting' } }), 1_800_000_100);
    assert.strictEqual(a.p_plan, 'payroll'); assert.strictEqual(a.p_interval, 'yearly'); assert.strictEqual(a.p_status, 'trialing'); assert.strictEqual(a.p_owner, OWNER);
    assert.strictEqual(a.p_customer, 'cus_1'); assert.strictEqual(a.p_cancel, false); assert.strictEqual(a.p_trial_end, new Date(1_800_000_000_000).toISOString());
  });
  await t('newer Stripe API shape (period end on the item) and expanded customer both work', () => {
    const s = sub({ current_period_end: undefined, customer: { id: 'cus_9' } }); s.items.data[0].current_period_end = 1_800_172_800;
    const a = B.subscriptionArgs(s, 1); assert.strictEqual(a.p_period_end, new Date(1_800_172_800_000).toISOString()); assert.strictEqual(a.p_customer, 'cus_9');
  });
  await t('foreign prices are ignored; a bad owner id is dropped so the customer lookup is used', () => {
    assert.strictEqual(B.subscriptionArgs(sub({ items: { data: [{ price: { lookup_key: 'other_app_monthly' } }] } }), 1), null);
    assert.strictEqual(B.subscriptionArgs(sub({ items: { data: [] } }), 1), null);
    assert.strictEqual(B.subscriptionArgs(sub({ metadata: { owner: "1'; drop table x" } }), 1).p_owner, null);
  });
  await t('deleted/cancelled keeps its status so access ends', () => {
    const a = B.subscriptionArgs(sub({ status: 'canceled', cancel_at_period_end: true }), 1); assert.strictEqual(a.p_status, 'canceled'); assert.ok(!B.LIVE_STATUSES.includes(a.p_status));
  });
  console.log(`\n${n} billing tests passed`);
})();
