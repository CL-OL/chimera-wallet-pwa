import { useContext, useEffect, useState } from 'react'
import Balance from '../../components/Balance'
import BalanceChart from '../../components/BalanceChart'
import ErrorMessage from '../../components/Error'
import TransactionsList from '../../components/TransactionsList'
import AssetList from '../../components/AssetList'
import AssetBalanceView from '../../components/AssetBalanceView'
import { WalletContext } from '../../providers/wallet'
import { AspContext } from '../../providers/asp'
import { ConfigContext } from '../../providers/config'
import { FiatContext } from '../../providers/fiat'
import { AssetPricesContext } from '../../providers/assetPrices'
import Padded from '../../components/Padded'
import Content from '../../components/Content'
import FlexCol from '../../components/FlexCol'
import Button from '../../components/Button'
import SendIcon from '../../icons/Send'
import ReceiveIcon from '../../icons/Receive'
import FlexRow from '../../components/FlexRow'
import { emptyRecvInfo, emptySendInfo, FlowContext, type RecvInfo, type SendInfo } from '../../providers/flow'
import { NavigationContext, Pages } from '../../providers/navigation'
import { NudgeContext } from '../../providers/nudge'
import { usePwaInstalled, canPromptInstall, promptPwaInstall } from '../../lib/pwa'
import { isIOS, getIOSBrowser } from '../../lib/browser'
import { InfoBox } from '../../components/AlertBox'
import { psaMessage } from '../../lib/constants'
import { AnnouncementContext } from '../../providers/announcements'
import { WalletStaggerContainer, WalletStaggerChild } from '../../components/WalletLoadIn'
import { fromSatoshis } from '../../lib/format'
import {
  ASSETS,
  ASSET_LIST,
  getDisplayTicker,
  getUnlistedHeldAssets,
  getWrappedAssetId,
  requireAssetConfig,
  wrappedAmountToNumber,
  type AssetSymbol,
} from '../../lib/assets'
import { assetSupportsWrap, requireAssetChainOption, type SourceChainId } from '../../lib/sourceChains'
import Header from '../../components/Header'
import TransactionsIcon from '../../icons/Transactions'
import { type AssetNetworkChoice } from '../../components/AssetNetworkSelector'
import { OptionSheet, useSendNetworks } from './Send/ui'
import { receiveAssetOptions, useReceiveNetworks } from './Receive/ui'
import { TRANSFER_METHOD, type TransferMethod } from '../../lib/transferMethods'
import StakingBanner from '../../components/StakingBanner'
import InstallBanner from '../../components/InstallBanner'
import BannerCarousel from '../../components/BannerCarousel'
import { useTranslation } from 'react-i18next'

