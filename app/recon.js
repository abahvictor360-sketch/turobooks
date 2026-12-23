'use strict';
/* Bank reconciliation: tick ledger bank lines against a statement until the difference is zero, then lock them. */
(function () {
  const L = window.Ledger, DEFAULT = 'Business bank account';
  let stmtDate = '', stmtBal = '', checked = new Set(), acct = DEFAULT;
  const acctRec = () => data.accounts.find((a) => a.name === acct);
  const isCard = () => (acctRec() || {}).type === 'Liability';   // a card statement shows what is owed, so credits count as positive
  const accOptions = () => { const l = L.bankAccounts(data.accounts); if (!l.some((a) => a.name === acct)) acct = (l[0] || { name: DEFAULT }).name; return l.map((a) => `<option value="${esc(a.name)}" ${a.name === acct ? 'selected' : ''}>${esc(a.name)}</option>`).join('') + '<option value="__newbank">+ Add new bank account…</option>'; };

  const allLines = () => data.journals.flatMap((j) => j.lines.map((l, i) => ({ key: `${j.ref}#${i}`, date: j.date, ref: j.ref, desc: l.description || j.description || '', amount: L.r2(isCard() ? l.credit - l.debit : l.debit - l.credit), account: l.account }))).filter((x) => x.account === acct);
  const reconciledKeys = () => new Set(data.reconciliations.flatMap((r) => r.keys));
  function calc() {
    const rk = reconciledKeys(), all = allLines(), date = stmtDate || today();
    const opening = L.r2(all.filter((x) => rk.has(x.key)).reduce((a, x) => a + x.amount, 0));
    const open = all.filter((x) => !rk.has(x.key) && x.date <= date).sort((a, b) => a.date.localeCompare(b.date));
    const tick = open.filter((x) => checked.has(x.key)), cleared = L.r2(opening + tick.reduce((a, x) => a + x.amount, 0));
    const bal = stmtBal === '' ? null : Number(stmtBal), diff = bal === null ? null : L.r2(bal - cleared);
    return { opening, open, tick, cleared, bal, diff, ledger: L.r2(all.reduce((a, x) => a + x.amount, 0)) };
  }
  const summary = (c) => `<div class="grid stats" style="grid-template-columns:repeat(4,minmax(0,1fr))">
    <div class="panel stat"><div class="label">Ledger balance</div><div class="value">${money(c.ledger)}</div></div>
    <div class="panel stat"><div class="label">Cleared balance</div><div class="value">${money(c.cleared)}</div><div class="note">${c.tick.length} line${c.tick.length === 1 ? '' : 's'} ticked</div></div>
    <div class="panel stat"><div class="label">Statement balance</div><div class="value">${c.bal === null ? '—' : money(c.bal)}</div></div>
    <div class="panel stat"><div class="label">Difference</div><div class="value">${c.diff === null ? '—' : money(c.diff)}</div><div class="note ${c.diff === 0 ? 'ok' : 'warn'}">${c.diff === null ? 'Enter the statement balance' : c.diff === 0 ? 'Ready to finish' : 'Must be zero to finish'}</div></div></div>`;
  const canFinish = (c) => c.diff !== null && Math.abs(c.diff) < 0.005 && c.tick.length > 0;

  function view() {
    const opts = accOptions(), c = calc();
    const rows = c.open.map((x) => `<tr><td><input type="checkbox" data-tick="${esc(x.key)}" ${checked.has(x.key) ? 'checked' : ''} aria-label="Cleared: ${esc(x.ref)} ${money(x.amount)}"></td><td>${esc(x.date)}</td><td>${esc(x.ref)}</td><td class="wrap-cell">${esc(x.desc)}</td><td class="num ${x.amount > 0 ? 'in' : ''}">${x.amount > 0 ? '+' : ''}${money(x.amount)}</td></tr>`).join('');
    const hist = data.reconciliations.filter((r) => (r.account || DEFAULT) === acct).reverse().map((r, i) => `<tr><td>${esc(r.statementDate)}</td><td class="num">${money(r.statementBalance)}</td><td class="num">${r.keys.length}</td><td>${esc(r.createdAt.slice(0, 10))}</td><td class="actions-cell">${i === 0 ? `<button class="btn btn-secondary btn-sm" data-undo-recon="${esc(r.id)}">Undo</button>` : ''}</td></tr>`).join('');
    return `<div class="pagehead"><div><h1>Bank reconciliation</h1><p class="sub-t">Match your ledger's bank account to a bank statement. Reconciled lines are locked in.</p></div></div>
    <section class="panel" style="margin-bottom:14px" aria-label="Statement"><div class="fieldgrid"><div class="field"><label for="rc-acct">Bank or card account</label><select id="rc-acct">${opts}</select></div><div class="field"><label for="rc-date">Statement end date</label><input id="rc-date" type="date" value="${stmtDate || today()}"></div>
      <div class="field"><label for="rc-bal">Statement ending balance</label><input id="rc-bal" type="number" step="0.01" value="${esc(stmtBal)}" placeholder="0.00"></div></div></section>
    <div id="rc-sum">${summary(c)}</div>
    <section class="panel" style="margin-top:14px" aria-label="Unreconciled bank lines"><div class="split"><h2 style="margin:0">Unreconciled ledger lines</h2>
      <div class="actions"><button class="btn btn-secondary btn-sm" data-rc-all ${c.open.length ? '' : 'disabled'}>Select all</button><button class="btn btn-secondary btn-sm" data-rc-none ${c.tick.length ? '' : 'disabled'}>Clear</button><button class="btn btn-primary btn-sm" id="rc-finish" data-rc-finish ${canFinish(c) ? '' : 'disabled'}>Finish reconciliation</button></div></div>
      ${rows ? `<div class="tablewrap"><table><thead><tr><th><span class="sr">Cleared</span></th><th>Date</th><th>Journal</th><th>Description</th><th class="num">Amount</th></tr></thead><tbody>${rows}</tbody></table></div>`
             : `<div class="empty">${icon('bank')}<h3>${allLines().length ? 'Everything up to this date is reconciled' : 'No bank activity in the ledger yet'}</h3><p>${allLines().length ? 'Pick a later statement date to continue.' : 'Matched deposits, payments and manual journals that touch the bank account appear here.'}</p></div>`}</section>
    ${hist ? `<section class="panel" style="margin-top:14px"><h2>Reconciliation history</h2><div class="tablewrap"><table><thead><tr><th>Statement date</th><th class="num">Statement balance</th><th class="num">Lines</th><th>Completed</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${hist}</tbody></table></div></section>` : ''}`;
  }
  const refresh = () => { const c = calc(); document.getElementById('rc-sum').innerHTML = summary(c); const f = document.getElementById('rc-finish'); if (f) f.disabled = !canFinish(c); };

  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { reconciliation: view });
  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    change(e) {
      if (e.target.id === 'rc-acct' && e.target.value === '__newbank') { return window.addAccountInline('asset', (a) => { if (a) { acct = a.name; checked = new Set(); stmtBal = ''; } route(); }, { chooser: true }); }
      if (e.target.id === 'rc-acct') { acct = e.target.value; checked = new Set(); stmtBal = ''; route(); }
      if (e.target.id === 'rc-date') { stmtDate = e.target.value; checked = new Set(); route(); }
      if (e.target.dataset && e.target.dataset.tick) { e.target.checked ? checked.add(e.target.dataset.tick) : checked.delete(e.target.dataset.tick); refresh(); }
    },
    click(e) {
      const q = (s) => e.target.closest(s);
      if (q('[data-rc-all]')) { calc().open.forEach((x) => checked.add(x.key)); route(); }
      if (q('[data-rc-none]')) { checked = new Set(); route(); }
      if (q('[data-rc-finish]')) {
        const c = calc(); if (!canFinish(c)) return;
        data.reconciliations.push({ id: uid(), statementDate: stmtDate || today(), statementBalance: c.bal, keys: c.tick.map((x) => x.key), account: acct, createdAt: new Date().toISOString() });
        checked = new Set(); stmtBal = ''; store.save(data); route(); toast('Reconciliation completed');
      }
      if (q('[data-undo-recon]')) { data.reconciliations = data.reconciliations.filter((r) => r.id !== q('[data-undo-recon]').dataset.undoRecon); store.save(data); route(); toast('Reconciliation undone'); }
    },
  });
  document.addEventListener('input', (e) => { if (e.target.id === 'rc-bal') { stmtBal = e.target.value; refresh(); } });
})();
