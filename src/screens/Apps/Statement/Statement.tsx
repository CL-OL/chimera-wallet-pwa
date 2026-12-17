import { useContext, useEffect, useMemo, useState } from 'react'
import { Check, List } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { addMonths, isSameDay, isSameMonth, startOfDay, startOfMonth, subMonths } from 'date-fns'
import { WalletContext } from '../../../providers/wallet'
import {
  filterTransactionsByDateRange,
  formatLongDate,
  generatePdf,
  makeAssetResolver,
  StatementAssetOption,
  StatementData,
  statementAssetOptions,
} from '../../../lib/statement'
import { BTC_KEY } from '../../../lib/balanceHistory'
import { prettyAssetAmount } from '../../../lib/assets'
import { hapticLight } from '../../../lib/haptics'
import { useDateRange } from '../../../hooks/useDateRange'
import AssetAvatar from '../../../components/AssetAvatar'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import Content from '../../../components/Content'
import Header from '../../../components/Header'
import Loading from '../../../components/Loading'
import Padded from '../../../components/Padded'
import SheetModal from '../../../components/SheetModal'
import { AppButton, CheckIcon, FieldRow, Glyph, SelectorChevron, SHEET_PADDING, SheetHeader } from '../shared'
import './Statement.css'

type Picker = 'start' | 'end' | 'assets' | null

