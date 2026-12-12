// Pure helpers for the platform-owner panel. The database is the authority (functions in 0012).
export const SUB_STATUSES = ['trialing', 'active', 'past_due', 'canceled', 'expired'] as const;
export interface AdminOrg { orgId: string; name: string; status: string; plan: string; subStatus: string | null; invoices: number; users: number; devices: number; created: string; }

export function parseAdminOrgs(rows: unknown): AdminOrg[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object').filter(r => typeof r.r_org_id === 'string').map(r => ({
    orgId: String(r.r_org_id), name: String(r.r_name ?? ''), status: String(r.r_status ?? 'active'), plan: String(r.r_plan ?? 'free'),
    subStatus: r.r_sub_status ? String(r.r_sub_status) : null, invoices: Number(r.r_invoices ?? 0), users: Number(r.r_users ?? 0),
    devices: Number(r.r_devices ?? 0), created: String(r.r_created ?? '') }));
}
export const validateAdminReason = (s: string): { ok: true; reason: string } | { ok: false; error: string } =>
  s.trim().length >= 3 ? { ok: true, reason: s.trim() } : { ok: false, error: 'A reason is required (kept in the audit log)' };
