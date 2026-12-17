/**
 * Unwrap Send Screen (Arkade -> native chain).
 * One form, like the other send methods: amount, destination and the bridge's
 * terms. A quote is reserved as soon as the destination is a valid address on
 * the chain (it carries the minimum amount), then the bridge is funded from
 * this wallet.
 */

import { useContext, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Content from '../../../components/Content'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import Button from '../../../components/Button'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import ErrorMessage from '../../../components/Error'
import InlineAmountInput from '../../../components/InlineAmountInput'
import Loading from '../../../components/Loading'
import Success from '../../../components/Success'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { FlowContext, type UnwrapSendInfo } from '../../../providers/flow'
import { WalletContext } from '../../../providers/wallet'
import { TxResultContext } from '../../../providers/txResult'
import { sendAssets } from '../../../lib/asp'
import { extractError } from '../../../lib/error'
import { consoleError } from '../../../lib/logs'
import {
  ASSET_LIST,
  centsToUnits,
  getDisplayTicker,
  getWrappedAssetId,
  prettyAssetAmount,
  requireAssetConfig,
  type AssetSymbol,
} from '../../../lib/assets'
import { requireAssetChainOption, requireSourceChain, type SourceChainId } from '../../../lib/sourceChains'
import { TRANSFER_METHOD } from '../../../lib/transferMethods'
import Scanner from '../../../components/Scanner'
import AssetIcon from '../../../icons/AssetIcon'
import {
  AddressField,
  AmountShortcuts,
  AssetPill,
  ConfirmIcon,
  NetworkField,
  NetworkLogo,
  OptionSheet,
  SendInfoBox,
  CONFIRM_BUTTON_PROPS,
  networkLogoFor,
  useLeaveForNetwork,
  useSendNetworks,
  type SendInfoLine,
  type SendOption,
} from './ui'
import { saveTransactionActivityMetadata } from '../../../lib/storage'
import {
  SERVICE_FEE_PERCENT,
  createUnwrapQuote,
  getWrapQuote,
  isTerminalWrapStatus,
  prettyMinAmount,
  prettyQuoteAmount,
  quoteBaseUnits,
  type WrapQuote,
} from '../../../lib/arkadeWrap'

const POLL_INTERVAL = 8000

const statusLabel = (status: WrapQuote['status']): string => `common.notifications.unwrapService.${status}`

export default function UnwrapSend() {
  const { t } = useTranslation()
  const { navigate, goBack } = useContext(NavigationContext)
  const { unwrapSendInfo, setUnwrapSendInfo, setSendInfo } = useContext(FlowContext)
  const { assetBalances, assetMetadataCache, svcWallet } = useContext(WalletContext)
  const { notifyResult } = useContext(TxResultContext)

  const [receiver, setReceiver] = useState(unwrapSendInfo?.receiver ?? '')
  const [scan, setScan] = useState(false)
  const [assetSheetOpen, setAssetSheetOpen] = useState(false)
  const [networkSheetOpen, setNetworkSheetOpen] = useState(false)
  const [error, setError] = useState('')
  const [quoteRequest, setQuoteRequest] = useState<'idle' | 'loading' | 'failed'>('idle')
  const sendingRef = useRef(false)
  const notifiedQuote = useRef<string>()

  const amount = unwrapSendInfo?.amount ?? BigInt(0)
  const quote = unwrapSendInfo?.quote
  const txid = unwrapSendInfo?.txid
  const sending = Boolean(unwrapSendInfo?.fundingId)
  const chain = unwrapSendInfo ? requireSourceChain(unwrapSendInfo.chainId) : undefined
  const assetConfig = unwrapSendInfo ? requireAssetConfig(unwrapSendInfo.assetSymbol) : undefined
  const assetId = unwrapSendInfo ? getWrappedAssetId(unwrapSendInfo.assetSymbol) : undefined
  const precision =
    (assetId ? assetMetadataCache.get(assetId)?.metadata?.decimals : undefined) ?? assetConfig?.precision ?? 8
  const availableBalance = assetBalances.find((asset) => asset.assetId === assetId)?.amount ?? BigInt(0)
  const depositStarted = Boolean(
    txid || quote?.deposit_tx_hash || (quote && quote.status !== 'pending' && quote.status !== 'expired'),
  )
  const receiverSet = unwrapSendInfo?.receiver
  const needsQuote = !depositStarted && !sending && Boolean(receiverSet) && (!quote || quote.status === 'expired')
  const awaitingQuote = needsQuote && quoteRequest !== 'failed'

  const assetSymbol = unwrapSendInfo?.assetSymbol ?? 'BTC'
  const { options: networkOptions, labelFor: networkLabelFor } = useSendNetworks(assetSymbol)
  const leaveForNetwork = useLeaveForNetwork()

  useEffect(() => {
    if (!unwrapSendInfo) navigate(Pages.SendForm)
  }, [unwrapSendInfo, navigate])

  // The typed destination becomes the flow's receiver once it's a valid
  // address on the chain; a new receiver needs a new quote.
  useEffect(() => {
    if (!unwrapSendInfo || !chain || depositStarted || sending) return
    const destination = receiver.trim()
    const valid = chain.isValidAddress(destination)
    setError(destination && !valid ? t('errors.send.chain.invalidAddress', { chain: chain.name }) : '')
    const next = valid ? destination : ''
    if (next === (unwrapSendInfo.receiver ?? '')) return
    setUnwrapSendInfo((prev) =>
      prev && !prev.fundingId && !prev.txid ? { ...prev, receiver: next, quote: undefined } : prev,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiver, unwrapSendInfo?.chainId])

  // The minimum unwrap amount only comes with a quote, so reserve one as soon as
  // the destination is set. handleSend still refreshes it before funding.
  useEffect(() => {
    if (!needsQuote || !unwrapSendInfo) return
    const { chainId, ticker, receiver: destination } = unwrapSendInfo
    let active = true
    setQuoteRequest('loading')
    createUnwrapQuote({ chain: chainId, ticker, receiver: destination })
      .then((created) => {
        if (!active) return
        setQuoteRequest('idle')
        setUnwrapSendInfo((prev) =>
          prev?.receiver === destination && !prev.fundingId && !prev.txid ? { ...prev, quote: created } : prev,
        )
      })
      .catch((err) => {
        if (!active) return
        consoleError(err, 'error creating unwrap quote')
        setQuoteRequest('failed')
        setError(extractError(err))
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsQuote, receiverSet, unwrapSendInfo?.chainId, unwrapSendInfo?.ticker, setUnwrapSendInfo])

  // Pause polling during funding so an older response cannot race the send.
  useEffect(() => {
    if (!quote || isTerminalWrapStatus(quote.status) || sending) return
    let active = true
    let polling = false
    const interval = setInterval(async () => {
      if (polling) return
      polling = true
      try {
        const updated = await getWrapQuote(quote.id)
        if (!active) return
        setUnwrapSendInfo((prev) => (prev?.quote?.id === updated.id ? { ...prev, quote: updated } : prev))
      } catch (err) {
        consoleError(err, 'error polling unwrap quote')
      } finally {
        polling = false
      }
    }, POLL_INTERVAL)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [quote?.id, quote?.status, sending, setUnwrapSendInfo])

  useEffect(() => {
    if (quote?.status !== 'completed' || notifiedQuote.current === quote.id) return
    notifiedQuote.current = quote.id
    notifyResult(true, t('common.notifications.unwrapService.sent'))
  }, [quote?.id, quote?.status, notifyResult, t])

  if (!unwrapSendInfo || !chain || !assetConfig) return <Loading text={t('common.general.loading')} />

  const handleAmountChange = (value: bigint) => {
    setError('')
    setUnwrapSendInfo({ ...unwrapSendInfo, amount: value })
  }

  const handleSend = async () => {
    if (sendingRef.current || sending || depositStarted) return
    if (!svcWallet) return setError(t('errors.send.wallet.notReady'))
    if (!receiverSet) return setError(t('errors.send.chain.invalidAddress', { chain: chain.name }))
    if (!assetId) return setError(t('errors.general.missingAsset'))
    if (amount <= BigInt(0)) return setError(t('errors.general.missingAmount'))
    if (amount > availableBalance) return setError(t('errors.funds.insufficient'))
    if (awaitingQuote) return

    sendingRef.current = true
    const fundingId = crypto.randomUUID()
    setUnwrapSendInfo({ ...unwrapSendInfo, fundingId })
    // The request may finish after navigation. Update only its own flow, and
    // keep the in-flight marker in context so returning cannot submit it twice.
    const updateFunding = (updates: Partial<UnwrapSendInfo>) =>
      setUnwrapSendInfo((prev) => (prev?.fundingId === fundingId ? { ...prev, ...updates } : prev))
    setError('')
    try {
      // Refresh the quote reserved on the amount step. On retry, check whether the
      // previous deposit was already observed before allowing another send.
      let currentQuote = quote ? await getWrapQuote(quote.id) : undefined
      if (
        !currentQuote ||
        (!currentQuote.deposit_tx_hash &&
          (currentQuote.status === 'expired' ||
            (currentQuote.status === 'pending' && currentQuote.expiry <= Date.now())))
      ) {
        currentQuote = await createUnwrapQuote({
          chain: unwrapSendInfo.chainId,
          ticker: unwrapSendInfo.ticker,
          receiver: unwrapSendInfo.receiver,
        })
      }
      const fundingQuote = currentQuote
      updateFunding({ quote: fundingQuote })
      if (fundingQuote.status !== 'pending' || fundingQuote.deposit_tx_hash) return
      if (fundingQuote.expiry <= Date.now()) throw new Error(t('common.notifications.unwrapService.expired'))
      const fundingMinAmount = quoteBaseUnits(fundingQuote.min_amount)
      if (amount < fundingMinAmount) {
        return setError(
          t('errors.send.unwrap.belowMinimum', {
            amount: prettyMinAmount(fundingMinAmount, precision),
            ticker: unwrapSendInfo.ticker,
          }),
        )
      }

      // The bridge derives the payout from the deposit, not an amount in the
      // quote request. Keep the wallet transfer in bigint base units throughout.
      const fundingTxid = await sendAssets(svcWallet, fundingQuote.treasury, [{ assetId, amount }])
      if (!fundingTxid) throw new Error(t('errors.send.general.errorSend'))
      updateFunding({ amount, txid: fundingTxid })
      saveTransactionActivityMetadata(fundingTxid, { destination: unwrapSendInfo.receiver })
    } catch (err) {
      consoleError(err, 'error sending unwrap deposit')
      setError(extractError(err))
      notifyResult(false, t('common.notifications.bank.failedTransaction'))
    } finally {
      sendingRef.current = false
      updateFunding({ fundingId: undefined })
    }
  }

  if (quote?.status === 'completed') {
    const payout = prettyQuoteAmount(quote.payout_amount, assetConfig.precision)
    return (
      <>
        <Header text={t('common.general.success')} />
        <Content>
          <Success
            headline={t('common.notifications.unwrapService.completedHeadline')}
            text={
              payout
                ? t('common.notifications.unwrapService.sendInfo', {
                    value: payout,
                    ticker: unwrapSendInfo.ticker,
                    name: chain.name,
                  })
                : t('common.notifications.unwrapService.sent')
            }
          />
        </Content>
        <ButtonsOnBottom>
          <Button label={t('common.general.done')} onClick={() => navigate(Pages.Wallet)} />
        </ButtonsOnBottom>
      </>
    )
  }

  if (scan) {
    return (
      <Scanner
        close={() => setScan(false)}
        label={t('common.notifications.unwrapService.destination', { name: chain.name })}
        onData={(data) => {
          setReceiver(data)
          setScan(false)
        }}
        onError={setError}
      />
    )
  }

  const insufficientFunds = amount > availableBalance
  const minAmount = quoteBaseUnits(quote?.min_amount)
  const belowMinimum = amount > BigInt(0) && amount < minAmount
  const locked = sending || depositStarted

  const handleNetworkSelect = (choice: string) => {
    if (choice === unwrapSendInfo.chainId) return
    if (choice === TRANSFER_METHOD.ark || choice === TRANSFER_METHOD.bank) {
      leaveForNetwork(choice, assetSymbol, receiver)
      return
    }
    // Another native chain: same screen, new destination chain
    const option = requireAssetChainOption(assetSymbol, choice as SourceChainId, 'unwrap')
    const destination = receiver.trim()
    const keep = option.chain.isValidAddress(destination)
    if (!keep) setReceiver('')
    setUnwrapSendInfo({
      ...unwrapSendInfo,
      chainId: option.chain.id,
      ticker: option.ticker,
      receiver: keep ? destination : '',
      quote: undefined,
    })
  }

  // Any other asset is picked on the send form
  const handleAssetSelect = (symbol: string) => {
    if (symbol === assetSymbol) return
    const assetIdFor = getWrappedAssetId(symbol)
    setSendInfo((prev) => ({
      ...prev,
      assets: symbol === 'BTC' || !assetIdFor ? undefined : [{ assetId: assetIdFor, amount: BigInt(0) }],
      method: symbol === 'BTC' ? undefined : TRANSFER_METHOD.ark,
      satoshis: 0,
    }))
    navigate(Pages.SendForm)
  }

  const assetOptions: SendOption[] = ASSET_LIST.filter((asset) => !asset.comingSoon).map((asset) => ({
    id: asset.symbol,
    label: `${asset.name} ${getDisplayTicker(asset.symbol)}`,
    icon: <AssetIcon symbol={asset.symbol} size={40} />,
  }))

  const infoLines: SendInfoLine[] = [
    depositStarted && quote
      ? {
          icon: 'info',
          text: t(
            quote.status === 'pending' ? 'common.notifications.unwrapService.confirming' : statusLabel(quote.status),
          ),
        }
      : { icon: 'info', text: t('common.notifications.send.feesDeduction') },
    ...(!depositStarted && minAmount > BigInt(0)
      ? [
          {
            icon: 'info' as const,
            text: t('common.notifications.unwrapService.minAmount', {
              amount: prettyMinAmount(minAmount, precision),
              ticker: unwrapSendInfo.ticker,
            }),
          },
        ]
      : []),
    {
      icon: 'fees',
      text: quote?.fee_amount
        ? t('common.notifications.wrapService.serviceFee', {
            rate: SERVICE_FEE_PERCENT,
            amount: prettyQuoteAmount(quote.fee_amount, assetConfig.precision),
            ticker: unwrapSendInfo.ticker,
          })
        : t('common.notifications.wrapService.feeRate', { rate: SERVICE_FEE_PERCENT }),
    },
    ...(quote?.network_fee_amount
      ? [
          {
            icon: 'fees' as const,
            text: t('common.notifications.unwrapService.networkFee', {
              amount: prettyAssetAmount(quoteBaseUnits(quote.network_fee_amount), assetConfig.precision),
              ticker: unwrapSendInfo.ticker,
            }),
          },
        ]
      : []),
    ...(quote?.payout_amount
      ? [
          {
            icon: 'info' as const,
            text: t('common.notifications.unwrapService.payout', {
              amount: prettyQuoteAmount(quote.payout_amount, assetConfig.precision),
              ticker: unwrapSendInfo.ticker,
            }),
          },
        ]
      : []),
  ]

  const sendDisabled =
    sending ||
    awaitingQuote ||
    !svcWallet ||
    !assetId ||
    !receiverSet ||
    amount <= BigInt(0) ||
    insufficientFunds ||
    belowMinimum

  return (
    <>
      <Header text='' back={sending ? false : goBack} />
      <Content>
        <Padded>
          <div className='v2-stack v2-stack--centered'>
            <ErrorMessage error={Boolean(error)} text={error} />

            <InlineAmountInput
              variant='v2'
              ariaLabel={t('common.general.amount')}
              value={Number(amount)}
              onChange={(value) => handleAmountChange(BigInt(value))}
              onAssetAmountChange={handleAmountChange}
              asset={assetConfig.symbol as AssetSymbol}
              ticker={unwrapSendInfo.ticker}
              precision={precision}
              displayValue={centsToUnits(amount, precision)}
              disabled={locked}
            />

            <div className='v2-stack v2-stack--centered v2-stack--loose'>
              <AssetPill
                symbol={assetConfig.symbol}
                label={`${assetConfig.name} - ${prettyAssetAmount(availableBalance, precision)} ${unwrapSendInfo.ticker}`}
                onClick={locked ? undefined : () => setAssetSheetOpen(true)}
              />

              <div className='v2-stack'>
                <NetworkField
                  label={networkLabelFor(unwrapSendInfo.chainId)}
                  icon={<NetworkLogo logo={networkLogoFor(unwrapSendInfo.chainId)} />}
                  onClick={locked ? undefined : () => setNetworkSheetOpen(true)}
                />

                <AddressField
                  name='unwrap-address'
                  value={locked ? (unwrapSendInfo.receiver ?? receiver) : receiver}
                  placeholder={chain.addressPlaceholder}
                  onChange={setReceiver}
                  onScan={() => setScan(true)}
                  disabled={locked}
                />

                <SendInfoBox lines={infoLines} />
              </div>
            </div>
          </div>
        </Padded>
      </Content>
      <ButtonsOnBottom>
        {depositStarted ? (
          <Button label={t('common.general.done')} onClick={() => navigate(Pages.Wallet)} secondary />
        ) : (
          <div className='v2-stack'>
            <Button
              label={t(
                sending
                  ? 'common.general.sendAsset'
                  : insufficientFunds
                    ? 'errors.funds.insufficient'
                    : belowMinimum
                      ? 'common.notifications.unwrapService.belowMinimum'
                      : 'common.confirmSend',
              )}
              onClick={handleSend}
              icon={<ConfirmIcon disabled={sendDisabled} />}
              disabled={sendDisabled}
              {...CONFIRM_BUTTON_PROPS}
            />
            {availableBalance > BigInt(0) ? (
              <AmountShortcuts
                disabled={sending}
                onPick={(percent) => handleAmountChange((availableBalance * BigInt(percent)) / BigInt(100))}
              />
            ) : null}
          </div>
        )}
      </ButtonsOnBottom>
      <OptionSheet
        isOpen={assetSheetOpen}
        onClose={() => setAssetSheetOpen(false)}
        onSelect={handleAssetSelect}
        options={assetOptions}
        selected={assetSymbol}
        title={t('components.assetNet.selectAsset')}
        searchable
      />
      <OptionSheet
        isOpen={networkSheetOpen}
        onClose={() => setNetworkSheetOpen(false)}
        onSelect={handleNetworkSelect}
        options={networkOptions}
        selected={unwrapSendInfo.chainId}
        title={t('components.send.selectNetwork')}
      />
    </>
  )
}
