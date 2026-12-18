import { useEffect, useMemo, useState } from 'react';
import { calcDocument, formatMinor, parseScaled, type LineInput } from '../lib/calc.ts';
import { saveDraft, issueDocument, type DraftLine } from '../lib/api.ts';
import { supabase } from '../lib/supabase.ts';
import { isNetworkError } from '../lib/outbox.ts';
import { nextDocNo } from '../lib/numbering.ts';
import { buildOfflineDocument, deductStock, type EditorLine, type OfflineDoc } from '../lib/offlineInvoice.ts';
import { loadCache, saveCache, refreshCache, cacheStatus, outbox, store, offlineDocToRender, type OfflineCache } from '../lib/offline.ts';
import { renderDocumentHtml, printHtml, previewHtml, type Paper } from '../lib/render.ts';
import { effectivePaper, setDevicePaper } from '../lib/printSettings.ts';
import PaperPicker from './PaperPicker.tsx';
import { creditCheck } from '../lib/credit.ts';
import { checkIssue, quotaStatus, type Entitlements } from '../lib/entitlements.ts';

interface Row { id: number; productId: string; name: string; qty: string; price: string; disc: string; tax: string; }
interface Product { id: string; name: string; sale_price: number; tax_rate: number; kind: string; }
interface Party { id: string; name: string; region?: string | null; creditLimitMinor?: number; outstandingMinor?: number; }
const blank = (id: number): Row => ({ id, productId: '', name: '', qty: '1', price: '0', disc: '0', tax: '0' });
const toMinor = (s: string) => Number(parseScaled(s, 2));
const localDate = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in the device's own timezone

