// Stock movement history of ONE product: every receipt, sale, write-off and correction with a running quantity.
// Quantities are base units (numeric(18,4) in the database); pure functions, unit-tested.
export interface MvRow { date: string; reason: string; batchNo: string | null; qtyDelta: number; }
export interface MvLine { date: string; label: string; batchNo: string; inQty: number; outQty: number; balance: number; }
export interface MvHistory { opening: number; lines: MvLine[]; totalIn: number; totalOut: number; closing: number; }

export const MOVEMENT_LABEL: Record<string, string> = {
  purchase: 'Purchase', sale: 'Sale', return_in: 'Sales return', return_out: 'Purchase return', transfer_in: 'Transfer in', transfer_out: 'Transfer out',
  adjustment: 'Count correction', damage: 'Damaged / expired', opening: 'Opening stock / received',
};
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** from/to are inclusive ISO dates ('' = open ended). Everything before `from` is folded into the opening quantity. */
export function buildMovementHistory(rows: MvRow[], from: string, to: string): MvHistory {
  const sorted = rows.map((r, i) => ({ r, i })).sort((a, b) => (a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : a.i - b.i)).map(x => x.r);
  let opening = 0; for (const r of sorted) if (from && r.date < from) opening += r.qtyDelta;
  opening = r4(opening); let bal = opening, tin = 0, tout = 0; const lines: MvLine[] = [];
  for (const r of sorted) {
    if (from && r.date < from) continue; if (to && r.date > to) continue;
    bal = r4(bal + r.qtyDelta); const inQty = r.qtyDelta > 0 ? r.qtyDelta : 0; const outQty = r.qtyDelta < 0 ? -r.qtyDelta : 0; tin += inQty; tout += outQty;
    lines.push({ date: r.date, label: MOVEMENT_LABEL[r.reason] ?? r.reason, batchNo: r.batchNo ?? '', inQty, outQty, balance: bal });
  }
  return { opening, lines, totalIn: r4(tin), totalOut: r4(tout), closing: bal };
}
