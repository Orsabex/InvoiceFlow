import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creditCheck, outstandingByParty } from './credit.ts';
import { validateCustomer } from './customers.ts';
test('credit levels: none without a limit, ok, near (>=80%), over (> limit), exact limit is still allowed', () => {
  assert.equal(creditCheck(0, 999999, 5).level, 'none'); assert.equal(creditCheck(30000, 10000, 10000).level, 'ok'); assert.equal(creditCheck(30000, 20000, 4000).level, 'near');
  assert.equal(creditCheck(30000, 20000, 10000).level, 'near', 'exactly at the limit is not over'); const o = creditCheck(30000, 20000, 15000);
  assert.deepEqual([o.level, o.overByMinor, o.exposureMinor], ['over', 5000, 35000]); assert.equal(creditCheck(30000, 10000, 5000).remainingMinor, 15000);
});
test('outstanding per customer: only open sales documents, balance after payments, walk-ins ignored', () => {
  const m = outstandingByParty([{ party_id: 'a', doc_type: 'sales_invoice', status: 'issued', grand_total: 200, amount_paid: 0 }, { party_id: 'a', doc_type: 'sales_invoice', status: 'partially_paid', grand_total: 100, amount_paid: 40 },
    { party_id: 'a', doc_type: 'sales_invoice', status: 'paid', grand_total: 500, amount_paid: 500 }, { party_id: 'a', doc_type: 'sales_invoice', status: 'cancelled', grand_total: 9, amount_paid: 0 }, { party_id: 'a', doc_type: 'quotation', status: 'issued', grand_total: 9, amount_paid: 0 },
    { party_id: null, doc_type: 'sales_invoice', status: 'issued', grand_total: 50, amount_paid: 0 }, { party_id: 'b', doc_type: 'sales_invoice', status: 'issued', grand_total: 10.5, amount_paid: 0 }]);
  assert.equal(m.get('a'), 26000); assert.equal(m.get('b'), 1050); assert.equal(m.size, 2);
});
test('customer form validation', () => {
  assert.equal(validateCustomer({ name: ' ', phone: '', region: '', creditLimit: '' }).ok, false); assert.equal(validateCustomer({ name: 'A', phone: '', region: '', creditLimit: 'abc' }).ok, false);
  assert.equal(validateCustomer({ name: 'A', phone: '', region: '', creditLimit: '-5' }).ok, false); assert.equal(validateCustomer({ name: 'A', phone: '', region: '', creditLimit: '1.234' }).ok, false);
  assert.deepEqual(validateCustomer({ name: ' Ali ', phone: ' 0300 ', region: ' Lahore ', creditLimit: '300.50' }), { ok: true, value: { name: 'Ali', phone: '0300', region: 'Lahore', creditLimitMinor: 30050 } });
  assert.deepEqual(validateCustomer({ name: 'B', phone: '', region: '', creditLimit: '' }), { ok: true, value: { name: 'B', phone: null, region: null, creditLimitMinor: 0 } });
});
