import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup, requestPersistence } from './storage.ts';
import type { Op } from './outbox.ts';

test('backup file contains every unsynced invoice, a count and a dated filename', () => {
  const ops: Op[] = [{ id: 'a', type: 'offline_invoice', payload: { doc: { docNo: 'INV-D1-00001' } }, status: 'pending', attempts: 0, createdAt: 'x' }];
  const b = buildBackup(ops, new Date('2026-11-26T10:00:00Z'));
  assert.equal(b.filename, 'invoiceflow-unsynced-2026-11-26.json');
  const parsed = JSON.parse(b.text); assert.equal(parsed.count, 1); assert.ok(b.text.includes('INV-D1-00001'));
});
test('persistence request degrades gracefully when the Storage API is missing', async () => {
  assert.equal(await requestPersistence(), 'unsupported');
});
