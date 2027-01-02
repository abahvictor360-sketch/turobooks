'use strict';
/* Settings: business profile, backup/restore, reset. */
(function () {
  const COUNTRIES = ['Canada', 'United States', 'United Kingdom', 'Nigeria', 'Other'], CURRENCIES = ['CAD', 'USD', 'GBP', 'EUR', 'NGN'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const sel = (id, label, opts, v) => `<div class="field"><label for="${id}">${label}</label><select id="${id}">${opts.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;

  /* Wiping a workspace is for Finakut admins on their own account only: with it, one subscription could be reused for business after business. */
  const canReset = () => !!window.TUROBOOK_ADMIN && !new URLSearchParams(location.search).get('viewAs');

  function view() {
    const n = (k) => (data[k] || []).length;
    return `<div class="pagehead"><div><h1>Settings</h1><p class="sub-t">Business profile, currency and your data.</p></div></div>
    <section class="panel" aria-labelledby="h-prof"><h2 id="h-prof">Business profile</h2>
      <div class="fieldgrid"><div class="field"><label for="st-name">Business name</label><input id="st-name" value="${esc(profile.businessName === 'Your business' ? '' : profile.businessName)}" placeholder="Your business name"></div>
        <div class="field"><label for="st-owner">Owner / contact name</label><input id="st-owner" value="${esc(profile.ownerName || '')}"></div>
        <div class="field"><label for="st-type">Type of business</label><select id="st-type">${profile.businessType ? '' : '<option value="">Not chosen (show every page)</option>'}${Setup.TYPES.map((t) => `<option value="${t.id}" ${t.id === profile.businessType ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select><div class="note" style="margin-top:4px">Changes which pages the menu shows. Your accounts and records stay.</div></div>
        ${sel('st-country', 'Country', COUNTRIES, profile.country)}${sel('st-cur', 'Base currency', CURRENCIES, profile.currency)}${sel('st-fy', 'Financial year starts', MONTHS, profile.fiscalStart || 'January')}</div>
      <p id="st-err" class="err" role="alert" hidden></p>
      <div class="actions" style="margin-top:16px"><button class="btn btn-primary" data-st-save>Save settings</button></div></section>
    ${window.TB_SECURITY ? TB_SECURITY() : ''}
    <section class="panel" style="margin-top:14px" aria-labelledby="h-data"><h2 id="h-data">Your data</h2>
      <p class="sub-t" style="margin-bottom:12px">${n('transactions')} transactions · ${n('journals')} journals · ${n('bank')} bank rows · ${n('vehicles')} vehicles · ${n('customers')} customers · ${n('suppliers')} suppliers · ${n('employees')} employees</p>
      <div class="actions"><button class="btn btn-secondary" data-st-export>Download backup (JSON)</button>
        <label class="btn btn-secondary" for="st-import">Restore from backup<input id="st-import" type="file" accept="application/json,.json" class="sr"></label></div>
      <p class="note" style="margin-top:10px">Download a backup regularly and keep it somewhere safe.</p></section>${canReset() ? `
    <section class="panel danger-zone" style="margin-top:14px" aria-labelledby="h-reset"><h2 id="h-reset">Reset data</h2>
      <p class="sub-t" style="margin-bottom:12px">Removes all transactions, journals, contacts and payroll. Your business profile and default accounts and tax codes are kept.</p>
      <button class="btn btn-danger" data-st-reset>Reset all data…</button></section>` : ''}`;
  }

  function confirmReset() {
    const d = document.createElement('dialog'); d.className = 'dlg narrow'; d.setAttribute('aria-labelledby', 'rs-title');
    d.innerHTML = `<form method="dialog" class="dlg-body" novalidate><div class="dlg-head"><h2 id="rs-title">Reset all data?</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      <p>This permanently deletes all your records. Download a backup first if you might need them.</p>
      <div class="field" style="margin-top:12px"><label for="rs-confirm">Type <b>DELETE</b> to confirm</label><input id="rs-confirm" autocomplete="off"></div>
      <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-danger" data-go disabled>Delete everything</button></div></form>`;
    document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
    d.addEventListener('input', () => { d.querySelector('[data-go]').disabled = d.querySelector('#rs-confirm').value.trim() !== 'DELETE'; });
    d.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-close')) return d.close(); if (b.hasAttribute('data-go') && !b.disabled) { b.disabled = true; Promise.resolve(store.save({ ...structuredClone(SEED), accounts: Setup.starterAccounts(profile.businessType) })).then(() => { location.hash = '#/dashboard'; location.reload(); }, () => { b.disabled = false; }); } });
  }

  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { settings: view });
  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    async change(e) {
      if (e.target.id !== 'st-import' || !e.target.files[0]) return;
      try {
        const obj = JSON.parse(await e.target.files[0].text());
        if (!obj || obj.app !== 'turobook' || !obj.data || !Array.isArray(obj.data.transactions) || !Array.isArray(obj.data.journals)) throw new Error('bad');
        if (!confirm('Replace all current data with this backup?')) { e.target.value = ''; return; }
        try { await Promise.all([store.save(obj.data), obj.profile && repo.saveProfile ? repo.saveProfile(obj.profile) : null]); } catch { toast('The backup could not be saved. Try again'); e.target.value = ''; return; }
        location.hash = '#/dashboard'; location.reload();
      } catch { toast('That file is not a Finakut backup'); }
      e.target.value = '';
    },
    click(e) {
      const q = (s) => e.target.closest(s);
      if (q('[data-st-save]')) {
        const name = document.getElementById('st-name').value.trim();
        if (!name) { const er = document.getElementById('st-err'); er.textContent = 'Enter your business name.'; er.hidden = false; return; }
        const type = document.getElementById('st-type').value, was = profile.businessType;
        if (type) profile.businessType = type;
        if (type === 'vehicles' && was !== type) { const add = Setup.missingAccounts('vehicles', data.accounts); if (add.length) { add.forEach((a) => data.accounts.push({ id: uid(), ...a })); store.save(data); } }   // Turo trips post to these
        Object.assign(profile, { businessName: name, ownerName: document.getElementById('st-owner').value.trim(), country: document.getElementById('st-country').value, currency: document.getElementById('st-cur').value, fiscalStart: document.getElementById('st-fy').value });
        if (repo.saveProfile) repo.saveProfile({ ...profile }); applyProfile(); renderNav(); route(); toast('Settings saved');
      }
      if (q('[data-st-export]')) {
        const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'turobook', version: 1, exportedAt: new Date().toISOString(), profile, data }, null, 2)], { type: 'application/json' }));
        el.download = `finakut-backup-${today()}.json`; el.click(); URL.revokeObjectURL(el.href);
      }
      if (q('[data-st-reset]') && canReset()) confirmReset();
    },
  });
})();
