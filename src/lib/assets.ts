// Asset configuration for use throughout the application
// Colors defined as CSS variables (--asset-*) in tokens.css

import { getBankTransferProvider, type BankTransferProviderName } from './bankTransferProvider'

export interface AssetConfig {
  symbol: string
  name: string
  color: string // CSS variable name (without var())
  precision: number
  comingSoon?: boolean
  /**
   * Proprietary token with no public market, so there is no 24h price movement
   * to report. Suppresses the up/down indicator rather than letting a missing
   * feed render as a flat "0.00%" rise.
   */
  noMarketData?: boolean
}

export const ASSETS = {
  BTC: {
    symbol: 'BTC',
    name: 'Bitcoin',
    color: 'asset-btc',
    precision: 8,
  },
  USDT: {
    symbol: 'USDT',
    name: 'Tether',
    color: 'asset-usdt',
    precision: 6,
  },
  ETH: {
    symbol: 'ETH',
    name: 'Ethereum',
    color: 'asset-eth',
    precision: 18,
  },
  TRX: {
    symbol: 'TRX',
    name: 'TRON',
    color: 'asset-trx',
    precision: 6,
  },
  POL: {
    symbol: 'POL',
    name: 'Polygon',
    color: 'asset-matic',
    precision: 18,
  },
  CEXT: {
    symbol: 'CEXT',
    name: 'Chimera',
    color: 'asset-cext',
    precision: 18,
    comingSoon: true,
    noMarketData: true,
  },
} as const

export type AssetSymbol = keyof typeof ASSETS

/**
 * Most fraction digits a balance is displayed with, whatever the asset's
 * on-chain precision. Matches BTC (8) so every asset row reads the same; the
 * config `precision` still governs unit conversion.
 */
export const BALANCE_DISPLAY_DECIMALS = 8

/** Formats a balance with 2 to BALANCE_DISPLAY_DECIMALS fraction digits, truncating extra digits. */
export const formatBalanceDisplay = (value: number, precision: number, locale: string): string =>
  value.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.max(2, Math.min(precision, BALANCE_DISPLAY_DECIMALS)),
    roundingMode: 'trunc',
  })

export interface EnabledAssets {
  assets: AssetConfig[]
  /** Symbols listed in the env var that aren't in ASSETS — a config typo. */
  unknown: string[]
}

/**
 * Parse `VITE_ENABLED_ASSETS` — a comma-separated list of asset symbols.
 *
 * Unknown symbols are reported rather than dropped: silently ignoring a typo
 * would hide an asset the deployment meant to launch, with nothing to show for
 * it. requiredConfig.ts turns that into a boot failure.
 *
 * The result is ordered by the ASSETS declaration order above, not by the order
 * in the env var, so rewriting the variable can't reshuffle the home list or
 * the asset pickers.
 */
export const parseEnabledAssets = (raw: string | undefined): EnabledAssets => {
  const symbols = (raw ?? '')
    .split(',')
    .map((symbol) => symbol.trim().toUpperCase())
    .filter(Boolean)

  const known = Object.keys(ASSETS) as AssetSymbol[]
  const isKnown = (symbol: string): symbol is AssetSymbol => (known as string[]).includes(symbol)

  const unknown = symbols.filter((symbol) => !isKnown(symbol))
  const enabled = new Set(symbols.filter(isKnown))

  return {
    assets: known.filter((symbol) => enabled.has(symbol)).map((symbol) => ASSETS[symbol] as AssetConfig),
    unknown,
  }
}

const enabledAssets = parseEnabledAssets(import.meta.env.VITE_ENABLED_ASSETS)

// The single list of assets the wallet offers. Everything user-facing reads
// from here — the home list, the send/receive asset pickers and the balances
// computed for them — so an asset is shown everywhere or nowhere.
//
// BTC uses the Ark/Lightning/Bitcoin flows; the others are bridged to/from
// their native chains via the Arkade Wrap API. Every asset stays defined in
// ASSETS above (so existing balances, transactions and price lookups still
// resolve by symbol) whether or not this build offers it.
//
// Which ones are offered is per-environment, via VITE_ENABLED_ASSETS: staging
// runs the full set so the bridged assets can be exercised, while production
// lists only what has actually launched. There is deliberately no default — a
// silent fallback would let a misconfigured production build quietly expose
// assets that aren't live yet — so a missing or empty value leaves this array
// empty and requiredConfig.ts blocks the app at boot.
//
// Launching an asset is therefore a deployment change, not a code change: add
// its symbol to the env var. `comingSoon` is a separate axis, set per asset in
// ASSETS — an enabled asset that is still `comingSoon` shows on the home list
// with a "Coming Soon" badge but can't be selected to send or receive (see
// AssetList.tsx and AssetSelector.tsx). getHomeAssetList()'s balance filter
// below then decides whether an enabled asset shows on the home list
// specifically.
export const ASSET_LIST: AssetConfig[] = enabledAssets.assets

