'use strict';
/* Support. A customer has one conversation with the FinAcctBook team; an admin sees every conversation and the messages
   sent from the home page, and replies here. The database decides who can read and write what
   (supabase/migrations/20261230000000_turobook_support.sql). */
(function () {
  const S = window.TUROBOOK_SUPPORT;
  if (!S || new URLSearchParams(location.search).get('viewAs')) return;   // not in preview mode, nor while viewing someone else's books
  (window.TB_ADMIN_NAV = window.TB_ADMIN_NAV || []).push({ id: 'support', label: 'Support', icon: 'help' });

  const admin = !!window.TUROBOOK_ADMIN, SEEN = 'turobook.support.seen.' + S.userId;
  let msgs = [], requests = [], emails = null, open = null, failed = '', loaded = false;
  const drafts = {};   // unsent text per conversation, kept while messages refresh
  const here = () => location.hash.replace(/^#\/?/, '').split('?')[0] === 'support';
  const box = () => document.getElementById('support-box');
  const when = (t) => new Date(t).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
  const seen = () => { try { return Number(localStorage.getItem(SEEN)) || 0; } catch { return 0; } };
  const threads = () => { const m = new Map(); msgs.forEach((x) => { if (!m.has(x.owner)) m.set(x.owner, []); m.get(x.owner).push(x); }); return [...m].map(([owner, list]) => ({ owner, list, last: list[list.length - 1], waiting: !list[list.length - 1].from_admin })).sort((a, b) => b.waiting - a.waiting || b.last.id - a.last.id); };
  const unread = () => (admin ? threads().filter((t) => t.waiting).length + requests.filter((r) => !r.done).length : msgs.filter((x) => x.from_admin && x.id > seen()).length);

  /* The line under Needs attention on the dashboard. */
  const attn = () => { const n = unread(); return n ? `<div class="attn-item">${icon('help')}<span><b>${n} support message${n > 1 ? 's' : ''}</b> ${admin ? (n > 1 ? 'are' : 'is') + ' waiting for a reply.' : 'from the FinAcctBook team.'}</span><a class="btn btn-secondary" href="#/support">Open</a></div>` : ''; };
  window.TB_SUPPORT_ATTN = attn;
  function badge() {
    const at = document.getElementById('attn-support'); if (at) at.innerHTML = attn();
    const n = unread(), a = document.querySelector('.nav a[data-id="support"]'), top = document.getElementById('supportBtn');
    if (a) { let b = a.querySelector('.nav-badge'); if (n && !b) { b = document.createElement('span'); b.className = 'pill warn nav-badge'; a.appendChild(b); } if (b) { b.textContent = n; b.hidden = !n; } }
    if (top) { top.classList.toggle('has-new', !!n); top.setAttribute('aria-label', n ? `Support, ${n} new` : 'Support'); }
  }
  window.TB_SUPPORT_BADGE = badge;   // the menu and top bar are drawn after this file loads
  async function load() {
    try {
      const got = await S.list(admin ? null : S.userId); msgs = got.slice().sort((a, b) => a.id - b.id);
      if (admin) { requests = await S.requests(); if (!emails) { const u = await window.TUROBOOK_ADMIN.listUsers(); if (!u.error) emails = new Map((u.data || []).map((x) => [x.owner, x])); } }
      failed = '';
    } catch (e) { failed = /turobook_support|schema cache|does not exist/i.test(String(e && e.message)) ? (admin ? 'Support is not switched on yet. Run 20261230000000_turobook_support.sql in the Supabase SQL editor.' : 'Support is not available yet. Please try again later.') : 'Messages could not be loaded. Check your connection.'; }
    loaded = true; if (here()) paint(); badge();
  }
  const bubbles = (list, me) => list.map((x) => `<li class="msg ${x.from_admin === me ? 'mine' : ''}"><p>${esc(x.body)}</p><small>${x.from_admin ? 'FinAcctBook support' : admin ? 'Customer' : 'You'} · ${when(x.created_at)}</small></li>`).join('');
  const form = (key, label) => `<form class="msg-form" novalidate data-key="${esc(key)}"><div class="field"><label for="sp-text">${label}</label><textarea id="sp-text" rows="4" maxlength="4000" required>${esc(drafts[key] || '')}</textarea></div>
      <p class="err" id="sp-err" role="alert" hidden></p><div class="actions"><button class="btn btn-primary" type="submit">Send</button></div></form>`;
  const who = (owner) => { const u = emails && emails.get(owner); return u ? u.email + (u.business_name ? ' · ' + u.business_name : '') : 'Account ' + owner.slice(0, 8); };

  function html() {
    const err = failed ? `<p class="err" role="alert">${esc(failed)} <button type="button" class="linkbtn" data-sp-retry>Try again</button></p>` : '';
    if (!loaded) return '<p class="sub-t" role="status">Loading messages…</p>';
    if (failed && !msgs.length) return err;
    if (!admin) return `${err}${msgs.length ? `<ul class="msgs">${bubbles(msgs, false)}</ul>` : '<p class="sub-t" style="margin-bottom:12px">Ask a question or tell us what went wrong. Say which page you were on and what you expected to see.</p>'}${form(S.userId, msgs.length ? 'Reply' : 'Your message')}`;
    const list = threads();
    if (open) { const t = list.find((x) => x.owner === open); return `${err}<p><button type="button" class="linkbtn" data-sp-back>← All messages</button></p><h2>${esc(who(open))}</h2><ul class="msgs">${bubbles(t ? t.list : [], true)}</ul>${form(open, 'Reply to customer')}`; }
    const reqs = requests.slice().sort((a, b) => a.done - b.done || b.id - a.id);
    return `${err}<div class="sp-alerts"><p class="note" id="sp-alert-note" role="status">New messages are also emailed to the support address once email alerts are set up.</p><button type="button" class="btn btn-secondary btn-sm" data-sp-test>Send test email</button></div><h2>From customers</h2>${list.length ? `<div class="pend">${list.map((t) => `<div class="pend-item"><div><b>${esc(who(t.owner))}</b> ${t.waiting ? '<span class="pill warn">Needs a reply</span>' : '<span class="pill ok">Replied</span>'}<div class="note">${when(t.last.created_at)} · ${esc(t.last.body.slice(0, 120))}</div></div><span></span><button type="button" class="btn btn-secondary btn-sm" data-sp-open="${esc(t.owner)}">Open</button></div>`).join('')}</div>` : '<p class="sub-t">No messages yet.</p>'}
      <h2 style="margin-top:22px">From the home page</h2>${reqs.length ? `<div class="pend">${reqs.map((r) => `<div class="pend-item req"><div><b>${esc(r.name || r.email)}</b> ${r.done ? '<span class="pill ok">Done</span>' : '<span class="pill warn">New</span>'}<div class="note">${esc(r.email)} · ${when(r.created_at)}</div><p class="req-body">${esc(r.body)}</p></div>
        <div class="actions"><a class="btn btn-secondary btn-sm" href="mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent('Your message to FinAcctBook')}">Reply by email</a><button type="button" class="btn btn-secondary btn-sm" data-sp-done="${r.id}">${r.done ? 'Mark as new' : 'Mark done'}</button></div></div>`).join('')}</div>` : '<p class="sub-t">No messages yet.</p>'}`;
  }
  let last = '';
  function paint(force) {
    const b = box(); if (!b) return;
    const h = html(); if (!force && h === last && b.innerHTML) return;
    const t = document.getElementById('sp-text'), focused = t && document.activeElement === t, pos = focused ? t.selectionStart : 0;
    b.innerHTML = last = h;
    if (focused) { const n = document.getElementById('sp-text'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }
    const ul = b.querySelector('.msgs'); if (ul) ul.scrollTop = ul.scrollHeight;
    if (!admin && msgs.length) { try { localStorage.setItem(SEEN, String(msgs[msgs.length - 1].id)); } catch { /* the badge just stays */ } }
  }
  function view() {
    setTimeout(() => { paint(true); load(); });
    return `<div class="pagehead"><div><h1>Support</h1><p class="sub-t">${admin ? 'Messages from customers and from the home page.' : 'Send the FinAcctBook team a message. Replies appear here.'}</p>${admin ? '' : '<p class="sp-call">You can also call <a href="tel:+15068001429">+1 506 800 1429</a> or email <a href="mailto:support@oasisorchardtechnologies.com">support@oasisorchardtechnologies.com</a></p>'}</div></div><section class="panel" id="support-box" aria-label="Messages"></section>`;
  }

  window.TB_VIEWS = Object.assign(window.TB_VIEWS || {}, { support: view });
  (window.TB_HOOKS = window.TB_HOOKS || []).push({ async click(e) {
    const b = e.target.closest('button'); if (!b || !here()) return;
    if (b.hasAttribute('data-sp-retry')) load();
    if (b.hasAttribute('data-sp-test')) {
      const note = (m, bad) => { const n = document.getElementById('sp-alert-note'); if (n) { n.textContent = m; n.classList.toggle('err', !!bad); } };
      b.disabled = true; note('Sending…');
      try { await S.alert(true); note('Test email sent. Check the support inbox, and the spam folder.'); } catch (x) { note('Not sent: ' + x.message, true); }
      b.disabled = false;
    }
    if (b.hasAttribute('data-sp-back')) { open = null; paint(true); }
    if (b.dataset.spOpen) { open = b.dataset.spOpen; paint(true); }
    if (b.dataset.spDone) { const r = requests.find((x) => String(x.id) === b.dataset.spDone); b.disabled = true; try { await S.setDone(r.id, !r.done); r.done = !r.done; paint(true); badge(); } catch { b.disabled = false; toast('That could not be saved. Try again'); } }
  } });
  document.addEventListener('input', (e) => { if (e.target.id === 'sp-text') drafts[e.target.form.dataset.key] = e.target.value; });
  document.addEventListener('submit', async (e) => {
    if (!e.target.classList.contains('msg-form')) return;
    e.preventDefault();
    const key = e.target.dataset.key, text = document.getElementById('sp-text').value.trim(), err = document.getElementById('sp-err'), btn = e.target.querySelector('[type=submit]');
    const say = (m) => { const el = document.getElementById('sp-err') || err; el.textContent = m; el.hidden = false; };
    if (!text) return say('Write a message first.');
    btn.disabled = true; btn.textContent = 'Sending…';
    try { await S.send(key, admin, text); delete drafts[key]; document.getElementById('sp-text').value = ''; toast('Message sent'); await load(); paint(true); }
    catch (x) { say(/wait a little/.test(String(x && x.message)) ? x.message : 'Your message was not sent. Check your connection and try again.'); btn.disabled = false; btn.textContent = 'Send'; }
  });
  /* New messages: once at sign-in, then every 30 seconds while Support is open, otherwise every 5 minutes. */
  let ticks = 0; setInterval(() => { if (!document.hidden && (here() || ++ticks % 10 === 0)) load(); }, 30000);
  setTimeout(load);
})();
