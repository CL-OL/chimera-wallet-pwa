import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Loading from '../../../components/Loading'
import QrCode from '../../../components/QrCode'
import { getReceivingAddresses } from '../../../lib/asp'
import { encodeBip21 } from '../../../lib/bip21'
import { extractError } from '../../../lib/error'
import { prettyNumber } from '../../../lib/format'
import { consoleError } from '../../../lib/logs'
import { keepPosSaleOpen, POS_SALE_WINDOW_MS, updatePosPayment } from '../../../lib/pos'
import { TRANSFER_METHOD } from '../../../lib/transferMethods'
import { LimitsContext } from '../../../providers/limits'
import { LnReceiveContext } from '../../../providers/lnReceive'
import { WalletContext } from '../../../providers/wallet'
import { POS_COLORS, PosAlert, PosOverlay, btcAmount, paymentFiat, popupTitleStyle, usePosPayment } from './shared'

interface PosPaymentPopupProps {
  paymentId: string
  /** Close the popup. The sale stays open to a late payment (lib/pos::POS_SALE_WINDOW_MS). */
  onClose: () => void
}

export function PosPaymentPopup({ paymentId, onClose }: PosPaymentPopupProps) {
  const { t } = useTranslation()
  const { svcWallet } = useContext(WalletContext)
  const { validVtxoTx, vtxoTxsAllowed } = useContext(LimitsContext)
  const { requestReceive } = useContext(LnReceiveContext)

  const payment = usePosPayment(paymentId)

  const [arkAddress, setArkAddress] = useState('')
  const [invoice, setInvoice] = useState('')
  const [error, setError] = useState('')
  // Part payments the merchant has already been told about
  const [seenPartial, setSeenPartial] = useState(0)

  const isLightning = payment?.method === TRANSFER_METHOD.lightning
  const outsideLimits = Boolean(payment && !isLightning && (!vtxoTxsAllowed() || !validVtxoTx(payment.sats)))

  // While the QR is on screen the sale stays open; once closed, it stays open
  // to a late payment for one more window
  useEffect(() => {
    keepPosSaleOpen(paymentId)
    const timer = setInterval(() => keepPosSaleOpen(paymentId), 60_000)
    return () => clearInterval(timer)
  }, [paymentId])

  // Payment destination for the chosen method
  useEffect(() => {
    if (!svcWallet || !payment) return
    let abandoned = false

    if (!isLightning) {
      getReceivingAddresses(svcWallet)
        .then(({ offchainAddr }) => {
          if (abandoned) return
          if (!offchainAddr) throw t('errors.receive.general.offChain')
          setArkAddress(offchainAddr)
        })
        .catch((err) => {
          if (abandoned) return
          consoleError(err, 'error getting POS receiving address')
          setError(extractError(err))
        })
    } else {
      requestReceive(payment.sats)
        .then((pending) => {
          if (abandoned) return
          setInvoice(pending.invoice)
          updatePosPayment(payment.id, {
            expectedSats: pending.expectedAmount,
            openUntil: Math.max(payment.openUntil, pending.invoiceExpiresAt * 1000 + POS_SALE_WINDOW_MS),
          })
        })
        .catch((err) => {
          if (abandoned) return
          consoleError(err, 'error negotiating POS lightning receive')
          setError(extractError(err))
        })
    }

    return () => {
      abandoned = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svcWallet, paymentId])

  if (!payment) return null

  const expected = payment.expectedSats ?? payment.sats
  const received = payment.receivedSats ?? 0
  const gotIt = t('apps.pos.popup.gotIt')

  const content = (() => {
    if (payment.status === 'completed') {
      const overpaid = received > expected
      return (
        <PosAlert
          tone={overpaid ? 'overpaid' : 'confirmed'}
          title={t(overpaid ? 'apps.pos.popup.overpaid' : 'apps.pos.popup.confirmed')}
          detail={overpaid ? btcAmount(received) : paymentFiat(payment)}
          buttonLabel={gotIt}
          onButton={onClose}
        />
      )
    }
    if (error || outsideLimits) {
      return (
        <PosAlert
          tone='denied'
          title={t('apps.pos.popup.denied')}
          detail={outsideLimits ? t('apps.pos.payment.limits') : error}
          buttonLabel={gotIt}
          onButton={onClose}
        />
      )
    }
    // Part paid: say so, then back to the QR for the customer to top up
    if (received > seenPartial) {
      return (
        <PosAlert
          tone='partial'
          title={t('apps.pos.popup.partial')}
          detail={t('apps.pos.payment.partial', {
            received: prettyNumber(received, 0),
            expected: prettyNumber(expected, 0),
          })}
          buttonLabel={gotIt}
          onButton={() => setSeenPartial(received)}
        />
      )
    }

    const qrValue = isLightning ? invoice : arkAddress && encodeBip21('', arkAddress, '', payment.sats)
    return (
      <div
        style={{
          alignItems: 'center',
          background: POS_COLORS.page,
          border: `1px solid ${POS_COLORS.popupBorder}`,
          borderRadius: 20,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
          maxWidth: '100%',
          padding: 24,
          width: 342,
        }}
      >
        <p style={popupTitleStyle}>{t('apps.pos.popup.scan')}</p>
        <div style={{ maxWidth: '100%', width: 262 }} data-testid='pos-qr'>
          {qrValue ? <QrCode value={qrValue} /> : <Loading text={t('apps.pos.payment.generating')} />}
        </div>
        <p style={{ ...popupTitleStyle, color: 'var(--neutral-500)', fontWeight: 600, textTransform: 'none' }}>
          {paymentFiat(payment)} · {btcAmount(payment.sats)}
        </p>
      </div>
    )
  })()

  // Tapping outside closes the QR (the sale stays open); outcomes need "Got it!"
  const dismissable = payment.status !== 'completed'
  return <PosOverlay onDismiss={dismissable ? onClose : undefined}>{content}</PosOverlay>
}
