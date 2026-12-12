import { useContext, useEffect, useState, useRef, useCallback } from 'react'
import { Checkbox } from '../../components/ui/checkbox'
import Header from './Header'
import Content from '../../components/Content'
import Padded from '../../components/Padded'
import FlexCol from '../../components/FlexCol'
import FlexRow from '../../components/FlexRow'
import Text, { TextSecondary } from '../../components/Text'
import Loading from '../../components/Loading'
import Button from '../../components/Button'
import SuccessMessage from '../../components/Success'
import ErrorMessage from '../../components/Error'
import Info from '../../components/Info'
import { FlowContext } from '../../providers/flow'
import { NavigationContext, Pages } from '../../providers/navigation'
import { OptionsContext } from '../../providers/options'
import {
  fetchKycStatus,
  getKycWebviewUrl,
  KycStatus,
  confirmMagicLink,
  saveKycTokens,
  saveKycStatus,
  saveKycEmail,
  getKycEmail,
  getValidAccessToken,
  requestMagicLink,
  checkSessionVerified,
  setIdFlowExternalId,
  saveKycTokensFromLoginModel,
  mapVerificationStatus,
  saveKycLastView,
  getKycLastView,
  clearKycLastView,
} from '../../lib/kyc'
import { isIOS } from '../../lib/browser'
import { getKycOrigin, isKycMessage, isVeriffProgressMessage, isWithinFrame } from '../../lib/kycMessage'
import {useTranslation, Trans} from 'react-i18next'

type ViewState = 'loading' | 'email' | 'consent' | 'magic-link-sent' | 'registered' | 'webview' | 'status' | 'error'

const POLL_INTERVAL_MS = 5_000
const POLL_TIMEOUT_MS = 120_000
const RESEND_MAX = 3
const RESEND_COOLDOWN_SECS = 30
const IFRAME_LOAD_TIMEOUT = 8_000

