'use strict';
/* List pages built on Crud: vehicles, customers, suppliers, chart of accounts, tax codes. */
(function () {
  const L = window.Ledger, C = window.Crud;
  const cell = (v) => (v === undefined || v === null || v === '' ? '<span class="note">—</span>' : esc(v));
  const status = (s) => `<span class="pill ${s === 'Active' ? 'ok' : s === 'Sold' || s === 'Inactive' ? '' : 'warn'}">${esc(s || 'Active')}</span>`;
  const usedInTx = (pred) => data.transactions.some(pred);
  const dup = (list, key, val, self) => list.some((x) => x !== self && x.id !== (self && self.id) && String(x[key] || '').toLowerCase() === String(val).toLowerCase() && val);

  /* ---- Vehicles ---- */
  const vehName = (v) => [v.make, v.model, v.year].filter(Boolean).join(' ') + (v.registration ? ` (${v.registration})` : '');
  const perf = (v) => { const tx = data.transactions.filter((t) => t.status === 'Posted' && t.vehicle === v.name); const rev = L.r2(tx.reduce((a, t) => a + (t.revenue || 0), 0)), exp = L.r2(tx.reduce((a, t) => a + (t.fees || 0), 0)); return { rev, exp, net: L.r2(rev - exp) }; };
  C.register({
    id: 'vehicles', title: 'Vehicles', sub: 'Track fleet assets and vehicle-level performance.', addLabel: 'Add vehicle', itemLabel: 'vehicle', icon: 'car', collection: 'vehicles',
    intro: 'Make and model are required. The rest can be completed later.', canDelete: (v) => (usedInTx((t) => t.vehicle === v.name) ? 'This vehicle is used by transactions. Set its status to Inactive or Sold instead.' : null),
    columns: [{ label: 'Vehicle', get: (v) => `<b>${esc(v.name)}</b>` }, { label: 'Registration', get: (v) => cell(v.registration) }, { label: 'VIN', get: (v) => cell(v.vin) },
      { label: 'Acquired', get: (v) => cell(v.acquisitionDate) }, { label: 'Purchase cost', num: true, get: (v) => (v.purchaseCost ? money(v.purchaseCost) : '—') }, { label: 'Status', get: (v) => status(v.status) },
      { label: 'Revenue', num: true, get: (v) => money(perf(v).rev) }, { label: 'Net', num: true, get: (v) => money(perf(v).net) }],
    fields: [{ key: 'make', label: 'Make', required: true, placeholder: 'Hyundai' }, { key: 'model', label: 'Model', required: true, placeholder: 'Elantra' },
      { key: 'year', label: 'Year', type: 'number', min: 1900, max: 2100, placeholder: '2020' }, { key: 'trim', label: 'Trim / version' },
      { key: 'registration', label: 'Registration / licence plate' }, { key: 'vin', label: 'VIN (17 characters)', maxlength: 17 },
      { key: 'acquisitionDate', label: 'Acquisition date', type: 'date' }, { key: 'purchaseCost', label: 'Purchase cost', type: 'number', min: 0, step: '0.01' },
      { key: 'status', label: 'Status', type: 'select', options: ['Active', 'Inactive', 'Under maintenance', 'Sold'], default: 'Active' }],
    validate(v, old) {
      v.vin = (v.vin || '').toUpperCase(); if (v.vin && v.vin.length !== 17) return 'A VIN must be exactly 17 characters.';
      const name = vehName(v), others = data.vehicles.filter((x) => !old || x.id !== old.id);
      if (others.some((x) => x.name === name)) return 'A vehicle with this make, model, year and registration already exists.';
      if (v.registration && others.some((x) => (x.registration || '').toLowerCase() === v.registration.toLowerCase())) return 'A vehicle with this registration already exists.';
      if (v.vin && others.some((x) => (x.vin || '').toUpperCase() === v.vin)) return 'A vehicle with this VIN already exists.';
    },
    normalize(v) { v.name = vehName(v); },
    onSaved(v, old) { if (old && old.name !== v.name) data.transactions.forEach((t) => { if (t.vehicle === old.name) t.vehicle = v.name; }); },
    empty: { title: 'No vehicles yet', text: 'Add the cars in your fleet to track revenue and costs per vehicle.' },
  });

  /* ---- Customers & suppliers ---- */
  const contact = (supplier) => ({
    itemLabel: supplier ? 'supplier' : 'customer', icon: 'people', canDelete: (c) => (usedInTx((t) => (supplier ? t.supplier : t.customerName) === c.name) || [...data.bills, ...data.invoices, ...data.salesOrders].some((x) => x.party === c.name) ? 'This record is used by transactions. Set it to Inactive instead.' : null),
    intro: `The name is required. Contact and address details can be completed now or later.`,
    fields: [{ key: 'name', label: supplier ? 'Supplier / business name' : 'Customer / business name', required: true, full: true },
      ...(supplier ? [{ key: 'category', label: 'Category', placeholder: 'e.g. Repairs, Fuel, Insurance' }, { key: 'terms', label: 'Payment terms', type: 'select', options: ['', 'Due on receipt', 'Net 7', 'Net 15', 'Net 30', 'Net 60'] }] : []),
      { key: 'email', label: 'Email', type: 'email' }, { key: 'phone', label: 'Phone', type: 'tel' }, { key: 'address', label: 'Street address', full: true }, { key: 'city', label: 'City' },
      { key: 'status', label: 'Status', type: 'select', options: ['Active', 'Inactive'], default: 'Active' }],
    validate: (c, old) => (data[supplier ? 'suppliers' : 'customers'].some((x) => (!old || x.id !== old.id) && x.name.toLowerCase() === c.name.toLowerCase()) ? `A ${supplier ? 'supplier' : 'customer'} with this name already exists.` : null),
    onSaved(c, old) { if (old && old.name !== c.name) { [...data.bills, ...data.invoices, ...data.salesOrders].forEach((x) => { if (x.party === old.name) x.party = c.name; }); data.transactions.forEach((t) => { if (supplier && t.supplier === old.name) t.supplier = c.name; if (!supplier && t.customerName === old.name) t.customerName = c.name; }); } },
  });
  C.register({ id: 'suppliers', title: 'Suppliers', sub: 'Manage vendors and service providers your business purchases from.', addLabel: 'Add supplier', collection: 'suppliers', ...contact(true),
    columns: [{ label: 'Supplier', get: (c) => `<b>${esc(c.name)}</b>` }, { label: 'Category', get: (c) => cell(c.category) }, { label: 'Email', get: (c) => cell(c.email) }, { label: 'Phone', get: (c) => cell(c.phone) }, { label: 'Payment terms', get: (c) => cell(c.terms) }, { label: 'Status', get: (c) => status(c.status) }],
    empty: { title: 'No suppliers yet', text: 'Add the vendors you buy from, such as repair shops, fuel and insurance providers.' } });
  C.register({ id: 'customers', title: 'Customers', sub: 'Maintain customer records and contact details independently from suppliers.', addLabel: 'Add customer', collection: 'customers', ...contact(false),
    columns: [{ label: 'Customer', get: (c) => `<b>${esc(c.name)}</b>` }, { label: 'Email', get: (c) => cell(c.email) }, { label: 'Phone', get: (c) => cell(c.phone) }, { label: 'City / address', get: (c) => cell([c.city, c.address].filter(Boolean).join(' · ')) }, { label: 'Status', get: (c) => status(c.status) }],
    empty: { title: 'No customers yet', text: 'Add customers you invoice outside of Turo.' } });

  /* ---- Chart of accounts ---- */
  const accUsed = (a) => data.journals.some((j) => j.lines.some((l) => l.account === a.name)) || usedInTx((t) => (t.lineItems || []).some((x) => x.account === a.name));
  C.register({
    id: 'accounts', title: 'Chart of accounts', sub: 'Your accounting categories and account codes.', addLabel: 'Add account', itemLabel: 'account', icon: 'list', collection: 'accounts',
    intro: 'You can rename an account or change its type at any time: past entries follow the account. Only the built-in system accounts are locked.',
    canDelete: (a) => (L.SYSTEM_ACCOUNTS.includes(a.name) ? 'This account is used by the system and cannot be deleted.' : accUsed(a) ? 'This account has activity and cannot be deleted.' : null),
    columns: () => [...(usesCodes() ? [{ label: 'Code', get: (a) => esc(a.code || '') }] : []), { label: 'Account name', get: (a) => `<b>${esc(a.name)}</b>${L.SYSTEM_ACCOUNTS.includes(a.name) ? ' <span class="pill">System</span>' : ''}` }, { label: 'Type', get: (a) => { const v = L.subOf(a), o = L.ACCOUNT_KINDS.flatMap(([, l]) => l).find(([x]) => x === v); return esc(o ? o[1] : a.type); } },
      { label: 'Balance', num: true, get: (a) => money(L.accountBalances(data.journals, data.accounts).get(a.name) || 0) }],
    top: () => `<div class="panel codes-row"><label class="codes-toggle"><input type="checkbox" data-acct-codes ${usesCodes() ? 'checked' : ''}> <b>Use account codes</b></label>
      <span class="note">${usesCodes() ? 'New accounts get the next free code for you to accept or change. You can also leave the code blank.' : 'Accounts are listed by name only. Codes you entered earlier are kept and return if you turn this back on.'}</span></div>`,
    defaults: () => ({ type: 'Asset', code: usesCodes() ? L.nextAccountCode(data.accounts, 'Asset') : '' }),
    fields: [{ key: 'code', label: 'Account code (optional)', showIf: () => usesCodes(), help: 'Suggested for you. Change it, or clear it to add the account without a code.' },
      { key: 'name', label: 'Account name', required: true, lockIf: (r, ed) => ed && L.SYSTEM_ACCOUNTS.includes(r.name) },
      { key: 'subtype', label: 'Account type', type: 'select', options: (r) => L.ACCOUNT_KINDS.filter(([g]) => !r.onlyTypes || r.onlyTypes.includes(g)).map(([g, l]) => ({ group: g, options: l })), value: (r) => (r.id || r.subtype ? L.subOf(r) : 'Cash and cash equivalents'), lockIf: (r, ed) => ed && L.SYSTEM_ACCOUNTS.includes(r.name),
        help: 'Pick the sub-type the account belongs under. It decides where the account is reported.' },
      { key: 'contraOf', label: 'Depreciation for', type: 'select', full: true,
        options: (r) => [['', 'Match by account name'], ...data.accounts.filter((a) => a.type === 'Asset' && L.subOf(a) === 'Property, plant and equipment' && a.name !== r.name).map((a) => [a.name, a.name])],
        help: 'Choose the asset this depreciation belongs to. It is shown with that asset on the Balance Sheet.' }],
    onSaved(a, old) {   // a renamed account carries its history with it
      if (!old || old.name === a.name) return;
      const n = old.name, to = a.name;
      data.accounts.forEach((x) => { if (x.contraOf === n) x.contraOf = to; });
      data.journals.forEach((j) => j.lines.forEach((l) => { if (l.account === n) l.account = to; }));
      data.transactions.forEach((t) => { (t.lineItems || []).forEach((x) => { if (x.account === n) x.account = to; }); if (t.paidFrom === n) t.paidFrom = to; });
      (data.bank || []).forEach((b) => { if (b.account === n) b.account = to; if (b.category === n) b.category = to; });
      (data.taxCodes || []).forEach((c) => Object.keys(c).forEach((k) => { if (/account/i.test(k) && c[k] === n) c[k] = to; }));
    },
    normalize(a, old) {   // the main type follows the chosen sub-type; unchanged accounts keep their saved group
      delete a.onlyTypes;   // only limits the form when it is opened from another form's dropdown
      if (old && a.subtype === L.subOf(old)) { a.subtype = old.subtype; a.type = old.type; return; }
      a.type = L.typeOfSub(a.subtype) || a.type;
    },
    onOpen(d) { const f = d.querySelector('#cf-contraOf'); if (f) f.closest('.field').style.display = d.querySelector('#cf-subtype').value === 'Accumulated depreciation' ? '' : 'none'; },   // only depreciation accounts have an asset to point to
    onFieldChange(d, k, cur, editing) {   // a new account's suggested code follows the type until the person types their own
      if (k === 'subtype') this.onOpen(d);
      if (k !== 'subtype' || editing) return;
      const code = d.querySelector('#cf-code'); if (!code) return;
      if (code.value.trim() === '' || code.value === d.dataset.sugg || code.value === cur.code) { code.value = L.nextAccountCode(data.accounts, L.typeOfSub(d.querySelector('#cf-subtype').value) || 'Asset'); d.dataset.sugg = code.value; }
    },
    validate(a, old) { const o = data.accounts.filter((x) => !old || x.id !== old.id); if (a.code && o.some((x) => String(x.code) === String(a.code))) return 'That account code already exists.'; if (o.some((x) => x.name.toLowerCase() === a.name.toLowerCase())) return 'That account name already exists.'; },
    empty: { title: 'No accounts', text: 'Add your first account.' },
  });

  /* ---- Tax codes ---- */
  const tcUsed = (c) => usedInTx((t) => (t.lineItems || []).some((x) => x.taxCode === c.code));
  C.register({
    id: 'taxcodes', title: 'Tax codes', sub: 'Create and maintain tax rates, treatments and the transaction categories where each code can be used.', addLabel: 'Add tax code', itemLabel: 'tax code', icon: 'percent', collection: 'taxCodes',
    canDelete: (c) => (c.code === 'NO-TAX' ? 'NO-TAX is required by the system.' : tcUsed(c) ? 'This code is used on transactions. Mark it Inactive instead.' : null), label: (c) => c.code,
    defaults: () => ({ treatment: 'exclusive', appliesTo: ['Income', 'Expense', 'Asset', 'Liability'], outputTaxAccount: 'Taxes payable', inputTaxAccount: 'HST recoverable', active: true, rate: 0 }),
    columns: [{ label: 'Code', get: (c) => `<b>${esc(c.code)}</b>` }, { label: 'Description', get: (c) => esc(c.name) }, { label: 'Rate', num: true, get: (c) => Number(c.rate).toFixed(2) + '%' },
      { label: 'Default treatment', get: (c) => esc({ exclusive: 'Tax excluded', inclusive: 'Tax included', none: 'No tax' }[c.treatment] || c.treatment) }, { label: 'Available for', get: (c) => esc((c.appliesTo || []).join(', ')) },
      { label: 'Output account', get: (c) => esc(c.outputTaxAccount) }, { label: 'Input account', get: (c) => esc(c.inputTaxAccount) }, { label: 'Status', get: (c) => status(c.active === false ? 'Inactive' : 'Active') }],
    fields: [{ key: 'code', label: 'Tax code', required: true, lockOnEdit: true, placeholder: 'e.g. HST15' }, { key: 'name', label: 'Description', required: true, placeholder: 'e.g. HST 15%' },
      { key: 'rate', label: 'Rate (%)', type: 'number', min: 0, step: '0.01', required: true }, { key: 'treatment', label: 'Default tax treatment', type: 'select', options: [['exclusive', 'Add tax (exclusive)'], ['inclusive', 'Tax included (inclusive)'], ['none', 'No tax']] },
      { key: 'appliesTo', label: 'Available for transaction types', type: 'checks', options: ['Income', 'Expense', 'Asset', 'Liability'], full: true, required: true },
      { key: 'outputTaxAccount', label: 'Output tax account (income / liability)', type: 'select', options: () => data.accounts.filter((a) => ['Asset', 'Liability'].includes(a.type)).map((a) => a.name) },
      { key: 'inputTaxAccount', label: 'Input tax account (expense / asset)', type: 'select', options: () => data.accounts.filter((a) => ['Asset', 'Liability'].includes(a.type)).map((a) => a.name) },
      { key: 'active', label: 'Status', type: 'select', options: [['true', 'Active'], ['false', 'Inactive']], default: 'true' }],
    validate(c, old) { c.code = c.code.toUpperCase().replace(/\s+/g, '-'); if (!old && data.taxCodes.some((x) => x.code === c.code)) return 'That tax code already exists.'; if (c.rate > 100) return 'Rate cannot exceed 100%.'; },
    normalize(c) { c.active = String(c.active) !== 'false'; },
  });
  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    change(e) { if (e.target.matches && e.target.matches('[data-acct-codes]')) { data.settings.showAccountCodes = e.target.checked; store.save(data); route(); toast(e.target.checked ? 'Account codes on' : 'Account codes off'); } },
  });
})();
