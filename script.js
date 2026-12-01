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
