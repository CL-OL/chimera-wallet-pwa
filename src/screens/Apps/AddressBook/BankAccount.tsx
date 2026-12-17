import { useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NavigationContext, Pages } from '../../../providers/navigation'
import Content from '../../../components/Content'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import {
  AddressType,
  getAddressBook,
  isValidBic,
  isValidIban,
  normalizeIban,
  removeAddress,
  updateAddress,
} from '../../../lib/addressBook'
import { APP_COLORS, AppButton, CheckIcon } from '../shared'
import { EntryLogo, TextField, TextLink } from './shared'

/** View / edit one bank account entry (APPS / Address Book / Bank Account Card). */
export default function AddressBookBankAccount() {
  const { navigate, navigationData, goBack } = useContext(NavigationContext)
  const { t } = useTranslation()

  const entry = getAddressBook().find((e) => e.id === navigationData?.id && e.type === AddressType.Bank)

  const [holder, setHolder] = useState(entry?.bank?.holder ?? '')
  const [holderAddress, setHolderAddress] = useState(entry?.bank?.holderAddress ?? '')
  const [bankName, setBankName] = useState(entry?.bank?.bankName ?? '')
  const [bic, setBic] = useState(entry?.bank?.bic ?? '')
  const [iban, setIban] = useState(entry?.bank?.iban ?? '')
  const [error, setError] = useState('')

  const leave = () => {
    if (entry?.contact) navigate(Pages.AppAddressBookContact, { contactName: entry.contact })
    else navigate(Pages.AppAddressBook, { view: 'accounts' })
  }

  if (!entry) {
    return (
      <>
        <Header text={t('apps.addressBook.bankAccount')} back={goBack} />
        <Content>
          <Padded>
            <p style={{ color: APP_COLORS.muted, textAlign: 'center' }}>{t('apps.addressBook.notFound')}</p>
          </Padded>
        </Content>
      </>
    )
  }

  const handleSave = () => {
    if (!holder.trim()) return setError(t('apps.addressBook.errHolder'))
    if (!isValidIban(iban)) return setError(t('apps.addressBook.errIban'))
    if (bic.trim() && !isValidBic(bic)) return setError(t('apps.addressBook.errBic'))
    const normalized = normalizeIban(iban)
    updateAddress(entry.id, {
      address: normalized,
      bank: {
        holder: holder.trim(),
        holderAddress: holderAddress.trim() || undefined,
        bankName: bankName.trim() || undefined,
        bic: bic.trim().toUpperCase() || undefined,
        iban: normalized,
      },
    })
    leave()
  }

  const handleDelete = () => {
    if (!confirm(t('apps.addressBook.delAccConf'))) return
    removeAddress(entry.id)
    leave()
  }

  return (
    <>
      <Header text={t('apps.addressBook.bankAccount')} back={goBack} />
      <Content>
        <Padded>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '13px 12px' }}>
              <EntryLogo type={AddressType.Bank} />
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span style={{ fontSize: 16, fontWeight: 600, lineHeight: '24px', color: 'var(--white)' }}>
                  {entry.contact ?? (entry.bank?.holder || t('apps.addressBook.myAccounts'))}
                </span>
                <span style={{ fontSize: 12, lineHeight: '18px', color: APP_COLORS.muted }}>
                  {entry.contact ? t('apps.addressBook.contactBank') : t('apps.addressBook.personalBank')}
                </span>
              </span>
            </div>

            <TextField
              label={t('apps.addressBook.holder')}
              value={holder}
              onChange={setHolder}
              placeholder={t('apps.addressBook.holderPh')}
            />
            <TextField
              label={t('apps.addressBook.holderAddress')}
              value={holderAddress}
              onChange={setHolderAddress}
              placeholder={t('apps.addressBook.holderAddressPh')}
            />
            <TextField
              label={t('apps.addressBook.bankName')}
              value={bankName}
              onChange={setBankName}
              placeholder={t('apps.addressBook.bankNamePh')}
            />
            <TextField
              label={t('apps.addressBook.bic')}
              value={bic}
              onChange={setBic}
              placeholder={t('apps.addressBook.bicPh')}
              uppercase
            />
            <TextField
              label={t('apps.addressBook.iban')}
              value={iban}
              onChange={setIban}
              placeholder={t('apps.addressBook.ibanPh')}
              testId='address-book-bank-iban'
              uppercase
            />

            {error ? <p style={{ margin: 0, fontSize: 13, color: 'var(--red)' }}>{error}</p> : null}
          </div>
        </Padded>
      </Content>
      <div style={{ padding: '0 16px calc(var(--pill-navbar-slot, 0px) + 8px)' }}>
        <AppButton
          label={entry.contact ? t('apps.addressBook.saveBank') : t('apps.addressBook.savePersonal')}
          onClick={handleSave}
          icon={<CheckIcon />}
          disabled={!holder.trim() || !iban.trim()}
          testId='address-book-bank-save'
        />
        <div style={{ marginTop: 12 }}>
          <TextLink label={t('apps.addressBook.deleteAccount')} onClick={handleDelete} danger />
        </div>
      </div>
    </>
  )
}
