// Starts Stripe Checkout for the signed-in account. Body: { plan: 'accounting' | 'payroll', interval: 'monthly' | 'yearly' }.
// Returns { url }. The plan is only ever GRANTED by the webhook after Stripe confirms; nothing here changes access.
import { PLAN_IDS, INTERVALS, LIVE_STATUSES, TRIAL_DAYS, lookupKey, stripeForm } from '../_shared/billing.js';
import { cors, json, stripe, currentUser, subscriptionRow, rpc, getState, siteUrl } from '../_shared/http.js';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const user = await currentUser(req); if (!user) return json({ error: 'Sign in with a confirmed email first.' }, 401);
    const { plan, interval } = await req.json().catch(() => ({}));
    if (!PLAN_IDS.includes(plan) || !INTERVALS.includes(interval)) return json({ error: 'Choose a plan and a billing period.' }, 400);
    const row = await subscriptionRow(user.id);
    if (row && row.stripe_subscription_id && LIVE_STATUSES.includes(row.status)) return json({ error: 'already_subscribed' }, 409);   // change plan from the billing portal

    const prices = await stripe(`prices?active=true&lookup_keys[]=${lookupKey(plan, interval)}`);
    const price = prices.data && prices.data[0]; if (!price) return json({ error: 'That plan is not set up in Stripe yet.' }, 503);

    let customer = row && row.stripe_customer_id;
    if (!customer) {
      const c = await stripe('customers', { method: 'POST', form: stripeForm({ email: user.email, metadata: { owner: user.id } }) });
      customer = c.id; await rpc('turobook_set_customer', { p_owner: user.id, p_customer: customer });
    }
    const taxRate = await getState('tax_rate_id');   // set from the Admin page; none while tax is off
    const site = siteUrl(), trial = !(row && row.stripe_subscription_id);
    const session = await stripe('checkout/sessions', { method: 'POST', form: stripeForm({
      mode: 'subscription', customer, client_reference_id: user.id, allow_promotion_codes: 'true',
      line_items: [{ price: price.id, quantity: 1 }],
      // One free trial per account, started WITHOUT a card. If no card has been added when the trial ends, Stripe cancels the subscription.
      // A returning account (no trial) pays at once, so a card is required for it.
      ...(trial ? { payment_method_collection: 'if_required' } : {}),
      subscription_data: { metadata: { owner: user.id, plan }, ...(taxRate ? { default_tax_rates: [taxRate] } : {}), ...(trial ? { trial_period_days: TRIAL_DAYS, trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } } : {}) },
      success_url: `${site}/app?billing=success#/billing`, cancel_url: `${site}/app?billing=cancelled#/billing`,
    }) });
    return json({ url: session.url });
  } catch (e) { console.error('checkout', (e as Error).message); return json({ error: 'Could not start checkout. Please try again.' }, 500); }
});
