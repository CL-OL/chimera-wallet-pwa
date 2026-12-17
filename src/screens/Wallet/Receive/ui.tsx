/**
 * Redesigned Receive pieces (Figma "Chimera_APP-v2 / Receive"): the captioned
 * asset and network selectors, the deposit address card, the sender card of
 * the Arkade Wrap deposit and the copyable bank fields. The look they share
 * with Send (colours, info lines, option sheets) comes from Send/ui.
 */

import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import QrCode from '../../../components/QrCode'
import { useToast } from '../../../components/Toast'
import AssetIcon from '../../../icons/AssetIcon'
import { ASSETS, ASSET_LIST, assetSupportsBankTransfer, getDisplayTicker, getWrappedAssetId } from '../../../lib/assets'
import { copyToClipboard } from '../../../lib/clipboard'
import { prettyLongText } from '../../../lib/format'
import { hapticLight, hapticSubtle } from '../../../lib/haptics'
import { SEND_NETWORK_LIST } from '../../../lib/networks'
import { getSourceChains, requireAssetChainOption, type SourceChainId } from '../../../lib/sourceChains'
import { TRANSFER_METHOD, type TransferMethod } from '../../../lib/transferMethods'
import { FlowContext } from '../../../providers/flow'
import { NavigationContext, Pages } from '../../../providers/navigation'
import {
  NetworkLogo,
  SendIcon,
  cx,
  networkLogoFor,
  useNetworkNames,
  type SendNetworkChoice,
  type SendOption,
} from '../Send/ui'
import './ui.css'

const ICONS = '/images/icons/figma/receive'

/** An icon from the Receive exports, centred in its 18 or 24px box. */
export function ReceiveIcon({ name, box = 24 }: { name: string; box?: 18 | 24 }) {
  return (
    <span aria-hidden className={cx('v2-icon', box === 18 && 'v2-icon--18')}>
      <img src={`${ICONS}/${name}.svg`} alt='' />
    </span>
  )
}

// ─── Selectors ──────────────────────────────────────────────────────────────

interface SelectorFieldProps {
  caption?: string
  label: string
  icon: ReactNode
  onClick?: () => void
  /** The network chevron is muted in the design; the asset one is white. */
  mutedChevron?: boolean
}

/** "Asset Selector", "Network Selector", "Currency Selector": 64px row with an optional caption. */
export function SelectorField({ caption, label, icon, onClick, mutedChevron }: SelectorFieldProps) {
  return (
    <button type='button' onClick={onClick} disabled={!onClick} className='v2-plain-button v2-field'>
      {icon}
      <span className='v2-field__column v2-field__text'>
        {caption ? <span className='v2-caption'>{caption}</span> : null}
        <span className='v2-label v2-selector__value'>{label}</span>
      </span>
      {onClick ? <SendIcon name={mutedChevron ? 'chevron-down-muted' : 'chevron-down'} /> : null}
    </button>
  )
}

/** Every listed asset, as rows of the asset sheet. */
export const receiveAssetOptions = (assets = ASSET_LIST): SendOption[] =>
  assets
    .filter((asset) => !asset.comingSoon)
    .map((asset) => ({
      id: asset.symbol,
      label: `${asset.name} ${getDisplayTicker(asset.symbol)}`,
      icon: <AssetIcon symbol={asset.symbol} size={40} />,
    }))

const isMethod = (choice: string): choice is TransferMethod =>
  (Object.values(TRANSFER_METHOD) as string[]).includes(choice)

/**
 * The networks an asset can be received over, in the design's order. Bitcoin
 * picks one of the wallet's transfer methods; every other asset arrives over
 * Arkade, through Arkade Wrap from one of its native chains, or by bank.
 */
