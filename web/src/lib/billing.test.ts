import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderRef, parseOrder, canOfferUpgrade, isOpen, validateReference } from './billing.ts';
test('order reference is short, uppercase and dash-free', () => assert.equal(orderRef('1f2e3d4c-aaaa-bbbb-cccc-000000000000'), '1F2E3D4C'));
test('parses an order row and rejects malformed ones', () => {
  const o = parseOrder({ id: 'x', plan_code: 'plus', period: 'annual', amount_minor: 1499000, status: 'submitted', reference: 'JC1' });
  assert.deepEqual([o?.planCode, o?.period, o?.amountMinor], ['plus', 'annual', 1499000]);
  for (const bad of [null, {}, { id: 'x' }, { id: 'x', plan_code: 'a', amount_minor: '5' }]) assert.equal(parseOrder(bad), null);
});
test('upgrade offered only for paid plans at or above the current rank', () => {
  assert.equal(canOfferUpgrade(2, 3, 399900), true); assert.equal(canOfferUpgrade(2, 2, 149900), true, 'renewal');
  assert.equal(canOfferUpgrade(2, 1, 0), false); assert.equal(canOfferUpgrade(3, 2, 149900), false, 'no downgrade here'); assert.equal(canOfferUpgrade(1, 5, null), false);
});
test('open order and reference validation', () => {
  assert.equal(isOpen({ id: 'a', planCode: 'p', period: 'monthly', amountMinor: 1, status: 'submitted', reference: null }), true);
  assert.equal(isOpen({ id: 'a', planCode: 'p', period: 'monthly', amountMinor: 1, status: 'paid', reference: null }), false); assert.equal(isOpen(null), false);
  assert.equal(validateReference('ab').ok, false); assert.deepEqual(validateReference(' JC-1234 '), { ok: true, ref: 'JC-1234' });
});
