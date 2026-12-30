'use strict';
/* ---------- Data (starts empty; filled by the user's uploads and entries) ---------- */
const today = () => new Date().toLocaleDateString('en-CA');
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
function downloadCSV(name, rows) {
  const csv = rows.map((r) => r.map((x) => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(',')).join('\n');
  const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); el.download = name; el.click(); URL.revokeObjectURL(el.href);
}
const SEED = { transactions: [], documents: [], bank: [], journals: [], vehicles: [], customers: [], suppliers: [], bills: [], invoices: [], salesOrders: [], employees: [], payRuns: [], reconciliations: [], journalLog: [], accounts: Ledger.DEFAULT_ACCOUNTS, taxCodes: Ledger.DEFAULT_TAX_CODES };
/* ---------- Storage adapter ----------
   The whole app talks to `repo` only. Today it is backed by localStorage.
   To go live, replace `repo` with a Supabase-backed object that has the same
   three methods (see docs/supabase.md and config.js). */
const DEFAULT_PROFILE = { businessName: 'Your business', ownerName: '', currency: 'CAD', country: 'Canada' };
const localRepo = {
  load() { try { return JSON.parse(localStorage.getItem('turobook.v2')) || structuredClone(SEED); } catch { return structuredClone(SEED); } },
  save(d) { try { localStorage.setItem('turobook.v2', JSON.stringify(d)); } catch { /* storage unavailable */ } },
  profile() { try { return JSON.parse(localStorage.getItem('turobook.v2.profile')) || DEFAULT_PROFILE; } catch { return DEFAULT_PROFILE; } },
  /* Preview mode: the plan an admin picked for this browser's workspace on the admin console; with none chosen, everything is on so it can be tried. */
  plan() { try { return ((JSON.parse(localStorage.getItem('turobook.admin.biz')) || {}).local || {}).plan || ''; } catch { return ''; } },
  saveProfile(p) { try { localStorage.setItem('turobook.v2.profile', JSON.stringify(p)); } catch { /* storage unavailable */ } },
};
const repo = (window.TUROBOOK_REPO) || localRepo;   // config.js may supply a Supabase repo
const store = repo;
/* Which subscription this account is on. Payroll is a paid add-on: only the Accounting + Payroll plan includes it. */
const PLAN_TOOLS = window.TUROBOOK_PLAN_TOOLS;
const planId = () => PLAN_TOOLS.normalizePlan(window.TUROBOOK_PLAN_ID || (repo.plan && repo.plan()) || 'payroll');   // Supabase mode sets TUROBOOK_PLAN_ID from the subscription table
const hasPayroll = () => PLAN_TOOLS.planHas(planId(), 'payroll');
const PAYROLL_IDS = ['payrolloverview', 'employees', 'payrolltaxes'];
const profile = Object.assign({}, DEFAULT_PROFILE, repo.profile());
let data = Object.assign(structuredClone(SEED), store.load());
/* Optional pages (Turo trips, vehicles) depend on the type of business; see setup.js. */
const feats = () => Setup.features(profile.businessType, data);
window.TB_USES_TURO = () => feats().turo;
data.settings = Object.assign({ showAccountCodes: false }, data.settings);   // workspace preferences
const usesCodes = () => data.settings.showAccountCodes === true;
const acctLabel = (a) => Ledger.accountLabel(a, usesCodes());
/* Records need ids and the accounts the engine posts to must exist (older saved data may predate them). */
data.accounts.forEach((x) => { if (!x.id) x.id = uid(); });
data.taxCodes.forEach((x) => { if (!x.id) x.id = uid(); });
data.vehicles.forEach((x) => { if (!x.id) x.id = uid(); });
Ledger.DEFAULT_ACCOUNTS.filter((d) => Ledger.SYSTEM_ACCOUNTS.includes(d.name) && (d.name !== 'Turo receivable' || feats().turo) && !data.accounts.some((x) => x.name === d.name)).forEach((d) => data.accounts.push({ ...d, id: uid() }));
/* Keep what a journal looked like before every change or removal. Call it with the old journal and the new one (null when removed), before store.save. */
const logJournal = (before, after) => { const e = before || after ? Ledger.journalChange(before, after, new Date().toISOString()) : null; if (e) data.journalLog.push({ id: uid(), ...e }); };
/* Remove a journal by reference, keeping it in the history. */
const dropJournal = (ref) => { const j = data.journals.find((x) => x.ref === ref); if (!j) return; logJournal(j, null); data.journals = data.journals.filter((x) => x !== j); };
const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: profile.currency }).format(n);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (id) => `<svg class="ic" aria-hidden="true"><use href="#i-${id}"/></svg>`;

