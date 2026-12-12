import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcLine, calcDocument, parseScaled, divRound, formatMinor } from './calc.ts';
import { previewFefo } from './fefo.ts';

test('basic line: 8 x 100.00 with 18% tax = 944.00', () => {
  const r = calcLine({ qty: '8', unitPriceMinor: 10000, taxRatePct: '18' });
  assert.deepEqual(r, { grossMinor: 80000, discountMinor: 0, netMinor: 80000, taxMinor: 14400, totalMinor: 94400 });
});
test('discount then tax', () => {
  const r = calcLine({ qty: '1', unitPriceMinor: 10000, discountPct: '10', taxRatePct: '18' });
  assert.equal(r.discountMinor, 1000); assert.equal(r.netMinor, 9000);
  assert.equal(r.taxMinor, 1620);      assert.equal(r.totalMinor, 10620);
});
test('fractional qty and half-up rounding', () => {
  assert.equal(calcLine({ qty: '2.5', unitPriceMinor: 333 }).grossMinor, 833);   // 832.5 -> 833
  assert.equal(calcLine({ qty: '0.3333', unitPriceMinor: 100 }).grossMinor, 33); // 33.33 -> 33
});
test('classic float trap: 0.1+0.2 style amounts stay exact', () => {
  const d = calcDocument([{ qty: '3', unitPriceMinor: 10 }, { qty: '1', unitPriceMinor: 20 }]);
  assert.equal(d.grandTotalMinor, 50);
});
test('document invariant: grand = subtotal - discount + tax (matches DB check)', () => {
  const d = calcDocument([
    { qty: '3', unitPriceMinor: 3333, discountPct: '7.5', taxRatePct: '17' },
    { qty: '0.75', unitPriceMinor: 99999, taxRatePct: '5' },
    { qty: '12', unitPriceMinor: 1, discountPct: '33.3333' },
  ]);
  assert.equal(d.grandTotalMinor, d.subtotalMinor - d.discountTotalMinor + d.taxTotalMinor);
  assert.equal(d.grandTotalMinor, d.lines.reduce((a, l) => a + l.totalMinor, 0));
});
test('huge amounts do not overflow (BigInt intermediates)', () => {
  const r = calcLine({ qty: '1000000', unitPriceMinor: 1_000_000_000_000, taxRatePct: '18' }); // 1e18 minor gross
  assert.equal(r.grossMinor, 1e18);
});
test('bad input throws instead of producing NaN', () => {
  assert.throws(() => parseScaled('abc', 4));
  assert.throws(() => parseScaled('1.23456', 4));
  assert.throws(() => calcLine({ qty: '1', unitPriceMinor: 10.5 }));
});
test('negative values round away from zero (returns)', () => {
  assert.equal(divRound(-5n, 2n), -3n);
  assert.equal(divRound(5n, 2n), 3n);
});
test('FEFO preview: earliest non-expired first, expired skipped, reports shortage', () => {
  const b = [
    { batchId: 'x', batchNo: 'EXP', expiry: '2000-01-01', available: 100 },
    { batchId: 'b', batchNo: 'LATE', expiry: '2099-01-01', available: 50 },
    { batchId: 'a', batchNo: 'SOON', expiry: '2098-01-01', available: 5 },
  ];
  const r = previewFefo(b, 8, '2026-11-25');
  assert.deepEqual(r.allocations.map(a => [a.batchNo, a.qty]), [['SOON', 5], ['LATE', 3]]);
  assert.equal(previewFefo(b, 1000, '2026-11-25').shortBy, 945);
});
test('formatMinor never hides paisa (PKR defaults to 0 decimals in ICU)', () => {
  assert.ok(formatMinor(94450, 'PKR').includes('944.50'));
  assert.ok(formatMinor(94400, 'PKR').includes('944.00'));
});
