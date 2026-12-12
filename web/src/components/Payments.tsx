import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { formatMinor } from '../lib/calc.ts';
import { recordPayment } from '../lib/api.ts';
import { SALES_TYPES, PURCHASE_TYPES, paymentDirection, validatePayment } from '../lib/payments.ts';

interface Row { id: string; doc_no: string | null; doc_type: string; status: string; grand_total: number; amount_paid: number; currency: string; party_id: string | null; parties: { name: string } | null; }
const minor = (n: unknown) => Math.round(Number(n) * 100);

export default function Payments({ orgId }: { orgId: string }) {
  const [rows, setRows] = useState<Row[]>([]); const [open, setOpen] = useState<string | null>(null);
  const [amount, setAmount] = useState(''); const [method, setMethod] = useState('cash');
  const [attempt, setAttempt] = useState(() => crypto.randomUUID()); // reused on retry => no double posting
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('documents')
      .select('id,doc_no,doc_type,status,grand_total,amount_paid,currency,party_id,parties(name)')
      .eq('org_id', orgId).in('doc_type', [...SALES_TYPES, ...PURCHASE_TYPES])
      .in('status', ['issued', 'sent', 'partially_paid', 'overdue']).order('issue_date', { ascending: true });
    if (error) setMsg(error.message);
    setRows(((data as unknown as Row[]) ?? []).filter(r => minor(r.grand_total) - minor(r.amount_paid) > 0));
  }, [orgId]);
  useEffect(() => { load(); }, [load]);

  async function pay(r: Row) {
    const bal = minor(r.grand_total) - minor(r.amount_paid);
    const v = validatePayment(amount, bal);
    if (!v.ok) return setMsg(v.error);
    setBusy(true); setMsg('');
    try {
      await recordPayment({ orgId, partyId: r.party_id, docId: r.id, amount, method, direction: paymentDirection(r.doc_type), clientUuid: attempt });
      setOpen(null); setAmount(''); setAttempt(crypto.randomUUID()); await load();
    } catch (e) { setMsg((e as Error).message); }   // attempt id kept so a retry cannot double-post
    setBusy(false);
  }

  const owedToUs = rows.filter(r => paymentDirection(r.doc_type) === 'in').reduce((a, r) => a + minor(r.grand_total) - minor(r.amount_paid), 0);
  const weOwe = rows.filter(r => paymentDirection(r.doc_type) === 'out').reduce((a, r) => a + minor(r.grand_total) - minor(r.amount_paid), 0);

  return (
    <div className="wrap"><h1>Payments</h1>
      <div className="line"><div className="sub">Receivable (customers owe you)</div><div className="big">{formatMinor(owedToUs)}</div>
        <div className="sub" style={{ marginTop: 6 }}>Payable (you owe suppliers)</div><div className="big">{formatMinor(weOwe)}</div></div>
      {msg && <p className="err">{msg}</p>}
      {rows.length === 0 && <p className="sub">Nothing outstanding.</p>}
      {rows.map(r => {
        const bal = minor(r.grand_total) - minor(r.amount_paid);
        return (
          <div className="line" key={r.id}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{r.doc_no}</b><b>{formatMinor(bal, r.currency)}</b></div>
            <div className="sub">{r.parties?.name ?? 'No party'} · {r.doc_type.replace(/_/g, ' ')} · total {formatMinor(minor(r.grand_total), r.currency)}</div>
            {open !== r.id
              ? <button style={{ marginTop: 8 }} onClick={() => { setOpen(r.id); setAmount((bal / 100).toFixed(2)); setMsg(''); }}>{paymentDirection(r.doc_type) === 'in' ? 'Receive payment' : 'Pay supplier'}</button>
              : <div style={{ marginTop: 8 }}>
                  <div className="grid">
                    <div><label>Amount</label><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></div>
                    <div><label>Method</label><select value={method} onChange={e => setMethod(e.target.value)} style={{ width: '100%', minHeight: 44 }}>
                      <option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="card">Card</option><option value="wallet">Mobile wallet</option></select></div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button className="primary" disabled={busy} onClick={() => pay(r)}>Confirm</button>
                    <button onClick={() => setOpen(null)}>Cancel</button></div>
                </div>}
          </div>);
      })}
    </div>
  );
}
