import { describe, it, expect } from 'vitest'
import { externalHref } from './externalLink'

describe('externalHref', () => {
  it('opens web and mail addresses', () => {
    expect(externalHref('https://example.com/a?b=1')).toBe('https://example.com/a?b=1')
    expect(externalHref(' HTTP://example.com ')).toBe('HTTP://example.com')
    expect(externalHref('mailto:someone@example.com')).toBe('mailto:someone@example.com')
  })
  it('ignores anything that is not a web link', () => {
    for (const h of [null, undefined, '', 'javascript:alert(1)', ' javascript:alert(1)', 'data:text/html,x', 'asset://img.png', '/projects/1', 'file:///etc/passwd', 'example.com']) {
      expect(externalHref(h)).toBeNull()
    }
  })
})
