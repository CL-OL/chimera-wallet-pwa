import { useContext } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import '../../../lib/i18n'
import * as ramp from '../../../providers/ramp'
import * as esims from '../../../lib/esims'
import { ConfigContext } from '../../../providers/config'
import { FiatContext } from '../../../providers/fiat'
import { WalletContext } from '../../../providers/wallet'
import { Fiats } from '../../../lib/types'
import AppEsims from '../../../screens/Apps/Esims/Index'

// One BTC is worth 100,000 USD or 80,000 EUR here
const BTC_IN = { usd: 100_000, eur: 80_000 } as const

function Harness({ fiat }: { fiat: Fiats }) {
  const configDefaults = useContext(ConfigContext)
  const fiatDefaults = useContext(FiatContext)
  const walletDefaults = useContext(WalletContext)
  const rate = (currency: string) => BTC_IN[currency.toLowerCase() as keyof typeof BTC_IN] ?? 0
  const userRate = rate(fiat)
  return (
    <ConfigContext.Provider value={{ ...configDefaults, config: { ...configDefaults.config, fiat } }}>
      <FiatContext.Provider
        value={{
          ...fiatDefaults,
          fromCurrency: (amount, currency) => Math.round((amount / rate(currency)) * 1e8),
          toCurrency: (sats, currency) => (sats / 1e8) * rate(currency),
          toFiat: (sats = 0) => (sats / 1e8) * userRate,
        }}
      >
        <WalletContext.Provider value={{ ...walletDefaults, balance: 1_000_000, txs: [] }}>
          <AppEsims />
        </WalletContext.Provider>
      </FiatContext.Provider>
    </ConfigContext.Provider>
  )
}

beforeEach(() => {
  vi.spyOn(ramp, 'getEsimSettings').mockResolvedValue({
    purchase_enabled: true,
    available: 5,
    price: '15',
    fiat_currency: 'USD',
    assets: ['ARK-BTC'],
  })
  vi.spyOn(esims, 'syncEsims').mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('shows the price in USD with its value in the currency the user picked', async () => {
  render(<Harness fiat={Fiats.EUR} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Buy eSIM' }))

  expect(screen.getByText('15 USD')).toBeInTheDocument()
  expect(screen.getByText(/≈ €12\.00/)).toBeInTheDocument()
})

it('shows only the USD price when the user already uses USD', async () => {
  render(<Harness fiat={Fiats.USD} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Buy eSIM' }))

  expect(screen.getByText('15 USD')).toBeInTheDocument()
  expect(screen.queryByText(/≈/)).not.toBeInTheDocument()
})

it('links to the silent.link rates from the eSIMs page and the buy screen', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  render(<Harness fiat={Fiats.USD} />)

  fireEvent.click(await screen.findByRole('button', { name: 'More info' }))
  expect(open).toHaveBeenLastCalledWith('https://silent.link/rates', '_blank', 'noopener,noreferrer')

  fireEvent.click(screen.getByRole('button', { name: 'Buy eSIM' }))
  fireEvent.click(screen.getByRole('button', { name: 'More info' }))
  expect(open).toHaveBeenCalledTimes(2)
})