/** Symbols listed in VITE_ENABLED_ASSETS that this build doesn't recognise. */
export const getUnknownEnabledAssetSymbols = (): string[] => enabledAssets.unknown

/** A bank transfer's direction: `buy` is a deposit (fiat in, crypto out to the wallet), `sell` a withdrawal. */
export type BankTransferDirection = 'buy' | 'sell'

// Assets the fiat bank transfer flow is offered for, per backend and
// direction. Every other asset can only be moved over Arkade or its native
// chain. ramp-system sells USDT as an Arkade asset (its `USDT-CX` ticker, see
// providers/ramp.ts::toArkadeTicker), so it can be bought and sold by bank
// transfer there: a sale is funded by an Arkade asset transfer
// (lib/bankWithdrawalFlow). The legacy Chimera API only does BTC.
const BANK_TRANSFER_SYMBOLS: Record<BankTransferProviderName, Record<BankTransferDirection, AssetSymbol[]>> = {
  chimera: { buy: ['BTC'], sell: ['BTC'] },
  ramp: { buy: ['BTC', 'USDT'], sell: ['BTC', 'USDT'] },
}

/** Whether the bank transfer flow should be offered for an asset symbol in a direction. */
export const assetSupportsBankTransfer = (symbol: string, direction: BankTransferDirection): boolean =>
  BANK_TRANSFER_SYMBOLS[getBankTransferProvider()][direction].includes(symbol.toUpperCase() as AssetSymbol)

/** Assets selectable inside the bank transfer screens for a direction (BankReceive buys, BankSend sells). */
export const getBankTransferAssetList = (direction: BankTransferDirection): AssetConfig[] =>
  ASSET_LIST.filter((asset) => !asset.comingSoon && assetSupportsBankTransfer(asset.symbol, direction))

// Assets that stay on the home list even with a zero balance: BTC (always
// held/usable) and CEXT (shown "Coming Soon" regardless of balance). Every
// other listed asset only appears on the home list once the wallet holds a
// nonzero balance of it — send/receive asset pickers are unaffected and
// always show the full ASSET_LIST (see AssetSelector).
const ALWAYS_VISIBLE_HOME_SYMBOLS: AssetSymbol[] = ['BTC', 'CEXT']

/**
 * Home-list asset filter: always-visible symbols, plus anything else the
 * wallet holds a nonzero balance of. `balances` maps symbol -> balance.
 */
export const getHomeAssetList = (balances: Partial<Record<AssetSymbol, number>>): AssetConfig[] =>
  ASSET_LIST.filter((asset) => {
    const symbol = asset.symbol as AssetSymbol
    return ALWAYS_VISIBLE_HOME_SYMBOLS.includes(symbol) || (balances[symbol] ?? 0) > 0
  })

export const getAssetConfig = (symbol: string): AssetConfig | undefined => {
  return ASSETS[symbol.toUpperCase() as AssetSymbol]
}

/** Like `getAssetConfig` but throws a descriptive error if the symbol is not found. */
export const requireAssetConfig = (symbol: string): AssetConfig => {
  const config = getAssetConfig(symbol)
  if (!config) throw new Error(`Unknown asset symbol: "${symbol}"`)
  return config
}

export const getAssetColor = (symbol: string): string => {
  return getAssetConfig(symbol)?.color || 'grey'
}

// Arkade wrapped asset IDs per symbol. These are environment-specific (staging
// vs production) and are provided via VITE_ARKADE_* env vars. BTC is native and
// has no wrapped asset.
const WRAPPED_ASSET_IDS: Partial<Record<AssetSymbol, string | undefined>> = {
  ETH: import.meta.env.VITE_ARKADE_ETH,
  USDT: import.meta.env.VITE_ARKADE_USDT,
  TRX: import.meta.env.VITE_ARKADE_TRX,
  POL: import.meta.env.VITE_ARKADE_POL,
  CEXT: import.meta.env.VITE_ARKADE_CEXT,
}

/** The Arkade wrapped asset ID for a symbol, or undefined if not wrapped/unset. */
export const getWrappedAssetId = (symbol: string): string | undefined => {
  return WRAPPED_ASSET_IDS[symbol.toUpperCase() as AssetSymbol]
}

// Symbols held as Arkade wrapped assets. Taken from the keys above, so it stays
// true whether or not the corresponding env var happens to be set — unlike
// getWrappedAssetId(), which cannot tell "not a wrapped asset" from "wrapped but
// unconfigured".
const WRAPPED_ASSET_SYMBOLS = Object.keys(WRAPPED_ASSET_IDS) as AssetSymbol[]

