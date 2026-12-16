/**
 * Gift Card Redeem Screen
 *
 * Redeems a gift card code for crypto sent to the user's own Ark wallet
 * address, via ramp-system's GET /gift-card/:code (lookup) and
 * POST /gift-card/redeem (destination_type=crypto).
 *
 * ramp-system's redeem endpoint also supports sepa/swift/us bank-payout
 * redemption, but that's not exposed here — this screen covers the
 * wallet-native case (redeem straight into your own balance).
 */

import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Content from '../../../components/Content'
import FlexCol from '../../../components/FlexCol'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import { TextSecondary } from '../../../components/Text'
import Button from '../../../components/Button'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import ErrorMessage from '../../../components/Error'
import Info from '../../../components/Info'
import SelectSheet from '../../../components/SelectSheet'
import AssetIcon from '../../../icons/AssetIcon'
import CheckMarkIcon from '../../../icons/CheckMark'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { WalletContext } from '../../../providers/wallet'
import { getGiftCard, redeemGiftCard, type RampGiftCard } from '../../../providers/ramp'
import { getReceivingAddresses } from '../../../lib/asp'
import { getUserEmailForBankTransfer } from '../../../lib/kyc'
import { pasteFromClipboard } from '../../../lib/clipboard'
import { ASSET_LIST, getAssetConfig, getDisplayTicker, requireAssetConfig, type AssetSymbol } from '../../../lib/assets'
import { APP_COLORS, AppButton, FieldRow, Glyph, IconButton, SelectorChevron, fieldValueStyle } from '../shared'

export default function GiftCardRedeem() {
  const { navigate, goBack } = useContext(NavigationContext)
  const { svcWallet } = useContext(WalletContext)
  const { t } = useTranslation()

  const [code, setCode] = useState('')
  const [card, setCard] = useState<RampGiftCard | null>(null)
  const [lookingUp, setLookingUp] = useState(false)
  const [selectedAsset, setSelectedAsset] = useState<AssetSymbol>('BTC')
  const [assetSheetOpen, setAssetSheetOpen] = useState(false)
  const [arkAddress, setArkAddress] = useState('')
  const [redeeming, setRedeeming] = useState(false)
  const [redeemed, setRedeemed] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const loadAddress = async () => {
      if (!svcWallet) return
      try {
        const addresses = await getReceivingAddresses(svcWallet)
        setArkAddress(addresses.offchainAddr)
      } catch (err) {
        console.error('Failed to load Arkade address:', err)
      }
    }
    loadAddress()
  }, [svcWallet])

  const updateCode = (value: string) => {
    setCode(value)
    setCard(null)
  }

  const handlePaste = async () => {
    try {
      updateCode((await pasteFromClipboard()).trim())
    } catch (err) {
      console.error('Failed to paste gift card code:', err)
    }
  }

  const handleLookup = async () => {
    if (!code.trim()) return
    try {
      setLookingUp(true)
      setError('')
      setCard(await getGiftCard(code.trim()))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gift card not found')
      setCard(null)
    } finally {
      setLookingUp(false)
    }
  }

  const handleRedeem = async () => {
    if (!card) return
    if (!arkAddress) {
      setError('Unable to get your wallet address')
      return
    }

    try {
      setRedeeming(true)
      setError('')
      await redeemGiftCard({
        code: code.trim(),
        email: getUserEmailForBankTransfer(),
        asset: requireAssetConfig(selectedAsset).symbol,
        destination_type: 'crypto',
        destination_crypto_address: arkAddress,
      })
      setRedeemed(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to redeem gift card')
    } finally {
      setRedeeming(false)
    }
  }

  if (redeemed) {
    return (
      <>
        <Header text={t('apps.giftCards.redeemTitle')} back={goBack} />
        <Content>
          <Padded>
            <FlexCol gap='1.5rem'>
              <Info color='green' icon={<CheckMarkIcon small />} title='Redemption Submitted'>
                <TextSecondary>
                  Your {selectedAsset} is on its way to your wallet. It may take a few minutes to arrive.
                </TextSecondary>
              </Info>
            </FlexCol>
          </Padded>
        </Content>
        <ButtonsOnBottom>
          <Button label='Done' onClick={() => navigate(Pages.AppGiftCards)} />
        </ButtonsOnBottom>
      </>
    )
  }

  const redeemable = card !== null && card.active && !card.redeemed
  const assetOptions = ASSET_LIST.filter((asset) => !asset.comingSoon).map((asset) => ({
    id: asset.symbol,
    label: asset.name,
    description: getDisplayTicker(asset.symbol),
    icon: <AssetIcon symbol={asset.symbol} size={32} />,
  }))

  return (
    <>
      <Header text={t('apps.giftCards.redeemTitle')} back={goBack} />
      <Content>
        <Padded>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <ErrorMessage error={Boolean(error)} text={error} />

            <FieldRow
              label={t('apps.giftCards.redeemCode')}
              right={
                <IconButton label={t('common.general.pasteClipboard')} onClick={handlePaste}>
                  <Glyph src='/images/icons/figma/clipboard.svg' />
                </IconButton>
              }
            >
              <input
                type='text'
                value={code}
                onChange={(e) => updateCode(e.target.value)}
                placeholder={t('apps.giftCards.redeemCodePlaceholder')}
                aria-label={t('apps.giftCards.redeemCode')}
                autoCapitalize='off'
                autoCorrect='off'
                spellCheck={false}
                data-testid='gift-card-code'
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

            <FieldRow
              label={t('apps.giftCards.receive')}
              value={getAssetConfig(selectedAsset)?.name ?? selectedAsset}
              icon={<AssetIcon symbol={selectedAsset} size={40} />}
              right={<SelectorChevron />}
              onClick={() => setAssetSheetOpen(true)}
              testId='gift-card-asset'
            />

            {card ? (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '12px 16px',
                  borderRadius: 16,
                  background: APP_COLORS.tile,
                }}
              >
                <span style={{ fontSize: 12, color: APP_COLORS.muted }}>
                  {!card.active
                    ? t('apps.giftCards.notActive')
                    : card.redeemed
                      ? t('apps.giftCards.alreadyRedeemed')
                      : t('apps.giftCards.ready')}
                </span>
                <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--white)', whiteSpace: 'nowrap' }}>
                  {card.amount} {card.fiat_currency}
                </span>
              </div>
            ) : null}

            {card ? (
              <AppButton
                label={redeeming ? t('apps.giftCards.redeeming') : t('apps.giftCards.redeemToWallet')}
                onClick={handleRedeem}
                disabled={!redeemable || !arkAddress}
                loading={redeeming}
                icon={<Glyph src='/images/icons/figma/deposit-small.svg' box={16} />}
                testId='gift-card-redeem'
              />
            ) : (
              <AppButton
                label={t('apps.giftCards.confirm')}
                onClick={handleLookup}
                disabled={!code.trim()}
                loading={lookingUp}
                icon={<Glyph src='/images/icons/figma/deposit-small.svg' box={16} />}
                testId='gift-card-confirm'
              />
            )}
          </div>
        </Padded>
      </Content>
      <SelectSheet
        isOpen={assetSheetOpen}
        onClose={() => setAssetSheetOpen(false)}
        onSelect={(id) => setSelectedAsset(id as AssetSymbol)}
        options={assetOptions}
        selected={selectedAsset}
        title={t('components.assetNet.selectAsset')}
      />
    </>
  )
}
