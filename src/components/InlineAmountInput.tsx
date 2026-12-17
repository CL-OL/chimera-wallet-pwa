import { useContext, useEffect, useRef, useState } from 'react'
import { ConfigContext } from '../providers/config'
import { FiatContext } from '../providers/fiat'
import { AssetPricesContext } from '../providers/assetPrices'
import { useBankUnitPrice } from '../hooks/useBankUnitPrice'
import { prettyNumber } from '../lib/format'
import { ASSETS, getDisplayTicker, type AssetSymbol, unitsToCents } from '../lib/assets'
import CurrencySwapIcon from '../icons/CurrencySwap'
import './InlineAmountInput.css'

interface InlineAmountInputProps {
  value: number
  onChange: (value: number) => void
  asset: AssetSymbol
  allowFiat?: boolean
  onAssetAmountChange?: (value: bigint) => void
  precision?: number
  disabled?: boolean
  displayValue?: string
  placeholder?: string
  ticker?: string
  ariaLabel?: string
  bankCurrency?: string // Optional: for bank transfers (EUR/CHF) - enables BTC<->bankCurrency swap
  /** 'v2': the redesigned amount (Figma "Amount / Input", Currency Swap=On). */
  variant?: 'default' | 'v2'
}

/**
 * Reusable inline amount input component with large centered text
 * Used across Send, Receive (Lightning), and Bank Transfer screens
 *
 * For regular crypto: swaps between BTC and user's fiat (USD/EUR via config)
 * For bank transfers: swaps between BTC and bank currency (EUR/CHF)
 */
