import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { adminListOrgs, adminSetPlan, adminSetOrgStatus, adminAudit, adminListOrders, adminDecideOrder } from '../lib/api.ts';
import { orderRef } from '../lib/billing.ts';
import { validateAdminReason, SUB_STATUSES, type AdminOrg } from '../lib/admin.ts';

/** Platform-owner view. Shows account summaries only (no invoices, customers, stock or ledger) and logs every action with a reason. */
export default function AdminPanel() {
  const [orgs, setOrgs] = useState<AdminOrg[]>([]); const [plans, setPlans] = useState<{ code: string; name: string }[]>([]);
  const [audit, setAudit] = useState<{ at: string; action: string; reason: string }[]>([]);
  const [pick, setPick] = useState<Record<string, { plan: string; status: string }>>({}); const [reason, setReason] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [offline, setOffline] = useState(false);
  const [orders, setOrders] = useState<Awaited<ReturnType<typeof adminListOrders>>>([]); const [oReason, setOReason] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    try {
      setOrgs(await adminListOrgs()); setAudit(await adminAudit()); setOrders(await adminListOrders()); setOffline(false);
      const { data } = await supabase.from('plans').select('code,name').order('rank'); setPlans((data as { code: string; name: string }[]) ?? []);
    } catch (e) { const m = (e as Error).message; if (/fetch/i.test(m)) setOffline(true); else setMsg({ ok: false, t: m }); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (fn: () => Promise<void>, ok: string, org: AdminOrg) => {
    const v = validateAdminReason(reason[org.orgId] ?? ''); if (!v.ok) return setMsg({ ok: false, t: v.error });
    try { await fn(); setMsg({ ok: true, t: ok }); setReason(r => ({ ...r, [org.orgId]: '' })); await load(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <div className="wrap"><h1>Platform admin</h1>
      <p className="sub">Account summaries only. You cannot see any customer's invoices, stock or ledger. Every action needs a reason and is logged.</p>
      {offline && <p className="err">You are offline. The admin panel needs a connection.</p>}
      {msg && <p className={msg.ok ? 'sub' : 'err'}>{msg.t}</p>}
      <h1 style={{ fontSize: 16 }}>Payments to confirm</h1>
      {orders.length === 0 && <p className="sub">No open payment orders.</p>}
      {orders.map(o => (
        <div className="line" key={o.id}>
          <b>{o.orgName}</b> · {o.plan} ({o.period}) · PKR {new Intl.NumberFormat('en-PK').format(o.amountMinor / 100)}
          <div className="sub">Order {orderRef(o.id)} · {o.status === 'submitted' ? `reference: ${o.reference}` : 'no reference yet'}</div>
          <label style={{ marginTop: 6 }}>Reason (kept in the audit log)</label>
          <input value={oReason[o.id] ?? ''} onChange={e => setOReason(r => ({ ...r, [o.id]: e.target.value }))} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="primary" onClick={async () => { const v = validateAdminReason(oReason[o.id] ?? ''); if (!v.ok) return setMsg({ ok: false, t: v.error }); try { await adminDecideOrder(o.id, true, v.reason); setMsg({ ok: true, t: 'Payment confirmed, plan activated' }); await load(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } }}>Confirm payment</button>
            <button onClick={async () => { const v = validateAdminReason(oReason[o.id] ?? ''); if (!v.ok) return setMsg({ ok: false, t: v.error }); try { await adminDecideOrder(o.id, false, v.reason); setMsg({ ok: true, t: 'Order rejected' }); await load(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } }}>Reject</button>
          </div>
        </div>))}
      <h1 style={{ fontSize: 16 }}>Accounts</h1>
      {orgs.map(o => {
        const p = pick[o.orgId] ?? { plan: o.plan, status: o.subStatus ?? 'active' }; const r = reason[o.orgId] ?? '';
        return (
          <div className="line" key={o.orgId}>
            <b>{o.name}</b> <span className={o.status === 'active' ? 'sub' : 'err'}>{o.status}</span>
            <div className="sub">Plan {o.plan}{o.subStatus ? ` (${o.subStatus})` : ''} · {o.invoices} invoices this month · {o.users} users · {o.devices} devices</div>
            <div className="grid" style={{ marginTop: 8 }}>
              <div><label>Plan</label><select value={p.plan} onChange={e => setPick(s => ({ ...s, [o.orgId]: { ...p, plan: e.target.value } }))} style={{ width: '100%', minHeight: 44 }}>
                {plans.map(x => <option key={x.code} value={x.code}>{x.name}</option>)}</select></div>
              <div><label>Subscription</label><select value={p.status} onChange={e => setPick(s => ({ ...s, [o.orgId]: { ...p, status: e.target.value } }))} style={{ width: '100%', minHeight: 44 }}>
                {SUB_STATUSES.map(x => <option key={x} value={x}>{x}</option>)}</select></div>
            </div>
            <label style={{ marginTop: 8 }}>Reason (kept in the audit log)</label>
            <input value={r} onChange={e => setReason(s => ({ ...s, [o.orgId]: e.target.value }))} />
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button className="primary" onClick={() => act(() => adminSetPlan(o.orgId, p.plan, p.status, r), 'Plan updated', o)}>Apply plan</button>
              {o.status === 'active'
                ? <button onClick={() => act(() => adminSetOrgStatus(o.orgId, 'suspended', r), 'Account suspended', o)}>Suspend</button>
                : <button onClick={() => act(() => adminSetOrgStatus(o.orgId, 'active', r), 'Account reactivated', o)}>Reactivate</button>}
            </div>
          </div>);
      })}
      <h1 style={{ fontSize: 16 }}>Audit log</h1>
      {audit.length === 0 && <p className="sub">No admin actions yet.</p>}
      {audit.map((a, i) => <div key={i} className="sub">{a.at.slice(0, 16).replace('T', ' ')} · {a.action} · {a.reason}</div>)}
    </div>
  );
}
