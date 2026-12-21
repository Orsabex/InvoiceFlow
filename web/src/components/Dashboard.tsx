import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { formatMinor } from '../lib/calc.ts';
import { buildDashboard, type DDoc, type DLevel, type Dashboard as Dash } from '../lib/dashboard.ts';

const SALES = ['sales_invoice', 'tax_invoice', 'export_invoice', 'pos_receipt', 'sales_return'];
const OWED = ['sales_invoice', 'tax_invoice', 'export_invoice', 'debit_note'];
const minor = (n: unknown) => Math.round(Number(n) * 100);
const COLS = 'id,doc_type,status,issue_date,grand_total,amount_paid';
interface Row { id: string; doc_type: string; status: string; issue_date: string | null; grand_total: number; amount_paid: number; }

/** Home: sales today and this month, what customers owe, and stock that is expired or about to expire. Needs a connection. */
export default function Dashboard({ orgId }: { orgId: string }) {
  const [d, setD] = useState<Dash | null>(null); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true); setMsg('');
    try {
      const today = new Date().toLocaleDateString('en-CA'); const monthStart = today.slice(0, 8) + '01';
      const [a, b, s] = await Promise.all([
        supabase.from('documents').select(COLS).eq('org_id', orgId).in('doc_type', SALES).gte('issue_date', monthStart).limit(5000),
        supabase.from('documents').select(COLS).eq('org_id', orgId).in('doc_type', OWED).in('status', ['issued', 'sent', 'partially_paid', 'overdue']).limit(5000),
        supabase.from('stock_levels').select('qty,products(name),batches(batch_no,expiry_date)').eq('org_id', orgId).limit(5000)]);
      if (a.error) throw new Error(a.error.message); if (b.error) throw new Error(b.error.message); if (s.error) throw new Error(s.error.message);
      const byId = new Map<string, Row>(); for (const r of [...((a.data as Row[] | null) ?? []), ...((b.data as Row[] | null) ?? [])]) byId.set(r.id, r);
      const docs: DDoc[] = [...byId.values()].map(r => ({ docType: r.doc_type, status: r.status, issueDate: r.issue_date, grandMinor: minor(r.grand_total), paidMinor: minor(r.amount_paid) }));
      const levels: DLevel[] = ((s.data as unknown as { qty: number; products: { name: string } | null; batches: { batch_no: string; expiry_date: string | null } | null }[] | null) ?? [])
        .map(x => ({ qty: Number(x.qty), product: x.products?.name ?? '', batchNo: x.batches?.batch_no ?? '', expiry: x.batches?.expiry_date ?? null }));
      setD(buildDashboard(docs, levels, today));
    } catch (e) { const m = (e as Error).message; setMsg(/fetch|network/i.test(m) ? 'You are offline. The home numbers need a connection.' : m); }
    setBusy(false);
  }, [orgId]);
  useEffect(() => { void load(); }, [load]);
  const list = (title: string, items: DLevel[], red: boolean) => (
    <div className="line"><b style={red ? { color: 'var(--err, #b91c1c)' } : undefined}>{title}: {items.length}</b>
      {items.slice(0, 5).map((l, i) => <div key={i} className="sub">{l.product} · batch {l.batchNo} · {l.expiry} · {l.qty} left</div>)}
      {items.length > 5 && <div className="sub">and {items.length - 5} more (see Reports, Stock and expiry)</div>}</div>);
  return (
    <div className="wrap"><h1>Home</h1>
      {msg && <p className="err">{msg}</p>}
      {d && (<>
        <div className="line"><div className="sub">Sales today</div><div style={{ fontSize: 26, fontWeight: 800 }}>{formatMinor(d.todayMinor)}</div><div className="sub">{d.todayCount} invoice(s)</div></div>
        <div className="line"><div className="sub">Sales this month</div><div style={{ fontSize: 22, fontWeight: 700 }}>{formatMinor(d.monthMinor)}</div><div className="sub">{d.monthCount} invoice(s), returns taken off</div></div>
        <div className="line"><div className="sub">Customers still owe you</div><div style={{ fontSize: 22, fontWeight: 700 }}>{formatMinor(d.receivableMinor)}</div><div className="sub">{d.owingCustomers} open invoice(s)</div></div>
        {list('Expired stock', d.expired, true)}{list('Expiring in 60 days', d.expiringSoon, false)}
      </>)}
      <button style={{ marginTop: 10 }} disabled={busy} onClick={load}>{busy ? 'Refreshing...' : 'Refresh'}</button>
    </div>
  );
}
