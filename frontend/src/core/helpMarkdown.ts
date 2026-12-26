export type HelpDocId = 'schnelleinstieg' | 'handbuch'

export type HelpInline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: HelpInline[] }
  | { type: 'em'; children: HelpInline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; kind: 'external'; href: string; children: HelpInline[] }
  | { type: 'link'; kind: 'anchor'; anchor: string; children: HelpInline[] }
  | { type: 'link'; kind: 'doc'; doc: HelpDocId; anchor?: string; children: HelpInline[] }

export interface HelpListItem {
  content: HelpInline[]
  subItems?: HelpListItem[]
}

export type HelpBlock =
  | { type: 'heading'; level: 1 | 2 | 3; id: string; text: string; content: HelpInline[] }
  | { type: 'paragraph'; content: HelpInline[] }
  | { type: 'image'; file: string; alt: string; caption?: HelpInline[] }
  | { type: 'list'; ordered: boolean; items: HelpListItem[] }
  | { type: 'table'; headers: HelpInline[][]; rows: HelpInline[][][] }
  | { type: 'blockquote'; tone?: 'tip' | 'warn'; paragraphs: HelpInline[][] }
  | { type: 'hr' }

export interface HelpTocEntry {
  id: string
  text: string
  level: 2 | 3
}

/**
 * Deterministic German-friendly anchor slugifier.
 * Maps umlauts (ä/ö/ü/ß) to ASCII equivalents and collapses punctuation to hyphens.
 */
export function slugifyHeading(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[`*_~]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function stripInlineSyntax(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim()
}

export type ClassifiedLink =
  | { kind: 'external'; href: string }
  | { kind: 'anchor'; anchor: string }
  | { kind: 'doc'; doc: HelpDocId; anchor?: string }
  | null

/**
 * Strict URL/link classifier:
 * - External links ONLY allowed for https:// (blocks javascript:, data:, http:, file:, etc.)
 * - Internal anchors (#slug)
 * - Relative cross-references between schnelleinstieg.md and handbuch.md (optional #anchor)
 */
export function classifyHelpLink(rawTarget: string): ClassifiedLink {
  const target = rawTarget.trim()
  if (!target || /[\s\u0000-\u001f]/.test(target)) return null

  if (/^https:\/\/[^\s]+$/i.test(target)) {
    return { kind: 'external', href: target }
  }

  if (target.startsWith('#')) {
    const anchor = slugifyHeading(decodeAnchor(target.slice(1)))
    return anchor ? { kind: 'anchor', anchor } : null
  }

  const docMatch = /^(?:\.\/)?(schnelleinstieg|handbuch)\.md(?:#([^\s]+))?$/i.exec(target)
  if (docMatch) {
    const doc = docMatch[1]!.toLowerCase() as HelpDocId
    const rawAnchor = docMatch[2]
    const anchor = rawAnchor ? slugifyHeading(decodeAnchor(rawAnchor)) : undefined
    return anchor ? { kind: 'doc', doc, anchor } : { kind: 'doc', doc }
  }

  return null
}

const SAFE_HELP_IMAGE = /^\.\/bilder\/([a-z0-9][a-z0-9._-]*\.(?:webp|png|svg))$/i

/**
 * Strict image path whitelist:
 * - ONLY allows relative paths directly inside ./bilder/ with .webp, .png or .svg extension.
 * - Blocks http:, https:, data:, javascript:, path traversal (..), subdirectories and control chars.
 */
export function classifyHelpImage(rawSrc: string): string | null {
  const src = rawSrc.trim()
  if (!src || /[\s\u0000-\u001f]/.test(src)) return null
  const match = SAFE_HELP_IMAGE.exec(src)
  if (!match) return null
  const file = match[1]!
  if (file.includes('..') || file.includes('/') || file.includes('\\')) return null
  return file
}

function decodeAnchor(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export function parseInline(text: string): HelpInline[] {
  const nodes: HelpInline[] = []
  let i = 0
  let buffer = ''

  const flush = () => {
    if (buffer) {
      nodes.push({ type: 'text', text: buffer })
      buffer = ''
    }
  }

  while (i < text.length) {
    const ch = text[i]!

    // Escaped character (e.g. \| inside table cells)
    if (ch === '\\' && i + 1 < text.length) {
      buffer += text[i + 1]!
      i += 2
      continue
    }

    // Inline code span: `...`
    if (ch === '`') {
      const end = text.indexOf('`', i + 1)
      if (end > i + 1) {
        flush()
        nodes.push({ type: 'code', text: text.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }

    // Link: [label](target)
    if (ch === '[') {
      const closeBracket = findMatchingBracket(text, i)
      if (closeBracket > i && text[closeBracket + 1] === '(') {
        const closeParen = findMatchingParen(text, closeBracket + 1)
        if (closeParen > closeBracket + 2) {
          const label = text.slice(i + 1, closeBracket)
          const rawTarget = text.slice(closeBracket + 2, closeParen)
          const classified = classifyHelpLink(rawTarget)
          flush()
          if (classified?.kind === 'external') {
            nodes.push({ type: 'link', kind: 'external', href: classified.href, children: parseInline(label) })
          } else if (classified?.kind === 'anchor') {
            nodes.push({ type: 'link', kind: 'anchor', anchor: classified.anchor, children: parseInline(label) })
          } else if (classified?.kind === 'doc') {
            nodes.push({
              type: 'link',
              kind: 'doc',
              doc: classified.doc,
              ...(classified.anchor ? { anchor: classified.anchor } : {}),
              children: parseInline(label),
            })
          } else {
            // Unsafe or unsupported URL scheme -> render safely as plain text.
            nodes.push(...parseInline(label))
          }
          i = closeParen + 1
          continue
        }
      }
    }

    // Bold: **...**
    if (ch === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2)
      if (end > i + 2) {
        flush()
        nodes.push({ type: 'strong', children: parseInline(text.slice(i + 2, end)) })
        i = end + 2
        continue
      }
    }

    // Italic: *...* (must not start/end with whitespace)
    if (ch === '*' && text[i + 1] !== '*' && text[i + 1] !== ' ' && text[i + 1] !== undefined) {
      const end = findClosingEmphasis(text, i + 1)
      if (end > i + 1) {
        flush()
        nodes.push({ type: 'em', children: parseInline(text.slice(i + 1, end)) })
        i = end + 1
        continue
      }
    }

    buffer += ch
    i++
  }

  flush()
  return nodes
}

function findMatchingBracket(text: string, start: number): number {
  let depth = 0
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue }
    if (text[i] === '[') depth++
    else if (text[i] === ']') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function findMatchingParen(text: string, start: number): number {
  let depth = 0
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue }
    if (text[i] === '(') depth++
    else if (text[i] === ')') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function findClosingEmphasis(text: string, start: number): number {
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue }
    if (text[i] === '`') {
      const endCode = text.indexOf('`', i + 1)
      if (endCode > i) { i = endCode; continue }
    }
    if (text[i] === '*' && text[i + 1] !== '*' && text[i - 1] !== '*' && text[i - 1] !== ' ') {
      return i
    }
  }
  return -1
}

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells: string[] = []
  let current = ''
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|'
      i++
    } else if (trimmed[i] === '|') {
      cells.push(current.trim())
      current = ''
    } else {
      current += trimmed[i]!
    }
  }
  cells.push(current.trim())
  return cells
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('|')) return false
  const cells = splitTableCells(trimmed)
  return cells.length >= 2 && cells.every(c => /^:?-{3,}:?$/.test(c))
}

