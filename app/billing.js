'use strict';
/* Billing page: choose a plan (Stripe Checkout, 14-day free trial), see the current subscription, and open the Stripe portal to
   change plan, update the card, cancel or see invoices. What the account is ALLOWED to use is decided by the server from the
   Stripe webhook (see supabase-repo.js); this page only starts those flows. Needs app.js globals at call time: esc, icon, route, renderNav, toast. */
(function () {
  const PLANS = window.TUROBOOK_PLANS || [], SAVE = window.TUROBOOK_ANNUAL_DISCOUNT || 0, D = String.fromCharCode(36);
  const S = { interval: window.TUROBOOK_INTENDED_INTERVAL === 'yearly' ? 'yearly' : 'monthly', busy: false, error: '', waiting: false };
  const yearly = (p) => Math.round(p.price * 12 * (1 - SAVE));
  const perMonth = (p) => (S.interval === 'yearly' ? Math.round(yearly(p) / 12) : p.price);
  const nameOf = (id) => (PLANS.find((p) => p.id === id) || { name: id }).name;
  const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' }) : '');
  const api = () => window.TUROBOOK_BILLING;

  function status(sub) {
    const live = window.TUROBOOK_LIVE;
    if (!sub || !sub.plan) return { pill: '', text: 'No subscription yet' };
    if (sub.status === 'trialing') return { pill: 'ok', text: `Free trial${sub.trial_end ? ` until ${fmt(sub.trial_end)}` : ''}. Add a card in Manage billing before then to keep your plan.` };
    if (sub.status === 'past_due') return { pill: 'bad', text: 'Payment failed. Update your card to keep access.' };
    if (live && sub.cancel_at_period_end) return { pill: 'warn', text: `Cancels on ${fmt(sub.current_period_end)}` };
    if (live) return { pill: 'ok', text: `Active${sub.current_period_end ? ` · renews ${fmt(sub.current_period_end)}` : ''}` };
    return { pill: 'warn', text: sub.status === 'canceled' ? 'Cancelled' : `Not active (${sub.status})` };
  }

  const taxHtml = (amount) => { const t = window.TUROBOOK_TAX || {}; return t.on ? `<p class="note">${esc(window.TUROBOOK_PLAN_TOOLS.taxNote(amount))}${t.inclusive ? '' : S.interval === 'yearly' ? ' a year' : ' a month'}</p>` : ''; };
  function plansHtml() {
    const hint = window.TUROBOOK_INTENDED_PLAN && PLANS.some((p) => p.id === window.TUROBOOK_INTENDED_PLAN) ? window.TUROBOOK_INTENDED_PLAN : '';
    return `<div class="billing-toggle" role="radiogroup" aria-label="Billing period">
        <button type="button" role="radio" aria-checked="${S.interval === 'monthly'}" data-bill-interval="monthly">Monthly</button>
        <button type="button" role="radio" aria-checked="${S.interval === 'yearly'}" data-bill-interval="yearly">Yearly <span class="save">Save ${Math.round(SAVE * 100)}%</span></button></div>
      <div class="bill-plans">${PLANS.map((p) => `<article class="panel bill-plan${p.id === hint ? ' pick' : ''}" aria-labelledby="bp-${p.id}"><h3 id="bp-${p.id}">${esc(p.name)}</h3>
        <p class="sub-t">${esc(p.blurb || '')}</p><p class="bill-price">${D}${perMonth(p)}<span> / month</span></p>
        <p class="note">${S.interval === 'yearly' ? `Billed ${D}${yearly(p)} a year` : 'Billed monthly'} · CAD</p>
        ${taxHtml(S.interval === 'yearly' ? yearly(p) : p.price)}
        <ul class="bill-feats">${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
        <button type="button" class="btn btn-primary" data-bill-start="${p.id}" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Opening checkout…' : 'Start 14-day free trial'}</button></article>`).join('')}</div>
      <p class="note">No card needed to start. Add one before the 14 days end to keep your plan, or the trial simply ends. Cancel any time.</p>`;
  }

  function billing() {
    const b = api();
    if (!b) return `<div class="pagehead"><div><h1>Billing</h1><p class="sub-t">Your FinAcctBook subscription.</p></div></div>
      <div class="panel soon"><h2>Billing needs an account</h2><p class="sub-t" style="margin:8px auto 0">You are using FinAcctBook in preview mode on this device, where every feature is on and nothing is charged. Sign in to an account to choose a plan.</p></div>`;
    const sub = window.TUROBOOK_SUB, live = window.TUROBOOK_LIVE, st = status(sub);
    const plan = live ? nameOf(sub.plan) : b.isAdmin ? 'Everything (FinAcctBook admin)' : 'None';
    const manage = live || (sub && sub.stripe_customer_id && sub.plan);
    return `<div class="pagehead"><div><h1>Billing</h1><p class="sub-t">Your FinAcctBook subscription.</p></div></div>
      ${S.waiting ? `<div class="callout" role="status">${icon('check')} Thanks. Finishing your setup with Stripe…</div>` : ''}
      ${S.error ? `<div class="callout" role="alert">${icon('alert')} ${esc(S.error)}</div>` : ''}
      <section class="panel" aria-labelledby="h-cur"><h2 id="h-cur">Current plan</h2>
        <div class="bill-cur"><div><b>${esc(plan)}</b>${live && sub.billing_interval ? ` <span class="note">· ${sub.billing_interval === 'yearly' ? 'yearly' : 'monthly'}</span>` : ''}<div><span class="pill ${st.pill}">${esc(st.text)}</span></div></div>
        ${manage ? `<button type="button" class="btn btn-secondary" data-bill-portal ${S.busy ? 'disabled' : ''}>Manage billing</button>` : ''}</div>
        ${live && sub.plan === 'accounting' ? `<p class="note" style="margin-top:12px">Need payroll? Open <b>Manage billing</b> and switch to Accounting + Payroll.</p>` : ''}
        ${manage ? '<p class="note" style="margin-top:8px">Manage billing is where you change plan, update your card, cancel, and download invoices.</p>' : ''}</section>
      ${live ? '' : `<section class="panel" style="margin-top:14px" aria-labelledby="h-choose"><h2 id="h-choose">Choose a plan</h2>${plansHtml()}</section>`}`;
  }

  const run = async (fn) => {
    S.busy = true; S.error = ''; route();
    try { await fn(); } catch (e) { S.busy = false; S.error = e.message; route(); }
  };

  /* Back from Checkout: the webhook may take a few seconds, so check again until the subscription is live. */
  async function finishCheckout() {
    S.waiting = true; route();
    for (let i = 0; i < 10 && !window.TUROBOOK_LIVE; i++) { await new Promise((r) => setTimeout(r, 2000)); try { await api().refresh(); } catch { /* try again */ } }
    S.waiting = false; renderNav(); route();
    if (window.TUROBOOK_LIVE) toast('Your plan is active'); else { S.error = 'Your payment is still being confirmed. Refresh this page in a minute.'; route(); }
  }
  /* billing.js loads before app.js, so wait until the router exists. */
  const whenReady = (fn) => { if (typeof route === 'function' && typeof renderNav === 'function') fn(); else setTimeout(() => whenReady(fn), 100); };
  if (api() && /[?&]billing=success/.test(location.search)) whenReady(finishCheckout);
  else if (api() && /[?&]billing=cancelled/.test(location.search)) S.error = 'Checkout was cancelled. You have not been charged.';

  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { billing });
  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    click(e) {
      const q = (s) => e.target.closest(s);
      if (q('[data-bill-interval]')) { S.interval = q('[data-bill-interval]').dataset.billInterval; route(); }
      if (q('[data-bill-start]') && !S.busy) run(() => api().checkout(q('[data-bill-start]').dataset.billStart, S.interval));
      if (q('[data-bill-portal]') && !S.busy) run(() => api().portal());
    },
  });
})();
