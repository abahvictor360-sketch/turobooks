const assert = require('assert'); const R = require('../app/turo-receipt.js'); const L = require('../app/ledger.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

// Text layer of a real Turo trip receipt as pdf.js returns it (lines rebuilt by R.linesFromItems).
const RECEIPT = `Print
Trip Receipt Reservation ID 63484884
Abbeygrate Car Rental Dieppe NB BOOKED 21 NOV, 2026 AT 17:00 UTC
Hyundai Elantra 2017
TRIP START TRIP END
Sun, 22 Nov, 2026; 18:00 AST Fri, 27 Nov, 2026; 17:00 AST
PICKUP LOCATION RETURN LOCATION
YQM Dieppe, NB Greater Moncton Roméo YQM Dieppe, NB Greater Moncton Roméo
GUEST Petmund Kwakye
DISTANCE INCLUDED 1500 km
$0.11 for each additional kilometer
TRIP PRICE $165.00
5 days @ $33.00/day
3+ DAY DISCOUNT - $4.95
22 Nov, 2026 to 27 Nov, 2026 @ 3% discount
DELIVERY FEE $35.00
GAS REIMBURSEMENT $17.63
GAS REIMBURSEMENT CONVENIENCE FEE $10.00
TRIP TOTAL $222.68
EARNINGS
TURO FEES - $68.27
Turo fees include the cost of your earnings plan and help us run the platform.
HARMONIZED SALES TAX - $10.24
The Harmonized Sales Tax (HST) applied to the services Turo provides on this trip
75234 1735 RT 0002
YOU EARNED $144.17
Thanks for using Turo`;

const expectFigures = (p) => {
  assert.strictEqual(p.reservationId, '63484884');
  assert.deepStrictEqual([p.tripPrice, p.salesDiscounts, p.otherEarnings, p.tripTotal, p.fees, p.feeTax, p.hostEarnings], [165, 4.95, 62.63, 222.68, 68.27, 10.24, 144.17]);
};

t('reads every figure from a Turo trip receipt', () => expectFigures(R.parse(RECEIPT)));
t('reads guest, vehicle, host and dates', () => {
  const p = R.parse(RECEIPT);
  assert.deepStrictEqual([p.guest, p.vehicle, p.host, p.booked, p.tripStart, p.tripEnd], ['Petmund Kwakye', 'Hyundai Elantra 2017', 'Abbeygrate Car Rental Dieppe NB', '2026-11-21', '2026-11-22', '2026-11-27']);
});
t('amounts split onto the line after their label still read', () => {
  const split = RECEIPT.replace('TURO FEES - $68.27\nTuro fees include the cost of your earnings plan and help us run the platform.', 'TURO FEES\nTuro fees include the cost of your earnings plan and help us run the platform.\n- $68.27')
    .replace('HARMONIZED SALES TAX - $10.24', 'HARMONIZED SALES TAX\n- $10.24');
  expectFigures(R.parse(split));
});
t('figures pass the ledger cross-checks and post a balanced journal clearing to host earnings', () => {
  const p = R.parse(RECEIPT);
  assert.deepStrictEqual(L.turoChecks(p), []);
  const { journal, summary } = L.buildJournal('63484884', p.tripEnd, 'trip', L.linesFromTuro(p), L.DEFAULT_TAX_CODES);
  assert.strictEqual(journal.debit, journal.credit);
  assert.strictEqual(summary.clearing, 144.17);
});
t('applyTo fills the pending transaction', () => {
  const tx = R.applyTo({ id: 'x', date: '2026-12-02', reference: 'UPLOAD-1' }, R.parse(RECEIPT));
  assert.deepStrictEqual([tx.reference, tx.date, tx.guest, tx.vehicle, tx.tripTotal, tx.hostEarnings], ['63484884', '2026-11-27', 'Petmund Kwakye', 'Hyundai Elantra 2017', 222.68, 144.17]);
});
t('other documents are not mistaken for receipts', () => {
  assert.strictEqual(R.parse('Invoice 123\nCanadian Tire\nTOTAL $45.00'), null);
  assert.strictEqual(R.parse(''), null);
});
t('dates in either order', () => { assert.strictEqual(R.isoDate('Nov 27, 2026'), '2026-11-27'); assert.strictEqual(R.isoDate('Fri, 27 Nov, 2026; 17:00'), '2026-11-27'); });
console.log(`${n} turo-receipt tests passed`);
