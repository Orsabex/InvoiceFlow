import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePurchase, type PurchaseLine, type PurchaseProduct } from './purchase.ts';
const prods: PurchaseProduct[] = [{ id: 'm', name: 'Linzy', track_batches: true, track_expiry: true }, { id: 'p', name: 'Plain', track_batches: false, track_expiry: false }];
const line = (o: Partial<PurchaseLine> = {}): PurchaseLine => ({ productId: 'm', qty: '10', cost: '50', taxPct: '', batchNo: 'B1', expiry: '2028-01-01', ...o });

test('a complete batch line and a plain line are accepted', () => { assert.equal(validatePurchase('s', [line(), line({ productId: 'p', batchNo: '', expiry: '' })], prods), null); });
test('supplier and at least one line are required', () => {
  assert.match(validatePurchase('', [line()], prods)!, /supplier/); assert.match(validatePurchase('s', [], prods)!, /at least one line/);
});
test('product, quantity, cost and tax are checked with the line number', () => {
  assert.match(validatePurchase('s', [line({ productId: '' })], prods)!, /^Line 1: choose a product/);
  assert.match(validatePurchase('s', [line(), line({ qty: '0' })], prods)!, /^Line 2: quantity/);
  assert.match(validatePurchase('s', [line({ qty: 'abc' })], prods)!, /quantity/);
  assert.match(validatePurchase('s', [line({ cost: '5.123' })], prods)!, /unit cost/);
  assert.match(validatePurchase('s', [line({ taxPct: 'x' })], prods)!, /tax %/);
});
test('batch number and expiry are required only where the product tracks them', () => {
  assert.match(validatePurchase('s', [line({ batchNo: '  ' })], prods)!, /batch number is required for Linzy/);
  assert.match(validatePurchase('s', [line({ expiry: '' })], prods)!, /expiry date is required for Linzy/);
  assert.equal(validatePurchase('s', [line({ productId: 'p', batchNo: '', expiry: '' })], prods), null);
});
