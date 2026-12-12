import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { createProduct } from '../lib/api.ts';

interface P { id: string; sku: string; name: string; sale_price: number; track_batches: boolean; }
export default function Products({ orgId }: { orgId: string }) {
  const [list, setList] = useState<P[]>([]); const [msg, setMsg] = useState('');
  const [f, setF] = useState({ sku: '', name: '', salePrice: '', purchasePrice: '', taxRate: '0', trackBatches: false, trackExpiry: false, baseUnit: 'pcs' });
  const load = useCallback(async () => {
    const { data } = await supabase.from('products').select('id,sku,name,sale_price,track_batches').eq('org_id', orgId).order('name');
    setList((data as P[]) ?? []);
  }, [orgId]);
  useEffect(() => { load(); }, [load]);
  const up = (k: string, v: string | boolean) => setF(s => ({ ...s, [k]: v }));
  async function add() {
    setMsg('');
    try { await createProduct({ orgId, ...f }); setF(s => ({ ...s, sku: '', name: '', salePrice: '', purchasePrice: '' })); await load(); }
    catch (e) { setMsg((e as Error).message); }
  }
  return (
    <div className="wrap"><h1>Products</h1>
      <div className="line">
        <div className="grid">
          <div><label>SKU</label><input value={f.sku} onChange={e => up('sku', e.target.value)} /></div>
          <div><label>Name</label><input value={f.name} onChange={e => up('name', e.target.value)} /></div>
          <div><label>Sale price</label><input inputMode="decimal" value={f.salePrice} onChange={e => up('salePrice', e.target.value)} /></div>
          <div><label>Purchase price</label><input inputMode="decimal" value={f.purchasePrice} onChange={e => up('purchasePrice', e.target.value)} /></div>
          <div><label>Tax %</label><input inputMode="decimal" value={f.taxRate} onChange={e => up('taxRate', e.target.value)} /></div>
          <div><label>Unit</label><input value={f.baseUnit} onChange={e => up('baseUnit', e.target.value)} /></div>
        </div>
        <p><label style={{ display: 'inline' }}><input type="checkbox" style={{ width: 'auto', minHeight: 0 }} checked={f.trackBatches} onChange={e => up('trackBatches', e.target.checked)} /> Track batches (FEFO)</label>
          {f.trackBatches && <label style={{ display: 'inline', marginLeft: 14 }}><input type="checkbox" style={{ width: 'auto', minHeight: 0 }} checked={f.trackExpiry} onChange={e => up('trackExpiry', e.target.checked)} /> Has expiry</label>}</p>
        <button className="primary" onClick={add} disabled={!f.sku || !f.name}>Add product</button>
        {msg && <p className="err">{msg}</p>}
      </div>
      {list.map(p => <div className="line" key={p.id}><b>{p.name}</b> <span className="sub">{p.sku}{p.track_batches ? ' · batches' : ''}</span><div className="sub">Sale {Number(p.sale_price).toFixed(2)}</div></div>)}
      {list.length === 0 && <p className="sub">No products yet. Add your first one above.</p>}
    </div>
  );
}
