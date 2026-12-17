/**
 * Redesigned Send pieces (Figma "Chimera_APP-v2 / Send"): the asset pill, the
 * network and address fields, the info box, the option sheets and the amount
 * shortcuts. Kept local to the Send screens until the other flows move to the
 * new design, so the shared selectors used elsewhere keep their current look.
 */

import { useContext, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import SheetModal from '../../../components/SheetModal'
import AssetIcon from '../../../icons/AssetIcon'
import XIcon from '../../../icons/X'
import { hapticLight } from '../../../lib/haptics'
import { assetSupportsBankTransfer, getDisplayTicker } from '../../../lib/assets'
import { SEND_NETWORK_LIST } from '../../../lib/networks'
import {
  getSourceChains,
  requireAssetChainOption,
  requireSourceChain,
  type SourceChainId,
} from '../../../lib/sourceChains'
import { FlowContext } from '../../../providers/flow'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { TRANSFER_METHOD, type InfoItem, type TransferMethod } from '../../../lib/transferMethods'

import './ui.css'

const ICONS = '/images/icons/figma/send'

/** Joins class names, skipping empty ones. */
export const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ')

/** An icon glyph centred in its Figma icon box (16, 18, 20 or 24px), at the glyph's own size. */
export function SendIcon({ name, box = 24, className }: { name: string; box?: 16 | 18 | 20 | 24; className?: string }) {
  return (
    <span aria-hidden className={cx('v2-icon', box !== 24 && `v2-icon--${box}`, className)}>
      <img src={`${ICONS}/${name}.svg`} alt='' />
    </span>
  )
}

// ─── Network logo (Figma "Logo / Network": square = network/method) ────────

export type SendNetworkLogo =
  { kind: 'ark' | 'lightning' | 'bank' | 'native' | 'placeholder' } | { kind: 'chain'; id: SourceChainId }

/** The 40px bordered square every network glyph sits in. */
function NetworkBox({ dashed, children }: { dashed?: boolean; children: ReactNode }) {
  return <span className={cx('v2-network-box', dashed && 'v2-network-box--placeholder')}>{children}</span>
}

const fullLogo = (name: string) => (
  // These exports already include the 40px bordered square
  <img className='v2-network-logo' src={`${ICONS}/${name}.svg`} alt='' />
)

export function NetworkLogo({ logo }: { logo: SendNetworkLogo }) {
  switch (logo.kind) {
    case 'native':
      return fullLogo('native-chain')
    case 'chain':
      return logo.id === 'ethereum' ? (
        <NetworkBox>
          <img src={`${ICONS}/chain-ethereum.svg`} alt='' />
        </NetworkBox>
      ) : (
        fullLogo(`chain-${logo.id}`)
      )
    case 'placeholder':
      return (
        <NetworkBox dashed>
          <SendIcon name='withdrawal' className='v2-icon--faded' />
        </NetworkBox>
      )
    case 'ark':
      // The Arkade logo export already includes the 40px bordered square
      return <img className='v2-network-logo' src='/images/icons/figma/arkadeLogo.svg' alt='' width={40} height={40} />
    case 'lightning':
      // The bolt's export is cropped to the glyph, so it centres in the box at its own size
      return (
        <NetworkBox>
          <img src={`${ICONS}/lightning.svg`} alt='' width={16.8} height={24} />
        </NetworkBox>
      )
    default:
      return (
        <NetworkBox>
          <SendIcon name={logo.kind} />
        </NetworkBox>
      )
  }
}

// ─── Sending networks ───────────────────────────────────────────────────────

/** A transfer method, or a native chain an Arkade Wrap asset can be unwrapped to. */
export type SendNetworkChoice = TransferMethod | SourceChainId

const isMethod = (choice: string): choice is TransferMethod =>
  (Object.values(TRANSFER_METHOD) as string[]).includes(choice)

export const networkLogoFor = (choice: SendNetworkChoice | undefined): SendNetworkLogo => {
  if (!choice) return { kind: 'placeholder' }
  if (!isMethod(choice)) return { kind: 'chain', id: choice }
  return choice === TRANSFER_METHOD.bitcoin ? { kind: 'native' } : { kind: choice }
}

/**
 * The design's names for a network: the list in the picker sheet, and the
 * selected one in its field ("ARK" in the list reads "ARKADE" once chosen;
 * Bitcoin's own chain is prefixed with the asset).
 */
export function useNetworkNames(assetSymbol: string) {
  const { t } = useTranslation()
  const optionLabel = (choice: SendNetworkChoice): string => {
    if (!isMethod(choice)) return t('components.networkNames.chain', { name: requireSourceChain(choice).name })
    switch (choice) {
      case TRANSFER_METHOD.ark:
        return t('components.networkNames.ark')
      case TRANSFER_METHOD.bitcoin:
        return t('components.networkNames.nativeChain')
      case TRANSFER_METHOD.lightning:
        return t('components.networkNames.lightning')
      default:
        return t('components.networkNames.bank')
    }
  }
  const fieldLabel = (choice: SendNetworkChoice): string => {
    if (choice === TRANSFER_METHOD.ark) return t('components.networkNames.arkSelected')
    if (choice === TRANSFER_METHOD.bitcoin) return `${getDisplayTicker(assetSymbol)} - ${optionLabel(choice)}`
    return optionLabel(choice)
  }
  return { optionLabel, fieldLabel }
}

/**
 * The networks an asset can be sent over, in the design's order. Assets bridged
 * by Arkade Wrap leave over Arkade, to a native chain, or by bank; BTC picks
 * one of the wallet's transfer methods.
 */
export function useSendNetworks(assetSymbol: string, unwrapAllowed = true) {
  const { t } = useTranslation()
  const names = useNetworkNames(assetSymbol)
  const chains = unwrapAllowed ? getSourceChains(assetSymbol, 'unwrap') : []
  const bank = assetSupportsBankTransfer(assetSymbol, 'sell')
  const usesChains = chains.length > 0

  const choices: SendNetworkChoice[] = usesChains
    ? [TRANSFER_METHOD.ark, ...chains.map(({ chain }) => chain.id), ...(bank ? [TRANSFER_METHOD.bank] : [])]
    : SEND_NETWORK_LIST.map((network) => network.id).filter((id) => id !== TRANSFER_METHOD.bank || bank)

  const labelFor = (choice: SendNetworkChoice | undefined): string =>
    choice ? names.fieldLabel(choice) : t('components.send.selectNetwork')

  const options: SendOption[] = choices.map((choice) => ({
    id: choice,
    label: names.optionLabel(choice),
    icon: <NetworkLogo logo={networkLogoFor(choice)} />,
  }))

  return { options, usesChains, labelFor }
}

// ─── Asset pill ─────────────────────────────────────────────────────────────

export function AssetPill({ symbol, label, onClick }: { symbol: string; label: string; onClick?: () => void }) {
  return (
    <button type='button' onClick={onClick} disabled={!onClick} className='v2-plain-button v2-asset-pill'>
      <AssetIcon symbol={symbol} size={20} />
      <span className='v2-label v2-asset-pill__label'>{label}</span>
      {onClick ? <SendIcon name='chevron-down' /> : null}
    </button>
  )
}

// ─── Fields ─────────────────────────────────────────────────────────────────

/** "Network Selector": the chosen sending network, or the empty placeholder. */
export function NetworkField({ label, icon, onClick }: { label: string; icon: ReactNode; onClick?: () => void }) {
  return (
    <button type='button' onClick={onClick} disabled={!onClick} className='v2-plain-button v2-field'>
      {icon}
      <span className='v2-label v2-field__text'>{label}</span>
      {onClick ? <SendIcon name='chevron-down-muted' /> : null}
    </button>
  )
}

interface AddressFieldProps {
  name?: string
  value: string
  placeholder: string
  onChange: (value: string) => void
  onEnter?: () => void
  onScan: () => void
  onAddressBook?: () => void
  /** Locked, e.g. once a deposit is on its way. */
  disabled?: boolean
}

/** "Field / Address": the recipient input with scan and address book. */
export function AddressField({
  name,
  value,
  placeholder,
  onChange,
  onEnter,
  onScan,
  onAddressBook,
  disabled,
}: AddressFieldProps) {
  const tap = (fn: () => void) => () => {
    hapticLight()
    fn()
  }
  return (
    <div className='v2-field'>
      <input
        name={name}
        className='v2-input v2-input--grow'
        value={value}
        placeholder={placeholder}
        onChange={(ev) => onChange(ev.currentTarget.value)}
        onKeyUp={(ev) => ev.key === 'Enter' && onEnter?.()}
        readOnly={disabled}
      />
      {disabled ? null : value ? (
        <button type='button' aria-label='Clear' onClick={tap(() => onChange(''))} className='v2-plain-button v2-clear'>
          <XIcon />
        </button>
      ) : (
        <span className='v2-row'>
          <button type='button' aria-label='Scan' onClick={tap(onScan)} className='v2-plain-button'>
            <SendIcon name='scan' />
          </button>
          {onAddressBook ? (
            <button type='button' aria-label='Address book' onClick={tap(onAddressBook)} className='v2-plain-button'>
              <SendIcon name='book' />
            </button>
          ) : null}
        </span>
      )}
    </div>
  )
}

// ─── Info box ───────────────────────────────────────────────────────────────

export interface SendInfoLine {
  icon: 'info' | 'time' | 'fees'
  /** Bold lead-in, e.g. "Transfer Time". */
  title?: string
  text: ReactNode
}

// The design uses the gift glyph for the transfer-time line
const INFO_ICON: Record<SendInfoLine['icon'], string> = { info: 'info', time: 'gift', fees: 'receipt' }

export function SendInfoBox({ lines }: { lines: SendInfoLine[] }) {
  if (!lines.length) return null
  return (
    <div className='v2-info'>
      {lines.map((line) => (
        <div key={`${line.icon}:${line.title ?? ''}:${String(line.text)}`} className='v2-info__line'>
          <SendIcon name={INFO_ICON[line.icon]} box={16} />
          <p className='v2-info__text'>
            {line.title ? <strong>{line.title} </strong> : null}
            {line.text}
          </p>
        </div>
      ))}
    </div>
  )
}

/** The method's terms as info lines (TERMS_AND_CONDITIONS.send[method]). */
export function useTermsLines(items: InfoItem[]): SendInfoLine[] {
  const { t } = useTranslation()
  return items.map((item) => {
    if (item.icon === 'clock' || item.icon === 'time') {
      return { icon: 'time', title: t('components.send.transferTime'), text: t(item.text) }
    }
    if (item.icon === 'receipt' || item.icon === 'fees') {
      return { icon: 'fees', title: t('components.send.feesAmount'), text: t(item.text) }
    }
    return { icon: 'info', text: t(item.text) }
  })
}

// ─── Option sheet (Figma "Modal / Select Asset", "Modal / Select Sending Network") ─

export interface SendOption {
  id: string
  label: string
  icon: ReactNode
}

interface OptionSheetProps {
  isOpen: boolean
  onClose: () => void
  onSelect: (id: string) => void
  options: SendOption[]
  selected?: string
  title: string
  searchable?: boolean
}

export function OptionSheet({ isOpen, onClose, onSelect, options, selected, title, searchable }: OptionSheetProps) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')

  const needle = query.trim().toLowerCase()
  const shown = needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : options

  const close = () => {
    setQuery('')
    onClose()
  }

  return (
    <SheetModal isOpen={isOpen} onClose={close} flush>
      <div className='v2-sheet'>
        <p className='v2-sheet__title'>{title}</p>
        <div className='v2-sheet__list'>
          {searchable ? (
            <label className='v2-sheet__search'>
              <SendIcon name='search' box={20} />
              <input
                className='v2-input v2-input--grow'
                value={query}
                placeholder={t('components.send.search')}
                onChange={(ev) => setQuery(ev.currentTarget.value)}
              />
            </label>
          ) : null}
          {shown.map((option) => (
            <button
              key={option.id}
              type='button'
              onClick={() => {
                onSelect(option.id)
                close()
              }}
              className='v2-plain-button v2-field'
            >
              {option.icon}
              <span className='v2-label v2-field__text'>{option.label}</span>
              <SendIcon name={option.id === selected ? 'radio-on' : 'radio-off'} />
            </button>
          ))}
        </div>
      </div>
    </SheetModal>
  )
}

