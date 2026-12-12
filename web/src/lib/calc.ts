// Money engine. All amounts are integer MINOR units (paisa/cents) -> no float errors.
// Rounding: half away from zero, applied PER LINE; document totals are sums of rounded lines,
// so they always satisfy the DB rule: grand_total = subtotal - discount_total + tax_total.

export interface LineInput {
  qty: string;          // decimal string, up to 4 dp, e.g. "2.5"
  unitPriceMinor: number; // integer minor units
  discountPct?: string; // e.g. "10" or "2.5"
  taxRatePct?: string;  // e.g. "18"
}
export interface LineResult {
  grossMinor: number; discountMinor: number; netMinor: number; taxMinor: number; totalMinor: number;
}
export interface DocTotals {
  subtotalMinor: number; discountTotalMinor: number; taxTotalMinor: number; grandTotalMinor: number;
  lines: LineResult[];
}

/** Parse decimal string to integer scaled by 10^dp. Throws on bad input (never silently NaN). */
export function parseScaled(s: string | undefined, dp: number): bigint {
  const v = (s ?? '0').trim() === '' ? '0' : (s ?? '0').trim();
  if (!/^-?\d+(\.\d+)?$/.test(v)) throw new Error(`Invalid number: "${s}"`);
  const neg = v.startsWith('-');
  const [i, f = ''] = v.replace('-', '').split('.');
  if (f.length > dp) throw new Error(`Too many decimals (max ${dp}): "${s}"`);
  const n = BigInt(i + f.padEnd(dp, '0'));
  return neg ? -n : n;
}

/** Divide with half-away-from-zero rounding. */
export function divRound(n: bigint, d: bigint): bigint {
  const neg = (n < 0n) !== (d < 0n);
  const an = n < 0n ? -n : n, ad = d < 0n ? -d : d;
  const q = (an * 2n + ad) / (ad * 2n);
  return neg ? -q : q;
}

export function calcLine(l: LineInput): LineResult {
  if (!Number.isInteger(l.unitPriceMinor)) throw new Error('unitPriceMinor must be an integer');
  const qty = parseScaled(l.qty, 4);                 // x10^4
  const disc = parseScaled(l.discountPct, 4);        // % x10^4
  const tax = parseScaled(l.taxRatePct, 4);          // % x10^4
  const gross = divRound(BigInt(l.unitPriceMinor) * qty, 10_000n);
  const discount = divRound(gross * disc, 1_000_000n);
  const net = gross - discount;
  const taxAmt = divRound(net * tax, 1_000_000n);
  return {
    grossMinor: Number(gross), discountMinor: Number(discount), netMinor: Number(net),
    taxMinor: Number(taxAmt), totalMinor: Number(net + taxAmt),
  };
}

export function calcDocument(lines: LineInput[]): DocTotals {
  const rs = lines.map(calcLine);
  const sum = (f: (r: LineResult) => number) => rs.reduce((a, r) => a + f(r), 0);
  const subtotalMinor = sum(r => r.grossMinor);
  const discountTotalMinor = sum(r => r.discountMinor);
  const taxTotalMinor = sum(r => r.taxMinor);
  return { subtotalMinor, discountTotalMinor, taxTotalMinor,
           grandTotalMinor: subtotalMinor - discountTotalMinor + taxTotalMinor, lines: rs };
}

/** Display helper only (never used for calculation). Always shows exactly 2 decimals:
 *  ICU defaults some currencies (e.g. PKR) to 0 decimals, which would silently hide paisa on an invoice.
 *  Assumes 2-minor-unit currencies; zero/three-decimal currencies (JPY, KWD) need per-currency exponents later. */
export function formatMinor(minor: number, currency = 'PKR', locale = 'en-PK'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100);
}