export default function Wallet() {
  const { aspInfo } = useContext(AspContext)
  const { announcement } = useContext(AnnouncementContext)
  const { config, updateConfig } = useContext(ConfigContext)
  const { setRecvInfo, setSendInfo, setWrapRecvInfo, setUnwrapSendInfo, setAssetInfo } = useContext(FlowContext)
  const { isInitialLoad, navigate, navigationCount, screen } = useContext(NavigationContext)
  const { balance, dataReady, txs, assetBalances, assetMetadataCache, isAssetVerified } = useContext(WalletContext)
  const { toFiat } = useContext(FiatContext)
  const { getPriceData } = useContext(AssetPricesContext)
  const { nudge } = useContext(NudgeContext)

  const pwaInstalled = usePwaInstalled()
  const dismissed = (config?.dismissedBanners ?? []).includes('pwa-install')

  const { t } = useTranslation()

  const iosInstallDescription = (): string => {
    switch (getIOSBrowser()) {
      case 'safari':
        return t('networks.browser.safariShare')
      case 'chrome':
        return t('networks.browser.chromeShare')
      case 'firefox':
        return t('networks.browser.firefoxShare')
      case 'edge':
        return t('networks.browser.edgeShare')
      default:
        return t('networks.browser.defaultShare')
    }
  }

  const pwaDescription = isIOS() ? iosInstallDescription() : t('networks.browser.installDescr')

  const [showInstallBanner, setShowInstallBanner] = useState(Boolean(!dismissed && !pwaInstalled))
  const [showStakingBanner, setShowStakingBanner] = useState(!(config?.dismissedBanners ?? []).includes('staking'))
  const dismissBanner = (id: string) => {
    if (!config) return
    const dismissedBanners = [...(config.dismissedBanners ?? []), id]
    updateConfig({ ...config, dismissedBanners })
  }
  const dismissPwaBanner = () => {
    dismissBanner('pwa-install')
    setShowInstallBanner(false)
  }
  const dismissStakingBanner = () => {
    dismissBanner('staking')
    setShowStakingBanner(false)
  }

  const [error, setError] = useState(false)
  const [selectedAsset, setSelectedAsset] = useState<AssetSymbol | null>(null)
  const shouldStagger = isInitialLoad

  // Modal flow state
  const [flowMode, setFlowMode] = useState<'send' | 'receive' | null>(null)
  const [showAssetSelector, setShowAssetSelector] = useState(false)
  const [showNetworkSelector, setShowNetworkSelector] = useState(false)
  const [selectedFlowAsset, setSelectedFlowAsset] = useState<AssetSymbol>('BTC')
  const [selectedNetwork, setSelectedNetwork] = useState<TransferMethod | undefined>(undefined)

  useEffect(() => {
    setError(aspInfo.unreachable)
  }, [aspInfo.unreachable])

  // Reset to main wallet view when navigating to Pages.Wallet
  useEffect(() => {
    if (screen === Pages.Wallet) {
      setSelectedAsset(null)
    }
  }, [navigationCount, screen])

  const handleReceive = () => {
    setRecvInfo(emptyRecvInfo)
    setFlowMode('receive')

    // If on asset detail view, skip asset selection and go directly to network
    if (selectedAsset) {
      setSelectedFlowAsset(selectedAsset)
      setSelectedNetwork(undefined)
      setShowAssetSelector(false)
      setShowNetworkSelector(true)
    } else {
      setSelectedFlowAsset('BTC')
      setSelectedNetwork(undefined)
      setShowAssetSelector(true)
    }
  }

  const handleSend = () => {
    setSendInfo(emptySendInfo)
    setFlowMode('send')

    // If on asset detail view, skip asset selection and go directly to network
    if (selectedAsset) {
      setSelectedFlowAsset(selectedAsset)
      setSelectedNetwork(undefined)
      setShowAssetSelector(false)
      setShowNetworkSelector(true)
    } else {
      setSelectedFlowAsset('BTC')
      setSelectedNetwork(undefined)
      setShowAssetSelector(true)
    }
  }

  // The send and receive screens show whichever asset the flow carries and
  // fall back to BTC when it carries none. Navigating there without the asset
  // picked here (or the asset page the user came from) showed Bitcoin even
  // after choosing Tether, and people sent the wrong asset.
  const sendAssetSeed = (symbol: AssetSymbol): Pick<SendInfo, 'assets'> => {
    const assetId = symbol === ASSETS.BTC.symbol ? undefined : getWrappedAssetId(symbol)
    return { assets: assetId ? [{ assetId, amount: BigInt(0) }] : undefined }
  }
  const recvAssetSeed = (symbol: AssetSymbol): Pick<RecvInfo, 'assetId'> => ({
    assetId: symbol === ASSETS.BTC.symbol ? undefined : getWrappedAssetId(symbol),
  })

  const handleAssetSelected = (asset: AssetSymbol) => {
    setSelectedFlowAsset(asset)
    setShowAssetSelector(false)
    setShowNetworkSelector(true)
  }

  const handleNetworkSelected = (network: TransferMethod) => {
    setSelectedNetwork(network)
    setShowNetworkSelector(false)

    if (!flowMode) return

    // Update flow context and navigate based on mode and network
    if (flowMode === 'send') {
      setSendInfo({ ...emptySendInfo, ...sendAssetSeed(selectedFlowAsset), method: network })

      if (network === TRANSFER_METHOD.bank) {
        navigate(Pages.BankSend)
      } else {
        navigate(Pages.SendForm)
      }
    } else {
      setRecvInfo({ ...emptyRecvInfo, ...recvAssetSeed(selectedFlowAsset), method: network })

      if (network === TRANSFER_METHOD.bank) {
        navigate(Pages.BankReceive)
      } else {
        navigate(Pages.ReceiveAmount)
      }
    }

    // Reset flow state
    setFlowMode(null)
  }

  const handleAssetNetworkChoice = (choice: AssetNetworkChoice) => {
    setShowNetworkSelector(false)
    if (!flowMode) return

    const symbol = requireAssetConfig(selectedFlowAsset).symbol

    if (choice === TRANSFER_METHOD.bank) {
      if (flowMode === 'send') {
        setSendInfo({ ...emptySendInfo, ...sendAssetSeed(selectedFlowAsset), method: TRANSFER_METHOD.bank })
        navigate(Pages.BankSend)
      } else {
        setRecvInfo({ ...emptyRecvInfo, ...recvAssetSeed(selectedFlowAsset), method: TRANSFER_METHOD.bank })
        navigate(Pages.BankReceive)
      }
      setFlowMode(null)
      return
    }

    if (choice === TRANSFER_METHOD.ark) {
      if (flowMode === 'send') {
        setSendInfo({ ...emptySendInfo, ...sendAssetSeed(selectedFlowAsset), method: TRANSFER_METHOD.ark })
        navigate(Pages.SendForm)
      } else {
        setRecvInfo({ ...emptyRecvInfo, ...recvAssetSeed(selectedFlowAsset), method: TRANSFER_METHOD.ark })
        navigate(Pages.ReceiveAmount)
      }
      setFlowMode(null)
      return
    }

    // Native source/destination chain -> Arkade Wrap / Unwrap flow
    const direction = flowMode === 'send' ? 'unwrap' : 'wrap'
    const option = requireAssetChainOption(symbol, choice as SourceChainId, direction)
    if (flowMode === 'send') {
      setUnwrapSendInfo({
        assetSymbol: symbol,
        chainId: choice as SourceChainId,
        ticker: option.ticker,
        receiver: '',
      })
      navigate(Pages.UnwrapSend)
    } else {
      setWrapRecvInfo({
        assetSymbol: symbol,
        chainId: choice as SourceChainId,
        ticker: option.ticker,
        receiver: '',
      })
      navigate(Pages.WrapReceive)
    }
    setFlowMode(null)
  }

  const handleAssetClick = (symbol: AssetSymbol) => {
    setSelectedAsset(symbol)
  }

  const handleBackToAll = () => {
    setSelectedAsset(null)
  }

  const handleTransactions = () => {
    navigate(Pages.Transactions)
  }

  // Get balance for the selected asset. BTC uses the on-chain sats balance;
  // wrapped assets use their Arkade balance matched by wrapped asset ID.
  const getAssetBalance = (symbol: AssetSymbol): number => {
    if (symbol === ASSETS.BTC.symbol) return fromSatoshis(balance)
    const assetId = getWrappedAssetId(symbol)
    if (!assetId) return 0
    const ab = assetBalances.find((a) => a.assetId === assetId)
    if (!ab) return 0
    // CX wrapped assets map 1-to-1 with the original, so interpret the raw
    // amount with the original asset's precision (not the Arkade metadata).
    const decimals = requireAssetConfig(symbol).precision
    return wrappedAmountToNumber(ab.amount, decimals)
  }

  // Balances for every listed asset, used by the home asset list.
  const assetBalancesForList = ASSET_LIST.map((asset) => ({
    symbol: asset.symbol as AssetSymbol,
    balance: getAssetBalance(asset.symbol as AssetSymbol),
  }))

  // Headline total: the whole wallet in fiat. BTC at the wallet's own rate, every
  // other listed asset at the price the asset list shows. Assets with no price
  // source (and unlisted ones) add nothing, as they show no fiat value there.
  const totalFiat = assetBalancesForList.reduce(
    (sum, { symbol, balance: units }) => (symbol === ASSETS.BTC.symbol ? sum : sum + units * getPriceData(symbol).rate),
    toFiat(balance),
  )

  // Held assets with no ASSET_LIST row (received tokens this build doesn't
  // offer). They open the generic asset detail screen, which can send them.
  const otherAssets = getUnlistedHeldAssets(assetBalances, assetMetadataCache)

  const handleOtherAssetClick = (assetId: string) => {
    setAssetInfo({ assetId, supply: BigInt(0) })
    navigate(Pages.AppAssetDetail)
  }

  // Render asset detail view
  if (selectedAsset) {
    return (
      <>
        <Header text={getDisplayTicker(selectedAsset)} back={handleBackToAll} />
        {announcement}
        {/* keyed per view: the asset page and home share this spot in the tree,
            so without a key React reuses the scroll area and keeps its scroll */}
        <Content key={`asset-${selectedAsset}`}>
          <Padded>
            <FlexCol>
              <AssetBalanceView symbol={selectedAsset} balance={getAssetBalance(selectedAsset)} />
              <FlexRow padding='0.5rem 0'>
                <Button icon={<SendIcon />} label={t('common.general.send')} onClick={handleSend} />
                <Button icon={<ReceiveIcon />} label={t('common.general.receive')} onClick={handleReceive} />
              </FlexRow>
              <TransactionsList filterAsset={selectedAsset} maxItems={4} />
            </FlexCol>
          </Padded>
        </Content>
        <FlowSheets
          mode={flowMode}
          assetSymbol={selectedFlowAsset}
          selectedNetwork={selectedNetwork}
          assetOpen={showAssetSelector}
          networkOpen={showNetworkSelector}
          onAssetClose={() => setShowAssetSelector(false)}
          onNetworkClose={() => setShowNetworkSelector(false)}
          onAsset={handleAssetSelected}
          onNetwork={(choice) =>
            assetSupportsWrap(requireAssetConfig(selectedFlowAsset).symbol, flowMode === 'send' ? 'unwrap' : 'wrap')
              ? handleAssetNetworkChoice(choice as AssetNetworkChoice)
              : handleNetworkSelected(choice as TransferMethod)
          }
        />
      </>
    )
  }

  // Render default wallet view
  return (
    <>
      <Header
        text={t('common.general.wallet')}
        logo
        auxIcon={<TransactionsIcon />}
        auxFunc={handleTransactions}
        auxAriaLabel={t('networks.transactions.viewAll')}
      />
      {announcement}
      <Content key='home'>
        <Padded>
          <WalletStaggerContainer animate={shouldStagger}>
            <FlexCol>
              <FlexCol gap='0'>
                <WalletStaggerChild animate={shouldStagger}>
                  <Balance amount={balance} fiatTotal={totalFiat} centered usdOnly />
                </WalletStaggerChild>
                <WalletStaggerChild animate={shouldStagger}>
                  <BalanceChart />
                </WalletStaggerChild>
                <WalletStaggerChild animate={shouldStagger}>
                  <ErrorMessage error={error} text={t('errors.send.arkade.server')} />
                </WalletStaggerChild>
                <WalletStaggerChild animate={shouldStagger}>
                  <FlexRow padding='0 0 0.5rem 0'>
                    <Button icon={<SendIcon />} label={t('common.general.send')} onClick={handleSend} />
                    <Button icon={<ReceiveIcon />} label={t('common.general.receive')} onClick={handleReceive} />
                  </FlexRow>
                </WalletStaggerChild>
                <WalletStaggerChild animate={shouldStagger}>
                  {showInstallBanner || showStakingBanner ? (
                    <div style={{ display: 'flex', flexDirection: 'column', paddingTop: 'var(--banner-padding-top)' }}>
                      {/* Install first: saving the app to the home screen matters
                      more than the token promo, which comes second. */}
                      <BannerCarousel>
                        {showInstallBanner ? (
                          <InstallBanner
                            description={pwaDescription}
                            action={
                              canPromptInstall()
                                ? {
                                    label: t('networks.browser.install'),
                                    onClick: async () => {
                                      const outcome = await promptPwaInstall().catch(() => null)
                                      if (outcome) dismissPwaBanner()
                                    },
                                  }
                                : undefined
                            }
                            onDismiss={dismissPwaBanner}
                          />
                        ) : null}
                        {showStakingBanner ? <StakingBanner variant='home' onDismiss={dismissStakingBanner} /> : null}
                      </BannerCarousel>
                    </div>
                  ) : null}
                </WalletStaggerChild>
                <WalletStaggerChild animate={shouldStagger}>
                  {nudge ? nudge : psaMessage ? <InfoBox html={psaMessage} /> : null}
                </WalletStaggerChild>
              </FlexCol>
              {!dataReady || txs.length === 0 ? null : (
                <WalletStaggerChild animate={shouldStagger}>
                  <TransactionsList maxItems={4} />
                  <button
                    type='button'
                    onClick={handleTransactions}
                    style={{
                      width: '100%',
                      padding: '0.75rem',
                      background: 'none',
                      border: '1px solid var(--neutral-200)',
                      borderRadius: '0.5rem',
                      color: 'var(--fg)',
                      cursor: 'pointer',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem',
                    }}
                  >
                    {t('networks.transactions.seeAll')}
                  </button>
                </WalletStaggerChild>
              )}
              <WalletStaggerChild animate={shouldStagger}>
                <AssetList
                  balances={assetBalancesForList}
                  onAssetClick={handleAssetClick}
                  otherAssets={otherAssets}
                  isAssetVerified={isAssetVerified}
                  onOtherAssetClick={handleOtherAssetClick}
                />
              </WalletStaggerChild>
            </FlexCol>
          </WalletStaggerContainer>
        </Padded>
      </Content>
      <FlowSheets
        mode={flowMode}
        assetSymbol={selectedFlowAsset}
        selectedNetwork={selectedNetwork}
        assetOpen={showAssetSelector}
        networkOpen={showNetworkSelector}
        onAssetClose={() => setShowAssetSelector(false)}
        onNetworkClose={() => setShowNetworkSelector(false)}
        onAsset={handleAssetSelected}
        onNetwork={(choice) =>
          assetSupportsWrap(requireAssetConfig(selectedFlowAsset).symbol, flowMode === 'send' ? 'unwrap' : 'wrap')
            ? handleAssetNetworkChoice(choice as AssetNetworkChoice)
            : handleNetworkSelected(choice as TransferMethod)
        }
      />
    </>
  )
}

