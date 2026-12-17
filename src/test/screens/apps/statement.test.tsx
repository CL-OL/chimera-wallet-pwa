import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import '../../../lib/i18n'
import type { Tx } from '../../../lib/types'
import { WalletContext } from '../../../providers/wallet'
import Statement from '../../../screens/Apps/Statement/Statement'

const TOKEN_ID = 'cd'.repeat(34)
const now = Math.floor(Date.now() / 1000)

const tx = (overrides: Partial<Tx>): Tx =>
  ({
    amount: 0,
    boardingTxid: '',
    roundTxid: 'round',
    redeemTxid: '',
    createdAt: now - 3600,
    explorable: undefined,
    preconfirmed: false,
    settled: true,
    type: 'received',
    ...overrides,
  }) as Tx

const renderStatement = (txs: Tx[]) =>
  render(
    <WalletContext.Provider
      value={
        {
          txs,
          balance: 5_000,
          assetBalances: [{ assetId: TOKEN_ID, amount: BigInt(2_000_000) }],
          assetMetadataCache: new Map([[TOKEN_ID, { metadata: { ticker: 'TOK', decimals: 6 }, cachedAt: 0 }]]),
          dataReady: true,
        } as any
      }
    >
      <Statement />
    </WalletContext.Provider>,
  )

describe('Statement asset filter', () => {
  afterEach(cleanup)

  it('narrows the statement to the chosen asset', async () => {
    renderStatement([
      tx({ amount: 1_000 }),
      tx({ amount: 2_000, type: 'sent' }),
      tx({ assets: [{ assetId: TOKEN_ID, amount: BigInt(1_000_000) }] as Tx['assets'] }),
    ])

    expect(screen.getByText('All assets')).toBeTruthy()
    expect(screen.getByText('3 transactions found in selected period')).toBeTruthy()

    fireEvent.click(screen.getByTestId('statement-assets'))
    fireEvent.click(await screen.findByTestId('statement-asset-BTC')) // untick BTC
    fireEvent.click(screen.getByTestId('statement-confirm-assets'))

    expect(await screen.findByText('1 asset · TOK')).toBeTruthy()
    expect(screen.getByText('1 transaction found in selected period')).toBeTruthy()
  })

  it('hides the asset row when the history only has bitcoin', () => {
    renderStatement([tx({ amount: 1_000 })])
    expect(screen.queryByTestId('statement-assets')).toBeNull()
  })
})
