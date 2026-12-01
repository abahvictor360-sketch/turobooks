/* Plan catalogue shared by the landing page (pricing cards) and the admin console (MRR, plan mix).
   PLACEHOLDER PRICING: confirm before launch. Prices are monthly, in CAD. */
(function (root) {
  const PLANS = [
    { id: 'starter', name: 'Starter', price: 0, unit: 'free trial', features: ['1 workspace', 'Turo receipt upload', 'Ledger and reports'], cta: 'Start free' },
    { id: 'host', name: 'Host', price: 29, unit: 'month', popular: true, features: ['Unlimited receipts', 'Bank reconciliation', 'Per-vehicle profit', 'Bills and invoices'], cta: 'Start your free trial' },
    { id: 'fleet', name: 'Fleet', price: 79, unit: 'month', features: ['Everything in Host', 'Payroll module', 'Multiple users', 'Priority support'], cta: 'Start free' },
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = { PLANS }; else root.TUROBOOK_PLANS = PLANS;
})(typeof window !== 'undefined' ? window : globalThis);
