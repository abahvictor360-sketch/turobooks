/* Pure helpers for the admin Stripe setup. Tested in Node (tests/billing.test.js). */
import { PLAN_IDS, lookupKey } from './billing.js';
export const WEBHOOK_EVENTS = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'];
export const validSecretKey = (k) => /^(sk|rk)_(test|live)_[A-Za-z0-9]{16,}$/.test(String(k || ''));
export const validWebhookSecret = (s) => /^whsec_[A-Za-z0-9+/=_-]{16,}$/.test(String(s || ''));
export const keyMode = (k) => (/_live_/.test(String(k)) ? 'live' : 'test');
export const last4 = (k) => String(k || '').slice(-4);

/* The four prices to keep in Stripe, from the plans the admin page sends: monthly, and yearly with the discount applied (whole dollars, as pricing shows). */
export function priceDefs(plans, discount = 0) {
  if (!Array.isArray(plans) || !plans.length || plans.length > 5) throw new Error('No plans to set up.');
  const d = Number(discount); if (!(d >= 0 && d < 1)) throw new Error('The yearly discount is not valid.');
  const out = [];
  for (const p of plans) {
    if (!p || !PLAN_IDS.includes(p.id) || typeof p.name !== 'string' || !p.name.trim() || !Number.isFinite(p.price) || p.price < 1 || p.price > 10000) throw new Error('A plan is not valid.');
    for (const [interval, stripeInterval, dollars] of [['monthly', 'month', p.price], ['yearly', 'year', Math.round(p.price * 12 * (1 - d))]])
      out.push({ plan: p.id, name: p.name.trim().slice(0, 60), interval, stripeInterval, cents: Math.round(dollars * 100), lookup: lookupKey(p.id, interval) });
  }
  return out;
}
/* The tax the admin page sends: null when switched off, otherwise a checked { name, rate, inclusive }. */
export function taxDef(tax) {
  if (!tax || tax.on !== true) return null;
  const name = String(tax.name || '').trim(), rate = Math.round(Number(tax.rate) * 1000) / 1000;
  if (!name || name.length > 30 || !(rate > 0 && rate <= 50)) throw new Error('The tax needs a name and a rate between 0 and 50%.');
  return { name, rate, inclusive: tax.inclusive === true };
}
/* Customer portal: card updates, invoices, cancelling at period end, and switching between the two plans. */
export function portalConfig(products) {
  return {
    business_profile: { headline: 'Manage your FinAcctBook subscription' },
    features: {
      invoice_history: { enabled: true }, payment_method_update: { enabled: true }, customer_update: { enabled: true, allowed_updates: ['email'] },
      subscription_cancel: { enabled: true, mode: 'at_period_end' },
      subscription_update: { enabled: true, default_allowed_updates: ['price'], proration_behavior: 'create_prorations', products },
    },
  };
}
