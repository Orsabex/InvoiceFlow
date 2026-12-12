// Protects unsynced invoices (they exist ONLY on this device until sync).
import type { Op } from './outbox.ts';

/** Asks the browser not to evict our data. Browsers decide by heuristics (e.g. Safari tends to grant it to Home-Screen web apps). */
export async function requestPersistence(): Promise<'persistent' | 'best-effort' | 'unsupported'> {
  try {
    const s = (navigator as Navigator & { storage?: StorageManager }).storage;
    if (!s?.persist || !s.persisted) return 'unsupported';
    if (await s.persisted()) return 'persistent';
    return (await s.persist()) ? 'persistent' : 'best-effort';
  } catch { return 'unsupported'; }
}

/** A plain JSON file the owner can save/share as a last-resort copy of invoices that have not synced yet. */
export function buildBackup(ops: Op[], now = new Date()): { filename: string; text: string } {
  return {
    filename: `invoiceflow-unsynced-${now.toISOString().slice(0, 10)}.json`,
    text: JSON.stringify({ app: 'InvoiceFlow', kind: 'unsynced-invoices', exportedAt: now.toISOString(), count: ops.length, ops }, null, 2),
  };
}

export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: filename.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
export const isStandalone = () => (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
