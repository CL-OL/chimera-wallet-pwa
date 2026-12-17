import { CSSProperties, ReactElement, ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import useEmblaCarousel from 'embla-carousel-react'
import { useTranslation } from 'react-i18next'
import Content from '../../components/Content'
import Padded from '../../components/Padded'
import Header from '../../components/Header'
import Focusable from '../../components/Focusable'
import { NavigationContext, Pages } from '../../providers/navigation'
import { hapticSubtle } from '../../lib/haptics'
import LendasatIcon from './Lendasat/LendasatIcon'
import SatoraIcon from './Satora/SatoraIcon'
import { APP_COLORS, SectionTitle, tileStyle } from './shared'

// ─── App tiles ──────────────────────────────────────────────────────────────

type TagKind = 'earn' | 'soon'

const TAG_STYLE: Record<TagKind, CSSProperties> = {
  earn: { background: 'rgba(22, 191, 90, 0.18)', color: APP_COLORS.green },
  soon: { background: 'rgba(231, 234, 236, 0.15)', color: 'rgba(255, 255, 255, 0.8)' },
}

interface AppTileProps {
  icon: ReactNode
  name: string
  description?: string
  page?: Pages
  link?: string
  tag?: { kind: TagKind; label: string }
  comingSoon?: boolean
}

function AppTile({ icon, name, description, page, link, tag, comingSoon }: AppTileProps) {
  const { navigate } = useContext(NavigationContext)

  const handleClick = () => {
    if (comingSoon) return
    hapticSubtle()
    if (typeof page !== 'undefined') return navigate(page)
    if (link) window.open(link, '_blank')
  }

  const testId = `app-${name.toLowerCase().replace(/\s+/g, '-')}`

  return (
    <Focusable onEnter={handleClick} ariaLabel={name}>
      <div
        data-testid={testId}
        onClick={handleClick}
        style={{
          ...tileStyle,
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          height: '100%',
          padding: 14,
          boxSizing: 'border-box',
          cursor: comingSoon ? 'default' : 'pointer',
        }}
      >
        <div style={{ width: 40, height: 40, flexShrink: 0 }}>{icon}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--white)', whiteSpace: 'nowrap' }}>{name}</span>
          {description ? <span style={{ fontSize: 12, color: APP_COLORS.muted }}>{description}</span> : null}
        </div>
        {tag ? (
          <span
            style={{
              position: 'absolute',
              top: 22.5,
              right: 14,
              padding: '3px 8px',
              borderRadius: 10,
              fontSize: 11,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              ...TAG_STYLE[tag.kind],
            }}
          >
            {tag.label}
          </span>
        ) : null}
      </div>
    </Focusable>
  )
}

const AppImage = ({ src }: { src: string }) => (
  <img src={src} alt='' width={40} height={40} style={{ display: 'block' }} />
)

/** Staking has no exported logo of its own: Figma's blue disc with the coins glyph on top. */
const StakingLogo = () => (
  <span style={{ position: 'relative', display: 'block', width: 40, height: 40 }}>
    <img src='/images/apps/logo-circle.svg' alt='' width={40} height={40} style={{ display: 'block' }} />
    <img
      src='/images/apps/staking-glyph.svg'
      alt=''
      width={20}
      height={18}
      style={{ position: 'absolute', top: 11, left: 10 }}
    />
  </span>
)

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: 10,
  width: '100%',
}

// ─── News carousel ──────────────────────────────────────────────────────────

interface SlideProps {
  title: string
  cta: string
  page: Pages
  art: ReactNode
}

