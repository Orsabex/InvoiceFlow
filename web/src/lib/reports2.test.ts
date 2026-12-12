import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bucketOf, daysBetween, buildAgeing, toOpenDocs } from './ageing.ts';
import { expiryStatus, valueMinor, buildStockExpiry } from './stockExpiry.ts';
import { tableToCsv, renderTableHtml } from './reportTable.ts';

test('days between dates and bucket boundaries (30 -> 1-30, 31 -> 31-60, 90 -> 61-90, 91 -> 90+)', () => {
  assert.equal(daysBetween('2026-11-25', '2026-12-25'), 30);
  for (const [d, b] of [[-5, 0], [0, 0], [1, 1], [30, 1], [31, 2], [60, 2], [61, 3], [90, 3], [91, 4], [400, 4]] as const) assert.equal(bucketOf(d), b, String(d));
});
test('open documents: paid, cancelled, draft, quotation and fully-paid-by-amount are excluded; partial payments reduce the balance', () => {
  const base = { doc_no: 'X', issue_date: '2026-11-01', due_date: null, grand_total: 200, amount_paid: 0, customer: 'Ali' };
  const open = toOpenDocs([{ ...base, doc_type: 'sales_invoice', status: 'issued' }, { ...base, doc_type: 'sales_invoice', status: 'partially_paid', amount_paid: 50 },
    { ...base, doc_type: 'sales_invoice', status: 'paid', amount_paid: 200 }, { ...base, doc_type: 'sales_invoice', status: 'cancelled' }, { ...base, doc_type: 'sales_invoice', status: 'draft' },
    { ...base, doc_type: 'quotation', status: 'issued' }, { ...base, doc_type: 'sales_invoice', status: 'issued', amount_paid: 200 }, { ...base, doc_type: 'sales_invoice', status: 'issued', issue_date: null }]);
  assert.deepEqual(open.map(d => d.outstandingMinor), [20000, 15000]);
});
test('ageing: buckets by due date (issue date if none), totals add up, biggest debtor first, walk-ins grouped', () => {
  const docs = [{ docNo: '1', customer: 'Ali', issueDate: '2026-11-01', dueDate: '2026-11-20', outstandingMinor: 10000 }, { docNo: '2', customer: 'Ali', issueDate: '2026-09-01', dueDate: null, outstandingMinor: 5000 },
    { docNo: '3', customer: 'Bashir', issueDate: '2026-12-01', dueDate: null, outstandingMinor: 30000 }, { docNo: '4', customer: null, issueDate: '2026-08-01', dueDate: null, outstandingMinor: 700 }];
  const a = buildAgeing(docs, '2026-12-01');                     // Ali#1 11 days late, Ali#2 91 days late, Bashir current, walk-in 122 days late
  assert.deepEqual(a.rows.map(r => r.customer), ['Bashir', 'Ali', '(walk-in)']);
  assert.deepEqual(a.rows[1].buckets, [0, 10000, 0, 0, 5000]); assert.deepEqual(a.rows[0].buckets, [30000, 0, 0, 0, 0]);
  assert.equal(a.grandMinor, 45700); assert.equal(a.totals.reduce((x, y) => x + y, 0), a.grandMinor); assert.equal(a.rows.reduce((s, r) => s + r.totalMinor, 0), a.grandMinor);
});
test('expiry status: expired, near (<= window), ok, none; the expiry day itself is still valid', () => {
  assert.equal(expiryStatus('2026-11-26', '2026-11-27', 90).status, 'expired'); assert.equal(expiryStatus('2026-11-27', '2026-11-27', 90).status, 'near');
  assert.equal(expiryStatus('2027-02-25', '2026-11-27', 90).status, 'near'); assert.equal(expiryStatus('2027-02-26', '2026-11-27', 90).status, 'ok'); assert.equal(expiryStatus(null, '2026-11-27', 90).status, 'none');
});
test('stock value is exact and rounded once per batch', () => { assert.equal(valueMinor(10, 5), 5000); assert.equal(valueMinor(0.3, 10.25), 308); assert.equal(valueMinor(3, 0.3333), 100); });
test('stock & expiry report: FEFO order, at-risk totals, zero-qty hidden, only-at-risk filter keeps the true totals', () => {
  const rows = [{ productId: 'p1', sku: '128004', name: 'SIDOCAM', batchNo: 'LATE', expiry: '2028-01-01', qty: 20, cost: 10 }, { productId: 'p1', sku: '128004', name: 'SIDOCAM', batchNo: 'OLD', expiry: '2026-01-01', qty: 10, cost: 5 },
    { productId: 'p1', sku: '128004', name: 'SIDOCAM', batchNo: 'SOON', expiry: '2026-12-20', qty: 5, cost: 8 }, { productId: 'p2', sku: '1', name: 'EMPTY', batchNo: 'Z', expiry: '2026-01-01', qty: 0, cost: 9 }, { productId: 'p3', sku: '2', name: 'PLAIN', batchNo: null, expiry: null, qty: 4, cost: 2.5 }];
  const r = buildStockExpiry(rows, '2026-11-27'); const p1 = r.products.find(p => p.label.includes('SIDOCAM'))!;
  assert.deepEqual(p1.batches.map(b => [b.batchNo, b.status]), [['OLD', 'expired'], ['SOON', 'near'], ['LATE', 'ok']]);
  assert.deepEqual([r.expired.qty, r.expired.valueMinor, r.near.qty, r.near.valueMinor, r.totalValueMinor], [10, 5000, 5, 4000, 5000 + 4000 + 20000 + 1000]);
  assert.ok(!r.products.some(p => p.label.includes('EMPTY')));
  const risk = buildStockExpiry(rows, '2026-11-27', 90, true); assert.equal(risk.totalValueMinor, r.totalValueMinor); assert.deepEqual(risk.products[0].batches.map(b => b.batchNo), ['OLD', 'SOON']); assert.ok(!risk.products.some(p => p.label.includes('PLAIN')));
});
test('generic table CSV keeps negative numbers numeric but neutralises formulas in text', () => {
  const csv = tableToCsv(['Customer', 'Total'], [{ cells: ['=cmd|calc', 'Rs -5.00'], csv: ["=cmd|calc", '-5.00'] }, { cells: ['A, B', 'x'], csv: ['A, B', '12.50'] }]);
  assert.equal(csv, `Customer,Total\r\n'=cmd|calc,-5.00\r\n"A, B",12.50\r\n`);
});
test('generic table HTML escapes content and shows who printed', () => {
  const h = renderTableHtml('<b>Org</b>', 'Ageing', 'as of x', ['Customer', 'Total'], [{ cells: ['<script>alert(1)</script>', '1'] }], 'a@b.com', 'now');
  assert.ok(!h.includes('<script>alert') && !h.includes('<b>Org') && h.includes('Printed by: a@b.com'));
});