/**
 * The `VITE_ARKADE_*` env vars this build actually needs, derived from the
 * assets it offers rather than listed by hand.
 *
 * An asset this environment doesn't enable (absent from VITE_ENABLED_ASSETS) or
 * one still `comingSoon` cannot be held or moved, so its id is not needed to
 * boot. Hardcoding all of them meant production — where only BTC is live and
 * CEXT is "Coming Soon" — failed its startup check over ids for assets that are
 * switched off.
 *
 * Launching an asset stays a one-line change: add its symbol to
 * VITE_ENABLED_ASSETS (and drop `comingSoon` if set), and its id becomes
 * required for that environment automatically.
 */
export const getRequiredAssetIdEnvVars = (): string[] =>
  ASSET_LIST.filter(
    (asset) => !asset.comingSoon && WRAPPED_ASSET_SYMBOLS.includes(asset.symbol.toUpperCase() as AssetSymbol),
  ).map((asset) => `VITE_ARKADE_${asset.symbol.toUpperCase()}`)

/** Reverse lookup: the app symbol for a given Arkade wrapped asset ID. */
export const getAssetSymbolByAssetId = (assetId: string): AssetSymbol | undefined => {
  for (const [symbol, id] of Object.entries(WRAPPED_ASSET_IDS)) {
    if (id && id === assetId) return symbol as AssetSymbol
  }
  return undefined
}

/**
 * The asset ids this build vouches for on its own: the configured Arkade
 * wrapped-asset ids. They count as verified without the asset registry, so our
 * own assets never read as "Unverified" when the registry is unreachable.
 */
export const getBuiltInVerifiedAssetIds = (): string[] =>
  Object.values(WRAPPED_ASSET_IDS).filter((id): id is string => Boolean(id))

/** A held Arkade asset that has no row of its own in ASSET_LIST. */
export interface UnlistedAsset {
  assetId: string
  amount: bigint
  name?: string
  ticker?: string
  icon?: string
  decimals: number
}

/**
 * Held assets the home list has no ASSET_LIST row for — anything the wallet
 * received that isn't one of this build's offered wrapped assets.
 *
 * Described from on-chain metadata only. A token calling itself "USDT" must not
 * pick up USDT's config, icon or price: trust is decided by asset id, never by
 * ticker or name.
 */
export const getUnlistedHeldAssets = (
  balances: { assetId: string; amount: bigint }[],
  metadata: Map<string, { metadata?: { name?: unknown; ticker?: unknown; icon?: unknown; decimals?: unknown } }>,
): UnlistedAsset[] => {
  const listedIds = new Set(
    ASSET_LIST.map((asset) => getWrappedAssetId(asset.symbol)).filter((id): id is string => Boolean(id)),
  )
  return balances
    .filter((balance) => balance.amount > BigInt(0) && !listedIds.has(balance.assetId))
    .map(({ assetId, amount }) => {
      const meta = metadata.get(assetId)?.metadata
      const decimals = typeof meta?.decimals === 'number' ? meta.decimals : 8
      return {
        assetId,
        amount,
        name: typeof meta?.name === 'string' ? meta.name : undefined,
        ticker: typeof meta?.ticker === 'string' ? meta.ticker : undefined,
        icon: typeof meta?.icon === 'string' ? meta.icon : undefined,
        decimals,
      }
    })
}

/**
 * Display ticker for a symbol — the plain symbol, for every asset.
 *
 * Wrapped Arkade assets used to be shown with a `-CX` suffix (ETH -> ETH-CX,
 * CEXT -> CEXT-CX). That suffix is an internal settlement detail and is no
 * longer surfaced anywhere in the UI, so this is now identity-plus-uppercase.
 * Kept as the single seam every screen already calls, rather than inlining
 * `.toUpperCase()` at each call site, so display naming stays changeable in
 * one place.
 *
 * Note this is display only — the wire tickers sent to ramp-system
 * (`USDT` -> `USDT-CX`, see providers/ramp.ts::toArkadeTicker) are a separate mapping
 * and must keep their suffix.
 */
export const getDisplayTicker = (symbol: string): string => symbol.toUpperCase()

import Decimal from 'decimal.js'

/** Convert a base-unit asset amount to a human-readable number using its decimals. */
export const wrappedAmountToNumber = (amount: bigint, decimals: number): number => {
  return new Decimal(amount.toString()).div(Decimal.pow(10, decimals)).toNumber()
}

const DEFAULT_DECIMALS = 8
export const MAX_DECIMALS = 18

export function isValidAssetId(id: string) {
  return /^[0-9a-fA-F]{68}$/.test(id)
}

export const isValidDecimals = (d: number): boolean => Number.isInteger(d) && d >= 0 && d <= MAX_DECIMALS

