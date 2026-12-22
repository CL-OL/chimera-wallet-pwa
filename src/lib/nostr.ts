import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip44,
  Relay,
  SimplePool,
  UnsignedEvent,
  Event,
} from 'nostr-tools'
import { EncryptedDirectMessage } from 'nostr-tools/kinds'
import { consoleError } from './logs'
import { toXOnlyHex } from './keys'

const nostrAppName = 'arkade_backup'

/**
 * Relays the backup is written to and read from, from `VITE_NOSTR_RELAYS`
 * (comma-separated): Chimera's own relay. Every relay gets every write and
 * every read is merged across all of them. No baked-in default: the startup
 * config gate blocks the app if this is empty (see requiredConfig.ts).
 *
 * `VITE_NOSTR_LEGACY_RELAYS` lists relays backups used to be written to. They
 * are only read: restores merge them in, and with backups on each one's events
 * are copied to the relays above once (lib/backup.ts::migrateLegacyBackups).
 * Remove one only once its users have had time to open the app and be copied:
 * whatever it alone still holds is hidden after that.
 *
 * A relay listed in both is only read, never written to. The Arkade relay is
 * one: it is the Typhoon solver's relay (its card carries it, see
 * bitcoin-solver.card.json), and Chimera's own data (settings, address book,
 * solver cards, eSIMs) is written to Chimera's relay alone.
 */
export const parseNostrRelays = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((relay) => relay.trim())
    .filter((relay) => /^wss?:\/\/\S+$/i.test(relay))

/** The relays backups are written to: `VITE_NOSTR_RELAYS` minus any listed as read-only. */
export const getWritableNostrRelays = (env: {
  VITE_NOSTR_RELAYS?: string
  VITE_NOSTR_LEGACY_RELAYS?: string
}): string[] => {
  const readOnly = new Set(parseNostrRelays(env.VITE_NOSTR_LEGACY_RELAYS).map(normalizeRelay))
  return parseNostrRelays(env.VITE_NOSTR_RELAYS).filter((r) => !readOnly.has(normalizeRelay(r)))
}

export const getNostrRelays = (): string[] => {
  const relays = getWritableNostrRelays(import.meta.env)
  if (!relays.length) throw new Error('VITE_NOSTR_RELAYS has no relay to write backups to')
  return relays
}

/** Read-only relays from `VITE_NOSTR_LEGACY_RELAYS`, minus any that are still written to. */
export const getLegacyNostrRelays = (writeRelays: string[] = getNostrRelays()): string[] => {
  const writing = new Set(writeRelays.map(normalizeRelay))
  return parseNostrRelays(import.meta.env.VITE_NOSTR_LEGACY_RELAYS).filter((r) => !writing.has(normalizeRelay(r)))
}

function normalizeRelay(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase()
}

const CONNECT_TIMEOUT_MS = 10_000
const PAGE_TIMEOUT_MS = 15_000
const PAGE_LIMIT = 500 // strfry's default cap on one request
const MAX_PAGES = 40