export default function InvoiceEditor({ orgId }: { orgId: string }) {
  const [rows, setRows] = useState<Row[]>([blank(1)]);
  const [products, setProducts] = useState<Product[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [warehouseId, setWarehouseId] = useState<string | null>(null);
  const [partyId, setPartyId] = useState('');
  const [newParty, setNewParty] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [paper, setPaper] = useState(() => effectivePaper(store, orgId, loadCache(orgId)?.defaultPaper));
  const [ent, setEnt] = useState<Entitlements | null>(() => loadCache(orgId)?.ent ?? null);
  const [needConfirm, setNeedConfirm] = useState(false);
  const [loadErr, setLoadErr] = useState('');
  const [lastOffline, setLastOffline] = useState<{ doc: OfflineDoc; cache: OfflineCache } | null>(null);

  const applyCache = (c: OfflineCache) => {
    setProducts(c.products.map(p => ({ id: p.id, name: p.name, sale_price: p.salePriceMinor / 100, tax_rate: Number(p.taxRatePct), kind: p.kind })));
    setParties(c.parties); setWarehouseId(c.warehouseId); setPaper(effectivePaper(store, orgId, c.defaultPaper)); setEnt(c.ent ?? null);
  };
  useEffect(() => {
    (async () => {
      const c0 = loadCache(orgId); if (c0) applyCache(c0);      // works offline from the last cache
      const c = await refreshCache(orgId); setLoadErr(cacheStatus.error); if (c) applyCache(c);  // refreshes when online
    })();
  }, [orgId]);

  const set = (id: number, patch: Partial<Row>) => setRows(rs => rs.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const pick = (id: number, pid: string) => {
    const pr = products.find(x => x.id === pid);
    set(id, pr ? { productId: pid, name: pr.name, price: (Math.round(Number(pr.sale_price) * 100) / 100).toFixed(2), tax: String(pr.tax_rate) } : { productId: '' });
  };

  const { totals, error } = useMemo(() => {
    try {
      const inputs: LineInput[] = rows.map(r => ({ qty: r.qty, unitPriceMinor: toMinor(r.price), discountPct: r.disc, taxRatePct: r.tax }));
      return { totals: calcDocument(inputs), error: '' };
    } catch (e) { return { totals: null, error: (e as Error).message }; }
  }, [rows]);

  async function addParty() {
    if (!newParty.trim()) return;
    const { data, error: e } = await supabase.from('parties').insert({ org_id: orgId, name: newParty.trim() }).select('id,name').single();
    if (e) return setMsg({ ok: false, text: isNetworkError(e.message) ? 'You are offline. New customers can be added when online.' : e.message });
    setParties(ps => [...ps, data as Party]); setPartyId((data as Party).id); setNewParty('');
  }

  /** Issue with NO network: FEFO from cached stock, final device number, queued for sync. */
  function issueOffline(edLines: EditorLine[]) {
    const cache = loadCache(orgId);
    if (!cache || !cache.deviceCode) { setMsg({ ok: false, text: 'Offline billing needs a one-time setup: open the app once while online.' }); return; }
    const gate = checkIssue(cache.ent ?? null, outbox.pendingCount(), false);
    if (!gate.allowed) { setMsg({ ok: false, text: gate.message ?? 'Plan limit reached.' }); return; }
    try {
      const draft = buildOfflineDocument({ orgId, partyId: partyId || null, docNo: 'PENDING', clientUuid: crypto.randomUUID(), currency: 'PKR', issueDate: localDate(),
        lines: edLines, products: cache.products, stock: cache.stock, warehouseId: cache.warehouseId });
      const doc: OfflineDoc = { ...draft, docNo: nextDocNo(store, orgId, cache.deviceCode) };   // number only consumed once the invoice is valid
      outbox.enqueue('offline_invoice', { orgId, deviceCode: cache.deviceCode, doc }, doc.clientUuid);
      window.dispatchEvent(new Event('if-outbox-changed'));   // tell the sync bar immediately
      const next = { ...cache, stock: deductStock(cache.stock, doc.lines), parties: cache.parties.map(q => (q.id === doc.partyId ? { ...q, outstandingMinor: (q.outstandingMinor ?? 0) + doc.grandTotalMinor } : q)) };
      saveCache(orgId, next); setLastOffline({ doc, cache: next });
      setMsg({ ok: true, text: `Issued offline ${doc.docNo}. It will sync automatically when you are back online.` });
      setRows([blank(1)]);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }

  async function submit(issue: boolean, overOk = false) {
    if (!totals) return;
    if (issue && cc?.level === 'over' && !overOk) { setNeedConfirm(true); return; }   // advisory: ask once, never silently block or lose a sale
    setNeedConfirm(false);
    setBusy(true); setMsg(null); setLastOffline(null);
    if (issue && navigator.onLine) { const gate = checkIssue(loadCache(orgId)?.ent ?? ent, outbox.pendingCount(), true); if (!gate.allowed) { setMsg({ ok: false, text: gate.message ?? 'Plan limit reached.' }); setBusy(false); return; } }
    const ed: EditorLine[] = rows.map(r => ({ productId: r.productId || null, description: r.name, qty: r.qty, unitPriceMinor: toMinor(r.price), discountPct: r.disc, taxRatePct: r.tax }));
    const lines: DraftLine[] = ed.map(l => { const prod = products.find(p => p.id === l.productId); return { ...l, warehouseId: prod && prod.kind === 'goods' ? warehouseId : null }; });
    let id: string;
    try {
      if (!navigator.onLine) throw new Error('Failed to fetch');
      id = await saveDraft({ orgId, partyId: partyId || null, docType: 'sales_invoice', currency: 'PKR', lines });
    } catch (e) {
      const m = (e as Error).message;
      if (isNetworkError(m)) { if (issue) issueOffline(ed); else setMsg({ ok: false, text: 'You are offline. Use Issue to bill offline; drafts need a connection.' }); }
      else setMsg({ ok: false, text: m });
      setBusy(false); return;
    }
    try {
      if (issue) { const no = await issueDocument(id); setMsg({ ok: true, text: `Issued ${no}` }); } else setMsg({ ok: true, text: 'Draft saved' });
      setRows([blank(1)]); void refreshCache(orgId).then(c => { if (c) applyCache(c); });
    } catch (e) {
      const m = (e as Error).message;
      setMsg({ ok: false, text: isNetworkError(m) ? 'Connection lost. The draft is saved; open Documents to issue it later.' : m });
      if (m.includes('Plan limit')) { await supabase.from('documents').delete().eq('id', id); void refreshCache(orgId).then(c => { if (c) applyCache(c); }); }   // remove the draft we just made; show fresh usage
    }
    setBusy(false);
  }

  const cust = parties.find(q => q.id === partyId);
  const cc = cust && totals ? creditCheck(cust.creditLimitMinor ?? 0, cust.outstandingMinor ?? 0, totals.grandTotalMinor) : null;
  const out = (paper: Paper, mode: 'print' | 'preview') => {
    if (!lastOffline) return;
    const r = offlineDocToRender(lastOffline.doc, lastOffline.cache);
    const html = renderDocumentHtml(lastOffline.cache.org, r.doc, r.lines, paper);
    mode === 'print' ? printHtml(html) : previewHtml(html);
  };

  return (
    <div className="wrap">
      <h1>New sales invoice</h1>
      {loadErr && products.length === 0 && !/fetch|network/i.test(loadErr) && <p className="err">Could not load your products: {loadErr}</p>}
      {(() => { const q = quotaStatus(ent, outbox.pendingCount()); return q.level === 'near' || q.level === 'over' ? (
        <div className="line" style={{ borderColor: q.level === 'over' ? 'var(--bad)' : 'var(--line)' }}>
          <b>{q.level === 'over' ? 'Plan limit reached' : 'Close to your plan limit'}</b> ({q.used} of {q.limit} invoices this month)
          <div className="sub">{q.level === 'over' ? 'New invoices need an upgrade or next month. Invoices you already issued are never cancelled, and offline billing keeps a small allowance.' : 'Offline billing stays on in every plan.'}</div>
        </div>) : null; })()}
      {cust && cc && (cc.level === 'near' || cc.level === 'over') && (
        <div className="line" style={{ borderColor: cc.level === 'over' ? 'var(--bad)' : 'var(--line)' }}>
          <b>{cc.level === 'over' ? 'Over credit limit' : 'Close to credit limit'}</b> · {cust.name}
          <div className="sub">Limit {formatMinor(cust.creditLimitMinor ?? 0)} · owes {formatMinor(cust.outstandingMinor ?? 0)} · this invoice {formatMinor(totals?.grandTotalMinor ?? 0)} → {cc.level === 'over' ? `over by ${formatMinor(cc.overByMinor)}` : `${formatMinor(cc.remainingMinor)} left`}</div>
        </div>)}
      {lastOffline && (
        <div className="line" style={{ borderColor: 'var(--brand)' }}>
          <b>{lastOffline.doc.docNo}</b> · {formatMinor(lastOffline.doc.grandTotalMinor, lastOffline.doc.currency)}
          <div className="sub">Saved on this phone. It will sync automatically when you are back online.</div>
          <div style={{ marginTop: 8 }}><PaperPicker value={paper} onChange={id => { setDevicePaper(store, orgId, id); setPaper(id); }} /></div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button className="primary" onClick={() => out(paper, 'print')}>Print</button>
            <button onClick={() => out(paper, 'preview')}>Preview / share PDF</button>
          </div>
        </div>
      )}
      <div className="line">
        <label>Customer</label>
        <select value={partyId} onChange={e => { setPartyId(e.target.value); setNeedConfirm(false); }} style={{ width: '100%', minHeight: 44 }}>
          <option value="">Walk-in / none</option>
          {parties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input placeholder="Quick add customer" value={newParty} onChange={e => setNewParty(e.target.value)} />
          <button onClick={addParty}>Add</button>
        </div>
      </div>
      {rows.map((r, i) => (
        <div className="line" key={r.id}>
          {products.length > 0 && (
            <select value={r.productId} onChange={e => pick(r.id, e.target.value)} style={{ width: '100%', minHeight: 44, marginBottom: 8 }}>
              <option value="">Custom item / service</option>
              {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <label>Description #{i + 1}</label>
          <input value={r.name} onChange={e => set(r.id, { name: e.target.value })} />
          <div className="grid" style={{ marginTop: 8 }}>
            <div><label>Qty</label><input inputMode="decimal" value={r.qty} onChange={e => set(r.id, { qty: e.target.value })} /></div>
            <div><label>Price</label><input inputMode="decimal" value={r.price} onChange={e => set(r.id, { price: e.target.value })} /></div>
            <div><label>Disc %</label><input inputMode="decimal" value={r.disc} onChange={e => set(r.id, { disc: e.target.value })} /></div>
            <div><label>Tax %</label><input inputMode="decimal" value={r.tax} onChange={e => set(r.id, { tax: e.target.value })} /></div>
          </div>
          <div className="sub" style={{ marginTop: 6 }}>
            Line total: {totals ? formatMinor(totals.lines[i].totalMinor) : '—'}
            {rows.length > 1 && <button style={{ float: 'right', minHeight: 32 }} onClick={() => setRows(rs => rs.filter(x => x.id !== r.id))}>Remove</button>}
          </div>
        </div>
      ))}
      <button onClick={() => setRows(rs => [...rs, blank(Math.max(...rs.map(r => r.id)) + 1)])}>+ Add line</button>
      {error && <p className="err">{error}</p>}
      {msg && <p className={msg.ok ? 'sub' : 'err'}>{msg.text}</p>}
      {needConfirm && cc && (
        <div className="line err">Over the credit limit by {formatMinor(cc.overByMinor)}. Issue anyway?
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button className="primary" onClick={() => void submit(true, true)}>Issue anyway</button><button onClick={() => setNeedConfirm(false)}>Cancel</button></div>
        </div>)}
      <div className="totals"><div className="in">
        <div><div className="big">{totals ? formatMinor(totals.grandTotalMinor) : '—'}</div>
          <div className="sub">{totals && `Tax ${formatMinor(totals.taxTotalMinor)}`}</div></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button disabled={busy || !totals} onClick={() => submit(false)}>Save draft</button>
          <button className="primary" disabled={busy || !totals} onClick={() => submit(true)}>Issue</button>
        </div>
      </div></div>
    </div>
  );
}
