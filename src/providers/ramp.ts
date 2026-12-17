/**
 * ramp-system API client — the fiat<->crypto on/off-ramp and gift-card backend.
 *
 * This is a distinct backend from the legacy Chimera API (`./chimera.tsx`):
 * ramp-system speaks its own "native" field shape (no `from_asset`/`to_asset`,
 * no `-ARK` ticker suffix, no `/otc/deposit/` style paths, no separate quote
 * step) — see ramp-system's CLAUDE.md "API field names" / "No legacy client
 * compatibility". Crypto-to-crypto swaps (SwapForm/OrderDetails) still use
 * `./chimera.tsx` — ramp-system has no equivalent for that.
 *
 * No hardcoded/fallback base URL: VITE_RAMP_API must be set per environment
 * (see .env.example). Mirrors lib/arkadeWrap.ts::getArkadeWrapBaseUrl() — the
 * project's established pattern for a required API base URL. If it's missing,
 * fail loudly rather than silently guessing an environment.
 */

const getRampApiBaseUrl = (): string => {
  const url = import.meta.env.VITE_RAMP_API
  if (!url) throw new Error('VITE_RAMP_API is not set')
  return url
}

// A request that never settles is worse here than one that fails: these calls
// sit behind buttons on the bank transfer screens, and on a flaky mobile
// connection an un-timed fetch leaves the user staring at a spinner with no way
// forward. Bounded wait, surfaced as a normal error the screens already render.
// AbortController rather than AbortSignal.timeout() for older mobile Safari.
const REQUEST_TIMEOUT_MS = 30_000

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  let res: Response
  try {
    res = await fetch(`${getRampApiBaseUrl()}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        accept: 'application/json',
        ...init?.headers,
      },
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('The request timed out. Please check your connection and try again.')
    }
    throw err
  } finally {
    clearTimeout(timer)
  }

  const body = await res.json().catch(() => ({}))

  if (!res.ok) {
    // ramp-system's error responses are always { error: string | object }
    const message = typeof body.error === 'string' ? body.error : JSON.stringify(body.error ?? body)
    throw new Error(message || `Request failed: ${res.status}`)
  }

  return body as T
}

// ─── Shared types ───────────────────────────────────────────────────────────

export type RampOrderDirection = 'onramp' | 'offramp'

export type RampOrderStatus =
  | 'WAITING_FOR_DEPOSIT'
  | 'DEPOSIT_RECEIVED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'PENDING_MANUAL'
  | 'REJECTED'
  | 'EXPIRED'
  | 'REFUNDED'

export type RampDestinationType = 'crypto' | 'sepa' | 'swift' | 'us' | 'gift_card'

// Native order shape — see ramp-system's services/order.ts::serializeOrder.
export interface RampOrder {
  id: string // short public token
  code: string
  email: string
  direction: RampOrderDirection
  asset: string | null
  fiat_currency: string
  fiat_amount: string | null
  crypto_amount: string | null
  status: RampOrderStatus
  transfer_code: string
  destination_type: RampDestinationType | null
  destination_crypto_address: string | null
  deposit_txid?: string | null // off-ramp: the Arkade txid credited as the deposit
  deposit_iban: string | null
  deposit_bic: string | null
  deposit_beneficiary: string | null
  deposit_bank_name: string | null
  deposit_payment_type: string | null
  kyc_verified: boolean
  created_at: string
  expires_at: string | null
  completed_at: string | null
}

export interface RampBankDetails {
  iban: string
  bic: string
  beneficiary: string
  bank_name: string
  payment_type: string
  transfer_code: string
}

export interface RampFee {
  feePct: string
  feeFlat: string
  feeAmount: string
  netAmount: string
}

export type RampOrigin = 'api' | 'web' | 'app'

// This wallet's crypto legs are always Arkade addresses (ark1/tark1 — see
// lib/asp.ts::getReceivingAddresses), never a native on-chain address.
// ramp-system splits each asset into two distinct tickers by payout network
// (see ramp-system/apps/api/src/config/assets.ts): "BTC"/"USDT" settle to a
// native on-chain address, "ARK-BTC"/"USDT-CX" to an Arkade address. Every
// asset ticker this client sends to or reads from ramp-system must be the
// Arkade one — translate at this boundary so the rest of the app keeps using
// its own plain symbols (BTC, USDT), matching lib/assets.ts.
const ARKADE_TICKER: Record<string, string> = { BTC: 'ARK-BTC', USDT: 'USDT-CX' }
const PLAIN_TICKER: Record<string, string> = Object.fromEntries(
  Object.entries(ARKADE_TICKER).map(([plain, arkade]) => [arkade, plain]),
)

// Sending the plain ticker alongside an Arkade address makes ramp reject the
// order (`destination_crypto_address is not a valid Bitcoin address`). The
// legacy Chimera API encodes the same fact as a `-ARK` suffix instead
// (providers/bankTransfer.ts).
const toArkadeTicker = (asset: string): string => {
  const upper = asset.toUpperCase()
  return ARKADE_TICKER[upper] ?? upper
}
const fromArkadeTicker = (ticker: string): string => PLAIN_TICKER[ticker] ?? ticker

const normalizeOrderAsset = <T extends { asset: string | null }>(order: T): T =>
  order.asset ? { ...order, asset: fromArkadeTicker(order.asset) } : order

// ─── Assets ─────────────────────────────────────────────────────────────────

export interface RampAsset {
  symbol: string
  name: string
  precision?: number
}

export interface RampAssetsResponse {
  from_assets: RampAsset[]
  to_assets: RampAsset[]
  supported_pairs: Record<string, string[]>
}

export const getRampAssets = (): Promise<RampAssetsResponse> => request('/assets')

/**
 * How many decimals ramp counts `asset` (a plain symbol: BTC, USDT) in, or
 * undefined when ramp doesn't list it or doesn't say. Ramp matches a deposit to
 * an order in base units at these decimals, so they must equal the asset's own.
 */
export const getRampAssetPrecision = async (asset: string): Promise<number | undefined> => {
  const ticker = toArkadeTicker(asset)
  const { from_assets } = await getRampAssets()
  const precision = from_assets.find((a) => a.symbol === ticker)?.precision
  return Number.isInteger(precision) ? precision : undefined
}

// ─── Limits ─────────────────────────────────────────────────────────────────

// The minimum order and KYC threshold ramp enforces at order creation. They're
// configured in CHF; `by_currency` converts them at ramp's own FX rates (the
// minimum rounded up, the threshold down), so checking against these agrees
// with ramp. Amounts are decimal strings.
export interface RampLimits {
  min_order_chf: string
  kyc_threshold_chf: string
  by_currency: Record<string, { min_order: string; kyc_threshold: string }>
}

export const getRampLimits = (): Promise<RampLimits> => request('/limits')

// ─── On-ramp (fiat -> crypto) ───────────────────────────────────────────────

export interface CreateOnRampOrderPayload {
  asset: string // crypto ticker, e.g. BTC
  fiat_currency: string
  email: string
  fiat_amount: string
  destination_crypto_address: string
  refund_address?: string
  origin?: RampOrigin
}

export interface CreateOnRampOrderResponse {
  order: RampOrder
  bank_details: RampBankDetails
  fee: RampFee
}

export const createOnRampOrder = async (payload: CreateOnRampOrderPayload): Promise<CreateOnRampOrderResponse> => {
  const result = await request<CreateOnRampOrderResponse>('/onramp', {
    method: 'POST',
    body: JSON.stringify({ ...payload, asset: toArkadeTicker(payload.asset) }),
  })
  return { ...result, order: normalizeOrderAsset(result.order) }
}

// ─── Off-ramp (crypto -> fiat) ──────────────────────────────────────────────

interface OffRampBase {
  asset: string
  fiat_currency: string
  email: string
  crypto_amount: string
  origin?: RampOrigin
}

export type CreateOffRampOrderPayload = OffRampBase &
  (
    | {
        destination_type: 'sepa'
        // Both optional: a KYC-verified customer's IBAN is filled in
        // server-side from ID-Flow regardless of what's submitted here.
        destination_bank_address?: string // IBAN
        destination_bank_name?: string // beneficiary name
      }
    | {
        destination_type: 'swift'
        destination_bank_address: string // IBAN
        destination_bic: string
        destination_bank_name: string // beneficiary name
        destination_country: string // ISO 3166-1 alpha-2
        destination_street_name: string
        destination_building_number: string
        destination_town_name: string
        destination_post_code: string
      }
    | {
        destination_type: 'us'
        destination_bank_account_number: string
        destination_bank_routing_number: string
        destination_bank_name: string // beneficiary name
      }
  )

export interface CreateOffRampOrderResponse {
  order: RampOrder
  deposit_crypto_address: string | null
  fee: RampFee
}

export const createOffRampOrder = async (payload: CreateOffRampOrderPayload): Promise<CreateOffRampOrderResponse> => {
  const result = await request<CreateOffRampOrderResponse>('/offramp', {
    method: 'POST',
    body: JSON.stringify({ ...payload, asset: toArkadeTicker(payload.asset) }),
  })
  return { ...result, order: normalizeOrderAsset(result.order) }
}

// ─── Order status ───────────────────────────────────────────────────────────

export const getRampOrderStatus = (token: string): Promise<RampOrder> =>
  request<{ order: RampOrder }>(`/order/${encodeURIComponent(token)}`).then((r) => normalizeOrderAsset(r.order))

// Every off-ramp order shares one deposit address, so ramp only credits a
// deposit once it's told which Arkade transaction paid it. Safe to repeat.
export const reportRampDeposit = (token: string, txid: string): Promise<RampOrder> =>
  request<{ order: RampOrder }>(`/order/${encodeURIComponent(token)}/deposit`, {
    method: 'POST',
    body: JSON.stringify({ txid }),
  }).then((r) => normalizeOrderAsset(r.order))

// ─── eSIMs ──────────────────────────────────────────────────────────────────
//
// eSIMs are sold from stock ramp holds, for ARK-BTC or USDT-CX paid to its
// shared deposit address (lib/esims.ts runs the flow). Orders are bound to the
// wallet's eSIM key (lib/esimKey.ts), proven by a fresh signature per request.
// Tickers here are ramp's own: no toArkadeTicker mapping.

export type EsimAsset = 'ARK-BTC' | 'USDT-CX'

export interface EsimSettings {
  purchase_enabled: boolean
  available: number
  price: string
  fiat_currency: string
  assets: EsimAsset[]
}

export interface EsimOrder {
  id: string // order token
  code: string // reference the user quotes to support
  status: RampOrderStatus
  asset: EsimAsset
  crypto_amount: string // pay exactly this much of `asset`
  fiat_amount: string
  fiat_currency: string
  deposit_crypto_address: string | null
  deposit_txid: string | null
  created_at: string
  expires_at: string | null
  completed_at: string | null
}

export interface EsimOrderView {
  order: EsimOrder
  plan: string | null
  imsi?: string | null // the delivered eSIM's IMSI, once the order is COMPLETED
  link: string | null // set once the order is COMPLETED
  link_unavailable?: boolean // delivered, but ramp can't read the link right now
}

export interface EsimWalletProof {
  wallet_pubkey: string
  timestamp: number
  signature: string
}

export const getEsimSettings = (): Promise<EsimSettings> => request('/esim/settings')

export const purchaseEsim = (
  payload: { asset: EsimAsset; email: string } & EsimWalletProof,
): Promise<EsimOrderView & { access_key: string }> =>
  request('/esim/purchase', { method: 'POST', body: JSON.stringify({ ...payload, origin: 'app' }) })

export const getEsimOrder = (token: string, accessKey: string): Promise<EsimOrderView> =>
  request(`/esim/order/${encodeURIComponent(token)}`, { headers: { 'X-Access-Key': accessKey } })

/** Every order bound to the wallet's eSIM key, with delivered links. */
export const listEsimOrders = (proof: EsimWalletProof): Promise<{ orders: EsimOrderView[] }> =>
  request('/esim/orders', { method: 'POST', body: JSON.stringify(proof) })

// ─── Gift cards ─────────────────────────────────────────────────────────────

export interface PurchaseGiftCardPayload {
  fiat_currency: string
  fiat_amount: string
  email: string
  recipient_email?: string
  origin?: RampOrigin
}

export interface PurchaseGiftCardResponse {
  order: RampOrder
  bank_details: RampBankDetails
  fee: RampFee
}

export const purchaseGiftCard = (payload: PurchaseGiftCardPayload): Promise<PurchaseGiftCardResponse> =>
  request('/gift-card/purchase', { method: 'POST', body: JSON.stringify(payload) })

// Whether ramp currently accepts gift card purchases (switched on its dashboard Config page).
export const getGiftCardSettings = (): Promise<{ purchase_enabled: boolean }> => request('/gift-card/settings')

export interface RampGiftCard {
  identification_code: string
  fiat_currency: string
  amount: string
  active: boolean
  redeemed: boolean
}

export const getGiftCard = (code: string): Promise<RampGiftCard> =>
  request(`/gift-card/${encodeURIComponent(code)}`)

interface RedeemGiftCardBase {
  code: string
  email: string
  asset: string
}

export type RedeemGiftCardPayload = RedeemGiftCardBase &
  (
    | { destination_type: 'crypto'; destination_crypto_address: string }
    | {
        destination_type: 'sepa'
        destination_bank_address: string
        destination_bank_name: string
      }
    | {
        destination_type: 'swift'
        destination_bank_address: string
        destination_bic: string
        destination_bank_name: string
        destination_country: string
        destination_street_name: string
        destination_building_number: string
        destination_town_name: string
        destination_post_code: string
      }
    | {
        destination_type: 'us'
        destination_bank_account_number: string
        destination_bank_routing_number: string
        destination_bank_name: string
      }
  )

export interface RedeemGiftCardResponse {
  order: {
    id: string
    token: string
    code: string
    status: RampOrderStatus
    fiat_currency: string
    fiat_amount: string | null
    asset: string
    crypto_amount: string | null
  }
}

export const redeemGiftCard = async (payload: RedeemGiftCardPayload): Promise<RedeemGiftCardResponse> => {
  const result = await request<RedeemGiftCardResponse>('/gift-card/redeem', {
    method: 'POST',
    body: JSON.stringify({ ...payload, asset: toArkadeTicker(payload.asset) }),
  })
  return { order: normalizeOrderAsset(result.order) }
}
