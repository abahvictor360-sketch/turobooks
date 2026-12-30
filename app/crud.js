'use strict';
/* Generic "table + add/edit dialog" pages. Used for vehicles, customers, suppliers, accounts, tax codes, employees.
   Crud.register({ id, title, sub, addLabel, collection, columns, fields, validate, canDelete, onSaved, empty })
   Needs app.js globals at call time: data, store, route, toast, esc, money, icon, uid. */
(function () {
  const defs = {};
  const NEW = '__new__';   // select value that opens the "add new" dialog on top of the current one
  const opt = (o) => (Array.isArray(o) ? o : [o, o]);

  function fieldHtml(f, rec, editing) {
    const v = f.value ? f.value(rec) : (rec[f.key] ?? f.default ?? '');
    const dis = (f.lockOnEdit && editing) || (f.lockIf && f.lockIf(rec, editing)) ? 'disabled' : '';
    const id = 'cf-' + f.key, req = f.required ? ' <span aria-hidden="true">*</span>' : '';
    let ctl;
    if (f.type === 'select') ctl = `<select id="${id}" ${dis}>${(typeof f.options === 'function' ? f.options(rec) : f.options).map((o) => (o && o.group ? `<optgroup label="${esc(o.group)}">${o.options.map(opt).map(([val, l]) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>` : (([val, l]) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(l)}</option>`)(opt(o)))).join('')}${f.quickAdd ? `<option value="${NEW}">+ Add new ${esc(f.quickAdd.label)}…</option>` : ''}</select>`;
    else if (f.type === 'checks') ctl = `<div class="checks" id="${id}" role="group" aria-label="${esc(f.label)}">${f.options.map((o) => `<label><input type="checkbox" value="${esc(o)}" ${(rec[f.key] || f.default || []).includes(o) ? 'checked' : ''} ${dis}> ${esc(o)}</label>`).join('')}</div>`;
    else ctl = `<input id="${id}" type="${f.type || 'text'}" value="${esc(v)}" ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} ${f.min !== undefined ? `min="${f.min}"` : ''} ${f.max !== undefined ? `max="${f.max}"` : ''} ${f.step ? `step="${f.step}"` : ''} ${f.maxlength ? `maxlength="${f.maxlength}"` : ''} ${dis} autocomplete="off">`;
    return `<div class="field ${f.full ? 'full' : ''}"><label for="${id}">${esc(f.label)}${req}</label>${ctl}${f.help ? `<div class="note" style="margin-top:4px">${esc(f.help)}</div>` : ''}</div>`;
  }

  function view(def) {
    const items = data[def.collection] || [];
    const columns = typeof def.columns === 'function' ? def.columns() : def.columns;
    const rows = items.map((r) => `<tr>${columns.map((c) => `<td class="${c.num ? 'num' : ''}">${c.get(r)}</td>`).join('')}<td class="actions-cell">${def.actions ? def.actions(r) + ' ' : ''}${def.canEdit && !def.canEdit(r) ? '' : `<button class="btn btn-secondary btn-sm" data-crud-edit="${def.id}" data-rec="${esc(r.id)}">Edit</button>`}${def.canDelete ? ` <button class="btn-ghost" data-crud-del="${def.id}" data-rec="${esc(r.id)}" aria-label="Delete ${esc(def.label ? def.label(r) : r.name || r.code)}">${icon('trash')}</button>` : ''}</td></tr>`).join('');
    return `
    <div class="pagehead"><div><h1>${def.title}</h1><p class="sub-t">${def.sub}</p></div>
      <div class="actions">${def.headExtra || ''}<button class="btn btn-primary" data-crud-add="${def.id}">${icon('plus')}${def.addLabel}</button></div></div>
    ${def.top ? def.top(items) : ''}
    <section class="panel" aria-label="${def.title}"><h2 class="sr">${def.title} list</h2>${rows
      ? `<div class="tablewrap"><table><thead><tr>${columns.map((c) => `<th class="${c.num ? 'num' : ''}">${c.label}</th>`).join('')}<th><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<div class="empty">${icon(def.icon || 'list')}<h3>${def.empty.title}</h3><p>${def.empty.text}</p></div>`}</section>`;
  }

  /* Read the dialog into a record. Returns { out } or { error } (first problem found). */
  function collect(d, def, cur, lenient) {
    const out = { ...cur };
    for (const f of def.fields) {
      const el = d.querySelector('#cf-' + f.key); if (!el) continue;
      if (f.type === 'checks') out[f.key] = [...el.querySelectorAll('input:checked')].map((i) => i.value);
      else if (!el.disabled) out[f.key] = f.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value.trim();
      if (lenient) continue;
      if (f.required && (out[f.key] === '' || out[f.key] === undefined || (Array.isArray(out[f.key]) && !out[f.key].length))) return { error: `${f.label} is required.` };
      if (f.type === 'number' && out[f.key] !== '' && (!Number.isFinite(out[f.key]) || (f.min !== undefined && out[f.key] < f.min))) return { error: `${f.label} must be ${f.min !== undefined ? `at least ${f.min}` : 'a number'}.` };
      if (f.type === 'email' && out[f.key] && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out[f.key])) return { error: 'Enter a valid email address.' };
    }
    return { out };
  }

  function open(def, rec, prefill, after) {
    const editing = !!rec; const cur = rec ? { ...rec } : { ...(def.defaults ? def.defaults() : {}), ...(prefill || {}) };
    const d = document.createElement('dialog'); d.className = 'dlg narrow'; d.setAttribute('aria-labelledby', 'cd-title');
    d.innerHTML = `<form method="dialog" class="dlg-body" novalidate>
      <div class="dlg-head"><h2 id="cd-title">${editing ? 'Edit' : 'Add'} ${def.itemLabel}</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      ${def.intro ? `<p class="note" style="margin-bottom:12px">${def.intro}</p>` : ''}
      <div class="fieldgrid">${def.fields.filter((f) => !f.showIf || f.showIf(cur)).map((f) => fieldHtml(f, cur, editing)).join('')}</div>
      ${def.preview ? '<div id="cd-preview" class="callout" aria-live="polite" style="margin-top:12px"></div>' : ''}
      <p id="cd-err" class="err" role="alert" hidden></p>
      <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" data-save>Save ${def.itemLabel}</button></div></form>`;
    document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
    const first = d.querySelector('input:not([disabled]),select:not([disabled])'); if (first) first.focus();
    d.addEventListener('change', (e) => {
      const sel = e.target; if (!sel.matches || !sel.matches('select') || sel.value !== NEW) return;
      const f = def.fields.find((x) => 'cf-' + x.key === sel.id); if (!f || !f.quickAdd) return;
      const prev = sel.dataset.prev || ''; sel.value = prev;
      open(defs[f.quickAdd.id], null, f.quickAdd.prefill ? f.quickAdd.prefill() : null, (made) => {
        const o = document.createElement('option'); o.value = o.textContent = made.name; sel.insertBefore(o, sel.querySelector(`option[value="${NEW}"]`));
        sel.value = made.name; sel.dataset.prev = made.name; sel.dispatchEvent(new Event('change', { bubbles: true })); sel.focus();
      });
    });
    d.addEventListener('focusin', (e) => { if (e.target.matches && e.target.matches('select')) e.target.dataset.prev = e.target.value; });
    if (def.onFieldChange) d.addEventListener('change', (e) => { const k = (e.target.id || '').replace(/^cf-/, ''); if (k) def.onFieldChange(d, k, cur, editing); });
    if (def.onOpen) def.onOpen(d, cur, editing);
    if (def.preview) { const upd = () => { d.querySelector('#cd-preview').innerHTML = def.preview(collect(d, def, cur, true).out); }; d.addEventListener('input', upd); d.addEventListener('change', upd); upd(); }
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-close')) return d.close();
      if (!b.hasAttribute('data-save')) return;
      const fail = (m) => { const er = d.querySelector('#cd-err'); er.textContent = m; er.hidden = false; };
      const r = collect(d, def, cur); if (r.error) return fail(r.error); const out = r.out;
      const err = def.validate && def.validate(out, rec); if (err) return fail(err);
      const list = data[def.collection] || [];
      if (def.normalize) def.normalize(out, rec);
      if (def.createOnly) { def.createOnly(out); d.close(); store.save(data); route(); toast(`${def.itemLabel[0].toUpperCase()}${def.itemLabel.slice(1)} saved`); return; }
      out.id = out.id || uid();
      if (editing) { const i = list.findIndex((x) => x.id === rec.id); list[i] = { ...rec, ...out }; } else list.push(out);
      if (def.onSaved) def.onSaved(out, rec);
      if (after) after(out);
      d.close(); store.save(data); route(); toast(`${def.itemLabel[0].toUpperCase()}${def.itemLabel.slice(1)} saved`);
    });
  }

  window.Crud = {
    register(def) { defs[def.id] = def; if (def.view !== false) window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { [def.id]: () => view(def) }); },
    openFor(id, rec, prefill, after) { open(defs[id], rec, prefill, after); },
  };
  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    click(e) {
      const a = e.target.closest('[data-crud-add]'), ed = e.target.closest('[data-crud-edit]'), del = e.target.closest('[data-crud-del]');
      if (a) open(defs[a.dataset.crudAdd]);
      if (ed) { const def = defs[ed.dataset.crudEdit]; open(def, data[def.collection].find((x) => x.id === ed.dataset.rec)); }
      if (del) {
        const def = defs[del.dataset.crudDel], rec = data[def.collection].find((x) => x.id === del.dataset.rec), why = def.canDelete(rec);
        if (why) return toast(why);
        if (confirm(`Delete this ${def.itemLabel}? This cannot be undone.`)) { data[def.collection] = data[def.collection].filter((x) => x.id !== rec.id); if (def.onDeleted) def.onDeleted(rec); store.save(data); route(); toast(`${def.itemLabel[0].toUpperCase()}${def.itemLabel.slice(1)} deleted`); }
      }
    },
  });
})();
