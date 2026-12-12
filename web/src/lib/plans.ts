// Display helpers for plan cards. Prices are PKR minor units (paisa); null = not announced / custom.
export interface PlanPrice { monthlyMinor: number | null; annualMinor: number | null; }
const pkr = (minor: number) => `PKR ${new Intl.NumberFormat('en-PK', { maximumFractionDigits: 0 }).format(minor / 100)}`;

/** Whole months free when paying annually, e.g. 12 x monthly vs annual price. */
export function monthsFree(p: PlanPrice): number {
  if (!p.monthlyMinor || !p.annualMinor) return 0;
  return Math.max(0, Math.round((12 * p.monthlyMinor - p.annualMinor) / p.monthlyMinor));
}
export function formatPlanPrice(p: PlanPrice): string {
  if (p.monthlyMinor === null) return 'custom pricing';
  if (p.monthlyMinor === 0) return 'Free';
  const free = monthsFree(p);
  return `${pkr(p.monthlyMinor)} / month` + (p.annualMinor ? ` · ${pkr(p.annualMinor)} / year${free > 0 ? ` (${free} months free)` : ''}` : '');
}
/** Rough "invoices per working day" for a monthly limit (26 working days) so plans are easy to compare with real business size. */
export const perWorkingDay = (monthly: number | null | undefined) => (monthly == null ? null : Math.round(monthly / 26));