function isHr(line: string): boolean {
  return /^(?:-{3,}|\*{3,}|_{3,})$/.test(line.trim())
}

function headingMatch(line: string): { level: 1 | 2 | 3; raw: string } | null {
  const m = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line)
  if (!m) return null
  return { level: m[1]!.length as 1 | 2 | 3, raw: m[2]! }
}

function listLineMatch(line: string): { indent: number; ordered: boolean; text: string } | null {
  const m = /^(\s*)(?:([-*])\s+|(\d+)\.\s+)(.+)$/.exec(line)
  if (!m) return null
  return { indent: m[1]!.length, ordered: !!m[3], text: m[4]!.trim() }
}

function imageLineMatch(line: string): { alt: string; rawSrc: string; title?: string } | null {
  const m = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/.exec(line.trim())
  if (!m) return null
  return { alt: m[1]!.trim(), rawSrc: m[2]!, ...(m[3] ? { title: m[3].trim() } : {}) }
}

function captionLineMatch(line: string): string | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('*') || trimmed.startsWith('**') || !trimmed.endsWith('*') || trimmed.endsWith('**')) {
    return null
  }
  const inner = trimmed.slice(1, -1).trim()
  if (!inner || inner.includes('\n')) return null
  return inner
}

function inlinePlainText(nodes: readonly HelpInline[]): string {
  return nodes
    .map(n => (n.type === 'text' || n.type === 'code' ? n.text : inlinePlainText(n.children)))
    .join('')
}

function classifyQuoteTone(paragraphs: readonly HelpInline[][]): 'tip' | 'warn' | undefined {
  const first = paragraphs[0]
  if (!first) return undefined
  const text = inlinePlainText(first).trim()
  if (/^(?:kopfhörer-)?tipp:/i.test(text)) return 'tip'
  if (/^(?:achtung|wichtig):/i.test(text)) return 'warn'
  return undefined
}

