import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AddressType,
  addAddress,
  detectAddressType,
  getAddressBook,
  getRecentContacts,
  isAddressBookEntry,
  isValidAddress,
  isValidBic,
  isValidIban,
  markAddressUsed,
  renameContact,
} from '../../lib/addressBook'

const BTC = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq'
const EVM = '0x52908400098527886E0F7030069857D2E4169EE7'
const IBAN = 'CH93 0076 2011 6238 5295 7'

describe('address book', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useRealTimers()
  })

  it('validates IBANs with the mod-97 checksum', () => {
    expect(isValidIban(IBAN)).toBe(true)
    expect(isValidIban('GB82WEST12345698765432')).toBe(true)
    expect(isValidIban('CH9300762011623852958')).toBe(false) // last digit changed
    expect(isValidIban('not an iban')).toBe(false)
  })

  it('validates BICs', () => {
    expect(isValidBic('UBSWCHZH80A')).toBe(true)
    expect(isValidBic('ubswchzh')).toBe(true)
    expect(isValidBic('UBSW')).toBe(false)
  })

  it('validates EVM addresses for Ethereum and Polygon', () => {
    expect(isValidAddress(EVM, AddressType.Ethereum)).toBe(true)
    expect(isValidAddress(EVM, AddressType.Polygon)).toBe(true)
    expect(isValidAddress('0x123', AddressType.Ethereum)).toBe(false)
  })

  it('detects the type of scanned data', () => {
    expect(detectAddressType(`bitcoin:${BTC}?amount=0.1`)).toEqual({ type: AddressType.Bitcoin, address: BTC })
    expect(detectAddressType(`ethereum:${EVM}`)).toEqual({ type: AddressType.Ethereum, address: EVM })
    expect(detectAddressType(IBAN)).toEqual({ type: AddressType.Bank, address: 'CH9300762011623852957' })
    expect(detectAddressType('hello')).toBeNull()
  })

  it('requires bank details on bank entries, and only on them', () => {
    const base = { id: '1', address: 'CH9300762011623852957', contact: null, createdAt: 1 }
    const bank = { holder: 'Ada', iban: 'CH9300762011623852957' }
    expect(isAddressBookEntry({ ...base, type: AddressType.Bank, bank })).toBe(true)
    expect(isAddressBookEntry({ ...base, type: AddressType.Bank })).toBe(false)
    expect(isAddressBookEntry({ ...base, type: AddressType.Bitcoin, address: BTC, bank })).toBe(false)
    expect(isAddressBookEntry({ ...base, type: AddressType.Polygon, address: EVM })).toBe(true)
    expect(isAddressBookEntry({ ...base, type: 'tron', address: 'T...' })).toBe(false)
  })

  it('lists recently used contacts, most recent first', () => {
    vi.useFakeTimers()
    const ada = addAddress({ type: AddressType.Bitcoin, address: BTC, contact: 'Ada' })
    const alan = addAddress({ type: AddressType.Ethereum, address: EVM, contact: 'Alan' })
    addAddress({ type: AddressType.Bitcoin, address: BTC, contact: 'Never used' })
    vi.setSystemTime(1000)
    markAddressUsed(ada.id)
    vi.setSystemTime(2000)
    markAddressUsed(alan.id)
    expect(getRecentContacts()).toEqual(['Alan', 'Ada'])
  })

  it('renames a contact across all of its entries', () => {
    addAddress({ type: AddressType.Bitcoin, address: BTC, contact: 'Ada' })
    addAddress({ type: AddressType.Ethereum, address: EVM, contact: 'Ada' })
    addAddress({ type: AddressType.Bitcoin, address: BTC, contact: null })
    renameContact('Ada', 'Ada Lovelace')
    expect(getAddressBook().map((e) => e.contact)).toEqual(['Ada Lovelace', 'Ada Lovelace', null])
  })
})
