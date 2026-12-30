'use strict';
/* General ledger: journal lines with filters, totals, CSV export, and manual journals. */
(function () {
  const L = window.Ledger;
  let f = { from: '', to: '', q: '', source: '' };
  const srcOf = (j) => j.source || (String(j.ref).startsWith('BANK-') ? 'Bank match' : 'Transaction');

  function filtered() {
    const q = f.q.toLowerCase();
    return data.journals.filter((j) => (!f.from || j.date >= f.from) && (!f.to || j.date <= f.to) && (!f.source || srcOf(j) === f.source))
      .flatMap((j) => j.lines.map((l) => ({ j, l })))
      .filter(({ j, l }) => !q || [j.ref, l.account, l.description, j.description].some((x) => String(x || '').toLowerCase().includes(q)))
      .sort((a, b) => a.j.date.localeCompare(b.j.date) || String(a.j.ref).localeCompare(String(b.j.ref)));
  }

  function table() {
    const rows = filtered(), dr = L.r2(rows.reduce((a, r) => a + r.l.debit, 0)), cr = L.r2(rows.reduce((a, r) => a + r.l.credit, 0));
    const body = rows.map(({ j, l }, i) => [j, l, !i || rows[i - 1].j !== j]).map(([j, l, first]) => `<tr><td>${first ? esc(j.date) : ''}</td><td>${first ? `<b>${esc(j.ref)}</b>` : ''}</td><td>${first ? `<span class="pill">${esc(srcOf(j))}</span>` : ''}</td><td>${esc(l.account)}</td><td>${esc(l.description || j.description || '')}</td>
      <td class="num">${l.debit ? money(l.debit) : ''}</td><td class="num">${l.credit ? money(l.credit) : ''}</td>
      <td class="actions-cell">${first ? `<button class="btn btn-secondary btn-sm" data-edit-journal="${esc(j.ref)}" aria-label="Edit journal ${esc(j.ref)}">Edit</button>` : ''}${first && L.journalHistory(data.journalLog, j.ref).length ? ` <button class="btn btn-secondary btn-sm" data-gl-history="${esc(j.ref)}" aria-label="History of journal ${esc(j.ref)}">History</button>` : ''}${first && j.manual ? ` <button class="btn-ghost" data-del-journal="${esc(j.ref)}" aria-label="Delete journal ${esc(j.ref)}">${icon('trash')}</button>` : ''}</td></tr>`).join('');
    return `<section class="panel" aria-label="Journal lines">${rows.length
      ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Journal</th><th>Source</th><th>Account</th><th>Description</th><th class="num">Debit</th><th class="num">Credit</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${body}</tbody>
         <tfoot><tr><td colspan="5"><b>Totals</b> <span class="pill ${dr === cr ? 'ok' : 'bad'}">${dr === cr ? 'Balanced' : 'Out of balance'}</span></td><td class="num"><b>${money(dr)}</b></td><td class="num"><b>${money(cr)}</b></td><td></td></tr></tfoot></table></div>`
      : `<div class="empty">${icon('ledger')}<h3>${data.journals.length ? 'No journal lines match' : 'No journals yet'}</h3><p>${data.journals.length ? 'Adjust the filters.' : 'Posting a transaction or creating a manual journal adds lines here.'}</p></div>`}</section>`;
  }

  function view() {
    const sources = [...new Set(data.journals.map(srcOf))].sort();
    return `
    <div class="pagehead"><div><h1>General ledger</h1><p class="sub-t">Posted double-entry journal lines and manual general journals. Manual journals are independent of customer and supplier records.</p></div>
      <div class="actions"><button class="btn btn-secondary" data-gl-history="">History</button><button class="btn btn-secondary" data-gl-export>Export ledger CSV</button><button class="btn btn-primary" data-gl-new>${icon('plus')}Create journal</button></div></div>
    <section class="panel" aria-label="Filters" style="margin-bottom:14px"><div class="fieldgrid filt">
      <div class="field"><label for="gl-from">From date</label><input id="gl-from" type="date" value="${f.from}"></div><div class="field"><label for="gl-to">To date</label><input id="gl-to" type="date" value="${f.to}"></div>
      <div class="field"><label for="gl-src">Source</label><select id="gl-src"><option value="">All sources</option>${sources.map((s) => `<option ${s === f.source ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
      <div class="field"><label for="gl-q">Search</label><input id="gl-q" type="search" value="${esc(f.q)}" placeholder="Reference, account or description"></div></div></section>
    <div id="gl-table">${table()}</div>`;
  }

  const accOpts = (sel) => `${data.accounts.map((a) => `<option value="${esc(a.name)}" ${a.name === sel ? 'selected' : ''}>${esc(acctLabel(a))}</option>`).join('')}<option value="__new">+ Add new account…</option>`;
  function lineRow(x = {}) {
    return `<tr class="jl"><td><select class="jl-acc" aria-label="Account"><option value="">— Account —</option>${accOpts(x.account)}</select></td>
      <td><input class="jl-desc" aria-label="Line description" value="${esc(x.description || '')}"></td>
      <td><input class="jl-dr num-in" aria-label="Debit" type="number" min="0" step="0.01" value="${x.debit || ''}"></td><td><input class="jl-cr num-in" aria-label="Credit" type="number" min="0" step="0.01" value="${x.credit || ''}"></td>
      <td><button type="button" class="btn-ghost" data-rm aria-label="Remove line">${icon('trash')}</button></td></tr>`;
  }
  const readLines = (d) => [...d.querySelectorAll('tr.jl')].map((tr) => ({ account: tr.querySelector('.jl-acc').value, description: tr.querySelector('.jl-desc').value, debit: Number(tr.querySelector('.jl-dr').value) || 0, credit: Number(tr.querySelector('.jl-cr').value) || 0 }));

  /* What every journal looked like before it was changed or removed: one journal (`ref`), or all of them. */
  function openHistory(ref) {
    const list = ref ? L.journalHistory(data.journalLog, ref) : data.journalLog.slice().reverse();
    const lines = (title, j) => `<h4 style="margin:12px 0 4px">${title}</h4><p class="note">${esc(j.ref)} · ${esc(j.date)}${j.description ? ` · ${esc(j.description)}` : ''}</p>
      <div class="tablewrap"><table><thead><tr><th>Account</th><th>Description</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>${j.lines.map((l) => `<tr><td>${esc(l.account)}</td><td>${esc(l.description)}</td><td class="num">${l.debit ? money(l.debit) : ''}</td><td class="num">${l.credit ? money(l.credit) : ''}</td></tr>`).join('')}</tbody></table></div>`;
    const item = (e, i) => { const j = e.after || e.before, gone = e.action === 'Deleted' && e.before.manual && !data.journals.some((x) => x.ref === e.before.ref);
      return `<details class="jh" ${i === 0 ? 'open' : ''}><summary><b>${esc(j.ref)}</b> <span class="pill ${e.action === 'Deleted' ? 'bad' : e.action === 'Edited' ? 'warn' : 'ok'}">${e.action}</span> <span class="note">${esc(new Date(e.at).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' }))}${j.source ? ` · ${esc(j.source)}` : ''}</span></summary>
        ${e.before ? lines(e.after ? 'Before' : 'What was deleted', e.before) : ''}${e.after ? lines(e.before ? 'After' : 'Restored as', e.after) : ''}${gone ? `<button type="button" class="btn btn-secondary btn-sm" style="margin-top:10px" data-restore-journal="${esc(e.id)}">Restore this journal</button>` : ''}</details>`; };
    const d = document.createElement('dialog'); d.className = 'dlg'; d.setAttribute('aria-labelledby', 'jh-title');
    d.innerHTML = `<div class="dlg-body"><div class="dlg-head"><h2 id="jh-title">${ref ? `History of ${esc(ref)}` : 'Journal history'}</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      ${list.length ? list.slice(0, 200).map(item).join('') + (list.length > 200 ? `<p class="note">Showing the latest 200 of ${list.length} changes.</p>` : '') : '<p class="note">No changes yet. When a journal is edited or deleted, the earlier version is kept here.</p>'}
      <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Close</button></div></div>`;
    document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-close')) return d.close(); if (!b.dataset.restoreJournal) return;
      const j = data.journalLog.find((x) => x.id === b.dataset.restoreJournal).before, missing = j.lines.find((l) => !data.accounts.some((a) => a.name === l.account));
      d.close();
      if (missing) return toast(`The account "${missing.account}" no longer exists. Add it in Chart of accounts, then restore again.`);
      const back = L.buildManualJournal(j.ref, j.date, j.description, j.lines); logJournal(null, back); data.journals.push(back); store.save(data); route(); toast('Journal restored');
    });
  }

  /* Edit from the ledger: manual journals here, everything else where it was entered, so a journal can never disagree with its source. */
  function editJournal(ref) {
    const j = data.journals.find((x) => x.ref === ref); if (!j) return;
    if (j.manual) { const why = L.journalLock(ref, data.reconciliations, data.bank); return why ? toast(why) : openJournal(j); }
    const t = data.transactions.find((x) => x.status === 'Posted' && (x._postedRef || x.reference) === ref);
    if (t) return window.openReviewById(t.id);
    if (data.payRuns.some((r) => r.ref === ref)) { location.hash = '#/payrolloverview'; return toast('This journal comes from a pay run. Edit the pay run here.'); }
    if (data.transactions.some((x) => x.payRef === ref) && !/^BANK-/.test(ref)) return toast('This journal records a payment. Use Undo payment on the bill, invoice or transaction, then record it again.');
    location.hash = '#/bank'; toast('This journal comes from a bank transaction. Undo it here, then post it again.');
  }

  function openJournal(old) {
    const d = document.createElement('dialog'); d.className = 'dlg'; d.setAttribute('aria-labelledby', 'mj-title');
    d.innerHTML = `<form method="dialog" class="dlg-body" novalidate><div class="dlg-head"><h2 id="mj-title">${old ? 'Edit manual journal' : 'Create manual journal'}</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      <div class="fieldgrid"><div class="field"><label for="mj-ref">Journal reference</label><input id="mj-ref" value="${old ? esc(old.ref) : 'MJ-' + Date.now().toString(36).toUpperCase().slice(-6)}"></div><div class="field"><label for="mj-date">Date</label><input id="mj-date" type="date" value="${old ? esc(old.date) : today()}"></div>
      <div class="field full"><label for="mj-desc">Description</label><input id="mj-desc" value="${old ? esc(old.description || '') : ''}" placeholder="e.g. Owner investment, depreciation adjustment"></div></div>
      <h3 class="dlg-h3">Lines</h3><div class="tablewrap"><table class="lines" style="min-width:640px"><thead><tr><th>Account</th><th>Description</th><th class="num">Debit</th><th class="num">Credit</th><th><span class="sr">Remove</span></th></tr></thead><tbody id="jl-rows">${old ? old.lines.map((l) => lineRow({ ...l, description: l.description === old.description ? '' : l.description })).join('') : lineRow() + lineRow()}</tbody>
        <tfoot><tr><td colspan="2"><b>Totals</b></td><td class="num" id="t-dr">$0.00</td><td class="num" id="t-cr">$0.00</td><td></td></tr></tfoot></table></div>
      <button type="button" class="btn btn-secondary btn-sm" data-add style="margin-top:8px">${icon('plus')}Add line</button>
      <p id="mj-diff" class="note" style="margin-top:10px" aria-live="polite"></p><p id="mj-warn" class="callout" role="status" style="display:none"></p><p id="mj-err" class="err" role="alert" hidden></p>
      <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" data-post>${old ? 'Save changes' : 'Post journal'}</button></div></form>`;
    document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
    const upd = () => { const ls = readLines(d), dr = L.r2(ls.reduce((a, l) => a + l.debit, 0)), cr = L.r2(ls.reduce((a, l) => a + l.credit, 0));
      d.querySelector('#t-dr').textContent = money(dr); d.querySelector('#t-cr').textContent = money(cr);
      d.querySelector('#mj-diff').textContent = dr === cr ? (dr ? 'Balanced.' : '') : `Out of balance by ${money(Math.abs(dr - cr))}.`;
      const w = L.depreciationWarning(ls, data.accounts), box = d.querySelector('#mj-warn'); if (box.textContent !== w) box.textContent = w; box.style.display = w ? '' : 'none'; };
    d.addEventListener('input', upd); upd();
    d.addEventListener('change', (e) => {
      if (!e.target.classList || !e.target.classList.contains('jl-acc') || e.target.value !== '__new') return;
      const sel = e.target; sel.value = '';
      window.addAccountInline('asset', (acc) => {
        d.querySelectorAll('.jl-acc').forEach((x) => { const cur = x === sel && acc ? acc.name : x.value; x.innerHTML = `<option value="">— Account —</option>${accOpts(cur)}`; });
        if (acc) sel.value = acc.name; upd();
      }, { all: true });
    });
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-close')) return d.close();
      if (b.hasAttribute('data-add')) { d.querySelector('#jl-rows').insertAdjacentHTML('beforeend', lineRow()); return; }
      if (b.hasAttribute('data-rm')) { b.closest('tr').remove(); return upd(); }
      if (!b.hasAttribute('data-post')) return;
      const fail = (m) => { const er = d.querySelector('#mj-err'); er.textContent = m; er.hidden = false; };
      try {
        const ref = d.querySelector('#mj-ref').value.trim();
        if (data.journals.some((j) => j.ref === ref && !(old && j.ref === old.ref))) return fail('A journal with this reference already exists.');
        const j = L.buildManualJournal(ref, d.querySelector('#mj-date').value, d.querySelector('#mj-desc').value.trim(), readLines(d)), warn = L.depreciationWarning(j.lines, data.accounts);
        if (warn && !confirm(`${warn}\n\nPress Cancel to go back and fix it. Press OK only if this is an opening balance or a correction.`)) return;
        const at = old ? data.journals.findIndex((x) => x.ref === old.ref) : -1;
        if (at >= 0) { logJournal(data.journals[at], j); data.journals[at] = { ...old, ...j }; } else data.journals.push(j);
      } catch (err) { return fail(err.message); }
      d.close(); store.save(data); route(); toast(old ? 'Journal updated' : 'Journal posted');
    });
  }

  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { ledger: view });
  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    change(e) {
      const m = { 'gl-from': 'from', 'gl-to': 'to', 'gl-src': 'source' }[e.target.id]; if (m) { f[m] = e.target.value; route(); }
    },
    click(e) {
      const q = (s) => e.target.closest(s);
      if (q('[data-gl-new]')) openJournal();
      if (q('[data-gl-export]')) { const rows = filtered(); if (!rows.length) return toast('Nothing to export'); downloadCSV('finacctbook-ledger.csv', [['Date', 'Journal', 'Source', 'Account', 'Description', 'Debit', 'Credit'], ...rows.map(({ j, l }) => [j.date, j.ref, srcOf(j), l.account, l.description || j.description, l.debit, l.credit])]); }
      if (q('[data-gl-history]')) openHistory(q('[data-gl-history]').dataset.glHistory);
      if (q('[data-edit-journal]')) editJournal(q('[data-edit-journal]').dataset.editJournal);
      if (q('[data-del-journal]')) { const ref = q('[data-del-journal]').dataset.delJournal, why = L.journalLock(ref, data.reconciliations, data.bank); if (why) return toast(why); if (confirm(`Delete manual journal ${ref}? You can restore it later from History.`)) { dropJournal(ref); store.save(data); route(); toast('Journal deleted'); } }
    },
  });
  /* search updates only the table so the input keeps focus while typing */
  document.addEventListener('input', (e) => { if (e.target.id === 'gl-q') { f.q = e.target.value; document.getElementById('gl-table').innerHTML = table(); } });
})();
