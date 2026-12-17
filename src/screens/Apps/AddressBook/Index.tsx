import { ReactNode, useContext, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Trash2 } from 'lucide-react'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { FlowContext } from '../../../providers/flow'
import Content from '../../../components/Content'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import Scanner from '../../../components/Scanner'
import SheetModal from '../../../components/SheetModal'
import { toast } from '../../../components/Toast'
import { copyToClipboard } from '../../../lib/clipboard'
import { hapticSubtle } from '../../../lib/haptics'
import {
  AddressBookEntry,
  AddressType,
  detectAddressType,
  getAddressBook,
  getRecentContacts,
  markAddressUsed,
  removeAddress,
} from '../../../lib/addressBook'
import { APP_COLORS, Glyph, IconButton, SHEET_PADDING, SheetHeader, tileStyle } from '../shared'
import {
  Avatar,
  EntryLogo,
  Fab,
  GroupedList,
  IconDisc,
  ListRow,
  SearchField,
  SectionLabel,
  entriesSummary,
  entryTitle,
  maskedIban,
  shortAddress,
} from './shared'

type View = 'accounts' | 'contacts'

/** navigationData for Pages.AppAddressBookForm. */
export type AddressBookFormData = {
  /** 'account' = own account, 'contact' = new contact (or one more account for `contactName`). */
  mode: 'account' | 'contact'
  contactName?: string
  prefill?: { type: AddressType; address: string }
}

const RECENT_LIMIT = 5

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
const letterOf = (name: string) => {
  const first = name.trim()[0]?.toUpperCase() ?? '#'
  return /[A-Z]/.test(first) ? first : '#'
}

