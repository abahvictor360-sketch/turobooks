'use strict';
/* FinAcctBook admin console. Reads leads (landing sign-ups), businesses and an activity log through one adapter.
   Without window.TUROBOOK_ADMIN_REPO it runs in LOCAL PREVIEW: it only sees data stored in this browser, and it has no
   sign-in. A production adapter must authenticate an admin (see docs/supabase.md) and must never ship the
   service-role key to the browser. */
(function () {
  const M = window.AdminMetrics, PLANS = window.TUROBOOK_PLANS, normPlan = window.TUROBOOK_PLAN_TOOLS.normalizePlan;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
  const icon = (id) => `<svg class="ic" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const today = () => new Date().toISOString().slice(0, 10);
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
  const planName = (id) => (PLANS.find((p) => p.id === id) || { name: id || '—' }).name;
  const fmtDate = (iso) => (iso ? String(iso).slice(0, 10) : '—');
  const fmtTime = (iso) => (iso ? String(iso).replace('T', ' ').slice(0, 16) : '—');

  /* ---------- Adapter ---------- */
  const K = { leads: 'turobook.leads', biz: 'turobook.admin.biz', log: 'turobook.admin.log', app: 'turobook.v2', prof: 'turobook.v2.profile' };
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null || v === undefined ? d : v; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const localRepo = {
    mode: 'local', label: 'Local preview',
    async leads() { return read(K.leads, []); },
    async updateLead(id, patch) { const l = read(K.leads, []), x = l.find((a) => a.id === id); if (!x) throw new Error('Lead not found'); Object.assign(x, patch); if (!write(K.leads, l)) throw new Error('storage'); },
    async deleteLead(id) { write(K.leads, read(K.leads, []).filter((a) => a.id !== id)); },
    async businesses() {
      const app = read(K.app, null), prof = read(K.prof, null), meta = (read(K.biz, {}) || {}).local || {};
      if (!app && !prof) return [];
      const tx = (app && app.transactions) || [], j = (app && app.journals) || [];
      const dates = [...tx.map((t) => t.date), ...j.map((x) => x.date)].filter(Boolean).sort();
      const named = prof && prof.businessName && prof.businessName !== 'Your business';
      return [{ id: 'local', name: named ? prof.businessName : 'Workspace in this browser', contact: (prof && prof.ownerName) || '', country: (prof && prof.country) || '',
        plan: normPlan(meta.plan), status: meta.status || 'Trial', notes: meta.notes || '', records: tx.length, journals: j.length, lastActivity: dates.length ? dates[dates.length - 1] : '' }];
    },
    async updateBusiness(id, patch) { const m = read(K.biz, {}) || {}; m[id] = { ...(m[id] || {}), ...patch }; if (!write(K.biz, m)) throw new Error('storage'); },
    async activity() { return read(K.log, []); },
    async log(action, detail) { const l = read(K.log, []); l.unshift({ id: uid(), at: new Date().toISOString(), action, detail }); write(K.log, l.slice(0, 500)); },
    async clearLog() { write(K.log, []); },
  };
  const repo = window.TUROBOOK_ADMIN_REPO || localRepo, LOCAL = repo.mode === 'local';

  /* ---------- State ---------- */
  const S = { leads: [], biz: [], log: [] }, F = { q: '', status: '' };
  const load = async () => {
    const [leads, biz, log] = await Promise.all([repo.leads(), repo.businesses(), repo.activity()]);
    /* tolerate incomplete records so one bad row never blanks the console */
    S.leads = (leads || []).filter((l) => l && l.email).map((l) => ({ status: 'New', ...l, plan: normPlan(l.plan), createdAt: l.createdAt || '' }));
    S.biz = (biz || []).map((b) => ({ status: 'Trial', ...b, plan: normPlan(b.plan) }));
    S.log = log || [];
  };
  const view = document.getElementById('view');
  const NAV = [['overview', 'Overview', 'dash'], ['leads', 'Leads', 'mail'], ['businesses', 'Businesses', 'biz'], ['plans', 'Plans', 'tag'], ['activity', 'Activity', 'clock'], ['settings', 'Settings', 'gear']];
  const TITLES = Object.fromEntries(NAV.map(([id, l]) => [id, l]));

  function downloadCSV(name, rows) {
    const csv = rows.map((r) => r.map((x) => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(',')).join('\n');
    const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); el.download = name; el.click(); URL.revokeObjectURL(el.href);
  }
  let tt; const toast = (m) => { const t = document.getElementById('toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => (t.hidden = true), 2600); };
  const pill = (s) => `<span class="pill ${/^(Active|Converted)$/.test(s) ? 'ok' : /^(Past due|Suspended|Cancelled|Dismissed)$/.test(s) ? 'bad' : 'warn'}">${esc(s)}</span>`;
  const empty = (ic, h, p) => `<div class="empty">${icon(ic)}<h3>${h}</h3><p>${p}</p></div>`;

  /* ---------- Views ---------- */
  function chart(days) {
    const W = 600, H = 150, top = 14, bot = 24, max = Math.max(1, ...days.map((d) => d.count)), bw = W / days.length, ph = H - top - bot;
    const bars = days.map((d, i) => { const h = d.count ? Math.max(3, (d.count / max) * ph) : 2; return `<rect class="bar ${d.count ? '' : 'zero'}" x="${(i * bw + 2).toFixed(1)}" y="${(top + ph - h).toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${h.toFixed(1)}" rx="2"><title>${d.date}: ${d.count}</title></rect>`; }).join('');
    const total = days.reduce((a, d) => a + d.count, 0);
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="New leads per day for the last ${days.length} days: ${total} in total, busiest day ${max}">
      <line x1="0" x2="${W}" y1="${top}" y2="${top}"/><line x1="0" x2="${W}" y1="${top + ph}" y2="${top + ph}"/>${bars}
      <text x="0" y="${H - 6}">${days[0].date}</text><text x="${W}" y="${H - 6}" text-anchor="end">${days[days.length - 1].date}</text><text x="${W}" y="${top - 3}" text-anchor="end">${max}</text></svg>
      <details class="tbl"><summary>View the data as a table</summary><div class="tablewrap"><table><thead><tr><th>Date</th><th class="num">New leads</th></tr></thead><tbody>${days.slice().reverse().map((d) => `<tr><td>${d.date}</td><td class="num">${d.count}</td></tr>`).join('')}</tbody></table></div></details>`;
  }

  function overview() {
    const f = M.funnel(S.leads), rev = M.revenue(S.biz, PLANS), days = M.leadsByDay(S.leads, 30, today()), week = M.recent(S.leads, 7, today());
    const nothing = !S.leads.length && !S.biz.length && !S.log.length;
    const totalBiz = Math.max(1, S.biz.length);
    return `<div class="pagehead"><div><h1>Overview</h1><p class="sub-t">How FinAcctBook is doing: leads, customers and revenue.</p></div></div>
    <div class="grid stats">
      <div class="panel stat"><div class="label">Leads</div><div class="value">${f.total}</div><div class="note">${week} in the last 7 days · ${f.by.New} new</div></div>
      <div class="panel stat"><div class="label">Businesses</div><div class="value">${S.biz.length}</div><div class="note">${rev.statusCount.Active} active · ${rev.statusCount.Trial} trial</div></div>
      <div class="panel stat"><div class="label">Monthly recurring revenue</div><div class="value">${money(rev.mrr)}</div><div class="note">${money(rev.arr)} a year${rev.atRisk ? ` · ${money(rev.atRisk)} past due` : ''}</div></div>
      <div class="panel stat"><div class="label">Lead conversion</div><div class="value">${f.conversion}%</div><div class="note">${f.by.Converted} of ${f.total} converted</div></div></div>
    ${nothing ? `<section class="panel">${empty('mail', 'Nothing here yet', 'Leads from the landing page sign-up form appear here, and businesses appear once customers create workspaces.')}</section>` : `
    <div class="grid two"><section class="panel" aria-labelledby="h-ch"><h2 id="h-ch">New leads, last 30 days</h2>${chart(days)}</section>
      <section class="panel" aria-labelledby="h-mix"><h2 id="h-mix">Plan mix</h2><div class="mix">${PLANS.map((p) => { const r = rev.byPlan[p.id]; return `<div class="mix-row"><span>${esc(p.name)}</span><div class="track"><div class="fill" style="width:${Math.round((r.count / totalBiz) * 100)}%"></div></div><b>${r.count} · ${money(r.mrr)}</b></div>`; }).join('')}</div>
        <p class="note" style="margin-top:14px">Only Active businesses count toward revenue.</p></section></div>
    <div class="grid two" style="margin-top:14px"><section class="panel" aria-labelledby="h-rl"><h2 id="h-rl">Latest leads</h2>${S.leads.length ? `<ul class="list">${S.leads.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5).map((l) => `<li><span>${esc(l.email)}</span><span>${pill(l.status)}</span></li>`).join('')}</ul><a href="#/leads" class="note"><b>All leads</b></a>` : '<p class="note">No leads yet.</p>'}</section>
      <section class="panel" aria-labelledby="h-ra"><h2 id="h-ra">Recent activity</h2>${S.log.length ? `<ul class="list">${S.log.slice(0, 5).map((a) => `<li><span>${esc(a.action)}: ${esc(a.detail)}</span><span class="note">${fmtTime(a.at)}</span></li>`).join('')}</ul><a href="#/activity" class="note"><b>Full log</b></a>` : '<p class="note">No admin actions recorded yet.</p>'}</section></div>`}`;
  }

  function leads() {
    const q = F.q.toLowerCase(), rows = S.leads.filter((l) => (!F.status || l.status === F.status) && (!q || [l.email, l.name].some((x) => String(x || '').toLowerCase().includes(q)))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return `<div class="pagehead"><div><h1>Leads</h1><p class="sub-t">People who signed up on the landing page. Track each one from new to converted.</p></div><button class="btn btn-secondary" data-export-leads>${icon('download')}Export CSV</button></div>
    <section class="panel" aria-label="Filters" style="margin-bottom:14px"><div class="toolbar"><div class="field"><label for="f-q">Search</label><input id="f-q" type="search" value="${esc(F.q)}" placeholder="Email or name"></div>
      <div class="field"><label for="f-status">Status</label><select id="f-status"><option value="">All statuses</option>${M.LEAD_STATUSES.map((s) => `<option ${s === F.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div></div></section>
    <section class="panel" id="lead-table" aria-label="Lead list">${leadTable(rows)}</section>`;
  }
  function leadTable(rows) {
    if (!S.leads.length) return empty('mail', 'No leads yet', 'When someone submits the sign-up form on the landing page, they appear here.');
    if (!rows.length) return empty('mail', 'No leads match', 'Change the search or status filter.');
    return `<div class="tablewrap"><table><thead><tr><th>Email</th><th>Name</th><th>Vehicles</th><th>Plan interest</th><th>Received</th><th>Status</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${rows.map((l) => `<tr><td><b>${esc(l.email)}</b></td><td>${esc(l.name || '—')}</td><td>${esc(l.vehicles || '—')}</td><td>${esc(planName(l.plan))}</td><td>${fmtDate(l.createdAt)}</td>
      <td><select class="inline-select" data-lead-status="${esc(l.id)}" aria-label="Status for ${esc(l.email)}">${M.LEAD_STATUSES.map((s) => `<option ${s === l.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
      <td class="actions-cell"><button class="btn-ghost" data-lead-del="${esc(l.id)}" aria-label="Delete lead ${esc(l.email)}">${icon('trash')}</button></td></tr>`).join('')}</tbody></table></div>`;
  }

  function businesses() {
    const rows = S.biz.map((b) => `<tr><td><b>${esc(b.name)}</b>${b.contact ? `<div class="note">${esc(b.contact)}</div>` : ''}</td><td>${esc(b.country || '—')}</td><td>${esc(planName(b.plan))}</td><td>${pill(b.status)}</td><td class="num">${b.records ?? '—'}</td><td>${fmtDate(b.lastActivity)}</td><td class="note">${esc(b.notes || '')}</td>
      <td class="actions-cell"><button class="btn btn-secondary btn-sm" data-biz-edit="${esc(b.id)}">Manage</button></td></tr>`).join('');
    return `<div class="pagehead"><div><h1>Businesses</h1><p class="sub-t">Every workspace on FinAcctBook, with its plan and status.</p></div></div>
    <section class="panel" aria-label="Business list">${rows ? `<div class="tablewrap"><table><thead><tr><th>Business</th><th>Country</th><th>Plan</th><th>Status</th><th class="num">Transactions</th><th>Last activity</th><th>Notes</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
      : empty('biz', 'No businesses yet', 'Workspaces appear here once customers create them.')}</section>`;
  }

  function plans() {
    const rev = M.revenue(S.biz, PLANS);
    return `<div class="pagehead"><div><h1>Plans</h1><p class="sub-t">What you sell and what each plan earns. The same catalogue feeds the landing page pricing.</p></div></div>
    <div class="plan-grid">${PLANS.map((p) => { const r = rev.byPlan[p.id]; return `<section class="plan-card" aria-labelledby="pl-${p.id}"><h2 id="pl-${p.id}">${esc(p.name)}${p.popular ? ' <span class="pill ok">Most popular</span>' : ''}</h2><div class="p">${money(p.price)}<span class="note"> / ${esc(p.unit)}</span></div>
      <ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul><p class="note" style="margin-top:12px">${r.count} business${r.count === 1 ? '' : 'es'} · ${money(r.mrr)} MRR</p></section>`; }).join('')}</div>
    <p class="note" style="margin-top:14px">Prices are placeholders. Edit <code>plans.js</code> to change them everywhere.</p>`;
  }

  function activity() {
    return `<div class="pagehead"><div><h1>Activity</h1><p class="sub-t">A record of changes made in this console.</p></div>${S.log.length ? `<button class="btn btn-secondary" data-log-clear>Clear log</button>` : ''}</div>
    <section class="panel" aria-label="Activity log">${S.log.length ? `<div class="tablewrap"><table><thead><tr><th>When</th><th>Action</th><th>Detail</th></tr></thead><tbody>${S.log.map((a) => `<tr><td>${fmtTime(a.at)}</td><td>${esc(a.action)}</td><td>${esc(a.detail)}</td></tr>`).join('')}</tbody></table></div>` : empty('clock', 'No activity yet', 'Status changes and deletions you make here are recorded.')}</section>`;
  }

  function settings() {
    const cfg = window.TUROBOOK_CONFIG || {};
    return `<div class="pagehead"><div><h1>Settings</h1><p class="sub-t">Data source, access and exports.</p></div></div>
    <section class="panel" aria-labelledby="h-src"><h2 id="h-src">Data source</h2><dl class="kv">
      <dt>Mode</dt><dd>${LOCAL ? '<span class="pill warn">Local preview</span> Only data stored in this browser is visible.' : '<span class="pill ok">Connected</span> Reading through the admin adapter.'}</dd>
      <dt>Supabase URL</dt><dd>${cfg.supabaseUrl ? esc(cfg.supabaseUrl) : '<span class="note">Not set (app/config.js)</span>'}</dd>
      <dt>Sign-in</dt><dd>${LOCAL ? '<span class="note">None. This preview is not protected.</span>' : 'Handled by the adapter.'}</dd>
      <dt>Leads</dt><dd>${S.leads.length}</dd><dt>Businesses</dt><dd>${S.biz.length}</dd><dt>Activity entries</dt><dd>${S.log.length}</dd></dl></section>
    <section class="panel" style="margin-top:14px" aria-labelledby="h-go"><h2 id="h-go">Before going live</h2><ol class="steps-list">
      <li>Run <code>docs/supabase-leads.sql</code> in your Supabase project: it adds the <code>turobook_leads</code> table (public insert only, admin-only read) that the landing page form posts to.</li>
      <li>Accounts and read-only access to customers' books already live in the app's <b>Admin</b> page (admins only). This console is for leads, plans and revenue.</li>
      <li>Write an adapter with the same methods as the local one that signs in an admin and reads <code>turobook_leads</code> through Row Level Security, then set <code>window.TUROBOOK_ADMIN_REPO</code>.</li>
      <li>Never put the service-role key in browser code. Host this page behind sign-in.</li></ol></section>
    <section class="panel" style="margin-top:14px" aria-labelledby="h-ex"><h2 id="h-ex">Export</h2><p class="sub-t" style="margin-bottom:12px">Download everything this console can see.</p><button class="btn btn-secondary" data-export-all>${icon('download')}Download admin data (JSON)</button></section>`;
  }

  const VIEWS = { overview, leads, businesses, plans, activity, settings };

  /* ---------- Shell ---------- */
  document.getElementById('nav').innerHTML = NAV.map(([id, l, ic]) => `<a href="#/${id}" data-id="${id}">${icon(ic)}<span>${l}</span></a>`).join('');
  document.getElementById('modePill').textContent = repo.label || (LOCAL ? 'Local preview' : 'Connected');
  document.getElementById('modePill').classList.toggle('live', !LOCAL);
  document.getElementById('modeFoot').innerHTML = LOCAL ? 'Local preview · this browser only<br>No sign-in on this page' : 'Connected';
  document.getElementById('banner').innerHTML = LOCAL ? `<div class="banner" role="note">${icon('alert')}<span><b>Local preview.</b> You only see leads and data stored in this browser, and this page has no sign-in. Connect Supabase and add a protected admin adapter before using it for real customers. Do not publish it without authentication.</span></div>` : '';

  async function route() {
    const id = (location.hash.replace(/^#\/?/, '') || 'overview').split('?')[0], fn = VIEWS[id] || overview, cur = VIEWS[id] ? id : 'overview';
    view.setAttribute('aria-busy', 'true');
    try { await load(); } catch { view.innerHTML = `<div class="panel">${empty('alert', 'Could not load data', 'Check the connection and reload the page.')}</div>`; view.setAttribute('aria-busy', 'false'); return; }
    view.innerHTML = fn(); view.setAttribute('aria-busy', 'false');
    document.getElementById('crumb').textContent = TITLES[cur]; document.title = `${TITLES[cur]} · FinAcctBook Admin`;
    document.querySelectorAll('#nav a').forEach((a) => (a.dataset.id === cur ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    closeMenu(); window.scrollTo(0, 0);
  }
  const reload = async () => { await load(); const cur = (location.hash.replace(/^#\/?/, '') || 'overview').split('?')[0]; view.innerHTML = (VIEWS[cur] || overview)(); };

  const sidebar = document.getElementById('sidebar'), scrim = document.getElementById('scrim'), toggle = document.getElementById('menuToggle');
  function closeMenu() { sidebar.classList.remove('open'); scrim.hidden = true; toggle.setAttribute('aria-expanded', 'false'); }
  toggle.addEventListener('click', () => { const o = sidebar.classList.toggle('open'); scrim.hidden = !o; toggle.setAttribute('aria-expanded', String(o)); });
  scrim.addEventListener('click', closeMenu); document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

  function manageDialog(b) {
    const d = document.createElement('dialog'); d.className = 'dlg narrow'; d.setAttribute('aria-labelledby', 'bm-title');
    d.innerHTML = `<form method="dialog" class="dlg-body" novalidate><div class="dlg-head"><h2 id="bm-title">Manage ${esc(b.name)}</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      <div class="fieldgrid"><div class="field"><label for="bm-plan">Plan</label><select id="bm-plan">${PLANS.map((p) => `<option value="${p.id}" ${p.id === b.plan ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="bm-status">Status</label><select id="bm-status">${M.BIZ_STATUSES.map((s) => `<option ${s === b.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
        <div class="field full"><label for="bm-notes">Internal notes</label><input id="bm-notes" value="${esc(b.notes || '')}" maxlength="300"></div></div>
      <p id="bm-err" class="err" role="alert" hidden></p><div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" data-save>Save changes</button></div></form>`;
    document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
    d.addEventListener('click', async (e) => {
      const btn = e.target.closest('button'); if (!btn) return; if (btn.hasAttribute('data-close')) return d.close(); if (!btn.hasAttribute('data-save')) return;
      const patch = { plan: d.querySelector('#bm-plan').value, status: d.querySelector('#bm-status').value, notes: d.querySelector('#bm-notes').value.trim() };
      try {
        await repo.updateBusiness(b.id, patch);
        const changes = [patch.plan !== b.plan && `plan ${planName(b.plan)} to ${planName(patch.plan)}`, patch.status !== b.status && `status ${b.status} to ${patch.status}`, patch.notes !== (b.notes || '') && 'notes'].filter(Boolean);
        if (changes.length) await repo.log('Business updated', `${b.name}: ${changes.join(', ')}`);
      } catch { const er = d.querySelector('#bm-err'); er.textContent = 'Could not save. Check storage or the connection and try again.'; er.hidden = false; return; }
      d.close(); await reload(); toast('Business updated');
    });
  }

  view.addEventListener('click', async (e) => {
    const q = (s) => e.target.closest(s);
    if (q('[data-export-leads]')) { if (!S.leads.length) return toast('No leads to export'); downloadCSV('finacctbook-leads.csv', [['Email', 'Name', 'Vehicles', 'Plan interest', 'Status', 'Source', 'Received'], ...S.leads.map((l) => [l.email, l.name, l.vehicles, planName(l.plan), l.status, l.source, l.createdAt])]); }
    if (q('[data-lead-del]')) { const l = S.leads.find((x) => x.id === q('[data-lead-del]').dataset.leadDel); if (l && confirm(`Delete the lead ${l.email}? This cannot be undone.`)) { await repo.deleteLead(l.id); await repo.log('Lead deleted', l.email); await reload(); toast('Lead deleted'); } }
    if (q('[data-biz-edit]')) { const b = S.biz.find((x) => x.id === q('[data-biz-edit]').dataset.bizEdit); if (b) manageDialog(b); }
    if (q('[data-log-clear]') && confirm('Clear the activity log? This cannot be undone.')) { await repo.clearLog(); await reload(); toast('Log cleared'); }
    if (q('[data-export-all]')) { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), mode: repo.mode, leads: S.leads, businesses: S.biz, activity: S.log }, null, 2)], { type: 'application/json' })); el.download = `finacctbook-admin-${today()}.json`; el.click(); URL.revokeObjectURL(el.href); }
  });
  view.addEventListener('change', async (e) => {
    if (e.target.id === 'f-status') { F.status = e.target.value; document.getElementById('lead-table').innerHTML = leadTable(filteredLeads()); }
    if (e.target.dataset && e.target.dataset.leadStatus) {
      const l = S.leads.find((x) => x.id === e.target.dataset.leadStatus), prev = l.status, next = e.target.value;
      try { await repo.updateLead(l.id, { status: next }); await repo.log('Lead status', `${l.email}: ${prev} to ${next}`); await reload(); toast(`Marked ${next}`); } catch { e.target.value = prev; toast('Could not update the lead'); }
    }
  });
  const filteredLeads = () => { const q = F.q.toLowerCase(); return S.leads.filter((l) => (!F.status || l.status === F.status) && (!q || [l.email, l.name].some((x) => String(x || '').toLowerCase().includes(q)))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); };
  view.addEventListener('input', (e) => { if (e.target.id === 'f-q') { F.q = e.target.value; document.getElementById('lead-table').innerHTML = leadTable(filteredLeads()); } });

  window.addEventListener('hashchange', route); route();
})();
