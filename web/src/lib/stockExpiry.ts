// Stock on hand with batch/expiry status and value at cost. Pure functions; money in minor units.
export type ExpiryStatus = 'expired' | 'near' | 'ok' | 'none';
export interface StockInput { productId: string; sku: string; name: string; batchNo: string | null; expiry: string | null; qty: number; cost: number; }
export interface BatchLine { batchNo: string; expiry: string | null; qty: number; status: ExpiryStatus; valueMinor: number; daysLeft: number | null; }
export interface ProductStock { label: string; qty: number; valueMinor: number; batches: BatchLine[]; }
export interface StockExpiry { products: ProductStock[]; expired: { qty: number; valueMinor: number }; near: { qty: number; valueMinor: number }; totalValueMinor: number; nearDays: number; }

const day = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86_400_000; };
export function expiryStatus(expiry: string | null, asOf: string, nearDays: number): { status: ExpiryStatus; daysLeft: number | null } {
  if (!expiry) return { status: 'none', daysLeft: null };
  const left = Math.round(day(expiry) - day(asOf));
  return { status: left < 0 ? 'expired' : left <= nearDays ? 'near' : 'ok', daysLeft: left };
}
/** Value at cost in minor units, rounded ONCE per batch. qty and cost keep their full 4 decimals (BigInt: no float error, no overflow). */
export const valueMinor = (qty: number, cost: number): number => {
  const q = BigInt(Math.round(qty * 10_000)), c = BigInt(Math.round(cost * 10_000));   // both scaled by 10^4
  return Number((q * c * 2n + 1_000_000n) / 2_000_000n);                                // qty*cost*100 minor units, half-up
};

export function buildStockExpiry(rows: StockInput[], asOf: string, nearDays = 90, onlyAtRisk = false): StockExpiry {
  const byProduct = new Map<string, ProductStock>(); const out: StockExpiry = { products: [], expired: { qty: 0, valueMinor: 0 }, near: { qty: 0, valueMinor: 0 }, totalValueMinor: 0, nearDays };
  for (const r of rows) {
    if (r.qty <= 0) continue;
    const e = expiryStatus(r.expiry, asOf, nearDays); const v = valueMinor(r.qty, r.cost);
    out.totalValueMinor += v;
    if (e.status === 'expired') { out.expired.qty += r.qty; out.expired.valueMinor += v; } else if (e.status === 'near') { out.near.qty += r.qty; out.near.valueMinor += v; }
    if (onlyAtRisk && e.status !== 'expired' && e.status !== 'near') continue;
    const label = `${r.sku} / ${r.name}`; const p = byProduct.get(r.productId) ?? byProduct.set(r.productId, { label, qty: 0, valueMinor: 0, batches: [] }).get(r.productId)!;
    p.qty = Math.round((p.qty + r.qty) * 10_000) / 10_000; p.valueMinor += v;
    p.batches.push({ batchNo: r.batchNo ?? '(no batch)', expiry: r.expiry, qty: r.qty, status: e.status, valueMinor: v, daysLeft: e.daysLeft });
  }
  for (const p of byProduct.values()) p.batches.sort((a, b) => (a.expiry ?? '9999-12-31').localeCompare(b.expiry ?? '9999-12-31'));   // earliest expiry first (FEFO order)
  out.products = [...byProduct.values()].sort((a, b) => a.label.localeCompare(b.label));
  return out;
}
