// Client-side PREVIEW of batch allocation. The database (app.fefo_allocate) is the authority.
export interface BatchStock { batchId: string; batchNo: string; expiry: string | null; available: number; }
export interface Allocation { batchId: string; batchNo: string; qty: number; }

export function previewFefo(batches: BatchStock[], qty: number, today = new Date().toISOString().slice(0, 10)) {
  const usable = batches
    .filter(b => b.available > 0 && (b.expiry === null || b.expiry >= today))
    .sort((a, b) => (a.expiry ?? '9999-12-31').localeCompare(b.expiry ?? '9999-12-31'));
  const out: Allocation[] = []; let remaining = qty;
  for (const b of usable) {
    if (remaining <= 0) break;
    const take = Math.min(b.available, remaining);
    out.push({ batchId: b.batchId, batchNo: b.batchNo, qty: take }); remaining -= take;
  }
  return { allocations: out, shortBy: Math.max(remaining, 0) };
}
