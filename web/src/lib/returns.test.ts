import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canReturn, validateReturnQty } from './documents.ts';

test('only issued sales invoices can be returned', () => {
  assert.equal(canReturn('sales_invoice', 'issued'), true); assert.equal(canReturn('tax_invoice', 'paid'), true); assert.equal(canReturn('pos_receipt', 'partially_paid'), true);
  assert.equal(canReturn('sales_invoice', 'draft'), false); assert.equal(canReturn('sales_invoice', 'cancelled'), false);
  assert.equal(canReturn('purchase_invoice', 'issued'), false); assert.equal(canReturn('sales_return', 'issued'), false); assert.equal(canReturn('quotation', 'issued'), false);
});
test('return quantity: empty means skip; positive and not more than sold', () => {
  assert.equal(validateReturnQty('', 5), null); assert.equal(validateReturnQty('  ', 5), null);
  assert.equal(validateReturnQty('2', 5), null); assert.equal(validateReturnQty('5', 5), null); assert.equal(validateReturnQty('0.5', 5), null);
  assert.match(validateReturnQty('0', 5)!, /positive/); assert.match(validateReturnQty('abc', 5)!, /positive/); assert.match(validateReturnQty('-1', 5)!, /positive/);
  assert.match(validateReturnQty('6', 5)!, /more than was sold \(5\)/);
});
