/**
 * Address Book types and storage utilities
 */

// Address types supported by the address book
export enum AddressType {
  Ark = 'ark',
  Bitcoin = 'bitcoin',
  Ethereum = 'ethereum',
  Polygon = 'polygon',
  Bank = 'bank',
}

/** Wallet (on-chain / Arkade) address types, i.e. everything but bank accounts. */
export const WALLET_ADDRESS_TYPES: AddressType[] = [
  AddressType.Bitcoin,
  AddressType.Ark,
  AddressType.Ethereum,
  AddressType.Polygon,
]

/** Payout details of a bank account entry. Its IBAN is also kept in `address`. */
export interface BankAccountDetails {
  holder: string
  /** Account holder's postal address. */
  holderAddress?: string
  iban: string
  bic?: string
  bankName?: string
}

// Address book entry interface
export interface AddressBookEntry {
  id: string
  type: AddressType
  /** The wallet address, or the IBAN for a bank account. */
  address: string
  label?: string
  // null = own account, string = contact name
  contact: string | null
  createdAt: number
  /** Present on (and only on) AddressType.Bank entries. */
  bank?: BankAccountDetails
  /** Last time this entry was picked as a send recipient (drives "Recent"). */
  lastUsedAt?: number
}

// Storage key for address book
const ADDRESS_BOOK_STORAGE_KEY = 'address_book'
// Ids of deleted entries. The Nostr backup merges every backup event, so a
// deletion needs a record of its own or a restore would bring the entry back.
const ADDRESS_BOOK_DELETED_STORAGE_KEY = 'address_book_deleted'

/**
 * Generate a unique ID for address book entries
 */
export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
}

/**
 * Get all address book entries from storage
 */
export function getAddressBook(): AddressBookEntry[] {
  try {
    const stored = localStorage.getItem(ADDRESS_BOOK_STORAGE_KEY)
    return stored ? JSON.parse(stored) : []
  } catch {
    return []
  }
}

