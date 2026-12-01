'use strict';
/* Boot loader + Supabase storage adapter.
   app.js reads its data synchronously when it runs, so the page scripts are loaded from here,
   after sign-in and after the user's row has been fetched. Without a configured project the
   scripts load straight away and the app keeps using localStorage (see `localRepo` in app.js). */
(function () {
  const PAGE_SCRIPTS = ['transactions.js', 'bank.js', 'crud.js', 'lists.js', 'business.js', 'gl.js', 'reports-page.js', 'recon.js', 'payroll-page.js', 'settings.js', 'app.js'];
  const LOCAL_KEY = 'turobook.v2';
  const cfg = window.TUROBOOK_CONFIG || {};

  function loadPageScripts(extra) {
    const list = PAGE_SCRIPTS.slice(0, -1).concat(extra || [], PAGE_SCRIPTS.slice(-1));   // app.js last
    return list.reduce((p, src) => p.then(() => new Promise((resolve, reject) => {
      const s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Could not load ' + src));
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

  function signInScreen(mode, note) {
    const signup = mode === 'signup';
    const el = screen(`
      <h1>${signup ? 'Create your account' : 'Sign in'}</h1>
      <p class="muted">${signup ? 'Your books are saved to your account and available on any device.' : 'Sign in to open your books.'}</p>
      ${note ? `<p class="note" role="status">${esc(note)}</p>` : ''}
      <form id="authForm" novalidate>
        <div class="field"><label for="au-email">Email</label><input id="au-email" type="email" autocomplete="email" required></div>
        <div class="field"><label for="au-pw">Password</label><input id="au-pw" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="8" required></div>
        <p class="err" id="au-err" role="alert" hidden></p>
        <button class="btn btn-primary" type="submit">${signup ? 'Create account' : 'Sign in'}</button>
      </form>
      <p class="auth-switch">${signup ? 'Already have an account?' : 'New to Turobook?'} <button type="button" class="linkbtn" id="au-switch">${signup ? 'Sign in' : 'Create an account'}</button></p>`);
    el.querySelector('#au-email').focus();
    el.querySelector('#au-switch').onclick = () => signInScreen(signup ? 'signin' : 'signup');
    el.querySelector('#authForm').onsubmit = async (e) => {
      e.preventDefault();
      const email = el.querySelector('#au-email').value.trim(), password = el.querySelector('#au-pw').value;
      const err = el.querySelector('#au-err'), btn = el.querySelector('[type=submit]');
      const show = (m) => { err.textContent = m; err.hidden = false; };
      if (!/^\S+@\S+\.\S+$/.test(email)) return show('Enter a valid email address.');
      if (password.length < (signup ? 8 : 1)) return show(signup ? 'Use at least 8 characters for your password.' : 'Enter your password.');
      btn.disabled = true; err.hidden = true;
      const { data, error } = signup
        ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.href.split('#')[0] } })
        : await sb.auth.signInWithPassword({ email, password });
      btn.disabled = false;
      if (error) return show(error.message);
      if (signup && !data.session) return signInScreen('signin', `Check ${email} for a confirmation link, then sign in.`);
      start(data.session);
    };
  }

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
      if (hasLocal && confirm('This browser has Turobook data saved from before you signed in. Copy it into your account?')) {
        row.data = local;
        try { row.profile = JSON.parse(localStorage.getItem(LOCAL_KEY + '.profile')); } catch { /* none */ }
      }
      const ins = await sb.from(TABLE).insert({ owner: userId, data: row.data, profile: row.profile });
      if (ins.error) { started = false; return fatal(ins.error.message); }
    }
    const adm = await sb.rpc('turobook_is_admin');
    const isAdmin = !adm.error && adm.data === true;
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
    if (data.session) start(data.session); else if (!started) signInScreen('signin');
  });
})();
