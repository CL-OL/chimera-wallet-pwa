import { useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NavigationContext, Pages } from '../../../providers/navigation'
import Content from '../../../components/Content'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import Scanner from '../../../components/Scanner'
import SelectSheet from '../../../components/SelectSheet'
import { pasteFromClipboard } from '../../../lib/clipboard'
import {
  AddressType,
  WALLET_ADDRESS_TYPES,
  addAddress,
  detectAddressType,
  isValidAddress,
  isValidBic,
  isValidIban,
  normalizeIban,
} from '../../../lib/addressBook'
import { AppButton, CheckIcon, FieldRow, Glyph, IconButton, SelectorChevron } from '../shared'
import { EntryLogo, SectionLabel, TextField, TextLink, typeCaption, typeName } from './shared'
import type { AddressBookFormData } from './Index'

interface Draft {
  key: number
  type: AddressType
  label: string
  address: string
  holder: string
  holderAddress: string
  iban: string
  bic: string
}

let nextKey = 1
const newDraft = (type: AddressType = AddressType.Bitcoin, address = ''): Draft => ({
  key: nextKey++,
  type,
  label: '',
  address: type === AddressType.Bank ? '' : address,
  holder: '',
  holderAddress: '',
  iban: type === AddressType.Bank ? address : '',
  bic: '',
})

const ACCOUNT_TYPES = [...WALLET_ADDRESS_TYPES, AddressType.Bank]

