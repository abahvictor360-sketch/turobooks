/* Node server (server.js) for the Supabase version: clean links, private files blocked, no path traversal. */
const assert = require('assert'); const http = require('http'); const server = require('../server.js');
const get = (port, p, method = 'GET') => new Promise((ok, bad) => { const r = http.request({ port, path: p, method }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body: b })); }); r.on('error', bad); r.end(); });
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok -', name); };
server.listen(0, async () => {
  const port = server.address().port;
  try {
    await t('home, clean links and the app folder', async () => {
      assert.match((await get(port, '/')).body, /FinAcctBook/i);
      for (const p of ['/login', '/signup', '/pricing', '/reset']) { const r = await get(port, p); assert.strictEqual(r.status, 200, p); assert.match(r.headers['content-type'], /text\/html/); }
      const a = await get(port, '/app'); assert.strictEqual(a.status, 301); assert.strictEqual(a.headers.location, '/app/');
      assert.strictEqual((await get(port, '/app/')).status, 200);
      const js = await get(port, '/app/config.js'); assert.strictEqual(js.status, 200); assert.match(js.headers['content-type'], /javascript/);
    });
    await t('.html is hidden: old addresses redirect to clean ones', async () => {
      for (const [from, to] of [['/login.html', '/login'], ['/signup.html?plan=payroll', '/signup?plan=payroll'], ['/reset.html?token=abc', '/reset?token=abc'], ['/pricing.html', '/pricing'], ['/index.html', '/'], ['/app/index.html', '/app/']]) {
        const r = await get(port, from); assert.strictEqual(r.status, 301, from); assert.strictEqual(r.headers.location, to, from);
      }
      assert.strictEqual((await get(port, '/nope.html')).status, 404);
    });
    await t('security headers on every response', async () => { const r = await get(port, '/login'); assert.strictEqual(r.headers['x-frame-options'], 'DENY'); assert.strictEqual(r.headers['x-content-type-options'], 'nosniff'); });
    await t('project files and the PHP API are not served', async () => {
      for (const p of ['/api/config.sample.php', '/api/index.php', '/database/turobook-mysql.sql', '/docs/php-mysql.md', '/tests/ledger.test.js', '/supabase/migrations/README.md',
        '/README.md', '/package.json', '/server.js', '/.htaccess', '/.git/config', '/admin/index.html', '/downloads/turobook-mysql.sql']) assert.strictEqual((await get(port, p)).status, 404, p);
    });
    await t('no path traversal', async () => {
      for (const p of ['/../../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/app/..%2f..%2fetc%2fpasswd', '/%00']) assert.notStrictEqual((await get(port, p)).status, 200, p);
    });
    await t('scripts are re-checked on every load; an unchanged file answers 304', async () => {
      const r = await get(port, '/app/ledger.js'); assert.strictEqual(r.headers['cache-control'], 'no-cache'); assert.ok(r.headers.etag);
      const again = (tag) => new Promise((ok) => http.get({ port, path: '/app/ledger.js', headers: { 'If-None-Match': tag } }, (x) => { x.resume(); ok(x.statusCode); }));
      assert.strictEqual(await again(r.headers.etag), 304); assert.strictEqual(await again('W/"old"'), 200);
    });
    await t('only GET and HEAD', async () => { assert.strictEqual((await get(port, '/', 'POST')).status, 405); assert.strictEqual((await get(port, '/', 'HEAD')).status, 200); });
    console.log(`${n} server tests passed`);
  } catch (e) { console.error('FAIL', e.message); process.exitCode = 1; }
  server.close();
});

/* Settings from environment variables / .env (Hostinger's Node.js screen). */
(() => {
  const { browserConfig } = require('../server.js');
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), jwt = (role) => `${b64({ alg: 'HS256' })}.${b64({ role })}.sig`;
  assert.deepStrictEqual(browserConfig({}), {});
  assert.deepStrictEqual(browserConfig({ SUPABASE_URL: ' https://abc.supabase.co/ ', SUPABASE_ANON_KEY: jwt('anon'), REQUIRE_SUBSCRIPTION: 'true' }),
    { supabaseUrl: 'https://abc.supabase.co', supabaseAnonKey: jwt('anon'), requireSubscription: true, apiUrl: '' });
  assert.strictEqual(browserConfig({ REQUIRE_SUBSCRIPTION: 'false' }).requireSubscription, false);
  assert.throws(() => browserConfig({ SUPABASE_ANON_KEY: jwt('service_role') }), /secret/);
  assert.throws(() => browserConfig({ SUPABASE_ANON_KEY: 'sb_secret_abc' }), /secret/);
  assert.throws(() => browserConfig({ SUPABASE_URL: 'http://abc.supabase.co' }), /https/);
  console.log('ok - environment settings: public values only, secret keys refused');
})();
