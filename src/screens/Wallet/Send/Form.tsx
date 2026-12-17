import { useContext, useEffect, useState } from 'react'
import Button from '../../../components/Button'
import ErrorMessage from '../../../components/Error'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { FlowContext, SendInfo, TransferMethod } from '../../../providers/flow'
import Padded from '../../../components/Padded'
import {
  isArkAddress,
  isBTCAddress,
  decodeArkAddress,
  isLightningInvoice,
  isURLWithLightningQueryString,
} from '../../../lib/address'
import { AspContext } from '../../../providers/asp'
import { isArkNote } from '../../../lib/arknote'
import Header from '../../../components/Header'
import { WalletContext } from '../../../providers/wallet'
import { fromSatoshis, prettyAmount, prettyNumber } from '../../../lib/format'
import Content from '../../../components/Content'
import Text from '../../../components/Text'
import Scanner from '../../../components/Scanner'
import Loading from '../../../components/Loading'
import { consoleError } from '../../../lib/logs'
import { Addresses, SettingsOptions } from '../../../lib/types'
import { getReceivingAddresses } from '../../../lib/asp'
import { OptionsContext } from '../../../providers/options'
import { ConfigContext } from '../../../providers/config'
import { FiatContext } from '../../../providers/fiat'
import { ArkNote, type NetworkName } from '@arkade-os/sdk'
import { LimitsContext } from '../../../providers/limits'
import { checkLnUrlConditions, fetchInvoice, fetchArkAddress, isValidLnUrl } from '../../../lib/lnurl'
import { extractError } from '../../../lib/error'
import { decodeBip21, isBip21 } from '../../../lib/bip21'
import { FeesContext } from '../../../providers/fees'
import { getNetworkConfig } from '../../../lib/networks'
import {
  ASSET_LIST,
  getAssetConfig,
  getAssetSymbolByAssetId,
  getDisplayTicker,
  getWrappedAssetId,
  centsToUnits,
  requireAssetConfig,
  type AssetSymbol,
  unitsToCents,
} from '../../../lib/assets'
import InlineAmountInput from '../../../components/InlineAmountInput'
import { TERMS_AND_CONDITIONS, TRANSFER_METHOD } from '../../../lib/transferMethods'
import { useTranslation, Trans } from 'react-i18next'
import { decodeInvoice } from '../../../lib/bolt11'
import { lnSendRendezvous, requestLnSend } from '../../../lib/lnSwap'
import { withRfqTransport } from '../../../lib/nostrRfq'
import { getEmulatorPubkeyForNetwork } from '../../../lib/constants'
import { discoverMarkets } from '../../../lib/swapMarkets'
import UnverifiedAssetNotice from '../../../components/UnverifiedAssetNotice'
import AssetIcon from '../../../icons/AssetIcon'
import {
  AddressField,
  AmountShortcuts,
  AssetPill,
  NetworkField,
  NetworkLogo,
  OptionSheet,
  ConfirmIcon,
  SendInfoBox,
  CONFIRM_BUTTON_PROPS,
  networkLogoFor,
  useLeaveForNetwork,
  useSendNetworks,
  useTermsLines,
  type SendInfoLine,
  type SendNetworkChoice,
  type SendOption,
} from './ui'