export default function AddressBookForm() {
  const { navigate, navigationData, goBack } = useContext(NavigationContext)
  const { t } = useTranslation()

  const data = (navigationData ?? { mode: 'account' }) as AddressBookFormData
  const existingContact = data.contactName
  const isContact = data.mode === 'contact' || Boolean(existingContact)

  const [contactName, setContactName] = useState(existingContact ?? '')
  const [drafts, setDrafts] = useState<Draft[]>(() => [newDraft(data.prefill?.type, data.prefill?.address)])
  const [typePickerFor, setTypePickerFor] = useState<number | null>(null)
  const [scanFor, setScanFor] = useState<number | null>(null)
  const [error, setError] = useState('')

  const update = (key: number, changes: Partial<Draft>) =>
    setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...changes } : d)))

  const paste = async (key: number) => {
    try {
      update(key, { address: (await pasteFromClipboard()).trim() })
    } catch (err) {
      console.error('Failed to read clipboard:', err)
    }
  }

  const handleScan = (raw: string) => {
    if (scanFor === null) return
    const detected = detectAddressType(raw)
    if (detected?.type === AddressType.Bank) update(scanFor, { type: AddressType.Bank, iban: detected.address })
    else if (detected) update(scanFor, { type: detected.type, address: detected.address })
    else update(scanFor, { address: raw.trim() })
    setScanFor(null)
  }

  /** Validates every draft; returns an error message, or '' when all is fine. */
  const validate = (): string => {
    if (isContact && !contactName.trim()) return t('errors.addressBook.contactName')
    for (const d of drafts) {
      if (d.type === AddressType.Bank) {
        if (!d.holder.trim()) return t('apps.addressBook.errHolder')
        if (!isValidIban(d.iban)) return t('apps.addressBook.errIban')
        if (d.bic.trim() && !isValidBic(d.bic)) return t('apps.addressBook.errBic')
      } else {
        if (!d.address.trim()) return t('errors.addressBook.enterAdd')
        if (!isValidAddress(d.address.trim(), d.type))
          return t('errors.addressBook.invalidAdd', { name: typeCaption(t, d.type).toLowerCase() })
      }
    }
    return ''
  }

  const filled =
    (!isContact || Boolean(contactName.trim())) &&
    drafts.every((d) => (d.type === AddressType.Bank ? d.holder.trim() && d.iban.trim() : d.address.trim()))

  const handleSave = () => {
    const problem = validate()
    setError(problem)
    if (problem) return

    const contact = isContact ? contactName.trim() : null
    for (const d of drafts) {
      if (d.type === AddressType.Bank) {
        const iban = normalizeIban(d.iban)
        addAddress({
          type: AddressType.Bank,
          address: iban,
          label: d.label.trim() || undefined,
          contact,
          bank: {
            holder: d.holder.trim(),
            holderAddress: d.holderAddress.trim() || undefined,
            iban,
            bic: d.bic.trim().toUpperCase() || undefined,
          },
        })
      } else {
        addAddress({ type: d.type, address: d.address.trim(), label: d.label.trim() || undefined, contact })
      }
    }

    if (existingContact) navigate(Pages.AppAddressBookContact, { contactName: existingContact })
    else navigate(Pages.AppAddressBook, { view: isContact ? 'contacts' : 'accounts' })
  }

  const title = existingContact
    ? t('apps.addressBook.addAddr')
    : isContact
      ? t('apps.addressBook.newContact')
      : t('apps.addressBook.newAccount')

  const saveLabel = isContact ? t('apps.addressBook.saveContact') : t('apps.addressBook.savePersonal')

  const showAccountHeaders = isContact || drafts.length > 1

  return (
    <>
      <Header text={title} back={goBack} />
      <Content>
        <Padded>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 24 }}>
            {isContact ? (
              existingContact ? (
                <FieldRow label={t('apps.addressBook.contactName')} value={existingContact} />
              ) : (
                <TextField
                  label={t('apps.addressBook.contactName')}
                  value={contactName}
                  onChange={setContactName}
                  placeholder={t('apps.addressBook.contactNamePh')}
                  testId='address-book-contact-name'
                />
              )
            ) : null}

            {drafts.map((d, i) => (
              <div key={d.key} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {showAccountHeaders ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <SectionLabel>{t('apps.addressBook.accountN', { n: i + 1 })}</SectionLabel>
                    {drafts.length > 1 ? (
                      <IconButton
                        label={t('common.general.remove')}
                        onClick={() => setDrafts((list) => list.filter((x) => x.key !== d.key))}
                      >
                        <Glyph
                          src='/images/icons/figma/close.svg'
                          box={16}
                          width={10}
                          height={10}
                          style={{ opacity: 0.6 }}
                        />
                      </IconButton>
                    ) : null}
                  </div>
                ) : null}

                <FieldRow
                  label={t('apps.addressBook.accountType')}
                  value={typeName(t, d.type)}
                  icon={<EntryLogo type={d.type} />}
                  right={<SelectorChevron />}
                  onClick={() => setTypePickerFor(d.key)}
                  testId='address-book-type'
                />

                {d.type === AddressType.Bank ? (
                  <>
                    <TextField
                      label={t('apps.addressBook.holder')}
                      value={d.holder}
                      onChange={(holder) => update(d.key, { holder })}
                      placeholder={t('apps.addressBook.holderPh')}
                      testId='address-book-holder'
                    />
                    {!isContact ? (
                      <TextField
                        label={t('apps.addressBook.holderAddress')}
                        value={d.holderAddress}
                        onChange={(holderAddress) => update(d.key, { holderAddress })}
                        placeholder={t('apps.addressBook.holderAddressPh')}
                      />
                    ) : null}
                    <TextField
                      label={t('apps.addressBook.iban')}
                      value={d.iban}
                      onChange={(iban) => update(d.key, { iban })}
                      placeholder={t('apps.addressBook.ibanPh')}
                      testId='address-book-iban'
                      uppercase
                    />
                    {isContact ? (
                      <TextField
                        label={t('apps.addressBook.bic')}
                        value={d.bic}
                        onChange={(bic) => update(d.key, { bic })}
                        placeholder={t('apps.addressBook.bicPh')}
                        uppercase
                      />
                    ) : null}
                  </>
                ) : (
                  <>
                    <TextField
                      label={t('apps.addressBook.walletName')}
                      value={d.label}
                      onChange={(label) => update(d.key, { label })}
                      placeholder={t('apps.addressBook.walletNamePh')}
                      testId='address-book-label'
                    />
                    <TextField
                      label={t('apps.addressBook.address')}
                      value={d.address}
                      onChange={(address) => update(d.key, { address })}
                      placeholder={t('apps.addressBook.addressPh')}
                      testId='address-book-address'
                      right={
                        <>
                          <IconButton label={t('apps.addressBook.scanQR')} onClick={() => setScanFor(d.key)}>
                            <Glyph src='/images/icons/figma/qr.svg' />
                          </IconButton>
                          <IconButton label={t('common.general.pasteClipboard')} onClick={() => paste(d.key)}>
                            <Glyph src='/images/icons/figma/clipboard.svg' />
                          </IconButton>
                        </>
                      }
                    />
                  </>
                )}
              </div>
            ))}

            <TextLink
              label={isContact ? t('apps.addressBook.addWalletOrBank') : t('apps.addressBook.addAnother')}
              onClick={() => setDrafts((list) => [...list, newDraft()])}
              testId='address-book-add-another'
              dashed
            />

            {error ? <p style={{ margin: 0, fontSize: 13, color: 'var(--red)' }}>{error}</p> : null}
          </div>
        </Padded>
      </Content>
      <ButtonsOnBottom>
        <AppButton
          label={saveLabel}
          onClick={handleSave}
          icon={<CheckIcon />}
          disabled={!filled}
          testId='address-book-save'
        />
      </ButtonsOnBottom>

      <SelectSheet
        isOpen={typePickerFor !== null}
        onClose={() => setTypePickerFor(null)}
        onSelect={(id) => typePickerFor !== null && update(typePickerFor, { type: id as AddressType })}
        options={ACCOUNT_TYPES.map((type) => ({
          id: type,
          label: typeName(t, type),
          icon: <EntryLogo type={type} size={32} />,
        }))}
        selected={drafts.find((d) => d.key === typePickerFor)?.type}
        title={t('apps.addressBook.accountType')}
      />

      {scanFor !== null ? (
        <Scanner
          close={() => setScanFor(null)}
          label={t('apps.addressBook.scanAddr')}
          onData={handleScan}
          onError={setError}
        />
      ) : null}
    </>
  )
}
