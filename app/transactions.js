'use strict';
/* Turo Transactions: upload, register, review dialog (line items -> balanced journal -> post).
   Uses globals from app.js at call time: data, store, route, toast, esc, money, icon, uid, today, registerUpload, extOf. */
(function () {
  const L = window.Ledger;
  const KINDS = [['income', 'Income'], ['expense', 'Expense'], ['asset', 'Asset'], ['liability', 'Liability']];
  const MODES = [['none', 'No tax'], ['exclusive', 'Tax excluded'], ['inclusive', 'Tax included']];
  const TURO_FIELDS = [['tripPrice', 'Trip price'], ['salesDiscounts', 'Sales discounts'], ['otherEarnings', 'Other earnings / adjustments'], ['tripTotal', 'Trip total (as stated by Turo)'],
    ['fees', 'Turo fees'], ['feeTax', 'HST on Turo fees'], ['hostEarnings', 'Host earnings (as stated by Turo)']];
  const UP_ACCEPT = ['pdf', 'jpg', 'jpeg', 'png', 'webp'];
  let upStaged = { turo: [], expense: [], sale: [] }, current = null, currentNew = false;
  const CFG = {
    turo: { title: 'Turo Transactions', sub: 'Upload and review Turo trip receipts, extracted earnings and fees, and approve accounting entries.', upTitle: 'Upload Turo trip receipt / invoice',
      upHelp: 'Turo trip receipt PDFs are read automatically: reservation, guest, vehicle, dates, earnings, fees and HST are filled in. Photos and screenshots (JPG, PNG, WEBP) are read too, on this device: check every figure on those. Nothing is posted to the general ledger until you review and post it.', pick: 'Choose Turo receipts',
      empty: 'No Turo transactions yet', emptyHelp: 'Upload a receipt above or add a transaction manually.', clearing: 'Turo receivable', due: ['Due from Turo', 'Owed to Turo'], icon: 'swap', upload: true },
    expense: { title: 'Expense Receipt', sub: 'Upload supplier invoices and expense receipts as pictures or PDFs. Review the details and accounting lines before posting to the general ledger.', upTitle: 'Upload expense invoice / receipt',
      upHelp: 'PDF, JPG, PNG or WEBP. Photos and PDFs are read for you: supplier, date, total, tax and a suggested account are filled in (photos are read on this device and the first one takes a few seconds longer). Check every figure: each upload is saved as a pending transaction and nothing is posted until you review and post it.', pick: 'Choose invoices or receipts',
      empty: 'No expense receipts yet', emptyHelp: 'Upload a receipt above or enter an expense manually.', clearing: 'Accounts payable', due: ['Supplier credit', 'Payable to supplier'], icon: 'bill', upload: true },
    sale: { title: 'Sales Transactions', sub: 'Record customer sales and send them for accounting review.', empty: 'No sales transactions yet', emptyHelp: 'Record a sale to start. It is saved as pending review until you post it.',
      clearing: 'Accounts receivable', due: ['Receivable from customer', 'Credit owed to customer'], icon: 'invoice', upload: false },
  };
  /* Delete is offered for uploaded entries that are not posted: a wrong file or a duplicate can simply go. */
  const delBtn = (t) => (t.documentId && t.status !== 'Posted' ? ` <button class="btn btn-ghost btn-sm" data-deltx="${esc(t.id)}" aria-label="Delete upload ${esc(t.source || t.reference || '')}" title="Delete this upload">${icon('trash')}</button>` : '');
  /* How an expense was paid. Blank = not paid yet, so it is owed to the supplier (Accounts payable). Otherwise the money came from that account
     (a bank or cash account, a credit card, or the owner), so nothing is left payable. */
  const PAID_SKIP = ['Turo receivable', 'Accounts receivable', 'Accounts payable', 'Taxes payable', 'HST recoverable', 'Vehicles'];
  const paidOptions = () => data.accounts.filter((a) => !PAID_SKIP.includes(a.name) && ((a.type === 'Asset' && !['Property, plant and equipment', 'Accumulated depreciation', 'Accounts receivable', 'Other non-current asset'].includes(L.subOf(a)) && a.name !== 'Inventory') || a.type === 'Liability' || a.name === "Owner's equity"));
  const isBill = (t) => t.source === 'Manual bill';
  const defaultPaidFrom = (t) => t.paidFrom || '';    // blank until a person chooses: never guess the account
  function paidHtml(t) {
    if (kindOf(t) === 'sale') {   // money in: into a bank account now, or owed by the customer
      const cur = t.paidFrom || '', list = L.bankAccounts(data.accounts).filter((a) => a.type === 'Asset').map((a) => a.name); if (cur && !list.includes(cur)) list.push(cur);
      return `<option value="">Not received yet: keep in Accounts receivable</option>${list.map((n) => `<option value="${esc(n)}" ${n === cur ? 'selected' : ''}>Received into ${esc(n)}</option>`).join('')}<option value="__newbank">+ Add bank account…</option>`;
    }
    const cur = defaultPaidFrom(t), opt = (a) => `<option value="${esc(a.name)}" ${a.name === cur ? 'selected' : ''}>${esc(acctLabel(a))}</option>`;
    const kept = cur && !paidOptions().some((a) => a.name === cur) ? data.accounts.filter((a) => a.name === cur) : [];   // an earlier choice is never dropped
    const banks = [...paidOptions().filter((a) => a.type === 'Asset'), ...kept], other = paidOptions().filter((a) => a.type !== 'Asset');
    return (isBill(t) ? '<option value="">Not paid yet: owed to the supplier (Accounts payable)</option>' : '<option value="">— Select bank account —</option>') + banks.map(opt).join('')
      + (other.length ? `<optgroup label="Credit card, loan or owner">${other.map(opt).join('')}</optgroup>` : '') + '<option value="__newbank">+ Add bank account or credit card…</option>';
  }
  const clearingOf = (t, chosen) => (kindOf(t) !== 'turo' && (chosen !== undefined ? chosen : t.paidFrom) ? (chosen !== undefined ? chosen : t.paidFrom) : CFG[kindOf(t)].clearing);
  const kindOf = (t) => (t.transactionType === 'expense' ? 'expense' : t.transactionType === 'sale' ? 'sale' : 'turo');
  const total = (t, k) => L.r2((t.lineItems || []).filter((x) => x.kind === k).reduce((a, x) => a + L.calculateLine(x).total, 0));
  const spent = (t) => L.r2(total(t, 'expense') + total(t, 'asset'));   // what a receipt or bill cost: expenses plus anything bought as an asset, tax included
  const num = (v) => Number(v) || 0;
  const pill = (st) => `<span class="pill ${st === 'Posted' ? 'ok' : st === 'Rejected' ? 'bad' : 'warn'}">${esc(st)}</span>`;

  /* ---------- Register ---------- */
  function view(kind) {
    const c = CFG[kind];
    const everything = data.transactions.filter((t) => kindOf(t) === kind).slice().sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
    const bulk = kind === 'turo' && window.TuroBulk;                       // bulk upload and bulk actions exist for Turo transactions only
    const list = bulk ? TuroBulk.visible(everything) : everything;
    const rows = list.map((t) => {
      const posted = t.status === 'Posted';
      const act = (t.status === 'Rejected'
        ? `<button class="btn btn-secondary btn-sm" data-restore="${esc(t.id)}">Restore</button>`
        : `<button class="btn btn-secondary btn-sm" data-review="${esc(t.id)}">${posted ? 'Edit' : 'Review'}</button>`) + delBtn(t);
      const settled = t.settledBy ? ' <span class="pill ok">Matched</span>' : (t.paid || (posted && t.paidFrom)) ? ' <span class="pill ok">Paid</span>' : '';
      const payBtn = posted && kind !== 'turo' && !t.paidFrom && !t.settledBy ? (t.paid ? ` <button class="btn btn-secondary btn-sm" data-undopay="${esc(t.id)}">Undo payment</button>` : ` <button class="btn btn-secondary btn-sm" data-pay="${esc(t.id)}">${kind === 'sale' ? 'Record receipt' : 'Record payment'}</button>`) : '';
      const cells = kind === 'sale'
        ? `<td class="num">${posted ? money(t.net) : (total(t, 'income') ? money(total(t, 'income')) : '—')}</td>`
        : kind === 'turo'
        ? (posted || !t.tripTotal
          ? `<td class="num">${posted ? money(t.revenue) : '—'}</td><td class="num">${posted ? money(t.fees) : '—'}</td><td class="num">${posted ? money(t.net) : '—'}</td>`
          : `<td class="num">${money(t.tripTotal)}</td><td class="num">${money(t.fees || 0)}</td><td class="num">${money(t.hostEarnings || L.r2(t.tripTotal - (t.fees || 0) - (t.feeTax || 0)))}</td>`)
        : `<td class="num">${spent(t) ? money(spent(t)) : '—'}</td>`;
      return `<tr>${bulk ? TuroBulk.rowCell(t) : ''}<td>${esc(t.date)}</td><td>${esc(t.reference || '')}</td><td class="desc-cell" title="${esc(t.desc || '')}">${esc(t.desc || '')}</td><td>${esc(kind === 'sale' ? (t.customerName || '—') : (t.source || '—'))}</td>${cells}<td>${pill(t.status)}${settled}</td><td class="actions-cell">${act}${payBtn}</td></tr>`;
    }).join('');
    const head = kind === 'sale' ? '<th class="num">Amount</th>' : kind === 'turo' ? '<th class="num">Revenue</th><th class="num">Fees / costs</th><th class="num">Net</th>' : '<th class="num">Expense amount</th>';
    const files = upStaged[kind].map((f, i) => `<li><span class="fname">${esc(f.name)}</span><button class="btn-ghost" data-upunstage="${i}" data-kind="${kind}" aria-label="Remove ${esc(f.name)}">${icon('x')}</button></li>`).join('');
    return `
    <div class="pagehead"><div><h1>${c.title}</h1><p class="sub-t">${c.sub}</p></div>
      ${kind === 'sale' ? `<button class="btn btn-primary" data-crud-add="saleentry">${icon('plus')}New sales transaction</button>` : `<button class="btn btn-primary" data-action="add-tx" data-kind="${kind}">${icon('plus')}${kind === 'turo' ? 'Add transaction' : 'New expense transaction'}</button>`}</div>
    ${!c.upload ? '' : bulk ? TuroBulk.panel() : `<section class="panel" aria-labelledby="h-up"><h2 id="h-up">${c.upTitle}</h2>
      <p class="sub-t" style="margin:-6px 0 12px">${c.upHelp}</p>
      <label class="drop compact" for="upInput-${kind}">${icon('upload')}<strong>${c.pick}</strong><span class="note">You can select several files at once</span>
        <input id="upInput-${kind}" data-kind="${kind}" type="file" class="sr" multiple accept=".pdf,.jpg,.jpeg,.png,.webp"></label>
      ${upStaged[kind].length ? `<ul class="filelist" aria-label="Files ready to upload">${files}</ul>` : ''}
      <div class="actions" style="margin-top:12px"><button class="btn btn-primary" data-action="up-upload" data-kind="${kind}" ${upStaged[kind].length ? '' : 'disabled'}>Upload for review</button></div>
    </section>`}
    <section class="panel" style="margin-top:14px" aria-labelledby="h-reg"><h2 id="h-reg">${kind === 'turo' ? 'Register' : kind === 'sale' ? 'Sales register' : 'Expense receipt register'}</h2>
      ${bulk ? TuroBulk.beforeTable(everything, list) : ''}
      ${rows ? `<div class="tablewrap"><table><thead><tr>${bulk ? TuroBulk.headCell(list) : ''}<th>Date</th><th>Reference</th><th>Description</th><th>${kind === 'sale' ? 'Customer' : 'Source'}</th>${head}<th>Status</th><th><span class="sr">Action</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
             : (bulk && everything.length ? `<div class="empty">${icon(c.icon)}<h3>Nothing matches this filter</h3><p>Choose another status above.</p></div>` : `<div class="empty">${icon(c.icon)}<h3>${c.empty}</h3><p>${c.emptyHelp}</p></div>`)}
    </section>`;
  }

  /* ---------- Review dialog ---------- */
  const accountsFor = (kind) => data.accounts.filter((a) => a.type === L.KIND_TYPE[kind]);
  const codesFor = (kind) => data.taxCodes.filter((c) => c.active !== false && (c.appliesTo || []).includes(L.KIND_TYPE[kind]));
  const opts = (arr, sel) => arr.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');

  /* A line moved to another account: its type follows the account, and its tax code is kept when it applies to that type. */
  function withAccount(x, a) {
    if (!a) return x;
    const kind = L.kindOfAccount(a) || x.kind, keep = codesFor(kind).some((c) => c.code === x.taxCode);
    return { ...x, account: a.name, kind, ...(keep ? {} : { taxCode: 'NO-TAX', taxMode: 'none' }) };
  }
  function lineRow(x = {}) {
    const kind = x.kind || 'income', accs = accountsFor(kind), codes = codesFor(kind), pick = kind === 'asset' || kind === 'liability';   // no safe default for these: the first one is the bank account
    const acc = accs.some((a) => a.name === x.account) ? x.account : pick ? '' : (accs[0] && accs[0].name) || '';
    const groups = L.sideKinds(kind).map((k) => [L.KIND_TYPE[k], accountsFor(k)]).filter(([, l]) => l.length);
    const code = x.taxCode && codes.some((c) => c.code === x.taxCode) ? x.taxCode : 'NO-TAX';
    return `<tr class="li">
      <td><input class="li-name" aria-label="Line item" value="${esc(x.name || '')}" placeholder="${feats().turo ? 'e.g. Trip earnings' : 'What it was for'}"></td>
      <td><select class="li-kind" aria-label="Type">${opts(KINDS, kind)}</select></td>
      <td><select class="li-account" aria-label="Account">${acc ? '' : '<option value="">Choose account…</option>'}${groups.map(([g, l]) => `<optgroup label="${esc(g)}">${opts(l.map((a) => [a.name, acctLabel(a)]), acc)}</optgroup>`).join('')}<option value="__new">+ Add new account…</option></select></td>
      <td><input class="li-amount num-in" aria-label="Amount" type="number" min="0" step="0.01" value="${x.amount ?? ''}"></td>
      <td><select class="li-code" aria-label="Tax code">${opts(codes.map((c) => [c.code, c.code]), code)}</select></td>
      <td><select class="li-mode" aria-label="Tax treatment">${opts(MODES, x.taxMode || 'none')}</select></td>
      <td class="num li-tax">—</td><td class="num li-total">—</td>
      <td><button type="button" class="btn-ghost" data-rmline aria-label="Remove line">${icon('trash')}</button></td></tr>`;
  }
  /* Create an account without leaving the review: a small dialog on top, then the new account is selected on that line. */
  /* Dropdowns linked to your records (vehicles, customers, suppliers); the current value is kept even if it is no longer listed. */
  const LINKED = { 'f-veh': { coll: 'vehicles', none: 'No vehicle', hide: ['Inactive', 'Sold'] }, 'f-customer': { coll: 'customers', none: 'Select customer', hide: ['Inactive'] }, 'f-supplier': { coll: 'suppliers', none: 'Select supplier', hide: ['Inactive'] } };
  const LABEL = { vehicles: 'vehicle', customers: 'customer', suppliers: 'supplier' };
  function linkedOptions(id, cur) {
    const L0 = LINKED[id], list = data[L0.coll].filter((x) => !L0.hide.includes(x.status) || x.name === cur).map((x) => x.name);
    if (cur && !list.includes(cur)) list.unshift(cur);
    return `<option value="">— ${L0.none} —</option>${list.map((n) => `<option value="${esc(n)}" ${n === cur ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option value="__newlinked">+ Add new ${LABEL[L0.coll]}…</option>`;
  }
  function addAccountInline(kind, done, opts = {}) {
    let type = L.KIND_TYPE[kind], codes = usesCodes(), code = codes ? L.nextAccountCode(data.accounts, type) : '';
    const kinds = opts.all ? L.ACCOUNT_KINDS : opts.types ? L.ACCOUNT_KINDS.filter(([g]) => opts.types.includes(g)) : opts.chooser ? L.ACCOUNT_KINDS.filter(([g]) => g === 'Asset' || g === 'Liability') : L.ACCOUNT_KINDS.filter(([g]) => g === type);
    const m = document.createElement('dialog'); m.className = 'dlg dlg-sm'; m.setAttribute('aria-labelledby', 'na-title');
    m.innerHTML = `<form method="dialog" class="dlg-body" novalidate><div class="dlg-head"><h2 id="na-title">${opts.all || opts.types ? 'New account' : opts.chooser ? 'New account to pay from' : `New ${esc(type.toLowerCase())} account`}</h2><button type="button" class="btn-ghost" data-na-cancel aria-label="Close">${icon('x')}</button></div>
      <div class="field full" style="margin-bottom:10px"><label for="na-kind">Account type</label><select id="na-kind">${kinds.map(([g, l]) => `<optgroup label="${esc(g)}">${l.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</optgroup>`).join('')}</select></div>
      <p class="note" style="margin-bottom:10px" id="na-note">Added to your chart of accounts as type <b>${esc(type)}</b>.</p>
      <div class="fieldgrid">${codes ? `<div class="field"><label for="na-code">Account code (optional)</label><input id="na-code" value="${esc(code)}"></div>` : ''}
      <div class="field ${codes ? '' : 'full'}"><label for="na-name">Account name</label><input id="na-name" autocomplete="off"></div></div>
      <p class="err" id="na-err" role="alert" hidden></p>
      <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-na-cancel>Cancel</button><button type="button" class="btn btn-primary" data-na-save>Add account</button></div></form>`;
    document.body.appendChild(m); m.showModal(); m.querySelector('#na-name').focus();
    let saved = null;
    const kindSel = m.querySelector('#na-kind'), note = () => { m.querySelector('#na-note').innerHTML = `Added to your chart of accounts under <b>${esc(kindSel.selectedOptions[0].textContent)}</b>.`; };
    const pick = () => { type = L.typeOfSub(kindSel.value) || type; note(); const ci = m.querySelector('#na-code'); if (ci) ci.value = L.nextAccountCode(data.accounts, type); };
    if (opts.types) kindSel.value = L.ACCOUNT_KINDS.find(([g]) => g === type)[1][0][0];   // start on the line's own type
    kindSel.addEventListener('change', pick); pick();
    const save = () => {
      const c = codes ? m.querySelector('#na-code').value.trim() : '', n = m.querySelector('#na-name').value.trim(), e = m.querySelector('#na-err');
      const bad = !n ? 'Enter an account name.' : c && data.accounts.some((a) => String(a.code) === c) ? 'That account code already exists.' : data.accounts.some((a) => a.name.toLowerCase() === n.toLowerCase()) ? 'That account name already exists.' : '';
      if (bad) { e.textContent = bad; e.hidden = false; return; }
      saved = { id: uid(), code: c, name: n, type, subtype: kindSel.value }; data.accounts.push(saved); store.save(data); m.close();
    };
    m.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-na-cancel')) m.close(); else if (b.hasAttribute('data-na-save')) save(); });
    m.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); save(); } });
    m.addEventListener('close', () => { m.remove(); done(saved); });
  }
  function readLines(dlg) {
    return [...dlg.querySelectorAll('tr.li')].map((tr) => {
      const code = data.taxCodes.find((c) => c.code === tr.querySelector('.li-code').value) || { rate: 0 };
      return { name: tr.querySelector('.li-name').value, kind: tr.querySelector('.li-kind').value, account: tr.querySelector('.li-account').value,
        amount: tr.querySelector('.li-amount').value === '' ? 0 : Number(tr.querySelector('.li-amount').value), taxCode: code.code || 'NO-TAX', taxMode: tr.querySelector('.li-mode').value, rate: code.rate };
    });
  }
  const readTuro = (dlg) => (dlg.querySelector('[data-turo]') ? Object.fromEntries(TURO_FIELDS.map(([k]) => [k, num(dlg.querySelector(`[data-turo="${k}"]`).value)])) : {});

  function refresh(dlg) {
    const lines = readLines(dlg).map(L.calculateLine);
    dlg.querySelectorAll('tr.li').forEach((tr, i) => { tr.querySelector('.li-tax').textContent = money(lines[i].tax); tr.querySelector('.li-total').textContent = money(lines[i].total); });
    const s = L.summarize(lines);
    dlg.querySelector('#sum').innerHTML = [['Income (incl. tax)', s.income], ['Expenses (incl. tax)', s.expense], ['Assets (incl. tax)', s.asset], ['Liabilities (incl. tax)', s.liability],
      ['Input tax', s.taxIn], ['Output tax', s.taxOut]].map(([l, v]) => `<div><span>${l}</span><b>${money(v)}</b></div>`).join('')
      + `<div class="sum-total"><span>${kindOf(current) === 'sale' && dlg.querySelector('#f-paid').value ? 'Received into ' + esc(dlg.querySelector('#f-paid').value) : (kindOf(current) === 'expense' && dlg.querySelector('#f-paid') && dlg.querySelector('#f-paid').value) ? 'Paid from ' + esc(dlg.querySelector('#f-paid').value) : (kindOf(current) === 'expense' && !isBill(current) && dlg.querySelector('#f-paid')) ? 'Paid from: not chosen yet' : CFG[kindOf(current)].due[s.clearing >= 0 ? 0 : 1]}</span><b>${money(Math.abs(s.clearing))}</b></div>`;
    const warn = L.turoChecks(readTuro(dlg));
    dlg.querySelector('#checks').innerHTML = warn.map((w) => `<div class="callout">${icon('alert')} ${esc(w)}</div>`).join('');
    const prev = dlg.querySelector('#journal');
    try {
      const { journal } = L.buildJournal(dlg.querySelector('#f-ref').value || '—', '', '', readLines(dlg), data.taxCodes, (kindOf(current) === 'expense' && !isBill(current) && dlg.querySelector('#f-paid') && !dlg.querySelector('#f-paid').value) ? '(choose Paid from)' : clearingOf(current, dlg.querySelector('#f-paid') ? dlg.querySelector('#f-paid').value : undefined));
      prev.innerHTML = `<table><thead><tr><th>Account</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>${journal.lines.map((l) => `<tr><td>${esc(l.account)}</td><td class="num">${l.debit ? money(l.debit) : ''}</td><td class="num">${l.credit ? money(l.credit) : ''}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td><td class="num">${money(journal.debit)}</td><td class="num">${money(journal.credit)}</td></tr></tfoot></table><p class="note ok">${icon('check')} Balanced</p>`;
    } catch (e) { prev.innerHTML = `<p class="note">${esc(e.message)}</p>`; }
  }

  /* The invoice or bill a transaction was made from. Its row follows whatever is changed on the transaction. */
  const docOf = (t) => data.invoices.find((x) => x.transactionId === t.id) || data.bills.find((x) => x.transactionId === t.id);
  function syncDoc(t, dueDate) {
    const doc = docOf(t); if (!doc) return;
    const sale = kindOf(t) === 'sale';
    Object.assign(doc, { date: t.date, reference: t.reference || doc.reference, party: (sale ? t.customerName : t.supplier) || doc.party, description: t.desc || doc.description, amount: sale ? total(t, 'income') : spent(t), ...(dueDate === undefined ? {} : { dueDate }) });
    if (sale && /^Invoice /.test(t.source || '')) t.source = 'Invoice ' + doc.reference;
  }
  const dueOf = (d) => (d.querySelector('#f-due') ? d.querySelector('#f-due').value : undefined);
  function dialog(t) {
    const kind = kindOf(t), isT = kind === 'turo';
    const lines = (t.lineItems && t.lineItems.length) ? t.lineItems : (isT && L.linesFromTuro(t).length ? L.linesFromTuro(t) : [isT ? {} : { kind: kind === 'sale' ? 'income' : 'expense' }]);
    const d = document.createElement('dialog'); d.className = 'dlg'; d.setAttribute('aria-labelledby', 'dlg-title');
    const posted = t.status === 'Posted';
    d.innerHTML = `<form method="dialog" class="dlg-body" novalidate>
      <div class="dlg-head"><h2 id="dlg-title">${currentNew ? (isT ? 'Add Turo trip' : kind === 'sale' ? 'New sales transaction' : 'New expense transaction') : posted ? `Edit posted ${isT ? 'transaction' : kind === 'sale' ? 'sale' : 'expense'}` : (isT ? 'Review transaction' : kind === 'sale' ? 'Review sale' : 'Review expense')}</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      ${t.settledBy ? `<div class="callout">${icon('alert')} This transaction is matched to a bank transaction. Unmatch it on Bank Transactions before changing amounts.</div>` : ''}
      ${t.paid ? `<div class="callout">${icon('alert')} This transaction has a recorded payment. Undo the payment before changing amounts.</div>` : ''}
      ${t.readStatus && !(t.lineItems || []).some((x) => Number(x.amount) > 0) ? `<div class="callout" style="margin-bottom:10px" role="status">${icon('alert')} ${esc(t.readStatus)}${t.readText ? `<details style="margin-top:6px"><summary>Text the reader saw</summary><p class="note" style="margin-top:6px;word-break:break-word">${esc(t.readText)}</p></details>` : ''}</div>` : ''}
      ${t.source ? `<p class="note" style="margin-bottom:10px">Source file: <b>${esc(t.source)}</b>. This record stays until you post or reject it.</p>` : ''}
      <div class="fieldgrid">
        <div class="field"><label for="f-ref">${isT ? 'Reservation / reference' : 'Reference'}</label><input id="f-ref" value="${esc(t.reference || '')}"></div>
        <div class="field"><label for="f-date">Transaction date</label><input id="f-date" type="date" value="${esc(t.date || today())}"></div>
        <div class="field full"><label for="f-desc">Description</label><input id="f-desc" value="${esc(t.desc || '')}"></div>
        <div class="field" ${feats().vehicles || t.vehicle ? '' : 'hidden'}><label for="f-veh">Vehicle</label><select id="f-veh">${linkedOptions('f-veh', t.vehicle)}</select></div>
        ${isT ? `<div class="field"><label for="f-guest">Guest</label><input id="f-guest" value="${esc(t.guest || '')}"></div>` : kind === 'sale' ? `<div class="field"><label for="f-customer">Customer</label><select id="f-customer">${linkedOptions('f-customer', t.customerName)}</select></div>` : `<div class="field"><label for="f-supplier">Supplier</label><select id="f-supplier">${linkedOptions('f-supplier', t.supplier)}</select></div>`}
        ${docOf(t) ? `<div class="field full"><label for="f-due">Due date</label><input id="f-due" type="date" value="${esc(docOf(t).dueDate || '')}"></div>` : ''}
        ${kind === 'expense' ? `<div class="field full"><label for="f-paid">${isBill(t) ? 'Paid from' : 'Paid from (bank account)'}</label><select id="f-paid">${paidHtml(t)}</select><div class="note" style="margin-top:4px">${isBill(t) ? 'Leave on "Not paid yet" for a bill you will pay later; otherwise pick where the money came from.' : 'This receipt is already paid, so choose the bank account (or card) it came out of. It does not go to Accounts payable.'}</div></div>` : kind === 'sale' ? `<div class="field full"><label for="f-paid">Payment from customer</label><select id="f-paid">${paidHtml(t)}</select><div class="note" style="margin-top:4px">Choose a bank account only if the full amount was received on the transaction date. Otherwise leave it as not received, and use Record receipt when the customer pays.</div></div>` : ''}
      </div>
      ${isT ? `<details class="turo" open><summary>Turo invoice details <span class="note">optional, used to cross-check the lines</span></summary>
        <div class="fieldgrid">${TURO_FIELDS.map(([k, l]) => `<div class="field"><label for="turo-${k}">${l}</label><input id="turo-${k}" data-turo="${k}" type="number" min="0" step="0.01" value="${t[k] ?? ''}"></div>`).join('')}</div>
        <div id="checks" aria-live="polite"></div>
        <button type="button" class="btn btn-secondary btn-sm" data-apply-turo>Build line items from these figures</button>
      </details>` : '<div id="checks"></div>'}
      <h3 class="dlg-h3">Line items</h3>
      <div class="tablewrap"><table class="lines"><thead><tr><th>Line item</th><th>Type</th><th>Account</th><th class="num">Amount</th><th>Tax code</th><th>Tax treatment</th><th class="num">Tax</th><th class="num">Total</th><th><span class="sr">Remove</span></th></tr></thead><tbody id="rows">${lines.map(lineRow).join('')}</tbody></table></div>
      <button type="button" class="btn btn-secondary btn-sm" data-addline style="margin-top:8px">${icon('plus')}Add line item</button>
      <div class="two-sum"><div><h3 class="dlg-h3">Summary</h3><div id="sum" class="sum"></div></div><div><h3 class="dlg-h3">Journal preview</h3><div id="journal" class="tablewrap"></div></div></div>
      <p id="err" class="err" role="alert" hidden></p>
      <div class="dlg-foot">${!posted && !currentNew ? '<button type="button" class="btn btn-danger" data-reject>Reject</button>' : ''}<span class="grow"></span>
        <button type="button" class="btn btn-secondary" data-close>Cancel</button>
        ${posted ? '' : '<button type="button" class="btn btn-secondary" data-save>Save draft</button>'}
        <button type="button" class="btn btn-primary" data-post>${posted ? 'Save changes' : 'Post to ledger'}</button></div></form>`;
    return d;
  }

  function collect(d) {
    const t = current, turo = readTuro(d);
    Object.assign(t, { reference: d.querySelector('#f-ref').value.trim(), date: d.querySelector('#f-date').value, desc: d.querySelector('#f-desc').value.trim(),
      vehicle: d.querySelector('#f-veh').value.trim(), guest: d.querySelector('#f-guest') ? d.querySelector('#f-guest').value.trim() : t.guest, supplier: d.querySelector('#f-supplier') ? d.querySelector('#f-supplier').value.trim() : t.supplier,
      paidFrom: d.querySelector('#f-paid') ? d.querySelector('#f-paid').value : t.paidFrom,
      customerName: d.querySelector('#f-customer') ? d.querySelector('#f-customer').value.trim() : t.customerName }, turo);
    return readLines(d);
  }
  function fail(d, msg) { const e = d.querySelector('#err'); e.textContent = msg; e.hidden = false; e.scrollIntoView({ block: 'nearest' }); }
  function finish(d, msg) { d.close(); d.remove(); current = null; store.save(data); route(); toast(msg); }

  function openReview(t, isNew) {
    current = t; currentNew = !!isNew;
    const d = dialog(t); document.body.appendChild(d); refresh(d); d.showModal();
    d.addEventListener('close', () => d.remove());
    d.addEventListener('input', () => refresh(d));
    d.addEventListener('focusin', (e) => { if (e.target.classList && e.target.classList.contains('li-account') && e.target.value !== '__new') e.target.dataset.prev = e.target.value; });
    d.addEventListener('focusin', (e) => { if (e.target.id === 'f-paid' && e.target.value !== '__newbank') e.target.dataset.prev = e.target.value; });
    d.addEventListener('focusin', (e) => { if (LINKED[e.target.id] && e.target.value !== '__newlinked') e.target.dataset.prev = e.target.value; });
    d.addEventListener('change', (e) => {
      if (e.target.id === 'f-paid' && e.target.value === '__newbank') {
        const sel = e.target, prev = sel.dataset.prev || '';
        addAccountInline('asset', (acc) => { const paidFrom = acc ? acc.name : prev; sel.innerHTML = paidHtml({ ...current, paidFrom }); sel.value = paidFrom; sel.dataset.prev = paidFrom; refresh(d); sel.focus(); }, kindOf(current) === 'sale' ? { types: ['Asset'] } : { chooser: true });
        return;
      }
      if (LINKED[e.target.id] && e.target.value === '__newlinked') {
        const sel = e.target, id = sel.id, prev = sel.dataset.prev || ''; sel.value = prev;
        window.Crud.openFor(LINKED[id].coll, null, null, (v) => { sel.innerHTML = linkedOptions(id, v.name); sel.value = v.name; sel.dataset.prev = v.name; sel.focus(); });
        return;
      }
      const tr = e.target.closest('tr.li');
      if (tr && e.target.classList.contains('li-kind')) { const x = readLines(d)[[...d.querySelectorAll('tr.li')].indexOf(tr)]; tr.outerHTML = lineRow({ ...x, kind: e.target.value, account: '', taxCode: 'NO-TAX' }); }
      if (tr && e.target.classList.contains('li-account') && e.target.value === '__new') {
        const sel = e.target, prev = sel.dataset.prev || '', kind = tr.querySelector('.li-kind').value;
        addAccountInline(kind, (acc) => {
          const x = readLines(d)[[...d.querySelectorAll('tr.li')].indexOf(tr)];
          const row = d.querySelectorAll('tr.li')[[...d.querySelectorAll('tr.li')].indexOf(tr)]; if (!row) return;
          row.outerHTML = lineRow(withAccount({ ...x, account: prev }, acc));
          refresh(d); const r2 = [...d.querySelectorAll('tr.li .li-account')].find((el) => el.value === (acc ? acc.name : prev)); if (r2) r2.focus();
        }, { types: L.sideKinds(kind).map((k) => L.KIND_TYPE[k]) });
        return;
      }
      if (tr && e.target.classList.contains('li-account')) {   // the line's type follows the account chosen
        const i = [...d.querySelectorAll('tr.li')].indexOf(tr), x = readLines(d)[i], a = data.accounts.find((k) => k.name === e.target.value);
        if (a && L.kindOfAccount(a) !== x.kind) { tr.outerHTML = lineRow(withAccount(x, a)); refresh(d); d.querySelectorAll('tr.li')[i].querySelector('.li-account').focus(); return; }
      }
      if (tr && e.target.classList.contains('li-code')) { const c = data.taxCodes.find((k) => k.code === e.target.value); if (c) tr.querySelector('.li-mode').value = c.treatment || 'none'; }
      refresh(d);
    });
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-close')) { d.close(); }
      else if (b.hasAttribute('data-addline')) { d.querySelector('#rows').insertAdjacentHTML('beforeend', lineRow({ kind: 'expense' })); refresh(d); d.querySelector('#rows tr:last-child .li-name').focus(); }
      else if (b.hasAttribute('data-rmline')) { b.closest('tr').remove(); refresh(d); }
      else if (b.hasAttribute('data-apply-turo')) { d.querySelector('#rows').innerHTML = (L.linesFromTuro(readTuro(d)).length ? L.linesFromTuro(readTuro(d)) : [{}]).map(lineRow).join(''); refresh(d); }
      else if (b.hasAttribute('data-reject')) { t.status = 'Rejected'; finish(d, 'Transaction rejected'); }
      else if (b.hasAttribute('data-save')) {
        collect(d); t.lineItems = readLines(d);
        if (!t.reference) return fail(d, 'Enter a reference to save.');
        syncDoc(t, dueOf(d));
        if (isNew) { t.status = 'Pending review'; data.transactions.push(t); }
        finish(d, 'Draft saved');
      } else if (b.hasAttribute('data-post')) post(d, t, isNew);
    });
  }

  /* Rules every posting must pass (one receipt or many). Returns a message, or null when fine. */
  function validate(t) {
    if (t.settledBy) return 'This transaction is matched to a bank transaction. Unmatch it first to change amounts.';
    if (t.paid) return 'This transaction has a recorded payment. Undo the payment first to change amounts.';
    if (kindOf(t) === 'expense' && !isBill(t) && !t.paidFrom) return 'Choose the bank account this was paid from (Paid from).';
    if (kindOf(t) === 'expense' && t.paidFrom && !data.accounts.some((a) => a.name === t.paidFrom)) return 'The account chosen in Paid from no longer exists. Choose another.';
    if (kindOf(t) === 'sale' && t.paidFrom && !data.accounts.some((a) => a.name === t.paidFrom)) return 'The account chosen in Payment from customer no longer exists. Choose another.';
    if (!t.reference) return 'Enter a reference before posting.';
    if (!t.date) return 'Choose a transaction date.';
    const prior = t._postedRef ? data.journals.find((j) => j.ref === t._postedRef) : undefined;
    const clash = data.journals.find((j) => j.ref === t.reference);
    if (clash && clash !== prior) return 'A journal entry already exists for this reference. Duplicate posting is blocked.';
    return null;
  }
  /* Build the journal from `raw` lines and book it. Returns true when it replaced an earlier journal. Throws if the journal is invalid. */
  function commit(t, raw, isNew) {
    const prior = t._postedRef ? data.journals.find((j) => j.ref === t._postedRef) : undefined;
    const out = L.buildJournal(t.reference, t.date, t.desc, raw, data.taxCodes, clearingOf(t));
    const { journal, lines, summary: s } = out;
    journal.source = { turo: 'Turo trip', expense: 'Expense', sale: 'Sale' }[kindOf(t)];
    Object.assign(t, { lineItems: lines.map(({ base, tax, total, ...x }) => x), status: 'Posted', transactionType: kindOf(t), type: kindOf(t) === 'expense' ? 'Expense' : kindOf(t) === 'sale' ? 'Sale' : (t.type === 'Upload' ? 'Turo trip' : (t.type || 'Turo trip')),
      revenue: L.r2(lines.filter((x) => x.kind === 'income').reduce((a, x) => a + x.base, 0)), fees: L.r2(lines.filter((x) => x.kind === 'expense').reduce((a, x) => a + x.base, 0)),
      tax: L.r2(s.taxIn + s.taxOut), net: s.clearing, _postedRef: t.reference });
    if (prior) { logJournal(prior, journal); data.journals[data.journals.indexOf(prior)] = journal; } else data.journals.push(journal);
    if (t.vehicle && !data.vehicles.some((v) => v.name === t.vehicle)) data.vehicles.push({ name: t.vehicle, year: '', status: 'Active' });
    if (isNew) data.transactions.push(t);
    return !!prior;
  }
  function post(d, t, isNew) {
    const was = structuredClone(t), undo = () => { Object.keys(t).forEach((k) => delete t[k]); Object.assign(t, was); };   // a refused save leaves the record as it was
    const raw = collect(d);
    const err = validate(t); if (err) { undo(); return fail(d, err); }
    let replaced; try { replaced = commit(t, raw, isNew); } catch (e) { undo(); return fail(d, e.message); }
    syncDoc(t, dueOf(d));
    finish(d, replaced ? 'Changes saved. The journal was updated, not duplicated.' : 'Posted to the general ledger');
  }
  window.TB_TX = { validate, commit };

  /* ---------- Hooks into the app router/events ---------- */
  window.addAccountInline = addAccountInline;
  window.openReviewById = (id) => { const t = data.transactions.find((x) => x.id === id); if (t) openReview(t, false); };
  window.openNewTransaction = (kind) => openReview({ id: uid(), date: today(), reference: '', desc: '', type: kind === 'expense' ? 'Expense' : 'Turo trip', transactionType: kind === 'expense' ? 'expense' : kind === 'sale' ? 'sale' : 'turo', status: 'Pending review', revenue: 0, fees: 0 }, true);
  /* Bills & Expenses → Expenses: every expense in one list (the receipts page above is where files are uploaded). */
  function expenseList() {
    const all = data.transactions.filter((t) => kindOf(t) === 'expense').slice().sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
    const amt = spent;
    const live = all.filter((t) => t.status !== 'Rejected'), posted = all.filter((t) => t.status === 'Posted'), month = today().slice(0, 7), year = today().slice(0, 4);
    const sum = (rows) => L.r2(rows.reduce((a, t) => a + amt(t), 0));
    const rows = all.map((t) => {
      const accts = [...new Set((t.lineItems || []).filter((x) => x.kind === 'expense' || x.kind === 'asset').map((x) => x.account).filter(Boolean))].join(', ');
      let act = t.status === 'Rejected' ? `<button class="btn btn-secondary btn-sm" data-restore="${esc(t.id)}">Restore</button>` : `<button class="btn btn-secondary btn-sm" data-review="${esc(t.id)}">${t.status === 'Posted' ? 'Edit' : 'Review'}</button>`;
      act += delBtn(t);
      return `<tr><td>${esc(t.date)}</td><td>${esc(t.supplier || '—')}</td><td class="desc-cell" title="${esc(t.desc || '')}">${esc(t.desc || '')}</td><td>${esc(accts || '—')}</td><td class="num">${amt(t) ? money(amt(t)) : '—'}</td><td>${pill(t.status)}${t.paid || (t.status === 'Posted' && t.paidFrom) ? ' <span class="pill ok">Paid</span>' : ''}</td><td>${act}</td></tr>`;
    }).join('');
    return `<div class="pagehead"><div><h1>Expenses</h1><p class="sub-t">Every expense receipt you have added, pending and posted.</p></div>
      <div class="actions"><a class="btn btn-secondary" href="#/expenses">${icon('upload')}Upload receipts</a><button class="btn btn-primary" data-action="add-tx" data-kind="expense">${icon('plus')}Add expense</button></div></div>
      <div class="grid stats" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <div class="panel stat"><div class="label">This month (posted)</div><div class="value">${money(sum(posted.filter((t) => t.date.slice(0, 7) === month)))}</div></div>
        <div class="panel stat"><div class="label">Year to date (posted)</div><div class="value">${money(sum(posted.filter((t) => t.date.slice(0, 4) === year)))}</div></div>
        <div class="panel stat"><div class="label">Pending review</div><div class="value">${live.filter((t) => t.status === 'Pending review').length}</div></div></div>
      <section class="panel" style="margin-top:14px" aria-labelledby="h-exp"><h2 id="h-exp">All expenses</h2>
        ${rows ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Supplier</th><th>Description</th><th>Account</th><th class="num">Total</th><th>Status</th><th><span class="sr">Action</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
               : `<div class="empty">${icon('bill')}<h3>No expenses yet</h3><p>Upload a receipt or add an expense by hand.</p></div>`}</section>`;
  }
  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { expenselist: expenseList });
  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { transactions: () => view('turo'), expenses: () => view('expense'), salestransactions: () => view('sale') });
  async function upload(btn) {
    const kind = btn.dataset.kind, files = upStaged[kind]; if (!files.length || btn.disabled) return;
    btn.disabled = true; btn.textContent = 'Reading receipts…';
    const results = [];
    for (const [i, f] of files.entries()) {
      if (kind === 'expense' && files.length > 1) btn.textContent = `Reading ${i + 1} of ${files.length}…`;
      const doc = registerUpload(f, kind); if (!doc) { results.push('posted'); continue; }
      if (kind === 'expense') results.push(await readExpenseReceipt(f, doc));
      else results.push(await readTuroReceipt(f, doc));
    }
    upStaged[kind] = []; store.save(data); route();
    toast(receiptToast(results));
  }

  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    change(e) {
      if (!e.target.id || !e.target.id.startsWith('upInput-')) return;
      const kind = e.target.dataset.kind;
      const ok = [...e.target.files].filter((f) => UP_ACCEPT.includes(extOf(f.name))), skipped = e.target.files.length - ok.length;
      upStaged[kind] = upStaged[kind].concat(ok); route(); if (skipped) toast(`${skipped} file${skipped > 1 ? 's' : ''} skipped: use PDF, JPG, PNG or WEBP`);
    },
    click(e) {
      const q = (s) => e.target.closest(s);
      if (q('[data-upunstage]')) { const b = q('[data-upunstage]'); upStaged[b.dataset.kind].splice(+b.dataset.upunstage, 1); route(); }
      if (q('[data-action="up-upload"]')) upload(q('[data-action="up-upload"]'));
      if (q('[data-review]')) { const t = data.transactions.find((x) => x.id === q('[data-review]').dataset.review); if (t) openReview(t, false); }
      if (q('[data-deltx]')) { const t = data.transactions.find((x) => x.id === q('[data-deltx]').dataset.deltx), d = t && data.documents.find((x) => x.id === t.documentId); if (t && confirm(`Delete this upload (${t.source || t.reference}) and its pending entry? This cannot be undone.`)) { if (d) removeUpload(d); else data.transactions = data.transactions.filter((x) => x !== t); store.save(data); route(); toast('Upload deleted'); } }
      if (q('[data-restore]')) { const t = data.transactions.find((x) => x.id === q('[data-restore]').dataset.restore); if (t) { t.status = 'Pending review'; store.save(data); route(); toast('Moved back to pending review'); } }
    },
  });
})();
