// @vitest-environment happy-dom
/**
 * How saved Markdown looks when it is read (work log, task and project text,
 * reports on screen): [[links]] become links to the right screen, a link to
 * nothing is shown as missing, #tags become chips, asset:// images load, and
 * nothing in a note can run script or open a javascript: link. Code is shown
 * exactly as written, never as links or tags.
 */

import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { WikiLinkContent } from './WikiLinkContent'
import type { WikiEntity } from '@/types'

const ENTITIES: WikiEntity[] = [
  { type: 'project', id: 7, name: 'Vendor Review' },
  { type: 'project', id: 8, name: 'Old Project', archived: true },
  { type: 'contact', id: 3, name: 'Dana Lee' },
  { type: 'page', id: 12, name: 'Ideas' },
  { type: 'area', id: 4, name: 'Third Party' },
]

const render = (md: string) => renderToStaticMarkup(
  createElement(MemoryRouter, null, createElement(WikiLinkContent, { wikiEntities: ENTITIES, children: md })),
)

/** Only the parts that matter: tag, data-md-source, href, rel, target. */
const doc = (md: string) => new DOMParser().parseFromString(render(md), 'text/html').body

describe('links', () => {
  it('each kind of [[link]] renders as a link to its screen, matched however it is written', () => {
    const html = render('[[Vendor Review]], [[vendor  review]], [[Dana Lee]], [[Ideas]], [[Third Party]], [[Old Project]]')
    expect(html.match(/data-md-source="\[\[[^"]+\]\]"/g)).toEqual([
      'data-md-source="[[Vendor Review]]"', 'data-md-source="[[vendor  review]]"', 'data-md-source="[[Dana Lee]]"',
      'data-md-source="[[Ideas]]"', 'data-md-source="[[Third Party]]"', 'data-md-source="[[Old Project]]"',
    ])
    // Text shown as written
    expect(html).toContain('>vendor  review</button>')
  })

  it('a link to nothing shows as [[name]] in bold, not as a link', () => {
    const html = render('see [[Nobody Here]]')
    expect(html).toContain('<strong>[[Nobody Here]]</strong>')
    expect(html).not.toContain('data-md-source')
  })

  it('links and tags inside code are shown as written', () => {
    const html = render('`[[Vendor Review]] #risk-log`\n\n```\n[[Dana Lee]] #audit\n```')
    expect(html).toContain('<code>[[Vendor Review]] #risk-log</code>')
    expect(html).toContain('[[Dana Lee]] #audit')
    expect(html).not.toContain('<button')
  })

  it('links work inside lists, quotes, tables, headings and bold text', () => {
    const md = '- [[Vendor Review]]\n\n> [[Dana Lee]]\n\n| a |\n| --- |\n| [[Ideas]] |\n\n## [[Third Party]]\n\n**[[Old Project]]**'
    expect(render(md).match(/data-md-source="\[\[/g)).toHaveLength(5)
  })

  it('an escaped link saved by the editor (\\[\\[name\\]\\]) still works', () => {
    expect(render('\\[\\[Vendor Review\\]\\]')).toContain('data-md-source="[[Vendor Review]]"')
  })
})

describe('tags', () => {
  it('#tags become chips shown with spaces, pointing at the tag as stored', () => {
    const html = render('Logged #risk-log and #Audit.')
    expect(html).toContain('data-md-source="#risk-log"')
    expect(html).toContain('>#risk log</button>')
    expect(html).toContain('data-md-source="#Audit"')
  })

  it('headings, colours, issue numbers and URL fragments are not tags', () => {
    const html = render('# Heading\n\ncolour #fff, issue #123, [x](https://example.com/#frag)')
    expect(html).not.toContain('class="hashtag')
    expect(html).toContain('<h1>Heading</h1>')
  })
})

describe('formatting', () => {
  it('renders the formatting the editor saves', () => {
    const html = render('**b** *i* ~~s~~ ==h== `c`\n\n- [x] done\n- [ ] open\n\n| A |\n| --- |\n| 1 |\n\n> q')
    for (const part of ['<strong>b</strong>', '<em>i</em>', '<del>s</del>', '<mark>h</mark>', '<code>c</code>',
      'type="checkbox"', '<table>', '<blockquote>']) expect(html).toContain(part)
  })

  it('a line break and the blank-line placeholder show as a break and a blank line', () => {
    expect(render('a\\\nb')).toContain('a<br/>')
    expect(render('one\n\n \n\ntwo')).toMatch(/<p>one<\/p>\s*<p>\u00A0<\/p>\s*<p>two<\/p>/)
  })

  it('asset:// images are kept for the image loader; other images are plain', () => {
    expect(render('![chart](asset://chart.png?w=40)')).toContain('data-asset-src="asset://chart.png?w=40"')
    expect(render('![x](https://example.com/x.png)')).toContain('<img src="https://example.com/x.png"')
  })
})

describe('safety', () => {
  it('raw HTML in a note is shown as text, never run', () => {
    const body = doc('<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">\n\ntext <b onclick="x()">b</b>')
    expect(body.querySelector('script, [onerror], [onclick], b')).toBeNull()
  })

  it('javascript: and data: links lose their target', () => {
    const body = doc('[a](javascript:alert(1)) [b](JAVASCRIPT:alert(1)) [c](data:text/html,x) [d](vbscript:x)')
    for (const a of Array.from(body.querySelectorAll('a'))) {
      expect(a.getAttribute('href') ?? '').not.toMatch(/^\s*(javascript|data|vbscript):/i)
    }
  })

  it('outside links open in a new tab without access back to the app', () => {
    const a = doc('[site](https://example.com)').querySelector('a')!
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('a link name cannot break out of the link it becomes', () => {
    const html = render('[[x](javascript:alert(1)) "y]]')
    expect(html).not.toMatch(/href="javascript:/i)
  })
})
