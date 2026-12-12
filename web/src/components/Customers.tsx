import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { formatMinor } from '../lib/calc.ts';
import { dec } from '../lib/api.ts';
import { validateCustomer } from '../lib/customers.ts';
import { outstandingByParty, creditCheck } from '../lib/credit.ts';

interface Row { id: string; name: string; phone: string | null; region: string | null; credit_limit: number; }
const blank = { name: '', phone: '', region: '', creditLimit: '' };

/** Customers with region, phone, credit limit and what they owe. Credit limits can be set only by owner/admin/accountant (also enforced by the database). */
export default function Customers({ orgId, role }: { orgId: string; role: string | null }) {
  const [rows, setRows] = useState<Row[]>([]); const [owed, setOwed] = useState<Map<string, number>>(new Map());
  const [f, setF] = useState(blank); const [editing, setEditing] = useState<string | null>(null); const [msg, setMsg] = useState('');
  const canSetCredit = role === null || ['owner', 'admin', 'accountant'].includes(role);
  const load = useCallback(async () => {
    const [p, d] = await Promise.all([
      supabase.from('parties').select('id,name,phone,region,credit_limit').eq('org_id', orgId).order('name'),
      supabase.from('documents').select('party_id,doc_type,status,grand_total,amount_paid').eq('org_id', orgId).in('status', ['issued', 'sent', 'partially_paid', 'overdue']).limit(5000),
    ]);
    if (p.error) return setMsg(/fetch/i.test(p.error.message) ? 'You are offline. Customers can be edited when online.' : p.error.message);
    setRows((p.data as Row[]) ?? []); setOwed(outstandingByParty((d.data as { party_id: string | null; doc_type: string; status: string; grand_total: number; amount_paid: number }[]) ?? []));
  }, [orgId]);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    setMsg(''); const v = validateCustomer(f); if (!v.ok) return setMsg(v.error);
    const body = { name: v.value.name, phone: v.value.phone, region: v.value.region, ...(canSetCredit ? { credit_limit: dec(v.value.creditLimitMinor) } : {}) };
    const { error } = editing ? await supabase.from('parties').update(body).eq('id', editing) : await supabase.from('parties').insert({ org_id: orgId, ...body });
    if (error) return setMsg(error.message);
    setF(blank); setEditing(null); await load();
  }
  const edit = (r: Row) => { setEditing(r.id); setF({ name: r.name, phone: r.phone ?? '', region: r.region ?? '', creditLimit: Number(r.credit_limit) ? (Number(r.credit_limit)).toFixed(2) : '' }); setMsg(''); };

  return (
    <div className="wrap"><h1>Customers</h1>
      <div className="line">
        <div className="grid">
          <div><label>Name</label><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
          <div><label>Phone</label><input inputMode="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></div>
          <div><label>Region</label><input value={f.region} onChange={e => setF({ ...f, region: e.target.value })} /></div>
          <div><label>Credit limit (0 = none)</label><input inputMode="decimal" value={f.creditLimit} disabled={!canSetCredit} onChange={e => setF({ ...f, creditLimit: e.target.value })} /></div>
        </div>
        {!canSetCredit && <div className="sub">Only an owner, admin or accountant can set credit limits.</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button className="primary" onClick={save} disabled={!f.name.trim()}>{editing ? 'Save changes' : 'Add customer'}</button>
          {editing && <button onClick={() => { setEditing(null); setF(blank); }}>Cancel</button>}
        </div>
        {msg && <p className="err">{msg}</p>}
      </div>
      {rows.length === 0 && <p className="sub">No customers yet.</p>}
      {rows.map(r => {
        const limit = Math.round(Number(r.credit_limit) * 100); const owes = owed.get(r.id) ?? 0; const cc = creditCheck(limit, owes, 0);
        return (
          <div className="line" key={r.id}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{r.name}</b><button style={{ minHeight: 32 }} onClick={() => edit(r)}>Edit</button></div>
            <div className="sub">{[r.region, r.phone].filter(Boolean).join(' · ') || 'No region or phone'}</div>
            <div className={cc.level === 'over' ? 'err' : 'sub'}>Limit {limit > 0 ? formatMinor(limit) : 'none'} · owes {formatMinor(owes)}{cc.level === 'over' ? ' (over limit)' : ''}</div>
          </div>);
      })}
    </div>
  );
}
