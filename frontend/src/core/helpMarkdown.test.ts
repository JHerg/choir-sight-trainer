import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  classifyHelpLink,
  collectHelpLinks,
  extractHelpToc,
  parseHelpMarkdown,
  parseInline,
  slugifyHeading,
  type HelpInline,
} from './helpMarkdown'

function plainText(nodes: readonly HelpInline[]): string {
  return nodes
    .map(n => (n.type === 'text' || n.type === 'code' ? n.text : plainText(n.children)))
    .join('')
}

describe('helpMarkdown (Pure Core)', () => {
  it('erzeugt deterministische Anker-IDs für deutsche Umlaute, Sonderzeichen und Duplikate', () => {
    expect(slugifyHeading('4. Notenständer (Probe & Auftritt)')).toBe('4-notenstaender-probe-auftritt')
    expect(slugifyHeading('Übungen & Grüße – Maßstab')).toBe('uebungen-gruesse-massstab')

    const blocks = parseHelpMarkdown('# Titel\n\n## Übersicht\n\n## Übersicht\n')
    const ids = blocks.filter(b => b.type === 'heading').map(b => b.id)
    expect(ids).toEqual(['titel', 'uebersicht', 'uebersicht-2'])
  })

  it('erlaubt extern strikt nur https:// und blockt javascript:/data:/http: sicher', () => {
    expect(classifyHelpLink('https://jherg.github.io/choir-sight-trainer/')).toEqual({
      kind: 'external',
      href: 'https://jherg.github.io/choir-sight-trainer/',
    })
    expect(classifyHelpLink('#spickzettel')).toEqual({ kind: 'anchor', anchor: 'spickzettel' })
    expect(classifyHelpLink('./handbuch.md#9-spickzettel')).toEqual({
      kind: 'doc',
      doc: 'handbuch',
      anchor: '9-spickzettel',
    })
    expect(classifyHelpLink('./schnelleinstieg.md')).toEqual({
      kind: 'doc',
      doc: 'schnelleinstieg',
    })

    // Gefährliche / unzulässige Protokolle werden blockiert
    expect(classifyHelpLink('javascript:alert(1)')).toBeNull()
    expect(classifyHelpLink('data:text/html,<script>alert(1)</script>')).toBeNull()
    expect(classifyHelpLink('http://example.com')).toBeNull()
    expect(classifyHelpLink('vbscript:msgbox(1)')).toBeNull()
    expect(classifyHelpLink('../secret.md')).toBeNull()

    // In parseInline wird ein blockierter Link als sicherer Klartext gerendert (kein link-Node)
    const parsed = parseInline('Klicke [hier](javascript:alert(1)) und [dort](https://example.org).')
    const links = parsed.filter(n => n.type === 'link')
    expect(links).toHaveLength(1)
    expect(links[0]).toMatchObject({ type: 'link', kind: 'external', href: 'https://example.org' })
    expect(plainText(parsed)).toBe('Klicke hier und dort.')
  })

  it('parst Überschriften, Listen inkl. Unterpunkte, Tabellen, Zitate, Trennlinien und Inline-Formatierung', () => {
    const md = [
      '# Haupttitel',
      '',
      'Ein Absatz mit **fett**, *kursiv* und `G2–C3` sowie `C5–G5`.',
      '',
      '> **Hinweis:** Erste Zeile  ',
      '> Zweite Zeile im Block.',
      '',
      '---',
      '',
      '- Punkt 1',
      '  - Unterpunkt A',
      '- Punkt 2',
      '',
      '| Spalte A | Spalte B |',
      '| :--- | :--- |',
      '| `· ↓` | Ausrollen aktiv |',
    ].join('\n')

    const blocks = parseHelpMarkdown(md)
    expect(blocks.map(b => b.type)).toEqual(['heading', 'paragraph', 'blockquote', 'hr', 'list', 'table'])
    const list = blocks[4]!
    expect(list.type === 'list' && list.items[0]?.subItems?.length).toBe(1)
    const table = blocks[5]!
    expect(table.type === 'table' && table.headers.length).toBe(2)
    expect(table.type === 'table' && table.rows.length).toBe(1)
  })

  it('Parser-Drift-Schutz: parst die echten Dateien docs/schnelleinstieg.md und docs/handbuch.md ohne rohe Marker oder tote Links', () => {
    const quickRaw = readFileSync(resolve(process.cwd(), '../docs/schnelleinstieg.md'), 'utf8')
    const manualRaw = readFileSync(resolve(process.cwd(), '../docs/handbuch.md'), 'utf8')

    const quickBlocks = parseHelpMarkdown(quickRaw)
    const manualBlocks = parseHelpMarkdown(manualRaw)

    expect(quickBlocks.length).toBeGreaterThan(10)
    expect(manualBlocks.length).toBeGreaterThan(30)

    const quickIds = new Set(quickBlocks.filter(b => b.type === 'heading').map(b => b.id))
    const manualIds = new Set(manualBlocks.filter(b => b.type === 'heading').map(b => b.id))
    const manualToc = extractHelpToc(manualBlocks)
    expect(manualToc.length).toBeGreaterThanOrEqual(8)

    // Keine unerwarteten rohen **-Marker oder ungeparsten Markdown-Links [x](y) in Textknoten
    const checkRawLeaks = (blocks: ReturnType<typeof parseHelpMarkdown>) => {
      const checkInline = (nodes: readonly HelpInline[]) => {
        for (const n of nodes) {
          if (n.type === 'text') {
            expect(n.text).not.toContain('**')
            expect(n.text).not.toMatch(/\[[^\]]+\]\([^)]+\)/)
          } else if (n.type !== 'code') {
            checkInline(n.children)
          }
        }
      }
      for (const b of blocks) {
        if (b.type === 'heading' || b.type === 'paragraph') checkInline(b.content)
        else if (b.type === 'blockquote') b.paragraphs.forEach(checkInline)
        else if (b.type === 'list') {
          for (const item of b.items) {
            checkInline(item.content)
            item.subItems?.forEach(sub => checkInline(sub.content))
          }
        } else if (b.type === 'table') {
          b.headers.forEach(checkInline)
          b.rows.forEach(r => r.forEach(checkInline))
        }
      }
    }

    checkRawLeaks(quickBlocks)
    checkRawLeaks(manualBlocks)

    // Alle internen #anker- und *.md-Querverweise müssen auf existierende Überschriften zeigen
    const verifyLinks = (doc: 'schnelleinstieg' | 'handbuch', blocks: ReturnType<typeof parseHelpMarkdown>) => {
      const ownIds = doc === 'schnelleinstieg' ? quickIds : manualIds
      for (const link of collectHelpLinks(blocks)) {
        if (link.kind === 'anchor') {
          expect(ownIds.has(link.anchor)).toBe(true)
        } else if (link.kind === 'doc' && link.anchor) {
          const targetIds = link.doc === 'schnelleinstieg' ? quickIds : manualIds
          expect(targetIds.has(link.anchor)).toBe(true)
        } else if (link.kind === 'external') {
          expect(link.href.startsWith('https://')).toBe(true)
        }
      }
    }

    verifyLinks('schnelleinstieg', quickBlocks)
    verifyLinks('handbuch', manualBlocks)
  })
})
