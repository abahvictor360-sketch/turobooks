/* Expense receipt reader (app/expense-receipt.js). The two Shell texts are real OCR output of a phone photo of a fuel receipt, mistakes included. */
const assert = require('assert'); const E = require('../app/expense-receipt.js'); const L = require('../app/ledger.js'); let n = 0;
const t = (name, fn) => { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL ' + name + '\n' + e.stack); process.exit(1); } };
const SHELL_OCR_A = "TRANSACTION RECORD\nSHELL CANADA PRODUCTS\n429 ADELARD SAVOIE BLVD.\nDIEPPE, NB E14 7E6\n(506) 857-80gp\nTax Description Oty Amount\nB Bronze Noi\n11.590 | @ $1.521/ | $17.63\nSub Total $17.63\n15.0% HST tax on $0.00 $0.00 i\n0.0% PST tax on $0.00 $0.00\nTOTAL. $17.63 -\nDebit: $17.63\nChange $0.00 ]\nFuel Includes HST 15.0% $2.30\nFuel Includes PST 0.0% $0.00\nHST - Fuel - NB No. 137400032RT he\nTYPE: PURCHASE i\nInterac FLASH DEFAULT Fo\n: 17.63 \u2018UH\nA0NT tr :\nDATE: 17:00:18 i 8\nhn : pelle i\n: 94830 \u201ccl\nREFERENCE #: pl H 3\nAUTH #: \u00a5 . Md\n3 3 8\nInterac 0000002771010 =\nJIE 000008000. F\n! 181: at 4\nAPPROVED ~ THANK YOU Re\nELL FL a SR\nCIM TART\nSE Ze VOUT Tecords\n Rotain this oapy for YUE Tacgrgy\n{ PE EE CUSTOM R co \u00a5 #hy YEN\n| [HANR A\n";
const SHELL_OCR_B = "TRANSACTION RECORD\nSHELL CANADA PRODUCTS\n429 ADELARD D SAVOIE BLD,\nDIEPPE, NB E1g EG\n\n(506) 857-809p\nTax description Oty Amount\n\nB Bronze\n11.590 | @ \u00a21, cai L $17.63\n\nSub Total $17.63\n15.0% HST tax on $0.00 $0.00\n\n0.0% PST tax on $0.00 $0.00\nTOTAL $17.63\n\nDebit: $17.63\nChange $0.00\n\nFuel Includes HST 15.0% $2. >\nFuel Includes PST 0.0%\n\n$0.\nHST Fuel ~ 1B Mo. 1374000935\nTYPE: PURCHASE\n\nInterac FLASH DEFAULT\n\n: $ 17.63\npit 2026/11/27\nTIME: 17:00:18\nTERMINAL : 66679191\nEFERENCE #: 0014794830 H b\nJi #: 007808 | i\nInterac 0000002771016\nLr 800000800,\nil 2000\n\nAPPROVED - Te ng\ni INVOICE HBER\n\n";
const CTX = { accounts: L.DEFAULT_ACCOUNTS.map((a, i) => ({ id: 'a' + i, ...a })), taxCodes: L.DEFAULT_TAX_CODES };
const FILE = '20261127_170719.jpg';
t('Shell receipt (OCR, whole page): supplier, total, HST included in the total, fuel account, date from the file name', () => {
  const p = E.parse(SHELL_OCR_A, { filename: FILE });
  assert.deepStrictEqual([p.supplier, p.total, p.tax, p.net, p.taxRate, p.account, p.date], ['Shell Canada Products', 17.63, 2.3, 15.33, 15, 'Fuel', '2026-11-27']);
});
t('Shell receipt (OCR, single column, with a garbled HST amount): tax is worked out from the 15% rate and said so', () => {
  const p = E.parse(SHELL_OCR_B, { filename: FILE });
  assert.deepStrictEqual([p.supplier, p.total, p.tax, p.net, p.date], ['Shell Canada Products', 17.63, 2.3, 15.33, '2026-11-27']);
  assert.ok(p.warnings.some((w) => /worked out from the 15% rate/.test(w)));
});
t('the date printed on the receipt beats the file name', () => { assert.strictEqual(E.parse(SHELL_OCR_B, { filename: 'IMG_0001.jpg' }).date, '2026-11-27'); });
t('applyTo fills one expense line: 15.33 + HST15 tax excluded = 17.63 exactly as printed', () => {
  const tx = { id: 'x', date: '2026-12-05', desc: 'Expense receipt · ' + FILE }; E.applyTo(tx, E.parse(SHELL_OCR_A, { filename: FILE }), CTX);
  const li = tx.lineItems[0]; assert.deepStrictEqual([li.name, li.kind, li.account, li.amount, li.taxCode, li.taxMode, li.rate], ['Fuel', 'expense', 'Fuel', 15.33, 'HST15', 'exclusive', 15]);
  assert.strictEqual(tx.supplier, 'Shell Canada Products'); assert.strictEqual(tx.date, '2026-11-27'); assert.strictEqual(tx.desc, 'Shell Canada Products · Fuel'); assert.strictEqual(tx.receiptTotal, 17.63);
  const out = L.buildJournal('EXP-1', tx.date, tx.desc, tx.lineItems, CTX.taxCodes, 'Accounts payable');
  assert.strictEqual(out.summary.clearing, -17.63); assert.strictEqual(out.journal.debit, out.journal.credit);
});
t('tax listed on top of a subtotal: net is the subtotal', () => {
  const p = E.parse('Canadian Tire\n2026-11-02\nOil change      $60.00\nSubtotal   $60.00\nHST 15%   $9.00\nTOTAL   $69.00\nVISA $69.00', {});
  assert.deepStrictEqual([p.supplier, p.net, p.tax, p.total, p.taxOnTop, p.account, p.date], ['Canadian Tire', 60, 9, 69, true, 'Vehicle maintenance', '2026-11-02']);
});
t('no tax on the receipt: whole total, no tax code', () => {
  const p = E.parse('QUICK WASH\nCar wash deluxe  $12.00\nTOTAL $12.00', {}); const tx = {}; E.applyTo(tx, p, CTX);
  assert.deepStrictEqual([p.tax, tx.lineItems[0].amount, tx.lineItems[0].taxCode, tx.lineItems[0].account], [0, 12, 'NO-TAX', 'Vehicle cleaning']);
});
t('a tax rate your tax codes do not have keeps the full total with no tax and warns', () => {
  const p = E.parse('Some Shop\nSubtotal $100.00\nHST 9% $9.00\nTOTAL $109.00', {}); const tx = {}; E.applyTo(tx, p, CTX);
  assert.strictEqual(tx.lineItems[0].amount, 109); assert.strictEqual(tx.lineItems[0].taxCode, 'NO-TAX'); assert.ok(tx.extracted.warnings.some((w) => /matches none of your tax codes/.test(w)));
});
t('unreadable or total-less text gives nothing rather than a guess', () => {
  assert.strictEqual(E.parse('', {}), null); assert.strictEqual(E.parse('Hello there\nthanks for visiting', {}), null); assert.strictEqual(E.parse('TOTAL $0.00', {}), null);
});
t('tax is never larger than the total, and registration numbers are not read as money', () => {
  const p = E.parse('Shop\nHST No. 137400032RT\nGST $90.00\nTOTAL $20.00', {}); assert.strictEqual(p.tax, 0); assert.strictEqual(p.net, 20);
});
t('day/month dates are only trusted when unambiguous', () => {
  assert.strictEqual(E.findDate('27/11/2026', ''), '2026-11-27'); assert.strictEqual(E.findDate('11/27/2026', ''), '2026-11-27'); assert.strictEqual(E.findDate('05/12/2026', ''), '');
  assert.strictEqual(E.findDate('Nov 27, 2026', ''), '2026-11-27'); assert.strictEqual(E.findDate('27 Nov 2026', ''), '2026-11-27'); assert.strictEqual(E.findDate('nothing', '2026-11-27 receipt.png'), '2026-11-27');
  assert.strictEqual(E.findDate('2026/13/45', ''), '');
});
t('only expense accounts and active tax codes that exist are used', () => {
  const tx = {}; E.applyTo(tx, E.parse(SHELL_OCR_A, { filename: FILE }), { accounts: [{ name: 'Office', type: 'Expense' }], taxCodes: [{ code: 'HST15', rate: 15, treatment: 'exclusive', appliesTo: ['Expense'], active: false }] });
  assert.strictEqual(tx.lineItems[0].account, 'Office'); assert.strictEqual(tx.lineItems[0].taxCode, 'NO-TAX');
});

const CIRCLEK = `3 N NR td
| CIRCLE K/IRVING 2019
64, Champlain St.
Date + 2026/12/04 Time : 16:22:41
Fuel
8.040 L @ $1.515 /L $13.54
Sub-Total $13.54
HST (F) $0.00
HST (P) $0.00
Total $13.54
Debit: $13.54
FUEL INCLUDED HST (F) Fuel 5.0% $0.59
FUEL INCLUDED HST (P) Fuel 10.0% $1.18
CIRCLE K/IRVING
AMOUNT: $ 13.54`;
t('fuel receipt: store number after the name, noise line skipped, HST (F) and HST (P) both counted', () => {
  const p = E.parse(CIRCLEK, { filename: 'x.jpg' });
  assert.strictEqual(p.supplier, 'Circle K/Irving'); assert.strictEqual(p.total, 13.54); assert.strictEqual(p.tax, 1.77); assert.strictEqual(p.net, 11.77); assert.strictEqual(p.date, '2026-12-04'); assert.strictEqual(p.account, 'Fuel');
});
t('no labelled total: the amount a receipt repeats is used, with a warning; a single stray amount is not', () => {
  const p = E.parse('SOME SHOP\n2026/12/04\nPurchase $ 13.54\nPaid 13.54\nCard 13.54\nref 1.50', { filename: 'x.jpg' });
  assert.strictEqual(p.total, 13.54); assert.ok(p.warnings.some((w) => /repeated most often/.test(w)));
  assert.strictEqual(E.parse('SOME SHOP\nitem 4.20\nthanks', {}), null);
});
console.log(`\n${n} expense receipt tests passed`);
