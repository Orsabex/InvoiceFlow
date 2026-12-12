// Credit-limit logic for customers (money in integer minor units). 0 = no limit set. The warning is advisory;
// the sale is never silently blocked or lost (an offline invoice may already be in the customer's hands).
export type CreditLevel = 'none' | 'ok' | 'near' | 'over';
export interface CreditCheck { level: CreditLevel; exposureMinor: number; overByMinor: number; remainingMinor: number; }

export function creditCheck(limitMinor: number, outstandingMinor: number, newInvoiceMinor: number): CreditCheck {
  const exposure = outstandingMinor + newInvoiceMinor;
  if (!(limitMinor > 0)) return { level: 'none', exposureMinor: exposure, overByMinor: 0, remainingMinor: 0 };
  const level: CreditLevel = exposure > limitMinor ? 'over' : exposure >= limitMinor * 0.8 ? 'near' : 'ok';
  return { level, exposureMinor: exposure, overByMinor: Math.max(exposure - limitMinor, 0), remainingMinor: Math.max(limitMinor - exposure, 0) };
}

const RECEIVABLE = ['sales_invoice', 'tax_invoice', 'export_invoice', 'debit_note']; const OPEN = ['issued', 'sent', 'partially_paid', 'overdue'];
/** What each customer owes now: open sales documents, total minus payments. */
export function outstandingByParty(rows: { party_id: string | null; doc_type: string; status: string; grand_total: number; amount_paid: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (!r.party_id || !RECEIVABLE.includes(r.doc_type) || !OPEN.includes(r.status)) continue;
    const bal = Math.round(Number(r.grand_total) * 100) - Math.round(Number(r.amount_paid) * 100);
    if (bal > 0) m.set(r.party_id, (m.get(r.party_id) ?? 0) + bal);
  }
  return m;
}
