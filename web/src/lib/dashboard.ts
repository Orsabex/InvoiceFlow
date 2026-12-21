// Home screen numbers: sales today and this month, money customers still owe, and stock that is expired or about to expire.
export interface DDoc { docType: string; status: string; issueDate: string | null; grandMinor: number; paidMinor: number; }
export interface DLevel { qty: number; product: string; batchNo: string; expiry: string | null; }
export interface Dashboard { todayMinor: number; todayCount: number; monthMinor: number; monthCount: number; receivableMinor: number; owingCustomers: number; expired: DLevel[]; expiringSoon: DLevel[]; }

const SALES = ['sales_invoice', 'tax_invoice', 'export_invoice', 'pos_receipt'];
const COUNTED = ['issued', 'sent', 'partially_paid', 'paid', 'overdue', 'returned'];
const OWED = ['sales_invoice', 'tax_invoice', 'export_invoice', 'debit_note'];
const OPEN = ['issued', 'sent', 'partially_paid', 'overdue'];
export const daysFrom = (fromIso: string, toIso: string) => Math.round((Date.parse(toIso + 'T00:00:00Z') - Date.parse(fromIso + 'T00:00:00Z')) / 86_400_000);

/** today is an ISO date (YYYY-MM-DD). Sales are issued invoices and receipts; returns are subtracted. soonDays = how far ahead "expiring" looks. */
export function buildDashboard(docs: DDoc[], levels: DLevel[], today: string, soonDays = 60): Dashboard {
  const month = today.slice(0, 7); let todayMinor = 0, todayCount = 0, monthMinor = 0, monthCount = 0, receivable = 0, owing = 0;
  for (const d of docs) {
    const sale = SALES.includes(d.docType) && COUNTED.includes(d.status); const ret = d.docType === 'sales_return' && COUNTED.includes(d.status);
    if ((sale || ret) && d.issueDate) {
      const s = ret ? -1 : 1;
      if (d.issueDate === today) { todayMinor += s * d.grandMinor; todayCount += sale ? 1 : 0; }
      if (d.issueDate.slice(0, 7) === month) { monthMinor += s * d.grandMinor; monthCount += sale ? 1 : 0; }
    }
    if (OWED.includes(d.docType) && OPEN.includes(d.status) && d.grandMinor - d.paidMinor > 0) { receivable += d.grandMinor - d.paidMinor; owing++; }
  }
  const held = levels.filter(l => l.qty > 0 && l.expiry);
  const expired = held.filter(l => (l.expiry as string) < today).sort((a, b) => ((a.expiry as string) < (b.expiry as string) ? -1 : 1));
  const expiringSoon = held.filter(l => (l.expiry as string) >= today && daysFrom(today, l.expiry as string) <= soonDays).sort((a, b) => ((a.expiry as string) < (b.expiry as string) ? -1 : 1));
  return { todayMinor, todayCount, monthMinor, monthCount, receivableMinor: receivable, owingCustomers: owing, expired, expiringSoon };
}
