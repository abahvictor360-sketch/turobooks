// turobook-support-notify: single-file build for the Supabase dashboard editor (generated; edit supabase/functions instead).
// ---- turobook-support-notify ----
// Emails the FinAcctBook team about new support messages (from the app and the home page). Sent with Resend.
// Secrets: RESEND_API_KEY (required). Optional: SUPPORT_EMAIL (who gets the alerts), SUPPORT_FROM (needs a domain verified in Resend), SITE_URL.
// Calling it is harmless: it takes no text and no address from the caller, and each stored message is emailed once.
// { "test": true } sends a test email and is for FinAcctBook admins only.
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const env = (n: string) => Deno.env.get(n) || '';
/* Supabase's classic env keys, or the newer JSON dictionaries some projects provide. */
const keyFrom = (legacy: string, dict: string) => { if (env(legacy)) return env(legacy); try { const d = JSON.parse(env(dict) || '{}'); return String(d.default || Object.values(d)[0] || ''); } catch { return ''; } };
const service = () => { const k = keyFrom('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'); return { apikey: k, ...(k.startsWith('sb_') ? {} : { Authorization: `Bearer ${k}` }), 'Content-Type': 'application/json' }; };
const site = () => (env('SITE_URL') || 'https://turobook.oasisorchardtech.com').replace(/\/$/, '');
const oneLine = (s: unknown) => String(s || '').replace(/[\r\n\t]+/g, ' ').trim();

async function db(path: string, init: { method?: string; body?: unknown } = {}) {
  const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/${path}`, { method: init.method || 'GET', headers: { ...service(), Prefer: 'return=representation' }, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  if (!res.ok) throw new Error(`database ${res.status} on ${path.split('?')[0]}`);
  return res.json();
}
async function mail(subject: string, text: string, replyTo?: string) {
  const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env('SUPPORT_FROM') || 'FinAcctBook support <onboarding@resend.dev>', to: [env('SUPPORT_EMAIL') || 'support@oasisorchardtechnologies.com'], subject: subject.slice(0, 150), text, ...(replyTo ? { reply_to: replyTo } : {}) }) });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.message || `Resend ${res.status}`); }
}
/* Marks the waiting rows first, so two calls at once never email the same message twice. */
async function claim(table: string, filter: string) {
  const rows = await db(`${table}?notified_at=is.null${filter}&select=id&order=id&limit=20`);
  if (!rows.length) return [];
  const got = await db(`${table}?id=in.(${rows.map((r: { id: number }) => r.id).join(',')})&notified_at=is.null`, { method: 'PATCH', body: { notified_at: new Date().toISOString() } });
  return got.sort((a: { id: number }, b: { id: number }) => a.id - b.id);
}
async function customer(owner: string) {
  const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/admin/users/${owner}`, { headers: service() });
  return res.ok ? oneLine((await res.json()).email) : '';
}
// deno-lint-ignore no-explicit-any
async function sendAll(table: string, rows: any[], build: (r: any) => Promise<[string, string, string?]>) {
  for (let i = 0; i < rows.length; i++) {
    try { await mail(...await build(rows[i])); }
    catch (e) {   // give back this one and the rest: the next call tries again
      await db(`${table}?id=in.(${rows.slice(i).map((r) => r.id).join(',')})`, { method: 'PATCH', body: { notified_at: null } });
      throw e;
    }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const body = await req.json().catch(() => ({}));
  let admin = false;
  try {
    if (body && body.test) {
      const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/turobook_is_admin`, { method: 'POST', headers: { Authorization: req.headers.get('Authorization') || '', apikey: keyFrom('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS'), 'Content-Type': 'application/json' }, body: '{}' });
      admin = res.ok && (await res.json()) === true;
      if (!admin) return json({ error: 'Admins only' }, 403);
    }
    if (!env('RESEND_API_KEY')) throw new Error('Add the RESEND_API_KEY secret to your Supabase functions first.');
    if (admin) await mail('FinAcctBook test alert', `Support email alerts are working.\n\nOpen support: ${site()}/app/#/support`);
    const requests = await claim('turobook_support_requests', '');
    await sendAll('turobook_support_requests', requests, async (r) => [`New message from ${oneLine(r.name) || oneLine(r.email)}`,
      `${oneLine(r.name) || 'A visitor'} (${oneLine(r.email)}) wrote from the FinAcctBook home page:\n\n${r.body}\n\nReply to this email to answer them. Then mark it done: ${site()}/app/#/support`, oneLine(r.email)]);
    const messages = await claim('turobook_support_messages', '&from_admin=is.false');
    await sendAll('turobook_support_messages', messages, async (r) => { const who = await customer(r.owner) || 'A customer';
      return [`Support message from ${who}`, `${who} wrote in FinAcctBook:\n\n${r.body}\n\nAnswer in FinAcctBook so they see your reply: ${site()}/app/#/support`]; });
    return json({ ok: true });
  } catch (e) {
    console.error('support-notify', (e as Error).message);
    return json({ error: admin ? (e as Error).message : 'The alert was not sent.' }, 500);
  }
});