function NewsSlide({ title, cta, page, art }: SlideProps) {
  const { navigate } = useContext(NavigationContext)
  const { t } = useTranslation()
  const open = () => {
    hapticSubtle()
    navigate(page)
  }
  return (
    <div
      role='button'
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => (e.key === 'Enter' ? open() : undefined)}
      style={{
        position: 'relative',
        flex: '0 0 100%',
        minWidth: 0,
        height: 160,
        borderRadius: 16,
        overflow: 'hidden',
        background: 'linear-gradient(to right, var(--blue-primary), var(--blue-medium))',
        cursor: 'pointer',
      }}
    >
      {art}
      <div style={{ position: 'absolute', top: 16, left: 16, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.1, color: 'var(--green-active)' }}>
          {t('apps.hub.new')}
        </span>
        <span style={{ fontSize: 20, fontWeight: 600, lineHeight: '24px', color: 'white', whiteSpace: 'pre-line' }}>
          {title}
        </span>
      </div>
      <span style={{ position: 'absolute', top: 122, left: 16, fontSize: 13, fontWeight: 600, color: 'white' }}>
        {cta}
      </span>
    </div>
  )
}

/** Tilted phone screenshot at the right of a slide. */
const MiniScreen = ({ src }: { src: string }) => (
  <img
    src={src}
    alt=''
    style={{
      position: 'absolute',
      top: 19.67,
      right: 11.92,
      width: 100,
      height: 217,
      objectFit: 'cover',
      borderRadius: 14,
      border: '2px solid rgba(255, 255, 255, 0.25)',
      boxShadow: '-6px 8px 18px 0 rgba(0, 0, 26, 0.45)',
      boxSizing: 'border-box',
      transform: 'rotate(-10deg)',
    }}
  />
)

/** Tilted Chimera Visa card at the right of the card slide. */
const CardSlideArt = () => (
  <div
    style={{
      position: 'absolute',
      top: 29.84,
      right: -9.47,
      width: 170,
      height: 107.42,
      borderRadius: 8.34,
      overflow: 'hidden',
      transform: 'rotate(-14deg)',
      filter: 'drop-shadow(0 10px 12px rgba(0, 0, 38, 0.5))',
    }}
  >
    <img src='/images/apps/carousel/card-art.svg' alt='' width={170} height={107.42} style={{ display: 'block' }} />
    <span
      style={{
        position: 'absolute',
        left: 10.43,
        top: 91.78,
        fontFamily: 'var(--font-family-mono)',
        fontSize: 6.26,
        letterSpacing: 0.75,
        color: 'rgba(255, 255, 255, 0.85)',
        whiteSpace: 'nowrap',
      }}
    >
      •• 0025
    </span>
  </div>
)

function NewsCarousel({ children }: { children: ReactNode[] }) {
  const [emblaRef, emblaApi] = useEmblaCarousel({ align: 'start' })
  const [selected, setSelected] = useState(0)

  const onSelect = useCallback(() => {
    if (emblaApi) setSelected(emblaApi.selectedScrollSnap())
  }, [emblaApi])

  useEffect(() => {
    if (!emblaApi) return
    onSelect()
    emblaApi.on('select', onSelect)
    emblaApi.on('reInit', onSelect)
    return () => {
      emblaApi.off('select', onSelect)
      emblaApi.off('reInit', onSelect)
    }
  }, [emblaApi, onSelect])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, width: '100%' }}>
      <div ref={emblaRef} style={{ overflow: 'hidden', width: '100%', borderRadius: 16 }}>
        <div style={{ display: 'flex', gap: 10 }}>{children}</div>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        {children.map((slide, i) => (
          <button
            key={(slide as ReactElement).key ?? i}
            type='button'
            aria-label={`Go to slide ${i + 1}`}
            onClick={() => emblaApi?.scrollTo(i)}
            style={{
              width: i === selected ? 18 : 6,
              height: 6,
              padding: 0,
              border: 'none',
              borderRadius: 3,
              background: i === selected ? 'var(--blue-primary)' : 'rgba(255, 255, 255, 0.3)',
              cursor: 'pointer',
              transition: 'width 0.2s, background-color 0.2s',
            }}
          />
        ))}
      </div>
    </div>
  )
}

// ─── Screen ─────────────────────────────────────────────────────────────────

