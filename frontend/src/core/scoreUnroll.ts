import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser'
import { parseSimpleEndingNumber } from './musicXmlParser'
import type { ScoreAnnotation } from './types'
import { filterPartMeasures, listScoreVerses, normalizeVerses, type XmlNode } from './verseFilter'

export const MAX_UNROLLED_MEASURES = 240

export type UnrollUnsupportedReason =
  | 'invalid_xml'
  | 'too_few_verses'
  | 'volta_ending'
  | 'jump_marker'
  | 'nested_repeat'
  | 'unclosed_repeat'
  | 'repeat_times'
  | 'part_mismatch'
  | 'too_long'

export interface UnrollCapability {
  supported: boolean
  reason?: UnrollUnsupportedReason
  verses: number[]
  estimatedMeasures: number
  hasRepeats: boolean
  hasVolta?: boolean
}

export interface UnrollPassStart {
  measure: number
  verse: number
  originalMeasure: number
}

export interface UnrollResult {
  xml: string
  unrolled: boolean
  measureMap: number[]
  passStarts: UnrollPassStart[]
  verses: number[]
}

export interface UnrollOptions {
  /** When true, empty/missing lyrics in later unrolled passes fall back to verse 1 text without overwriting existing verse text. */
  fillEmptyRepeatLyrics?: boolean
}

/**
 * Counts the number of `<measure>` elements in the first `<part>` of a MusicXML string.
 */
export function countScoreMeasures(xml: string): number {
  const partMatch = /<part\b[^>]*>([\s\S]*?)<\/part>/i.exec(xml)
  if (!partMatch) return 0
  const matches = partMatch[1]!.match(/<measure\b/gi)
  return matches ? matches.length : 0
}

const xmlOptions = {
  preserveOrder: true,
  ignoreAttributes: false,
  parseTagValue: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
  removeNSPrefix: true,
}

const JUMP_WORDS_RE = /\b(D\.?\s*C\.?|D\.?\s*S\.?|Da\s+Capo|Dal\s+Segno|Fine|Coda|al\s+Fine|al\s+Coda)\b/i

function parseXmlSafe(xml: string): XmlNode[] | undefined {
  if (!xml || /<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) return undefined
  try {
    return new XMLParser(xmlOptions).parse(xml) as XmlNode[]
  } catch {
    return undefined
  }
}

