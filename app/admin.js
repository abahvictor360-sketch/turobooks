'use strict';
/* Admin page: Turobook accounts and read-only access to their books.
   Loaded only for admins (see supabase-repo.js). The database enforces access too:
   turobook_admin_users() refuses non-admins, and admins can read but never write other users' rows. */
(function () {
  const A = window.TUROBOOK_ADMIN;
  if (!A) return;
  (window.TB_ADMIN_NAV = window.TB_ADMIN_NAV || []).push({ id: 'admin', label: 'Admin', icon: 'people' });

  const when = (t) => (t ? new Date(t).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const size = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

  async function fill() {
    const box = document.getElementById('admin-users'); if (!box) return;
    const { data: users, error } = await A.listUsers();
    if (!document.body.contains(box)) return;
    if (error) { box.innerHTML = `<p class="err" role="alert">Could not load accounts: ${esc(error.message)}</p>`; return; }
    document.getElementById('admin-count').textContent = `${users.length} account${users.length === 1 ? '' : 's'}`;
    if (!users.length) { box.innerHTML = `<div class="empty">${icon('people')}<h3>No accounts yet</h3><p>Accounts appear here after someone signs in for the first time.</p></div>`; return; }
    const rows = users.map((u) => `<tr>
      <td>${esc(u.email)}${u.owner === A.userId ? ' <span class="pill">You</span>' : ''}</td>
      <td>${esc(u.business_name || '—')}</td>
      <td>${when(u.signed_up)}</td><td>${when(u.last_sign_in)}</td><td>${when(u.updated_at)}</td>
      <td class="num">${u.transactions}</td><td class="num">${u.journals}</td><td class="num">${u.vehicles}</td><td class="num">${size(u.bytes)}</td>
      <td>${u.owner === A.userId ? '' : `<a class="btn btn-secondary btn-sm" href="${A.viewUrl(u.owner)}" target="_blank" rel="noopener">View books<span class="sr"> of ${esc(u.email)} (opens in a new tab)</span></a>`}</td></tr>`).join('');
    box.innerHTML = `<div class="tablewrap"><table><thead><tr><th>Email</th><th>Business</th><th>Signed up</th><th>Last sign-in</th><th>Last saved</th>
      <th class="num">Transactions</th><th class="num">Journals</th><th class="num">Vehicles</th><th class="num">Size</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function view() {
    setTimeout(fill);
    return `<div class="pagehead"><div><h1>Admin</h1><p class="sub-t">Turobook accounts. Opening someone's books is read-only: nothing you change there is saved.</p></div></div>
    <section class="panel" aria-labelledby="h-accts"><h2 id="h-accts">Accounts <span class="sub-t" id="admin-count"></span></h2>
      <div id="admin-users" aria-live="polite"><p class="sub-t" role="status">Loading accounts…</p></div></section>`;
  }
  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { admin: view });
})();
