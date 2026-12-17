import { useContext } from 'react'
import { NavigationContext } from '../../../providers/navigation'
import PosTerminal from './Terminal'

/** A sale's payment request: the terminal with that sale's QR popup open (see PaymentPopup). */
export default function AppPosPayment() {
  const { navigationData } = useContext(NavigationContext)
  return <PosTerminal initialPaymentId={navigationData?.paymentId as string | undefined} />
}