export default function Statement() {
  const { txs, balance, assetBalances, assetMetadataCache, dataReady } = useContext(WalletContext)
  const { t, i18n } = useTranslation()

  const { startDate, endDate, changeStart, changeEnd, rangeError } = useDateRange()
  const [picker, setPicker] = useState<Picker>(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [pdfError, setPdfError] = useState('')
  /** Asset keys the statement covers; null = every asset. */
  const [selectedAssets, setSelectedAssets] = useState<string[] | null>(null)
  const error = rangeError || pdfError

  const today = useMemo(() => new Date(), [])

  const resolve = useMemo(() => makeAssetResolver(assetMetadataCache), [assetMetadataCache])
  const assetOptions = useMemo(() => (dataReady ? statementAssetOptions(txs, resolve) : []), [txs, resolve, dataReady])
  const coveredKeys = selectedAssets ?? assetOptions.map((a) => a.key)
  const coveredTickers = assetOptions.filter((a) => coveredKeys.includes(a.key)).map((a) => a.ticker)

  const filteredData: StatementData[] = useMemo(() => {
    if (!dataReady || !txs) return []
    return filterTransactionsByDateRange(txs, startDate, endDate, { resolve, assets: selectedAssets })
  }, [txs, startDate, endDate, dataReady, resolve, selectedAssets])

  const isButtonEnabled = dataReady && !isGenerating && startDate <= endDate && txs.length > 0

  const formatDay = (date: Date) =>
    date.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' })

  /** "0.0123 BTC", "250 USDT", … for every covered asset. */
  const balanceLines = () =>
    coveredKeys.map((key) => {
      const { ticker, decimals } = resolve(key)
      const raw =
        key === BTC_KEY ? BigInt(balance) : (assetBalances.find((a) => a.assetId === key)?.amount ?? BigInt(0))
      return `${prettyAssetAmount(raw, decimals)} ${ticker}`
    })

  const handleGeneratePdf = async () => {
    if (!isButtonEnabled) return
    setIsGenerating(true)
    setPdfError('')
    try {
      await generatePdf({
        startingOn: formatLongDate(startDate),
        endingOn: formatLongDate(endDate),
        data: filteredData,
        balances: balanceLines(),
        assets: selectedAssets ? coveredTickers : undefined,
      })
    } catch (err) {
      console.error('Error generating PDF:', err)
      setPdfError(t('apps.statement.pdfError'))
    } finally {
      setIsGenerating(false)
    }
  }

  const closePicker = () => setPicker(null)
  const calendarIcon = <Glyph src='/images/icons/figma/calendar.svg' />

  return (
    <>
      <Header back text={t('apps.statement.header')} />
      <Content>
        <Padded>
          {!dataReady ? (
            <Loading simple />
          ) : (
            <div className='statement-form'>
              {/* Only worth choosing once the history holds more than one asset. */}
              {assetOptions.length > 1 ? (
                <FieldRow
                  label={t('apps.statement.assets')}
                  value={
                    selectedAssets
                      ? t('apps.statement.assetsCount', {
                          count: coveredTickers.length,
                          list: coveredTickers.join(', '),
                        })
                      : t('apps.statement.allAssets')
                  }
                  icon={
                    <span className='statement-assets-logo'>
                      <List size={20} color='white' />
                    </span>
                  }
                  right={<SelectorChevron />}
                  onClick={() => setPicker('assets')}
                  testId='statement-assets'
                />
              ) : null}
              <FieldRow
                label={t('apps.statement.start')}
                value={formatDay(startDate)}
                right={calendarIcon}
                onClick={() => setPicker('start')}
                testId='statement-start'
              />
              <FieldRow
                label={t('apps.statement.end')}
                value={formatDay(endDate)}
                right={calendarIcon}
                onClick={() => setPicker('end')}
                testId='statement-end'
              />

              <InfoNote text={t('apps.statement.pdfInfo')} />

              {txs.length === 0 ? (
                <InfoNote text={t('apps.statement.noTransYet')} />
              ) : filteredData.length > 0 ? (
                <InfoNote text={t('apps.statement.transFound', { count: filteredData.length })} />
              ) : !isGenerating ? (
                <InfoNote text={t('apps.statement.noTrans')} tone='warning' />
              ) : null}

              {error ? <InfoNote text={error} tone='error' /> : null}
            </div>
          )}
        </Padded>
      </Content>
      {dataReady ? (
        <ButtonsOnBottom>
          <AppButton
            label={isGenerating ? t('apps.statement.geningPDF') : t('apps.statement.genPDF')}
            onClick={handleGeneratePdf}
            disabled={!isButtonEnabled}
            loading={isGenerating}
            icon={<Glyph src='/images/icons/figma/receipt.svg' box={16} width={12} height={13.33} />}
            testId='statement-generate'
          />
        </ButtonsOnBottom>
      ) : null}

      <AssetFilterSheet
        isOpen={picker === 'assets'}
        options={assetOptions}
        selected={coveredKeys}
        onConfirm={(keys) => {
          // Every asset ticked is the same as no filter.
          setSelectedAssets(keys.length === assetOptions.length ? null : keys)
          closePicker()
        }}
        onClose={closePicker}
      />
      <DatePickerSheet
        isOpen={picker === 'start'}
        title={t('apps.statement.selectStart')}
        value={startDate}
        max={today}
        onConfirm={(date) => {
          changeStart(date)
          closePicker()
        }}
        onClose={closePicker}
      />
      <DatePickerSheet
        isOpen={picker === 'end'}
        title={t('apps.statement.selectEnd')}
        value={endDate}
        min={startDate}
        max={today}
        onConfirm={(date) => {
          changeEnd(date)
          closePicker()
        }}
        onClose={closePicker}
      />
    </>
  )
}

function InfoNote({ text, tone }: { text: string; tone?: 'warning' | 'error' }) {
  return (
    <div className='statement-info'>
      <Glyph src='/images/icons/figma/info-grey.svg' box={16} width={13.33} height={13.33} />
      <span className={`statement-info-text${tone ? ` statement-info-text--${tone}` : ''}`}>{text}</span>
    </div>
  )
}

// ─── Select assets sheet (Figma 465:9304) ───────────────────────────────────

interface AssetFilterSheetProps {
  isOpen: boolean
  options: StatementAssetOption[]
  /** Asset keys currently included. */
  selected: string[]
  onConfirm: (keys: string[]) => void
  onClose: () => void
}

function AssetFilterSheet({ isOpen, options, selected, onConfirm, onClose }: AssetFilterSheetProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(selected)

  // Reopening starts again from what the statement currently uses.
  useEffect(() => {
    if (isOpen) setDraft(selected)
  }, [isOpen, selected])

  const toggle = (key: string) => {
    hapticLight()
    setDraft((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]))
  }

  return (
    <SheetModal isOpen={isOpen} onClose={onClose} padding={SHEET_PADDING}>
      <div className='statement-sheet'>
        <SheetHeader title={t('apps.statement.selectAssets')} onClose={onClose} />

        <div className='statement-asset-list'>
          {options.map((asset) => {
            const checked = draft.includes(asset.key)
            return (
              <button
                key={asset.key}
                type='button'
                role='checkbox'
                aria-checked={checked}
                className='statement-asset-row'
                data-testid={`statement-asset-${asset.ticker}`}
                onClick={() => toggle(asset.key)}
              >
                <AssetAvatar icon={asset.icon} ticker={asset.ticker} size={40} />
                <span className='statement-asset-ticker'>{asset.ticker}</span>
                <span aria-hidden className='statement-checkbox'>
                  {checked ? <Check size={16} color='white' strokeWidth={3} /> : null}
                </span>
              </button>
            )
          })}
        </div>

        <AppButton
          label={t('apps.statement.confirm')}
          onClick={() => onConfirm(draft)}
          disabled={draft.length === 0}
          icon={<CheckIcon />}
          testId='statement-confirm-assets'
        />
      </div>
    </SheetModal>
  )
}

