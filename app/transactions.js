'use strict';
/* Turo Transactions: upload, register, review dialog (line items -> balanced journal -> post).
   Uses globals from app.js at call time: data, store, route, toast, esc, money, icon, uid, today, registerUpload, extOf. */
(function () {
  const L = window.Ledger;
  const KINDS = [['income', 'Income'], ['expense', 'Expense'], ['asset', 'Asset'], ['liability', 'Liability']];
  const MODES = [['none', 'No tax'], ['exclusive', 'Tax added'], ['inclusive', 'Tax included']];
  const TURO_FIELDS = [['tripPrice', 'Trip price'], ['salesDiscounts', 'Sales discounts'], ['otherEarnings', 'Other earnings / adjustments'], ['tripTotal', 'Trip total (as stated by Turo)'],
    ['fees', 'Turo fees'], ['feeTax', 'HST on Turo fees'], ['hostEarnings', 'Host earnings (as stated by Turo)']];
  const UP_ACCEPT = ['pdf', 'jpg', 'jpeg', 'png', 'webp'];
  let upStaged = [], current = null, currentNew = false;

  const isTuro = (t) => (t.transactionType || 'turo') !== 'expense';
  const num = (v) => Number(v) || 0;
  const pill = (st) => `<span class="pill ${st === 'Posted' ? 'ok' : st === 'Rejected' ? 'bad' : 'warn'}">${esc(st)}</span>`;

  /* ---------- Register ---------- */
  function view() {
    const list = data.transactions.filter(isTuro).slice().sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
    const rows = list.map((t) => {
      const posted = t.status === 'Posted';
      const act = t.status === 'Rejected'
        ? `<button class="btn btn-secondary btn-sm" data-restore="${esc(t.id)}">Restore</button>`
        : `<button class="btn btn-secondary btn-sm" data-review="${esc(t.id)}">${posted ? 'Edit' : 'Review'}</button>`;
      return `<tr><td>${esc(t.date)}</td><td>${esc(t.reference || '')}</td><td>${esc(t.desc || '')}</td><td>${esc(t.source || '—')}</td>
        <td class="num">${posted ? money(t.revenue) : '—'}</td><td class="num">${posted ? money(t.fees) : '—'}</td><td class="num">${posted ? money(t.net) : '—'}</td><td>${pill(t.status)}</td><td>${act}</td></tr>`;
    }).join('');
    const files = upStaged.map((f, i) => `<li><span class="fname">${esc(f.name)}</span><button class="btn-ghost" data-upunstage="${i}" aria-label="Remove ${esc(f.name)}">${icon('x')}</button></li>`).join('');
    return `
    <div class="pagehead"><div><h1>Turo Transactions</h1><p class="sub-t">Upload and review Turo trip receipts, extracted earnings and fees, and approve accounting entries.</p></div>
      <button class="btn btn-primary" data-action="add-tx">${icon('plus')}Add transaction</button></div>
    <section class="panel" aria-labelledby="h-tu"><h2 id="h-tu">Upload Turo trip receipt / invoice</h2>
      <p class="sub-t" style="margin:-6px 0 12px">PDF, JPG, PNG or WEBP. Each file creates a pending transaction. Nothing is posted to the general ledger until you review and post it.</p>
      <label class="drop compact" for="turoFileInput">${icon('upload')}<strong>Choose Turo receipts</strong><span class="note">You can select several files at once</span>
        <input id="turoFileInput" type="file" class="sr" multiple accept=".pdf,.jpg,.jpeg,.png,.webp"></label>
      ${upStaged.length ? `<ul class="filelist" aria-label="Files ready to upload">${files}</ul>` : ''}
      <div class="actions" style="margin-top:12px"><button class="btn btn-primary" data-action="turo-upload" ${upStaged.length ? '' : 'disabled'}>Upload for review</button></div>
    </section>
    <section class="panel" style="margin-top:14px" aria-labelledby="h-reg"><h2 id="h-reg">Register</h2>
      ${rows ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Reference</th><th>Description</th><th>Source</th><th class="num">Revenue</th><th class="num">Fees / costs</th><th class="num">Net</th><th>Status</th><th><span class="sr">Action</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
             : `<div class="empty">${icon('swap')}<h3>No Turo transactions yet</h3><p>Upload a receipt above or add a transaction manually.</p></div>`}
    </section>`;
  }

  /* ---------- Review dialog ---------- */
  const accountsFor = (kind) => data.accounts.filter((a) => a.type === L.KIND_TYPE[kind]);
  const codesFor = (kind) => data.taxCodes.filter((c) => c.active !== false && (c.appliesTo || []).includes(L.KIND_TYPE[kind]));
  const opts = (arr, sel) => arr.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');

  function lineRow(x = {}) {
    const kind = x.kind || 'income', accs = accountsFor(kind), codes = codesFor(kind);
    const acc = accs.some((a) => a.name === x.account) ? x.account : (accs[0] && accs[0].name) || '';
    const code = x.taxCode && codes.some((c) => c.code === x.taxCode) ? x.taxCode : 'NO-TAX';
    return `<tr class="li">
      <td><input class="li-name" aria-label="Line item" value="${esc(x.name || '')}" placeholder="e.g. Trip earnings"></td>
      <td><select class="li-kind" aria-label="Type">${opts(KINDS, kind)}</select></td>
      <td><select class="li-account" aria-label="Account">${opts(accs.map((a) => [a.name, `${a.code} · ${a.name}`]), acc)}</select></td>
      <td><input class="li-amount num-in" aria-label="Amount" type="number" min="0" step="0.01" value="${x.amount ?? ''}"></td>
      <td><select class="li-code" aria-label="Tax code">${opts(codes.map((c) => [c.code, c.code]), code)}</select></td>
      <td><select class="li-mode" aria-label="Tax treatment">${opts(MODES, x.taxMode || 'none')}</select></td>
      <td class="num li-tax">—</td><td class="num li-total">—</td>
      <td><button type="button" class="btn-ghost" data-rmline aria-label="Remove line">${icon('trash')}</button></td></tr>`;
  }
  function readLines(dlg) {
    return [...dlg.querySelectorAll('tr.li')].map((tr) => {
      const code = data.taxCodes.find((c) => c.code === tr.querySelector('.li-code').value) || { rate: 0 };
      return { name: tr.querySelector('.li-name').value, kind: tr.querySelector('.li-kind').value, account: tr.querySelector('.li-account').value,
        amount: tr.querySelector('.li-amount').value === '' ? 0 : Number(tr.querySelector('.li-amount').value), taxCode: code.code || 'NO-TAX', taxMode: tr.querySelector('.li-mode').value, rate: code.rate };
    });
  }
  const readTuro = (dlg) => Object.fromEntries(TURO_FIELDS.map(([k]) => [k, num(dlg.querySelector(`[data-turo="${k}"]`).value)]));

  function refresh(dlg) {
    const lines = readLines(dlg).map(L.calculateLine);
    dlg.querySelectorAll('tr.li').forEach((tr, i) => { tr.querySelector('.li-tax').textContent = money(lines[i].tax); tr.querySelector('.li-total').textContent = money(lines[i].total); });
    const s = L.summarize(lines);
    dlg.querySelector('#sum').innerHTML = [['Income (incl. tax)', s.income], ['Expenses (incl. tax)', s.expense], ['Assets (incl. tax)', s.asset], ['Liabilities (incl. tax)', s.liability],
      ['Input tax', s.taxIn], ['Output tax', s.taxOut]].map(([l, v]) => `<div><span>${l}</span><b>${money(v)}</b></div>`).join('')
      + `<div class="sum-total"><span>${s.clearing >= 0 ? 'Due from Turo' : 'Owed to Turo'}</span><b>${money(Math.abs(s.clearing))}</b></div>`;
    const warn = L.turoChecks(readTuro(dlg));
    dlg.querySelector('#checks').innerHTML = warn.map((w) => `<div class="callout">${icon('alert')} ${esc(w)}</div>`).join('');
    const prev = dlg.querySelector('#journal');
    try {
      const { journal } = L.buildJournal(dlg.querySelector('#f-ref').value || '—', '', '', readLines(dlg), data.taxCodes);
      prev.innerHTML = `<table><thead><tr><th>Account</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>${journal.lines.map((l) => `<tr><td>${esc(l.account)}</td><td class="num">${l.debit ? money(l.debit) : ''}</td><td class="num">${l.credit ? money(l.credit) : ''}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td><td class="num">${money(journal.debit)}</td><td class="num">${money(journal.credit)}</td></tr></tfoot></table><p class="note ok">${icon('check')} Balanced</p>`;
    } catch (e) { prev.innerHTML = `<p class="note">${esc(e.message)}</p>`; }
  }

  function dialog(t) {
    const lines = (t.lineItems && t.lineItems.length) ? t.lineItems : (L.linesFromTuro(t).length ? L.linesFromTuro(t) : [{}]);
    const d = document.createElement('dialog'); d.className = 'dlg'; d.setAttribute('aria-labelledby', 'dlg-title');
    const posted = t.status === 'Posted';
    d.innerHTML = `<form method="dialog" class="dlg-body" novalidate>
      <div class="dlg-head"><h2 id="dlg-title">${currentNew ? 'Add transaction' : posted ? 'Edit posted transaction' : 'Review transaction'}</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      ${t.source ? `<p class="note" style="margin-bottom:10px">Source file: <b>${esc(t.source)}</b>. This record stays until you post or reject it.</p>` : ''}
      <div class="fieldgrid">
        <div class="field"><label for="f-ref">Reservation / reference</label><input id="f-ref" value="${esc(t.reference || '')}"></div>
        <div class="field"><label for="f-date">Transaction date</label><input id="f-date" type="date" value="${esc(t.date || today())}"></div>
        <div class="field full"><label for="f-desc">Description</label><input id="f-desc" value="${esc(t.desc || '')}"></div>
        <div class="field"><label for="f-veh">Vehicle</label><input id="f-veh" list="veh" value="${esc(t.vehicle || '')}"><datalist id="veh">${data.vehicles.map((v) => `<option value="${esc(v.name)}">`).join('')}</datalist></div>
        <div class="field"><label for="f-guest">Guest</label><input id="f-guest" value="${esc(t.guest || '')}"></div>
      </div>
      <details class="turo" open><summary>Turo invoice details <span class="note">optional, used to cross-check the lines</span></summary>
        <div class="fieldgrid">${TURO_FIELDS.map(([k, l]) => `<div class="field"><label>${l}</label><input data-turo="${k}" type="number" min="0" step="0.01" value="${t[k] ?? ''}"></div>`).join('')}</div>
        <div id="checks" aria-live="polite"></div>
        <button type="button" class="btn btn-secondary btn-sm" data-apply-turo>Build line items from these figures</button>
      </details>
      <h3 class="dlg-h3">Line items</h3>
      <div class="tablewrap"><table class="lines"><thead><tr><th>Line item</th><th>Type</th><th>Account</th><th class="num">Amount</th><th>Tax code</th><th>Tax treatment</th><th class="num">Tax</th><th class="num">Total</th><th><span class="sr">Remove</span></th></tr></thead><tbody id="rows">${lines.map(lineRow).join('')}</tbody></table></div>
      <button type="button" class="btn btn-secondary btn-sm" data-addline style="margin-top:8px">${icon('plus')}Add line item</button>
      <div class="two-sum"><div><h3 class="dlg-h3">Summary</h3><div id="sum" class="sum"></div></div><div><h3 class="dlg-h3">Journal preview</h3><div id="journal" class="tablewrap"></div></div></div>
      <p id="err" class="err" role="alert" hidden></p>
      <div class="dlg-foot">${!posted && !currentNew ? '<button type="button" class="btn btn-danger" data-reject>Reject</button>' : ''}<span class="grow"></span>
        <button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn btn-secondary" data-save>Save draft</button>
        <button type="button" class="btn btn-primary" data-post>${posted ? 'Save changes' : 'Post to ledger'}</button></div></form>`;
    return d;
  }

  function collect(d) {
    const t = current, turo = readTuro(d);
    Object.assign(t, { reference: d.querySelector('#f-ref').value.trim(), date: d.querySelector('#f-date').value, desc: d.querySelector('#f-desc').value.trim(),
      vehicle: d.querySelector('#f-veh').value.trim(), guest: d.querySelector('#f-guest').value.trim() }, turo);
    return readLines(d);
  }
  function fail(d, msg) { const e = d.querySelector('#err'); e.textContent = msg; e.hidden = false; e.scrollIntoView({ block: 'nearest' }); }
  function finish(d, msg) { d.close(); d.remove(); current = null; store.save(data); route(); toast(msg); }

  function openReview(t, isNew) {
    current = t; currentNew = !!isNew;
    const d = dialog(t); document.body.appendChild(d); refresh(d); d.showModal();
    d.addEventListener('close', () => d.remove());
    d.addEventListener('input', () => refresh(d));
    d.addEventListener('change', (e) => {
      const tr = e.target.closest('tr.li');
      if (tr && e.target.classList.contains('li-kind')) { const x = readLines(d)[[...d.querySelectorAll('tr.li')].indexOf(tr)]; tr.outerHTML = lineRow({ ...x, kind: e.target.value, account: '', taxCode: 'NO-TAX' }); }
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
        if (isNew) { t.status = 'Pending review'; data.transactions.push(t); }
        finish(d, 'Draft saved');
      } else if (b.hasAttribute('data-post')) post(d, t, isNew);
    });
  }

  function post(d, t, isNew) {
    const raw = collect(d);
    if (!t.reference) return fail(d, 'Enter a reference before posting.');
    if (!t.date) return fail(d, 'Choose a transaction date.');
    const prior = t._postedRef ? data.journals.find((j) => j.ref === t._postedRef) : undefined;
    const clash = data.journals.find((j) => j.ref === t.reference);
    if (clash && clash !== prior) return fail(d, 'A journal entry already exists for this reference. Duplicate posting is blocked.');
    let out;
    try { out = L.buildJournal(t.reference, t.date, t.desc, raw, data.taxCodes); } catch (e) { return fail(d, e.message); }
    const { journal, lines, summary: s } = out;
    Object.assign(t, { lineItems: lines.map(({ base, tax, total, ...x }) => x), status: 'Posted', transactionType: t.transactionType || 'turo', type: t.type === 'Upload' ? 'Turo trip' : (t.type || 'Turo trip'),
      revenue: L.r2(lines.filter((x) => x.kind === 'income').reduce((a, x) => a + x.base, 0)), fees: L.r2(lines.filter((x) => x.kind === 'expense').reduce((a, x) => a + x.base, 0)),
      tax: L.r2(s.taxIn + s.taxOut), net: s.clearing, _postedRef: t.reference });
    if (prior) data.journals[data.journals.indexOf(prior)] = journal; else data.journals.push(journal);
    if (t.vehicle && !data.vehicles.some((v) => v.name === t.vehicle)) data.vehicles.push({ name: t.vehicle, year: '', status: 'Active' });
    if (isNew) data.transactions.push(t);
    finish(d, prior ? 'Changes saved. The journal was updated, not duplicated.' : 'Posted to the general ledger');
  }

  /* ---------- Hooks into the app router/events ---------- */
  window.openNewTransaction = () => openReview({ id: uid(), date: today(), reference: '', desc: '', type: 'Turo trip', transactionType: 'turo', status: 'Pending review', revenue: 0, fees: 0 }, true);
  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { transactions: view });
  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    change(e) {
      if (e.target.id !== 'turoFileInput') return;
      const ok = [...e.target.files].filter((f) => UP_ACCEPT.includes(extOf(f.name))), skipped = e.target.files.length - ok.length;
      upStaged = upStaged.concat(ok); route(); if (skipped) toast(`${skipped} file${skipped > 1 ? 's' : ''} skipped: use PDF, JPG, PNG or WEBP`);
    },
    click(e) {
      const q = (s) => e.target.closest(s);
      if (q('[data-upunstage]')) { upStaged.splice(+q('[data-upunstage]').dataset.upunstage, 1); route(); }
      if (q('[data-action="turo-upload"]')) {
        upStaged.forEach((f) => { registerUpload(f, 'turo').status = /^(pdf)$/.test(extOf(f.name)) ? 'Uploaded — extraction needs OCR/API' : 'Uploaded — OCR integration required'; });
        const n = upStaged.length; upStaged = []; store.save(data); route(); toast(`${n} receipt${n > 1 ? 's' : ''} added for review`);
      }
      if (q('[data-review]')) { const t = data.transactions.find((x) => x.id === q('[data-review]').dataset.review); if (t) openReview(t, false); }
      if (q('[data-restore]')) { const t = data.transactions.find((x) => x.id === q('[data-restore]').dataset.restore); if (t) { t.status = 'Pending review'; store.save(data); route(); toast('Moved back to pending review'); } }
    },
  });
})();
