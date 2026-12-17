import { useRef } from 'react'
import { canBrowserShareData, shareData } from '../lib/share'
import { consoleError } from '../lib/logs'

interface ShareContent {
  title: string
  text: string
}

export function useShare() {
  const sharing = useRef(false)

  const canShare = (content: ShareContent) => canBrowserShareData(content)

  const share = (content: ShareContent) => {
    if (sharing.current) return
    sharing.current = true
    shareData(content)
      .catch(consoleError)
      .finally(() => {
        sharing.current = false
      })
  }

  return { canShare, share }
}
