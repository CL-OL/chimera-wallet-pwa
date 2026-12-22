import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { finalizeEvent, generateSecretKey, getPublicKey, Relay, type Event } from 'nostr-tools'
import { BackupProvider, mergeBackupEvents } from '../../lib/backup'
import {
  type BackupEvent,
  getLegacyNostrRelays,
  getNostrRelays,
  isRelayRefusal,
  NostrStorage,
  parseNostrRelays,
} from '../../lib/nostr'
import {
  AddressBookEntry,
  AddressType,
  addAddress,
  getAddressBook,
  getDeletedAddressIds,
  onAddressBookChange,
  removeAddress,
  removeContact,
  restoreAddressBook,
} from '../../lib/addressBook'
import { getMissingRequiredConfig } from '../../lib/requiredConfig'

const entry = (id: string, contact: string | null = 'Alice'): AddressBookEntry => ({
  id,
  type: AddressType.Ark,
  address: `tark1${id}`,
  contact,
  createdAt: 1,
})

let seq = 0
const event = (content: object, createdAt: number): BackupEvent =>
  ({
    id: `id-${seq++}`,
    content: JSON.stringify(content),
    created_at: createdAt,
    receivedAt: 10_000,
  }) as BackupEvent

describe('mergeBackupEvents', () => {
  it('takes config from the newest event that has one', () => {
    const merged = mergeBackupEvents([
      event({ config: { fiat: 'USD' } }, 2),
      event({ config: { fiat: 'EUR' } }, 1),
      event({ addressBook: [] }, 3),
    ])
    expect(merged.config).toEqual({ fiat: 'USD' })
  })

  it('combines address book events so a short newer list hides nothing', () => {
    // A device whose restore timed out saved one contact on top of older ones
    const merged = mergeBackupEvents([
      event({ addressBook: [entry('a'), entry('b')], addressBookDeleted: [] }, 1),
      event({ addressBook: [entry('c')], addressBookDeleted: [] }, 2),
    ])
    expect(merged.addressBook?.map((e) => e.id).sort()).toEqual(['a', 'b', 'c'])
  })

  it('keeps deletions deleted across events', () => {
    const merged = mergeBackupEvents([
      event({ addressBook: [entry('a'), entry('b')] }, 1),
      event({ addressBook: [entry('b')], addressBookDeleted: ['a'] }, 2),
    ])
    expect(merged.addressBook?.map((e) => e.id)).toEqual(['b'])
    expect(merged.addressBookDeleted).toEqual(['a'])
  })

  it('lets the newest version of an edited entry win', () => {
    const merged = mergeBackupEvents([
      event({ addressBook: [{ ...entry('a'), label: 'old' }] }, 1),
      event({ addressBook: [{ ...entry('a'), label: 'new' }] }, 2),
    ])
    expect(merged.addressBook).toEqual([{ ...entry('a'), label: 'new' }])
  })

  it('reads backups written before the address book existed', () => {
    const merged = mergeBackupEvents([event({ config: { fiat: 'USD' }, reverseSwaps: [] }, 1)])
    expect(merged.config).toEqual({ fiat: 'USD' })
    expect(merged.addressBook).toBeUndefined()
  })

  it('skips unparseable events', () => {
    const bad = { ...event({}, 1), content: 'not json' } as BackupEvent
    expect(mergeBackupEvents([bad, event({ config: { fiat: 'EUR' } }, 2)]).config).toEqual({ fiat: 'EUR' })
  })
})

