/* Drives the three Edge Functions end to end with Deno and fetch faked. Run: node tests/billing-functions.test.js (Node 22.18+ reads the .ts files directly). */
const assert = require('assert'); const path = require('path'); const { pathToFileURL } = require('url');
const ENV = { SUPABASE_URL: 'https://sb.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_t', SITE_URL: 'https://site.test/' };
const OWNER = '11111111-2222-3333-4444-555555555555';
let handler, calls, state;
globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: (k) => ENV[k] } };
const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => (body === undefined || body === null ? '' : JSON.stringify(body)) });
globalThis.fetch = async (url, init = {}) => {
  url = String(url); calls.push({ url, init });
  if (url.endsWith('/auth/v1/user')) return state.user ? reply(state.user) : reply({}, 401);
  if (url.includes('/rest/v1/turobook_subscriptions?')) return reply(state.row ? [state.row] : []);
  if (url.includes('/rest/v1/turobook_stripe_state')) return reply(state.stripeState || []);
  if (url.includes('/rest/v1/rpc/turobook_secret_get')) return reply(state.vault && state.vault[JSON.parse(init.body).p_name] || null);
  if (url.includes('/rest/v1/rpc/turobook_is_admin')) return reply(!!state.admin);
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
const rpcCalls = () => calls.filter((c) => c.url.includes('/rpc/') && !/turobook_(secret_get|is_admin)/.test(c.url));
(async () => {
  const B = await import('../supabase/functions/_shared/billing.js'); let n = 0;
  const t = async (name, fn) => { try { await fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL ' + name + '\n' + e.stack); process.exit(1); } };

  const checkout = await load('turobook-checkout');
  await t('checkout: creates the customer, then a session with a 14-day trial for a first-time account', async () => {
    fresh(); const r = await checkout(post({ plan: 'payroll', interval: 'yearly' })); assert.strictEqual(r.status, 200); assert.strictEqual((await r.json()).url, 'https://checkout.test/s');
    assert.ok(calls.some((c) => c.url.includes('lookup_keys[]=turobook_payroll_yearly')));
    const s = new URLSearchParams(calls.find((c) => c.url.endsWith('/checkout/sessions')).init.body);
    assert.strictEqual(s.get('subscription_data[trial_period_days]'), '14'); assert.strictEqual(s.get('payment_method_collection'), 'if_required'); assert.strictEqual(s.get('subscription_data[trial_settings][end_behavior][missing_payment_method]'), 'cancel'); assert.strictEqual(s.get('client_reference_id'), OWNER); assert.strictEqual(s.get('customer'), 'cus_new');
    assert.strictEqual(s.get('subscription_data[metadata][owner]'), OWNER); assert.strictEqual(s.get('success_url'), 'https://site.test/app?billing=success#/billing');
    assert.strictEqual(rpcCalls()[0].url.split('/').pop(), 'turobook_set_customer');
  });
  await t('two-step login on: checkout refuses a login that has not passed the code step', async () => {
    const jwt = (aal) => ({ Authorization: 'Bearer h.' + Buffer.from(JSON.stringify({ aal })).toString('base64url') + '.s' }), user = { id: OWNER, email: 'a@b.c', email_confirmed_at: '2026-01-01', factors: [{ status: 'verified' }] }, body = { plan: 'payroll', interval: 'yearly' };
    fresh({ user }); assert.strictEqual((await checkout(post(body, jwt('aal1')))).status, 401); assert.strictEqual((await checkout(post(body))).status, 401); assert.strictEqual((await checkout(post(body, jwt('aal2')))).status, 200);
    fresh({ user: { ...user, factors: [{ status: 'unverified' }] } }); assert.strictEqual((await checkout(post(body, jwt('aal1')))).status, 200);
  });
  await t('checkout: no second free trial once the account has had a subscription; existing customer reused', async () => {
    fresh({ row: { stripe_customer_id: 'cus_old', stripe_subscription_id: 'sub_old', status: 'canceled', plan: 'accounting' } });
    const r = await checkout(post({ plan: 'accounting', interval: 'monthly' })); assert.strictEqual(r.status, 200);
    const s = new URLSearchParams(calls.find((c) => c.url.endsWith('/checkout/sessions')).init.body); assert.ok(!s.has('subscription_data[trial_period_days]')); assert.ok(!s.has('payment_method_collection')); assert.strictEqual(s.get('customer'), 'cus_old');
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

  const admin = await load('turobook-admin-stripe');
  const KEY = 'sk_test_' + 'a'.repeat(24);
  const adminReq = (body) => post(body);
  const stripeFake = (extra = {}) => {
    const keep = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      url = String(url);
      if (!url.includes('api.stripe.com')) return keep(url, init);
      calls.push({ url, init });
      if (extra[url.split('/v1/')[1].split('?')[0]]) return extra[url.split('/v1/')[1].split('?')[0]](url, init);
      if (url.endsWith('/v1/account')) return reply({ id: 'acct_1', settings: { dashboard: { display_name: 'Turo Books Inc' } } });
      if (url.includes('products/search')) return reply({ data: [] });
      if (url.endsWith('/v1/products')) return reply({ id: 'prod_' + new URLSearchParams(init.body).get('metadata[turobook_plan]') });
      if (url.includes('/v1/prices?')) return reply({ data: [] });
      if (url.endsWith('/v1/prices')) return reply({ id: 'price_' + new URLSearchParams(init.body).get('lookup_key') });
      if (url.endsWith('/billing_portal/configurations')) return reply({ id: 'bpc_1' });
      if (url.includes('webhook_endpoints?')) return reply({ data: [] });
      if (url.endsWith('/v1/webhook_endpoints')) return reply({ id: 'we_1', secret: 'whsec_' + 'b'.repeat(24) });
      throw new Error('unexpected stripe ' + url);
    };
    return () => { globalThis.fetch = keep; };
  };
  const PLANS = [{ id: 'accounting', name: 'Accounting', price: 29 }, { id: 'payroll', name: 'Accounting + Payroll', price: 49 }];
  await t('admin-stripe: refuses anyone who is not an admin, before touching Stripe or Vault', async () => {
    fresh({ admin: false }); const r = await admin(adminReq({ action: 'save_key', key: KEY })); assert.strictEqual(r.status, 403);
    assert.ok(!calls.some((c) => c.url.includes('stripe.com') || c.url.includes('turobook_secret_set')));
  });
  await t('admin-stripe: save_key rejects a malformed key without calling Stripe', async () => {
    fresh({ admin: true }); const r = await admin(adminReq({ action: 'save_key', key: 'pk_test_123' })); assert.strictEqual(r.status, 400); assert.ok(!calls.some((c) => c.url.includes('stripe.com')));
  });
  await t('admin-stripe: save_key checks the key with Stripe, stores it in Vault, and never returns it', async () => {
    fresh({ admin: true }); const off = stripeFake(); const r = await admin(adminReq({ action: 'save_key', key: KEY })); off();
    const text = JSON.stringify(await r.json()); assert.strictEqual(r.status, 200); assert.ok(!text.includes(KEY));
    const set = calls.find((c) => c.url.endsWith('/rpc/turobook_secret_set')); assert.deepStrictEqual(JSON.parse(set.init.body), { p_name: 'stripe_secret_key', p_value: KEY });
    assert.ok(calls.some((c) => c.url.includes('/v1/account') && c.init.headers.Authorization === 'Bearer ' + KEY));
  });
  await t('admin-stripe: setup creates both products, four prices (CAD, lookup keys), the portal, and the webhook; secret goes to Vault', async () => {
    fresh({ admin: true, vault: { stripe_secret_key: KEY } }); const off = stripeFake(); const r = await admin(adminReq({ action: 'setup', plans: PLANS, discount: 0.2 })); off();
    const out = await r.json(); assert.strictEqual(r.status, 200, JSON.stringify(out)); assert.ok(!JSON.stringify(out).includes('whsec_'));
    const prices = calls.filter((c) => c.url.endsWith('/v1/prices')).map((c) => Object.fromEntries(new URLSearchParams(c.init.body)));
    assert.deepStrictEqual(prices.map((p) => [p.lookup_key, p.unit_amount, p.currency]), [['turobook_accounting_monthly', '2900', 'cad'], ['turobook_accounting_yearly', '27800', 'cad'], ['turobook_payroll_monthly', '4900', 'cad'], ['turobook_payroll_yearly', '47000', 'cad']]);
    const portal = new URLSearchParams(calls.find((c) => c.url.endsWith('/billing_portal/configurations')).init.body);
    assert.strictEqual(portal.get('features[subscription_update][products][0][prices][0]'), 'price_turobook_accounting_monthly'); assert.strictEqual(portal.get('features[subscription_cancel][mode]'), 'at_period_end');
    const hook = new URLSearchParams(calls.find((c) => c.url.endsWith('/v1/webhook_endpoints')).init.body); assert.strictEqual(hook.get('url'), 'https://sb.test/functions/v1/turobook-stripe-webhook'); assert.strictEqual(hook.get('enabled_events[2]'), 'customer.subscription.updated');
    assert.ok(JSON.parse(calls.filter((c) => c.url.endsWith('/rpc/turobook_secret_set')).pop().init.body).p_name === 'stripe_webhook_secret');
    assert.ok(out.log.length >= 6);
  });
  await t('admin-stripe: setup is safe to repeat: existing prices with the right amount are left alone', async () => {
    fresh({ admin: true, vault: { stripe_secret_key: KEY, stripe_webhook_secret: 'whsec_' + 'b'.repeat(24) } });
    const off = stripeFake({ 'products/search': () => reply({ data: [{ id: 'prod_x' }] }), prices: (u) => reply({ data: [{ id: 'price_old', unit_amount: /monthly/.test(u) ? (/payroll/.test(u) ? 4900 : 2900) : (/payroll/.test(u) ? 47000 : 27800), currency: 'cad' }] }), 'webhook_endpoints': (u) => reply({ data: [{ id: 'we_1', url: 'https://sb.test/functions/v1/turobook-stripe-webhook' }] }) });
    const r = await admin(adminReq({ action: 'setup', plans: PLANS, discount: 0.2 })); off(); assert.strictEqual(r.status, 200);
    assert.ok(!calls.some((c) => c.init.method === 'POST' && /v1\/(products|prices|webhook_endpoints)$/.test(c.url)));
  });
  await t('admin-stripe: set_tax makes a Stripe tax rate once, setup keeps it, and switching off forgets it', async () => {
    const tax = { on: true, name: 'HST', rate: 13, inclusive: false }, vault = { stripe_secret_key: KEY }, rates = () => calls.filter((c) => c.url.endsWith('/v1/tax_rates')), fake = () => stripeFake({ tax_rates: () => reply({ id: 'txr_1' }) });
    fresh({ admin: true, vault }); let off = fake(); let r = await admin(adminReq({ action: 'set_tax', tax })); off(); assert.strictEqual(r.status, 200);
    const f = new URLSearchParams(rates()[0].init.body); assert.deepStrictEqual([f.get('display_name'), f.get('percentage'), f.get('inclusive')], ['HST', '13', 'false']);
    const saved = calls.filter((c) => c.url.includes('turobook_stripe_state?on_conflict')).map((c) => JSON.parse(c.init.body)); assert.strictEqual(saved.find((s) => s.key === 'tax_rate_id').value, 'txr_1');
    const stripeState = saved.map(({ key, value }) => ({ key, value }));
    fresh({ admin: true, vault, stripeState }); off = fake(); r = await admin(adminReq({ action: 'setup', plans: PLANS, discount: 0.2, tax })); off(); assert.strictEqual(r.status, 200); assert.strictEqual(rates().length, 0);
    fresh({ admin: true, vault, stripeState }); off = fake(); r = await admin(adminReq({ action: 'set_tax', tax: { ...tax, on: false } })); off(); assert.strictEqual(rates().length, 0); assert.ok(calls.some((c) => c.init.method === 'DELETE' && c.url.includes('tax_rate_id')));
    fresh({ admin: true, vault }); assert.strictEqual((await admin(adminReq({ action: 'set_tax', tax: { ...tax, rate: 90 } }))).status, 400);
    fresh({ admin: false, vault }); assert.strictEqual((await admin(adminReq({ action: 'set_tax', tax }))).status, 403);
  });
  await t('checkout: adds the saved tax rate, and none when tax is off', async () => {
    const body = () => new URLSearchParams(calls.find((c) => c.url.endsWith('/checkout/sessions')).init.body);
    fresh({ stripeState: [{ key: 'tax_rate_id', value: 'txr_1' }] }); await checkout(post({ plan: 'payroll', interval: 'monthly' })); assert.strictEqual(body().get('subscription_data[default_tax_rates][0]'), 'txr_1');
    fresh(); await checkout(post({ plan: 'payroll', interval: 'monthly' })); assert.ok(!body().has('subscription_data[default_tax_rates][0]'));
  });
  await t('admin-stripe: setup without a saved key, or with bad plans, is refused', async () => {
    fresh({ admin: true }); assert.strictEqual((await admin(adminReq({ action: 'setup', plans: PLANS }))).status, 400);
    fresh({ admin: true, vault: { stripe_secret_key: KEY } }); const off = stripeFake(); const r = await admin(adminReq({ action: 'setup', plans: [{ id: 'evil', name: 'x', price: 1 }] })); off(); assert.strictEqual(r.status, 400); assert.ok(!calls.some((c) => c.url.includes('stripe.com')));
  });
  await t('admin-stripe: webhook secret must look like whsec_; status reports without leaking; remove clears Vault and state', async () => {
    fresh({ admin: true }); assert.strictEqual((await admin(adminReq({ action: 'save_webhook_secret', secret: 'nope' }))).status, 400);
    fresh({ admin: true, vault: { stripe_secret_key: KEY }, stripeState: [{ key: 'key_last4', value: 'aaaa' }, { key: 'key_mode', value: 'test' }] });
    const st = await (await admin(adminReq({ action: 'status' }))).json(); assert.strictEqual(st.connected, true); assert.strictEqual(st.last4, 'aaaa'); assert.ok(!JSON.stringify(st).includes(KEY));
    fresh({ admin: true }); await admin(adminReq({ action: 'remove' })); const names = calls.filter((c) => c.url.endsWith('/rpc/turobook_secret_delete')).map((c) => JSON.parse(c.init.body).p_name); assert.deepStrictEqual(names.sort(), ['stripe_secret_key', 'stripe_webhook_secret']);
  });
  await t('portal and webhook read secrets from Vault first', async () => {
    fresh({ vault: { stripe_secret_key: 'sk_test_vault', stripe_webhook_secret: 'whsec_vault' }, row: { stripe_customer_id: 'cus_1' }, stripeState: [{ key: 'portal_configuration', value: 'bpc_9' }] });
    await portal(post({})); const p = calls.find((c) => c.url.endsWith('/billing_portal/sessions')); assert.strictEqual(p.init.headers.Authorization, 'Bearer sk_test_vault'); assert.strictEqual(new URLSearchParams(p.init.body).get('configuration'), 'bpc_9');
    fresh({ vault: { stripe_webhook_secret: 'whsec_vault' } }); assert.strictEqual((await hook(await signed({ type: 'invoice.paid', data: { object: {} } }, 'whsec_vault'))).status, 200);
  });
  console.log(`\n${n} billing function tests passed`);
})();
