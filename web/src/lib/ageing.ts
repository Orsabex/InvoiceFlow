// Receivables ageing: what customers owe, by how late it is. Money in integer minor units; dates are ISO yyyy-mm-dd.
export const BUCKETS = ['Current', '1-30', '31-60', '61-90', '90+'] as const;
export interface OpenDoc { docNo: string | null; customer: string | null; issueDate: string; dueDate: string | null; outstandingMinor: number; }
export interface AgeingRow { customer: string; buckets: number[]; totalMinor: number; }
export interface Ageing { rows: AgeingRow[]; totals: number[]; grandMinor: number; }

const RECEIVABLE_TYPES = ['sales_invoice', 'tax_invoice', 'export_invoice', 'debit_note'];
const OPEN_STATUS = ['issued', 'sent', 'partially_paid', 'overdue'];
const day = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86_400_000; };
export const daysBetween = (fromIso: string, toIso: string) => Math.round(day(toIso) - day(fromIso));
/** 0 current (not yet late) · 1: 1-30 days late · 2: 31-60 · 3: 61-90 · 4: over 90. A document is late after its due date (issue date if none). */
export const bucketOf = (daysLate: number) => (daysLate <= 0 ? 0 : daysLate <= 30 ? 1 : daysLate <= 60 ? 2 : daysLate <= 90 ? 3 : 4);

export function toOpenDocs(rows: { doc_no: string | null; doc_type: string; status: string; issue_date: string | null; due_date: string | null; grand_total: number; amount_paid: number; customer: string | null }[]): OpenDoc[] {
  return rows.filter(r => RECEIVABLE_TYPES.includes(r.doc_type) && OPEN_STATUS.includes(r.status) && r.issue_date)
    .map(r => ({ docNo: r.doc_no, customer: r.customer, issueDate: r.issue_date!, dueDate: r.due_date, outstandingMinor: Math.round(Number(r.grand_total) * 100) - Math.round(Number(r.amount_paid) * 100) }))
    .filter(d => d.outstandingMinor > 0);
}

export function buildAgeing(docs: OpenDoc[], asOf: string): Ageing {
  const by = new Map<string, number[]>(); const totals = [0, 0, 0, 0, 0];
  for (const d of docs) {
    const b = bucketOf(daysBetween(d.dueDate ?? d.issueDate, asOf)); const name = d.customer ?? '(walk-in)';
    const row = by.get(name) ?? by.set(name, [0, 0, 0, 0, 0]).get(name)!; row[b] += d.outstandingMinor; totals[b] += d.outstandingMinor;
  }
  const rows = [...by.entries()].map(([customer, buckets]) => ({ customer, buckets, totalMinor: buckets.reduce((a, x) => a + x, 0) }))
    .sort((a, b) => b.totalMinor - a.totalMinor || a.customer.localeCompare(b.customer));
  return { rows, totals, grandMinor: totals.reduce((a, x) => a + x, 0) };
}
