import { supabase } from './supabase.ts';
import { calcDocument, type LineInput } from './calc.ts';

export interface DraftLine {
  productId: string | null; description: string; qty: string; unitPriceMinor: number;
  discountPct: string; taxRatePct: string; warehouseId: string | null; batchId?: string | null;
}
export const dec = (minor: number) => {            // integer minor -> exact decimal string
  const neg = minor < 0; const a = Math.abs(minor);
  return `${neg ? '-' : ''}${Math.trunc(a / 100)}.${String(a % 100).padStart(2, '0')}`;
};
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

export async function createOrganization(name: string, modes: string[]): Promise<string> {
  const { data, error } = await supabase.rpc('create_organization', { p_name: name, p_modes: modes });
  fail(error); return data as string;
}

export async function saveDraft(a: { orgId: string; partyId: string | null; docType: string; currency: string; lines: DraftLine[] }): Promise<string> {
  const inputs: LineInput[] = a.lines.map(l => ({ qty: l.qty, unitPriceMinor: l.unitPriceMinor, discountPct: l.discountPct, taxRatePct: l.taxRatePct }));
  const t = calcDocument(inputs);
  const { data: doc, error } = await supabase.from('documents').insert({
    org_id: a.orgId, doc_type: a.docType, party_id: a.partyId, status: 'draft', currency: a.currency,
    subtotal: dec(t.subtotalMinor), discount_total: dec(t.discountTotalMinor),
    tax_total: dec(t.taxTotalMinor), grand_total: dec(t.grandTotalMinor),
  }).select('id').single();
  fail(error);
  const id = (doc as { id: string }).id;
  const rows = a.lines.map((l, i) => ({
    doc_id: id, org_id: a.orgId, line_no: i + 1, product_id: l.productId, description: l.description || 'Item',
    qty: l.qty, unit_price: dec(l.unitPriceMinor), discount_pct: l.discountPct || '0', discount_amt: dec(t.lines[i].discountMinor),
    tax_rate: l.taxRatePct || '0', tax_amt: dec(t.lines[i].taxMinor), line_total: dec(t.lines[i].totalMinor),
    warehouse_id: l.warehouseId, batch_id: l.batchId ?? null,
  }));
  const { error: e2 } = await supabase.from('document_lines').insert(rows);
  if (e2) { await supabase.from('documents').delete().eq('id', id); throw new Error(e2.message); } // best-effort cleanup of orphan draft
  return id;
}

/** Server does numbering + stock + ledger atomically. Returns the document number. */
export async function issueDocument(docId: string): Promise<string> {
  const { data, error } = await supabase.rpc('issue_document', { p_doc: docId });
  fail(error); return data as string;
}

export interface NewProduct {
  orgId: string; sku: string; name: string; salePrice: string; purchasePrice: string; taxRate: string;
  trackBatches: boolean; trackExpiry: boolean; baseUnit: string;
}
export async function createProduct(p: NewProduct): Promise<void> {
  const { parseScaled } = await import('./calc.ts');
  for (const v of [p.salePrice, p.purchasePrice, p.taxRate]) parseScaled(v, 4); // validates; throws on bad input
  const { error } = await supabase.from('products').insert({
    org_id: p.orgId, sku: p.sku.trim(), name: p.name.trim(), base_unit: p.baseUnit || 'pcs',
    sale_price: p.salePrice || '0', purchase_price: p.purchasePrice || '0', tax_rate: p.taxRate || '0',
    track_batches: p.trackBatches, track_expiry: p.trackBatches && p.trackExpiry,
  });
  fail(error);
}
export async function receiveStock(a: { orgId: string; warehouseId: string; productId: string; qty: string;
  batchNo: string; expiry: string; cost: string; mrp: string }): Promise<void> {
  const { error } = await supabase.rpc('receive_stock', {
    p_org: a.orgId, p_warehouse: a.warehouseId, p_product: a.productId, p_qty: a.qty,
    p_batch_no: a.batchNo || null, p_expiry: a.expiry || null, p_cost: a.cost || '0', p_mrp: a.mrp || null,
  });
  fail(error);
}

