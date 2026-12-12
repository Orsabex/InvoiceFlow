import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { formatMinor } from '../lib/calc.ts';
import { printHtml } from '../lib/render.ts';
import { downloadText } from '../lib/storage.ts';
import { dec } from '../lib/reports.ts';
import { buildStockExpiry, type StockExpiry, type StockInput } from '../lib/stockExpiry.ts';
import { tableToCsv, renderTableHtml, type TableRow } from '../lib/reportTable.ts';

const STATUS_TEXT = { expired: 'EXPIRED', near: 'Near expiry', ok: 'OK', none: '' } as const;
type Row = { qty: number; products: { sku: string; name: string; purchase_price: number } | null; batches: { batch_no: string; expiry_date: string | null; cost: number } | null; product_id: string };

/** Stock on hand by product and batch, earliest expiry first, with expired / near-expiry totals and value at cost. */
export default function StockExpiryReport({ orgId }: { orgId: string }) {
  const [asOf, setAsOf] = useState(new Date().toLocaleDateString('en-CA')); const [nearDays, setNearDays] = useState(90); const [onlyRisk, setOnlyRisk] = useState(false);
  const [inputs, setInputs] = useState<StockInput[] | null>(null); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const [orgName, setOrgName] = useState(''); const [email, setEmail] = useState('');
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setEmail((data.session?.user as { email?: string } | undefined)?.email ?? ''));
    void supabase.from('organizations').select('name').eq('id', orgId).single().then(({ data }) => setOrgName((data as { name: string } | null)?.name ?? ''));
  }, [orgId]);

  async function run() {
    setBusy(true); setMsg(''); setInputs(null);
    try {
      const { data, error } = await supabase.from('stock_levels').select('qty,product_id,products(sku,name,purchase_price),batches(batch_no,expiry_date,cost)').eq('org_id', orgId).limit(5000);
      if (error) throw new Error(error.message);
      setInputs(((data as unknown as Row[]) ?? []).map(r => ({ productId: r.product_id, sku: r.products?.sku ?? '', name: r.products?.name ?? '(deleted product)', batchNo: r.batches?.batch_no ?? null,
        expiry: r.batches?.expiry_date ?? null, qty: Number(r.qty), cost: Number(r.batches?.cost) > 0 ? Number(r.batches!.cost) : Number(r.products?.purchase_price ?? 0) })));
    } catch (e) { const m = (e as Error).message; setMsg(/fetch/i.test(m) ? 'You are offline. Reports need a connection.' : m); }
    setBusy(false);
  }
  const rep: StockExpiry | null = inputs ? buildStockExpiry(inputs, asOf, nearDays, onlyRisk) : null;
  const headers = ['Item', 'Expiry', 'Qty', 'Status', 'Value at cost'];
  const rows: TableRow[] = [];
  if (rep) for (const p of rep.products) {
    rows.push({ cells: [p.label, '', String(p.qty), '', formatMinor(p.valueMinor)], csv: [p.label, '', String(p.qty), '', dec(p.valueMinor)], style: 'group' });
    for (const b of p.batches) rows.push({ cells: [`  ${b.batchNo}`, b.expiry ? `${b.expiry}${b.daysLeft !== null ? ` (${b.daysLeft} d)` : ''}` : '', String(b.qty), STATUS_TEXT[b.status], formatMinor(b.valueMinor)],
      csv: [`${p.label} / ${b.batchNo}`, b.expiry ?? '', String(b.qty), STATUS_TEXT[b.status], dec(b.valueMinor)], style: b.status === 'expired' ? 'alert' : 'normal' });
  }
  const summary = rep ? [`Expired: ${rep.expired.qty} units · ${formatMinor(rep.expired.valueMinor)}`, `Near expiry (${nearDays} days): ${rep.near.qty} units · ${formatMinor(rep.near.valueMinor)}`, `Total stock value: ${formatMinor(rep.totalValueMinor)}`] : [];
  const printRows = [...rows, ...summary.map(t => ({ cells: [t, '', '', '', ''], style: 'subtotal' as const }))];
  return (
    <div>
      <div className="line"><div className="grid">
        <div><label>As of</label><input type="date" value={asOf} onChange={e => setAsOf(e.target.value)} /></div>
        <div><label>Near-expiry window</label><select value={nearDays} onChange={e => setNearDays(Number(e.target.value))} style={{ width: '100%', minHeight: 44 }}>{[30, 60, 90, 180].map(d => <option key={d} value={d}>{d} days</option>)}</select></div>
      </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}><input type="checkbox" style={{ width: 'auto', minHeight: 0 }} checked={onlyRisk} onChange={e => setOnlyRisk(e.target.checked)} /> Only expired / near expiry</label>
        <button className="primary" style={{ marginTop: 10 }} disabled={busy} onClick={run}>{busy ? 'Loading…' : 'Run report'}</button>
        {msg && <p className="err">{msg}</p>}</div>
      {rep && (<>
        <div className="line">{summary.map((t, i) => <div key={i} className={i === 0 && rep.expired.qty > 0 ? 'err' : ''}>{t}</div>)}</div>
        {rows.length === 0 && <p className="sub">No stock to show.</p>}
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 460, borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr>{headers.map((h, i) => <th key={h} style={{ textAlign: i === 0 || i === 3 ? 'left' : 'right' }}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className={r.style === 'alert' ? 'err' : ''} style={{ fontWeight: r.style === 'group' ? 700 : 400, whiteSpace: 'pre' }}>
            {r.cells.map((c, j) => <td key={j} style={{ textAlign: j === 0 || j === 3 ? 'left' : 'right' }}>{c}</td>)}</tr>)}</tbody></table></div>
        <div className="sub" style={{ marginTop: 8 }}>Batches are listed earliest expiry first. Printed by: {email} · {new Date().toLocaleString('en-GB')}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button onClick={() => printHtml(renderTableHtml(orgName, 'Stock and expiry', `As of ${asOf}`, headers, printRows, email, new Date().toLocaleString('en-GB')))}>Print / PDF</button>
          <button onClick={() => downloadText(`stock-expiry-${asOf}.csv`, tableToCsv(headers, rows))}>Export CSV</button>
        </div>
      </>)}
    </div>
  );
}
