import * as Dialog from '@radix-ui/react-dialog'
import { ArrowLeft, BookOpen, ChevronDown, ExternalLink, RefreshCw } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  extractHelpToc,
  parseHelpMarkdown,
  type HelpBlock,
  type HelpDocId,
  type HelpInline,
  type HelpListItem,
} from '../core/helpMarkdown'
import './helpDialog.css'

type ImageResolver = (file: string) => string | undefined

const docCache = new Map<HelpDocId, string>()
let cachedImageResolver: ImageResolver | undefined

async function fetchHelpDoc(doc: HelpDocId): Promise<{ text: string; resolveImage: ImageResolver }> {
  const cached = docCache.get(doc)
  if (cached !== undefined && cachedImageResolver) {
    return { text: cached, resolveImage: cachedImageResolver }
  }
  const [mod, images] = await Promise.all([
    cached !== undefined
      ? Promise.resolve({ default: cached })
      : doc === 'schnelleinstieg'
        ? import('../../../docs/schnelleinstieg.md?raw')
        : import('../../../docs/handbuch.md?raw'),
    cachedImageResolver
      ? Promise.resolve({ resolveHelpImage: cachedImageResolver })
      : import('./helpImages'),
  ])
  docCache.set(doc, mod.default)
  cachedImageResolver = images.resolveHelpImage
  return { text: mod.default, resolveImage: images.resolveHelpImage }
}

interface HelpDialogProps {
  open: boolean
  initialDoc?: HelpDocId
  onOpenChange: (open: boolean) => void
  onClosed?: () => void
}

