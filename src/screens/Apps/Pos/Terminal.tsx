/**
 * POS main page (Figma "Wallet / POS / Keyboard …"): type an amount (in fiat,
 * BTC or sats), pick Arkade or Lightning and confirm to show the customer a QR
 * code in a popup over the keypad.
 *
 * The fiat value is fixed here, at the moment the sale is created.
 */

import { useContext, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Header from '../../../components/Header'
import { useBankTransferValidation } from '../../../hooks/useBankTransferValidation'
import { fromSatoshis, prettyNumber, toSatoshis } from '../../../lib/format'
import { applyKeypadKey, type KeypadKey } from '../../../lib/keypad'
import {
  createPosPayment,
  getPosSettings,
  isFiatPayout,
  isFiatUnit,
  isPayoutConfigured,
  POS_METHODS,
  posInputUnits,
  posUnitDecimals,
  updatePosSettings,
  type PosMethod,
} from '../../../lib/pos'
import { ConfigContext } from '../../../providers/config'
import { FiatContext } from '../../../providers/fiat'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { Glyph } from '../shared'
import Keypad from './Keypad'
import { PosPaymentPopup } from './PaymentPopup'
import { PosCard, methodLogo, methodName } from './shared'

const roundTo = (n: number, decimals: number) => Math.round(n * 10 ** decimals) / 10 ** decimals

interface PosTerminalProps {
  /** Open with this sale's payment popup showing. */
  initialPaymentId?: string
}

export default function PosTerminal({ initialPaymentId }: PosTerminalProps = {}) {
  const { t } = useTranslation()
  const { navigate } = useContext(NavigationContext)
  const { config } = useContext(ConfigContext)
  const { fromCurrency, toCurrency } = useContext(FiatContext)

  const settings = useMemo(getPosSettings, [])
  const units = posInputUnits(settings.payoutCurrency, config.fiat)
  const fiatPayout = isFiatPayout(settings.payoutCurrency) ? settings.payoutCurrency : undefined

  const [unit, setUnit] = useState<string>(
    settings.inputUnit && units.includes(settings.inputUnit) ? settings.inputUnit : units[0],
  )
  const [method, setMethod] = useState<PosMethod>(settings.method)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [paymentId, setPaymentId] = useState(initialPaymentId)

  // ─── amount in every unit we need ───
  const toSats = (value: number, u: string): number => {
    if (u === 'SATS') return Math.round(value)
    if (u === 'BTC') return toSatoshis(value)
    return fromCurrency(value, u)
  }
  const fromSats = (sats: number, u: string): number => {
    if (u === 'SATS') return sats
    if (u === 'BTC') return fromSatoshis(sats)
    return toCurrency(sats, u)
  }

  const value = Number(text || '0')
  const sats = toSats(value, unit)
  // Fiat value recorded with the sale: the payout currency when converting,
  // otherwise whatever fiat the merchant typed (or their display fiat).
  const fiatCurrency = fiatPayout ?? (isFiatUnit(unit) ? unit : config.fiat)
  const fiatAmount = unit === fiatCurrency ? value : roundTo(fromSats(sats, fiatCurrency), posUnitDecimals(fiatCurrency))

  const validation = useBankTransferValidation({
    amount: fiatPayout ? fiatAmount : 0,
    currency: fiatPayout,
    circuit: settings.circuit,
    // only fiat payouts are bank withdrawals — skip the KYC lookup otherwise
    enabled: Boolean(fiatPayout),
  })

  const primary = text || '0'

  const handleKey = (key: KeypadKey) => {
    setError('')
    setText((prev) => applyKeypadKey(prev, key, posUnitDecimals(unit)))
  }

  const switchUnit = (next = units[(units.indexOf(unit) + 1) % units.length]) => {
    const converted = sats ? fromSats(sats, next) : 0
    setText(converted ? prettyNumber(converted, posUnitDecimals(next), false) : '')
    setUnit(next)
    setError('')
  }

  const discard = () => {
    setText('')
    setError('')
  }

  const confirm = () => {
    setError('')
    if (!isPayoutConfigured(settings)) {
      setError(t('apps.pos.terminal.setupPayout'))
      navigate(Pages.AppPosPayout)
      return
    }
    if (!value) return setError(t('apps.pos.terminal.enterAmount'))
    if (!sats) return setError(t('apps.pos.terminal.noRate'))
    // Fiat payouts must also be a valid bank withdrawal (minimum, KYC limit)
    if (fiatPayout && !validation.canProceed) return

    const payment = createPosPayment({
      note: '',
      method,
      sats,
      fiatAmount,
      fiatCurrency,
      payoutCurrency: settings.payoutCurrency,
    })
    updatePosSettings({ method, inputUnit: unit })
    discard()
    setPaymentId(payment.id)
  }

    // Sized against the screen height so the amount, method cards, keypad and
  // buttons all fit on a phone without anything being pushed out of view.
  const fontSize =
    primary.length <= 6 ? 'min(98px, 11dvh)' : primary.length <= 10 ? 'min(64px, 8dvh)' : 'min(40px, 6dvh)'

  // One message at a time, under the amount where it can't be hidden
  const kycAction = fiatPayout && validation.kycRequired && !validation.kycVerified
  const message = error || (fiatPayout && value ? (validation.errorMessage ?? '') : '')

  // Figma "Keyboard BTC": typing in BTC / sats, the empty pad's corner key
  // switches back to fiat; once typing, it deletes.
  const fiatUnit = units.find(isFiatUnit)
  const unitKey =
    !isFiatUnit(unit) && !text && fiatUnit ? { label: fiatUnit, onClick: () => switchUnit(fiatUnit) } : undefined

  return (
    <>
      <Header
        text={t('apps.pos.title')}
        back={() => navigate(Pages.Apps)}
        auxIcon={<Glyph src='/images/icons/figma/pos/gear.svg' />}
        auxFunc={() => navigate(Pages.AppPosSettings)}
        auxAriaLabel={t('apps.pos.terminal.settings')}
      />
      <div
        style={{
          display: 'flex',
          flex: 1,
          flexDirection: 'column',
          minHeight: 0,
          // No navbar on POS: the buttons sit 9px off the bottom edge (Figma)
          paddingBottom: 'calc(9px + env(safe-area-inset-bottom, 0px))',
        }}
      >
        <div
          style={{
            alignItems: 'center',
            display: 'flex',
            // Takes whatever the keypad and method cards leave
            flex: '1 1 0',
            flexDirection: 'column',
            justifyContent: 'center',
            padding: '8px 16px',
            textAlign: 'center',
          }}
        >
          <div
            data-testid='pos-amount'
            style={{
              color: 'var(--white)',
              fontFamily: 'Titillium Web, sans-serif',
              fontSize,
              fontWeight: 600,
              lineHeight: 1,
              wordBreak: 'break-all',
            }}
          >
            {primary}
          </div>
          <button
            type='button'
            onClick={() => switchUnit()}
            aria-label={t('apps.pos.terminal.switchUnit')}
            data-testid='pos-unit'
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--white)',
              cursor: 'pointer',
              fontFamily: 'Titillium Web, sans-serif',
              fontSize: 12,
              fontWeight: 400,
              marginTop: 4,
              padding: '2px 8px',
            }}
          >
            {unit}
          </button>
          <div
            role='alert'
            data-testid='pos-message'
            style={{
              alignItems: 'center',
              color: 'var(--red-400)',
              display: 'flex',
              fontSize: 13,
              fontWeight: 600,
              gap: '0.5rem',
              justifyContent: 'center',
              lineHeight: 1.3,
              minHeight: '1.3em',
            }}
          >
            {message}
            {message && kycAction ? (
              <button
                type='button'
                onClick={() => navigate(Pages.SettingsKYC)}
                style={{
                  background: 'var(--surface)',
                  border: 'none',
                  borderRadius: '2rem',
                  color: 'var(--fg)',
                  cursor: 'pointer',
                  flexShrink: 0,
                  fontWeight: 600,
                  padding: '0.25rem 0.75rem',
                }}
              >
                {t('apps.pos.payout.verify')}
              </button>
            ) : null}
          </div>
        </div>

        <div style={{ display: 'grid', gap: 3.5, gridTemplateColumns: '1fr 1fr', padding: '0 16px 16px' }}>
          {POS_METHODS.map((m) => (
            <PosCard
              key={m}
              logo={<img src={methodLogo(m)} alt='' width={40} height={40} style={{ display: 'block' }} />}
              label={t(methodName(m))}
              selected={method === m}
              onClick={() => setMethod(m)}
              testId={`pos-method-${m}`}
            />
          ))}
        </div>

        <Keypad
          onKey={handleKey}
          allowDecimal={posUnitDecimals(unit) > 0}
          unitKey={unitKey}
          onDiscard={discard}
          onConfirm={confirm}
          discardLabel={t('apps.pos.terminal.discard')}
          confirmLabel={t('apps.pos.terminal.confirm')}
        />
      </div>

      {paymentId ? <PosPaymentPopup paymentId={paymentId} onClose={() => setPaymentId(undefined)} /> : null}
    </>
  )
}
