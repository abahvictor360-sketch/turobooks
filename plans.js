/* Plan catalogue shared by the pricing page, signup page and the admin console (MRR, plan mix).
   PLACEHOLDER PRICING AND CONTENTS: confirm before launch. Prices are monthly, in CAD. */
(function (root) {
  /* Two subscriptions. "accounting" is the books without payroll; "payroll" is the same books plus the Payroll module. */
  const PLANS = [
    { id: 'accounting', name: 'Accounting', price: 29, unit: 'month', modules: ['accounting'], blurb: 'Complete books for your business, without payroll.',
      features: ['Invoices, bills and expense receipts', 'Bank import and reconciliation', 'Financial reports and sales tax', 'Turo trips and per-vehicle profit'], cta: 'Start free trial' },
    { id: 'payroll', name: 'Accounting + Payroll', price: 49, unit: 'month', popular: true, modules: ['accounting', 'payroll'], blurb: 'Everything in Accounting, plus payroll for the people who work for you.',
      features: ['Everything in Accounting', 'Employees and pay runs', 'CPP, EI and income-tax estimates', 'Payroll journals posted for you'], cta: 'Start free trial' },
  ];
  /* Feature comparison. true = included, false = not included, string = a note. Proposed, not final. */
  const MATRIX = [
    ['Accounting', null],
    ['Receipt upload and review before posting', { accounting: true, payroll: true }],
    ['Balanced double-entry journals', { accounting: true, payroll: true }],
    ['General ledger and manual journals', { accounting: true, payroll: true }],
    ['Financial reports (balance sheet, P&L, cash flow, sales tax)', { accounting: true, payroll: true }],
    ['Banking and tax', null],
    ['Bank import, matching and reconciliation', { accounting: true, payroll: true }],
    ['Tax codes (GST/HST and custom)', { accounting: true, payroll: true }],
    ['Business', null],
    ['Bills, invoices and sales orders', { accounting: true, payroll: true }],
    ['Turo receipts (one or many) and per-vehicle profit', { accounting: true, payroll: true }],
    ['Payroll', null],
    ['Employees and pay runs', { accounting: false, payroll: true }],
    ['Payroll (CPP, EI and income-tax estimates)', { accounting: false, payroll: true }],
    ['Payroll journals posted to the ledger', { accounting: false, payroll: true }],
  ];
  /* Older accounts may carry the retired plan ids: Fleet included payroll, everything else did not. */
  const ANNUAL_DISCOUNT = 0.2;   // placeholder: share taken off when paying for a year up front
  const LEGACY = { starter: 'accounting', host: 'accounting', fleet: 'payroll' };
  const normalizePlan = (id) => (PLANS.some((p) => p.id === id) ? id : LEGACY[id] || 'accounting');
  const planHas = (id, module) => (PLANS.find((p) => p.id === normalizePlan(id)) || PLANS[0]).modules.includes(module);
  /* Tax on the subscription itself (HST, GST, VAT...), switched on and off by an admin. `inclusive`: the prices already contain it. */
  const TAX = { on: false, name: 'HST', rate: 13, inclusive: false };
  const cleanTax = (t) => {
    const name = String((t && t.name) || '').replace(/[<>]/g, '').trim().slice(0, 30), rate = Number(t && t.rate);
    if (!t || !name || !(rate > 0 && rate <= 50)) return null;
    return { on: t.on === true, name, rate: Math.round(rate * 1000) / 1000, inclusive: t.inclusive === true };
  };
  /* The line under a price of `amount` dollars; empty while tax is off. */
  const taxNote = (amount, t = TAX) => (!t.on ? '' : t.inclusive ? `Includes ${t.name} (${t.rate}%)` : `+ ${t.name} (${t.rate}%) = ${String.fromCharCode(36)}${(amount + Math.round(amount * t.rate + 1e-6) / 100).toFixed(2)}`);
  if (typeof module !== 'undefined' && module.exports) module.exports = { PLANS, MATRIX, ANNUAL_DISCOUNT, normalizePlan, planHas, cleanTax, taxNote }; else { root.TUROBOOK_PLANS = PLANS; root.TUROBOOK_MATRIX = MATRIX; root.TUROBOOK_ANNUAL_DISCOUNT = ANNUAL_DISCOUNT; root.TUROBOOK_TAX = TAX; root.TUROBOOK_PLAN_TOOLS = { normalizePlan, planHas, cleanTax, taxNote }; }

  /* Admin-edited names, prices and features (table turobook_plan_settings) are laid over the defaults above. The last copy is kept in
     localStorage so pages draw the right figures at once; a fresh copy is fetched in the background and the page reloads once if it changed. */
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    const KEY = 'turobook_plan_overrides', clean = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
    /* Saved copies of the first wording (written for Turo hosts only) follow the new default; anything an admin wrote stays as it is. */
    const OLD_BLURB = 'The complete books for Turo hosts and rental fleets, without payroll.', OLD_FEATURES = 'Turo receipt upload and bulk upload|Bank import and reconciliation|Per-vehicle profit|Bills, invoices and reports';
    const apply = (o) => {
      if (!o || typeof o !== 'object') return;
      if (typeof o.discount === 'number' && o.discount >= 0 && o.discount < 0.9) root.TUROBOOK_ANNUAL_DISCOUNT = o.discount;
      const tax = cleanTax(o.tax); if (tax) Object.assign(TAX, tax);
      (Array.isArray(o.plans) ? o.plans : []).forEach((x) => {
        const p = PLANS.find((q) => q.id === (x && x.id)); if (!p) return;
        if (clean(x.name, 60)) p.name = clean(x.name, 60);
        if (Number.isFinite(x.price) && x.price >= 1 && x.price <= 10000) p.price = x.price;
        if (typeof x.blurb === 'string' && x.blurb !== OLD_BLURB) p.blurb = clean(x.blurb, 200);
        if (Array.isArray(x.features) && x.features.join('|') !== OLD_FEATURES && x.features.some((f) => clean(f, 120))) p.features = x.features.map((f) => clean(f, 120)).filter(Boolean).slice(0, 12);
        if (clean(x.cta, 40)) p.cta = clean(x.cta, 40);
        if (typeof x.popular === 'boolean') p.popular = x.popular;
      });
    };
    let cached = null; try { cached = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { cached = null; }
    const shown = JSON.stringify(cached); apply(cached);
    root.TUROBOOK_PLAN_EDIT = { apply, remember: (o) => { try { o ? localStorage.setItem(KEY, JSON.stringify(o)) : localStorage.removeItem(KEY); } catch (e) { /* storage off */ } } };
    window.addEventListener('DOMContentLoaded', () => {
      const c = window.TUROBOOK_CONFIG || {}; if (c.apiUrl || !c.supabaseUrl || !c.supabaseAnonKey) return;
      fetch(c.supabaseUrl + '/rest/v1/turobook_plan_settings?id=eq.1&select=data', { headers: { apikey: c.supabaseAnonKey, Authorization: 'Bearer ' + c.supabaseAnonKey } })
        .then((r) => (r.ok ? r.json() : null)).then((rows) => {
          if (!rows) return; const fresh = rows[0] ? rows[0].data : null, now = JSON.stringify(fresh);
          root.TUROBOOK_PLAN_EDIT.remember(fresh);
          if (now !== shown && sessionStorage.getItem('tb_plans_reload') !== now) { sessionStorage.setItem('tb_plans_reload', now); location.reload(); }
        }).catch(() => {});
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