export async function renameOrganization(orgId: string, name: string): Promise<void> {
  const { error } = await supabase.rpc('rename_organization', { p_org: orgId, p_name: name }); fail(error);
}
export async function updateBranch(id: string, address: string, taxRegNo: string): Promise<void> {
  const { error } = await supabase.from('branches').update({ address: address.trim() || null, tax_reg_no: taxRegNo.trim() || null }).eq('id', id);
  fail(error);
}
/** clientUuid makes retries safe: the server returns the original payment instead of posting twice. */
export async function recordPayment(a: { orgId: string; partyId: string | null; docId: string; amount: string; method: string;
  direction: 'in' | 'out'; clientUuid: string }): Promise<void> {
  const { error } = await supabase.rpc('record_payment', {
    p_org: a.orgId, p_party: a.partyId, p_method: a.method, p_amount: a.amount, p_direction: a.direction,
    p_allocations: [{ doc_id: a.docId, amount: a.amount }], p_client_uuid: a.clientUuid,
  });
  fail(error);
}

export async function cancelDocument(docId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_document', { p_doc: docId, p_reason: reason }); fail(error);
}

export async function registerDevice(orgId: string, label: string): Promise<string> {
  const { data, error } = await supabase.rpc('register_device', { p_org: orgId, p_label: label }); fail(error); return data as string;
}
/** Returns the server's verdict: {status: 'issued'|'duplicate'|'conflict', ...}. A network failure surfaces as an Error. */
export async function syncOfflineDocument(orgId: string, deviceCode: string, d: import('./offlineInvoice.ts').OfflineDoc): Promise<{ status: string; reason?: string; doc_no?: string }> {
  const payload = {
    doc_no: d.docNo, doc_type: d.docType, party_id: d.partyId, issue_date: d.issueDate, currency: d.currency,
    subtotal: dec(d.subtotalMinor), discount_total: dec(d.discountTotalMinor), tax_total: dec(d.taxTotalMinor), grand_total: dec(d.grandTotalMinor),
    lines: d.lines.map(l => ({ product_id: l.productId, description: l.description, qty: l.qty, unit_price: dec(l.unitPriceMinor),
      discount_pct: l.discountPct, discount_amt: dec(l.discountMinor), tax_rate: l.taxRatePct, tax_amt: dec(l.taxMinor), line_total: dec(l.totalMinor),
      warehouse_id: l.warehouseId, batch_id: l.batchId })),
  };
  const { data, error } = await supabase.rpc('sync_offline_document', { p_org: orgId, p_client_uuid: d.clientUuid, p_device_code: deviceCode, p_doc: payload });
  fail(error); return data as { status: string; reason?: string; doc_no?: string };
}

export async function updateOrgSettings(orgId: string, settings: { default_paper?: string }): Promise<void> {
  const { error } = await supabase.rpc('update_org_settings', { p_org: orgId, p_settings: settings }); fail(error);
}

export async function getEntitlements(orgId: string): Promise<import('./entitlements.ts').Entitlements> {
  const { parseEntitlements } = await import('./entitlements.ts');
  const { data, error } = await supabase.rpc('get_entitlements', { p_org: orgId }); fail(error);
  const e = parseEntitlements(data); if (!e) throw new Error('Unexpected plan data from server'); return e;
}

