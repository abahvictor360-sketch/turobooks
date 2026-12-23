'use strict';
/* Admin page: Turobook accounts and read-only access to their books.
   Loaded only for admins (see supabase-repo.js). The database enforces access too:
   turobook_admin_users() refuses non-admins, and admins can read but never write other users' rows. */
(function () {
  const A = window.TUROBOOK_ADMIN;
  if (!A) return;
  (window.TB_ADMIN_NAV = window.TB_ADMIN_NAV || []).push({ id: 'admin', label: 'Admin', icon: 'people' });

  const when = (t) => (t ? new Date(t).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const size = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

  async function fill() {
    const box = document.getElementById('admin-users'); if (!box) return;
    const { data: users, error } = await A.listUsers();
    if (!document.body.contains(box)) return;
    if (error) { box.innerHTML = `<p class="err" role="alert">Could not load accounts: ${esc(error.message)}</p>`; return; }
    document.getElementById('admin-count').textContent = `${users.length} account${users.length === 1 ? '' : 's'}`;
    if (!users.length) { box.innerHTML = `<div class="empty">${icon('people')}<h3>No accounts yet</h3><p>Accounts appear here after someone signs in for the first time.</p></div>`; return; }
    const rows = users.map((u) => `<tr>
      <td>${esc(u.email)}${u.owner === A.userId ? ' <span class="pill">You</span>' : ''}</td>
      <td>${esc(u.business_name || '—')}</td>
      <td>${when(u.signed_up)}</td><td>${when(u.last_sign_in)}</td><td>${when(u.updated_at)}</td>
      <td class="num">${u.transactions}</td><td class="num">${u.journals}</td><td class="num">${u.vehicles}</td><td class="num">${size(u.bytes)}</td>
      <td>${u.owner === A.userId ? '' : `<a class="btn btn-secondary btn-sm" href="${A.viewUrl(u.owner)}" target="_blank" rel="noopener">View books<span class="sr"> of ${esc(u.email)} (opens in a new tab)</span></a>`}</td></tr>`).join('');
    box.innerHTML = `<div class="tablewrap"><table><thead><tr><th>Email</th><th>Business</th><th>Signed up</th><th>Last sign-in</th><th>Last saved</th>
      <th class="num">Transactions</th><th class="num">Journals</th><th class="num">Vehicles</th><th class="num">Size</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }


  /* ---- Stripe: keys never come back to the browser; only mode, last 4 and what is set up ---- */
  const B = () => window.TUROBOOK_BILLING;
  const ok = (on, yes, no) => `<span class="pill ${on ? 'ok' : 'warn'}">${on ? yes : no}</span>`;
  function stripeView(s) {
    const line = (label, on, yes, no) => `<li><span>${label}</span>${ok(on, yes, no)}</li>`;
    const live = s.mode === 'live';
    return `<p class="sub-t">Connect Stripe so people can start a 14-day trial and pay for Accounting or Accounting + Payroll. Your keys are stored encrypted on the server and are never shown again.</p>
    <ul class="stripe-status">
      ${line('Secret key', s.connected, `Saved · ${s.mode} mode · ends ${esc(s.last4 || '')}`, s.fromEnvironment ? 'Using the server setting' : 'Not saved')}
      ${s.account ? `<li><span>Stripe account</span><strong>${esc(s.account)}</strong></li>` : ''}
      ${line('Products and prices', s.products, `${s.prices} prices ready`, 'Not set up')}
      ${line('Webhook', s.webhook, 'Connected', s.webhookExists ? 'Needs its signing secret' : 'Not set up')}
      ${line('Customer portal', s.portal, 'Ready', 'Not set up')}
    </ul>
    ${live ? '<p class="note warn" role="note">This is a live key: real cards will be charged.</p>' : s.connected ? '<p class="note" role="note">Test mode: nothing real is charged. Use the card 4242 4242 4242 4242.</p>' : ''}
    <form id="stripe-key" class="fieldgrid" autocomplete="off">
      <div class="field full"><label for="sk">${s.connected ? 'Replace the secret key' : 'Stripe secret key'} (starts with sk_test_ or sk_live_)</label>
        <input id="sk" type="text" class="secret-input" name="stripe-api-secret" autocomplete="off" autocapitalize="off" autocorrect="off" data-lpignore="true" data-1p-ignore spellcheck="false" placeholder="sk_test_…" required></div>
      <div class="field full"><button class="btn btn-primary" type="submit">Check and save key</button></div>
    </form>
    <div class="btnrow">
      <button class="btn btn-primary" id="stripe-setup" type="button" ${s.connected ? '' : 'disabled'}>${s.products ? 'Update products, prices, webhook and portal' : 'Set up products, prices, webhook and portal'}</button>
      ${s.connected ? '<button class="btn btn-secondary" id="stripe-remove" type="button">Disconnect Stripe</button>' : ''}
    </div>
    ${s.webhookExists && !s.webhook ? `<form id="stripe-hook" class="fieldgrid" autocomplete="off"><div class="field full"><label for="wh">Webhook signing secret (starts with whsec_), from Stripe → Developers → Webhooks</label>
      <input id="wh" type="text" class="secret-input" name="stripe-webhook-secret" autocomplete="off" data-lpignore="true" data-1p-ignore spellcheck="false" placeholder="whsec_…" required></div><div class="field full"><button class="btn btn-secondary" type="submit">Save signing secret</button></div></form>` : ''}
    <p class="sub-t">Webhook address: <code>${esc(s.webhookUrl)}</code></p>
    <p class="sub-t">Prices come from the Plans and pricing section above (CAD). After changing them, press the update button here so Stripe gets the new prices.</p>
    <div id="stripe-log" class="sub-t" role="status" aria-live="polite"></div>`;
  }
  async function fillStripe(note) {
    const box = document.getElementById('admin-stripe'); if (!box) return;
    let s;
    try { s = await B().adminStripe('status'); } catch (e) { box.innerHTML = `<p class="err" role="alert">${esc(e.message)}</p>`; return; }
    if (!document.body.contains(box)) return;
    box.innerHTML = stripeView(s);
    const log = document.getElementById('stripe-log'); if (note) log.innerHTML = note;
    const busy = (btn, on) => { btn.disabled = on; };
    const run = async (btn, action, extra, done) => {
      busy(btn, true); log.textContent = 'Working…';
      try { const r = await B().adminStripe(action, extra); await fillStripe(done ? done(r) : 'Saved.'); } catch (e) { log.innerHTML = `<span class="err" role="alert">${esc(e.message)}</span>`; busy(btn, false); }
    };
    document.getElementById('stripe-key').addEventListener('submit', (e) => { e.preventDefault(); const k = document.getElementById('sk'); run(e.submitter || e.target.querySelector('button'), 'save_key', { key: k.value.trim() }, () => 'Key checked with Stripe and saved.'); k.value = ''; });
    const hook = document.getElementById('stripe-hook');
    if (hook) hook.addEventListener('submit', (e) => { e.preventDefault(); run(e.target.querySelector('button'), 'save_webhook_secret', { secret: document.getElementById('wh').value.trim() }, () => 'Signing secret saved.'); });
    document.getElementById('stripe-setup').addEventListener('click', (e) => run(e.currentTarget, 'setup', { plans: (window.TUROBOOK_PLANS || []).map((p) => ({ id: p.id, name: p.name, price: p.price })), discount: window.TUROBOOK_ANNUAL_DISCOUNT || 0 },
      (r) => `<ul>${r.log.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`));
    const rm = document.getElementById('stripe-remove');
    if (rm) rm.addEventListener('click', () => { if (confirm('Disconnect Stripe? People will not be able to subscribe or open billing until you connect it again. Existing subscriptions stay in Stripe.')) run(rm, 'remove', {}, () => 'Stripe disconnected.'); });
  }

  /* ---- Plans and pricing: names, monthly CAD prices, blurbs, features and the yearly discount ---- */
  function plansView() {
    const P = window.TUROBOOK_PLANS || [], disc = Math.round((window.TUROBOOK_ANNUAL_DISCOUNT || 0) * 100);
    return `<p class="sub-t">What people see on the pricing page, at sign-up and on the Billing page. Prices are per month in CAD. Saving here does not change Stripe: press <b>Update products, prices, webhook and portal</b> afterwards.</p>
    <form id="plans-form" class="plan-edit" novalidate>${P.map((p) => `<fieldset class="plan-edit-card" data-plan="${esc(p.id)}"><legend>${esc(p.id === 'accounting' ? 'Accounting plan' : 'Accounting + Payroll plan')}</legend>
      <div class="fieldgrid">
        <div class="field"><label for="pe-name-${esc(p.id)}">Plan name</label><input id="pe-name-${esc(p.id)}" data-f="name" value="${esc(p.name)}" maxlength="60"></div>
        <div class="field"><label for="pe-price-${esc(p.id)}">Price per month (CAD)</label><input id="pe-price-${esc(p.id)}" data-f="price" type="number" min="1" max="10000" step="1" value="${esc(p.price)}"></div>
        <div class="field full"><label for="pe-blurb-${esc(p.id)}">Short description</label><input id="pe-blurb-${esc(p.id)}" data-f="blurb" value="${esc(p.blurb || '')}" maxlength="200"></div>
        <div class="field full"><label for="pe-feat-${esc(p.id)}">What is included (one per line)</label><textarea id="pe-feat-${esc(p.id)}" data-f="features" rows="5">${esc((p.features || []).join('\n'))}</textarea></div>
        <div class="field"><label for="pe-cta-${esc(p.id)}">Button text</label><input id="pe-cta-${esc(p.id)}" data-f="cta" value="${esc(p.cta || '')}" maxlength="40"></div>
        <div class="field"><label class="chk"><input type="checkbox" data-f="popular" ${p.popular ? 'checked' : ''}> Show “Most popular”</label></div>
      </div></fieldset>`).join('')}
      <div class="fieldgrid"><div class="field"><label for="pe-disc">Yearly discount (%)</label><input id="pe-disc" type="number" min="0" max="80" step="1" value="${disc}"></div></div>
      <p class="err" id="plans-err" role="alert" hidden></p>
      <div class="btnrow"><button class="btn btn-primary" type="submit">Save plans and pricing</button><button class="btn btn-secondary" type="button" id="plans-reset">Reset to the built-in plans</button></div>
      <div id="plans-note" class="sub-t" role="status" aria-live="polite"></div></form>`;
  }
  function wirePlans() {
    const form = document.getElementById('plans-form'); if (!form) return;
    const err = document.getElementById('plans-err'), note = document.getElementById('plans-note');
        form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      const plans = [...form.querySelectorAll('[data-plan]')].map((fs) => { const g = (k) => fs.querySelector(`[data-f="${k}"]`);
        return { id: fs.dataset.plan, name: g('name').value.trim(), price: Number(g('price').value), blurb: g('blurb').value.trim(), features: g('features').value.split('\n').map((x) => x.trim()).filter(Boolean), cta: g('cta').value.trim(), popular: g('popular').checked }; });
      const bad = plans.find((p) => !p.name || !(p.price >= 1 && p.price <= 10000) || !p.features.length);
      const pct = Number(document.getElementById('pe-disc').value);
      if (bad) { err.textContent = 'Every plan needs a name, a price between 1 and 10000, and at least one included item.'; err.hidden = false; return; }
      if (!(pct >= 0 && pct <= 80)) { err.textContent = 'The yearly discount must be between 0 and 80.'; err.hidden = false; return; }
      const data = { discount: pct / 100, plans };
      const btn = e.submitter || form.querySelector('button[type=submit]'); btn.disabled = true; note.textContent = 'Saving…';
      try { await B().savePlans(data); window.TUROBOOK_PLAN_EDIT.apply(data); window.TUROBOOK_PLAN_EDIT.remember(data); note.textContent = 'Saved. The pricing page and sign-up now show these. Press the Stripe update button below so Stripe gets the new prices.'; }
      catch (x) { err.textContent = (x && x.message) || 'Could not save. Run the plan-settings migration in Supabase first.'; err.hidden = false; note.textContent = ''; }
      btn.disabled = false;
    });
    document.getElementById('plans-reset').addEventListener('click', async () => {
      if (!confirm('Go back to the built-in plans and prices? The pricing page will show them again after the next page load.')) return;
      try { await B().savePlans(null); window.TUROBOOK_PLAN_EDIT.remember(null); note.textContent = 'Reset. Reload the page to see the built-in plans.'; } catch (x) { err.textContent = (x && x.message) || 'Could not reset.'; err.hidden = false; }
    });
  }

  function view() {
    setTimeout(fill); setTimeout(() => fillStripe()); setTimeout(wirePlans);
    return `<div class="pagehead"><div><h1>Admin</h1><p class="sub-t">Turobook accounts. Opening someone's books is read-only: nothing you change there is saved.</p></div></div>
    <section class="panel" aria-labelledby="h-accts"><h2 id="h-accts">Accounts <span class="sub-t" id="admin-count"></span></h2>
      <div id="admin-users" aria-live="polite"><p class="sub-t" role="status">Loading accounts…</p></div></section>
    <section class="panel" aria-labelledby="h-plans"><h2 id="h-plans">Plans and pricing</h2>${plansView()}</section>
    <section class="panel" aria-labelledby="h-stripe"><h2 id="h-stripe">Stripe billing</h2>
      <div id="admin-stripe" aria-live="polite"><p class="sub-t" role="status">Checking Stripe…</p></div></section>`;
  }
  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { admin: view });
})();