function buildXml(nodes: XmlNode[]): string {
  return new XMLBuilder(xmlOptions).build(nodes) as string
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

function attrsOf(element: XmlNode | undefined): Record<string, string> | undefined {
  return element?.[':@'] as Record<string, string> | undefined
}

function cloneNode(node: XmlNode): XmlNode {
  const copy: XmlNode = {}
  for (const [key, value] of Object.entries(node)) {
    if (Array.isArray(value)) copy[key] = value.map(cloneNode)
    else if (value && typeof value === 'object') copy[key] = { ...value }
    else copy[key] = value
  }
  return copy
}

function lyricNumber(lyric: XmlNode): number | undefined {
  const raw = attrOf(lyric, 'number')?.trim()
  if (!raw) return 1
  const n = Number(raw)
  return Number.isSafeInteger(n) && n >= 1 ? n : undefined
}

interface RepeatFlags {
  forward: boolean[]
  backward: boolean[]
  ending: Array<1 | 2 | undefined>
  endingStart: Array<1 | 2 | undefined>
  endingStop: Array<1 | 2 | undefined>
  hasAny: boolean
  hasAnyEnding: boolean
  hasComplexEnding: boolean
}

interface VoltaRange {
  bodyStart: number
  bodyEnd: number
  ending1Start: number
  ending1End: number
  ending2Start: number
  ending2End: number
}

interface Segment {
  start: number
  end: number
  repeated: boolean
  syntheticWholePiece?: boolean
  volta?: VoltaRange
}

interface PlanStep {
  origIdx: number
  verse: number | null
  rehearsalLabel?: string
  unrolled: boolean
  syntheticWholePiece: boolean
  passIndex: number
  passCount: number
  isPassStart: boolean
  isPassEnd: boolean
  segmentIndex: number
}

interface AnalyzedScore {
  root: XmlNode[]
  parts: XmlNode[]
  partMeasures: XmlNode[][]
  measureCount: number
  effectiveVerses: number[]
  availableVerses: number[]
  hasRepeats: boolean
  hasVolta: boolean
  steps: PlanStep[]
  unrolledCount: number
}

function inspectComplexJumps(partMeasures: XmlNode[][]): UnrollUnsupportedReason | undefined {
  for (const measures of partMeasures) {
    for (const bar of measures) {
      for (const item of childrenOf([bar], 'measure')) {
        if (item.barline) {
          const children = childrenOf([item], 'barline')
          for (const child of children) {
            if (child.ending) {
              const parsed = parseSimpleEndingNumber(attrOf(child, 'number'))
              if (parsed.complex || !parsed.num) return 'volta_ending'
            }
            if (child.repeat) {
              const rawTimes = attrOf(child, 'times')
              if (rawTimes !== undefined) {
                const times = Number(rawTimes)
                if (!Number.isSafeInteger(times) || times < 1 || times >= 3) return 'repeat_times'
              }
            }
          }
        }
        if (item.sound) {
          const attrs = attrsOf(item)
          if (
            attrs &&
            ('@_dacapo' in attrs ||
              '@_dalsegno' in attrs ||
              '@_tocoda' in attrs ||
              '@_fine' in attrs ||
              '@_coda' in attrs ||
              '@_segno' in attrs)
          ) {
            return 'jump_marker'
          }
        }
        if (item.direction) {
          const dirChildren = childrenOf([item], 'direction')
          for (const dirChild of dirChildren) {
            if (dirChild.sound) {
              const attrs = attrsOf(dirChild)
              if (
                attrs &&
                ('@_dacapo' in attrs ||
                  '@_dalsegno' in attrs ||
                  '@_tocoda' in attrs ||
                  '@_fine' in attrs ||
                  '@_coda' in attrs ||
                  '@_segno' in attrs)
              ) {
                return 'jump_marker'
              }
            }
            if (!dirChild['direction-type']) continue
            for (const kind of childrenOf([dirChild], 'direction-type')) {
              if (kind.segno || kind.coda) return 'jump_marker'
              if (kind.words) {
                const wordsText = String(childrenOf([kind], 'words')[0]?.['#text'] ?? '')
                if (JUMP_WORDS_RE.test(wordsText)) return 'jump_marker'
              }
            }
          }
        }
      }
    }
  }
  return undefined
}

function extractRepeatFlags(measures: XmlNode[]): RepeatFlags {
  const forward = new Array<boolean>(measures.length).fill(false)
  const backward = new Array<boolean>(measures.length).fill(false)
  const ending = new Array<1 | 2 | undefined>(measures.length).fill(undefined)
  const endingStart = new Array<1 | 2 | undefined>(measures.length).fill(undefined)
  const endingStop = new Array<1 | 2 | undefined>(measures.length).fill(undefined)
  let hasAny = false
  let hasAnyEnding = false
  let hasComplexEnding = false
  let openEnding: 1 | 2 | undefined

  for (let m = 0; m < measures.length; m++) {
    const entering = openEnding
    for (const item of childrenOf([measures[m]!], 'measure')) {
      if (!item.barline) continue
      for (const child of childrenOf([item], 'barline')) {
        if (child.repeat) {
          const dir = attrOf(child, 'direction')
          if (dir === 'forward') {
            forward[m] = true
            hasAny = true
          } else if (dir === 'backward') {
            backward[m] = true
            hasAny = true
          }
        }
        if (child.ending) {
          hasAnyEnding = true
          const parsed = parseSimpleEndingNumber(attrOf(child, 'number'))
          const kind = attrOf(child, 'type')
          if (parsed.complex || !parsed.num) {
            hasComplexEnding = true
            continue
          }
          const num = parsed.num
          if (kind === 'start') {
            if (openEnding !== undefined || endingStart[m] !== undefined) hasComplexEnding = true
            endingStart[m] = num
            ending[m] = num
            openEnding = num
          } else if (kind === 'stop' || kind === 'discontinue') {
            if (openEnding !== num || endingStop[m] !== undefined) hasComplexEnding = true
            endingStop[m] = num
            ending[m] = num
            openEnding = undefined
          } else {
            hasComplexEnding = true
          }
        }
      }
    }
    if (ending[m] === undefined && entering !== undefined) {
      ending[m] = entering
    }
  }
  if (openEnding !== undefined) hasComplexEnding = true
  return { forward, backward, ending, endingStart, endingStop, hasAny, hasAnyEnding, hasComplexEnding }
}

function sameRepeatFlags(a: RepeatFlags, b: RepeatFlags): boolean {
  if (a.forward.length !== b.forward.length) return false
  for (let i = 0; i < a.forward.length; i++) {
    if (
      a.forward[i] !== b.forward[i] ||
      a.backward[i] !== b.backward[i] ||
      a.ending[i] !== b.ending[i] ||
      a.endingStart[i] !== b.endingStart[i] ||
      a.endingStop[i] !== b.endingStop[i]
    ) {
      return false
    }
  }
  return true
}

function segmentVerses(partMeasures: XmlNode[][], start: number, end: number, effective: readonly number[]): number[] {
  const allowed = new Set(effective)
  const found = new Set<number>()
  for (const measures of partMeasures) {
    for (let m = start; m <= end; m++) {
      for (const item of childrenOf([measures[m]!], 'measure')) {
        if (!item.note) continue
        for (const child of childrenOf([item], 'note')) {
          if (!child.lyric) continue
          const n = lyricNumber(child)
          if (n !== undefined && allowed.has(n)) found.add(n)
        }
      }
    }
  }
  return effective.filter(v => found.has(v))
}

function analyzeScore(xml: string, verses?: readonly number[] | null): { ok: true; data: AnalyzedScore } | { ok: false; capability: UnrollCapability } {
  const root = parseXmlSafe(xml)
  if (!root) {
    return { ok: false, capability: { supported: false, reason: 'invalid_xml', verses: [], estimatedMeasures: 0, hasRepeats: false } }
  }
  const score = childrenOf(root, 'score-partwise')
  const parts = score.filter(e => e.part)
  if (!parts.length) {
    return { ok: false, capability: { supported: false, reason: 'invalid_xml', verses: [], estimatedMeasures: 0, hasRepeats: false } }
  }
  const partMeasures = parts.map(part => childrenOf([part], 'part').filter(e => e.measure))
  const measureCount = partMeasures[0]?.length ?? 0
  if (!measureCount) {
    return { ok: false, capability: { supported: false, reason: 'invalid_xml', verses: [], estimatedMeasures: 0, hasRepeats: false } }
  }
  if (partMeasures.some(ms => ms.length !== measureCount)) {
    return { ok: false, capability: { supported: false, reason: 'part_mismatch', verses: [], estimatedMeasures: measureCount, hasRepeats: false } }
  }

  const availableVerses = listScoreVerses(xml)
  const normalized = normalizeVerses(verses, availableVerses)
  const effectiveVerses = normalized ?? availableVerses

  const allFlags = partMeasures.map(extractRepeatFlags)
  const repeatingParts = allFlags.filter(f => f.hasAny || f.hasAnyEnding)
  const hasRepeats = allFlags.some(f => f.hasAny)
  const hasAnyEnding = allFlags.some(f => f.hasAnyEnding)

  const fail = (reason: UnrollUnsupportedReason, estimated = measureCount, hasVolta = false) => ({
    ok: false as const,
    capability: {
      supported: false,
      reason,
      verses: effectiveVerses,
      estimatedMeasures: estimated,
      hasRepeats,
      hasVolta,
    },
  })

  if (allFlags.some(f => f.hasComplexEnding)) {
    return fail('volta_ending')
  }

  const complexReason = inspectComplexJumps(partMeasures)
  if (complexReason) {
    return fail(complexReason)
  }

  if (availableVerses.length >= 2 && effectiveVerses.length < 2) {
    return fail('too_few_verses')
  }
  if (availableVerses.length < 2 && !hasAnyEnding) {
    return fail('too_few_verses')
  }

  let segments: Segment[] = []
  if (!hasRepeats && !hasAnyEnding) {
    segments = [{ start: 0, end: measureCount - 1, repeated: true, syntheticWholePiece: true }]
  } else {
    const ref = repeatingParts[0]!
    if (repeatingParts.some(f => !sameRepeatFlags(ref, f))) {
      return fail('part_mismatch')
    }

    let openStart: number | null = null
    let cursor = 0
    let seenBackward = false
    for (let m = 0; m < measureCount; m++) {
      if (ref.forward[m]) {
        if (openStart !== null) return fail('nested_repeat')
        if (m > cursor) segments.push({ start: cursor, end: m - 1, repeated: false })
        openStart = m
      }

      if (ref.endingStart[m] === 1) {
        let bodyStart: number
        if (openStart !== null) {
          bodyStart = openStart
        } else if (!seenBackward && cursor === 0) {
          bodyStart = 0
        } else {
          return fail('volta_ending')
        }
        const bodyEnd = m - 1
        if (bodyEnd < bodyStart) return fail('volta_ending')

        let e1End = m
        while (e1End + 1 < measureCount && ref.ending[e1End + 1] === 1 && ref.endingStart[e1End + 1] === undefined) {
          e1End++
        }
        if (ref.endingStop[e1End] !== 1 || !ref.backward[e1End]) return fail('volta_ending')
        for (let k = m; k <= e1End; k++) {
          if (ref.forward[k]) return fail('volta_ending')
          if (k < e1End && ref.backward[k]) return fail('volta_ending')
        }

        const e2Start = e1End + 1
        if (e2Start >= measureCount || ref.endingStart[e2Start] !== 2) return fail('volta_ending')
        let e2End = e2Start
        while (e2End + 1 < measureCount && ref.ending[e2End + 1] === 2 && ref.endingStart[e2End + 1] === undefined) {
          e2End++
        }
        if (ref.endingStop[e2End] !== 2) return fail('volta_ending')
        for (let k = e2Start; k <= e2End; k++) {
          if (ref.forward[k] || ref.backward[k]) return fail('volta_ending')
        }

        segments.push({
          start: bodyStart,
          end: e2End,
          repeated: true,
          volta: {
            bodyStart,
            bodyEnd,
            ending1Start: m,
            ending1End: e1End,
            ending2Start: e2Start,
            ending2End: e2End,
          },
        })
        openStart = null
        cursor = e2End + 1
        seenBackward = true
        m = e2End
        continue
      }

      if (ref.ending[m] !== undefined) {
        return fail('volta_ending')
      }

      if (ref.backward[m]) {
        if (openStart !== null) {
          segments.push({ start: openStart, end: m, repeated: true })
          openStart = null
          cursor = m + 1
          seenBackward = true
        } else if (!seenBackward && cursor === 0) {
          // Implicit opening repeat at measure 1 (e.g. 1..8 :|)
          segments.push({ start: 0, end: m, repeated: true })
          cursor = m + 1
          seenBackward = true
        } else {
          return fail('unclosed_repeat')
        }
      }
    }
    if (openStart !== null) {
      return fail('unclosed_repeat')
    }
    if (cursor < measureCount) {
      segments.push({ start: cursor, end: measureCount - 1, repeated: false })
    }
  }

  const hasVolta = segments.some(s => !!s.volta)
  if (availableVerses.length < 2 && !hasVolta) {
    return fail('too_few_verses')
  }

  const steps: PlanStep[] = []
  let unrolledCount = 0

  for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
    const seg = segments[segmentIndex]!
    if (!seg.repeated) {
      for (let m = seg.start; m <= seg.end; m++) {
        steps.push({
          origIdx: m,
          verse: null,
          unrolled: false,
          syntheticWholePiece: false,
          passIndex: 0,
          passCount: 1,
          isPassStart: false,
          isPassEnd: false,
          segmentIndex,
        })
      }
      continue
    }

    if (seg.volta) {
      const { bodyStart, bodyEnd, ending1Start, ending1End, ending2Start, ending2End } = seg.volta
      const segVerses = segmentVerses(partMeasures, seg.start, seg.end, effectiveVerses)
      // Do not silently drop verses if a 2-pass Volta block carries 3+ effective verses.
      if (segVerses.length >= 3) {
        return fail('volta_ending', measureCount, true)
      }
      const useVerseLabels = segVerses.length === 2
      unrolledCount++
      const pass1Indices: number[] = []
      for (let m = bodyStart; m <= bodyEnd; m++) pass1Indices.push(m)
      for (let m = ending1Start; m <= ending1End; m++) pass1Indices.push(m)
      const pass2Indices: number[] = []
      for (let m = bodyStart; m <= bodyEnd; m++) pass2Indices.push(m)
      for (let m = ending2Start; m <= ending2End; m++) pass2Indices.push(m)

      const passes = [pass1Indices, pass2Indices] as const
      passes.forEach((indices, passIndex) => {
        const verse = useVerseLabels ? segVerses[passIndex]! : null
        const rehearsalLabel = useVerseLabels ? `${segVerses[passIndex]!}. Strophe` : `${passIndex + 1}. Durchlauf`
        indices.forEach((origIdx, idxInPass) => {
          steps.push({
            origIdx,
            verse,
            rehearsalLabel,
            unrolled: true,
            syntheticWholePiece: false,
            passIndex,
            passCount: 2,
            isPassStart: idxInPass === 0,
            isPassEnd: idxInPass === indices.length - 1,
            segmentIndex,
          })
        })
      })
      continue
    }

    const segVerses = segmentVerses(partMeasures, seg.start, seg.end, effectiveVerses)
    if (segVerses.length < 2) {
      // Preserve single-verse / instrumental repeat blocks unchanged.
      for (let m = seg.start; m <= seg.end; m++) {
        steps.push({
          origIdx: m,
          verse: null,
          unrolled: false,
          syntheticWholePiece: false,
          passIndex: 0,
          passCount: 1,
          isPassStart: false,
          isPassEnd: false,
          segmentIndex,
        })
      }
      continue
    }
    unrolledCount++
    segVerses.forEach((verse, passIndex) => {
      for (let m = seg.start; m <= seg.end; m++) {
        steps.push({
          origIdx: m,
          verse,
          rehearsalLabel: `${verse}. Strophe`,
          unrolled: true,
          syntheticWholePiece: !!seg.syntheticWholePiece,
          passIndex,
          passCount: segVerses.length,
          isPassStart: m === seg.start,
          isPassEnd: m === seg.end,
          segmentIndex,
        })
      }
    })
  }

  if (unrolledCount === 0) {
    return fail('too_few_verses', measureCount, hasVolta)
  }

  if (steps.length > MAX_UNROLLED_MEASURES) {
    return fail('too_long', steps.length, hasVolta)
  }

  return {
    ok: true,
    data: {
      root,
      parts,
      partMeasures,
      measureCount,
      effectiveVerses,
      availableVerses,
      hasRepeats,
      hasVolta,
      steps,
      unrolledCount,
    },
  }
}

