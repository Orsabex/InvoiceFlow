// Purchase receiving: client-side checks before anything is sent (the server enforces the same rules again).
export interface PurchaseLine { productId: string; qty: string; cost: string; taxPct: string; batchNo: string; expiry: string; }
export interface PurchaseProduct { id: string; name: string; track_batches: boolean; track_expiry: boolean; }
const qtyRe = /^\d+(\.\d{1,4})?$/; const costRe = /^\d+(\.\d{1,2})?$/; const pctRe = /^\d+(\.\d{1,4})?$/;

/** Returns the first problem as a plain sentence, or null when the purchase can be posted. */
export function validatePurchase(supplierId: string, lines: PurchaseLine[], prods: PurchaseProduct[]): string | null {
  if (!supplierId) return 'Choose a supplier first.';
  if (lines.length === 0) return 'Add at least one line.';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!; const n = i + 1; const p = prods.find(x => x.id === l.productId);
    if (!p) return `Line ${n}: choose a product.`;
    if (!qtyRe.test(l.qty.trim()) || Number(l.qty) <= 0) return `Line ${n}: quantity must be a positive number.`;
    if (!costRe.test(l.cost.trim())) return `Line ${n}: unit cost must be a number with at most 2 decimals.`;
    if (l.taxPct.trim() !== '' && !pctRe.test(l.taxPct.trim())) return `Line ${n}: tax % must be a number.`;
    if (p.track_batches && !l.batchNo.trim()) return `Line ${n}: batch number is required for ${p.name}.`;
    if (p.track_batches && p.track_expiry && !l.expiry) return `Line ${n}: expiry date is required for ${p.name}.`;
  }
  return null;
}
