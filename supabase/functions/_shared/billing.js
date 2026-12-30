/* Pure helpers shared by the three FinAcctBook billing functions. No Deno or Node APIs beyond Web Crypto, so tests/billing.test.js runs them in Node. */
export const PLAN_IDS = ['accounting', 'payroll'];
export const INTERVALS = ['monthly', 'yearly'];
export const LIVE_STATUSES = ['trialing', 'active', 'past_due'];
export const TRIAL_DAYS = 14;
/* Prices are found by lookup key, so no price ids are stored anywhere. scripts/stripe-setup.mjs creates them. */
export const lookupKey = (plan, interval) => `turobook_${plan}_${interval}`;
export function parseLookupKey(key) {
  const m = /^turobook_(accounting|payroll)_(monthly|yearly)$/.exec(String(key || ''));
  return m ? { plan: m[1], interval: m[2] } : null;
}
export const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));

/* Stripe wants application/x-www-form-urlencoded with bracketed nesting. */
export function stripeForm(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (x !== null && typeof x === 'object' ? stripeForm(x, `${key}[${i}]`, out) : out.push([`${key}[${i}]`, String(x)])));
    else if (typeof v === 'object') stripeForm(v, key, out);
    else out.push([key, String(v)]);
  }
  return prefix ? out : new URLSearchParams(out).toString();
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const enc = new TextEncoder();
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
/* Stripe-Signature: t=timestamp,v1=hmac(secret, `${t}.${rawBody}`). Rejects a bad signature or one older than the tolerance. */
export async function verifyStripeSignature(rawBody, header, secret, nowMs = Date.now(), toleranceSec = 300) {
  if (!rawBody || !header || !secret) return false;
  const parts = String(header).split(',').map((p) => p.trim().split('='));
  const t = (parts.find((p) => p[0] === 't') || [])[1], sigs = parts.filter((p) => p[0] === 'v1').map((p) => p[1]);
  if (!t || !sigs.length || !/^\d+$/.test(t) || Math.abs(nowMs / 1000 - Number(t)) > toleranceSec) return false;
  const expected = await hmac(secret, `${t}.${rawBody}`);
  return sigs.some((s) => same(s, expected));
}
export const signForTest = async (rawBody, secret, t) => `t=${t},v1=${await hmac(secret, `${t}.${rawBody}`)}`;

const iso = (s) => (typeof s === 'number' && s > 0 ? new Date(s * 1000).toISOString() : null);
/* Turn a Stripe subscription object into the arguments of turobook_apply_subscription. Returns null if it is not a FinAcctBook price. */
export function subscriptionArgs(sub, eventCreated) {
  const item = sub && sub.items && sub.items.data && sub.items.data[0], price = item && item.price, kind = parseLookupKey(price && price.lookup_key);
  if (!kind) return null;
  const owner = sub.metadata && isUuid(sub.metadata.owner) ? sub.metadata.owner : null;
  return { p_owner: owner, p_customer: typeof sub.customer === 'string' ? sub.customer : sub.customer && sub.customer.id, p_subscription: sub.id,
    p_plan: kind.plan, p_status: sub.status, p_interval: kind.interval, p_trial_end: iso(sub.trial_end),
    p_period_end: iso(sub.current_period_end || (item && item.current_period_end)), p_cancel: !!sub.cancel_at_period_end, p_event_at: iso(eventCreated) };
}