export function canUnrollScore(xml: string, verses?: readonly number[] | null): UnrollCapability {
  const analyzed = analyzeScore(xml, verses)
  if (!analyzed.ok) return analyzed.capability
  return {
    supported: true,
    verses: analyzed.data.effectiveVerses,
    estimatedMeasures: analyzed.data.steps.length,
    hasRepeats: analyzed.data.hasRepeats,
    hasVolta: analyzed.data.hasVolta,
  }
}

interface AttrSnapshot {
  divisions?: { key: string; node: XmlNode }
  key?: { key: string; node: XmlNode }
  time?: { key: string; node: XmlNode }
  staves?: { key: string; node: XmlNode }
  clefs: Map<string, { key: string; node: XmlNode }>
}

function emptySnapshot(): AttrSnapshot {
  return { clefs: new Map() }
}

function cloneSnapshot(src: AttrSnapshot): AttrSnapshot {
  const clefs = new Map<string, { key: string; node: XmlNode }>()
  for (const [k, v] of src.clefs) clefs.set(k, { key: v.key, node: cloneNode(v.node) })
  return {
    divisions: src.divisions ? { key: src.divisions.key, node: cloneNode(src.divisions.node) } : undefined,
    key: src.key ? { key: src.key.key, node: cloneNode(src.key.node) } : undefined,
    time: src.time ? { key: src.time.key, node: cloneNode(src.time.node) } : undefined,
    staves: src.staves ? { key: src.staves.key, node: cloneNode(src.staves.node) } : undefined,
    clefs,
  }
}

