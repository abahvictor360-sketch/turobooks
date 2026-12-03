export const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
export const need = (name) => { const v = Deno.env.get(name); if (!v) throw new Error(`Missing function secret ${name}`); return v; };
export async function stripe(path, { method = 'GET', form } = {}) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, { method, headers: { Authorization: `Bearer ${need('STRIPE_SECRET_KEY')}`, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form });
  const data = await res.json(); if (!res.ok) throw new Error((data.error && data.error.message) || `Stripe ${res.status}`); return data;
}
/* The signed-in person, from the JWT the browser sent. Only a confirmed email may start billing. */
export async function currentUser(req) {
  const auth = req.headers.get('Authorization') || ''; if (!/^Bearer .+/.test(auth)) return null;
  const res = await fetch(`${need('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: auth, apikey: need('SUPABASE_ANON_KEY') } });
  if (!res.ok) return null; const u = await res.json(); return u && u.id && u.email_confirmed_at ? u : null;
}
const base = () => `${need('SUPABASE_URL')}/rest/v1`;
const svc = () => ({ apikey: need('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${need('SUPABASE_SERVICE_ROLE_KEY')}`, 'Content-Type': 'application/json' });
export async function subscriptionRow(owner) {
  const res = await fetch(`${base()}/turobook_subscriptions?owner=eq.${owner}&select=stripe_customer_id,stripe_subscription_id,status,plan`, { headers: svc() });
  if (!res.ok) throw new Error('Could not read the subscription'); return (await res.json())[0] || null;
}
export async function rpc(name, args) {
  const res = await fetch(`${base()}/rpc/${name}`, { method: 'POST', headers: svc(), body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${name} failed: ${res.status}`); return res.json();
}
export const siteUrl = () => (Deno.env.get('SITE_URL') || 'https://turobook.vercel.app').replace(/\/$/, '');
