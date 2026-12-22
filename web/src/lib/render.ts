// Pure HTML renderer for printed documents (A4 invoice, 80mm thermal receipt).
// Every dynamic value is HTML-escaped. All amounts are integer minor units.
import { formatMinor } from './calc.ts';

export type PaperSpec = { kind: 'sheet'; size: 'a4' | 'a5' } | { kind: 'roll'; mm: number };
export type Paper = string;   // 'a4' | 'a5' | 'roll:<mm>' (legacy 'thermal80' still understood)
export const MIN_ROLL_MM = 30;
export const MAX_ROLL_MM = 210;
/** Strict check used for settings input: only a4, a5 or roll:<30..210>. */
export function isValidPaperId(id: string): boolean {
  if (id === 'a4' || id === 'a5') return true;
  const m = /^roll:(\d{2,3})$/.exec(id); return !!m && Number(m[1]) >= MIN_ROLL_MM && Number(m[1]) <= MAX_ROLL_MM;
}
/** Lenient parser for rendering: anything unknown or out of range falls back to A4 (never a broken layout). */
export function parsePaper(id: string | null | undefined): PaperSpec {
  const v = (id ?? '').trim().toLowerCase();
  if (v === 'thermal80') return { kind: 'roll', mm: 80 };
  if (isValidPaperId(v)) return v.startsWith('roll:') ? { kind: 'roll', mm: Number(v.slice(5)) } : { kind: 'sheet', size: v as 'a4' | 'a5' };
  return { kind: 'sheet', size: 'a4' };
}
export const paperLabel = (id: string): string => { const p = parsePaper(id); return p.kind === 'roll' ? `Roll ${p.mm} mm` : p.size.toUpperCase(); };
export interface RenderOrg { name: string; address?: string | null; taxRegNo?: string | null; }
export interface RenderDoc {
  docNo: string | null; docType: string; status: string; issueDate: string | null; currency: string;
  partyName: string | null; subtotalMinor: number; discountMinor: number; taxMinor: number; grandMinor: number; paidMinor: number;
}
export interface RenderLine { description: string; qty: string; unitPriceMinor: number; discountMinor: number; taxRatePct: string; totalMinor: number; }

export const esc = (v: unknown): string =>
  String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

const TITLES: Record<string, string> = {
  sales_invoice: 'Invoice', tax_invoice: 'Tax Invoice', pos_receipt: 'Receipt', proforma: 'Proforma Invoice',
  quotation: 'Quotation', estimate: 'Estimate', credit_note: 'Credit Note', debit_note: 'Debit Note',
  sales_return: 'Sales Return', delivery_challan: 'Delivery Challan', purchase_invoice: 'Purchase Invoice',
};
const title = (t: string) => TITLES[t] ?? t.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

