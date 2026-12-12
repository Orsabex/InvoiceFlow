import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Outbox, type KV, type SendResult, isNetworkError } from './outbox.ts';
import { nextDocNo, isDeviceDocNo } from './numbering.ts';
import { buildOfflineDocument, deductStock, type CachedProduct, type StockRow } from './offlineInvoice.ts';

const mem = (): KV => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) }; };
const med: CachedProduct = { id: 'p1', name: 'Sidocam 20mg', salePriceMinor: 10000, taxRatePct: '0', kind: 'goods', trackBatches: true };
const plain: CachedProduct = { id: 'p2', name: 'Box', salePriceMinor: 5000, taxRatePct: '18', kind: 'goods', trackBatches: false };
const svc: CachedProduct = { id: 'p3', name: 'Delivery', salePriceMinor: 0, taxRatePct: '0', kind: 'service', trackBatches: false };
const stock: StockRow[] = [
  { productId: 'p1', batchId: 'bX', batchNo: 'EXPIRED', expiry: '2026-01-01', available: 100 },
  { productId: 'p1', batchId: 'bL', batchNo: 'LATE', expiry: '2027-06-01', available: 50 },
  { productId: 'p1', batchId: 'bS', batchNo: 'SOON', expiry: '2026-12-31', available: 5 },
  { productId: 'p2', batchId: null, batchNo: null, expiry: null, available: 3 },
];
const base = { orgId: 'o', partyId: null, docNo: 'INV-D1-00001', clientUuid: 'c1', currency: 'PKR', issueDate: '2026-11-25', products: [med, plain, svc], stock, warehouseId: 'w1' };
const L = (productId: string | null, qty: string, price = 10000, tax = '0') => ({ productId, description: 'x', qty, unitPriceMinor: price, discountPct: '0', taxRatePct: tax });

