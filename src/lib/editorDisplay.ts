/**
 * Editor width and font (Settings → Editor), applied as CSS variables on
 * every markdown field and rendered note (.prose.prose-sm in index.css).
 */

export const PROSE_FONT_KEY = 'myworker:prose-font'
export const PROSE_WIDTH_KEY = 'myworker:prose-width'

export const PROSE_FONTS: Record<string, string> = {
  sans: 'inherit',
  serif: 'Georgia, Cambria, "Times New Roman", serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
}

export const PROSE_WIDTHS: Record<string, string> = {
  full: 'none',
  readable: '75ch',
}

export function setProseFont(font: string): void {
  try { localStorage.setItem(PROSE_FONT_KEY, font) } catch { /* this session only */ }
  document.documentElement.style.setProperty('--prose-font', PROSE_FONTS[font] ?? 'inherit')
}

export function setProseWidth(width: string): void {
  try { localStorage.setItem(PROSE_WIDTH_KEY, width) } catch { /* this session only */ }
  document.documentElement.style.setProperty('--prose-max-width', PROSE_WIDTHS[width] ?? 'none')
}