function applyAttributesToSnapshot(snapshot: AttrSnapshot, attrChildren: XmlNode[]): void {
  for (const child of attrChildren) {
    if (child.divisions) snapshot.divisions = { key: buildXml([child]), node: cloneNode(child) }
    else if (child.key) snapshot.key = { key: buildXml([child]), node: cloneNode(child) }
    else if (child.time) snapshot.time = { key: buildXml([child]), node: cloneNode(child) }
    else if (child.staves) snapshot.staves = { key: buildXml([child]), node: cloneNode(child) }
    else if (child.clef) {
      const num = attrOf(child, 'number') || '1'
      snapshot.clefs.set(num, { key: buildXml([child]), node: cloneNode(child) })
    }
  }
}

function computeEntrySnapshots(measures: XmlNode[]): AttrSnapshot[] {
  const entries: AttrSnapshot[] = []
  const current = emptySnapshot()
  for (const bar of measures) {
    entries.push(cloneSnapshot(current))
    for (const item of childrenOf([bar], 'measure')) {
      if (item.attributes) applyAttributesToSnapshot(current, childrenOf([item], 'attributes'))
    }
  }
  return entries
}

function diffSnapshots(target: AttrSnapshot, active: AttrSnapshot): XmlNode[] {
  const needed: XmlNode[] = []
  if (target.divisions && target.divisions.key !== active.divisions?.key) needed.push(cloneNode(target.divisions.node))
  if (target.key && target.key.key !== active.key?.key) needed.push(cloneNode(target.key.node))
  if (target.time && target.time.key !== active.time?.key) needed.push(cloneNode(target.time.node))
  if (target.staves && target.staves.key !== active.staves?.key) needed.push(cloneNode(target.staves.node))
  for (const [num, clef] of target.clefs) {
    if (active.clefs.get(num)?.key !== clef.key) needed.push(cloneNode(clef.node))
  }
  return needed
}

