import { ReactNode, createContext, useContext, useEffect, useReducer, useRef, useState } from 'react'
import {
  ArkNote,
  ServiceWorkerWallet,
  NetworkName,
  SingleKey,
  MnemonicIdentity,
  AssetDetails,
  WalletBalance,
  IVtxoManager,
  migrateWalletRepository,
  getMigrationStatus,
  rollbackMigration,
  IndexedDBWalletRepository,
  IndexedDBContractRepository,
  type Identity,
} from '@arkade-os/sdk'
import {
  clearStorage,
  readWalletFromStorage,
  saveWalletToStorage,
  saveAssetMetadataToStorage,
  readAssetMetadataFromStorage,
  CachedAssetDetails,
  ASSET_METADATA_TTL_MS,
} from '../lib/storage'
import { NavigationContext, Pages } from './navigation'
import { getRestApiExplorerURL } from '../lib/explorers'
import { getBalance, getTxHistory, getVtxos, settleBoardingUtxos, settleVtxos } from '../lib/asp'
import { boardingAwareTotal } from '../lib/boardingBalance'
import { AspContext } from './asp'
import { NotificationsContext } from './notifications'
import { FlowContext } from './flow'
import { arkNoteInUrl } from '../lib/arknote'
import { deepLinkInUrl, clearDeepLinkFromUrl } from '../lib/deepLink'
import { parseKycDeepLink } from '../lib/kyc'
import { consoleError } from '../lib/logs'
import { Tx, Vtxo, Wallet } from '../lib/types'
import { nsecToPrivateKey, getPrivateKey, noUserDefinedPassword } from '../lib/privateKey'
import { hasMnemonic, getMnemonic } from '../lib/mnemonic'
import { calcBatchLifetimeMs, calcNextRollover } from '../lib/wallet'
import { hex } from '@scure/base'
import * as secp from '@noble/secp256k1'
import { ConfigContext } from './config'
import { defaultPassword, getDelegateUrl, isDelegationEnabled, maxPercentage } from '../lib/constants'
import { setLoadingStatus } from '../lib/loadingStatus'
import { assetSwapRepository, type WalletAssetSwap } from '../lib/swapRepository'
import { assetSwapResolver } from '../lib/activity/assetSwapResolver'
import { fetchRegistryIds, getCachedRegistryIds, mergeVerifiedIds } from '../lib/assetRegistry'


// Thrown by initWallet when we refuse to boot the service worker because the
// Arkade server is unreachable. Unlock.tsx inspects this to show a useful
// error instead of a misleading "Invalid password". Not an SDK/crypto
// failure, so we keep a stable `code` for callers rather than relying on
// message-matching.
export class ArkadeUnreachableError extends Error {
  readonly code = 'ARKADE_UNREACHABLE'
  constructor(url: string) {
    super(`Arkade server unreachable at ${url || '(no url)'}`)
    this.name = 'ArkadeUnreachableError'
  }
}
import { AssetIconApprovalManager } from '../lib/assetIconApproval'
import { IndexedDBStorageAdapter } from '@arkade-os/sdk/adapters/indexedDB'
import { Indexer } from '../lib/indexer'
import { useTranslation } from 'react-i18next'
import { createRequestGeneration } from '../lib/requestGeneration'
import { clearEsimKey, setEsimKey } from '../lib/esimKey'

const SERVICE_WORKER_ACTIVATION_TIMEOUT_MS = 5_000
const MESSAGE_BUS_INIT_TIMEOUT_MS = 30_000
// While the explorer lags a boarding batch: re-read every 3s for up to a minute
const BOARDING_RECHECK_MS = 3_000
const MAX_BOARDING_RECHECKS = 20

interface InitSvcWorkerWalletParams {
  arkServerUrl: string
  esploraUrl?: string
  identity: Identity
  skipMigration?: boolean
  retryCount?: number
  maxRetries?: number
  delegatorUrl?: string
}

const defaultWallet: Wallet = {
  network: '',
  nextRollover: 0,
}

export type WalletAuthState = 'unknown' | 'passwordless' | 'locked' | 'authenticated'

/**
 * True when the wallet secret still decrypts with `defaultPassword`, i.e. the
 * user never chose a lock. Shared by the boot check and `refreshAuthState` so
 * both answer the question the same way.
 */
const detectPasswordState = async (): Promise<boolean> => {
  if (hasMnemonic()) {
    try {
      await getMnemonic(defaultPassword)
      return true // passwordless
    } catch {
      return false // has custom password
    }
  }
  return noUserDefinedPassword()
}

