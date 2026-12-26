import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  classifyHelpImage,
  classifyHelpLink,
  collectHelpImages,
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
    expect(classifyHelpLink('./handbuch.md#10-spickzettel')).toEqual({
      kind: 'doc',
      doc: 'handbuch',
      anchor: '10-spickzettel',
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

  it('erlaubt Bildpfade strikt nur direkt in ./bilder/ (.webp|.png|.svg) und parst Bildunterschrift sowie Hinweis-Töne', () => {
    expect(classifyHelpImage('./bilder/probenraum.webp')).toBe('probenraum.webp')
    expect(classifyHelpImage('./bilder/schema-volta-ablauf.svg')).toBe('schema-volta-ablauf.svg')
    expect(classifyHelpImage('./bilder/beispiel_1.png')).toBe('beispiel_1.png')

    // Gefährliche / externe / Traversal-Pfade werden kompromisslos blockiert
    expect(classifyHelpImage('https://example.com/a.webp')).toBeNull()
    expect(classifyHelpImage('http://example.com/a.png')).toBeNull()
    expect(classifyHelpImage('data:image/svg+xml,<svg/>')).toBeNull()
    expect(classifyHelpImage('javascript:alert(1)')).toBeNull()
    expect(classifyHelpImage('../secret.png')).toBeNull()
    expect(classifyHelpImage('./bilder/../secret.png')).toBeNull()
    expect(classifyHelpImage('./bilder/unterordner/a.webp')).toBeNull()
    expect(classifyHelpImage('./bilder/anim.gif')).toBeNull()

    const md = [
      '![Probenraum](./bilder/probenraum.webp)',
      '*Bildunterschrift mit **fett**.*',
      '',
      '![Geblockt](https://evil.example/x.png)',
      '',
      '> **Tipp:** Immer ruhig atmen.',
      '',
      '> **Achtung:** Vergiss das Ende-Zeichen nicht.',
      '',
      '> **Hinweis:** Neutraler Kasten.',
    ].join('\n')

    const blocks = parseHelpMarkdown(md)
    expect(blocks.map(b => b.type)).toEqual(['image', 'blockquote', 'blockquote', 'blockquote'])
    const img = blocks[0]!
    expect(img.type === 'image' && img.file).toBe('probenraum.webp')
    expect(img.type === 'image' && img.alt).toBe('Probenraum')
    expect(img.type === 'image' && img.caption && plainText(img.caption)).toBe('Bildunterschrift mit fett.')

    const qTip = blocks[1]!
    const qWarn = blocks[2]!
    const qNote = blocks[3]!
    expect(qTip.type === 'blockquote' && qTip.tone).toBe('tip')
    expect(qTip.type === 'blockquote' && plainText(qTip.paragraphs[0]!)).toBe('Tipp: Immer ruhig atmen.')
    expect(qWarn.type === 'blockquote' && qWarn.tone).toBe('warn')
    expect(qWarn.type === 'blockquote' && plainText(qWarn.paragraphs[0]!)).toBe('Achtung: Vergiss das Ende-Zeichen nicht.')
    expect(qNote.type === 'blockquote' && qNote.tone).toBeUndefined()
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

  it('Parser-Drift-Schutz: parst docs/schnelleinstieg.md, docs/handbuch.md und README.md ohne tote Links, fehlende/verwaiste Bilder oder Budget-Überschreitung', () => {
    const docsDir = resolve(process.cwd(), '../docs')
    const bilderDir = resolve(docsDir, 'bilder')
    const readmeRaw = readFileSync(resolve(process.cwd(), '../README.md'), 'utf8')
    const quickRaw = readFileSync(resolve(docsDir, 'schnelleinstieg.md'), 'utf8')
    const manualRaw = readFileSync(resolve(docsDir, 'handbuch.md'), 'utf8')

    const quickBlocks = parseHelpMarkdown(quickRaw)
    const manualBlocks = parseHelpMarkdown(manualRaw)

    expect(quickBlocks.length).toBeGreaterThan(10)
    expect(manualBlocks.length).toBeGreaterThan(35)

    const quickIds = new Set(quickBlocks.filter(b => b.type === 'heading').map(b => b.id))
    const manualIds = new Set(manualBlocks.filter(b => b.type === 'heading').map(b => b.id))
    const manualToc = extractHelpToc(manualBlocks)
    expect(manualToc.length).toBeGreaterThanOrEqual(10)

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
        else if (b.type === 'image' && b.caption) checkInline(b.caption)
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

    // Bild-Integrität (existierende Dateien, keine verwaisten Dateien in docs/bilder/, Budget < 450 kB)
    const referencedFiles = new Set<string>()
    for (const img of [...collectHelpImages(quickBlocks), ...collectHelpImages(manualBlocks)]) {
      expect(existsSync(resolve(bilderDir, img.file))).toBe(true)
      referencedFiles.add(img.file)
    }
    const readmeImgMatches = [...readmeRaw.matchAll(/!\[[^\]]*\]\(\.\/docs\/bilder\/([^)\s]+)\)/g)]
    expect(readmeImgMatches.length).toBeGreaterThanOrEqual(2)
    for (const match of readmeImgMatches) {
      const file = match[1]!
      expect(existsSync(resolve(bilderDir, file))).toBe(true)
      referencedFiles.add(file)
    }

    const diskFiles = readdirSync(bilderDir).filter(name => !name.startsWith('.'))
    expect(diskFiles.length).toBeGreaterThanOrEqual(8)
    let totalBytes = 0
    for (const file of diskFiles) {
      expect(referencedFiles.has(file)).toBe(true)
      totalBytes += statSync(resolve(bilderDir, file)).size
    }
    expect(totalBytes).toBeLessThan(450 * 1024)
  })
})