// ── platform-owner admin (needs a row in platform_admins; see 0012) ──
export async function amIPlatformAdmin(): Promise<boolean> {
  try { const { data, error } = await supabase.rpc('am_i_platform_admin'); return !error && data === true; } catch { return false; }
}
export async function adminListOrgs() {
  const { parseAdminOrgs } = await import('./admin.ts');
  const { data, error } = await supabase.rpc('admin_list_orgs'); fail(error); return parseAdminOrgs(data);
}
export async function adminSetPlan(orgId: string, plan: string, status: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('admin_set_plan', { p_org: orgId, p_plan: plan, p_status: status, p_period_end: null, p_reason: reason }); fail(error);
}
export async function adminSetOrgStatus(orgId: string, status: 'active' | 'suspended', reason: string): Promise<void> {
  const { error } = await supabase.rpc('admin_set_org_status', { p_org: orgId, p_status: status, p_reason: reason }); fail(error);
}
export async function adminAudit(): Promise<{ at: string; orgId: string | null; action: string; reason: string }[]> {
  const { data, error } = await supabase.rpc('admin_audit'); fail(error);
  return ((data as Record<string, unknown>[]) ?? []).map(r => ({ at: String(r.r_at), orgId: (r.r_org_id as string) ?? null, action: String(r.r_action), reason: String(r.r_reason) }));
}

// ── manual-payment upgrade flow (see 0014) ──
export async function getPaymentInstructions(): Promise<string> {
  const { data, error } = await supabase.rpc('get_payment_instructions'); fail(error); return String(data ?? '');
}
export async function requestUpgrade(orgId: string, plan: string, period: 'monthly' | 'annual'): Promise<string> {
  const { data, error } = await supabase.rpc('request_upgrade', { p_org: orgId, p_plan: plan, p_period: period }); fail(error); return data as string;
}
export async function submitPaymentReference(orderId: string, reference: string): Promise<void> {
  const { error } = await supabase.rpc('submit_payment_reference', { p_order: orderId, p_reference: reference }); fail(error);
}
export async function adminListOrders(): Promise<{ id: string; orgName: string; plan: string; period: string; amountMinor: number; status: string; reference: string | null }[]> {
  const { data, error } = await supabase.rpc('admin_list_orders'); fail(error);
  return ((data as Record<string, unknown>[]) ?? []).map(r => ({ id: String(r.r_id), orgName: String(r.r_org_name), plan: String(r.r_plan), period: String(r.r_period), amountMinor: Number(r.r_amount), status: String(r.r_status), reference: (r.r_reference as string) ?? null }));
}
export async function adminDecideOrder(orderId: string, confirm: boolean, reason: string): Promise<void> {
  const { error } = await supabase.rpc(confirm ? 'admin_confirm_order' : 'admin_reject_order', { p_order: orderId, p_reason: reason }); fail(error);
}
/** Take stock out: damaged / expired write-off or count correction. Server enforces role, tenant and "never below zero". */
export async function removeStock(a: { orgId: string; warehouseId: string; productId: string; batchId: string | null; qty: string; reason: 'damage' | 'adjustment' }): Promise<void> {
  const { error } = await supabase.rpc('remove_stock', { p_org: a.orgId, p_warehouse: a.warehouseId, p_product: a.productId, p_batch: a.batchId, p_qty: a.qty, p_reason: a.reason });
  fail(error);
}
/** Find or create a batch (purchase receiving). Returns the batch id. Server enforces role, tenant and the expiry rules. */
export async function ensureBatch(a: { orgId: string; productId: string; batchNo: string; expiry: string; cost: string; mrp: string }): Promise<string> {
  const { data, error } = await supabase.rpc('ensure_batch', { p_org: a.orgId, p_product: a.productId, p_batch_no: a.batchNo, p_expiry: a.expiry || null, p_cost: a.cost || '0', p_mrp: a.mrp || null });
  fail(error); return data as string;
}
/** Builds a draft sales return from the lines of an issued invoice (the server picks the batches). Issue it afterwards with issueDocument. */
export async function createSalesReturn(a: { orgId: string; originalId: string; items: { lineId: string; qty: string }[] }): Promise<string> {
  const { data, error } = await supabase.rpc('create_sales_return', { p_org: a.orgId, p_original: a.originalId, p_items: a.items.map(i => ({ line_id: i.lineId, qty: i.qty })) });
  fail(error); return data as string;
}
