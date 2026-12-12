/**
 * Text size for the whole app (Settings → General): scales the root font
 * size, so everything sized in rem grows or shrinks together.
 * public/theme-init.js applies the same rule before first paint.
 */

export const TEXT_SIZES = ['small', 'normal', 'large'] as const
export type TextSize = typeof TEXT_SIZES[number]
export const TEXT_SIZE_KEY = 'myworker:text-size'
const ROOT_SIZE: Record<TextSize, string> = { small: '87.5%', normal: '', large: '112.5%' }

export function getTextSize(): TextSize {
  try {
    const v = localStorage.getItem(TEXT_SIZE_KEY)
    return v === 'small' || v === 'large' ? v : 'normal'
  } catch {
    return 'normal'
  }
}

export function applyTextSize(size: TextSize = getTextSize()): void {
  document.documentElement.style.fontSize = ROOT_SIZE[size]
}

export function setTextSize(size: TextSize): void {
  try {
    if (size === 'normal') localStorage.removeItem(TEXT_SIZE_KEY)
    else localStorage.setItem(TEXT_SIZE_KEY, size)
  } catch { /* this session only */ }
  applyTextSize(size)
}
