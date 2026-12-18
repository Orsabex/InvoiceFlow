// Glue between the UI, local storage cache, the outbox and the server. Cache is plain localStorage for now
// (NOT encrypted; IndexedDB + encryption is a known gap).
import { supabase } from './supabase.ts';
import { Outbox, isNetworkError, type KV, type SendResult } from './outbox.ts';
import { registerDevice, syncOfflineDocument } from './api.ts';
import { parseEntitlements } from './entitlements.ts';
import { outstandingByParty } from './credit.ts';
import type { CachedProduct, StockRow, OfflineDoc } from './offlineInvoice.ts';
import type { OfflineCache } from './offlineRender.ts';
export { offlineDocToRender } from './offlineRender.ts';
export type { OfflineCache } from './offlineRender.ts';

const mem = (): KV => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) }; };
export const store: KV = typeof localStorage !== 'undefined' ? localStorage : mem();
export const outbox = new Outbox(store);

const ckey = (orgId: string) => `if_cache_${orgId}`;
export function loadCache(orgId: string): OfflineCache | null {
  try { return JSON.parse(store.getItem(ckey(orgId)) ?? 'null') as OfflineCache | null; } catch { return null; }
}
export function saveCache(orgId: string, c: OfflineCache) { store.setItem(ckey(orgId), JSON.stringify(c)); }

const minor = (n: unknown) => Math.round(Number(n) * 100);

/** Pulls fresh catalogue/stock while online. Keeps working from the old cache if the network is down.
 *  While unsynced offline invoices exist, local stock is NOT overwritten (the server has not deducted them yet). */
/** Why the last refresh could not read the server (empty when it worked). The editor shows it instead of failing silently. */
export const cacheStatus = { error: '' };

export async function refreshCache(orgId: string): Promise<OfflineCache | null> {
  const old = loadCache(orgId);
  try {
    const [p, c, s, w, o, b, en, od] = await Promise.all([
      supabase.from('products').select('id,name,sale_price,tax_rate,kind,track_batches').eq('org_id', orgId).eq('active', true).order('name'),
      supabase.from('parties').select('id,name,region,credit_limit').eq('org_id', orgId).order('name'),
      supabase.from('stock_levels').select('product_id,batch_id,qty,reserved,warehouse_id,batches(batch_no,expiry_date)').eq('org_id', orgId),
      supabase.from('warehouses').select('id').eq('org_id', orgId).limit(1),
      supabase.from('organizations').select('name,settings').eq('id', orgId).single(),
      supabase.from('branches').select('address,tax_reg_no').eq('org_id', orgId).limit(1),
      supabase.rpc('get_entitlements', { p_org: orgId }),
      supabase.from('documents').select('party_id,doc_type,status,grand_total,amount_paid').eq('org_id', orgId).in('status', ['issued', 'sent', 'partially_paid', 'overdue']).limit(5000),
    ]);
    const firstErr = [p, c, s, w, o].find(r => r.error)?.error;
    cacheStatus.error = firstErr ? firstErr.message : '';
    if (firstErr) return old;
    const whId = (w.data as { id: string }[] | null)?.[0]?.id ?? null;
    const stock: StockRow[] = ((s.data as unknown as { product_id: string; batch_id: string | null; qty: number; reserved?: number; warehouse_id?: string; batches: { batch_no: string; expiry_date: string | null } | null }[]) ?? [])
      .filter(r => !whId || !r.warehouse_id || r.warehouse_id === whId)
      .map(r => ({ productId: r.product_id, batchId: r.batch_id ?? null, batchNo: r.batches?.batch_no ?? null, expiry: r.batches?.expiry_date ?? null, available: Number(r.qty) - Number(r.reserved ?? 0) }));
    const br = (b.data as { address: string | null; tax_reg_no: string | null }[] | null)?.[0];
    let deviceCode = old?.deviceCode ?? null;
    if (!deviceCode) { try { deviceCode = await registerDevice(orgId, (navigator.userAgent || 'device').slice(0, 60)); } catch { deviceCode = null; } }
    const owed = od.error ? null : outstandingByParty((od.data as { party_id: string | null; doc_type: string; status: string; grand_total: number; amount_paid: number }[]) ?? []);
    const fresh = ((c.data as { id: string; name: string; region: string | null; credit_limit: number }[]) ?? []).map(x => ({ id: x.id, name: x.name, region: x.region ?? null,
      creditLimitMinor: Math.round(Number(x.credit_limit ?? 0) * 100), outstandingMinor: owed ? owed.get(x.id) ?? 0 : old?.parties.find(q => q.id === x.id)?.outstandingMinor ?? 0 }));
    // while offline invoices are unsynced, keep the locally tracked balances (the server has not counted them yet)
    const parties = outbox.pendingCount() > 0 && old ? fresh.map(q => { const o2 = old.parties.find(z => z.id === q.id); return o2 ? { ...q, outstandingMinor: o2.outstandingMinor ?? 0 } : q; }) : fresh;
    const next: OfflineCache = {
      products: ((p.data as { id: string; name: string; sale_price: number; tax_rate: number; kind: string; track_batches: boolean }[]) ?? [])
        .map(x => ({ id: x.id, name: x.name, salePriceMinor: minor(x.sale_price), taxRatePct: String(Number(x.tax_rate)), kind: x.kind, trackBatches: !!x.track_batches })),
      parties,
      stock: outbox.pendingCount() > 0 && old ? old.stock : stock,
      warehouseId: whId, org: { name: (o.data as { name: string } | null)?.name ?? '', address: br?.address ?? null, taxRegNo: br?.tax_reg_no ?? null },
      deviceCode, savedAt: new Date().toISOString(),
      ent: en.error ? old?.ent ?? null : parseEntitlements(en.data) ?? old?.ent ?? null,
      defaultPaper: (o.data as { settings?: { default_paper?: string } } | null)?.settings?.default_paper ?? null,
    };
    saveCache(orgId, next); return next;
  } catch (e) { cacheStatus.error = e instanceof Error ? e.message : 'unknown error'; return old; }
}

/** Replays queued offline invoices. Safe to call any time; idempotent on the server via client_uuid. */
export function syncOutbox() {
  return outbox.flush(async (op): Promise<SendResult> => {
    if (op.type !== 'offline_invoice') return { kind: 'rejected', reason: 'Unknown operation type' };
    const p = op.payload as { orgId: string; deviceCode: string; doc: OfflineDoc };
    try {
      const r = await syncOfflineDocument(p.orgId, p.deviceCode, p.doc);
      if (r.status === 'issued' || r.status === 'duplicate') return { kind: 'ok' };
      return { kind: 'conflict', reason: `${p.doc.docNo}: ${r.reason ?? 'needs review on Documents tab'}` };
    } catch (e) {
      const m = (e as Error).message;
      return isNetworkError(m) ? { kind: 'network' } : { kind: 'rejected', reason: `${p.doc.docNo}: ${m}` };
    }
  });
}
