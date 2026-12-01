'use strict';
/* ---------- Data (prototype store, seeded with the MVP's sample Turo receipt) ---------- */
const SEED = {
  transactions: [
    { id: 'T-1001', date: '2026-11-24', desc: 'Turo trip · Tesla Model 3', type: 'Turo trip', revenue: 501.60, fees: 125.40, status: 'Posted' },
    { id: 'T-1002', date: '2026-11-27', desc: 'Car wash receipt', type: 'Expense', revenue: 0, fees: 24.00, status: 'Pending review' },
  ],
};
const store = {
  load() { try { return JSON.parse(localStorage.getItem('turobook')) || structuredClone(SEED); } catch { return structuredClone(SEED); } },
  save(d) { try { localStorage.setItem('turobook', JSON.stringify(d)); } catch { /* storage unavailable */ } },
};
let data = store.load();
const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (id) => `<svg class="ic" aria-hidden="true"><use href="#i-${id}"/></svg>`;

/* ---------- Navigation (mirrors the MVP's menu) ---------- */
const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dash' },
  { id: 'documents', label: 'Documents & imports', icon: 'upload' },
  { group: 'transactions', label: 'Transactions', icon: 'swap', open: true, items: [
    { id: 'transactions', label: 'Turo Transactions' },
    { id: 'expenses', label: 'Other Expense Receipts' },
    { id: 'bank', label: 'Bank Transactions' } ] },
  { group: 'bills', label: 'Bills & Expenses', icon: 'bill', items: [
    { id: 'bills', label: 'Bills' }, { id: 'suppliers', label: 'Suppliers' } ] },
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
const ADMIN = [{ id: 'settings', label: 'Settings', icon: 'gear' }];
const TITLES = {};
const link = (i, sub) => { TITLES[i.id] = i.label; return `<a href="#/${i.id}" data-id="${i.id}">${sub ? '' : icon(i.icon)}<span>${i.label}</span></a>`; };
function renderNav() {
  const html = NAV.map((n) => n.group
    ? `<div class="group ${n.open ? '' : 'collapsed'}" data-group="${n.group}">
         <button class="parent" aria-expanded="${!!n.open}">${icon(n.icon)}<span>${n.label}</span><svg class="ic chev" aria-hidden="true"><use href="#i-chev"/></svg></button>
         <div class="sub">${n.items.map((i) => link(i, true)).join('')}</div></div>`
    : link(n)).join('');
  document.getElementById('nav').innerHTML = html;
  document.getElementById('nav-admin').innerHTML = ADMIN.map((n) => link(n)).join('');
}

/* ---------- Views ---------- */
function dashboard() {
  const posted = data.transactions.filter((t) => t.status === 'Posted');
  const revenue = posted.reduce((s, t) => s + t.revenue, 0);
  const expenses = posted.reduce((s, t) => s + t.fees, 0);
  const profit = revenue - expenses;
  const pending = data.transactions.filter((t) => t.status !== 'Posted');
  const pct = (v) => (revenue ? Math.max(2, Math.round((v / revenue) * 100)) : 0);
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const rows = data.transactions.slice().sort((a, b) => b.date.localeCompare(a.date)).map((t) => {
    const amt = t.revenue ? t.revenue : -t.fees;
    const cls = t.status === 'Posted' ? 'ok' : 'warn';
    return `<tr><td>${esc(t.date)}</td><td>${esc(t.desc)}</td><td>${esc(t.type)}</td><td class="num">${money(amt)}</td><td><span class="pill ${cls}">${esc(t.status)}</span></td></tr>`;
  }).join('');
  return `
  <div class="pagehead"><div><h1>${greet}</h1><p class="sub-t">Here's your rental business financial overview.</p></div>
    <div class="actions"><a class="btn btn-secondary" href="#/documents">${icon('upload')}Upload documents</a><button class="btn btn-primary" data-action="add-tx">${icon('plus')}Add transaction</button></div></div>
  <div class="grid stats">
    <div class="panel stat"><div class="label">Rental revenue</div><div class="value">${money(revenue)}</div><div class="note ok">From posted transactions</div></div>
    <div class="panel stat"><div class="label">Operating expenses</div><div class="value">${money(expenses)}</div><div class="note">Including platform fees</div></div>
    <div class="panel stat"><div class="label">Net profit</div><div class="value">${money(profit)}</div><div class="note ok">Before other operating costs</div></div>
    <div class="panel stat"><div class="label">Pending review</div><div class="value">${pending.length}</div><div class="note warn">${pending.length ? 'Requires your approval' : 'All caught up'}</div></div>
  </div>
  <div class="grid two">
    <section class="panel" aria-labelledby="h-recent"><h2 id="h-recent">Recent activity</h2>
      ${rows ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Description</th><th>Type</th><th class="num">Amount</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`
             : `<div class="empty">${icon('upload')}<h3>No activity yet</h3><p>Upload a Turo receipt to create your first entry.</p></div>`}
    </section>
    <section class="panel" aria-labelledby="h-snap"><h2 id="h-snap">Revenue &amp; expense snapshot</h2>
      <div class="bars">
        <div class="bar"><span>Revenue</span><div class="track"><div class="fill" style="width:${pct(revenue)}%"></div></div><b>${money(revenue)}</b></div>
        <div class="bar"><span>Expenses</span><div class="track"><div class="fill amb" style="width:${pct(expenses)}%"></div></div><b>${money(expenses)}</b></div>
        <div class="bar"><span>Net profit</span><div class="track"><div class="fill blu" style="width:${pct(profit)}%"></div></div><b>${money(profit)}</b></div>
      </div>
      <p class="note" style="margin-top:20px">Demo figures include the sample Turo receipt. They are not a filed financial statement.</p>
    </section>
  </div>
  <section class="panel" style="margin-top:14px" aria-labelledby="h-attn"><h2 id="h-attn">Needs attention</h2>
    <div class="attn">${pending.length
      ? pending.map((t) => `<div class="attn-item">${icon('alert')}<span><b>${esc(t.desc)}</b> (${money(t.revenue || t.fees)}) is waiting for review.</span><button class="btn btn-secondary" data-approve="${esc(t.id)}">Approve &amp; post</button></div>`).join('')
      : `<div class="attn-item ok">${icon('check')}<span>Nothing needs your attention.</span></div>`}</div>
  </section>`;
}
function soon(id) {
  return `<div class="pagehead"><div><h1>${esc(TITLES[id] || 'Page')}</h1></div></div>
  <div class="panel soon"><h2>Coming next</h2><p class="sub-t" style="margin:8px auto 0">This screen is on the build list. We'll add it page by page, starting from the Dashboard.</p></div>`;
}
const VIEWS = { dashboard };

/* ---------- Router ---------- */
const view = document.getElementById('view');
function route() {
  const id = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?')[0];
  view.innerHTML = (VIEWS[id] || (() => soon(id)))();
  document.getElementById('crumb').textContent = TITLES[id] || 'Dashboard';
  document.title = `${TITLES[id] || 'Dashboard'} · Turobook`;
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
view.addEventListener('click', (e) => {
  const ap = e.target.closest('[data-approve]');
  if (ap) {
    const t = data.transactions.find((x) => x.id === ap.dataset.approve);
    if (t) { t.status = 'Posted'; store.save(data); route(); toast('Posted to the general ledger'); }
  }
  if (e.target.closest('[data-action="add-tx"]')) toast('Add transaction arrives with the Transactions page');
});

renderNav();
window.addEventListener('hashchange', route);
route();
