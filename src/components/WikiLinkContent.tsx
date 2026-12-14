import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { remarkHighlight } from '@/lib/remarkHighlight'
import { useWikiEntities } from '@/hooks/useWikiEntities'
import { parseAssetSrc } from '@/db/assets'
import { findHashtags, tagLabel } from '@/lib/tags'
import { entityRoute } from '@/lib/wikiRoutes'
import { findWikiEntity, findWikiLinks } from '@/lib/wikiLinks'
import { AssetImageDisplay } from '@/components/AssetImageDisplay'
import { selectionHtml } from '@/lib/richCopy'
import type { WikiEntity } from '@/types'

/** Markdown link title marking a [[wiki link]] in the rendered text */
const WIKI_TITLE = 'myworker-wiki-link'

/** Plain text of rendered link children (a link name is text, possibly formatted). */
function textOf(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && 'props' in node) return textOf((node.props as { children?: React.ReactNode }).children)
  return ''
}

interface Props {
  children: string
  className?: string
  wikiEntities?: WikiEntity[]
}

export function WikiLinkContent({ children, className, wikiEntities: propEntities }: Props) {
  const navigate = useNavigate()
  const loadedEntities = useWikiEntities()
  const wikiEntities = propEntities ?? loadedEntities

  const processed = useMemo(() => {
    // Links are matched the same way the editor colours them (findWikiEntity), and
    // both [[Name]] and the serializer's escaped \[\[Name\]\] are recognised.
    let out = children
    for (const link of findWikiLinks(children).reverse()) {
      const entity = findWikiEntity(wikiEntities, link.name)
      // The name stays as written (escapes and all) so markdown renders it as typed
      // The "wiki" title marks it, so copying puts the [[link]] back (see richCopy)
      const md = entity ? `[${link.name}](${entityRoute(entity)} "${WIKI_TITLE}")` : `**\\[\\[${link.name}\\]\\]**`
      out = out.slice(0, link.index) + md + out.slice(link.index + link.length)
    }
    // #tags become links to the Tags screen (rendered as chips by the `a` override below),
    // shown with spaces for hyphens like every other tag pill.
    // Replaced back-to-front so earlier offsets stay valid.
    for (const tag of findHashtags(out).reverse()) {
      out = out.slice(0, tag.index) +
        `[#${tagLabel(tag.name)}](/tags?tag=${encodeURIComponent(tag.name)})` +
        out.slice(tag.index + tag.length)
    }
    return out
  }, [children, wikiEntities])

  // Copying keeps formatting when pasted into an editor (see src/lib/richCopy.ts)
  const handleCopy = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const sel = window.getSelection()
    const html = sel && selectionHtml(e.currentTarget, sel)
    if (!html || !sel) return
    e.clipboardData.setData('text/html', html)
    e.clipboardData.setData('text/plain', sel.toString())
    e.preventDefault()
  }

  return (
    <div className={`prose prose-sm dark:prose-invert max-w-none ${className ?? ''}`} onCopy={handleCopy}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkHighlight]}
        // Preserve the custom asset:// scheme (react-markdown strips unknown schemes by default).
        urlTransform={(url) => (url.startsWith('asset://') ? url : defaultUrlTransform(url))}
        components={{
          img({ src, alt }) {
            const parts = parseAssetSrc(typeof src === 'string' ? src : '')
            if (parts) {
              return (
                <span data-asset-src={src as string} className="contents">
                  <AssetImageDisplay filename={parts.filename} width={parts.width} unit={parts.unit} display={parts.display} />
                </span>
              )
            }
            return <img src={typeof src === 'string' ? src : undefined} alt={alt ?? ''} className="inline-block max-w-full rounded border border-border align-top" />
          },
          a({ href, children, title, ...props }) {
            // Internal app routes start with / — use SPA navigation, never a new tab
            if (href?.startsWith('/tags?tag=')) {
              return (
                <button type="button" onClick={() => navigate(href!)} className="hashtag cursor-pointer border-none font-[inherit] inline"
                  data-md-source={`#${decodeURIComponent(href.slice('/tags?tag='.length))}`}>
                  {children}
                </button>
              )
            }
            if (href?.startsWith('/')) {
              return (
                <button
                  type="button"
                  onClick={() => navigate(href!)}
                  data-md-source={title === WIKI_TITLE ? `[[${textOf(children)}]]` : undefined}
                  className="text-blue-600 dark:text-blue-400 underline decoration-dotted hover:opacity-75 cursor-pointer bg-transparent border-none p-0 font-[inherit] inline"
                >
                  {children}
                </button>
              )
            }
            return (
              <a href={href} title={title} target="_blank" rel="noopener noreferrer"
                className="text-blue-600 dark:text-blue-400 underline underline-offset-2 hover:opacity-80 break-all"
                {...props}
              >
                {children}
              </a>
            )
          },
        }}
      >
        {processed}
      </ReactMarkdown>
    </div>
  )
}
