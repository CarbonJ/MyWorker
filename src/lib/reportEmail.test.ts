// @vitest-environment happy-dom
/**
 * Copy for email: the font setting. The HTML itself (formatting, and that
 * nothing active from text typed into a report gets through) is checked in a
 * real browser by e2e/app.spec.ts: DOMPurify does not work in the simulated DOM
 * used here (it keeps <script> and drops headings), so a test here would prove
 * nothing.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { EMAIL_FONT_KEY, EMAIL_FONT_SIZE_KEY, loadEmailFont, reportEmailHtml } from './reportEmail'

beforeEach(() => localStorage.clear())

describe('email font', () => {
  it('uses the font chosen in Settings, and ignores an unknown one', () => {
    localStorage.setItem(EMAIL_FONT_KEY, 'Georgia')
    localStorage.setItem(EMAIL_FONT_SIZE_KEY, '12')
    expect(reportEmailHtml('x')).toMatch(/font-family:'Georgia'.*font-size:12pt/)
    localStorage.setItem(EMAIL_FONT_KEY, "Comic'; color:red")
    localStorage.setItem(EMAIL_FONT_SIZE_KEY, '99')
    expect(loadEmailFont()).toEqual({ font: 'Calibri', size: 11 })
  })

})
