import { hapticLight } from '../lib/haptics'
import { Drawer, DrawerContent } from '@/components/ui/drawer'

interface SheetModalProps {
  children?: React.ReactNode
  isOpen: boolean
  onClose: () => void
  flush?: boolean
}

export default function SheetModal({ children, isOpen, onClose, flush = false }: SheetModalProps) {
  const handleOpenChange = (open: boolean) => {
    if (!open) {
      hapticLight()
      onClose()
    }
  }

  return (
    <Drawer open={isOpen} onOpenChange={handleOpenChange}>
      {/* Flush sheets stack above the navbar (z-index 100) so it can't show through */}
      <DrawerContent className={flush ? 'z-[110] mx-auto max-w-[640px]' : 'mx-auto max-w-[640px]'}>
        <div
          className='w-full px-5'
          style={{ paddingBottom: flush ? '12px' : 'calc(var(--pill-navbar-slot, 0px) + 2rem)' }}
        >
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  )
}
