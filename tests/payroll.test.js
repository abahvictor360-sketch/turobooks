const assert = require('assert'), fs = require('fs'), vm = require('vm'); const P = require('../app/payroll.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

// Parity: run the MVP's own functions (extracted from its source) and compare with the ported ones.
const MVP = '/root/.claude/uploads/c2e60997-d269-5377-b4b5-4eb7dd32d49e/b929fee1-AccountingBooks_MVP.html';
const have = fs.existsSync(MVP);
if (have) {
  const src = fs.readFileSync(MVP, 'utf8'), a = src.indexOf('const PAYROLL_TAX_YEAR'), b = src.indexOf('const EMPLOYEE_STATUSES');
  const c = src.indexOf('function payrollPeriods'), d = src.indexOf('let editingPayrollRef');
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(src.slice(a, b) + src.slice(c, d) + ';this.calculateIncomeTax=calculateIncomeTax;this.estimateCPP=estimateCPP;this.estimateEI=estimateEI;', ctx);
  t('parity with the MVP: CPP, EI and income tax for every province and frequency', () => {
    let cases = 0;
    for (const province of Object.keys(P.JURISDICTIONS)) for (const frequency of ['Weekly', 'Biweekly', 'Semi-monthly', 'Monthly']) for (const gross of [0, 250, 1200, 2500, 6500, 14000]) for (const ytd of [{ cpp: 0, ei: 0 }, { cpp: 4000, ei: 1000 }]) {
      const e = { province, frequency, extraTax: 5 };
      const mc = ctx.estimateCPP(gross, frequency, ytd, province), me = ctx.estimateEI(gross, ytd, province), mt = ctx.calculateIncomeTax(gross, e, mc, me);
      const pc = P.estimateCPP(gross, frequency, ytd, province), pe = P.estimateEI(gross, ytd, province), pt = P.incomeTax(gross, e, pc, pe);
      assert.strictEqual(pc, mc); assert.strictEqual(pe, me);
      assert.deepStrictEqual([pt.federalTax, pt.provincialTax, pt.total], [mt.federalTax, mt.provincialTax, mt.total], `${province} ${frequency} ${gross}`); cases++;
    }
    console.log(`   (${cases} cases identical)`);
  });
} else console.log('   (MVP file not present: parity test skipped)');

const emp = { id: 'e1', first: 'Ada', last: 'Obi', name: 'Ada Obi', rate: 20, hoursPerWeek: 40, frequency: 'Biweekly', province: 'New Brunswick' };
t('default gross = rate x hours x periods factor', () => { assert.strictEqual(P.defaultGross(emp), 1600); assert.strictEqual(P.defaultGross({ ...emp, frequency: 'Monthly' }), 3466.67); });
t('pay-run line: net = gross - CPP - EI - tax - other, all non-negative', () => {
  const i = P.calcItem(emp, 1600, 10, { cpp: 0, ei: 0 });
  assert.ok(i.cpp > 0 && i.ei > 0 && i.incomeTax > 0); assert.strictEqual(i.net, P.r2(1600 - i.cpp - i.ei - i.incomeTax - 10));
});
t('CPP and EI stop at their annual caps (year-to-date aware)', () => {
  assert.strictEqual(P.estimateCPP(5000, 'Biweekly', { cpp: 4230.45 }, 'Ontario'), 0); assert.strictEqual(P.estimateEI(5000, { ei: 1123.07 }, 'Ontario'), 0);
  assert.ok(P.estimateCPP(5000, 'Biweekly', { cpp: 4200 }, 'Ontario') <= 30.45 + 1e-9);
});
t('payroll journal balances and uses the payroll accounts', () => {
  const items = [P.calcItem(emp, 1600, 0, {}), P.calcItem({ ...emp, id: 'e2', province: 'Ontario', rate: 35 }, 2800, 25, {})];
  const { journal, totals } = P.buildJournal('PR-1', '2026-03-01', '2026-02-15', '2026-02-28', items);
  assert.strictEqual(journal.debit, journal.credit); assert.strictEqual(totals.gross, 4400);
  assert.deepStrictEqual(journal.lines.map((l) => l.account).slice(0, 3), ['Salaries and wages', 'Employer payroll tax expense', 'Payroll clearing / net pay payable']);
  const netCredit = journal.lines.find((l) => l.account === 'Payroll clearing / net pay payable').credit; assert.strictEqual(netCredit, totals.net);
});
t('status eligibility', () => { assert.ok(P.eligible({})); assert.ok(P.eligible({ status: 'Paid leave of absence' })); ['Unpaid leave of absence', 'Terminated', 'Not on payroll', 'Deceased'].forEach((s) => assert.ok(!P.eligible({ status: s }))); });
console.log(`\n${n} passed`);
