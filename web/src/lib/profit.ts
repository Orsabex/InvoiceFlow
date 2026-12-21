// Gross profit per product: revenue without tax minus the cost of the goods that left (or came back).
// Cost = the cost of the batch the stock was taken from; products without batches use the product's purchase price. Money in integer minor units.
export interface PLine { lineId: string; productId: string | null; description: string; sign: 1 | -1; qtyBase: number; netMinor: number; }
export interface PMove { docLineId: string; batchId: string | null; qtyBase: number; }          // positive units that left (sale) or came back (return)
export interface PCosts { batch: Record<string, number>; product: Record<string, number>; }     // minor units per base unit
export interface ProfitRow { key: string; name: string; qty: number; revenueMinor: number; costMinor: number; profitMinor: number; marginPct: number | null; costMissing: boolean; }
export interface Profit { rows: ProfitRow[]; revenueMinor: number; costMinor: number; profitMinor: number; marginPct: number | null; missingCostRows: number; }

const pct = (profit: number, revenue: number) => (revenue === 0 ? null : Math.round((profit / revenue) * 1000) / 10);

export function buildProfit(lines: PLine[], moves: PMove[], costs: PCosts): Profit {
  const byLine = new Map<string, PMove[]>(); for (const m of moves) { const a = byLine.get(m.docLineId) ?? []; a.push(m); byLine.set(m.docLineId, a); }
  const rows = new Map<string, ProfitRow>();
  for (const l of lines) {
    const key = l.productId ?? `text:${l.description}`; let r = rows.get(key);
    if (!r) { r = { key, name: l.description || '(no description)', qty: 0, revenueMinor: 0, costMinor: 0, profitMinor: 0, marginPct: null, costMissing: false }; rows.set(key, r); }
    r.qty += l.sign * l.qtyBase; r.revenueMinor += l.sign * l.netMinor;
    if (l.productId === null) continue;                                                           // free-text (service) lines have no goods cost
    const ms = byLine.get(l.lineId); let cost = 0; let missing = false;
    if (ms && ms.length > 0) { for (const m of ms) { const unit = (m.batchId !== null ? costs.batch[m.batchId] : undefined) ?? costs.product[l.productId] ?? 0; if (unit === 0) missing = true; cost += Math.round(m.qtyBase * unit); } }
    else { const unit = costs.product[l.productId] ?? 0; if (unit === 0) missing = true; cost = Math.round(l.qtyBase * unit); }
    r.costMinor += l.sign * cost; if (missing) r.costMissing = true;
  }
  const out = [...rows.values()].map(r => ({ ...r, profitMinor: r.revenueMinor - r.costMinor, marginPct: pct(r.revenueMinor - r.costMinor, r.revenueMinor) })).sort((a, b) => b.profitMinor - a.profitMinor || (a.name < b.name ? -1 : 1));
  const revenue = out.reduce((s, r) => s + r.revenueMinor, 0), cost = out.reduce((s, r) => s + r.costMinor, 0);
  return { rows: out, revenueMinor: revenue, costMinor: cost, profitMinor: revenue - cost, marginPct: pct(revenue - cost, revenue), missingCostRows: out.filter(r => r.costMissing).length };
}
