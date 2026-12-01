const assert = require('assert'); const M = require('../admin/metrics.js'); const { PLANS } = require('../plans.js');
const r2 = (x) => Math.round(x * 100) / 100;
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const leads = [{ status: 'New', createdAt: '2026-03-10T10:00:00Z' }, { status: 'New', createdAt: '2026-03-10T12:00:00Z' }, { status: 'Contacted', createdAt: '2026-03-08T09:00:00Z' }, { status: 'Converted', createdAt: '2026-03-01T09:00:00Z' }, { status: 'Dismissed', createdAt: '2026-02-01T09:00:00Z' }];
t('funnel counts every status and conversion over all leads', () => {
  const f = M.funnel(leads); assert.deepStrictEqual(f.by, { New: 2, Contacted: 1, Converted: 1, Dismissed: 1 }); assert.strictEqual(f.total, 5); assert.strictEqual(f.conversion, 20); assert.strictEqual(f.open, 3);
  assert.deepStrictEqual(M.funnel([]), { total: 0, by: { New: 0, Contacted: 0, Converted: 0, Dismissed: 0 }, conversion: 0, open: 0, decided: 0 });
});
t('leads by day: fixed window, zero-filled, ordered', () => {
  const d = M.leadsByDay(leads, 7, '2026-03-10'); assert.strictEqual(d.length, 7); assert.strictEqual(d[0].date, '2026-03-04'); assert.strictEqual(d[6].date, '2026-03-10');
  assert.strictEqual(d[6].count, 2); assert.strictEqual(d[4].count, 1); assert.strictEqual(d.reduce((a, x) => a + x.count, 0), 3); // Mar 1 and Feb 1 fall outside
});
t('window crosses month boundaries correctly', () => { assert.strictEqual(M.addDays('2026-03-01', -1), '2026-02-28'); assert.strictEqual(M.addDays('2026-12-31', 1), '2027-01-01'); });
t('MRR counts only Active priced plans; past due is revenue at risk', () => {
  const b = [{ plan: 'host', status: 'Active' }, { plan: 'host', status: 'Active' }, { plan: 'fleet', status: 'Active' }, { plan: 'fleet', status: 'Past due' }, { plan: 'host', status: 'Trial' }, { plan: 'starter', status: 'Active' }, { plan: 'fleet', status: 'Cancelled' }];
  const r = M.revenue(b, PLANS); assert.strictEqual(r.mrr, 29 * 2 + 79); assert.strictEqual(r.arr, (29 * 2 + 79) * 12); assert.strictEqual(r.atRisk, 79);
  assert.strictEqual(r.byPlan.host.count, 3); assert.strictEqual(r.byPlan.host.mrr, 58); assert.strictEqual(r.statusCount.Active, 4); assert.strictEqual(r.arpa, r2(137 / 4));
});
t('unknown plan ids never crash and earn nothing', () => { const r = M.revenue([{ plan: 'ghost', status: 'Active' }], PLANS); assert.strictEqual(r.mrr, 0); });
t('recent counts leads inside the window only', () => { assert.strictEqual(M.recent(leads, 7, '2026-03-10'), 3); assert.strictEqual(M.recent(leads, 1, '2026-03-10'), 2); });
console.log(`\n${n} passed`);
