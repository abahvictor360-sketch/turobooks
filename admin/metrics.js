/* Admin metrics — pure functions over leads (sign-ups) and businesses. Tested in Node. */
(function (root) {
  'use strict';
  const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const LEAD_STATUSES = ['New', 'Contacted', 'Converted', 'Dismissed'];
  const BIZ_STATUSES = ['Trial', 'Active', 'Past due', 'Suspended', 'Cancelled'];
  const ymd = (d) => d.toISOString().slice(0, 10);
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };

  /** Counts per lead status (always includes every status) plus conversion rate over decided leads. */
  function funnel(leads) {
    const by = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0])); leads.forEach((l) => { by[l.status] = (by[l.status] || 0) + 1; });
    const decided = by.Converted + by.Dismissed + by.Contacted;
    return { total: leads.length, by, conversion: leads.length ? r2((by.Converted / leads.length) * 100) : 0, open: by.New + by.Contacted, decided };
  }

  /** Leads received per day for the last `days` days ending `today` (ISO date). */
  function leadsByDay(leads, days, today) {
    const out = []; for (let i = days - 1; i >= 0; i--) out.push({ date: addDays(today, -i), count: 0 });
    const idx = new Map(out.map((o, i) => [o.date, i]));
    leads.forEach((l) => { const i = idx.get(String(l.createdAt).slice(0, 10)); if (i !== undefined) out[i].count++; });
    return out;
  }

  /** MRR counts only Active businesses on a priced plan. Past-due is reported separately as revenue at risk. */
  function revenue(businesses, plans) {
    const price = new Map(plans.map((p) => [p.id, p.price])); let mrr = 0, atRisk = 0; const byPlan = Object.fromEntries(plans.map((p) => [p.id, { count: 0, mrr: 0 }]));
    businesses.forEach((b) => {
      const p = price.get(b.plan) || 0; if (byPlan[b.plan]) byPlan[b.plan].count++;
      if (b.status === 'Active') { mrr += p; if (byPlan[b.plan]) byPlan[b.plan].mrr += p; } else if (b.status === 'Past due') atRisk += p;
    });
    const statusCount = Object.fromEntries(BIZ_STATUSES.map((s) => [s, businesses.filter((b) => b.status === s).length]));
    return { mrr: r2(mrr), arr: r2(mrr * 12), atRisk: r2(atRisk), byPlan, statusCount, arpa: statusCount.Active ? r2(mrr / statusCount.Active) : 0 };
  }

  const recent = (leads, days, today) => leads.filter((l) => String(l.createdAt).slice(0, 10) > addDays(today, -days)).length;
  const api = { LEAD_STATUSES, BIZ_STATUSES, funnel, leadsByDay, revenue, recent, addDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AdminMetrics = api;
})(typeof window !== 'undefined' ? window : globalThis);
