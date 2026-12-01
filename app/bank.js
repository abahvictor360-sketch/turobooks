'use strict';
/* Bank Transactions: import CSV, filter, match deposits to posted Turo receivables (Dr bank / Cr Turo receivable). */
(function () {
  const L = window.Ledger;
  let filter = 'all';
  const FILTERS = [['all', 'All'], ['unmatched', 'Unmatched'], ['matched', 'Matched']];

  function view() {
    const all = data.bank, shown = all.filter((b) => filter === 'all' || (filter === 'matched') === !!b.matched)
      .slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const unmatched = all.filter((b) => !b.matched && b.amount > 0);
    const rows = shown.map((b) => {
      const tx = b.matchedTo && data.transactions.find((t) => t.id === b.matchedTo);
      const action = b.matched
        ? `<button class="btn btn-secondary btn-sm" data-unmatch="${esc(b.id)}">Unmatch</button>`
        : (b.amount > 0 ? `<button class="btn btn-secondary btn-sm" data-match="${esc(b.id)}">Match</button>` : '') + ` <button class="btn-ghost" data-rmbank="${esc(b.id)}" aria-label="Remove row ${esc(b.desc)}">${icon('trash')}</button>`;
      return `<tr><td>${esc(b.date)}</td><td>${esc(b.desc)}</td><td class="num ${b.amount > 0 ? 'in' : ''}">${b.amount > 0 ? '+' : ''}${money(b.amount)}</td>
        <td>${b.matched ? `<span class="pill ok">Matched</span> <span class="note">${tx ? esc(tx.reference) : ''}</span>` : '<span class="pill warn">Unmatched</span>'}</td><td>${action}</td></tr>`;
    }).join('');
    return `
    <div class="pagehead"><div><h1>Bank Transactions</h1><p class="sub-t">Import and review bank activity, then match deposits to Turo receivables.</p></div>
      <label class="btn btn-primary" for="bankInput">${icon('upload')}Import CSV<input id="bankInput" type="file" accept=".csv" class="sr"></label></div>
    <div class="grid stats" style="grid-template-columns:repeat(3,minmax(0,1fr))">
      <div class="panel stat"><div class="label">Imported rows</div><div class="value">${all.length}</div></div>
      <div class="panel stat"><div class="label">Deposits to match</div><div class="value">${unmatched.length}</div><div class="note ${unmatched.length ? 'warn' : 'ok'}">${money(unmatched.reduce((a, b) => a + b.amount, 0))}</div></div>
      <div class="panel stat"><div class="label">Matched</div><div class="value">${all.filter((b) => b.matched).length}</div></div>
    </div>
    <section class="panel" aria-labelledby="h-bank"><div class="split"><h2 id="h-bank" style="margin:0">Imported bank transactions</h2>
      <div class="seg" role="group" aria-label="Filter">${FILTERS.map(([k, l]) => `<button type="button" data-bankfilter="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}</div></div>
      ${rows ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Description</th><th class="num">Amount</th><th>Match status</th><th><span class="sr">Action</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
             : `<div class="empty">${icon('bank')}<h3>${all.length ? 'Nothing in this filter' : 'No bank transactions yet'}</h3><p>${all.length ? 'Try another filter.' : 'Import a bank CSV with Date, Description and Amount columns.'}</p></div>`}
      <p class="note" style="margin-top:12px">Matching is available for deposits. A match records the deposit against Turo receivable in the general ledger.</p>
    </section>`;
  }

  async function importCSV(file) {
    const rows = parseCSV(await file.text());
    if (rows.length < 2) return toast('No bank rows found in that file');
    const h = rows[0].map((x) => x.toLowerCase().trim());
    const di = h.findIndex((x) => /date/.test(x)), mi = h.findIndex((x) => /description|memo|details/.test(x)), ai = h.findIndex((x) => /amount/.test(x));
    if (ai < 0) return toast('The CSV needs a column named Amount');
    let added = 0, dup = 0, bad = 0;
    for (const r of rows.slice(1)) {
      const amt = parseFloat((r[ai] || '').replace(/[$,\s]/g, ''));
      if (!Number.isFinite(amt) || amt === 0) { bad++; continue; }
      const rec = { id: uid(), date: (r[di] || today()).trim(), desc: (r[mi] || 'Bank import').trim(), amount: L.r2(amt), matched: false, source: file.name };
      if (data.bank.some((b) => b.date === rec.date && b.desc === rec.desc && b.amount === rec.amount)) { dup++; continue; }
      data.bank.push(rec); added++;
    }
    if (added) data.documents.push({ id: uid(), name: file.name, type: 'CSV', date: today(), status: 'Imported' });
    store.save(data); route();
    toast(`${added} row${added === 1 ? '' : 's'} imported` + (dup ? ` · ${dup} duplicate${dup > 1 ? 's' : ''} skipped` : '') + (bad ? ` · ${bad} unreadable` : ''));
  }

  function openMatch(bank) {
    const cands = data.transactions.filter((t) => t.transactionType !== 'expense' && t.status === 'Posted' && !t.settledBy && t.net > 0)
      .sort((a, b) => Math.abs(a.net - bank.amount) - Math.abs(b.net - bank.amount));
    const d = document.createElement('dialog'); d.className = 'dlg narrow'; d.setAttribute('aria-labelledby', 'm-title');
    d.innerHTML = `<form method="dialog" class="dlg-body" novalidate>
      <div class="dlg-head"><h2 id="m-title">Match deposit</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      <p><b>${esc(bank.desc)}</b><br><span class="note">${esc(bank.date)} · +${money(bank.amount)}</span></p>
      ${cands.length ? `<div class="field" style="margin-top:12px"><label for="m-tx">Posted Turo transaction</label>
        <select id="m-tx"><option value="">Select a transaction…</option>${cands.map((t) => `<option value="${esc(t.id)}">${[t.reference, t.desc, money(t.net)].filter(Boolean).map(esc).join(' · ')}${Math.abs(t.net - bank.amount) <= 0.01 ? ' (exact)' : ''}</option>`).join('')}</select></div>`
        : `<div class="callout">${icon('alert')} No posted Turo transactions are waiting for a deposit. Post one on Turo Transactions first.</div>`}
      <p id="m-err" class="err" role="alert" hidden></p>
      <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" data-confirm ${cands.length ? '' : 'disabled'}>Match and post</button></div></form>`;
    document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-close')) return d.close();
      if (!b.hasAttribute('data-confirm')) return;
      const fail = (m) => { const er = d.querySelector('#m-err'); er.textContent = m; er.hidden = false; };
      const tx = data.transactions.find((t) => t.id === d.querySelector('#m-tx').value);
      if (!tx) return fail('Choose a transaction to match.');
      try {
        const j = L.buildBankMatch(bank, tx);
        if (data.journals.some((x) => x.ref === j.ref)) return fail('A bank journal already exists for this transaction.');
        j.source = 'Bank match'; data.journals.push(j); bank.matched = true; bank.matchedTo = tx.id; tx.settledBy = bank.id;
      } catch (err) { return fail(err.message); }
      d.close(); store.save(data); route(); toast('Matched and posted to the general ledger');
    });
  }

  function unmatch(bank) {
    const tx = data.transactions.find((t) => t.id === bank.matchedTo);
    if (tx) { data.journals = data.journals.filter((j) => j.ref !== 'BANK-' + tx.reference); delete tx.settledBy; }
    bank.matched = false; delete bank.matchedTo; store.save(data); route(); toast('Unmatched. The bank journal was reversed');
  }

  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { bank: view });
  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    change(e) { if (e.target.id === 'bankInput' && e.target.files[0]) importCSV(e.target.files[0]); },
    click(e) {
      const q = (s) => e.target.closest(s), find = (id) => data.bank.find((b) => b.id === id);
      if (q('[data-bankfilter]')) { filter = q('[data-bankfilter]').dataset.bankfilter; route(); }
      if (q('[data-match]')) openMatch(find(q('[data-match]').dataset.match));
      if (q('[data-unmatch]')) unmatch(find(q('[data-unmatch]').dataset.unmatch));
      if (q('[data-rmbank]') && confirm('Remove this bank row?')) { data.bank = data.bank.filter((b) => b.id !== q('[data-rmbank]').dataset.rmbank); store.save(data); route(); toast('Row removed'); }
    },
  });
})();
