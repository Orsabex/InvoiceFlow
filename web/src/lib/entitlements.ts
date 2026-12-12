// What the current plan allows, as last reported by the server (get_entitlements). The DATABASE enforces limits;
// this module only gives fast, offline-safe feedback. Rule: an invoice already issued offline is never rejected for quota reasons.
export interface Entitlements {
  planCode: string; planName: string; placeholder: boolean;
  limits: Record<string, number | null>; features: Record<string, boolean>;
  usage: { invoices: number; periodStart: string; periodEnd: string };
}
export type QuotaLevel = 'unlimited' | 'ok' | 'near' | 'over';

/** Validates the server payload; anything malformed returns null (we then fall back to "unknown", never to a crash). */
export function parseEntitlements(raw: unknown): Entitlements | null {
  const r = raw as Record<string, unknown> | null; if (!r || typeof r !== 'object') return null;
  const u = r.usage as Record<string, unknown> | undefined;
  if (typeof r.plan_code !== 'string' || typeof r.plan_name !== 'string' || !u || typeof u.invoices !== 'number') return null;
  const limits: Record<string, number | null> = {};
  for (const [k, v] of Object.entries((r.limits as Record<string, unknown>) ?? {})) limits[k] = typeof v === 'number' ? v : null;
  const features: Record<string, boolean> = {};
  for (const [k, v] of Object.entries((r.features as Record<string, unknown>) ?? {})) features[k] = v === true;
  return { planCode: r.plan_code, planName: r.plan_name, placeholder: r.placeholder === true, limits, features,
    usage: { invoices: u.invoices, periodStart: String(u.period_start ?? ''), periodEnd: String(u.period_end ?? '') } };
}

/** Extra invoices allowed while OFFLINE after the limit is reached, so a power cut never stops a business. Bounded: the server counts them all on sync. */
export const offlineGrace = (limit: number) => Math.max(3, Math.ceil(limit * 0.2));

export function quotaStatus(ent: Entitlements | null, pendingLocal: number) {
  const limit = ent?.limits.invoices_per_month ?? null;
  const used = (ent?.usage.invoices ?? 0) + pendingLocal;
  if (!ent || limit === null) return { level: 'unlimited' as QuotaLevel, used, limit: null as number | null, remaining: null as number | null };
  const level: QuotaLevel = used >= limit ? 'over' : used >= limit * 0.8 ? 'near' : 'ok';
  return { level, used, limit, remaining: Math.max(limit - used, 0) };
}

export function checkIssue(ent: Entitlements | null, pendingLocal: number, online: boolean): { allowed: boolean; message?: string } {
  if (!ent) return { allowed: true };                         // unknown plan: let the server decide (it flags overage, never loses an invoice)
  const q = quotaStatus(ent, pendingLocal);
  if (q.limit === null || q.used < q.limit) return { allowed: true };
  if (online) return { allowed: false, message: `Plan limit reached (${q.used} of ${q.limit} invoices this month). Upgrade your plan or wait for next month.` };
  if (q.used < q.limit + offlineGrace(q.limit)) return { allowed: true };
  return { allowed: false, message: 'Plan limit reached and the offline allowance is used up. Reconnect to continue, or upgrade your plan.' };
}
