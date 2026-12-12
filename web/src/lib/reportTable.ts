// Generic table export/print for the smaller reports (ageing, stock & expiry). Pure functions.
import { esc } from './render.ts';
import { csvText } from './reports.ts';

export interface TableRow { cells: string[]; csv?: string[]; style?: 'normal' | 'group' | 'subtotal' | 'total' | 'alert'; }
const isPlainNumber = (c: string) => /^-?\d+(\.\d+)?$/.test(c);

/** Plain numbers stay numbers (negatives included); text is spreadsheet-safe. */
export function tableToCsv(headers: string[], rows: TableRow[]): string {
  const line = (cells: string[]) => cells.map(c => (isPlainNumber(c) ? c : csvText(c))).join(',');
  return [line(headers), ...rows.map(r => line(r.csv ?? r.cells))].join('\r\n') + '\r\n';
}

export function renderTableHtml(org: string, title: string, range: string, headers: string[], rows: TableRow[], printedBy: string, now: string): string {
  const th = headers.map((h, i) => `<th class="${i ? 'r' : ''}">${esc(h)}</th>`).join('');
  const body = rows.map(r => `<tr class="${r.style ?? 'normal'}">${r.cells.map((c, i) => `<td class="${i ? 'r' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: A4 landscape; margin: 12mm; } body { font: 12px/1.4 system-ui, Segoe UI, Roboto, sans-serif; color:#0f172a; }
    h1 { font-size: 18px; margin:0 } .muted { color:#475569 } table { width:100%; border-collapse:collapse; margin-top:10px }
    th { text-align:left; border-bottom:2px solid #0f172a; padding:4px } td { padding:3px 4px; border-bottom:1px dotted #94a3b8 } .r { text-align:right }
    .group td { font-weight:700; border-bottom:1px solid #0f172a } .subtotal td { font-weight:700; color:#1d4ed8 } .total td { font-weight:800; border-top:2px solid #0f172a } .alert td { color:#b91c1c; font-weight:700 }
    .foot { margin-top:14px; border-top:1px solid #0f172a; padding-top:6px; color:#0f766e }
  </style></head><body><h1>${esc(org)}</h1><div>${esc(title)}</div><div class="muted">${esc(range)}</div>
  <table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table><div class="foot">Printed by: ${esc(printedBy)} · ${esc(now)}</div></body></html>`;
}
