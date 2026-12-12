import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toReportRows, buildReport, reportToCsv, csvText, renderReportHtml, type RawDoc, type RawLine } from './reports.ts';

const docs: RawDoc[] = [
  { id: 'd1', docNo: 'INV-1', docType: 'sales_invoice', status: 'issued', date: '2026-11-02', customer: 'Ali Store' },
  { id: 'd2', docNo: 'INV-2', docType: 'sales_invoice', status: 'paid', date: '2026-11-03', customer: 'Ali Store' },
  { id: 'd3', docNo: 'INV-3', docType: 'sales_invoice', status: 'issued', date: '2026-11-03', customer: 'Bashir' },
  { id: 'd4', docNo: 'INV-4', docType: 'sales_invoice', status: 'cancelled', date: '2026-11-03', customer: 'Bashir' },
  { id: 'd5', docNo: 'INV-5', docType: 'sales_invoice', status: 'draft', date: null, customer: 'Bashir' },
  { id: 'd6', docNo: 'SR-1', docType: 'sales_return', status: 'issued', date: '2026-11-04', customer: 'Ali Store' },
  { id: 'd7', docNo: 'Q-1', docType: 'quotation', status: 'issued', date: '2026-11-04', customer: 'Ali Store' },
];
const products = [{ id: 'p1', sku: '128004', name: 'SIDOCAM 20MG TAB 20,S' }, { id: 'p2', sku: '128036', name: 'STARK-D CAP 30s' }];
const L = (docId: string, productId: string | null, qty: number, net: number, tax = 0, description = 'x'): RawLine => ({ docId, productId, description, qty, netMinor: net, taxMinor: tax, totalMinor: net + tax });
const lines: RawLine[] = [L('d1', 'p1', 10, 10000), L('d1', 'p2', 10, 5000), L('d2', 'p1', 5, 5000, 900), L('d3', 'p1', 0.1, 1000), L('d3', 'p1', 0.2, 2000), L('d4', 'p1', 99, 99900), L('d5', 'p2', 7, 7000), L('d6', 'p1', 2, 2000), L('d7', 'p1', 50, 50000)];

