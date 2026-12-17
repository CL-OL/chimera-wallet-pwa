/**
 * Bank Receive (Deposit) Screen
 *
 * Allows users to deposit fiat currency via bank transfer to receive crypto.
 * Shows the bank details (SEPA or SWIFT — whichever ramp-system returns for
 * the chosen currency) where the user should send their fiat.
 */

import { useContext, useEffect, useState } from 'react'
import Content from '../../../components/Content'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import Button from '../../../components/Button'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import ErrorMessage from '../../../components/Error'
import InlineAmountInput from '../../../components/InlineAmountInput'
import BankTransferValidationMessages from '../../../components/BankTransferValidation'
import AssetIcon from '../../../icons/AssetIcon'
import {
  ASSETS,
  getAssetSymbolByAssetId,
  getBankTransferAssetList,
  getDisplayTicker,
  getWrappedAssetId,
  requireAssetConfig,
  type AssetSymbol,
} from '../../../lib/assets'
import { TRANSFER_METHOD, TERMS_AND_CONDITIONS } from '../../../lib/transferMethods'
import { prettyNumber } from '../../../lib/format'
import TransactionsIcon from '../../../icons/Transactions'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { FlowContext } from '../../../providers/flow'
import { WalletContext } from '../../../providers/wallet'
import { TxResultContext } from '../../../providers/txResult'
import { createBankDeposit, type BankOrder, type BankDetails } from '../../../providers/bankTransfer'
import { getReceivingAddresses } from '../../../lib/asp'
import { addOrderToHistory } from '../../../lib/bankOrderHistory'
import { useBankTransferValidation } from '../../../hooks/useBankTransferValidation'
import {
  getBankTransferConfigSync,
  getSupportedReceiveCurrencies,
  preferredBankCurrency,
  type BankCurrency,
} from '../../../lib/bankTransferConfig'
import { getUserEmailForBankTransfer } from '../../../lib/kyc'
import { ConfigContext } from '../../../providers/config'
import { useTranslation } from 'react-i18next'
import {
  ConfirmIcon,
  CurrencyLogo,
  NetworkLogo,
  OptionSheet,
  SendInfoBox,
  SendSummary,
  StepLabel,
  CONFIRM_BUTTON_PROPS,
  networkLogoFor,
  useTermsLines,
} from '../Send/ui'
import { CopyField, SelectorField, receiveAssetOptions, useLeaveForReceiveNetwork, useReceiveNetworks } from './ui'

