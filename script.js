// Mobile menu toggle
const btn = document.querySelector('.menu-btn');
const menu = document.getElementById('menu');
btn.addEventListener('click', () => {
  const open = menu.classList.toggle('open');
  btn.setAttribute('aria-expanded', String(open));
});
menu.addEventListener('click', (e) => {
  if (e.target.tagName === 'A') {
    menu.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
  }
});

// Highlight nav link for the section in view
const links = [...menu.querySelectorAll('a')];
const map = new Map(links.filter((a) => a.getAttribute('href').startsWith('#')).map((a) => [a.getAttribute('href').slice(1), a]));
const io = new IntersectionObserver((entries) => {
  entries.forEach((en) => {
    if (en.isIntersecting && map.has(en.target.id)) {
      links.filter((l) => l.getAttribute('href').startsWith('#')).forEach((l) => l.classList.remove('active'));
      map.get(en.target.id).classList.add('active');
    }
  });
}, { rootMargin: '-40% 0px -55% 0px' });
map.forEach((_, id) => { const el = document.getElementById(id); if (el) io.observe(el); });

// Reveal on scroll
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const rv = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add('in'); rv.unobserve(e.target); }
  }), { threshold: 0.12 });
  document.querySelectorAll('.card, .section h2, .faq details').forEach((el) => {
    el.classList.add('reveal'); rv.observe(el);
  });
}

/* ---------- Pricing cards and comparison, rendered from plans.js (shared with signup and the admin console) ---------- */
(function () {
  const dollar = String.fromCharCode(36), plans = window.TUROBOOK_PLANS, box = document.getElementById('plans'), SAVE = window.TUROBOOK_ANNUAL_DISCOUNT || 0;
  const yearly = (p) => Math.round(p.price * 12 * (1 - SAVE)), perMonth = (p, annual) => (annual ? Math.round(yearly(p) / 12) : p.price);
  const base = plans && plans[0], tax = window.TUROBOOK_TAX || {}, taxNote = (window.TUROBOOK_PLAN_TOOLS || {}).taxNote || (() => '');
  function drawPlans(annual) {
    if (!box || !plans) return;
    box.innerHTML = plans.map((p) => `
    <article class="${p.popular ? 'card plan featured' : 'glass card plan'}" aria-labelledby="pn-${p.id}">
      ${p.popular ? '<span class="badge">Most popular</span>' : ''}
      <h3 id="pn-${p.id}">${p.name}</h3>
      <p class="plan-blurb">${p.blurb || ''}</p>
      <p class="price">${dollar}${perMonth(p, annual)}<span>/ month</span></p>
      <p class="billing">${annual ? `Billed ${dollar}${yearly(p)} a year` : 'Billed monthly'}</p>
      ${tax.on ? `<p class="billing">${taxNote(annual ? yearly(p) : p.price)}${tax.inclusive ? '' : annual ? ' a year' : ' a month'}</p>` : ''}
      <a class="btn ${p.popular ? 'btn-white' : 'btn-outline'}" href="/signup?plan=${p.id}${annual ? '&interval=yearly' : ''}">${p.cta}</a>
      <p class="incl">${p === base ? 'Includes' : 'Everything in ' + base.name + ', plus'}</p>
      <ul>${p.features.filter((f) => !/^Everything in/.test(f)).map((f) => `<li>${f}</li>`).join('')}</ul>
    </article>`).join('');
    const add = document.getElementById('addon-price'); if (add && plans[1]) add.textContent = dollar + (perMonth(plans[1], annual) - perMonth(base, annual));
  }
  drawPlans(false);
  const save = document.querySelector('[data-billing="annual"] .save'); if (save) { save.textContent = `Save ${Math.round(SAVE * 100)}%`; save.hidden = !(SAVE > 0); }
  const taxLine = document.getElementById('tax-line'); if (taxLine && tax.on) { taxLine.hidden = false; taxLine.textContent = tax.inclusive ? `All prices include ${tax.name} (${tax.rate}%).` : `${tax.name} (${tax.rate}%) is added at checkout.`; }
  document.querySelectorAll('[data-billing]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-billing]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    drawPlans(b.dataset.billing === 'annual');
  }));
  const table = document.getElementById('matrix'), matrix = window.TUROBOOK_MATRIX;
  if (table && plans && matrix) {
    const yes = '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg><span class="sr">Included</span>', no = '<span aria-hidden="true">—</span><span class="sr">Not included</span>';
    const cell = (v) => (v === true ? yes : v === false ? no : v);
    table.innerHTML = `<caption class="sr">Features by plan</caption><thead><tr><th scope="col">Feature</th>${plans.map((p) => `<th scope="col">${p.name}<span class="mp">${dollar}${p.price}${p.price ? '/mo' : ''}</span></th>`).join('')}</tr></thead>
      <tbody>${matrix.map(([label, v]) => (v === null ? `<tr class="grp"><th scope="colgroup" colspan="${plans.length + 1}">${label}</th></tr>` : `<tr><th scope="row">${label}</th>${plans.map((p) => `<td>${cell(v[p.id])}</td>`).join('')}</tr>`)).join('')}</tbody>`;
  }
})();