interface WalletContextProps {
  initWallet: (credentials: { mnemonic?: string; privateKey?: Uint8Array }) => Promise<void>
  lockWallet: () => Promise<void>
  resetWallet: () => Promise<void>
  settlePreconfirmed: () => Promise<void>
  boardDeposits: () => Promise<void>
  unlockWallet: (password: string) => Promise<void>
  refreshAuthState: () => Promise<void>
  updateWallet: (w: Wallet | ((prev: Wallet) => Wallet)) => void
  isLocked: () => Promise<boolean>
  reloadWallet: (svcWallet?: ServiceWorkerWallet) => Promise<void>
  restartWallet: (delegateEnabled?: boolean) => Promise<void>
  wallet: Wallet
  walletLoaded: boolean
  svcWallet: ServiceWorkerWallet | undefined
  vtxoManager: IVtxoManager | undefined
    /** Set by the asset-swaps provider, which owns the records. This provider
   * merges them into `txs`; the dependency runs one way, so they travel up
   * rather than being read back down. */
  setAssetSwaps: (swaps: WalletAssetSwap[]) => void
  txs: Tx[]
  vtxos: { spendable: Vtxo[]; spent: Vtxo[] }
  /** Everything the wallet holds in BTC, for display: includes boarding and
   * recoverable funds and the sats under assets. Not what can be spent. */
  balance: WalletBalance['total']
  /** BTC that can be spent offchain now (the SDK's `available`). It leaves out
   * one dust carrier (the server's dust amount) while the wallet holds assets,
   * so spending all of it can't take the sats the assets travel on. Use this,
   * not `balance`, for max amounts and balance checks. */
  spendableBalance: WalletBalance['available']
  assetBalances: WalletBalance['assets']
  assetMetadataCache: Map<string, CachedAssetDetails>
  setCacheEntry: (assetId: string, details: AssetDetails) => CachedAssetDetails
  iconApprovalManager: AssetIconApprovalManager
  isAssetVerified: (assetId?: string) => boolean
  dataReady: boolean
  loadError: string | null
  dismissLoadError: () => void
  authState: WalletAuthState
  initialized?: boolean
  synced: boolean
}

export const WalletContext = createContext<WalletContextProps>({
  initWallet: () => Promise.resolve(),
  lockWallet: () => Promise.resolve(),
  resetWallet: () => Promise.resolve(),
  settlePreconfirmed: () => Promise.resolve(),
  boardDeposits: () => Promise.resolve(),
  unlockWallet: () => Promise.resolve(),
  refreshAuthState: () => Promise.resolve(),
  updateWallet: () => {},
  reloadWallet: () => Promise.resolve(),
  restartWallet: () => Promise.resolve(),
  wallet: defaultWallet,
  walletLoaded: false,
  svcWallet: undefined,
  vtxoManager: undefined,
  isLocked: () => Promise.resolve(true),
  balance: 0,
  spendableBalance: 0,
  assetBalances: [],
  assetMetadataCache: new Map(),
  setCacheEntry: () => ({ cachedAt: 0 }) as CachedAssetDetails,
  iconApprovalManager: new AssetIconApprovalManager(),
  isAssetVerified: () => true,
  dataReady: false,
  loadError: null,
  dismissLoadError: () => {},
  authState: 'unknown',
  setAssetSwaps: () => {},
  txs: [],
  vtxos: { spendable: [], spent: [] },
  synced: false,
})

