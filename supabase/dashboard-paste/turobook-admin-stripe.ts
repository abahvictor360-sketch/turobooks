// turobook-admin-stripe: single-file build for the Supabase dashboard editor (generated; edit supabase/functions instead).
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

// ---- turobook-admin-stripe ----
// Admin-only: lets a Finakut admin connect Stripe from the Admin page. Body: { action, ... } -> JSON.
//   status | save_key {key} | setup {plans, discount, tax} | set_tax {tax} | save_webhook_secret {secret} | remove
// The secret key and webhook secret go to Supabase Vault and are never returned. Only the last 4 characters and the mode are shown.



const webhookUrl = () => `${need('SUPABASE_URL')}/functions/v1/${Deno.env.get('WEBHOOK_SLUG') || 'turobook-stripe-webhook'}`;
const savedKey = async () => { try { return (await rpc('turobook_secret_get', { p_name: 'stripe_secret_key' })) || null; } catch (_) { return null; } };
const hasHookSecret = async () => { try { return !!(await rpc('turobook_secret_get', { p_name: 'stripe_webhook_secret' })); } catch (_) { return false; } };

async function status() {
  const st = await allState(); const key = await savedKey();
  return {
    connected: !!key, mode: st.key_mode || null, last4: st.key_last4 || null, account: st.account_name || null,
    fromEnvironment: !key && !!Deno.env.get('STRIPE_SECRET_KEY'),
    products: !!st.setup_done, prices: st.price_count ? Number(st.price_count) : 0,
    webhook: !!st.webhook_endpoint && await hasHookSecret(), webhookExists: !!st.webhook_endpoint, webhookUrl: webhookUrl(),
    tax: st.tax_rate_id && st.tax_sig ? JSON.parse(st.tax_sig) : null, portal: !!st.portal_configuration, setupAt: st.setup_at || null,
  };
}

