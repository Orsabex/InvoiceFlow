import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboard, type DDoc, type DLevel } from './dashboard.ts';
const doc = (docType: string, status: string, issueDate: string, grandMinor: number, paidMinor = 0): DDoc => ({ docType, status, issueDate, grandMinor, paidMinor });
const lvl = (product: string, expiry: string | null, qty = 5): DLevel => ({ qty, product, batchNo: 'B', expiry });

test('today and this month count issued sales; drafts and cancelled do not; a return is subtracted', () => {
  const d = buildDashboard([doc('sales_invoice', 'issued', '2026-12-19', 10000), doc('sales_invoice', 'paid', '2026-12-02', 5000), doc('sales_invoice', 'draft', '2026-12-19', 999), doc('sales_invoice', 'cancelled', '2026-12-19', 999),
    doc('sales_return', 'issued', '2026-12-19', 3000), doc('sales_invoice', 'issued', '2026-11-30', 7000), doc('purchase_invoice', 'issued', '2026-12-19', 8000)], [], '2026-12-19');
  assert.equal(d.todayMinor, 7000); assert.equal(d.todayCount, 1); assert.equal(d.monthMinor, 12000); assert.equal(d.monthCount, 2);
});
test('receivable is what open invoices still owe; paid and draft are not owed', () => {
  const d = buildDashboard([doc('sales_invoice', 'issued', '2026-12-01', 10000), doc('sales_invoice', 'partially_paid', '2026-12-02', 5000, 2000), doc('sales_invoice', 'paid', '2026-12-03', 4000, 4000), doc('sales_invoice', 'draft', '2026-12-04', 900)], [], '2026-12-19');
  assert.equal(d.receivableMinor, 13000); assert.equal(d.owingCustomers, 2);
});
test('expired and expiring-soon stock only counts batches that still hold stock', () => {
  const d = buildDashboard([], [lvl('A', '2026-12-01'), lvl('B', '2026-12-19'), lvl('C', '2027-01-30'), lvl('D', '2027-03-01'), lvl('E', '2026-12-05', 0), lvl('F', null)], '2026-12-19');
  assert.deepEqual(d.expired.map(l => l.product), ['A']); assert.deepEqual(d.expiringSoon.map(l => l.product), ['B', 'C']);
});
