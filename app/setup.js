/* What each type of business starts with: its accounts, and whether the menu shows Turo trips and vehicles.
   Pure functions, tested in Node (tests/setup.test.js). The type is saved as profile.businessType. Workspaces from before this
   existed have none: they keep every page and the accounts they already had. */
(function (root) {
  const L = typeof module !== 'undefined' && module.exports ? require('./ledger.js') : root.Ledger;
  const TYPES = [
    { id: 'services', label: 'Professional services', hint: 'Consulting, agency, freelance, health' },
    { id: 'retail', label: 'Shop or online store', hint: 'You buy or make goods and sell them' },
    { id: 'trades', label: 'Trades and construction', hint: 'Building, repairs, landscaping, cleaning', vehicles: true },
    { id: 'food', label: 'Restaurant or café', hint: 'Food, drinks, catering' },
    { id: 'vehicles', label: 'Car rental or Turo host', hint: 'You rent out cars', vehicles: true, turo: true },
    { id: 'transport', label: 'Delivery and transport', hint: 'Courier, taxi, trucking', vehicles: true },
    { id: 'other', label: 'Something else', hint: 'A general set of accounts' },
  ];
  const typeOf = (id) => TYPES.find((t) => t.id === id);

  const PPE = 'Property, plant and equipment', COGS = 'Cost of goods sold';
  const asset = (code, name) => [[code, name, 'Asset', PPE], [String(+code + 1), `${name} - Accumulated depreciation`, 'Asset', 'Accumulated depreciation', name]];
  const INVENTORY = [['1400', 'Inventory', 'Asset', 'Other current asset']];
  const VAN = [['5400', 'Fuel', 'Expense'], ['5410', 'Vehicle maintenance', 'Expense'], ['5420', 'Vehicle insurance', 'Expense']];
  const COMMON = [['1000', 'Business bank account', 'Asset'], ['1200', 'Accounts receivable', 'Asset'], ['1300', 'HST recoverable', 'Asset'], ...asset('1500', 'Equipment'),
    ['2000', 'Accounts payable', 'Liability'], ['2100', 'Taxes payable', 'Liability'], ['3000', "Owner's equity", 'Equity'], ['4900', 'Other income', 'Income', 'Other income'],
    ['5600', 'Advertising', 'Expense'], ['5610', 'Bank charges', 'Expense'], ['5620', 'Depreciation', 'Expense'], ['5630', 'Insurance', 'Expense'], ['5640', 'Office supplies', 'Expense'],
    ['5650', 'Professional fees', 'Expense'], ['5660', 'Rent', 'Expense'], ['5670', 'Repairs and maintenance', 'Expense'], ['5680', 'Software and subscriptions', 'Expense'],
    ['5690', 'Telephone and internet', 'Expense'], ['5700', 'Travel', 'Expense'], ['5710', 'Utilities', 'Expense'], ['5900', 'General expenses', 'Expense']];
  const EXTRA = {
    services: [['4000', 'Service revenue', 'Income'], ['5000', 'Subcontractors', 'Expense', COGS]],
    retail: [...INVENTORY, ['4000', 'Sales', 'Income'], ['4010', 'Shipping income', 'Income'], ['5000', 'Cost of goods sold', 'Expense', COGS], ['5010', 'Shipping and delivery', 'Expense', COGS], ['5200', 'Payment processing fees', 'Expense']],
    trades: [...asset('1510', 'Vehicles'), ['4000', 'Contract revenue', 'Income'], ['5000', 'Materials', 'Expense', COGS], ['5010', 'Subcontractors', 'Expense', COGS], ['5200', 'Small tools', 'Expense'], ...VAN],
    food: [...INVENTORY, ['4000', 'Food and drink sales', 'Income'], ['4010', 'Catering income', 'Income'], ['5000', 'Cost of food and drink', 'Expense', COGS], ['5200', 'Kitchen supplies', 'Expense'], ['5210', 'Licences and permits', 'Expense'], ['5220', 'Payment processing fees', 'Expense']],
    transport: [...asset('1510', 'Vehicles'), ['4000', 'Transport revenue', 'Income'], ...VAN, ['5430', 'Vehicle cleaning', 'Expense'], ['5440', 'Tolls and parking', 'Expense']],
    other: [['4000', 'Sales', 'Income'], ['5000', 'Cost of goods sold', 'Expense', COGS]],
  };
  /** The accounts a new workspace of this type starts with (no ids yet). Car rental, and no type, keep the original list. */
  function starterAccounts(type) {
    if (!EXTRA[type]) return L.DEFAULT_ACCOUNTS.map((a) => ({ ...a }));
    return [...COMMON, ...EXTRA[type]].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([code, name, t, subtype, contraOf]) => ({ code, name, type: t, ...(subtype ? { subtype } : {}), ...(contraOf ? { contraOf } : {}) }));
  }
  /** Accounts of `type` that are not in the books yet, with a free code. */
  function missingAccounts(type, accounts) {
    const all = accounts.slice(), out = [];
    starterAccounts(type).forEach((a) => { if (all.some((x) => x.name === a.name)) return; const n = { ...a, code: all.some((x) => x.code === a.code) ? L.nextAccountCode(all, a.type) : a.code }; all.push(n); out.push(n); });
    return out;
  }
  const RECORDS = ['transactions', 'documents', 'bank', 'journals', 'vehicles', 'customers', 'suppliers', 'bills', 'invoices', 'salesOrders', 'employees', 'payRuns', 'reconciliations'];
  /** Nothing entered and the original accounts untouched: the only time the starter accounts may be swapped. */
  function isPristine(data) {
    return RECORDS.every((k) => !(data[k] || []).length) && data.accounts.length === L.DEFAULT_ACCOUNTS.length && L.DEFAULT_ACCOUNTS.every((d) => data.accounts.some((a) => a.name === d.name && a.type === d.type));
  }
  /** Which optional pages to show. Records that already exist always keep their page. */
  function features(type, data) {
    const t = typeOf(type), isTuro = (x) => !['expense', 'sale'].includes(x.transactionType);
    const turo = !t || !!t.turo || (data.transactions || []).some(isTuro);
    return { turo, vehicles: turo || !!t.vehicles || (data.vehicles || []).length > 0 };
  }
  /** The account a new form starts on: the first of `names` that exists, else the first account of that type. */
  function defaultAccount(accounts, type, names) {
    const of = accounts.filter((a) => a.type === type), hit = names.map((n) => of.find((a) => a.name === n)).find(Boolean) || of[0];
    return hit ? hit.name : '';
  }
  const api = { TYPES, typeOf, starterAccounts, missingAccounts, isPristine, features, defaultAccount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Setup = api;
})(typeof window !== 'undefined' ? window : globalThis);
