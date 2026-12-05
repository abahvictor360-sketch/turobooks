'use strict';
/* Boot loader + Supabase storage adapter.
   app.js reads its data synchronously when it runs, so the page scripts are loaded from here,
   after sign-in and after the user's row has been fetched. Without a configured project the
   scripts load straight away and the app keeps using localStorage (see `localRepo` in app.js). */
(function () {
  const SELF = document.currentScript && document.currentScript.src;   // page scripts load next to this file, whatever URL the page was opened at (/app or /app/)
  const PAGE_SCRIPTS = ['transactions.js', 'turo-bulk.js', 'bank.js', 'crud.js', 'lists.js', 'business.js', 'gl.js', 'pdf.js', 'reports-page.js', 'recon.js', 'payroll-page.js', 'billing.js', 'settings.js', 'app.js'];
  const LOCAL_KEY = 'turobook.v2';
  const cfg = window.TUROBOOK_CONFIG || {};

  function loadPageScripts(extra) {
    const list = PAGE_SCRIPTS.slice(0, -1).concat(extra || [], PAGE_SCRIPTS.slice(-1));   // app.js last
    return list.reduce((p, src) => p.then(() => new Promise((resolve, reject) => {
      const s = document.createElement('script'); s.src = SELF ? new URL(src, SELF).href : src; s.onload = resolve; s.onerror = () => reject(new Error('Could not load ' + src));
      document.body.appendChild(s);
    })), Promise.resolve());
  }

  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) { loadPageScripts(); return; }

  const appEl = document.querySelector('.app');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Full-page screens (sign-in, loading, errors) ---------- */
  function screen(html) {
    appEl.hidden = true;
    let el = document.getElementById('auth');
    if (!el) { el = document.createElement('main'); el.id = 'auth'; el.className = 'auth'; document.body.insertBefore(el, appEl); }
    el.innerHTML = `<div class="auth-card glass"><p class="brand">Turobook</p>${html}</div>`;
    return el;
  }
  const fatal = (msg) => screen(`<h1>Can't open your books</h1><p class="err" role="alert">${esc(msg)}</p><button class="btn btn-secondary" type="button" onclick="location.reload()">Try again</button>`);

  if (!window.supabase || !window.supabase.createClient) { fatal('The sign-in service did not load. Check your connection and reload.'); return; }
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  const TABLE = cfg.table || 'turobook_workspaces';

  /* Signed-out visitors use the login page (login.html, signup.html, reset.html share this Supabase session). */
  function toLogin() { location.replace('../login.html?next=' + encodeURIComponent('app/index.html' + location.search)); }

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
      flushing = sb.from(TABLE).update(patch).eq('owner', userId).select('owner')
        .then(({ data, error }) => {
          if (error) throw error;
          if (!data || !data.length) throw new Error('Your workspace row was not found.');
          status('');
        })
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
      async signOut() { await flush().catch(() => {}); await sb.auth.signOut(); location.reload(); },
    };
  }

  /* Admin "view books": another user's row, read-only. RLS also forbids admins from writing it. */
  function makeReadOnlyRepo(row, email) {
    const bar = document.createElement('div'); bar.className = 'viewas'; bar.setAttribute('role', 'status');
    bar.innerHTML = `Viewing the books of <b>${esc(email)}</b>. Read-only: changes are not saved. <a href="${location.pathname}#/admin">Back to my books</a>`;
    document.body.insertBefore(bar, document.body.firstChild);
    const blocked = () => {
      bar.classList.add('flash'); setTimeout(() => bar.classList.remove('flash'), 1200);
      return Promise.resolve();
    };
    return { load: () => row.data, profile: () => row.profile, save: blocked, saveProfile: blocked, readOnly: true,
      async signOut() { await sb.auth.signOut(); location.href = location.pathname; } };
  }

  let started = false;
  /* What the account pays for comes from public.turobook_subscriptions, which only the Stripe webhook can write.
     Turobook admins get everything on their own account so they can test. */
  const LIVE = ['trialing', 'active', 'past_due'];
  async function setupBilling(sb, userId, isAdmin) {
    const read = async () => {
      const { data: sub } = await sb.from('turobook_subscriptions').select('plan,status,billing_interval,trial_end,current_period_end,cancel_at_period_end,stripe_customer_id').eq('owner', userId).maybeSingle();
      window.TUROBOOK_SUB = sub || null;
      window.TUROBOOK_LIVE = !!(sub && sub.plan && LIVE.includes(sub.status));
      window.TUROBOOK_PLAN_ID = isAdmin ? 'payroll' : window.TUROBOOK_LIVE ? sub.plan : 'accounting';
    };
    const go = async (fn, body) => {
      const { data, error } = await sb.functions.invoke(fn, { body });
      if (error) { let msg = ''; try { msg = (await error.context.json()).error; } catch { /* no body */ } throw new Error(msg || 'Something went wrong. Please try again.'); }
      if (!data || !data.url) throw new Error('Billing is not available right now.');
      location.href = data.url;
    };
    await read();
    const adminStripe = async (action, extra) => {      // admins only: the function checks again on the server
      const { data, error } = await sb.functions.invoke('turobook-admin-stripe', { body: { action, ...extra } });
      if (error) { let msg = ''; try { msg = (await error.context.json()).error; } catch { /* no body */ } throw new Error(msg || 'The Stripe setup service is not available yet. Deploy the turobook-admin-stripe function first.'); }
      return data;
    };
    window.TUROBOOK_BILLING = { refresh: read, isAdmin, adminStripe, checkout: (plan, interval) => go('turobook-checkout', { plan, interval }), portal: () => go('turobook-portal', {}) };
  }

  async function start(session) {
    if (started) return; started = true;
    screen('<p class="muted" role="status">Opening your books…</p>');
    const userId = session.user.id;
    let { data: row, error } = await sb.from(TABLE).select('data, profile').eq('owner', userId).maybeSingle();
    if (error) { started = false; return fatal(error.message); }
    if (!row) {
      let local = null;
      try { local = JSON.parse(localStorage.getItem(LOCAL_KEY)); } catch { /* none */ }
      const hasLocal = local && Object.values(local).some((v) => Array.isArray(v) && v.length && v !== local.accounts && v !== local.taxCodes);
      row = { data: null, profile: null };
      const meta = session.user.user_metadata || {};   // business name and owner name typed on signup.html
      if (meta.business_name) row.profile = { businessName: meta.business_name, ownerName: meta.owner_name || '', currency: 'CAD', country: 'Canada' };
      if (hasLocal && confirm('This browser has Turobook data saved from before you signed in. Copy it into your account?')) {
        row.data = local;
        try { row.profile = JSON.parse(localStorage.getItem(LOCAL_KEY + '.profile')) || row.profile; } catch { /* none */ }
      }
      const ins = await sb.from(TABLE).insert({ owner: userId, data: row.data, profile: row.profile });
      if (ins.error) { started = false; return fatal(ins.error.message); }
    }
    const um = session.user.user_metadata || {};
    window.TUROBOOK_INTENDED_INTERVAL = um.interval === 'yearly' ? 'yearly' : 'monthly';
    window.TUROBOOK_INTENDED_PLAN = um.plan || '';   // only a hint for which plan to offer first; it never grants access
    const adm = await sb.rpc('turobook_is_admin');
    const isAdmin = !adm.error && adm.data === true;
    await setupBilling(sb, userId, isAdmin);
    const viewAs = new URLSearchParams(location.search).get('viewAs');
    if (viewAs && viewAs !== userId) {
      if (!isAdmin) { started = false; return fatal('Only a Turobook admin can open another account\'s books.'); }
      const other = await sb.from(TABLE).select('data, profile').eq('owner', viewAs).maybeSingle();
      if (other.error || !other.data) { started = false; return fatal(other.error ? other.error.message : 'That account has no books.'); }
      const list = await sb.rpc('turobook_admin_users');
      const who = (!list.error && (list.data || []).find((u) => u.owner === viewAs)) || { email: viewAs };
      window.TUROBOOK_REPO = makeReadOnlyRepo(other.data, who.email);
    } else {
      window.TUROBOOK_REPO = makeRepo(userId, row);
    }
    if (isAdmin) {
      window.TUROBOOK_ADMIN = { userId, listUsers: () => sb.rpc('turobook_admin_users'),
        viewUrl: (owner) => `${location.pathname}?viewAs=${encodeURIComponent(owner)}#/dashboard` };
    }
    const auth = document.getElementById('auth'); if (auth) auth.remove();
    appEl.hidden = false;
    try { await loadPageScripts(isAdmin ? ['admin.js'] : []); } catch (e) { return fatal(e.message); }
    decorateShell(session.user.email);
  }

  function decorateShell(email) {
    const foot = document.querySelector('.sidefoot'); if (foot) foot.innerHTML = 'Saved to your Turobook account<br>Not connected to Turo or a bank';
    const user = document.querySelector('.topbar .user');
    if (user) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-secondary btn-sm'; b.textContent = 'Sign out';
      b.title = `Signed in as ${email}`; b.onclick = () => window.TUROBOOK_REPO.signOut();
      user.appendChild(b);
    }
  }

  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' && started) location.reload();               // signed out in another tab
    if (session && !started && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) setTimeout(() => start(session));
  });
  screen('<p class="muted" role="status">Loading…</p>');
  sb.auth.getSession().then(({ data, error }) => {
    if (error) return fatal(error.message);
    if (data.session) start(data.session); else if (!started) toLogin();
  });
})();
