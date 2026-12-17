/**
 * Bank transfer provider — selects between the legacy Chimera OTC API
 * (chimera.tsx) and the ramp-system API (ramp.ts) for fiat<->crypto bank
 * transfers (BankSend/BankReceive/BankOrderStatus), based on
 * VITE_BANK_TRANSFER_PROVIDER ('chimera' | 'ramp', default 'chimera').
 *
 * This is a strategy switch, not a URL — unlike the URLs in chimera.tsx /
 * ramp.ts (see CLAUDE.md "Configuration rule: no hardcoded or fallback API
 * URLs"), a default here is fine since it just picks which already-required
 * URL gets used.
 *
 * Both backends are normalized to the RampOrder-shaped `BankOrder` type
 * (re-exported from ramp.ts) so screens don't need to know which backend is
 * active. Gift cards have no Chimera API equivalent: the GiftCards screen uses
 * this same switch to pick between ramp's native endpoints and the legacy
 * hosted gift card site (VITE_GIFT_CARDS_BUY_URL / VITE_GIFT_CARDS_REDEEM_URL).
 */

import * as chimera from './chimera'
import type { ChimeraOrder } from './chimera'
import * as ramp from './ramp'
import type { RampOrder, RampBankDetails, RampOrderDirection, RampDestinationType, RampLimits } from './ramp'
import type { BankCircuit, BankCurrency, BankData } from '../lib/bankTransferConfig'
import { isArkAddress } from '../lib/address'
import { getBankTransferProvider } from '../lib/bankTransferProvider'

export type { RampOrder as BankOrder, RampBankDetails as BankDetails, RampLimits as BankProviderLimits }

export { getBankTransferProvider, type BankTransferProviderName } from '../lib/bankTransferProvider'

// ─── Chimera OTC order → BankOrder adapter ─────────────────────────────────

const stripArkSuffix = (asset: string): string => asset.replace(/-ARK$/, '')

// Both backends are only ever told about the Arkade variant of an asset, as
// this wallet only holds and pays out over Arkade, but each names it its own
// way: the legacy Chimera API with a `-ARK` suffix (below), ramp-system with a
// separate ticker (BTC -> ARK-BTC, USDT -> USDT-CX) that ramp.ts maps at its
// own boundary. So the ramp branches here pass the plain asset.

const CHIMERA_STATUS_MAP: Record<ChimeraOrder['status'], RampOrder['status']> = {
  WAITING_FOR_DEPOSIT: 'WAITING_FOR_DEPOSIT',
  DEPOSIT_RECEIVED: 'DEPOSIT_RECEIVED',
  DEPOSIT_CONFIRMED: 'PROCESSING',
  PROCESSING: 'PROCESSING',
  APPROVED: 'PROCESSING',
  COMPLETED: 'COMPLETED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'REJECTED',
  REJECTED: 'REJECTED',
  REFUNDED: 'REFUNDED',
}

const chimeraToBankOrder = (o: ChimeraOrder, direction: RampOrderDirection): RampOrder => {
  const isDeposit = direction === 'onramp'
  const swiftDetails = Boolean(o.deposit_swift_address)
  const sepaDetails = Boolean(o.deposit_sepa_address)

  return {
    id: o.id,
    code: o.id,
    email: o.email,
    direction,
    asset: stripArkSuffix(isDeposit ? o.to_asset : o.from_asset),
    fiat_currency: isDeposit ? o.from_asset : o.to_asset,
    // Deposit: fiat amount is known upfront. Withdrawal: crypto amount is
    // known upfront, fiat payout amount only after settlement.
    fiat_amount: isDeposit ? o.from_amount : (o.deposit_amount ?? null),
    crypto_amount: isDeposit ? (o.deposit_amount ?? null) : o.from_amount,
    status: CHIMERA_STATUS_MAP[o.status] ?? 'PENDING_MANUAL',
    transfer_code: o.transfer_code ?? '',
    destination_type: isDeposit ? 'crypto' : ((o.destination_type as RampDestinationType) ?? null),
    destination_crypto_address: o.destination_crypto_address ?? o.deposit_crypto_address ?? null,
    deposit_iban: (swiftDetails ? o.deposit_swift_address : o.deposit_sepa_address) ?? o.deposit_bank_address ?? null,
    deposit_bic: (swiftDetails ? o.deposit_swift_bic : null) ?? null,
    deposit_beneficiary:
      (swiftDetails ? o.deposit_swift_beneficiary : o.deposit_sepa_beneficiary) ?? o.deposit_beneficiary ?? null,
    deposit_bank_name:
      (swiftDetails ? o.deposit_swift_bank_name : o.deposit_sepa_bank_name) ?? o.deposit_bank_name ?? null,
    deposit_payment_type: swiftDetails ? 'swift' : sepaDetails ? 'sepa' : null,
    kyc_verified: false,
    created_at: o.created_at,
    expires_at: o.expires_at ?? null,
    completed_at: o.status === 'COMPLETED' ? o.created_at : null,
  }
}

