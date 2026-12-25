import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStatement, type StmtDoc, type StmtPayment } from './statement.ts';
const inv = (docNo: string, date: string, grandMinor: number, status = 'issued', docType = 'sales_invoice'): StmtDoc => ({ docNo, docType, status, date, grandMinor });
const pay = (paidAt: string, amountMinor: number, direction: 'in' | 'out' = 'in', reference: string | null = null): StmtPayment => ({ paidAt, method: 'cash', direction, amountMinor, reference });

test('running balance: invoices add, payments and credit notes reduce; closing = sum', () => {
  const s = buildStatement([inv('INV-1', '2026-12-01', 100000), inv('CN-1', '2026-12-03', 10000, 'issued', 'credit_note'), inv('INV-2', '2026-12-05', 50000)],
    [pay('2026-12-02T10:00:00Z', 40000)], '', '');
  assert.deepEqual(s.lines.map(l => l.balanceMinor), [100000, 60000, 50000, 100000]);
  assert.equal(s.closingMinor, 100000); assert.equal(s.totalDebitMinor, 150000); assert.equal(s.totalCreditMinor, 50000); assert.equal(s.openingMinor, 0);
});
test('drafts, quotations and purchase documents are left out; cancelled shows with no effect', () => {
  const s = buildStatement([inv('D', '2026-12-01', 999, 'draft'), inv('Q', '2026-12-01', 999, 'issued', 'quotation'), inv('P', '2026-12-01', 999, 'issued', 'purchase_invoice'),
    inv('X', '2026-12-02', 5000, 'cancelled'), inv('OK', '2026-12-03', 7000)], [], '', '');
  assert.deepEqual(s.lines.map(l => l.ref), ['X', 'OK']); assert.equal(s.lines[0]!.debitMinor, 0); assert.equal(s.lines[0]!.note, 'cancelled'); assert.equal(s.closingMinor, 7000);
});
test('date range: earlier activity becomes the opening balance; later activity is excluded', () => {
  const docs = [inv('A', '2026-11-10', 30000), inv('B', '2026-12-10', 20000), inv('C', '2027-01-05', 99999)]; const pays = [pay('2026-11-20T00:00:00Z', 10000)];
  const s = buildStatement(docs, pays, '2026-12-01', '2026-12-31');
  assert.equal(s.openingMinor, 20000); assert.deepEqual(s.lines.map(l => l.ref), ['B']); assert.equal(s.lines[0]!.balanceMinor, 40000); assert.equal(s.closingMinor, 40000);
});
test('a refund paid out to the customer increases what they owe; same-day order: invoice, credit note, payment', () => {
  const s = buildStatement([inv('I', '2026-12-01', 1000), inv('C', '2026-12-01', 200, 'issued', 'credit_note')], [pay('2026-12-01T09:00:00Z', 300), pay('2026-12-02T09:00:00Z', 50, 'out')], '', '');
  assert.deepEqual(s.lines.map(l => l.kind), ['Invoice', 'Credit note', 'Payment (cash)', 'Refund (cash)']); assert.deepEqual(s.lines.map(l => l.balanceMinor), [1000, 800, 500, 550]);
});
test('advance payment with no invoice gives a negative balance (customer is in credit)', () => {
  const s = buildStatement([], [pay('2026-12-01T00:00:00Z', 2500)], '', ''); assert.equal(s.closingMinor, -2500);
});

test('supplier side: purchase invoices raise what we owe, payments and purchase returns lower it', () => {
  const docs: StmtDoc[] = [inv('PI-1', '2026-12-01', 100000, 'issued', 'purchase_invoice'), inv('PI-2', '2026-12-05', 50000, 'issued', 'purchase_invoice'), inv('PR-1', '2026-12-06', 10000, 'issued', 'purchase_return'), inv('SALE', '2026-12-01', 999, 'issued', 'sales_invoice')];
  const s = buildStatement(docs, [pay('2026-12-03T10:00:00Z', 40000, 'out')], '', '', 'supplier');
  assert.deepEqual(s.lines.map(l => l.balanceMinor), [100000, 60000, 110000, 100000]); assert.equal(s.closingMinor, 100000);
  assert.deepEqual(s.lines.map(l => l.kind), ['Purchase invoice', 'Payment (cash)', 'Purchase invoice', 'Purchase return']);
});
test('supplier side: money received back from a supplier raises what we owe; customer documents are ignored', () => {
  const s = buildStatement([inv('PI-1', '2026-12-01', 1000, 'issued', 'purchase_invoice'), inv('INV-9', '2026-12-01', 5000)], [pay('2026-12-02T00:00:00Z', 200, 'in')], '', '', 'supplier');
  assert.equal(s.closingMinor, 1200); assert.equal(s.lines.length, 2); assert.equal(s.lines[1]!.kind, 'Refund (cash)');
});
test('the customer side is unchanged when no side is given', () => {
  assert.equal(buildStatement([inv('P', '2026-12-01', 500, 'issued', 'purchase_invoice')], [], '', '').lines.length, 0);
});