const withTimeout = <T>(promise: Promise<T>, ms: number, message: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

/**
 * Whether a failed publish was the relay refusing the event (it answered
 * `OK false`, which won't change on a retry), rather than a connection
 * problem, a timeout or a rate limit. nostr-tools rejects with the relay's reason as an
 * Error for a refusal, and with a string or a "timed out"/"closed connection"
 * Error otherwise.
 */
export const isRelayRefusal = (reason: unknown): boolean =>
  reason instanceof Error &&
  !/timed out|closed connection|connection (failure|failed|closed)|^rate-limited:|^auth-required:/i.test(reason.message)

export class NostrStorage {
  private seckey: Uint8Array | null
  private pubkey: string
  private relays: string[] // written to and read from
  private legacyRelays: string[] // only read from
  private pool: SimplePool

  /**
   * Initialize NostrStorage with either a secret key or public key
   * @param options.seckey - Optional secret key (Uint8Array). If provided, pubkey is derived.
   * @param options.pubkey - Optional public key (hex string, with or without '0x' prefix). Required if seckey not provided.
   * @param options.relays - Optional relays to write to and read from. Defaults to VITE_NOSTR_RELAYS.
   * @param options.legacyRelays - Optional relays only read from. Defaults to VITE_NOSTR_LEGACY_RELAYS.
   * @throws Error if neither seckey nor pubkey is provided, or if pubkey format is invalid
   */
  constructor(options: { seckey?: Uint8Array; pubkey?: string; relays?: string[]; legacyRelays?: string[] }) {
    this.pool = new SimplePool()
    this.relays = options.relays || getNostrRelays()
    this.legacyRelays = options.legacyRelays || getLegacyNostrRelays(this.relays)
    if (options.seckey) {
      this.pubkey = getPublicKey(options.seckey)
      this.seckey = options.seckey
    } else if (options.pubkey) {
      this.pubkey = toXOnlyHex(options.pubkey)
      if (this.pubkey.length !== 64) throw new Error('Invalid pubkey length')
      this.seckey = null
    } else {
      throw new Error('Either seckey or pubkey must be provided')
    }
  }

  /**
   * Save a message to Nostr encrypted with nip44
   * @param payload data to save
   */
  async save(payload: string): Promise<void> {
    const sk = generateSecretKey()
    const pk = getPublicKey(sk)

    const event: UnsignedEvent = {
      kind: EncryptedDirectMessage,
      tags: [
        ['p', this.pubkey],
        ['t', nostrAppName],
      ],
      created_at: Math.floor(Date.now() / 1000),
      content: this.encryptData(payload, sk),
      pubkey: pk,
    }

    const signedEvent = finalizeEvent(event, sk)

    // publish() returns one promise per relay. Racing that array directly (as
    // this used to) resolved at once, before any relay answered, and left each
    // relay's failure as an unhandled rejection. Succeed once any relay has
    // stored the event; fail only if none did within the timeout.
    let timeoutHandler: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        Promise.any(this.pool.publish(this.relays, signedEvent)),
        new Promise((_, reject) => {
          timeoutHandler = setTimeout(() => reject(new Error('Publish timeout')), 10000)
        }),
      ])
    } catch (error) {
      consoleError(error, 'Failed to publish to Nostr')
      throw error instanceof AggregateError ? new Error('No Nostr relay accepted the backup') : error
    } finally {
      if (timeoutHandler) clearTimeout(timeoutHandler)
    }
  }

  /**
   * Load last message from Nostr
   * @returns the decrypted message
   */
  async load(): Promise<BackupEvent[]> {
    const self = this
    const events: BackupEvent[] = []
    let timeoutHandler: ReturnType<typeof setTimeout>

    if (!this.seckey) throw new Error('Secret key is required for loading data')

    return Promise.race([
      new Promise<BackupEvent[]>((resolve) => {
        const sub = this.pool.subscribeMany(
          [...this.relays, ...this.legacyRelays],
          { kinds: [4], '#p': [this.pubkey], '#t': [nostrAppName] },
          {
            onevent(event: Event) {
              try {
                const content = self.decryptEvent(event)
                events.push({ ...event, content, receivedAt: Math.floor(Date.now() / 1000) })
              } catch (error) {
                consoleError(error, 'Failed to decrypt event')
              }
            },
            oneose() {
              sub.close()
              if (timeoutHandler) clearTimeout(timeoutHandler)
              resolve(events)
            },
          },
        )
      }),
      new Promise<BackupEvent[]>((resolve) => {
        timeoutHandler = setTimeout(() => {
          consoleError(new Error('Load timeout'), 'Failed to load backup data')
          resolve([])
        }, 10000)
      }),
    ])
  }

  /** Legacy relays this storage reads from. */
  getLegacyRelays(): string[] {
    return [...this.legacyRelays]
  }

  private isBackupEvent(event: Event): boolean {
    const tags = event.tags.filter((t) => Array.isArray(t) && t.length >= 2)
    return (
      event.kind === EncryptedDirectMessage &&
      tags.some((t) => t[0] === 'p' && t[1] === this.pubkey) &&
      tags.some((t) => t[0] === 't' && t[1] === nostrAppName)
    )
  }

  /**
   * Copies every backup event `fromRelay` holds for this wallet to the relays
   * it writes to, unchanged. Each event is signed by its own one-off key and
   * only encrypted to the wallet, so a copy needs neither decryption nor the
   * wallet's secret key. Throws if the relay can't be read to the end or a
   * copy can't be stored for now (try again later); an event a write relay
   * refuses outright is counted and skipped, since retrying won't change that.
   */
  async copyEventsFrom(fromRelay: string): Promise<{ copied: number; refused: number }> {
    const relay = await withTimeout(Relay.connect(fromRelay), CONNECT_TIMEOUT_MS, `Can't connect to ${fromRelay}`)
    try {
      const seen = new Set<string>()
      let copied = 0
      let refused = 0
      let until: number | undefined
      for (let page = 0; page < MAX_PAGES; page++) {
        const filter = { kinds: [EncryptedDirectMessage], '#p': [this.pubkey], '#t': [nostrAppName], limit: PAGE_LIMIT }
        const events = await withTimeout(
          new Promise<Event[]>((resolve, reject) => {
            const found: Event[] = []
            // Closing the request ourselves also calls onclose ("closed by
            // caller"), so it only counts as a failure before EOSE.
            let done = false
            const sub = relay.subscribe([until === undefined ? filter : { ...filter, until }], {
              onevent: (event) => found.push(event),
              oneose: () => {
                done = true
                resolve(found)
                sub.close()
              },
              onclose: (reason) => {
                if (!done) reject(new Error(`${fromRelay} closed the request: ${reason}`))
              },
            })
          }),
          PAGE_TIMEOUT_MS,
          `${fromRelay} didn't answer in time`,
        )
        // Relays return newest first; `until` is inclusive, so a page can repeat events
        const fresh = events.filter((e) => this.isBackupEvent(e) && !seen.has(e.id))
        if (!fresh.length) return { copied, refused }
        for (const event of fresh) {
          seen.add(event.id)
          const results = await Promise.allSettled(this.pool.publish(this.relays, event))
          if (results.some((r) => r.status === 'fulfilled')) copied++
          else if (results.every((r) => r.status === 'rejected' && isRelayRefusal(r.reason))) {
            refused++
            consoleError(
              (results[0] as PromiseRejectedResult).reason,
              `Backup event ${event.id} was refused while copying it from ${fromRelay}`,
            )
          } else throw new Error(`Couldn't copy backups from ${fromRelay} to the backup relay right now`)
        }
        until = Math.min(...fresh.map((e) => e.created_at))
      }
      throw new Error(`${fromRelay} holds more backup events than one copy run reads`)
    } finally {
      relay.close()
    }
  }

  /**
   * Encrypt data with nip44
   * @param data the message to encrypt
   * @param seckey the ephemeral secret key
   * @returns data encrypted with nip44
   */
  private encryptData(data: string, seckey: Uint8Array): string {
    const key = nip44.getConversationKey(seckey, this.pubkey)
    return nip44.encrypt(data, key)
  }

  /**
   *
   * @param event event to decrypt
   * @returns string encrypted in the event
   */
  private decryptEvent(event: Event): string {
    if (!this.seckey) throw new Error('Secret key is required for decryption')
    const { content, pubkey } = event
    const key = nip44.getConversationKey(this.seckey, pubkey)
    return nip44.decrypt(content, key)
  }
}
/** A loaded event, with the local time it arrived at (seconds). */
export type BackupEvent = Event & { receivedAt: number }
