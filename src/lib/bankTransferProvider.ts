/**
 * Which backend fiat bank transfers go through, from VITE_BANK_TRANSFER_PROVIDER
 * ('chimera' | 'ramp', default 'chimera'). See providers/bankTransfer.ts, which
 * re-exports this; it lives here, apart from the API clients, so lib/assets.ts
 * can ask which assets bank transfers are offered for without importing them.
 */

export type BankTransferProviderName = 'chimera' | 'ramp'

export const getBankTransferProvider = (): BankTransferProviderName =>
  import.meta.env.VITE_BANK_TRANSFER_PROVIDER === 'ramp' ? 'ramp' : 'chimera'
