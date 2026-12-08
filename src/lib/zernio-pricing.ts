// Zernio's public price ladder for connected social accounts (USD per month),
// read on 2026-12-08 from zernio.com/pricing and docs.zernio.com/pricing/billing:
// graduated bands — accounts 1-10 at $6, 11-100 at $3, 101+ at $1 — minus a
// monthly $12 credit (= the 2 free accounts). Tax (VAT where it applies) and the
// card's IOF/FX spread come on top and are estimated separately.

export const ZERNIO_FREE_ACCOUNTS = 2;
export const ZERNIO_MONTHLY_CREDIT_USD = 12;
const BANDS: [upTo: number, usd: number][] = [
  [10, 6],
  [100, 3],
  [Infinity, 1],
];

/** Gross monthly price before the credit, for `n` accounts connected all month. */
export function zernioGrossUsd(n: number) {
  let total = 0;
  let from = 0;
  for (const [upTo, usd] of BANDS) {
    const inBand = Math.max(0, Math.min(n, upTo) - from);
    total += inBand * usd;
    from = upTo;
    if (n <= upTo) break;
  }
  return total;
}

/** What the card is charged per month for `n` accounts (after the $12 credit, before tax). */
export const zernioMonthlyUsd = (n: number) => Math.max(0, zernioGrossUsd(Math.max(0, Math.floor(n))) - ZERNIO_MONTHLY_CREDIT_USD);
