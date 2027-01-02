// turobook-checkout: single-file build for the Supabase dashboard editor (generated; edit supabase/functions instead).
// ---- shared/billing.js ----
/* Pure helpers shared by the three Finakut billing functions. No Deno or Node APIs beyond Web Crypto, so tests/billing.test.js runs them in Node. */
const PLAN_IDS = ['accounting', 'payroll'];
const INTERVALS = ['monthly', 'yearly'];
const LIVE_STATUSES = ['trialing', 'active', 'past_due'];
const TRIAL_DAYS = 14;
/* Prices are found by lookup key, so no price ids are stored anywhere. scripts/stripe-setup.mjs creates them. */
const lookupKey = (plan, interval) => `turobook_${plan}_${interval}`;
function parseLookupKey(key) {
  const m = /^turobook_(accounting|payroll)_(monthly|yearly)$/.exec(String(key || ''));
  return m ? { plan: m[1], interval: m[2] } : null;
}
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));

/* Stripe wants application/x-www-form-urlencoded with bracketed nesting. */
function stripeForm(obj, prefix = '', out = []) {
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
async function verifyStripeSignature(rawBody, header, secret, nowMs = Date.now(), toleranceSec = 300) {
  if (!rawBody || !header || !secret) return false;
  const parts = String(header).split(',').map((p) => p.trim().split('='));
  const t = (parts.find((p) => p[0] === 't') || [])[1], sigs = parts.filter((p) => p[0] === 'v1').map((p) => p[1]);
  if (!t || !sigs.length || !/^\d+$/.test(t) || Math.abs(nowMs / 1000 - Number(t)) > toleranceSec) return false;
  const expected = await hmac(secret, `${t}.${rawBody}`);
  return sigs.some((s) => same(s, expected));
}
const signForTest = async (rawBody, secret, t) => `t=${t},v1=${await hmac(secret, `${t}.${rawBody}`)}`;

const iso = (s) => (typeof s === 'number' && s > 0 ? new Date(s * 1000).toISOString() : null);
/* Turn a Stripe subscription object into the arguments of turobook_apply_subscription. Returns null if it is not a Finakut price. */
function subscriptionArgs(sub, eventCreated) {
  const item = sub && sub.items && sub.items.data && sub.items.data[0], price = item && item.price, kind = parseLookupKey(price && price.lookup_key);
  if (!kind) return null;
  const owner = sub.metadata && isUuid(sub.metadata.owner) ? sub.metadata.owner : null;
  return { p_owner: owner, p_customer: typeof sub.customer === 'string' ? sub.customer : sub.customer && sub.customer.id, p_subscription: sub.id,
    p_plan: kind.plan, p_status: sub.status, p_interval: kind.interval, p_trial_end: iso(sub.trial_end),
    p_period_end: iso(sub.current_period_end || (item && item.current_period_end)), p_cancel: !!sub.cancel_at_period_end, p_event_at: iso(eventCreated) };
}

// ---- shared/stripe-admin.js ----
/* Pure helpers for the admin Stripe setup. Tested in Node (tests/billing.test.js). */

const WEBHOOK_EVENTS = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'];
const validSecretKey = (k) => /^(sk|rk)_(test|live)_[A-Za-z0-9]{16,}$/.test(String(k || ''));
const validWebhookSecret = (s) => /^whsec_[A-Za-z0-9+/=_-]{16,}$/.test(String(s || ''));
const keyMode = (k) => (/_live_/.test(String(k)) ? 'live' : 'test');
const last4 = (k) => String(k || '').slice(-4);

/* The four prices to keep in Stripe, from the plans the admin page sends: monthly, and yearly with the discount applied (whole dollars, as pricing shows). */
function priceDefs(plans, discount = 0) {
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
function taxDef(tax) {
  if (!tax || tax.on !== true) return null;
  const name = String(tax.name || '').trim(), rate = Math.round(Number(tax.rate) * 1000) / 1000;
  if (!name || name.length > 30 || !(rate > 0 && rate <= 50)) throw new Error('The tax needs a name and a rate between 0 and 50%.');
  return { name, rate, inclusive: tax.inclusive === true };
}
/* Customer portal: card updates, invoices, cancelling at period end, and switching between the two plans. */
function portalConfig(products) {
  return {
    business_profile: { headline: 'Manage your Finakut subscription' },
    features: {
      invoice_history: { enabled: true }, payment_method_update: { enabled: true }, customer_update: { enabled: true, allowed_updates: ['email'] },
      subscription_cancel: { enabled: true, mode: 'at_period_end' },
      subscription_update: { enabled: true, default_allowed_updates: ['price'], proration_behavior: 'create_prorations', products },
    },
  };
}

// ---- shared/http.js ----
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const need = (name) => { const v = Deno.env.get(name); if (!v) throw new Error(`Missing function secret ${name}`); return v; };
/* Supabase's classic env keys, or the newer JSON dictionaries (SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS) some projects now provide. */
const keyFrom = (legacy, dict) => { const v = Deno.env.get(legacy); if (v) return v; try { const d = JSON.parse(Deno.env.get(dict) || '{}'); const k = d.default || Object.values(d)[0]; if (k) return String(k); } catch { /* fall through */ } throw new Error(`Missing function secret ${legacy}`); };
const serviceKey = () => keyFrom('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), anonKey = () => keyFrom('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
const base = () => `${need('SUPABASE_URL')}/rest/v1`;
const svc = () => { const k = serviceKey(); return { apikey: k, ...(k.startsWith('sb_') ? {} : { Authorization: `Bearer ${k}` }), 'Content-Type': 'application/json' }; };
async function stripeWith(key, path, { method = 'GET', form } = {}) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, { method, headers: { Authorization: `Bearer ${key}`, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form });
  const data = await res.json(); if (!res.ok) throw new Error((data.error && data.error.message) || `Stripe ${res.status}`); return data;
}
/* A secret saved from the Admin page lives in Vault; a function secret set in the Supabase dashboard is the fallback. */
async function secret(vaultName, envName) {
  try { const v = await rpc('turobook_secret_get', { p_name: vaultName }); if (v) return v; } catch (_) { /* Vault not set up: use the function secret */ }
  return need(envName);
}
const stripe = async (path, opts) => stripeWith(await secret('stripe_secret_key', 'STRIPE_SECRET_KEY'), path, opts);
async function getState(key) {
  const res = await fetch(`${base()}/turobook_stripe_state?key=eq.${encodeURIComponent(key)}&select=value`, { headers: svc() });
  if (!res.ok) return null; const r = await res.json(); return r[0] ? r[0].value : null;
}
async function allState() {
  const res = await fetch(`${base()}/turobook_stripe_state?select=key,value`, { headers: svc() });
  if (!res.ok) return {}; return Object.fromEntries((await res.json()).map((r) => [r.key, r.value]));
}
async function setState(key, value) {
  const res = await fetch(`${base()}/turobook_stripe_state?on_conflict=key`, { method: 'POST', headers: { ...svc(), Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ key, value: String(value), updated_at: new Date().toISOString() }) });
  if (!res.ok) throw new Error('Could not save Stripe setup state');
}
async function clearState(keys) {
  const list = keys ? `key=in.(${keys.map(encodeURIComponent).join(',')})` : 'key=neq.';
  const res = await fetch(`${base()}/turobook_stripe_state?${list}`, { method: 'DELETE', headers: svc() }); if (!res.ok) throw new Error('Could not clear Stripe setup state');
}
/* Only a confirmed-email account on the admin list may use the admin function. The database decides, with the person's own token. */
async function isAdmin(req) {
  const auth = req.headers.get('Authorization') || '';
  const res = await fetch(`${base()}/rpc/turobook_is_admin`, { method: 'POST', headers: { Authorization: auth, apikey: anonKey(), 'Content-Type': 'application/json' }, body: '{}' });
  return res.ok && (await res.json()) === true;
}
const aalOf = (auth) => { try { return JSON.parse(atob(auth.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal; } catch { return ''; } };
/* The signed-in person, from the JWT the browser sent. Only a confirmed email may start billing. */
async function currentUser(req) {
  const auth = req.headers.get('Authorization') || ''; if (!/^Bearer .+/.test(auth)) return null;
  const res = await fetch(`${need('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: auth, apikey: anonKey() } });
  if (!res.ok) return null; const u = await res.json(); if (!u || !u.id || !u.email_confirmed_at) return null;
  /* Two-step login on: a login that has not passed the code step does not count. The token itself was checked by the call above. */
  const on = (u.factors || []).some((f) => f.status === 'verified');
  return on && aalOf(auth) !== 'aal2' ? null : u;
}
async function subscriptionRow(owner) {
  const res = await fetch(`${base()}/turobook_subscriptions?owner=eq.${owner}&select=stripe_customer_id,stripe_subscription_id,status,plan`, { headers: svc() });
  if (!res.ok) throw new Error('Could not read the subscription'); return (await res.json())[0] || null;
}
async function rpc(name, args) {
  const res = await fetch(`${base()}/rpc/${name}`, { method: 'POST', headers: svc(), body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${name} failed: ${res.status}`);
  const text = await res.text(); return text ? JSON.parse(text) : null;   // functions that return nothing reply with an empty body
}
const siteUrl = () => (Deno.env.get('SITE_URL') || 'https://finakut.com').replace(/\/$/, '');

// ---- turobook-checkout ----
// Starts Stripe Checkout for the signed-in account. Body: { plan: 'accounting' | 'payroll', interval: 'monthly' | 'yearly' }.
// Returns { url }. The plan is only ever GRANTED by the webhook after Stripe confirms; nothing here changes access.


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
