import { useState } from 'react'
import {
  ASSET_LIST,
  type AssetConfig,
  type AssetSymbol,
  centsToUnits,
  getAssetConfig,
  getDisplayTicker,
  prettyAssetNumber,
} from '../lib/assets'
import AssetIcon from '../icons/AssetIcon'
import SelectSheet from './SelectSheet'
import SelectorField from './SelectorField'
import { useTranslation } from 'react-i18next'

interface AssetSelectorProps {
  /** Assets to offer; defaults to every asset in the wallet. */
  assets?: AssetConfig[]
  label?: string
  onSelect: (symbol: AssetSymbol) => void
  selected: AssetSymbol
  isOpen?: boolean
  setIsOpen?: (isOpen: boolean) => void
  /** The selected asset's balance in its base units (sats for BTC). */
  selectedBalance ?: bigint
  /** The selected asset's decimals; defaults to its configured precision. */
  selectedDecimals ?: number
  style ?: React.CSSProperties
  showValue ?: boolean
  iconSize ?: number
}

export default function AssetSelector({
  assets = ASSET_LIST,
  label,
  onSelect,
  selected,
  isOpen: externalIsOpen,
  setIsOpen: externalSetIsOpen,
  selectedBalance,
  selectedDecimals,
  style,
  showValue,
  iconSize = 20
}: AssetSelectorProps) {
  const [internalIsOpen, setInternalIsOpen] = useState(false)

  // Use external state if provided, otherwise use internal state
  const isOpen = externalIsOpen !== undefined ? externalIsOpen : internalIsOpen
  const setIsOpen = externalSetIsOpen || setInternalIsOpen

  const {t} = useTranslation()

  const selectedConfig = getAssetConfig(selected)
  const options = assets.filter((asset) => !asset.comingSoon).map((asset) => ({
    id: asset.symbol,
    label: asset.name,
    description: getDisplayTicker(asset.symbol),
    icon: <AssetIcon symbol={asset.symbol} size={32} />,
  }))
  const decimals = selectedDecimals ?? selectedConfig?.precision ?? 8
  const selectedBalanceLabel =
  selectedBalance !== undefined
    ? `${selectedConfig?.name} - ${prettyAssetNumber(centsToUnits(selectedBalance, decimals), decimals)} ${getDisplayTicker(selected)}`
    : getDisplayTicker(selected)

  return (
    <>
      <SelectorField
        icon={<AssetIcon symbol={selected} size={iconSize} />}
        label={label !== undefined ? label : t('components.assetNet.ass')}        
        onClick={() => setIsOpen(true)}
        value={selectedConfig?.name || selected}
        sublabel={selectedBalanceLabel}
        style = {style}
        showValue = {showValue}
      />
      <SelectSheet
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onSelect={(id) => onSelect(id as AssetSymbol)}
        options={options}
        selected={selected}
        title={t('components.assetNet.selectAsset')}
      />
    </>
  )
}
