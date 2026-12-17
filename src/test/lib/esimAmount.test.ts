import { describe, expect, it } from 'vitest'
import { formatEsimAmount } from '../../lib/esims'

describe('formatEsimAmount', () => {
  it('shows a bitcoin amount in BTC, not sats, to the satoshi', () => {
    expect(formatEsimAmount({ asset: 'ARK-BTC', cryptoAmount: '0.00016200' })).toBe('0.000162 BTC')
    expect(formatEsimAmount({ asset: 'ARK-BTC', cryptoAmount: '0.00016201' })).toBe('0.00016201 BTC')
    expect(formatEsimAmount({ asset: 'ARK-BTC', cryptoAmount: '1' })).toBe('1 BTC')
  })

  it('shows a USDT amount in USDT', () => {
    expect(formatEsimAmount({ asset: 'USDT-CX', cryptoAmount: '15.001' })).toBe('15.001 USDT')
    expect(formatEsimAmount({ asset: 'USDT-CX', cryptoAmount: '15' })).toBe('15 USDT')
  })
})
