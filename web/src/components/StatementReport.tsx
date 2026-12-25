import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { formatMinor } from '../lib/calc.ts';
import { printHtml } from '../lib/render.ts';
import { downloadText } from '../lib/storage.ts';
import { dec } from '../lib/reports.ts';
import { buildStatement, type StatementSide, type StmtDoc, type StmtPayment } from '../lib/statement.ts';
import { tableToCsv, renderTableHtml, type TableRow } from '../lib/reportTable.ts';

const money = (m: number) => (m === 0 ? '-' : formatMinor(m));
const minor = (n: unknown) => Math.round(Number(n) * 100);
const iso = (d: Date) => d.toLocaleDateString('en-CA');
const headersOf = (side: StatementSide) => (side === 'supplier' ? ['Date', 'Ref', 'Type', 'Bills', 'Paid / returned', 'Balance'] : ['Date', 'Ref', 'Type', 'Debit', 'Credit', 'Balance']);
interface Party { id: string; name: string; kind: string[] | null; }

/** One customer's invoices, credit notes and payments with a running balance (positive = customer owes). Needs a connection. */
export default function StatementReport({ orgId }: { orgId: string }) {
  const [side, setSide] = useState<StatementSide>('customer');
  const [parties, setParties] = useState<Party[]>([]); const [partyId, setPartyId] = useState('');
  const [from, setFrom] = useState(iso(new Date(Date.now() - 90 * 86_400_000))); const [to, setTo] = useState(iso(new Date()));
  const [rows, setRows] = useState<TableRow[] | null>(null); const [closing, setClosing] = useState(0); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const [orgName, setOrgName] = useState(''); const [email, setEmail] = useState('');
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setEmail((data.session?.user as { email?: string } | undefined)?.email ?? ''));
    void supabase.from('organizations').select('name').eq('id', orgId).single().then(({ data }) => setOrgName((data as { name: string } | null)?.name ?? ''));
    void supabase.from('parties').select('id,name,kind').eq('org_id', orgId).order('name').then(({ data }) => setParties((data as Party[] | null) ?? []));
  }, [orgId]);
  const shown = parties.filter(p => (side === 'supplier' ? (p.kind ?? []).includes('supplier') : true));
  useEffect(() => { if (!shown.some(p => p.id === partyId)) setPartyId(shown[0]?.id ?? ''); }, [side, parties]);   // eslint-disable-line react-hooks/exhaustive-deps
  const headers = headersOf(side); const who = side === 'supplier' ? 'Supplier' : 'Customer';
  const partyName = parties.find(p => p.id === partyId)?.name ?? '';

  async function run() {
    if (!partyId) return setMsg('Choose a customer first.');
    setBusy(true); setMsg(''); setRows(null);
    try {
      const [d, p] = await Promise.all([
        supabase.from('documents').select('doc_no,doc_type,status,issue_date,created_at,grand_total').eq('org_id', orgId).eq('party_id', partyId).limit(5000),
        supabase.from('payments').select('paid_at,method,direction,amount,reference').eq('org_id', orgId).eq('party_id', partyId).limit(5000),
      ]);
      if (d.error) throw new Error(d.error.message); if (p.error) throw new Error(p.error.message);
      const docs: StmtDoc[] = ((d.data as { doc_no: string | null; doc_type: string; status: string; issue_date: string | null; created_at: string | null; grand_total: number }[]) ?? [])
        .map(x => ({ docNo: x.doc_no, docType: x.doc_type, status: x.status, date: x.issue_date ?? x.created_at?.slice(0, 10) ?? null, grandMinor: minor(x.grand_total) }));
      const pays: StmtPayment[] = ((p.data as { paid_at: string; method: string; direction: 'in' | 'out'; amount: number; reference: string | null }[]) ?? [])
        .map(x => ({ paidAt: x.paid_at, method: x.method, direction: x.direction, amountMinor: minor(x.amount), reference: x.reference }));
      const s = buildStatement(docs, pays, from, to, side); const out: TableRow[] = [];
      out.push({ cells: ['', 'Opening balance', '', '', '', money(s.openingMinor)], csv: ['', 'Opening balance', '', '', '', dec(s.openingMinor)], style: 'group' });
      for (const l of s.lines) out.push({ cells: [l.date, l.note ? `${l.ref} (${l.note})` : l.ref, l.kind, money(l.debitMinor), money(l.creditMinor), money(l.balanceMinor)],
        csv: [l.date, l.note ? `${l.ref} (${l.note})` : l.ref, l.kind, dec(l.debitMinor), dec(l.creditMinor), dec(l.balanceMinor)], style: l.note ? 'alert' : 'normal' });
      out.push({ cells: ['', 'Closing balance', '', money(s.totalDebitMinor), money(s.totalCreditMinor), money(s.closingMinor)], csv: ['', 'Closing balance', '', dec(s.totalDebitMinor), dec(s.totalCreditMinor), dec(s.closingMinor)], style: 'total' });
      setRows(out); setClosing(s.closingMinor);
    } catch (e) { const m = (e as Error).message; setMsg(/fetch/i.test(m) ? 'You are offline. Statements need a connection.' : m); }
    setBusy(false);
  }
  const range = `${from || 'start'} to ${to || 'today'}`;
  return (
    <div>
      <div className="line"><label>Statement for</label>
        <select value={side} onChange={e => { setSide(e.target.value as StatementSide); setRows(null); }} style={{ width: '100%', minHeight: 44 }}><option value="customer">Customer (what they owe you)</option><option value="supplier">Supplier (what you owe them)</option></select>
        <label style={{ marginTop: 8 }}>{who}</label>
        <select value={partyId} onChange={e => { setPartyId(e.target.value); setRows(null); }} style={{ width: '100%', minHeight: 44 }}>
          {shown.length === 0 && <option value="">{side === 'supplier' ? 'No suppliers yet (add one in Purchase)' : 'No customers yet'}</option>}
          {shown.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div className="grid" style={{ marginTop: 8 }}>
          <div><label>From</label><input type="date" value={from} onChange={e => setFrom(e.target.value)} /></div>
          <div><label>To</label><input type="date" value={to} onChange={e => setTo(e.target.value)} /></div>
        </div>
        <button className="primary" style={{ marginTop: 10 }} disabled={busy || !partyId} onClick={run}>{busy ? 'Loading...' : 'Show statement'}</button>
        {msg && <p className="err">{msg}</p>}</div>
      {rows && (<>
        {rows.length === 2 && <p className="sub">No activity in this period.</p>}
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 560, borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr>{headers.map((h, i) => <th key={h} style={{ textAlign: i > 2 ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} style={{ fontWeight: r.style === 'total' || r.style === 'group' ? 700 : 400, color: r.style === 'alert' ? 'var(--err, #b91c1c)' : undefined, borderTop: r.style === 'total' ? '1px solid var(--fg)' : 'none' }}>
            {r.cells.map((c, j) => <td key={j} style={{ textAlign: j > 2 ? 'right' : 'left' }}>{c}</td>)}</tr>)}</tbody></table></div>
        <div className="sub" style={{ marginTop: 8 }}>{side === 'supplier' ? (closing > 0 ? 'You owe the supplier this amount.' : closing < 0 ? 'The supplier owes you (advance paid or overpayment).' : 'Nothing is owed.') : (closing > 0 ? 'The customer owes this amount.' : closing < 0 ? 'The customer is in credit (advance or overpayment).' : 'Nothing is owed.')} Cancelled documents are listed with no effect. Printed by: {email}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button onClick={() => printHtml(renderTableHtml(orgName, `${who} statement: ${partyName}`, range, headers, rows, email, new Date().toLocaleString('en-GB')))}>Print / PDF</button>
          <button onClick={() => downloadText(`${who.toLowerCase()}-statement-${partyName.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'customer'}-${to || iso(new Date())}.csv`, tableToCsv(headers, rows))}>Export CSV</button>
        </div>
      </>)}
    </div>
  );
}
