const assert = require('assert'); const make = require('../auth.js');
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok -', name); };

/* A fake window with a scripted supabase-js client. `script` maps a method name to its result (or a function of its args). */
function world(config, script, loc) {
  const mem = new Map(), calls = [], made = [];
  const call = (name) => async (...args) => { calls.push({ name, args }); const r = script[name]; const out = typeof r === 'function' ? r(...args) : r; if (out === 'throw') throw new Error('offline'); return out; };
  const W = { TUROBOOK_CONFIG: config, location: loc || { protocol: 'https:', href: 'https://turobook.example/login.html' },
    localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) },
    supabase: { createClient: (url, key, opts) => { made.push({ url, key, opts }); return { auth: { signUp: call('signUp'), signInWithPassword: call('signIn'), resetPasswordForEmail: call('recover'), updateUser: call('updateUser'), getSession: call('getSession'), signOut: call('signOut'), refreshSession: call('refreshSession'),
      mfa: { listFactors: script.listFactors ? call('listFactors') : async () => ({ data: { all: [] }, error: null }), getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: script.aal || 'aal1', nextLevel: 'aal1' }, error: null }), challengeAndVerify: call('verify'), enroll: call('enroll'), unenroll: call('unenroll') } } }; } },
    MfaFlow: require('../app/mfa.js') };
  return { A: make(W), W, mem, calls, made };
}
const CFG = { supabaseUrl: 'https://x.supabase.co/', supabaseAnonKey: 'anon' };
const SESSION = { access_token: 'at', user: { id: 'u1', email: 'a@b.co' } };
const err = (status, code, message) => ({ error: { status, code, message } });

