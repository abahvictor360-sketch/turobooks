'use strict';
/* Bills, Sales Transactions entry, Invoices, Sales Orders, Sales overview, and payments (Dr/Cr bank against AP/AR). */
(function () {
  const L = window.Ledger, C = window.Crud;
  const txOf = (id) => data.transactions.find((t) => t.id === id);
  const refId = (p) => p + '-' + Date.now().toString(36).toUpperCase().slice(-6);
  const names = (list, label) => [['', `— Select ${label} —`], ...list.filter((x) => x.status !== 'Inactive').map((x) => [x.name, x.name])];
  const accts = (type) => data.accounts.filter((a) => a.type === type).map((a) => [a.name, acctLabel(a)]);
  /* "+ Add new account…" in an account dropdown: opens the account form on `subtype`, offering only the types that dropdown can use. */
  const newAccount = (type, subtype, onlyTypes) => ({ id: 'accounts', label: 'account', prefill: () => ({ type, subtype, onlyTypes, ...(usesCodes() ? { code: L.nextAccountCode(data.accounts, type) } : {}) }) });
  const costAccts = () => ['Expense', 'Asset'].map((g) => ({ group: g, options: accts(g) })).filter((g) => g.options.length);   // a bill can be a cost or something you now own
  const codes = (type) => data.taxCodes.filter((c) => c.active !== false && (c.appliesTo || []).includes(type)).map((c) => [c.code, `${c.code} · ${c.name} (${Number(c.rate).toFixed(2)}%)`]);
  const MODES = [['none', 'No tax'], ['exclusive', 'Tax excluded from amount'], ['inclusive', 'Tax included in amount']];
  const rateOf = (code) => (data.taxCodes.find((c) => c.code === code) || {}).rate || 0;
  const line = (name, kind, account, out) => ({ name, kind, account, amount: out.entered, taxCode: out.taxCode, taxMode: out.taxMode, rate: rateOf(out.taxCode) });
  const calc = (out) => L.calculateLine(line('x', 'income', 'x', out));
  const preview = (o) => { if (!o || !(Number(o.entered) > 0)) return 'Enter an amount to preview subtotal, tax and total.'; const x = calc(o); return `Subtotal <b>${money(x.base)}</b> · tax <b>${money(x.tax)}</b> · total <b>${money(x.total)}</b>`; };
  const pillFor = (s) => `<span class="pill ${/^(Paid|Open|Posted|Invoiced)$/.test(s) ? 'ok' : /^(Overdue|Rejected|Cancelled)$/.test(s) ? 'bad' : 'warn'}">${esc(s)}</span>`;
  const sumLines = (t, kind) => L.r2((t.lineItems || []).filter((x) => x.kind === kind).reduce((a, x) => a + L.calculateLine(x).total, 0));

  /* Display state derived from the linked transaction, so it can never drift from the ledger. */
  function docStatus(rec, kind) {
    const t = rec.transactionId && txOf(rec.transactionId);
    if (!t) return kind === 'invoice' ? 'Draft' : 'Pending review';
    if (t.status !== 'Posted') return t.status;
    if (t.paid || t.paidFrom) return 'Paid';
    return rec.dueDate && rec.dueDate < today() ? 'Overdue' : 'Open';
  }
  const docAmount = (rec, kind) => { const t = rec.transactionId && txOf(rec.transactionId); return t ? (t.status === 'Posted' ? Math.abs(t.net) : kind === 'invoice' ? sumLines(t, 'income') : L.r2(sumLines(t, 'expense') + sumLines(t, 'asset'))) : rec.amount; };
  const dupRef = (list, ref, old) => (list.some((x) => (!old || x.id !== old.id) && x.reference === ref) ? 'That reference already exists.' : null);

  function actionBtns(rec, kind) {
    const t = rec.transactionId && txOf(rec.transactionId); if (!t) return '';
    const b = [];
    if (t.status !== 'Posted') b.push(`<button class="btn btn-secondary btn-sm" data-rev-tx="${esc(t.id)}">${t.status === 'Rejected' ? 'View' : 'Review'}</button>`);
    else { b.push(`<button class="btn btn-secondary btn-sm" data-rev-tx="${esc(t.id)}">Edit</button>`); if (!t.paidFrom && !t.settledBy) b.push(t.paid ? `<button class="btn btn-secondary btn-sm" data-undopay="${esc(t.id)}">Undo payment</button>` : `<button class="btn btn-primary btn-sm" data-pay="${esc(t.id)}">${kind === 'invoice' ? 'Record receipt' : 'Record payment'}</button>`); }
    return b.join(' ');
  }

  /* ---------- Bills ---------- */
  C.register({
    id: 'bills', title: 'Bills', sub: 'Create supplier bills and track amounts payable.', addLabel: 'New bill', itemLabel: 'bill', icon: 'bill', collection: 'bills',
    intro: 'Saving creates a pending expense for review. Nothing reaches the general ledger until you review and post it.',
    defaults: () => ({ date: today(), taxMode: 'none', taxCode: 'NO-TAX', account: Setup.defaultAccount(data.accounts, 'Expense', feats().turo ? ['Vehicle maintenance', 'General expenses'] : ['General expenses']) }),
    columns: [{ label: 'Date', get: (b) => esc(b.date) }, { label: 'Bill number', get: (b) => esc(b.reference) }, { label: 'Supplier', get: (b) => esc(b.party) }, { label: 'Description', get: (b) => esc(b.description) },
      { label: 'Amount', num: true, get: (b) => money(docAmount(b, 'bill')) }, { label: 'Due date', get: (b) => esc(b.dueDate || '—') }, { label: 'Status', get: (b) => pillFor(docStatus(b, 'bill')) }],
    actions: (b) => actionBtns(b, 'bill'), canEdit: () => false,
    canDelete: (b) => { const t = txOf(b.transactionId); return t && t.status === 'Posted' ? 'This bill is posted. Reject it from Review first, or keep it for your records.' : null; },
    onDeleted: (b) => { data.transactions = data.transactions.filter((t) => t.id !== b.transactionId); },
    fields: [{ key: 'date', label: 'Bill date', type: 'date', required: true }, { key: 'reference', label: 'Bill number', placeholder: 'Auto-generated if blank' },
      { key: 'party', label: 'Supplier', type: 'select', required: true, full: true, quickAdd: { id: 'suppliers', label: 'supplier' }, options: () => names(data.suppliers, 'supplier') },
      { key: 'vehicle', label: 'Vehicle (optional)', type: 'select', showIf: () => feats().vehicles, full: true, quickAdd: { id: 'vehicles', label: 'vehicle' }, options: () => names(data.vehicles, 'vehicle') },
      { key: 'description', label: 'Description', required: true, full: true, placeholder: 'Goods, services or transaction details' },
      { key: 'account', label: 'Expense or asset account', type: 'select', quickAdd: newAccount('Expense', 'Expenses', ['Expense', 'Asset']), options: costAccts }, { key: 'entered', label: 'Bill amount', type: 'number', min: 0.01, step: '0.01', required: true },
      { key: 'taxCode', label: 'Tax code', type: 'select', options: () => codes('Expense') }, { key: 'taxMode', label: 'Tax treatment', type: 'select', options: MODES }, { key: 'dueDate', label: 'Due date', type: 'date' }],
    preview,
    validate(o, old) {
      const a = data.accounts.find((x) => x.name === o.account);
      if (!a || !['Expense', 'Asset'].includes(a.type)) return 'Choose an expense or asset account for this bill.';
      const c = data.taxCodes.find((x) => x.code === o.taxCode); if (c && Number(c.rate) > 0 && !(c.appliesTo || []).includes(a.type)) return `Tax code ${c.code} is not available for ${a.type.toLowerCase()} accounts. Change it on the Tax codes page or choose another.`;
      return dupRef(data.bills, o.reference, old);
    },
    normalize(o) {
      o.reference = o.reference || refId('BILL'); const ln = line(o.description, L.kindOfAccount(data.accounts.find((x) => x.name === o.account)) || 'expense', o.account, o);
      const tx = { id: uid(), date: o.date, reference: o.reference, desc: o.description, type: 'Expense', transactionType: 'expense', supplier: o.party, vehicle: o.vehicle || '', source: 'Manual bill', revenue: 0, fees: 0, status: 'Pending review', lineItems: [ln] };
      data.transactions.push(tx); o.transactionId = tx.id; o.amount = L.calculateLine(ln).total;
    },
    empty: { title: 'No bills yet', text: 'Create a supplier bill to track what you owe.' },
  });

  /* ---------- Sales entry (creates a pending sale; the register lives on Sales Transactions) ---------- */
  C.register({
    id: 'saleentry', view: false, title: 'Sales transaction', itemLabel: 'sales transaction', collection: '_none',
    intro: 'This is saved as pending review. It does not affect the general ledger until you review and post it.',
    defaults: () => ({ date: today(), taxMode: 'none', taxCode: 'NO-TAX', account: Setup.defaultAccount(data.accounts, 'Income', ['Rental revenue']) }),
    fields: [{ key: 'date', label: 'Transaction date', type: 'date', required: true }, { key: 'reference', label: 'Reference', placeholder: 'Auto-generated if blank' },
      { key: 'party', label: 'Customer', type: 'select', required: true, full: true, quickAdd: { id: 'customers', label: 'customer' }, options: () => names(data.customers, 'customer') },
      { key: 'description', label: 'Description', required: true, full: true }, { key: 'account', label: 'Income account', type: 'select', quickAdd: newAccount('Income', 'Income', ['Income']), options: () => accts('Income') },
      { key: 'entered', label: 'Sales amount', type: 'number', min: 0.01, step: '0.01', required: true }, { key: 'taxCode', label: 'Tax code', type: 'select', options: () => codes('Income') }, { key: 'taxMode', label: 'Tax treatment', type: 'select', options: MODES }],
    preview, validate: (o) => dupRef(data.transactions.filter((t) => t.transactionType === 'sale'), o.reference),
    createOnly(o) { data.transactions.push({ id: uid(), date: o.date, reference: o.reference || refId('SALE'), desc: o.description, type: 'Sale', transactionType: 'sale', customerName: o.party, source: 'Manual sales entry', revenue: 0, fees: 0, status: 'Pending review', lineItems: [line(o.description, 'income', o.account, o)] }); },
  });

  /* ---------- Invoices ---------- */
  C.register({
    id: 'invoices', title: 'Invoices', sub: 'Create and manage customer invoices and outstanding balances.', addLabel: 'New invoice', itemLabel: 'invoice', icon: 'invoice', collection: 'invoices',
    defaults: () => ({ date: today(), taxMode: 'exclusive', taxCode: (data.taxCodes.find((c) => c.code === 'HST15') || {}).code || 'NO-TAX', account: Setup.defaultAccount(data.accounts, 'Income', ['Rental revenue']) }),
    columns: [{ label: 'Invoice date', get: (i) => esc(i.date) }, { label: 'Invoice number', get: (i) => esc(i.reference) }, { label: 'Customer', get: (i) => esc(i.party) }, { label: 'Description', get: (i) => esc(i.description) },
      { label: 'Amount', num: true, get: (i) => money(docAmount(i, 'invoice')) }, { label: 'Due date', get: (i) => esc(i.dueDate || '—') }, { label: 'Status', get: (i) => pillFor(docStatus(i, 'invoice')) }],
    actions: (i) => (i.transactionId ? actionBtns(i, 'invoice') : `<button class="btn btn-primary btn-sm" data-inv-post="${esc(i.id)}">Post as sale</button>`),
    canEdit: (i) => !i.transactionId,
    canDelete: (i) => { const t = i.transactionId && txOf(i.transactionId); return t && t.status === 'Posted' ? 'This invoice is posted and part of your books.' : null; },
    onDeleted: (i) => { const o = data.salesOrders.find((x) => x.id === i.orderId); if (o && o.status === 'Invoiced') o.status = 'Open'; if (i.transactionId) data.transactions = data.transactions.filter((t) => t.id !== i.transactionId); },
    fields: [{ key: 'date', label: 'Invoice date', type: 'date', required: true }, { key: 'reference', label: 'Invoice number', placeholder: 'Auto-generated if blank' },
      { key: 'party', label: 'Customer', type: 'select', required: true, full: true, quickAdd: { id: 'customers', label: 'customer' }, options: () => names(data.customers, 'customer') },
      { key: 'description', label: 'Description', required: true, full: true }, { key: 'account', label: 'Income account', type: 'select', quickAdd: newAccount('Income', 'Income', ['Income']), options: () => accts('Income') },
      { key: 'entered', label: 'Amount', type: 'number', min: 0.01, step: '0.01', required: true }, { key: 'taxCode', label: 'Sales tax code', type: 'select', options: () => codes('Income') },
      { key: 'taxMode', label: 'Tax treatment', type: 'select', options: MODES }, { key: 'dueDate', label: 'Due date', type: 'date' }],
    preview,
    validate: (o, old) => dupRef(data.invoices, o.reference, old),
    normalize(o) { o.reference = o.reference || refId('INV'); const x = calc(o); Object.assign(o, { subtotal: x.base, taxAmount: x.tax, amount: x.total, taxRate: rateOf(o.taxCode) }); const so = data.salesOrders.find((s) => s.id === o.orderId); if (so) so.status = 'Invoiced'; },
    empty: { title: 'No invoices yet', text: 'Create an invoice to bill a customer.' },
  });

  /* ---------- Sales orders ---------- */
  C.register({
    id: 'salesorders', title: 'Sales Order', sub: 'Track customer orders before they are invoiced.', addLabel: 'New sales order', itemLabel: 'sales order', icon: 'invoice', collection: 'salesOrders',
    defaults: () => ({ date: today(), status: 'Open' }),
    columns: [{ label: 'Order date', get: (o) => esc(o.date) }, { label: 'Order number', get: (o) => esc(o.reference) }, { label: 'Customer', get: (o) => esc(o.party) }, { label: 'Description', get: (o) => esc(o.description) },
      { label: 'Order total', num: true, get: (o) => money(o.amount) }, { label: 'Required by', get: (o) => esc(o.requiredDate || '—') }, { label: 'Status', get: (o) => pillFor(o.status) }],
    actions: (o) => (o.status === 'Open' ? `<button class="btn btn-primary btn-sm" data-so-convert="${esc(o.id)}">Convert to invoice</button> <button class="btn btn-secondary btn-sm" data-so-cancel="${esc(o.id)}">Cancel</button>` : o.status === 'Cancelled' ? `<button class="btn btn-secondary btn-sm" data-so-reopen="${esc(o.id)}">Reopen</button>` : ''),
    canEdit: (o) => o.status === 'Open', canDelete: (o) => (o.status === 'Invoiced' ? 'This order has been invoiced.' : null),
    fields: [{ key: 'date', label: 'Order date', type: 'date', required: true }, { key: 'reference', label: 'Order number', placeholder: 'Auto-generated if blank' },
      { key: 'party', label: 'Customer', type: 'select', required: true, full: true, quickAdd: { id: 'customers', label: 'customer' }, options: () => names(data.customers, 'customer') }, { key: 'description', label: 'Description', required: true, full: true },
      { key: 'amount', label: 'Order total', type: 'number', min: 0.01, step: '0.01', required: true }, { key: 'requiredDate', label: 'Required delivery / service date', type: 'date' }],
    validate: (o, old) => dupRef(data.salesOrders, o.reference, old), normalize(o) { o.reference = o.reference || refId('SO'); o.status = o.status || 'Open'; },
    empty: { title: 'No sales orders yet', text: 'Record customer orders before you invoice them.' },
  });

  /* ---------- Payments ---------- */
  function payDialog(t) {
    const kind = t.transactionType === 'sale' ? 'receivable' : 'payable', amt = Math.abs(t.net || 0);
    const bankOpts = (sel) => { const l = L.bankAccounts(data.accounts).filter((a) => kind === 'payable' || a.type === 'Asset').map((a) => a.name); if (sel && !l.includes(sel)) l.push(sel); return '<option value="">— Choose account —</option>' + l.map((n) => `<option value="${esc(n)}" ${n === sel ? 'selected' : ''}>${esc(n)}</option>`).join('') + '<option value="__newbank">+ Add new account…</option>'; };
    const d = document.createElement('dialog'); d.className = 'dlg narrow'; d.setAttribute('aria-labelledby', 'pay-title');
    d.innerHTML = `<form method="dialog" class="dlg-body" novalidate><div class="dlg-head"><h2 id="pay-title">${kind === 'receivable' ? 'Record receipt' : 'Record payment'}</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      <p><b>${esc(t.reference)}</b> · ${esc(t.desc || '')}<br><span class="note">${kind === 'receivable' ? 'Received from' : 'Paid to'} ${esc(t.customerName || t.supplier || 'party')}</span></p>
      <div class="fieldgrid" style="margin-top:12px"><div class="field"><label for="pay-date">${kind === 'receivable' ? 'Receipt' : 'Payment'} date</label><input id="pay-date" type="date" value="${today()}"></div>
      <div class="field"><label for="pay-amt">Amount</label><input id="pay-amt" value="${money(amt)}" disabled></div>
      <div class="field full"><label for="pay-acct">${kind === 'receivable' ? 'Received into' : 'Paid from'} <span aria-hidden="true">*</span></label><select id="pay-acct">${bankOpts('')}</select></div></div>
      <p class="note" style="margin-top:10px"><span id="pay-post"></span> The full outstanding amount is settled.</p>
      <p id="pay-err" class="err" role="alert" hidden></p>
      <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" data-confirm>Post ${kind === 'receivable' ? 'receipt' : 'payment'}</button></div></form>`;
    document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
    const acct = d.querySelector('#pay-acct'); let prev = acct.value;
    const note = () => { prev = acct.value; d.querySelector('#pay-post').textContent = !prev ? (kind === 'receivable' ? 'Choose the account the money went into.' : 'Choose the bank account or credit card this was paid from.') : kind === 'receivable' ? `Posts Dr ${prev} / Cr Accounts receivable.` : `Posts Dr Accounts payable / Cr ${prev}.`; };
    acct.addEventListener('change', () => { if (acct.value !== '__newbank') return note(); window.addAccountInline('asset', (a) => { acct.innerHTML = bankOpts(a ? a.name : prev); note(); acct.focus(); }, kind === 'receivable' ? { types: ['Asset'] } : { chooser: true }); }); note();
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-close')) return d.close(); if (!b.hasAttribute('data-confirm')) return;
      const fail = (m) => { const er = d.querySelector('#pay-err'); er.textContent = m; er.hidden = false; };
      if (!acct.value) { acct.focus(); return fail(kind === 'receivable' ? 'Choose the account the money was received into.' : 'Choose the account this was paid from.'); }
      try {
        const j = L.buildPayment(kind, t.reference, d.querySelector('#pay-date').value, amt, '', acct.value);
        if (data.journals.some((x) => x.ref === j.ref)) return fail('A payment journal already exists for this reference.');
        j.source = kind === 'receivable' ? 'Receipt' : 'Payment'; data.journals.push(j); t.paid = true; t.payRef = j.ref;
      } catch (err) { return fail(err.message); }
      d.close(); store.save(data); route(); toast(kind === 'receivable' ? 'Receipt posted to the general ledger' : 'Payment posted to the general ledger');
    });
  }
  function undoPay(t) { dropJournal(t.payRef); delete t.paid; delete t.payRef; store.save(data); route(); toast('Payment undone. The journal was reversed'); }

  /* ---------- Sales overview ---------- */
  let from = '', to = '';
  const inRange = (d) => (!from || d >= from) && (!to || d <= to);
  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { salesoverview() {
    const sales = data.transactions.filter((t) => t.transactionType === 'sale' && t.status !== 'Rejected' && inRange(t.date));
    const saleAmt = L.r2(sales.reduce((a, t) => a + (t.status === 'Posted' ? t.net : sumLines(t, 'income')), 0));
    const inv = data.invoices.filter((i) => inRange(i.date)), open = inv.filter((i) => ['Draft', 'Pending review', 'Open', 'Overdue'].includes(docStatus(i, 'invoice')));
    const orders = data.salesOrders.filter((o) => o.status === 'Open' && inRange(o.date));
    return `<div class="pagehead"><div><h1>Sales &amp; Invoices Overview</h1><p class="sub-t">A central view of customer sales activity.</p></div></div>
    <section class="panel" aria-labelledby="h-per" style="margin-bottom:14px"><h2 id="h-per">Reporting period</h2>
      <div class="fieldgrid"><div class="field"><label for="so-from">From date</label><input id="so-from" type="date" value="${from}"></div><div class="field"><label for="so-to">To date</label><input id="so-to" type="date" value="${to}"></div></div>
      <div class="actions" style="margin-top:12px"><button class="btn btn-secondary" data-so-clear>Clear dates</button></div>
      <p class="note" style="margin-top:8px">${from || to ? `Showing ${from || 'the beginning'} to ${to || 'today'}.` : 'Leave both dates blank to include all activity.'}</p></section>
    <div class="grid stats" style="grid-template-columns:repeat(3,minmax(0,1fr))">
      <div class="panel stat"><div class="label">Sales transactions</div><div class="value">${sales.length}</div><div class="note">Sales amount: ${money(saleAmt)}</div></div>
      <div class="panel stat"><div class="label">Open invoices</div><div class="value">${open.length}</div><div class="note">Outstanding: ${money(L.r2(open.reduce((a, i) => a + docAmount(i, 'invoice'), 0)))}</div></div>
      <div class="panel stat"><div class="label">Open sales orders</div><div class="value">${orders.length}</div><div class="note">Order value: ${money(L.r2(orders.reduce((a, o) => a + o.amount, 0)))}</div></div></div>
    <section class="panel" style="margin-top:14px"><h2>Sales workspace</h2><p class="sub-t">Use <a href="#/salestransactions"><b>Sales Transactions</b></a> to record revenue, <a href="#/invoices"><b>Invoices</b></a> to manage customer billing, and <a href="#/salesorders"><b>Sales Order</b></a> to track orders before invoicing. Turo trips stay under Transactions.</p></section>`;
  } });

  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    change(e) { if (e.target.id === 'so-from') { from = e.target.value; route(); } if (e.target.id === 'so-to') { to = e.target.value; route(); } },
    click(e) {
      const q = (s) => e.target.closest(s);
      if (q('[data-so-clear]')) { from = to = ''; route(); }
      if (q('[data-rev-tx]')) window.openReviewById(q('[data-rev-tx]').dataset.revTx);
      if (q('[data-pay]')) { const t = txOf(q('[data-pay]').dataset.pay); if (t) payDialog(t); }
      if (q('[data-undopay]')) { const t = txOf(q('[data-undopay]').dataset.undopay); if (t) undoPay(t); }
      if (q('[data-inv-post]')) {
        const i = data.invoices.find((x) => x.id === q('[data-inv-post]').dataset.invPost); if (!i) return;
        const o = { entered: i.entered, taxCode: i.taxCode, taxMode: i.taxMode };
        const tx = { id: uid(), date: i.date, reference: i.reference, desc: i.description, type: 'Sale', transactionType: 'sale', customerName: i.party, source: 'Invoice ' + i.reference, revenue: 0, fees: 0, status: 'Pending review', lineItems: [line(i.description, 'income', i.account, o)] };
        data.transactions.push(tx); i.transactionId = tx.id; store.save(data); route(); toast('Posted as a pending sale. Review it to post to the ledger'); window.openReviewById(tx.id);
      }
      const so = (a) => { const el = q(`[data-so-${a}]`); return el && data.salesOrders.find((x) => x.id === el.dataset['so' + a[0].toUpperCase() + a.slice(1)]); };
      const conv = so('convert'); if (conv) C.openFor('invoices', null, { date: today(), party: conv.party, description: conv.description, entered: conv.amount, orderId: conv.id });
      const can = so('cancel'); if (can) { can.status = 'Cancelled'; store.save(data); route(); }
      const reo = so('reopen'); if (reo) { reo.status = 'Open'; store.save(data); route(); }
    },
  });
})();