interface FlowSheetsProps {
  mode: 'send' | 'receive' | null
  assetSymbol: AssetSymbol
  selectedNetwork?: string
  assetOpen: boolean
  networkOpen: boolean
  onAssetClose: () => void
  onNetworkClose: () => void
  onAsset: (symbol: AssetSymbol) => void
  onNetwork: (choice: string) => void
}

/**
 * The asset and network pickers behind the home Send / Receive buttons: the
 * same sheets the send and receive screens use, so the list looks the same
 * wherever it's opened.
 */
function FlowSheets(props: FlowSheetsProps) {
  const { t } = useTranslation()
  const symbol = requireAssetConfig(props.assetSymbol).symbol
  const send = useSendNetworks(symbol)
  const receive = useReceiveNetworks(symbol)
  const isSend = props.mode === 'send'
  return (
    <>
      <OptionSheet
        isOpen={props.assetOpen}
        onClose={props.onAssetClose}
        onSelect={(id) => props.onAsset(id as AssetSymbol)}
        options={receiveAssetOptions()}
        selected={props.assetSymbol}
        title={t('components.assetNet.selectAsset')}
        searchable
      />
      <OptionSheet
        isOpen={props.networkOpen}
        onClose={props.onNetworkClose}
        onSelect={props.onNetwork}
        options={isSend ? send.options : receive.options}
        selected={props.selectedNetwork}
        title={isSend ? t('components.send.selectNetwork') : t('components.receive.selectNetwork')}
      />
    </>
  )
}
