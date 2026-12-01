/* Plan catalogue shared by the pricing page, signup page and the admin console (MRR, plan mix).
   PLACEHOLDER PRICING AND CONTENTS: confirm before launch. Prices are monthly, in CAD. */
(function (root) {
  const PLANS = [
    { id: 'starter', name: 'Starter', price: 0, unit: 'free trial', blurb: 'Try the books on your first cars.', features: ['1 workspace', 'Turo receipt upload', 'Ledger and reports'], cta: 'Start free' },
    { id: 'host', name: 'Host', price: 29, unit: 'month', popular: true, blurb: 'Everything a Turo host needs to stay on top of the books.', features: ['Unlimited receipts', 'Bank reconciliation', 'Per-vehicle profit', 'Bills and invoices'], cta: 'Start your free trial' },
    { id: 'fleet', name: 'Fleet', price: 79, unit: 'month', blurb: 'For growing fleets with staff.', features: ['Everything in Host', 'Payroll module', 'Multiple users', 'Priority support'], cta: 'Start free' },
  ];
  /* Feature comparison. true = included, false = not included, string = a limit or note. Proposed, not final. */
  const MATRIX = [
    ['Accounting', null],
    ['Turo receipt upload and review', { starter: true, host: true, fleet: true }],
    ['Balanced double-entry journals', { starter: true, host: true, fleet: true }],
    ['General ledger and manual journals', { starter: true, host: true, fleet: true }],
    ['Financial reports (balance sheet, P&L, cash flow, sales tax)', { starter: true, host: true, fleet: true }],
    ['Receipts per month', { starter: '10', host: 'Unlimited', fleet: 'Unlimited' }],
    ['Banking and tax', null],
    ['Bank import and matching', { starter: false, host: true, fleet: true }],
    ['Bank reconciliation', { starter: false, host: true, fleet: true }],
    ['Tax codes (GST/HST and custom)', { starter: true, host: true, fleet: true }],
    ['Business', null],
    ['Per-vehicle profit and loss', { starter: false, host: true, fleet: true }],
    ['Bills, invoices and sales orders', { starter: false, host: true, fleet: true }],
    ['Payroll (CPP, EI and income-tax estimates)', { starter: false, host: false, fleet: true }],
    ['Multiple users', { starter: false, host: false, fleet: true }],
    ['Priority support', { starter: false, host: false, fleet: true }],
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = { PLANS, MATRIX }; else { root.TUROBOOK_PLANS = PLANS; root.TUROBOOK_MATRIX = MATRIX; }
})(typeof window !== 'undefined' ? window : globalThis);
