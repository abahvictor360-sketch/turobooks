/* Drives the support alert function (source and dashboard build) with Deno, the database and Resend faked. */
const assert = require('assert'), path = require('path'), { pathToFileURL } = require('url');
const ENV = { SUPABASE_URL: 'https://sb.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', RESEND_API_KEY: 're_x' };
let handler, T, mails, failAt, admin;
globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: (k) => ENV[k] } };
const reply = (b, status = 200) => ({ ok: status < 300, status, json: async () => b });
globalThis.fetch = async (url, init = {}) => {
  if (url === 'https://api.resend.com/emails') { assert.strictEqual(init.headers.Authorization, 'Bearer re_x'); if (mails.length === failAt) return reply({ message: 'You can only send testing emails to your own email address' }, 403); mails.push(JSON.parse(init.body)); return reply({ id: 'm' }); }
  const u = new URL(url);
  if (u.pathname.endsWith('/rpc/turobook_is_admin')) return reply(admin && init.headers.Authorization === 'Bearer jwt');
  if (u.pathname.startsWith('/auth/v1/admin/users/')) return reply({ email: 'pat@example.com' });
  const rows = T[u.pathname.split('/').pop()], q = u.searchParams, ids = q.get('id') && q.get('id').slice(4, -1).split(',').map(Number);
  assert.strictEqual(init.headers.Authorization, 'Bearer service');
  const hit = rows.filter((r) => (!ids || ids.includes(r.id)) && (!q.has('notified_at') || r.notified_at === null) && (!q.has('from_admin') || !r.from_admin)).slice(0, Number(q.get('limit')) || 999);
  if (init.method === 'PATCH') hit.forEach((r) => Object.assign(r, JSON.parse(init.body)));
  return reply(hit.map((r) => ({ ...r })));
};
const post = (b = {}) => handler(new Request('https://fn.test/', { method: 'POST', headers: { Authorization: 'Bearer jwt' }, body: JSON.stringify(b) }));
const fresh = () => { mails = []; failAt = -1; admin = false; ENV.RESEND_API_KEY = 're_x';
  T = { turobook_support_requests: [{ id: 1, name: 'Vee\r\nBcc: x', email: 'vee@example.com', body: 'Vans?', notified_at: null }, { id: 2, name: null, email: 'old@example.com', body: 'old', notified_at: 'x' }],
    turobook_support_messages: [{ id: 7, owner: 'o1', from_admin: false, body: 'Help', notified_at: null }, { id: 8, owner: 'o1', from_admin: true, body: 'answer', notified_at: null }] }; };
let n = 0; const t = async (name, fn) => { try { fresh(); await fn(); n++; console.log('ok -', name); } catch (e) { console.error('FAIL ' + name + '\n' + e.stack); process.exit(1); } };
(async () => {
  for (const f of ['functions/turobook-support-notify/index.ts', 'dashboard-paste/turobook-support-notify.ts']) {
    await import(pathToFileURL(path.join(__dirname, '..', 'supabase', f)).href); console.log(f);
    await t('emails each new message once, and never our own replies', async () => {
      assert.strictEqual((await post()).status, 200); assert.strictEqual(mails.length, 2); await post(); assert.strictEqual(mails.length, 2);
      const [a, b] = mails; assert.deepStrictEqual(a.to, ['support@oasisorchardtechnologies.com']); assert.strictEqual(a.reply_to, 'vee@example.com'); assert.strictEqual(a.subject, 'New message from Vee Bcc: x'); assert.ok(a.text.includes('Vans?'));
      assert.ok(b.subject.includes('pat@example.com') && b.text.includes('Help') && !b.reply_to);
    });
    await t('two calls at once do not email twice', async () => { await Promise.all([post(), post()]); assert.strictEqual(mails.length, 2); });
    await t('a failed email is tried again next time, and the reason is not shown to the public', async () => {
      failAt = 1; const r = await post(); assert.strictEqual(r.status, 500); assert.ok(!/testing emails/.test((await r.json()).error)); assert.strictEqual(T.turobook_support_messages[0].notified_at, null); assert.ok(T.turobook_support_requests[0].notified_at);
      failAt = -1; await post(); assert.strictEqual(mails.length, 2);
    });
    await t('test email: admins only, and admins see why it failed', async () => {
      assert.strictEqual((await post({ test: true })).status, 403); assert.strictEqual(mails.length, 0);
      admin = true; assert.strictEqual((await post({ test: true })).status, 200); assert.strictEqual(mails[0].subject, 'FinAcctBook test alert');
      fresh(); admin = true; failAt = 0; assert.match((await (await post({ test: true })).json()).error, /testing emails/);
      ENV.RESEND_API_KEY = ''; assert.match((await (await post({ test: true })).json()).error, /RESEND_API_KEY/); assert.strictEqual(T.turobook_support_requests[0].notified_at, null);
    });
  }
  console.log(`\n${n} passed`);
})();
