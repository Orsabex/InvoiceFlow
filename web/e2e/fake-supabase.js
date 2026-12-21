// In-memory FAKE of the supabase-js surface used by the app. Tests UI logic only, NOT SQL/RLS.
const NUM = ['grand_total','subtotal','discount_total','tax_total','amount_paid','sale_price','purchase_price','qty','unit_price','discount_amt','tax_rate','line_total','tax_amt'];
const FK = { parties: 'party_id', products: 'product_id', batches: 'batch_id' };
const uid = () => crypto.randomUUID();
const NETERR = () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } });
const save = () => { try { localStorage.setItem('fake_db', JSON.stringify(window.__db)); } catch {} };
const PLANS = [['free','Free',1,{invoices_per_month:30,users:1,warehouses:1,devices:2},0,0,true],['plus','Plus',2,{invoices_per_month:600,users:3,warehouses:2,devices:5},149900,1499000,true],['premium','Premium',3,{invoices_per_month:4000,users:10,warehouses:5,devices:15},399900,3999000,true],['franchise','Franchise',4,{invoices_per_month:20000,users:50,warehouses:25,devices:100},1299900,12999000,true],['ultra','Ultra',5,{},null,null,false]].map(([code,name,rank,limits,m,a,pub]) => ({ code, name, rank, limits, features: { offline: true, batch_tracking: true }, price_monthly_minor: m, price_annual_minor: a, tagline: 'tagline ' + name, is_public: pub, is_placeholder: true }));
const db = (window.__db = JSON.parse(localStorage.getItem('fake_db') || 'null') || { plans: PLANS, plan_orders: [], devices: [], sync_conflicts: [], organizations: [], memberships: [], branches: [], warehouses: [], parties: [], products: [], batches: [],
  documents: [], document_lines: [], stock_levels: [], stock_movements: [], payments: [], calls: [] });
