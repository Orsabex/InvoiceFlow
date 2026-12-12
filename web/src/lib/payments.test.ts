import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePayment, paymentDirection } from './payments.ts';

test('accepts exact and partial amounts', () => {
  assert.deepEqual(validatePayment('944.50', 94450), { ok: true, minor: 94450 });
  assert.deepEqual(validatePayment('100', 94450), { ok: true, minor: 10000 });
});
test('rejects zero, negative, over-balance, junk, 3 decimals', () => {
  for (const bad of ['0', '-5', '', 'abc', '1.234']) assert.equal(validatePayment(bad, 94450).ok, false, bad);
  assert.equal(validatePayment('944.51', 94450).ok, false);
});
test('direction: purchase invoices are paid out, sales are received', () => {
  assert.equal(paymentDirection('purchase_invoice'), 'out');
  assert.equal(paymentDirection('sales_invoice'), 'in');
});
