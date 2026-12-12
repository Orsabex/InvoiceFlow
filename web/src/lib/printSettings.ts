// Which paper to print on. Order of precedence: this DEVICE's choice -> the COMPANY default -> A4.
// A device choice matters because each phone/PC can have a different printer attached.
import type { KV } from './outbox.ts';
import { isValidPaperId } from './render.ts';

const key = (orgId: string) => `if_paper_${orgId}`;
export function getDevicePaper(store: KV, orgId: string): string | null {
  const v = store.getItem(key(orgId)); return v && isValidPaperId(v) ? v : null;
}
export function setDevicePaper(store: KV, orgId: string, id: string | null): void {
  if (id === null) store.removeItem(key(orgId)); else if (isValidPaperId(id)) store.setItem(key(orgId), id);
}
export function effectivePaper(store: KV, orgId: string, companyDefault?: string | null): string {
  return getDevicePaper(store, orgId) ?? (companyDefault && isValidPaperId(companyDefault) ? companyDefault : 'a4');
}
/** Turns the picker UI (preset or custom mm) into a validated paper id, or an error message. */
export function paperFromPicker(preset: string, customMm: string): { ok: true; id: string } | { ok: false; error: string } {
  if (preset !== 'custom') return isValidPaperId(preset) ? { ok: true, id: preset } : { ok: false, error: 'Unknown paper size' };
  if (!/^\d{2,3}$/.test(customMm.trim())) return { ok: false, error: 'Enter the roll width in whole millimetres (30 to 210)' };
  const id = `roll:${Number(customMm.trim())}`;
  return isValidPaperId(id) ? { ok: true, id } : { ok: false, error: 'Roll width must be between 30 and 210 mm' };
}
