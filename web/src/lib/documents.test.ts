import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canCancel, validateReason } from './documents.ts';
test('only unpaid issued/sent/overdue documents are cancellable', () => {
  for (const s of ['issued', 'sent', 'overdue']) assert.equal(canCancel(s, 0), true, s);
  for (const s of ['draft', 'paid', 'partially_paid', 'cancelled', 'reversed']) assert.equal(canCancel(s, 0), false, s);
  assert.equal(canCancel('issued', 100), false);
});
test('reason must be meaningful', () => {
  assert.equal(validateReason('  ').ok, false); assert.equal(validateReason('ab').ok, false);
  assert.deepEqual(validateReason(' wrong customer '), { ok: true, reason: 'wrong customer' });
});
