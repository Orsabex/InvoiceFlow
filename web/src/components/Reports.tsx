import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { formatMinor } from '../lib/calc.ts';
import { printHtml } from '../lib/render.ts';
import { downloadText } from '../lib/storage.ts';
import AgeingReport from './AgeingReport.tsx';
import StockExpiryReport from './StockExpiryReport.tsx';
import StatementReport from './StatementReport.tsx';
import MovementsReport from './MovementsReport.tsx';
import ProfitReport from './ProfitReport.tsx';
import { toReportRows, buildReport, reportToCsv, renderReportHtml, REPORT_DOC_TYPES, GROUP_LABELS, type GroupBy, type RawDoc, type RawLine, type ReportLine } from '../lib/reports.ts';

const minor = (n: unknown) => Math.round(Number(n) * 100);
const num = (m: number) => new Intl.NumberFormat('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(m / 100);   // no currency prefix: keeps all columns on a phone screen
const iso = (d: Date) => d.toLocaleDateString('en-CA');
const LIMIT = 5000;

/** Sales report by Customer/Product/Date with subtotals. Data comes from the server, so it needs a connection. */
function SalesReport({ orgId }: { orgId: string }) {
  const now = new Date();
  const [from, setFrom] = useState(iso(new Date(now.getFullYear(), now.getMonth(), 1))); const [to, setTo] = useState(iso(now));
  const [groupBy, setGroupBy] = useState<GroupBy>('customer>product');
  const [report, setReport] = useState<ReportLine[] | null>(null); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const [orgName, setOrgName] = useState(''); const [email, setEmail] = useState(''); const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setEmail((data.session?.user as { email?: string } | undefined)?.email ?? ''));
    void supabase.from('organizations').select('name').eq('id', orgId).single().then(({ data }) => setOrgName((data as { name: string } | null)?.name ?? ''));
  }, [orgId]);

  async function run() {
    setBusy(true); setMsg(''); setReport(null);
    try {
      if (from > to) throw new Error('The start date is after the end date');
      const { data: d, error: e1 } = await supabase.from('documents').select('id,doc_no,doc_type,status,issue_date,parties(name,region)')
        .eq('org_id', orgId).in('doc_type', REPORT_DOC_TYPES).gte('issue_date', from).lte('issue_date', to).limit(LIMIT);
      if (e1) throw new Error(e1.message);
      const docs: RawDoc[] = ((d as unknown as { id: string; doc_no: string | null; doc_type: string; status: string; issue_date: string | null; parties: { name: string; region: string | null } | null }[]) ?? [])
        .map(x => ({ id: x.id, docNo: x.doc_no, docType: x.doc_type, status: x.status, date: x.issue_date, customer: x.parties?.name ?? null, region: x.parties?.region ?? null }));
      setTruncated(docs.length >= LIMIT);
      const lines: RawLine[] = [];
      for (let i = 0; i < docs.length; i += 200) {                       // chunked: long IN lists break URLs
        const { data: l, error: e2 } = await supabase.from('document_lines').select('doc_id,product_id,description,qty,line_total,tax_amt').in('doc_id', docs.slice(i, i + 200).map(x => x.id));
        if (e2) throw new Error(e2.message);
        for (const r of (l as unknown as Record<string, unknown>[]) ?? [])
          lines.push({ docId: String(r.doc_id), productId: (r.product_id as string) ?? null, description: String(r.description ?? ''), qty: Number(r.qty), totalMinor: minor(r.line_total), taxMinor: minor(r.tax_amt), netMinor: minor(r.line_total) - minor(r.tax_amt) });
      }
      const { data: p, error: e3 } = await supabase.from('products').select('id,sku,name').eq('org_id', orgId);
      if (e3) throw new Error(e3.message);
      setReport(buildReport(toReportRows(docs, lines, (p as { id: string; sku: string; name: string }[]) ?? []), groupBy));
    } catch (e) { const m = (e as Error).message; setMsg(/fetch/i.test(m) ? 'You are offline. Reports need a connection.' : m); }
    setBusy(false);
  }
  const range = `${from} to ${to}`;
  const title = `Sales report · ${GROUP_LABELS[groupBy]}`;
  const empty = report !== null && report.length === 1 && report[0].totalMinor === 0;

  return (
    <div>
      <div className="line">
        <div className="grid">
          <div><label>From</label><input type="date" value={from} onChange={e => setFrom(e.target.value)} /></div>
          <div><label>To</label><input type="date" value={to} onChange={e => setTo(e.target.value)} /></div>
        </div>
        <label style={{ marginTop: 8 }}>Group by</label>
        <select value={groupBy} onChange={e => setGroupBy(e.target.value as GroupBy)} style={{ width: '100%', minHeight: 44 }}>
          {(Object.keys(GROUP_LABELS) as GroupBy[]).map(k => <option key={k} value={k}>{GROUP_LABELS[k]}</option>)}
        </select>
        <button className="primary" style={{ marginTop: 10 }} disabled={busy} onClick={run}>{busy ? 'Loading…' : 'Run report'}</button>
        {msg && <p className="err">{msg}</p>}
      </div>
      {truncated && <p className="err">Only the first {LIMIT} documents are included. Narrow the date range.</p>}
      {report && (<>
        {empty && <p className="sub">No sales in this period.</p>}
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: 330, borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr><th style={{ textAlign: 'left' }}>Item</th><th>Qty</th><th>Net</th><th>Tax</th><th>Total</th></tr></thead>
            <tbody>{report.map((l, i) => l.kind === 'group'
              ? <tr key={i}><td colSpan={5} style={{ fontWeight: 700, paddingTop: 10, paddingLeft: l.level * 14 }}>{l.label}</td></tr>
              : <tr key={i} style={{ fontWeight: l.kind === 'row' ? 400 : 700, borderTop: l.kind === 'row' ? 'none' : '1px solid var(--fg)' }}>
                  <td style={{ paddingLeft: l.level * 14 }}>{l.label}</td><td style={{ textAlign: 'right' }}>{l.qty}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{num(l.netMinor)}</td><td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{num(l.taxMinor)}</td><td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{num(l.totalMinor)}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="sub" style={{ marginTop: 8 }}>Amounts in PKR. Printed by: {email} · {new Date().toLocaleString('en-GB')}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button onClick={() => printHtml(renderReportHtml(orgName, title, range, report, email, new Date().toLocaleString('en-GB')))}>Print / PDF</button>
          <button onClick={() => { const c = reportToCsv(report, groupBy); downloadText(`sales-report-${from}-to-${to}.csv`, c); }}>Export CSV</button>
        </div>
      </>)}
    </div>
  );
}

export default function Reports({ orgId }: { orgId: string }) {
  const [kind, setKind] = useState<'sales' | 'ageing' | 'statement' | 'stock' | 'movements' | 'profit'>('sales');
  return (
    <div className="wrap"><h1>Reports</h1>
      <div className="line"><label>Report</label>
        <select value={kind} onChange={e => setKind(e.target.value as typeof kind)} style={{ width: '100%', minHeight: 44 }}>
          <option value="sales">Sales</option><option value="ageing">Receivables ageing</option><option value="statement">Statement (customer or supplier)</option><option value="stock">Stock &amp; expiry</option><option value="movements">Stock movements</option><option value="profit">Profit by product</option>
        </select></div>
      {kind === 'sales' && <SalesReport orgId={orgId} />}
      {kind === 'ageing' && <AgeingReport orgId={orgId} />}
      {kind === 'statement' && <StatementReport orgId={orgId} />}
      {kind === 'stock' && <StockExpiryReport orgId={orgId} />}
      {kind === 'movements' && <MovementsReport orgId={orgId} />}
      {kind === 'profit' && <ProfitReport orgId={orgId} />}
    </div>
  );
}