describe('address book deletions and restore', () => {
  beforeEach(() => localStorage.clear())

  it('records deleted ids and tells listeners about every save', () => {
    const listener = vi.fn()
    const unsubscribe = onAddressBookChange(listener)
    const a = addAddress({ type: AddressType.Ark, address: 'tark1a', contact: 'Alice' })
    const b = addAddress({ type: AddressType.Ark, address: 'tark1b', contact: 'Bob' })
    removeAddress(a.id)
    removeContact('Bob')
    unsubscribe()

    expect(listener).toHaveBeenCalledTimes(4)
    expect(listener).toHaveBeenLastCalledWith([])
    expect(getDeletedAddressIds().sort()).toEqual([a.id, b.id].sort())
  })

  it('adds backed-up entries without overwriting local ones or reviving deletions', () => {
    localStorage.setItem('address_book', JSON.stringify([{ ...entry('a'), label: 'local' }]))
    localStorage.setItem('address_book_deleted', JSON.stringify(['gone']))
    const listener = vi.fn()
    const unsubscribe = onAddressBookChange(listener)

    const added = restoreAddressBook(
      [{ ...entry('a'), label: 'backup' }, entry('b'), entry('gone'), entry('c'), { id: 'broken' }],
      ['c'],
    )
    unsubscribe()

    expect(added).toBe(1)
    expect(getAddressBook()).toEqual([{ ...entry('a'), label: 'local' }, entry('b')])
    expect(getDeletedAddressIds().sort()).toEqual(['c', 'gone'])
    // Writing back what a backup holds must not trigger another backup
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('Nostr relay config', () => {
  it('parses a comma-separated list and drops anything that is not a websocket URL', () => {
    expect(parseNostrRelays(' wss://a.example , ws://localhost:10547,https://nope,, ')).toEqual([
      'wss://a.example',
      'ws://localhost:10547',
    ])
    expect(parseNostrRelays(undefined)).toEqual([])
  })

  it('blocks startup without a usable relay', () => {
    vi.stubEnv('VITE_NOSTR_RELAYS', 'https://not-a-relay')
    expect(getMissingRequiredConfig()).toContain('VITE_NOSTR_RELAYS')
    vi.unstubAllEnvs()
    expect(getMissingRequiredConfig()).not.toContain('VITE_NOSTR_RELAYS')
  })

  it('never writes to a relay that is only read from, such as the solver relay', () => {
    vi.stubEnv('VITE_NOSTR_RELAYS', 'wss://nostr.chimerawallet.com,wss://nostr.arkade.sh/')
    vi.stubEnv('VITE_NOSTR_LEGACY_RELAYS', 'wss://relay.damus.io,wss://nostr.arkade.sh')
    expect(getNostrRelays()).toEqual(['wss://nostr.chimerawallet.com'])
    expect(getLegacyNostrRelays()).toEqual(['wss://relay.damus.io', 'wss://nostr.arkade.sh'])
    expect(getMissingRequiredConfig()).not.toContain('VITE_NOSTR_RELAYS')
    vi.unstubAllEnvs()
  })

  it('blocks startup when every backup relay is read-only', () => {
    vi.stubEnv('VITE_NOSTR_RELAYS', 'wss://nostr.arkade.sh')
    vi.stubEnv('VITE_NOSTR_LEGACY_RELAYS', 'wss://nostr.arkade.sh')
    expect(getMissingRequiredConfig()).toContain('VITE_NOSTR_RELAYS')
    expect(() => getNostrRelays()).toThrow('no relay to write backups to')
    vi.unstubAllEnvs()
  })

  it("writes production backups to Chimera's relay alone, and only reads the Arkade relay", () => {
    const env = readFileSync(resolve(__dirname, '../../../.env.production'), 'utf8')
    const value = (key: string) => parseNostrRelays(env.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1])
    expect(value('VITE_NOSTR_RELAYS')).toEqual(['wss://nostr.chimerawallet.com'])
    expect(value('VITE_NOSTR_LEGACY_RELAYS')).toContain('wss://nostr.arkade.sh')
  })
})

describe('NostrStorage.save', () => {
  const storageWith = (publishes: Promise<string>[]) => {
    const storage = new NostrStorage({ seckey: generateSecretKey(), relays: ['wss://a', 'wss://b'] })
    ;(storage as any).pool = { publish: () => publishes }
    return storage
  }

  it('succeeds once any relay accepts the event', async () => {
    await expect(storageWith([Promise.reject(new Error('down')), Promise.resolve('ok')]).save('{}')).resolves.toBe(
      undefined,
    )
  })

  it('fails when no relay accepts the event', async () => {
    const failing = [Promise.reject(new Error('down')), Promise.reject(new Error('down'))]
    await expect(storageWith(failing).save('{}')).rejects.toThrow('No Nostr relay accepted the backup')
  })
})

describe('legacy relays', () => {
  it('are read from their own variable, never including a relay still written to', () => {
    vi.stubEnv('VITE_NOSTR_LEGACY_RELAYS', 'wss://old.example, wss://new.example/ ,https://nope')
    expect(getLegacyNostrRelays(['wss://new.example'])).toEqual(['wss://old.example'])
    vi.unstubAllEnvs()
  })

  it('tell a relay refusing an event from a connection problem', () => {
    expect(isRelayRefusal(new Error('blocked: this relay only stores Chimera wallet backups'))).toBe(true)
    expect(isRelayRefusal(new Error('publish timed out'))).toBe(false)
    expect(isRelayRefusal(new Error('rate-limited: slow down'))).toBe(false)
    expect(isRelayRefusal('connection failure: connection failed')).toBe(false)
    expect(isRelayRefusal(new Error("Tried to send message 'x on a closed connection to wss://a."))).toBe(false)
  })
})

describe('copying backups off a legacy relay', () => {
  const walletKey = generateSecretKey()
  const wallet = getPublicKey(walletKey)
  const backupEvent = (createdAt: number, p = wallet): Event =>
    finalizeEvent(
      {
        kind: 4,
        created_at: createdAt,
        tags: [
          ['p', p],
          ['t', 'arkade_backup'],
        ],
        content: 'encrypted',
      },
      generateSecretKey(),
    )

  // A relay that answers in pages of `pageSize`, newest first, honouring `until`.
  // Like nostr-tools, closing a request calls its onclose ("closed by caller").
  const fakeRelay = (events: Event[], pageSize: number) => ({
    subscribe: (
      filters: { until?: number }[],
      handlers: { onevent: (e: Event) => void; oneose: () => void; onclose?: (reason: string) => void },
    ) => {
      const until = filters[0].until ?? Infinity
      setTimeout(() => {
        ;[...events]
          .sort((a, b) => b.created_at - a.created_at)
          .filter((e) => e.created_at <= until)
          .slice(0, pageSize)
          .forEach(handlers.onevent)
        handlers.oneose()
      })
      return { close: () => handlers.onclose?.('closed by caller') }
    },
    close: vi.fn(),
  })

  const storage = (publish: (relays: string[], event: Event) => Promise<string>[]) => {
    const s = new NostrStorage({ pubkey: wallet, relays: ['wss://new'], legacyRelays: ['wss://old'] })
    ;(s as any).pool = { publish }
    return s
  }

  it("copies every page of this wallet's backup events, unchanged, and nothing else", async () => {
    const mine = [1, 2, 3, 4, 5].map((t) => backupEvent(t))
    const other = backupEvent(6, getPublicKey(generateSecretKey()))
    const relay = fakeRelay([...mine, other], 2)
    vi.spyOn(Relay, 'connect').mockResolvedValue(relay as unknown as Relay)
    const published: Event[] = []
    const s = storage((_relays, event) => {
      published.push(event)
      return [Promise.resolve('')]
    })

    await expect(s.copyEventsFrom('wss://old')).resolves.toEqual({ copied: 5, refused: 0 })
    expect(published.map((e) => e.id).sort()).toEqual(mine.map((e) => e.id).sort())
    expect(published[0]).toEqual(mine[4]) // the signed event itself
    expect(relay.close).toHaveBeenCalled()
  })

  it("skips an event the new relay refuses, but retries later when it can't be reached", async () => {
    vi.spyOn(Relay, 'connect').mockResolvedValue(fakeRelay([backupEvent(1), backupEvent(2)], 10) as unknown as Relay)
    const refusing = storage(() => [Promise.reject(new Error('blocked: too big'))])
    await expect(refusing.copyEventsFrom('wss://old')).resolves.toEqual({ copied: 0, refused: 2 })

    const unreachable = storage(() => [Promise.reject(new Error('publish timed out'))])
    await expect(unreachable.copyEventsFrom('wss://old')).rejects.toThrow(/right now/)
  })
})

describe('BackupProvider.migrateLegacyBackups', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('copies each legacy relay once, and retries only the ones that failed', async () => {
    vi.stubEnv('VITE_NOSTR_RELAYS', 'wss://new')
    vi.stubEnv('VITE_NOSTR_LEGACY_RELAYS', 'wss://a,wss://b')
    const copy = vi.spyOn(NostrStorage.prototype, 'copyEventsFrom').mockImplementation(async (relay) => {
      if (relay === 'wss://b' && copy.mock.calls.length < 3) throw new Error('down')
      return { copied: 1, refused: 0 }
    })
    const backup = new BackupProvider({ pubkey: getPublicKey(generateSecretKey()) })

    expect(await backup.migrateLegacyBackups()).toEqual({ pending: ['wss://b'] })
    expect(await backup.migrateLegacyBackups()).toEqual({ pending: [] })
    expect(copy.mock.calls.map(([r]) => r)).toEqual(['wss://a', 'wss://b', 'wss://b'])

    // Done: nothing is read again
    expect(await backup.migrateLegacyBackups()).toEqual({ pending: [] })
    expect(copy).toHaveBeenCalledTimes(3)
    vi.unstubAllEnvs()
  })
})