export function unitsToCents(units: string, decimals = DEFAULT_DECIMALS): bigint {
  if (!units || units === '') return BigInt(0)
  if (!isValidDecimals(decimals)) return BigInt(units)
  const [integer, fraction = ''] = units.split('.')
  const paddedFraction = fraction.padEnd(decimals, '0').slice(0, decimals)
  return BigInt(integer + paddedFraction) // string + string
}

export function centsToUnits(cents: bigint, decimals = DEFAULT_DECIMALS): string {
  if (!isValidDecimals(decimals)) return cents.toString()
  if (cents === BigInt(0)) return '0'

  const negative = cents < BigInt(0)
  const digits = (negative ? -cents : cents).toString()
  if (decimals === 0) return `${negative ? '-' : ''}${digits}`
  const paddedDigits = digits.padStart(decimals + 1, '0')
  const integer = paddedDigits.slice(0, -decimals) || '0'
  const fraction = paddedDigits.slice(-decimals).replace(/0+$/, '')
  return `${negative ? '-' : ''}${integer}${fraction ? `.${fraction}` : ''}`
}

export const truncatedAssetId = (id: string): string => {
  if (!id || id.length < 24) return ''
  return `${id.slice(0, 12)}...${id.slice(-12)}`
}

const hideDots = (value: bigint): string => {
  const str = value.toString()
  const length = str.length * 2 > 6 ? str.length * 2 : 6
  return '·'.repeat(length)
}

export const prettyAssetAmountHide = (value: bigint, suffix: string): string => {
  if (!value) return ''
  const dots = hideDots(value)
  return suffix ? `${dots} ${suffix}` : dots
}

export const prettyAssetNumber = (num?: string | number, maximumFractionDigits = DEFAULT_DECIMALS): string => {
  if (num === undefined || num === null) return '0'
  if (typeof num === 'number') num = num.toString()
  let [integer, fraction = ''] = num.split('.')
  integer = integer.replace(/[^0-9-]+/g, '') // remove non-digit and non-negative sign characters
  const negative = integer === '-0'
  const paddedFraction = fraction
    .padEnd(maximumFractionDigits, '0') // fill with zeros to ensure consistent formatting
    .slice(0, maximumFractionDigits) // slice to the desired number of decimals
    .replace(/0+$/, '') // remove trailing zeros
    .replace(/\.$/, '') // if the number ends with a dot, remove it
  return `${negative ? '-' : ''}${BigInt(integer).toLocaleString()}${paddedFraction ? `.${paddedFraction}` : ''}`
}

export const prettyAssetAmount = (cents: bigint, decimals: number, tidy = false): string => {
  const realDecimals = isValidDecimals(decimals) ? decimals : 0

  if (!tidy) return prettyAssetNumber(centsToUnits(cents, realDecimals), realDecimals)

  const billion = 10 ** 9
  const million = 10 ** 6
  const thousand = 10 ** 3
  const trillion = 10 ** 12
  const tenthousand = 10 ** 4
  const strUnits = centsToUnits(cents, realDecimals)

  const safeToUseNumber = cents < BigInt(Number.MAX_SAFE_INTEGER) && cents > BigInt(Number.MIN_SAFE_INTEGER)

  if (safeToUseNumber) {
    const units = Number(centsToUnits(cents, realDecimals))
    const absoluteUnits = units < 0 ? -units : units
    if (absoluteUnits >= trillion) {
      return `${prettyAssetNumber(units / trillion, 0)}T`
    } else if (absoluteUnits >= billion) {
      return `${prettyAssetNumber(units / billion, 0)}B`
    } else if (absoluteUnits >= million) {
      return `${prettyAssetNumber(units / million, 0)}M`
    } else if (absoluteUnits >= tenthousand) {
      return `${prettyAssetNumber(units / thousand, 0)}K`
    } else {
      return `${prettyAssetNumber(units, realDecimals)}`
    }
  }

  // For very large numbers that exceed JavaScript's safe integer range, we fall back to bigint
  // Due to truncation in bigint division, we won't get decimal places, but this is a rare edge case
  // and still provides a readable format
  const units = BigInt(Math.trunc(Number(strUnits)))
  const absoluteUnits = units < 0 ? -units : units

  if (absoluteUnits >= trillion) {
    return `${prettyAssetNumber((units / BigInt(trillion)).toString(), 2)}T`
  } else if (absoluteUnits >= billion) {
    return `${prettyAssetNumber((units / BigInt(billion)).toString(), 2)}B`
  } else if (absoluteUnits >= million) {
    return `${prettyAssetNumber((units / BigInt(million)).toString(), 2)}M`
  } else if (absoluteUnits >= tenthousand) {
    return `${prettyAssetNumber((units / BigInt(thousand)).toString(), 2)}K`
  } else {
    return `${prettyAssetNumber(strUnits, 0)}`
  }
}
