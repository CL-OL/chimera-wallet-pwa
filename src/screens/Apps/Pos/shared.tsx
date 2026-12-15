import { CSSProperties, ReactNode, useSyncExternalStore } from 'react'
import AssetAvatar from '../../../components/AssetAvatar'
import Focusable from '../../../components/Focusable'
import Text, { TextSecondary } from '../../../components/Text'
import ArrowIcon from '../../../icons/Arrow'
import { fromSatoshis, prettyFiatAmount, prettyNumber } from '../../../lib/format'
import { hapticSubtle } from '../../../lib/haptics'
import {
  getPosPayment,
  subscribePosPayments,
  type PosMethod,
  type PosOutcome,
  type PosPayment,
  type PosPayoutCurrency,
} from '../../../lib/pos'
import { TRANSFER_METHOD } from '../../../lib/transferMethods'
import type { Fiats } from '../../../lib/types'

/** i18n key for a payout currency's display name. */
export const payoutCurrencyName = (currency: PosPayoutCurrency): string =>
  `apps.pos.payout.${currency === 'BTC' ? 'btc' : currency.toLowerCase()}`

export const methodName = (method: PosMethod): string =>
  method === TRANSFER_METHOD.lightning ? 'apps.pos.method.lightning' : 'apps.pos.method.ark'

/** i18n key for a sale's outcome, as listed in the history. */
export const outcomeName: Record<PosOutcome, string> = {
  completed: 'apps.pos.history.paid',
  failed: 'apps.pos.history.failed',
  pending: 'apps.pos.history.converting',
}

/** "0.00012345 BTC" */
export const btcAmount = (sats: number): string => `${prettyNumber(fromSatoshis(sats), 8)} BTC`

/** The sale's fiat value, as fixed when it was made. */
export const paymentFiat = (payment: PosPayment): string =>
  prettyFiatAmount(payment.fiatAmount, payment.fiatCurrency as Fiats)

/** Round logo for a payout currency (BTC uses the shared asset logo). */
export function CurrencyLogo({ currency, size = 40 }: { currency: PosPayoutCurrency; size?: number }) {
  const icon = currency === 'BTC' ? '/images/asset_logos/BTC.svg' : `/images/currency_logos/${currency}.svg`
  return <AssetAvatar icon={icon} name={currency} size={size} />
}

interface PosRowProps {
  icon?: ReactNode
  label: string
  detail?: string
  onClick: () => void
  testId?: string
}

/** Rounded selectable row, as on the payout currency and POS settings screens. */
export function PosRow({ icon, label, detail, onClick, testId }: PosRowProps) {
  const handleClick = () => {
    hapticSubtle()
    onClick()
  }
  return (
    <Focusable onEnter={handleClick} ariaLabel={label}>
      <div
        onClick={handleClick}
        data-testid={testId}
        style={{
          alignItems: 'center',
          backgroundColor: 'var(--surface)',
          borderRadius: '2.5rem',
          cursor: 'pointer',
          display: 'flex',
          gap: '0.875rem',
          minHeight: 64,
          padding: '0.75rem 1.25rem 0.75rem 0.75rem',
          width: '100%',
        }}
      >
        {icon}
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
          <Text medium>{label}</Text>
          {detail ? <TextSecondary>{detail}</TextSecondary> : null}
        </div>
        <span style={{ color: 'var(--neutral-500)', display: 'flex' }}>
          <ArrowIcon />
        </span>
      </div>
    </Focusable>
  )
}

/** A stored POS payment, kept in sync with background updates (e.g. a finishing conversion). */
export const usePosPayment = (paymentId: string | undefined): PosPayment | undefined =>
  useSyncExternalStore(subscribePosPayments, () => (paymentId ? getPosPayment(paymentId) : undefined))

// ─── Redesigned POS pieces (Figma "Wallet / POS / …") ───────────────────────

export const POS_COLORS = {
  key: '#6f6f70',
  discard: '#ff5a50',
  confirm: '#16bf5a',
  card: '#25252a',
  /** Selected method card on the terminal. */
  cardSelected: 'rgba(103, 104, 112, 0.5)',
  /** Selected payout currency card in POS settings. */
  cardSelectedSettings: '#3c3c43',
  backdrop: 'rgba(16, 16, 21, 0.75)',
  page: '#101015',
  popupBorder: '#676870',
} as const