export default function InlineAmountInput({
  value,
  onChange,
  asset,
  allowFiat = true,
  onAssetAmountChange,
  precision,
  disabled = false,
  displayValue: initialDisplayValue,
  placeholder = '0',
  ticker,
  ariaLabel,
  bankCurrency,
  variant = 'default',
}: InlineAmountInputProps) {
  const { config } = useContext(ConfigContext)
  const { toFiat, fromFiat, toCurrency, fromCurrency } = useContext(FiatContext)
  const { getPriceData } = useContext(AssetPricesContext)
  const bankUnitPrice = useBankUnitPrice()

  // Track whether user is entering in crypto or fiat
  const [inputMode, setInputMode] = useState<'crypto' | 'fiat'>('crypto')
  // Track the actual input string to avoid conversion issues during typing
  const [inputString, setInputString] = useState('')

  const assetInfo = ASSETS[asset]
  const assetTicker = ticker ? getDisplayTicker(ticker) : getDisplayTicker(asset)
  const isBankTransfer = Boolean(bankCurrency)

  // Calculate display values based on input mode
  // For bank transfers: value is in fiat cents/units, not satoshis
  const activeCurrency = bankCurrency || config.fiat
  const assetPrecision = precision ?? assetInfo.precision

  const isAssetAmount = Boolean(onAssetAmountChange)
  const isBtc = asset === ASSETS.BTC.symbol
  const assetRate = isAssetAmount || !isBtc ? getPriceData(asset).rate : 0
  // Bank transfers of an asset other than bitcoin: what one whole unit of it
  // costs in the bank currency (hooks/useBankUnitPrice, which BankSend also
  // prices the order with). 0 = unknown.
  const bankAssetRate = isBankTransfer && !isBtc ? bankUnitPrice(asset, activeCurrency) : 0
  const showFiat =
    allowFiat &&
    (isBankTransfer ? isBtc || bankAssetRate > 0 : isAssetAmount || !isBtc ? assetRate > 0 : true)
  // The mode to fall back to when there's no conversion: a bank transfer is
  // priced in its currency, anything else in the asset itself
  const fallbackMode = isBankTransfer ? 'fiat' : 'crypto'
  // The base units this input last reported while typing in fiat, so a value
  // set from outside (a % shortcut) can be told apart from the user's own.
  const lastFiatEmit = useRef<bigint>()

  // Back to the one unit that needs no price if the conversion goes away
  useEffect(() => {
    if (!showFiat && inputMode !== fallbackMode) {
      setInputString('')
      setInputMode(fallbackMode)
    }
  }, [showFiat, inputMode, fallbackMode])

  // A balance shortcut can replace the amount while the user is typing. Keep
  // their decimal text only while it still represents the controlled amount.
  useEffect(() => {
    if (initialDisplayValue === undefined) return
    if (inputMode === 'fiat') {
      if (lastFiatEmit.current !== unitsToCents(initialDisplayValue, assetPrecision)) setInputString('')
      return
    }
    setInputString((current) =>
      unitsToCents(current && current !== '.' ? current : '0', assetPrecision) ===
      unitsToCents(initialDisplayValue, assetPrecision)
        ? current
        : '',
    )
  }, [initialDisplayValue, assetPrecision])

  const cryptoValue = isBankTransfer
    ? isBtc
      ? fromCurrency(value, activeCurrency) / Math.pow(10, assetPrecision)
      : bankAssetRate > 0
        ? Number((value / bankAssetRate).toFixed(assetPrecision))
        : 0
    : value / Math.pow(10, assetPrecision)

  const fiatValue = isBankTransfer
    ? value // For bank transfers, value IS the fiat amount
    : isAssetAmount || !isBtc
      ? cryptoValue * assetRate
      : toFiat(value)

  // Use inputString while typing, or calculated value when empty/switching modes
  // Fiat values are always displayed to 2 decimal places
  const displayValue =
    inputString ||
    (inputMode === 'crypto' ? initialDisplayValue : undefined) ||
    (inputMode === 'crypto' ? cryptoValue || '' : fiatValue ? parseFloat(fiatValue.toFixed(2)) : '')

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputValue = e.target.value

    // Only allow numbers and decimal point
    const validInput = /^[0-9]*\.?[0-9]*$/.test(inputValue)
    if (!validInput && inputValue !== '') {
      return
    }

    setInputString(inputValue)

    if (onAssetAmountChange) {
      const empty = !inputValue || inputValue === '.'
      if (inputMode === 'fiat' && assetRate > 0) {
        const units = empty ? 0 : parseFloat(inputValue) / assetRate
        const amount = units > 0 ? unitsToCents(units.toFixed(assetPrecision), assetPrecision) : BigInt(0)
        lastFiatEmit.current = amount
        onAssetAmountChange(amount)
        return
      }
      onAssetAmountChange(empty ? BigInt(0) : unitsToCents(inputValue, assetPrecision))
      return
    }

    if (inputValue === '' || inputValue === '0') {
      onChange(0)
    } else {
      const numValue = parseFloat(inputValue)
      if (!isNaN(numValue) && numValue >= 0) {
        let finalValue: number

        if (isBankTransfer) {
          // Bank transfer mode
          if (inputMode === 'fiat') {
            // User entered fiat amount directly
            finalValue = numValue
          } else {
            // User entered the asset, convert to fiat at its exchange rate
            finalValue = isBtc
              ? toCurrency(Math.floor(numValue * Math.pow(10, assetPrecision)), activeCurrency)
              : Math.round(numValue * bankAssetRate * 100) / 100
          }
        } else {
          // Regular crypto mode
          if (inputMode === 'fiat') {
            // User entered fiat, convert to base units at the asset's price
            finalValue = isBtc
              ? fromFiat(numValue)
              : Math.floor((numValue / assetRate) * Math.pow(10, assetPrecision))
          } else {
            // User entered crypto, convert to base units
            finalValue = Math.floor(numValue * Math.pow(10, assetPrecision))
          }
        }

        onChange(finalValue)
      }
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Prevent 'e', 'E', '+', '-' which are valid in number inputs
    if (['e', 'E', '+', '-'].includes(e.key)) {
      e.preventDefault()
    }
  }

  const handleSwap = () => {
    setInputString('') // Clear input string when switching modes
    setInputMode(inputMode === 'crypto' ? 'fiat' : 'crypto')
  }

  // Display strings
  const primaryCurrency = inputMode === 'crypto' ? assetTicker : bankCurrency || config.fiat

  const secondaryValue =
    inputMode === 'crypto'
      ? `${prettyNumber(fiatValue, 2)} ${bankCurrency || config.fiat}`
      : `≈ ${prettyNumber(cryptoValue, 8)} ${assetTicker}`

  // Calculate dynamic font size based on number of digits
  const displayString = String(displayValue)
  const numDigits = displayString.length || 1
  const fontSize = numDigits <= 6 ? '2.5rem' : numDigits <= 10 ? '2rem' : '1.5rem'
  const currencyFontSize = numDigits <= 6 ? '1.25rem' : numDigits <= 10 ? '1rem' : '0.875rem'
  const inputWidth = `${Math.max(numDigits + 1, 4)}ch` // Dynamic width based on content

  if (variant === 'v2') {
    const v2Input = (
      <input
        type='number'
        step='any'
        inputMode='decimal'
        aria-label={ariaLabel}
        value={displayValue}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        className={numDigits <= 10 ? 'v2-amount__input' : 'v2-amount__input v2-amount__input--long'}
        // The input hugs its digits so the unit sits right after them
        style={{ width: `${Math.max(numDigits, 1) + 0.5}ch` }}
      />
    )
    return (
      <div className='v2-amount'>
        <div className='v2-amount__value'>
          {v2Input}
          <span className='v2-amount__unit'>{primaryCurrency}</span>
        </div>
        {showFiat ? (
          <button
            type='button'
            onClick={handleSwap}
            disabled={disabled}
            aria-label='Toggle between crypto and fiat'
            className='v2-amount__swap'
          >
            {secondaryValue}
            {/* Figma "Icon / Transaction / Swap / Vertical" at 16px */}
            <span aria-hidden className='v2-amount__swap-icon'>
              <img src='/images/icons/figma/send/swap-vertical.svg' alt='' />
            </span>
          </button>
        ) : null}
      </div>
    )
  }

  return (
    <div style={{ textAlign: 'center', width: '100%', marginTop: '-0.8rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <input
            type='number'
            step='any'
            inputMode='decimal'
            aria-label={ariaLabel}
            value={displayValue}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            disabled={disabled}
            style={{
              fontSize,
              fontWeight: 700,
              color: 'white',
              fontFamily: 'Titillium Web',
              background: 'transparent',
              border: 'none',
              outline: 'none',
              textAlign: 'right',
              width: inputWidth,
              padding: '0.25rem',
            }}
          />
          <span style={{ fontSize: currencyFontSize, fontWeight: 600, color: 'white' }}>{primaryCurrency}</span>
        </div>
        {/* Swap icon */}
        {showFiat ? (
          <button
            onClick={handleSwap}
            disabled={disabled}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: disabled ? 'default' : 'pointer',
              padding: '0.5rem',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: disabled ? 0.5 : 1,
            }}
            aria-label='Toggle between crypto and fiat'
          >
            <div style={{ width: '20px', height: '20px', color: 'var(--white50)' }}>
              <CurrencySwapIcon />
            </div>
          </button>
        ) : null}
      </div>
      {/* Fiat/Crypto equivalent */}
      {showFiat ? (
        <div style={{ fontSize: '1rem', color: 'var(--white50)', marginTop: '-10px' }}>{secondaryValue}</div>
      ) : null}
    </div>
  )
}