(async () => {
  const { A } = world({}, {});
  await t('password rules and strength meter', () => {
    assert.ok(A.passwordProblem('short1')); assert.ok(A.passwordProblem('allletters')); assert.ok(A.passwordProblem('12345678')); assert.ok(A.passwordProblem('a1'.repeat(40)));
    assert.strictEqual(A.passwordProblem('Abbey2026'), null); assert.strictEqual(A.passwordStrength(''), 0); assert.ok(A.passwordStrength('Tr0ub4dor&3xyz') > A.passwordStrength('abcdefg1'));
  });
  await t('email validation', () => { assert.ok(A.validEmail('a@b.co')); ['', 'a', 'a@b', '@b.co', 'a b@c.de'].forEach((e) => assert.ok(!A.validEmail(e), e)); });
  await t('safeNext only allows same-site relative paths', () => {
    assert.strictEqual(A.safeNext('app/index.html#/ledger'), 'app/index.html#/ledger'); assert.strictEqual(A.safeNext('app/index.html?viewAs=1b2c-3d'), 'app/index.html?viewAs=1b2c-3d');
    ['https://evil.com', '//evil.com', 'javascript:alert(1)', '/\\evil.com', 'app/../../etc', '..', 'a b', undefined, '', 'data:text/html,x', 'app\\x'].forEach((x) => assert.strictEqual(A.safeNext(x), '/app/', String(x)));
    assert.strictEqual(A.safeNext('/app/?viewAs=1b2c-3d'), '/app/?viewAs=1b2c-3d');
    assert.strictEqual(A.safeNext('http://x', 'pricing.html'), 'pricing.html');
  });
  await t('error messages are friendly and never leak server text', () => {
    assert.match(A.friendly({ status: 400, code: 'invalid_credentials' }), /incorrect/); assert.match(A.friendly({ status: 400, message: 'Invalid login credentials' }), /incorrect/);
    assert.match(A.friendly({ status: 422, code: 'user_already_exists' }), /already exists/); assert.match(A.friendly({ status: 400, code: 'email_not_confirmed' }), /confirm your email/);
    assert.match(A.friendly({ status: 429 }), /Too many/); assert.match(A.friendly({ status: 400, code: 'over_email_send_rate_limit' }), /Too many/); assert.match(A.friendly({ status: 0 }), /reach the server/);
    assert.match(A.friendly({ message: 'Failed to fetch' }), /reach the server/); assert.match(A.friendly({ status: 422, code: 'weak_password', message: 'Password is known to be weak' }), /not accepted/);
    assert.ok(!/SELECT|stack|pg_|jwt/i.test(A.friendly({ status: 500, message: 'pg_stat SELECT jwt failure' })));
  });

  await t('preview mode: nothing is sent, no password stored, local profile created', async () => {
    const w = world({}, {}); assert.ok(!w.A.configured());
    assert.deepStrictEqual(await w.A.signIn({ email: 'a@b.co', password: 'x' }), { status: 'preview' }); assert.deepStrictEqual(await w.A.recover('a@b.co'), { status: 'preview' }); assert.deepStrictEqual(await w.A.setPassword('Newpass2026'), { status: 'preview' });
    assert.deepStrictEqual(await w.A.signUp({ email: 'a@b.co', password: 'Secret123', businessName: 'Maple Wheels', ownerName: 'Ada' }), { status: 'preview' });
    assert.strictEqual(w.made.length, 0, 'no client is created'); assert.strictEqual(w.calls.length, 0); assert.strictEqual(JSON.parse(w.mem.get(w.A.PROFILE_KEY)).businessName, 'Maple Wheels');
    assert.ok(![...w.mem.values()].some((v) => v.includes('Secret123')), 'password must not be stored'); assert.strictEqual(await w.A.getSession(), null);
  });
  await t('one client, anon key only, session persistence on', async () => {
    const w = world(CFG, { signIn: { data: { session: SESSION }, error: null } }); await w.A.signIn({ email: 'a@b.co', password: 'x' }); await w.A.signIn({ email: 'a@b.co', password: 'x' });
    assert.strictEqual(w.made.length, 1); assert.deepStrictEqual([w.made[0].url, w.made[0].key], ['https://x.supabase.co', 'anon']); assert.strictEqual(w.made[0].opts.auth.persistSession, true);
  });
  await t('sign up: sends metadata and the app as the confirmation redirect', async () => {
    const w = world(CFG, { signUp: { data: { session: SESSION, user: SESSION.user }, error: null } });
    assert.strictEqual((await w.A.signUp({ email: ' Reece@Example.com ', password: 'Secret123', businessName: 'Abbeygrate Car Rental', ownerName: 'Reece', plan: 'accounting' })).status, 'session');
    assert.deepStrictEqual(w.calls[0].args[0], { email: 'reece@example.com', password: 'Secret123', options: { data: { business_name: 'Abbeygrate Car Rental', owner_name: 'Reece', plan: 'accounting', interval: 'monthly' }, emailRedirectTo: 'https://turobook.example/app/' } });
  });
  await t('sign up needing email confirmation, existing email, rate limit, offline', async () => {
    assert.strictEqual((await world(CFG, { signUp: { data: { session: null, user: { id: 'u2' } }, error: null } }).A.signUp({ email: 'a@b.co', password: 'Secret123', businessName: 'X' })).status, 'confirm');
    assert.match((await world(CFG, { signUp: { data: {}, ...err(422, 'user_already_exists', 'User already registered') } }).A.signUp({ email: 'a@b.co', password: 'Secret123', businessName: 'X' })).message, /already exists/);
    assert.match((await world(CFG, { signUp: { data: {}, ...err(429, 'over_request_rate_limit', 'x') } }).A.signUp({ email: 'a@b.co', password: 'Secret123', businessName: 'X' })).message, /Too many/);
    assert.match((await world(CFG, { signUp: () => 'throw' }).A.signUp({ email: 'a@b.co', password: 'Secret123', businessName: 'X' })).message, /reach the server/);
  });
  const F = (id, status = 'verified') => ({ id, friendly_name: 'Authenticator ' + id, factor_type: 'totp', status }), factors = (...all) => ({ data: { all }, error: null }), SIGNED = { data: { session: SESSION }, error: null };
  const wrong = err(422, 'mfa_verification_failed', 'Invalid TOTP code entered'), good = { data: {}, error: null };
  await t('two-step login: a correct password alone is not enough once it is on', async () => {
    assert.strictEqual((await world(CFG, { signIn: SIGNED }).A.signIn({ email: 'a@b.co', password: 'x' })).status, 'session');
    assert.strictEqual((await world(CFG, { signIn: SIGNED, listFactors: factors(F('1')) }).A.signIn({ email: 'a@b.co', password: 'x' })).status, 'mfa');
    assert.strictEqual((await world(CFG, { signIn: SIGNED, listFactors: factors(F('1', 'unverified')) }).A.signIn({ email: 'a@b.co', password: 'x' })).status, 'session', 'an unfinished setup does not count');
    assert.strictEqual((await world(CFG, { signIn: SIGNED, listFactors: () => 'throw' }).A.signIn({ email: 'a@b.co', password: 'x' })).status, 'error', 'could not check: do not open');
    assert.strictEqual(await world(CFG, { aal: 'aal2', listFactors: factors(F('1')) }).A.mfaState(), 'ok');
    assert.strictEqual(await world({ apiUrl: '/api/' }, {}).A.mfaState(), 'ok');
  });
  await t('two-step login: code check, backup authenticator, wrong code, rate limit', async () => {
    const w = world(CFG, { listFactors: factors(F('1'), F('2')), verify: ({ factorId, code }) => (factorId === '2' && code === '123456' ? good : wrong) });
    assert.deepStrictEqual(await w.A.verifyCode('123 456'), { status: 'ok' }); assert.match((await w.A.verifyCode('000000')).message, /not right/);
    const before = w.calls.length; assert.match((await w.A.verifyCode('12')).message, /6-digit/); assert.strictEqual(w.calls.length, before, 'nothing is sent for a short code');
    const r = world(CFG, { listFactors: factors(F('1'), F('2')), verify: err(429, 'over_request_rate_limit') }); assert.match((await r.A.verifyCode('123456')).message, /Too many/); assert.strictEqual(r.calls.filter((c) => c.name === 'verify').length, 1);
  });
  await t('two-step login: setup clears unfinished ones, removal needs a code', async () => {
    const w = world(CFG, { listFactors: factors(F('1'), F('9', 'unverified')), unenroll: good, refreshSession: good, enroll: { data: { id: '2', totp: { qr_code: 'data:x', secret: 'ABCD', uri: 'otpauth://x' } }, error: null }, verify: ({ code }) => (code === '123456' ? good : wrong) });
    const m = require('../app/mfa.js')(w.W.supabase.createClient());
    const s = await m.begin(); assert.strictEqual(s.id, '2'); assert.deepStrictEqual(w.calls.filter((c) => c.name === 'unenroll').map((c) => c.args[0].factorId), ['9']); assert.strictEqual(w.calls.find((c) => c.name === 'enroll').args[0].friendlyName, 'Authenticator 2');
    assert.ok((await m.remove('1', '000000')).error); assert.strictEqual(w.calls.filter((c) => c.name === 'unenroll').length, 1, 'not removed'); assert.ok((await m.remove('1', '123456')).ok); assert.strictEqual(w.calls.filter((c) => c.name === 'unenroll').length, 2);
  });
  await t('no redirect_to for file:// pages (it would be rejected by Supabase)', async () => {
    const w = world(CFG, { signUp: { data: { session: null }, error: null } }, { protocol: 'file:', href: 'file:///x/signup.html' });
    await w.A.signUp({ email: 'a@b.co', password: 'Secret123', businessName: 'X' }); assert.ok(!('emailRedirectTo' in w.calls[0].args[0].options));
  });
  await t('sign in: success, wrong password, offline, library missing', async () => {
    let w = world(CFG, { signIn: { data: { session: SESSION }, error: null } }); assert.strictEqual((await w.A.signIn({ email: 'A@B.co', password: 'Secret123' })).status, 'session'); assert.strictEqual(w.calls[0].args[0].email, 'a@b.co');
    w = world(CFG, { signIn: { data: { session: null }, ...err(400, 'invalid_credentials', 'Invalid login credentials') } }); const bad = await w.A.signIn({ email: 'a@b.co', password: 'nope' }); assert.strictEqual(bad.status, 'error'); assert.match(bad.message, /incorrect/);
    w = world(CFG, { signIn: () => 'throw' }); assert.match((await w.A.signIn({ email: 'a@b.co', password: 'x' })).message, /reach the server/);
    w = world(CFG, {}); delete w.W.supabase; assert.match((await w.A.signIn({ email: 'a@b.co', password: 'x' })).message, /did not load/);
  });
  await t('recovery never reveals whether an email has an account, and passes redirectTo', async () => {
    let w = world(CFG, { recover: { data: {}, error: null } }); assert.strictEqual((await w.A.recover('X@y.co', 'https://turobook.example/reset.html')).status, 'sent');
    assert.deepStrictEqual(w.calls[0].args, ['x@y.co', { redirectTo: 'https://turobook.example/reset.html' }]);
    w = world(CFG, { recover: { data: {}, ...err(400, 'user_not_found', 'User not found') } }); assert.strictEqual((await w.A.recover('x@y.co')).status, 'sent');
    w = world(CFG, { recover: { data: {}, ...err(429, 'over_email_send_rate_limit', 'x') } }); assert.strictEqual((await w.A.recover('x@y.co')).status, 'error');
    w = world(CFG, { recover: { data: {}, ...err(0, undefined, 'Failed to fetch') } }); assert.match((await w.A.recover('x@y.co')).message, /reach the server/);
  });
  await t('reset link: hash is read, errors reported, password updated for the recovery session', async () => {
    assert.deepStrictEqual(A.recoveryFromHash('#access_token=abc&refresh_token=r&type=recovery'), { token: true }); assert.strictEqual(A.recoveryFromHash('#access_token=abc&type=signup'), null); assert.strictEqual(A.recoveryFromHash(''), null);
    assert.match(A.recoveryFromHash('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired').error, /invalid or has expired/);
    let w = world(CFG, { getSession: { data: { session: SESSION } }, updateUser: { data: {}, error: null } });
    assert.match((await w.A.setPassword('short')).message, /8 characters/); assert.strictEqual(w.calls.length, 0);
    assert.strictEqual((await w.A.setPassword('Newpass2026')).status, 'ok'); assert.deepStrictEqual(w.calls.map((c) => c.name), ['getSession', 'updateUser']); assert.deepStrictEqual(w.calls[1].args[0], { password: 'Newpass2026' });
    w = world(CFG, { getSession: { data: { session: null } } }); assert.match((await w.A.setPassword('Newpass2026')).message, /expired/); assert.ok(!w.calls.some((c) => c.name === 'updateUser'));
    w = world(CFG, { getSession: { data: { session: SESSION } }, updateUser: { data: {}, ...err(401, 'not_authenticated', 'x') } }); assert.match((await w.A.setPassword('Newpass2026')).message, /expired/);
  });
  await t('getSession and signOut', async () => {
    let w = world(CFG, { getSession: { data: { session: SESSION } }, signOut: { error: null } }); assert.strictEqual((await w.A.getSession()).access_token, 'at'); await w.A.signOut(); assert.ok(w.calls.some((c) => c.name === 'signOut'));
    assert.strictEqual(await world(CFG, { getSession: () => 'throw' }).A.getSession(), null);
  });
  console.log(`\n${n} passed`);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

/* ---------- PHP + MySQL backend (apiUrl) ---------- */
function phpWorld(routes) {
  const sent = [];
  const W = { TUROBOOK_CONFIG: { apiUrl: '/api/', supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon' }, location: { protocol: 'https:', href: 'https://t.example/login.html' },
    localStorage: { getItem: () => null, setItem() {} },
    fetch: async (url, opts) => { const route = new URL(url, 'https://t.example').searchParams.get('r'); sent.push({ route, opts, body: opts.body && JSON.parse(opts.body) });
      const r = routes[route]; if (r === 'offline') throw new TypeError('Failed to fetch'); const [status, data] = r || [404, { error: 'Not found.' }]; return { status, json: async () => data }; } };
  return { A: make(W), sent };
}
(async () => {
  await t('php: apiUrl wins over Supabase and every write carries the CSRF header with cookies', async () => {
    const { A, sent } = phpWorld({ 'auth/login': [200, { status: 'session' }] });
    assert.ok(A.configured() && A.php());
    assert.deepStrictEqual(await A.signIn({ email: ' Me@X.co ', password: 'Abbey2026' }), { status: 'session' });
    assert.strictEqual(sent[0].opts.headers['X-Turobook'], '1'); assert.strictEqual(sent[0].opts.credentials, 'same-origin'); assert.strictEqual(sent[0].body.email, 'me@x.co');
  });
  await t('php: signup confirm / session / duplicate', async () => {
    let w = phpWorld({ 'auth/signup': [200, { status: 'confirm' }] });
    assert.deepStrictEqual(await w.A.signUp({ email: 'a@b.co', password: 'Abbey2026', businessName: 'Abbey', plan: 'payroll', interval: 'yearly' }), { status: 'confirm' });
    assert.deepStrictEqual([w.sent[0].body.business_name, w.sent[0].body.plan, w.sent[0].body.interval], ['Abbey', 'payroll', 'yearly']);
    w = phpWorld({ 'auth/signup': [200, { status: 'session' }] }); assert.strictEqual((await w.A.signUp({ email: 'a@b.co', password: 'Abbey2026', businessName: 'A' })).status, 'session');
    w = phpWorld({ 'auth/signup': [409, { error: 'x', code: 'user_already_exists' }] }); assert.match((await w.A.signUp({ email: 'a@b.co', password: 'Abbey2026', businessName: 'A' })).message, /already exists/);
  });
  await t('php: login errors are friendly', async () => {
    assert.match((await phpWorld({ 'auth/login': [403, { code: 'email_not_confirmed' }] }).A.signIn({ email: 'a@b.co', password: 'x' })).message, /confirm your email/);
    assert.match((await phpWorld({ 'auth/login': [400, { code: 'invalid_credentials' }] }).A.signIn({ email: 'a@b.co', password: 'x' })).message, /incorrect/);
    assert.match((await phpWorld({ 'auth/login': [429, { code: 'rate_limit' }] }).A.signIn({ email: 'a@b.co', password: 'x' })).message, /Too many/);
    assert.match((await phpWorld({ 'auth/login': 'offline' }).A.signIn({ email: 'a@b.co', password: 'x' })).message, /could not reach/);
  });
  await t('php: session, recover always "sent", reset with token, sign out', async () => {
    const { A, sent } = phpWorld({ 'auth/session': [200, { user: { id: 'u1' } }], 'auth/forgot': [200, { status: 'sent' }], 'auth/reset_check': [200, { valid: true }], 'auth/reset': [200, { status: 'ok' }], 'auth/logout': [200, { ok: true }] });
    assert.deepStrictEqual(await A.getSession(), { user: { id: 'u1' } });
    assert.deepStrictEqual(await A.recover('a@b.co'), { status: 'sent' });
    assert.strictEqual(await A.checkResetToken('tok'), true); assert.strictEqual(await A.checkResetToken(''), false);
    assert.deepStrictEqual(await A.setPassword('Newer2027', 'tok'), { status: 'ok' }); assert.strictEqual(sent.find((x) => x.route === 'auth/reset').body.token, 'tok');
    await A.signOut(); assert.ok(sent.some((x) => x.route === 'auth/logout'));
    assert.strictEqual((await phpWorld({ 'auth/reset': [400, { code: 'expired' }] }).A.setPassword('Newer2027', 'old')).message.includes('expired'), true);
    assert.strictEqual(await phpWorld({ 'auth/session': [200, { user: null }] }).A.getSession(), null);
  });
  console.log('php auth tests passed');
})();