/* ---------- Sign-up / lead capture ----------
   With the PHP API (apiUrl) the lead goes to api/?r=lead. With Supabase configured (app/config.js) the lead is POSTed to the `turobook_leads` table through PostgREST using only the
   public anon key (insert-only policy, see supabase/migrations/20261201192310_turobook_leads.sql). Without it, leads are kept in this browser only. */
(function () {
  const form = document.getElementById('leadForm'); if (!form) return;
  const msg = document.getElementById('lead-msg'), btn = form.querySelector('button[type=submit]');
  const say = (t, ok) => { msg.textContent = t; msg.className = 'lead-msg ' + (ok ? 'ok' : 'bad'); };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

  /* The leads table was created with the retired plan ids and still checks for them; send the nearest one until it is widened. */
  const DB_PLAN = { accounting: 'host', payroll: 'fleet' };
  async function save(lead) {
    const cfg = window.TUROBOOK_CONFIG || {};
    if (cfg.apiUrl) {                                         // PHP + MySQL: api/ lead route (insert only)
      const res = await fetch(cfg.apiUrl + (cfg.apiUrl.includes('?') ? '&' : '?') + 'r=lead', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Turobook': '1' }, body: JSON.stringify({ email: lead.email, name: lead.name || null, vehicles: lead.vehicles || null, plan: lead.plan }) });
      if (res.status === 201) return 'created'; if (res.status === 409) return 'duplicate'; if ([401, 403, 404, 503].includes(res.status)) return 'closed'; throw new Error('HTTP ' + res.status);
    }
    if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
      const res = await fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1/' + (cfg.leadsTable || 'turobook_leads'), { method: 'POST',
        headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + cfg.supabaseAnonKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ email: lead.email, name: lead.name || null, vehicles: lead.vehicles || null, plan: DB_PLAN[lead.plan] || lead.plan, source: 'landing' }) });
      if (res.status === 201) return 'created'; if (res.status === 409) return 'duplicate'; if ([401, 403, 404].includes(res.status)) return 'closed'; throw new Error('HTTP ' + res.status);
    }
    let list = []; try { list = JSON.parse(localStorage.getItem('turobook.leads')) || []; } catch { /* unreadable: start fresh */ }
    const hit = list.find((l) => l.email === lead.email);
    if (hit) { Object.assign(hit, { name: lead.name || hit.name, vehicles: lead.vehicles || hit.vehicles, plan: lead.plan }); }
    else list.push({ id: uid(), ...lead, status: 'New', source: 'landing', createdAt: new Date().toISOString() });
    try { localStorage.setItem('turobook.leads', JSON.stringify(list)); } catch { throw new Error('storage'); }
    return hit ? 'duplicate' : 'created';
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { say('Enter a valid email address.', false); form.email.focus(); return; }
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const r = await save({ email, name: form.name.value.trim(), vehicles: form.vehicles.value, plan: document.getElementById('lead-plan').value });
      if (r === 'closed') { msg.className = 'lead-msg bad'; msg.innerHTML = 'Email sign-ups are not open yet. <a href="/signup">Create an account</a> to get started.'; btn.disabled = false; btn.textContent = 'Keep me posted'; return; }
      say(r === 'duplicate' ? 'You are already on the list. We have updated your details.' : 'Thanks! You are on the list and we will be in touch.', true);
      if (r === 'created') form.reset();
    } catch { say('Something went wrong. Please try again in a moment.', false); }
    btn.disabled = false; btn.textContent = 'Keep me posted';
  });
})();

/* ---------- Home page support form: saved to turobook_support_requests, which only Finakut admins can read ---------- */
(function () {
  const form = document.getElementById('supportForm'); if (!form) return;
  const msg = document.getElementById('sf-msg'), btn = form.querySelector('button[type=submit]'), cfg = window.TUROBOOK_CONFIG || {}, el = (n) => form.elements[n];
  const say = (t, ok) => { msg.textContent = t; msg.className = 'sf-msg ' + (ok ? 'ok' : 'bad'); };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = el('email').value.trim(), body = el('body').value.trim(), name = el('name').value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { say('Enter a valid email address so we can reply.'); el('email').focus(); return; }
    if (!body) { say('Write your message first.'); el('body').focus(); return; }
    const sent = () => { form.reset(); say('Thank you. Your message was sent and we will reply by email.', true); };
    if (el('site').value) { sent(); return; }                 // only bots fill the hidden field
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) { say('Support messages are not switched on yet.'); return; }
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const res = await fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1/turobook_support_requests', { method: 'POST',
        headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + cfg.supabaseAnonKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ email, name: name || null, body }) });
      if (res.ok) {
        sent();                                                 // saved; the email alert to the team is separate and may fail quietly
        const fn = 'turobook-support-notify';
        fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/functions/v1/' + ((cfg.functionSlugs || {})[fn] || fn), { method: 'POST', keepalive: true, headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + cfg.supabaseAnonKey, 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
      }
      else { const x = await res.json().catch(() => ({})); say(x.code === 'P0001' ? x.message : 'Your message was not sent. Please try again later.'); }
    } catch { say('We could not reach the server. Check your connection and try again.'); }
    btn.disabled = false; btn.textContent = 'Send message';
  });
})();
