import { useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Content from '../../../components/Content'
import Header from '../../../components/Header'
import { hapticSubtle } from '../../../lib/haptics'
import { getPosSettings, isFiatPayout, setBtcPayout, type PosPayoutCurrency } from '../../../lib/pos'
import { SettingsOptions } from '../../../lib/types'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { OptionsContext } from '../../../providers/options'
import { Glyph } from '../shared'
import { POS_COLORS, POS_CURRENCY_LOGOS, PosCard } from './shared'

// Order as in the design
const CURRENCIES: PosPayoutCurrency[] = ['CHF', 'EUR', 'BTC']

interface SettingsRowProps {
  icon: string
  /** Glyph size inside the 30px black disc. */
  iconSize?: [number, number]
  label: string
  onClick: () => void
  testId?: string
}

/** Row of the grouped options card: 30px icon disc, label, chevron. */
function SettingsRow({ icon, iconSize = [15, 15], label, onClick, testId }: SettingsRowProps) {
  return (
    <button
      type='button'
      data-testid={testId}
      onClick={() => {
        hapticSubtle()
        onClick()
      }}
      style={{
        alignItems: 'center',
        background: 'none',
        border: 'none',
        color: 'var(--white)',
        cursor: 'pointer',
        display: 'flex',
        gap: 8,
        height: 64,
        padding: '0 16px',
        textAlign: 'left',
        width: '100%',
      }}
    >
      <span
        aria-hidden
        style={{
          alignItems: 'center',
          background: '#000',
          borderRadius: '50%',
          display: 'flex',
          flexShrink: 0,
          height: 30,
          justifyContent: 'center',
          width: 30,
        }}
      >
        <img src={icon} alt='' width={iconSize[0]} height={iconSize[1]} style={{ display: 'block' }} />
      </span>
      <span style={{ flex: 1, fontFamily: 'Titillium Web, sans-serif', fontSize: 14, fontWeight: 600, lineHeight: '16px' }}>
        {label}
      </span>
      <Glyph src='/images/icons/figma/pos/chevron-right.svg' />
    </button>
  )
}

export default function PosSettings() {
  const { t } = useTranslation()
  const { navigate } = useContext(NavigationContext)
  const { setOption } = useContext(OptionsContext)

  const [settings, setSettings] = useState(getPosSettings)
  const fiat = isFiatPayout(settings.payoutCurrency)

  const openAppSettings = (option: SettingsOptions) => {
    setOption(option)
    navigate(Pages.Settings)
  }

  // BTC needs nothing more; a fiat payout needs its bank account, set up first
  const choose = (currency: PosPayoutCurrency) => {
    if (currency === settings.payoutCurrency) return
    if (isFiatPayout(currency)) navigate(Pages.AppPosPayout, { currency })
    else setSettings(setBtcPayout())
  }

  return (
    <>
      <Header
        text={t('apps.pos.settings.title')}
        back
        auxIcon={<Glyph src='/images/icons/figma/pos/gear-green.svg' />}
      />
      <Content>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '0 16px 16px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {CURRENCIES.map((currency) => (
              <PosCard
                key={currency}
                logo={<img src={POS_CURRENCY_LOGOS[currency]} alt='' width={40} height={40} style={{ display: 'block' }} />}
                label={currency}
                selected={settings.payoutCurrency === currency}
                selectedBg={POS_COLORS.cardSelectedSettings}
                onClick={() => choose(currency)}
                testId={`pos-settings-currency-${currency}`}
                style={{ width: '100%' }}
              />
            ))}
          </div>

          <div style={{ background: POS_COLORS.card, borderRadius: 16, overflow: 'hidden' }}>
            {fiat ? (
              <SettingsRow
                icon='/images/icons/figma/pos/bank.svg'
                label={t('apps.pos.settings.bank')}
                onClick={() => navigate(Pages.AppPosPayout, { step: 'bank' })}
                testId='pos-settings-bank'
              />
            ) : null}
            <SettingsRow
              icon='/images/icons/figma/pos/globe.svg'
              iconSize={[16.5, 16.5]}
              label={t('apps.pos.settings.language')}
              onClick={() => openAppSettings(SettingsOptions.Language)}
            />
            <SettingsRow
              icon='/images/icons/figma/pos/currency.svg'
              label={t('apps.pos.settings.currency')}
              onClick={() => openAppSettings(SettingsOptions.Currency)}
            />
            <SettingsRow
              icon='/images/icons/figma/receipt.svg'
              iconSize={[12, 13.33]}
              label={t('apps.pos.settings.history')}
              onClick={() => navigate(Pages.AppPosHistory)}
              testId='pos-settings-history'
            />
            <SettingsRow
              icon='/images/icons/figma/pos/cog.svg'
              label={t('apps.pos.settings.more')}
              onClick={() => openAppSettings(SettingsOptions.Menu)}
            />
          </div>
        </div>
      </Content>
    </>
  )
}
