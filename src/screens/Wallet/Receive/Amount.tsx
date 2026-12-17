import { useContext, useEffect, useRef, useState } from 'react'
import Button from '../../../components/Button'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import { FlowContext } from '../../../providers/flow'
import Padded from '../../../components/Padded'
import ErrorMessage from '../../../components/Error'
import { getReceivingAddresses } from '../../../lib/asp'
import { extractError } from '../../../lib/error'
import Header from '../../../components/Header'
import Content from '../../../components/Content'
import { WalletContext } from '../../../providers/wallet'
import { callFaucet, pingFaucet } from '../../../lib/faucet'
import Loading from '../../../components/Loading'
import { prettyAmount } from '../../../lib/format'
import Success from '../../../components/Success'
import { consoleError } from '../../../lib/logs'
import { AspContext } from '../../../providers/asp'
import { LimitsContext } from '../../../providers/limits'
import { useShare } from '../../../hooks/useShare'
import { NotificationsContext } from '../../../providers/notifications'
import { LnReceiveContext } from '../../../providers/lnReceive'
import WarningBox from '../../../components/Warning'
import {
  ASSETS,
  getAssetSymbolByAssetId,
  getWrappedAssetId,
  requireAssetConfig,
  type AssetSymbol,
} from '../../../lib/assets'
import InlineAmountInput from '../../../components/InlineAmountInput'
import { TERMS_AND_CONDITIONS, TRANSFER_METHOD } from '../../../lib/transferMethods'
import { useIncomingPayments } from '../../../hooks/useIncomingPayments'
import AssetIcon from '../../../icons/AssetIcon'
import { NetworkLogo, OptionSheet, SendInfoBox, networkLogoFor, useTermsLines, type SendInfoLine } from '../Send/ui'
import { DepositCard, SelectorField, receiveAssetOptions, useLeaveForReceiveNetwork, useReceiveNetworks } from './ui'
import { useTranslation } from 'react-i18next'

