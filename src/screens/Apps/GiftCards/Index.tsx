import { useState, useContext, useEffect } from 'react'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { WalletContext } from '../../../providers/wallet'
import { getBankTransferProvider } from '../../../providers/bankTransfer'
import { getGiftCardSettings } from '../../../providers/ramp'
import { getReceivingAddresses } from '../../../lib/asp'
import { getKycEmail } from '../../../lib/kyc'
import AppWebView from '../AppWebView'
import Header from '../../../components/Header'
import Content from '../../../components/Content'
import Padded from '../../../components/Padded'
import { useTranslation } from 'react-i18next'
import { APP_COLORS, AppButton, Glyph } from '../shared'

// Gift cards follow the same backend switch as bank transfers: the native
// Purchase/Redeem screens talk to ramp-system, which isn't live everywhere yet.
// On the legacy 'chimera' provider they open the hosted gift card site instead.
// A missing URL leaves AppWebView showing "app unavailable", not a guessed site.
const BUY_URL = import.meta.env.VITE_GIFT_CARDS_BUY_URL ?? ''
const REDEEM_BASE_URL = import.meta.env.VITE_GIFT_CARDS_REDEEM_URL ?? ''

export default function AppGiftCards() {
  const { navigate } = useContext(NavigationContext)
  const { svcWallet } = useContext(WalletContext)
  const [webviewUrl, setWebviewUrl] = useState<string | null>(null)
  const [offchainAddr, setOffchainAddr] = useState('')

  const useRamp = getBankTransferProvider() === 'ramp'
  // Ramp can switch purchases off from its dashboard. Buy stays hidden until it
  // says they're on, and if the check fails — ramp would refuse the order anyway.
  const [rampPurchaseEnabled, setRampPurchaseEnabled] = useState(false)

  useEffect(() => {
    if (!useRamp) return
    getGiftCardSettings()
      .then(({ purchase_enabled }) => setRampPurchaseEnabled(purchase_enabled))
      .catch(console.error)
  }, [useRamp])

  useEffect(() => {
    if (useRamp || !svcWallet) return
    getReceivingAddresses(svcWallet)
      .then(({ offchainAddr }) => setOffchainAddr(offchainAddr))
      .catch(console.error)
  }, [useRamp, svcWallet])

  const handleBack = () => navigate(Pages.Apps)

  const { t } = useTranslation()

  const handleBuy = () => {
    if (useRamp) return navigate(Pages.AppGiftCardPurchase)
    setWebviewUrl(BUY_URL)
  }

  const handleRedeem = () => {
    if (useRamp) return navigate(Pages.AppGiftCardRedeem)
    const params = new URLSearchParams()
    params.set('email', getKycEmail() ?? '')
    params.set('destination', offchainAddr)
    setWebviewUrl(REDEEM_BASE_URL ? `${REDEEM_BASE_URL}?${params.toString()}` : '')
  }

  if (webviewUrl !== null) {
    return <AppWebView appName={t('apps.giftCards.giftCards')} url={webviewUrl} onBack={() => setWebviewUrl(null)} />
  }

  const showBuy = !useRamp || rampPurchaseEnabled

  return (
    <>
      <Header text={t('apps.giftCards.title')} back={handleBack} />
      <Content>
        <Padded>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 16,
                padding: 16,
                borderRadius: 20,
                background: APP_COLORS.field,
              }}
            >
              <Glyph src='/images/icons/figma/gift.svg' />
              <p style={{ margin: 0, fontSize: 16, fontWeight: 600, color: 'var(--white)', textAlign: 'center' }}>
                {t('apps.giftCards.introTitle')}
              </p>
              <p style={{ margin: 0, width: '100%', fontSize: 12, color: 'var(--white)' }}>
                {t('apps.giftCards.introText')}
              </p>
              {showBuy ? (
                <div style={{ width: '100%' }}>
                  <AppButton
                    label={t('apps.giftCards.buy')}
                    onClick={handleBuy}
                    icon={<Glyph src='/images/icons/figma/gift-small.svg' box={16} />}
                    testId='gift-cards-buy'
                  />
                </div>
              ) : null}
            </div>
            <AppButton
              label={t('apps.giftCards.redeem')}
              onClick={handleRedeem}
              disabled={!useRamp && !offchainAddr}
              icon={<Glyph src='/images/icons/figma/deposit-small.svg' box={16} />}
              testId='gift-cards-redeem'
            />
          </div>
        </Padded>
      </Content>
    </>
  )
}
