import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderDocumentHtml, esc, isValidPaperId, paperLabel } from './render.ts';

const org = { name: 'Acme <b>Traders</b>', address: 'Lahore', taxRegNo: '123' };
const doc = { docNo: 'INV-00001', docType: 'sales_invoice', status: 'issued', issueDate: '2026-11-25', currency: 'PKR',
  partyName: '<img src=x onerror=alert(1)>', subtotalMinor: 80000, discountMinor: 0, taxMinor: 14400, grandMinor: 94400, paidMinor: 0 };
const lines = [{ description: '<script>alert(1)</script>', qty: '8', unitPriceMinor: 10000, discountMinor: 0, taxRatePct: '18', totalMinor: 94400 }];

test('escapes all user-controlled text (A4 and thermal)', () => {
  for (const p of ['a4', 'roll:80'] as const) {
    const h = renderDocumentHtml(org, doc, lines, p);
    assert.ok(!h.includes('<script>alert'), 'script must not appear raw');
    assert.ok(!h.includes('<img src=x'), 'img must not appear raw');
    assert.ok(!h.includes('<b>Traders'), 'org name must be escaped');
    assert.ok(h.includes('&lt;script&gt;'));
  }
});
test('shows totals and doc number', () => {
  const h = renderDocumentHtml(org, doc, lines, 'a4');
  assert.ok(h.includes('INV-00001')); assert.ok(h.includes('944.00')); assert.ok(h.includes('Invoice'));
});
test('draft/cancelled documents are watermarked, issued are not', () => {
  assert.ok(renderDocumentHtml(org, { ...doc, status: 'draft', docNo: null }, lines, 'a4').includes('DRAFT'));
  assert.ok(renderDocumentHtml(org, { ...doc, status: 'cancelled' }, lines, 'a4').includes('CANCELLED'));
  assert.ok(!renderDocumentHtml(org, doc, lines, 'a4').includes('class="wm"'));
});
test('roll layout follows ANY width: 58, 80 and a custom 72 mm', () => {
  for (const [id, mm] of [['roll:58', 58], ['roll:80', 80], ['roll:72', 72], ['thermal80', 80]] as const) {
    const h = renderDocumentHtml(org, doc, lines, id);
    assert.ok(h.includes(`size: ${mm}mm auto`), id); assert.ok(h.includes(`width: ${mm - 6}mm`), id + ' body width'); assert.ok(h.includes('944.00'));
  }
});
test('A5 sheet and A4 sheet use their own page size', () => {
  assert.ok(renderDocumentHtml(org, doc, lines, 'a5').includes('size: A5'));
  assert.ok(renderDocumentHtml(org, doc, lines, 'a4').includes('size: A4'));
});
test('invalid / out-of-range paper never breaks the layout: falls back to A4', () => {
  for (const bad of ['roll:5', 'roll:999', 'roll:abc', '', 'letter', 'roll:29', 'roll:211']) assert.ok(renderDocumentHtml(org, doc, lines, bad).includes('size: A4'), bad);
});
test('paper id validation is strict for settings input', () => {
  for (const ok of ['a4', 'a5', 'roll:30', 'roll:58', 'roll:80', 'roll:210']) assert.equal(isValidPaperId(ok), true, ok);
  for (const bad of ['thermal80', 'roll:29', 'roll:211', 'roll:5', 'roll:', 'A4 ', 'roll:58mm']) assert.equal(isValidPaperId(bad), false, bad);
  assert.equal(paperLabel('roll:58'), 'Roll 58 mm'); assert.equal(paperLabel('a5'), 'A5');
});
test('shows balance due when partly paid', () => {
  const h = renderDocumentHtml(org, { ...doc, paidMinor: 40000 }, lines, 'a4');
  assert.ok(h.includes('Balance due')); assert.ok(h.includes('544.00'));
});
test('esc handles null and quotes', () => { assert.equal(esc(null), ''); assert.equal(esc(`"'`), '&quot;&#39;'); });