const norm = r => { const o = { ...r }; for (const k of NUM) if (k in o && o[k] !== null && o[k] !== undefined) o[k] = Number(o[k]); return o; };
let session = JSON.parse(localStorage.getItem('fake_session') || 'null'); const listeners = [];
const setSession = s => { session = s; if (s) localStorage.setItem('fake_session', JSON.stringify(s)); else localStorage.removeItem('fake_session'); listeners.forEach(f => f('X', s)); };
class Q {
  constructor(t) { this.t = t; this.op = 'select'; this.f = []; this.lim = null; this.one = false; this.payload = null; this.sel = '*'; this.ord = null; }
  select(c) { this.sel = c || '*'; return this; }
  eq(k, v) { this.f.push(r => r[k] === v); return this; }
  in(k, a) { this.f.push(r => a.includes(r[k])); return this; }
  gte(k, v) { this.f.push(r => r[k] != null && String(r[k]) >= v); return this; }
  lte(k, v) { this.f.push(r => r[k] != null && String(r[k]) <= v); return this; }
  order(k, o) { this.ord = [k, o?.ascending !== false]; return this; }
  limit(n) { this.lim = n; return this; }
  single() { this.one = true; return this; }
  insert(p) { this.op = 'insert'; this.payload = p; return this; }
  update(p) { this.op = 'update'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  embed(r) {
    const o = { ...r };
    for (const m of this.sel.matchAll(/(\w+)\(([^)]*)\)/g)) {
      const [, tbl] = m; const fk = FK[tbl];
      o[tbl] = fk && r[fk] ? (db[tbl].find(x => x.id === r[fk]) ?? null) : null;
    }
    return o;
  }
  run() {
    const rows = db[this.t]; db.calls.push({ t: this.t, op: this.op, payload: this.payload });
    if (this.op === 'insert') {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload]).map(p => norm({ id: uid(), created_at: new Date().toISOString(), amount_paid: 0, active: true, kind: 'goods', track_batches: false, track_expiry: false, ...p }));
      if (this.t === 'products' && list.some(p => rows.some(x => x.sku === p.sku && x.org_id === p.org_id))) return { data: null, error: { message: 'duplicate key value violates unique constraint' } };
      rows.push(...list); return { data: this.one ? list[0] : list, error: null };
    }
    let m = rows.filter(r => this.f.every(fn => fn(r)));
    if (this.op === 'update') { m.forEach(r => Object.assign(r, norm(this.payload))); return { data: m, error: null }; }
    if (this.op === 'delete') { db[this.t] = rows.filter(r => !m.includes(r)); return { data: null, error: null }; }
    if (this.ord) m = [...m].sort((a, b) => String(a[this.ord[0]]).localeCompare(String(b[this.ord[0]])) * (this.ord[1] ? 1 : -1));
    if (this.lim) m = m.slice(0, this.lim);
    m = m.map(r => this.embed(r));
    return this.one ? { data: m[0] ?? null, error: m[0] ? null : { message: 'not found' } } : { data: m, error: null };
  }
  then(res, rej) { const r = navigator.onLine ? this.run() : NETERR(); save(); return Promise.resolve(r).then(res, rej); }
}
const rpcs = {
  create_organization: a => { const id = uid(); db.organizations.push({ id, name: a.p_name, modes: a.p_modes });
    db.memberships.push({ org_id: id, user_id: session.user.id, role: 'owner' }); const b = uid();
    db.branches.push({ id: b, org_id: id, name: 'Main branch', address: null, tax_reg_no: null });
    db.warehouses.push({ id: uid(), org_id: id, branch_id: b, name: 'Main store' }); return id; },
  get_entitlements: a => { const sub = db.subs && db.subs[a.p_org]; const row = PLANS.find(x => x.code === (sub ? sub.plan : 'free')); const l = db.limit === undefined || sub ? row.limits.invoices_per_month : db.limit;
    return { plan_code: row.code, plan_name: row.name, placeholder: true, limits: { ...row.limits, invoices_per_month: l === undefined ? null : l }, features: { offline: true },
    usage: { invoices: db.documents.filter(d => d.status === 'issued' || d.status === 'paid' || d.status === 'partially_paid').length, period_start: '2026-11-01', period_end: '2026-12-01' } }; },
  get_payment_instructions: a => 'Send the amount by bank transfer, JazzCash or Easypaisa to Account 0000-1234.',
  request_upgrade: a => { const row = PLANS.find(x => x.code === a.p_plan && x.is_public); if (!row || !row.price_monthly_minor) throw new Error('Choose a paid plan');
    const amt = a.p_period === 'annual' ? row.price_annual_minor : row.price_monthly_minor; db.plan_orders.forEach(o => { if (o.org_id === a.p_org && (o.status === 'awaiting_payment' || o.status === 'submitted')) o.status = 'cancelled'; });
    const o = { id: uid(), org_id: a.p_org, plan_code: a.p_plan, period: a.p_period, amount_minor: amt, status: 'awaiting_payment', reference: null, created_at: new Date().toISOString() }; db.plan_orders.push(o); return o.id; },
  submit_payment_reference: a => { const o = db.plan_orders.find(x => x.id === a.p_order); if ((a.p_reference || '').trim().length < 4) throw new Error('Enter the payment reference or transaction ID'); o.reference = a.p_reference.trim(); o.status = 'submitted'; return null; },
  admin_list_orders: a => { if (!db.is_admin) throw new Error('Not allowed'); return db.plan_orders.filter(o => o.status === 'awaiting_payment' || o.status === 'submitted').map(o => ({ r_id: o.id, r_org_id: o.org_id, r_org_name: db.organizations.find(x => x.id === o.org_id).name, r_plan: o.plan_code, r_period: o.period, r_amount: o.amount_minor, r_status: o.status, r_reference: o.reference, r_created: o.created_at })); },
  admin_confirm_order: a => { if (!db.is_admin) throw new Error('Not allowed'); if ((a.p_reason || '').trim().length < 3) throw new Error('A reason is required'); const o = db.plan_orders.find(x => x.id === a.p_order); if (!['awaiting_payment', 'submitted'].includes(o.status)) throw new Error('This order is already decided');
    o.status = 'paid'; db.subs = db.subs || {}; db.subs[o.org_id] = { plan: o.plan_code, status: 'active' }; (db.audit = db.audit || []).unshift({ r_at: new Date().toISOString(), r_org_id: o.org_id, r_action: 'confirm_payment', r_detail: {}, r_reason: a.p_reason }); return null; },
  admin_reject_order: a => { if (!db.is_admin) throw new Error('Not allowed'); if ((a.p_reason || '').trim().length < 3) throw new Error('A reason is required'); const o = db.plan_orders.find(x => x.id === a.p_order); o.status = 'rejected'; return null; },
  am_i_platform_admin: a => !!db.is_admin,
  admin_list_orgs: a => { if (!db.is_admin) throw new Error('Not allowed'); return db.organizations.map(o => ({ r_org_id: o.id, r_name: o.name, r_status: o.status || 'active', r_plan: (db.subs && db.subs[o.id] && db.subs[o.id].plan) || 'free', r_sub_status: (db.subs && db.subs[o.id] && db.subs[o.id].status) || null,
    r_invoices: db.documents.filter(d => d.org_id === o.id && d.status === 'issued').length, r_users: 1, r_devices: db.devices.filter(d => d.org_id === o.id).length, r_created: new Date().toISOString() })); },
  admin_set_plan: a => { if (!db.is_admin) throw new Error('Not allowed'); if ((a.p_reason || '').trim().length < 3) throw new Error('A reason is required'); db.subs = db.subs || {}; db.subs[a.p_org] = { plan: a.p_plan, status: a.p_status };
    (db.audit = db.audit || []).unshift({ r_at: new Date().toISOString(), r_org_id: a.p_org, r_action: 'set_plan', r_detail: {}, r_reason: a.p_reason }); return null; },
  admin_set_org_status: a => { if (!db.is_admin) throw new Error('Not allowed'); if ((a.p_reason || '').trim().length < 3) throw new Error('A reason is required'); db.organizations.find(o => o.id === a.p_org).status = a.p_status;
    (db.audit = db.audit || []).unshift({ r_at: new Date().toISOString(), r_org_id: a.p_org, r_action: a.p_status === 'suspended' ? 'suspend' : 'reactivate', r_detail: {}, r_reason: a.p_reason }); return null; },
  admin_audit: a => db.audit || [],
  update_org_settings: a => { const o = db.organizations.find(x => x.id === a.p_org); o.settings = { ...(o.settings || {}), ...a.p_settings }; return null; },
  rename_organization: a => { db.organizations.find(o => o.id === a.p_org).name = a.p_name; return null; },
  issue_document: a => { const d = db.documents.find(x => x.id === a.p_doc); if (d.status !== 'draft') throw new Error('Only draft documents can be issued');
    if ((db.organizations.find(o => o.id === d.org_id) || {}).status === 'suspended') throw new Error('Account suspended. You can still view, print and export your data. Contact support to reactivate.');
    if (db.limit !== undefined && db.documents.filter(x => x.status === 'issued').length >= db.limit) throw new Error('Plan limit reached: ' + db.limit + ' invoices per month. Upgrade your plan to keep issuing.');
    d.doc_no = (d.doc_type === 'purchase_invoice' ? 'PI-' : d.doc_type === 'sales_return' ? 'SR-' : 'INV-') + String(db.documents.filter(x => x.doc_no).length + 1).padStart(5, '0'); d.status = 'issued'; d.issue_date = '2026-11-25';
    if (d.doc_type === 'purchase_invoice' || d.doc_type === 'sales_return') for (const l of db.document_lines.filter(x => x.doc_id === d.id)) { if (!l.product_id) continue;
      const ex = db.stock_levels.find(r => r.product_id === l.product_id && r.batch_id === (l.batch_id || null)); if (ex) ex.qty += Number(l.qty); else db.stock_levels.push({ org_id: d.org_id, warehouse_id: l.warehouse_id, product_id: l.product_id, batch_id: l.batch_id || null, qty: Number(l.qty), reserved: 0 });
      db.stock_movements.push({ id: uid(), org_id: d.org_id, warehouse_id: l.warehouse_id, product_id: l.product_id, batch_id: l.batch_id || null, qty_delta: Number(l.qty), reason: d.doc_type === 'sales_return' ? 'return_in' : 'purchase', created_at: new Date().toISOString() }); }
    return d.doc_no; },
  receive_stock: a => { const p = db.products.find(x => x.id === a.p_product); if (p.track_batches && !a.p_batch_no) throw new Error('Batch number is required for batch-tracked product');
    const wh = db.warehouses.find(w => w.org_id === a.p_org); let b = null;
    if (a.p_batch_no) { b = db.batches.find(x => x.product_id === p.id && x.batch_no === a.p_batch_no);
      if (!b) { b = { id: uid(), org_id: a.p_org, product_id: p.id, batch_no: a.p_batch_no, expiry_date: a.p_expiry, cost: Number(a.p_cost || 0) }; db.batches.push(b); } }
    const ex = db.stock_levels.find(r => r.product_id === p.id && r.batch_id === (b ? b.id : null));
    if (ex) ex.qty += Number(a.p_qty); else db.stock_levels.push({ org_id: a.p_org, warehouse_id: wh.id, product_id: p.id, batch_id: b ? b.id : null, qty: Number(a.p_qty), reserved: 0 });
    db.stock_movements.push({ id: uid(), org_id: a.p_org, warehouse_id: wh.id, product_id: p.id, batch_id: b ? b.id : null, qty_delta: Number(a.p_qty), reason: a.p_reason || 'opening', created_at: new Date().toISOString() }); return null; },
  create_sales_return: a => { const o = db.documents.find(x => x.id === a.p_original && x.org_id === a.p_org); if (!o) throw new Error('Invoice not found in this organization');
    if (!['sales_invoice', 'tax_invoice', 'export_invoice', 'pos_receipt'].includes(o.doc_type)) throw new Error('Only a sales invoice can be returned');
    if (!Array.isArray(a.p_items) || a.p_items.length === 0) throw new Error('Choose at least one line to return');
    const rid = uid(); const lines = []; let total = 0;
    for (const it of a.p_items) { const q = Number(it.qty); if (!(q > 0)) throw new Error('Return quantity must be positive'); const l = db.document_lines.find(x => x.id === it.line_id && x.doc_id === o.id); if (!l) throw new Error('Line does not belong to this invoice');
      const already = db.document_lines.filter(x => x.attrs && x.attrs.orig_line === l.id && db.documents.find(d => d.id === x.doc_id && d.related_doc_id === o.id && d.status !== 'cancelled')).reduce((s, x) => s + Number(x.qty), 0);
      if (q > Number(l.qty) - already) throw new Error('Line ' + l.line_no + ': cannot return ' + q + ' (sold ' + Number(l.qty) + ', already returned ' + already + ')');
      const t = Math.round(q * Number(l.unit_price) * (1 + Number(l.tax_rate || 0) / 100) * 100) / 100; total += t;
      lines.push({ id: uid(), doc_id: rid, org_id: a.p_org, line_no: lines.length + 1, product_id: l.product_id, description: l.description, qty: q, unit_price: l.unit_price, tax_rate: l.tax_rate, tax_amt: Math.round(q * Number(l.unit_price) * Number(l.tax_rate || 0)) / 100, discount_amt: 0, line_total: t, warehouse_id: l.warehouse_id, batch_id: l.batch_id || null, attrs: { orig_line: l.id } }); }
    db.documents.push({ id: rid, org_id: a.p_org, doc_type: 'sales_return', status: 'draft', party_id: o.party_id, related_doc_id: o.id, currency: o.currency || 'PKR', grand_total: total }); db.document_lines.push(...lines); return rid; },
  ensure_batch: a => { const p = db.products.find(x => x.id === a.p_product && x.org_id === a.p_org); if (!p) throw new Error('Product not found in this organization'); if (!p.track_batches) throw new Error('This product does not track batches');
    const bn = (a.p_batch_no || '').trim(); if (!bn) throw new Error('Batch number is required for batch-tracked product'); if (p.track_expiry && !a.p_expiry) throw new Error('Expiry date is required for this product');
    let b = db.batches.find(x => x.product_id === p.id && x.batch_no === bn); if (b) { if ((b.expiry_date || null) !== (a.p_expiry || null)) throw new Error('Batch ' + bn + ' already exists with a different expiry date'); return b.id; }
    b = { id: uid(), org_id: a.p_org, product_id: p.id, batch_no: bn, expiry_date: a.p_expiry || null, cost: Number(a.p_cost || 0) }; db.batches.push(b); return b.id; },
  remove_stock: a => { const p = db.products.find(x => x.id === a.p_product); if (!p) throw new Error('Product not found in this organization'); if (!(Number(a.p_qty) > 0)) throw new Error('Quantity must be positive');
    if (!['damage', 'adjustment'].includes(a.p_reason)) throw new Error('Invalid reason'); if (p.track_batches && !a.p_batch) throw new Error('Choose the batch to remove stock from');
    const row = db.stock_levels.find(r => r.product_id === a.p_product && r.batch_id === (a.p_batch || null)); const have = row ? row.qty : 0;
    if (have < Number(a.p_qty)) throw new Error('Only ' + have + ' in stock; cannot remove ' + a.p_qty); row.qty -= Number(a.p_qty);
    db.stock_movements.push({ id: uid(), org_id: a.p_org, warehouse_id: a.p_warehouse, product_id: a.p_product, batch_id: a.p_batch || null, qty_delta: -Number(a.p_qty), reason: a.p_reason, created_at: new Date().toISOString() }); return null; },
  register_device: a => { const n = db.devices.filter(d => d.org_id === a.p_org).length + 1; db.devices.push({ org_id: a.p_org, code: 'D' + n }); return 'D' + n; },
  sync_offline_document: a => {
    const ex = db.documents.find(d => d.client_uuid === a.p_client_uuid); if (ex) return { status: ex.status === 'draft' ? 'conflict' : 'duplicate', doc_id: ex.id, doc_no: ex.doc_no };
    if (!db.devices.some(d => d.org_id === a.p_org && d.code === a.p_device_code)) throw new Error('Unknown device');
    if (!new RegExp('^INV-' + a.p_device_code + '-[0-9]{5,}$').test(a.p_doc.doc_no)) throw new Error('Document number does not belong to this device');
    const id = uid(); const doc = { id, org_id: a.p_org, party_id: a.p_doc.party_id || null, doc_type: 'sales_invoice', status: 'draft', doc_no: a.p_doc.doc_no, client_uuid: a.p_client_uuid, grand_total: Number(a.p_doc.grand_total), amount_paid: 0, currency: 'PKR', issue_date: a.p_doc.issue_date, created_at: new Date().toISOString() };
    db.documents.push(doc); a.p_doc.lines.forEach((l, i) => db.document_lines.push({ doc_id: id, line_no: i + 1, ...l, qty: Number(l.qty) }));
    const today = new Date().toLocaleDateString('en-CA');
    for (const l of a.p_doc.lines) { if (!l.product_id || !l.warehouse_id) continue;
      const row = db.stock_levels.find(r => r.product_id === l.product_id && r.batch_id === (l.batch_id || null)); const b = l.batch_id ? db.batches.find(x => x.id === l.batch_id) : null;
      const reason = !row || row.qty < Number(l.qty) ? 'Insufficient stock for one or more lines' : (b && b.expiry_date && b.expiry_date < today ? 'Batch ' + b.batch_no + ' is expired and cannot be sold' : null);
      if (reason) { db.sync_conflicts.push({ doc_id: id, doc_no: doc.doc_no, reason }); return { status: 'conflict', doc_id: id, doc_no: doc.doc_no, reason }; } }
    for (const l of a.p_doc.lines) { if (!l.product_id || !l.warehouse_id) continue; db.stock_levels.find(r => r.product_id === l.product_id && r.batch_id === (l.batch_id || null)).qty -= Number(l.qty); db.stock_movements.push({ id: uid(), org_id: a.p_org, warehouse_id: l.warehouse_id, product_id: l.product_id, batch_id: l.batch_id || null, qty_delta: -Number(l.qty), reason: 'sale', created_at: new Date().toISOString() }); }
    if (db.limit !== undefined && db.documents.filter(x => x.status === 'issued').length >= db.limit) doc.over_plan_limit = true;
    doc.status = 'issued'; return { status: 'issued', doc_id: id, doc_no: doc.doc_no }; },
  record_payment: a => { const al = a.p_allocations[0]; const d = db.documents.find(x => x.id === al.doc_id); const amt = Number(al.amount);
    if (d.amount_paid + amt > d.grand_total) throw new Error('Allocation exceeds outstanding on ' + d.doc_no);
    d.amount_paid += amt; d.status = d.amount_paid >= d.grand_total ? 'paid' : 'partially_paid'; const id = uid(); db.payments.push({ id, ...a, org_id: a.p_org, party_id: a.p_party ?? null, method: a.p_method, amount: Number(a.p_amount), direction: a.p_direction, reference: a.p_reference ?? null, paid_at: new Date().toISOString(), client_uuid: a.p_client_uuid ?? null }); return id; },
  cancel_document: a => { const d = db.documents.find(x => x.id === a.p_doc); d.status = 'cancelled'; d.cancel_reason = a.p_reason; return null; },
};
export const createClient = () => ({
  from: t => new Q(t),
  rpc: async (n, a) => { if (!navigator.onLine) return NETERR(); db.calls.push({ rpc: n, args: a }); try { const d = rpcs[n](a); save(); return { data: d, error: null }; } catch (e) { save(); return { data: null, error: { message: e.message } }; } },
  auth: {
    getSession: async () => ({ data: { session } }),
    onAuthStateChange: cb => { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
    signInWithPassword: async ({ email, password }) => { if (password !== 'secret1') return { error: { message: 'Invalid login credentials' } }; setSession({ user: { id: 'u1', email } }); return { error: null, data: {} }; },
    signUp: async () => ({ error: null, data: { session: null } }),
    signOut: async () => { setSession(null); },
  },
});
