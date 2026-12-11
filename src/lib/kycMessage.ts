import type { KycStatus } from './kyc'

const KYC_STATUSES: KycStatus[] = ['not_started', 'pending', 'confirmed', 'rejected', 'incomplete', 'more_info_needed']

export type KycMessage =
  | { type: 'kyc-ready' | 'kyc-loaded' | 'kyc-fonts-failed' | 'kyc-text-not-rendering' | 'kyc-complete' }
  | { type: 'kyc-tokens'; accessToken: string; refreshToken: string; expiresIn?: number; userId: string }
  | { type: 'kyc-status'; status: KycStatus }
  | VeriffProgressMessage

// Sent by idflow's veriff.html, which idflow runs in a frame of its own (so one level below the KYC iframe)
export type VeriffProgressMessage = { type: 'kyc-veriff-ready' | 'kyc-veriff-error' }

export const isVeriffProgressMessage = (message: KycMessage): message is VeriffProgressMessage =>
  message.type === 'kyc-veriff-ready' || message.type === 'kyc-veriff-error'

// Whether `source` is `frame` or a window nested inside it. Cross-origin windows still expose `parent`.
export const isWithinFrame = (source: MessageEventSource | null, frame: Window | null | undefined, maxDepth = 4): boolean => {
  if (!source || !frame) return false
  let current = source as Window
  for (let depth = 0; depth <= maxDepth; depth++) {
    if (current === frame) return true
    let parent: Window | null | undefined
    try {
      parent = current.parent
    } catch {
      return false
    }
    if (!parent || parent === current) return false
    current = parent
  }
  return false
}

const hasOnlyKeys = (data: Record<string, unknown>, keys: string[]): boolean => Object.keys(data).every((key) => keys.includes(key))

export const getKycOrigin = (url: string): string | null => {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

export const isKycMessage = (data: unknown): data is KycMessage => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false
  const message = data as Record<string, unknown>

  switch (message.type) {
    case 'kyc-ready':
    case 'kyc-loaded':
    case 'kyc-fonts-failed':
    case 'kyc-text-not-rendering':
    case 'kyc-complete':
    case 'kyc-veriff-ready':
    case 'kyc-veriff-error':
      return hasOnlyKeys(message, ['type'])
    case 'kyc-tokens':
      return (
        hasOnlyKeys(message, ['type', 'accessToken', 'refreshToken', 'expiresIn', 'userId']) &&
        typeof message.accessToken === 'string' &&
        typeof message.refreshToken === 'string' &&
        typeof message.userId === 'string' &&
        (message.expiresIn === undefined || (typeof message.expiresIn === 'number' && Number.isSafeInteger(message.expiresIn) && message.expiresIn > 0))
      )
    case 'kyc-status':
      return hasOnlyKeys(message, ['type', 'status']) && typeof message.status === 'string' && KYC_STATUSES.includes(message.status as KycStatus)
    default:
      return false
  }
}