export function useReceiveNetworks(assetSymbol: string) {
  const { t } = useTranslation()
  const names = useNetworkNames(assetSymbol)
  const bank = assetSupportsBankTransfer(assetSymbol, 'buy')
  const isBitcoin = assetSymbol === ASSETS.BTC.symbol

  const choices: SendNetworkChoice[] = isBitcoin
    ? SEND_NETWORK_LIST.map((network) => network.id).filter((id) => id !== TRANSFER_METHOD.bank || bank)
    : [
        TRANSFER_METHOD.ark,
        ...getSourceChains(assetSymbol, 'wrap').map(({ chain }) => chain.id),
        ...(bank ? [TRANSFER_METHOD.bank] : []),
      ]

  const labelFor = (choice: SendNetworkChoice | undefined): string =>
    choice ? names.fieldLabel(choice) : t('components.receive.selectNetwork')

  const options: SendOption[] = choices.map((choice) => ({
    id: choice,
    label: names.optionLabel(choice),
    icon: <NetworkLogo logo={networkLogoFor(choice)} />,
  }))

  return { options, labelFor }
}

/**
 * Moves the receive to the screen that handles a network: the bank deposit,
 * the Arkade Wrap deposit for a native chain, or the address/invoice screen
 * for a transfer method.
 */
export function useLeaveForReceiveNetwork() {
  const { setRecvInfo, setWrapRecvInfo } = useContext(FlowContext)
  const { navigate } = useContext(NavigationContext)
  return (choice: SendNetworkChoice, assetSymbol: string, arkAddress = '') => {
    const assetId = assetSymbol === ASSETS.BTC.symbol ? undefined : getWrappedAssetId(assetSymbol)
    if (isMethod(choice)) {
      setRecvInfo((prev) => ({ ...prev, assetId, method: choice, invoice: undefined, pendingLnReceive: undefined }))
      navigate(choice === TRANSFER_METHOD.bank ? Pages.BankReceive : Pages.ReceiveAmount)
      return
    }
    const option = requireAssetChainOption(assetSymbol, choice, 'wrap')
    setWrapRecvInfo({
      assetSymbol,
      chainId: choice as SourceChainId,
      ticker: option.ticker,
      receiver: arkAddress,
      sender: '',
    })
    navigate(Pages.WrapReceive)
  }
}

// ─── Buttons ────────────────────────────────────────────────────────────────

interface CardButtonProps {
  icon: string
  label: string
  onClick: () => void
  disabled?: boolean
  grow?: boolean
  testId?: string
}

/** "Button / Copy", "Button / Share", "Button / Paste", …: the translucent pill. */
export function CardButton({ icon, label, onClick, disabled, grow, testId }: CardButtonProps) {
  return (
    <button
      type='button'
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      className={cx('v2-card-button', grow && 'v2-card-button--grow')}
    >
      <ReceiveIcon name={icon} box={18} />
      {label}
    </button>
  )
}

/** Copies `value`, confirms it with a toast, and reports the copy for 2s. */
function useCopy(value: string) {
  const { t } = useTranslation()
  const { toast } = useToast()
  const [copied, setCopied] = useState(false)
  const timeout = useRef<ReturnType<typeof setTimeout>>()

  useEffect(() => setCopied(false), [value])
  useEffect(() => () => clearTimeout(timeout.current), [])

  const copy = async () => {
    if (!value) return
    hapticSubtle()
    await copyToClipboard(value)
    toast(t('common.general.copyClipboard'))
    setCopied(true)
    clearTimeout(timeout.current)
    timeout.current = setTimeout(() => setCopied(false), 2000)
  }
  return { copied, copy }
}

// ─── Deposit address ────────────────────────────────────────────────────────

/** Six leading and four trailing characters, the design's headline form. */
const headline = (value: string) => (value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value)

interface DepositCardProps {
  title: string
  value: string
  /** Shorten the printed value, for payloads too long to read (a Lightning invoice). */
  abbreviate?: boolean
  onShare?: () => void
}

