import { useContext, useEffect, useRef, useState } from 'react'
import { FiatContext } from '../providers/fiat'
import InputContainer from './InputContainer'
import { ConfigContext } from '../providers/config'
import { prettyNumber } from '../lib/format'
import { FIAT_SYMBOLS } from '../lib/fiat'
import Focusable from './Focusable'
import { AssetOption } from '../lib/types'
import { TextSecondary } from './Text'
import CurrencySwapIcon from '../icons/CurrencySwap'
import { AssetPricesContext } from '../providers/assetPrices'
import { getAssetSymbolByAssetId } from '../lib/assets'

interface InputAmountProps {
  asset?: AssetOption
  disabled?: boolean
  focus?: boolean
  label?: string
  min?: number
  max?: number
  name?: string
  onChange: (value: string) => void
  onEnter?: () => void
  onFocus?: () => void
  onMax?: () => void
  readOnly?: boolean
  right?: JSX.Element
  value?: string
}

export default function InputAmount({
  asset,
  disabled,
  focus,
  label,
  min,
  max,
  name,
  onChange,
  onEnter,
  onFocus,
  onMax,
  readOnly,
  right,
  value,
}: InputAmountProps) {
  const { config, useFiat } = useContext(ConfigContext)
  const { toFiat, fromFiat, fiatDecimals } = useContext(FiatContext)
  const { getPriceData } = useContext(AssetPricesContext)

  const [error, setError] = useState('')
  const [otherValue, setOtherValue] = useState('')
  const [satsValue, setSatsValue] = useState(0)
  // Typing in the other unit (fiat for an asset, or the sats/fiat counterpart
  // of the display currency for bitcoin). `value`/`onChange` always stay in the
  // caller's unit; this is the text shown while flipped.
  const [flipped, setFlipped] = useState(false)
  const [altText, setAltText] = useState('')

  const isAsset = Boolean(asset?.assetId)
  const assetSymbol = asset?.assetId ? getAssetSymbolByAssetId(asset.assetId) : undefined
  const assetRate = assetSymbol ? getPriceData(assetSymbol).rate : 0
  const assetDecimals = asset?.decimals ?? 0
  const canToggle = !isAsset || assetRate > 0

  // Back to the caller's unit if an asset's price goes away
  useEffect(() => {
    if (flipped && !canToggle) setFlipped(false)
  }, [flipped, canToggle])

  /** Caller's unit -> the other unit */
  const toAlt = (base: number): string => {
    if (!base) return ''
    if (isAsset) return String(parseFloat((base * assetRate).toFixed(fiatDecimals())))
    return useFiat ? String(fromFiat(base)) : String(parseFloat(toFiat(base).toFixed(fiatDecimals())))
  }

  /** The other unit -> caller's unit */
  const fromAlt = (alt: number): string => {
    if (!alt) return ''
    if (isAsset) return String(parseFloat((alt / assetRate).toFixed(assetDecimals)))
    return useFiat ? toFiat(alt).toFixed(fiatDecimals()) : String(fromFiat(alt))
  }

  const input = useRef<HTMLInputElement>(null)

  // focus input when focus prop changes
  useEffect(() => {
    if (focus && input.current) input.current.focus()
  }, [focus])

  // update other value when sats change
  useEffect(() => {
    setError(satsValue ? (satsValue < 0 ? 'Invalid amount' : '') : '')
    setOtherValue(useFiat ? prettyNumber(satsValue, 0) : prettyNumber(toFiat(satsValue), fiatDecimals()))
  }, [satsValue])

  const handleAmountChange = (ev: React.ChangeEvent<HTMLInputElement>) => {
    let textValue = ev.currentTarget.value
    if (flipped) {
      setAltText(textValue)
      textValue = fromAlt(Number(textValue))
    }
    onChange(textValue)
    if (asset?.assetId) return
    const value = Number(textValue)
    setSatsValue(useFiat ? fromFiat(value) : value)
  }

  const minimumSats = min ?? 0
  const maximumSats = max ?? 0

  const fiatSymbol = FIAT_SYMBOLS[config.fiat]
  const fiatLabel = fiatSymbol ?? config.fiat

  const handleToggle = () => {
    if (!flipped) setAltText(toAlt(Number(value ?? 0)))
    setFlipped(!flipped)
  }

  const fiatText = (amount: string) => (fiatSymbol ? `${fiatSymbol}${amount}` : `${amount} ${config.fiat}`)
  const baseLabel = isAsset ? asset?.ticker : useFiat ? fiatLabel : 'SATS'
  const altLabel = isAsset ? fiatLabel : useFiat ? 'SATS' : fiatLabel
  const leftLabel = flipped ? altLabel : baseLabel
  // The amount in the unit not being typed
  const rightLabel = isAsset
    ? canToggle
      ? flipped
        ? `${prettyNumber(Number(value ?? 0), assetDecimals)} ${asset?.ticker}`
        : fiatText(prettyNumber(Number(value ?? 0) * assetRate, fiatDecimals()))
      : ''
    : flipped
      ? useFiat
        ? fiatText(prettyNumber(Number(value ?? 0), fiatDecimals()))
        : `${prettyNumber(Number(value ?? 0), 0)} SATS`
      : useFiat
        ? `${otherValue} SATS`
        : fiatText(otherValue)
  const fontStyle = { color: 'var(--neutral-500)', fontSize: '13px' }
  const bottomLeft =
    minimumSats && satsValue !== undefined && satsValue < minimumSats
      ? `Min: ${prettyNumber(minimumSats)} ${minimumSats === 1 ? 'SAT' : 'SATS'}`
      : ''
  const bottomRight =
    maximumSats && satsValue !== undefined && satsValue > maximumSats
      ? `Max: ${prettyNumber(maximumSats)} ${maximumSats === 1 ? 'SAT' : 'SATS'}`
      : ''

  return (
    <InputContainer error={error} label={label} right={right} bottomLeft={bottomLeft} bottomRight={bottomRight}>
      <label className='label'>
        <TextSecondary>{leftLabel}</TextSecondary>
        <input
          ref={input}
          name={name}
          type='number'
          onFocus={onFocus}
          className='input'
          inputMode='decimal'
          disabled={disabled}
          readOnly={readOnly}
          onChange={handleAmountChange}
          value={flipped ? altText : value ? Number(value) : ''}
          onKeyUp={(ev) => ev.key === 'Enter' && onEnter && onEnter()}
        />
        <TextSecondary>{rightLabel}</TextSecondary>
        {canToggle && !disabled && !readOnly ? (
          <button
            type='button'
            onClick={handleToggle}
            aria-label='Toggle between crypto and fiat'
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: '0 0 0 0.5rem',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            <span style={{ width: '20px', height: '20px', color: 'var(--white50)' }}>
              <CurrencySwapIcon />
            </span>
          </button>
        ) : null}
      </label>
      {onMax && !disabled && !readOnly ? (
        <Focusable onEnter={onMax} fit>
          <p
            role='button'
            onClick={onMax}
            aria-label='Set maximum amount'
            data-testid='input-amount-max'
            style={{ ...fontStyle, color: 'var(--purpletext)', cursor: 'pointer' }}
          >
            Max
          </p>
        </Focusable>
      ) : null}
    </InputContainer>
  )
}
