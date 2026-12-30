'use strict';
/* Financial reports with keyboard-accessible drill-down: report -> account/party lines -> journal -> source transaction. */
(function () {
  const L = window.Ledger, R = window.Reports;
  const NAMES = { balance: 'Balance Sheet', pl: 'Profit and Loss', vehiclepl: 'Profit and Loss by vehicle', ar: 'Accounts Receivable — Summary and Details', ap: 'Accounts Payable — Summary and Details', cash: 'Cash Flow Statement', tax: 'Sales Tax' };
  let type = 'balance', from = '', to = '', stack = [];

  const gen = () => {
    if (type === 'balance') return R.balanceSheet(data.journals, data.accounts, to);
    if (type === 'pl') return R.profitLoss(data.journals, data.accounts, from, to);
    if (type === 'vehiclepl') return R.vehicleProfitLoss(data.transactions, from, to);
    if (type === 'ar' || type === 'ap') return R.openItems(type, data.transactions, from, to);
    if (type === 'cash') return R.cashFlow(data.journals, data.accounts, from, to);
    return R.salesTax(data.journals, data.accounts, data.taxCodes, from, to);
  };
  const period = () => (type === 'balance' ? `As of ${to || 'today'}` : `${from || 'All dates'} to ${to || 'present'}`);
  const rowAttrs = (r) => (r.drill ? `class="${r.kind} drillable" tabindex="0" role="button" data-drill-type="${r.drill.type}" data-drill-key="${esc(r.drill.key)}" aria-label="${esc(r.label)}: drill down"` : `class="${r.kind}"`);

  function root() {
    const rep = gen(), v = type === 'vehiclepl';
    const head = v ? '<th>Vehicle</th><th class="num">Revenue</th><th class="num">Expenses</th><th class="num">Net</th>' : '<th>Account</th><th class="num">Total</th>';
    const body = rep.rows.map((r) => r.kind === 'section' ? `<tr class="section"><td colspan="${v ? 4 : 2}"${r.lvl ? ` style="padding-left:${12 + r.lvl * 16}px"` : ''}><b>${esc(r.label)}</b></td></tr>`
      : `<tr ${rowAttrs(r)}><td class="${r.kind === 'account' && !r.lvl ? 'indent' : ''}"${r.lvl ? ` style="padding-left:${12 + r.lvl * 16}px"` : ''}>${r.kind === 'subtotal' || r.kind === 'total' ? `<b>${esc(r.label)}</b>` : esc(r.label)}</td>${v && r.revenue !== undefined ? `<td class="num">${money(r.revenue)}</td><td class="num">${money(r.expenses)}</td>` : v ? '<td></td><td></td>' : ''}<td class="num">${r.amount === undefined ? '' : (r.kind === 'subtotal' || r.kind === 'total' ? `<b>${money(r.amount)}</b>` : money(r.amount))}</td></tr>`).join('');
    const empty = !data.journals.length && !data.transactions.length;
    return `${type === 'balance' && !rep.balanced ? `<div class="err" role="alert">The balance sheet is out of balance. Check manual journals.</div>` : ''}
      <p class="note" style="margin-bottom:8px">Select a row to drill down to its source. ${empty ? 'No posted activity yet.' : ''}</p>
      <div class="tablewrap"><table class="report"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  const lines = (pred) => data.journals.filter((j) => (!from || j.date >= from || type === 'balance') && (!to || j.date <= to)).flatMap((j) => j.lines.map((l) => ({ j, l }))).filter(pred).sort((a, b) => a.j.date.localeCompare(b.j.date));
  const back = () => `<div class="actions" style="margin-bottom:10px"><button class="btn btn-secondary btn-sm" data-rep-back>← Previous level</button></div>`;
  function listTx(title, txs) {
    return `${back()}<h3 style="margin-bottom:8px">${esc(title)}</h3>${txs.length ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Reference</th><th>Description</th><th>Source</th><th class="num">Amount</th></tr></thead><tbody>${txs.map((t) => `<tr class="drillable" tabindex="0" role="button" data-open-tx="${esc(t.id)}"><td>${esc(t.date)}</td><td>${esc(t.reference || '')}</td><td>${esc(t.desc || '')}</td><td>${esc(t.source || 'Manual')}</td><td class="num">${money(t.status === 'Posted' ? Math.abs(t.net || 0) : 0)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No underlying transactions.</div>'}`;
  }
  function drillView(d) {
    if (d.type === 'account' || d.type === 'cash') {
      const rows = d.type === 'account' ? lines(({ l }) => l.account === d.key) : lines(({ j }) => j.lines.some((l) => l.account === 'Business bank account') && j.lines.some((l) => l.account === d.key)).map(({ j }) => ({ j, l: j.lines.find((x) => x.account === 'Business bank account') }));
      const seen = new Set(), uniq = d.type === 'cash' ? rows.filter(({ j }) => !seen.has(j.ref) && seen.add(j.ref)) : rows;
      const dr = L.r2(uniq.reduce((a, r) => a + r.l.debit, 0)), cr = L.r2(uniq.reduce((a, r) => a + r.l.credit, 0));
      return `${back()}<h3 style="margin-bottom:8px">${esc(d.type === 'cash' ? `Bank movements · ${d.key}` : d.key)}</h3>${uniq.length ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Journal</th><th>Description</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>${uniq.map(({ j, l }) => `<tr class="drillable" tabindex="0" role="button" data-drill-type="journal" data-drill-key="${esc(j.ref)}"><td>${esc(j.date)}</td><td>${esc(j.ref)}</td><td>${esc(l.description || j.description || '')}</td><td class="num">${l.debit ? money(l.debit) : ''}</td><td class="num">${l.credit ? money(l.credit) : ''}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="3">Total</td><td class="num">${money(dr)}</td><td class="num">${money(cr)}</td></tr></tfoot></table></div>` : '<div class="empty">No activity in this period.</div>'}`;
    }
    if (d.type === 'journal') {
      const j = data.journals.find((x) => x.ref === d.key); if (!j) return `${back()}<div class="empty">Journal not found.</div>`;
      const t = data.transactions.find((x) => x.reference === j.ref && x.status === 'Posted');
      return `${back()}<h3>Journal ${esc(j.ref)}</h3><p class="note" style="margin:4px 0 10px">${esc(j.date)} · ${esc(j.description || '')} · ${esc(j.source || 'Transaction')}</p>
        <div class="tablewrap"><table><thead><tr><th>Account</th><th>Description</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>${j.lines.map((l) => `<tr><td>${esc(l.account)}</td><td>${esc(l.description || '')}</td><td class="num">${l.debit ? money(l.debit) : ''}</td><td class="num">${l.credit ? money(l.credit) : ''}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="2">Total</td><td class="num">${money(L.r2(j.lines.reduce((a, l) => a + l.debit, 0)))}</td><td class="num">${money(L.r2(j.lines.reduce((a, l) => a + l.credit, 0)))}</td></tr></tfoot></table></div>
        ${t ? `<div class="panel" style="margin-top:12px"><h4>Source transaction</h4><p class="note">${esc(t.reference)} · ${esc(t.desc || '')} · ${esc(t.source || 'Manual entry')}</p><button class="btn btn-secondary btn-sm" data-open-tx="${esc(t.id)}">Open transaction</button></div>` : '<p class="note" style="margin-top:10px">This journal has no linked source transaction (manual, bank or payment entry).</p>'}`;
    }
    const inR = (t) => (!from || t.date >= from) && (!to || t.date <= to);
    if (d.type === 'vehicle') return listTx(d.key, data.transactions.filter((t) => t.status === 'Posted' && (t.vehicle || 'Unassigned vehicle') === d.key && inR(t)));
    const ar = d.type === 'ar';
    return listTx(d.key, data.transactions.filter((t) => t.status === 'Posted' && !t.paid && !t.paidFrom && !t.settledBy && inR(t) && (ar ? ['turo', 'sale'].includes(t.transactionType || 'turo') : t.transactionType === 'expense')
      && (ar ? ((t.transactionType || 'turo') === 'turo' ? (t.guest ? `${t.guest} (Turo)` : 'Turo (unassigned guest)') : t.customerName || 'Unassigned customer') : t.supplier || 'Unassigned supplier') === d.key));
  }

  function view() {
    return `<div class="pagehead"><div><h1>Financial reports</h1><p class="sub-t">Select a report, set the reporting period and drill down to the originating source.</p></div><div class="row-actions" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-secondary" data-rep-pdf>Export PDF</button><button class="btn btn-secondary" data-rep-export>Export report CSV</button></div></div>
    <section class="panel" aria-label="Report options" style="margin-bottom:14px"><div class="fieldgrid filt" style="grid-template-columns:${type === 'balance' ? '2fr 1fr auto' : '2fr 1fr 1fr auto'};align-items:end">
      <div class="field"><label for="rep-type">Report type</label><select id="rep-type">${Object.entries(NAMES).filter(([k]) => k !== 'vehiclepl' || feats().vehicles).map(([k, n]) => `<option value="${k}" ${k === type ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      ${type === 'balance' ? '' : `<div class="field"><label for="rep-from">From date</label><input id="rep-from" type="date" value="${from}"></div>`}
      <div class="field"><label for="rep-to">${type === 'balance' ? 'As of date' : 'To date'}</label><input id="rep-to" type="date" value="${to}"></div>
      <div class="field"><label>&nbsp;</label><div class="actions"><button class="btn btn-primary" data-rep-refresh>Refresh</button><button class="btn btn-secondary" data-rep-clear>Clear dates</button></div></div></div></section>
    <section class="panel" aria-live="polite"><h2 style="margin:0">${NAMES[type]}</h2><p class="note" style="margin:2px 0 12px">${period()}</p>${stack.length ? drillView(stack[stack.length - 1]) : root()}</section>
    <p class="note" style="margin-top:12px">Reports use posted ledger data. Verify presentation and tax treatment before relying on them for filing or statutory reporting.</p>`;
  }

  /* Changing a date refreshes the report as you go (after a short pause, once the date is complete), and the page keeps focus where you were typing. */
  const readDates = () => { const f = document.getElementById('rep-from'), t = document.getElementById('rep-to'); if (f) from = f.value; if (t) to = t.value; stack = []; };
  const redraw = (keep) => { route(); if (keep) setTimeout(() => { const el = document.getElementById(keep); if (el) el.focus(); }, 250); };
  let tmr;
  document.addEventListener('input', (e) => {
    if (!e.target.matches || !e.target.matches('#rep-from, #rep-to') || !e.target.value) return;          // an unfinished date reads as empty: wait for the rest
    const id = e.target.id; clearTimeout(tmr); tmr = setTimeout(() => { if (document.getElementById(id)) { readDates(); redraw(id); } }, 450);
  });
  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { reports: view });
  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    change(e) { if (e.target.id === 'rep-type') { type = e.target.value; stack = []; route(); } if (e.target.id === 'rep-from' || e.target.id === 'rep-to') { clearTimeout(tmr); const keep = document.activeElement === e.target ? e.target.id : ''; readDates(); redraw(keep); } },
    click(e) {
      const q = (s) => e.target.closest(s);
      if (q('[data-rep-refresh]')) { readDates(); route(); toast('Report refreshed'); }
      if (q('[data-rep-clear]')) { from = to = ''; stack = []; route(); }
      if (q('[data-rep-back]')) { stack.pop(); route(); }
      const dr = q('[data-drill-type]'); if (dr) { stack.push({ type: dr.dataset.drillType, key: dr.dataset.drillKey }); route(); }
      if (q('[data-open-tx]')) window.openReviewById(q('[data-open-tx]').dataset.openTx);
      if (q('[data-rep-pdf]')) {
        const rep = gen(), v = type === 'vehiclepl';
        const f = (x) => (x === undefined || x === null || x === '' ? '' : money(x));
        const bytes = window.TBPdf.report({
          business: profile.businessName, title: NAMES[type] || 'Report', period: period(),
          cols: v ? ['Revenue', 'Expenses', 'Net'] : ['TOTAL'],
          rows: rep.rows.map((r) => ({ kind: r.kind, label: r.label, lvl: r.lvl, vals: v ? [r.revenue !== undefined ? f(r.revenue) : '', r.revenue !== undefined ? f(r.expenses) : '', f(r.amount)] : [r.kind === 'section' ? '' : f(r.amount)] })),
          footer: `Accrual Basis  ${new Date().toLocaleString('en-CA')}`,
        });
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); a.download = `finacctbook-${type}.pdf`;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        toast('PDF downloaded');
      }
      if (q('[data-rep-export]')) {
        const rep = gen(), v = type === 'vehiclepl';
        downloadCSV(`finacctbook-${type}.csv`, [[v ? 'Vehicle' : 'Account', ...(v ? ['Revenue', 'Expenses', 'Net'] : ['Total'])], ...rep.rows.filter((r) => r.kind !== 'section').map((r) => [r.label, ...(v ? [r.revenue ?? '', r.expenses ?? '', r.amount] : [r.amount ?? ''])])]);
      }
    },
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches && e.target.matches('tr.drillable')) e.target.click(); });
})();
