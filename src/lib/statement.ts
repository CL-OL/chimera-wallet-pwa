import { Tx } from './types'
import { prettyDate } from './format'
import { ASSETS, getAssetSymbolByAssetId, prettyAssetAmount, requireAssetConfig, truncatedAssetId } from './assets'
import { BTC_KEY } from './balanceHistory'
import type { CachedAssetDetails } from './storage'

export type StatementData = {
  date: string
  timestamp: number
  type: string
  txHash: string
  assetKey: string
  assetTicker: string
  amount: string
}

export interface StatementAsset {
  ticker: string
  decimals: number
  icon?: string
}

export type AssetResolver = (key: string) => StatementAsset

const listedLogo = (symbol: string): string => `/images/asset_logos/${symbol}.svg`

/**
 * Resolves asset keys the way the rest of the wallet does: BTC and the listed
 * (CX wrapped) assets from the app's own config, so amounts use the original
 * asset's precision as the home balance does; anything else from its on-chain
 * metadata, falling back to a shortened id and 8 decimals.
 */
export const makeAssetResolver =
  (metadataCache: Map<string, CachedAssetDetails>): AssetResolver =>
  (key) => {
    if (key === BTC_KEY) return { ticker: ASSETS.BTC.symbol, decimals: ASSETS.BTC.precision, icon: listedLogo('BTC') }
    const symbol = getAssetSymbolByAssetId(key)
    if (symbol) return { ticker: symbol, decimals: requireAssetConfig(symbol).precision, icon: listedLogo(symbol) }
    const meta = metadataCache.get(key)?.metadata
    return {
      ticker: meta?.ticker ?? meta?.name ?? truncatedAssetId(key),
      decimals: meta?.decimals ?? 8,
      icon: meta?.icon,
    }
  }

const abs = (n: bigint): bigint => (n < BigInt(0) ? -n : n)

/**
 * Every asset movement of one tx, signed. Same rules as balanceHistory's
 * `txDeltas` (a swap's from leg leaves unless cancelled, its to leg arrives once
 * completed; asset amounts come signed from the SDK), but kept in bigint so
 * 18-decimal assets don't lose precision. Unlike `txDeltas`, a tx that carries
 * assets doesn't list its BTC carrier amount, matching the transaction list.
 */
const txLegs = (tx: Tx): { key: string; amount: bigint; swap: boolean }[] => {
  if (tx.type === 'swap') {
    const swap = tx.assetSwap
    if (!swap) return []
    const legs = []
    if (swap.status !== 'cancelled') legs.push({ key: swap.fromAssetId, amount: -swap.fromAmount, swap: true })
    if (swap.status === 'completed') legs.push({ key: swap.toAssetId, amount: swap.toAmount, swap: true })
    return legs
  }
  if (tx.assets?.length) return tx.assets.map((a) => ({ key: a.assetId, amount: BigInt(a.amount), swap: false }))
  const sign = tx.type === 'sent' ? BigInt(-1) : tx.type === 'received' ? BigInt(1) : BigInt(0)
  return sign && tx.amount ? [{ key: BTC_KEY, amount: sign * BigInt(tx.amount), swap: false }] : []
}

export const statementRowsForTx = (tx: Tx, resolve: AssetResolver): StatementData[] =>
  txLegs(tx).map(({ key, amount, swap }) => {
    const { ticker, decimals } = resolve(key)
    const negative = amount < BigInt(0)
    return {
      date: prettyDate(tx.createdAt),
      timestamp: tx.createdAt * 1000,
      type: swap ? 'Swap' : negative ? 'Withdrawal' : 'Deposit',
      txHash: tx.assetSwap?.id || tx.roundTxid || tx.redeemTxid || tx.boardingTxid || '',
      assetKey: key,
      assetTicker: ticker,
      amount: `${negative ? '-' : ''}${prettyAssetAmount(abs(amount), decimals)}`,
    }
  })

export const filterTransactionsByDateRange = (
  txs: Tx[],
  startDate: Date,
  endDate: Date,
  { resolve, assets }: { resolve: AssetResolver; assets?: string[] | null },
): StatementData[] => {
  const startTime = startDate.getTime()
  const endTime = endDate.getTime()

  return txs
    .filter((tx) => {
      const txTime = tx.createdAt * 1000
      return txTime >= startTime && txTime <= endTime
    })
    .flatMap((tx) => statementRowsForTx(tx, resolve))
    .filter((row) => !assets || assets.includes(row.assetKey))
    .sort((a, b) => b.timestamp - a.timestamp)
}

export type StatementAssetOption = StatementAsset & { key: string }

