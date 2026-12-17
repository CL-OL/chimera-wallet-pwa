/**
 * Gift Card Purchase Screen
 *
 * Buys a fiat-denominated gift card via ramp-system's POST /gift-card/purchase.
 * Fiat-only — no crypto asset or destination involved (see ramp-system's
 * CLAUDE.md "Gift cards are not an on-ramp destination type").
 */

import { useContext, useState } from 'react'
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
import AssetAvatar from '../../../components/AssetAvatar'
import { SepaDataView, SwiftDataView, TransferReferenceBox } from '../../../components/BankDetails'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { purchaseGiftCard, type RampOrder, type RampBankDetails } from '../../../providers/ramp'
import {
  getBankTransferConfigSync,
  getSupportedReceiveCurrencies,
  type BankCurrency,
} from '../../../lib/bankTransferConfig'
import { hapticLight } from '../../../lib/haptics'
import { useTranslation } from 'react-i18next'
import { APP_COLORS, AppButton, FieldRow, Glyph, SelectorChevron, fieldValueStyle } from '../shared'
import { getUserEmailForBankTransfer, getKycEmail } from '../../../lib/kyc'
import { prettyNumber } from '../../../lib/format'

export default function GiftCardPurchase() {
  const { navigate, goBack } = useContext(NavigationContext)

  const { t } = useTranslation()
  const [currency, setCurrency] = useState<BankCurrency>('EUR')
  const [currencySheetOpen, setCurrencySheetOpen] = useState(false)
  const [amount, setAmount] = useState<string>('50')
  const [recipientEmail, setRecipientEmail] = useState<string>(getKycEmail() ?? '')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [order, setOrder] = useState<RampOrder | null>(null)
  const [bankDetails, setBankDetails] = useState<RampBankDetails | null>(null)

  const numAmount = parseFloat(amount) || 0
  const canSubmit = numAmount > 0 && !loading

  const handlePurchase = async () => {
    try {
      setLoading(true)
      setError('')

      const email = getUserEmailForBankTransfer()
      const response = await purchaseGiftCard({
        fiat_currency: currency,
        fiat_amount: amount,
        email,
        recipient_email: recipientEmail || undefined,
        origin: 'app',
      })

      setOrder(response.order)
      setBankDetails(response.bank_details)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create gift card order')
    } finally {
      setLoading(false)
    }
  }

  if (order && bankDetails) {
    const DataView = bankDetails.payment_type === 'swift' ? SwiftDataView : SepaDataView

    return (
      <>
        <Header text={t('apps.giftCards.buyTitle')} back={goBack} />
        <Content>
          <Padded>
            <FlexCol gap='1.5rem'>
              <Info color='blue' title='Send Bank Transfer'>
                <TextSecondary>
                  Transfer {prettyNumber(numAmount, 2)} {currency} to the bank details below. Your gift card code will
                  be emailed to {recipientEmail || 'you'} once the payment is confirmed.
                </TextSecondary>
              </Info>

              <TransferReferenceBox reference={bankDetails.transfer_code} />

              <FlexCol gap='0.5rem'>
                <DataView
                  iban={bankDetails.iban}
                  bic={bankDetails.bic}
                  beneficiary={bankDetails.beneficiary}
                  bankName={bankDetails.bank_name}
                />
              </FlexCol>
            </FlexCol>
          </Padded>
        </Content>
        <ButtonsOnBottom>
          <Button label='Done' onClick={() => navigate(Pages.AppGiftCards)} />
        </ButtonsOnBottom>
      </>
    )
  }

  const quickAmounts = [25, 50, 100, 200]
  const currencyLabel = getBankTransferConfigSync().currencyLabels[currency] ?? currency
  const currencies = getSupportedReceiveCurrencies()

  return (
    <>
      <Header text={t('apps.giftCards.buyTitle')} back={goBack} />
      <Content>
        <Padded>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <ErrorMessage error={Boolean(error)} text={error} />

            {/* Amount */}
            <label
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'center',
                gap: 6,
                padding: '12px 0 16px',
                color: 'var(--white)',
                fontWeight: 600,
              }}
            >
              <input
                type='text'
                inputMode='decimal'
                value={amount}
                onChange={(e) => {
                  if (/^\d*\.?\d*$/.test(e.target.value)) setAmount(e.target.value)
                }}
                placeholder='0'
                aria-label={t('common.general.amount')}
                data-testid='gift-card-amount'
                style={{
                  width: `${Math.max(1, amount.length) + 0.2}ch`,
                  maxWidth: '70vw',
                  padding: 0,
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  color: 'var(--white)',
                  fontFamily: 'inherit',
                  fontSize: 38,
                  fontWeight: 600,
                  lineHeight: '38px',
                  textAlign: 'center',
                }}
              />
              <span style={{ fontSize: 18, lineHeight: '38px' }}>{currency}</span>
            </label>

            {/* Quick amounts */}
            <div style={{ display: 'flex', gap: 8 }}>
              {quickAmounts.map((value) => {
                const active = numAmount === value
                return (
                  <button
                    key={value}
                    type='button'
                    onClick={() => {
                      hapticLight()
                      setAmount(String(value))
                    }}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: '9px 0',
                      border: 'none',
                      borderRadius: 20,
                      background: active ? 'var(--blue-primary)' : APP_COLORS.tile,
                      color: active ? 'white' : 'rgba(255, 255, 255, 0.85)',
                      fontFamily: 'inherit',
                      fontSize: 13,
                      fontWeight: 600,
                      letterSpacing: 0.78,
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                    }}
                  >
                    {value} {currency}
                  </button>
                )
              })}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 27 }}>
              <FieldRow
                label={t('apps.giftCards.currency')}
                value={currencyLabel}
                icon={<AssetAvatar icon={`/images/currency_logos/${currency}.svg`} name={currency} size={40} />}
                right={currencies.length > 1 ? <SelectorChevron /> : undefined}
                onClick={currencies.length > 1 ? () => setCurrencySheetOpen(true) : undefined}
                testId='gift-card-currency'
              />

              <FieldRow label={t('apps.giftCards.recipientEmail')}>
                <input
                  type='email'
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder={t('apps.giftCards.recipientEmailPlaceholder')}
                  aria-label={t('apps.giftCards.recipientEmail')}
                  data-testid='gift-card-recipient'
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
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginTop: 16 }}>
              <Glyph src='/images/icons/figma/info-grey.svg' box={16} width={13.33} height={13.33} />
              <span style={{ fontSize: 12, color: APP_COLORS.muted }}>{t('apps.giftCards.deliveryInfo')}</span>
            </div>
          </div>
        </Padded>
      </Content>
      <ButtonsOnBottom>
        <AppButton
          label={loading ? t('apps.giftCards.creatingOrder') : t('common.general.continue')}
          onClick={handlePurchase}
          disabled={!canSubmit}
          loading={loading}
          testId='gift-card-continue'
        />
      </ButtonsOnBottom>
      <SelectSheet
        isOpen={currencySheetOpen}
        onClose={() => setCurrencySheetOpen(false)}
        onSelect={(id) => setCurrency(id as BankCurrency)}
        options={currencies.map((c) => ({
          id: c,
          label: getBankTransferConfigSync().currencyLabels[c] ?? c,
          icon: <AssetAvatar icon={`/images/currency_logos/${c}.svg`} name={c} size={32} />,
        }))}
        selected={currency}
        title={t('components.bankDet.selCurr')}
      />
    </>
  )
}
