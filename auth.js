/* Finakut auth for the public pages (login.html, signup.html, reset.html).
   A thin layer over supabase-js, the same library and project the app itself uses (app/supabase-repo.js), so one sign-in
   gives one shared session: log in here and the app opens signed in. No secret is ever used in the browser (anon key only).
   Not configured (no supabaseUrl/supabaseAnonKey in app/config.js)? Everything runs in PREVIEW MODE: no account is created or
   checked, no password is stored, and the pages say so. A factory so it can be tested in Node with a fake window (tests/auth.test.js). */
(function (root, factory) {
  const make = (w) => factory(w);
  if (typeof module !== 'undefined' && module.exports) module.exports = make; else root.Auth = make(root);
})(typeof window !== 'undefined' ? window : globalThis, function (W) {
  'use strict';
  const PROFILE_KEY = 'turobook.v2.profile';
  const cfg = () => { const c = W.TUROBOOK_CONFIG || {}; return { url: String(c.supabaseUrl || '').replace(/\/$/, ''), key: c.supabaseAnonKey || '', api: String(c.apiUrl || '') }; };
  /* PHP + MySQL (apiUrl set in app/config.js) takes priority over Supabase. */
  const php = () => !!cfg().api;
  const configured = () => { const c = cfg(); return !!(c.api || (c.url && c.key)); };

  /* PHP API: same-origin JSON with the session in an HttpOnly cookie. Resolves { status, data }; status 0 = network failure. */
  async function api(route, body) {
    const base = cfg().api;
    try {
      const res = await W.fetch(base + (base.includes('?') ? '&' : '?') + 'r=' + route, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-Turobook': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
      let data = {}; try { data = await res.json(); } catch { /* empty */ }
      return { status: res.status, data: data || {} };
    } catch { return { status: 0, data: {} }; }
  }
  const apiError = (r) => ({ status: r.status, code: r.data.code, message: r.data.error });
  const NOT_LOADED = 'The sign-in service did not load. Check your connection and reload the page.';

  let client = null;
  function sb() {
    if (client) return client;
    if (!configured() || !W.supabase || !W.supabase.createClient) return null;
    const c = cfg();
    client = W.supabase.createClient(c.url, c.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    return client;
  }
  const mfa = () => { const c = sb(); return c && W.MfaFlow ? W.MfaFlow(c) : null; };
  const localProfile = (p) => { try { W.localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch { /* storage unavailable */ } };
  const readProfile = () => { try { return JSON.parse(W.localStorage.getItem(PROFILE_KEY)) || {}; } catch { return {}; } };
  const httpish = () => /^https?:$/.test((W.location && W.location.protocol) || '');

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
    fallback = fallback || '/app/';
    if (typeof next !== 'string' || !next || next.length > 200) return fallback;
    if (/^[a-z][a-z0-9+.-]*:/i.test(next) || next.startsWith('//') || next.startsWith('\\') || next.includes('\\') || /(^|\/)\.\.(\/|$)/.test(next)) return fallback;
    return /^[A-Za-z0-9_\-./]+(\?[A-Za-z0-9_\-=&%.]*)?(#[A-Za-z0-9_\-/]*)?$/.test(next) ? next : fallback;
  }

  /** Maps a supabase-js error ({ status, code, message }) to a short message that never exposes server internals. */
  function friendly(e) {
    e = e || {}; const code = String(e.code || ''), msg = String(e.message || ''), status = Number(e.status);
    if (e.status === 0 || status === 0 || /failed to fetch|network|load failed/i.test(msg)) return 'We could not reach the server. Check your connection and try again.';
    if (status === 429 || /rate_limit/.test(code) || /rate limit|too many/i.test(msg)) return 'Too many attempts. Wait a minute and try again.';
    if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) return 'Email or password is incorrect.';
    if (code === 'email_not_confirmed' || /not confirmed/i.test(msg)) return 'Please confirm your email first. Check your inbox for the link.';
    if (code === 'user_already_exists' || code === 'email_exists' || /already registered|already exists/i.test(msg)) return 'An account with this email already exists. Try signing in instead.';
    if (code === 'weak_password' || /password/i.test(msg)) return 'That password was not accepted. Choose a longer, less common one.';
    if (status >= 500) return 'The server had a problem. Please try again shortly.';
    return 'Something went wrong. Please check your details and try again.';
  }

  /* ---------- Flows ---------- */
  async function getSession() {
    if (php()) { const r = await api('auth/session'); return r.status === 200 && r.data.user ? { user: r.data.user } : null; }
    const c = sb(); if (!c) return null;
    try { const r = await c.auth.getSession(); return (r && r.data && r.data.session) || null; } catch { return null; }
  }

  /** Send the confirmation email again (Supabase mode only). */
  async function resend(email) {
    if (!configured() || php()) return { status: 'error', message: 'Resending is not available here.' };
    const c = sb(); if (!c) return { status: 'error', message: NOT_LOADED };
    try {
      const o = { type: 'signup', email: String(email || '').trim() }; if (httpish()) o.options = { emailRedirectTo: new URL('app/index.html', W.location.href).href };
      const r = await c.auth.resend(o);
      return r.error ? { status: 'error', message: friendly(r.error) } : { status: 'sent' };
    } catch (e) { return { status: 'error', message: friendly(e) }; }
  }

  async function signUp(f) {
    if (!configured()) { localProfile({ currency: 'CAD', country: 'Canada', ...readProfile(), businessName: f.businessName, ownerName: f.ownerName || '' }); return { status: 'preview' }; }
    if (php()) {
      const r = await api('auth/signup', { email: f.email.trim().toLowerCase(), password: f.password, business_name: f.businessName, owner_name: f.ownerName || '', plan: f.plan || 'accounting', interval: f.interval === 'yearly' ? 'yearly' : 'monthly' });
      if (r.status !== 200) return { status: 'error', message: friendly(apiError(r)) };
      return r.data.status === 'session' ? { status: 'session' } : { status: 'confirm' };
    }
    const c = sb(); if (!c) return { status: 'error', message: NOT_LOADED };
    const options = { data: { business_name: f.businessName, owner_name: f.ownerName || '', plan: f.plan || 'accounting', interval: f.interval === 'yearly' ? 'yearly' : 'monthly' } };
    if (httpish()) options.emailRedirectTo = new URL('/app/', W.location.href).href;
    let r; try { r = await c.auth.signUp({ email: f.email.trim().toLowerCase(), password: f.password, options }); } catch (e) { return { status: 'error', message: friendly({ status: 0 }) }; }
    if (r.error) return { status: 'error', message: friendly(r.error) };
    return r.data && r.data.session ? { status: 'session' } : { status: 'confirm' };
  }

  async function signIn(f) {
    if (!configured()) return { status: 'preview' };
    if (php()) { const a = await api('auth/login', { email: f.email.trim().toLowerCase(), password: f.password }); return a.status === 200 ? { status: 'session' } : { status: 'error', message: friendly(apiError(a)) }; }
    const c = sb(); if (!c) return { status: 'error', message: NOT_LOADED };
    let r; try { r = await c.auth.signInWithPassword({ email: f.email.trim().toLowerCase(), password: f.password }); } catch (e) { return { status: 'error', message: friendly({ status: 0 }) }; }
    if (r.error || !(r.data && r.data.session)) return { status: 'error', message: friendly(r.error) };
    const s = await mfaState();
    return s === 'ok' ? { status: 'session' } : s === 'code' ? { status: 'mfa' } : { status: 'error', message: friendly({ status: 0 }) };
  }

  /** Two-step login for the current session: 'ok' (open the app), 'code' (ask for the code first) or 'error' (could not check). */
  async function mfaState() { if (!configured() || php()) return 'ok'; const m = mfa(); return m ? m.state(true) : 'error'; }
  async function verifyCode(code) {
    const m = mfa(); if (!m) return { status: 'error', message: NOT_LOADED };
    const r = await m.verify(code); return r.error ? { status: 'error', message: r.error } : { status: 'ok' };
  }

  /** Reports "sent" for any reachable-server outcome so the form cannot be used to discover which emails have accounts.
      redirectTo must be in your Supabase project's allowed redirect URLs. */
  async function recover(email, redirectTo) {
    if (!configured()) return { status: 'preview' };
    if (php()) { const a = await api('auth/forgot', { email: email.trim().toLowerCase() }); return a.status === 0 || a.status === 429 || a.status >= 500 ? { status: 'error', message: friendly(apiError(a)) } : { status: 'sent' }; }
    const c = sb(); if (!c) return { status: 'error', message: NOT_LOADED };
    let r; try { r = await c.auth.resetPasswordForEmail(email.trim().toLowerCase(), redirectTo ? { redirectTo } : undefined); } catch (e) { return { status: 'error', message: friendly({ status: 0 }) }; }
    const e = r && r.error;
    return e && (e.status === 0 || e.status === 429 || e.status >= 500 || /rate_limit/.test(String(e.code))) ? { status: 'error', message: friendly(e) } : { status: 'sent' };
  }

  /** Reads what Supabase put in the URL hash of an emailed link. Returns { token } | { error } | null. Call BEFORE the client
      is created (getSession() creates it and consumes the hash). */
  function recoveryFromHash(hash) {
    const p = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    if (p.get('type') === 'recovery' && p.get('access_token')) return { token: true };
    return p.get('error') || p.get('error_code') ? { error: p.get('error_description') || 'This link is invalid or has expired.' } : null;
  }

  /** PHP: the emailed link is reset.html?token=… Checks it without using it up. */
  async function checkResetToken(token) {
    if (!token) return false;
    const r = await api('auth/reset_check', { token });
    if (r.status === 0) throw new Error(friendly({ status: 0 }));
    return r.status === 200 && r.data.valid === true;
  }

  /** Sets a new password. Supabase: for the current session (the recovery link signs the person in). PHP: with the emailed token. */
  async function setPassword(password, token) {
    if (!configured()) return { status: 'preview' };
    const problem = passwordProblem(password); if (problem) return { status: 'error', message: problem };
    if (php()) {
      const r = await api('auth/reset', { token, password });
      if (r.status === 200) return { status: 'ok' };
      return { status: 'error', message: r.data.code === 'expired' ? 'This reset link has expired. Request a new one from the log in page.' : friendly(apiError(r)) };
    }
    const c = sb(); if (!c) return { status: 'error', message: NOT_LOADED };
    if (!(await getSession())) return { status: 'error', message: 'This reset link has expired. Request a new one from the log in page.' };
    let r; try { r = await c.auth.updateUser({ password }); } catch (e) { return { status: 'error', message: friendly({ status: 0 }) }; }
    if (r.error) return { status: 'error', message: [401, 403].includes(Number(r.error.status)) ? 'This reset link has expired. Request a new one from the log in page.' : friendly(r.error) };
    return { status: 'ok' };
  }

  async function signOut() { if (php()) { await api('auth/logout', {}); return; } const c = sb(); if (c) { try { await c.auth.signOut(); } catch { /* signing out locally is enough */ } } }

  return { configured, php, checkResetToken, validEmail, passwordProblem, passwordStrength, safeNext, friendly, getSession, signUp, resend, signIn, mfaState, verifyCode, recover, recoveryFromHash, setPassword, signOut, PROFILE_KEY };
});
