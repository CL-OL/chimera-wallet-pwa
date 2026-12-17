/**
 * Building blocks shared by the redesigned Apps screens (Apps grid, Gift Cards,
 * Referral, Statement, Address Book), as drawn in the Chimera_APP-v2 Figma file.
 */

import { CSSProperties, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import Button from '../../components/Button'
import { hapticLight } from '../../lib/haptics'

// Figma colours that have no token yet. The app is dark-only (palette-dark is
// set statically on <html>), so these are used as-is.
export const APP_COLORS = {
  tile: 'rgba(231, 234, 236, 0.1)',
  field: 'var(--select-container-bg)', // #25252a
  muted: '#9b9ca6',
  green: '#16bf5a',
  greenBg: 'rgba(22, 191, 90, 0.2)',
  orange: '#f89b2b',
  orangeBg: 'rgba(248, 155, 43, 0.2)',
  sheet: '#1c1c24',
} as const

interface GlyphProps {
  /** Path of a glyph exported from Figma (under /images/icons/figma). */
  src: string
  /** Size of the icon's square slot in the design. */
  box?: number
  /** Rendered glyph size, when the slot is smaller than the glyph's own export. */
  width?: number
  height?: number
  style?: CSSProperties
}

/**
 * A Figma icon: its glyph centred in a square slot. Every icon used here has
 * symmetric insets in the design, so centring the glyph reproduces them.
 */
export function Glyph({ src, box = 24, width, height, style }: GlyphProps) {
  return (
    <span
      aria-hidden
      style={{
        width: box,
        height: box,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        ...style,
      }}
    >
      <img src={src} alt='' width={width} height={height} style={{ display: 'block' }} />
    </span>
  )
}

/**
 * The confirm tick of the Figma buttons (check-small), drawn in the label's
 * colour so it follows the enabled / disabled text colour.
 */
export const CheckIcon = () => (
  <span aria-hidden style={{ width: 16, height: 16, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
    <svg width='15.33' height='15.33' viewBox='0 0 15.3333 15.3333' fill='none' style={{ display: 'block' }}>
      <path
        d='M4.66667 7.66667L6.66667 9.66667L10.6667 5.66667M14.3333 7.66667C14.3333 11.3485 11.3485 14.3333 7.66667 14.3333C3.98477 14.3333 1 11.3485 1 7.66667C1 3.98477 3.98477 1 7.66667 1C11.3485 1 14.3333 3.98477 14.3333 7.66667Z'
        stroke='currentColor'
        strokeWidth={2}
        strokeLinecap='round'
        strokeLinejoin='round'
      />
    </svg>
  </span>
)

interface AppButtonProps {
  label: string
  onClick: () => void
  icon?: ReactNode
  disabled?: boolean
  loading?: boolean
  testId?: string
}

/** Figma "Button / Text / Outlined": 48px blue bar, label left, faded icon right. */
export function AppButton({ label, onClick, icon, disabled, loading, testId }: AppButtonProps) {
  const off = disabled || loading
  return (
    <Button
      label={label}
      onClick={onClick}
      icon={icon as JSX.Element | undefined}
      iconOpacity={1}
      disabled={disabled}
      loading={loading}
      testId={testId}
      style={{
        margin: 0,
        height: 48,
        borderRadius: 16,
        fontFamily: 'Titillium Web, sans-serif',
        fontWeight: 600,
        fontSize: 14,
        letterSpacing: 1,
        // Disabled look from the design: grey bar with dark text, not a faded blue one.
        ...(off && !loading ? { opacity: 1, background: 'rgba(255, 255, 255, 0.25)', color: '#101015' } : {}),
      }}
    />
  )
}

interface FieldRowProps {
  /** Small uppercase caption, e.g. "REDEEM CODE". */
  label: string
  /** Main line. Ignored when `children` is given (e.g. an input). */
  value?: string
  children?: ReactNode
  /** 40px logo on the left. */
  icon?: ReactNode
  /** Icons / buttons on the right. */
  right?: ReactNode
  /** Makes the whole row a picker. */
  onClick?: () => void
  testId?: string
}

export const fieldValueStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 600,
  lineHeight: '16px',
  letterSpacing: 1,
  color: 'var(--white)',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}

/** Figma "Field / …" and "… Selector": 64px row on #25252a, caption over value. */
export function FieldRow({ label, value, children, icon, right, onClick, testId }: FieldRowProps) {
  const style: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    height: 64,
    padding: '8px 12px',
    borderRadius: 20,
    border: 'none',
    background: APP_COLORS.field,
    color: 'var(--white)',
    boxSizing: 'border-box',
    textAlign: 'left',
    fontFamily: 'inherit',
  }
  const content = (
    <>
      {icon}
      <span style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1, minWidth: 0 }}>
        <span
          style={{
            fontSize: 10,
            fontWeight: 600,
            lineHeight: '16px',
            letterSpacing: 1,
            textTransform: 'uppercase',
            color: APP_COLORS.muted,
          }}
        >
          {label}
        </span>
        {children ?? <span style={fieldValueStyle}>{value}</span>}
      </span>
      {right ? <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>{right}</span> : null}
    </>
  )
  if (!onClick) {
    return (
      <div data-testid={testId} style={style}>
        {content}
      </div>
    )
  }
  return (
    <button
      type='button'
      data-testid={testId}
      onClick={() => {
        hapticLight()
        onClick()
      }}
      style={{ ...style, cursor: 'pointer' }}
    >
      {content}
    </button>
  )
}

/** Unstyled square button for the icons at the right of a FieldRow. */
export function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type='button'
      aria-label={label}
      onClick={() => {
        hapticLight()
        onClick()
      }}
      style={{
        display: 'flex',
        padding: 0,
        border: 'none',
        background: 'none',
        cursor: 'pointer',
      }}
    >
      {children}
    </button>
  )
}

/** Down chevron shown at the right of the selector rows. */
export const SelectorChevron = () => <Glyph src='/images/icons/figma/chevron-down.svg' />

/** Rounded translucent panel used for tiles and grouped content. */
export const tileStyle: CSSProperties = {
  background: APP_COLORS.tile,
  borderRadius: 16,
  overflow: 'hidden',
}

/** Section heading, e.g. "Third Party Apps" (18px) or "My gift cards" (16px). */
export function SectionTitle({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return <p style={{ margin: 0, fontSize: size, fontWeight: 600, color: 'var(--white)' }}>{children}</p>
}

/** Inner padding of the Figma bottom sheets: 12px top, 16px sides, 40px bottom plus the safe area. */
export const SHEET_PADDING = '12px 16px calc(40px + env(safe-area-inset-bottom, 0px))'

/** Figma sheet header: 18px title with a close ✕ on the right. */
export function SheetHeader({ title, onClose }: { title: string; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <p style={{ margin: 0, fontSize: 18, fontWeight: 600, color: 'var(--white)' }}>{title}</p>
      <IconButton label={t('common.general.close')} onClick={onClose}>
        <Glyph src='/images/icons/figma/close.svg' />
      </IconButton>
    </div>
  )
}
