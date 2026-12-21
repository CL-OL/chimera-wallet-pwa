/**
 * Wrap Receive Screen (native chain -> Arkade)
 *
 * The user deposits a native/token asset on an EVM/TRON chain to a treasury
 * address reserved by the Arkade Wrap (Typhoon) bridge. Once the deposit is
 * observed and confirmed, the equivalent Arkade-native wrapped asset is minted
 * to the wallet's Arkade address.
 *
 * The deposit address and QR stay hidden until the user enters an amount that
 * reaches the bridge minimum, so nobody sends a deposit too small to be minted.
 */

import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import Content from '../../../components/Content'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import Button from '../../../components/Button'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import ErrorMessage from '../../../components/Error'
import InlineAmountInput from '../../../components/InlineAmountInput'
import Loading from '../../../components/Loading'
import Success from '../../../components/Success'
import Text from '../../../components/Text'
import AssetIcon from '../../../icons/AssetIcon'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { FlowContext, type WrapRecvInfo } from '../../../providers/flow'
import { WalletContext } from '../../../providers/wallet'
import { TxResultContext } from '../../../providers/txResult'
import { extractError } from '../../../lib/error'
import { consoleError } from '../../../lib/logs'
import {
  ASSETS,
  centsToUnits,
  getWrappedAssetId,
  prettyAssetAmount,
  requireAssetConfig,
  type AssetSymbol,
} from '../../../lib/assets'
import { requireAssetChainOption, requireSourceChain, type SourceChainId } from '../../../lib/sourceChains'
import { TRANSFER_METHOD } from '../../../lib/transferMethods'
import {
  SERVICE_FEE_PERCENT,
  createWrapQuote,
  isTerminalWrapStatus,
  prettyMinAmount,
  prettyQuoteAmount,
  quoteBaseUnits,
  type WrapQuote,
} from '../../../lib/arkadeWrap'
import { getWrapDeposit, saveWrapDeposit, subscribeWrapDeposits } from '../../../lib/wrapDeposits'
import { useTranslation } from 'react-i18next'
import {
  NetworkLogo,
  OptionSheet,
  SendInfoBox,
  CONFIRM_BUTTON_PROPS,
  networkLogoFor,
  type SendInfoLine,
} from '../Send/ui'
import { DepositCard, SelectorField, receiveAssetOptions, useLeaveForReceiveNetwork, useReceiveNetworks } from './ui'

// Quote creation isn't idempotent. A remount of the same flow must reuse its request.
const quoteRequests = new WeakMap<WrapRecvInfo, Promise<WrapQuote>>()

const statusLabel = (status: WrapQuote['status']): string => {
  switch (status) {
    case 'pending':
      return 'common.notifications.wrapService.pending'
    case 'deposited':
      return 'common.notifications.wrapService.deposited'
    case 'processing':
      return 'common.notifications.wrapService.processing'
    case 'completed':
      return 'common.notifications.wrapService.completed'
    case 'expired':
      return 'common.notifications.wrapService.expired'
    case 'failed':
      return 'common.notifications.wrapService.failed'
  }
}

