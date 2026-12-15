import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { receiveStock, removeStock } from '../lib/api.ts';

interface Lvl { qty: number; product_id: string; batch_id: string | null; warehouse_id: string; products: { name: string; sku: string } | null; batches: { batch_no: string; expiry_date: string | null } | null; }
interface Prod { id: string; name: string; track_batches: boolean; track_expiry: boolean; }

export default function Stock({ orgId }: { orgId: string }) {
  const [levels, setLevels] = useState<Lvl[]>([]); const [prods, setProds] = useState<Prod[]>([]);
  const [wh, setWh] = useState<string | null>(null); const [msg, setMsg] = useState('');
  const [rm, setRm] = useState<{ key: string; qty: string; reason: 'damage' | 'adjustment' } | null>(null);
  const [f, setF] = useState({ productId: '', qty: '', batchNo: '', expiry: '', cost: '', mrp: '' });
  const load = useCallback(async () => {
    const [l, p, w] = await Promise.all([
      supabase.from('stock_levels').select('qty,product_id,batch_id,warehouse_id,products(name,sku),batches(batch_no,expiry_date)').eq('org_id', orgId),
      supabase.from('products').select('id,name,track_batches,track_expiry').eq('org_id', orgId).eq('kind', 'goods').order('name'),
      supabase.from('warehouses').select('id').eq('org_id', orgId).limit(1),
    ]);
    setLevels(((l.data as unknown as Lvl[]) ?? []).sort((a, b) => (a.batches?.expiry_date ?? '9').localeCompare(b.batches?.expiry_date ?? '9')));
    setProds((p.data as Prod[]) ?? []); setWh((w.data as { id: string }[] | null)?.[0]?.id ?? null);
  }, [orgId]);
  useEffect(() => { load(); }, [load]);
  const sel = prods.find(p => p.id === f.productId);
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);

  async function add() {
    if (!wh) return; setMsg('');
    try { await receiveStock({ orgId, warehouseId: wh, ...f }); setF({ productId: '', qty: '', batchNo: '', expiry: '', cost: '', mrp: '' }); setMsg('Stock received'); await load(); }
    catch (e) { setMsg((e as Error).message); }
  }
  async function remove(l: Lvl) {
    if (!rm) return; setMsg('');
    try { await removeStock({ orgId, warehouseId: l.warehouse_id, productId: l.product_id, batchId: l.batch_id, qty: rm.qty, reason: rm.reason }); setRm(null); setMsg('Stock removed'); await load(); }
    catch (e) { setMsg((e as Error).message); }
  }
  return (
    <div className="wrap"><h1>Stock</h1>
      <div className="line"><label>Receive stock</label>
        <select value={f.productId} onChange={e => setF(s => ({ ...s, productId: e.target.value }))} style={{ width: '100%', minHeight: 44 }}>
          <option value="">Select product</option>{prods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div className="grid" style={{ marginTop: 8 }}>
          <div><label>Qty</label><input inputMode="decimal" value={f.qty} onChange={e => setF(s => ({ ...s, qty: e.target.value }))} /></div>
          {sel?.track_batches && <div><label>Batch no</label><input value={f.batchNo} onChange={e => setF(s => ({ ...s, batchNo: e.target.value }))} /></div>}
          {sel?.track_expiry && <div><label>Expiry</label><input type="date" value={f.expiry} onChange={e => setF(s => ({ ...s, expiry: e.target.value }))} /></div>}
          <div><label>Cost</label><input inputMode="decimal" value={f.cost} onChange={e => setF(s => ({ ...s, cost: e.target.value }))} /></div>
          {sel?.track_batches && <div><label>MRP</label><input inputMode="decimal" value={f.mrp} onChange={e => setF(s => ({ ...s, mrp: e.target.value }))} /></div>}
        </div>
        <button className="primary" style={{ marginTop: 10 }} disabled={!f.productId || !f.qty || !wh} onClick={add}>Receive</button>
        {msg && <p className={/^Stock (received|removed)$/.test(msg) ? 'sub' : 'err'}>{msg}</p>}
      </div>
      {levels.map((l) => {
        const key = `${l.product_id}:${l.batch_id ?? ''}`; const open = rm?.key === key;
        const exp = l.batches?.expiry_date ?? null;
        const tag = exp && exp < today ? 'EXPIRED' : exp && exp < soon ? 'Near expiry' : '';
        return <div className="line" key={key}><b>{l.products?.name}</b> <span className="sub">{l.batches ? `batch ${l.batches.batch_no}` : ''}{exp ? ` · exp ${exp}` : ''}</span>
          <div>{Number(l.qty)} {tag && <span className="err">{tag}</span>}</div>
          {!open && Number(l.qty) > 0 && <button style={{ minHeight: 32, marginTop: 6 }} onClick={() => { setRm({ key, qty: '', reason: 'damage' }); setMsg(''); }}>Remove stock</button>}
          {open && rm && (<div style={{ marginTop: 8 }}>
            <div className="grid">
              <div><label>Qty to remove</label><input inputMode="decimal" value={rm.qty} onChange={e => setRm({ ...rm, qty: e.target.value })} /></div>
              <div><label>Reason</label><select value={rm.reason} onChange={e => setRm({ ...rm, reason: e.target.value as 'damage' | 'adjustment' })} style={{ width: '100%', minHeight: 44 }}><option value="damage">Damaged / expired</option><option value="adjustment">Count correction</option></select></div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button className="primary" disabled={!rm.qty} onClick={() => remove(l)}>Confirm removal</button><button onClick={() => setRm(null)}>Cancel</button></div>
          </div>)}
        </div>;
      })}
      {levels.length === 0 && <p className="sub">No stock yet.</p>}
    </div>
  );
}
