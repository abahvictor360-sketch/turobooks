#!/usr/bin/env node
/* One-time Stripe setup: creates the two products and four prices (found later by lookup key) and, optionally, the webhook endpoint.
   Safe to run again: anything that already exists is left alone.

     STRIPE_SECRET_KEY=sk_test_...  node scripts/stripe-setup.mjs
     STRIPE_SECRET_KEY=sk_test_...  WEBHOOK_URL=https://<project>.supabase.co/functions/v1/turobook-stripe-webhook  node scripts/stripe-setup.mjs

   Start with a TEST key. The key is read from the environment only and is never written anywhere. Prices come from plans.js. */
import { createRequire } from 'node:module';
const { PLANS, ANNUAL_DISCOUNT } = createRequire(import.meta.url)('../plans.js');
const key = process.env.STRIPE_SECRET_KEY;
if (!key || !/^(sk|rk)_(test|live)_/.test(key)) { console.error('Set STRIPE_SECRET_KEY to a Stripe secret key (sk_test_… to start).'); process.exit(1); }
const live = /_live_/.test(key);
const call = async (path, form) => {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, { method: form ? 'POST' : 'GET', headers: { Authorization: `Bearer ${key}`, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form && new URLSearchParams(form) });
  const data = await res.json(); if (!res.ok) throw new Error(`${path}: ${(data.error && data.error.message) || res.status}`); return data;
};
console.log(`Stripe ${live ? 'LIVE' : 'test'} mode`);
for (const plan of PLANS) {
  const name = `FinAcctBook ${plan.name}`;
  const found = await call(`products/search?query=${encodeURIComponent(`metadata['turobook_plan']:'${plan.id}' AND active:'true'`)}`).catch(() => ({ data: [] }));
  const product = found.data[0] || await call('products', { name, 'metadata[turobook_plan]': plan.id });
  console.log(`${found.data[0] ? 'found  ' : 'created'} product ${name} (${product.id})`);
  for (const [interval, stripeInterval, dollars] of [['monthly', 'month', plan.price], ['yearly', 'year', Math.round(plan.price * 12 * (1 - ANNUAL_DISCOUNT))]]) {
    const lookup = `turobook_${plan.id}_${interval}`;
    const have = await call(`prices?active=true&lookup_keys[]=${lookup}`);
    if (have.data[0]) { console.log(`found   price ${lookup} (${have.data[0].unit_amount / 100} ${have.data[0].currency.toUpperCase()})`); continue; }
    await call('prices', { product: product.id, currency: 'cad', unit_amount: String(dollars * 100), 'recurring[interval]': stripeInterval, lookup_key: lookup, 'metadata[turobook_plan]': plan.id });
    console.log(`created price ${lookup}: CAD ${dollars} per ${stripeInterval}`);
  }
}
if (process.env.WEBHOOK_URL) {
  const hooks = await call('webhook_endpoints?limit=100');
  if (hooks.data.some((h) => h.url === process.env.WEBHOOK_URL)) console.log('found   webhook endpoint (its signing secret is only shown at creation: Developers → Webhooks in the dashboard)');
  else {
    const body = new URLSearchParams(); body.append('url', process.env.WEBHOOK_URL);
    ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'].forEach((e) => body.append('enabled_events[]', e));
    const res = await fetch('https://api.stripe.com/v1/webhook_endpoints', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    const h = await res.json(); if (!res.ok) throw new Error(`webhook: ${h.error && h.error.message}`);
    console.log(`created webhook endpoint ${h.id}\n\nSigning secret (store it as the function secret STRIPE_WEBHOOK_SECRET; do not commit it):\n${h.secret}`);
  }
}
console.log('\nStill to do in the Stripe dashboard: Settings → Billing → Customer portal → turn it on, allow switching plans (Accounting ⇄ Accounting + Payroll), cancelling, and updating the card.');