function reconcileMeasureAttributes(
  measureItems: XmlNode[],
  entryState: AttrSnapshot,
  activeState: AttrSnapshot,
  isFirstOutputMeasure: boolean,
): void {
  if (isFirstOutputMeasure) {
    for (const item of measureItems) {
      if (item.attributes) applyAttributesToSnapshot(activeState, childrenOf([item], 'attributes'))
    }
    return
  }

  const firstAttrIndex = measureItems.findIndex(item => !!item.attributes)
  const firstNoteIndex = measureItems.findIndex(item => !!item.note || !!item.forward || !!item.backup)
  const hasLeadingAttrs = firstAttrIndex >= 0 && (firstNoteIndex < 0 || firstAttrIndex < firstNoteIndex)

  // Compute desired state after leading attributes (if any) of this measure.
  const desiredAfterLeading = cloneSnapshot(entryState)
  const extraLeadingChildren: XmlNode[] = []
  if (hasLeadingAttrs) {
    const rawChildren = childrenOf([measureItems[firstAttrIndex]!], 'attributes')
    applyAttributesToSnapshot(desiredAfterLeading, rawChildren)
    for (const child of rawChildren) {
      if (!child.divisions && !child.key && !child.time && !child.staves && !child.clef) {
        extraLeadingChildren.push(child)
      }
    }
  }

  const required = [...diffSnapshots(desiredAfterLeading, activeState), ...extraLeadingChildren]

  if (hasLeadingAttrs) {
    if (required.length) {
      measureItems[firstAttrIndex] = { ...measureItems[firstAttrIndex]!, attributes: required }
    } else {
      measureItems.splice(firstAttrIndex, 1)
    }
  } else if (required.length) {
    let insertAt = 0
    while (insertAt < measureItems.length && (measureItems[insertAt]!.barline || measureItems[insertAt]!.print)) {
      insertAt++
    }
    measureItems.splice(insertAt, 0, { attributes: required })
  }

  applyAttributesToSnapshot(activeState, required)

  // Apply any mid-measure <attributes> occurring after the leading block.
  const scanStart = hasLeadingAttrs ? (required.length ? firstAttrIndex + 1 : firstAttrIndex) : 0
  for (let i = scanStart; i < measureItems.length; i++) {
    const item = measureItems[i]!
    if (item.attributes) {
      applyAttributesToSnapshot(activeState, childrenOf([item], 'attributes'))
    }
  }
}

function cleanBarlines(measureItems: XmlNode[], step: PlanStep, isFinalOutputMeasure: boolean): void {
  if (!step.unrolled) return
  for (let i = measureItems.length - 1; i >= 0; i--) {
    const item = measureItems[i]!
    if (!item.barline) continue
    const barChildren = childrenOf([item], 'barline')
    let removedRepeatOrEnding = false
    for (let j = barChildren.length - 1; j >= 0; j--) {
      if (barChildren[j]!.repeat || barChildren[j]!.ending) {
        barChildren.splice(j, 1)
        removedRepeatOrEnding = true
      }
    }
    const stripFinalStyle =
      (removedRepeatOrEnding || (step.syntheticWholePiece && !isFinalOutputMeasure))
    if (stripFinalStyle) {
      for (let j = barChildren.length - 1; j >= 0; j--) {
        if (!barChildren[j]!['bar-style']) continue
        const style = String(childrenOf([barChildren[j]!], 'bar-style')[0]?.['#text'] ?? '').trim()
        if (style === 'heavy-light') {
          barChildren.splice(j, 1)
        } else if (style === 'light-heavy' && !isFinalOutputMeasure) {
          barChildren.splice(j, 1)
        }
      }
    }
    if (!barChildren.length) {
      measureItems.splice(i, 1)
    }
  }
}

function makeRehearsalDirection(label: string): XmlNode {
  return {
    direction: [
      {
        'direction-type': [
          {
            rehearsal: [{ '#text': label }],
            ':@': { '@_enclosure': 'none' },
          },
        ],
      },
    ],
    ':@': { '@_placement': 'above' },
  }
}

function insertRehearsal(measureItems: XmlNode[], label: string): void {
  let insertAt = 0
  while (
    insertAt < measureItems.length &&
    (measureItems[insertAt]!.barline || measureItems[insertAt]!.attributes || measureItems[insertAt]!.print)
  ) {
    insertAt++
  }
  measureItems.splice(insertAt, 0, makeRehearsalDirection(label))
}