test('excludes drafts, cancelled and non-sales documents; returns count negative; product label is "code / NAME"', () => {
  const rows = toReportRows(docs, lines, products);
  assert.equal(rows.length, 6); assert.ok(!rows.some(r => r.docNo === 'INV-4' || r.docNo === 'INV-5' || r.docNo === 'Q-1'));
  assert.equal(rows.find(r => r.docNo === 'SR-1')!.netMinor, -2000); assert.equal(rows[0].product, '128004 / SIDOCAM 20MG TAB 20,S');
});
test('customer > product: groups, subtotals and report total add up exactly', () => {
  const rep = buildReport(toReportRows(docs, lines, products), 'customer>product');
  const sub = rep.filter(l => l.kind === 'subtotal'); const total = rep.find(l => l.kind === 'total')!;
  assert.deepEqual(sub.map(s => s.label), ['Total for Customer: Ali Store', 'Total for Customer: Bashir']);
  assert.equal(sub[0].netMinor, 10000 + 5000 + 5000 - 2000); assert.equal(sub[1].netMinor, 3000);
  assert.equal(total.netMinor, sub.reduce((a, s) => a + s.netMinor, 0)); assert.equal(total.totalMinor, total.netMinor + total.taxMinor);
  const ali = rep.filter(l => l.kind === 'row' && l.level === 1).slice(0, 2);
  assert.deepEqual(ali.map(r => [r.label, r.qty]), [['128004 / SIDOCAM 20MG TAB 20,S', 13], ['128036 / STARK-D CAP 30s', 10]]);
});
test('quantities use exact arithmetic (0.1 + 0.2 = 0.3)', () => {
  const rep = buildReport(toReportRows(docs, lines, products), 'customer>product');
  const bashir = rep.find(l => l.kind === 'subtotal' && l.label.endsWith('Bashir'))!; assert.equal(bashir.qty, 0.3);
});
test('every grouping keeps the same report total', () => {
  const rows = toReportRows(docs, lines, products); const t = (g: Parameters<typeof buildReport>[1]) => buildReport(rows, g).find(l => l.kind === 'total')!.totalMinor;
  const base = t('customer>product'); for (const g of ['product>customer', 'date>customer', 'customer', 'product', 'date'] as const) assert.equal(t(g), base, g);
});
test('single-level grouping has rows and a total, no subtotals', () => {
  const rep = buildReport(toReportRows(docs, lines, products), 'product'); assert.ok(!rep.some(l => l.kind === 'subtotal' || l.kind === 'group')); assert.equal(rep.at(-1)!.kind, 'total');
});
test('empty input gives a zero report total', () => { const r = buildReport([], 'customer>product'); assert.equal(r.length, 1); assert.equal(r[0].totalMinor, 0); });
test('CSV: escapes quotes/commas and blocks spreadsheet formula injection', () => {
  assert.equal(csvText('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`); assert.equal(csvText('+92 300'), "'+92 300"); assert.equal(csvText('A, B'), '"A, B"'); assert.equal(csvText('plain'), 'plain');
  const csv = reportToCsv(buildReport(toReportRows(docs, lines, products), 'customer>product'), 'customer>product');
  assert.ok(csv.startsWith('Customer,Product,Qty,Net,Tax,Total\r\n')); assert.ok(csv.includes('Ali Store,"128004 / SIDOCAM 20MG TAB 20,S",13,130.00,9.00,139.00')); assert.ok(csv.includes('Report Total'));
});
test('printed report escapes names and shows who printed it', () => {
  const rep = buildReport(toReportRows([{ ...docs[0], customer: '<img src=x onerror=alert(1)>' }], [lines[0]], products), 'customer>product');
  const h = renderReportHtml('Acme <b>Ltd</b>', 'Sales report', '1 Nov to 30 Nov', rep, 'a@b.com', '27/11/2026, 10:00');
  assert.ok(!h.includes('<img src=x') && !h.includes('<b>Ltd') && h.includes('Printed by: a@b.com') && h.includes('Total for Customer') && h.includes('Report Total'));
});

test('region grouping: region > customer with region subtotals and the same grand total', () => {
  const d2 = docs.map(d => ({ ...d, region: d.customer === 'Ali Store' ? 'Lahore' : 'Karachi' }));
  const rows = toReportRows(d2, lines, products); const rep = buildReport(rows, 'region>customer');
  assert.deepEqual(rep.filter(l => l.kind === 'subtotal').map(l => l.label), ['Total for Region: Karachi', 'Total for Region: Lahore']);
  assert.equal(rep.find(l => l.kind === 'total')!.netMinor, buildReport(rows, 'customer>product').find(l => l.kind === 'total')!.netMinor);
  assert.equal(toReportRows(docs, lines, products)[0].region, '(no region)');
});

test('three levels (Region > Customer > Product): subtotal after every group, nested sums are exact, CSV has three label columns', () => {
  const d2 = docs.map(d => ({ ...d, region: d.customer === 'Ali Store' ? 'Lahore' : 'Karachi' }));
  const rows = toReportRows(d2, lines, products); const rep = buildReport(rows, 'region>customer>product');
  assert.deepEqual(rep.filter(l => l.kind === 'subtotal').map(l => l.label), ['Total for Customer: Bashir', 'Total for Region: Karachi', 'Total for Customer: Ali Store', 'Total for Region: Lahore']);
  const idx = (label: string) => rep.findIndex(l => l.label === label);
  assert.ok(idx('Total for Customer: Ali Store') < idx('Total for Region: Lahore'), 'customer subtotal comes before its region subtotal');
  assert.equal(rep[idx('Total for Region: Lahore')].netMinor, rep[idx('Total for Customer: Ali Store')].netMinor, 'Lahore has one customer');
  assert.equal(rep.find(l => l.kind === 'total')!.netMinor, buildReport(rows, 'customer>product').find(l => l.kind === 'total')!.netMinor);
  assert.deepEqual(rep.filter(l => l.kind === 'row')[0].path, ['Karachi', 'Bashir', '128004 / SIDOCAM 20MG TAB 20,S']);
  assert.deepEqual(rep.filter(l => l.kind === 'row').map(l => l.level), Array(rep.filter(l => l.kind === 'row').length).fill(2));
  const csv = reportToCsv(rep, 'region>customer>product'); assert.ok(csv.startsWith('Region,Customer,Product,Qty,Net,Tax,Total\r\n') && csv.includes('Lahore,Ali Store,"128004 / SIDOCAM 20MG TAB 20,S",13,130.00,9.00,139.00') && csv.includes('Total for Region: Lahore,,,'));
});