// ─── Deposit (fiat -> crypto) ───────────────────────────────────────────────

export interface CreateDepositInput {
  asset: string // crypto ticker, e.g. BTC
  fiatCurrency: BankCurrency
  fiatAmount: number
  email: string
  destinationCryptoAddress: string
}

export interface CreateDepositResult {
  order: RampOrder
  bankDetails: RampBankDetails
}

export const createBankDeposit = async ({
  asset,
  fiatCurrency,
  fiatAmount,
  email,
  destinationCryptoAddress,
}: CreateDepositInput): Promise<CreateDepositResult> => {
  if (getBankTransferProvider() === 'ramp') {
    const { order, bank_details } = await ramp.createOnRampOrder({
      asset,
      fiat_currency: fiatCurrency,
      email,
      fiat_amount: String(fiatAmount),
      destination_crypto_address: destinationCryptoAddress,
      origin: 'app',
    })
    return { order, bankDetails: bank_details }
  }

  const subId = localStorage.getItem('subid')
  const response = await chimera.createBankDeposit({
    email,
    from_amount: fiatAmount,
    from_asset: fiatCurrency,
    to_asset: `${asset}-ARK`,
    destination_address: destinationCryptoAddress,
    ...(subId ? { sub_id: subId } : {}),
  })

  if (response.kycError) {
    throw new Error('KYC verification required')
  }
  if (!response.order) {
    throw new Error(response.message || 'Failed to create deposit order')
  }

  const order = chimeraToBankOrder(response.order, 'onramp')
  const bankDetails: RampBankDetails = {
    iban: order.deposit_iban ?? '',
    bic: order.deposit_bic ?? '',
    beneficiary: order.deposit_beneficiary ?? '',
    bank_name: order.deposit_bank_name ?? '',
    payment_type: order.deposit_payment_type ?? 'sepa',
    transfer_code: order.transfer_code,
  }
  return { order, bankDetails }
}

// ─── Withdrawal (crypto -> fiat) ────────────────────────────────────────────

export interface CreateWithdrawInput {
  asset: string // plain crypto symbol, e.g. BTC or USDT
  fiatCurrency: BankCurrency
  email: string
  /** The amount in the asset's base units (sats for BTC). */
  cryptoAmountBaseUnits: number
  /** The asset's own decimals, as held in the wallet (8 for BTC). */
  decimals: number
  circuit: BankCircuit
  bankData?: BankData
}

export interface CreateWithdrawResult {
  order: RampOrder
  depositCryptoAddress?: string
}

// Exact, in plain notation: dividing would print small amounts as "1e-7",
// which ramp rejects.
const cryptoAmountToDecimalString = (baseUnits: number, decimals: number): string => {
  if (decimals === 0) return String(baseUnits)
  const digits = String(baseUnits).padStart(decimals + 1, '0')
  return `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`
}

const BTC_DECIMALS = 8

