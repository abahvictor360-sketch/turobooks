'use strict';
/* Bulk upload and bulk actions for Turo Transactions, and only there.
   - Upload: drop or choose many files, or a whole folder. Each is read in turn (Turo receipt PDFs fill in their own figures),
     with progress, a way to stop, and a per-file report. Nothing is posted by uploading.
   - Register: tick pending receipts, then post or reject them together. Posting is strict (Ledger.planTuroPosting): a receipt whose
     figures disagree, or that has no reservation number or figures, is listed as needing attention and is never posted unseen.
   Needs these app.js globals at call time: data, store, route, toast, esc, money, icon, uid, registerUpload, readTuroReceipt, extOf. */
(function () {
  const L = window.Ledger;
  const ACCEPT = ['pdf', 'jpg', 'jpeg', 'png', 'webp'], MAX_FILES = 200, MAX_BYTES = 15 * 1024 * 1024;
  const S = { staged: [], ignored: [], selected: new Set(), filter: 'all', running: false, cancel: false, progress: { i: 0, n: 0, name: '' }, report: null, view: [] };

  const tx = (id) => data.transactions.find((t) => t.id === id);
  const isTuro = (t) => (t.transactionType || 'turo') === 'turo';
  const isPending = (t) => t.status === 'Pending review';
  const everything = () => data.transactions.filter(isTuro);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const bytes = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  const ctx = () => ({ journals: data.journals, taxCodes: data.taxCodes });
  const persist = async () => { try { await store.save(data); } catch { /* the sync banner reports it and keeps the change for a retry */ } };

  /* ---------- Choosing files ---------- */
  function stage(files) {
    const have = new Set(S.staged.map((f) => `${f.name}|${f.size}|${f.lastModified}`)), skipped = [];
    for (const f of files) {
      const key = `${f.name}|${f.size}|${f.lastModified}`;
      if (!ACCEPT.includes(extOf(f.name))) skipped.push('not a PDF or photo');
      else if (!f.size) skipped.push('empty file');
      else if (f.size > MAX_BYTES) skipped.push('larger than 15 MB');
      else if (have.has(key)) skipped.push('already in the list');
      else if (S.staged.length >= MAX_FILES) skipped.push(`over the ${MAX_FILES}-file limit`);
      else { have.add(key); S.staged.push(f); }
    }
    S.ignored = skipped; route();
    const note = document.getElementById('bulk-ignored'); if (note && skipped.length) note.focus();
  }
  function ignoredNote() {
    if (!S.ignored.length) return '';
    const by = {}; S.ignored.forEach((r) => { by[r] = (by[r] || 0) + 1; });
    return `Skipped ${plural(S.ignored.length, 'file')}: ${Object.entries(by).map(([r, n]) => `${n} ${r}`).join(', ')}.`;
  }
  /* A dropped folder arrives as directory entries that must be read in the drop event itself, then walked. */
  async function filesFromDrop(dt) {
    const entries = [...(dt.items || [])].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
    if (!entries.length) return [...dt.files];
    const out = []; let budget = 2000;
    const walk = async (en, depth) => {
      if (budget <= 0 || depth > 5) return;
      if (en.isFile) { budget--; await new Promise((res) => en.file((f) => { out.push(f); res(); }, res)); }
      else if (en.isDirectory) {
        const rd = en.createReader();
        for (;;) { const batch = await new Promise((res) => rd.readEntries(res, () => res([]))); if (!batch.length) break; for (const c of batch) await walk(c, depth + 1); }
      }
    };
    for (const en of entries) await walk(en, 0);
    return out;
  }

  /* ---------- Reading the files ---------- */
  const progText = () => (S.cancel ? 'Stopping after this file…' : `Reading ${Math.min(S.progress.i + 1, S.progress.n)} of ${S.progress.n}: ${S.progress.name}`);
  function updateProgress() {
    const bar = document.getElementById('bulk-bar'), txt = document.getElementById('bulk-prog-text');
    if (bar) bar.value = S.progress.i; if (txt) txt.textContent = progText();
  }
  async function run() {
    if (S.running || !S.staged.length) return;
    const files = S.staged.slice(); let done = 0; const rows = [];
    S.running = true; S.cancel = false; S.report = null; S.ignored = []; S.progress = { i: 0, n: files.length, name: '' }; route();
    for (const f of files) {
      if (S.cancel) break;
      S.progress.i = done; S.progress.name = f.name; updateProgress();
      const doc = registerUpload(f, 'turo'); let outcome;
      if (!doc) { rows.push({ name: f.name, outcome: 'posted', id: null, reference: '', guest: '', net: 0, ready: false, why: 'A file with this name is already posted' }); done++; S.staged = S.staged.filter((x) => x !== f); continue; }
      try {
        outcome = await readTuroReceipt(f, doc);
      } catch { doc.status = 'Uploaded — could not be read; enter the figures by hand'; outcome = 'failed'; }
      const t = tx(doc.transactionId), plan = t && outcome === 'read' ? L.planTuroPosting(t, ctx()) : null;
      rows.push({ name: f.name, outcome, id: t ? t.id : null, reference: t && outcome === 'read' ? t.reference : '', guest: t ? t.guest || '' : '', net: t ? t.hostEarnings || 0 : 0,
        ready: !!(plan && plan.ok), why: plan && !plan.ok ? plan.reason : '' });
      done++; S.staged = S.staged.filter((x) => x !== f);
      if (done % 10 === 0) await persist();                       // do not lose a long upload if the tab closes
      await new Promise((r) => setTimeout(r, 0));                // let the page breathe between files
    }
    S.running = false; S.report = { total: files.length, done, stopped: S.cancel && done < files.length, rows, replaced: window.uploadsReplaced || 0 }; window.uploadsReplaced = 0;
    await persist(); route(); toast(summary(S.report));
  }
  const count = (rows, k) => rows.filter((r) => r.outcome === k).length;
  function summary(rep) {
    const rows = rep.rows, ready = rows.filter((r) => r.ready).length, check = count(rows, 'read') - ready, manual = count(rows, 'manual') + count(rows, 'failed'), dup = count(rows, 'duplicate'), parts = [];
    if (ready) parts.push(`${plural(ready, 'receipt')} ready to post`);
    if (check) parts.push(`${check} to check`);
    if (manual) parts.push(`${manual} need${manual === 1 ? 's' : ''} the figures typed in`);
    if (dup) parts.push(`${dup} duplicate${dup === 1 ? '' : 's'} skipped`);
    if (count(rows, 'posted')) parts.push(`${count(rows, 'posted')} skipped: file name already posted`);
    if (rep.replaced) parts.push(`${rep.replaced} earlier upload${rep.replaced === 1 ? '' : 's'} with the same name replaced`);
    return (rep.stopped ? `Stopped after ${rep.done} of ${rep.total}. ` : '') + (parts.join(' · ') || 'Nothing uploaded');
  }

  /* ---------- Upload panel ---------- */
  function reportHtml() {
    const rep = S.report, rows = rep.rows, ready = rows.filter((r) => r.ready).length, check = count(rows, 'read') - ready, manual = count(rows, 'manual'), failed = count(rows, 'failed'), dup = count(rows, 'duplicate');
    const label = { read: 'Read', manual: 'Added: figures needed', failed: 'Added: could not be read', duplicate: 'Skipped: already in the register', posted: 'Skipped: a file with this name is already posted' };
    const body = rows.map((r) => `<tr><td>${esc(r.name)}</td><td><span class="pill ${r.ready ? 'ok' : r.outcome === 'duplicate' ? '' : r.outcome === 'failed' ? 'bad' : 'warn'}">${r.ready ? 'Ready to post' : esc(label[r.outcome])}</span>${r.why ? `<div class="note">${esc(r.why)}</div>` : ''}</td>
      <td>${esc(r.reference || '—')}</td><td>${esc(r.guest || '—')}</td><td class="num">${r.outcome === 'read' ? money(r.net) : '—'}</td></tr>`).join('');
    return `<div class="bulk-report" role="region" aria-labelledby="bulk-rep-h"><div class="split"><h3 id="bulk-rep-h" style="margin:0">Upload results</h3><button type="button" class="linkbtn" data-bulk-dismiss>Dismiss</button></div>
      <div class="chips"><span class="pill ${ready ? 'ok' : ''}">${ready} ready to post</span>${check ? `<span class="pill warn">${check} to check</span>` : ''}${manual ? `<span class="pill warn">${manual} need the figures typed in</span>` : ''}${failed ? `<span class="pill bad">${failed} could not be read</span>` : ''}${dup ? `<span class="pill">${dup} duplicate${dup === 1 ? '' : 's'} skipped</span>` : ''}</div>
      ${rep.stopped ? `<p class="note">Stopped after ${rep.done} of ${rep.total}. The rest are still in the list.</p>` : ''}
      <details class="tbl" ${rows.length <= 8 ? 'open' : ''}><summary>Details for each file</summary><div class="tablewrap"><table><thead><tr><th>File</th><th>Result</th><th>Reservation</th><th>Guest</th><th class="num">Earnings</th></tr></thead><tbody>${body}</tbody></table></div></details>
      ${ready ? `<div class="actions" style="margin-top:10px"><button type="button" class="btn btn-primary" data-bulk-reviewready>Review and post ${plural(ready, 'ready receipt')}</button></div>` : ''}</div>`;
  }
  function panel() {
    const n = S.staged.length, total = S.staged.reduce((a, f) => a + f.size, 0), shown = S.staged.slice(0, 100), off = S.running ? 'disabled' : '';
    const list = shown.map((f, i) => `<li><span class="fname">${esc(f.name)}</span><span class="note">${bytes(f.size)}</span><button type="button" class="btn-ghost" data-bulk-unstage="${i}" aria-label="Remove ${esc(f.name)}" ${off}>${icon('x')}</button></li>`).join('');
    return `<section class="panel" aria-labelledby="h-up"><h2 id="h-up">Upload Turo trip receipts</h2>
      <p class="sub-t" style="margin:-6px 0 12px">Add one receipt or hundreds. Drop files or a whole folder, or choose them. Turo receipts are read automatically (PDFs and photos; a photo always needs your check before it is posted). Nothing is posted to the general ledger until you review and post it.</p>
      <div class="drop bulk-drop" data-bulk-drop>
        <label for="bulkInput" class="bulk-pick">${icon('upload')}<strong>Drop receipts or a folder here, or choose files</strong><span class="note">PDF, JPG, PNG or WEBP · up to ${MAX_FILES} files at a time, 15 MB each</span>
          <input id="bulkInput" type="file" multiple class="sr" accept=".pdf,.jpg,.jpeg,.png,.webp" ${off}></label>
        <label class="btn btn-secondary btn-sm" for="bulkFolder">${icon('upload')}Choose a folder<input id="bulkFolder" type="file" class="sr" webkitdirectory ${off}></label>
      </div>
      <p id="bulk-ignored" class="note" role="status" tabindex="-1">${esc(ignoredNote())}</p>
      ${n ? `<div class="bulk-staged"><div class="split"><b>${plural(n, 'file')} ready · ${bytes(total)}</b><button type="button" class="linkbtn" data-bulk-clearstaged ${off}>Clear list</button></div>
        <ul class="filelist scroll" aria-label="Files ready to upload">${list}</ul>${n > shown.length ? `<p class="note">…and ${n - shown.length} more not shown</p>` : ''}</div>` : ''}
      ${S.running ? `<div class="bulk-progress" role="group" aria-label="Upload progress"><progress id="bulk-bar" max="${S.progress.n}" value="${S.progress.i}" aria-label="Receipts read"></progress>
          <p id="bulk-prog-text" class="note">${esc(progText())}</p><div class="actions"><button type="button" class="btn btn-secondary btn-sm" data-bulk-cancel ${S.cancel ? 'disabled' : ''}>Stop after this file</button></div></div>`
        : `<div class="actions" style="margin-top:12px"><button type="button" class="btn btn-primary" data-bulk-run ${n ? '' : 'disabled'}>Upload ${n ? plural(n, 'receipt') : 'receipts'}</button></div>`}
      ${S.report ? reportHtml() : ''}</section>`;
  }

  /* ---------- Register: filter, selection, bulk actions ---------- */
  const statusKey = (t) => ({ 'Pending review': 'pending', Posted: 'posted', Rejected: 'rejected' }[t.status] || 'other');
  const visible = (list) => (S.filter === 'all' ? list : list.filter((t) => statusKey(t) === S.filter));
  function rowCell(t) {
    return isPending(t) ? `<td class="chk"><input type="checkbox" data-bulk-sel="${esc(t.id)}" ${S.selected.has(t.id) ? 'checked' : ''} aria-label="Select reservation ${esc(t.reference || t.source || '')}"></td>` : '<td class="chk"></td>';
  }
  function headCell(list) {
    S.view = list.filter(isPending).map((t) => t.id); setTimeout(syncHead);
    return S.view.length ? '<th class="chk"><input type="checkbox" data-bulk-all aria-label="Select all pending receipts shown"></th>' : '<th class="chk"><span class="sr">Select</span></th>';
  }
  function syncHead() {
    const h = document.querySelector('[data-bulk-all]'); if (!h) return;
    const n = S.view.filter((id) => S.selected.has(id)).length; h.checked = n > 0 && n === S.view.length; h.indeterminate = n > 0 && n < S.view.length;
  }
  function toolbarHtml() {
    const p = everything().filter(isPending).length, n = S.selected.size;
    if (n) return `<div class="bulk-bar" role="region" aria-label="Bulk actions"><b>${n} selected</b><button type="button" class="btn btn-primary btn-sm" data-bulk-post>Post selected…</button><button type="button" class="btn btn-danger btn-sm" data-bulk-reject>Reject selected</button><button type="button" class="linkbtn" data-bulk-clear>Clear selection</button></div>`;
    return p ? `<button type="button" class="btn btn-secondary btn-sm" data-bulk-selectall>Select all pending (${p})</button>` : '';
  }
  function refreshToolbar() { const el = document.getElementById('bulk-toolbar'); if (el) el.innerHTML = toolbarHtml(); syncHead(); }
  function beforeTable(all) {
    for (const id of [...S.selected]) { const t = tx(id); if (!t || !isPending(t)) S.selected.delete(id); }
    const c = { all: all.length, pending: all.filter(isPending).length, posted: all.filter((t) => t.status === 'Posted').length, rejected: all.filter((t) => t.status === 'Rejected').length };
    return `<div class="bulk-top"><div class="seg" role="group" aria-label="Show receipts">${[['all', 'All'], ['pending', 'Pending'], ['posted', 'Posted'], ['rejected', 'Rejected']].map(([k, l]) => `<button type="button" data-bulk-filter="${k}" aria-pressed="${S.filter === k}">${l} <span class="note">${c[k]}</span></button>`).join('')}</div>
      <div id="bulk-toolbar">${toolbarHtml()}</div></div>`;
  }

  function openPost(ids) {
    const rows = ids.map(tx).filter((t) => t && isPending(t) && isTuro(t));
    if (!rows.length) return toast('Select pending receipts first');
    const seen = new Set();
    const plans = rows.map((t) => {
      const p = L.planTuroPosting(t, ctx());
      if (p.ok && seen.has(t.reference)) return { t, ok: false, reason: 'Same reservation number as another selected receipt.' };
      if (p.ok) seen.add(t.reference);
      return Object.assign({ t }, p);
    });
    const ready = plans.filter((p) => p.ok), skip = plans.filter((p) => !p.ok), due = L.r2(ready.reduce((a, p) => a + p.net, 0));
    const d = document.createElement('dialog'); d.className = 'dlg'; d.setAttribute('aria-labelledby', 'bp-title');
    d.innerHTML = `<form method="dialog" class="dlg-body" novalidate><div class="dlg-head"><h2 id="bp-title">Post selected receipts</h2><button type="button" class="btn-ghost" data-close aria-label="Close">${icon('x')}</button></div>
      <p class="note" style="margin-bottom:10px">${ready.length ? `${plural(ready.length, 'receipt')} will be posted to the general ledger exactly as shown, clearing to Turo receivable.` : 'None of the selected receipts can be posted yet.'}${skip.length ? ` ${plural(skip.length, 'receipt')} need${skip.length === 1 ? 's' : ''} a look first.` : ''}</p>
      ${ready.length ? `<h3 class="dlg-h3">Ready to post</h3><div class="tablewrap"><table><thead><tr><th>Reservation</th><th>Date</th><th>Guest · vehicle</th><th class="num">Trip total</th><th class="num">Turo fees</th><th class="num">Due from Turo</th></tr></thead><tbody>
        ${ready.map((p) => `<tr><td>${esc(p.t.reference)}</td><td>${esc(p.t.date)}</td><td>${esc([p.t.guest, p.t.vehicle].filter(Boolean).join(' · ') || '—')}</td><td class="num">${p.t.tripTotal ? money(p.t.tripTotal) : '—'}</td><td class="num">${money(L.r2((p.t.fees || 0) + (p.t.feeTax || 0)))}</td><td class="num">${money(p.net)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="5">Total due from Turo</td><td class="num">${money(due)}</td></tr></tfoot></table></div>` : ''}
      ${skip.length ? `<h3 class="dlg-h3">Needs attention (not posted)</h3><div class="tablewrap"><table><thead><tr><th>Reservation or file</th><th>Why</th><th><span class="sr">Open</span></th></tr></thead><tbody>
        ${skip.map((p) => `<tr><td>${esc(/^UPLOAD-/.test(p.t.reference || '') ? p.t.source || p.t.reference : p.t.reference || p.t.source || '—')}</td><td>${esc(p.reason)}</td><td class="actions-cell"><button type="button" class="btn btn-secondary btn-sm" data-bulk-open="${esc(p.t.id)}">Review</button></td></tr>`).join('')}</tbody></table></div>` : ''}
      <p id="bp-err" class="err" role="alert" hidden></p>
      <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" data-bulk-confirm ${ready.length ? '' : 'disabled'}>Post ${ready.length ? plural(ready.length, 'receipt') : ''}</button></div></form>`;
    document.body.appendChild(d); d.showModal(); d.addEventListener('close', () => d.remove());
    d.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-close')) return d.close();
      if (b.hasAttribute('data-bulk-open')) { const id = b.dataset.bulkOpen; d.close(); return window.openReviewById(id); }
      if (!b.hasAttribute('data-bulk-confirm')) return;
      b.disabled = true; let ok = 0; const failed = [];
      for (const p of ready) {
        const err = window.TB_TX.validate(p.t); if (err) { failed.push(`${p.t.reference}: ${err}`); continue; }
        try { window.TB_TX.commit(p.t, p.lines, false); S.selected.delete(p.t.id); ok++; } catch (ex) { failed.push(`${p.t.reference}: ${ex.message}`); }
      }
      S.selected.clear();                                          // receipts that were not posted must not stay selected for a later bulk action
      await persist(); d.close(); route();
      toast(`Posted ${plural(ok, 'receipt')}${failed.length ? ` · ${failed.length} could not be posted (${failed[0]})` : ''}${skip.length ? ` · ${skip.length} still need review` : ''}`);
    });
  }
  async function rejectSelected() {
    const rows = [...S.selected].map(tx).filter((t) => t && isPending(t)); if (!rows.length) return;
    if (!confirm(`Reject ${plural(rows.length, 'receipt')}? You can restore them from the Rejected filter.`)) return;
    rows.forEach((t) => { t.status = 'Rejected'; }); S.selected.clear(); await persist(); route(); toast(`${plural(rows.length, 'receipt')} rejected`);
  }

  window.TuroBulk = { panel, visible, rowCell, headCell, beforeTable };

  (window.TB_HOOKS = window.TB_HOOKS || []).push({
    change(e) {
      const el = e.target;
      if (el.id === 'bulkInput' || el.id === 'bulkFolder') { stage([...el.files]); return; }
      if (el.matches && el.matches('[data-bulk-sel]')) { el.checked ? S.selected.add(el.dataset.bulkSel) : S.selected.delete(el.dataset.bulkSel); refreshToolbar(); }
      if (el.matches && el.matches('[data-bulk-all]')) {
        S.view.forEach((id) => (el.checked ? S.selected.add(id) : S.selected.delete(id)));
        document.querySelectorAll('[data-bulk-sel]').forEach((c) => { c.checked = S.selected.has(c.dataset.bulkSel); }); refreshToolbar();
      }
    },
    click(e) {
      const q = (s) => e.target.closest(s);
      if (q('[data-bulk-run]')) run();
      if (q('[data-bulk-cancel]')) { S.cancel = true; updateProgress(); const b = q('[data-bulk-cancel]'); b.disabled = true; }
      if (q('[data-bulk-unstage]')) { S.staged.splice(+q('[data-bulk-unstage]').dataset.bulkUnstage, 1); S.ignored = []; route(); }
      if (q('[data-bulk-clearstaged]')) { S.staged = []; S.ignored = []; route(); }
      if (q('[data-bulk-dismiss]')) { S.report = null; route(); }
      if (q('[data-bulk-filter]')) { S.filter = q('[data-bulk-filter]').dataset.bulkFilter; route(); }
      if (q('[data-bulk-selectall]')) { everything().filter(isPending).forEach((t) => S.selected.add(t.id)); route(); }
      if (q('[data-bulk-clear]')) { S.selected.clear(); route(); }
      if (q('[data-bulk-post]')) openPost([...S.selected]);
      if (q('[data-bulk-reject]')) rejectSelected();
      if (q('[data-bulk-reviewready]')) { const ids = (S.report ? S.report.rows : []).filter((r) => r.ready && r.id).map((r) => r.id); S.selected = new Set(ids); openPost(ids); }
    },
  });

  /* Drag and drop onto the upload area (the browser would otherwise open a dropped file in the tab). */
  const zone = (e) => (e.target.closest ? e.target.closest('[data-bulk-drop]') : null);
  document.addEventListener('dragover', (e) => { const z = zone(e); if (z && !S.running) { e.preventDefault(); z.classList.add('over'); } });
  document.addEventListener('dragleave', (e) => { const z = zone(e); if (z && !z.contains(e.relatedTarget)) z.classList.remove('over'); });
  document.addEventListener('drop', async (e) => {
    const z = zone(e); if (!z) return;
    e.preventDefault(); z.classList.remove('over'); if (S.running) return;
    stage(await filesFromDrop(e.dataTransfer));
  });
})();
