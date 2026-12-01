/* Turobook auth. Talks to Supabase Auth (GoTrue) over REST with the public anon key: no library, no secrets in the browser.
   Not configured (no supabaseUrl/supabaseAnonKey in app/config.js)? Everything runs in PREVIEW MODE: no account is created or
   checked, no password is stored, and the UI says so. Sessions live in localStorage, so keep the site free of XSS.
   Built as a factory so it can be tested in Node with a fake window and fake fetch (tests/auth.test.js). */
(function (root, factory) {
  const make = (w) => factory(w);
  if (typeof module !== 'undefined' && module.exports) module.exports = make; else root.Auth = make(root);
})(typeof window !== 'undefined' ? window : globalThis, function (W) {
  'use strict';
  const SESSION_KEY = 'turobook.session', PROFILE_KEY = 'turobook.v2.profile';
  const store = {
    get(k) { try { const v = W.localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } },
    set(k, v) { try { W.localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
    del(k) { try { W.localStorage.removeItem(k); } catch { /* ignore */ } },
  };
  const cfg = () => { const c = W.TUROBOOK_CONFIG || {}; return { url: String(c.supabaseUrl || '').replace(/\/$/, ''), key: c.supabaseAnonKey || '' }; };
  const configured = () => { const c = cfg(); return !!(c.url && c.key); };

  /* ---------- Validation ---------- */
  const validEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || '').trim()) && String(e).length <= 254;
  /** Returns an error message, or null when acceptable. */
  function passwordProblem(pw) {
    pw = String(pw || '');
    if (pw.length < 8) return 'Use at least 8 characters.';
    if (pw.length > 72) return 'Use 72 characters or fewer.';
    if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Include at least one letter and one number.';
    return null;
  }
  /** 0 (empty) to 4 (strong), for the strength meter. */
  function passwordStrength(pw) {
    pw = String(pw || ''); if (!pw) return 0; let s = 0;
    if (pw.length >= 8) s++; if (pw.length >= 12) s++; if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++; if (/[0-9]/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
    return Math.max(1, Math.min(4, s));
  }
  /** Only same-site relative paths are allowed as a post-login destination (blocks open redirects). */
  function safeNext(next, fallback) {
    fallback = fallback || 'app/index.html';
    if (typeof next !== 'string' || !next || next.length > 200) return fallback;
    if (/^[a-z][a-z0-9+.-]*:/i.test(next) || next.startsWith('//') || next.startsWith('\\') || next.includes('\\') || /(^|\/)\.\.(\/|$)/.test(next)) return fallback;
    return /^[A-Za-z0-9_\-./]+(\?[A-Za-z0-9_\-=&%.]*)?(#[A-Za-z0-9_\-/]*)?$/.test(next) ? next : fallback;
  }

  /* ---------- Network ---------- */
  async function request(path, opts) {
    const c = cfg(); opts = opts || {};
    try {
      const res = await W.fetch(c.url + path, { method: opts.method || 'POST', headers: { apikey: c.key, 'Content-Type': 'application/json', Authorization: 'Bearer ' + (opts.token || c.key) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
      let data = {}; try { data = await res.json(); } catch { /* empty body */ }
      return { ok: res.ok, status: res.status, data: data || {} };
    } catch { return { ok: false, status: 0, data: {} }; }
  }
  function friendly(r) {
    const code = String(r.data.error_code || r.data.code || ''), msg = String(r.data.msg || r.data.error_description || r.data.message || r.data.error || '');
    if (r.status === 0) return 'We could not reach the server. Check your connection and try again.';
    if (r.status === 429 || /rate limit|too many/i.test(msg)) return 'Too many attempts. Wait a minute and try again.';
    if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) return 'Email or password is incorrect.';
    if (code === 'email_not_confirmed' || /not confirmed/i.test(msg)) return 'Please confirm your email first. Check your inbox for the link.';
    if (code === 'user_already_exists' || /already registered|already exists/i.test(msg)) return 'An account with this email already exists. Try signing in instead.';
    if (code === 'weak_password' || /password/i.test(msg)) return 'That password was not accepted. Choose a longer, less common one.';
    if (r.status >= 500) return 'The server had a problem. Please try again shortly.';
    return 'Something went wrong. Please check your details and try again.';
  }

  /* ---------- Session ---------- */
  const session = () => store.get(SESSION_KEY);
  function saveSession(d) {
    const s = { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at ? d.expires_at * 1000 : Date.now() + (Number(d.expires_in) || 3600) * 1000, user: d.user || (session() || {}).user || null };
    store.set(SESSION_KEY, s); return s;
  }
  const expired = (s, skew) => !s || s.expires_at < Date.now() + (skew === undefined ? 30000 : skew);
  const user = () => (session() || {}).user || null;
  function applyProfile(u) {
    const m = (u && u.user_metadata) || {}; if (!m.business_name) return;
    const cur = store.get(PROFILE_KEY) || {};
    store.set(PROFILE_KEY, { currency: 'CAD', country: 'Canada', ...cur, businessName: m.business_name, ownerName: m.owner_name || cur.ownerName || '' });
  }
  async function refresh() {
    const s = session(); if (!s || !s.refresh_token) return false;
    const r = await request('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: s.refresh_token } });
    if (r.ok && r.data.access_token) { saveSession(r.data); return true; } return false;
  }

  /* ---------- Flows ---------- */
  async function signUp(f) {
    if (!configured()) { store.set(PROFILE_KEY, { currency: 'CAD', country: 'Canada', ...(store.get(PROFILE_KEY) || {}), businessName: f.businessName, ownerName: f.ownerName || '' }); return { status: 'preview' }; }
    const r = await request('/auth/v1/signup', { body: { email: f.email.trim().toLowerCase(), password: f.password, data: { business_name: f.businessName, owner_name: f.ownerName || '', plan: f.plan || 'starter' } } });
    if (!r.ok) return { status: 'error', message: friendly(r) };
    if (r.data.access_token) { const s = saveSession(r.data); applyProfile(s.user); return { status: 'session' }; }
    return { status: 'confirm' };
  }
  async function signIn(f) {
    if (!configured()) return { status: 'preview' };
    const r = await request('/auth/v1/token?grant_type=password', { body: { email: f.email.trim().toLowerCase(), password: f.password } });
    if (!r.ok || !r.data.access_token) return { status: 'error', message: friendly(r) };
    const s = saveSession(r.data); applyProfile(s.user); return { status: 'session' };
  }
  /** Always reports "sent" on a reachable server so the form cannot be used to discover which emails have accounts.
      redirectTo must be in your Supabase project's allowed redirect URLs. */
  async function recover(email, redirectTo) {
    if (!configured()) return { status: 'preview' };
    const r = await request('/auth/v1/recover' + (redirectTo ? '?redirect_to=' + encodeURIComponent(redirectTo) : ''), { body: { email: email.trim().toLowerCase() } });
    return r.status === 0 || r.status >= 500 || r.status === 429 ? { status: 'error', message: friendly(r) } : { status: 'sent' };
  }
  /** Reads the recovery token Supabase puts in the URL hash of the reset link. Returns { token } | { error } | null. */
  function recoveryFromHash(hash) {
    const p = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    if (p.get('type') === 'recovery' && p.get('access_token')) return { token: p.get('access_token') };
    return p.get('error') || p.get('error_code') ? { error: p.get('error_description') || 'This link is invalid or has expired.' } : null;
  }
  /** Sets a new password using the recovery token. Does not create a session; the user logs in afterwards. */
  async function setPassword(token, password) {
    if (!configured()) return { status: 'preview' };
    const problem = passwordProblem(password); if (problem) return { status: 'error', message: problem };
    const r = await request('/auth/v1/user', { method: 'PUT', token, body: { password } });
    if (r.ok) return { status: 'ok' };
    if (r.status === 401 || r.status === 403) return { status: 'error', message: 'This reset link has expired. Request a new one from the log in page.' };
    return { status: 'error', message: friendly(r) };
  }
  async function signOut() {
    const s = session(); store.del(SESSION_KEY);
    if (configured() && s && s.access_token) await request('/auth/v1/logout', { token: s.access_token });
  }
  /** Call at the top of a protected page. Not configured: always allowed (preview). Returns false when it is redirecting. */
  function guard(loginUrl, nextPath) {
    if (!configured()) return true;
    const s = session();
    const go = () => W.location.replace(loginUrl + '?next=' + encodeURIComponent(nextPath || 'app/index.html'));
    if (!s || !s.access_token) { go(); return false; }
    if (expired(s)) refresh().then((ok) => { if (!ok) { store.del(SESSION_KEY); go(); } });
    return true;
  }

  return { configured, validEmail, passwordProblem, passwordStrength, safeNext, friendly, session, user, expired, saveSession, applyProfile, refresh, signUp, signIn, recover, recoveryFromHash, setPassword, signOut, guard, SESSION_KEY, PROFILE_KEY };
});