export function renderDocumentHtml(org: RenderOrg, doc: RenderDoc, lines: RenderLine[], paper: Paper): string {
  const m = (n: number) => esc(formatMinor(n, doc.currency));
  const notFinal = doc.status === 'draft' || doc.status === 'cancelled' || doc.status === 'reversed';
  const wm = notFinal ? `<div class="wm">${esc(doc.status.toUpperCase())}</div>` : '';
  const due = doc.grandMinor - doc.paidMinor;
  const head = `
    <h1>${esc(org.name)}</h1>
    ${org.address ? `<div class="muted">${esc(org.address)}</div>` : ''}
    ${org.taxRegNo ? `<div class="muted">Tax reg: ${esc(org.taxRegNo)}</div>` : ''}
    <h2>${esc(title(doc.docType))} ${esc(doc.docNo ?? '(no number — draft)')}</h2>
    <div class="muted">${esc(doc.issueDate ?? '')}${doc.partyName ? ` · ${esc(doc.partyName)}` : ''}</div>`;
  const totals = `
    <table class="tot">
      <tr><td>Subtotal</td><td class="r">${m(doc.subtotalMinor)}</td></tr>
      ${doc.discountMinor ? `<tr><td>Discount</td><td class="r">-${m(doc.discountMinor)}</td></tr>` : ''}
      ${doc.taxMinor ? `<tr><td>Tax</td><td class="r">${m(doc.taxMinor)}</td></tr>` : ''}
      <tr class="g"><td>Total</td><td class="r">${m(doc.grandMinor)}</td></tr>
      ${doc.paidMinor ? `<tr><td>Paid</td><td class="r">${m(doc.paidMinor)}</td></tr><tr><td>Balance due</td><td class="r">${m(due)}</td></tr>` : ''}
    </table>`;

  const spec = parsePaper(paper);
  if (spec.kind === 'roll') {
    const bodyMm = spec.mm - 6, small = spec.mm <= 60, big = spec.mm >= 100;
    const items = lines.map(l => `<div class="it"><div>${esc(l.description)}</div>
      <div class="row"><span>${esc(l.qty)} x ${m(l.unitPriceMinor)}</span><span>${m(l.totalMinor)}</span></div></div>`).join('');
    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(doc.docNo ?? 'Receipt')}</title><style>
      @page { size: ${spec.mm}mm auto; margin: 3mm; }
      body { width: ${bodyMm}mm; margin: 0 auto; font: ${small ? 11 : big ? 13 : 12}px/1.35 ui-monospace, Menlo, Consolas, monospace; color:#000; }
      h1 { font-size: ${small ? 13 : 15}px; text-align:center; margin: 0 0 2px; } h2 { font-size: ${small ? 12 : 13}px; text-align:center; margin: 6px 0 2px; }
      .muted { text-align:center; font-size: ${small ? 10 : 11}px; } .it { border-top: 1px dashed #000; padding: 3px 0; }
      .row { display:flex; justify-content:space-between; gap:6px; } .tot { width:100%; border-top:1px dashed #000; margin-top:4px; }
      .r { text-align:right; } .g td { font-weight:700; font-size:${small ? 13 : 14}px; } .wm { text-align:center; font-weight:700; border:1px solid #000; margin:4px 0; }
    </style></head><body>${wm}${head}<div style="margin-top:6px">${items}</div>${totals}<div class="muted" style="margin-top:8px">Thank you</div></body></html>`;
  }

  const a5 = spec.size === 'a5';
  const rows = lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.description)}</td><td class="r">${esc(l.qty)}</td>
      <td class="r">${m(l.unitPriceMinor)}</td><td class="r">${l.discountMinor ? m(l.discountMinor) : ''}</td>
      <td class="r">${esc(l.taxRatePct)}%</td><td class="r">${m(l.totalMinor)}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(doc.docNo ?? 'Document')}</title><style>
    @page { size: ${a5 ? 'A5' : 'A4'}; margin: ${a5 ? 10 : 14}mm; }
    body { font: ${a5 ? 12 : 13}px/1.45 system-ui, Segoe UI, Roboto, sans-serif; color:#0f172a; position:relative; }
    h1 { font-size: ${a5 ? 18 : 22}px; margin:0; } h2 { font-size: ${a5 ? 15 : 17}px; margin: 14px 0 2px; } .muted { color:#475569; }
    table { width:100%; border-collapse:collapse; margin-top:14px; } th { text-align:left; border-bottom:2px solid #0f172a; padding:6px 4px; }
    td { padding:6px 4px; border-bottom:1px solid #e2e8f0; } .r { text-align:right; }
    .tot { width: 50%; margin-left:auto; } .tot td { border:0; } .g td { font-weight:700; font-size:${a5 ? 14 : 16}px; border-top:2px solid #0f172a; }
    .wm { position:fixed; top:40%; left:0; right:0; text-align:center; font-size:${a5 ? 64 : 90}px; font-weight:800; color:rgba(185,28,28,.12); transform:rotate(-20deg); pointer-events:none; }
  </style></head><body>${wm}${head}
    <table><thead><tr><th>#</th><th>Description</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Disc</th><th class="r">Tax</th><th class="r">Total</th></tr></thead>
    <tbody>${rows}</tbody></table>${totals}</body></html>`;
}

/** Browser-only helpers. Printing support varies by device; Preview is the universal fallback (save/share as PDF). */
type CapGlobal = { isNativePlatform?: () => boolean; registerPlugin?: (name: string) => { printHtml: (o: { html: string; jobName: string; widthMm: number; heightMm: number }) => Promise<void> } };
/** The Capacitor global, only when running inside the Android app. */
const capacitor = (): CapGlobal | null => { const c = (globalThis as unknown as { Capacitor?: CapGlobal }).Capacitor; return c?.isNativePlatform?.() ? c : null; };

/** Paper size in mm taken from the @page rule of our own print HTML (A4, A5, or "<n>mm auto" for rolls). */
export function pageSizeMm(html: string): { w: number; h: number } {
  const m = /@page\s*\{\s*size:\s*([^;]+);/.exec(html); const v = (m?.[1] ?? '').trim().toLowerCase();
  if (v === 'a5') return { w: 148, h: 210 };
  const r = /^(\d+(?:\.\d+)?)mm\s+auto$/.exec(v); if (r) return { w: Number(r[1]), h: 297 };
  return { w: 210, h: 297 };
}

export function printHtml(html: string): void {
  const cap = capacitor();
  if (cap?.registerPlugin) {   // Android web views have no window.print(): hand the page to the native print service (see the InvoicePrint plugin in the APK workflow)
    const { w, h } = pageSizeMm(html);
    void cap.registerPlugin('InvoicePrint').printHtml({ html, jobName: 'InvoiceFlow', widthMm: Math.round(w), heightMm: Math.round(h) })
      .catch(e => window.alert(`Printing failed: ${e instanceof Error ? e.message : String(e)}`));
    return;
  }
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  f.onload = () => { f.contentWindow?.focus(); f.contentWindow?.print(); setTimeout(() => f.remove(), 60_000); };
  f.srcdoc = html;
}
/** In the Android app a new browser window is not available: show the page in a full-screen layer with Print and Close. */
function showOverlay(html: string): void {
  const box = document.createElement('div'); box.style.cssText = 'position:fixed;inset:0;z-index:100;background:#fff;display:flex;flex-direction:column;padding-top:var(--safe-top)';
  const bar = document.createElement('div'); bar.style.cssText = 'display:flex;gap:8px;padding:8px 12px;border-bottom:1px solid #e2e8f0';
  const mk = (label: string, fn: () => void) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; return b; };
  bar.append(mk('Print', () => printHtml(html)), mk('Close', () => box.remove()));
  const f = document.createElement('iframe'); f.style.cssText = 'flex:1;border:0;width:100%'; f.srcdoc = html;
  box.append(bar, f); document.body.appendChild(box);
}
export function previewHtml(html: string): void {
  if (capacitor()) { showOverlay(html); return; }
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
