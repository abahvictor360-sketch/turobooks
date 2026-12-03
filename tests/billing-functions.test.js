/* Drives the three Edge Functions end to end with Deno and fetch faked. Run: node tests/billing-functions.test.js (Node 22.18+ reads the .ts files directly). */
const assert = require('assert'); const path = require('path'); const { pathToFileURL } = require('url');
const ENV = { SUPABASE_URL: 'https://sb.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_t', SITE_URL: 'https://site.test/' };
const OWNER = '11111111-2222-3333-4444-555555555555';
let handler, calls, state;
globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: (k) => ENV[k] } };
const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
globalThis.fetch = async (url, init = {}) => {
  url = String(url); calls.push({ url, init });
  if (url.endsWith('/auth/v1/user')) return state.user ? reply(state.user) : reply({}, 401);
  if (url.includes('/rest/v1/turobook_subscriptions?')) return reply(state.row ? [state.row] : []);
  if (url.includes('/rest/v1/rpc/')) return reply(true);
  if (url.includes('api.stripe.com/v1/prices')) return reply({ data: state.price ? [{ id: 'price_1' }] : [] });
  if (url.endsWith('/v1/customers')) return reply({ id: 'cus_new' });
  if (url.endsWith('/v1/checkout/sessions')) return reply({ url: 'https://checkout.test/s' });
  if (url.endsWith('/v1/billing_portal/sessions')) return reply({ url: 'https://portal.test/s' });
  if (url.includes('/v1/subscriptions/sub_1')) return reply({ id: 'sub_1', customer: 'cus_1', status: 'trialing', trial_end: 1800000000, current_period_end: 1800086400, metadata: {}, items: { data: [{ price: { lookup_key: 'turobook_accounting_monthly' } }] } });
  throw new Error('unexpected fetch ' + url);
};
const load = async (f) => { await import(pathToFileURL(path.join(__dirname, '..', 'supabase/functions', f, 'index.ts')).href + '?' + Math.random()); return handler; };
const post = (body, headers = { Authorization: 'Bearer jwt' }) => new Request('https://fn.test/', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const fresh = (o = {}) => { calls = []; state = { user: { id: OWNER, email: 'a@b.c', email_confirmed_at: '2026-01-01' }, price: true, row: null, ...o }; };
const rpcCalls = () => calls.filter((c) => c.url.includes('/rpc/'));
(async () => {
  const B = await import('../supabase/functions/_shared/billing.js'); let n = 0;
  const t = async (name, fn) => { try { await fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL ' + name + '\n' + e.stack); process.exit(1); } };

  const checkout = await load('turobook-checkout');
  await t('checkout: creates the customer, then a session with a 14-day trial for a first-time account', async () => {
    fresh(); const r = await checkout(post({ plan: 'payroll', interval: 'yearly' })); assert.strictEqual(r.status, 200); assert.strictEqual((await r.json()).url, 'https://checkout.test/s');
    assert.ok(calls.some((c) => c.url.includes('lookup_keys[]=turobook_payroll_yearly')));
    const s = new URLSearchParams(calls.find((c) => c.url.endsWith('/checkout/sessions')).init.body);
    assert.strictEqual(s.get('subscription_data[trial_period_days]'), '14'); assert.strictEqual(s.get('client_reference_id'), OWNER); assert.strictEqual(s.get('customer'), 'cus_new');
    assert.strictEqual(s.get('subscription_data[metadata][owner]'), OWNER); assert.strictEqual(s.get('success_url'), 'https://site.test/app?billing=success#/billing');
    assert.strictEqual(rpcCalls()[0].url.split('/').pop(), 'turobook_set_customer');
  });
  await t('checkout: no second free trial once the account has had a subscription; existing customer reused', async () => {
    fresh({ row: { stripe_customer_id: 'cus_old', stripe_subscription_id: 'sub_old', status: 'canceled', plan: 'accounting' } });
    const r = await checkout(post({ plan: 'accounting', interval: 'monthly' })); assert.strictEqual(r.status, 200);
    const s = new URLSearchParams(calls.find((c) => c.url.endsWith('/checkout/sessions')).init.body); assert.ok(!s.has('subscription_data[trial_period_days]')); assert.strictEqual(s.get('customer'), 'cus_old');
    assert.ok(!calls.some((c) => c.url.endsWith('/v1/customers')));
  });
  await t('checkout: refuses unknown plans, signed-out and unconfirmed users, live subscribers, and missing Stripe prices', async () => {
    fresh(); assert.strictEqual((await checkout(post({ plan: 'fleet', interval: 'monthly' }))).status, 400); assert.strictEqual((await checkout(post({ plan: 'payroll', interval: 'weekly' }))).status, 400); assert.strictEqual((await checkout(post('not json'))).status, 400);
    fresh({ user: null }); assert.strictEqual((await checkout(post({ plan: 'payroll', interval: 'monthly' }))).status, 401);
    fresh(); assert.strictEqual((await checkout(post({ plan: 'payroll', interval: 'monthly' }, {}))).status, 401);
    fresh({ user: { id: OWNER, email: 'a@b.c', email_confirmed_at: null } }); assert.strictEqual((await checkout(post({ plan: 'payroll', interval: 'monthly' }))).status, 401);
    fresh({ row: { stripe_customer_id: 'c', stripe_subscription_id: 's', status: 'active', plan: 'accounting' } }); const r = await checkout(post({ plan: 'payroll', interval: 'monthly' })); assert.strictEqual(r.status, 409); assert.strictEqual((await r.json()).error, 'already_subscribed');
    fresh({ price: false }); assert.strictEqual((await checkout(post({ plan: 'payroll', interval: 'monthly' }))).status, 503);
    assert.strictEqual((await checkout(new Request('https://fn.test/', { method: 'OPTIONS' }))).status, 200);
  });
  const portal = await load('turobook-portal');
  await t('portal: opens for a customer; 404 when the account never started billing', async () => {
    fresh({ row: { stripe_customer_id: 'cus_1' } }); const r = await portal(post({})); assert.strictEqual((await r.json()).url, 'https://portal.test/s');
    assert.strictEqual(new URLSearchParams(calls.find((c) => c.url.endsWith('/billing_portal/sessions')).init.body).get('return_url'), 'https://site.test/app#/billing');
    fresh(); assert.strictEqual((await portal(post({}))).status, 404); fresh({ user: null }); assert.strictEqual((await portal(post({}))).status, 401);
  });
  const hook = await load('turobook-stripe-webhook');
  const signed = async (event, secret = 'whsec_t') => { const body = JSON.stringify(event); return new Request('https://fn.test/', { method: 'POST', headers: { 'stripe-signature': await B.signForTest(body, secret, Math.floor(Date.now() / 1000)) }, body }); };
  const subObj = (o = {}) => ({ id: 'sub_1', customer: 'cus_1', status: 'active', current_period_end: 1800086400, metadata: { owner: OWNER }, items: { data: [{ price: { lookup_key: 'turobook_payroll_monthly' } }] }, ...o });
  await t('webhook: rejects a bad or missing signature and writes nothing', async () => {
    fresh(); assert.strictEqual((await hook(await signed({ type: 'customer.subscription.updated', data: { object: subObj() } }, 'whsec_wrong'))).status, 400);
    assert.strictEqual((await hook(new Request('https://fn.test/', { method: 'POST', body: '{}' }))).status, 400); assert.strictEqual(rpcCalls().length, 0);
  });
  await t('webhook: subscription events apply the plan from the price', async () => {
    fresh(); const r = await hook(await signed({ type: 'customer.subscription.updated', created: 1800000000, data: { object: subObj() } })); assert.strictEqual(r.status, 200);
    const body = JSON.parse(rpcCalls()[0].init.body); assert.strictEqual(body.p_plan, 'payroll'); assert.strictEqual(body.p_status, 'active'); assert.strictEqual(body.p_owner, OWNER);
    assert.strictEqual(rpcCalls()[0].init.headers.Authorization, 'Bearer service');
  });
  await t('webhook: cancellation ends access; other apps\' prices and unrelated events change nothing', async () => {
    fresh(); await hook(await signed({ type: 'customer.subscription.deleted', created: 1800000000, data: { object: subObj({ status: 'canceled' }) } })); assert.strictEqual(JSON.parse(rpcCalls()[0].init.body).p_status, 'canceled');
    fresh(); await hook(await signed({ type: 'customer.subscription.updated', created: 1, data: { object: subObj({ items: { data: [{ price: { lookup_key: 'other_app' } }] } }) } })); assert.strictEqual(rpcCalls().length, 0);
    fresh(); assert.strictEqual((await hook(await signed({ type: 'invoice.paid', data: { object: {} } }))).status, 200); assert.strictEqual(rpcCalls().length, 0);
  });
  await t('webhook: checkout completion fetches the subscription and takes the owner from client_reference_id', async () => {
    fresh(); await hook(await signed({ type: 'checkout.session.completed', created: 1800000000, data: { object: { mode: 'subscription', subscription: 'sub_1', client_reference_id: OWNER } } }));
    const body = JSON.parse(rpcCalls()[0].init.body); assert.strictEqual(body.p_owner, OWNER); assert.strictEqual(body.p_plan, 'accounting'); assert.strictEqual(body.p_status, 'trialing');
  });
  await t('webhook: a database failure answers 500 so Stripe retries', async () => {
    fresh(); const keep = globalThis.fetch; globalThis.fetch = async (u, i) => (String(u).includes('/rpc/') ? reply({}, 500) : keep(u, i));
    assert.strictEqual((await hook(await signed({ type: 'customer.subscription.updated', created: 1, data: { object: subObj() } }))).status, 500); globalThis.fetch = keep;
  });
  console.log(`\n${n} billing function tests passed`);
})();
