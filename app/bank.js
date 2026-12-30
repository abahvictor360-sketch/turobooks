'use strict';
/* Bank Transactions: import CSV, filter, match deposits to posted Turo receivables (Dr bank / Cr Turo receivable). */
(function () {
  const L = window.Ledger;
  let filter = 'all';
  const FILTERS = [['all', 'All'], ['unmatched', 'Unmatched'], ['matched', 'Matched']];

  const BANKACC = 'Business bank account';
  let impAcct = '';   // the bank or card account the next import belongs to; blank until chosen so nothing defaults to one account
  const bankOf = (b) => b.account || (b.matched ? BANKACC : '');   // rows imported before accounts existed and not yet posted must be assigned one
  const acctOpts = () => `<option value="">Choose bank account…</option>${L.bankAccounts(data.accounts).map((a) => `<option value="${esc(a.name)}" ${a.name === impAcct ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}<option value="__newbank">+ Add new bank account…</option>`;
  const catOptions = (sel, bank) => `<option value="">Choose account…</option>${L.ACCOUNT_KINDS.map(([g]) => { const list = data.accounts.filter((a) => a.type === g && a.name !== (bank || BANKACC)); return list.length ? `<optgroup label="${esc(g)}">${list.map((a) => `<option value="${esc(a.name)}" ${a.name === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</optgroup>` : ''; }).join('')}<option value="__new">+ Add new account…</option>`;
  /* Suggest the account used last time for the same description. */
  const suggest = (b) => { const p = data.bank.filter((x) => x.category && x.desc === b.desc).pop(); return p ? p.category : ''; };

  const taxOptions = (sel) => data.taxCodes.filter((c) => c.active !== false).map((c) => `<option value="${esc(c.code)}" ${c.code === (sel || 'NO-TAX') ? 'selected' : ''}>${esc(c.name || c.code)}</option>`).join('');
  const suggestTax = (b) => { const p = data.bank.filter((x) => x.category && x.desc === b.desc).pop(); return p ? p.taxCode || 'NO-TAX' : 'NO-TAX'; };

  const find0 = (id) => bankOf(data.bank.find((b) => b.id === id) || {});

  const suggestMode = (b) => { const p = data.bank.filter((x) => x.category && x.desc === b.desc).pop(); return p && p.taxMode === 'excluded' ? 'excluded' : 'included'; };

  function view() {
    const all = data.bank, shown = all.filter((b) => filter === 'all' || (filter === 'matched') === !!b.matched)
      .slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const unmatched = all.filter((b) => !b.matched && b.amount > 0);
    const rows = shown.map((b) => {
      const tx = b.matchedTo && data.transactions.find((t) => t.id === b.matchedTo);
      const action = b.matched
        ? `<button class="btn btn-secondary btn-sm" data-unmatch="${esc(b.id)}">${b.category ? 'Undo posting' : 'Unmatch'}</button>`
        : `<div class="bank-act"><select class="bank-cat wide" data-bankcat="${esc(b.id)}" aria-label="Account for ${esc(b.desc)}">${catOptions(suggest(b), bankOf(b))}</select> <select class="bank-cat sm" data-banktax="${esc(b.id)}" aria-label="Tax for ${esc(b.desc)} (amount includes tax)">${taxOptions(suggestTax(b))}</select> <select class="bank-cat sm" data-bankmode="${esc(b.id)}" aria-label="Tax included or excluded for ${esc(b.desc)}"><option value="included" ${suggestMode(b) === 'included' ? 'selected' : ''}>Tax included</option><option value="excluded" ${suggestMode(b) === 'excluded' ? 'selected' : ''}>Tax excluded</option></select> <button class="btn btn-primary btn-sm" data-post="${esc(b.id)}">Post</button>` +  ` <button class="btn btn-secondary btn-sm" data-match="${esc(b.id)}">Match</button>` + ` <button class="btn-ghost" data-rmbank="${esc(b.id)}" aria-label="Remove row ${esc(b.desc)}">${icon('trash')}</button></div>`;
      return `<tr><td>${esc(b.date)}</td><td>${b.matched ? esc(bankOf(b)) : `<select class="bank-cat acct" data-bankacct="${esc(b.id)}" aria-label="Bank account for ${esc(b.desc)}"><option value="">Choose bank account…</option>${L.bankAccounts(data.accounts).map((a) => `<option value="${esc(a.name)}" ${a.name === b.account ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}<option value="__newbank">+ Add new bank account…</option></select>`}</td><td class="wrap-cell">${b.matched ? esc(b.desc) : `<textarea class="bank-cat bank-desc" rows="2" data-bankdesc="${esc(b.id)}" aria-label="Description (editable)" maxlength="300">${esc(b.desc)}</textarea>`}</td><td class="num ${b.amount > 0 ? 'in' : ''}">${b.amount > 0 ? '+' : ''}${money(b.amount)}</td>
        <td>${b.matched ? (b.category ? `<span class="pill ok">Posted</span> <span class="note">${esc(b.category)}${b.taxCode && b.taxCode !== 'NO-TAX' ? ' · ' + esc(b.taxCode) + (b.taxMode === 'excluded' ? ' (excl.)' : '') : ''}</span>` : `<span class="pill ok">Matched</span> <span class="note">${tx ? esc(tx.reference) : esc(b.matchedJournal || '')}</span>`) : '<span class="pill warn">Unmatched</span>'}</td><td>${action}</td></tr>`;
    }).join('');
    return `
    <div class="pagehead"><div><h1>Bank Transactions</h1><p class="sub-t">Import bank activity, then post each row to any account (asset, liability, equity, income or expense), or match ${feats().turo ? 'deposits to Turo receivables' : 'it to your invoices, sales and bills'}.</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><label class="note" for="imp-acct">Import into <span aria-hidden="true">*</span></label><select id="imp-acct">${acctOpts()}</select><button class="btn btn-secondary" data-postall>Post all with an account chosen</button><label class="btn btn-primary" for="bankInput">${icon('upload')}Import CSV<input id="bankInput" type="file" accept=".csv" class="sr"></label></div></div>
    <div class="grid stats" style="grid-template-columns:repeat(3,minmax(0,1fr))">
      <div class="panel stat"><div class="label">Imported rows</div><div class="value">${all.length}</div></div>
      <div class="panel stat"><div class="label">Deposits to match</div><div class="value">${unmatched.length}</div><div class="note ${unmatched.length ? 'warn' : 'ok'}">${money(unmatched.reduce((a, b) => a + b.amount, 0))}</div></div>
      <div class="panel stat"><div class="label">Matched</div><div class="value">${all.filter((b) => b.matched).length}</div></div>
    </div>
    <section class="panel" aria-labelledby="h-bank"><div class="split"><h2 id="h-bank" style="margin:0">Imported bank transactions</h2>
      <div class="seg" role="group" aria-label="Filter">${FILTERS.map(([k, l]) => `<button type="button" data-bankfilter="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}</div></div>
      ${rows ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Account</th><th>Description</th><th class="num">Amount</th><th>Match status</th><th><span class="sr">Action</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
             : `<div class="empty">${icon('bank')}<h3>${all.length ? 'Nothing in this filter' : 'No bank transactions yet'}</h3><p>${all.length ? 'Try another filter.' : 'Import a bank CSV with Date, Description and Amount columns.'}</p></div>`}
      <p class="note" style="margin-top:12px">Pick an account for a row and select Post: deposits go to Dr bank / Cr that account, payments to Dr that account / Cr bank. The account and tax code are remembered for the same description next time. Choose a tax code, then Tax included (the bank amount already contains the tax, so it is split out) or Tax excluded (the amount is before tax and the tax is added on top, so the bank line becomes amount + tax) (it goes to Taxes payable on deposits and HST recoverable on payments). Use Match instead when the transaction is already in your books (an expense, bill, sale or Turo trip): it links the bank row to it and does not post twice.</p>
    </section>`;
  }

  async function importCSV(file) {
    if (!impAcct) return toast('Choose the bank account first, then import the file');
    const rows = parseCSV(await file.text());
    if (rows.length < 2) return toast('No bank rows found in that file');
    const h = rows[0].map((x) => x.toLowerCase().trim());
    const di = h.findIndex((x) => /date/.test(x)), mi = h.findIndex((x) => /description|memo|details/.test(x)), ai = h.findIndex((x) => /amount/.test(x));
    if (ai < 0) return toast('The CSV needs a column named Amount');
    let added = 0, dup = 0, bad = 0;
    for (const r of rows.slice(1)) {
      const amt = parseFloat((r[ai] || '').replace(/[$,\s]/g, ''));
      if (!Number.isFinite(amt) || amt === 0) { bad++; continue; }
      const rec = { id: uid(), date: (r[di] || today()).trim(), desc: (r[mi] || 'Bank import').trim(), amount: L.r2(amt), matched: false, source: file.name, account: impAcct };
      if (data.bank.some((b) => b.date === rec.date && (b.desc === rec.desc || b.origDesc === rec.desc) && b.amount === rec.amount && bankOf(b) === impAcct)) { dup++; continue; }
      data.bank.push(rec); added++;
    }
    if (added) data.documents.push({ id: uid(), name: file.name, type: 'CSV', date: today(), status: 'Imported' });
    impAcct = ''; store.save(data); route();
    toast(`${added} row${added === 1 ? '' : 's'} imported` + (dup ? ` · ${dup} duplicate${dup > 1 ? 's' : ''} skipped` : '') + (bad ? ` · ${bad} unreadable` : ''));
  }

  /* Every amount a posted transaction can legitimately show on a bank statement: its net, its line totals, or its journal total. */
  const cents = (n) => Math.round(Math.abs(Number(n) || 0) * 100);
  const txAmounts = (t) => {
    const set = new Set([cents(t.net), cents((t.fees || 0) + (t.tax || 0)), cents((t.revenue || 0) + (t.tax || 0))]);
    const lines = (t.lineItems || []).map((x) => L.calculateLine({ ...x, amount: Number(x.amount) || 0 }).total);
    if (lines.length) { set.add(cents(lines.reduce((a, x) => a + x, 0))); }
    const j = data.journals.find((x) => x.ref === (t._postedRef || t.reference)); if (j) set.add(cents(j.debit));
    set.delete(0); return set;
  };
  const jrIsTxBacked = (j) => data.transactions.some((t) => (t._postedRef || t.reference) === j.ref || t.payRef === j.ref) || /^(BANK-|PAY-)/.test(j.ref);
  /* Manual journal entries that touch a bank account for exactly this amount and are not already matched to another row. */
  const journalCands = (bank) => {
    const dep = bank.amount > 0, want = cents(bank.amount), names = L.bankAccounts(data.accounts).map((a) => a.name), taken = new Set(data.bank.filter((x) => x.matchedJournal).map((x) => x.matchedJournal));
    return data.journals.filter((j) => !jrIsTxBacked(j) && !taken.has(j.ref) && (j.lines.some((l) => names.includes(l.account) && (dep ? cents(l.debit) === want : cents(l.credit) === want) && (dep ? l.debit > 0 : l.credit > 0)) || (cents(j.debit) === want && j.lines.some((l) => names.includes(l.account)))));
  };

  const taken = (t) => !!t.settledBy && data.bank.some((b) => b.id === t.settledBy && b.matched && b.matchedTo === t.id);   // a leftover link to a row that no longer exists does not count

  function openMatch(bank) {
    const dep = bank.amount > 0, amt = Math.abs(bank.amount), want = cents(amt);
    const isExp = (t) => t.transactionType === 'expense' || t.type === 'Expense';
    const cands = data.transactions.filter((t) => t.status === 'Posted' && !taken(t) && (dep ? !isExp(t) : isExp(t)) && txAmounts(t).has(want));
    const why = (t) => { const o = data.bank.find((x) => x.id === t.settledBy && x.matchedTo === t.id); return t.status !== 'Posted' ? `${t.status || 'not posted'}: post it first` : taken(t) ? `already matched to "${o ? o.desc : 'another bank row'}" (${o ? o.date : ''}): unmatch that row first` : (dep ? isExp(t) : !isExp(t)) ? (dep ? 'is an expense, but this row is a deposit' : 'is a sale or Turo trip, but this row is a payment') : 'unavailable'; };
    const near = cands.length ? [] : data.transactions.filter((t) => txAmounts(t).has(want)).slice(0, 4);
    const jcands = journalCands(bank);
    const settled = (t) => !!(t.paidFrom || t.paid);
    const d = document.createElement('dialog'); d.className = 'dlg narrow'; d.setAttribute('aria-labelledby', 'm-title');
    d.innerHTML = `<form method="dialog" class="dlg-body" novalidate>
      <div class="dlg-head"><h2 id="m-title">Match to a posted transaction</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      <p><b>${esc(bank.desc)}</b><br><span class="note">${esc(bank.date)} · ${dep ? '+' : '-'}${money(amt)}${bank.account ? ' · ' + esc(bank.account) : ''}</span></p>
      ${cands.length || jcands.length ? `<div class="field" style="margin-top:12px"><label for="m-tx">Entries for exactly ${money(amt)}</label>
        <select id="m-tx"><option value="">Select an entry…</option>${cands.length ? `<optgroup label="${dep ? 'Sales and Turo trips' : 'Expenses and bills'}">${cands.map((t) => `<option value="${esc(t.id)}">${[t.reference, t.supplier || t.customerName || t.desc, t.date, t.paidFrom ? (t.transactionType === 'sale' ? 'received into ' : 'paid from ') + t.paidFrom : settled(t) ? 'already recorded' : 'open'].filter(Boolean).map(esc).join(' · ')}</option>`).join('')}</optgroup>` : ''}${jcands.length ? `<optgroup label="Manual journal entries">${jcands.map((j) => `<option value="j:${esc(j.ref)}">${[j.ref, j.description, j.date].filter(Boolean).map(esc).join(' · ')}</option>`).join('')}</optgroup>` : ''}</select></div>
        <p class="note" id="m-note" style="margin-top:8px">Only entries with exactly this amount are listed. If the entry is already recorded, it is only linked: nothing is posted again. If it is still open (a bill owing or a sale not received), the ${dep ? 'receipt' : 'payment'} is posted for you.</p>`
        : `<div class="callout">${icon('alert')} Nothing posted matches exactly ${money(amt)}. Check the amount on the expense or bill, or use Post on this row to create the entry from here.</div>${near.length ? `<p class="note" style="margin-top:10px">Entries with this amount that can't be matched:</p><ul class="note" style="margin:4px 0 0 18px">${near.map((t) => `<li>${esc(t.reference || t.desc)} · ${money(amt)} · ${esc(why(t))}</li>`).join('')}</ul>` : ''}`}
      <p id="m-err" class="err" role="alert" hidden></p>
      <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" data-confirm ${cands.length || jcands.length ? '' : 'disabled'}>Match</button></div></form>`;
    document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
    const note = d.querySelector('#m-note');
    d.addEventListener('change', (e) => { if (e.target.id !== 'm-tx' || !note) return; const v = e.target.value, t = data.transactions.find((x) => x.id === v); if (v.startsWith('j:')) note.textContent = 'Manual journal entry: this only links the bank row to it. Nothing is posted again.'; else if (t) note.textContent = settled(t) ? 'Already recorded: this only links the bank row to it. Nothing is posted again.' : `Still open: this posts the ${dep ? 'receipt' : 'payment'} (${dep ? 'Dr bank / Cr receivable' : 'Dr Accounts payable / Cr bank'}).`; });
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-close')) return d.close();
      if (!b.hasAttribute('data-confirm')) return;
      const fail = (m) => { const er = d.querySelector('#m-err'); er.textContent = m; er.hidden = false; };
      const pick = d.querySelector('#m-tx').value;
      if (pick.startsWith('j:')) {
        const ref = pick.slice(2); if (!journalCands(bank).some((j) => j.ref === ref)) return fail('That journal entry is no longer available.');
        bank.matched = true; bank.matchedJournal = ref; bank.linkOnly = true; d.close(); store.save(data); route(); toast('Matched to the manual journal. Nothing was posted again'); return;
      }
      const tx = data.transactions.find((t) => t.id === pick);
      if (!tx) return fail('Choose a transaction to match.');
      try {
        const m = L.buildBankMatch(bank, tx.net && cents(tx.net) === want ? tx : { ...tx, net: amt }, bank.account || undefined);
        if (!m.link) {
          if (!bank.account) return fail('Choose the bank account for this row first, so the entry posts to the right bank.');
          if (data.journals.some((x) => x.ref === m.journal.ref)) return fail('A bank journal already exists for this transaction.');
          m.journal.source = 'Bank match'; data.journals.push(m.journal); bank.journalRef = m.journal.ref;
          if (tx.transactionType === 'expense') { tx.paid = true; tx.payRef = m.journal.ref; }
        } else bank.linkOnly = true;
        bank.matched = true; bank.matchedTo = tx.id; tx.settledBy = bank.id;
      } catch (err) { return fail(err.message); }
      d.close(); store.save(data); route(); toast(bank.linkOnly ? 'Matched to the existing entry. Nothing was posted again' : 'Matched and posted to the general ledger');
    });
  }

  function postRow(bank, account) {
    const ms = document.querySelector(`[data-bankmode="${bank.id}"]`), mode = ms ? ms.value : 'included', ts = document.querySelector(`[data-banktax="${bank.id}"]`), code = data.taxCodes.find((c) => c.code === (ts ? ts.value : 'NO-TAX'));
    if (!bank.account) throw new Error('Choose the bank account for this row first.');
    const j = L.buildBankCategorize(bank, account, bank.account, '', code, mode);
    if (data.journals.some((x) => x.ref === j.ref)) throw new Error('This row is already posted.');
    j.source = 'Bank posting'; data.journals.push(j); bank.matched = true; bank.category = account; bank.taxCode = code ? code.code : 'NO-TAX'; bank.taxMode = mode; return j;
  }

  function unmatch(bank) {
    if (bank.category) { dropJournal('BANK-' + bank.id); bank.matched = false; delete bank.category; delete bank.taxCode; delete bank.taxMode; store.save(data); route(); toast('Posting reversed'); return; }
    const tx = data.transactions.find((t) => t.id === bank.matchedTo), wasLink = !!bank.linkOnly;
    if (tx) {
      const ref = bank.journalRef || (bank.linkOnly ? '' : 'BANK-' + tx.reference);
      if (ref) { dropJournal(ref); if (tx.payRef === ref) { delete tx.paid; delete tx.payRef; } }
      delete tx.settledBy;
    }
    bank.matched = false; delete bank.matchedTo; delete bank.matchedJournal; delete bank.journalRef; delete bank.linkOnly; store.save(data); route();
    toast(wasLink ? 'Unmatched' : 'Unmatched. The bank journal was reversed');
  }

  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { bank: view });
  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    change(e) {
      const addBank = (after) => window.addAccountInline('asset', (acc) => { if (acc) after(acc.name); route(); }, { chooser: true });
      if (e.target.id === 'imp-acct' && e.target.value === '__newbank') return addBank((n) => { impAcct = n; });
      if (e.target.matches && e.target.matches('[data-bankacct]') && e.target.value === '__newbank') {
        const b = data.bank.find((x) => x.id === e.target.dataset.bankacct); if (!b) return;
        return addBank((n) => { b.account = n; store.save(data); });
      }
      if (e.target.matches && e.target.matches('[data-bankdesc]')) {   // fix a bank's wording before posting; the original is kept so re-importing the file does not duplicate the row
        const b = data.bank.find((x) => x.id === e.target.dataset.bankdesc); if (!b || b.matched) return;
        const v = e.target.value.replace(/\s+/g, ' ').trim(); if (!v) { e.target.value = b.desc; return toast('The description cannot be empty'); }
        if (v !== b.desc) { if (b.origDesc === undefined) b.origDesc = b.desc; b.desc = v; store.save(data); }
        e.target.value = v; return;
      }
      if (e.target.id === 'imp-acct') impAcct = e.target.value;
      if (e.target.matches && e.target.matches('[data-bankacct]')) {
        const b = data.bank.find((x) => x.id === e.target.dataset.bankacct); if (!b) return;
        const was = b.account; b.account = e.target.value; store.save(data);
        if (was === BANKACC || b.account === BANKACC) return route();
        const cat = document.querySelector(`[data-bankcat="${b.id}"]`); if (cat) cat.innerHTML = catOptions(cat.value, b.account);
      }
      if (e.target.id === 'bankInput' && !impAcct) { e.target.value = ''; return toast('Choose the bank account first, then import the file'); }
      if (e.target.id === 'bankInput' && e.target.files[0]) importCSV(e.target.files[0]);
      if (e.target.matches && e.target.matches('[data-bankcat]') && e.target.value === '__new') {
        const sel = e.target; sel.value = '';
        window.addAccountInline('asset', (acc) => { if (acc) { sel.innerHTML = catOptions(acc.name, find0(sel.dataset.bankcat)); sel.value = acc.name; } }, { all: true });
      }
    },
    click(e) {
      if (e.target.closest('label[for="bankInput"]') && !impAcct) { e.preventDefault(); toast('Choose the bank account first (Import into), then import the file'); const sel = document.getElementById('imp-acct'); if (sel) sel.focus(); return; }
      const q = (s) => e.target.closest(s), find = (id) => data.bank.find((b) => b.id === id);
      if (q('[data-bankfilter]')) { filter = q('[data-bankfilter]').dataset.bankfilter; route(); }
      if (q('[data-post]')) {
        const b = find(q('[data-post]').dataset.post), sel = document.querySelector(`[data-bankcat="${b.id}"]`);
        if (!sel || !sel.value || sel.value === '__new') return toast('Choose an account for this row first');
        try { postRow(b, sel.value); } catch (err) { return toast(err.message); }
        store.save(data); route(); toast('Posted to the general ledger');
      }
      if (q('[data-postall]')) {
        let n = 0, bad = 0;
        document.querySelectorAll('[data-bankcat]').forEach((sel) => { if (!sel.value || sel.value === '__new') return; const b = find(sel.dataset.bankcat); if (!b || b.matched) return; try { postRow(b, sel.value); n++; } catch (err) { bad++; } });
        if (!n && !bad) return toast('Choose an account on the rows you want to post');
        store.save(data); route(); toast(`${n} row${n === 1 ? '' : 's'} posted` + (bad ? ` · ${bad} skipped` : ''));
      }
      if (q('[data-match]')) openMatch(find(q('[data-match]').dataset.match));
      if (q('[data-unmatch]')) unmatch(find(q('[data-unmatch]').dataset.unmatch));
      if (q('[data-rmbank]') && confirm('Remove this bank row?')) { data.bank = data.bank.filter((b) => b.id !== q('[data-rmbank]').dataset.rmbank); store.save(data); route(); toast('Row removed'); }
    },
  });
})();
