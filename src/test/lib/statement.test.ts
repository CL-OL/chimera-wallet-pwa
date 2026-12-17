import { describe, expect, it } from 'vitest'
import type { Tx } from '../../lib/types'
import { BTC_KEY } from '../../lib/balanceHistory'
import {
  filterTransactionsByDateRange,
  makeAssetResolver,
  statementAssetOptions,
  statementRowsForTx,
} from '../../lib/statement'

// An asset the app doesn't list, so it resolves from its on-chain metadata.
const TOKEN_ID = 'ab'.repeat(34)
const metadata = new Map([
  [TOKEN_ID, { assetId: TOKEN_ID, supply: BigInt(0), cachedAt: 0, metadata: { ticker: 'TOK', decimals: 6 } }],
])
const resolve = makeAssetResolver(metadata)

const day = (iso: string) => Math.floor(new Date(iso).getTime() / 1000)

const tx = (overrides: Partial<Tx>): Tx =>
  ({
    amount: 0,
    boardingTxid: '',
    roundTxid: 'round',
    redeemTxid: '',
    createdAt: day('2026-11-10T12:00:00Z'),
    explorable: undefined,
    preconfirmed: false,
    settled: true,
    type: 'received',
    ...overrides,
  }) as Tx

describe('statement rows', () => {
  it('turns a native receive into one BTC deposit', () => {
    const rows = statementRowsForTx(tx({ amount: 150_000, type: 'received' }), resolve)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ assetKey: BTC_KEY, assetTicker: 'BTC', type: 'Deposit', amount: '0.0015' })
  })

  it('turns an asset send into a withdrawal in that asset, without the BTC carrier', () => {
    const send = tx({
      type: 'sent',
      amount: 330,
      assets: [{ assetId: TOKEN_ID, amount: BigInt(-12_500_000) }] as Tx['assets'],
    })
    const rows = statementRowsForTx(send, resolve)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ assetKey: TOKEN_ID, assetTicker: 'TOK', type: 'Withdrawal', amount: '-12.5' })
  })

  it('lists both legs of a completed swap, and only the from leg of a pending one', () => {
    const assetSwap = {
      id: 'swap-id',
      fromAssetId: BTC_KEY,
      fromTicker: 'BTC',
      fromDecimals: 8,
      fromAmount: BigInt(100_000),
      toAssetId: TOKEN_ID,
      toTicker: 'TOK',
      toDecimals: 6,
      toAmount: BigInt(90_000_000),
      status: 'completed',
    } as NonNullable<Tx['assetSwap']>
    const rows = statementRowsForTx(tx({ type: 'swap', assetSwap }), resolve)
    expect(rows.map((r) => [r.assetTicker, r.type, r.amount])).toEqual([
      ['BTC', 'Swap', '-0.001'],
      ['TOK', 'Swap', '90'],
    ])
    expect(rows[0].txHash).toBe('swap-id')

    const pending = statementRowsForTx(tx({ type: 'swap', assetSwap: { ...assetSwap, status: 'pending' } }), resolve)
    expect(pending.map((r) => r.assetTicker)).toEqual(['BTC'])
  })
})

describe('filterTransactionsByDateRange', () => {
  const txs = [
    tx({ amount: 1_000, createdAt: day('2026-11-01T00:00:00Z') }),
    tx({ amount: 2_000, createdAt: day('2026-11-15T00:00:00Z') }),
    tx({
      assets: [{ assetId: TOKEN_ID, amount: BigInt(1_000_000) }] as Tx['assets'],
      createdAt: day('2026-11-20T00:00:00Z'),
    }),
    tx({ amount: 3_000, createdAt: day('2026-12-05T00:00:00Z') }),
  ]
  const start = new Date('2026-11-01T00:00:00Z')
  const end = new Date('2026-11-30T23:59:59Z')

  it('keeps the whole range for every asset, newest first', () => {
    const rows = filterTransactionsByDateRange(txs, start, end, { resolve })
    expect(rows.map((r) => r.assetTicker)).toEqual(['TOK', 'BTC', 'BTC'])
  })

  it('keeps only the chosen assets', () => {
    expect(filterTransactionsByDateRange(txs, start, end, { resolve, assets: [TOKEN_ID] })).toHaveLength(1)
    expect(filterTransactionsByDateRange(txs, start, end, { resolve, assets: [BTC_KEY] })).toHaveLength(2)
  })

  it('offers the assets the history has moved, BTC first', () => {
    expect(statementAssetOptions(txs, resolve).map((a) => a.ticker)).toEqual(['BTC', 'TOK'])
  })
})
