// Per-device invoice numbers so an invoice printed OFFLINE already carries its FINAL number.
// Format: INV-<deviceCode>-<counter>, e.g. INV-D1-00001. The server registers device codes, so two devices never collide.
import type { KV } from './outbox.ts';

export function nextDocNo(store: KV, orgId: string, deviceCode: string, prefix = 'INV', width = 5): string {
  const key = `if_ctr_${orgId}_${deviceCode}_${prefix}`;
  const n = (parseInt(store.getItem(key) ?? '0', 10) || 0) + 1;
  store.setItem(key, String(n));
  return `${prefix}-${deviceCode}-${String(n).padStart(width, '0')}`;
}
export const isDeviceDocNo = (no: string, deviceCode: string, prefix = 'INV') =>
  new RegExp(`^${prefix}-${deviceCode.replace(/[^A-Za-z0-9]/g, '')}-\\d{5,}$`).test(no);