export default function Verification() {
  const { kycAuthParams, setKycAuthParams } = useContext(FlowContext)
  const { screen, goBack: navGoBack } = useContext(NavigationContext)
  const { goBack: optionsGoBack } = useContext(OptionsContext)

  const {t} = useTranslation()

  const isStandalonePage = screen === Pages.SettingsKYC
  const handleBack = isStandalonePage ? navGoBack : optionsGoBack

  const [viewState, setViewState] = useState<ViewState>('loading')
  const [kycStatus, setKycStatus] = useState<KycStatus>('not_started')
  const [statusMessage, setStatusMessage] = useState('')
  const [webviewUrl, setWebviewUrl] = useState('')
  const [error, setError] = useState('')

  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState('')
  const [isEditingEmail, setIsEditingEmail] = useState(false)

  const [privacyAccepted, setPrivacyAccepted] = useState(false)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [isSendingLink, setIsSendingLink] = useState(false)
  const [sendError, setSendError] = useState('')

  const [pollingTimedOut, setPollingTimedOut] = useState(false)
  const [resendCount, setResendCount] = useState(0)
  const [resendCooldown, setResendCooldown] = useState(0)
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const pollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const [showIosFallback, setShowIosFallback] = useState(false)
  // idflow reported that Veriff couldn't start (session request failed or timed out, or its scripts were blocked)
  const [veriffFailed, setVeriffFailed] = useState(false)
  const showFallback = showIosFallback || veriffFailed
  const [iframeLoaded, setIframeLoaded] = useState(false)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const loadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current)
      pollIntervalRef.current = null
    }
    if (pollTimeoutRef.current) {
      clearTimeout(pollTimeoutRef.current)
      pollTimeoutRef.current = null
    }
  }, [])

  const startPolling = useCallback(
    (pollEmail: string, pollSessionId: string) => {
      stopPolling()
      setPollingTimedOut(false)

      const tick = async () => {
        try {
          const result = await checkSessionVerified(pollEmail, pollSessionId)
          if (result.isVerified && result.loginModel) {
            stopPolling()
            saveKycTokensFromLoginModel(result.loginModel)

            // --- SUBID LOGIC: Attach subid to IDFlow registration if present ---
            try {
              const subid = localStorage.getItem('subid')
              const accessToken = result.loginModel.token?.accessToken
              if (subid && accessToken) {
                setIdFlowExternalId(accessToken, subid)
              }
            } catch (e) {
              console.error('Failed to set externalId:', e);
            }

            const mapped = mapVerificationStatus(result.loginModel.verificationStatus?.status)
            setKycStatus(mapped)
            setStatusMessage(result.loginModel.verificationStatus?.notes || '')
            if (mapped === 'confirmed' || mapped === 'pending' || mapped === 'rejected') {
              clearKycLastView()
              setViewState('status')
            } else {
              // incomplete or more_info_needed — open webview to continue
              const baseUrl = getKycWebviewUrl()
              const url = `${baseUrl}?email=${encodeURIComponent(pollEmail)}`
              setWebviewUrl(url)
              saveKycLastView('webview', url)
              setViewState('webview')
            }
          }
        } catch {
          /* keep polling */
        }
      }

      pollIntervalRef.current = setInterval(tick, POLL_INTERVAL_MS)
      pollTimeoutRef.current = setTimeout(() => {
        stopPolling()
        clearKycLastView()
        setPollingTimedOut(true)
      }, POLL_TIMEOUT_MS)
    },
    [stopPolling],
  )

  const startCooldown = useCallback(() => {
    setResendCooldown(RESEND_COOLDOWN_SECS)
    if (cooldownRef.current) clearInterval(cooldownRef.current)
    cooldownRef.current = setInterval(() => {
      setResendCooldown((prev) => {
        if (prev <= 1) {
          if (cooldownRef.current) clearInterval(cooldownRef.current)
          return 0
        }
        return prev - 1
      })
    }, 1_000)
  }, [])

  useEffect(() => {
    return () => {
      stopPolling()
      if (cooldownRef.current) clearInterval(cooldownRef.current)
      if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current)
    }
  }, [stopPolling])

  useEffect(() => {
    const initializeView = async () => {
      try {
        if (kycAuthParams) {
          try {
            const tokens = await confirmMagicLink(kycAuthParams)
            saveKycTokens(tokens, kycAuthParams.uid)

            // Clear the auth params after use
            setKycAuthParams(undefined)

            // Immediately fetch status using the token we just received
            const statusResponse = await fetchKycStatus(tokens.accessToken)
            setKycStatus(statusResponse.status)
            setStatusMessage(statusResponse.message || '')
            setViewState('status')
            return
          } catch (err) {
            console.error('KYC auth error:', err)
            setError(t('errors.verification.failedAuth'))
            setViewState('error')
            return
          }
        }
        const savedEmail = getKycEmail()
        if (savedEmail) {
          setEmail(savedEmail)
          // Restore last view if the user was mid-session
          const { view, webviewUrl: savedWebviewUrl, sessionId: savedSessionId } = getKycLastView()
          if (view === 'webview' && savedWebviewUrl) {
            setWebviewUrl(savedWebviewUrl)
            setViewState('webview')
          } else if (view === 'magic-link-sent' && savedSessionId) {
            startPolling(savedEmail, savedSessionId)
            setViewState('magic-link-sent')
          } else {
            setViewState('registered')
          }
        } else {
          setViewState('email')
        }
      } catch {
        setError(t('errors.verification.failedVerif'))
        setViewState('error')
      }
    }
    initializeView()
  }, [kycAuthParams, setKycAuthParams, startPolling])

  useEffect(() => {
    if (viewState === 'webview' && isIOS() && !iframeLoaded) {
      loadTimeoutRef.current = setTimeout(() => {
        if (!iframeLoaded) setShowIosFallback(true)
      }, IFRAME_LOAD_TIMEOUT)
      return () => {
        if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current)
      }
    }
  }, [viewState, iframeLoaded])

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const expectedOrigin = getKycOrigin(webviewUrl || getKycWebviewUrl())
      if (event.origin !== expectedOrigin || !isKycMessage(event.data)) return
      const kycFrame = iframeRef.current?.contentWindow
      if (event.source !== kycFrame) {
        // Only Veriff progress is accepted from idflow's nested Veriff page; everything else must come from the KYC iframe itself
        if (!isVeriffProgressMessage(event.data) || !isWithinFrame(event.source, kycFrame)) return
      }
      if (event.data.type === 'kyc-veriff-error') {
        setVeriffFailed(true)
        return
      }
      if (event.data.type === 'kyc-veriff-ready') {
        setVeriffFailed(false)
        return
      }
      if (!iframeLoaded) {
        setIframeLoaded(true)
        setShowIosFallback(false)
        if (loadTimeoutRef.current) {
          clearTimeout(loadTimeoutRef.current)
          loadTimeoutRef.current = null
        }
      }
      if (event.data.type === 'kyc-ready' || event.data.type === 'kyc-loaded') {
        setIframeLoaded(true)
        setShowIosFallback(false)
      }
      if (event.data.type === 'kyc-fonts-failed' || event.data.type === 'kyc-text-not-rendering') {
        if (isIOS()) setShowIosFallback(true)
      }
      if (event.data.type === 'kyc-tokens') {
        const { accessToken, refreshToken, expiresIn, userId } = event.data
        saveKycTokens({ accessToken, refreshToken, expiresIn: expiresIn ?? 3600 }, userId)
      }
      if (event.data.type === 'kyc-status') {
        const { status } = event.data
        saveKycStatus(status)
        setKycStatus(status)
        if (status === 'confirmed' || status === 'pending' || status === 'rejected') setViewState('status')
        if (status === 'incomplete' || status === 'more_info_needed') { /* stay in webview */ }
      }
      if (event.data.type === 'kyc-complete') {
        saveKycStatus('pending')
        setKycStatus('pending')
        setViewState('status')
      }
    }
    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [iframeLoaded, webviewUrl])

  const validateEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

  const handleEmailContinue = () => {
    if (!validateEmail(email)) {
      setEmailError(t('errors.verification.email'))
      return
    }
    setEmailError('')
    saveKycEmail(email)
    clearKycLastView()
    setPrivacyAccepted(false)
    setTermsAccepted(false)
    setSendError('')
    setViewState('consent')
  }

  const handleProceed = async () => {
    if (!privacyAccepted || !termsAccepted) return
    setSendError('')
    setIsSendingLink(true)
    try {
      const newSessionId = crypto.randomUUID()
      await requestMagicLink(email, newSessionId)
      setResendCount(0)
      startCooldown()
      setPollingTimedOut(false)
      saveKycLastView('magic-link-sent', undefined, newSessionId)
      startPolling(email, newSessionId)
      setViewState('magic-link-sent')
    } catch {
      setSendError(t('errors.verification.failedEmailSend'))
    } finally {
      setIsSendingLink(false)
    }
  }

  const handleResend = async () => {
    if (resendCount >= RESEND_MAX || resendCooldown > 0) return
    setSendError('')
    setIsSendingLink(true)
    try {
      const newSessionId = crypto.randomUUID()
      await requestMagicLink(email, newSessionId)
      setResendCount((c) => c + 1)
      startCooldown()
      setPollingTimedOut(false)
      startPolling(email, newSessionId)
    } catch {
      setSendError(t('errors.verification.failedEmailResend'))
    } finally {
      setIsSendingLink(false)
    }
  }

  const handleTryAgain = () => {
    stopPolling()
    setPollingTimedOut(false)
    setResendCount(0)
    setResendCooldown(0)
    setSendError('')
    setViewState('consent')
  }

  const handleCheckStatus = async () => {
    const token = await getValidAccessToken()
    if (token) {
      try {
        const statusResponse = await fetchKycStatus(token)
        setKycStatus(statusResponse.status)
        setStatusMessage(statusResponse.message || '')
        if (statusResponse.status === 'incomplete' || statusResponse.status === 'more_info_needed') {
          const savedEmail = getKycEmail() || email
          const baseUrl = getKycWebviewUrl()
          const url = `${baseUrl}?email=${encodeURIComponent(savedEmail)}`
          setWebviewUrl(url)
          saveKycLastView('webview', url)
          setViewState('webview')
        } else {
          clearKycLastView()
          setViewState('status')
        }
        return
      } catch {
        /* fall through */
      }
    }
    setPrivacyAccepted(false)
    setTermsAccepted(false)
    setSendError('')
    setViewState('consent')
  }

  const handleRetry = () => {
    clearKycLastView()
    setShowIosFallback(false)
    setVeriffFailed(false)
    setIframeLoaded(false)
    setEmail('')
    setEmailError('')
    setIsEditingEmail(false)
    setViewState('email')
  }

  const openInExternalBrowser = useCallback(() => {
    window.open(webviewUrl || getKycWebviewUrl(), '_blank', 'noopener,noreferrer')
  }, [webviewUrl])

  const handleIframeLoad = useCallback(() => {
    setIframeLoaded(true)
    if (loadTimeoutRef.current) {
      clearTimeout(loadTimeoutRef.current)
      loadTimeoutRef.current = null
    }
  }, [])

  const handleIframeError = useCallback(() => {
    if (isIOS()) setShowIosFallback(true)
  }, [])

  if (viewState === 'loading') {
    return (
      <>
        <Header text={t('settings.menu.kycVer')} backFunc={handleBack} />
        <Content>
          <Loading simple />
        </Content>
      </>
    )
  }

  if (viewState === 'error') {
    return (
      <>
        <Header text={t('settings.menu.kycVer')} backFunc={handleBack} />
        <Content>
          <Padded>
            <FlexCol>
              <ErrorMessage error text={error} />
            </FlexCol>
          </Padded>
        </Content>
      </>
    )
  }

  if (viewState === 'email') {
    return (
      <>
        <Header text={t('settings.menu.kycVer')} backFunc={handleBack} />
        <Content>
          <Padded>
            <FlexCol gap='1.5rem'>
              <div>
                <Text>{t('settings.verification.enterEmail')}</Text>
                <TextSecondary>{t('settings.verification.enterEmailVerif')}</TextSecondary>
              </div>
              <input
                className='input'
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  if (emailError) setEmailError('')
                }}
                placeholder='you@example.com'
                type='email'
                autoComplete='email'
                style={{
                  border: '1px solid var(--neutral-300)',
                  borderRadius: '8px',
                  padding: '0.625rem 0.75rem',
                }}
              />
              {emailError ? <ErrorMessage error text={emailError} /> : null}
              <Button onClick={handleEmailContinue} label={t('common.general.continue')} />
            </FlexCol>
          </Padded>
        </Content>
      </>
    )
  }

  if (viewState === 'registered') {
    const savedEmail = getKycEmail() || ''
    const emailChanged = isEditingEmail && email !== savedEmail
    return (
      <>
        <Header text={t('settings.menu.kycVer')} backFunc={handleBack} />
        <Content>
          <Padded>
            <FlexCol gap='1.5rem'>
              <div>
                <Text>{t('settings.verification.idVerif')}</Text>
                <TextSecondary>
                  {t('settings.verification.emailRegs')}
                </TextSecondary>
              </div>
              <input
                className='input'
                value={email}
                readOnly={!isEditingEmail}
                type='email'
                onChange={(e) => {
                  setEmail(e.target.value)
                  if (emailError) setEmailError('')
                }}
                onFocus={() => setIsEditingEmail(true)}
                placeholder='you@example.com'
                style={{
                  border: `1px solid ${emailChanged ? 'var(--orange-500)' : 'var(--neutral-300)'}`,
                  borderRadius: '8px',
                  padding: '0.625rem 0.75rem',
                  opacity: isEditingEmail ? 1 : 0.7,
                }}
              />
              {emailChanged ? (
                <Info color='orange' title='Email change'>
                  <Text small thin wrap color='orange'>
                   {t('settings.verification.emailReSub')}
                  </Text>
                </Info>
              ) : null}
              {emailError ? <ErrorMessage error text={emailError} /> : null}
              <Button
                onClick={emailChanged ? handleEmailContinue : handleCheckStatus}
                label={emailChanged ? t('settings.verification.resubKyc'): t('settings.verification.checkStat')}
              />
            </FlexCol>
          </Padded>
        </Content>
      </>
    )
  }

  if (viewState === 'consent') {
    const canProceed = privacyAccepted && termsAccepted
    const checkboxStyle: React.CSSProperties = {
      border: '1px solid var(--dark50)',
      borderRadius: '0.5rem',
      margin: '0 2px',
      padding: '0.5rem',
    }
    return (
      <>
        <Header text={t('settings.menu.kycVer')} backFunc={handleBack} />
        <Content>
          <Padded>
            <FlexCol gap='1.5rem'>
              <div>
                <Text>{t('settings.verification.r&a')}</Text>
                <TextSecondary>
                  {t('settings.verification.reviewText')}
                </TextSecondary>
              </div>
              <div style={checkboxStyle}>
                <FlexRow>
                  <Checkbox
                    checked={privacyAccepted}
                    onCheckedChange={(checked) => setPrivacyAccepted(checked === true)}
                    aria-label={t('settings.verification.acceptPP')}
                  />
                  <Text small>
                    {t('settings.verification.agreed')}{' '}
                    <a
                      href='https://outlogic.net/privacy-policy/'
                      target='_blank'
                      rel='noopener noreferrer'
                      style={{ color: 'var(--purple-700)' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {t('settings.verification.PP')}
                    </a>
                  </Text>
                </FlexRow>
              </div>
              <div style={checkboxStyle}>
                <FlexRow>
                  <Checkbox
                    checked={termsAccepted}
                    onCheckedChange={(checked) => setTermsAccepted(checked === true)}
                    aria-label={t('settings.verification.accTS')}
                  />
                  <Text small>
                    {t('settings.verification.agreed')}{' '}
                    <a
                      href='https://outlogic.net/terms-conditions/'
                      target='_blank'
                      rel='noopener noreferrer'
                      style={{ color: 'var(--purple-700)' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {t('settings.verification.TS')}
                    </a>
                  </Text>
                </FlexRow>
              </div>
              {sendError ? <ErrorMessage error text={sendError} /> : null}
              <Button
                onClick={handleProceed}
                label={isSendingLink ? t('settings.verification.sending') : t('settings.verification.proceed')}
                disabled={!canProceed || isSendingLink}
                loading={isSendingLink}
              />
            </FlexCol>
          </Padded>
        </Content>
      </>
    )
  }

  if (viewState === 'magic-link-sent') {
    const canResend = resendCount < RESEND_MAX && resendCooldown === 0 && !isSendingLink
    const resendLabel =
      resendCooldown > 0
        ? t('settings.verification.resendIn',{sec: resendCooldown})
        : resendCount >= RESEND_MAX
          ? t('settings.verification.resendLim')
          : isSendingLink
            ? t('settings.verification.sending')
            : t('settings.verification.resend')

    if (pollingTimedOut) {
      return (
        <>
          <Header text={t('settings.menu.kycVer')} backFunc={handleBack} />
          <Content>
            <Padded>
              <FlexCol gap='1.5rem' centered>
                <div style={{ fontSize: '3rem' }}>⏱️</div>
                <Text>{t('settings.verification.verifTimeout')}</Text>
                <TextSecondary>{t('settings.verification.noClick')}</TextSecondary>
                {sendError ? <ErrorMessage error text={sendError} /> : null}
                <Button onClick={handleTryAgain} label={t('settings.verification.tryAg')} />
              </FlexCol>
            </Padded>
          </Content>
        </>
      )
    }

    return (
      <>
        <Header text={t('settings.menu.kycVer')} backFunc={handleBack} />
        <Content>
          <Padded>
            <FlexCol gap='1.5rem' centered>
              <div style={{ fontSize: '3rem' }}>📧</div>
              <Text>Check your inbox</Text>
              <TextSecondary>
               <Trans
                  i18nKey="settings.verification.sentVerif"
                  values={{ email }}
                />
              </TextSecondary>
              <Loading simple />
              <TextSecondary>{t('settings.verification.waiting')}</TextSecondary>
              {sendError ? <ErrorMessage error text={sendError} /> : null}
              <Button onClick={handleResend} label={resendLabel} disabled={!canResend} secondary />
            </FlexCol>
          </Padded>
        </Content>
      </>
    )
  }

  // Status display state
  if (viewState === 'status') {
    return (
      <>
        <Header text={t('settings.menu.kycVer')} backFunc={handleBack} />
        <Content>
          <Padded>
            <FlexCol gap='1.5rem' centered>
              {kycStatus === 'confirmed' && (
                <>
                  <SuccessMessage />
                  <div style={{ textAlign: 'center' }}>
                    <Text>{t('settings.verification.idVerified')}</Text>
                    <TextSecondary>{t('settings.verification.fullAccess')}</TextSecondary>
                  </div>
                </>
              )}
              {kycStatus === 'pending' && (
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>⏳</div>
                  <Text>{t('settings.verification.verifProgress')}</Text>
                  <TextSecondary>
                    {t('settings.verification.docReview')}
                  </TextSecondary>
                  {statusMessage ? (
                    <div style={{ marginTop: '0.5rem' }}>
                      <TextSecondary>{statusMessage}</TextSecondary>
                    </div>
                  ) : null}
                </div>
              )}
              {kycStatus === 'rejected' && (
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>❌</div>
                  <Text>{t('settings.verification.idUnverified')}</Text>
                  <TextSecondary>
                    {t('settings.verification.unverifText')}
                  </TextSecondary>
                  {statusMessage ? (
                    <div style={{ marginTop: '0.5rem' }}>
                      <TextSecondary>{statusMessage}</TextSecondary>
                    </div>
                  ) : null}
                  <div style={{ marginTop: '1.5rem' }}>
                    <button
                      onClick={handleRetry}
                      style={{
                        padding: '0.75rem 1.5rem',
                        backgroundColor: 'var(--primary)',
                        color: 'white',
                        border: 'none',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        fontSize: '1rem',
                      }}
                    >
                     {t('settings.verification.tryAg')}
                    </button>
                  </div>
                </div>
              )}
            </FlexCol>
          </Padded>
        </Content>
      </>
    )
  }

  // Webview state
  return (
    <>
      <Header text={t('settings.menu.kycVer')} backFunc={handleBack} />
      <Content>
        <div style={{ height: '100%', position: 'relative' }}>
          {/* Close button — collapses webview back to registered view without unmounting iframe */}
          <button
            onClick={() => {
              clearKycLastView()
              setVeriffFailed(false)
              setViewState('registered')
            }}
            aria-label='Close verification'
            style={{
              position: 'absolute',
              top: '8px',
              right: '8px',
              zIndex: 10,
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              border: 'none',
              background: 'rgba(0,0,0,0.45)',
              color: '#fff',
              fontSize: '16px',
              lineHeight: 1,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            ✕
          </button>
          <FlexCol gap='0'>
            {/* Fallback banner: Veriff failed to start (any platform), or the iframe didn't load on iOS */}
            {showFallback ? (
              <div
                style={{
                  padding: '1rem',
                  // Fixed palette colors (not theme colors) so the text stays readable on the light background in dark mode too
                  backgroundColor: 'var(--yellow-100)',
                  borderRadius: '8px',
                  marginBottom: '1rem',
                  textAlign: 'center',
                }}
              >
                <div style={{ marginBottom: '0.5rem' }}>
                  <Text color='yellow-900' medium wrap>
                    {t('settings.verification.troubleLoad')}
                  </Text>
                </div>
                <div style={{ marginBottom: '1rem' }}>
                  <Text color='yellow-900' small thin wrap>
                    {veriffFailed ? t('settings.verification.veriffIssue') : t('settings.verification.iosIssue')}
                  </Text>
                </div>
                <button
                  onClick={openInExternalBrowser}
                  style={{
                    padding: '0.75rem 1.5rem',
                    backgroundColor: 'var(--primary)',
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontSize: '1rem',
                  }}
                >
                {t('settings.verification.openBrowser')}
                </button>
              </div>
            ) : null}
            <iframe
              ref={iframeRef}
              src={webviewUrl}
              title='KYC Verification'
              // Permissions for KYC functionality
              allow='camera; microphone; clipboard-write; clipboard-read; geolocation; fullscreen'
              // Relaxed sandbox - needed to allow font loading on iOS
              sandbox='allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads'
              referrerPolicy='strict-origin-when-cross-origin'
              onLoad={handleIframeLoad}
              onError={handleIframeError}
              style={{
                width: '100%',
                height: showFallback ? 'calc(100vh - 250px)' : 'calc(100vh - 175px)',
                border: 'none',
                borderRadius: '8px',
                // iOS-specific: ensure visibility and touch handling
                WebkitOverflowScrolling: 'touch',
                overflow: 'auto',
              }}
            />
          </FlexCol>
        </div>
      </Content>
    </>
  )
}