/* ---------- Navigation (mirrors the MVP's menu) ---------- */
const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dash' },
  { id: 'documents', label: 'Documents & imports', icon: 'upload' },
  { group: 'transactions', label: 'Transactions', icon: 'swap', open: true, items: [
    { id: 'transactions', label: 'Turo Transactions' },
    { id: 'expenses', label: 'Expense Receipt' },
    { id: 'bank', label: 'Bank Transactions' } ] },
  { group: 'bills', label: 'Bills & Expenses', icon: 'bill', items: [
    { id: 'bills', label: 'Bills' }, { id: 'expenselist', label: 'Expenses' }, { id: 'suppliers', label: 'Suppliers' } ] },
  { group: 'sales', label: 'Sales & Invoices', icon: 'invoice', items: [
    { id: 'salesoverview', label: 'Overview' }, { id: 'salestransactions', label: 'Sales Transactions' },
    { id: 'invoices', label: 'Invoices' }, { id: 'salesorders', label: 'Sales Order' } ] },
  { group: 'payroll', label: 'Payroll', icon: 'people', items: [
    { id: 'payrolloverview', label: 'Overview' }, { id: 'employees', label: 'Employees' }, { id: 'payrolltaxes', label: 'Taxes' } ] },
  { id: 'customers', label: 'Customers', icon: 'people' },
  { id: 'vehicles', label: 'Vehicles', icon: 'car' },
  { id: 'accounts', label: 'Chart of accounts', icon: 'list' },
  { id: 'taxcodes', label: 'Tax codes', icon: 'percent' },
  { id: 'ledger', label: 'General ledger', icon: 'ledger' },
  { id: 'reports', label: 'Financial reports', icon: 'chart' },
  { id: 'reconciliation', label: 'Bank reconciliation', icon: 'bank' },
];
const ADMIN = [{ id: 'settings', label: 'Settings', icon: 'gear' }, { id: 'billing', label: 'Billing', icon: 'bill' }, ...(window.TB_ADMIN_NAV || [])];   // admin.js adds the Admin page for admins
const TITLES = {};
const link = (i, sub) => { TITLES[i.id] = i.label; return `<a href="#/${i.id}" data-id="${i.id}">${sub ? '' : icon(i.icon)}<span>${i.label}</span>${i.badge ? `<span class="pill nav-badge">${i.badge}</span>` : ''}</a>`; };
PAYROLL_IDS.forEach((id) => { TITLES[id] = { payrolloverview: 'Payroll', employees: 'Employees', payrolltaxes: 'Payroll taxes' }[id]; });
function renderNav() {
  const f = feats(), shown = NAV.filter((n) => n.id !== 'vehicles' || f.vehicles).map((n) => (n.group === 'transactions' && !f.turo ? { ...n, items: n.items.filter((i) => i.id !== 'transactions') } : n));
  const nav = hasPayroll() ? shown : shown.map((n) => (n.group === 'payroll' ? { id: 'payrolloverview', label: 'Payroll', icon: 'people', badge: 'Add-on' } : n));
  const html = nav.map((n) => n.group
    ? `<div class="group ${n.open ? '' : 'collapsed'}" data-group="${n.group}">
         <button class="parent" aria-expanded="${!!n.open}">${icon(n.icon)}<span>${n.label}</span><svg class="ic chev" aria-hidden="true"><use href="#i-chev"/></svg></button>
         <div class="sub">${n.items.map((i) => link(i, true)).join('')}</div></div>`
    : link(n)).join('');
  document.getElementById('nav').innerHTML = html;
  document.getElementById('nav-admin').innerHTML = ADMIN.map((n) => link(n)).join('');
  if (window.TB_SUPPORT_BADGE) window.TB_SUPPORT_BADGE();
}

/* What a transaction still waiting for review is worth: what its lines add up to, else the total read from the receipt. */
function pendingAmount(t) {
  const c = (t.lineItems || []).length ? Math.abs(Ledger.summarize(t.lineItems.map(Ledger.calculateLine)).clearing) : 0;
  return c || Number(t.hostEarnings || t.tripTotal || t.receiptTotal) || 0;
}
/* Dashboard → Pending review: everything waiting, oldest first, each opened from here. */
function openPending() {
  const list = data.transactions.filter((t) => t.status === 'Pending review').sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const kind = (t) => ({ expense: t.source === 'Manual bill' ? 'Bill' : 'Expense', sale: 'Sale' }[t.transactionType] || 'Turo trip');
  const d = document.createElement('dialog'); d.className = 'dlg'; d.setAttribute('aria-labelledby', 'pd-title');
  d.innerHTML = `<div class="dlg-body"><div class="dlg-head"><h2 id="pd-title">Pending review (${list.length})</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
    <p class="note" style="margin-bottom:10px">These are saved but not in your books yet. Review one to post it or reject it.</p>
    <div class="pend">${list.map((t) => `<div class="pend-item"><div><b>${esc(t.desc || t.reference || 'No description')}</b><div class="note">${[t.date, kind(t), t.reference, t.customerName || t.supplier || t.guest].filter(Boolean).map(esc).join(' · ')}</div></div><b class="pend-amt">${pendingAmount(t) ? money(pendingAmount(t)) : '—'}</b><button type="button" class="btn btn-primary btn-sm" data-pend="${esc(t.id)}">Review</button></div>`).join('')}</div>
    <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Close</button></div></div>`;
  document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; d.close(); if (b.dataset.pend) window.openReviewById(b.dataset.pend); });
}