/** The assets the wallet's history has moved, BTC first: what the statement can be filtered by. */
export const statementAssetOptions = (txs: Tx[], resolve: AssetResolver): StatementAssetOption[] => {
  const keys = new Set(txs.flatMap((tx) => txLegs(tx).map((leg) => leg.key)))
  return [...keys]
    .map((key) => ({ key, ...resolve(key) }))
    .sort((a, b) => (a.key === BTC_KEY ? -1 : b.key === BTC_KEY ? 1 : a.ticker.localeCompare(b.ticker)))
}

export type TablePdfParams = {
  title: string
  /** Lines under the title, e.g. the period covered. */
  subtitle?: string
  /** Bold lines above the table, e.g. the current balance or totals. */
  summary?: string[]
  head: string[]
  rows: string[][]
  /** Per-column jspdf-autotable styles, keyed by column index. */
  columnStyles?: Record<number, Record<string, unknown>>
  filename: string
  /** Open the system print dialog instead of downloading the file. */
  print?: boolean
}

/** e.g. "October 5, 2026" — the date style used on statements and exports. */
export const formatLongDate = (date: Date): string =>
  date.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })

/**
 * Render a titled table as a PDF and download it (or print it). Shared by the
 * account statement and the POS payment exports/receipts.
 */
export const generateTablePdf = async ({
  title,
  subtitle,
  summary = [],
  head,
  rows,
  columnStyles,
  filename,
  print = false,
}: TablePdfParams): Promise<void> => {
  // Dynamically import jsPDF
  const { default: jsPDF } = await import('jspdf')
  await import('jspdf-autotable')

  const doc = new jsPDF()
  const pageWidth = doc.internal.pageSize.getWidth()

  // Title
  doc.setFontSize(20)
  doc.setFont('helvetica', 'bold')
  doc.text(title, pageWidth / 2, 20, { align: 'center' })

  // Subtitle (e.g. date range)
  if (subtitle) {
    doc.setFontSize(11)
    doc.setFont('helvetica', 'normal')
    doc.text(subtitle, pageWidth / 2, 30, { align: 'center' })
  }

  // Summary lines (e.g. current balance)
  doc.setFontSize(12)
  doc.setFont('helvetica', 'bold')
  summary.forEach((line, i) => doc.text(line, 14, 45 + i * 7))

  // Use autoTable plugin
  ;(doc as any).autoTable({
    head: [head],
    body: rows,
    startY: 55 + Math.max(0, summary.length - 1) * 7,
    theme: 'grid',
    headStyles: {
      fillColor: [41, 128, 185],
      textColor: 255,
      fontStyle: 'bold',
    },
    styles: {
      fontSize: 9,
      cellPadding: 3,
    },
    columnStyles,
  })

  // Footer
  const pageHeight = doc.internal.pageSize.getHeight()
  doc.setFontSize(8)
  doc.setFont('helvetica', 'italic')
  doc.text(`Generated on ${formatLongDate(new Date())}`, pageWidth / 2, pageHeight - 10, { align: 'center' })

  if (print) {
    doc.autoPrint()
    const url = doc.output('bloburl')
    if (!window.open(url, '_blank')) doc.save(filename) // popup blocked — fall back to a download
    return
  }

  doc.save(filename)
}

type GeneratePdfParams = {
  startingOn: string
  endingOn: string
  data: StatementData[]
  balances: string[]
  assets?: string[]
}

export const generatePdf = async ({
  startingOn,
  endingOn,
  data,
  balances,
  assets,
}: GeneratePdfParams): Promise<void> => {
  try {
    await generateTablePdf({
      title: 'Account Statement',
      subtitle: `Period: ${startingOn} to ${endingOn}${assets?.length ? ` · Assets: ${assets.join(', ')}` : ''}`,
      summary: balances.map((b) => `Current Balance: ${b}`),
      head: ['Date', 'Type', 'Asset', 'Amount', 'Transaction Hash'],
      rows: data.map((item) => [
        item.date,
        item.type,
        item.assetTicker,
        item.amount,
        item.txHash.substring(0, 16) + '...',
      ]),
      columnStyles: {
        0: { cellWidth: 35 },
        1: { cellWidth: 25 },
        2: { cellWidth: 20 },
        3: { cellWidth: 25, halign: 'right' },
        4: { cellWidth: 'auto' },
      },
      filename: `statement_${startingOn.replace(/\s/g, '_')}_to_${endingOn.replace(/\s/g, '_')}.pdf`,
    })
  } catch (error) {
    console.error('Error generating PDF:', error)
    throw error
  }
}
