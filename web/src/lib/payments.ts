import { parseScaled } from './calc.ts';

export const SALES_TYPES = ['sales_invoice', 'tax_invoice', 'pos_receipt', 'export_invoice', 'debit_note'];
export const PURCHASE_TYPES = ['purchase_invoice'];
export const paymentDirection = (docType: string): 'in' | 'out' => (PURCHASE_TYPES.includes(docType) ? 'out' : 'in');

export type PaymentCheck = { ok: true; minor: number } | { ok: false; error: string };
/** Client-side check for fast feedback. The server re-validates everything. */
export function validatePayment(amount: string, balanceMinor: number): PaymentCheck {
  let minor: number;
  try { minor = Number(parseScaled(amount, 2)); } catch { return { ok: false, error: 'Enter a valid amount (max 2 decimals)' }; }
  if (minor <= 0) return { ok: false, error: 'Amount must be greater than zero' };
  if (minor > balanceMinor) return { ok: false, error: 'Amount is more than the balance due' };
  return { ok: true, minor };
}
