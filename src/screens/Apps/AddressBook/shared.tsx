import { CSSProperties, ReactNode } from 'react'
import { TFunction } from 'i18next'
import { hapticLight, hapticSubtle } from '../../../lib/haptics'
import { AddressBookEntry, AddressType } from '../../../lib/addressBook'
import { APP_COLORS, FieldRow, Glyph, fieldValueStyle, tileStyle } from '../shared'


const TYPE_LOGOS: Record<AddressType, string> = {
  [AddressType.Bitcoin]: '/images/asset_logos/BTC.svg',
  [AddressType.Ark]: '/images/icons/figma/arkadeLogo.svg',
  [AddressType.Ethereum]: '/images/asset_logos/ETH.svg',
  [AddressType.Polygon]: '/images/asset_logos/POL.svg',
  [AddressType.Bank]: '/images/icons/figma/BankNetwork.svg',
}

/** Short type name for pickers: "Bitcoin", "Bank account", … */
export const typeName = (t: TFunction, type: AddressType): string => t(`apps.addressBook.types.${type}`)

/** "Bitcoin address", "Bank account", … (the caption over an entry's value). */
export const typeCaption = (t: TFunction, type: AddressType): string =>
  type === AddressType.Bank ? typeName(t, type) : t('apps.addressBook.typeAddress', { type: typeName(t, type) })

const isTile = (type: AddressType) => type === AddressType.Bank || type === AddressType.Ark

export function EntryLogo({ type, size = 40 }: { type: AddressType; size?: number }) {
  return (
    <img
      src={TYPE_LOGOS[type]}
      alt=''
      width={size}
      height={size}
      // The bank and Arkade logos are rounded-square tiles; the others are discs.
      style={{ display: 'block', flexShrink: 0, borderRadius: isTile(type) ? size / 4 : '50%' }}
    />
  )
}

/** Keeps the start and end of a long address: "bc1qxy2k…x0wlh". */
export const shortAddress = (address: string): string =>
  address.length <= 20 ? address : `${address.slice(0, 10)}…${address.slice(-8)}`

/** IBAN with only the last four digits showing. */
export const maskedIban = (iban: string): string => `•••• ${iban.slice(-4)}`

/** Title of an entry: its label, or for a bank account the bank / holder. */
export const entryTitle = (t: TFunction, entry: AddressBookEntry): string =>
  entry.label || entry.bank?.bankName || entry.bank?.holder || typeCaption(t, entry.type)

/** "3 wallets · 1 bank account" */
export function entriesSummary(t: TFunction, entries: AddressBookEntry[]): string {
  const banks = entries.filter((e) => e.type === AddressType.Bank).length
  const wallets = entries.length - banks
  const parts = []
  if (wallets) parts.push(t('apps.addressBook.walletsCount', { count: wallets }))
  if (banks) parts.push(t('apps.addressBook.bankCount', { count: banks }))
  return parts.join(' · ')
}

// ─── Avatar ─────────────────────────────────────────────────────────────────

export const initials = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[words.length - 1][0]).toUpperCase()
}

export function Avatar({ name, size = 52 }: { name: string; size?: number }) {
  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        flexShrink: 0,
        background: 'var(--blue-medium)',
        color: 'white',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: Math.round(size * 0.37),
        fontWeight: 600,
      }}
    >
      {initials(name)}
    </span>
  )
}

// ─── Layout pieces ──────────────────────────────────────────────────────────

/** Small uppercase caption above a section, e.g. "RECENT", "MY ADDRESSES", "A". */
export function SectionLabel({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <p
      id={id}
      style={{
        margin: 0,
        fontSize: 11,
        fontWeight: 600,
        letterSpacing: 0.88,
        lineHeight: '17px',
        textTransform: 'uppercase',
        color: APP_COLORS.muted,
      }}
    >
      {children}
    </p>
  )
}

export function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
}) {
  return (
    <label
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        height: 45,
        padding: '0 14px',
        borderRadius: 16,
        background: APP_COLORS.tile,
        boxSizing: 'border-box',
      }}
    >
      <Glyph src='/images/icons/figma/Search.svg' box={20} />
      <input
        type='search'
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
        data-testid='address-book-search'
        style={{
          flex: 1,
          minWidth: 0,
          padding: 0,
          border: 'none',
          outline: 'none',
          background: 'transparent',
          color: 'var(--white)',
          fontFamily: 'inherit',
          fontSize: 14,
        }}
      />
      {value ? (
        <button
          type='button'
          aria-label='Clear'
          onClick={() => onChange('')}
          style={{ display: 'flex', padding: 0, border: 'none', background: 'none', cursor: 'pointer' }}
        >
          <Glyph src='/images/icons/figma/close.svg' box={18} width={11} height={11} style={{ opacity: 0.6 }} />
        </button>
      ) : null}
    </label>
  )
}