export default function SendForm() {
  const { aspInfo } = useContext(AspContext)
  const { useFiat } = useContext(ConfigContext)
  const { calcOnchainOutputFee } = useContext(FeesContext)
  const { toFiat } = useContext(FiatContext)
  const { sendInfo, setNoteInfo, setSendInfo } = useContext(FlowContext)
  const { amountIsAboveMaxLimit, amountIsBelowMinLimit, utxoTxsAllowed, vtxoTxsAllowed } = useContext(LimitsContext)
  const { setOption } = useContext(OptionsContext)
  const { navigate } = useContext(NavigationContext)
  const { assetBalances, assetMetadataCache, balance, spendableBalance, svcWallet, isAssetVerified } = useContext(WalletContext)

  const seededAssetId = sendInfo.assets?.[0]?.assetId
  const seededAssetSymbol = seededAssetId ? getAssetSymbolByAssetId(seededAssetId) : undefined
  const isAssetSend = Boolean(seededAssetId)
  const selectedAssetId = isAssetSend ? seededAssetId : undefined
  const selectedAssetMetadata = selectedAssetId ? assetMetadataCache.get(selectedAssetId)?.metadata : undefined
  const selectedAssetBalance = selectedAssetId
    ? (assetBalances.find((asset) => asset.assetId === selectedAssetId)?.amount ?? BigInt(0))
    : BigInt(0)
  const selectedAssetDecimals =
    selectedAssetMetadata?.decimals ?? (seededAssetSymbol ? requireAssetConfig(seededAssetSymbol).precision : 8)
  const assetAmount = sendInfo.assets?.[0]?.amount ?? BigInt(0)

  const [amount, setAmount] = useState<number>(() => Number(isAssetSend ? assetAmount : (sendInfo.satoshis ?? 0)))
  const [amountIsReadOnly, setAmountIsReadOnly] = useState(false)
  const [availableBalance, setAvailableBalance] = useState(0)
  const [deductFromAmount, setDeductFromAmount] = useState(false)
  const [error, setError] = useState('')
  const [focus, setFocus] = useState('recipient')
  const [label, setLabel] = useState('')
  const [lnUrlLimits, setLnUrlLimits] = useState<{ min: number; max: number }>({ min: 0, max: 0 })
  const [proceed, setProceed] = useState(false)
  const [processing, setProcessing] = useState(false)
  // Seeded from the flow rather than filled in by an effect on mount: the parse
  // effect below clears the destination whenever it sees an empty recipient, so
  // starting empty and back-filling would wipe an address carried in from
  // elsewhere (address book, scanner, a return trip from SendDetails).
  const [recipient, setRecipient] = useState(sendInfo.recipient ?? '')
  const [receivingAddresses, setReceivingAddresses] = useState<Addresses>()
  const [scan, setScan] = useState(false)
  const [tryingToSelfSend, setTryingToSelfSend] = useState(false)
  const { t } = useTranslation()

  // Asset and network can be changed, initialized from wallet flow or defaults
  const [selectedAsset, setSelectedAsset] = useState<AssetSymbol>(seededAssetSymbol ?? 'BTC')
  const assetTicker = selectedAssetMetadata?.ticker ?? selectedAsset
  // An asset with no ASSET_LIST entry can only move over Arkade, and the form
  // shows no network selector for it — so a method seeded from elsewhere (e.g.
  // emptySendInfo's 'bitcoin') must not stick, or the send can never enable.
  const selectedMethod: TransferMethod =
    isAssetSend && !seededAssetSymbol
      ? TRANSFER_METHOD.ark
      : (sendInfo.method ?? (isAssetSend ? TRANSFER_METHOD.ark : TRANSFER_METHOD.bitcoin))

  const [assetSheetOpen, setAssetSheetOpen] = useState(false)
  const [networkSheetOpen, setNetworkSheetOpen] = useState(false)
  const termsLines = useTermsLines(TERMS_AND_CONDITIONS.send[selectedMethod] ?? [])
  // An asset with no ASSET_LIST entry only moves over Arkade: no chains to offer
  const {
    options: networkOptions,
    usesChains: usesAssetNetworks,
    labelFor: networkLabelFor,
  } = useSendNetworks(requireAssetConfig(selectedAsset).symbol, !(isAssetSend && !seededAssetSymbol))
  const leaveForNetwork = useLeaveForNetwork()

  // Onchain sends deduct this fee from the amount (see SendDetails). If the
  // amount doesn't cover it, the send can't produce a positive output, so we
  // block it on the form rather than letting it fail at the sign step.
  const onchainOutputFee = calcOnchainOutputFee()
  const amountBelowOnchainFee = (sats?: number): boolean =>
    selectedMethod === TRANSFER_METHOD.bitcoin && Boolean(sats) && (sats as number) <= onchainOutputFee

  const smartSetError = (str: string) => {
    setError(str === '' ? (aspInfo.unreachable ? t('errors.send.arkade.server') : '') : str)
  }

  const setState = (info: SendInfo | ((prev: SendInfo) => SendInfo)) => {
    setScan(false)
    setSendInfo(info as any)
  }

  // get receiving addresses
  useEffect(() => {
    if (!svcWallet) return
    getReceivingAddresses(svcWallet)
      .then(({ boardingAddr, offchainAddr }) => {
        if (!boardingAddr || !offchainAddr) {
          throw new Error('unable to get receiving addresses')
        }
        setReceivingAddresses({ boardingAddr, offchainAddr })
      })
      .catch(smartSetError)
  }, [])

  // update available balance
  useEffect(() => {
    if (!svcWallet) return
    svcWallet
      .getBalance()
      .then((bal) => setAvailableBalance(bal.available))
      .catch(smartSetError)
  }, [balance])

  // parse recipient data
  useEffect(() => {
    smartSetError('')
    const parseRecipient = async () => {
      // Bank transfers are handled by a separate screen
      if (selectedMethod === TRANSFER_METHOD.bank) return
      if (!recipient) {
        // Clearing the input has to drop whatever we parsed out of it too.
        // The continue button is gated on sendInfo's destination fields, not on
        // this input, so leaving them set kept an emptied form submittable with
        // the previous recipient's address.
        setState((prev) =>
          prev.address || prev.arkAddress || prev.invoice || prev.lnUrl
            ? {
                ...prev,
                address: '',
                arkAddress: '',
                invoice: '',
                lnUrl: undefined,
                pendingLnSend: undefined,
                recipient: '',
              }
            : prev,
        )
        setAmountIsReadOnly(false)
        setLnUrlLimits((prev) => (prev.min || prev.max ? { min: 0, max: 0 } : prev))
        return
      }
      const lowerCaseData = recipient.toLowerCase().replace(/^lightning:/, '')
      if (isURLWithLightningQueryString(recipient)) {
        const url = new URL(recipient)
        return setRecipient(url.searchParams.get('lightning')!)
      }
      if (isBip21(lowerCaseData)) {
        const { address, arkAddress, invoice, lnUrl, satoshis, assetId, assetAmount } = decodeBip21(lowerCaseData)
        if (!address && !arkAddress && !invoice) return setError(t('errors.send.parsing.bip21'))
        // The invoice's own amount is what a Lightning payment actually costs.
        // A URI whose `amount` disagrees with it is refused outright, whichever
        // method is selected: showing one amount while paying the other passed
        // the difference off as "network fees" (CertiK pentest CWP-02).
        let invoiceSats: number | undefined
        let invoiceUndecodable = false
        if (invoice) {
          try {
            const { amountMsats, amountSats } = decodeInvoice(invoice)
            if (amountMsats > 0) {
              if (satoshis !== undefined && Math.abs(amountMsats - satoshis * 1000) >= 1000) {
                return setError(t('errors.send.parsing.amountMismatch'))
              }
              invoiceSats = amountSats
            }
          } catch {
            invoiceUndecodable = true
          }
        }
        // A requested amount (e.g. a POS payment QR) is shown and locked, like
        // an invoice amount, so the payer can't re-price it by typing a value.
        // The requested amount is in sats, so it can't price an asset send;
        // a recipient kept across a switch to an asset mustn't lock its field.
        const applyRequestedAmount = () => {
          if (isAssetSend) return setAmountIsReadOnly(false)
          if (satoshis) setAmount(satoshis)
          setAmountIsReadOnly(Boolean(satoshis))
        }
        if (selectedMethod === TRANSFER_METHOD.bitcoin) {
          if (!address) return setError(t('errors.send.bitcoin.address'))
          applyRequestedAmount()
          return setState({ ...sendInfo, address, arkAddress: '', invoice: '', lnUrl: undefined, recipient, satoshis })
        }
        if (selectedMethod === TRANSFER_METHOD.ark) {
          if (!arkAddress) return setError(t('errors.send.arkade.address'))
          applyRequestedAmount()
          return setState({ ...sendInfo, address: '', arkAddress, invoice: '', lnUrl: undefined, recipient, satoshis })
        }
        if (selectedMethod === TRANSFER_METHOD.lightning) {
          if (!invoice && !lnUrl) return setError(t('errors.send.lightning.address'))
          if (invoice && invoiceUndecodable) return setError('Unable to decode invoice')
          if (invoiceSats && !assetId) {
            setAmount(invoiceSats)
            setAmountIsReadOnly(true)
          }
          return setState((prev) => {
            const assets = assetId ? [{ assetId, amount: unitsToCents(assetAmount ?? '0') }] : undefined
            return {
              ...prev,
              invoice,
              recipient,
              satoshis: invoiceSats ?? satoshis,
              assets,
              lnUrl,
              pendingLnSend: invoice === prev.invoice ? prev.pendingLnSend : undefined,
            }
          })
        }
        return setState({ address, arkAddress, invoice, recipient, satoshis })
      }
      if (isArkAddress(lowerCaseData)) {
        if (selectedMethod !== TRANSFER_METHOD.ark) {
          return setError(t('errors.send.arkade.type'))
        }
        return setState({ ...sendInfo, address: '', arkAddress: lowerCaseData, invoice: '', lnUrl: undefined })
      }
      if (isLightningInvoice(lowerCaseData)) {
        if (selectedMethod !== TRANSFER_METHOD.lightning) {
          return setError(t('errors.send.lightning.type'))
        }
        // Amount from the wallet's own decoder; expiry and chain are re-checked
        // by the RFQ client before any solver sees the invoice.
        let satoshis = 0
        try {
          satoshis = decodeInvoice(lowerCaseData).amountSats
        } catch {
          return setError('Unable to decode invoice')
        }
        if (!satoshis) return setError('Invoice must have amount defined')
        setState((prev) => ({
          ...prev,
          invoice: lowerCaseData,
          satoshis,
          pendingLnSend: lowerCaseData === prev.invoice ? prev.pendingLnSend : undefined,
        }))
        setAmount(satoshis)
        setAmountIsReadOnly(true)
        return
      }
      if (isBTCAddress(recipient)) {
        if (selectedMethod !== TRANSFER_METHOD.bitcoin) {
          return setError(t('errors.send.bitcoin.type'))
        }
        return setState({ ...sendInfo, address: recipient, arkAddress: '', invoice: '', lnUrl: undefined })
      }
      if (isArkNote(lowerCaseData)) {
        try {
          const { value } = ArkNote.fromString(recipient)
          setNoteInfo({ note: recipient, satoshis: value })
          return navigate(Pages.NotesRedeem)
        } catch (err) {
          consoleError(err, 'error parsing ark note')
        }
      }
      if (isValidLnUrl(lowerCaseData)) {
        return setState({ ...sendInfo, address: '', arkAddress: '', invoice: '', lnUrl: lowerCaseData })
      }
      setError(t('errors.send.parsing.recipientAddress'))
    }
    parseRecipient()
  }, [recipient, selectedMethod])

  // check lnurl limits
  useEffect(() => {
    const { satoshis } = sendInfo
    const { min, max } = lnUrlLimits
    if (!min || !max) return
    if (min > spendableBalance) return setError(t('errors.LNURL.funds'))
    if (satoshis && satoshis < min) return setError(t('errors.LNURL.below'))
    if (satoshis && satoshis > max) return setError(t('errors.LNURL.above'))
    if (min === max) {
      setAmount(useFiat ? toFiat(min) : min) // set fixed amount automatically
      setAmountIsReadOnly(true)
    } else {
      setAmountIsReadOnly(false)
    }
  }, [lnUrlLimits.min, lnUrlLimits.max])

  // check lnurl conditions
  useEffect(() => {
    if (!sendInfo.lnUrl) return
    if (sendInfo.lnUrl && sendInfo.invoice) return
    checkLnUrlConditions(sendInfo.lnUrl)
      .then((conditions) => {
        if (!conditions) return setError(t('errors.LNURL.fetch'))
        const min = Math.floor(conditions.minSendable / 1000) // from millisatoshis to satoshis
        const max = Math.floor(conditions.maxSendable / 1000) // from millisatoshis to satoshis
        if (min === max) setSendInfo({ ...sendInfo, satoshis: min }) // set amount automatically
        return setLnUrlLimits({ min, max })
      })
      .catch(() => setError(t('errors.LNURL.address')))
  }, [sendInfo.lnUrl])

  // validate recipient addresses
  useEffect(() => {
    if (!receivingAddresses) return
    const { boardingAddr, offchainAddr } = receivingAddresses
    const { address, arkAddress, invoice } = sendInfo
    // check server limits for onchain transactions
    if (address && !arkAddress && !invoice && !utxoTxsAllowed()) {
      return setError(t('errors.send.chain.on'))
    }
    // check server limits for offchain transactions
    if (!address && (arkAddress || invoice) && !vtxoTxsAllowed()) {
      return setError(t('errors.send.chain.off'))
    }
    // check if server key is valid
    if (arkAddress && arkAddress.length > 0) {
      const { serverPubKey } = decodeArkAddress(arkAddress)
      const { serverPubKey: expectedServerPubKey } = decodeArkAddress(offchainAddr)
      if (serverPubKey !== expectedServerPubKey) {
        // if there's no other way to pay, show error
        if (!address && !invoice) return setError(t('errors.send.arkade.serverKeyMiss'))
        // remove ark address from possibilities to send and continue
        // we will try to pay to lightning or mainnet instead
        setSendInfo({ ...sendInfo, arkAddress: '' })
      }
    }
    // check if is trying to self send
    if (address === boardingAddr || arkAddress === offchainAddr) {
      setTryingToSelfSend(true) // nudge user to rollover
      return setError(t('errors.send.chain.self'))
    }
    // everything is ok, clean error. The self-send flag has to be cleared too:
    // it gates the continue button, so leaving it set kept the form blocked
    // after the user replaced their own address with someone else's.
    setTryingToSelfSend(false)
    setError('')
  }, [receivingAddresses, sendInfo.address, sendInfo.arkAddress, sendInfo.invoice])

  // manage button label and errors
  useEffect(() => {
    if (selectedMethod === TRANSFER_METHOD.bank) {
      setLabel(t('common.transfer'))
      return
    }
    const satoshis = sendInfo.satoshis ?? 0
    setLabel(
      t(
        satoshis > availableBalance
          ? 'errors.funds.insufficient'
          : lnUrlLimits.min && satoshis < lnUrlLimits.min
            ? 'errors.LNURL.below'
            : lnUrlLimits.max && satoshis > lnUrlLimits.max
              ? 'errors.LNURL.above'
              : satoshis && satoshis < 1
                ? 'errors.satoshi.minimum'
                : amountIsAboveMaxLimit(satoshis)
                  ? 'errors.satoshi.minLimit'
                  : satoshis && amountIsBelowMinLimit(satoshis)
                    ? 'errors.satoshi.maxLimit'
                    : amountBelowOnchainFee(satoshis)
                      ? 'errors.network.below'
                      : 'common.confirmSend',
      ),
    )
  }, [sendInfo.satoshis, availableBalance, selectedMethod, onchainOutputFee])

  // manage server unreachable error
  useEffect(() => {
    const errTxt = 'errors.send.arkade.server'
    if (!aspInfo.unreachable) {
      setError((prev) => (prev === errTxt ? '' : prev))
      return
    }
    setError(errTxt)
    setLabel(t('errors.general.server'))
  }, [aspInfo.unreachable])

  // proceed to next step
  useEffect(() => {
    if (!proceed) return
    if (!sendInfo.address && !sendInfo.arkAddress && !sendInfo.invoice) return
    if (!sendInfo.arkAddress && sendInfo.invoice && !sendInfo.pendingLnSend) {
      // RFQ Lightning send: negotiate a quote over Nostr, derive the covenant
      // locally, verify, and carry the address+amount to the pay screen. The
      // negotiation is the only interactive step — funding IS acceptance.
      // The only Lightning-send path, whatever carried the invoice: a pasted
      // invoice, a BIP21 `lightning=` param, or one fetched from an LNURL.
      const negotiate = async () => {
        if (!svcWallet) return handleError('Wallet not ready')
        const network = aspInfo.network as NetworkName
        // No emulator URL is looked up here: this corridor needs the co-signer's
        // x-only KEY, never an endpoint. It rides the solver's own card; the
        // per-network pin is passed as the fallback for cards that predate the
        // field (see lnSendRendezvous). Neither available yields no rendezvous,
        // which the line below already reports.
        const rendezvous = lnSendRendezvous(await discoverMarkets(network), getEmulatorPubkeyForNetwork(network))
        if (!rendezvous) return handleError('No Lightning solver available')
        const sats = sendInfo.satoshis ?? 0
        if (sats < rendezvous.minSats || sats > rendezvous.maxSats) {
          return handleError(
            `Amount outside solver bounds (${prettyNumber(rendezvous.minSats)}-${prettyNumber(rendezvous.maxSats)} sats)`,
          )
        }
        await withRfqTransport(rendezvous, async (transport) => {
          const pendingLnSend = await requestLnSend({
            wallet: svcWallet,
            arkServerUrl: aspInfo.url,
            transport,
            invoice: sendInfo.invoice!,
            network,
            rendezvous,
          })
          setSendInfo((prev) => ({ ...prev, pendingLnSend }))
        })
      }
      negotiate().catch(handleError)
    } else navigate(Pages.SendDetails)
  }, [proceed, sendInfo.address, sendInfo.arkAddress, sendInfo.invoice, sendInfo.pendingLnSend])

  // deal with fees deduction from amount
  useEffect(() => {
    if (!sendInfo.address || sendInfo.arkAddress || sendInfo.invoice) {
      setDeductFromAmount(false)
      return
    }
    const satoshis = sendInfo.satoshis ?? 0
    setDeductFromAmount(satoshis + calcOnchainOutputFee() > availableBalance)
  }, [availableBalance, sendInfo.satoshis, sendInfo.address, sendInfo.arkAddress, sendInfo.invoice])

  if (!svcWallet) return <Loading text={t('common.general.loading')} />

  const gotoRollover = () => {
    setOption(SettingsOptions.Vtxos)
    navigate(Pages.Settings)
  }

  const handleError = (err: any) => {
    consoleError(err, 'error sending payment')
    setError(extractError(err))
    setProcessing(false)
  }

  const handleAmountChange = (value: number) => {
    setState({ ...sendInfo, satoshis: value })
    setAmount(value)
  }

  const handleAssetAmountChange = (assetAmount: bigint) => {
    if (!selectedAssetId) return
    setState({ ...sendInfo, assets: [{ assetId: selectedAssetId, amount: assetAmount }], satoshis: 0 })
    setAmount(Number(assetAmount))
  }

  const handlePercentage = (percent: number) => {
    if (isAssetSend && selectedAssetId) {
      const amount = (selectedAssetBalance * BigInt(percent)) / BigInt(100)
      setState({ ...sendInfo, assets: [{ assetId: selectedAssetId, amount }], satoshis: 0 })
      setAmount(Number(amount))
      return
    }
    const amount = Math.floor(availableBalance * (percent / 100))
    setState({ ...sendInfo, satoshis: amount })
    setAmount(amount)
  }

  // Switching the asset or network keeps what the user typed in the recipient
  // field: it says who the payment is for, which neither choice changes. Only
  // what was parsed out of it is dropped when the method changes, since the
  // parse depends on the method; the parse effect re-runs on that change and
  // re-derives it (or explains why the address doesn't fit the new network).
  const switchMethod = (method: TransferMethod, extra: Partial<SendInfo> = {}) => {
    if (method === selectedMethod) {
      setState({ ...sendInfo, ...extra })
      return
    }
    setAmountIsReadOnly(false)
    setLnUrlLimits({ min: 0, max: 0 })
    setState({
      ...sendInfo,
      ...extra,
      method,
      address: '',
      arkAddress: '',
      invoice: '',
      lnUrl: undefined,
      pendingLnSend: undefined,
    })
  }

  const handleAssetSelect = (symbol: AssetSymbol) => {
    if (symbol === 'BTC') {
      setSelectedAsset(symbol)
      setAmount(0)
      setState({ ...sendInfo, assets: undefined, satoshis: 0 })
      return
    }
    const assetId = getWrappedAssetId(symbol)
    if (!assetId) {
      setError(`Asset ${symbol} is not configured`)
      return
    }
    setSelectedAsset(symbol)
    setAmount(0)
    // Wrapped assets only move over Arkade on this screen
    switchMethod(TRANSFER_METHOD.ark, { assets: [{ assetId, amount: BigInt(0) }], satoshis: 0 })
  }

  const handleRecipientChange = (recipient: string) => {
    setState({ ...sendInfo, recipient })
    setRecipient(recipient)
  }

  const handleContinue = async () => {
    setProcessing(true)
    try {
      if (selectedMethod === TRANSFER_METHOD.bank) {
        handleError(t('errors.send.bank.transfer'))
        return
      }
      if (isAssetSend) {
        if (!selectedAssetId || !assetAmount) {
          handleError(t('errors.general.missingAsset'))
          return
        }
        if (assetAmount > selectedAssetBalance) {
          handleError(t('errors.funds.insufficient'))
          return
        }
        setState({ ...sendInfo, assets: [{ assetId: selectedAssetId, amount: assetAmount }], satoshis: 0 })
        setProceed(true)
        return
      }
      if (sendInfo.lnUrl) {
        if (selectedMethod === TRANSFER_METHOD.bitcoin) {
          handleError(t('errors.send.bitcoin.lnurl'))
          return
        }
        const conditions = await checkLnUrlConditions(sendInfo.lnUrl)
        const arkMethod = conditions.transferAmounts?.find((method) => method.method === 'Ark' && method.available)

        if (selectedMethod === TRANSFER_METHOD.ark) {
          if (!arkMethod) {
            handleError(t('errors.send.arkade.lnurl'))
            return
          }
          const arkResponse = await fetchArkAddress(sendInfo.lnUrl)
          if (!isArkAddress(arkResponse.address)) {
            handleError(t('errors.send.arkade.addressReceiveLnurl'))
            return
          }
          setState({ ...sendInfo, arkAddress: arkResponse.address, invoice: undefined })
        } else if (selectedMethod === TRANSFER_METHOD.lightning) {
          const invoice = await fetchInvoice(sendInfo.lnUrl, sendInfo.satoshis ?? 0, '', aspInfo.network as NetworkName)
          setState((prev) => ({
            ...prev,
            arkAddress: undefined,
            invoice,
            pendingLnSend: invoice === prev.invoice ? prev.pendingLnSend : undefined,
          }))
        }
      } else if (deductFromAmount) {
        const fee = calcOnchainOutputFee()
        const spendable = availableBalance - fee
        if (spendable <= 0) {
          handleError(t('errors.funds.insufficientFees'))
          return
        }
        setState({ ...sendInfo, satoshis: Math.min(sendInfo.satoshis ?? 0, spendable) })
      } else {
        setState({ ...sendInfo, satoshis: sendInfo.satoshis ?? 0 })
      }
      setProceed(true)
    } catch (error) {
      handleError(error)
    }
  }

  const handleEnter = () => {
    if (!buttonDisabled) return handleContinue()
    if (!amount && focus === 'recipient') setFocus('amount')
    if (!recipient && focus === 'amount') setFocus('recipient')
  }

  const { address, arkAddress, lnUrl, invoice, satoshis } = sendInfo

  const resolvedMethod = selectedMethod

  const methodFee = (() => {
    if (!satoshis) return undefined
    // the solver's fee is only known once a quote is negotiated
    if (resolvedMethod === TRANSFER_METHOD.lightning)
      return sendInfo.pendingLnSend ? Math.max(0, sendInfo.pendingLnSend.fundAmount - satoshis) : undefined
    if (resolvedMethod === TRANSFER_METHOD.bitcoin) return calcOnchainOutputFee()
    if (resolvedMethod === TRANSFER_METHOD.ark) return 0
    return undefined
  })()

  const methodFeeText = methodFee !== undefined ? t('common.estimateFees') + ` ${prettyAmount(methodFee)}` : ''

  const assetSendDisabled =
    !arkAddress || selectedMethod !== TRANSFER_METHOD.ark || !assetAmount || assetAmount > selectedAssetBalance
  const bitcoinSendDisabled =
    selectedMethod === TRANSFER_METHOD.bank ||
    !((address || arkAddress || lnUrl || invoice) && satoshis && satoshis > 0) ||
    (lnUrlLimits.max && satoshis > lnUrlLimits.max) ||
    (lnUrlLimits.min && satoshis < lnUrlLimits.min) ||
    amountIsAboveMaxLimit(satoshis) ||
    amountIsBelowMinLimit(satoshis) ||
    amountBelowOnchainFee(satoshis) ||
    satoshis > availableBalance ||
    aspInfo.unreachable ||
    tryingToSelfSend ||
    Boolean(error) ||
    satoshis < 1 ||
    processing
  const buttonDisabled = isAssetSend
    ? assetSendDisabled || aspInfo.unreachable || tryingToSelfSend || Boolean(error) || processing
    : bitcoinSendDisabled

  if (scan) {
    return (
      <Scanner
        close={() => setScan(false)}
        label={t('common.general.recipAddress')}
        onData={setRecipient}
        onError={smartSetError}
      />
    )
  }

  const inputBalance = isAssetSend ? Number(selectedAssetBalance) : availableBalance

  // ── Asset pill ──
  const assetConfig = getAssetConfig(selectedAsset)
  const assetPillLabel = isAssetSend
    ? `${selectedAssetMetadata?.name ?? assetConfig?.name ?? assetTicker} - ${centsToUnits(selectedAssetBalance, selectedAssetDecimals)} ${getDisplayTicker(assetTicker)}`
    : `${assetConfig?.name ?? selectedAsset} - ${fromSatoshis(availableBalance)} BTC`
  const assetOptions: SendOption[] = ASSET_LIST.filter((asset) => !asset.comingSoon).map((asset) => ({
    id: asset.symbol,
    label: `${asset.name} ${getDisplayTicker(asset.symbol)}`,
    icon: <AssetIcon symbol={asset.symbol} size={40} />,
  }))

  // ── Sending network ──
  const assetSymbol = requireAssetConfig(selectedAsset).symbol
  const networkLabel = networkLabelFor(selectedMethod)
  const networkLogo = networkLogoFor(selectedMethod)
  const selectedNetworkConfig = getNetworkConfig(selectedMethod)

  const handleNetworkSelect = (choice: string) => {
    if (choice !== TRANSFER_METHOD.bank && (!usesAssetNetworks || choice === TRANSFER_METHOD.ark)) {
      switchMethod(choice as TransferMethod)
      return
    }
    leaveForNetwork(choice as SendNetworkChoice, assetSymbol, recipient)
  }

  // ── Info box ──
  const infoLines: SendInfoLine[] = [
    ...(selectedMethod === TRANSFER_METHOD.lightning && !invoice
      ? [{ icon: 'info' as const, text: t('placeholders.lightning.invoice') }]
      : []),
    ...termsLines,
    ...(methodFeeText ? [{ icon: 'fees' as const, text: methodFeeText }] : []),
    ...(deductFromAmount ? [{ icon: 'info' as const, text: t('common.notifications.send.feesDeduction') }] : []),
  ]

  const showShortcuts = selectedMethod !== TRANSFER_METHOD.lightning && !amountIsReadOnly && inputBalance > 0

  return (
    <>
      <Header text='' back />
      <Content>
        <Padded>
          <div className='v2-stack v2-stack--centered'>
            <ErrorMessage error={Boolean(error)} text={error} />

            {/* Amount Input - Hidden for Lightning since amount is in invoice */}
            {selectedMethod !== TRANSFER_METHOD.lightning ? (
              <InlineAmountInput
                variant='v2'
                value={amount || 0}
                onChange={(newAmount) => handleAmountChange(newAmount)}
                asset={selectedAsset}
                // Listed assets have a market price to toggle to fiat with; an
                // unlisted one (no ASSET_LIST row) has none
                allowFiat={!isAssetSend || Boolean(seededAssetSymbol)}
                onAssetAmountChange={isAssetSend ? handleAssetAmountChange : undefined}
                precision={isAssetSend ? selectedAssetDecimals : undefined}
                ticker={isAssetSend ? assetTicker : undefined}
                displayValue={isAssetSend ? centsToUnits(assetAmount, selectedAssetDecimals) : undefined}
                disabled={amountIsReadOnly}
              />
            ) : null}

            <div className='v2-stack v2-stack--centered v2-stack--loose'>
              <AssetPill
                symbol={selectedAsset}
                label={assetPillLabel}
                onClick={!isAssetSend || seededAssetSymbol ? () => setAssetSheetOpen(true) : undefined}
              />

              <div className='v2-stack'>
                {isAssetSend && !seededAssetSymbol && selectedAssetId && !isAssetVerified(selectedAssetId) ? (
                  <UnverifiedAssetNotice assetId={selectedAssetId} />
                ) : null}

                {/* An unlisted asset can only move over Arkade, so there's nothing to pick */}
                <NetworkField
                  label={networkLabel}
                  icon={<NetworkLogo logo={networkLogo} />}
                  onClick={isAssetSend && !seededAssetSymbol ? undefined : () => setNetworkSheetOpen(true)}
                />

                <AddressField
                  name='send-address'
                  value={recipient}
                  placeholder={t(selectedNetworkConfig?.addressPlaceholder ?? 'placeholders.addressFallback')}
                  onChange={handleRecipientChange}
                  onEnter={handleEnter}
                  onScan={() => setScan(true)}
                  onAddressBook={() =>
                    navigate(Pages.AppAddressBook, { selectionMode: true, returnTo: Pages.SendForm })
                  }
                />

                {/* Lightning Invoice Details */}
                {selectedMethod === TRANSFER_METHOD.lightning && invoice && satoshis ? (
                  <div className='v2-panel'>
                    <Text small color='var(--white70)'>
                      {t('common.notifications.send.invoiceDeets')}
                    </Text>
                    <div className='v2-panel__row'>
                      <Text small color='var(--white50)'>
                        {t('common.general.amount')}
                      </Text>
                      <Text small bold>
                        {prettyAmount(satoshis)}
                      </Text>
                    </div>
                  </div>
                ) : null}

                <SendInfoBox lines={infoLines} />
              </div>
            </div>

            {tryingToSelfSend ? (
              <div className='v2-full-width'>
                <Text centered small>
                  {/* The tag in the string must not be a void HTML element.
                      These used to say <link>, which the Trans parser treats as
                      void: it can't hold children, so the array form below
                      printed the tag as literal text and the object form
                      produced an empty <a> with the label outside it. */}
                  <Trans
                    i18nKey='common.notifications.send.rollOverVTXO'
                    components={{
                      a: <a onClick={gotoRollover} />,
                    }}
                  />
                </Text>
              </div>
            ) : null}
          </div>
        </Padded>
      </Content>
      <ButtonsOnBottom>
        <div className='v2-stack'>
          <Button
            onClick={handleContinue}
            label={label}
            icon={<ConfirmIcon disabled={buttonDisabled} />}
            disabled={buttonDisabled}
            {...CONFIRM_BUTTON_PROPS}
          />
          {showShortcuts ? <AmountShortcuts onPick={handlePercentage} /> : null}
        </div>
      </ButtonsOnBottom>
      <OptionSheet
        isOpen={assetSheetOpen}
        onClose={() => setAssetSheetOpen(false)}
        onSelect={(id) => handleAssetSelect(id as AssetSymbol)}
        options={assetOptions}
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
        title={t('components.send.selectNetwork')}
      />
    </>
  )
}
