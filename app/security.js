'use strict';
/* Settings → Two-step login (MFA): set up, add a backup authenticator, remove. Only with a Supabase account; the work is in mfa.js. */
(function () {
  const M = () => window.TUROBOOK_MFA, live = () => !!M() && !repo.readOnly;
  const day = (t) => (t ? new Date(t).toLocaleDateString('en-CA', { dateStyle: 'medium' }) : '');
  const codeField = (id) => `<div class="field" style="max-width:260px"><label for="${id}">6-digit code</label><input id="${id}" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456" aria-describedby="${id}-e"><div id="${id}-e" class="err" role="alert" hidden></div></div>`;

  function dialog(title, body, go) {
    const d = document.createElement('dialog'); d.className = 'dlg narrow'; d.setAttribute('aria-labelledby', 'mfa-title');
    d.innerHTML = `<form class="dlg-body" novalidate><div class="dlg-head"><h2 id="mfa-title">${title}</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      ${body}<div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="submit" class="btn ${go.danger ? 'btn-danger' : 'btn-primary'}">${go.label}</button></div></form>`;
    document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
    d.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) d.close(); });
    d.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault(); const b = d.querySelector('[type=submit]'), i = d.querySelector('#mfa-code'), er = d.querySelector('#mfa-code-e');
      b.disabled = true; er.hidden = true; const r = await go.run(i.value); b.disabled = false;
      if (r.error) { er.textContent = r.error; er.hidden = false; i.select(); return; }
      d.dataset.done = '1'; d.close(); go.done(); fill();
    });
    d.querySelector('#mfa-code').focus(); return d;
  }

  async function setup(btn) {
    btn.disabled = true; const s = await M().begin(); btn.disabled = false;
    if (s.error) { toast(s.error); return; }
    const d = dialog('Set up two-step login', `<ol class="mfa-steps"><li>Install an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator.</li>
        <li>In that app, add an account and scan this picture.<div class="mfa-qr"><img src="${esc(s.qr)}" alt="QR code for your authenticator app" width="180" height="180"></div>
          <p class="note">Can't scan it? <a href="${esc(s.uri)}">Open it in an app on this phone</a>, or type this key: <code class="mfa-key">${esc(s.secret.replace(/(.{4})/g, '$1 ').trim())}</code></p></li>
        <li>Type the 6-digit code the app shows.</li></ol>${codeField('mfa-code')}`,
      { label: 'Turn on', run: (c) => M().confirm(s.id, c), done: () => toast('Two-step login is on') });
    d.addEventListener('close', () => { if (!d.dataset.done) M().cancel(s.id); });
  }
  function remove(id, last) {
    dialog(last ? 'Turn off two-step login?' : 'Remove this authenticator?', `<p>${last ? 'Your password alone will open your account again.' : 'Codes from it will stop working. Your other authenticator stays.'} Type a current code to confirm.</p>${codeField('mfa-code')}`,
      { label: last ? 'Turn off' : 'Remove', danger: true, run: (c) => M().remove(id, c), done: () => toast(last ? 'Two-step login is off' : 'Authenticator removed') });
  }

  async function fill() {
    const box = document.getElementById('mfa-box'); if (!box) return;
    const ready = await M().ready(), r = ready ? await M().list() : {};
    if (!document.body.contains(box)) return;
    if (!ready) {   // without the database rules the code step could be skipped, so it is not offered
      if (!window.TUROBOOK_ADMIN) { box.closest('section').hidden = true; return; }
      box.innerHTML = '<p class="note warn" role="note">Not available yet. Run <code>20270102000000_turobook_mfa.sql</code> in the Supabase SQL Editor. Only admins see this message.</p>'; return;
    }
    if (r.error) { box.innerHTML = `<p class="err" role="alert">${esc(r.error)}</p>`; return; }
    const on = r.on;
    box.innerHTML = on.length ? `<p><span class="pill ok">On</span> You need a code from your phone each time you log in.</p>
      <ul class="mfa-list">${on.map((f) => `<li><span><b>${esc(f.friendly_name || 'Authenticator')}</b> <span class="sub-t">added ${day(f.created_at)}</span></span><button type="button" class="btn btn-secondary btn-sm" data-mfa-remove="${esc(f.id)}" data-last="${on.length === 1 ? 1 : ''}">${on.length === 1 ? 'Turn off' : 'Remove'}</button></li>`).join('')}</ul>
      ${on.length === 1 ? '<p class="note" style="margin:10px 0">Add a second phone or tablet as a backup, so a lost phone does not lock you out.</p>' : ''}
      ${on.length < 5 ? '<button type="button" class="btn btn-secondary" data-mfa-add>Add a backup authenticator</button>' : ''}`
      : '<p class="sub-t" style="margin-bottom:12px">Log in with your password and a code from your phone. Someone who learns your password still cannot open your books.</p><button type="button" class="btn btn-primary" data-mfa-add>Set up two-step login</button>';
  }

  window.TB_SECURITY = () => { if (!live()) return ''; setTimeout(fill);
    return `<section class="panel" style="margin-top:14px" aria-labelledby="h-mfa"><h2 id="h-mfa">Two-step login (MFA)</h2><div id="mfa-box" aria-live="polite"><p class="sub-t" role="status">Checking…</p></div></section>`; };
  (window.TB_HOOKS = window.TB_HOOKS || []).push({ click(e) {
    if (!live()) return;
    const a = e.target.closest('[data-mfa-add]'), r = e.target.closest('[data-mfa-remove]');
    if (a) setup(a); if (r) remove(r.dataset.mfaRemove, !!r.dataset.last);
  } });
})();
