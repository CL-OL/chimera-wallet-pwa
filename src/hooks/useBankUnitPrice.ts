import { useContext } from 'react'
import { ConfigContext } from '../providers/config'
import { FiatContext } from '../providers/fiat'
import { AssetPricesContext } from '../providers/assetPrices'

/**
 * The price of one whole unit of `asset` in the bank `currency`, for bank
 * transfers of assets other than BTC. 0 when unknown.
 *
 * FiatContext only prices BTC, so the asset's price in the display currency
 * (AssetPricesContext) is converted to the bank currency at BTC's cross rate.
 * The amount input and BankSend must use this same price, so the amount the
 * user sees is the amount the order is created for.
 */
export function useBankUnitPrice(): (asset: string, currency: string) => number {
  const { config } = useContext(ConfigContext)
  const { toFiat, toCurrency } = useContext(FiatContext)
  const { getPriceData } = useContext(AssetPricesContext)

  return (asset, currency) => {
    const rate = getPriceData(asset).rate
    if (!rate) return 0
    if (currency.toUpperCase() === String(config.fiat).toUpperCase()) return rate
    const btcInDisplayCurrency = toFiat(1e8)
    return btcInDisplayCurrency ? (rate * toCurrency(1e8, currency)) / btcInDisplayCurrency : 0
  }
}
