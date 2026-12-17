import { useLayoutEffect, useState, type RefObject } from 'react'

// Text-fitting for big numeric values (swap amounts): pick the largest font
// size at which a value fits its box, measured rather than guessed from the
// character count, since digits, separators and the font all differ in width.

let measureCanvas: HTMLCanvasElement | undefined

/** Width in px of `text` drawn at `fontSize` px, or an estimate where canvas text metrics are unavailable (jsdom). */
export const measureTextWidth = (text: string, fontSize: number, fontFamily: string, fontWeight: string): number => {
  if (typeof document !== 'undefined') {
    measureCanvas ??= document.createElement('canvas')
    const ctx = typeof measureCanvas.getContext === 'function' ? measureCanvas.getContext('2d') : null
    if (ctx && typeof ctx.measureText === 'function') {
      ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`
      const width = ctx.measureText(text).width
      if (width > 0 || text === '') return width
    }
  }
  // Bold digits are a little over half an em wide.
  return text.length * fontSize * 0.6
}

// A web font that hasn't loaded yet is measured in its fallback, so leave a
// little room rather than fitting to the last pixel.
const FIT_SAFETY = 0.94

export interface FitFont {
  family: string
  weight: string
}

/**
 * The largest whole-pixel font size in [min, max] at which `text` fits in
 * `width` px, or undefined if it doesn't fit even at `min`.
 */
export const fitFontSize = (text: string, width: number, font: FitFont, max: number, min: number): number | undefined => {
  if (width <= 0) return max
  const available = width * FIT_SAFETY
  const widthAtMax = measureTextWidth(text, max, font.family, font.weight)
  if (widthAtMax <= available) return max
  const size = Math.floor((max * available) / widthAtMax)
  if (size < min) return undefined
  return size
}

/**
 * Width of an element's content box and the font it renders with, kept up to
 * date as the element resizes and once web fonts finish loading.
 */
export const useFitBox = (ref: RefObject<HTMLElement>): { width: number; font: FitFont } => {
  const [box, setBox] = useState<{ width: number; font: FitFont }>({
    width: 0,
    font: { family: 'sans-serif', weight: '700' },
  })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return

    const read = () => {
      const style = window.getComputedStyle(el)
      const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
      const width = Math.max(0, el.clientWidth - padding)
      const font = { family: style.fontFamily || 'sans-serif', weight: style.fontWeight || '700' }
      setBox((prev) =>
        prev.width === width && prev.font.family === font.family && prev.font.weight === font.weight
          ? prev
          : { width, font },
      )
    }

    read()
    let cancelled = false
    document.fonts?.ready.then(() => {
      if (!cancelled) read()
    })
    if (typeof ResizeObserver === 'undefined') {
      return () => {
        cancelled = true
      }
    }
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [ref])

  return box
}
