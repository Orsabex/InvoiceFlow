import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { formatMinor } from '../lib/calc.ts';
import { printHtml } from '../lib/render.ts';
import { downloadText } from '../lib/storage.ts';
import { dec } from '../lib/reports.ts';
import { buildProfit, type PLine, type PMove } from '../lib/profit.ts';
import { tableToCsv, renderTableHtml, type TableRow } from '../lib/reportTable.ts';

const SALES = ['sales_invoice', 'tax_invoice', 'export_invoice', 'pos_receipt'];
const COUNTED = ['issued', 'sent', 'partially_paid', 'paid', 'overdue', 'returned'];
const minor = (n: unknown) => Math.round(Number(n) * 100);
const iso = (d: Date) => d.toLocaleDateString('en-CA');
const headers = ['Product', 'Qty', 'Revenue', 'Cost', 'Profit', 'Margin'];
const chunks = <T,>(a: T[], n: number) => { const o: T[][] = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const pctText = (p: number | null) => (p === null ? '-' : `${p}%`);

/** Gross profit per product for a date range: revenue (without tax) minus the cost of the goods; returns are taken back. Needs a connection. */
export default function ProfitReport({ orgId }: { orgId: string }) {
  const [from, setFrom] = useState(iso(new Date(Date.now() - 30 * 86_400_000))); const [to, setTo] = useState(iso(new Date()));
  const [rows, setRows] = useState<TableRow[] | null>(null); const [note, setNote] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const [orgName, setOrgName] = useState(''); const [email, setEmail] = useState('');
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setEmail((data.session?.user as { email?: string } | undefined)?.email ?? ''));
    void supabase.from('organizations').select('name').eq('id', orgId).single().then(({ data }) => setOrgName((data as { name: string } | null)?.name ?? ''));
  }, [orgId]);

  async function run() {
    setBusy(true); setMsg(''); setRows(null); setNote('');
    try {
      const d = await supabase.from('documents').select('id,doc_type').eq('org_id', orgId).in('doc_type', [...SALES, 'sales_return']).in('status', COUNTED).gte('issue_date', from).lte('issue_date', to).limit(5000);
      if (d.error) throw new Error(d.error.message);
      const docs = (d.data as { id: string; doc_type: string }[] | null) ?? []; const sign = new Map(docs.map(x => [x.id, x.doc_type === 'sales_return' ? -1 : 1] as const));
      const [pr, bt] = await Promise.all([supabase.from('products').select('id,name,purchase_price').eq('org_id', orgId).limit(5000), supabase.from('batches').select('id,cost').eq('org_id', orgId).limit(5000)]);
      if (pr.error) throw new Error(pr.error.message); if (bt.error) throw new Error(bt.error.message);
      const prods = (pr.data as { id: string; name: string; purchase_price: number }[] | null) ?? []; const nameOf = new Map(prods.map(p => [p.id, p.name] as const));
      const lines: PLine[] = []; const moves: PMove[] = [];
      for (const ids of chunks(docs.map(x => x.id), 150)) {
        const [l, m] = await Promise.all([
          supabase.from('document_lines').select('id,doc_id,product_id,description,qty,qty_base,tax_amt,line_total').in('doc_id', ids).limit(5000),
          supabase.from('stock_movements').select('doc_line_id,batch_id,qty_delta,reason').in('doc_id', ids).limit(5000)]);
        if (l.error) throw new Error(l.error.message); if (m.error) throw new Error(m.error.message);
        for (const x of ((l.data as { id: string; doc_id: string; product_id: string | null; description: string; qty: number; qty_base: number | null; tax_amt: number | null; line_total: number }[] | null) ?? []))
          lines.push({ lineId: x.id, productId: x.product_id, description: (x.product_id && nameOf.get(x.product_id)) || x.description, sign: (sign.get(x.doc_id) ?? 1) as 1 | -1, qtyBase: Number(x.qty_base ?? x.qty), netMinor: minor(Number(x.line_total) - Number(x.tax_amt ?? 0)) });
        for (const x of ((m.data as { doc_line_id: string | null; batch_id: string | null; qty_delta: number; reason: string }[] | null) ?? []))
          if (x.doc_line_id && (x.reason === 'sale' || x.reason === 'return_in')) moves.push({ docLineId: x.doc_line_id, batchId: x.batch_id, qtyBase: Math.abs(Number(x.qty_delta)) });
      }
      const costs = { batch: Object.fromEntries(((bt.data as { id: string; cost: number }[] | null) ?? []).map(b => [b.id, minor(b.cost)])), product: Object.fromEntries(prods.map(p => [p.id, minor(p.purchase_price)])) };
      const p = buildProfit(lines, moves, costs); const out: TableRow[] = [];
      for (const r of p.rows) out.push({ cells: [r.costMissing ? `${r.name} (cost missing)` : r.name, String(r.qty), formatMinor(r.revenueMinor), formatMinor(r.costMinor), formatMinor(r.profitMinor), pctText(r.marginPct)],
        csv: [r.name, String(r.qty), dec(r.revenueMinor), dec(r.costMinor), dec(r.profitMinor), r.marginPct === null ? '' : String(r.marginPct)], style: r.costMissing ? 'alert' : 'normal' });
      out.push({ cells: ['Total', '', formatMinor(p.revenueMinor), formatMinor(p.costMinor), formatMinor(p.profitMinor), pctText(p.marginPct)], csv: ['Total', '', dec(p.revenueMinor), dec(p.costMinor), dec(p.profitMinor), p.marginPct === null ? '' : String(p.marginPct)], style: 'total' });
      setRows(out); setNote(p.missingCostRows > 0 ? `${p.missingCostRows} product(s) have no cost price, so their profit is overstated. Set a purchase price on the product or receive stock with a cost.` : '');
    } catch (e) { const m = (e as Error).message; setMsg(/fetch|network/i.test(m) ? 'You are offline. Reports need a connection.' : m); }
    setBusy(false);
  }
  const range = `${from} to ${to}`;
  return (
    <div>
      <div className="line"><div className="grid">
        <div><label>From</label><input type="date" value={from} onChange={e => setFrom(e.target.value)} /></div>
        <div><label>To</label><input type="date" value={to} onChange={e => setTo(e.target.value)} /></div></div>
        <button className="primary" style={{ marginTop: 10 }} disabled={busy} onClick={run}>{busy ? 'Loading...' : 'Show profit'}</button>
        {msg && <p className="err">{msg}</p>}</div>
      {rows && (<>
        {rows.length === 1 && <p className="sub">No sales in this period.</p>}
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 520, borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr>{headers.map((h, i) => <th key={h} style={{ textAlign: i > 0 ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} style={{ fontWeight: r.style === 'total' ? 700 : 400, color: r.style === 'alert' ? 'var(--err, #b91c1c)' : undefined, borderTop: r.style === 'total' ? '1px solid var(--fg)' : 'none' }}>
            {r.cells.map((c, j) => <td key={j} style={{ textAlign: j > 0 ? 'right' : 'left' }}>{c}</td>)}</tr>)}</tbody></table></div>
        <div className="sub" style={{ marginTop: 8 }}>Revenue is without tax. Cost is the cost of the batch the stock came from (or the product's purchase price). Returns are taken back. Printed by: {email}</div>
        {note && <p className="err">{note}</p>}
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button onClick={() => printHtml(renderTableHtml(orgName, 'Gross profit by product', range, headers, rows, email, new Date().toLocaleString('en-GB')))}>Print / PDF</button>
          <button onClick={() => downloadText(`profit-${to}.csv`, tableToCsv(headers, rows))}>Export CSV</button>
        </div>
      </>)}
    </div>
  );
}
