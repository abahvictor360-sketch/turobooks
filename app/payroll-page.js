'use strict';
/* Payroll: Employees (Crud), Overview + run payroll dialog, Taxes/remittances. Engine: payroll.js. */
(function () {
  const P = window.Payroll, L = window.Ledger, C = window.Crud;
  const YEAR = () => String(new Date().getFullYear());
  const NOTE = `<div class="callout" style="margin-bottom:14px">${'<span aria-hidden="true">ⓘ</span>'} Canadian payroll estimates use ${P.TAX_YEAR} reference values (CPP 5.95%, EI 1.63% employee). Income-tax withholding is an estimate: verify it against CRA T4127 formulas (or Revenu Québec WebRAS for Quebec) before relying on it. No payment or remittance is sent from here.</div>`;
  const ytdFor = (id, year, except) => data.payRuns.filter((r) => r.status === 'Posted' && r.ref !== except && r.date.slice(0, 4) === year).flatMap((r) => r.items).filter((x) => x.employeeId === id).reduce((a, x) => ({ cpp: a.cpp + x.cpp, ei: a.ei + x.ei }), { cpp: 0, ei: 0 });
  const runs = () => data.payRuns.filter((r) => r.status === 'Posted');
  const sum = (rs, k) => L.r2(rs.reduce((a, r) => a + (r.totals[k] || 0), 0));

  /* ---------- Employees ---------- */
  C.register({
    id: 'employees', title: 'Employees', sub: 'Employee profiles, compensation and payroll settings.', addLabel: 'Add an employee', itemLabel: 'employee', icon: 'people', collection: 'employees',
    intro: 'Do not store full SINs or banking details here. Production payroll needs secured handling of sensitive employee data.',
    canDelete: (e) => (data.payRuns.some((r) => r.items.some((i) => i.employeeId === e.id)) ? 'This employee appears in a pay run. Set the status to Terminated or Not on payroll instead.' : null),
    defaults: () => ({ type: 'Full-time', hoursPerWeek: 40, frequency: 'Biweekly', province: P.DEFAULT_PROVINCE, federalClaim: P.FED_BASIC, provincialClaim: P.JURISDICTIONS[P.DEFAULT_PROVINCE].basic, hireDate: today(), vacation: 4, status: 'Active' }),
    /* The provincial TD1 claim follows the province: choosing a province fills in its basic personal amount,
       unless the claim was changed by hand to something other than the previous province's basic amount. */
    onOpen(d, cur) {
      const el = d.querySelector('#cf-provincialClaim'), prov = d.querySelector('#cf-province');
      if (el && prov && el.value === '' && P.JURISDICTIONS[prov.value]) el.value = P.JURISDICTIONS[prov.value].basic;
      if (prov) prov.dataset.prev = prov.value;
    },
    onFieldChange(d, key) {
      if (key !== 'province') return;
      const prov = d.querySelector('#cf-province'), el = d.querySelector('#cf-provincialClaim'), j = P.JURISDICTIONS[prov.value], prev = P.JURISDICTIONS[prov.dataset.prev];
      if (el && j && (el.value === '' || (prev && Number(el.value) === prev.basic))) el.value = j.basic;
      prov.dataset.prev = prov.value;
    },
    columns: [{ label: 'Employee', get: (e) => `<b>${esc(e.name)}</b>${e.email ? `<div class="note">${esc(e.email)}</div>` : ''}` }, { label: 'Position', get: (e) => esc(e.position || '—') }, { label: 'Hourly rate', num: true, get: (e) => money(e.rate) }, { label: 'Hours / week', num: true, get: (e) => e.hoursPerWeek },
      { label: 'Pay frequency', get: (e) => esc(e.frequency) }, { label: 'Tax jurisdiction', get: (e) => esc(e.province) }, { label: 'Status', get: (e) => `<span class="pill ${P.eligible(e) ? 'ok' : ''}">${esc(e.status || 'Active')}</span><div class="note">${P.eligible(e) ? 'Included in new payroll' : 'Excluded from new payroll'}</div>` }],
    fields: [{ key: 'first', label: 'First name', required: true }, { key: 'last', label: 'Last name', required: true }, { key: 'email', label: 'Email', type: 'email' }, { key: 'position', label: 'Position' },
      { key: 'type', label: 'Employment type', type: 'select', options: ['Full-time', 'Part-time', 'Contract', 'Casual'] }, { key: 'rate', label: 'Hourly rate', type: 'number', min: 0.01, step: '0.01', required: true },
      { key: 'hoursPerWeek', label: 'Hours per week', type: 'number', min: 0.1, max: 168, step: '0.5', required: true }, { key: 'frequency', label: 'Pay frequency', type: 'select', options: ['Weekly', 'Biweekly', 'Semi-monthly', 'Monthly'] },
      { key: 'province', label: 'Province / territory of employment', type: 'select', options: Object.keys(P.JURISDICTIONS), full: true },
      { key: 'federalClaim', label: 'Federal TD1 total claim amount', type: 'number', min: 0, step: '0.01' }, { key: 'provincialClaim', label: 'Provincial TD1 claim amount', type: 'number', min: 0, step: '0.01', help: 'Filled in with the province’s basic personal amount when you choose a province. Change it if the employee’s provincial TD1 claims a different amount.' },
      { key: 'extraTax', label: 'Additional tax per pay period', type: 'number', min: 0, step: '0.01' }, { key: 'hireDate', label: 'Hire date', type: 'date' }, { key: 'vacation', label: 'Vacation pay %', type: 'number', min: 0, max: 20, step: '0.1' },
      { key: 'status', label: 'Staff status', type: 'select', options: P.STATUSES, full: true }],
    normalize(e) { e.name = `${e.first} ${e.last}`.trim(); },
    top: () => NOTE, empty: { title: 'No employees added yet', text: 'Add your first employee to set up compensation and run payroll.' },
  });

  /* ---------- Overview ---------- */
  function overview() {
    const rs = runs(), thisYear = rs.filter((r) => r.date.slice(0, 4) === YEAR()), active = data.employees.filter(P.eligible).length;
    const rows = rs.slice().reverse().map((r) => `<tr><td>${esc(r.date)}</td><td>${esc(r.start)} – ${esc(r.end)}</td><td class="num">${r.items.length}</td><td class="num">${money(r.totals.gross)}</td><td class="num">${money(L.r2(r.totals.cpp + r.totals.ei + r.totals.incomeTax + r.totals.other))}</td><td class="num">${money(r.totals.net)}</td><td class="num">${money(L.r2(r.totals.employerCPP + r.totals.employerEI))}</td><td><span class="pill ok">${esc(r.status)}</span></td>
      <td class="actions-cell"><button class="btn btn-secondary btn-sm" data-run-edit="${esc(r.ref)}">Edit</button> <button class="btn-ghost" data-run-del="${esc(r.ref)}" aria-label="Delete payroll ${esc(r.ref)}">${icon('trash')}</button></td></tr>`).join('');
    return `<div class="pagehead"><div><h1>Payroll overview</h1><p class="sub-t">Manage pay runs, employee costs and payroll liabilities.</p></div>
      <div class="actions"><button class="btn btn-secondary" data-run-export>Export payroll CSV</button><button class="btn btn-primary" data-run-new>${icon('plus')}Run payroll</button></div></div>${NOTE}
    <div class="grid stats" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="panel stat"><div class="label">Active employees</div><div class="value">${active}</div><div class="note">Included in new payroll</div></div>
      <div class="panel stat"><div class="label">Net pay this year</div><div class="value">${money(sum(thisYear, 'net'))}</div><div class="note">Posted payroll runs</div></div>
      <div class="panel stat"><div class="label">Statutory amounts withheld</div><div class="value">${money(L.r2(sum(rs, 'cpp') + sum(rs, 'ei') + sum(rs, 'employerCPP') + sum(rs, 'employerEI') + sum(rs, 'incomeTax')))}</div><div class="note">CPP, EI and income tax, employee + employer</div></div></div>
    <section class="panel" style="margin-top:14px" aria-labelledby="h-ph"><h2 id="h-ph">Payroll history</h2>${rows ? `<div class="tablewrap"><table><thead><tr><th>Pay date</th><th>Period</th><th class="num">Employees</th><th class="num">Gross pay</th><th class="num">Deductions</th><th class="num">Net pay</th><th class="num">Employer cost</th><th>Status</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<div class="empty">${icon('people')}<h3>No payroll runs yet</h3><p>${data.employees.length ? 'Run payroll to pay your team and post the journal.' : 'Add an employee first, then run payroll.'}</p></div>`}</section>`;
  }

  /* ---------- Taxes ---------- */
  function taxes() {
    const rs = runs(), rows = rs.slice().reverse().map((r) => { const t = r.totals; return `<tr><td>${esc(r.date)}</td><td class="num">${money(t.federalTax || 0)}</td><td class="num">${money(t.provincialTax || 0)}</td><td class="num">${money(t.extraTax || 0)}</td><td class="num">${money(t.cpp)}</td><td class="num">${money(t.employerCPP)}</td><td class="num">${money(t.ei)}</td><td class="num">${money(t.employerEI)}</td><td class="num"><b>${money(L.r2(t.cpp + t.employerCPP + t.ei + t.employerEI + t.incomeTax))}</b></td><td><span class="pill warn">Unremitted</span></td></tr>`; }).join('');
    return `<div class="pagehead"><div><h1>Payroll taxes</h1><p class="sub-t">CPP, EI and income-tax amounts to remit to the CRA.</p></div><button class="btn btn-secondary" data-tax-export>Export remittance CSV</button></div>${NOTE}
    <div class="grid stats" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="panel stat"><div class="label">Employee CPP + EI</div><div class="value">${money(L.r2(sum(rs, 'cpp') + sum(rs, 'ei')))}</div></div>
      <div class="panel stat"><div class="label">Employer CPP + EI</div><div class="value">${money(L.r2(sum(rs, 'employerCPP') + sum(rs, 'employerEI')))}</div></div><div class="panel stat"><div class="label">Income tax withheld</div><div class="value">${money(sum(rs, 'incomeTax'))}</div></div></div>
    <section class="panel" style="margin-top:14px" aria-labelledby="h-rem"><h2 id="h-rem">Payroll remittance summary</h2>${rows ? `<div class="tablewrap"><table><thead><tr><th>Pay date</th><th class="num">Federal tax</th><th class="num">Provincial tax</th><th class="num">Extra tax</th><th class="num">Employee CPP</th><th class="num">Employer CPP</th><th class="num">Employee EI</th><th class="num">Employer EI</th><th class="num">Total to remit</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<div class="empty">${icon('percent')}<h3>Nothing to remit yet</h3><p>Posted payroll runs appear here.</p></div>`}</section>`;
  }

  /* ---------- Run payroll dialog ---------- */
  function openRun(editRef) {
    const existing = editRef ? data.payRuns.find((r) => r.ref === editRef) : null;
    const emps = data.employees.filter((e) => P.eligible(e) || (existing && existing.items.some((i) => i.employeeId === e.id)));
    if (!emps.length) return toast('No employees are eligible for payroll. Add an active employee first.');
    const d = document.createElement('dialog'); d.className = 'dlg'; d.setAttribute('aria-labelledby', 'pr-title');
    const dt = existing ? existing.date : today();
    d.innerHTML = `<form method="dialog" class="dlg-body" novalidate><div class="dlg-head"><h2 id="pr-title">${existing ? 'Edit payroll run' : 'Run payroll'}</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      <div class="fieldgrid" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="field"><label for="pr-start">Pay period start</label><input id="pr-start" type="date" value="${existing ? existing.start : dt}"></div><div class="field"><label for="pr-end">Pay period end</label><input id="pr-end" type="date" value="${existing ? existing.end : dt}"></div><div class="field"><label for="pr-date">Pay date</label><input id="pr-date" type="date" value="${dt}"></div></div>
      <p class="note" style="margin:10px 0">Only Active employees and those on paid leave are included. Taxes recalculate as you change gross pay. Review before posting.</p>
      <div class="tablewrap"><table class="lines" style="min-width:760px"><thead><tr><th>Employee</th><th class="num">Gross pay</th><th class="num">Federal tax</th><th class="num">Provincial tax</th><th class="num">CPP</th><th class="num">EI</th><th class="num">Other deductions</th><th class="num">Net pay</th></tr></thead>
        <tbody>${emps.map((e) => { const pr = existing && existing.items.find((i) => i.employeeId === e.id); return `<tr data-emp="${esc(e.id)}"><td><b>${esc(e.name)}</b><div class="note">${esc(e.frequency)} · ${esc(e.province)}</div></td>
          <td><input class="pr-gross num-in" aria-label="Gross pay for ${esc(e.name)}" type="number" min="0" step="0.01" value="${(pr ? pr.gross : P.defaultGross(e)).toFixed(2)}"></td><td class="num c-fed">—</td><td class="num c-prov">—</td><td class="num c-cpp">—</td><td class="num c-ei">—</td>
          <td><input class="pr-other num-in" aria-label="Other deductions for ${esc(e.name)}" type="number" min="0" step="0.01" value="${pr ? pr.other : 0}"></td><td class="num c-net"><b>—</b></td></tr>`; }).join('')}</tbody>
        <tfoot><tr><td><b>Total</b></td><td class="num" id="t-gross"></td><td class="num" id="t-fed"></td><td class="num" id="t-prov"></td><td class="num" id="t-cpp"></td><td class="num" id="t-ei"></td><td class="num" id="t-other"></td><td class="num" id="t-net"></td></tr></tfoot></table></div>
      <h3 class="dlg-h3">Journal preview</h3><div id="pr-journal" class="tablewrap"></div><p id="pr-err" class="err" role="alert" hidden></p>
      <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" data-post>${existing ? 'Save payroll changes' : 'Post payroll to ledger'}</button></div></form>`;
    document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());

    const compute = () => {
      const year = d.querySelector('#pr-date').value.slice(0, 4), items = [];
      d.querySelectorAll('tr[data-emp]').forEach((tr) => {
        const e = emps.find((x) => x.id === tr.dataset.emp), gross = Number(tr.querySelector('.pr-gross').value) || 0, other = Number(tr.querySelector('.pr-other').value) || 0;
        const it = gross > 0 ? P.calcItem(e, gross, other, ytdFor(e.id, year, editRef)) : null; if (it) items.push(it);
        tr.querySelector('.c-fed').textContent = it ? money(it.federalTax) : '—'; tr.querySelector('.c-prov').textContent = it ? money(it.provincialTax) : '—'; tr.querySelector('.c-cpp').textContent = it ? money(it.cpp) : '—'; tr.querySelector('.c-ei').textContent = it ? money(it.ei) : '—';
        tr.querySelector('.c-net').innerHTML = it ? `<b class="${it.net < 0 ? 'bad-t' : ''}">${money(it.net)}</b>` : '—';
      });
      const t = P.totals(items); [['gross', 'gross'], ['fed', 'federalTax'], ['prov', 'provincialTax'], ['cpp', 'cpp'], ['ei', 'ei'], ['other', 'other'], ['net', 'net']].forEach(([id, k]) => (d.querySelector('#t-' + id).textContent = money(t[k])));
      const box = d.querySelector('#pr-journal');
      try { const { journal } = P.buildJournal('preview', '', '', '', items.length ? items : [P.calcItem({ id: 'x', name: 'x', frequency: 'Biweekly', province: P.DEFAULT_PROVINCE }, 0, 0, {})]);
        box.innerHTML = items.length ? `<table><thead><tr><th>Account</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>${journal.lines.map((l) => `<tr><td>${esc(l.account)}</td><td class="num">${l.debit ? money(l.debit) : ''}</td><td class="num">${l.credit ? money(l.credit) : ''}</td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td class="num">${money(journal.debit)}</td><td class="num">${money(journal.credit)}</td></tr></tfoot></table>` : '<p class="note">Enter gross pay for at least one employee.</p>'; } catch (er) { box.innerHTML = `<p class="note">${esc(er.message)}</p>`; }
      return items;
    };
    compute(); d.addEventListener('input', compute); d.addEventListener('change', compute);
    d.addEventListener('click', (ev) => {
      const b = ev.target.closest('button'); if (!b) return; if (b.hasAttribute('data-close')) return d.close(); if (!b.hasAttribute('data-post')) return;
      const fail = (m) => { const er = d.querySelector('#pr-err'); er.textContent = m; er.hidden = false; };
      const start = d.querySelector('#pr-start').value, end = d.querySelector('#pr-end').value, date = d.querySelector('#pr-date').value;
      if (!start || !end || !date || end < start) return fail('Enter a valid pay period and pay date.');
      const items = compute(); if (!items.length) return fail('Enter gross pay for at least one employee.');
      const neg = items.find((i) => i.net < 0); if (neg) return fail(`Deductions exceed gross pay for ${neg.name}.`);
      let ref = editRef; if (!ref) { let n = data.payRuns.length + 1; do { ref = `PR-${date.replaceAll('-', '')}-${n++}`; } while (data.journals.some((j) => j.ref === ref)); }
      let out; try { out = P.buildJournal(ref, date, start, end, items); } catch (er) { return fail(er.message); }
      P.PAYROLL_ACCOUNTS.forEach(([code, name, type]) => { if (!data.accounts.some((a) => a.name === name)) data.accounts.push({ id: uid(), code, name, type }); });
      const run = { ref, start, end, date, items, totals: out.totals, status: 'Posted', taxYear: P.TAX_YEAR };
      const ri = data.payRuns.findIndex((r) => r.ref === ref); if (ri >= 0) data.payRuns[ri] = run; else data.payRuns.push(run);
      const ji = data.journals.findIndex((j) => j.ref === ref); if (ji >= 0) { logJournal(data.journals[ji], out.journal); data.journals[ji] = out.journal; } else data.journals.push(out.journal);
      d.close(); store.save(data); route(); toast(existing ? 'Payroll changes saved. The journal was updated' : 'Payroll posted to the general ledger');
    });
  }

  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { payrolloverview: overview, payrolltaxes: taxes });
  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    click(e) {
      const q = (s) => e.target.closest(s);
      if (q('[data-run-new]')) openRun();
      if (q('[data-run-edit]')) openRun(q('[data-run-edit]').dataset.runEdit);
      if (q('[data-run-del]')) { const ref = q('[data-run-del]').dataset.runDel; if (confirm(`Delete payroll ${ref}? Its journal is removed from the general ledger. This cannot be undone.`)) { data.payRuns = data.payRuns.filter((r) => r.ref !== ref); dropJournal(ref); store.save(data); route(); toast('Payroll run and journal deleted'); } }
      if (q('[data-run-export]')) { const rows = runs().flatMap((r) => r.items.map((x) => [r.ref, r.date, r.start, r.end, x.name, x.province, x.gross, x.cpp, x.ei, x.federalTax, x.provincialTax, x.extraTax, x.other, x.net, x.employerCPP, x.employerEI])); if (!rows.length) return toast('Nothing to export'); downloadCSV('finacctbook-payroll.csv', [['Run', 'Pay date', 'Period start', 'Period end', 'Employee', 'Jurisdiction', 'Gross', 'CPP', 'EI', 'Federal tax', 'Provincial tax', 'Extra tax', 'Other deductions', 'Net pay', 'Employer CPP', 'Employer EI'], ...rows]); }
      if (q('[data-tax-export]')) { const rs = runs(); if (!rs.length) return toast('Nothing to export'); downloadCSV('finacctbook-payroll-remittances.csv', [['Run', 'Pay date', 'Federal income tax', 'Provincial income tax', 'Employee CPP', 'Employer CPP', 'Employee EI', 'Employer EI'], ...rs.map((r) => [r.ref, r.date, r.totals.federalTax, r.totals.provincialTax, r.totals.cpp, r.totals.employerCPP, r.totals.ei, r.totals.employerEI])]); }
    },
  });
})();
