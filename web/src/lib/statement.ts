// Customer statement: invoices, credit notes and payments of ONE customer in date order with a running balance.
// Money = integer minor units. Positive balance = the customer owes us. Pure functions (unit-tested), no I/O.
export interface StmtDoc { docNo: string | null; docType: string; status: string; date: string | null; grandMinor: number; }
export interface StmtPayment { paidAt: string; method: string; direction: 'in' | 'out'; amountMinor: number; reference: string | null; }
export interface StmtLine { date: string; ref: string; kind: string; debitMinor: number; creditMinor: number; balanceMinor: number; note: string; }
export interface Statement { openingMinor: number; lines: StmtLine[]; totalDebitMinor: number; totalCreditMinor: number; closingMinor: number; }

const DEBIT_DOCS = ['sales_invoice', 'tax_invoice', 'export_invoice', 'debit_note'];
const CREDIT_DOCS = ['credit_note', 'sales_return'];
const COUNTED = ['issued', 'sent', 'partially_paid', 'paid', 'overdue', 'returned'];
const VOID = ['cancelled', 'reversed'];           // shown with no effect, never hidden silently
export type StatementSide = 'customer' | 'supplier';
// customer: positive balance = the customer owes us. supplier: positive balance = we owe the supplier.
const SIDES = { customer: { up: DEBIT_DOCS, down: CREDIT_DOCS, payUp: 'out' }, supplier: { up: ['purchase_invoice'], down: ['purchase_return'], payUp: 'in' } } as const;
const KIND_LABEL: Record<string, string> = { purchase_invoice: 'Purchase invoice', purchase_return: 'Purchase return', sales_invoice: 'Invoice', tax_invoice: 'Tax invoice', export_invoice: 'Export invoice', debit_note: 'Debit note', credit_note: 'Credit note', sales_return: 'Sales return' };

interface Entry { date: string; order: number; ref: string; kind: string; debit: number; credit: number; note: string; }

function entriesOf(docs: StmtDoc[], payments: StmtPayment[], side: StatementSide): Entry[] {
  const cfg = SIDES[side]; const out: Entry[] = [];
  for (const d of docs) {
    const isDebit = (cfg.up as readonly string[]).includes(d.docType); const isCredit = (cfg.down as readonly string[]).includes(d.docType);
    if (!isDebit && !isCredit) continue;                       // quotations, orders, challans, purchase documents ...
    const void_ = VOID.includes(d.status); if (!void_ && !COUNTED.includes(d.status)) continue;   // drafts and approvals are not on a statement
    const amt = void_ ? 0 : d.grandMinor;
    out.push({ date: d.date ?? '', order: isDebit ? 0 : 1, ref: d.docNo ?? '(no number)', kind: KIND_LABEL[d.docType] ?? d.docType,
      debit: isDebit ? amt : 0, credit: isCredit ? amt : 0, note: void_ ? d.status : '' });
  }
  for (const p of payments) {
    const raises = p.direction === cfg.payUp;   // a refund moves the balance the same way an invoice does
    out.push({ date: (p.paidAt ?? '').slice(0, 10), order: 2, ref: p.reference ?? '', kind: raises ? `Refund (${p.method})` : `Payment (${p.method})`,
      debit: raises ? p.amountMinor : 0, credit: raises ? 0 : p.amountMinor, note: '' });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0)));
}

/** from/to are inclusive ISO dates ('' = open ended). Everything before `from` is folded into the opening balance. */
export function buildStatement(docs: StmtDoc[], payments: StmtPayment[], from: string, to: string, side: StatementSide = 'customer'): Statement {
  const all = entriesOf(docs, payments, side); let opening = 0; const lines: StmtLine[] = []; let td = 0, tc = 0;
  for (const e of all) if (from && e.date < from) opening += e.debit - e.credit;
  let bal = opening;
  for (const e of all) {
    if (from && e.date < from) continue; if (to && e.date > to) continue;
    bal += e.debit - e.credit; td += e.debit; tc += e.credit;
    lines.push({ date: e.date, ref: e.ref, kind: e.kind, debitMinor: e.debit, creditMinor: e.credit, balanceMinor: bal, note: e.note });
  }
  return { openingMinor: opening, lines, totalDebitMinor: td, totalCreditMinor: tc, closingMinor: bal };
}