function pitchKey(noteChildren: XmlNode[]): string {
  const pitch = childrenOf(noteChildren, 'pitch')
  if (!pitch.length) return ''
  return `${textOf(pitch, 'step')}:${textOf(pitch, 'alter')}:${textOf(pitch, 'octave')}`
}

function voiceKey(noteChildren: XmlNode[]): string {
  return `${textOf(noteChildren, 'staff') || '1'}:${textOf(noteChildren, 'voice') || '1'}`
}

function sanitizePassBoundaries(measures: XmlNode[], stripIncoming: boolean, stripOutgoing: boolean): void {
  if (!measures.length) return

  type OpenRef = {
    remove: () => void
  }

  const openTies = new Map<string, OpenRef[]>()
  const openSlurs = new Map<string, OpenRef[]>()
  const openWedges = new Map<string, OpenRef[]>()

  const pushOpen = (map: Map<string, OpenRef[]>, key: string, ref: OpenRef) => {
    const list = map.get(key) ?? []
    list.push(ref)
    map.set(key, list)
  }

  for (const bar of measures) {
    const items = childrenOf([bar], 'measure')
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!
      if (item.direction) {
        const dirChildren = childrenOf([item], 'direction')
        for (const dc of dirChildren) {
          if (!dc['direction-type']) continue
          const dt = childrenOf([dc], 'direction-type')
          for (let j = dt.length - 1; j >= 0; j--) {
            const w = dt[j]!
            if (!w.wedge) continue
            const type = attrOf(w, 'type') ?? ''
            const num = attrOf(w, 'number') || '1'
            if (type === 'stop') {
              const stack = openWedges.get(num)
              if (stack?.length) {
                stack.pop()
              } else if (stripIncoming) {
                dt.splice(j, 1)
              }
            } else if (type === 'crescendo' || type === 'diminuendo') {
              const targetWedge = w
              const targetDt = dt
              const targetDc = dc
              const targetDir = dirChildren
              const targetItems = items
              const targetItem = item
              pushOpen(openWedges, num, {
                remove: () => {
                  const idx = targetDt.indexOf(targetWedge)
                  if (idx >= 0) targetDt.splice(idx, 1)
                  if (!targetDt.length) {
                    const dcIdx = targetDir.indexOf(targetDc)
                    if (dcIdx >= 0) targetDir.splice(dcIdx, 1)
                  }
                  if (!targetDir.some(c => c['direction-type'])) {
                    const itIdx = targetItems.indexOf(targetItem)
                    if (itIdx >= 0) targetItems.splice(itIdx, 1)
                  }
                },
              })
            }
          }
          if (!dt.length) {
            const dcIdx = dirChildren.indexOf(dc)
            if (dcIdx >= 0) dirChildren.splice(dcIdx, 1)
          }
        }
        if (!dirChildren.some(c => c['direction-type'])) {
          items.splice(i, 1)
          i--
        }
        continue
      }

      if (!item.note) continue
      const noteChildren = childrenOf([item], 'note')
      const vKey = voiceKey(noteChildren)
      const pKey = pitchKey(noteChildren)
      const tieKey = pKey ? `${vKey}:${pKey}` : ''

      // 1. Handle stops first (a note can both stop a previous tie/slur and start a new one)
      if (tieKey) {
        const hasTieStop =
          noteChildren.some(c => c.tie && attrOf(c, 'type') === 'stop') ||
          noteChildren.some(c => c.notations && childrenOf([c], 'notations').some(n => n.tied && attrOf(n, 'type') === 'stop'))
        if (hasTieStop) {
          const stack = openTies.get(tieKey)
          if (stack?.length) {
            stack.pop()
          } else if (stripIncoming) {
            for (let k = noteChildren.length - 1; k >= 0; k--) {
              const c = noteChildren[k]!
              if (c.tie && attrOf(c, 'type') === 'stop') noteChildren.splice(k, 1)
              else if (c.notations) {
                const nots = childrenOf([c], 'notations')
                for (let n = nots.length - 1; n >= 0; n--) {
                  if (nots[n]!.tied && attrOf(nots[n], 'type') === 'stop') nots.splice(n, 1)
                }
                if (!nots.length) noteChildren.splice(k, 1)
              }
            }
          }
        }
      }

      // Slur stops
      for (let k = noteChildren.length - 1; k >= 0; k--) {
        const c = noteChildren[k]!
        if (!c.notations) continue
        const nots = childrenOf([c], 'notations')
        for (let n = nots.length - 1; n >= 0; n--) {
          const el = nots[n]!
          if (!el.slur || attrOf(el, 'type') !== 'stop') continue
          const sKey = `${vKey}:${attrOf(el, 'number') || '1'}`
          const stack = openSlurs.get(sKey)
          if (stack?.length) {
            stack.pop()
          } else if (stripIncoming) {
            nots.splice(n, 1)
          }
        }
        if (!nots.length) noteChildren.splice(k, 1)
      }

      // 2. Handle starts
      if (tieKey) {
        const hasTieStart =
          noteChildren.some(c => c.tie && attrOf(c, 'type') === 'start') ||
          noteChildren.some(c => c.notations && childrenOf([c], 'notations').some(n => n.tied && attrOf(n, 'type') === 'start'))
        if (hasTieStart) {
          const targetNote = noteChildren
          pushOpen(openTies, tieKey, {
            remove: () => {
              for (let k = targetNote.length - 1; k >= 0; k--) {
                const c = targetNote[k]!
                if (c.tie && attrOf(c, 'type') === 'start') targetNote.splice(k, 1)
                else if (c.notations) {
                  const nots = childrenOf([c], 'notations')
                  for (let n = nots.length - 1; n >= 0; n--) {
                    if (nots[n]!.tied && attrOf(nots[n], 'type') === 'start') nots.splice(n, 1)
                  }
                  if (!nots.length) targetNote.splice(k, 1)
                }
              }
            },
          })
        }
      }

      for (const c of noteChildren) {
        if (!c.notations) continue
        const nots = childrenOf([c], 'notations')
        for (const el of nots) {
          if (!el.slur || attrOf(el, 'type') !== 'start') continue
          const sKey = `${vKey}:${attrOf(el, 'number') || '1'}`
          const targetEl = el
          const targetNots = nots
          const targetContainer = c
          const targetNote = noteChildren
          pushOpen(openSlurs, sKey, {
            remove: () => {
              const idx = targetNots.indexOf(targetEl)
              if (idx >= 0) targetNots.splice(idx, 1)
              if (!targetNots.length) {
                const cIdx = targetNote.indexOf(targetContainer)
                if (cIdx >= 0) targetNote.splice(cIdx, 1)
              }
            },
          })
        }
      }
    }
  }

  if (stripOutgoing) {
    for (const stack of openTies.values()) {
      for (const ref of stack) ref.remove()
    }
    for (const stack of openSlurs.values()) {
      for (const ref of stack) ref.remove()
    }
    for (const stack of openWedges.values()) {
      for (const ref of stack) ref.remove()
    }
  }
}

