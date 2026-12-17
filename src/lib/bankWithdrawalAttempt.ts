import type { BankOrder } from '../providers/bankTransfer'

export type BankWithdrawalFundingState = 'funding' | 'funded'

export interface BankWithdrawalAttempt {
  order: BankOrder
  fundingAddress: string
  /** The plain symbol of the asset funding the order (BTC, USDT). */
  asset: string
  /** The funding amount in the asset's base units (sats for BTC). */
  amount: number
  fundingState: BankWithdrawalFundingState
  /** The funding payment's Arkade txid, kept so it can be reported again. */
  txid?: string
}

const STORAGE_KEY = 'pending_bank_withdrawal'

// Attempts saved before assets other than BTC could be sold had no `asset` and
// kept the amount as `amountSats`. One may still be pending after an update.
type StoredAttempt = Omit<BankWithdrawalAttempt, 'asset' | 'amount'> & {
  asset?: string
  amount?: number
  amountSats?: number
}

export const getPendingBankWithdrawal = (): BankWithdrawalAttempt | undefined => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return
    const { amountSats, ...attempt } = JSON.parse(stored) as StoredAttempt
    const amount = attempt.amount ?? amountSats
    if (!attempt.order?.id || !attempt.fundingAddress || !Number.isSafeInteger(amount) || !amount || amount <= 0) return
    return { ...attempt, asset: attempt.asset ?? 'BTC', amount }
  } catch {
    return
  }
}

export const savePendingBankWithdrawal = (attempt: BankWithdrawalAttempt): void => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(attempt))
}

export const clearPendingBankWithdrawal = (): void => {
  localStorage.removeItem(STORAGE_KEY)
}
