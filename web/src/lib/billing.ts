// Pure helpers for the manual-payment upgrade flow. The server computes prices and decides everything; this is display + fast feedback.
export type Period = 'monthly' | 'annual';
export interface PlanOrder { id: string; planCode: string; period: Period; amountMinor: number; status: string; reference: string | null; }

/** Short human reference the customer writes on the payment (bank/JazzCash/Easypaisa note). */
export const orderRef = (id: string) => id.replace(/-/g, '').slice(0, 8).toUpperCase();

export function parseOrder(r: unknown): PlanOrder | null {
  const o = r as Record<string, unknown> | null;
  if (!o || typeof o.id !== 'string' || typeof o.plan_code !== 'string' || typeof o.amount_minor !== 'number') return null;
  return { id: o.id, planCode: o.plan_code, period: o.period === 'annual' ? 'annual' : 'monthly', amountMinor: o.amount_minor, status: String(o.status ?? ''), reference: (o.reference as string) ?? null };
}
/** Offer an upgrade button only for a paid plan that is higher than (or equal, for renewal) the current one. */
export const canOfferUpgrade = (currentRank: number, planRank: number, monthlyMinor: number | null) => !!monthlyMinor && monthlyMinor > 0 && planRank >= currentRank;
export const isOpen = (o: PlanOrder | null) => !!o && (o.status === 'awaiting_payment' || o.status === 'submitted');
export const validateReference = (s: string): { ok: true; ref: string } | { ok: false; error: string } =>
  s.trim().length >= 4 ? { ok: true, ref: s.trim() } : { ok: false, error: 'Enter the payment reference or transaction ID (at least 4 characters)' };
