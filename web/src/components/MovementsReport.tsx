import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { printHtml } from '../lib/render.ts';
import { downloadText } from '../lib/storage.ts';
import { buildMovementHistory, type MvRow } from '../lib/movements.ts';
import { tableToCsv, renderTableHtml, type TableRow } from '../lib/reportTable.ts';

const qty = (n: number) => (n === 0 ? '-' : String(n));
const iso = (d: Date) => d.toLocaleDateString('en-CA');
const headers = ['Date', 'Type', 'Batch', 'In', 'Out', 'Balance'];
interface Prod { id: string; name: string; sku: string | null; }

/** Every stock movement of one product with a running quantity (dates in this device's time zone). Needs a connection. */
export default function MovementsReport({ orgId }: { orgId: string }) {
  const [prods, setProds] = useState<Prod[]>([]); const [pid, setPid] = useState('');
  const [from, setFrom] = useState(iso(new Date(Date.now() - 90 * 86_400_000))); const [to, setTo] = useState(iso(new Date()));
  const [rows, setRows] = useState<TableRow[] | null>(null); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const [orgName, setOrgName] = useState(''); const [email, setEmail] = useState('');
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setEmail((data.session?.user as { email?: string } | undefined)?.email ?? ''));
    void supabase.from('organizations').select('name').eq('id', orgId).single().then(({ data }) => setOrgName((data as { name: string } | null)?.name ?? ''));
    void supabase.from('products').select('id,name,sku').eq('org_id', orgId).eq('kind', 'goods').order('name').then(({ data }) => { const p = (data as Prod[] | null) ?? []; setProds(p); if (p[0]) setPid(id => id || p[0]!.id); });
  }, [orgId]);
  const prod = prods.find(p => p.id === pid);

  async function run() {
    if (!pid) return setMsg('Choose a product first.');
    setBusy(true); setMsg(''); setRows(null);
    try {
      const r = await supabase.from('stock_movements').select('created_at,qty_delta,reason,batches(batch_no)').eq('org_id', orgId).eq('product_id', pid).order('created_at', { ascending: true }).limit(5000);
      if (r.error) throw new Error(r.error.message);
      const mv: MvRow[] = ((r.data as unknown as { created_at: string; qty_delta: number | string; reason: string; batches: { batch_no: string } | null }[]) ?? [])
        .map(x => ({ date: iso(new Date(x.created_at)), reason: x.reason, batchNo: x.batches?.batch_no ?? null, qtyDelta: Number(x.qty_delta) }));
      const h = buildMovementHistory(mv, from, to); const out: TableRow[] = [];
      out.push({ cells: ['', 'Opening quantity', '', '', '', String(h.opening)], csv: ['', 'Opening quantity', '', '', '', String(h.opening)], style: 'group' });
      for (const l of h.lines) out.push({ cells: [l.date, l.label, l.batchNo, qty(l.inQty), qty(l.outQty), String(l.balance)], csv: [l.date, l.label, l.batchNo, String(l.inQty), String(l.outQty), String(l.balance)], style: l.label === 'Damaged / expired' ? 'alert' : 'normal' });
      out.push({ cells: ['', 'Closing quantity', '', qty(h.totalIn), qty(h.totalOut), String(h.closing)], csv: ['', 'Closing quantity', '', String(h.totalIn), String(h.totalOut), String(h.closing)], style: 'total' });
      setRows(out);
    } catch (e) { const m = (e as Error).message; setMsg(/fetch/i.test(m) ? 'You are offline. Stock history needs a connection.' : m); }
    setBusy(false);
  }
  const label = prod ? `${prod.sku ? prod.sku + ' / ' : ''}${prod.name}` : '';
  const range = `${from || 'start'} to ${to || 'today'}`;
  return (
    <div>
      <div className="line"><label>Product</label>
        <select value={pid} onChange={e => { setPid(e.target.value); setRows(null); }} style={{ width: '100%', minHeight: 44 }}>
          {prods.length === 0 && <option value="">No products yet</option>}
          {prods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div className="grid" style={{ marginTop: 8 }}>
          <div><label>From</label><input type="date" value={from} onChange={e => setFrom(e.target.value)} /></div>
          <div><label>To</label><input type="date" value={to} onChange={e => setTo(e.target.value)} /></div>
        </div>
        <button className="primary" style={{ marginTop: 10 }} disabled={busy || !pid} onClick={run}>{busy ? 'Loading...' : 'Show history'}</button>
        {msg && <p className="err">{msg}</p>}</div>
      {rows && (<>
        {rows.length === 2 && <p className="sub">No stock movement in this period.</p>}
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 520, borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr>{headers.map((h, i) => <th key={h} style={{ textAlign: i > 2 ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} style={{ fontWeight: r.style === 'total' || r.style === 'group' ? 700 : 400, color: r.style === 'alert' ? 'var(--err, #b91c1c)' : undefined, borderTop: r.style === 'total' ? '1px solid var(--fg)' : 'none' }}>
            {r.cells.map((c, j) => <td key={j} style={{ textAlign: j > 2 ? 'right' : 'left' }}>{c}</td>)}</tr>)}</tbody></table></div>
        <div className="sub" style={{ marginTop: 8 }}>Quantities are in base units. Dates use this device's time zone. Printed by: {email}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button onClick={() => printHtml(renderTableHtml(orgName, `Stock movements: ${label}`, range, headers, rows, email, new Date().toLocaleString('en-GB')))}>Print / PDF</button>
          <button onClick={() => downloadText(`stock-movements-${(prod?.name ?? 'product').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${to || iso(new Date())}.csv`, tableToCsv(headers, rows))}>Export CSV</button>
        </div>
      </>)}
    </div>
  );
}
