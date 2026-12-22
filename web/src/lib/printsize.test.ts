import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageSizeMm, renderDocumentHtml } from './render.ts';

test('paper size is read from the @page rule of our own print HTML', () => {
  assert.deepEqual(pageSizeMm('<style>@page { size: A4; margin: 14mm; }</style>'), { w: 210, h: 297 });
  assert.deepEqual(pageSizeMm('<style>@page { size: A5; margin: 10mm; }</style>'), { w: 148, h: 210 });
  assert.deepEqual(pageSizeMm('<style>@page { size: 58mm auto; margin: 3mm; }</style>'), { w: 58, h: 297 });
  assert.deepEqual(pageSizeMm('<style>@page {size:72.5mm auto;}</style>'), { w: 72.5, h: 297 });
  assert.deepEqual(pageSizeMm('<p>no rule</p>'), { w: 210, h: 297 });
});
test('every paper the app can render maps to the matching size', () => {
  const org = { name: 'Acme' }; const doc = { docNo: 'INV-1', docType: 'sales_invoice', date: '2026-12-01', partyName: null, currency: 'PKR', subtotalMinor: 0, discountMinor: 0, taxMinor: 0, grandMinor: 0 } as never;
  assert.deepEqual(pageSizeMm(renderDocumentHtml(org, doc, [], 'a4')), { w: 210, h: 297 });
  assert.deepEqual(pageSizeMm(renderDocumentHtml(org, doc, [], 'a5')), { w: 148, h: 210 });
  assert.deepEqual(pageSizeMm(renderDocumentHtml(org, doc, [], 'roll:80')), { w: 80, h: 297 });
});
