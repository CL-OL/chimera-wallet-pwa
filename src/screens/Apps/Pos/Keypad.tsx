import { CSSProperties } from 'react'
import { hapticTap } from '../../../lib/haptics'
import { KEYPAD_ROWS, type KeypadKey } from '../../../lib/keypad'
import { POS_COLORS } from './shared'

interface KeypadProps {
  onKey: (key: KeypadKey) => void
  /** Hide the decimal key for integer units (sats). */
  allowDecimal: boolean
  unitKey?: { label: string; onClick: () => void }
  onDiscard: () => void
  onConfirm: () => void
  discardLabel: string
  confirmLabel: string
}

const tile: CSSProperties = {
  alignItems: 'center',
  border: 'none',
  borderRadius: 5,
  color: 'var(--white)',
  cursor: 'pointer',
  display: 'flex',
  fontFamily: 'Titillium Web, sans-serif',
  fontWeight: 700,
  justifyContent: 'center',
  minHeight: 0,
  overflow: 'hidden',
  padding: 0,
  touchAction: 'manipulation',
  WebkitTapHighlightColor: 'transparent',
}

/**
 * POS keypad (Figma "Wallet / POS / Keyboard …"): grey number tiles over the
 * Discard / Confirm pair. Rows share the available height, so the whole pad
 * fits the screen.
 */
export default function Keypad({
  onKey,
  allowDecimal,
  unitKey,
  onDiscard,
  onConfirm,
  discardLabel,
  confirmLabel,
}: KeypadProps) {
  const press = (fn: () => void) => () => {
    hapticTap()
    fn()
  }

  const row = (columns: number, gap: number): CSSProperties => ({
    display: 'grid',
    gap,
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    minHeight: 0,
  })

  return (
    <div
      style={{
        display: 'grid',
        // Full design height (5 × 93px rows + gaps); only shrinks on short
        // screens, never below 48px rows. The amount above takes the rest.
        flex: '0 1 481px',
        gap: 4,
        gridTemplateRows: 'repeat(5, minmax(48px, 93px))',
        maxHeight: 481,
        minHeight: 256,
        padding: '0 8px',
        width: '100%',
      }}
    >
      {KEYPAD_ROWS.map((keys) => (
        <div key={keys.join('')} style={row(3, 4)}>
          {keys.map((key) => {
            if (key === '.' && !allowDecimal) return <div key={key} />
            if (key === 'x' && unitKey) {
              return (
                <button
                  key='unit'
                  type='button'
                  data-testid='pos-key-unit'
                  aria-label={unitKey.label}
                  onClick={press(unitKey.onClick)}
                  style={{ ...tile, background: POS_COLORS.key, fontSize: 30 }}
                >
                  {unitKey.label}
                </button>
              )
            }
            return (
              <button
                key={key}
                type='button'
                data-testid={`pos-key-${key}`}
                aria-label={key === 'x' ? 'Delete' : key}
                onClick={press(() => onKey(key))}
                style={{ ...tile, background: POS_COLORS.key, fontSize: 42, position: 'relative' }}
              >
                {key === 'x' ? (
                  // The Figma glyph is drawn centred on a 122×93 tile: keep its own box, centred
                  // and out of flow so it never sets the column's width
                  <img
                    src='/images/icons/figma/pos/backspace.svg'
                    alt=''
                    width={122}
                    height={93}
                    style={{ left: '50%', position: 'absolute', top: '50%', transform: 'translate(-50%, -50%)' }}
                  />
                ) : (
                  key
                )}
              </button>
            )
          })}
        </div>
      ))}
      <div style={row(2, 6)}>
        <button
          type='button'
          data-testid='pos-discard'
          onClick={press(onDiscard)}
          style={{ ...tile, background: POS_COLORS.discard, borderRadius: 6, fontSize: 12, textTransform: 'uppercase' }}
        >
          {discardLabel}
        </button>
        <button
          type='button'
          data-testid='pos-confirm'
          onClick={press(onConfirm)}
          style={{ ...tile, background: POS_COLORS.confirm, borderRadius: 6, fontSize: 12, textTransform: 'uppercase' }}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  )
}
