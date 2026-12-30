/* FinAcctBook payroll engine — pure functions. Statutory figures are 2026 REFERENCE values carried over from the MVP and
   must be verified against CRA T4127 / Revenu Québec before real use. Tested in Node against the MVP's calculations. */
(function (root) {
  'use strict';
  const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const TAX_YEAR = 2026;
  const JURISDICTIONS = {
    'Alberta': { code: 'AB', basic: 22769, lowest: .08, brackets: [[0, .08], [61200, .10], [154259, .12], [185111, .13], [246813, .14], [370220, .15]] },
    'British Columbia': { code: 'BC', basic: 13216, lowest: .0614, brackets: [[0, .0614], [50363, .077], [100728, .105], [115648, .1229], [140430, .147], [190405, .168], [265545, .205]], bcReduction: true },
    'Manitoba': { code: 'MB', basic: 15780, lowest: .108, brackets: [[0, .108], [47000, .1275], [100000, .174]] },
    'New Brunswick': { code: 'NB', basic: 13664, lowest: .094, brackets: [[0, .094], [52333, .14], [104666, .16], [193861, .195]] },
    'Newfoundland and Labrador': { code: 'NL', basic: 15000, lowest: .087, brackets: [[0, .087], [44678, .145], [89354, .158], [159528, .178], [223340, .198], [285319, .208], [570638, .213], [1141275, .218]] },
    'Nova Scotia': { code: 'NS', basic: 11932, lowest: .0879, brackets: [[0, .0879], [30995, .1495], [61991, .1667], [97417, .175], [157124, .21]] },
    'Northwest Territories': { code: 'NT', basic: 18198, lowest: .059, brackets: [[0, .059], [53003, .086], [106009, .122], [172346, .1405]] },
    'Nunavut': { code: 'NU', basic: 19659, lowest: .04, brackets: [[0, .04], [55801, .07], [111602, .09], [181439, .115]] },
    'Ontario': { code: 'ON', basic: 12989, lowest: .0505, brackets: [[0, .0505], [53891, .0915], [107785, .1116], [150000, .1216], [220000, .1316]], ontario: true },
    'Prince Edward Island': { code: 'PE', basic: 15000, lowest: .095, brackets: [[0, .095], [33928, .1347], [65820, .166], [106890, .1762], [142520, .19], [200000, .21]] },
    'Quebec': { code: 'QC', basic: 18952, lowest: .14, brackets: [[0, .14], [54345, .19], [108680, .24], [132245, .2575]], quebec: true },
    'Saskatchewan': { code: 'SK', basic: 20381, lowest: .105, brackets: [[0, .105], [54532, .125], [155805, .145]] },
    'Yukon': { code: 'YT', basic: 16452, lowest: .064, brackets: [[0, .064], [58523, .09], [117045, .109], [181440, .128], [500000, .15]] },
  };
  const FEDERAL_BRACKETS = [[0, .14], [58523, .205], [117045, .26], [181440, .29], [258482, .33]];
  const FED_BASIC = 16452, DEFAULT_PROVINCE = 'New Brunswick';
  const STATUSES = ['Active', 'Paid leave of absence', 'Unpaid leave of absence', 'Terminated', 'Not on payroll', 'Deceased'];
  const PAYROLL_ACCOUNTS = [['6100', 'Salaries and wages', 'Expense'], ['6110', 'Employer payroll tax expense', 'Expense'], ['2210', 'Payroll clearing / net pay payable', 'Liability'],
    ['2220', 'CPP payable', 'Liability'], ['2230', 'EI payable', 'Liability'], ['2240', 'Income tax payable', 'Liability'], ['2250', 'Other payroll deductions payable', 'Liability']];

  const periods = (f) => ({ Weekly: 52, Biweekly: 26, 'Semi-monthly': 24, Monthly: 12 }[f] || 26);
  const eligible = (e) => ['Active', 'Paid leave of absence'].includes(e.status || 'Active');
  const progressive = (income, br) => { let t = 0; for (let i = 0; i < br.length; i++) { const [floor, rate] = br[i], next = br[i + 1] ? br[i + 1][0] : Infinity; if (income > floor) t += (Math.min(income, next) - floor) * rate; } return Math.max(0, t); };
  const jur = (p) => JURISDICTIONS[p] || JURISDICTIONS[DEFAULT_PROVINCE];
  const defaultGross = (e) => r2(Number(e.rate) * Number(e.hoursPerWeek ?? 40) * ({ Weekly: 1, Biweekly: 2, 'Semi-monthly': 52 / 24, Monthly: 52 / 12 }[e.frequency] || 2));

  function estimateCPP(gross, frequency, ytd, province) { const qc = province === 'Quebec', rate = qc ? .063 : .0595, cap = qc ? 4479.30 : 4230.45; return Math.min(Math.max(0, gross - 3500 / periods(frequency)) * rate, Math.max(0, cap - Number((ytd || {}).cpp || 0))); }
  function estimateEI(gross, ytd, province) { const qc = province === 'Quebec', rate = qc ? .013 : .0163, cap = qc ? 895.70 : 1123.07; return Math.min(Math.max(0, gross) * rate, Math.max(0, cap - Number((ytd || {}).ei || 0))); }

  function incomeTax(gross, employee, cpp, ei) {
    const j = jur(employee.province), n = periods(employee.frequency), annualGross = Math.max(0, gross) * n;
    const enhancedCpp = Math.max(0, cpp) * .01 / .0595, annualTaxable = Math.max(0, n * (gross - enhancedCpp));
    const federalClaim = Math.max(0, Number(employee.federalClaim ?? FED_BASIC));
    const provincialClaim = Math.max(0, Number(employee.provincialClaim ?? j.basic));
    const annualBaseCpp = j.quebec ? Math.min(n * Math.max(0, cpp) * (.053 / .063), 3768.30) : Math.min(n * Math.max(0, cpp) * (.0495 / .0595), 3519.45);
    const annualEI = Math.min(n * Math.max(0, ei), j.quebec ? 895.70 : 1123.07);
    const annualQPIP = j.quebec ? Math.min(annualGross * .0043, 442.90) : 0;
    const fedCredit = .14 * federalClaim + .14 * (annualBaseCpp + annualEI + annualQPIP) + .14 * Math.min(1501, annualGross);
    let federal = Math.max(0, progressive(annualTaxable, FEDERAL_BRACKETS) - fedCredit), provincial = 0;
    if (j.quebec) {
      const qcTaxable = Math.max(0, annualGross - Math.min(annualGross * .06, 1450));
      provincial = Math.max(0, progressive(qcTaxable, j.brackets) - j.lowest * provincialClaim); federal = Math.max(0, federal * .835);
    } else {
      const provCredit = j.lowest * (provincialClaim + annualBaseCpp + annualEI);
      provincial = Math.max(0, progressive(annualTaxable, j.brackets) - provCredit);
      if (j.bcReduction) { const red = annualTaxable <= 25570 ? 805 : annualTaxable <= 44952 ? Math.max(0, 805 - (annualTaxable - 25570) * .0356) : 0; provincial = Math.max(0, provincial - Math.min(provincial, red)); }
      if (j.ontario) {
        const t4 = provincial, surtax = t4 <= 5818 ? 0 : t4 <= 7446 ? .2 * (t4 - 5818) : .2 * (t4 - 5818) + .36 * (t4 - 7446); let ohp = 0;
        if (annualTaxable > 20000) ohp = annualTaxable <= 36000 ? Math.min(300, .06 * (annualTaxable - 20000)) : annualTaxable <= 48000 ? Math.min(450, 300 + .06 * (annualTaxable - 36000)) : annualTaxable <= 72000 ? Math.min(600, 450 + .25 * (annualTaxable - 48000)) : annualTaxable <= 200000 ? Math.min(750, 600 + .25 * (annualTaxable - 72000)) : Math.min(900, 750 + .25 * (annualTaxable - 200000));
        const after = t4 + surtax, red = Math.max(0, Math.min(after, 600 - after)); provincial = Math.max(0, after + ohp - red);
      }
      if (j.code === 'AB') provincial += Math.max(0, (provCredit - 4896) * .25);
      if (j.code === 'YT') provincial += Math.min(annualGross, 1501) * .064;
    }
    const extra = Math.max(0, Number(employee.extraTax || 0));
    return { federalTax: r2(federal / n), provincialTax: r2(provincial / n), extraTax: extra, total: r2(federal / n + provincial / n + extra), annualTaxable };
  }

  /** One employee's pay-run line. ytd = { cpp, ei } already withheld this calendar year. */
  function calcItem(e, gross, other, ytd) {
    const cpp = estimateCPP(gross, e.frequency, ytd, e.province), ei = estimateEI(gross, ytd, e.province), tax = incomeTax(gross, e, cpp, ei), y = (ytd || {}).ei || 0;
    return { employeeId: e.id, name: e.name || `${e.first} ${e.last}`, province: e.province || DEFAULT_PROVINCE, gross: r2(gross), cpp: r2(cpp), ei: r2(ei), federalTax: tax.federalTax, provincialTax: tax.provincialTax, extraTax: tax.extraTax,
      incomeTax: tax.total, other: r2(other || 0), net: r2(gross - r2(cpp) - r2(ei) - tax.total - (other || 0)), employerCPP: r2(cpp), employerEI: r2(Math.min(ei * 1.4, Math.max(0, 1572.30 - y * 1.4))), annualTaxable: tax.annualTaxable };
  }
  const KEYS = ['gross', 'cpp', 'ei', 'federalTax', 'provincialTax', 'extraTax', 'incomeTax', 'other', 'net', 'employerCPP', 'employerEI'];
  const totals = (items) => Object.fromEntries(KEYS.map((k) => [k, r2(items.reduce((a, x) => a + (x[k] || 0), 0))]));

  /** Payroll journal. Throws if it does not balance (it must: net + deductions + employer cost = gross + employer cost). */
  function buildJournal(ref, date, start, end, items) {
    const t = totals(items);
    const lines = [{ account: 'Salaries and wages', debit: t.gross, credit: 0 }, { account: 'Employer payroll tax expense', debit: r2(t.employerCPP + t.employerEI), credit: 0 },
      { account: 'Payroll clearing / net pay payable', debit: 0, credit: t.net }, { account: 'CPP payable', debit: 0, credit: r2(t.cpp + t.employerCPP) }, { account: 'EI payable', debit: 0, credit: r2(t.ei + t.employerEI) },
      { account: 'Income tax payable', debit: 0, credit: t.incomeTax }, { account: 'Other payroll deductions payable', debit: 0, credit: t.other }].filter((x) => x.debit || x.credit);
    const dr = r2(lines.reduce((a, x) => a + x.debit, 0)), cr = r2(lines.reduce((a, x) => a + x.credit, 0));
    if (Math.abs(dr - cr) > 0.02) throw new Error(`Payroll journal does not balance (${dr.toFixed(2)} vs ${cr.toFixed(2)}).`);
    return { totals: t, journal: { ref, date, description: `Payroll run ${ref} (${start} to ${end})`, source: 'Payroll', lines, debit: dr, credit: cr } };
  }

  const api = { TAX_YEAR, JURISDICTIONS, STATUSES, PAYROLL_ACCOUNTS, DEFAULT_PROVINCE, FED_BASIC, periods, eligible, defaultGross, estimateCPP, estimateEI, incomeTax, calcItem, totals, buildJournal, r2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Payroll = api;
})(typeof window !== 'undefined' ? window : globalThis);
