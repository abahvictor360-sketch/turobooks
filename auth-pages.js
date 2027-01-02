'use strict';
/* Behaviour for login.html and signup.html. All real work happens in auth.js. */
(function () {
  const A = window.Auth, page = document.body.dataset.page, params = new URLSearchParams(location.search);
  const $ = (id) => document.getElementById(id);
  const next = A.safeNext(params.get('next'));
  const preview = !A.configured();

  /* Already signed in (the app shares this Supabase session): go straight to the app. */
  if (!preview && page !== 'reset') A.getSession().then(async (s) => {
    if (!s) return; const m = await A.mfaState();
    if (m === 'ok') location.replace(next);
    else if (m === 'code') { if (page === 'login') askCode($('loginPanel'), () => location.replace(next)); else location.replace('/login?next=' + encodeURIComponent(next)); }
  });

  /* Two-step login: replaces `panel` with the code step, then calls done(). */
  function askCode(panel, done) {
    if ($('codePanel')) return; panel.hidden = true; if ($('recoverPanel')) $('recoverPanel').hidden = true;
    const d = document.createElement('div'); d.id = 'codePanel';
    d.innerHTML = '<h2>Enter your code</h2><p class="lead">Open the authenticator app on your phone and type the 6-digit code for Finakut.</p><form novalidate>' +
      '<div class="field"><label for="code">6-digit code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required aria-describedby="code-e"><div id="code-e" class="err-t" role="alert"></div></div>' +
      '<button class="btn btn-primary" type="submit">Continue</button><button type="button" class="linkbtn" style="justify-self:center">Use a different account</button></form>' +
      '<p class="alt">Lost your phone? <a href="/#support">Contact support</a></p>';
    panel.after(d); const i = $('code'), b = d.querySelector('[type=submit]'); i.focus();
    d.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault(); setErr('code', ''); busy(b, true); const r = await A.verifyCode(i.value);
      if (r.status === 'ok') { done(d); return; }
      busy(b, false, 'Continue'); setErr('code', r.message); i.select();
    });
    d.querySelector('.linkbtn').addEventListener('click', async () => { await A.signOut(); location.replace('/login'); });
  }

  /* Keep the destination when moving between login and signup. */
  const carry = (id) => { const a = $(id); if (a && params.get('next')) a.href += '?next=' + encodeURIComponent(next); };
  carry('toSignup'); carry('toLogin');

  const note = $('previewNote');
  if (note && preview) {
    note.hidden = false;
    note.innerHTML = page === 'login'
      ? 'Preview mode: accounts are not connected yet, so your email and password are not checked or stored. <a href="' + next + '">Continue to the app</a> to look around.'
      : 'Preview mode: accounts are not connected yet. A workspace is created in this browser only, and your email and password are not stored.';
  }

  const setErr = (id, msg) => { const i = $(id), e = $(id + '-e'); if (!i || !e) return; e.textContent = msg || ''; if (msg) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid'); };
  /* Form messages float above the page (top centre) so they are seen wherever the form is scrolled; they fade after a few seconds, or on a click. */
  const timers = new WeakMap();
  const show = (el, text, kind, html) => {
    const floating = el.id === 'formMsg' || el.id === 'recoverMsg';
    if (floating && el.parentNode !== document.body) document.body.appendChild(el);   // a blurred card would otherwise act as the 'fixed' frame
    el.className = 'msg ' + kind + (floating ? ' float' : ''); if (html) el.innerHTML = html; else el.textContent = text; el.hidden = false;
    if (!floating) return;
    clearTimeout(timers.get(el)); el.title = 'Click to dismiss'; el.onclick = () => { el.hidden = true; };
    if (!(html && /<a /.test(html))) timers.set(el, setTimeout(() => { el.hidden = true; }, kind === 'bad' ? 8000 : 6000));
  };
  const busy = (btn, on, label) => { btn.disabled = on; btn.textContent = on ? 'Please wait…' : label; };

  const toggle = $('togglePw');
  if (toggle) toggle.addEventListener('click', () => { const p = $('password'), shown = p.type === 'text'; p.type = shown ? 'password' : 'text'; toggle.textContent = shown ? 'Show' : 'Hide'; toggle.setAttribute('aria-pressed', String(!shown)); toggle.setAttribute('aria-label', shown ? 'Show password' : 'Hide password'); });

  /* ---------- Login ---------- */
  if (page === 'login') {
    const form = $('loginForm'), msg = $('formMsg'), submit = $('submit');
    if (params.get('verified') === 'expired') show(msg, 'That confirmation link has expired or was already used. Log in, or sign up again to get a new link.', 'warn');
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); msg.hidden = true;
      const email = $('email').value, password = $('password').value; let bad = null;
      setErr('email', A.validEmail(email) ? '' : 'Enter a valid email address.'); if (!A.validEmail(email)) bad = bad || 'email';
      setErr('password', password ? '' : 'Enter your password.'); if (!password) bad = bad || 'password';
      if (bad) { $(bad).focus(); return; }
      busy(submit, true, 'Log in');
      const r = await A.signIn({ email, password });
      if (r.status === 'session') { location.href = next; return; }
      busy(submit, false, 'Log in');
      if (r.status === 'mfa') { $('password').value = ''; askCode($('loginPanel'), () => { location.href = next; }); return; }
      if (r.status === 'preview') show(msg, '', 'warn', 'Sign-in is not connected yet. <a href="' + next + '">Continue to the app</a> in preview mode.');
      else show(msg, r.message, 'bad');
    });
    const login = $('loginPanel'), rec = $('recoverPanel');
    $('showRecover').addEventListener('click', () => { login.hidden = true; rec.hidden = false; $('rEmail').value = $('email').value; $('rEmail').focus(); });
    $('backToLogin').addEventListener('click', () => { rec.hidden = true; login.hidden = false; $('email').focus(); });
    $('recoverForm').addEventListener('submit', async (e) => {
      e.preventDefault(); const m = $('recoverMsg'), email = $('rEmail').value; m.hidden = true;
      if (!A.validEmail(email)) { setErr('rEmail', 'Enter a valid email address.'); $('rEmail').focus(); return; } setErr('rEmail', '');
      busy($('rSubmit'), true, 'Send reset link');
      const redirect = /^https?:$/.test(location.protocol) ? new URL('/reset', location.href).href : undefined;
      const r = await A.recover(email, redirect); busy($('rSubmit'), false, 'Send reset link');
      if (r.status === 'sent') show(m, 'If an account exists for that email, a reset link is on its way. Check your inbox.', 'ok');
      else if (r.status === 'preview') show(m, 'Password reset is not available in preview mode.', 'warn');
      else show(m, r.message, 'bad');
    });
  }

  /* ---------- Sign up ---------- */
  if (page === 'signup') {
    const dollar = String.fromCharCode(36), plans = window.TUROBOOK_PLANS || [], sel = $('plan'), tax = window.TUROBOOK_TAX || {}, plus = tax.on ? (tax.inclusive ? ' incl. ' : ' + ') + tax.name : '';
    sel.innerHTML = plans.map((p) => '<option value="' + p.id + '">' + p.name + ' · ' + dollar + p.price + ' / ' + p.unit + plus + '</option>').join('');
    const want = params.get('plan'); if (plans.some((p) => p.id === want)) sel.value = want;

    const pw = $('password'), meter = $('meter');
    pw.addEventListener('input', () => { meter.dataset.s = A.passwordStrength(pw.value); if ($('password-e').textContent) setErr('password', A.passwordProblem(pw.value) || ''); });

    const form = $('signupForm'), msg = $('formMsg'), submit = $('submit');
    const done = (title, text, href, label) => {
      $('signupPanel').hidden = true; const d = $('donePanel'); d.hidden = false;
      d.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-6.5"/></svg><h2 tabindex="-1"></h2><p></p>' + (href ? '<p><a class="btn btn-primary" href="' + href + '">' + label + '</a></p>' : '');
      d.querySelector('h2').textContent = title; d.querySelector('p').textContent = text; d.querySelector('h2').focus();
    };
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); msg.hidden = true;
      const f = { businessName: $('business').value.trim(), ownerName: $('owner').value.trim(), email: $('email').value, password: pw.value, plan: sel.value, interval: params.get('interval') === 'yearly' ? 'yearly' : 'monthly' }; let bad = null;
      setErr('business', f.businessName ? '' : 'Enter your business name.'); if (!f.businessName) bad = bad || 'business';
      setErr('email', A.validEmail(f.email) ? '' : 'Enter a valid email address.'); if (!A.validEmail(f.email)) bad = bad || 'email';
      const pp = A.passwordProblem(f.password); setErr('password', pp || ''); if (pp) bad = bad || 'password';
      if (bad) { $(bad).focus(); return; }
      busy(submit, true, 'Create account');
      const r = await A.signUp(f);
      if (r.status === 'session') { done('Your account is ready', 'Taking you to your workspace…', next, 'Open Finakut'); setTimeout(() => (location.href = next), 1200); return; }
      busy(submit, false, 'Create account');
      if (r.status === 'confirm') {
        done('Check your email', 'We sent a confirmation link to ' + f.email.trim() + '. Open it to finish creating your account, then log in. If it does not arrive within a few minutes, check your spam folder.', '/login', 'Go to log in');
        if (!A.php()) {
          const d = $('donePanel'), b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-secondary'; b.style.marginTop = '10px'; b.textContent = 'Resend the email';
          b.addEventListener('click', async () => { b.disabled = true; const x = await A.resend(f.email); show(msg, x.status === 'sent' ? 'Confirmation email sent again.' : x.message, x.status === 'sent' ? 'ok' : 'bad'); setTimeout(() => { b.disabled = false; }, 30000); });
          d.appendChild(b);
        }
      }
      else if (r.status === 'preview') done('Your workspace is ready', 'Preview mode: it lives in this browser only, and nothing was sent to a server.', next, 'Open Finakut');
      else show(msg, r.message, 'bad');
    });
  }

  /* ---------- Reset password (arrives from the emailed link, which signs the person in) ---------- */
  if (page === 'reset') {
    const rec = A.recoveryFromHash(location.hash);      // read the hash before supabase-js consumes it
    const bad = (text) => { $('badPanel').hidden = false; $('badText').textContent = text; };
    (async () => {
      if (preview) return bad('Password reset is not available in preview mode.');
      let token = '';
      if (A.php()) {                                       // PHP: the emailed link is reset.html?token=…
        token = params.get('token') || '';
        history.replaceState(null, '', location.pathname);   // keep the token out of the address bar and history
        let ok = false; try { ok = await A.checkResetToken(token); } catch (e) { return bad(e.message); }
        if (!ok) return bad(token ? 'This reset link has expired or was already used. Request a new one from the log in page.' : 'Open the reset link from your email, or request a new one from the log in page.');
        return showForm();
      }
      if (rec && rec.error) return bad(rec.error + ' Request a new link from the log in page.');
      const session = await A.getSession();               // consumes a valid recovery link and starts the session
      history.replaceState(null, '', location.pathname + location.search);   // keep the token out of the address bar and history
      if (!session) return bad(rec ? 'This reset link has expired. Request a new one from the log in page.' : 'Open the reset link from your email, or request a new one from the log in page.');
      const m = await A.mfaState();
      if (m === 'error') return bad('We could not check your login. Check your connection and try again with a new link from the log in page.');
      if (m === 'code') return askCode($('resetPanel'), (d) => { d.remove(); showForm(); });   // a new password needs the code too
      showForm();
    function showForm() {
      $('resetPanel').hidden = false;
      const pw = $('password'), meter = $('meter'), form = $('resetForm'), msg = $('formMsg'), submit = $('submit');
      pw.addEventListener('input', () => { meter.dataset.s = A.passwordStrength(pw.value); if ($('password-e').textContent) setErr('password', A.passwordProblem(pw.value) || ''); });
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); msg.hidden = true; const pp = A.passwordProblem(pw.value); setErr('password', pp || ''); if (pp) { pw.focus(); return; }
        busy(submit, true, 'Save new password'); const r = await A.setPassword(pw.value, token); busy(submit, false, 'Save new password');
        if (r.status !== 'ok') { show(msg, r.message, 'bad'); return; }
        $('resetPanel').hidden = true; const d = $('donePanel'); d.hidden = false;
        d.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-6.5"/></svg><h2 tabindex="-1">Password updated</h2><p>You are signed in with your new password.</p><p><a class="btn btn-primary" href="' + next + '">Open Finakut</a></p>'; d.querySelector('h2').focus();
      });
    }
    })();
  }
})();
