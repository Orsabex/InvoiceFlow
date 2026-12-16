import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMovementHistory, type MvRow } from './movements.ts';
const mv = (date: string, reason: string, qtyDelta: number, batchNo: string | null = 'B1'): MvRow => ({ date, reason, batchNo, qtyDelta });

test('running quantity: receipts add, sales and write-offs reduce; closing = last balance', () => {
  const h = buildMovementHistory([mv('2026-12-01', 'opening', 10), mv('2026-12-02', 'sale', -4), mv('2026-12-03', 'damage', -3), mv('2026-12-04', 'adjustment', -2)], '', '');
  assert.deepEqual(h.lines.map(l => l.balance), [10, 6, 3, 1]); assert.equal(h.closing, 1); assert.equal(h.totalIn, 10); assert.equal(h.totalOut, 9);
  assert.deepEqual(h.lines.map(l => l.label), ['Opening stock / received', 'Sale', 'Damaged / expired', 'Count correction']);
});
test('date range: earlier movements become the opening quantity, later ones are left out', () => {
  const h = buildMovementHistory([mv('2026-11-20', 'opening', 20), mv('2026-12-02', 'sale', -5), mv('2027-01-02', 'sale', -9)], '2026-12-01', '2026-12-31');
  assert.equal(h.opening, 20); assert.equal(h.lines.length, 1); assert.equal(h.closing, 15);
});
test('same-day movements keep their original order; decimals do not drift', () => {
  const h = buildMovementHistory([mv('2026-12-01', 'opening', 0.1), mv('2026-12-01', 'opening', 0.2), mv('2026-12-01', 'sale', -0.3)], '', '');
  assert.deepEqual(h.lines.map(l => l.balance), [0.1, 0.3, 0]); assert.equal(h.closing, 0);
});
test('unknown reasons are shown as they are; a missing batch is blank', () => {
  const h = buildMovementHistory([mv('2026-12-01', 'something_new', 1, null)], '', ''); assert.equal(h.lines[0]!.label, 'something_new'); assert.equal(h.lines[0]!.batchNo, '');
});