// Keeps one Stripe tax rate in step with the admin's setting. Checkout adds it to new subscriptions; existing ones keep what they started with.
async function syncTax(key: string, tax: { name: string; rate: number; inclusive: boolean } | null): Promise<string> {
  const st = await allState();
  if (!tax) { if (st.tax_rate_id) await clearState(['tax_rate_id', 'tax_sig']); return 'Tax is off: checkout adds no tax'; }
  const sig = JSON.stringify(tax), label = `${tax.name} ${tax.rate}% (${tax.inclusive ? 'included in the price' : 'added to the price'})`;
  if (st.tax_rate_id && st.tax_sig === sig) return `Tax is already right: ${label}`;
  // A Stripe tax rate's percentage cannot be changed, so a new setting means a new rate.
  const rate = await stripeWith(key, 'tax_rates', { method: 'POST', form: stripeForm({ display_name: tax.name, percentage: tax.rate, inclusive: tax.inclusive, metadata: { turobook: '1' } }) });
  await setState('tax_rate_id', rate.id); await setState('tax_sig', sig); return `Tax set: ${label}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    if (!(await isAdmin(req))) return json({ error: 'Admins only.' }, 403);
    const b = await req.json().catch(() => ({}));
    switch (b.action) {
      case 'status': return json(await status());
      case 'save_key': {
        const key = String(b.key || '').trim();
        if (!validSecretKey(key)) return json({ error: 'That does not look like a Stripe secret key (it starts with sk_test_ or sk_live_).' }, 400);
        let acct; try { acct = await stripeWith(key, 'account'); } catch (e) { return json({ error: `Stripe did not accept that key: ${(e as Error).message}` }, 400); }
        await rpc('turobook_secret_set', { p_name: 'stripe_secret_key', p_value: key });
        // A different Stripe account or mode means everything made earlier no longer applies.
        const prev = await allState();
        if (prev.account_id && prev.account_id !== acct.id || prev.key_mode && prev.key_mode !== keyMode(key)) {
          await clearState(['setup_done', 'price_count', 'webhook_endpoint', 'portal_configuration', 'setup_at', 'tax_rate_id', 'tax_sig']);
          try { await rpc('turobook_secret_delete', { p_name: 'stripe_webhook_secret' }); } catch (_) { /* none */ }
        }
        const name = (acct.settings && acct.settings.dashboard && acct.settings.dashboard.display_name) || acct.business_profile?.name || acct.email || acct.id;
        await setState('key_mode', keyMode(key)); await setState('key_last4', last4(key)); await setState('account_id', acct.id); await setState('account_name', name);
        return json(await status());
      }
      case 'setup': {
        const key = await savedKey(); if (!key) return json({ error: 'Save your Stripe secret key first.' }, 400);
        let defs, tax; try { defs = priceDefs(b.plans, b.discount); tax = taxDef(b.tax); } catch (e) { return json({ error: (e as Error).message }, 400); }
        const log: string[] = [];
        const products: Record<string, string> = {}; const priceIds: Record<string, string[]> = {};
        for (const d of defs) {
          if (!products[d.plan]) {
            const found = await stripeWith(key, `products/search?query=${encodeURIComponent(`metadata['turobook_plan']:'${d.plan}' AND active:'true'`)}`).catch(() => ({ data: [] }));
            const p = found.data[0] || await stripeWith(key, 'products', { method: 'POST', form: stripeForm({ name: `Finakut ${d.name}`, metadata: { turobook_plan: d.plan } }) });
            products[d.plan] = p.id; priceIds[p.id] = []; log.push(`${found.data[0] ? 'Found' : 'Created'} product Finakut ${d.name}`);
          }
          const have = await stripeWith(key, `prices?active=true&lookup_keys[]=${d.lookup}`);
          let price = have.data[0];
          if (price && (price.unit_amount !== d.cents || price.currency !== 'cad')) {
            // Stripe prices are immutable: a changed amount means a new price that takes over the lookup key.
            price = await stripeWith(key, 'prices', { method: 'POST', form: stripeForm({ product: products[d.plan], currency: 'cad', unit_amount: d.cents, recurring: { interval: d.stripeInterval }, lookup_key: d.lookup, transfer_lookup_key: true, metadata: { turobook_plan: d.plan } }) });
            log.push(`Updated price ${d.lookup} to CAD ${d.cents / 100}`);
          } else if (!price) {
            price = await stripeWith(key, 'prices', { method: 'POST', form: stripeForm({ product: products[d.plan], currency: 'cad', unit_amount: d.cents, recurring: { interval: d.stripeInterval }, lookup_key: d.lookup, metadata: { turobook_plan: d.plan } }) });
            log.push(`Created price ${d.lookup}: CAD ${d.cents / 100} per ${d.stripeInterval}`);
          } else log.push(`Price ${d.lookup} is already right`);
          priceIds[products[d.plan]].push(price.id);
        }
        if (b.tax !== undefined) log.push(await syncTax(key, tax || null));
        // Customer portal: switch plans, cancel at period end, update card, invoices.
        const portal = portalConfig(Object.entries(priceIds).map(([product, prices]) => ({ product, prices })));
        const st = await allState();
        let conf;
        if (st.portal_configuration) { try { conf = await stripeWith(key, `billing_portal/configurations/${st.portal_configuration}`, { method: 'POST', form: stripeForm(portal) }); } catch (_) { conf = null; } }
        if (!conf) conf = await stripeWith(key, 'billing_portal/configurations', { method: 'POST', form: stripeForm(portal) });
        await setState('portal_configuration', conf.id); log.push('Customer portal set up');
        // Webhook: created once; its signing secret is shown only at creation, so it goes straight into Vault.
        const hooks = await stripeWith(key, 'webhook_endpoints?limit=100');
        const url = webhookUrl(); const mine = hooks.data.find((h: { url: string }) => h.url === url);
        let webhookNeedsSecret = false;
        if (mine && await hasHookSecret()) { await setState('webhook_endpoint', mine.id); log.push('Webhook already connected'); }
        else if (mine) { await setState('webhook_endpoint', mine.id); webhookNeedsSecret = true; log.push('Webhook exists in Stripe but its signing secret is not saved here'); }
        else {
          const h = await stripeWith(key, 'webhook_endpoints', { method: 'POST', form: stripeForm({ url, enabled_events: WEBHOOK_EVENTS, description: 'Finakut billing' }) });
          await rpc('turobook_secret_set', { p_name: 'stripe_webhook_secret', p_value: h.secret });
          await setState('webhook_endpoint', h.id); log.push('Webhook created and its signing secret saved');
        }
        await setState('setup_done', '1'); await setState('price_count', String(defs.length)); await setState('setup_at', new Date().toISOString());
        return json({ ...(await status()), log, webhookNeedsSecret });
      }
      case 'set_tax': {
        const key = await savedKey(); if (!key) return json({ error: 'Save your Stripe secret key first.' }, 400);
        let tax; try { tax = taxDef(b.tax); } catch (e) { return json({ error: (e as Error).message }, 400); }
        const line = await syncTax(key, tax); return json({ ...(await status()), log: [line] });
      }
      case 'save_webhook_secret': {
        const s = String(b.secret || '').trim();
        if (!validWebhookSecret(s)) return json({ error: 'That does not look like a webhook signing secret (it starts with whsec_).' }, 400);
        await rpc('turobook_secret_set', { p_name: 'stripe_webhook_secret', p_value: s });
        return json(await status());
      }
      case 'remove': {
        for (const n of ['stripe_secret_key', 'stripe_webhook_secret']) { try { await rpc('turobook_secret_delete', { p_name: n }); } catch (_) { /* none */ } }
        await clearState();
        return json(await status());
      }
      default: return json({ error: 'Unknown action' }, 400);
    }
  } catch (e) { console.error('admin-stripe', (e as Error).message); return json({ error: `Setup problem: ${(e as Error).message}` }, 500); }   // only admins reach this function, so the real reason is shown
});
