'use strict';
/* Boot loader + account storage adapter.
   app.js reads its data synchronously when it runs, so the page scripts are loaded from here,
   after sign-in and after the user's row has been fetched. Two account backends, chosen in app/config.js:
     - PHP + MySQL (apiUrl set): the API in /api, for hosts such as Hostinger. Session is an HttpOnly cookie.
     - Supabase (supabaseUrl + supabaseAnonKey set).
   With neither, the scripts load straight away and the app keeps using localStorage (see `localRepo` in app.js). */
(function () {
  const SELF = document.currentScript && document.currentScript.src;   // page scripts load next to this file, whatever URL the page was opened at (/app or /app/)
  const PAGE_SCRIPTS = ['setup.js', 'transactions.js', 'turo-bulk.js', 'bank.js', 'crud.js', 'lists.js', 'business.js', 'gl.js', 'pdf.js', 'reports-page.js', 'recon.js', 'payroll-page.js', 'billing.js', 'security.js', 'settings.js', 'support.js', 'app.js'];
  const LOCAL_KEY = 'turobook.v2';
  const cfg = window.TUROBOOK_CONFIG || {};

  function loadPageScripts(extra) {
    const list = PAGE_SCRIPTS.slice(0, -1).concat(extra || [], PAGE_SCRIPTS.slice(-1));   // app.js last
    return list.reduce((p, src) => p.then(() => new Promise((resolve, reject) => {
      const s = document.createElement('script'); s.src = SELF ? new URL(src, SELF).href : src; s.onload = resolve; s.onerror = () => reject(new Error('Could not load ' + src));
      document.body.appendChild(s);
    })), Promise.resolve());
  }

  const usePhp = !!cfg.apiUrl, useSupabase = !usePhp && !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  if (!usePhp && !useSupabase) { loadPageScripts(); return; }

  const appEl = document.querySelector('.app');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Full-page screens (sign-in, loading, errors) ---------- */
  function screen(html) {
    appEl.hidden = true;
    let el = document.getElementById('auth');
    if (!el) { el = document.createElement('main'); el.id = 'auth'; el.className = 'auth'; document.body.insertBefore(el, appEl); }
    el.innerHTML = `<div class="auth-card glass"><p class="brand"><img class="logo-mark" src="/logo.svg" alt="" width="30" height="30"><span>Finakut</span></p>${html}</div>`;
    return el;
  }
  const fatal = (msg) => screen(`<h1>Can't open your books</h1><p class="err" role="alert">${esc(msg)}</p><button class="btn btn-secondary" type="button" onclick="location.reload()">Try again</button>`);

  /* Signed-out visitors use the login page (login.html, signup.html, reset.html share this session). */
  function toLogin() { location.replace('/login?next=' + encodeURIComponent('/app/' + location.search + location.hash)); }

  /* ---------- Backends: same small interface, so the boot below does not care which one is in use ---------- */
  function phpBackend() {
    const base = cfg.apiUrl;
    async function call(route, method, body) {
      let res;
      try { res = await fetch(base + (base.includes('?') ? '&' : '?') + 'r=' + route, { method: method || 'GET', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-Turobook': '1' }, body: body === undefined ? undefined : JSON.stringify(body) }); }
      catch { throw new Error('We could not reach the server. Check your connection and try again.'); }
      let data = null; try { data = await res.json(); } catch { /* not JSON */ }
      if (!res.ok) { const e = new Error((data && data.error) || `The server answered ${res.status}.`); e.status = res.status; throw e; }
      return data;
    }
    let isAdmin = false;
    return {
      async getSession() { const r = await call('auth/session'); isAdmin = !!(r && r.isAdmin); return r && r.user ? { user: r.user } : null; },
      async loadRow() { return (await call('workspace')).row; },
      insertRow: (userId, row) => call('workspace', 'POST', { data: row.data, profile: row.profile }),
      update: (userId, patch) => call('workspace', 'PUT', patch),
      isAdmin: async () => isAdmin,
      subscription: async () => (await call('subscription')).subscription,
      invoke: (fn, body) => call({ 'turobook-checkout': 'billing/checkout', 'turobook-portal': 'billing/portal', 'turobook-admin-stripe': 'admin/stripe' }[fn], 'POST', body),
      otherRow: (owner) => call('admin/workspace&owner=' + encodeURIComponent(owner)),
      async adminUsers() { try { return { data: await call('admin/users'), error: null }; } catch (e) { return { data: null, error: e }; } },
      async signOut() { try { await call('auth/logout', 'POST', {}); } catch { /* the cookie expires anyway */ } },
      onSignedOut() { /* no cross-tab events: the next save in another tab gets "Please sign in again" */ },
    };
  }

  function supabaseBackend() {
    if (!window.supabase || !window.supabase.createClient || !window.MfaFlow) return null;
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey), TABLE = cfg.table || 'turobook_workspaces';
    const mfa = window.MfaFlow(sb);
    const must = ({ data, error }) => { if (error) throw error; return data; };
    return {
      async getSession() { return must(await sb.auth.getSession()).session; },
      mfaState: (serverOnly) => mfa.state(serverOnly),
      mfa: { ...mfa, async ready() { const r = await sb.rpc('turobook_mfa_ok'); return !r.error; } },   // ready: the database enforces it
      async loadRow(userId) { return must(await sb.from(TABLE).select('data, profile').eq('owner', userId).maybeSingle()); },
      async insertRow(userId, row) { must(await sb.from(TABLE).insert({ owner: userId, data: row.data, profile: row.profile })); },
      async update(userId, patch) { const d = must(await sb.from(TABLE).update(patch).eq('owner', userId).select('owner')); if (!d || !d.length) throw new Error('Your workspace row was not found.'); },
      async isAdmin() { const r = await sb.rpc('turobook_is_admin'); return !r.error && r.data === true; },
      async savePlans(data) { if (data) must(await sb.from('turobook_plan_settings').upsert({ id: 1, data, updated_at: new Date().toISOString() })); else must(await sb.from('turobook_plan_settings').delete().eq('id', 1)); },
      async subscription(userId) { const { data } = await sb.from('turobook_subscriptions').select('plan,status,billing_interval,trial_end,current_period_end,cancel_at_period_end,stripe_customer_id').eq('owner', userId).maybeSingle(); return data || null; },
      async invoke(fn, body) {
        const slugs = (window.TUROBOOK_CONFIG && window.TUROBOOK_CONFIG.functionSlugs) || {};   // the dashboard editor can give a function a random address: map name to it in config.js
        const { data, error } = await sb.functions.invoke(slugs[fn] || fn, { body });
        if (error) { let msg = ''; try { msg = (await error.context.json()).error; } catch { /* no body */ } throw new Error(msg || (fn === 'turobook-admin-stripe' ? 'The Stripe setup service is not available yet. Deploy the turobook-admin-stripe function first.' : 'Something went wrong. Please try again.')); }
        return data;
      },
      async otherRow(owner) {
        const row = must(await sb.from(TABLE).select('data, profile').eq('owner', owner).maybeSingle()); if (!row) throw new Error('That account has no books.');
        const list = await sb.rpc('turobook_admin_users'); const who = (!list.error && (list.data || []).find((u) => u.owner === owner)) || { email: owner };
        return { row, email: who.email };
      },
      support: (userId) => ({ userId,
        async list(owner) { let q = sb.from('turobook_support_messages').select('id,owner,from_admin,body,created_at').order('id', { ascending: false }).limit(1000); if (owner) q = q.eq('owner', owner); return must(await q) || []; },
        async send(owner, fromAdmin, body) { must(await sb.from('turobook_support_messages').insert({ owner, from_admin: fromAdmin, body })); if (!fromAdmin) this.alert().catch(() => {}); },   // the message is saved either way
        alert(test) { const s = (window.TUROBOOK_CONFIG && window.TUROBOOK_CONFIG.functionSlugs) || {}, fn = 'turobook-support-notify';
          return sb.functions.invoke(s[fn] || fn, { body: test ? { test: true } : {} }).then(async ({ error }) => { if (!error) return; let m = ''; try { m = (await error.context.json()).error; } catch { /* no body */ } throw new Error(m || 'The alert service did not answer. Deploy the turobook-support-notify function first.'); }); },
        async requests() { return must(await sb.from('turobook_support_requests').select('id,email,name,body,done,created_at').order('id', { ascending: false }).limit(200)) || []; },
        async setDone(id, done) { must(await sb.from('turobook_support_requests').update({ done }).eq('id', id)); } }),
      adminUsers: () => sb.rpc('turobook_admin_users'),
      adminMfa: () => sb.rpc('turobook_admin_mfa'),
      adminResetMfa: async (owner) => { must(await sb.rpc('turobook_admin_reset_mfa', { p_owner: owner })); },
      async signOut() { await sb.auth.signOut(); },
      onSignedOut(cb) { sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') cb(); }); },
    };
  }

  const B = usePhp ? phpBackend() : supabaseBackend();
  if (!B) { fatal('The sign-in service did not load. Check your connection and reload.'); return; }

  /* ---------- Repo backed by one row per user ---------- */
  function makeRepo(userId, row) {
    let queued = null, flushing = null;
    const banner = document.createElement('div'); banner.className = 'syncbar'; banner.setAttribute('role', 'status'); banner.hidden = true;
    document.body.appendChild(banner);
    const status = (msg, bad) => { banner.hidden = !msg; banner.classList.toggle('bad', !!bad); banner.innerHTML = msg || ''; };

    function flush() {
      if (flushing) return flushing;
      if (!queued) return Promise.resolve();
      const patch = queued; queued = null; status('Saving…');
      flushing = B.update(userId, patch)
        .then(() => status(''))
        .catch((e) => {
          queued = Object.assign(patch, queued || {});            // keep the unsaved change for a retry
          status(`Not saved: ${esc(e.message || e)} <button type="button" class="linkbtn" data-retry>Retry</button>`, true);
          throw e;
        })
        .finally(() => { flushing = null; })
        .then(() => (queued ? flush() : undefined));
      return flushing;
    }
    banner.addEventListener('click', (e) => { if (e.target.closest('[data-retry]')) flush().catch(() => {}); });
    window.addEventListener('beforeunload', (e) => { if (queued || flushing) { e.preventDefault(); e.returnValue = ''; } });

    const enqueue = (patch) => { queued = Object.assign(queued || {}, patch); const p = flush(); p.catch(() => {}); return p; };
    return {
      load: () => row.data,
      profile: () => row.profile,
      save(d) { row.data = d; return enqueue({ data: d }); },
      saveProfile(p) { row.profile = p; return enqueue({ profile: p }); },
      async signOut() { leaving = true; await flush().catch(() => {}); await B.signOut(); toLogin(); },
    };
  }

  /* Admin "view books": another user's row, read-only. The server also forbids admins from writing it. */
  function makeReadOnlyRepo(row, email) {
    const bar = document.createElement('div'); bar.className = 'viewas'; bar.setAttribute('role', 'status');
    bar.innerHTML = `Viewing the books of <b>${esc(email)}</b>. Read-only: changes are not saved. <a href="${location.pathname}#/admin">Back to my books</a>`;
    document.body.insertBefore(bar, document.body.firstChild);
    const blocked = () => {
      bar.classList.add('flash'); setTimeout(() => bar.classList.remove('flash'), 1200);
      return Promise.resolve();
    };
    return { load: () => row.data, profile: () => row.profile, save: blocked, saveProfile: blocked, readOnly: true,
      async signOut() { leaving = true; await B.signOut(); toLogin(); } };
  }

  let started = false, leaving = false;
  /* What the account pays for is written only by the Stripe webhook. Finakut admins get everything on their own account so they can test. */
  const LIVE = ['trialing', 'active', 'past_due'];
  async function setupBilling(userId, isAdmin) {
    const read = async () => {
      const sub = await B.subscription(userId).catch(() => null);
      window.TUROBOOK_SUB = sub || null;
      window.TUROBOOK_LIVE = !!(sub && sub.plan && LIVE.includes(sub.status));
      window.TUROBOOK_PLAN_ID = isAdmin ? 'payroll' : window.TUROBOOK_LIVE ? sub.plan : 'accounting';
    };
    const go = async (fn, body) => {
      const data = await B.invoke(fn, body);
      if (!data || !data.url) throw new Error('Billing is not available right now.');
      location.href = data.url;
    };
    await read();
    const adminStripe = (action, extra) => B.invoke('turobook-admin-stripe', { action, ...extra });   // admins only: the server checks again
    window.TUROBOOK_BILLING = { refresh: read, isAdmin, adminStripe, savePlans: (d) => B.savePlans(d), checkout: (plan, interval) => go('turobook-checkout', { plan, interval }), portal: () => go('turobook-portal', {}) };
  }

  async function start(session) {
    if (started) return; started = true;
    screen('<p class="muted" role="status">Opening your books…</p>');
    const userId = session.user.id;
    /* Two-step login: the login page asks for the code. An empty answer for the books can also mean "code needed", so ask the server then. */
    const needsCode = async (serverOnly) => { const s = B.mfaState ? await B.mfaState(serverOnly) : 'ok'; if (s === 'code') toLogin(); if (s === 'error') fatal('We could not check your login. Check your connection and try again.'); return s !== 'ok'; };
    if (await needsCode()) return;
    let row;
    try { row = await B.loadRow(userId); } catch (e) { started = false; return fatal(e.message); }
    if (!row && await needsCode(true)) return;
    if (!row) {
      let local = null;
      try { local = JSON.parse(localStorage.getItem(LOCAL_KEY)); } catch { /* none */ }
      const hasLocal = local && Object.values(local).some((v) => Array.isArray(v) && v.length && v !== local.accounts && v !== local.taxCodes);
      row = { data: null, profile: null };
      const meta = session.user.user_metadata || {};   // business name and owner name typed on signup.html
      if (meta.business_name) row.profile = { businessName: meta.business_name, ownerName: meta.owner_name || '', currency: 'CAD', country: 'Canada' };
      if (hasLocal && confirm('This browser has Finakut data saved from before you signed in. Copy it into your account?')) {
        row.data = local;
        try { row.profile = JSON.parse(localStorage.getItem(LOCAL_KEY + '.profile')) || row.profile; } catch { /* none */ }
      }
      try { await B.insertRow(userId, row); } catch (e) { started = false; return fatal(e.message); }
    }
    const um = session.user.user_metadata || {};
    window.TUROBOOK_INTENDED_INTERVAL = um.interval === 'yearly' ? 'yearly' : 'monthly';
    window.TUROBOOK_INTENDED_PLAN = um.plan || '';   // only a hint for which plan to offer first; it never grants access
    const isAdmin = await B.isAdmin().catch(() => false);
    await setupBilling(userId, isAdmin);
    const viewAs = new URLSearchParams(location.search).get('viewAs');
    if (viewAs && viewAs !== userId) {
      if (!isAdmin) { started = false; return fatal('Only a Finakut admin can open another account\'s books.'); }
      let other; try { other = await B.otherRow(viewAs); } catch (e) { started = false; return fatal(e.message); }
      window.TUROBOOK_REPO = makeReadOnlyRepo(other.row, other.email);
    } else {
      window.TUROBOOK_REPO = makeRepo(userId, row);
    }
    if (isAdmin) {
      window.TUROBOOK_ADMIN = { userId, listUsers: () => B.adminUsers(), mfaOwners: B.adminMfa, resetMfa: B.adminResetMfa,
        viewUrl: (owner) => `${location.pathname}?viewAs=${encodeURIComponent(owner)}#/dashboard` };
    }
    if (B.mfa) window.TUROBOOK_MFA = B.mfa;
    if (B.support) window.TUROBOOK_SUPPORT = B.support(userId);
    const auth = document.getElementById('auth'); if (auth) auth.remove();
    appEl.hidden = false;
    try { await loadPageScripts(isAdmin ? ['admin.js'] : []); } catch (e) { return fatal(e.message); }
    decorateShell(session.user.email);
  }

  function decorateShell(email) {
    const foot = document.querySelector('.sidefoot'); if (foot) foot.innerHTML = 'Saved to your Finakut account<br>Not connected to ' + (window.TB_USES_TURO && !window.TB_USES_TURO() ? 'your bank' : 'Turo or a bank');
    const user = document.querySelector('.topbar .user');
    if (user) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-secondary btn-sm'; b.textContent = 'Sign out';
      b.title = `Signed in as ${email}`; b.onclick = () => window.TUROBOOK_REPO.signOut();
      if (window.TUROBOOK_SUPPORT && !window.TUROBOOK_REPO.readOnly) { const h = document.createElement('a'); h.id = 'supportBtn'; h.className = 'help-btn'; h.href = '#/support'; h.title = 'Support'; h.setAttribute('aria-label', 'Support'); h.innerHTML = '<svg class="ic" aria-hidden="true"><use href="#i-help"/></svg>'; user.appendChild(h); }
      user.appendChild(b);
      if (window.TB_SUPPORT_BADGE) window.TB_SUPPORT_BADGE();
    }
  }

  B.onSignedOut(() => { if (started && !leaving) location.reload(); });  // signed out in another tab (Supabase)
  screen('<p class="muted" role="status">Loading…</p>');
  B.getSession().then((session) => { if (session) start(session); else if (!started) toLogin(); }, (e) => fatal(e.message));
})();