export default function Apps() {
  const { t } = useTranslation()

  return (
    <>
      <Header text={t('common.general.apps')} />
      <Content>
        <Padded>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, paddingBottom: 20 }}>
            <NewsCarousel>
              {[
                <NewsSlide
                  key='card'
                  title={t('apps.hub.slides.card')}
                  cta={t('apps.hub.slides.cardCta')}
                  page={Pages.AppCardReservation}
                  art={<CardSlideArt />}
                />,
                <NewsSlide
                  key='pos'
                  title={t('apps.hub.slides.pos')}
                  cta={t('apps.hub.slides.posCta')}
                  page={Pages.AppPos}
                  art={<MiniScreen src='/images/apps/carousel/pos.png' />}
                />,
                <NewsSlide
                  key='swap'
                  title={t('apps.hub.slides.swap')}
                  cta={t('apps.hub.slides.swapCta')}
                  page={Pages.AppSwap}
                  art={<MiniScreen src='/images/apps/carousel/swap.png' />}
                />,
                <NewsSlide
                  key='referral'
                  title={t('apps.hub.slides.referral')}
                  cta={t('apps.hub.slides.referralCta')}
                  page={Pages.AppReferral}
                  art={<MiniScreen src='/images/apps/carousel/referral.png' />}
                />,
              ]}
            </NewsCarousel>

            <div style={gridStyle}>
              <AppTile
                name={t('apps.swap.swap')}
                description={t('apps.hub.desc.swap')}
                icon={<AppImage src='/images/apps/Transfer.svg' />}
                page={Pages.AppSwap}
              />
              <AppTile
                name={t('apps.pos.name')}
                description={t('apps.hub.desc.pos')}
                icon={<AppImage src='/images/apps/POS.svg' />}
                page={Pages.AppPos}
              />
              <AppTile
                name={t('apps.addressBook.addressBook')}
                description={t('apps.hub.desc.addressBook')}
                icon={<AppImage src='/images/apps/AddressBook.svg' />}
                page={Pages.AppAddressBook}
              />
              <AppTile
                name={t('common.general.statement')}
                description={t('apps.hub.desc.statement')}
                icon={<AppImage src='/images/apps/Statement.svg' />}
                page={Pages.AppStatement}
              />
              <AppTile
                name={t('apps.referral.referral')}
                description={t('apps.hub.desc.referral')}
                icon={<AppImage src='/images/apps/Referral.svg' />}
                page={Pages.AppReferral}
                tag={{ kind: 'earn', label: t('apps.hub.earnTag') }}
              />
              <AppTile
                name={t('apps.giftCards.giftCards')}
                description={t('apps.hub.desc.giftCards')}
                icon={<AppImage src='/images/apps/GiftCards.svg' />}
                page={Pages.AppGiftCards}
              />
              <AppTile
                name={t('apps.card.card')}
                description={t('apps.hub.desc.card')}
                icon={<AppImage src='/images/apps/CardReservation.svg' />}
                page={Pages.AppCardReservation}
              />
              <AppTile
                name={t('apps.esims.esims')}
                description={t('apps.hub.desc.esims')}
                icon={<AppImage src='/images/apps/Esims.svg' />}
                page={Pages.AppEsims}
              />
              <AppTile
                name={t('apps.staking.staking')}
                description={t('apps.hub.desc.staking')}
                icon={<StakingLogo />}
                tag={{ kind: 'soon', label: t('common.general.comingSoon').toUpperCase() }}
                comingSoon
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <SectionTitle size={18}>{t('common.general.thirdParty')}</SectionTitle>
              <div style={gridStyle}>
                <AppTile name='LendaSat' icon={<LendasatIcon size={40} />} page={Pages.AppLendasat} />
                <AppTile name='Satora' icon={<SatoraIcon size={40} />} page={Pages.AppSatora} />
              </div>
            </div>
          </div>
        </Padded>
      </Content>
    </>
  )
}