/** "Deposit Address": the QR, the address in short and full form, Copy and Share. */
export function DepositCard({ title, value, abbreviate, onShare }: DepositCardProps) {
  const { t } = useTranslation()
  const { copied, copy } = useCopy(value)
  if (!value) return null
  return (
    <div className='v2-card v2-deposit'>
      <p className='v2-caption v2-caption--tight v2-deposit__title'>{title}</p>
      <div className='v2-qr-frame'>
        <div className='v2-qr'>
          <QrCode value={value} quietModules={1} />
        </div>
      </div>
      <p className='v2-deposit__headline'>{headline(value)}</p>
      <p data-testid='receive-address' className='v2-deposit__full'>
        {abbreviate ? prettyLongText(value, 20) : value}
      </p>
      <div className='v2-row v2-full-width'>
        <CardButton
          grow
          testId='copy-address'
          icon={copied ? 'check' : 'copy'}
          label={t('common.general.copy')}
          onClick={copy}
        />
        {onShare ? <CardButton grow icon='share' label={t('common.general.share')} onClick={onShare} /> : null}
      </div>
    </div>
  )
}

// ─── Arkade Wrap sender ─────────────────────────────────────────────────────

interface SenderInputProps {
  caption: string
  value: string
  placeholder: string
  onChange: (value: string) => void
  onScan: () => void
}

/** "Sender Input": the source-chain address the deposit will come from. */
export function SenderInput({ caption, value, placeholder, onChange, onScan }: SenderInputProps) {
  const { t } = useTranslation()
  const paste = async () => {
    hapticLight()
    try {
      onChange((await navigator.clipboard.readText()).trim())
    } catch {
      // clipboard unavailable or permission denied: the field stays editable
    }
  }
  return (
    <div className='v2-card v2-sender'>
      <label className='v2-sender__field'>
        <span className='v2-caption v2-caption--tight'>{caption}</span>
        <input
          type='text'
          className='v2-input v2-sender__input'
          value={value}
          placeholder={placeholder}
          onChange={(ev) => onChange(ev.currentTarget.value)}
        />
      </label>
      <div className='v2-row'>
        <CardButton icon='paste' label={t('components.receive.paste')} onClick={paste} />
        <CardButton icon='scan-qr' label={t('apps.addressBook.scanQR')} onClick={onScan} />
      </div>
    </div>
  )
}

/** "Sender Confirmed": the address the deposit is expected from, with Edit. */
export function SenderConfirmed({ value, onEdit }: { value: string; onEdit?: () => void }) {
  const { t } = useTranslation()
  return (
    <div className='v2-card v2-sender-confirmed'>
      <ReceiveIcon name='check' box={18} />
      <span className='v2-sender-confirmed__text'>
        <span className='v2-caption v2-caption--tight'>{t('common.general.from')}</span>
        <span className='v2-sender-confirmed__value'>{headline(value)}</span>
      </span>
      {onEdit ? (
        <button type='button' onClick={onEdit} className='v2-plain-button v2-link-button'>
          {t('components.receive.edit')}
        </button>
      ) : null}
    </div>
  )
}

/** Plain helper copy under a card ("We use this address to recognise…"). */
export function ReceiveHint({ text }: { text: string }) {
  return <p className='v2-hint'>{text}</p>
}

// ─── Bank details ───────────────────────────────────────────────────────────

/** "Field / IBAN", "Field / Reference Code", …: a read-only bank detail, copyable when asked. */
export function CopyField({
  label,
  value,
  copyable,
  badge,
}: {
  label: string
  value: string
  copyable?: boolean
  /** A small pill in the top-right corner, e.g. "Required" */
  badge?: string
}) {
  const { copied, copy } = useCopy(value)
  if (!value) return null
  return (
    <div className='v2-field v2-field--auto v2-copy-field'>
      {badge ? <span className='v2-copy-field__badge'>{badge}</span> : null}
      <span className='v2-field__column'>
        <span className='v2-caption'>{label}</span>
        <span className='v2-label v2-copy-field__value'>{value}</span>
      </span>
      {copyable ? (
        <button type='button' aria-label={label} onClick={copy} className='v2-plain-button'>
          <ReceiveIcon name={copied ? 'check' : 'copy-field'} />
        </button>
      ) : null}
    </div>
  )
}
