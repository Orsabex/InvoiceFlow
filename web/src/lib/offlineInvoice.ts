// Builds a complete, printable invoice from LOCAL cached data (no network). Batch-tracked medicines are allocated
// FEFO from the cached stock so batch + expiry are known (and printable) at issue time. The server re-validates on sync.
import { calcLine, calcDocument, parseScaled } from './calc.ts';
import { previewFefo } from './fefo.ts';

export interface CachedProduct { id: string; name: string; salePriceMinor: number; taxRatePct: string; kind: string; trackBatches: boolean; }
export interface StockRow { productId: string; batchId: string | null; batchNo: string | null; expiry: string | null; available: number; }
export interface EditorLine { productId: string | null; description: string; qty: string; unitPriceMinor: number; discountPct: string; taxRatePct: string; }
export interface OfflineLine {
  productId: string | null; description: string; qty: string; unitPriceMinor: number; discountPct: string; discountMinor: number;
  taxRatePct: string; taxMinor: number; totalMinor: number; warehouseId: string | null; batchId: string | null; batchNo: string | null; expiry: string | null;
}
export interface OfflineDoc {
  clientUuid: string; orgId: string; partyId: string | null; docNo: string; docType: 'sales_invoice'; currency: string; issueDate: string;
  subtotalMinor: number; discountTotalMinor: number; taxTotalMinor: number; grandTotalMinor: number; lines: OfflineLine[];
}
const qtyNum = (q: string) => Number(parseScaled(q, 4)) / 10_000;
const fmtQty = (n: number) => String(Number(n.toFixed(4)));

export function buildOfflineDocument(a: { orgId: string; partyId: string | null; docNo: string; clientUuid: string; currency: string; issueDate: string;
  lines: EditorLine[]; products: CachedProduct[]; stock: StockRow[]; warehouseId: string | null }): OfflineDoc {
  if (a.lines.length === 0) throw new Error('Add at least one line');
  const out: OfflineLine[] = [];
  const push = (l: EditorLine, qty: string, wh: string | null, row: StockRow | null) => {
    const r = calcLine({ qty, unitPriceMinor: l.unitPriceMinor, discountPct: l.discountPct, taxRatePct: l.taxRatePct });
    out.push({ productId: l.productId, description: l.description || 'Item', qty, unitPriceMinor: l.unitPriceMinor, discountPct: l.discountPct || '0',
      discountMinor: r.discountMinor, taxRatePct: l.taxRatePct || '0', taxMinor: r.taxMinor, totalMinor: r.totalMinor,
      warehouseId: wh, batchId: row?.batchId ?? null, batchNo: row?.batchNo ?? null, expiry: row?.expiry ?? null });
  };
  for (const l of a.lines) {
    const q = qtyNum(l.qty); if (!(q > 0)) throw new Error('Quantity must be greater than zero');
    const p = l.productId ? a.products.find(x => x.id === l.productId) : undefined;
    if (!p || p.kind !== 'goods') { push(l, l.qty, null, null); continue; }
    if (!a.warehouseId) throw new Error('No warehouse cached; connect once to enable offline billing');
    const rows = a.stock.filter(s => s.productId === p.id);
    if (p.trackBatches) {
      const alloc = previewFefo(rows.filter(r => r.batchId).map(r => ({ batchId: r.batchId!, batchNo: r.batchNo ?? '', expiry: r.expiry, available: r.available })), q, a.issueDate);
      if (alloc.shortBy > 0) throw new Error(`Not enough non-expired stock for ${p.name} (short by ${fmtQty(alloc.shortBy)})`);
      for (const al of alloc.allocations) push(l, fmtQty(al.qty), a.warehouseId, rows.find(r => r.batchId === al.batchId)!);
    } else {
      const have = rows.filter(r => !r.batchId).reduce((s, r) => s + r.available, 0);
      if (have < q) throw new Error(`Not enough stock for ${p.name} (have ${fmtQty(have)})`);
      push(l, l.qty, a.warehouseId, null);
    }
  }
  const t = calcDocument(out.map(o => ({ qty: o.qty, unitPriceMinor: o.unitPriceMinor, discountPct: o.discountPct, taxRatePct: o.taxRatePct })));
  return { clientUuid: a.clientUuid, orgId: a.orgId, partyId: a.partyId, docNo: a.docNo, docType: 'sales_invoice', currency: a.currency, issueDate: a.issueDate,
    subtotalMinor: t.subtotalMinor, discountTotalMinor: t.discountTotalMinor, taxTotalMinor: t.taxTotalMinor, grandTotalMinor: t.grandTotalMinor, lines: out };
}

/** Reduce the LOCAL stock cache after an offline sale so the next offline invoice cannot oversell what we already gave away. */
export function deductStock(stock: StockRow[], lines: OfflineLine[]): StockRow[] {
  const next = stock.map(s => ({ ...s }));
  for (const l of lines) {
    if (!l.productId || !l.warehouseId) continue;
    const row = next.find(s => s.productId === l.productId && s.batchId === l.batchId);
    if (row) row.available = Number((row.available - qtyNum(l.qty)).toFixed(4));
  }
  return next;
}
