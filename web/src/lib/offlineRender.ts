// Pure (no network, no supabase import) so it can be unit-tested anywhere.
import type { CachedProduct, StockRow, OfflineDoc } from './offlineInvoice.ts';
import type { RenderDoc, RenderLine, RenderOrg } from './render.ts';
import type { Entitlements } from './entitlements.ts';

export interface OfflineCache {
  products: CachedProduct[]; parties: { id: string; name: string; region?: string | null; creditLimitMinor?: number; outstandingMinor?: number }[]; stock: StockRow[]; warehouseId: string | null;
  org: RenderOrg; deviceCode: string | null; savedAt: string; defaultPaper?: string | null; ent?: Entitlements | null;
}

/** Maps a locally built invoice to the printable shape. Batch + expiry are appended to the description so they print. */
export function offlineDocToRender(d: OfflineDoc, c: OfflineCache): { doc: RenderDoc; lines: RenderLine[] } {
  return {
    doc: { docNo: d.docNo, docType: d.docType, status: 'issued', issueDate: d.issueDate, currency: d.currency,
      partyName: d.partyId ? c.parties.find(x => x.id === d.partyId)?.name ?? null : null,
      subtotalMinor: d.subtotalMinor, discountMinor: d.discountTotalMinor, taxMinor: d.taxTotalMinor, grandMinor: d.grandTotalMinor, paidMinor: 0 },
    lines: d.lines.map(l => ({
      description: l.batchNo ? `${l.description} — Batch ${l.batchNo}${l.expiry ? `, exp ${l.expiry}` : ''}` : l.description,
      qty: l.qty, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, taxRatePct: l.taxRatePct, totalMinor: l.totalMinor })),
  };
}