interface ListRowProps {
  icon: ReactNode
  title: string
  subtitle?: string
  right?: ReactNode
  onClick?: () => void
  testId?: string
}

/** 64px row: 40px logo / avatar, title over a muted subtitle, optional right content. */
export function ListRow({ icon, title, subtitle, right, onClick, testId }: ListRowProps) {
  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      data-testid={testId}
      onClick={
        onClick
          ? () => {
              hapticSubtle()
              onClick()
            }
          : undefined
      }
      onKeyDown={onClick ? (e) => (e.key === 'Enter' ? onClick() : undefined) : undefined}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        height: 64,
        padding: '0 16px 0 12px',
        boxSizing: 'border-box',
        cursor: onClick ? 'pointer' : 'default',
      }}
    >
      {icon}
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
        <span style={{ ...ellipsis, fontSize: 14, fontWeight: 600, lineHeight: '16px', color: 'var(--white)' }}>
          {title}
        </span>
        {subtitle ? <span style={{ ...ellipsis, fontSize: 12, color: APP_COLORS.muted }}>{subtitle}</span> : null}
      </span>
      {right ? <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>{right}</span> : null}
    </div>
  )
}

const ellipsis: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }

/** Rows grouped in one rounded panel, with hairline dividers between them. */
export function GroupedList({ children }: { children: ReactNode[] }) {
  return (
    <div style={tileStyle}>
      {children.map((child, i) => (
        <div key={(child as React.ReactElement).key ?? i}>
          {i > 0 ? (
            <div style={{ height: 1, marginLeft: 64, marginRight: 16, background: 'rgba(255,255,255,0.06)' }} />
          ) : null}
          {child}
        </div>
      ))}
    </div>
  )
}

/** Centred uppercase text button: "+ ADD WALLET OR BANK ACCOUNT", "DELETE CONTACT". */
export function TextLink({
  label,
  onClick,
  danger,
  dashed,
  testId,
}: {
  label: string
  onClick: () => void
  danger?: boolean
  /** Dashed outline, as on the "+ ADD WALLET OR BANK ACCOUNT" link. */
  dashed?: boolean
  testId?: string
}) {
  return (
    <button
      type='button'
      data-testid={testId}
      onClick={() => {
        hapticLight()
        onClick()
      }}
      style={{
        width: '100%',
        height: 46,
        padding: 0,
        border: dashed ? '1px dashed rgba(255, 255, 255, 0.3)' : 'none',
        borderRadius: dashed ? 16 : 0,
        boxSizing: 'border-box',
        background: 'none',
        color: danger ? 'var(--red)' : 'var(--white)',
        fontFamily: 'inherit',
        fontSize: 14,
        fontWeight: 600,
        letterSpacing: 1,
        textTransform: 'uppercase',
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  )
}

/** Round blue "+" button floating above the bottom bar. */
export function Fab({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type='button'
      aria-label={label}
      data-testid='address-book-add'
      onClick={() => {
        hapticLight()
        onClick()
      }}
      style={{
        position: 'absolute',
        right: 16,
        bottom: 'calc(var(--pill-navbar-slot, 0px) + 16px)',
        zIndex: 2,
        width: 56,
        height: 56,
        borderRadius: '50%',
        border: 'none',
        background: 'var(--blue-primary)',
        color: 'white',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: '0 6px 16px rgba(0, 0, 0, 0.4)',
        cursor: 'pointer',
      }}
    >
      <Glyph src='/images/icons/figma/Plus.svg' box={28} />
    </button>
  )
}

/** 40px blue disc with a white glyph (the "Logo / Icon" component). */
export function IconDisc({ children, size = 40 }: { children: ReactNode; size?: number }) {
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: 'var(--blue-medium)',
        color: 'white',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {children}
    </span>
  )
}

// ─── Inputs ─────────────────────────────────────────────────────────────────

interface TextFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  right?: ReactNode
  testId?: string
  uppercase?: boolean
}

/** FieldRow holding a text input. */
export function TextField({ label, value, onChange, placeholder, right, testId, uppercase }: TextFieldProps) {
  return (
    <FieldRow label={label} right={right}>
      <input
        type='text'
        value={value}
        placeholder={placeholder}
        aria-label={label}
        data-testid={testId}
        autoCapitalize={uppercase ? 'characters' : undefined}
        autoCorrect='off'
        spellCheck={false}
        onChange={(e) => onChange(uppercase ? e.target.value.toUpperCase() : e.target.value)}
        style={{
          ...fieldValueStyle,
          width: '100%',
          padding: 0,
          border: 'none',
          outline: 'none',
          background: 'transparent',
          fontFamily: 'inherit',
        }}
      />
    </FieldRow>
  )
}
