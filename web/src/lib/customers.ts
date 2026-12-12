import { parseScaled } from './calc.ts';
export interface CustomerInput { name: string; phone: string; region: string; creditLimit: string; }
export interface CustomerValue { name: string; phone: string | null; region: string | null; creditLimitMinor: number; }
export function validateCustomer(i: CustomerInput): { ok: true; value: CustomerValue } | { ok: false; error: string } {
  const name = i.name.trim(); if (!name) return { ok: false, error: 'Customer name is required' };
  let limit = 0n; try { limit = parseScaled(i.creditLimit.trim() === '' ? '0' : i.creditLimit, 2); } catch { return { ok: false, error: 'Credit limit must be a number with at most 2 decimals' }; }
  if (limit < 0n) return { ok: false, error: 'Credit limit cannot be negative' };
  return { ok: true, value: { name, phone: i.phone.trim() || null, region: i.region.trim() || null, creditLimitMinor: Number(limit) } };
}
