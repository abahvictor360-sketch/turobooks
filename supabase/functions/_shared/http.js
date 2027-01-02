export const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
export const need = (name) => { const v = Deno.env.get(name); if (!v) throw new Error(`Missing function secret ${name}`); return v; };
/* Supabase's classic env keys, or the newer JSON dictionaries (SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS) some projects now provide. */
const keyFrom = (legacy, dict) => { const v = Deno.env.get(legacy); if (v) return v; try { const d = JSON.parse(Deno.env.get(dict) || '{}'); const k = d.default || Object.values(d)[0]; if (k) return String(k); } catch { /* fall through */ } throw new Error(`Missing function secret ${legacy}`); };
const serviceKey = () => keyFrom('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), anonKey = () => keyFrom('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
const base = () => `${need('SUPABASE_URL')}/rest/v1`;
const svc = () => { const k = serviceKey(); return { apikey: k, ...(k.startsWith('sb_') ? {} : { Authorization: `Bearer ${k}` }), 'Content-Type': 'application/json' }; };
export async function stripeWith(key, path, { method = 'GET', form } = {}) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, { method, headers: { Authorization: `Bearer ${key}`, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form });
  const data = await res.json(); if (!res.ok) throw new Error((data.error && data.error.message) || `Stripe ${res.status}`); return data;
}
/* A secret saved from the Admin page lives in Vault; a function secret set in the Supabase dashboard is the fallback. */
export async function secret(vaultName, envName) {
  try { const v = await rpc('turobook_secret_get', { p_name: vaultName }); if (v) return v; } catch (_) { /* Vault not set up: use the function secret */ }
  return need(envName);
}
export const stripe = async (path, opts) => stripeWith(await secret('stripe_secret_key', 'STRIPE_SECRET_KEY'), path, opts);
export async function getState(key) {
  const res = await fetch(`${base()}/turobook_stripe_state?key=eq.${encodeURIComponent(key)}&select=value`, { headers: svc() });
  if (!res.ok) return null; const r = await res.json(); return r[0] ? r[0].value : null;
}
export async function allState() {
  const res = await fetch(`${base()}/turobook_stripe_state?select=key,value`, { headers: svc() });
  if (!res.ok) return {}; return Object.fromEntries((await res.json()).map((r) => [r.key, r.value]));
}
export async function setState(key, value) {
  const res = await fetch(`${base()}/turobook_stripe_state?on_conflict=key`, { method: 'POST', headers: { ...svc(), Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ key, value: String(value), updated_at: new Date().toISOString() }) });
  if (!res.ok) throw new Error('Could not save Stripe setup state');
}
export async function clearState(keys) {
  const list = keys ? `key=in.(${keys.map(encodeURIComponent).join(',')})` : 'key=neq.';
  const res = await fetch(`${base()}/turobook_stripe_state?${list}`, { method: 'DELETE', headers: svc() }); if (!res.ok) throw new Error('Could not clear Stripe setup state');
}
/* Only a confirmed-email account on the admin list may use the admin function. The database decides, with the person's own token. */
export async function isAdmin(req) {
  const auth = req.headers.get('Authorization') || '';
  const res = await fetch(`${base()}/rpc/turobook_is_admin`, { method: 'POST', headers: { Authorization: auth, apikey: anonKey(), 'Content-Type': 'application/json' }, body: '{}' });
  return res.ok && (await res.json()) === true;
}
const aalOf = (auth) => { try { return JSON.parse(atob(auth.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal; } catch { return ''; } };
/* The signed-in person, from the JWT the browser sent. Only a confirmed email may start billing. */
export async function currentUser(req) {
  const auth = req.headers.get('Authorization') || ''; if (!/^Bearer .+/.test(auth)) return null;
  const res = await fetch(`${need('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: auth, apikey: anonKey() } });
  if (!res.ok) return null; const u = await res.json(); if (!u || !u.id || !u.email_confirmed_at) return null;
  /* Two-step login on: a login that has not passed the code step does not count. The token itself was checked by the call above. */
  const on = (u.factors || []).some((f) => f.status === 'verified');
  return on && aalOf(auth) !== 'aal2' ? null : u;
}
export async function subscriptionRow(owner) {
  const res = await fetch(`${base()}/turobook_subscriptions?owner=eq.${owner}&select=stripe_customer_id,stripe_subscription_id,status,plan`, { headers: svc() });
  if (!res.ok) throw new Error('Could not read the subscription'); return (await res.json())[0] || null;
}
export async function rpc(name, args) {
  const res = await fetch(`${base()}/rpc/${name}`, { method: 'POST', headers: svc(), body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${name} failed: ${res.status}`);
  const text = await res.text(); return text ? JSON.parse(text) : null;   // functions that return nothing reply with an empty body
}
export const siteUrl = () => (Deno.env.get('SITE_URL') || 'https://finakut.com').replace(/\/$/, '');