/**
 * Moves the send to the screen that handles a network: the bank screen, the
 * Arkade Unwrap screen for a native chain, or the send form for a transfer
 * method. `recipient` is carried over to a chain when it's valid there.
 */
export function useLeaveForNetwork() {
  const { setSendInfo, setUnwrapSendInfo } = useContext(FlowContext)
  const { navigate } = useContext(NavigationContext)
  return (choice: SendNetworkChoice, assetSymbol: string, recipient = '') => {
    if (isMethod(choice)) {
      setSendInfo((prev) => ({ ...prev, method: choice }))
      navigate(choice === TRANSFER_METHOD.bank ? Pages.BankSend : Pages.SendForm)
      return
    }
    const option = requireAssetChainOption(assetSymbol, choice, 'unwrap')
    const pasted = recipient.trim()
    setUnwrapSendInfo({
      assetSymbol,
      chainId: choice,
      ticker: option.ticker,
      sender: '',
      receiver: option.chain.isValidAddress(pasted) ? pasted : '',
    })
    navigate(Pages.UnwrapSend)
  }
}

// ─── Bank transfer pieces (Figma "Send / … / Bank Transfer / Step 01-02") ─

/** Round currency logo: the EU flag for EUR, the Swiss flag for CHF. */
export function CurrencyLogo({ currency }: { currency: string }) {
  if (currency === 'EUR') {
    return (
      <span className='v2-currency-eur'>
        <img src={`${ICONS}/eu-stars.svg`} alt='' />
      </span>
    )
  }
  if (currency === 'CHF') {
    return <img className='v2-currency-flag' src='/images/icons/CH.svg' alt='' width={40} height={40} />
  }
  return (
    <NetworkBox>
      <SendIcon name='currency' />
    </NetworkBox>
  )
}

