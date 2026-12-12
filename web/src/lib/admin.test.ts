import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAdminOrgs, validateAdminReason } from './admin.ts';
test('parses admin rows and drops malformed ones', () => {
  const rows = parseAdminOrgs([{ r_org_id: 'a', r_name: 'Acme', r_status: 'suspended', r_plan: 'plus', r_sub_status: 'active', r_invoices: 12, r_users: 3, r_devices: 2, r_created: 'x' }, { r_name: 'no id' }, null]);
  assert.equal(rows.length, 1); assert.deepEqual([rows[0].plan, rows[0].invoices, rows[0].status], ['plus', 12, 'suspended']);
  assert.deepEqual(parseAdminOrgs('nope'), []);
});
test('reason is mandatory and trimmed', () => {
  assert.equal(validateAdminReason(' ').ok, false); assert.equal(validateAdminReason('ab').ok, false);
  assert.deepEqual(validateAdminReason('  pilot  '), { ok: true, reason: 'pilot' });
});
