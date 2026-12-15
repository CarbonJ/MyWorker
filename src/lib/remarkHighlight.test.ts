/** ==highlighted== text renders as <mark> in read-only views, as it does in the editor. */

import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { remarkHighlight } from './remarkHighlight'

const render = (md: string) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm, remarkHighlight] }, md))

describe('remarkHighlight', () => {
  it('marks highlighted text, including inside other formatting and lists', () => {
    expect(render('Before ==key point== after')).toBe('<p>Before <mark>key point</mark> after</p>')
    expect(render('**bold ==and marked==**')).toBe('<p><strong>bold <mark>and marked</mark></strong></p>')
    expect(render('- ==one==\n- two ==2== x')).toContain('<li><mark>one</mark></li>')
  })

  it('leaves code, a lone == and comparisons alone', () => {
    expect(render('`==code==`')).toBe('<p><code>==code==</code></p>')
    expect(render('a == b')).toBe('<p>a == b</p>')
  })
})
