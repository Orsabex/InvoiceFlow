// Grouped sales reports (model: Customer > Product with subtotals and a report total). Pure functions, all money in integer minor units.
import { formatMinor } from './calc.ts';
import { esc } from './render.ts';

export interface RawDoc { id: string; docNo: string | null; docType: string; status: string; date: string | null; customer: string | null; region?: string | null; }
export interface RawLine { docId: string; productId: string | null; description: string; qty: number; netMinor: number; taxMinor: number; totalMinor: number; }
export interface ProductInfo { id: string; sku: string; name: string; }
export interface ReportRow { date: string; docNo: string; customer: string; region: string; product: string; qtyScaled: number; netMinor: number; taxMinor: number; totalMinor: number; }

const POSITIVE = ['sales_invoice', 'tax_invoice', 'pos_receipt', 'export_invoice'];
const NEGATIVE = ['sales_return', 'credit_note'];
export const REPORT_DOC_TYPES = [...POSITIVE, ...NEGATIVE];
const EXCLUDED_STATUS = ['draft', 'cancelled', 'reversed'];

/** Joins documents + lines + products. Drafts/cancelled/reversed are excluded; returns and credit notes count NEGATIVE. */
export function toReportRows(docs: RawDoc[], lines: RawLine[], products: ProductInfo[]): ReportRow[] {
  const dm = new Map(docs.map(d => [d.id, d])); const pm = new Map(products.map(p => [p.id, p])); const out: ReportRow[] = [];
  for (const l of lines) {
    const d = dm.get(l.docId); if (!d || EXCLUDED_STATUS.includes(d.status) || !REPORT_DOC_TYPES.includes(d.docType)) continue;
    const s = NEGATIVE.includes(d.docType) ? -1 : 1; const p = l.productId ? pm.get(l.productId) : undefined;
    out.push({ date: d.date ?? '', docNo: d.docNo ?? '', customer: d.customer ?? '(walk-in)', region: d.region ?? '(no region)', product: p ? `${p.sku} / ${p.name}` : l.description || '(custom item)',
      qtyScaled: s * Math.round(l.qty * 10_000), netMinor: s * l.netMinor, taxMinor: s * l.taxMinor, totalMinor: s * l.totalMinor });
  }
  return out;
}

export type GroupBy = 'region>customer>product' | 'region>customer' | 'region' | 'customer>product' | 'product>customer' | 'date>customer' | 'customer' | 'product' | 'date';
export const GROUP_LABELS: Record<GroupBy, string> = { 'region>customer>product': 'Region, customer, then product', 'region>customer': 'Region, then customer', region: 'Region',
  'customer>product': 'Customer, then product', 'product>customer': 'Product, then customer', 'date>customer': 'Date, then customer', customer: 'Customer', product: 'Product', date: 'Date' };
/** level = nesting depth (0 = top). path = the group labels from the top down to this line (used for CSV columns). */
export interface ReportLine { kind: 'group' | 'row' | 'subtotal' | 'total'; label: string; level: number; path: string[]; qty: number; netMinor: number; taxMinor: number; totalMinor: number; }
const DIM: Record<string, string> = { region: 'Region', customer: 'Customer', product: 'Product', date: 'Date' };
const keyOf = (r: ReportRow, k: string) => (k === 'customer' ? r.customer : k === 'product' ? r.product : k === 'region' ? r.region : r.date || '(no date)');
interface Agg { q: number; n: number; t: number; g: number; }
const aggOf = (rows: ReportRow[]): Agg => { const a: Agg = { q: 0, n: 0, t: 0, g: 0 }; for (const r of rows) { a.q += r.qtyScaled; a.n += r.netMinor; a.t += r.taxMinor; a.g += r.totalMinor; } return a; };
const line = (kind: ReportLine['kind'], label: string, level: number, path: string[], a?: Agg): ReportLine =>
  ({ kind, label, level, path, qty: (a?.q ?? 0) / 10_000, netMinor: a?.n ?? 0, taxMinor: a?.t ?? 0, totalMinor: a?.g ?? 0 });

