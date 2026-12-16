import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { calcDocument, formatMinor, parseScaled, type LineInput } from '../lib/calc.ts';
import { ensureBatch, issueDocument, saveDraft, type DraftLine } from '../lib/api.ts';
import { validatePurchase, type PurchaseLine } from '../lib/purchase.ts';

interface Party { id: string; name: string; kind: string[] | null; }
interface Prod { id: string; name: string; track_batches: boolean; track_expiry: boolean; purchase_price: number | string | null; tax_rate: number | string | null; }
const toMinor = (s: string) => Number(parseScaled(s, 2));
const blank = (): PurchaseLine => ({ productId: '', qty: '1', cost: '', taxPct: '0', batchNo: '', expiry: '' });

/** Receive goods from a supplier: batches are created, a purchase invoice is posted, stock goes in and the supplier payable is booked. Needs a connection. */
export default function Purchase({ orgId }: { orgId: string }) {
  const [suppliers, setSuppliers] = useState<Party[]>([]); const [prods, setProds] = useState<Prod[]>([]); const [wh, setWh] = useState<string | null>(null);
  const [supplierId, setSupplierId] = useState(''); const [newSupplier, setNewSupplier] = useState('');
  const [lines, setLines] = useState<PurchaseLine[]>([blank()]); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [p, g, w] = await Promise.all([
      supabase.from('parties').select('id,name,kind').eq('org_id', orgId).order('name'),
      supabase.from('products').select('id,name,track_batches,track_expiry,purchase_price,tax_rate').eq('org_id', orgId).eq('kind', 'goods').order('name'),
      supabase.from('warehouses').select('id').eq('org_id', orgId).limit(1),
    ]);
    setSuppliers(((p.data as Party[] | null) ?? []).filter(x => (x.kind ?? []).includes('supplier')));
    setProds((g.data as Prod[] | null) ?? []); setWh((w.data as { id: string }[] | null)?.[0]?.id ?? null);
  }, [orgId]);
  useEffect(() => { void load(); }, [load]);

  const setLine = (i: number, patch: Partial<PurchaseLine>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  function pick(i: number, productId: string) {
    const p = prods.find(x => x.id === productId);
    setLine(i, { productId, cost: p?.purchase_price != null && Number(p.purchase_price) > 0 ? String(Number(p.purchase_price)) : '', taxPct: String(Number(p?.tax_rate ?? 0)), batchNo: '', expiry: '' });
  }
  async function addSupplier() {
    const name = newSupplier.trim(); if (!name) return; setMsg('');
    const { data, error } = await supabase.from('parties').insert({ org_id: orgId, name, kind: ['supplier'] }).select('id,name').single();
    if (error) return setMsg(error.message);
    setNewSupplier(''); await load(); setSupplierId((data as { id: string }).id);
  }
  const inputs: LineInput[] = lines.filter(l => /^\d+(\.\d{1,4})?$/.test(l.qty.trim()) && /^\d+(\.\d{1,2})?$/.test(l.cost.trim()))
    .map(l => ({ qty: l.qty.trim(), unitPriceMinor: toMinor(l.cost.trim()), discountPct: '0', taxRatePct: /^\d+(\.\d{1,4})?$/.test(l.taxPct.trim()) ? l.taxPct.trim() : '0' }));
  const totals = calcDocument(inputs);

  async function post() {
    const problem = validatePurchase(supplierId, lines, prods); if (problem) return setMsg(problem);
    if (!wh) return setMsg('No warehouse found for this business.');
    setBusy(true); setMsg('');
    try {
      const draft: DraftLine[] = [];
      for (const l of lines) {
        const p = prods.find(x => x.id === l.productId)!;
        const batchId = p.track_batches ? await ensureBatch({ orgId, productId: p.id, batchNo: l.batchNo, expiry: p.track_expiry ? l.expiry : '', cost: l.cost.trim(), mrp: '' }) : null;
        draft.push({ productId: p.id, description: p.name, qty: l.qty.trim(), unitPriceMinor: toMinor(l.cost.trim()), discountPct: '0', taxRatePct: l.taxPct.trim() || '0', warehouseId: wh, batchId });
      }
      const id = await saveDraft({ orgId, partyId: supplierId, docType: 'purchase_invoice', currency: 'PKR', lines: draft });
      const no = await issueDocument(id);
      setMsg(`Posted ${no}`); setLines([blank()]);
    } catch (e) { const m = (e as Error).message; setMsg(/fetch|network/i.test(m) ? 'You are offline. Receiving a purchase needs a connection.' : m); }
    setBusy(false);
  }
  return (
    <div className="wrap"><h1>Purchase</h1>
      <div className="line"><label>Supplier</label>
        <select value={supplierId} onChange={e => setSupplierId(e.target.value)} style={{ width: '100%', minHeight: 44 }}>
          <option value="">{suppliers.length ? 'Select supplier' : 'No suppliers yet: add one below'}</option>{suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><input placeholder="Quick add supplier" value={newSupplier} onChange={e => setNewSupplier(e.target.value)} style={{ flex: 1 }} /><button onClick={addSupplier} disabled={!newSupplier.trim()}>Add supplier</button></div>
      </div>
      {lines.map((l, i) => { const p = prods.find(x => x.id === l.productId); return (
        <div className="line" key={i}><label>Product #{i + 1}</label>
          <select value={l.productId} onChange={e => pick(i, e.target.value)} style={{ width: '100%', minHeight: 44 }}><option value="">Select product</option>{prods.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <div className="grid" style={{ marginTop: 8 }}>
            <div><label>Qty</label><input inputMode="decimal" value={l.qty} onChange={e => setLine(i, { qty: e.target.value })} /></div>
            <div><label>Unit cost</label><input inputMode="decimal" value={l.cost} onChange={e => setLine(i, { cost: e.target.value })} /></div>
            <div><label>Tax %</label><input inputMode="decimal" value={l.taxPct} onChange={e => setLine(i, { taxPct: e.target.value })} /></div>
            {p?.track_batches && <div><label>Batch no</label><input value={l.batchNo} onChange={e => setLine(i, { batchNo: e.target.value })} /></div>}
            {p?.track_batches && p.track_expiry && <div><label>Expiry</label><input type="date" value={l.expiry} onChange={e => setLine(i, { expiry: e.target.value })} /></div>}
          </div>
          {lines.length > 1 && <button style={{ minHeight: 32, marginTop: 6 }} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}>Remove line</button>}
        </div>); })}
      <button onClick={() => setLines(ls => [...ls, blank()])}>+ Add line</button>
      <div className="line" style={{ marginTop: 12 }}>
        <b>Total {formatMinor(totals.grandTotalMinor)}</b> <span className="sub">(tax {formatMinor(totals.taxTotalMinor)})</span>
        <div><button className="primary" style={{ marginTop: 8 }} disabled={busy} onClick={post}>{busy ? 'Posting...' : 'Receive and post purchase'}</button></div>
        {msg && <p className={/^Posted /.test(msg) ? 'sub' : 'err'}>{msg}</p>}
      </div>
    </div>
  );
}
