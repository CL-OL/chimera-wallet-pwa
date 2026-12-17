import { afterEach, describe, expect, it, vi } from 'vitest'
import { assetSupportsBankTransfer } from '../../lib/assets'

describe('assetSupportsBankTransfer', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('offers buying and selling USDT (ramp USDT-CX) by bank transfer on ramp', () => {
    vi.stubEnv('VITE_BANK_TRANSFER_PROVIDER', 'ramp')
    expect(assetSupportsBankTransfer('USDT', 'buy')).toBe(true)
    expect(assetSupportsBankTransfer('usdt', 'buy')).toBe(true)
    expect(assetSupportsBankTransfer('USDT', 'sell')).toBe(true)
  })

  it('offers only BTC on the legacy Chimera API, which has no USDT on-ramp', () => {
    vi.stubEnv('VITE_BANK_TRANSFER_PROVIDER', 'chimera')
    expect(assetSupportsBankTransfer('USDT', 'buy')).toBe(false)
    expect(assetSupportsBankTransfer('USDT', 'sell')).toBe(false)
    expect(assetSupportsBankTransfer('BTC', 'buy')).toBe(true)
    expect(assetSupportsBankTransfer('BTC', 'sell')).toBe(true)
  })

  it('offers BTC both ways on ramp, and no other asset', () => {
    vi.stubEnv('VITE_BANK_TRANSFER_PROVIDER', 'ramp')
    expect(assetSupportsBankTransfer('BTC', 'buy')).toBe(true)
    expect(assetSupportsBankTransfer('BTC', 'sell')).toBe(true)
    expect(assetSupportsBankTransfer('ETH', 'buy')).toBe(false)
  })
})