// ─── Select date sheet (Figma 465:9978, "Date Picker / iOS / Inline / Dark") ─

interface DatePickerSheetProps {
  isOpen: boolean
  title: string
  value: Date
  /** Earliest selectable day (inclusive). */
  min?: Date
  /** Latest selectable day (inclusive). */
  max?: Date
  onConfirm: (date: Date) => void
  onClose: () => void
}

function DatePickerSheet({ isOpen, title, value, min, max, onConfirm, onClose }: DatePickerSheetProps) {
  const { t, i18n } = useTranslation()
  const [selected, setSelected] = useState(value)
  const [month, setMonth] = useState(startOfMonth(value))

  // Reopening starts again from the field's current value.
  useEffect(() => {
    if (!isOpen) return
    setSelected(value)
    setMonth(startOfMonth(value))
  }, [isOpen, value])

  const isDisabled = (day: Date) => Boolean((min && day < startOfDay(min)) || (max && day > max))

  // 2023-01-01 was a Sunday: the grid starts on Sunday like the design.
  const weekdays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        new Date(2023, 0, 1 + i).toLocaleDateString(i18n.language, { weekday: 'short' }).toUpperCase(),
      ),
    [i18n.language],
  )

  // Each cell carries a stable key: the date itself, or its grid slot for the blank padding.
  const weeks = useMemo(() => {
    const first = startOfMonth(month)
    const cells: { key: string; day: Date | null }[] = []
    const pad = () => cells.push({ key: `blank-${cells.length}`, day: null })
    for (let i = 0; i < first.getDay(); i++) pad()
    for (let d = first; isSameMonth(d, month); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      cells.push({ key: d.toDateString(), day: d })
    }
    while (cells.length % 7) pad()
    const rows: { key: string; cells: typeof cells }[] = []
    for (let i = 0; i < cells.length; i += 7) rows.push({ key: `week-${i / 7}`, cells: cells.slice(i, i + 7) })
    return rows
  }, [month])

  const canPrev = !min || startOfMonth(month) > startOfMonth(min)
  const canNext = !max || startOfMonth(month) < startOfMonth(max)

  return (
    <SheetModal isOpen={isOpen} onClose={onClose} padding={SHEET_PADDING}>
      <div className='statement-sheet'>
        <SheetHeader title={title} onClose={onClose} />

        <div className='statement-calendar' data-testid='statement-calendar'>
          <div className='statement-calendar-header'>
            <span className='statement-calendar-month'>
              {month.toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' })}
            </span>
            <div className='statement-calendar-arrows'>
              <button
                type='button'
                className='statement-calendar-arrow'
                aria-label={t('apps.statement.prevMonth')}
                disabled={!canPrev}
                onClick={() => setMonth((m) => subMonths(m, 1))}
              >
                ‹
              </button>
              <button
                type='button'
                className='statement-calendar-arrow'
                aria-label={t('apps.statement.nextMonth')}
                disabled={!canNext}
                onClick={() => setMonth((m) => addMonths(m, 1))}
              >
                ›
              </button>
            </div>
          </div>

          <div className='statement-calendar-row'>
            {weekdays.map((weekday) => (
              <span key={weekday} className='statement-calendar-cell statement-calendar-weekday'>
                {weekday}
              </span>
            ))}
          </div>

          {weeks.map((week) => (
            <div key={week.key} className='statement-calendar-row'>
              {week.cells.map(({ key, day }) => {
                if (!day) return <span key={key} className='statement-calendar-cell' />
                const active = isSameDay(day, selected)
                return (
                  <button
                    key={key}
                    type='button'
                    className='statement-calendar-cell statement-calendar-day'
                    disabled={isDisabled(day)}
                    aria-pressed={active}
                    aria-label={day.toLocaleDateString(i18n.language, { dateStyle: 'long' })}
                    onClick={() => setSelected(day)}
                  >
                    {active ? (
                      <img
                        src='/images/icons/figma/day-selection.svg'
                        alt=''
                        width={40}
                        height={40}
                        className='statement-calendar-selection'
                      />
                    ) : null}
                    <span className='statement-calendar-day-number'>{day.getDate()}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>

        <AppButton
          label={t('apps.statement.confirm')}
          onClick={() => onConfirm(selected)}
          icon={<CheckIcon />}
          testId='statement-confirm-date'
        />
      </div>
    </SheetModal>
  )
}