function hasMeaningfulLyricContent(lyric: XmlNode): boolean {
  const children = childrenOf([lyric], 'lyric')
  for (const child of children) {
    if (child.extend) return true
    if (child.text) {
      const txt = String(childrenOf([child], 'text')[0]?.['#text'] ?? '').trim()
      if (txt.length > 0) return true
    }
  }
  return false
}

function fillMissingVerseLyrics(measureNode: XmlNode, targetVerse: number): void {
  if (targetVerse <= 1) return
  for (const item of childrenOf([measureNode], 'measure')) {
    if (!item.note) continue
    const note = childrenOf([item], 'note')
    if (note.some(n => n.rest)) continue
    let verse1Lyric: XmlNode | undefined
    let hasTargetContent = false
    for (const child of note) {
      if (!child.lyric) continue
      const num = lyricNumber(child)
      if (num === 1 && !verse1Lyric && hasMeaningfulLyricContent(child)) {
        verse1Lyric = child
      }
      if (num === targetVerse && hasMeaningfulLyricContent(child)) {
        hasTargetContent = true
      }
    }
    if (hasTargetContent || !verse1Lyric) continue
    for (let k = note.length - 1; k >= 0; k--) {
      const child = note[k]!
      if (child.lyric && lyricNumber(child) === targetVerse) {
        note.splice(k, 1)
      }
    }
    const copy = cloneNode(verse1Lyric)
    copy[':@'] = { ...(attrsOf(copy) ?? {}), '@_number': String(targetVerse) }
    note.push(copy)
  }
}

