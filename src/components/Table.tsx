import Text from './Text'
import FlexRow from './FlexRow'
import FlexCol from './FlexCol'
import { prettyLongText } from '../lib/format'
import { useState } from 'react'
import Focusable from './Focusable'
import { copyToClipboard } from '../lib/clipboard'
import { useToast } from './Toast'
import { hapticSubtle } from '../lib/haptics'
import ExternalLinkIcon from '../icons/ExternalLink'

export type TableLine = [string, string | undefined, JSX.Element?, (() => void)?]
export type TableData = TableLine[]

/**
 * `wrapValues` shows each value whole, wrapping if it must, instead of
 * shortening it to "start...end". Use it for amounts and rates, which are
 * wrong once cut; the default suits ids and addresses.
 */
export default function Table({ data, wrapValues = false }: { data: TableData; wrapValues?: boolean }) {
  const [focused, setFocused] = useState(false)

  const { toast } = useToast()

  const copy = (value: string) => {
    hapticSubtle()
    copyToClipboard(value)
    toast('Copied to clipboard')
  }

  const focusOnFirstRow = () => {
    setFocused(true)
    if (data.length === 0) return
    const id = data[0][0]
    const first = document.getElementById(id) as HTMLElement
    if (first) first.focus()
  }

  const focusOnOuterShell = () => {
    setFocused(false)
    const outer = document.getElementById('outer') as HTMLElement
    if (outer) outer.focus()
  }

  const ariaLabel = (title?: string, value?: string) => {
    if (!title || !value) return 'Pressing Enter enables keyboard navigation of the table'
    return `Title ${title} with status ${value}. Press Escape to exit keyboard navigation.`
  }

  return (
    <Focusable id='outer' inactive={focused} onEnter={focusOnFirstRow} ariaLabel={ariaLabel()}>
      <FlexCol gap='0.5rem'>
        {data.map(([title, value, icon, onClick]) =>
          value == '' || value === undefined || value === null ? null : (
            <Focusable
              id={title}
              key={title}
              inactive={!focused}
              onEnter={() => (onClick ? onClick() : copy(value))}
              onEscape={focusOnOuterShell}
              ariaLabel={ariaLabel(title, value)}
            >
              {wrapValues ? (
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '.5rem' }}>
                  {/* The label keeps its width; the value takes the rest and wraps. */}
                  <div style={{ flex: '0 0 auto' }}>
                    <FlexRow color='neutral-500'>
                      {icon}
                      <Text small thin>
                        {title}
                      </Text>
                    </FlexRow>
                  </div>
                  <div style={{ flex: '0 1 auto', minWidth: 0 }}>
                    <Text color='dark' copy={value} small bold right wrap testId={title}>
                      {value}
                    </Text>
                  </div>
                </div>
              ) : (
              <FlexRow between>
                <FlexRow color='neutral-500'>
                  {icon}
                  <Text small thin>
                    {title}
                  </Text>
                </FlexRow>
                <FlexRow end gap='0.25rem'>
                  {onClick ? (
                    <span onClick={onClick} style={{ cursor: 'pointer', color: 'var(--neutral-500)' }}>
                      <ExternalLinkIcon />
                    </span>
                  ) : null}
                  <Text color='dark' copy={value} small bold testId={title}>
                    {prettyLongText(value, onClick ? 8 : undefined)}
                  </Text>
                </FlexRow>
              </FlexRow>
              )}
            </Focusable>
          ),
        )}
      </FlexCol>
    </Focusable>
  )
}