export function StepLabel({ text }: { text: string }) {
  return <p className='v2-step'>{text}</p>
}

/** "Summary & Info": the amount the bank transfer will pay out. */
export function SendSummary({ text }: { text: string }) {
  return (
    <div className='v2-summary'>
      <SendIcon name='currency' />
      <p className='v2-summary__text'>{text}</p>
    </div>
  )
}

interface LabeledFieldProps {
  label: string
  value: string
  placeholder?: string
  uppercase?: boolean
  onChange: (value: string) => void
  /** Offer a paste-from-clipboard button (the IBAN field). */
  pasteable?: boolean
}

/** "Field / Account Name", "Field / IBAN", …: a small caps label over the input. */
export function LabeledField({ label, value, placeholder, uppercase, onChange, pasteable }: LabeledFieldProps) {
  const set = (v: string) => onChange(uppercase ? v.toUpperCase() : v)
  const paste = async () => {
    hapticLight()
    try {
      set((await navigator.clipboard.readText()).trim())
    } catch {
      // clipboard unavailable or permission denied: the field stays editable
    }
  }
  return (
    <div className='v2-field'>
      <label className='v2-field__column'>
        <span className='v2-caption'>{label}</span>
        <input
          type='text'
          className='v2-input'
          value={value}
          placeholder={placeholder}
          onChange={(ev) => set(ev.currentTarget.value)}
        />
      </label>
      {pasteable && !value ? (
        <button type='button' aria-label='Paste' onClick={paste} className='v2-plain-button'>
          <SendIcon name='clipboard' />
        </button>
      ) : null}
    </div>
  )
}

// ─── Amount shortcuts ───────────────────────────────────────────────────────

export function AmountShortcuts({ onPick, disabled }: { onPick: (percent: number) => void; disabled?: boolean }) {
  return (
    <div className='v2-shortcuts'>
      {[25, 50, 75, 100].map((percent) => (
        <button key={percent} type='button' onClick={() => onPick(percent)} disabled={disabled} className='v2-shortcut'>
          {percent}%
        </button>
      ))}
    </div>
  )
}

export const CONFIRM_BUTTON_PROPS = { className: 'v2-cta', style: {} }

export function ConfirmIcon({ disabled, name = 'withdrawal-dark' }: { disabled: boolean; name?: string }) {
  return <SendIcon name={name} box={16} className={disabled ? 'v2-icon--on-grey' : 'v2-icon--on-blue'} />
}