export function unrollScoreXml(
  xml: string,
  verses?: readonly number[] | null,
  options?: UnrollOptions,
): UnrollResult {
  const fillEmptyRepeatLyrics = options?.fillEmptyRepeatLyrics === true
  const analyzed = analyzeScore(xml, verses)
  if (!analyzed.ok) {
    const count = analyzed.capability.estimatedMeasures
    return {
      xml,
      unrolled: false,
      measureMap: Array.from({ length: count }, (_, i) => i + 1),
      passStarts: [],
      verses: analyzed.capability.verses,
    }
  }

  const { root, parts, partMeasures, effectiveVerses, availableVerses, steps } = analyzed.data
  const measureMap: number[] = []
  const passStarts: UnrollPassStart[] = []

  parts.forEach((partNode, partIndex) => {
    const origMeasures = partMeasures[partIndex]!
    const entrySnapshots = computeEntrySnapshots(origMeasures)
    const activeState = emptySnapshot()
    const outMeasures: XmlNode[] = []

    // Group contiguous steps per pass so boundary cleanup operates on each pass cleanly.
    let i = 0
    while (i < steps.length) {
      const startStep = steps[i]!
      let endIdx = i
      if (startStep.unrolled) {
        while (
          endIdx + 1 < steps.length &&
          steps[endIdx + 1]!.unrolled &&
          steps[endIdx + 1]!.segmentIndex === startStep.segmentIndex &&
          steps[endIdx + 1]!.passIndex === startStep.passIndex
        ) {
          endIdx++
        }
      } else {
        while (endIdx + 1 < steps.length && !steps[endIdx + 1]!.unrolled && steps[endIdx + 1]!.segmentIndex === startStep.segmentIndex) {
          endIdx++
        }
      }

      const passMeasures: XmlNode[] = []
      for (let s = i; s <= endIdx; s++) {
        const step = steps[s]!
        const outIdx = outMeasures.length + passMeasures.length
        const isFirstOutput = outIdx === 0
        const isFinalOutput = outIdx === steps.length - 1
        const cloned = cloneNode(origMeasures[step.origIdx]!)
        const prevAttrs = { ...(attrsOf(cloned) ?? {}) }
        prevAttrs['@_number'] = String(outIdx + 1)
        if (!isFirstOutput) delete prevAttrs['@_implicit']
        cloned[':@'] = prevAttrs

        const measureItems = childrenOf([cloned], 'measure')

        if (!isFirstOutput) {
          for (let k = measureItems.length - 1; k >= 0; k--) {
            if (measureItems[k]!.print) measureItems.splice(k, 1)
          }
        }

        cleanBarlines(measureItems, step, isFinalOutput)
        reconcileMeasureAttributes(measureItems, entrySnapshots[step.origIdx]!, activeState, isFirstOutput)

        if (step.unrolled && step.verse !== null) {
          if (fillEmptyRepeatLyrics && step.verse > 1) {
            fillMissingVerseLyrics(cloned, step.verse)
          }
          filterPartMeasures([cloned], [step.verse])
        } else if (!step.unrolled && effectiveVerses.length < availableVerses.length) {
          filterPartMeasures([cloned], effectiveVerses)
        }

        if (step.unrolled && step.isPassStart && step.rehearsalLabel) {
          insertRehearsal(measureItems, step.rehearsalLabel)
          if (partIndex === 0) {
            passStarts.push({
              measure: outIdx + 1,
              verse: step.verse ?? (step.passIndex + 1),
              originalMeasure: step.origIdx + 1,
            })
          }
        }

        if (partIndex === 0) {
          measureMap.push(step.origIdx + 1)
        }

        passMeasures.push(cloned)
      }

      if (startStep.unrolled) {
        // Sanitize every contiguous original-measure sub-run independently so Volta skips
        // (e.g. bodyEnd -> ending2Start) clean open ties, slurs, and wedges at jump boundaries.
        let runOffset = 0
        while (runOffset < passMeasures.length) {
          let runEndOffset = runOffset
          while (
            runEndOffset + 1 < passMeasures.length &&
            steps[i + runEndOffset + 1]!.origIdx === steps[i + runEndOffset]!.origIdx + 1
          ) {
            runEndOffset++
          }
          const globalStart = i + runOffset
          const globalEnd = i + runEndOffset
          const prevStep = globalStart > 0 ? steps[globalStart - 1] : undefined
          const nextStep = globalEnd + 1 < steps.length ? steps[globalEnd + 1] : undefined
          const stripIncoming = !!prevStep && prevStep.origIdx + 1 !== steps[globalStart]!.origIdx
          const stripOutgoing = !nextStep || nextStep.origIdx !== steps[globalEnd]!.origIdx + 1
          sanitizePassBoundaries(passMeasures.slice(runOffset, runEndOffset + 1), stripIncoming, stripOutgoing)
          runOffset = runEndOffset + 1
        }
      }

      outMeasures.push(...passMeasures)
      i = endIdx + 1
    }

    // Replace only <measure> nodes in this <part>, preserving any non-measure children if present.
    const partChildren = childrenOf([partNode], 'part')
    const nonMeasures = partChildren.filter(c => !c.measure)
    partNode.part = [...nonMeasures, ...outMeasures]
  })

  return {
    xml: buildXml(root),
    unrolled: true,
    measureMap,
    passStarts,
    verses: effectiveVerses,
  }
}

/**
 * Projects original score annotations onto every unrolled occurrence of their original measure.
 * Never mutates the source annotations. Generates unique temporary display IDs per pass.
 */
export function mapAnnotationsToUnrolled(
  marks: readonly ScoreAnnotation[],
  measureMap: readonly number[],
): ScoreAnnotation[] {
  if (!marks.length || !measureMap.length) return []
  const byOriginal = new Map<number, ScoreAnnotation[]>()
  for (const mark of marks) {
    const list = byOriginal.get(mark.measure) ?? []
    list.push(mark)
    byOriginal.set(mark.measure, list)
  }
  const result: ScoreAnnotation[] = []
  for (let i = 0; i < measureMap.length; i++) {
    const orig = measureMap[i]!
    const unrolledMeasure = i + 1
    const items = byOriginal.get(orig)
    if (!items) continue
    for (const mark of items) {
      result.push({
        ...mark,
        id: `${mark.id}:u${unrolledMeasure}`,
        measure: unrolledMeasure,
      })
    }
  }
  return result
}

/**
 * Maps an original 1-based measure number to its first 1-based position in the unrolled score.
 */
export function findUnrolledMeasure(measureMap: readonly number[], originalMeasure: number): number {
  if (!measureMap.length) return Math.max(1, originalMeasure)
  const exact = measureMap.indexOf(originalMeasure)
  if (exact >= 0) return exact + 1
  const next = measureMap.findIndex(m => m >= originalMeasure)
  return next >= 0 ? next + 1 : 1
}

/**
 * Maps an unrolled 1-based measure number back to its 1-based original measure number.
 */
export function originalMeasureFromUnrolled(measureMap: readonly number[], unrolledMeasure: number): number {
  if (!measureMap.length) return Math.max(1, unrolledMeasure)
  const clamped = Math.min(measureMap.length, Math.max(1, Math.floor(unrolledMeasure)))
  return measureMap[clamped - 1] ?? 1
}

export function unrollReasonLabel(reason: UnrollUnsupportedReason | undefined): string {
  switch (reason) {
    case 'too_few_verses':
      return 'Erst ab 2 gewählten Strophen verfügbar.'
    case 'too_long':
      return 'Dieses Stück ist zum Ausrollen zu lang.'
    case 'volta_ending':
    case 'jump_marker':
    case 'nested_repeat':
    case 'unclosed_repeat':
    case 'repeat_times':
    case 'part_mismatch':
      return 'Bei Sprungzeichen oder Sonder-Wiederholungen nicht verfügbar.'
    default:
      return ''
  }
}
