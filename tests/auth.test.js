const assert = require('assert'); const make = require('../auth.js');
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok -', name); };

/* A fake window: in-memory storage, scripted fetch, recorded redirects. */
function world(config, script) {
  const mem = new Map(), calls = [], redirects = [];
  const W = { TUROBOOK_CONFIG: config, localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) },
    location: { replace: (u) => redirects.push(u) },
    fetch: async (url, init) => { calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null }); const r = script(url, init); if (r === 'network') throw new Error('offline'); return { ok: r.status < 400, status: r.status, json: async () => r.body || {} }; } };
  return { A: make(W), W, mem, calls, redirects };
}
const CFG = { supabaseUrl: 'https://x.supabase.co/', supabaseAnonKey: 'anon' };
const sess = (extra) => ({ status: 200, body: { access_token: 'at', refresh_token: 'rt', expires_in: 3600, user: { id: 'u1', email: 'a@b.co', user_metadata: { business_name: 'Abbeygrate Car Rental', owner_name: 'Reece' } }, ...extra } });

(async () => {
  const { A } = world({}, () => ({ status: 500 }));
  await t('password rules and strength meter', () => {
    assert.ok(A.passwordProblem('short1')); assert.ok(A.passwordProblem('allletters')); assert.ok(A.passwordProblem('12345678')); assert.ok(A.passwordProblem('a1'.repeat(40)));
    assert.strictEqual(A.passwordProblem('Abbey2026'), null); assert.strictEqual(A.passwordStrength(''), 0);
    assert.ok(A.passwordStrength('Tr0ub4dor&3xyz') > A.passwordStrength('abcdefg1'));
  });
  await t('email validation', () => { assert.ok(A.validEmail('a@b.co')); ['', 'a', 'a@b', '@b.co', 'a b@c.de'].forEach((e) => assert.ok(!A.validEmail(e), e)); });
  await t('safeNext only allows same-site relative paths', () => {
    assert.strictEqual(A.safeNext('app/index.html#/ledger'), 'app/index.html#/ledger'); assert.strictEqual(A.safeNext('app/index.html?x=1'), 'app/index.html?x=1');
    ['https://evil.com', '//evil.com', 'javascript:alert(1)', '/\\evil.com', 'app/../../etc', '..', 'a b', undefined, '', 'data:text/html,x', 'app\\x'].forEach((x) => assert.strictEqual(A.safeNext(x), 'app/index.html', String(x)));
    assert.strictEqual(A.safeNext('http://x', 'pricing.html'), 'pricing.html');
  });
  await t('error messages are friendly and never leak server text', () => {
    assert.match(A.friendly({ status: 400, data: { error_code: 'invalid_credentials' } }), /incorrect/);
    assert.match(A.friendly({ status: 400, data: { msg: 'Invalid login credentials' } }), /incorrect/);
    assert.match(A.friendly({ status: 422, data: { error_code: 'user_already_exists' } }), /already exists/);
    assert.match(A.friendly({ status: 400, data: { error_code: 'email_not_confirmed' } }), /confirm your email/);
    assert.match(A.friendly({ status: 429, data: {} }), /Too many/); assert.match(A.friendly({ status: 0, data: {} }), /reach the server/);
    assert.ok(!/SELECT|stack|pg_/.test(A.friendly({ status: 500, data: { message: 'pg_stat SELECT failure' } })));
  });

  await t('preview mode: nothing is sent, no password stored, local profile created', async () => {
    const w = world({}, () => ({ status: 500 }));
    assert.ok(!w.A.configured()); assert.deepStrictEqual(await w.A.signIn({ email: 'a@b.co', password: 'x' }), { status: 'preview' });
    assert.deepStrictEqual(await w.A.signUp({ email: 'a@b.co', password: 'Secret123', businessName: 'Maple Wheels', ownerName: 'Ada' }), { status: 'preview' });
    assert.strictEqual(w.calls.length, 0); const prof = JSON.parse(w.mem.get(w.A.PROFILE_KEY)); assert.strictEqual(prof.businessName, 'Maple Wheels');
    assert.ok(![...w.mem.values()].some((v) => v.includes('Secret123')), 'password must not be stored');
    assert.ok(w.A.guard('login.html'), 'guard allows preview'); assert.strictEqual(w.redirects.length, 0);
  });
  await t('sign up with auto-confirm: stores session, applies profile, sends metadata', async () => {
    const w = world(CFG, () => sess());
    const r = await w.A.signUp({ email: ' Reece@Example.com ', password: 'Secret123', businessName: 'Abbeygrate Car Rental', ownerName: 'Reece', plan: 'host' });
    assert.strictEqual(r.status, 'session'); const c = w.calls[0];
    assert.strictEqual(c.url, 'https://x.supabase.co/auth/v1/signup'); assert.strictEqual(c.init.headers.apikey, 'anon');
    assert.deepStrictEqual(c.body, { email: 'reece@example.com', password: 'Secret123', data: { business_name: 'Abbeygrate Car Rental', owner_name: 'Reece', plan: 'host' } });
    assert.strictEqual(w.A.session().access_token, 'at'); assert.strictEqual(JSON.parse(w.mem.get(w.A.PROFILE_KEY)).businessName, 'Abbeygrate Car Rental');
  });
  await t('sign up needing email confirmation stores no session', async () => {
    const w = world(CFG, () => ({ status: 200, body: { id: 'u1', email: 'a@b.co' } }));
    assert.strictEqual((await w.A.signUp({ email: 'a@b.co', password: 'Secret123', businessName: 'X' })).status, 'confirm'); assert.strictEqual(w.A.session(), null);
  });
  await t('sign up errors map to friendly messages', async () => {
    const w = world(CFG, () => ({ status: 422, body: { error_code: 'user_already_exists', msg: 'User already registered' } }));
    const r = await w.A.signUp({ email: 'a@b.co', password: 'Secret123', businessName: 'X' }); assert.strictEqual(r.status, 'error'); assert.match(r.message, /already exists/);
  });
  await t('sign in: success, wrong password, offline', async () => {
    let w = world(CFG, () => sess()); assert.strictEqual((await w.A.signIn({ email: 'A@B.co', password: 'Secret123' })).status, 'session');
    assert.ok(w.calls[0].url.endsWith('/auth/v1/token?grant_type=password')); assert.strictEqual(w.calls[0].body.email, 'a@b.co');
    w = world(CFG, () => ({ status: 400, body: { error_code: 'invalid_credentials' } })); const bad = await w.A.signIn({ email: 'a@b.co', password: 'nope' });
    assert.strictEqual(bad.status, 'error'); assert.match(bad.message, /incorrect/); assert.strictEqual(w.A.session(), null);
    w = world(CFG, () => 'network'); assert.match((await w.A.signIn({ email: 'a@b.co', password: 'x' })).message, /reach the server/);
  });
  await t('recovery never reveals whether an email has an account', async () => {
    let w = world(CFG, () => ({ status: 200 })); assert.strictEqual((await w.A.recover('x@y.co')).status, 'sent');
    w = world(CFG, () => ({ status: 400, body: { msg: 'User not found' } })); assert.strictEqual((await w.A.recover('x@y.co')).status, 'sent');
    w = world(CFG, () => ({ status: 429 })); assert.strictEqual((await w.A.recover('x@y.co')).status, 'error');
  });
  await t('recovery link: redirect_to is passed, token is read from the hash, expired/invalid links are reported', async () => {
    const w = world(CFG, () => ({ status: 200 })); await w.A.recover('A@b.co', 'https://turobook.example/reset.html');
    assert.ok(w.calls[0].url.endsWith('/auth/v1/recover?redirect_to=https%3A%2F%2Fturobook.example%2Freset.html')); assert.strictEqual(w.calls[0].body.email, 'a@b.co');
    const A2 = w.A; assert.deepStrictEqual(A2.recoveryFromHash('#access_token=abc&refresh_token=r&type=recovery'), { token: 'abc' });
    assert.strictEqual(A2.recoveryFromHash('#access_token=abc&type=signup'), null); assert.strictEqual(A2.recoveryFromHash(''), null);
    assert.match(A2.recoveryFromHash('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired').error, /invalid or has expired/);
  });
  await t('setPassword: validates first, sends the token, never stores a session', async () => {
    let w = world(CFG, () => ({ status: 200, body: {} }));
    assert.match((await w.A.setPassword('tok', 'short')).message, /8 characters/); assert.strictEqual(w.calls.length, 0);
    assert.strictEqual((await w.A.setPassword('tok', 'Newpass2026')).status, 'ok'); const c = w.calls[0];
    assert.strictEqual(c.init.method, 'PUT'); assert.ok(c.url.endsWith('/auth/v1/user')); assert.strictEqual(c.init.headers.Authorization, 'Bearer tok'); assert.deepStrictEqual(c.body, { password: 'Newpass2026' }); assert.strictEqual(w.A.session(), null);
    w = world(CFG, () => ({ status: 401, body: {} })); assert.match((await w.A.setPassword('old', 'Newpass2026')).message, /expired/);
    assert.strictEqual((await world({}, () => ({ status: 500 })).A.setPassword('t', 'Newpass2026')).status, 'preview');
  });
  await t('guard: redirects without a session, allows with one, refreshes an expired one', async () => {
    let w = world(CFG, () => sess()); assert.strictEqual(w.A.guard('../login.html', 'app/index.html'), false); assert.strictEqual(w.redirects[0], '../login.html?next=app%2Findex.html');
    await w.A.signIn({ email: 'a@b.co', password: 'Secret123' }); w.redirects.length = 0; assert.strictEqual(w.A.guard('../login.html'), true); assert.strictEqual(w.redirects.length, 0);
    const s = w.A.session(); s.expires_at = Date.now() - 1000; w.W.localStorage.setItem(w.A.SESSION_KEY, JSON.stringify(s));
    w.calls.length = 0; assert.strictEqual(w.A.guard('../login.html'), true); await new Promise((r) => setTimeout(r, 10));
    assert.ok(w.calls[0].url.endsWith('grant_type=refresh_token')); assert.strictEqual(w.calls[0].body.refresh_token, 'rt'); assert.strictEqual(w.redirects.length, 0);
    // refresh fails -> session cleared and redirected
    const f = world(CFG, () => ({ status: 400, body: {} })); f.W.localStorage.setItem(f.A.SESSION_KEY, JSON.stringify({ access_token: 'x', refresh_token: 'y', expires_at: Date.now() - 5000 }));
    f.A.guard('../login.html'); await new Promise((r) => setTimeout(r, 10)); assert.strictEqual(f.A.session(), null); assert.strictEqual(f.redirects.length, 1);
  });
  await t('sign out clears the session and tells the server', async () => {
    const w = world(CFG, () => sess()); await w.A.signIn({ email: 'a@b.co', password: 'Secret123' }); w.calls.length = 0; await w.A.signOut();
    assert.strictEqual(w.A.session(), null); assert.ok(w.calls[0].url.endsWith('/auth/v1/logout')); assert.strictEqual(w.calls[0].init.headers.Authorization, 'Bearer at');
  });
  console.log(`\n${n} passed`);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
