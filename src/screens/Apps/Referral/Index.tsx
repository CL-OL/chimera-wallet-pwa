import { useCallback, useContext, useEffect, useState } from 'react'
import { ConfigContext } from '../../../providers/config'
import { WalletContext } from '../../../providers/wallet'
import { FiatContext } from '../../../providers/fiat'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { getAppConfig } from '../../../lib/appConfig'
import { fetchKycStatus, getStoredKycStatus } from '../../../lib/kyc'
import { prettyNumber } from '../../../lib/format'
import { copyToClipboard } from '../../../lib/clipboard'
import { useReferral } from '../../../hooks/useReferral'
import AppInfoPage from '../AppInfoPage'
import Header from '../../../components/Header'
import Content from '../../../components/Content'
import Padded from '../../../components/Padded'
import Loading from '../../../components/Loading'
import SheetModal from '../../../components/SheetModal'
import { toast } from '../../../components/Toast'
import { useTranslation } from 'react-i18next'
import { APP_COLORS, AppButton, CheckIcon, FieldRow, Glyph, IconButton } from '../shared'

type Step = 'info' | 'main'

const MIN_CLAIM_AMOUNT_CHF = 10

export default function AppReferral() {
  const { config, updateConfig } = useContext(ConfigContext)
  const { navigate } = useContext(NavigationContext)
  const { svcWallet } = useContext(WalletContext)
  const { fromCurrency, toCurrency } = useContext(FiatContext)

  const { t } = useTranslation()

  const [step, setStep] = useState<Step>(config.referralSlideShowSeen ? 'main' : 'info')
  const [kycConfirmed, setKycConfirmed] = useState<boolean | null>(null)

  const { link, rewardChf, isLoading, error, claim, claiming, claimError } = useReferral()

  // Check KYC status on mount when in main step
  useEffect(() => {
    if (step !== 'main') return
    const stored = getStoredKycStatus()
    if (stored === 'confirmed') {
      setKycConfirmed(true)
      return
    }
    setKycConfirmed(null)
    fetchKycStatus().then(({ status }) => {
      setKycConfirmed(status === 'confirmed')
    })
  }, [step])

  const handleInfoContinue = useCallback(() => {
    updateConfig({ ...config, referralSlideShowSeen: true })
    setStep('main')
  }, [config, updateConfig])

  const handleBack = useCallback(() => {
    navigate(Pages.Apps)
  }, [navigate])

  // Amount shown in the "Reward claimed" sheet. Captured before claiming, since
  // the balance refetched afterwards is already back to zero.
  const [claimedAmount, setClaimedAmount] = useState<string | null>(null)

  const handleClaim = useCallback(async () => {
    if (!svcWallet || rewardChf == null) return
    const sats = fromCurrency(rewardChf, 'chf')
    const amount = `${prettyNumber(toCurrency(sats, config.fiat), 2, true, 2)} ${config.fiat}`
    const address = await svcWallet.getAddress()
    if (await claim(address)) setClaimedAmount(amount)
  }, [svcWallet, claim, rewardChf, fromCurrency, toCurrency, config.fiat])

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const handleShare = useCallback(() => {
    if (!link) return
    navigator.share({ url: link }).catch(() => {})
  }, [link])

  const handleCopy = useCallback(async () => {
    if (!link) return
    try {
      await copyToClipboard(link)
      toast(t('common.general.copyClipboard'))
    } catch {
      toast('Failed to copy')
    }
  }, [link, t])

  if (step === 'info') {
    const appConfig = getAppConfig('referral')
    if (!appConfig) return null

    const slides = t('apps.referral.infoSlides', { returnObjects: true }) as {
      title: string
      description: string
      image: string
    }[]
    return (
      <AppInfoPage
        appName={t('apps.referral.referral')}
        slides={slides}
        onContinue={handleInfoContinue}
        onBack={config.referralSlideShowSeen ? () => setStep('main') : handleBack}
      />
    )
  }

  // Main referral screen
  const rewardSats = rewardChf != null ? fromCurrency(rewardChf, 'chf') : null
  const rewardFiat = rewardSats != null ? toCurrency(rewardSats, config.fiat) : null
  const canClaim = rewardChf != null && rewardChf >= MIN_CLAIM_AMOUNT_CHF
  const formatFiat = (value: number) => prettyNumber(value, 2, true, 2)

  const steps = [t('apps.referral.step1'), t('apps.referral.step2'), t('apps.referral.step3')]

  return (
    <>
      <Header
        text={t('apps.referral.title')}
        back={handleBack}
        auxIcon={<Glyph src='/images/icons/figma/info.svg' />}
        auxFunc={() => setStep('info')}
        auxAriaLabel={t('apps.referral.howItWorks')}
      />
      <Content>
        <Padded>
          {kycConfirmed === null ? (
            <Loading simple />
          ) : !kycConfirmed ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={introStyle}>
                <img src='/images/apps/Referral.svg' alt='' width={48} height={48} />
                <p style={introTitleStyle}>{t('apps.referral.idVerif')}</p>
                <p style={introTextStyle}>{t('apps.referral.idVerifDescr')}</p>
              </div>
              <AppButton label={t('apps.referral.goVerif')} onClick={() => navigate(Pages.SettingsKYC)} />
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingBottom: 32 }}>
              {/* Intro */}
              <div style={introStyle}>
                <img src='/images/apps/Referral.svg' alt='' width={48} height={48} />
                <p style={introTitleStyle}>{t('apps.referral.introTitle')}</p>
                <p style={introTextStyle}>{t('apps.referral.introText')}</p>
              </div>

              {/* How it works */}
              <div style={{ display: 'flex', gap: 8 }}>
                {steps.map((label, i) => (
                  <div
                    key={label}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 6,
                      padding: '12px 8px',
                      borderRadius: 12,
                      background: APP_COLORS.tile,
                    }}
                  >
                    <span
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 12,
                        background: 'var(--blue-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'white',
                      }}
                    >
                      {i + 1}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--white)', textAlign: 'center' }}>
                      {label}
                    </span>
                  </div>
                ))}
              </div>

              {/* Referral link */}
              {link ? (
                <FieldRow
                  label={t('apps.referral.referralLink')}
                  value={link.replace(/^https?:\/\//, '')}
                  testId='referral-link'
                  right={
                    <>
                      {canShare ? (
                        <IconButton label={t('common.general.share')} onClick={handleShare}>
                          <Glyph src='/images/icons/figma/share.svg' />
                        </IconButton>
                      ) : null}
                      <IconButton label={t('common.general.copy')} onClick={handleCopy}>
                        <Glyph src='/images/icons/figma/copy.svg' />
                      </IconButton>
                    </>
                  }
                />
              ) : null}

              {/* Balance */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  padding: 16,
                  borderRadius: 16,
                  background: APP_COLORS.tile,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: 0.88, color: APP_COLORS.muted }}>
                    {t('apps.referral.available')}
                  </span>
                  {isLoading ? (
                    <Loading simple />
                  ) : error ? (
                    <span style={{ fontSize: 12, color: APP_COLORS.muted }}>{error}</span>
                  ) : (
                    <span style={{ color: 'var(--white)', fontWeight: 600 }} data-testid='referral-balance'>
                      <span style={{ fontSize: 28 }}>{rewardFiat != null ? formatFiat(rewardFiat) : '—'} </span>
                      <span style={{ fontSize: 16, fontWeight: 400 }}>{config.fiat}</span>
                    </span>
                  )}
                </div>
                <AppButton
                  label={t('apps.referral.claim')}
                  disabled={!canClaim || claiming || !svcWallet}
                  loading={claiming}
                  onClick={handleClaim}
                  icon={<Glyph src='/images/icons/figma/deposit-small.svg' box={16} />}
                  testId='referral-claim'
                />
                {claimError ? <span style={{ fontSize: 12, color: 'var(--red)' }}>{claimError}</span> : null}
                {!canClaim && !isLoading ? (
                  <span style={{ fontSize: 12, color: APP_COLORS.muted, textAlign: 'center' }}>
                    {t('apps.referral.minReq', { min: MIN_CLAIM_AMOUNT_CHF })}
                  </span>
                ) : null}
              </div>
            </div>
          )}
        </Padded>
      </Content>

      {/* Reward claimed */}
      <SheetModal isOpen={claimedAmount !== null} onClose={() => setClaimedAmount(null)}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, paddingTop: 12 }}>
          <span style={{ position: 'relative', width: 56, height: 56 }}>
            <img src='/images/icons/figma/success-circle.svg' alt='' width={56} height={56} />
            <img
              src='/images/icons/figma/success-check.svg'
              alt=''
              width={30.8}
              height={30.8}
              style={{ position: 'absolute', top: 12.6, left: 12.6 }}
            />
          </span>
          <p style={{ ...introTitleStyle, margin: 0 }}>{t('apps.referral.claimedTitle')}</p>
          <p style={{ ...introTextStyle, margin: 0 }}>
            {t('apps.referral.claimedText', { amount: claimedAmount ?? '' })}
          </p>
          <div style={{ width: '100%' }}>
            <AppButton
              label={t('apps.referral.gotIt')}
              onClick={() => setClaimedAmount(null)}
              icon={<CheckIcon />}
            />
          </div>
        </div>
      </SheetModal>
    </>
  )
}

const introStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 8,
  padding: '20px 16px',
  borderRadius: 16,
  background: APP_COLORS.tile,
}

const introTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 20,
  fontWeight: 600,
  color: 'var(--white)',
  textAlign: 'center',
}

const introTextStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 14,
  color: APP_COLORS.muted,
  textAlign: 'center',
}
