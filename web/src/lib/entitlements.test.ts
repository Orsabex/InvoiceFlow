import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEntitlements, quotaStatus, checkIssue, offlineGrace, type Entitlements } from './entitlements.ts';

const ent = (limit: number | null, used: number): Entitlements => ({ planCode: 'free', planName: 'Free', placeholder: true,
  limits: { invoices_per_month: limit }, features: { offline: true }, usage: { invoices: used, periodStart: '2026-11-01', periodEnd: '2026-12-01' } });

test('parses a server payload; null/missing limits mean unlimited', () => {
  const e = parseEntitlements({ plan_code: 'ultra', plan_name: 'Ultra', placeholder: true, limits: {}, features: { api: true, x: 'no' }, usage: { invoices: 7, period_start: '2026-11-01', period_end: '2026-12-01' } });
  assert.equal(e?.planName, 'Ultra'); assert.equal(e?.features.api, true); assert.equal(e?.features.x, false);
  assert.equal(quotaStatus(e, 0).level, 'unlimited');
});
test('malformed payloads become null instead of crashing', () => {
  for (const bad of [null, undefined, 5, 'x', {}, { plan_code: 'a' }, { plan_code: 'a', plan_name: 'b', usage: {} }]) assert.equal(parseEntitlements(bad), null);
});
test('quota levels: ok, near (>=80%), over (>=limit), unlimited', () => {
  assert.equal(quotaStatus(ent(30, 10), 0).level, 'ok');
  assert.equal(quotaStatus(ent(30, 24), 0).level, 'near');
  assert.equal(quotaStatus(ent(30, 30), 0).level, 'over');
  assert.equal(quotaStatus(ent(null, 999), 0).level, 'unlimited');
  assert.equal(quotaStatus(ent(30, 28), 2).level, 'over', 'unsynced local invoices count too');
});
test('online: blocked exactly at the limit with an upgrade message', () => {
  assert.equal(checkIssue(ent(30, 29), 0, true).allowed, true);
  const r = checkIssue(ent(30, 30), 0, true); assert.equal(r.allowed, false); assert.match(r.message!, /Plan limit reached/);
});
test('offline: work never stops at the limit; a bounded grace applies, then reconnect/upgrade is required', () => {
  const e = ent(2, 2);
  assert.equal(offlineGrace(2), 3); assert.equal(offlineGrace(100), 20);
  for (let pending = 0; pending < 3; pending++) assert.equal(checkIssue(e, pending, false).allowed, true, 'grace #' + pending);
  const r = checkIssue(e, 3, false); assert.equal(r.allowed, false); assert.match(r.message!, /offline allowance/);
});
test('unknown plan (never synced): allowed, the server decides and flags overage later', () => {
  assert.equal(checkIssue(null, 0, false).allowed, true); assert.equal(checkIssue(null, 5, true).allowed, true);
});
test('unlimited plans are never blocked, online or offline', () => {
  assert.equal(checkIssue(ent(null, 100000), 500, false).allowed, true);
});