function walk(rows: ReportRow[], keys: string[], depth: number, path: string[], out: ReportLine[]): void {
  const buckets = new Map<string, ReportRow[]>();
  for (const r of rows) { const k = keyOf(r, keys[depth]); (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(r); }
  for (const label of [...buckets.keys()].sort()) {
    const members = buckets.get(label)!; const p = [...path, label];
    if (depth === keys.length - 1) { out.push(line('row', label, depth, p, aggOf(members))); continue; }          // leaf level: one aggregated row
    out.push(line('group', label, depth, p));                                                                       // header
    walk(members, keys, depth + 1, p, out);
    out.push(line('subtotal', `Total for ${DIM[keys[depth]]}: ${label}`, depth, p, aggOf(members)));                // subtotal at EVERY non-leaf level
  }
}
/** Any number of levels, e.g. 'region>customer>product': headers, leaf rows, a subtotal after each group, and one Report Total. */
export function buildReport(rows: ReportRow[], groupBy: GroupBy): ReportLine[] {
  const out: ReportLine[] = []; walk(rows, groupBy.split('>'), 0, [], out); out.push(line('total', 'Report Total', 0, [], aggOf(rows))); return out;
}

/** Spreadsheet-safe: text cells that start with = + - @ (or tab/CR) get a leading apostrophe so Excel never runs them as formulas. */
export const csvText = (s: string) => { const t = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export const dec = (m: number) => `${m < 0 ? '-' : ''}${Math.trunc(Math.abs(m) / 100)}.${String(Math.abs(m) % 100).padStart(2, '0')}`;
export function reportToCsv(lines: ReportLine[], groupBy: GroupBy): string {
  const keys = groupBy.split('>'); const head = [...keys.map(k => DIM[k]), 'Qty', 'Net', 'Tax', 'Total'].join(',');
  const body = lines.filter(l => l.kind !== 'group').map(l => {
    const cells = keys.map((_, i) => (l.kind === 'row' ? l.path[i] ?? '' : i === 0 ? l.label : ''));
    return [...cells.map(csvText), String(l.qty), dec(l.netMinor), dec(l.taxMinor), dec(l.totalMinor)].join(',');
  });
  return [head, ...body].join('\r\n') + '\r\n';
}

export function renderReportHtml(org: string, title: string, range: string, lines: ReportLine[], printedBy: string, now: string, currency = 'PKR'): string {
  const m = (n: number) => esc(formatMinor(n, currency));
  const rows = lines.map(l => l.kind === 'group' ? `<tr class="grp"><td colspan="5">${esc(l.label)}</td></tr>`
    : `<tr class="${l.kind}"><td style="padding-left:${4 + l.level * 12}px">${esc(l.label)}</td><td class="r">${esc(String(l.qty))}</td><td class="r">${m(l.netMinor)}</td><td class="r">${m(l.taxMinor)}</td><td class="r">${m(l.totalMinor)}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: A4; margin: 12mm; } body { font: 12px/1.4 system-ui, Segoe UI, Roboto, sans-serif; color:#0f172a; }
    h1 { font-size: 18px; margin:0 } .muted { color:#475569 } table { width:100%; border-collapse:collapse; margin-top:10px }
    th { text-align:left; border-bottom:2px solid #0f172a; padding:4px } td { padding:3px 4px; border-bottom:1px dotted #94a3b8 } .r { text-align:right }
    .grp td { font-weight:700; border-bottom:1px solid #0f172a } .subtotal td { font-weight:700; border-top:1px solid #0f172a; color:#1d4ed8 } .total td { font-weight:800; border-top:2px solid #0f172a; font-size:13px }
    .foot { margin-top:14px; border-top:1px solid #0f172a; padding-top:6px; color:#0f766e }
  </style></head><body><h1>${esc(org)}</h1><div>${esc(title)}</div><div class="muted">${esc(range)}</div>
  <table><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Net</th><th class="r">Tax</th><th class="r">Total</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="foot">Printed by: ${esc(printedBy)} · ${esc(now)}</div></body></html>`;
}
