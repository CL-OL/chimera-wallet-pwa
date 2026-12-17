import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import InlineAmountInput from '../../components/InlineAmountInput'
import InputAmount from '../../components/InputAmount'
import Keyboard from '../../components/Keyboard'
import { ConfigContext } from '../../providers/config'
import { FiatContext } from '../../providers/fiat'
import { AssetPricesContext } from '../../providers/assetPrices'
import { WalletContext } from '../../providers/wallet'
import { mockConfigContextValue, mockFiatContextValue } from '../screens/mocks'
import type { AssetOption } from '../../lib/types'

// The wrapped-asset ids come from env vars; map the test id to USDT directly
vi.mock('../../lib/assets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/assets')>()
  return {
    ...actual,
    getAssetSymbolByAssetId: (id: string) => (id === 'usdt-id' ? 'USDT' : undefined),
  }
})

const TOGGLE = { name: 'Toggle between crypto and fiat' }

const fiat = {
  ...mockFiatContextValue,
  fromCurrency: (amount: number) => amount,
  toCurrency: (amount: number) => amount,
}

const usdt: AssetOption = {
  assetId: 'usdt-id',
  name: 'Tether',
  ticker: 'USDT',
  balance: BigInt(50_000_000),
  decimals: 6,
}

const withProviders = (rate: number, children: JSX.Element) => (
  <ConfigContext.Provider value={mockConfigContextValue as any}>
    <FiatContext.Provider value={fiat as any}>
      <WalletContext.Provider value={{ balance: 0 } as any}>
        <AssetPricesContext.Provider value={{ getPriceData: () => ({ rate }), loading: false }}>
          {children}
        </AssetPricesContext.Provider>
      </WalletContext.Provider>
    </FiatContext.Provider>
  </ConfigContext.Provider>
)

describe('InlineAmountInput bank transfer of a non-bitcoin asset', () => {
  const renderBank = (rate: number, onChange = vi.fn()) =>
    render(
      withProviders(
        rate,
        <InlineAmountInput variant='v2' asset='USDT' bankCurrency='EUR' value={0} onChange={onChange} />,
      ),
    )

  it('converts the asset to the bank currency at the asset price, not bitcoin', () => {
    const onChange = vi.fn()
    renderBank(0.9, onChange)

    expect(screen.getByRole('button', TOGGLE)).toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '10' } })

    // 10 USDT at 0.9 EUR each
    expect(onChange).toHaveBeenLastCalledWith(9)
  })

  it('is typed in the bank currency when the asset has no price', () => {
    const onChange = vi.fn()
    renderBank(0, onChange)

    expect(screen.queryByRole('button', TOGGLE)).not.toBeInTheDocument()
    expect(screen.getByText('EUR')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '5' } })
    expect(onChange).toHaveBeenLastCalledWith(5)
  })
})

describe('InputAmount fiat toggle', () => {
  it('lets an asset amount be typed in fiat and reports it in asset units', () => {
    const onChange = vi.fn()
    render(withProviders(0.9, <InputAmount asset={usdt} value='' onChange={onChange} />))

    fireEvent.click(screen.getByRole('button', TOGGLE))
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '9' } })

    expect(onChange).toHaveBeenLastCalledWith('10')
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('9')
  })

  it('offers no toggle for an asset without a price', () => {
    render(withProviders(0, <InputAmount asset={usdt} value='' onChange={() => {}} />))
    expect(screen.queryByRole('button', TOGGLE)).not.toBeInTheDocument()
  })
})

describe('Keyboard fiat toggle', () => {
  it('lets an asset amount be typed in fiat and saves it in asset units', () => {
    const onSave = vi.fn()
    render(withProviders(0.5, <Keyboard asset={usdt} back={() => {}} onSave={onSave} hideBalance />))

    fireEvent.click(screen.getByLabelText('Toggle currency'))
    fireEvent.click(screen.getByTestId('keyboard-5'))
    fireEvent.click(screen.getByText('Save'))

    // 5 fiat at 0.5 per USDT
    expect(onSave).toHaveBeenCalledWith('10')
  })

  it('offers no toggle for an asset without a price', () => {
    render(withProviders(0, <Keyboard asset={usdt} back={() => {}} onSave={() => {}} hideBalance />))
    // The header keeps its aux slot, just without the swap icon
    expect(screen.getByTestId('header-aux-btn').querySelector('svg')).toBeNull()
  })
})
