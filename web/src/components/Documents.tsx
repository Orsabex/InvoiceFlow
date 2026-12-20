import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { formatMinor } from '../lib/calc.ts';
import { cancelDocument, createSalesReturn, issueDocument } from '../lib/api.ts';
import { canCancel, canReturn, validateReason, validateReturnQty } from '../lib/documents.ts';
import PaperPicker from './PaperPicker.tsx';
import { store, loadCache } from '../lib/offline.ts';
import { effectivePaper, setDevicePaper } from '../lib/printSettings.ts';
import { renderDocumentHtml, printHtml, previewHtml, type Paper } from '../lib/render.ts';

interface RetLine { id: string; line_no: number; description: string; qty: number; }
interface Row { id: string; doc_no: string | null; doc_type: string; status: string; issue_date: string | null; grand_total: number; amount_paid: number; currency: string; parties: { name: string } | null; }
const minor = (n: unknown) => Math.round(Number(n) * 100);

export default function Documents({ orgId }: { orgId: string }) {
  const [retId, setRetId] = useState<string | null>(null); const [retLines, setRetLines] = useState<RetLine[]>([]); const [retQty, setRetQty] = useState<Record<string, string>>({}); const [retBusy, setRetBusy] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null); const [reason, setReason] = useState('');
  const [paper, setPaper] = useState(() => effectivePaper(store, orgId, loadCache(orgId)?.defaultPaper));
  const [rows, setRows] = useState<Row[]>([]); const [msg, setMsg] = useState(''); const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from('documents').select('id,doc_no,doc_type,status,issue_date,grand_total,amount_paid,currency,parties(name)')
      .eq('org_id', orgId).order('created_at', { ascending: false }).limit(50);
    if (error) setMsg(error.message);
    setRows((data as unknown as Row[]) ?? []); setLoading(false);
  }, [orgId]);
  useEffect(() => { load(); }, [load]);

  async function openReturn(id: string) {
    setMsg(''); setCancelId(null);
    const { data, error } = await supabase.from('document_lines').select('id,line_no,description,qty').eq('doc_id', id).order('line_no');
    if (error) return setMsg(error.message);
    setRetLines((data as RetLine[] | null) ?? []); setRetQty({}); setRetId(id);
  }
  async function doReturn(r: Row) {
    const items = retLines.filter(l => (retQty[l.id] ?? '').trim() !== '');
    if (items.length === 0) return setMsg('Type the quantity to return on at least one line.');
    for (const l of items) { const bad = validateReturnQty(retQty[l.id] ?? '', Number(l.qty)); if (bad) return setMsg(`Line ${l.line_no}: ${bad}`); }
    setRetBusy(true); setMsg('');
    try {
      const id = await createSalesReturn({ orgId, originalId: r.id, items: items.map(l => ({ lineId: l.id, qty: (retQty[l.id] ?? '').trim() })) });
      const no = await issueDocument(id); setRetId(null); setMsg(`Return posted: ${no}`); await load();
    } catch (e) { const m = (e as Error).message; setMsg(/fetch|network/i.test(m) ? 'You are offline. A return needs a connection.' : m); }
    setRetBusy(false);
  }
  async function doCancel(id: string) {
    const v = validateReason(reason);
    if (!v.ok) return setMsg(v.error);
    try { await cancelDocument(id, v.reason); setCancelId(null); setReason(''); setMsg(''); await load(); }
    catch (e) { setMsg((e as Error).message); }
  }

  async function output(id: string, paper: Paper, mode: 'print' | 'preview') {
    setMsg('');
    const [d, l, o, b] = await Promise.all([
      supabase.from('documents').select('*,parties(name)').eq('id', id).single(),
      supabase.from('document_lines').select('*').eq('doc_id', id).order('line_no'),
      supabase.from('organizations').select('name').eq('id', orgId).single(),
      supabase.from('branches').select('address,tax_reg_no').eq('org_id', orgId).limit(1),
    ]);
    if (d.error || l.error || o.error) return setMsg((d.error ?? l.error ?? o.error)!.message);
    const doc = d.data as Record<string, unknown> & { parties: { name: string } | null };
    const br = (b.data as { address: string | null; tax_reg_no: string | null }[] | null)?.[0];
    const html = renderDocumentHtml(
      { name: (o.data as { name: string }).name, address: br?.address, taxRegNo: br?.tax_reg_no },
      { docNo: doc.doc_no as string | null, docType: doc.doc_type as string, status: doc.status as string, issueDate: doc.issue_date as string | null,
        currency: doc.currency as string, partyName: doc.parties?.name ?? null, subtotalMinor: minor(doc.subtotal), discountMinor: minor(doc.discount_total),
        taxMinor: minor(doc.tax_total), grandMinor: minor(doc.grand_total), paidMinor: minor(doc.amount_paid) },
      ((l.data as Record<string, unknown>[]) ?? []).map(x => ({ description: String(x.description), qty: String(Number(x.qty)), unitPriceMinor: minor(x.unit_price),
        discountMinor: minor(x.discount_amt), taxRatePct: String(Number(x.tax_rate)), totalMinor: minor(x.line_total) })),
      paper);
    mode === 'print' ? printHtml(html) : previewHtml(html);
  }

  return (
    <div className="wrap"><h1>Documents</h1>
      <div className="line"><PaperPicker value={paper} onChange={id => { setDevicePaper(store, orgId, id); setPaper(id); }} label="Paper for printing (remembered on this device)" /></div>
      {msg && <p className={/^Return posted/.test(msg) ? 'sub' : 'err'}>{msg}</p>}
      {loading && <p className="sub">Loading…</p>}
      {!loading && rows.length === 0 && <p className="sub">No documents yet. Create one from the Invoice tab.</p>}
      {rows.map(r => (
        <div className="line" key={r.id}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <b>{r.doc_no ?? 'Draft'}</b><b>{formatMinor(minor(r.grand_total), r.currency)}</b></div>
          <div className="sub">{r.doc_type.replace(/_/g, ' ')} · {r.status}{r.parties ? ` · ${r.parties.name}` : ''}{r.issue_date ? ` · ${r.issue_date}` : ''}</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            <button onClick={() => output(r.id, paper, 'preview')}>Preview</button>
            <button onClick={() => output(r.id, paper, 'print')}>Print</button>
            {canReturn(r.doc_type, r.status) && retId !== r.id && <button onClick={() => openReturn(r.id)}>Return goods…</button>}
            {canCancel(r.status, minor(r.amount_paid)) && cancelId !== r.id && <button onClick={() => { setCancelId(r.id); setMsg(''); }}>Cancel…</button>}
          </div>
          {retId === r.id && (
            <div style={{ marginTop: 8 }}>
              <label>Quantity coming back (leave empty for lines that are not returned)</label>
              {retLines.map(l => (
                <div key={l.id} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
                  <div style={{ flex: 1 }}>{l.description}<div className="sub">sold {Number(l.qty)}</div></div>
                  <input aria-label={`Return qty line ${l.line_no}`} inputMode="decimal" style={{ width: 90 }} value={retQty[l.id] ?? ''} onChange={e => setRetQty({ ...retQty, [l.id]: e.target.value })} />
                </div>))}
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button className="primary" disabled={retBusy} onClick={() => doReturn(r)}>{retBusy ? 'Posting...' : 'Post return'}</button>
                <button onClick={() => setRetId(null)}>Close</button>
              </div>
            </div>)}
          {cancelId === r.id && (
            <div style={{ marginTop: 8 }}>
              <label>Reason for cancelling {r.doc_no} (kept in audit log; this cannot be undone)</label>
              <input value={reason} onChange={e => setReason(e.target.value)} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button className="primary" onClick={() => doCancel(r.id)}>Confirm cancel</button>
                <button onClick={() => { setCancelId(null); setReason(''); }}>Keep document</button>
              </div>
            </div>)}
        </div>
      ))}
    </div>
  );
}
