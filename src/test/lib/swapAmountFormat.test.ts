import { describe, expect, it } from 'vitest'
import { amountDisplayCandidates, formatSwapRate, swapRateDecimals } from '../../lib/swapAmountFormat'

describe('swapRateDecimals', () => {
  it('keeps every allowed digit for rates below 1', () => {
    expect(swapRateDecimals(0.00000932, 8)).toBe(8)
  })

  it('trades fraction digits for integer digits', () => {
    expect(swapRateDecimals(3.5, 6)).toBe(6)
    expect(swapRateDecimals(3456.12, 6)).toBe(4)
    expect(swapRateDecimals(107234.5, 6)).toBe(2)
    expect(swapRateDecimals(123456789, 8)).toBe(2)
  })

  it('never asks for more digits than the asset has', () => {
    expect(swapRateDecimals(1234567, 0)).toBe(0)
  })
})

describe('formatSwapRate', () => {
  it('shortens a large rate instead of printing 8 decimals', () => {
    expect(formatSwapRate(107234.12345678, 6)).toBe('107,234.12')
  })

  it('prints tiny rates in plain notation', () => {
    // String(1e-7) is "1e-7", which the formatter would read as 17.
    expect(formatSwapRate(1e-7, 8)).toBe('0.0000001')
  })

  it('shows 0 for an unusable rate', () => {
    expect(formatSwapRate(0, 8)).toBe('0')
    expect(formatSwapRate(Number.NaN, 8)).toBe('0')
  })
})

describe('amountDisplayCandidates', () => {
  it('starts with the full value and drops fraction digits from there', () => {
    expect(amountDisplayCandidates('1234567.12345678', 8)).toEqual([
      '1,234,567.12345678',
      '1,234,567.1234567',
      '1,234,567.123456',
      '1,234,567.12345',
      '1,234,567.1234',
      '1,234,567.123',
      '1,234,567.12',
      '1,234,567.1',
      '1,234,567',
    ])
  })

  it('never offers a rendering that reads as zero for a nonzero amount', () => {
    expect(amountDisplayCandidates('0.00012', 8)).toEqual(['0.00012', '0.0001'])
  })

  it('skips renderings that are no shorter', () => {
    expect(amountDisplayCandidates('5.5', 8)).toEqual(['5.5', '5'])
    expect(amountDisplayCandidates('0', 8)).toEqual(['0'])
  })
})
