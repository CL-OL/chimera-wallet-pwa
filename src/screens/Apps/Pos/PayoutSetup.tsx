/**
 * POS payout setup: choose the payout currency, then
 * - BTC: nothing to configure, payments land in the wallet as-is;
 * - EUR / CHF: the KYC-free conversion limit, then the bank account that
 *   payouts go to (same fields and disclaimer as the bank withdraw screen).
 *
 * Used for onboarding and, from POS settings, to change the payout currency or
 * account. Fiat is only saved together with a complete bank account.
 */

import { useContext, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Button from '../../../components/Button'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import Content from '../../../components/Content'
import FlexCol from '../../../components/FlexCol'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import Text, { TextSecondary } from '../../../components/Text'
import TermsInfo from '../../../components/TermsInfo'
import { SwiftSendFeeNotice } from '../../../components/BankDetails'
import SelectSheet from '../../../components/SelectSheet'
import { useBankTransferValidation } from '../../../hooks/useBankTransferValidation'
import {
  BANK_FIELDS,
  getBankTransferConfigSync,
  getDefaultCircuit,
  getSupportedCircuits,
  toBankData,
  toBankDetailsFields,
  type BankCircuit,
  type BankDetailsFields,
} from '../../../lib/bankTransferConfig'
import {
  getPosSettings,
  isFiatPayout,
  setBtcPayout,
  setFiatPayout,
  type PosFiatPayoutCurrency,
  type PosPayoutCurrency,
} from '../../../lib/pos'
import { TERMS_AND_CONDITIONS } from '../../../lib/transferMethods'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { FieldRow, Glyph, SelectorChevron } from '../shared'
import { TextField } from '../AddressBook/shared'
import { CurrencyLogo, POS_CURRENCY_LOGOS, PosCard, payoutCurrencyName } from './shared'

type Step = 'currency' | 'btc' | 'kyc' | 'bank'

// Order as in the design: Bitcoin, Swiss Franc, Euro
const PAYOUT_OPTIONS: PosPayoutCurrency[] = ['BTC', 'CHF', 'EUR']

interface PayoutSetupProps {
  onBack: () => void
  /** Called once the choice has been saved. */
  onDone: () => void
  /** Open straight on the bank account step, to edit the saved account. */
  editBank?: boolean
  /** Open straight on this fiat currency's setup (from the POS settings currency cards). */
  initialCurrency?: PosFiatPayoutCurrency
}

export default function PayoutSetup({ onBack, onDone, editBank = false, initialCurrency }: PayoutSetupProps) {
  const { t } = useTranslation()
  const { navigate } = useContext(NavigationContext)

  const saved = useMemo(getPosSettings, [])
  const initialStep: Step = editBank ? 'bank' : initialCurrency ? 'kyc' : 'currency'
  const [step, setStep] = useState<Step>(initialStep)
  const [currency, setCurrency] = useState<PosFiatPayoutCurrency>(
    initialCurrency ?? (isFiatPayout(saved.payoutCurrency) ? saved.payoutCurrency : 'EUR'),
  )
  const [circuit, setCircuit] = useState<BankCircuit>(() =>
    saved.circuit && getSupportedCircuits(currency).includes(saved.circuit) ? saved.circuit : getDefaultCircuit(currency),
  )
  const [fields, setFields] = useState<BankDetailsFields>(() => toBankDetailsFields(saved.bankData))
  const bankData = toBankData(circuit, fields)
  const circuits = getSupportedCircuits(currency)
  const [circuitPicker, setCircuitPicker] = useState(false)

  // Only the KYC step shows the verification status, so only it asks for it
  const { kycVerified, kycThreshold } = useBankTransferValidation({ amount: 0, currency, circuit, enabled: step === 'kyc' })

  const chooseCurrency = (choice: PosPayoutCurrency) => {
    if (!isFiatPayout(choice)) return setStep('btc')
    setCurrency(choice)
    if (!getSupportedCircuits(choice).includes(circuit)) setCircuit(getDefaultCircuit(choice))
    setStep('kyc')
  }

  const handleBack = () => {
    if (step === initialStep) return onBack()
    setStep(step === 'bank' ? 'kyc' : 'currency')
  }

  const saveBtc = () => {
    setBtcPayout()
    onDone()
  }

  const saveBank = () => {
    if (!bankData) return
    setFiatPayout(currency, circuit, bankData)
    onDone()
  }

  const header = <Header text={t('apps.pos.title')} back={handleBack} />

  if (step === 'currency') {
    return (
      <>
        {header}
        <Content>
          <Padded>
            {/* Figma "Apps-V2": POS icon, title, subtitle, then the "Card / Asset" options */}
            <div
              style={{
                alignItems: 'center',
                color: 'var(--white)',
                display: 'flex',
                flexDirection: 'column',
                fontFamily: 'Titillium Web, sans-serif',
                gap: 4,
                textAlign: 'center',
              }}
            >
              <Glyph src='/images/icons/figma/pos/pos-white.svg' width={13.2} height={22} />
              <p style={{ fontSize: 16, fontWeight: 600, lineHeight: 'normal', margin: 0 }}>
                {t('apps.pos.payout.title')}
              </p>
              <p style={{ fontSize: 12, lineHeight: 'normal', margin: 0 }}>{t('apps.pos.payout.subtitle')}</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 16, width: '100%' }}>
                {PAYOUT_OPTIONS.map((option) => (
                  <PosCard
                    key={option}
                    testId={`pos-payout-${option}`}
                    logo={<img src={POS_CURRENCY_LOGOS[option]} alt='' width={40} height={40} style={{ display: 'block' }} />}
                    label={t(payoutCurrencyName(option))}
                    chevron='right'
                    onClick={() => chooseCurrency(option)}
                    style={{ width: '100%' }}
                  />
                ))}
              </div>
            </div>
          </Padded>
        </Content>
      </>
    )
  }

  if (step === 'btc') {
    return (
      <>
        {header}
        <Content>
          <Padded>
            <FlexCol centered gap='1rem'>
              <CurrencyLogo currency='BTC' size={72} />
              <Text big centered bold>
                {t('apps.pos.payout.btcDoneTitle')}
              </Text>
              <Text centered wrap>
                {t('apps.pos.payout.btcDone')}
              </Text>
            </FlexCol>
          </Padded>
        </Content>
        <ButtonsOnBottom>
          <Button label={t('common.general.continue')} onClick={saveBtc} testId='pos-payout-btc-continue' />
        </ButtonsOnBottom>
      </>
    )
  }

  if (step === 'kyc') {
    return (
      <>
        {header}
        <Content>
          <Padded>
            <FlexCol centered gap='1rem'>
              <CurrencyLogo currency={currency} size={72} />
              <Text big centered bold>
                {t('apps.pos.payout.kycTitle')}
              </Text>
              <Text centered wrap>
                {kycVerified
                  ? t('apps.pos.payout.verified')
                  : t('apps.pos.payout.kycText', { limit: kycThreshold.toLocaleString(), currency })}
              </Text>
            </FlexCol>
          </Padded>
        </Content>
        <ButtonsOnBottom>
          <Button label={t('common.general.continue')} onClick={() => setStep('bank')} testId='pos-payout-kyc-continue' />
          {kycVerified ? null : (
            <Button label={t('apps.pos.payout.verify')} onClick={() => navigate(Pages.SettingsKYC)} secondary />
          )}
        </ButtonsOnBottom>
      </>
    )
  }

  return (
    <>
      {header}
      <Content>
        <Padded>
          <FlexCol gap='1rem'>
            <FlexCol gap='0.25rem'>
              <Text bold>{t('apps.pos.payout.bankTitle')}</Text>
              <TextSecondary>
                {t('apps.pos.payout.bankText', { currency: getBankTransferConfigSync().currencyLabels[currency] })}
              </TextSecondary>
            </FlexCol>
            {/* Same 64px "Field" boxes as the other redesigned screens (not the pill inputs) */}
            <FieldRow
              label={t('common.general.bank.transferMethod')}
              value={getBankTransferConfigSync().circuitLabels[circuit]}
              right={circuits.length > 1 ? <SelectorChevron /> : undefined}
              onClick={circuits.length > 1 ? () => setCircuitPicker(true) : undefined}
              testId='pos-payout-circuit'
            />
            {BANK_FIELDS[circuit].map(({ key, label, placeholder, uppercase }) => (
              <TextField
                key={key}
                label={t(label)}
                value={fields[key]}
                onChange={(v) => setFields({ ...fields, [key]: v })}
                placeholder={placeholder}
                uppercase={uppercase}
                testId={`pos-payout-field-${key}`}
              />
            ))}
            {circuit === 'swift' ? <SwiftSendFeeNotice currency={currency} /> : null}
            <TermsInfo items={TERMS_AND_CONDITIONS.send.bank} />
          </FlexCol>
        </Padded>
      </Content>
      <SelectSheet
        isOpen={circuitPicker}
        onClose={() => setCircuitPicker(false)}
        onSelect={(id) => setCircuit(id as BankCircuit)}
        options={circuits.map((id) => ({ id, label: getBankTransferConfigSync().circuitLabels[id] }))}
        selected={circuit}
        title={t('components.bankDet.selTrans')}
      />
      <ButtonsOnBottom>
        <Button
          label={t('apps.pos.payout.save')}
          onClick={saveBank}
          disabled={!bankData}
          testId='pos-payout-save'
        />
      </ButtonsOnBottom>
    </>
  )
}