export default function BankReceive() {
  const { navigate, goBack } = useContext(NavigationContext)
  const { bankRecvInfo, setBankRecvInfo, recvInfo, setRecvInfo, setCurrentBankOrderType } = useContext(FlowContext)
  const { svcWallet } = useContext(WalletContext)
  const { notifyResult } = useContext(TxResultContext)
  const { config } = useContext(ConfigContext)

  const { t } = useTranslation()

  // Asset and network state (matching ReceiveAmount layout). Starts on the
  // asset the user came here with, if it can be bought by bank transfer.
  const depositAssets = getBankTransferAssetList('buy')
  const [selectedAsset, setSelectedAsset] = useState<AssetSymbol>(() => {
    const fromFlow = recvInfo.assetId ? getAssetSymbolByAssetId(recvInfo.assetId) : undefined
    return fromFlow && depositAssets.some((asset) => asset.symbol === fromFlow) ? fromFlow : 'BTC'
  })
  const [assetSheetOpen, setAssetSheetOpen] = useState(false)
  const [networkSheetOpen, setNetworkSheetOpen] = useState(false)
  const [currencySheetOpen, setCurrencySheetOpen] = useState(false)
  const assetSymbol = requireAssetConfig(selectedAsset).symbol
  const { options: networkOptions, labelFor: networkLabelFor } = useReceiveNetworks(assetSymbol)
  const leaveForNetwork = useLeaveForReceiveNetwork()
  const termsLines = useTermsLines(TERMS_AND_CONDITIONS.receive.bank)

  // Form state
  // Start in the wallet's display currency when it can be deposited; a
  // previous order in this session keeps its own currency.
  const [currency, setCurrency] = useState<BankCurrency>(
    bankRecvInfo.order ? bankRecvInfo.currency : preferredBankCurrency(getSupportedReceiveCurrencies(), config.fiat),
  )
  const [amount, setAmount] = useState<number>(bankRecvInfo.amount || 0)

  // API state
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [order, setOrder] = useState<BankOrder | null>(bankRecvInfo.order ?? null)
  const [bankDetails, setBankDetails] = useState<BankDetails | null>(bankRecvInfo.bankDetails ?? null)
  const [arkAddress, setArkAddress] = useState<string>('')

  // Validation — ramp-system doesn't offer a sepa/swift choice for deposits
  // (it returns one bank account per currency), so circuit is fixed to sepa
  // purely for the validation hook's threshold/currency checks.
  const numAmount = amount
  const validation = useBankTransferValidation({ amount: numAmount, currency, circuit: 'sepa' })

  const handleOrderHistory = () => {
    navigate(Pages.BankOrderHistory)
  }

  // Load ark address on mount
  useEffect(() => {
    const loadAddress = async () => {
      if (svcWallet) {
        try {
          const addresses = await getReceivingAddresses(svcWallet)
          setArkAddress(addresses.offchainAddr)
        } catch (err) {
          console.error('Failed to load Arkade address:', err)
        }
      }
    }
    loadAddress()
  }, [svcWallet])

  // Kept in the receive flow too, so switching to another network from here
  // carries on with the same asset.
  const handleAssetSelect = (symbol: AssetSymbol) => {
    setSelectedAsset(symbol)
    setRecvInfo((prev) => ({ ...prev, assetId: symbol === ASSETS.BTC.symbol ? undefined : getWrappedAssetId(symbol) }))
  }

  const handleCreateDeposit = async () => {
    if (!validation.canProceed) {
      if (!validation.kycVerified && validation.kycRequired) {
        navigate(Pages.SettingsKYC)
        return
      }
      return
    }

    if (!arkAddress) {
      setError(t('errors.receive.general.destination'))
      return
    }

    try {
      setLoading(true)
      setError('')

      const response = await createBankDeposit({
        email: getUserEmailForBankTransfer(),
        asset: requireAssetConfig(selectedAsset).symbol,
        fiatCurrency: currency,
        fiatAmount: numAmount,
        destinationCryptoAddress: arkAddress,
      })

      setOrder(response.order)
      setBankDetails(response.bankDetails)
      setBankRecvInfo({
        currency,
        circuit: 'sepa',
        amount: numAmount,
        order: response.order,
        bankDetails: response.bankDetails,
      })
      // Track this as the current order and add to history
      setCurrentBankOrderType('receive')
      addOrderToHistory(response.order, 'receive')
      // Success popup; the screen then shows the bank transfer details (no redirect)
      notifyResult(true, 'Deposit order created')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create deposit order'
      if (/kyc/i.test(message)) {
        setError(message)
        navigate(Pages.SettingsKYC)
        return
      }
      setError(message)
      notifyResult(false, 'Failed to create order')
    } finally {
      setLoading(false)
    }
  }

  const handleComplete = () => {
    navigate(Pages.Wallet)
  }

  const handleViewStatus = () => {
    if (order) {
      setCurrentBankOrderType('receive')
      setBankRecvInfo({ ...bankRecvInfo, order })
      navigate(Pages.BankOrderStatus)
    }
  }

  const bankConfig = getBankTransferConfigSync()
  const currencies = getSupportedReceiveCurrencies()
  const summary = `${t('common.general.send')} ${prettyNumber(numAmount, 2)} ${currency}`

  const handleNetworkSelect = (choice: string) => {
    if (choice === TRANSFER_METHOD.bank) return
    leaveForNetwork(choice as Parameters<typeof leaveForNetwork>[0], assetSymbol, arkAddress)
  }

  // Step 2 shows the order, so what it was created with can't change anymore
  const locked = Boolean(order && bankDetails)
  const circuit = bankDetails?.payment_type === 'swift' ? 'swift' : 'sepa'
  const currencyLabel = locked
    ? `${bankConfig.currencyLabels[currency]} · ${bankConfig.circuitLabels[circuit]}`
    : bankConfig.currencyLabels[currency]
  const canContinue = validation.canProceed && !loading
  // What the deposit credits, named in the transfer instructions
  const orderAsset = order?.asset || selectedAsset
  const creditedAsset = orderAsset.toUpperCase() === ASSETS.BTC.symbol ? ASSETS.BTC.name : getDisplayTicker(orderAsset)

  return (
    <>
      <Header
        text=''
        back={goBack}
        auxIcon={<TransactionsIcon />}
        auxFunc={handleOrderHistory}
        auxAriaLabel={t('common.notifications.receive.bank.orderHistory')}
      />
      <Content>
        <Padded>
          <div className='v2-stack'>
            <ErrorMessage error={Boolean(error)} text={error} />

            <InlineAmountInput
              value={amount}
              onChange={setAmount}
              asset={selectedAsset}
              bankCurrency={currency}
              disabled={locked}
              variant='v2'
            />

            <div className='v2-stack v2-stack--form'>
              <SelectorField
                caption={t('common.general.receive')}
                label={requireAssetConfig(selectedAsset).name}
                icon={<AssetIcon symbol={selectedAsset} size={40} />}
                onClick={locked ? undefined : () => setAssetSheetOpen(true)}
              />
              <SelectorField
                caption={t('common.general.network')}
                label={networkLabelFor(TRANSFER_METHOD.bank)}
                icon={<NetworkLogo logo={networkLogoFor(TRANSFER_METHOD.bank)} />}
                onClick={locked ? undefined : () => setNetworkSheetOpen(true)}
              />

              <StepLabel text={t('components.send.step', { current: locked ? 2 : 1, total: 2 })} />

              <SelectorField
                mutedChevron
                label={currencyLabel}
                icon={<CurrencyLogo currency={currency} />}
                onClick={!locked && currencies.length > 1 ? () => setCurrencySheetOpen(true) : undefined}
              />
              <SendSummary text={summary} />

              {order && bankDetails ? (
                <>
                  <CopyField label={t('components.bankDet.iban')} value={bankDetails.iban ?? ''} copyable />
                  <CopyField label={t('components.bankDet.bicSwift')} value={bankDetails.bic ?? ''} copyable />
                  <CopyField label={t('components.bankDet.benef')} value={bankDetails.beneficiary ?? ''} />
                  <CopyField label={t('components.bankDet.name')} value={bankDetails.bank_name ?? ''} />
                  <CopyField
                    label={t('components.bankDet.refCodeLabel')}
                    value={bankDetails.transfer_code}
                    badge={t('components.bankDet.req')}
                    copyable
                  />
                  <SendInfoBox
                    lines={[
                      { icon: 'info', text: t('components.bankDet.mustIncl') },
                      {
                        icon: 'info',
                        text: t('common.notifications.receive.bank.transferDetails', {
                          amount: prettyNumber(numAmount, 2),
                          currency,
                          asset: creditedAsset,
                        }),
                      },
                    ]}
                  />
                </>
              ) : (
                <>
                  <SendInfoBox lines={termsLines} />
                  <BankTransferValidationMessages validation={validation} />
                </>
              )}
            </div>
          </div>
        </Padded>
      </Content>
      <ButtonsOnBottom>
        {order && bankDetails ? (
          <>
            <Button
              label={t('common.notifications.receive.bank.madeTransfer')}
              onClick={handleComplete}
              icon={<ConfirmIcon disabled={false} name='chevron-right' />}
              {...CONFIRM_BUTTON_PROPS}
            />
            <Button label={t('common.notifications.receive.bank.orderStatus')} onClick={handleViewStatus} secondary />
          </>
        ) : (
          <Button
            label={loading ? t('common.notifications.bank.creatingOrder') : t('common.general.continue')}
            onClick={handleCreateDeposit}
            icon={<ConfirmIcon disabled={!canContinue} name='chevron-right' />}
            disabled={!canContinue}
            loading={loading}
            {...CONFIRM_BUTTON_PROPS}
          />
        )}
      </ButtonsOnBottom>
      <OptionSheet
        isOpen={assetSheetOpen}
        onClose={() => setAssetSheetOpen(false)}
        onSelect={(id) => handleAssetSelect(id as AssetSymbol)}
        options={receiveAssetOptions(depositAssets)}
        selected={selectedAsset}
        title={t('components.assetNet.selectAsset')}
      />
      <OptionSheet
        isOpen={networkSheetOpen}
        onClose={() => setNetworkSheetOpen(false)}
        onSelect={handleNetworkSelect}
        options={networkOptions}
        selected={TRANSFER_METHOD.bank}
        title={t('components.receive.selectNetwork')}
      />
      <OptionSheet
        isOpen={currencySheetOpen}
        onClose={() => setCurrencySheetOpen(false)}
        onSelect={(id) => setCurrency(id as BankCurrency)}
        options={currencies.map((cur) => ({
          id: cur,
          label: bankConfig.currencyLabels[cur],
          icon: <CurrencyLogo currency={cur} />,
        }))}
        selected={currency}
        title={t('components.bankDet.selCurr')}
      />
    </>
  )
}
