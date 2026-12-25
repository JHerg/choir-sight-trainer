import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser'

export type XmlNode = { [name: string]: XmlNode[] | string | Record<string, string> | undefined }

const xmlOptions = {
  preserveOrder: true,
  ignoreAttributes: false,
  parseTagValue: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
  removeNSPrefix: true,
}

function childrenOf(items: XmlNode[], name: string): XmlNode[] {
  const value = items.find(e => name in e)?.[name]
  return Array.isArray(value) ? value : []
}

function textOf(items: XmlNode[], name: string): string {
  return String(childrenOf(items, name)[0]?.['#text'] ?? '')
}

function attrOf(element: XmlNode | undefined, key: string): string | undefined {
  return (element?.[':@'] as Record<string, string> | undefined)?.['@_' + key]
}

function lyricNumber(lyric: XmlNode): number | undefined {
  const raw = attrOf(lyric, 'number')?.trim()
  if (!raw) return 1
  const n = Number(raw)
  return Number.isSafeInteger(n) && n >= 1 ? n : undefined
}

function parseXmlSafe(xml: string): XmlNode[] | undefined {
  if (!xml || /<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) return undefined
  return new XMLParser(xmlOptions).parse(xml) as XmlNode[]
}

/**
 * Lists all real positive lyric verse numbers present in a MusicXML score, sorted ascending.
 * A <lyric> element without a number attribute is treated as verse 1 per MusicXML spec.
 */
export function listScoreVerses(xml: string): number[] {
  const root = parseXmlSafe(xml)
  if (!root) return []
  const score = childrenOf(root, 'score-partwise')
  const verses = new Set<number>()
  for (const part of score) {
    if (!part.part) continue
    for (const bar of childrenOf([part], 'part')) {
      if (!bar.measure) continue
      for (const item of childrenOf([bar], 'measure')) {
        if (!item.note) continue
        for (const child of childrenOf([item], 'note')) {
          if (!child.lyric) continue
          const n = lyricNumber(child)
          if (n !== undefined) verses.add(n)
        }
      }
    }
  }
  return [...verses].sort((a, b) => a - b)
}

/**
 * Normalizes a verse multi-selection against available verses.
 * Returns null ("all verses") if fewer than 2 verses exist, selection is empty, or all are selected.
 */
export function normalizeVerses(
  selected: readonly number[] | null | undefined,
  available: readonly number[],
): number[] | null {
  if (!selected || !selected.length || available.length < 2) return null
  const allowed = new Set(available)
  const valid = [...new Set(selected.filter(v => Number.isSafeInteger(v) && allowed.has(v)))].sort((a, b) => a - b)
  if (!valid.length || valid.length >= available.length) return null
  return valid
}

/**
 * Toggles a single verse in a multi-selection.
 * From "all" (null), tapping verse V isolates [V]. Deselecting the last verse falls back to null ("all").
 */
export function toggleVerse(
  current: readonly number[] | null | undefined,
  verse: number,
  available: readonly number[],
): number[] | null {
  if (available.length < 2 || !available.includes(verse)) return normalizeVerses(current, available)
  const normalized = normalizeVerses(current, available)
  if (normalized === null) return normalizeVerses([verse], available)
  const next = normalized.includes(verse)
    ? normalized.filter(v => v !== verse)
    : [...normalized, verse]
  return normalizeVerses(next, available)
}

export function formatVerseSummary(selected: readonly number[] | null | undefined): string {
  if (!selected || !selected.length) return 'Alle'
  return 'Str. ' + selected.join(', ')
}

/**
 * Global compaction map so selected verses always occupy consistent rows (e.g. [2, 4] -> 2=>1, 4=>2)
 * across every measure without verse 4 jumping into row 1 when verse 2 has a gap.
 */
export function compactVerseMap(selected: readonly number[]): Map<number, number> {
  const sorted = [...new Set(selected.filter(v => Number.isSafeInteger(v) && v >= 1))].sort((a, b) => a - b)
  return new Map(sorted.map((v, i) => [v, i + 1]))
}

/**
 * Mutates a parsed single-part list of <measure> nodes in-place according to the verse filter.
 * Per voice & measure:
 * - If the measure contains only verse 1 (no verse >= 2), it is treated as a shared section/refrain
 *   and preserved intact on row 1.
 * - Otherwise, only selected verses are kept and globally compacted to rows 1..k.
 */
export function filterPartMeasures(measures: XmlNode[], selected: readonly number[] | null | undefined): void {
  if (!selected || !selected.length) return
  const remap = compactVerseMap(selected)
  if (!remap.size) return

  for (const bar of measures) {
    if (!bar.measure) continue
    const byVoice = new Map<string, XmlNode[][]>()
    for (const item of childrenOf([bar], 'measure')) {
      if (!item.note) continue
      const note = childrenOf([item], 'note')
      if (note.some(n => n.rest)) continue
      const voice = textOf(note, 'voice') || '1'
      const list = byVoice.get(voice) ?? []
      list.push(note)
      byVoice.set(voice, list)
    }

    for (const voiceNotes of byVoice.values()) {
      let hasMultiVerse = false
      for (const note of voiceNotes) {
        for (const child of note) {
          if (!child.lyric) continue
          const n = lyricNumber(child)
          if (n !== undefined && n >= 2) {
            hasMultiVerse = true
            break
          }
        }
        if (hasMultiVerse) break
      }
      if (!hasMultiVerse) continue

      for (const note of voiceNotes) {
        for (let i = note.length - 1; i >= 0; i--) {
          const child = note[i]!
          if (!child.lyric) continue
          const n = lyricNumber(child)
          const mapped = n !== undefined ? remap.get(n) : undefined
          if (mapped === undefined) {
            note.splice(i, 1)
          } else {
            child[':@'] = { ...(child[':@'] as Record<string, string> | undefined), '@_number': String(mapped) }
          }
        }
      }
    }
  }
}

/**
 * Pure MusicXML verse filter on a display copy. Never mutates stored MusicXML.
 * Preserves shared refrain measures (verse 1 only) and globally compacts remaining verse numbers.
 */
export function filterVersesXml(xml: string, verses: readonly number[] | null | undefined): string {
  const available = listScoreVerses(xml)
  const normalized = normalizeVerses(verses, available)
  if (!normalized) return xml
  const root = parseXmlSafe(xml)
  if (!root) return xml
  const score = childrenOf(root, 'score-partwise')
  for (const part of score) {
    if (!part.part) continue
    const measures = childrenOf([part], 'part').filter(e => e.measure)
    filterPartMeasures(measures, normalized)
  }
  return new XMLBuilder(xmlOptions).build(root) as string
}
