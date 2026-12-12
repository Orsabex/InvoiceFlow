import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { getEntitlements, requestUpgrade, submitPaymentReference, getPaymentInstructions } from '../lib/api.ts';
import { loadCache, saveCache, outbox } from '../lib/offline.ts';
import { quotaStatus, type Entitlements } from '../lib/entitlements.ts';
import { formatPlanPrice, perWorkingDay } from '../lib/plans.ts';
import { orderRef, parseOrder, canOfferUpgrade, isOpen, validateReference, type PlanOrder, type Period } from '../lib/billing.ts';

interface PlanRow { code: string; name: string; rank: number; limits: Record<string, number | null>; features: Record<string, boolean>; price_monthly_minor: number | null; price_annual_minor: number | null; tagline: string | null; is_public: boolean; is_placeholder: boolean; }
const LABELS: Record<string, string> = { invoices_per_month: 'invoices / month', users: 'users', warehouses: 'warehouses', devices: 'devices' };
const lim = (v: number | null | undefined) => (v === null || v === undefined ? 'Unlimited' : String(v));
const pkr = (m: number) => `PKR ${new Intl.NumberFormat('en-PK', { maximumFractionDigits: 0 }).format(m / 100)}`;

export default function PlanCard({ orgId }: { orgId: string }) {
  const [ent, setEnt] = useState<Entitlements | null>(loadCache(orgId)?.ent ?? null);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [order, setOrder] = useState<PlanOrder | null>(null); const [instr, setInstr] = useState('');
  const [target, setTarget] = useState<string | null>(null); const [period, setPeriod] = useState<Period>('monthly');
  const [ref, setRef] = useState(''); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  const loadOrder = useCallback(async () => {
    const { data } = await supabase.from('plan_orders').select('id,plan_code,period,amount_minor,status,reference').eq('org_id', orgId).in('status', ['awaiting_payment', 'submitted']).order('created_at', { ascending: false }).limit(1);
    setOrder(parseOrder((data as unknown[] | null)?.[0] ?? null));
  }, [orgId]);
  useEffect(() => {
    (async () => {
      try { const e = await getEntitlements(orgId); setEnt(e); const c = loadCache(orgId); if (c) saveCache(orgId, { ...c, ent: e }); } catch { /* offline: show cached */ }
      const { data } = await supabase.from('plans').select('code,name,rank,limits,features,price_monthly_minor,price_annual_minor,tagline,is_public,is_placeholder').order('rank');
      setPlans((data as PlanRow[] | null) ?? []); await loadOrder();
      try { setInstr(await getPaymentInstructions()); } catch { /* offline */ }
    })();
  }, [orgId, loadCache, loadOrder]);

  const q = quotaStatus(ent, outbox.pendingCount());
  const curRank = plans.find(p => p.code === ent?.planCode)?.rank ?? 1;
  const doRequest = async (p: PlanRow) => {
    setMsg(null);
    try { await requestUpgrade(orgId, p.code, period); setTarget(null); await loadOrder(); setMsg({ ok: true, t: 'Order created. Pay using the instructions below, then enter your payment reference.' }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const doSubmit = async () => {
    if (!order) return; const v = validateReference(ref); if (!v.ok) return setMsg({ ok: false, t: v.error });
    try { await submitPaymentReference(order.id, v.ref); setRef(''); await loadOrder(); setMsg({ ok: true, t: 'Reference sent. We will confirm your payment and activate the plan.' }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };

  return (
    <div className="line"><b>Plan</b>
      {ent ? (<>
        <div>{ent.planName} · invoices this month: {q.used} of {q.limit ?? 'unlimited'}</div>
        {q.level === 'over' && <div className="err">Limit reached. Issued invoices are never cancelled; new ones need an upgrade or next month.</div>}
        {ent.placeholder && <div className="sub">Plan limits and prices are proposals, not final.</div>}
      </>) : <div className="sub">Plan not loaded yet (connect once).</div>}
      <div className="sub" style={{ marginTop: 6 }}>Offline billing, printing and exporting stay available on every plan.</div>
      {msg && <p className={msg.ok ? 'sub' : 'err'}>{msg.t}</p>}
      {isOpen(order) && order && (
        <div className="line" style={{ marginTop: 8, borderColor: 'var(--brand)' }}>
          <b>Order {orderRef(order.id)}</b> · {plans.find(p => p.code === order.planCode)?.name ?? order.planCode} ({order.period}) · {pkr(order.amountMinor)} · {order.status === 'submitted' ? 'waiting for confirmation' : 'waiting for your payment'}
          <div className="sub" style={{ whiteSpace: 'pre-wrap' }}>{instr}</div>
          <div className="sub">Write {orderRef(order.id)} as the payment note.</div>
          {order.status === 'awaiting_payment' || order.status === 'submitted' ? (<>
            <label style={{ marginTop: 8 }}>Payment reference / transaction ID</label>
            <input value={ref} onChange={e => setRef(e.target.value)} placeholder={order.reference ?? ''} />
            <button style={{ marginTop: 8 }} onClick={doSubmit}>{order.status === 'submitted' ? 'Update reference' : 'Submit payment reference'}</button>
          </>) : null}
        </div>
      )}
      {plans.filter(p => p.is_public || p.code === ent?.planCode).map(p => (
        <div key={p.code} className="line" style={{ marginTop: 8, borderColor: ent?.planCode === p.code ? 'var(--brand)' : 'var(--line)' }}>
          <b>{p.name}</b> <span className="sub">{formatPlanPrice({ monthlyMinor: p.price_monthly_minor, annualMinor: p.price_annual_minor })}</span>
          {p.tagline && <div className="sub">{p.tagline}</div>}
          <div className="sub">{Object.entries(LABELS).map(([k, label]) => `${lim(p.limits[k])} ${label}`).join(' · ')}{perWorkingDay(p.limits.invoices_per_month) ? ` (about ${perWorkingDay(p.limits.invoices_per_month)} invoices per working day)` : ''}</div>
          <div className="sub">{Object.entries(p.features).filter(([, v]) => v).map(([k]) => k.replace(/_/g, ' ')).join(', ')}</div>
          {canOfferUpgrade(curRank, p.rank, p.price_monthly_minor) && (target !== p.code
            ? <button style={{ marginTop: 6 }} onClick={() => { setTarget(p.code); setMsg(null); }}>{ent?.planCode === p.code ? `Renew ${p.name}` : `Upgrade to ${p.name}`}</button>
            : <div style={{ marginTop: 6 }}>
                <label>Billing</label>
                <select value={period} onChange={e => setPeriod(e.target.value as Period)} style={{ width: '100%', minHeight: 44 }}>
                  <option value="monthly">Monthly · {pkr(p.price_monthly_minor ?? 0)}</option>
                  {p.price_annual_minor ? <option value="annual">Annual · {pkr(p.price_annual_minor)}</option> : null}
                </select>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button className="primary" onClick={() => doRequest(p)}>Create order</button><button onClick={() => setTarget(null)}>Cancel</button></div>
              </div>)}
        </div>
      ))}
    </div>
  );
}