export const WalletProvider = ({ children }: { children: ReactNode }) => {
  const { aspInfo } = useContext(AspContext)
  const { config, updateConfig } = useContext(ConfigContext)
  const { navigate } = useContext(NavigationContext)
  const { setNoteInfo, noteInfo, setDeepLinkInfo, deepLinkInfo, setKycAuthParams } = useContext(FlowContext)
  const { notifyTxSettled } = useContext(NotificationsContext)

  const [txs, setTxs] = useState<Tx[]>([])
  const [balance, setBalance] = useState(0)
  const [spendableBalance, setSpendableBalance] = useState(0)
  const [wallet, setWallet] = useState(() => readWalletFromStorage() ?? defaultWallet)
  const walletLoaded = true
  const [initialized, setInitialized] = useState<boolean>(false)
  const [svcWallet, setSvcWallet] = useState<ServiceWorkerWallet>()
  const [dataReady, setDataReady] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [authState, setAuthState] = useState<WalletAuthState>('unknown')
  const [synced, setSynced] = useState(false)
  const [vtxos, setVtxos] = useState<{ spendable: Vtxo[]; spent: Vtxo[] }>({ spendable: [], spent: [] })
  const [assetBalances, setAssetBalances] = useState<WalletBalance['assets']>([])
  const [assetSwaps, setAssetSwaps] = useState<WalletAssetSwap[]>([])
  // Bumped whenever the verified set changes, so consumers of isAssetVerified re-render.
  const [, bumpVerifiedAssets] = useReducer((n: number) => n + 1, 0)


  const [vtxoManager, setVtxoManager] = useState<IVtxoManager>()

  const hasLoadedOnce = useRef(false)
  const boardingRecheckRef = useRef<ReturnType<typeof setTimeout>>()
  const boardingRechecks = useRef(0)
  const listeningForServiceWorker = useRef(false)
  const syncedRef = useRef(false)

  // read wallet from storage
  const assetMetadataCache = useRef<Map<string, CachedAssetDetails>>(readAssetMetadataFromStorage() ?? new Map())
  const iconApprovalManager = useRef(new AssetIconApprovalManager()).current
  const statusPingInterval = useRef<ReturnType<typeof setInterval>>()
  const reloadTimerRef = useRef<ReturnType<typeof setTimeout>>()
  const reloadGenerationRef = useRef(createRequestGeneration())
  const swMessageHandlerRef = useRef<(event: MessageEvent) => void>()
  const reinitInProgress = useRef(false)
  const boardingInFlight = useRef(false)
  const initAbortRef = useRef<AbortController | null>(null)
  const reinitSvcWalletRef = useRef<((identity: Identity) => Promise<void>) | null>(null)
  const {t} = useTranslation()

  // Each init gets its own AbortSignal; lock/reset aborts the current signal
  // with 'lock-reset' so stale paths can decide whether to tear down the SW.
  // A new init aborts the previous with 'init', which means "abandon, don't clear".
  const startInitSession = (): AbortSignal => {
    initAbortRef.current?.abort('init')
    initAbortRef.current = new AbortController()
    return initAbortRef.current.signal
  }

  const abortInitSession = () => {
    initAbortRef.current?.abort('lock-reset')
    initAbortRef.current = null
  }

  const clearIfLockReset = async (svcWallet: ServiceWorkerWallet, signal: AbortSignal) => {
    if (!signal.aborted || signal.reason !== 'lock-reset') return
    try {
      await svcWallet.clear()
    } catch (err) {
      consoleError(err, 'Error clearing stale service worker wallet')
    }
  }

  const removeServiceWorkerMessageHandler = (handler = swMessageHandlerRef.current) => {
    if (!handler) return
    navigator.serviceWorker.removeEventListener('message', handler)
    if (swMessageHandlerRef.current === handler) swMessageHandlerRef.current = undefined
  }

  const setCacheEntry = (assetId: string, details: AssetDetails): CachedAssetDetails => {
    const hasIcon = !!details.metadata?.icon
    const moderated =
      hasIcon && !iconApprovalManager.isApproved(assetId)
        ? { ...details, metadata: { ...details.metadata, icon: undefined } }
        : details
    const entry: CachedAssetDetails = { ...moderated, cachedAt: Date.now(), hasIcon }
    assetMetadataCache.current.set(assetId, entry)
    saveAssetMetadataToStorage(assetMetadataCache.current)
    return entry
  }

  // wallet is read synchronously in useState initializer above

  const devNsec = import.meta.env.VITE_DEV_NSEC as string | undefined
  const isDevAutoInit = import.meta.env.DEV && Boolean(devNsec)
  const [devAutoInitFailed, setDevAutoInitFailed] = useState(false)

  // dev-only: auto-initialize wallet from VITE_DEV_NSEC, bypassing onboarding and unlock
  useEffect(() => {
    if (!isDevAutoInit || !devNsec || devAutoInitFailed) return
    if (initialized) return
    if (!aspInfo.url) return

    const autoInit = async () => {
      try {
        const privateKey = nsecToPrivateKey(devNsec)
        await initWallet({ privateKey })
        setAuthState('authenticated')
      } catch (err) {
        consoleError(err, 'Dev auto-init failed')
        setDevAutoInitFailed(true)
      }
    }

    autoInit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aspInfo.url, initialized, devAutoInitFailed])

  useEffect(() => {
    // skip auth check when dev auto-init will handle it
    if (isDevAutoInit && !devAutoInitFailed) {
      if (!initialized) return
      setAuthState('authenticated')
      return
    }

    if (!wallet.pubkey) {
      setAuthState('authenticated')
      return
    }

    let cancelled = false
    setAuthState('unknown')

    // This check is async (PBKDF2), so it can still be in flight when the wallet
    // is booted with the real secret — during a restore, where the lock setup
    // follows immediately. Never let a stale result downgrade an already
    // authenticated session, or App would bounce the user back into the setup.
    const applyDetected = (next: WalletAuthState) => {
      if (cancelled) return
      setAuthState((prev) => (prev === 'authenticated' ? prev : next))
    }

    detectPasswordState()
      .then((noPassword) => applyDetected(noPassword ? 'passwordless' : 'locked'))
      .catch(() => applyDetected('locked'))

    return () => {
      cancelled = true
    }
  }, [wallet.pubkey])

  // reload wallet as soon as we have a service worker wallet available
  useEffect(() => {
    if (svcWallet) reloadWallet().catch(consoleError)
  }, [svcWallet])

  // If the wallet loaded with no transactions and no balance, the service worker
  // won't fire VTXO_UPDATE (nothing to report). Mark as synced after a short delay
  // so we don't spin indefinitely on a genuinely empty wallet.
  useEffect(() => {
    if (!dataReady || synced || balance > 0 || txs.length > 0) return
    const timer = setTimeout(() => {
      if (!syncedRef.current) {
        syncedRef.current = true
        setSynced(true)
      }
    }, 5_000)
    return () => clearTimeout(timer)
  }, [dataReady, synced, balance, txs.length])

  // calculate thresholdMs and next rollover
  useEffect(() => {
    if (!initialized || !vtxos || !svcWallet) return
    const computeThresholds = async () => {
      try {
        const allVtxos = await svcWallet.getVtxos({ withRecoverable: true })
        const batchLifetimeMs = await calcBatchLifetimeMs(allVtxos, new Indexer(aspInfo))
        const thresholdMs = Math.floor((batchLifetimeMs * maxPercentage) / 100)
        const nextRollover = await calcNextRollover(vtxos.spendable, svcWallet, aspInfo)
        updateWallet((prev) => ({ ...prev, nextRollover, thresholdMs }))
      } catch (err) {
        consoleError(err, 'Error computing rollover thresholds')
      }
    }
    computeThresholds()
  }, [initialized, vtxos, svcWallet, aspInfo])

  // Verified asset ids: this build's wrapped assets plus the asset registries.
  // Seeded synchronously from the built-in ids and the last cached registries so
  // our own assets never flash "Unverified", then refreshed from the network.
  useEffect(() => {
    const network = aspInfo.network as NetworkName | undefined
    if (!network) return
    let cancelled = false
    const apply = (registryIds: string[]) => {
      iconApprovalManager.setVerifiedAssets(mergeVerifiedIds(registryIds))
      bumpVerifiedAssets()
    }
    apply(getCachedRegistryIds(network))
    fetchRegistryIds(network)
      .then((ids) => {
        if (!cancelled) apply(ids)
      })
      .catch((err) => consoleError(err, 'Failed to fetch verified asset registry'))
    return () => {
      cancelled = true
    }
  }, [aspInfo.network])

  const isAssetVerified = (assetId?: string): boolean => !assetId || iconApprovalManager.isVerified(assetId)

  // if ark note is present in the URL, decode it and set the note info
  useEffect(() => {
    const dlInfo = deepLinkInUrl()
    if (dlInfo) {
      setDeepLinkInfo(dlInfo)
    }
    const note = arkNoteInUrl()
    if (note) {
      try {
        const { value } = ArkNote.fromString(note)
        setNoteInfo({ note, satoshis: value })
      } catch (err) {
        consoleError(err, 'error decoding ark note ')
      }
    }
    // Clear deep link from URL after processing
    clearDeepLinkFromUrl()
  }, [])

  useEffect(() => {
    // Precedence is given to NoteInfo, but they are mutually exclusive because depend on window.location.hash
    if (!initialized || !dataReady) return
    if (noteInfo.satoshis) {
      // if voucher present, go to redeem page
      navigate(Pages.NotesRedeem)
      return
    }
    // if no deep link, don't navigate (let other effects handle default navigation)
    if (!deepLinkInfo?.appId) return

    // if app url is present, navigate to it
    if (!deepLinkInfo?.appId) return
    switch (deepLinkInfo?.appId) {
      case 'lendasat':
        navigate(Pages.AppLendasat)
        break
      case 'satora':
        navigate(Pages.AppSatora)
        break
      case 'kyc': {
        // Handle KYC deep link: pass auth params and navigate to Verification page
        const kycParams = deepLinkInfo.query ? parseKycDeepLink(deepLinkInfo.query) : null
        if (kycParams) {
          setKycAuthParams(kycParams)
        }
        navigate(Pages.SettingsKYC)
        break
      }
      default:
        navigate(Pages.Wallet)
    }
  }, [initialized, dataReady, noteInfo.satoshis, deepLinkInfo])

  const reloadWallet = async (swWallet = svcWallet) => {
    if (!swWallet) return
    const generation = reloadGenerationRef.current.begin()
    const isFirstLoad = !hasLoadedOnce.current
    if (isFirstLoad) setLoadError(null)
    try {
      if (isFirstLoad) setLoadingStatus(t('lib.wallet.fetchCoins'))
      const [vtxos, txs, sdkBalance] = await Promise.all([
        getVtxos(swWallet),
        getTxHistory(swWallet, assetSwaps),
        getBalance(swWallet),
      ])
      const { assets } = sdkBalance
      // Don't count a deposit twice while the explorer lags the batch that
      // boarded it (see lib/boardingBalance).
      const { total, lagging } = await boardingAwareTotal(
        sdkBalance,
        vtxos.spendable,
        getRestApiExplorerURL(aspInfo.network as NetworkName),
      )
      if (isFirstLoad) setLoadingStatus(t('lib.wallet.fetchTrans'))
      if (isFirstLoad) setLoadingStatus(t('lib.wallet.updBal'))
      // prefetch asset metadata before triggering re-renders
      if (isFirstLoad && assets.length > 0) setLoadingStatus(t('lib.wallet.loadingMeta'))
      const metadata = await Promise.all(assets.map(async (ab) => {
        const cached = assetMetadataCache.current.get(ab.assetId)
        if (cached && Date.now() - cached.cachedAt < ASSET_METADATA_TTL_MS) return
        try {
          return await swWallet.assetManager.getAssetDetails(ab.assetId)
        } catch (err) {
          consoleError(err, `error prefetching metadata for ${ab.assetId}`)
        }
      }))
      if (!reloadGenerationRef.current.isCurrent(generation)) return
      for (let index = 0; index < metadata.length; index++) {
        const details = metadata[index]
        if (details) setCacheEntry(assets[index].assetId, details)
      }
      setBalance(total)
      setSpendableBalance(sdkBalance.available)
      setAssetBalances(assets)
      // Re-read until the explorer catches up. Usually the explorer seeing the
      // boarding spend fires a UTXO_UPDATE that reloads anyway, but a batch
      // that didn't board this deposit never touches the boarding address.
      clearTimeout(boardingRecheckRef.current)
      if (lagging && boardingRechecks.current < MAX_BOARDING_RECHECKS) {
        boardingRechecks.current++
        boardingRecheckRef.current = setTimeout(() => reloadWallet(swWallet), BOARDING_RECHECK_MS)
      } else if (!lagging) {
        boardingRechecks.current = 0
      }
      if (assets.length > 0 && !config.apps.assets.enabled) {
        updateConfig({ ...config, apps: { ...config.apps, assets: { enabled: true } } })
      }
      setVtxos(vtxos)
      setTxs(txs)
      if (!hasLoadedOnce.current) {
        hasLoadedOnce.current = true
        setDataReady(true)
      }
    } catch (err) {
      if (!reloadGenerationRef.current.isCurrent(generation)) return
      consoleError(err, 'Error reloading wallet')
      if (!hasLoadedOnce.current) {
        setLoadError(t('lib.wallet.unableLoadWall'))
      }
    }
  }

  const assetSwapsRef = useRef(assetSwaps)
  useEffect(() => {
    if (assetSwapsRef.current === assetSwaps) return
    assetSwapsRef.current = assetSwaps
    if (dataReady) reloadWallet().catch((err) => consoleError(err, 'Error reloading wallet after swap update'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetSwaps])

  const dismissLoadError = () => {
    setLoadError(null)
    hasLoadedOnce.current = true
    setDataReady(true)
  }

  const initSvcWorkerWallet = async (params: InitSvcWorkerWalletParams): Promise<boolean> => {
    const signal = startInitSession()
    return runInitAttempt(signal, params.identity, params)
  }

  // Retries inherit the signal minted by the top-level call so a lock/reset
  // that fires between retries is observable via signal.aborted.
  const runInitAttempt = async (
    signal: AbortSignal,
    identity: Identity,
    params: InitSvcWorkerWalletParams,
  ): Promise<boolean> => {
    const { arkServerUrl, esploraUrl, skipMigration = false, retryCount = 0, maxRetries = 2, delegatorUrl } = params
    try {
      setLoadingStatus(t('lib.wallet.startWall'))
      const walletRepository = new IndexedDBWalletRepository()
      const contractRepository = new IndexedDBContractRepository()

      // Zombie SW detection and IndexedDB warmup are independent — run them
      // concurrently. The zombie ping timeout is 500ms: alive workers respond
      // in <10ms, so anything slower is dead.
      const zombieCheck = (async () => {
        const existingReg = await navigator.serviceWorker.getRegistration()
        const active = existingReg?.active
        if (active) {
          const alive = await new Promise<boolean>((resolve) => {
            const channel = new MessageChannel()
            const timer = setTimeout(() => {
              channel.port1.close()
              resolve(false)
            }, 500)
            channel.port1.onmessage = (event) => {
              clearTimeout(timer)
              channel.port1.close()
              resolve(event.data?.type === 'PONG')
            }
            active.postMessage({ type: 'PING' }, [channel.port2])
          })
          if (!alive) {
            await existingReg.unregister()
          }
        }
      })()

      await Promise.all([walletRepository.getWalletState(), zombieCheck])
      setLoadingStatus('Connecting to service worker...')

      const svcWallet = await ServiceWorkerWallet.setup({
        serviceWorkerPath: '/wallet-service-worker.mjs',
        identity,
        arkServerUrl,
        esploraUrl,
        delegatorUrl,
        walletMode: 'static',
        storage: { walletRepository, contractRepository },
        serviceWorkerActivationTimeoutMs: SERVICE_WORKER_ACTIVATION_TIMEOUT_MS,
        messageBusTimeoutMs: MESSAGE_BUS_INIT_TIMEOUT_MS,
        messageTimeouts: {
          SETTLE: 60_000,
          SEND: 60_000,
        },
        settlementConfig: { vtxoThreshold: wallet.thresholdMs ? Math.floor(wallet.thresholdMs / 1000) : 1 },
      })

      svcWallet.activity.use(assetSwapResolver())

      if (!skipMigration) {
        setLoadingStatus(t('lib.wallet.migrateData'))
        try {
          const oldStorage = new IndexedDBStorageAdapter('arkade-service-worker')
          const walletStatus = await getMigrationStatus('wallet', oldStorage)
          if (walletStatus !== 'not-needed') {
            if (walletStatus === 'pending' || walletStatus === 'in-progress') {
              const arkAddress = await svcWallet.getAddress()
              const boardingAddress = await svcWallet.getBoardingAddress()
              try {
                await migrateWalletRepository(oldStorage, svcWallet.walletRepository, {
                  offchain: [arkAddress],
                  onchain: [boardingAddress],
                })
              } catch (err) {
                await rollbackMigration('wallet', oldStorage)
                throw err
              }
            }
          }
        } catch (err) {
          consoleError(err, 'Error migrating wallet repository')
        }
      }

      const vtxoMgr = await svcWallet.getVtxoManager()
      const { walletInitialized } = await svcWallet.getStatus()

      // Single checkpoint before any state/listener commits. Migration and
      // getVtxoManager/getStatus are side-effect-free w.r.t. React/DOM, so
      // running them after an abort is wasteful but safe.
      if (signal.aborted) {
        await clearIfLockReset(svcWallet, signal)
        return false
      }

      // Prevent an in-flight reload for the previous wallet from committing.
      reloadGenerationRef.current.begin()
      setSvcWallet(svcWallet)
      setVtxoManager(vtxoMgr)
      setInitialized(walletInitialized)

      // Cancel any pending reload from a previous wallet instance
      clearTimeout(reloadTimerRef.current)
      clearTimeout(boardingRecheckRef.current)
      boardingRechecks.current = 0

      // handle messages from the service worker
      // we listen for UTXO/VTXO updates to refresh the tx history and balance
      const handleServiceWorkerMessages = (event: MessageEvent) => {
        if (event.data && ['VTXO_UPDATE', 'UTXO_UPDATE'].includes(event.data.type)) {
          // Debounced reload: short delay lets the indexer update its cache.
          // If multiple updates arrive in quick succession, only the last
          // one triggers a reload (avoids redundant fetches).
          clearTimeout(reloadTimerRef.current)
          reloadTimerRef.current = setTimeout(() => reloadWallet(svcWallet), 1000)
        }
      }

      if (swMessageHandlerRef.current) {
        removeServiceWorkerMessageHandler(swMessageHandlerRef.current)
      }
      navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessages)
      swMessageHandlerRef.current = handleServiceWorkerMessages

      // ping the service worker wallet status every 1 second
      const pingIntervalMs = 1_000
      if (statusPingInterval.current) clearInterval(statusPingInterval.current)
      let consecutivePingFailures = 0
      let pingInProgress = false
      statusPingInterval.current = setInterval(async () => {
        if (pingInProgress) return
        pingInProgress = true
        try {
          const statusTimeout = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('status ping timed out')), 3_000),
          )
          const { walletInitialized } = await Promise.race([svcWallet.getStatus(), statusTimeout])
          consecutivePingFailures = 0
          if (!signal.aborted) setInitialized(walletInitialized)
        } catch (err) {
          consoleError(err, 'Error pinging wallet status')
          consecutivePingFailures++
          // Guard with signal so a stale in-flight ping from a dead session
          // cannot clear the new session's interval or trigger a reinit.
          if (consecutivePingFailures >= 3 && !signal.aborted) {
            clearInterval(statusPingInterval.current)
            reinitSvcWalletRef.current?.(identity)
          }
        } finally {
          pingInProgress = false
        }
      }, pingIntervalMs)

      // Renew expiring coins on startup (non-delegate mode only).
      // When delegation is enabled, the SDK's VtxoManager auto-delegates
      // via onContractEvent, so no wallet-side call is needed.
      if (!(config.delegate && isDelegationEnabled())) {
        vtxoMgr.renewVtxos().catch(() => {})
      }
      boardDeposits(svcWallet)
      return true
    } catch (err) {
      if (signal.aborted) return false

      const isTimeoutError =
        err instanceof Error &&
        (err.message.includes('Service worker activation timed out') || err.message.includes('MessageBus timed out'))

      if (isTimeoutError && retryCount < maxRetries) {
        // exponential backoff: wait 1s, 2s, 4s, 8s, 16s for each retry
        const delay = Math.pow(2, retryCount) * 1000
        setLoadingStatus(t('lib.wallet.retryConn'))
        consoleError(
          new Error(
            `Service worker activation timed out, retrying in ${delay}ms (attempt ${retryCount + 1}/${maxRetries})`,
          ),
          'Service worker activation retry',
        )
        await new Promise((resolve) => setTimeout(resolve, delay))
        if (signal.aborted) return false
        return runInitAttempt(signal, identity, { ...params, retryCount: retryCount + 1 })
      }

      // If we are here, either retries are exhausted or it's a different error.
      // When the SW is permanently unresponsive (all retries exhausted), unregister
      // it so the next page load gets a fresh registration instead of reusing the
      // broken activation. This makes the one-time reload recovery effective.
      if (isTimeoutError && retryCount >= maxRetries) {
        try {
          const reg = await navigator.serviceWorker.getRegistration()
          if (reg) await reg.unregister()
        } catch {
          // best-effort cleanup
        }
      }

      // Surface the failure so the unlock flow cannot proceed silently without an initialized wallet.
      throw err
    }
  }

  const isMainnet = (network: NetworkName | string): boolean =>
    network !== 'testnet' && network !== 'mutinynet' && network !== 'signet' && network !== 'regtest'

  const initWallet = async (credentials: { mnemonic?: string; privateKey?: Uint8Array }) => {
    const arkServerUrl = aspInfo.url
    const network = aspInfo.network as NetworkName
    const esploraUrl = getRestApiExplorerURL(network)

    let identity: Identity
    let pubkey: string

    const delegatorUrl = config.delegate && isDelegationEnabled() ? getDelegateUrl().url : undefined

    if (credentials.mnemonic) {
      const mnemonicIdentity = MnemonicIdentity.fromMnemonic(credentials.mnemonic, { isMainnet: isMainnet(network) })
      identity = mnemonicIdentity
      pubkey = hex.encode(await mnemonicIdentity.compressedPublicKey())
      updateConfig({ ...config, pubkey })
    } else if (credentials.privateKey) {
      identity = SingleKey.fromPrivateKey(credentials.privateKey)
      pubkey = hex.encode(secp.getPublicKey(credentials.privateKey))
      updateConfig({ ...config, pubkey })
    } else {
      throw new Error('Either mnemonic or privateKey must be provided')
    }
    // The eSIM key is derived from the same secret and kept in memory only
    // until the wallet locks (lib/esimKey.ts). A failure here must not stop
    // the wallet from opening: only eSIM purchases need it.
    try {
      setEsimKey(credentials, isMainnet(network))
    } catch (err) {
      consoleError(err, 'Could not derive the eSIM key')
    }

    const didInit = await initSvcWorkerWallet({
      identity,
      arkServerUrl,
      esploraUrl,
      delegatorUrl,
    })
    if (!didInit) return
    // Functional update, not `{ ...wallet, ... }`. This runs after awaits, so the
    // `wallet` captured in this closure can be older than what is actually in
    // state — spreading it wrote a stale snapshot over the top and, because
    // updateWallet also persists, wiped the newer fields from storage too.
    // That is how enabling biometrics used to lose `lockedByBiometrics` and
    // `passkeyId`: InitBiometric set them, then unlockWallet -> initWallet
    // landed here and overwrote them, leaving a wallet encrypted under the
    // passkey password but with no record that a passkey existed.
    updateWallet((prev) => ({ ...prev, network, pubkey }))
    setInitialized(true)
    // Booting the wallet means the caller held the real secret, so the session
    // is authenticated. InitConnect calls this directly rather than going
    // through unlockWallet; without this the state stayed at whatever the boot
    // check found. After onboarding re-encrypts with the chosen password that
    // stale 'passwordless' made App bounce the user straight back into the lock
    // setup, which then tried to decrypt with defaultPassword and threw.
    setAuthState('authenticated')
  }

  /**
   * Re-derive the auth state from what is actually in storage. Needed because
   * the boot check keys off `wallet.pubkey`, which does not change when the
   * secret is re-encrypted under a new password.
   */
  const refreshAuthState = async () => {
    if (!wallet.pubkey) return setAuthState('authenticated')
    try {
      setAuthState((await detectPasswordState()) ? 'passwordless' : 'locked')
    } catch {
      setAuthState('locked')
    }
  }

  const unlockWallet = async (password: string) => {
    try {
      if (hasMnemonic()) {
        const mnemonic = await getMnemonic(password)
        setAuthState('authenticated')
        await initWallet({ mnemonic })
      } else {
        const privateKey = await getPrivateKey(password)
        setAuthState('authenticated')
        await initWallet({ privateKey })
      }
    } catch (err) {
      setAuthState('locked')
      if (err instanceof DOMException) throw new Error('Invalid password')
      throw err instanceof Error ? err : new Error('Invalid password')
    }
  }

  /**
   * Reinitialize the service-worker wallet in-place so runtime config changes
   * (e.g., delegate on/off) take effect without forcing a lock/unlock cycle.
   * Keeps local tx/balance state; just rebuilds the SW wallet with the current
   * delegatorUrl flag.
   */
  const restartWallet = async (delegateEnabled = config.delegate) => {
    if (!svcWallet) return
    const identity = svcWallet.identity as Identity
    const arkServerUrl = aspInfo.url
    const esploraUrl = getRestApiExplorerURL(aspInfo.network as NetworkName) ?? ''
    const delegatorUrl = delegateEnabled && isDelegationEnabled() ? getDelegateUrl().url : undefined
    await initSvcWorkerWallet({
      identity,
      arkServerUrl,
      esploraUrl,
      delegatorUrl,
      skipMigration: true,
    })
  }

  // Self-heal when the SW dies: re-run setup with the existing identity so
  // SwapsProvider and other consumers re-bind via setSvcWallet, instead of
  // reloading the page (which would discard FlowProvider state and UI context).
  // Identity is passed in by the caller because the setInterval that triggers
  // reinit captures this closure from the render before svcWallet state was
  // populated.
  const reinitSvcWallet = async (identity: Identity) => {
    if (reinitInProgress.current) return
    reinitInProgress.current = true
    try {
      const arkServerUrl = aspInfo.url
      const esploraUrl = getRestApiExplorerURL(aspInfo.network as NetworkName) ?? ''
      const delegatorUrl = config.delegate && isDelegationEnabled() ? getDelegateUrl().url : undefined
      const initialized = await initSvcWorkerWallet({
        identity,
        arkServerUrl,
        esploraUrl,
        delegatorUrl,
        skipMigration: true,
      })
      if (!initialized) return
    } catch (err) {
      consoleError(err, 'SW reinit failed; falling back to full reload')
      window.location.reload()
    } finally {
      reinitInProgress.current = false
    }
  }

  useEffect(() => {
    reinitSvcWalletRef.current = reinitSvcWallet
  })

  const lockWallet = async () => {
    abortInitSession()
    clearEsimKey()
    if (!svcWallet) throw new Error('Service worker not initialized')
    if (statusPingInterval.current) clearInterval(statusPingInterval.current)
    statusPingInterval.current = undefined
    clearTimeout(reloadTimerRef.current)
    reloadTimerRef.current = undefined
    removeServiceWorkerMessageHandler()
    await svcWallet.clear()
    setAuthState('locked')
    setInitialized(false)
    setDataReady(false)
    setSynced(false)
    syncedRef.current = false
    hasLoadedOnce.current = false
  }

  const resetWallet = async () => {
    abortInitSession()
    clearEsimKey()
    if (statusPingInterval.current) clearInterval(statusPingInterval.current)
    statusPingInterval.current = undefined
    clearTimeout(reloadTimerRef.current)
    reloadTimerRef.current = undefined
    removeServiceWorkerMessageHandler()
    if (!svcWallet) throw new Error('Service worker not initialized')
    await clearStorage()
    // swap records outlive localStorage now: without this a reset leaves the
    // previous wallet's swaps in the activity list. Never fatal — a reset that
    // aborted here would leave the wallet itself half-cleared, which is worse
    // than stale swap rows.
    await assetSwapRepository.clear().catch((err) => consoleError(err, 'failed to clear swap records'))
    setAssetSwaps([])
    await svcWallet.clear()
    await svcWallet.walletRepository.clear()
    await svcWallet.contractRepository.clear()
    await svcWallet.walletRepository.clear()
    await svcWallet.contractRepository.clear()
    setDataReady(false)
    setSynced(false)
    syncedRef.current = false
    hasLoadedOnce.current = false
  }

  const settlePreconfirmed = async () => {
    if (!svcWallet || !vtxoManager) throw new Error('Service worker not initialized')
    await settleVtxos(svcWallet, vtxoManager, aspInfo.dust, wallet.thresholdMs)
    notifyTxSettled()
  }

  // Chimera requirement: confirmed on-chain deposits (peg-ins) board
  // automatically on app start and on pull-to-refresh, so users never meet a
  // "Complete boarding" button. Upstream Arkade dropped its equivalent and an
  // upstream merge silently carried that over — keep this when merging.
  // Never throws: a failed attempt is retried on the next start or refresh.
  const boardDeposits = async (swWallet = svcWallet) => {
    if (!swWallet || boardingInFlight.current) return
    boardingInFlight.current = true
    try {
      if (await settleBoardingUtxos(swWallet, aspInfo.dust)) {
        notifyTxSettled()
        await reloadWallet(swWallet)
      }
    } catch (err) {
      consoleError(err, 'Error boarding deposits')
    } finally {
      boardingInFlight.current = false
    }
  }

  const updateWallet = (data: Wallet | ((prev: Wallet) => Wallet)) => {
    setWallet((prev) => {
      const next = typeof data === 'function' ? (data as (prev: Wallet) => Wallet)(prev) : data
      saveWalletToStorage(next)
      return { ...next }
    })
  }

  const isLocked = async () => {
    if (!svcWallet) return true
    try {
      const { walletInitialized } = await svcWallet.getStatus()
      return !walletInitialized
    } catch {
      return true
    }
  }

  return (
    <WalletContext.Provider
      value={{
        authState,
        initWallet,
        isLocked,
        initialized,
        resetWallet,
        settlePreconfirmed,
        boardDeposits: () => boardDeposits(),
        unlockWallet,
        refreshAuthState,
        updateWallet,
        wallet,
        walletLoaded,
        svcWallet,
        vtxoManager,
        lockWallet,
        restartWallet,
        txs,
        setAssetSwaps,
        balance,
        spendableBalance,
        assetBalances,
        assetMetadataCache: assetMetadataCache.current,
        setCacheEntry,
        iconApprovalManager,
        isAssetVerified,
        dataReady,
        loadError,
        dismissLoadError,
        reloadWallet,
        vtxos: vtxos ?? { spendable: [], spent: [] },
        synced,
      }}
    >
      {children}
    </WalletContext.Provider>
  )
}