export default function WrapReceive() {
  const { navigate, goBack } = useContext(NavigationContext)
  const { wrapRecvInfo, setWrapRecvInfo, setRecvInfo } = useContext(FlowContext)
  const { svcWallet } = useContext(WalletContext)
  const { notifyResult } = useContext(TxResultContext)

  const quoteId = wrapRecvInfo?.quote?.id
  const tracked = useSyncExternalStore(subscribeWrapDeposits, () => getWrapDeposit(quoteId))
  const quote = tracked?.quote ?? wrapRecvInfo?.quote
  const [error, setError] = useState<string | null>(null)
  // What the user intends to deposit, in base units. Kept out of wrapRecvInfo:
  // the quote reservation is keyed on that object, so changing it would reserve again.
  const [amount, setAmount] = useState<bigint>(BigInt(0))
  const [assetSheetOpen, setAssetSheetOpen] = useState(false)
  const [networkSheetOpen, setNetworkSheetOpen] = useState(false)
  const { options: networkOptions, labelFor: networkLabelFor } = useReceiveNetworks(wrapRecvInfo?.assetSymbol ?? '')
  const leaveForNetwork = useLeaveForReceiveNetwork()

  const chain = wrapRecvInfo ? requireSourceChain(wrapRecvInfo.chainId) : undefined
  const assetConfig = wrapRecvInfo ? requireAssetConfig(wrapRecvInfo.assetSymbol) : undefined
  const hasFlow = Boolean(wrapRecvInfo)
  const { t } = useTranslation()

  useEffect(() => {
    if (!hasFlow) navigate(Pages.ReceiveAmount)
  }, [hasFlow, navigate])

  useEffect(() => {
    if (!wrapRecvInfo || wrapRecvInfo.quote || error !== null || (!wrapRecvInfo.receiver && !svcWallet)) return

    let request = quoteRequests.get(wrapRecvInfo)
    if (!request) {
      request = (async () => {
        const receiver = wrapRecvInfo.receiver || (await svcWallet?.getAddress())
        if (!receiver) throw new Error(t('errors.receive.wrapService.failedWrapQuote'))
        const created = await createWrapQuote({
          chain: wrapRecvInfo.chainId,
          ticker: wrapRecvInfo.ticker,
          receiver,
        })
        saveWrapDeposit({ assetSymbol: wrapRecvInfo.assetSymbol, createdAt: Date.now(), quote: created })
        return created
      })().catch((err) => {
        quoteRequests.delete(wrapRecvInfo)
        throw err
      })
      quoteRequests.set(wrapRecvInfo, request)
    }

    let active = true
    request
      .then((created) => {
        setWrapRecvInfo((prev) =>
          prev === wrapRecvInfo ? { ...prev, receiver: created.receiver, quote: created } : prev,
        )
      })
      .catch((err) => {
        if (!active) return
        consoleError(err, 'error reserving wrap deposit address')
        setError(extractError(err))
        notifyResult(false, t('errors.receive.wrapService.failedWrapQuote'))
      })
    return () => {
      active = false
    }
  }, [wrapRecvInfo, svcWallet, error, setWrapRecvInfo, notifyResult, t])

  // Follow the quote's progress. WrapDepositTracking polls it in the
  // background (so the transaction list shows it as pending after this screen
  // closes); this only reacts to what it stores.
  const notifiedQuote = useRef<string>()
  useEffect(() => {
    if (!quote) return
    setWrapRecvInfo((prev) => (prev?.quote?.id === quote.id && prev.quote !== quote ? { ...prev, quote } : prev))
    if (quote.status === 'completed' && notifiedQuote.current !== quote.id) {
      notifiedQuote.current = quote.id
      notifyResult(true, t('common.notifications.wrapService.assetReceived'))
    }
  }, [quote, setWrapRecvInfo, notifyResult, t])

  if (!wrapRecvInfo || !chain || !assetConfig) return <Loading text={t('common.general.loading')} />

  const precision = assetConfig.precision

  const minAmount = quoteBaseUnits(quote?.min_amount)
  const remainingAmount = quoteBaseUnits(quote?.remaining_amount)
  // Once the bridge has seen a deposit the address stays visible, so a short
  // deposit can still be topped up to the minimum before the quote expires.
  const depositSeen = Boolean(quote?.amount || quote?.deposit_tx_hash)
  const meetsMinimum = amount > BigInt(0) && amount >= minAmount
  const awaitingDeposit = quote?.status === 'pending'
  const showAddress = awaitingDeposit && (meetsMinimum || depositSeen)
  const askAmount = !depositSeen && (!quote || awaitingDeposit)

  if (quote?.status === 'completed') {
    const amount = prettyQuoteAmount(quote.payout_amount, precision)
    return (
      <>
        <Header text={t('common.general.success')} />
        <Content>
          <Success
            headline={t('common.notifications.wrapService.completed')}
            text={
              amount
                ? t('common.notifications.wrapService.arkRcv', { amount, ticker: wrapRecvInfo.ticker })
                : t('common.notifications.wrapService.wrappedRcv')
            }
          />
        </Content>
        <ButtonsOnBottom>
          <Button label={t('common.general.done')} onClick={() => navigate(Pages.Wallet)} />
        </ButtonsOnBottom>
      </>
    )
  }

  const assetSymbol = wrapRecvInfo.assetSymbol

  // Another asset is received on the main receive screen
  const handleAssetSelect = (symbol: string) => {
    if (symbol === assetSymbol) return
    const isBitcoin = symbol === ASSETS.BTC.symbol
    setRecvInfo((prev) => ({
      ...prev,
      assetId: isBitcoin ? undefined : getWrappedAssetId(symbol as AssetSymbol),
      method: isBitcoin ? (prev.method ?? TRANSFER_METHOD.bitcoin) : TRANSFER_METHOD.ark,
      invoice: undefined,
      pendingLnReceive: undefined,
    }))
    navigate(Pages.ReceiveAmount)
  }

  // Another chain starts over on this screen; the old quote keeps being tracked
  const startOver = (chainId: SourceChainId) => {
    const option = requireAssetChainOption(assetSymbol, chainId, 'wrap')
    setError(null)
    // A new flow without a quote: the reservation effect reserves its address
    setWrapRecvInfo({ assetSymbol, chainId, ticker: option.ticker, receiver: wrapRecvInfo.receiver })
  }

  const handleNetworkSelect = (choice: string) => {
    if (choice === wrapRecvInfo.chainId) return
    const isMethod = (Object.values(TRANSFER_METHOD) as string[]).includes(choice)
    if (isMethod) {
      leaveForNetwork(choice as Parameters<typeof leaveForNetwork>[0], assetSymbol, wrapRecvInfo.receiver)
      return
    }
    startOver(choice as SourceChainId)
  }

  const quoteLines: SendInfoLine[] = quote
    ? [
        { icon: 'info', text: t(statusLabel(quote.status)) },
        ...(quote.status === 'pending'
          ? [
              {
                icon: 'info' as const,
                text: t('common.notifications.wrapService.expiry', { ticker: wrapRecvInfo.ticker, name: chain.name }),
              },
            ]
          : []),
        ...(minAmount > BigInt(0)
          ? [
              {
                icon: 'info' as const,
                text: t('common.notifications.wrapService.minAmount', {
                  amount: prettyMinAmount(minAmount, precision),
                  ticker: wrapRecvInfo.ticker,
                }),
              },
            ]
          : []),
        ...(quote.amount
          ? [
              {
                icon: 'info' as const,
                text: t('common.notifications.wrapService.depositDetected', {
                  amount: prettyQuoteAmount(quote.amount, precision),
                  ticker: wrapRecvInfo.ticker,
                }),
              },
            ]
          : []),
        ...(remainingAmount > BigInt(0) && !isTerminalWrapStatus(quote.status)
          ? [
              {
                icon: 'info' as const,
                text: t('common.notifications.wrapService.remaining', {
                  amount: prettyMinAmount(remainingAmount, precision),
                  ticker: wrapRecvInfo.ticker,
                }),
              },
            ]
          : []),
        {
          icon: 'fees',
          text: quote.fee_amount
            ? t('common.notifications.wrapService.serviceFee', {
                rate: SERVICE_FEE_PERCENT,
                amount: prettyQuoteAmount(quote.fee_amount, precision),
                ticker: wrapRecvInfo.ticker,
              })
            : t('common.notifications.wrapService.feeRate', { rate: SERVICE_FEE_PERCENT }),
        },
        ...(quote.network_fee_amount
          ? [
              {
                icon: 'fees' as const,
                text: t('common.notifications.wrapService.networkFee', {
                  amount: prettyAssetAmount(quoteBaseUnits(quote.network_fee_amount), precision),
                  ticker: wrapRecvInfo.ticker,
                }),
              },
            ]
          : []),
        ...(quote.payout_amount
          ? [
              {
                icon: 'info' as const,
                text: t('common.notifications.wrapService.payout', {
                  amount: prettyQuoteAmount(quote.payout_amount, precision),
                  ticker: wrapRecvInfo.ticker,
                }),
              },
            ]
          : []),
      ]
    : []

  return (
    <>
      <Header text='' back={goBack} />
      <Content>
        <Padded>
          <div className='v2-stack v2-stack--form'>
            <ErrorMessage error={error !== null} text={error ?? ''} />

            <SelectorField
              caption={t('common.general.receive')}
              label={assetConfig.name}
              icon={<AssetIcon symbol={assetSymbol} size={40} />}
              onClick={() => setAssetSheetOpen(true)}
            />
            <SelectorField
              caption={t('common.general.network')}
              label={networkLabelFor(wrapRecvInfo.chainId)}
              icon={<NetworkLogo logo={networkLogoFor(wrapRecvInfo.chainId)} />}
              onClick={() => setNetworkSheetOpen(true)}
            />

            {askAmount ? (
              <InlineAmountInput
                variant='v2'
                ariaLabel={t('common.general.amount')}
                value={Number(amount)}
                onChange={(value) => setAmount(BigInt(value))}
                onAssetAmountChange={setAmount}
                asset={assetSymbol as AssetSymbol}
                ticker={wrapRecvInfo.ticker}
                precision={precision}
                displayValue={centsToUnits(amount, precision)}
              />
            ) : null}

            {!quote && error === null ? (
              <div role='status'>
                <Loading simple />
                <Text centered>{t('common.general.reserving')}</Text>
              </div>
            ) : null}
            {quote ? (
              <>
                {/* The address only takes deposits while the quote is open, and
                    only once the amount to send reaches the minimum */}
                {showAddress ? (
                  <DepositCard
                    title={t('components.receive.sendToAddress', { ticker: wrapRecvInfo.ticker })}
                    value={quote.treasury}
                  />
                ) : null}
                {awaitingDeposit && !showAddress ? (
                  <Text centered>
                    {minAmount > BigInt(0)
                      ? t('common.notifications.wrapService.amountForAddressMin', {
                          amount: prettyMinAmount(minAmount, precision),
                          ticker: wrapRecvInfo.ticker,
                        })
                      : t('common.notifications.wrapService.amountForAddress')}
                  </Text>
                ) : null}
                <SendInfoBox lines={quoteLines} />
              </>
            ) : null}
          </div>
        </Padded>
      </Content>
      {quote || error !== null ? (
        <ButtonsOnBottom>
          {quote ? (
            <Button label={t('common.general.done')} onClick={() => navigate(Pages.Wallet)} {...CONFIRM_BUTTON_PROPS} />
          ) : (
            <Button label={t('components.bootErr.retry')} onClick={() => setError(null)} {...CONFIRM_BUTTON_PROPS} />
          )}
        </ButtonsOnBottom>
      ) : null}
      <OptionSheet
        isOpen={assetSheetOpen}
        onClose={() => setAssetSheetOpen(false)}
        onSelect={handleAssetSelect}
        options={receiveAssetOptions()}
        selected={assetSymbol}
        title={t('components.assetNet.selectAsset')}
        searchable
      />
      <OptionSheet
        isOpen={networkSheetOpen}
        onClose={() => setNetworkSheetOpen(false)}
        onSelect={handleNetworkSelect}
        options={networkOptions}
        selected={wrapRecvInfo.chainId}
        title={t('components.receive.selectNetwork')}
      />
    </>
  )
}
