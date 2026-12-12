/** UI-side guards for fast feedback. The database (cancel_document) is the authority. */
export const CANCELLABLE_STATUSES = ['issued', 'sent', 'overdue'];
export function canCancel(status: string, amountPaidMinor: number): boolean {
  return CANCELLABLE_STATUSES.includes(status) && amountPaidMinor === 0;
}
export function validateReason(reason: string): { ok: true; reason: string } | { ok: false; error: string } {
  const r = reason.trim();
  return r.length >= 3 ? { ok: true, reason: r } : { ok: false, error: 'Please enter a reason (at least 3 characters)' };
}
