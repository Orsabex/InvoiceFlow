import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { formatMinor } from '../lib/calc.ts';
import { printHtml } from '../lib/render.ts';
import { downloadText } from '../lib/storage.ts';
import { dec } from '../lib/reports.ts';
import { BUCKETS, buildAgeing, toOpenDocs } from '../lib/ageing.ts';
import { tableToCsv, renderTableHtml, type TableRow } from '../lib/reportTable.ts';

const TYPES = ['sales_invoice', 'tax_invoice', 'export_invoice', 'debit_note']; const OPEN = ['issued', 'sent', 'partially_paid', 'overdue'];
const money = (m: number) => (m === 0 ? '-' : formatMinor(m));

/** What customers owe, by how late it is (due date, or issue date when no due date). Needs a connection. */
export default function AgeingReport({ orgId }: { orgId: string }) {
  const [asOf, setAsOf] = useState(new Date().toLocaleDateString('en-CA'));
  const [rows, setRows] = useState<TableRow[] | null>(null); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const [orgName, setOrgName] = useState(''); const [email, setEmail] = useState('');
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setEmail((data.session?.user as { email?: string } | undefined)?.email ?? ''));
    void supabase.from('organizations').select('name').eq('id', orgId).single().then(({ data }) => setOrgName((data as { name: string } | null)?.name ?? ''));
  }, [orgId]);
  const headers = ['Customer', ...BUCKETS, 'Total'];

  async function run() {
    setBusy(true); setMsg(''); setRows(null);
    try {
      const { data, error } = await supabase.from('documents').select('doc_no,doc_type,status,issue_date,due_date,grand_total,amount_paid,parties(name)')
        .eq('org_id', orgId).in('doc_type', TYPES).in('status', OPEN).limit(5000);
      if (error) throw new Error(error.message);
      const docs = toOpenDocs(((data as unknown as { doc_no: string | null; doc_type: string; status: string; issue_date: string | null; due_date: string | null; grand_total: number; amount_paid: number; parties: { name: string } | null }[]) ?? [])
        .map(d => ({ ...d, customer: d.parties?.name ?? null })));
      const a = buildAgeing(docs, asOf); const out: TableRow[] = a.rows.map(r => ({ cells: [r.customer, ...r.buckets.map(money), money(r.totalMinor)], csv: [r.customer, ...r.buckets.map(dec), dec(r.totalMinor)] }));
      out.push({ cells: ['Total', ...a.totals.map(money), money(a.grandMinor)], csv: ['Total', ...a.totals.map(dec), dec(a.grandMinor)], style: 'total' });
      setRows(out);
    } catch (e) { const m = (e as Error).message; setMsg(/fetch/i.test(m) ? 'You are offline. Reports need a connection.' : m); }
    setBusy(false);
  }
  return (
    <div>
      <div className="line"><label>As of</label><input type="date" value={asOf} onChange={e => setAsOf(e.target.value)} />
        <button className="primary" style={{ marginTop: 10 }} disabled={busy} onClick={run}>{busy ? 'Loading…' : 'Run report'}</button>
        {msg && <p className="err">{msg}</p>}</div>
      {rows && (<>
        {rows.length === 1 && <p className="sub">Nothing is owed.</p>}
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 520, borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr>{headers.map((h, i) => <th key={h} style={{ textAlign: i ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} style={{ fontWeight: r.style === 'total' ? 700 : 400, borderTop: r.style === 'total' ? '1px solid var(--fg)' : 'none' }}>
            {r.cells.map((c, j) => <td key={j} style={{ textAlign: j ? 'right' : 'left' }}>{c}</td>)}</tr>)}</tbody></table></div>
        <div className="sub" style={{ marginTop: 8 }}>Days are counted from the due date (issue date if none). Printed by: {email} · {new Date().toLocaleString('en-GB')}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button onClick={() => printHtml(renderTableHtml(orgName, 'Receivables ageing', `As of ${asOf}`, headers, rows, email, new Date().toLocaleString('en-GB')))}>Print / PDF</button>
          <button onClick={() => downloadText(`receivables-ageing-${asOf}.csv`, tableToCsv(headers, rows))}>Export CSV</button>
        </div>
      </>)}
    </div>
  );
}
