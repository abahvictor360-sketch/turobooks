/* Plan catalogue shared by the pricing page, signup page and the admin console (MRR, plan mix).
   PLACEHOLDER PRICING AND CONTENTS: confirm before launch. Prices are monthly, in CAD. */
(function (root) {
  /* Two subscriptions. "accounting" is the books without payroll; "payroll" is the same books plus the Payroll module. */
  const PLANS = [
    { id: 'accounting', name: 'Accounting', price: 29, unit: 'month', modules: ['accounting'], blurb: 'The complete books for Turo hosts and rental fleets, without payroll.',
      features: ['Turo receipt upload and bulk upload', 'Bank import and reconciliation', 'Per-vehicle profit', 'Bills, invoices and reports'], cta: 'Start free trial' },
    { id: 'payroll', name: 'Accounting + Payroll', price: 49, unit: 'month', popular: true, modules: ['accounting', 'payroll'], blurb: 'Everything in Accounting, plus payroll for the people who work for you.',
      features: ['Everything in Accounting', 'Employees and pay runs', 'CPP, EI and income-tax estimates', 'Payroll journals posted for you'], cta: 'Start free trial' },
  ];
  /* Feature comparison. true = included, false = not included, string = a note. Proposed, not final. */
  const MATRIX = [
    ['Accounting', null],
    ['Turo receipt upload, bulk upload and review', { accounting: true, payroll: true }],
    ['Balanced double-entry journals', { accounting: true, payroll: true }],
    ['General ledger and manual journals', { accounting: true, payroll: true }],
    ['Financial reports (balance sheet, P&L, cash flow, sales tax)', { accounting: true, payroll: true }],
    ['Banking and tax', null],
    ['Bank import, matching and reconciliation', { accounting: true, payroll: true }],
    ['Tax codes (GST/HST and custom)', { accounting: true, payroll: true }],
    ['Business', null],
    ['Per-vehicle profit and loss', { accounting: true, payroll: true }],
    ['Bills, invoices and sales orders', { accounting: true, payroll: true }],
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
  if (typeof module !== 'undefined' && module.exports) module.exports = { PLANS, MATRIX, ANNUAL_DISCOUNT, normalizePlan, planHas }; else { root.TUROBOOK_PLANS = PLANS; root.TUROBOOK_MATRIX = MATRIX; root.TUROBOOK_ANNUAL_DISCOUNT = ANNUAL_DISCOUNT; root.TUROBOOK_PLAN_TOOLS = { normalizePlan, planHas }; }
})(typeof window !== 'undefined' ? window : globalThis);