export function parseHelpMarkdown(source: string): HelpBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: HelpBlock[] = []
  const usedIds = new Map<string, number>()

  const uniqueSlug = (rawText: string): string => {
    const base = slugifyHeading(rawText) || 'abschnitt'
    const count = usedIds.get(base) ?? 0
    usedIds.set(base, count + 1)
    return count === 0 ? base : `${base}-${count + 1}`
  }

  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    // Horizontal rule
    if (isHr(trimmed)) {
      blocks.push({ type: 'hr' })
      i++
      continue
    }

    // Heading (#, ##, ###)
    const heading = headingMatch(line)
    if (heading) {
      const plain = stripInlineSyntax(heading.raw)
      blocks.push({
        type: 'heading',
        level: heading.level,
        id: uniqueSlug(plain),
        text: plain,
        content: parseInline(heading.raw),
      })
      i++
      continue
    }

    // Standalone image block: ![alt](./bilder/file.webp) + optional italic caption on next line
    const image = imageLineMatch(trimmed)
    if (image) {
      i++
      const file = classifyHelpImage(image.rawSrc)
      let captionText = image.title
      if (i < lines.length) {
        const maybeCaption = captionLineMatch(lines[i]!)
        if (maybeCaption !== null) {
          captionText = maybeCaption
          i++
        }
      }
      if (file) {
        blocks.push({
          type: 'image',
          file,
          alt: image.alt,
          ...(captionText ? { caption: parseInline(captionText) } : {}),
        })
      }
      continue
    }

    // Blockquote (> ...)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i]!.trim().startsWith('>')) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ''))
        i++
      }
      const paragraphs: HelpInline[][] = []
      let current: string[] = []
      const pushQuoteParagraph = () => {
        if (current.length) {
          paragraphs.push(parseInline(current.join(' ').trim()))
          current = []
        }
      }
      for (const ql of quoteLines) {
        if (!ql.trim()) {
          pushQuoteParagraph()
        } else if (ql.endsWith('  ')) {
          current.push(ql.trim())
          pushQuoteParagraph()
        } else {
          current.push(ql.trim())
        }
      }
      pushQuoteParagraph()
      if (paragraphs.length) {
        const tone = classifyQuoteTone(paragraphs)
        blocks.push({ type: 'blockquote', ...(tone ? { tone } : {}), paragraphs })
      }
      continue
    }

    // Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]!)) {
      const headers = splitTableCells(line).map(cell => parseInline(cell))
      i += 2
      const rows: HelpInline[][][] = []
      while (i < lines.length) {
        const rowLine = lines[i]!.trim()
        if (!rowLine || !rowLine.includes('|')) break
        rows.push(splitTableCells(rowLine).map(cell => parseInline(cell)))
        i++
      }
      blocks.push({ type: 'table', headers, rows })
      continue
    }

    // Ordered / unordered list (supports 1 level of nested sub-items)
    const firstList = listLineMatch(line)
    if (firstList && firstList.indent === 0) {
      const ordered = firstList.ordered
      const items: HelpListItem[] = []
      while (i < lines.length) {
        const cur = listLineMatch(lines[i]!)
        if (!cur) break
        if (cur.indent === 0) {
          if (cur.ordered !== ordered) break
          items.push({ content: parseInline(cur.text) })
          i++
        } else if (items.length > 0) {
          const parent = items[items.length - 1]!
          parent.subItems ??= []
          parent.subItems.push({ content: parseInline(cur.text) })
          i++
        } else {
          break
        }
      }
      blocks.push({ type: 'list', ordered, items })
      continue
    }

    // Paragraph
    const paraLines: string[] = []
    while (i < lines.length) {
      const raw = lines[i]!
      const t = raw.trim()
      if (!t || isHr(t) || headingMatch(raw) || imageLineMatch(t) || t.startsWith('>')) break
      const maybeList = listLineMatch(raw)
      if (maybeList && maybeList.indent === 0) break
      if (t.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]!)) break
      paraLines.push(t)
      i++
    }
    if (paraLines.length) {
      blocks.push({ type: 'paragraph', content: parseInline(paraLines.join(' ')) })
    }
  }

  return blocks
}

export function extractHelpToc(blocks: readonly HelpBlock[]): HelpTocEntry[] {
  const entries: HelpTocEntry[] = []
  for (const block of blocks) {
    if (block.type === 'heading' && block.level === 2) {
      entries.push({ id: block.id, text: block.text, level: 2 })
    }
  }
  return entries
}

export function collectHelpLinks(blocks: readonly HelpBlock[]): Array<Extract<HelpInline, { type: 'link' }>> {
  const links: Array<Extract<HelpInline, { type: 'link' }>> = []
  const walkInline = (nodes: readonly HelpInline[]) => {
    for (const node of nodes) {
      if (node.type === 'link') {
        links.push(node)
        walkInline(node.children)
      } else if (node.type === 'strong' || node.type === 'em') {
        walkInline(node.children)
      }
    }
  }
  const walkItems = (items: readonly HelpListItem[]) => {
    for (const item of items) {
      walkInline(item.content)
      if (item.subItems) walkItems(item.subItems)
    }
  }
  for (const block of blocks) {
    if (block.type === 'heading' || block.type === 'paragraph') walkInline(block.content)
    else if (block.type === 'image' && block.caption) walkInline(block.caption)
    else if (block.type === 'list') walkItems(block.items)
    else if (block.type === 'blockquote') block.paragraphs.forEach(walkInline)
    else if (block.type === 'table') {
      block.headers.forEach(walkInline)
      block.rows.forEach(row => row.forEach(walkInline))
    }
  }
  return links
}

export function collectHelpImages(blocks: readonly HelpBlock[]): Array<Extract<HelpBlock, { type: 'image' }>> {
  return blocks.filter((b): b is Extract<HelpBlock, { type: 'image' }> => b.type === 'image')
}