export function HelpDialog({ open, initialDoc = 'schnelleinstieg', onOpenChange, onClosed }: HelpDialogProps) {
  const [doc, setDoc] = useState<HelpDocId>(initialDoc)
  const [content, setContent] = useState<string | undefined>(() => docCache.get(initialDoc))
  const [resolveImage, setResolveImage] = useState<ImageResolver | undefined>(() => cachedImageResolver)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(() =>
    docCache.has(initialDoc) && cachedImageResolver ? 'ready' : 'idle',
  )
  const [reloadToken, setReloadToken] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const tocRef = useRef<HTMLDetailsElement>(null)
  const pendingAnchor = useRef<string | null>(null)
  const wasOpen = useRef(open)

  useEffect(() => {
    if (open && !wasOpen.current) {
      setDoc(initialDoc)
      pendingAnchor.current = null
    }
    wasOpen.current = open
  }, [open, initialDoc])

  useEffect(() => {
    if (!open) return
    const cached = docCache.get(doc)
    if (cached !== undefined && cachedImageResolver) {
      setContent(cached)
      setResolveImage(() => cachedImageResolver)
      setStatus('ready')
      return
    }
    let cancelled = false
    setStatus('loading')
    void fetchHelpDoc(doc)
      .then(({ text, resolveImage: resolver }) => {
        if (cancelled) return
        setContent(text)
        setResolveImage(() => resolver)
        setStatus('ready')
      })
      .catch(() => {
        if (cancelled) return
        setStatus('error')
      })
    return () => { cancelled = true }
  }, [open, doc, reloadToken])

  const blocks = useMemo(
    () => (status === 'ready' && content ? parseHelpMarkdown(content) : []),
    [status, content],
  )
  const toc = useMemo(
    () => (doc === 'handbuch' ? extractHelpToc(blocks) : []),
    [doc, blocks],
  )

  const scrollToHeading = useCallback((anchor: string) => {
    const container = scrollRef.current
    if (!container) return
    const target = [...container.querySelectorAll<HTMLElement>('[data-help-anchor]')].find(
      el => el.dataset.helpAnchor === anchor,
    )
    if (!target) return
    if (tocRef.current) tocRef.current.open = false
    const headHeight = container.querySelector<HTMLElement>('.help-head')?.getBoundingClientRect().height ?? 68
    const containerRect = container.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    if (containerRect.height > 0) {
      const nextTop = Math.max(0, container.scrollTop + (targetRect.top - containerRect.top) - headHeight - 14)
      if (typeof container.scrollTo === 'function') {
        container.scrollTo({ top: nextTop, behavior: 'auto' })
      } else {
        container.scrollTop = nextTop
      }
    } else if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'start' })
    }
  }, [])

  useEffect(() => {
    if (!open || status !== 'ready') return
    const anchor = pendingAnchor.current
    pendingAnchor.current = null
    if (anchor) {
      const frame = requestAnimationFrame(() => scrollToHeading(anchor))
      return () => cancelAnimationFrame(frame)
    }
    if (scrollRef.current) scrollRef.current.scrollTop = 0
    if (tocRef.current) tocRef.current.open = false
  }, [open, doc, status, scrollToHeading])

  function switchDoc(next: HelpDocId, anchor?: string) {
    pendingAnchor.current = anchor ?? null
    if (next === doc) {
      if (anchor) scrollToHeading(anchor)
      else if (scrollRef.current) scrollRef.current.scrollTop = 0
      return
    }
    setDoc(next)
  }

  function renderInline(nodes: readonly HelpInline[], keyPrefix: string): ReactNode {
    return nodes.map((node, i) => {
      const key = `${keyPrefix}-${i}`
      switch (node.type) {
        case 'text':
          return <Fragment key={key}>{node.text}</Fragment>
        case 'code':
          return <code key={key}>{node.text}</code>
        case 'strong':
          return <strong key={key}>{renderInline(node.children, key)}</strong>
        case 'em':
          return <em key={key}>{renderInline(node.children, key)}</em>
        case 'link':
          if (node.kind === 'external') {
            return (
              <a key={key} href={node.href} target="_blank" rel="noopener noreferrer" className="help-ext-link">
                {renderInline(node.children, key)}
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            )
          }
          if (node.kind === 'anchor') {
            return (
              <button key={key} type="button" className="help-inline-link" onClick={() => scrollToHeading(node.anchor)}>
                {renderInline(node.children, key)}
              </button>
            )
          }
          return (
            <button key={key} type="button" className="help-inline-link" onClick={() => switchDoc(node.doc, node.anchor)}>
              {renderInline(node.children, key)}
            </button>
          )
      }
    })
  }

  function renderListItems(items: readonly HelpListItem[], keyPrefix: string): ReactNode {
    return items.map((item, i) => {
      const key = `${keyPrefix}-${i}`
      return (
        <li key={key}>
          {renderInline(item.content, key)}
          {item.subItems && item.subItems.length > 0 && (
            <ul className="help-sublist">{renderListItems(item.subItems, key + '-sub')}</ul>
          )}
        </li>
      )
    })
  }

  function renderBlock(block: HelpBlock, index: number): ReactNode {
    const key = `b-${index}`
    switch (block.type) {
      case 'heading': {
        const inner = renderInline(block.content, key)
        if (block.level === 1) return <h1 key={key} data-help-anchor={block.id} className="font-editorial">{inner}</h1>
        if (block.level === 2) return <h2 key={key} data-help-anchor={block.id} className="font-editorial">{inner}</h2>
        return <h3 key={key} data-help-anchor={block.id}>{inner}</h3>
      }
      case 'paragraph':
        return <p key={key}>{renderInline(block.content, key)}</p>
      case 'image': {
        const src = resolveImage?.(block.file)
        if (!src) return null
        const kind = block.file.toLowerCase().endsWith('.svg') ? 'schema' : 'shot'
        return (
          <figure key={key} className="help-figure" data-kind={kind}>
            <img src={src} alt={block.alt} loading="lazy" decoding="async" />
            {block.caption && (
              <figcaption>{renderInline(block.caption, `${key}-cap`)}</figcaption>
            )}
          </figure>
        )
      }
      case 'hr':
        return <hr key={key} />
      case 'blockquote':
        return (
          <blockquote key={key} data-tone={block.tone}>
            {block.paragraphs.map((para, pIdx) => (
              <p key={`${key}-p-${pIdx}`}>{renderInline(para, `${key}-p-${pIdx}`)}</p>
            ))}
          </blockquote>
        )
      case 'list':
        return block.ordered
          ? <ol key={key}>{renderListItems(block.items, key)}</ol>
          : <ul key={key}>{renderListItems(block.items, key)}</ul>
      case 'table':
        return (
          <div key={key} className="help-table-wrap" role="region" aria-label="Übersichtstabelle" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {block.headers.map((cell, cIdx) => (
                    <th key={`${key}-h-${cIdx}`} scope="col">{renderInline(cell, `${key}-h-${cIdx}`)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rIdx) => (
                  <tr key={`${key}-r-${rIdx}`}>
                    {row.map((cell, cIdx) => (
                      <td key={`${key}-r-${rIdx}-c-${cIdx}`}>{renderInline(cell, `${key}-r-${rIdx}-c-${cIdx}`)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
    }
  }

  const segmentStyle = { '--pill-index': doc === 'schnelleinstieg' ? 0 : 1, '--pill-count': 2 } as CSSProperties

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Content className="help-dialog" aria-describedby={undefined}
          onCloseAutoFocus={open ? undefined : onClosed}>
          <Dialog.Title className="sr-only">Hilfe und Handbuch</Dialog.Title>
          <div className="help-scroll" ref={scrollRef}>
            <div className="help-head">
              <div className="help-head-inner">
                <Dialog.Close className="icon-button help-back" aria-label="Hilfe schließen">
                  <ArrowLeft size={21} />
                </Dialog.Close>
                <div className="help-segment" role="group" aria-label="Hilfe-Ansicht" style={segmentStyle}>
                  <button type="button" aria-pressed={doc === 'schnelleinstieg'}
                    onClick={() => switchDoc('schnelleinstieg')}>
                    Schnelleinstieg
                  </button>
                  <button type="button" aria-pressed={doc === 'handbuch'}
                    onClick={() => switchDoc('handbuch')}>
                    Handbuch
                  </button>
                </div>
              </div>
            </div>

            <div className="help-body">
              {status === 'loading' && (
                <p className="help-status" role="status">Hilfe wird geladen …</p>
              )}
              {status === 'error' && (
                <div className="help-error" role="alert">
                  <p>Die Hilfe konnte gerade nicht geladen werden.</p>
                  <button type="button" className="help-retry" onClick={() => setReloadToken(n => n + 1)}>
                    <RefreshCw size={16} aria-hidden="true" />
                    <span>Erneut versuchen</span>
                  </button>
                </div>
              )}
              {status === 'ready' && (
                <article className="help-article">
                  {toc.length > 0 && (
                    <details className="help-toc" ref={tocRef}>
                      <summary>
                        <BookOpen size={17} aria-hidden="true" />
                        <span>Kapitel ({toc.length})</span>
                        <ChevronDown size={17} className="help-toc-chevron" aria-hidden="true" />
                      </summary>
                      <div className="help-toc-list" role="navigation" aria-label="Kapitelverzeichnis">
                        {toc.map(entry => (
                          <button key={entry.id} type="button" className="help-toc-item"
                            onClick={() => scrollToHeading(entry.id)}>
                            {entry.text}
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                  {blocks.map(renderBlock)}
                </article>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
