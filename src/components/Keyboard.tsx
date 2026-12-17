import Header from './Header'
import Content from './Content'
import { useContext, useEffect, useState } from 'react'
import Text, { TextSecondary } from './Text'
import { FiatContext } from '../providers/fiat'
import { prettyAmount, prettyFiatAmount, prettyNumber } from '../lib/format'
import { WalletContext } from '../providers/wallet'
import { defaultFee } from '../lib/constants'
import ErrorMessage from './Error'
import Button from './Button'
import ButtonsOnBottom from './ButtonsOnBottom'
import { ConfigContext } from '../providers/config'
import FlexCol from './FlexCol'
import SwapIcon from '../icons/Swap'
import { AssetOption } from '../lib/types'
import { centsToUnits, getAssetSymbolByAssetId, prettyAssetAmount, unitsToCents } from '../lib/assets'
import { AssetPricesContext } from '../providers/assetPrices'
import { applyKeypadKey, KEYPAD_ROWS } from '../lib/keypad'

interface KeyboardProps {
  asset?: AssetOption
  back: () => void
  hideBalance?: boolean
  onSave: (value: string) => void
}

export default function Keyboard({ asset, back, hideBalance, onSave }: KeyboardProps) {
  const { config, useFiat } = useContext(ConfigContext)
  const { fromFiat, toFiat, fiatDecimals } = useContext(FiatContext)
  const { balance, svcWallet } = useContext(WalletContext)
  const { getPriceData } = useContext(AssetPricesContext)

  // A listed asset has a market price, so its amount can be typed in fiat too
  const assetSymbol = asset?.assetId ? getAssetSymbolByAssetId(asset.assetId) : undefined
  const assetRate = assetSymbol ? getPriceData(assetSymbol).rate : 0
  const assetDecimals = asset?.decimals ?? 0

  const [assetInCents, setAssetInCents] = useState(BigInt(0))
  const [amountInSats, setAmountInSats] = useState(0)
  const [available, setAvailable] = useState(0)
  const [error, setError] = useState('')
  const [inputMode, setInputMode] = useState<'sats' | 'fiat' | 'asset' | 'assetFiat'>(
    asset?.assetId ? 'asset' : useFiat ? 'fiat' : 'sats',
  )
  const [textValue, setTextValue] = useState('')

  useEffect(() => {
    if (!svcWallet) return
    svcWallet.getBalance().then((bal) => setAvailable(bal.available))
  }, [balance])

  useEffect(() => {
    const strValue = textValue.replaceAll(',', '')
    if (inputMode === 'asset' && asset) {
      setAssetInCents(unitsToCents(strValue, asset.decimals))
    } else if (inputMode === 'assetFiat' && asset) {
      setAssetInCents(fiatToAssetCents(Number(strValue)))
    } else {
      setAmountInSats(inputMode === 'fiat' ? fromFiat(Number(strValue)) : Number(strValue))
    }
  }, [textValue])

  // Back to typing the asset itself if its price goes away
  useEffect(() => {
    if (inputMode === 'assetFiat' && !(assetRate > 0)) {
      setTextValue('')
      setInputMode('asset')
    }
  }, [assetRate, inputMode])

  function fiatToAssetCents(fiat: number): bigint {
    if (!(assetRate > 0) || !(fiat > 0)) return BigInt(0)
    return unitsToCents((fiat / assetRate).toFixed(assetDecimals), assetDecimals)
  }

  const assetCentsToFiat = (cents: bigint): number =>
    assetRate > 0 ? Number(centsToUnits(cents, assetDecimals)) * assetRate : 0

  const getMaxDecimals = () => {
    switch (inputMode) {
      case 'asset':
        return asset?.decimals ?? 0
      case 'assetFiat':
      case 'fiat':
        return fiatDecimals()
      case 'sats':
      default:
        return 0
    }
  }

  const handleKeyPress = (k: string) => {
    setTextValue((prev) => applyKeypadKey(prev, k, getMaxDecimals()))
  }

  const handleMaxPress = () => {
    if (asset) {
      const { balance, decimals } = asset
      setTextValue(
        inputMode === 'assetFiat'
          ? prettyNumber(assetCentsToFiat(balance), fiatDecimals(), false)
          : prettyAssetAmount(balance, decimals, false),
      )
      return
    } else {
      const maxSats = available - defaultFee
      const maxTextValue = inputMode === 'fiat' ? toFiat(maxSats) : maxSats
      setTextValue(prettyNumber(maxTextValue, getMaxDecimals(), false))
    }
  }

  const handleToggleCurrency = () => {
    if (inputMode === 'asset') {
      if (!(assetRate > 0)) return // An unpriced asset can only be typed in its own unit
      setTextValue(assetInCents ? prettyNumber(assetCentsToFiat(assetInCents), fiatDecimals(), false) : '')
      setInputMode('assetFiat')
      return
    }
    if (inputMode === 'assetFiat') {
      setTextValue(assetInCents ? centsToUnits(assetInCents, assetDecimals) : '')
      setInputMode('asset')
      return
    }
    if (inputMode === 'sats') {
      // Convert from sats to fiat and round to 2 decimal places
      setTextValue(amountInSats ? prettyNumber(toFiat(amountInSats), fiatDecimals(), false) : '')
      setInputMode('fiat')
    } else {
      setTextValue(amountInSats ? prettyNumber(amountInSats, 0, false) : '')
      setInputMode('sats')
    }
  }

  const handleSave = () => {
    if (!textValue || Number.isNaN(Number(textValue))) {
      setError('Please enter a valid amount')
      return
    }
    if (inputMode === 'asset') {
      onSave(textValue)
    } else if (inputMode === 'assetFiat') {
      // The caller reads the saved value in the asset's own unit
      onSave(centsToUnits(assetInCents, assetDecimals))
    } else if (inputMode === 'fiat') {
      onSave(useFiat ? textValue : toFiat(Number(textValue)).toString())
    } else {
      onSave(useFiat ? toFiat(Number(textValue)).toString() : textValue)
    }
  }

  // Display amounts based on input mode
  const amount = {
    primary:
      inputMode === 'fiat'
        ? prettyFiatAmount(amountInSats ? toFiat(amountInSats) : 0, config.fiat)
        : inputMode === 'assetFiat'
          ? prettyFiatAmount(Number(textValue.replaceAll(',', '')) || 0, config.fiat)
          : inputMode === 'asset'
            ? `${textValue || '0'} ${asset?.ticker}`
            : `${textValue || '0'} SATS`,
    secondary:
      inputMode === 'fiat'
        ? prettyAmount(amountInSats)
        : inputMode === 'assetFiat'
          ? `${prettyAssetAmount(assetInCents, assetDecimals)} ${asset?.ticker}`
          : inputMode === 'asset'
            ? prettyFiatAmount(assetCentsToFiat(assetInCents), config.fiat)
            : prettyFiatAmount(toFiat(amountInSats), config.fiat),
    balance:
      inputMode === 'asset' || inputMode === 'assetFiat'
        ? `${prettyAssetAmount(asset?.balance ?? BigInt(0), asset?.decimals ?? 0)} ${asset?.ticker}`
        : inputMode === 'fiat'
          ? prettyFiatAmount(toFiat(available), config.fiat)
          : prettyAmount(available),
  }

  const disabled = !amountInSats && !assetInCents
  const canToggle = asset?.assetId ? assetRate > 0 : true

  const gridStyle = {
    borderTop: '1px solid var(--neutral-500)',
    marginTop: '0.5rem',
    width: '100%',
  }

  const rowStyle = {
    display: 'flex',
    fontSize: '1.5rem',
    padding: '1rem',
  }

  const keyStyle = {
    flex: 1,
    display: 'flex',
    justifyContent: 'center',
    cursor: 'pointer',
  }

  return (
    <>
      <Header
        auxAriaLabel='Toggle currency'
        auxFunc={canToggle ? handleToggleCurrency : undefined}
        auxIcon={canToggle ? <SwapIcon /> : undefined}
        back={back}
        text='Amount'
      />
      <Content>
        <FlexCol centered gap='0.5rem'>
          <ErrorMessage error={Boolean(error)} text={error} />
          <Text big centered heading>
            {amount.primary}
          </Text>
          {canToggle ? <TextSecondary centered>≈ {amount.secondary}</TextSecondary> : null}
          {hideBalance ? null : (
            <div onClick={handleMaxPress}>
              <TextSecondary centered>{amount.balance}</TextSecondary>
            </div>
          )}
        </FlexCol>
      </Content>
      <div style={gridStyle}>
        {KEYPAD_ROWS.map((row) => (
          <div style={rowStyle} key={row[0]}>
            {row.map((key) => (
              <div style={keyStyle} key={key} onClick={() => handleKeyPress(key)}>
                <p data-testid={`keyboard-${key}`}>{key === 'x' ? <>&larr;</> : key}</p>
              </div>
            ))}
          </div>
        ))}
      </div>
      <ButtonsOnBottom>
        <Button label='Save' disabled={disabled} onClick={handleSave} />
      </ButtonsOnBottom>
    </>
  )
}
