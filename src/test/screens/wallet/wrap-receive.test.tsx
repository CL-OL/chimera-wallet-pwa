import { StrictMode, useContext, useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ServiceWorkerWallet } from '@arkade-os/sdk'
import '../../../lib/i18n'
import * as bridge from '../../../lib/arkadeWrap'
import { FlowContext, type WrapRecvInfo } from '../../../providers/flow'
import { WalletContext } from '../../../providers/wallet'
import WrapReceive from '../../../screens/Wallet/Receive/WrapReceive'

const receiver = 'ark1receiver'
const treasury = '0x1234567890123456789012345678901234567890'
const getAddress = vi.fn(async () => receiver)
const svcWallet = { getAddress } as unknown as ServiceWorkerWallet

function Harness({ screenKey = 'initial' }: { screenKey?: string }) {
  const flow = useContext(FlowContext)
  const wallet = useContext(WalletContext)
  const [wrapRecvInfo, setWrapRecvInfo] = useState<WrapRecvInfo | undefined>({
    assetSymbol: 'USDT',
    chainId: 'ethereum',
    ticker: 'USDT',
    receiver: '',
  })
  return (
    <FlowContext.Provider value={{ ...flow, wrapRecvInfo, setWrapRecvInfo }}>
      <WalletContext.Provider value={{ ...wallet, svcWallet }}>
        <WrapReceive key={screenKey} />
      </WalletContext.Provider>
    </FlowContext.Provider>
  )
}

const enterAmount = (value: string) => {
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Amount' }), { target: { value } })
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

function pendingQuote(): bridge.WrapQuote {
  return {
    id: 'wrap-quote',
    type: 'wrap',
    chain: 'ethereum',
    ticker: 'USDT',
    receiver,
    treasury,
    status: 'pending',
    amount: null,
    fee_amount: null,
    payout_amount: null,
    deposit_tx_hash: null,
    mint_tx_hash: null,
    burn_tx_hash: null,
    payout_tx_hash: null,
    min_amount: '1000000',
    expiry: Date.now() + 60_000,
  }
}

it('reserves a wrap deposit address as soon as the receiver is available', async () => {
  const createQuote = vi.spyOn(bridge, 'createWrapQuote').mockResolvedValue(pendingQuote())
  render(
    <StrictMode>
      <Harness />
    </StrictMode>,
  )
  expect(screen.queryByRole('button', { name: 'Get deposit address' })).not.toBeInTheDocument()

  await screen.findByText('Enter at least 1 USDT to see the deposit address')
  enterAmount('1')
  expect(screen.getByTestId('receive-address')).toHaveTextContent(treasury)
  expect(createQuote).toHaveBeenCalledExactlyOnceWith({ chain: 'ethereum', ticker: 'USDT', receiver })
  expect(screen.getByText(/partial deposits are not refunded/)).toBeInTheDocument()
})

it('shows progress and reuses the pending request if the same receive flow is remounted', async () => {
  let resolveQuote!: (quote: bridge.WrapQuote) => void
  const pendingRequest = new Promise<bridge.WrapQuote>((resolve) => {
    resolveQuote = resolve
  })
  const createQuote = vi.spyOn(bridge, 'createWrapQuote').mockReturnValue(pendingRequest)
  const { rerender } = render(<Harness />)
  expect(screen.getByRole('status')).toHaveTextContent('Reserving...')
  await waitFor(() => expect(createQuote).toHaveBeenCalledTimes(1))

  rerender(<Harness screenKey='reopened' />)
  expect(screen.getByRole('status')).toBeInTheDocument()
  resolveQuote(pendingQuote())

  await screen.findByText('Enter at least 1 USDT to see the deposit address')
  enterAmount('1')
  expect(screen.getByTestId('receive-address')).toHaveTextContent(treasury)
  expect(createQuote).toHaveBeenCalledTimes(1)
})

it('offers a manual retry only after reservation fails', async () => {
  const createQuote = vi
    .spyOn(bridge, 'createWrapQuote')
    .mockRejectedValueOnce(new Error('Bridge unavailable'))
    .mockResolvedValueOnce(pendingQuote())
  render(<Harness />)

  const retry = await screen.findByRole('button', { name: 'Retry' })
  expect(screen.getByText('Bridge unavailable')).toBeInTheDocument()
  expect(createQuote).toHaveBeenCalledTimes(1)
  fireEvent.click(retry)

  await screen.findByText('Enter at least 1 USDT to see the deposit address')
  enterAmount('1')
  expect(screen.getByTestId('receive-address')).toHaveTextContent(treasury)
  expect(createQuote).toHaveBeenCalledTimes(2)
})

it('hides the deposit address and QR while the amount is below the bridge minimum', async () => {
  vi.spyOn(bridge, 'createWrapQuote').mockResolvedValue({ ...pendingQuote(), min_amount: '50000000' })
  render(<Harness />)

  await screen.findByText('Enter at least 50 USDT to see the deposit address')
  expect(screen.queryByTestId('receive-address')).not.toBeInTheDocument()

  enterAmount('49.99')
  expect(screen.queryByTestId('receive-address')).not.toBeInTheDocument()
  expect(screen.getByText('Enter at least 50 USDT to see the deposit address')).toBeInTheDocument()

  enterAmount('50')
  expect(screen.getByTestId('receive-address')).toHaveTextContent(treasury)

  enterAmount('10')
  expect(screen.queryByTestId('receive-address')).not.toBeInTheDocument()
})

it('keeps the address visible after a short deposit so it can be topped up', async () => {
  vi.spyOn(bridge, 'createWrapQuote').mockResolvedValue({
    ...pendingQuote(),
    min_amount: '50000000',
    amount: '30000000',
    remaining_amount: '20000000',
  })
  render(<Harness />)

  expect(await screen.findByTestId('receive-address')).toHaveTextContent(treasury)
  expect(screen.queryByRole('spinbutton', { name: 'Amount' })).not.toBeInTheDocument()
  expect(screen.getByText('Send 20 USDT more to reach the minimum')).toBeInTheDocument()
})
