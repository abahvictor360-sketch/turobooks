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
const map = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
const io = new IntersectionObserver((entries) => {
  entries.forEach((en) => {
    if (en.isIntersecting && map.has(en.target.id)) {
      links.forEach((l) => l.classList.remove('active'));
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

/* ---------- Pricing cards, rendered from plans.js (shared with the admin console) ---------- */
(function () {
  const box = document.getElementById('plans'); if (!box || !window.TUROBOOK_PLANS) return;
  const dollar = String.fromCharCode(36);
  box.innerHTML = window.TUROBOOK_PLANS.map((p) => `
    <article class="${p.popular ? 'card plan featured' : 'glass card plan'}">
      ${p.popular ? '<span class="badge">Most popular</span>' : ''}
      <h3>${p.name}</h3>
      <p class="price">${dollar}${p.price}<span>/ ${p.unit}</span></p>
      <ul>${p.features.map((f) => `<li>${f}</li>`).join('')}</ul>
      <a class="btn ${p.popular ? 'btn-white' : 'btn-outline'}" href="#cta" data-plan="${p.id}">${p.cta}</a>
    </article>`).join('');
  box.addEventListener('click', (e) => { const a = e.target.closest('[data-plan]'); if (a) document.getElementById('lead-plan').value = a.dataset.plan; });
})();

/* ---------- Sign-up / lead capture ----------
   With Supabase configured (app/config.js) the lead is POSTed to the `leads` table through PostgREST using only the
   public anon key (insert-only policy, see docs/supabase-admin.sql). Without it, leads are kept in this browser only. */
(function () {
  const form = document.getElementById('leadForm'); if (!form) return;
  const msg = document.getElementById('lead-msg'), btn = form.querySelector('button[type=submit]');
  const say = (t, ok) => { msg.textContent = t; msg.className = 'lead-msg ' + (ok ? 'ok' : 'bad'); };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

  async function save(lead) {
    const cfg = window.TUROBOOK_CONFIG || {};
    if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
      const res = await fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1/leads', { method: 'POST',
        headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + cfg.supabaseAnonKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ email: lead.email, name: lead.name || null, vehicles: lead.vehicles || null, plan: lead.plan, source: 'landing' }) });
      if (res.status === 201) return 'created'; if (res.status === 409) return 'duplicate'; throw new Error('HTTP ' + res.status);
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
      say(r === 'duplicate' ? 'You are already on the list. We have updated your details.' : 'Thanks! You are on the list and we will be in touch.', true);
      if (r === 'created') form.reset();
    } catch { say('Something went wrong. Please try again in a moment.', false); }
    btn.disabled = false; btn.textContent = 'Start your free trial';
  });
})();