export default function AppAddressBook() {
  const { navigate, navigationData, goBack, popTo } = useContext(NavigationContext)
  const { sendInfo, setSendInfo } = useContext(FlowContext)
  const { t } = useTranslation()

  const selectionMode = navigationData?.selectionMode === true
  const returnTo = navigationData?.returnTo as Pages | undefined

  const [view, setView] = useState<View>((navigationData?.view as View) ?? 'accounts')
  const [query, setQuery] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [addSheetOpen, setAddSheetOpen] = useState(false)
  const [scan, setScan] = useState(false)

  // A send recipient can't be a bank account, so those stay out of the picker.
  const entries = useMemo(
    () => getAddressBook().filter((e) => !selectionMode || e.type !== AddressType.Bank),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [refreshKey, selectionMode],
  )
  const myAccounts = entries.filter((e) => e.contact === null)
  const contactNames = useMemo(
    () =>
      [...new Set(entries.flatMap((e) => (e.contact === null ? [] : [e.contact])))].sort((a, b) =>
        a.localeCompare(b, undefined, { sensitivity: 'base' }),
      ),
    [entries],
  )
  // RECENT (Figma: five avatars under the search field). Contacts last used as a
  // send recipient come first; the row is topped up with the most recently added
  // contacts so it is there as soon as the book has any, not only after a send.
  const recent = useMemo(() => {
    const used = getRecentContacts(RECENT_LIMIT).filter((name) => contactNames.includes(name))
    const addedAt = new Map<string, number>()
    for (const e of entries) {
      if (e.contact !== null) addedAt.set(e.contact, Math.max(addedAt.get(e.contact) ?? 0, e.createdAt))
    }
    const latest = [...addedAt.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name)
      .filter((name) => !used.includes(name))
    return [...used, ...latest].slice(0, RECENT_LIMIT)
  }, [entries, contactNames])
  const entriesOf = (name: string) => entries.filter((e) => e.contact === name)

  const q = query.trim().toLowerCase()
  const matches = (entry: AddressBookEntry) =>
    [entry.label, entry.address, entry.bank?.holder, entry.bank?.bankName].some((v) => v?.toLowerCase().includes(q))
  const foundContacts = q
    ? contactNames.filter((name) => name.toLowerCase().includes(q) || entriesOf(name).some(matches))
    : []
  const foundAccounts = q ? myAccounts.filter(matches) : []

  // ─── Actions ────────────────────────────────────────────────────────────

  const selectEntry = (entry: AddressBookEntry) => {
    markAddressUsed(entry.id)
    setSendInfo({ ...sendInfo, address: entry.address, recipient: entry.address })
    if (returnTo !== undefined) popTo(returnTo)
    else goBack()
  }

  const openContact = (name: string) =>
    navigate(Pages.AppAddressBookContact, { contactName: name, selectionMode, returnTo })

  const openEntry = (entry: AddressBookEntry) => {
    if (selectionMode) return selectEntry(entry)
    if (entry.type === AddressType.Bank) navigate(Pages.AppAddressBookBankAccount, { id: entry.id })
  }

  const copyEntry = async (entry: AddressBookEntry) => {
    try {
      await copyToClipboard(entry.address)
      toast(t('common.general.copyClipboard'))
    } catch {
      toast('Failed to copy')
    }
  }

  const deleteEntry = (entry: AddressBookEntry) => {
    if (!confirm(t('apps.addressBook.delAddConf'))) return
    removeAddress(entry.id)
    setRefreshKey((k) => k + 1)
  }

  const openForm = (data: AddressBookFormData) => {
    setAddSheetOpen(false)
    navigate(Pages.AppAddressBookForm, data)
  }

  const handleScan = (data: string) => {
    setScan(false)
    const detected = detectAddressType(data)
    if (!detected) {
      toast(t('apps.addressBook.scanUnknown'))
      return
    }
    openForm({ mode: 'contact', prefill: detected })
  }

  const handleBack = () => (selectionMode ? goBack() : navigate(Pages.Apps))

  // ─── Rows ───────────────────────────────────────────────────────────────

  const accountRow = (entry: AddressBookEntry) => {
    const isBank = entry.type === AddressType.Bank
    return (
      <ListRow
        key={entry.id}
        testId='address-book-account'
        icon={<EntryLogo type={entry.type} />}
        title={entryTitle(t, entry)}
        subtitle={isBank ? maskedIban(entry.address) : shortAddress(entry.address)}
        onClick={selectionMode || isBank ? () => openEntry(entry) : undefined}
        right={
          selectionMode ? null : isBank ? (
            <ChevronRight size={20} color={APP_COLORS.muted} />
          ) : (
            <>
              <IconButton label={t('common.general.copyAddress')} onClick={() => copyEntry(entry)}>
                <Glyph src='/images/icons/figma/copy.svg' />
              </IconButton>
              <IconButton label={t('apps.addressBook.delAdd')} onClick={() => deleteEntry(entry)}>
                <Trash2 size={20} color={APP_COLORS.muted} />
              </IconButton>
            </>
          )
        }
      />
    )
  }

  const contactRow = (name: string) => (
    <ListRow
      key={name}
      testId='address-book-contact'
      icon={<Avatar name={name} size={40} />}
      title={name}
      subtitle={entriesSummary(t, entriesOf(name))}
      onClick={() => openContact(name)}
      right={<ChevronRight size={20} color={APP_COLORS.muted} />}
    />
  )

  /** Own accounts are separate tiles in the design, not one grouped panel. */
  const accountTiles = (list: AddressBookEntry[]) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {list.map((entry) => (
        <div key={entry.id} style={tileStyle}>
          {accountRow(entry)}
        </div>
      ))}
    </div>
  )

  // Contacts grouped by first letter, as in the design.
  const groups = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const name of contactNames) map.set(letterOf(name), [...(map.get(letterOf(name)) ?? []), name])
    return [...map.entries()]
  }, [contactNames])

  const scrollToLetter = (letter: string) => {
    const target = groups.find(([l]) => l >= letter) ?? groups[groups.length - 1]
    if (!target) return
    hapticSubtle()
    document.getElementById(`address-book-letter-${target[0]}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  const empty = (message: string) => (
    <p style={{ margin: 0, padding: '24px 16px', textAlign: 'center', fontSize: 14, color: APP_COLORS.muted }}>
      {message}
    </p>
  )

  // ─── Render ─────────────────────────────────────────────────────────────

  return (
    <>
      <Header
        text={selectionMode ? t('apps.addressBook.selAddr') : t('apps.addressBook.addressBook')}
        back={handleBack}
      />
      <Content>
        <Padded>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 96 }}>
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder={view === 'contacts' ? t('apps.addressBook.searchContacts') : t('apps.addressBook.searchAll')}
            />

            {q ? (
              <>
                {foundAccounts.length ? (
                  <>
                    <SectionLabel>{t('apps.addressBook.myAddresses')}</SectionLabel>
                    {accountTiles(foundAccounts)}
                  </>
                ) : null}
                {foundContacts.length ? (
                  <>
                    <SectionLabel>{t('apps.addressBook.contacts')}</SectionLabel>
                    <GroupedList>{foundContacts.map(contactRow)}</GroupedList>
                  </>
                ) : null}
                {!foundAccounts.length && !foundContacts.length ? empty(t('apps.addressBook.noResults')) : null}
              </>
            ) : (
              <>
                {recent.length ? (
                  <>
                    <SectionLabel>{t('apps.addressBook.recent')}</SectionLabel>
                    <div style={{ display: 'flex', gap: 14, overflowX: 'auto' }}>
                      {recent.map((name) => (
                        <button
                          key={name}
                          type='button'
                          onClick={() => openContact(name)}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: 6,
                            width: 52,
                            padding: 0,
                            border: 'none',
                            background: 'none',
                            color: 'var(--white)',
                            fontFamily: 'inherit',
                            cursor: 'pointer',
                          }}
                        >
                          <Avatar name={name} />
                          <span
                            style={{
                              maxWidth: 60,
                              fontSize: 12,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {name.split(' ')[0]}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                  <AreaTile
                    icon={<Glyph src='/images/icons/figma/wallet.svg' />}
                    title={t('apps.addressBook.myAccounts')}
                    subtitle={t('apps.addressBook.accountsCount', { count: myAccounts.length })}
                    active={view === 'accounts'}
                    onClick={() => setView('accounts')}
                    testId='address-book-view-accounts'
                  />
                  <AreaTile
                    icon={<Glyph src='/images/icons/figma/contact.png' width={24} height={24} />}
                    title={t('apps.addressBook.contacts')}
                    subtitle={t('apps.addressBook.contactsCount', { count: contactNames.length })}
                    active={view === 'contacts'}
                    onClick={() => setView('contacts')}
                    testId='address-book-view-contacts'
                  />
                </div>

                {view === 'accounts' ? (
                  <>
                    <SectionLabel>{t('apps.addressBook.myAddresses')}</SectionLabel>
                    {myAccounts.length ? accountTiles(myAccounts) : empty(t('apps.addressBook.emptyMess'))}
                  </>
                ) : contactNames.length ? (
                  groups.map(([letter, names]) => (
                    <div key={letter} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <SectionLabel id={`address-book-letter-${letter}`}>{letter}</SectionLabel>
                      <GroupedList>{names.map(contactRow)}</GroupedList>
                    </div>
                  ))
                ) : (
                  empty(t('apps.addressBook.emptyContMess'))
                )}
              </>
            )}
          </div>
        </Padded>
      </Content>

      {/* A–Z index on the right edge of the contacts list */}
      {view === 'contacts' && !q && contactNames.length > 0 ? (
        <div
          aria-hidden
          style={{
            position: 'absolute',
            right: 1,
            top: '50%',
            transform: 'translateY(-50%)',
            zIndex: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          {ALPHABET.map((letter) => (
            <button
              key={letter}
              type='button'
              tabIndex={-1}
              onClick={() => scrollToLetter(letter)}
              style={{
                width: 14,
                height: 14,
                padding: 0,
                border: 'none',
                background: 'none',
                fontFamily: 'inherit',
                fontSize: 10,
                fontWeight: 600,
                lineHeight: '14px',
                color: groups.some(([l]) => l === letter) ? 'var(--blue-primary)' : APP_COLORS.muted,
                cursor: 'pointer',
              }}
            >
              {letter}
            </button>
          ))}
        </div>
      ) : null}

      {selectionMode ? null : <Fab label={t('apps.addressBook.addNewAddr')} onClick={() => setAddSheetOpen(true)} />}

      {/* What do you want to add? */}
      <SheetModal isOpen={addSheetOpen} onClose={() => setAddSheetOpen(false)} padding={SHEET_PADDING}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <SheetHeader title={t('apps.addressBook.addWhat')} onClose={() => setAddSheetOpen(false)} />
          <AddOption
            icon={<Glyph src='/images/icons/figma/wallet.svg' />}
            title={t('apps.addressBook.personalAccount')}
            subtitle={t('apps.addressBook.personalAccountDesc')}
            onClick={() => openForm({ mode: 'account' })}
          />
          <AddOption
            icon={<Glyph src='/images/icons/figma/contact.png' width={24} height={24} />}
            title={t('apps.addressBook.contact')}
            subtitle={t('apps.addressBook.contactDesc')}
            onClick={() => openForm({ mode: 'contact' })}
          />
          <AddOption
            icon={<Glyph src='/images/icons/figma/qr.svg' />}
            title={t('apps.addressBook.scanQR')}
            subtitle={t('apps.addressBook.scanDesc')}
            onClick={() => {
              setAddSheetOpen(false)
              setScan(true)
            }}
          />
        </div>
      </SheetModal>

      {scan ? (
        <Scanner
          close={() => setScan(false)}
          label={t('apps.addressBook.scanAddr')}
          onData={handleScan}
          onError={(err) => toast(err)}
        />
      ) : null}
    </>
  )
}

interface AreaTileProps {
  icon: ReactNode
  title: string
  subtitle: string
  active: boolean
  onClick: () => void
  testId: string
}

/** "My accounts" / "Contacts" tiles; they switch the list below. */
function AreaTile({ icon, title, subtitle, active, onClick, testId }: AreaTileProps) {
  return (
    <button
      type='button'
      aria-pressed={active}
      data-testid={testId}
      onClick={() => {
        hapticSubtle()
        onClick()
      }}
      style={{
        ...tileStyle,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: 12,
        padding: 16,
        border: `1px solid ${active ? 'var(--blue-primary)' : 'transparent'}`,
        color: 'var(--white)',
        fontFamily: 'inherit',
        textAlign: 'left',
        cursor: 'pointer',
      }}
    >
      <IconDisc>{icon}</IconDisc>
      <span style={{ display: 'flex', flexDirection: 'column' }}>
        <span style={{ fontSize: 16, fontWeight: 600, lineHeight: '24px' }}>{title}</span>
        <span style={{ fontSize: 12, lineHeight: '18px', color: APP_COLORS.muted }}>{subtitle}</span>
      </span>
    </button>
  )
}

/** Option row in the "What do you want to add?" sheet (Button / icon40). */
function AddOption({
  icon,
  title,
  subtitle,
  onClick,
}: {
  icon: ReactNode
  title: string
  subtitle: string
  onClick: () => void
}) {
  return (
    <div style={{ borderRadius: 20, background: APP_COLORS.field, overflow: 'hidden' }}>
      <ListRow
        icon={<IconDisc>{icon}</IconDisc>}
        title={title}
        subtitle={subtitle}
        onClick={onClick}
        right={<ChevronRight size={20} color={APP_COLORS.muted} />}
      />
    </div>
  )
}