/* ---------- Views ---------- */
function dashboard() {
  const posted = data.transactions.filter((t) => t.status === 'Posted');
  const revenue = posted.reduce((s, t) => s + t.revenue, 0);
  const expenses = posted.reduce((s, t) => s + t.fees, 0);
  const profit = revenue - expenses;
  const pending = data.transactions.filter((t) => t.status === 'Pending review');
  const pct = (v) => (revenue ? Math.max(2, Math.round((v / revenue) * 100)) : 0);
  const attention = pending.slice(0, 5).map((t) => `<div class="attn-item">${icon('alert')}<span><b>${esc(t.desc)}</b> is waiting for review.</span><button type="button" class="btn btn-secondary" data-review="${esc(t.id)}">Review</button></div>`);
  if (pending.length > 5) attention.push(`<div class="attn-item">${icon('alert')}<span>${pending.length - 5} more transactions are waiting for review.</span><button type="button" class="btn btn-secondary" data-pending>See all</button></div>`);
  if (window.TUROBOOK_BILLING && !window.TUROBOOK_LIVE && !window.TUROBOOK_BILLING.isAdmin) attention.unshift(`<div class="attn-item">${icon('alert')}<span><b>Start your free trial.</b> Choose a plan to keep using FinAcctBook.</span><a class="btn btn-secondary" href="#/billing">Choose a plan</a></div>`);
  const deposits = data.bank.filter((b) => !b.matched && b.amount > 0);
  if (deposits.length) attention.push(`<div class="attn-item">${icon('alert')}<span><b>${deposits.length} bank deposit${deposits.length > 1 ? 's' : ''}</b> (${money(deposits.reduce((s, b) => s + b.amount, 0))}) not matched yet.</span><a class="btn btn-secondary" href="#/bank">Match</a></div>`);
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const rows = data.transactions.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10).map((t) => {
    const amt = t.revenue || -t.fees || t.net || 0;
    const cls = t.status === 'Posted' ? 'ok' : 'warn';
    return `<tr><td>${esc(t.date)}</td><td class="wrap-cell">${esc(t.desc)}</td><td>${esc(t.type)}</td><td class="num">${money(amt)}</td><td><span class="pill ${cls}">${esc(t.status)}</span></td></tr>`;
  }).join('');
  return `
  <div class="pagehead"><div><h1>${greet}</h1><p class="sub-t">Here's your business financial overview.</p></div>
    <div class="actions"><a class="btn btn-secondary" href="#/documents">${icon('upload')}Upload documents</a><div class="addmenu"><button class="btn btn-primary" id="addTxBtn" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="addTxMenu">${icon('plus')}Add transaction${icon('chev')}</button>
      <div class="addmenu-pop" id="addTxMenu" hidden role="group" aria-label="What do you want to add?">${feats().turo ? '<button type="button" data-action="add-tx" data-kind="turo">Turo trip<span>A Turo reservation and its earnings</span></button>' : '<a href="#/invoices">Invoice<span>Bill a customer</span></a><a href="#/salestransactions">Sale<span>Money you earned</span></a>'}<button type="button" data-action="add-tx" data-kind="expense">Expense<span>A receipt or supplier invoice</span></button><a href="#/documents">Bank statement<span>Import a CSV from your bank</span></a></div></div></div></div>
  <div class="grid stats">
    <div class="panel stat"><div class="label">Revenue</div><div class="value">${money(revenue)}</div><div class="note ok">From posted transactions</div></div>
    <div class="panel stat"><div class="label">Operating expenses</div><div class="value">${money(expenses)}</div><div class="note">Bills, receipts and fees</div></div>
    <div class="panel stat"><div class="label">Net profit</div><div class="value">${money(profit)}</div><div class="note ok">Before other operating costs</div></div>
    ${pending.length ? `<button type="button" class="panel stat stat-btn" data-pending aria-haspopup="dialog"><span class="label">Pending review</span><span class="value">${pending.length}</span><span class="note warn">Requires your approval · See list</span></button>`
      : '<div class="panel stat"><div class="label">Pending review</div><div class="value">0</div><div class="note warn">All caught up</div></div>'}
  </div>
  <div class="grid two">
    <section class="panel" aria-labelledby="h-recent"><h2 id="h-recent">Recent activity</h2><p class="note" style="margin:-4px 0 8px">Latest 10 transactions</p>
      ${rows ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Description</th><th>Type</th><th class="num">Amount</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`
             : `<div class="empty">${icon('upload')}<h3>No activity yet</h3><p>Create an invoice, record a bill or upload a receipt to make your first entry.</p></div>`}
    </section>
    <section class="panel" aria-labelledby="h-snap"><h2 id="h-snap">Revenue &amp; expense snapshot</h2>
      <div class="bars">
        <div class="bar"><span>Revenue</span><div class="track"><div class="fill" style="width:${pct(revenue)}%"></div></div><b>${money(revenue)}</b></div>
        <div class="bar"><span>Expenses</span><div class="track"><div class="fill amb" style="width:${pct(expenses)}%"></div></div><b>${money(expenses)}</b></div>
        <div class="bar"><span>Net profit</span><div class="track"><div class="fill blu" style="width:${pct(profit)}%"></div></div><b>${money(profit)}</b></div>
      </div>
    </section>
  </div>
  <section class="panel" style="margin-top:14px" aria-labelledby="h-attn"><h2 id="h-attn">Needs attention</h2>
    <div class="attn"><div id="attn-support">${window.TB_SUPPORT_ATTN ? window.TB_SUPPORT_ATTN() : ''}</div>${attention.length ? attention.join('') : `<div class="attn-item ok">${icon('check')}<span>Nothing needs your attention.</span></div>`}</div>
  </section>`;
}
function payrollLocked() {
  return `<div class="pagehead"><div><h1>Payroll</h1><p class="sub-t">An add-on to your FinAcctBook subscription.</p></div></div>
  <div class="panel soon"><h2>Payroll is not part of your plan</h2>
    <p class="sub-t" style="margin:8px auto 14px">You are on the <b>Accounting</b> plan. <b>Accounting + Payroll</b> adds employees, pay runs, and CPP, EI and income-tax estimates, with the payroll journals posted for you. Everything else in your books stays the same.</p>
    <a class="btn btn-primary" href="#/billing">Add Payroll</a> <a class="btn btn-secondary" href="/pricing">Compare plans</a></div>`;
}
function soon() {
  return `<div class="pagehead"><div><h1>Page not found</h1></div></div>
  <div class="panel soon"><h2>We couldn't find that page</h2><p class="sub-t" style="margin:8px auto 14px">Check the link, or head back to your dashboard.</p><a class="btn btn-primary" href="#/dashboard">Go to Dashboard</a></div>`;
}