test('FEFO split: 8 units = 5 from earliest valid batch + 3 from next; expired batch never used', () => {
  const d = buildOfflineDocument({ ...base, lines: [L('p1', '8')] });
  assert.deepEqual(d.lines.map(l => [l.batchNo, l.qty]), [['SOON', '5'], ['LATE', '3']]);
  assert.ok(d.lines.every(l => l.warehouseId === 'w1' && l.expiry));
  assert.equal(d.grandTotalMinor, 80000);
});
test('totals invariant holds on split lines', () => {
  const d = buildOfflineDocument({ ...base, lines: [L('p1', '8', 3333, '17'), L('p2', '2', 5000, '18')] });
  assert.equal(d.grandTotalMinor, d.subtotalMinor - d.discountTotalMinor + d.taxTotalMinor);
  assert.equal(d.grandTotalMinor, d.lines.reduce((a, l) => a + l.totalMinor, 0));
});
test('shortage and bad qty throw instead of producing a wrong invoice', () => {
  assert.throws(() => buildOfflineDocument({ ...base, lines: [L('p1', '1000')] }), /Not enough non-expired stock/);
  assert.throws(() => buildOfflineDocument({ ...base, lines: [L('p2', '4')] }), /Not enough stock/);
  assert.throws(() => buildOfflineDocument({ ...base, lines: [L('p1', '0')] }), /greater than zero/);
  assert.throws(() => buildOfflineDocument({ ...base, lines: [] }), /at least one line/);
});
test('services and custom items need no stock or warehouse', () => {
  const d = buildOfflineDocument({ ...base, warehouseId: null, lines: [L('p3', '1', 20000), L(null, '2', 100)] });
  assert.ok(d.lines.every(l => l.warehouseId === null && l.batchId === null));
});
test('local stock is reduced after an offline sale (no double-selling the same units)', () => {
  const d1 = buildOfflineDocument({ ...base, lines: [L('p1', '8')] });
  const s2 = deductStock(stock, d1.lines);
  assert.equal(s2.find(s => s.batchId === 'bS')!.available, 0);
  assert.equal(s2.find(s => s.batchId === 'bL')!.available, 47);
  assert.equal(stock.find(s => s.batchId === 'bS')!.available, 5, 'original not mutated');
  assert.throws(() => buildOfflineDocument({ ...base, stock: s2, lines: [L('p1', '48')] }), /Not enough/);
});
test('device numbering is sequential, per device, and recognisable', () => {
  const kv = mem();
  assert.equal(nextDocNo(kv, 'o', 'D1'), 'INV-D1-00001'); assert.equal(nextDocNo(kv, 'o', 'D1'), 'INV-D1-00002');
  assert.equal(nextDocNo(kv, 'o', 'D2'), 'INV-D2-00001');
  assert.ok(isDeviceDocNo('INV-D1-00002', 'D1')); assert.ok(!isDeviceDocNo('INV-D2-00001', 'D1'));
});
test('outbox: network failure stops the run and loses nothing; later retry sends in order', async () => {
  const ob = new Outbox(mem()); ob.enqueue('inv', 'a', 'id-a'); ob.enqueue('inv', 'b', 'id-b');
  const seen: string[] = [];
  let r = await ob.flush(async op => { seen.push(op.id); return { kind: 'network' }; });
  assert.deepEqual(seen, ['id-a']); assert.equal(r.stoppedOffline, true); assert.equal(ob.pendingCount(), 2);
  seen.length = 0; r = await ob.flush(async op => { seen.push(op.id); return { kind: 'ok' }; });
  assert.deepEqual(seen, ['id-a', 'id-b']); assert.equal(ob.pendingCount(), 0); assert.equal(r.sent, 2);
});
test('outbox: rejected/conflict ops are parked with a reason and do not block the rest', async () => {
  const ob = new Outbox(mem()); ob.enqueue('inv', 1, 'a'); ob.enqueue('inv', 2, 'b'); ob.enqueue('inv', 3, 'c');
  const res: Record<string, SendResult> = { a: { kind: 'conflict', reason: 'stock short' }, b: { kind: 'rejected', reason: 'bad' }, c: { kind: 'ok' } };
  await ob.flush(async op => res[op.id]);
  assert.deepEqual(ob.needsAttention().map(o => [o.id, o.status, o.lastError]), [['a', 'conflict', 'stock short'], ['b', 'rejected', 'bad']]);
  assert.equal(ob.pendingCount(), 0);
  ob.dismiss('a'); assert.equal(ob.needsAttention().length, 1);
});
test('outbox: op id is stable across retries (server idempotency key) and survives reload', async () => {
  const kv = mem(); new Outbox(kv).enqueue('inv', 'x', 'fixed-id');
  const again = new Outbox(kv); assert.equal(again.list()[0].id, 'fixed-id');
  await again.flush(async () => ({ kind: 'network' })); await again.flush(async () => ({ kind: 'network' }));
  assert.equal(again.list()[0].id, 'fixed-id'); assert.equal(again.list()[0].attempts, 2);
});
test('outbox: concurrent flushes do not double-send', async () => {
  const ob = new Outbox(mem()); ob.enqueue('inv', 1, 'a'); let calls = 0;
  const slow = async () => { calls++; await new Promise(r => setTimeout(r, 20)); return { kind: 'ok' } as SendResult; };
  await Promise.all([ob.flush(slow), ob.flush(slow)]); assert.equal(calls, 1);
});
test('network error detection', () => { assert.ok(isNetworkError('TypeError: Failed to fetch')); assert.ok(!isNetworkError('duplicate key')); });

import { offlineDocToRender, type OfflineCache } from './offlineRender.ts';
import { renderDocumentHtml } from './render.ts';
test('offline invoice prints batch and expiry, party name, final number; draft watermark is absent', () => {
  const d = buildOfflineDocument({ ...base, partyId: 'pa', lines: [L('p1', '8')] });
  const cache = { parties: [{ id: 'pa', name: 'Ali <b>Store</b>' }], org: { name: 'Acme' } } as unknown as OfflineCache;
  const r = offlineDocToRender({ ...d, docNo: 'INV-D1-00007' }, cache);
  const html = renderDocumentHtml(cache.org, r.doc, r.lines, 'a4');
  assert.ok(html.includes('INV-D1-00007') && html.includes('Batch SOON') && html.includes('exp 2026-12-31') && html.includes('Batch LATE'));
  assert.ok(html.includes('Ali &lt;b&gt;Store') && !html.includes('class="wm"'));
});
