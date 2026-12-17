/**
 * Number formatting for the asset swap screen, where values sit in fixed-width
 * spots (the amount boxes, the rate row) and must never be cut off.
 */
import { prettyAssetNumber } from './assets'

/** Digits a swap rate is shown with in total, so a large rate doesn't also
 * carry 8 fraction digits ("107,234.12345678" reads as "107,234.12"). */
const RATE_SIGNIFICANT_DIGITS = 8
const RATE_MIN_DECIMALS = 2

/** Fraction digits for a rate: all `maxDecimals` below 1, fewer as the integer part grows. */
export const swapRateDecimals = (rate: number, maxDecimals: number): number => {
  if (!(rate >= 1)) return maxDecimals
  const integerDigits = Math.floor(Math.log10(rate)) + 1
  return Math.max(Math.min(RATE_MIN_DECIMALS, maxDecimals), Math.min(maxDecimals, RATE_SIGNIFICANT_DIGITS - integerDigits))
}

/** A swap rate for display, rounded to `swapRateDecimals`, with grouping. */
export const formatSwapRate = (rate: number, maxDecimals: number): string => {
  if (!Number.isFinite(rate) || rate <= 0) return '0'
  const decimals = swapRateDecimals(rate, maxDecimals)
  // toFixed, not String(): a tiny rate stringifies as "1e-7", which the
  // formatter below would misread.
  return prettyAssetNumber(rate.toFixed(Math.min(decimals, 100)), decimals)
}

/**
 * Ever shorter renderings of a decimal amount, from `maxDecimals` fraction
 * digits down, for a box too narrow to show it in full. A rendering that would
 * read as zero for a nonzero amount is never offered.
 */
export const amountDisplayCandidates = (display: string, maxDecimals: number): string[] => {
  const full = prettyAssetNumber(display, maxDecimals)
  const candidates = [full]
  const nonzero = /[1-9]/.test(full)
  for (let decimals = maxDecimals - 1; decimals >= 0; decimals--) {
    const shorter = prettyAssetNumber(display, decimals)
    if (nonzero && !/[1-9]/.test(shorter)) break
    if (shorter !== candidates[candidates.length - 1]) candidates.push(shorter)
  }
  return candidates
}
