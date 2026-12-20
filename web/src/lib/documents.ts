/** UI-side guards for fast feedback. The database (cancel_document) is the authority. */
export const CANCELLABLE_STATUSES = ['issued', 'sent', 'overdue'];
export function canCancel(status: string, amountPaidMinor: number): boolean {
  return CANCELLABLE_STATUSES.includes(status) && amountPaidMinor === 0;
}
export function validateReason(reason: string): { ok: true; reason: string } | { ok: false; error: string } {
  const r = reason.trim();
  return r.length >= 3 ? { ok: true, reason: r } : { ok: false, error: 'Please enter a reason (at least 3 characters)' };
}

const RETURNABLE_TYPES = ['sales_invoice', 'tax_invoice', 'export_invoice', 'pos_receipt'];
const RETURNABLE_STATUSES = ['issued', 'sent', 'partially_paid', 'paid', 'overdue', 'returned'];
/** Goods can be returned against an issued sales invoice (the server checks again). */
export function canReturn(docType: string, status: string): boolean { return RETURNABLE_TYPES.includes(docType) && RETURNABLE_STATUSES.includes(status); }
/** Returns a message when the typed return quantity is not acceptable, otherwise null. An empty box means "not returning this line". */
export function validateReturnQty(qty: string, sold: number): string | null {
  const q = qty.trim(); if (q === '') return null;
  if (!/^\d+(\.\d{1,4})?$/.test(q) || Number(q) <= 0) return 'Return quantity must be a positive number.';
  if (Number(q) > sold) return `Cannot return more than was sold (${sold}).`;
  return null;
}