export default function ReceiveAmount() {
  const { aspInfo } = useContext(AspContext)
  const { recvInfo, setRecvInfo } = useContext(FlowContext)
  const { notifyPaymentReceived } = useContext(NotificationsContext)
  const { validUtxoTx, validVtxoTx, utxoTxsAllowed, vtxoTxsAllowed } = useContext(LimitsContext)
  const { balance, svcWallet } = useContext(WalletContext)
  const { requestReceive } = useContext(LnReceiveContext)

  const [error, setError] = useState('')
  const [fauceting, setFauceting] = useState(false)
  const [faucetSuccess, setFaucetSuccess] = useState(false)
  const [faucetAvailable, setFaucetAvailable] = useState(false)
  const [satoshis, setSatoshis] = useState(0) // Amount for Lightning, 0 for flexible QR codes on other networks
  const { canShare, share } = useShare()
  const [invoice, setInvoice] = useState(recvInfo.invoice ?? '')
  const [qrValue, setQrValue] = useState('')
  const [showQrCode, setShowQrCode] = useState(false)
  const [lnReceiveError, setLnReceiveError] = useState('')
  const { t } = useTranslation()
  const [assetSheetOpen, setAssetSheetOpen] = useState(false)
  const [networkSheetOpen, setNetworkSheetOpen] = useState(false)

  // Asset and network can be changed, initialized from wallet flow or defaults
  const [selectedAsset, setSelectedAsset] = useState<AssetSymbol>(
    () => (recvInfo.assetId ? getAssetSymbolByAssetId(recvInfo.assetId) : undefined) ?? 'BTC',
  )
  const selectedMethod = recvInfo.method ?? TRANSFER_METHOD.bitcoin

  // Wrapped assets arrive over Arkade (or bridge in through their own chain,
  // which is a separate screen), so picking one moves a Bitcoin or Lightning
  // receive onto Arkade. The Arkade address is shared by every asset, so it
  // stays put.
  const handleAssetSelect = (symbol: AssetSymbol) => {
    setSelectedAsset(symbol)
    if (symbol === ASSETS.BTC.symbol) {
      setRecvInfo((prev) => ({ ...prev, assetId: undefined }))
      return
    }
    const assetId = getWrappedAssetId(symbol)
    const leavesBitcoinRails =
      selectedMethod === TRANSFER_METHOD.bitcoin || selectedMethod === TRANSFER_METHOD.lightning
    if (leavesBitcoinRails) {
      setInvoice('')
      setSatoshis(0)
    }
    setRecvInfo((prev) => ({
      ...prev,
      assetId,
      ...(leavesBitcoinRails ? { method: TRANSFER_METHOD.ark, invoice: undefined, pendingLnReceive: undefined } : {}),
    }))
  }

  useEffect(() => {
    setError(aspInfo.unreachable ? t('errors.send.arkade.server') : '')
  }, [aspInfo.unreachable])

  useEffect(() => {
    pingFaucet(aspInfo)
      .then(setFaucetAvailable)
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!svcWallet) return
    getReceivingAddresses(svcWallet)
      .then(({ offchainAddr, boardingAddr }) => {
        if (!offchainAddr) throw t('errors.receive.general.offChain')
        if (!boardingAddr) throw t('errors.receive.general.boarding')
        setRecvInfo({
          ...recvInfo,
          boardingAddr,
          offchainAddr,
          method: recvInfo.method ?? TRANSFER_METHOD.bitcoin,
        })
      })
      .catch((err) => {
        const error = extractError(err)
        consoleError(error, 'error getting addresses')
        setError(error)
      })
  }, [svcWallet])

  const assetSymbol = requireAssetConfig(selectedAsset).symbol
  const { options: networkOptions, labelFor: networkLabelFor } = useReceiveNetworks(assetSymbol)
  const leaveForNetwork = useLeaveForReceiveNetwork()
  const termsLines = useTermsLines(TERMS_AND_CONDITIONS.receive[selectedMethod] ?? [])

  if (!svcWallet) return <Loading text={t('common.general.loading')} />

  const handleFaucet = async () => {
    try {
      if (!satoshis) throw t('errors.receive.general.amount')
      setFauceting(true)
      const ok = await callFaucet(recvInfo.offchainAddr, satoshis, aspInfo)
      if (!ok) throw t('errors.receive.general.faucetFail')
      setFauceting(false)
      setFaucetSuccess(true)
    } catch (err) {
      consoleError(err, 'error fauceting')
      setError(extractError(err))
      setFauceting(false)
    }
  }

  // manage all possible receive methods
  const { boardingAddr, offchainAddr } = recvInfo
  const isLightningMethod = selectedMethod === TRANSFER_METHOD.lightning
  const allowUtxo = validUtxoTx(satoshis) && utxoTxsAllowed()
  const allowVtxo = validVtxoTx(satoshis) && vtxoTxsAllowed()

  const address = selectedMethod === TRANSFER_METHOD.bitcoin ? (allowUtxo ? boardingAddr : '') : ''
  const arkAddress = selectedMethod === TRANSFER_METHOD.ark ? (allowVtxo ? offchainAddr : '') : ''
  // Bounds now come from the solver's own rendezvous (checked inside the
  // negotiation below), not from the old Boltz submarine-swap limits — so
  // Lightning is always attempted, and out-of-bounds/no-solver surfaces as
  // lnReceiveError instead of pre-emptively hiding the method.
  const useLightning = isLightningMethod
  const noPaymentMethods = !address && !arkAddress && !useLightning
  const showFaucetButton = balance === 0 && faucetAvailable
  const pendingLnReceive = recvInfo.pendingLnReceive
  const lightningFee =
    pendingLnReceive && pendingLnReceive.payAmount > satoshis ? pendingLnReceive.payAmount - satoshis : 0
  const showLightningFees = isLightningMethod && lightningFee > 0

  // For Lightning, require amount before showing QR code
  const needsAmountInput = isLightningMethod && !satoshis

  const shareContent = { title: t('common.general.receive'), text: invoice || arkAddress || address }

  // set the QR code value to the plain address the first time
  useEffect(() => {
    setQrValue(invoice || arkAddress || address)
    if (invoice) setShowQrCode(true)
  }, [invoice, address, arkAddress, satoshis])

  // Invalidate any existing invoice when the user edits the Lightning amount,
  // so the swap-creation effect below regenerates at the new amount instead of
  // leaving a stale invoice pinned at whatever amount won the first race.
  const isFirstSatoshisRender = useRef(true)
  useEffect(() => {
    if (isFirstSatoshisRender.current) {
      isFirstSatoshisRender.current = false
      return
    }
    if (!isLightningMethod) return
    setInvoice('')
    setShowQrCode(false)
    setLnReceiveError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [satoshis])

  useEffect(() => {
    if (invoice) {
      setShowQrCode(true)
      return
    }

    if (!(useLightning && svcWallet && satoshis > 0)) {
      setShowQrCode(true)
      return
    }

    // Debounce: wait until the user stops typing before hitting the solver.
    // Without this, each keystroke (1 -> 10 -> 100 -> 10_000 -> 100_000) fires
    // a parallel negotiation; the first one to reply wins and the real amount
    // is never requested.
    //
    // `requestReceive` persists the swap with `RfqSwapManager` before
    // returning it, so once this resolves the claim is already the manager's
    // job — it drives it to completion on its own timer, independent of this
    // screen's lifetime. The payment lands at the wallet's own address, so
    // the VTXO listener below is what reports success.
    let cancelled = false
    const handle = setTimeout(() => {
      setLnReceiveError('')
      requestReceive(satoshis)
        .then((pending) => {
          if (cancelled) return
          setRecvInfo({ ...recvInfo, invoice: pending.invoice, pendingLnReceive: pending })
          setInvoice(pending.invoice)
        })
        .catch((error) => {
          if (cancelled) return
          setShowQrCode(true)
          const message = extractError(error)
          consoleError(message, 'error negotiating lightning receive')
          setLnReceiveError(message)
        })
    }, 700)

    return () => {
      cancelled = true
      clearTimeout(handle)
    }
  }, [satoshis, invoice, useLightning, svcWallet, requestReceive])

  useIncomingPayments(svcWallet, ({ sats }) => {
    if (!sats) return
    setRecvInfo({ ...recvInfo, satoshis: sats })
    notifyPaymentReceived(sats)
  })

  if (fauceting) {
    return (
      <>
        <Header text={t('common.general.fauceting')} />
        <Content>
          <Loading text={t('common.notifications.receive.fauceting')} />
        </Content>
      </>
    )
  }

  if (faucetSuccess) {
    const displayAmount = prettyAmount(satoshis ?? 0)
    return (
      <>
        <Header text={t('common.general.success')} />
        <Content>
          <Success
            headline={t('common.notifications.receive.faucetComplete')}
            text={t('common.notifications.receive.faucetReceived', { amount: displayAmount })}
          />
        </Content>
      </>
    )
  }

  const handleNetworkSelect = (choice: string) => {
    if (choice === selectedMethod) return
    if (choice === TRANSFER_METHOD.bank || !(Object.values(TRANSFER_METHOD) as string[]).includes(choice)) {
      leaveForNetwork(choice as Parameters<typeof leaveForNetwork>[0], assetSymbol, recvInfo.offchainAddr)
      return
    }
    setInvoice('')
    setShowQrCode(false)
    setRecvInfo({ ...recvInfo, method: choice as typeof selectedMethod, invoice: undefined })
  }

  const cardTitle =
    selectedMethod === TRANSFER_METHOD.lightning
      ? t('common.notifications.receive.lightning.lightningInvoice')
      : selectedMethod === TRANSFER_METHOD.ark
        ? t('common.notifications.receive.arkade.arkadeAddress')
        : t('common.notifications.receive.bitcoin.bitcoinAddress')

  const infoLines: SendInfoLine[] = [
    ...(needsAmountInput
      ? [{ icon: 'info' as const, text: t('common.notifications.receive.lightning.lightningNetworkRcv') }]
      : []),
    ...(invoice ? [{ icon: 'info' as const, text: t('common.notifications.receive.lightning.tabOpen') }] : []),
    ...termsLines,
    ...(showLightningFees
      ? [
          {
            icon: 'fees' as const,
            text: t('common.notifications.receive.lightning.lightningFees', { amount: prettyAmount(lightningFee) }),
          },
        ]
      : []),
  ]

  return (
    <>
      <Header text='' back />
      <Content>
        <Padded>
          <div className='v2-stack v2-stack--form'>
            <ErrorMessage error={Boolean(error)} text={error} />

            {/* Lightning invoices carry an amount */}
            {isLightningMethod ? (
              <InlineAmountInput value={satoshis} onChange={setSatoshis} asset={selectedAsset} variant='v2' />
            ) : null}

            <SelectorField
              caption={t('common.general.receive')}
              label={requireAssetConfig(selectedAsset).name}
              icon={<AssetIcon symbol={selectedAsset} size={40} />}
              onClick={() => setAssetSheetOpen(true)}
            />
            <SelectorField
              caption={t('common.general.network')}
              label={networkLabelFor(selectedMethod)}
              icon={<NetworkLogo logo={networkLogoFor(selectedMethod)} />}
              onClick={() => setNetworkSheetOpen(true)}
            />

            {noPaymentMethods ? (
              <SendInfoBox lines={[{ icon: 'info', text: t('common.notifications.receive.invalidAmount') }]} />
            ) : showQrCode ? (
              lnReceiveError && isLightningMethod && !invoice ? (
                <WarningBox text={lnReceiveError} />
              ) : (
                <DepositCard
                  title={cardTitle}
                  value={qrValue}
                  abbreviate={Boolean(invoice)}
                  onShare={canShare(shareContent) ? () => share(shareContent) : undefined}
                />
              )
            ) : (
              <Loading text={t('common.notifications.receive.lightning.generateQR')} />
            )}

            <SendInfoBox lines={infoLines} />
          </div>
        </Padded>
      </Content>
      {showFaucetButton ? (
        <ButtonsOnBottom>
          <Button disabled={!satoshis} label={t('common.general.faucet')} onClick={handleFaucet} secondary />
        </ButtonsOnBottom>
      ) : null}
      <OptionSheet
        isOpen={assetSheetOpen}
        onClose={() => setAssetSheetOpen(false)}
        onSelect={(id) => handleAssetSelect(id as AssetSymbol)}
        options={receiveAssetOptions()}
        selected={selectedAsset}
        title={t('components.assetNet.selectAsset')}
        searchable
      />
      <OptionSheet
        isOpen={networkSheetOpen}
        onClose={() => setNetworkSheetOpen(false)}
        onSelect={handleNetworkSelect}
        options={networkOptions}
        selected={selectedMethod}
        title={t('components.receive.selectNetwork')}
      />
    </>
  )
}