export const createBankWithdraw = async ({
  asset,
  fiatCurrency,
  email,
  cryptoAmountBaseUnits,
  decimals,
  circuit,
  bankData,
}: CreateWithdrawInput): Promise<CreateWithdrawResult> => {
  if (!Number.isSafeInteger(cryptoAmountBaseUnits) || cryptoAmountBaseUnits <= 0) {
    throw new Error(`Invalid withdrawal amount (${cryptoAmountBaseUnits} base units of ${asset})`)
  }
  const isBtc = asset.toUpperCase() === 'BTC'
  if (isBtc && decimals !== BTC_DECIMALS) throw new Error(`BTC has ${BTC_DECIMALS} decimals, not ${decimals}`)

  if (getBankTransferProvider() === 'ramp') {
    // Ramp credits a deposit only when it equals the order's amount in base
    // units at ramp's decimals for the asset. If those differed from the
    // asset's own, the wallet would pay an amount ramp never credits. BTC's are
    // fixed by the protocol; any other asset's are checked before the order
    // exists.
    if (!isBtc) {
      const rampDecimals = await ramp.getRampAssetPrecision(asset)
      if (rampDecimals !== decimals) {
        throw new Error(
          rampDecimals === undefined
            ? `Ramp doesn't support selling ${asset}. Nothing was sent.`
            : `Ramp counts ${asset} in ${rampDecimals} decimals, the wallet in ${decimals}. Nothing was sent.`,
        )
      }
    }
    const cryptoAmount = cryptoAmountToDecimalString(cryptoAmountBaseUnits, decimals)
    const base = { asset, fiat_currency: fiatCurrency, email, crypto_amount: cryptoAmount, origin: 'app' as const }

    if (circuit === 'sepa') {
      const d = bankData?.circuit === 'sepa' ? bankData : undefined
      const { order, deposit_crypto_address } = await ramp.createOffRampOrder({
        ...base,
        destination_type: 'sepa',
        destination_bank_address: d?.destinationBankAddress,
        destination_bank_name: d?.accountHolderName,
      })
      return { order, depositCryptoAddress: getRampDepositAddress(deposit_crypto_address) }
    }
    if (circuit === 'swift') {
      if (!bankData || bankData.circuit !== 'swift') throw new Error('Please complete the SWIFT bank details form')
      const { order, deposit_crypto_address } = await ramp.createOffRampOrder({
        ...base,
        destination_type: 'swift',
        destination_bank_address: bankData.destinationBankAddress,
        destination_bic: bankData.bic,
        destination_bank_name: bankData.accountHolderName,
        destination_country: bankData.country,
        destination_street_name: bankData.streetName,
        destination_building_number: bankData.buildingNumber,
        destination_town_name: bankData.townName,
        destination_post_code: bankData.postCode,
      })
      return { order, depositCryptoAddress: getRampDepositAddress(deposit_crypto_address) }
    }
    if (!bankData || bankData.circuit !== 'us') throw new Error('Please complete the bank details form')
    const { order, deposit_crypto_address } = await ramp.createOffRampOrder({
      ...base,
      destination_type: 'us',
      destination_bank_account_number: bankData.accountNumber,
      destination_bank_routing_number: bankData.routingNumber,
      destination_bank_name: bankData.accountHolderName,
    })
    return { order, depositCryptoAddress: getRampDepositAddress(deposit_crypto_address) }
  }

  // The legacy API only takes BTC withdrawals (lib/assets.ts offers no other
  // asset for selling on this provider).
  if (!isBtc) throw new Error(`The bank transfer provider can't sell ${asset}. Nothing was sent.`)
  const response = await chimera.createBankWithdraw({
    email,
    fromAmount: cryptoAmountBaseUnits,
    fromAsset: `${asset}-ARK`,
    toAsset: fiatCurrency,
    circuit,
    bankData,
  })
  return { order: chimeraToBankOrder(response.order, 'offramp') }
}

/**
 * Tell the provider which transaction funded a withdrawal. Ramp can't credit
 * the order without it: all its off-ramp orders share one deposit address.
 * Safe to repeat. Returns the updated order; the legacy Chimera API has no
 * such call, so there it's a no-op returning nothing.
 */
export const reportBankWithdrawalFunding = async (orderId: string, txid: string): Promise<RampOrder | undefined> => {
  if (getBankTransferProvider() !== 'ramp') return
  return ramp.reportRampDeposit(orderId, txid)
}

const getRampDepositAddress = (address: string | null): string => {
  if (!address || !isArkAddress(address)) {
    throw new Error('Ramp returned an invalid withdrawal deposit address')
  }
  return address
}

// ─── Order status ───────────────────────────────────────────────────────────

export const getBankOrderStatus = async (orderId: string, direction: RampOrderDirection): Promise<RampOrder> => {
  if (getBankTransferProvider() === 'ramp') {
    return ramp.getRampOrderStatus(orderId)
  }
  const order = await chimera.getOrderStatus(orderId)
  return chimeraToBankOrder(order, direction)
}

// ─── Limits ─────────────────────────────────────────────────────────────────

/**
 * The minimum order and KYC threshold the provider enforces, as it publishes
 * them (unvalidated). The legacy Chimera API publishes none, so there this
 * returns nothing and the app keeps its hardcoded ones (lib/bankTransferConfig).
 */
export const getBankTransferLimits = async (): Promise<RampLimits | undefined> => {
  if (getBankTransferProvider() !== 'ramp') return
  return ramp.getRampLimits()
}
