// POS welcome (Figma "POS / Walkthrought"): full-screen blue gradient with the
// walkthrough progress bar, the feature list on navy cards and "Get started".
// Laid out like the card walkthrough (WirexCard/Walkthrough.tsx).

import { useTranslation } from 'react-i18next'
import { useBankTransferConfig } from '../../../hooks/useBankTransferConfig'
import { getKycThresholdLabel } from '../../../lib/bankTransferConfig'
import { hapticLight } from '../../../lib/haptics'
import { Glyph } from '../shared'

const ICONS = '/images/icons/figma/pos'

/** Figma progress: four segments, the first half filled. */
const PROGRESS = [
  { id: 'welcome', fill: 0.5 },
  { id: 'step-2', fill: 0 },
  { id: 'step-3', fill: 0 },
  { id: 'step-4', fill: 0 },
]

function Feature({ icon, text }: { icon: string; text: string }) {
  return (
    <div
      style={{
        alignItems: 'center',
        background: '#030e4e',
        borderRadius: 16,
        boxSizing: 'border-box',
        display: 'flex',
        gap: 8,
        minHeight: 56,
        padding: '14.5px 16px',
        width: '100%',
      }}
    >
      <Glyph src={icon} />
      <span style={{ fontSize: 16, fontWeight: 600, lineHeight: '15px' }}>{text}</span>
    </div>
  )
}

interface PosWelcomeProps {
  onContinue: () => void
}

export default function PosWelcome({ onContinue }: PosWelcomeProps) {
  const { t } = useTranslation()
  const limit = getKycThresholdLabel(useBankTransferConfig())

  const features: [string, string][] = [
    [`${ICONS}/welcome-clock.svg`, t('apps.pos.welcome.noWait')],
    [`${ICONS}/welcome-verification.svg`, t('apps.pos.welcome.noVerification')],
    [`${ICONS}/welcome-personal.svg`, t('apps.pos.welcome.noPersonal')],
    [`${ICONS}/welcome-refresh.svg`, t('apps.pos.welcome.conversion', { limit })],
    [`${ICONS}/welcome-coins.svg`, t('apps.pos.welcome.zeroFees')],
  ]

  return (
    <div
      className='content'
      data-testid='pos-welcome'
      style={{
        background: 'linear-gradient(180deg, #1f3bdb 13.743%, #030e4e 98.67%)',
        boxSizing: 'border-box',
        color: '#fff',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'Titillium Web, sans-serif',
        height: '100%',
        overflow: 'hidden',
        padding: '0 12px',
        paddingBottom: 'calc(1.5rem + var(--padding-bottom, 0px) + env(safe-area-inset-bottom))',
        paddingTop: 'calc(11px + env(safe-area-inset-top))',
      }}
    >
      <div aria-hidden style={{ display: 'flex', flexShrink: 0, gap: 9.24, padding: '0 4px' }}>
        {PROGRESS.map(({ id, fill }) => (
          <span
            key={id}
            style={{
              background: 'rgba(255, 255, 255, 0.3)',
              display: 'block',
              flex: 1,
              height: 2,
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            <span style={{ background: '#fff', inset: 0, position: 'absolute', width: `${fill * 100}%` }} />
          </span>
        ))}
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '52px 20px 24px' }}>
        <h2 style={{ fontSize: 16, fontWeight: 600, lineHeight: 'normal', margin: 0 }}>{t('apps.pos.title')}</h2>
        <p style={{ fontSize: 12, lineHeight: '16px', margin: '0 0 0 1px' }}>{t('apps.pos.welcome.intro')}</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 24 }}>
          {features.map(([icon, text]) => (
            <Feature key={icon} icon={icon} text={text} />
          ))}
        </div>
      </div>

      <button
        type='button'
        data-testid='pos-get-started'
        onClick={() => {
          hapticLight()
          onContinue()
        }}
        style={{
          alignItems: 'center',
          background: '#1f3bdb',
          border: 'none',
          borderRadius: 16,
          color: '#fff',
          cursor: 'pointer',
          display: 'flex',
          flexShrink: 0,
          fontFamily: 'inherit',
          fontSize: 14,
          fontWeight: 600,
          height: 48,
          justifyContent: 'space-between',
          letterSpacing: 1,
          lineHeight: '16px',
          padding: '12px 16px',
          textTransform: 'uppercase',
          width: '100%',
        }}
      >
        {t('apps.pos.welcome.getStarted')}
        {/* Figma "Icon / POS": the glyph sits at inset 4.17% 24.17% 4.17% 20.83% of a 16px slot */}
        <span aria-hidden style={{ flexShrink: 0, height: 16, position: 'relative', width: 16 }}>
          <img
            src={`${ICONS}/pos.svg`}
            alt=''
            width={8.8}
            height={14.667}
            style={{ display: 'block', left: 3.333, position: 'absolute', top: 0.667 }}
          />
        </span>
      </button>
    </div>
  )
}
