import { useContext, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Trash2 } from 'lucide-react'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { FlowContext } from '../../../providers/flow'
import Content from '../../../components/Content'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import { toast } from '../../../components/Toast'
import { copyToClipboard } from '../../../lib/clipboard'
import {
  AddressBookEntry,
  AddressType,
  getContactAddresses,
  getContacts,
  markAddressUsed,
  removeAddress,
  removeContact,
  renameContact,
} from '../../../lib/addressBook'
import { APP_COLORS, FieldRow, Glyph, IconButton } from '../shared'
import {
  Avatar,
  EntryLogo,
  SectionLabel,
  TextField,
  TextLink,
  entriesSummary,
  entryTitle,
  maskedIban,
  shortAddress,
  typeCaption,
} from './shared'

export default function ContactDetail() {
  const { t } = useTranslation()
  const { navigate, navigationData, goBack, popTo } = useContext(NavigationContext)
  const { sendInfo, setSendInfo } = useContext(FlowContext)
  const selectionMode = navigationData?.selectionMode === true
  const returnTo = navigationData?.returnTo as Pages | undefined

  const [contactName, setContactName] = useState((navigationData?.contactName as string) || '')
  const [nameDraft, setNameDraft] = useState(contactName)
  const [refreshKey, setRefreshKey] = useState(0)

  const entries = useMemo(
    () => getContactAddresses(contactName),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [contactName, refreshKey],
  )
  const wallets = entries.filter((e) => e.type !== AddressType.Bank)
  const banks = entries.filter((e) => e.type === AddressType.Bank)

  const handleBack = () => (selectionMode ? goBack() : navigate(Pages.AppAddressBook, { view: 'contacts' }))

  const selectEntry = (entry: AddressBookEntry) => {
    markAddressUsed(entry.id)
    setSendInfo({ ...sendInfo, address: entry.address, recipient: entry.address })
    // Straight back to the send form, skipping the address book list.
    if (returnTo !== undefined) popTo(returnTo)
    else goBack()
  }

  const commitRename = () => {
    const next = nameDraft.trim()
    if (!next || next === contactName) return setNameDraft(contactName)
    if (getContacts().includes(next)) {
      toast(t('apps.addressBook.contactExists', { name: next }))
      return setNameDraft(contactName)
    }
    renameContact(contactName, next)
    setContactName(next)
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
    if (entries.length <= 1) navigate(Pages.AppAddressBook, { view: 'contacts' })
    else setRefreshKey((k) => k + 1)
  }

  const deleteContact = () => {
    if (!confirm(t('apps.addressBook.delContact', { name: contactName }))) return
    removeContact(contactName)
    navigate(Pages.AppAddressBook, { view: 'contacts' })
  }

  return (
    <>
      <Header
        text={
          selectionMode ? t('apps.addressBook.selectContact', { name: contactName }) : t('apps.addressBook.contact')
        }
        back={handleBack}
      />
      <Content>
        <Padded>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 24 }}>
            {/* Header */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
                padding: '8px 0',
              }}
            >
              <Avatar name={contactName} size={64} />
              <p style={{ margin: 0, fontSize: 20, fontWeight: 600, color: 'var(--white)', textAlign: 'center' }}>
                {contactName}
              </p>
              <span style={{ fontSize: 12, color: APP_COLORS.muted }}>{entriesSummary(t, entries)}</span>
            </div>

            {selectionMode ? null : (
              <div onBlur={commitRename} onKeyDown={(e) => (e.key === 'Enter' ? commitRename() : undefined)}>
                <TextField
                  label={t('apps.addressBook.contactName')}
                  value={nameDraft}
                  onChange={setNameDraft}
                  placeholder={t('apps.addressBook.contactNamePh')}
                  testId='address-book-rename'
                />
              </div>
            )}

            {wallets.length ? (
              <>
                <SectionLabel>{t('apps.addressBook.wallets')}</SectionLabel>
                {wallets.map((entry) => (
                  <FieldRow
                    key={entry.id}
                    testId='address-book-contact-wallet'
                    label={entry.label ? `${typeCaption(t, entry.type)} · ${entry.label}` : typeCaption(t, entry.type)}
                    value={shortAddress(entry.address)}
                    icon={<EntryLogo type={entry.type} />}
                    onClick={selectionMode ? () => selectEntry(entry) : undefined}
                    right={
                      selectionMode ? (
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
                ))}
              </>
            ) : null}

            {banks.length && !selectionMode ? (
              <>
                <SectionLabel>{t('apps.addressBook.bankAccounts')}</SectionLabel>
                {banks.map((entry) => (
                  <FieldRow
                    key={entry.id}
                    testId='address-book-contact-bank'
                    label={typeCaption(t, entry.type)}
                    value={`${entryTitle(t, entry)} · ${maskedIban(entry.address)}`}
                    icon={<EntryLogo type={entry.type} />}
                    onClick={() => navigate(Pages.AppAddressBookBankAccount, { id: entry.id })}
                    right={<ChevronRight size={20} color={APP_COLORS.muted} />}
                  />
                ))}
              </>
            ) : null}

            {selectionMode ? null : (
              <TextLink
                label={t('apps.addressBook.addWalletOrBank')}
                onClick={() => navigate(Pages.AppAddressBookForm, { mode: 'contact', contactName })}
                testId='address-book-contact-add'
                dashed
              />
            )}
          </div>
        </Padded>
      </Content>
      {selectionMode ? null : (
        <div style={{ padding: '0 16px calc(var(--pill-navbar-slot, 0px) + 8px)' }}>
          <TextLink label={t('apps.addressBook.deleteContact')} onClick={deleteContact} danger />
        </div>
      )}
    </>
  )
}
