import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { formatMinor } from '../lib/calc.ts';
import { cancelDocument } from '../lib/api.ts';
import { canCancel, validateReason } from '../lib/documents.ts';
import PaperPicker from './PaperPicker.tsx';
import { store, loadCache } from '../lib/offline.ts';
import { effectivePaper, setDevicePaper } from '../lib/printSettings.ts';
import { renderDocumentHtml, printHtml, previewHtml, type Paper } from '../lib/render.ts';

interface Row { id: string; doc_no: string | null; doc_type: string; status: string; issue_date: string | null; grand_total: number; amount_paid: number; currency: string; parties: { name: string } | null; }
const minor = (n: unknown) => Math.round(Number(n) * 100);

export default function Documents({ orgId }: { orgId: string }) {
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
      {msg && <p className="err">{msg}</p>}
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
            {canCancel(r.status, minor(r.amount_paid)) && cancelId !== r.id && <button onClick={() => { setCancelId(r.id); setMsg(''); }}>Cancel…</button>}
          </div>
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