/** Ids of entries deleted from this address book (see the storage key note). */
export function getDeletedAddressIds(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(ADDRESS_BOOK_DELETED_STORAGE_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function addDeletedAddressIds(ids: string[]): void {
  if (!ids.length) return
  const deleted = new Set(getDeletedAddressIds())
  for (const id of ids) deleted.add(id)
  localStorage.setItem(ADDRESS_BOOK_DELETED_STORAGE_KEY, JSON.stringify([...deleted]))
}

type AddressBookListener = (entries: AddressBookEntry[]) => void
const listeners = new Set<AddressBookListener>()

/**
 * Be told whenever the address book is saved (the Nostr backup subscribes, see
 * providers/backup.tsx). Not called for restoreAddressBook(), which writes what
 * a backup already holds. Returns an unsubscribe function.
 */
export function onAddressBookChange(listener: AddressBookListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Save address book to storage
 */
export function saveAddressBook(entries: AddressBookEntry[]): void {
  localStorage.setItem(ADDRESS_BOOK_STORAGE_KEY, JSON.stringify(entries))
  for (const listener of listeners) listener(entries)
}

/** Whether a value read from a backup is a well-formed address book entry. */
const isOptionalString = (value: unknown) => value === undefined || typeof value === 'string'

function isBankAccountDetails(value: unknown): value is BankAccountDetails {
  const bank = value as BankAccountDetails | null
  return Boolean(
    bank &&
    typeof bank.holder === 'string' &&
    typeof bank.iban === 'string' &&
    bank.iban.length > 0 &&
    isOptionalString(bank.holderAddress) &&
    isOptionalString(bank.bic) &&
    isOptionalString(bank.bankName),
  )
}

export function isAddressBookEntry(value: unknown): value is AddressBookEntry {
  const entry = value as AddressBookEntry | null
  return Boolean(
    entry &&
    typeof entry.id === 'string' &&
    Object.values(AddressType).includes(entry.type) &&
    typeof entry.address === 'string' &&
    entry.address.length > 0 &&
    isOptionalString(entry.label) &&
    (entry.contact === null || typeof entry.contact === 'string') &&
    typeof entry.createdAt === 'number' &&
    (entry.lastUsedAt === undefined || typeof entry.lastUsedAt === 'number') &&
    // A bank entry needs its details; any other entry must not carry them.
    (entry.type === AddressType.Bank ? isBankAccountDetails(entry.bank) : entry.bank === undefined),
  )
}

/**
 * Bring back entries from a backup. Entries already on this device win over a
 * backed-up entry with the same id, and nothing local is removed, so a restore
 * can only add. Entries deleted here or in the backup stay deleted, and the
 * backup's deletions are kept so later backups carry them on. Malformed entries
 * are skipped. Returns how many were added.
 */
export function restoreAddressBook(backedUp: unknown, deletedIds: unknown = []): number {
  if (Array.isArray(deletedIds)) addDeletedAddressIds(deletedIds.filter((id): id is string => typeof id === 'string'))
  if (!Array.isArray(backedUp)) return 0
  const local = getAddressBook()
  const known = new Set([...local.map((entry) => entry.id), ...getDeletedAddressIds()])
  const added: AddressBookEntry[] = []
  for (const entry of backedUp) {
    if (!isAddressBookEntry(entry) || known.has(entry.id)) continue
    known.add(entry.id)
    added.push(entry)
  }
  if (!added.length) return 0
  localStorage.setItem(ADDRESS_BOOK_STORAGE_KEY, JSON.stringify([...local, ...added]))
  return added.length
}

/**
 * Add a new address to the address book
 */
export function addAddress(entry: Omit<AddressBookEntry, 'id' | 'createdAt'>): AddressBookEntry {
  const entries = getAddressBook()
  const newEntry: AddressBookEntry = {
    ...entry,
    id: generateId(),
    createdAt: Date.now(),
  }
  entries.push(newEntry)
  saveAddressBook(entries)
  return newEntry
}

/**
 * Update an existing address
 */
export function updateAddress(id: string, updates: Partial<Omit<AddressBookEntry, 'id' | 'createdAt'>>): boolean {
  const entries = getAddressBook()
  const index = entries.findIndex((e) => e.id === id)
  if (index === -1) return false
  entries[index] = { ...entries[index], ...updates }
  saveAddressBook(entries)
  return true
}

/**
 * Remove an address by ID
 */
export function removeAddress(id: string): boolean {
  const entries = getAddressBook()
  const filtered = entries.filter((e) => e.id !== id)
  if (filtered.length === entries.length) return false
  addDeletedAddressIds([id])
  saveAddressBook(filtered)
  return true
}

/**
 * Remove all addresses for a contact
 */
export function removeContact(contactName: string): void {
  const entries = getAddressBook()
  const filtered = entries.filter((e) => e.contact !== contactName)
  addDeletedAddressIds(entries.filter((e) => e.contact === contactName).map((e) => e.id))
  saveAddressBook(filtered)
}

/**
 * Get all unique contact names
 */
export function getContacts(): string[] {
  const entries = getAddressBook()
  const contacts = new Set<string>()
  for (const entry of entries) {
    if (entry.contact !== null) {
      contacts.add(entry.contact)
    }
  }
  return Array.from(contacts)
}

/**
 * Get all addresses for a specific contact
 */
export function getContactAddresses(contactName: string): AddressBookEntry[] {
  return getAddressBook().filter((e) => e.contact === contactName)
}

/**
 * Get all "my accounts" (entries without a contact name)
 */
export function getMyAccounts(): AddressBookEntry[] {
  return getAddressBook().filter((e) => e.contact === null)
}

/**
 * Get display name for address type
 */
export function getAddressTypeName(type: AddressType): string {
  switch (type) {
    case AddressType.Ark:
      return 'Arkade Address'
    case AddressType.Bitcoin:
      return 'Bitcoin Address'
    case AddressType.Ethereum:
      return 'Ethereum Address'
    case AddressType.Polygon:
      return 'Polygon Address'
    case AddressType.Bank:
      return 'Bank Account'
    default:
      return 'Address'
  }
}

/** Normalised IBAN: no spaces, upper case. */
export const normalizeIban = (iban: string): string => iban.replace(/\s+/g, '').toUpperCase()

/** IBAN check: country + check digits + BBAN, and the ISO 7064 mod-97 checksum. */
export function isValidIban(value: string): boolean {
  const iban = normalizeIban(value)
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false
  const rearranged = iban.slice(4) + iban.slice(0, 4)
  let remainder = 0
  for (const char of rearranged) {
    const digits = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97
  }
  return remainder === 1
}

/** BIC / SWIFT: 8 or 11 characters. */
export const isValidBic = (bic: string): boolean => /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic.trim().toUpperCase())

/**
 * Guess the type of a scanned or pasted address (strips a bitcoin:/ethereum:
 * URI scheme and query). Ethereum and Polygon share a format, so an EVM
 * address comes back as Ethereum.
 */
export function detectAddressType(raw: string): { type: AddressType; address: string } | null {
  const address = raw
    .trim()
    .replace(/^(bitcoin|ethereum|polygon):/i, '')
    .split('?')[0]
  for (const type of [AddressType.Ark, AddressType.Bitcoin, AddressType.Ethereum]) {
    if (isValidAddress(address, type)) return { type, address }
  }
  if (isValidIban(address)) return { type: AddressType.Bank, address: normalizeIban(address) }
  return null
}

/** Record that an entry was just used as a send recipient. */
export function markAddressUsed(id: string): void {
  updateAddress(id, { lastUsedAt: Date.now() })
}

/** Contact names, most recently used first; only contacts that have been used. */
export function getRecentContacts(limit = 5): string[] {
  const lastUsed = new Map<string, number>()
  for (const entry of getAddressBook()) {
    if (entry.contact === null || !entry.lastUsedAt) continue
    lastUsed.set(entry.contact, Math.max(lastUsed.get(entry.contact) ?? 0, entry.lastUsedAt))
  }
  return [...lastUsed.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name]) => name)
}

/** Rename a contact (moves all of its entries to the new name). */
export function renameContact(oldName: string, newName: string): void {
  const entries = getAddressBook().map((e) => (e.contact === oldName ? { ...e, contact: newName } : e))
  saveAddressBook(entries)
}

/**
 * Validate address format based on type
 */
export function isValidAddress(address: string, type: AddressType): boolean {
  if (!address || address.trim().length === 0) return false

  switch (type) {
    case AddressType.Ark:
      // Ark addresses typically start with 'ark1' or 'tark1' for testnet
      return address.toLowerCase().startsWith('ark1') || address.toLowerCase().startsWith('tark1')
    case AddressType.Bitcoin: {
      // Basic Bitcoin address validation (mainnet and testnet)
      const btcRegex = /^(bc1|tb1|[13]|[mn2])[a-zA-HJ-NP-Z0-9]{25,90}$/
      return btcRegex.test(address)
    }
    case AddressType.Ethereum:
    case AddressType.Polygon:
      return /^0x[0-9a-fA-F]{40}$/.test(address)
    case AddressType.Bank:
      return isValidIban(address)
    default:
      return address.length > 0
  }
}