/** Full-screen dim layer the POS popups sit on; tapping outside the popup calls `onDismiss`. */
export function PosOverlay({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  return (
    <div
      data-testid='pos-overlay'
      onClick={onDismiss}
      style={{
        alignItems: 'center',
        background: POS_COLORS.backdrop,
        display: 'flex',
        inset: 0,
        justifyContent: 'center',
        padding: 24,
        position: 'fixed',
        zIndex: 50,
      }}
    >
      <div role='dialog' aria-modal onClick={(e) => e.stopPropagation()} style={{ maxWidth: '100%' }}>
        {children}
      </div>
    </div>
  )
}

export type PosAlertTone = 'confirmed' | 'denied' | 'partial' | 'overpaid'

const ALERT_TONES: Record<PosAlertTone, { color: string; bg: string; border: string; icon: string; w: number; h: number }> = {
  confirmed: {
    color: '#16bf5a',
    bg: 'rgba(22, 191, 90, 0.1)',
    border: '#16bf5a',
    icon: '/images/icons/figma/pos/check-green.svg',
    w: 35.33,
    h: 35.33,
  },
  denied: {
    color: '#ff5a50',
    bg: 'rgba(255, 90, 80, 0.1)',
    border: '#ff5a50',
    icon: '/images/icons/figma/pos/warning-red.svg',
    w: 33.33,
    h: 30,
  },
  partial: {
    color: '#f89b2b',
    bg: 'rgba(248, 155, 43, 0.1)',
    border: '#f89b2b',
    icon: '/images/icons/figma/pos/warning-orange.svg',
    w: 33.33,
    h: 30,
  },
  overpaid: {
    color: '#4285f4',
    bg: 'rgba(92, 126, 231, 0.1)',
    border: '#0041ff',
    icon: '/images/icons/figma/pos/wallet-blue.svg',
    w: 30,
    h: 30,
  },
}

export const popupTitleStyle: CSSProperties = {
  color: 'var(--white)',
  fontFamily: 'Titillium Web, sans-serif',
  fontSize: 14,
  fontWeight: 700,
  lineHeight: '15px',
  margin: 0,
  textAlign: 'center',
  textTransform: 'uppercase',
}

/** Payment result card (Figma "Alert"): icon, title, optional detail and a "Got it!" button in the tone's colour. */
export function PosAlert({
  tone,
  title,
  detail,
  buttonLabel,
  onButton,
}: {
  tone: PosAlertTone
  title: string
  detail?: string
  buttonLabel: string
  onButton: () => void
}) {
  const ui = ALERT_TONES[tone]
  return (
    <div
      data-testid={`pos-alert-${tone}`}
      style={{
        alignItems: 'center',
        backdropFilter: 'blur(2px)',
        background: ui.bg,
        border: `1px solid ${ui.border}`,
        borderRadius: 20,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: 24,
        maxWidth: '100%',
        padding: 24,
        width: 284,
      }}
    >
      <span style={{ alignItems: 'center', display: 'flex', height: 40, justifyContent: 'center', width: 40 }}>
        <img src={ui.icon} alt='' width={ui.w} height={ui.h} style={{ display: 'block' }} />
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <p style={popupTitleStyle}>{title}</p>
        {detail ? (
          <p style={{ color: 'var(--neutral-500)', fontSize: 13, lineHeight: 1.3, margin: 0, textAlign: 'center' }}>
            {detail}
          </p>
        ) : null}
      </div>
      <button
        type='button'
        onClick={() => {
          hapticSubtle()
          onButton()
        }}
        data-testid='pos-alert-button'
        style={{
          background: ui.color,
          border: 'none',
          borderRadius: 16,
          color: 'var(--white)',
          cursor: 'pointer',
          fontFamily: 'Titillium Web, sans-serif',
          fontSize: 14,
          fontWeight: 600,
          height: 48,
          letterSpacing: 1,
          lineHeight: '16px',
          maxWidth: '100%',
          padding: '0 16px',
          textTransform: 'uppercase',
          width: 236,
        }}
      >
        {buttonLabel}
      </button>
    </div>
  )
}

/** Figma "Card / Asset": 64px rounded card with a 40px logo, a label and a chevron. */
export function PosCard({
  logo,
  label,
  selected,
  selectedBg = POS_COLORS.cardSelected,
  onClick,
  testId,
  style,
}: {
  logo: ReactNode
  label: string
  selected: boolean
  selectedBg?: string
  onClick: () => void
  testId?: string
  style?: CSSProperties
}) {
  return (
    <button
      type='button'
      aria-pressed={selected}
      data-testid={testId}
      onClick={() => {
        hapticSubtle()
        onClick()
      }}
      style={{
        alignItems: 'center',
        background: selected ? selectedBg : POS_COLORS.card,
        border: 'none',
        borderRadius: 20,
        color: 'var(--white)',
        cursor: 'pointer',
        display: 'flex',
        gap: 8,
        height: 64,
        minWidth: 0,
        padding: '8px 12px',
        textAlign: 'left',
        ...style,
      }}
    >
      <span style={{ display: 'flex', flexShrink: 0, height: 40, width: 40 }}>{logo}</span>
      <span
        style={{
          flex: 1,
          fontFamily: 'Titillium Web, sans-serif',
          fontSize: 14,
          fontWeight: 600,
          letterSpacing: 1,
          lineHeight: '16px',
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
      <span aria-hidden style={{ alignItems: 'center', display: 'flex', height: 24, justifyContent: 'center', width: 24 }}>
        <img src='/images/icons/figma/chevron-down.svg' alt='' width={14} height={8} style={{ display: 'block' }} />
      </span>
    </button>
  )
}

/** Logo of a POS payment method, as on the terminal's method cards. */
export const methodLogo = (method: PosMethod): string =>
  method === TRANSFER_METHOD.lightning ? '/images/icons/figma/lightningOrange.svg' : '/images/icons/figma/arkadeLogo.svg'