/* Documents & imports */
let staged = [];
const ACCEPT = ['pdf', 'csv', 'xlsx', 'xls', 'jpg', 'jpeg', 'png'];
const extOf = (n) => n.split('.').pop().toLowerCase();
const docType = (e) => (e === 'pdf' ? 'PDF' : e === 'csv' ? 'CSV' : ['xlsx', 'xls'].includes(e) ? 'Excel' : 'Receipt image');
const sizeOf = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
function docPill(st) {
  const cls = /^(Imported|Extracted)$/.test(st) ? 'ok' : /needs|required/i.test(st) ? 'warn' : '';
  return `<span class="pill ${cls}">${esc(st)}</span>`;
}
function documents() {
  const list = staged.map((f, i) => `<li><span class="fname">${esc(f.name)}</span><span class="note">${docType(extOf(f.name))} · ${sizeOf(f.size)}</span>
      <button class="btn-ghost" data-unstage="${i}" aria-label="Remove ${esc(f.name)}">${icon('x')}</button></li>`).join('');
  const rows = data.documents.slice().reverse().map((d) => `<tr><td>${esc(d.name)}</td><td>${esc(d.type)}</td><td>${esc(d.date)}</td><td>${docPill(d.status)}</td>
      <td class="num"><button class="btn-ghost" data-deldoc="${esc(d.id)}" aria-label="Delete ${esc(d.name)}" title="Delete this upload">${icon('trash')}</button></td></tr>`).join('');
  return `
  <div class="pagehead"><div><h1>Documents &amp; imports</h1><p class="sub-t">${feats().turo ? 'Upload Turo receipts, expense documents and financial exports.' : 'Upload receipts, supplier invoices and bank statements.'}</p></div></div>
  <section class="panel" aria-labelledby="h-up"><h2 id="h-up" class="sr">Upload</h2>
    <label class="drop" id="drop" for="fileInput">${icon('upload')}<strong>Drop files here or <u>browse</u></strong>
      <span class="note">PDF, CSV, Excel, JPG or PNG · select one or more files</span>
      <input id="fileInput" type="file" multiple accept=".pdf,.csv,.xlsx,.xls,.jpg,.jpeg,.png" class="sr"></label>
    ${staged.length ? `<ul class="filelist" aria-label="Files ready to process">${list}</ul>` : ''}
    <div class="actions" style="margin-top:14px">
      <button class="btn btn-primary" data-action="process" ${staged.length ? '' : 'disabled'}>Process ${staged.length ? staged.length + ' ' : ''}selected file${staged.length === 1 ? '' : 's'}</button></div>
    <p class="callout">${feats().turo ? 'Turo trip receipt PDFs are read automatically and CSV bank files are imported. Photos of Turo receipts are read too (check them). Other files are saved as pending entries for you to fill in. Expense receipts are read on the Expense Receipts page.' : 'Receipts and supplier invoices (PDF or photo) are read for you and saved as pending expenses: check every figure before you post. CSV bank files are imported to Bank Transactions. Excel files are kept as pending expenses for you to fill in.'}</p>
  </section>
  <section class="panel" style="margin-top:14px" aria-labelledby="h-docs"><h2 id="h-docs">Uploaded documents</h2>
    ${rows ? `<div class="tablewrap"><table><thead><tr><th>Document</th><th>Type</th><th>Uploaded</th><th>Status</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
           : `<div class="empty">${icon('invoice')}<h3>No documents yet</h3><p>Drop a receipt above to get started.</p></div>`}
  </section>`;
}
function stage(files) {
  const ok = [...files].filter((f) => ACCEPT.includes(extOf(f.name)));
  const skipped = files.length - ok.length;
  staged = staged.concat(ok);
  route();
  if (skipped) toast(`${skipped} file${skipped > 1 ? 's' : ''} skipped: unsupported type`);
}
function parseCSV(t) {
  const out = []; let row = [], v = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' && q && t[i + 1] === '"') { v += '"'; i++; }
    else if (c === '"') q = !q;
    else if (c === ',' && !q) { row.push(v); v = ''; }
    else if ((c === '\n' || c === '\r') && !q) { if (c === '\r' && t[i + 1] === '\n') i++; row.push(v); out.push(row); row = []; v = ''; }
    else v += c;
  }
  if (v || row.length) { row.push(v); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim()));
}
/* Delete an upload that is not needed: its entry in the document list, its pending or rejected transaction, and any bank rows imported from it
   that are not matched yet. A posted transaction is never touched here (reject it from Review first); only its list entry goes. */
function removeUpload(doc) {
  const t = doc.transactionId && data.transactions.find((x) => x.id === doc.transactionId);
  const posted = !!(t && t.status === 'Posted');
  if (t && !posted) data.transactions = data.transactions.filter((x) => x !== t);
  if (doc.status === 'Imported') data.bank = data.bank.filter((b) => !(b.source === doc.name && !b.matched));   // rows from a CSV import that nothing has matched yet
  data.documents = data.documents.filter((d) => d !== doc);
  return { posted };
}
const sameName = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
/* One uploaded file -> a document record + a pending transaction (nothing posts until reviewed).
   Uploading a file name that is already there replaces the earlier upload; if the earlier one is already posted it is kept and the new file is refused (returns null). */
function registerUpload(f, transactionType) {
  window.uploadsReplaced = window.uploadsReplaced || 0;
  const earlier = data.documents.filter((d) => sameName(d.name, f.name));
  if (earlier.some((d) => { const t = d.transactionId && data.transactions.find((x) => x.id === d.transactionId); return t && t.status === 'Posted'; })) return null;
  earlier.forEach((d) => { removeUpload(d); window.uploadsReplaced++; });
  const exp = transactionType === 'expense';
  const doc = { id: uid(), name: f.name, type: exp ? (extOf(f.name) === 'pdf' ? 'PDF invoice/receipt' : 'Image invoice/receipt') : docType(extOf(f.name)), date: today(), status: 'Uploaded' };
  data.documents.push(doc);
  data.transactions.push({ id: uid(), date: today(), reference: (exp ? 'EXP-' : 'UPLOAD-') + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(),
    desc: (exp ? 'Expense receipt · ' : 'Uploaded transaction · ') + f.name, type: exp ? 'Expense' : 'Upload', transactionType, source: f.name, documentId: doc.id,
    revenue: 0, fees: 0, status: 'Pending review' });
  doc.transactionId = data.transactions[data.transactions.length - 1].id;
  return doc;
}
/* Read a Turo trip receipt PDF into the pending transaction created for it. Returns a short result for the toast. */
async function readTuroReceipt(f, doc) {
  const t = data.transactions.find((x) => x.id === doc.transactionId);
  let p = null; const photo = /\.(jpe?g|png|webp)$/i.test(f.name);
  try {
    if (photo) { const r = window.ExpenseReceipt && window.TuroReceipt ? await ExpenseReceipt.photoText(f, (x) => TuroReceipt.parse(x)) : null; p = r ? TuroReceipt.parse(r.text) : null; }   // photos and screenshots: on-device OCR, then the same reader as a PDF
    else p = window.TuroReceipt ? await TuroReceipt.fromFile(f) : null;
  } catch (e) { doc.status = `Uploaded — could not read the ${photo ? 'photo' : 'PDF'}; enter the figures by hand`; return 'failed'; }
  if (!p || !t) { doc.status = 'Uploaded — not recognised as a Turo trip receipt; enter the figures by hand'; return 'manual'; }
  const dup = p.reservationId && data.transactions.find((x) => x !== t && String(x.reference) === p.reservationId && x.status !== 'Rejected');
  if (dup) {
    data.transactions = data.transactions.filter((x) => x !== t); data.documents = data.documents.filter((x) => x !== doc);
    return 'duplicate';
  }
  TuroReceipt.applyTo(t, p);
  if (photo) t.fromPhoto = true;   // OCR can misread: a photo is never posted in bulk until a person has opened it
  doc.status = photo ? `Read from a photo · reservation ${p.reservationId || '—'} · check every figure, then post` : `Extracted · reservation ${p.reservationId || '—'} · review to post`;
  return 'read';
}
/* Read an expense receipt (PDF text, or OCR of a photo) into the pending transaction created for it. Returns 'read', 'manual' or 'failed'. */
async function readExpenseReceipt(f, doc) {
  const t = data.transactions.find((x) => x.id === doc.transactionId);
  let p = null; window.lastReadError = ''; if (window.ExpenseReceipt) ExpenseReceipt.lastText = '';
  try { p = window.ExpenseReceipt ? await ExpenseReceipt.fromFile(f) : null; }
  catch (e) { window.lastReadError = e.message; if (t) t.readStatus = `Could not read the photo: ${e.message}`; doc.status = `Uploaded — could not read the file (${e.message}); enter the figures by hand`; return 'failed'; }
  const note = (m) => { doc.status = m; if (t) t.readStatus = m; };
  if (!p || !t) {
    const seen = String(window.ExpenseReceipt && ExpenseReceipt.lastText || '').replace(/\s+/g, ' ').trim();
    if (t && seen) t.readText = seen.slice(0, 500);
    note(seen ? `Uploaded — a total could not be found in the text read from it (${seen.length} characters); enter the figures by hand` : 'Uploaded — no text could be read from it (is the photo sharp and the receipt flat?); enter the figures by hand');
    return 'manual';
  }
  ExpenseReceipt.applyTo(t, p, { accounts: data.accounts, taxCodes: data.taxCodes });
  const dup = data.transactions.some((x) => x !== t && x.transactionType === 'expense' && x.status !== 'Rejected' && x.date === t.date && x.receiptTotal === p.total && (x.supplier || '') === (t.supplier || ''));
  doc.status = `Read from ${p.via === 'photo' ? 'a photo, check every figure' : 'the PDF'} · ${t.supplier || 'supplier not found'} · ${money(p.total)}${dup ? ' · possible duplicate of an earlier receipt' : ''}`;
  return 'read';
}
function receiptToast(results, extra) {
  const c = (k) => results.filter((r) => r === k).length, parts = [];
  if (c('read')) parts.push(`${c('read')} receipt${c('read') > 1 ? 's' : ''} read: figures filled in, review to post`);
  if (c('duplicate')) parts.push(`${c('duplicate')} skipped: reservation already uploaded`);
  if (c('posted')) parts.push(`${c('posted')} skipped: a file with that name is already posted`);
  if (window.uploadsReplaced) { parts.push(`${window.uploadsReplaced} earlier upload${window.uploadsReplaced > 1 ? 's' : ''} with the same name replaced`); window.uploadsReplaced = 0; }
  if (c('manual') + c('failed')) parts.push(`${c('manual') + c('failed')} need${c('manual') + c('failed') > 1 ? '' : 's'} the figures typed in${window.lastReadError ? ` (${window.lastReadError})` : ''}`);
  return parts.concat(extra || []).join(' · ') || 'Nothing uploaded';
}
async function processFiles() {
  if (!staged.length) return toast('Choose one or more files first');
  let bankRows = 0; const results = [];
  const btn = view.querySelector('[data-action="process"]'); if (btn) { btn.disabled = true; btn.textContent = 'Reading files…'; }
  for (const f of staged) {
    const ext = extOf(f.name), type = docType(ext);
    const doc = registerUpload(f, feats().turo ? 'turo' : 'expense'); if (!doc) { results.push('posted'); continue; }
    if (ext === 'csv') {
      const rows = parseCSV(await f.text());
      if (rows.length > 1) {
        const h = rows[0].map((x) => x.toLowerCase());
        const di = h.findIndex((x) => /date/.test(x)), ei = h.findIndex((x) => /description|memo|details/.test(x)), ai = h.findIndex((x) => /amount|total|debit|credit/.test(x));
        for (const r of rows.slice(1)) {
          const amt = parseFloat((r[ai] || '').replace(/[$,]/g, ''));
          if (Number.isFinite(amt) && amt !== 0) { data.bank.push({ id: uid(), date: r[di] || today(), desc: r[ei] || f.name, amount: amt, matched: false, source: f.name }); bankRows++; }
        }
        doc.status = 'Imported'; data.transactions = data.transactions.filter((t) => t.id !== doc.transactionId); delete doc.transactionId;   // its rows are the record: a bank file is not itself a transaction to review
      } else doc.status = 'Uploaded — no rows found';
    } else if (ext === 'pdf' || ['jpg', 'jpeg', 'png', 'webp'].includes(ext)) results.push(await (feats().turo ? readTuroReceipt : readExpenseReceipt)(f, doc));
    else { doc.status = 'Uploaded — this file type is not read automatically; enter the figures by hand'; results.push('manual'); }
  }
  staged = []; store.save(data); route();
  toast(receiptToast(results, bankRows ? [`${bankRows} bank rows imported`] : []));
}
const VIEWS = Object.assign({ dashboard, documents }, window.TB_VIEWS || {});

/* ---------- Router ---------- */
const view = document.getElementById('view');
function route() {
  const id = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?')[0];
  const gated = window.TUROBOOK_BILLING && (window.TUROBOOK_CONFIG || {}).requireSubscription && !window.TUROBOOK_LIVE && !window.TUROBOOK_BILLING.isAdmin && id !== 'billing' && id !== 'settings' && id !== 'support';
  view.innerHTML = gated ? VIEWS.billing() : PAYROLL_IDS.includes(id) && !hasPayroll() ? payrollLocked() : (VIEWS[id] || (() => soon(id)))();
  const wsCard = document.querySelector('.sidebar .workspace, .workspace'); if (wsCard) wsCard.hidden = id === 'admin';   // the Admin page is not about one business's books
  document.getElementById('crumb').textContent = TITLES[id] || 'Dashboard';
  document.title = `${TITLES[id] || 'Dashboard'} · FinAcctBook`;
  document.querySelectorAll('.nav a').forEach((a) => {
    const on = a.dataset.id === id;
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    if (on) { const g = a.closest('.group'); if (g) { g.classList.remove('collapsed'); g.querySelector('.parent').setAttribute('aria-expanded', 'true'); } }
  });
  closeMenu();
  window.scrollTo(0, 0);
}

/* ---------- Interactions ---------- */
const sidebar = document.getElementById('sidebar'), scrim = document.getElementById('scrim'), toggle = document.getElementById('menuToggle');
function openMenu() { sidebar.classList.add('open'); scrim.hidden = false; toggle.setAttribute('aria-expanded', 'true'); }
function closeMenu() { sidebar.classList.remove('open'); scrim.hidden = true; toggle.setAttribute('aria-expanded', 'false'); }
toggle.addEventListener('click', () => (sidebar.classList.contains('open') ? closeMenu() : openMenu()));
scrim.addEventListener('click', closeMenu);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
document.getElementById('nav').addEventListener('click', (e) => {
  const p = e.target.closest('.parent'); if (!p) return;
  const g = p.parentElement; g.classList.toggle('collapsed');
  p.setAttribute('aria-expanded', String(!g.classList.contains('collapsed')));
});
const toastEl = document.getElementById('toast'); let tt;
function toast(msg) { toastEl.textContent = msg; toastEl.hidden = false; clearTimeout(tt); tt = setTimeout(() => (toastEl.hidden = true), 2600); }
function closeAddMenu() { const m = document.getElementById('addTxMenu'), b = document.getElementById('addTxBtn'); if (m && !m.hidden) { m.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); } }
document.addEventListener('click', (e) => { if (!e.target.closest('.addmenu')) closeAddMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const m = document.getElementById('addTxMenu'); if (m && !m.hidden) { closeAddMenu(); document.getElementById('addTxBtn').focus(); } } });
view.addEventListener('click', (e) => {
  (window.TB_HOOKS || []).forEach((h) => h.click && h.click(e));
  const us = e.target.closest('[data-unstage]'); if (us) { staged.splice(+us.dataset.unstage, 1); route(); }
  const dd = e.target.closest('[data-deldoc]'); if (dd) { const d = data.documents.find((x) => x.id === dd.dataset.deldoc); if (d && confirm(`Delete "${d.name}" and its pending entry? This cannot be undone.`)) { const r = removeUpload(d); store.save(data); route(); toast(r.posted ? 'Removed from the document list. Its posted entry is kept; reject it from Review to remove it.' : 'Upload deleted'); } }
  const act = e.target.closest('[data-action]');
  if (act && act.dataset.action === 'process') processFiles();
  const add = e.target.closest('[data-action="add-tx"]');
  if (e.target.closest('[data-pending]')) openPending();
  if (add && window.openNewTransaction) { closeAddMenu(); window.openNewTransaction(add.dataset.kind); }
  const addBtn = e.target.closest('#addTxBtn');
  if (addBtn) { const m = document.getElementById('addTxMenu'), open = m.hidden; m.hidden = !open; addBtn.setAttribute('aria-expanded', String(open)); if (open) m.querySelector('button,a').focus(); }
  else if (e.target.closest('#addTxMenu a')) closeAddMenu();
});

view.addEventListener('change', (e) => { (window.TB_HOOKS || []).forEach((h) => h.change && h.change(e)); if (e.target.id === 'fileInput') stage(e.target.files); });
view.addEventListener('dragover', (e) => { const d = e.target.closest('#drop'); if (d) { e.preventDefault(); d.classList.add('over'); } });
view.addEventListener('dragleave', (e) => { const d = e.target.closest('#drop'); if (d) d.classList.remove('over'); });
view.addEventListener('drop', (e) => { const d = e.target.closest('#drop'); if (d) { e.preventDefault(); stage(e.dataTransfer.files); } });

function applyProfile() {
  document.getElementById('wsName').textContent = profile.businessName;
  document.getElementById('wsMeta').textContent = `${profile.currency} · ${profile.country}`;
  document.getElementById('userName').textContent = `${profile.businessName} workspace`;
  document.getElementById('avatar').textContent = (profile.businessName.trim()[0] || 'T').toUpperCase();
}
applyProfile();
/* Tables that can scroll sideways must be reachable and operable from the keyboard: make every table wrapper a labelled, focusable region. */
function focusableScrollers() {
  document.querySelectorAll('.tablewrap:not([tabindex])').forEach((el) => {
    let h = el.previousElementSibling; while (h && !/^H[1-6]$/.test(h.tagName)) h = h.previousElementSibling;       // the heading just above this table
    if (!h) { const box = el.closest('section,.panel,.dlg-body'); h = box && box.querySelector('h2,h3'); }
    const base = `${(h ? h.textContent : 'Data').trim()} (table, scrolls sideways)`; let label = base, n = 1;
    const taken = (l) => [...document.querySelectorAll('[role="region"][aria-label]')].some((x) => x !== el && x.getAttribute('aria-label') === l);
    while (taken(label)) label = `${base} ${++n}`;
    el.tabIndex = 0; el.setAttribute('role', 'region'); el.setAttribute('aria-label', label);
  });
}
new MutationObserver(focusableScrollers).observe(document.body, { childList: true, subtree: true });
/* A new workspace: ask what the business does, then give it matching accounts and menu. Asked only while nothing has been entered. */
let askedType = false;
function askBusinessType() {
  if (askedType || profile.businessType || repo.readOnly || (location.hash.replace(/^#\/?/, '') || 'dashboard') !== 'dashboard' || !Setup.isPristine(data)) return;
  askedType = true;
  const d = document.createElement('dialog'); d.className = 'dlg'; d.setAttribute('aria-labelledby', 'bt-title');
  d.innerHTML = `<form method="dialog" class="dlg-body" novalidate><div class="dlg-head"><h2 id="bt-title">What type of business do you run?</h2></div>
    <p class="note" style="margin-bottom:12px">We set up accounts and a menu that fit. You can add, rename or remove accounts at any time.</p>
    <div class="bt-grid" role="radiogroup" aria-labelledby="bt-title">${Setup.TYPES.map((t) => `<label class="bt"><input type="radio" name="bt" value="${t.id}"><span><b>${esc(t.label)}</b><small>${esc(t.hint)}</small></span></label>`).join('')}</div>
    <p class="err" id="bt-err" role="alert" hidden></p>
    <div class="dlg-foot"><button type="button" class="btn btn-secondary" data-close>Decide later</button><span class="grow"></span><button type="button" class="btn btn-primary" data-go>Continue</button></div></form>`;
  document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-close')) return d.close();
    const pick = d.querySelector('input[name=bt]:checked'); if (!pick) { const er = d.querySelector('#bt-err'); er.textContent = 'Choose the closest one, or decide later.'; er.hidden = false; return; }
    if (Setup.isPristine(data)) data.accounts = Setup.starterAccounts(pick.value).map((a) => ({ id: uid(), ...a }));
    profile.businessType = pick.value; if (repo.saveProfile) repo.saveProfile({ ...profile }); store.save(data);
    d.close(); renderNav(); route(); toast('Your workspace is ready');
  });
}
renderNav();
window.addEventListener('hashchange', route);
window.addEventListener('hashchange', askBusinessType);
route();
askBusinessType();
