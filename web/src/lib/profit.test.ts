import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildProfit, type PLine, type PMove } from './profit.ts';
const line = (lineId: string, productId: string | null, qtyBase: number, netMinor: number, sign: 1 | -1 = 1, description = 'Item'): PLine => ({ lineId, productId, description, sign, qtyBase, netMinor });

test('batch cost is used when the stock came from a batch; margin is profit / revenue', () => {
  const lines = [line('l1', 'p1', 8, 80000)]; const moves: PMove[] = [{ docLineId: 'l1', batchId: 'bA', qtyBase: 5 }, { docLineId: 'l1', batchId: 'bB', qtyBase: 3 }];
  const p = buildProfit(lines, moves, { batch: { bA: 5000, bB: 6000 }, product: { p1: 4000 } });
  assert.equal(p.costMinor, 5 * 5000 + 3 * 6000); assert.equal(p.profitMinor, 80000 - 43000); assert.equal(p.marginPct, 46.3); assert.equal(p.missingCostRows, 0);
});
test('products without batches fall back to the product purchase price', () => {
  const p = buildProfit([line('l1', 'p1', 10, 50000)], [], { batch: {}, product: { p1: 3000 } }); assert.equal(p.costMinor, 30000); assert.equal(p.profitMinor, 20000);
});
test('a return takes revenue and cost back; free-text lines have revenue only', () => {
  const lines = [line('s1', 'p1', 10, 100000), line('r1', 'p1', 4, 40000, -1), line('t1', null, 1, 5000, 1, 'Delivery')];
  const p = buildProfit(lines, [], { batch: {}, product: { p1: 6000 } }); const w = p.rows.find(r => r.key === 'p1')!;
  assert.equal(w.qty, 6); assert.equal(w.revenueMinor, 60000); assert.equal(w.costMinor, 36000); assert.equal(w.profitMinor, 24000); assert.equal(p.revenueMinor, 65000); assert.equal(p.costMinor, 36000);
});
test('missing cost is flagged, never silently treated as a real zero', () => {
  const p = buildProfit([line('l1', 'p1', 2, 20000)], [], { batch: {}, product: {} }); assert.equal(p.missingCostRows, 1); assert.equal(p.rows[0]!.costMissing, true); assert.equal(p.costMinor, 0);
});
test('rows are ordered by profit and zero revenue has no margin', () => {
  const p = buildProfit([line('a', 'p1', 1, 1000, 1, 'A'), line('b', 'p2', 1, 9000, 1, 'B'), line('c', 'p3', 1, 0, 1, 'C')], [], { batch: {}, product: { p1: 100, p2: 100, p3: 100 } });
  assert.deepEqual(p.rows.map(r => r.name), ['B', 'A', 'C']); assert.equal(p.rows[2]!.marginPct, null);
});
