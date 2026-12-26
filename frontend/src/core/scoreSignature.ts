import { automaticRest, musicTree, type XmlElement as Node } from './musicXmlParser'
import { beamMeasureRow } from './beaming'
import { completeChoir } from './choirEditor'
import type { ClefType } from './types'

const { parse, children, attr, text, field, build, lanes } = musicTree

export const STANDARD_METERS = ['4/4', '3/4', '2/4', '6/8'] as const
export const KEY_ORDER = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7] as const
export const KEY_NAMES = ['Ces', 'Ges', 'Des', 'As', 'Es', 'B', 'F', 'C', 'G', 'D', 'A', 'E', 'H', 'Fis', 'Cis'] as const

export function keyLabel(fifths: number): string {
  const name = KEY_NAMES[fifths + 7] ?? 'C'
  return Math.abs(fifths) + (fifths > 0 ? ' ♯' : fifths < 0 ? ' ♭' : '') + ' · ' + name + '-Dur'
}

export interface ScoreSignatureInfo {
  fifths: number
  meter: string
  beats: number
  beatType: number
  clef: ClefType
  hasLaterKeyChange: boolean
  hasLaterMeterChange: boolean
  hasLaterClefChange: boolean
}

export interface ScoreSignaturePatch {
  fifths?: number
  meter?: string
  clef?: ClefType
  track: string
}

const partMeasures = (part: Node) => children([part], 'part').filter(n => n.measure)

function keyAlter(step: string, fifths: number) {
  return (fifths < 0 ? 'BEADGCF' : 'FCGDAEB').slice(0, Math.abs(fifths)).includes(step) ? Math.sign(fifths) : 0
}

function clefOf(node: Node): ClefType {
  const c = children([node], 'clef')
  return text(c, 'sign') === 'F' ? 'bass' : text(c, 'clef-octave-change') === '-1' ? 'treble_8vb' : 'treble'
}

export function makeClefNode(clef: ClefType, staffNumber?: string): Node {
  const bass = clef === 'bass'
  const body: Node[] = [
    field('sign', bass ? 'F' : 'G'),
    field('line', bass ? 4 : 2),
    ...(clef === 'treble_8vb' ? [field('clef-octave-change', -1)] : []),
  ]
  return staffNumber ? { clef: body, ':@': { '@_number': staffNumber } } : { clef: body }
}

function leadingAttributesNode(row: Node[]): Node | undefined {
  const firstEvent = row.findIndex(n => n.note || n.backup || n.forward)
  const limit = firstEvent < 0 ? row.length : firstEvent
  for (let i = 0; i < limit; i++) {
    if (row[i]!.attributes) return row[i]
  }
  return undefined
}

function ensureLeadingAttributes(row: Node[]): Node[] {
  let attrsNode = leadingAttributesNode(row)
  if (!attrsNode) {
    attrsNode = { attributes: [] }
    const afterLeftBarline = row[0]?.barline && attr(row[0], 'location') === 'left' ? 1 : 0
    row.splice(afterLeftBarline, 0, attrsNode)
  }
  return children([attrsNode], 'attributes')
}

function removeStaffClefFromRow(row: Node[], staff: string): boolean {
  const attrsNode = leadingAttributesNode(row)
  if (!attrsNode) return false
  const attrs = children([attrsNode], 'attributes')
  const idx = attrs.findIndex(n => {
    if (!n.clef) return false
    const num = attr(n, 'number')
    return !num || num === staff
  })
  if (idx < 0) return false
  attrs.splice(idx, 1)
  if (!attrs.length) {
    const pos = row.indexOf(attrsNode)
    if (pos >= 0) row.splice(pos, 1)
  }
  return true
}

function findStaffClefInRow(row: Node[], staff: string): { clef: ClefType, staffAttr?: string } | undefined {
  const attrsNode = leadingAttributesNode(row)
  if (!attrsNode) return undefined
  for (const item of children([attrsNode], 'attributes')) {
    if (!item.clef) continue
    const num = attr(item, 'number')
    if (num && num !== staff) continue
    return { clef: clefOf(item), staffAttr: num }
  }
  return undefined
}

export interface MeasureClefInfo {
  clef: ClefType
  isExplicit: boolean
  hasLaterClefChange: boolean
}

export function readClefAtMeasure(xml: string, track: string, measure: number): MeasureClefInfo {
  const root = parse(xml)
  const score = children(root, 'score-partwise')
  const parts = score.filter(n => n.part)
  const allLanes = lanes(score, track)
  const lane = allLanes.find(l => l.id === track) ?? allLanes[0]
  if (!lane) throw Error('Stimme nicht gefunden.')
  const bars = partMeasures(parts[lane.partIndex]!)
  if (!Number.isInteger(measure) || measure < 1 || measure > bars.length) {
    throw Error('Takt nicht gefunden.')
  }
  let clef: ClefType = 'treble'
  let isExplicit = false
  for (let m = 0; m < measure; m++) {
    const found = findStaffClefInRow(children([bars[m]!], 'measure'), lane.staff)
    if (found) {
      clef = found.clef
      if (m === measure - 1) isExplicit = true
    }
  }
  let hasLaterClefChange = false
  for (let m = measure; m < bars.length; m++) {
    if (findStaffClefInRow(children([bars[m]!], 'measure'), lane.staff)) {
      hasLaterClefChange = true
      break
    }
  }
  return { clef, isExplicit, hasLaterClefChange }
}

/**
 * Sets the active track's clef starting at `measure` (1..N) without modifying any <pitch>.
 * Cleans up redundant subsequent <clef> nodes that repeat the new clef, while keeping
 * any later differing clef changes intact.
 */
export function setClefFromMeasure(xml: string, track: string, measure: number, clef: ClefType): string {
  const root = parse(xml)
  const score = children(root, 'score-partwise')
  const parts = score.filter(n => n.part)
  const allLanes = lanes(score, track)
  const lane = allLanes.find(l => l.id === track) ?? allLanes[0]
  if (!parts.length || !lane) throw Error('Stimme nicht gefunden.')
  const part = parts[lane.partIndex]!
  const bars = partMeasures(part)
  if (!Number.isInteger(measure) || measure < 1 || measure > bars.length) {
    throw Error('Takt nicht gefunden.')
  }

  let prevClef: ClefType | undefined
  let knownStaffAttr: string | undefined
  for (let m = 0; m < measure - 1; m++) {
    const found = findStaffClefInRow(children([bars[m]!], 'measure'), lane.staff)
    if (found) {
      prevClef = found.clef
      if (found.staffAttr) knownStaffAttr = found.staffAttr
    }
  }
  const targetRow = children([bars[measure - 1]!], 'measure')
  const existingTarget = findStaffClefInRow(targetRow, lane.staff)
  const effectiveNow = existingTarget?.clef ?? prevClef ?? 'treble'
  const staffAttr = existingTarget?.staffAttr ?? knownStaffAttr

  if (measure === 1 || prevClef !== clef) {
    const attrs = ensureLeadingAttributes(targetRow)
    const clefIdx = attrs.findIndex(n => {
      if (!n.clef) return false
      const num = attr(n, 'number')
      return !num || num === lane.staff
    })
    const nextNode = makeClefNode(clef, staffAttr)
    if (clefIdx >= 0) attrs.splice(clefIdx, 1, nextNode)
    else attrs.push(nextNode)
  } else {
    // Setting to the same clef as before `measure`: remove explicit clef here so no duplicate appears.
    removeStaffClefFromRow(targetRow, lane.staff)
  }

  // Remove immediately following redundant clef changes that repeat `clef`; stop at the first differing clef.
  let cleanedLater = false
  for (let m = measure; m < bars.length; m++) {
    const row = children([bars[m]!], 'measure')
    const found = findStaffClefInRow(row, lane.staff)
    if (!found) continue
    if (found.clef === clef) {
      removeStaffClefFromRow(row, lane.staff)
      cleanedLater = true
    } else {
      break
    }
  }

  if (effectiveNow === clef && !cleanedLater && !(measure > 1 && existingTarget && prevClef === clef)) {
    return xml
  }
  return build(root)
}

function parseMeter(meter: string): { beats: number, beatType: number, quarterSpan: number } {
  const match = /^(\d+)\/(\d+)$/.exec(meter.trim())
  if (!match) throw Error('Ungültige Taktart.')
  const beats = Number(match[1])
  const beatType = Number(match[2])
  if (!Number.isInteger(beats) || beats < 1 || beats > 32 || !Number.isInteger(beatType) || ![1, 2, 4, 8, 16].includes(beatType)) {
    throw Error('Ungültige Taktart.')
  }
  return { beats, beatType, quarterSpan: beats * 4 / beatType }
}

function rescaleNodes(nodes: Node[], factor: number) {
  for (const node of nodes) {
    for (const [key, value] of Object.entries(node)) {
      if (!Array.isArray(value)) continue
      if (['duration', 'divisions', 'offset'].includes(key) && value[0]?.['#text'] !== undefined) {
        value[0]['#text'] = String(Number(value[0]['#text']) * factor)
      } else {
        rescaleNodes(value, factor)
      }
    }
  }
}

function ensureMeasure1Attrs(part: Node): Node[] {
  const bars = partMeasures(part)
  if (!bars.length) throw Error('Takt nicht gefunden.')
  const firstRow = children([bars[0]!], 'measure')
  let attrsNode = firstRow.find(n => n.attributes)
  if (!attrsNode) {
    attrsNode = { attributes: [] }
    const afterLeftBarline = firstRow[0]?.barline && attr(firstRow[0], 'location') === 'left' ? 1 : 0
    firstRow.splice(afterLeftBarline, 0, attrsNode)
  }
  return children([attrsNode], 'attributes')
}

export function readScoreSignature(xml: string, track: string): ScoreSignatureInfo {
  const root = parse(xml)
  const score = children(root, 'score-partwise')
  const allLanes = lanes(score, track)
  const lane = allLanes.find(l => l.id === track) ?? allLanes[0]
  if (!lane) throw Error('Stimme nicht gefunden.')
  const parts = score.filter(n => n.part)

  let fifths = 0
  let beats = 4
  let beatType = 4
  let clef: ClefType = 'treble'

  const firstAttrs = lane.attributes[0] ?? []
  for (const item of firstAttrs) {
    const staff = attr(item, 'number')
    if (staff && staff !== lane.staff) continue
    if (item.key) fifths = Number(text(children([item], 'key'), 'fifths')) || 0
    if (item.time) {
      const time = children([item], 'time')
      beatType = Number(text(time, 'beat-type')) || 4
      beats = text(time, 'beats').split('+').reduce((sum, s) => sum + Number(s), 0) || 4
    }
    if (item.clef) clef = clefOf(item)
  }

  let hasLaterKeyChange = false
  let hasLaterMeterChange = false
  let hasLaterClefChange = false

  parts.forEach((part, pIdx) => {
    const bars = partMeasures(part)
    for (let m = 1; m < bars.length; m++) {
      for (const node of children([bars[m]!], 'measure')) {
        if (!node.attributes) continue
        for (const item of children([node], 'attributes')) {
          if (item.key) hasLaterKeyChange = true
          if (item.time) hasLaterMeterChange = true
          if (pIdx === lane.partIndex && item.clef) {
            const staff = attr(item, 'number')
            if (!staff || staff === lane.staff) hasLaterClefChange = true
          }
        }
      }
    }
  })

  return {
    fifths,
    meter: beats + '/' + beatType,
    beats,
    beatType,
    clef,
    hasLaterKeyChange,
    hasLaterMeterChange,
    hasLaterClefChange,
  }
}

function isWholeBarRestOnly(row: Node[], divisions: number, oldQuarterSpan: number): boolean {
  if (row.some(n => n.backup || n.forward)) return false
  const realNotes = row.filter(n => n.note && !automaticRest(n))
  if (realNotes.length !== 1) return false
  const body = children([realNotes[0]!], 'note')
  const restNode = body.find(n => n.rest)
  if (!restNode) return false
  if (attr(restNode, 'measure') === 'yes') return true
  const dur = Number(text(body, 'duration'))
  return Number.isFinite(dur) && divisions > 0 && dur / divisions >= oldQuarterSpan - 1e-6
}

function measureContentQuarterSpan(row: Node[], divisions: number): number {
  let pos = 0
  let maxEnd = 0
  let lastDuration = 0
  for (const node of row) {
    if (node.backup) {
      const dur = Number(text(children([node], 'backup'), 'duration')) || 0
      pos = Math.max(0, pos - dur)
      lastDuration = 0
      continue
    }
    if (node.forward) {
      const dur = Number(text(children([node], 'forward'), 'duration')) || 0
      pos += dur
      if (pos > maxEnd) maxEnd = pos
      lastDuration = 0
      continue
    }
    if (!node.note || automaticRest(node)) continue
    const body = children([node], 'note')
    if (body.some(n => n.grace)) continue
    const dur = Number(text(body, 'duration')) || 0
    if (body.some(n => n.chord)) {
      const chordEnd = pos - lastDuration + dur
      if (chordEnd > maxEnd) maxEnd = chordEnd
    } else {
      pos += dur
      lastDuration = dur
      if (pos > maxEnd) maxEnd = pos
    }
  }
  return divisions > 0 ? maxEnd / divisions : 0
}

function retargetMeasureAccidentals(row: Node[], fifths: number) {
  const activeByVoice = new Map<string, Map<string, number>>()
  const names = ['flat-flat', 'flat', 'natural', 'sharp', 'double-sharp']
  for (const node of row) {
    if (!node.note || automaticRest(node)) continue
    const body = children([node], 'note')
    const accIdx = body.findIndex(n => n.accidental)
    if (accIdx >= 0) body.splice(accIdx, 1)
    const pitch = children(body, 'pitch')
    if (!pitch.length) continue
    const voice = text(body, 'voice') || '1'
    const staff = text(body, 'staff') || '1'
    const scopeKey = voice + ':' + staff
    let active = activeByVoice.get(scopeKey)
    if (!active) {
      active = new Map<string, number>()
      activeByVoice.set(scopeKey, active)
    }
    const step = text(pitch, 'step')
    const octave = text(pitch, 'octave')
    const alter = Number(text(pitch, 'alter')) || 0
    const pitchKey = step + octave
    const expected = active.get(pitchKey) ?? keyAlter(step, fifths)
    if (alter !== expected) {
      const name = names[alter + 2]
      if (name) {
        const before = body.findIndex(n => n['time-modification'] || n.stem || n.staff || n.beam || n.notations || n.lyric)
        body.splice(before < 0 ? body.length : before, 0, field('accidental', name))
      }
      active.set(pitchKey, alter)
    }
  }
}

function formatOverfullError(measures: number[], meter: string): string {
  if (measures.length === 1) {
    return 'Takt ' + measures[0] + ' ist zu voll für ' + meter + '. Bitte kürze diesen Takt zuerst.'
  }
  if (measures.length <= 5) {
    return measures.map(n => 'Takt ' + n).join(', ') + ' sind zu voll für ' + meter + '. Bitte kürze diese Takte zuerst.'
  }
  const head = measures.slice(0, 5).map(n => 'Takt ' + n).join(', ')
  return head + ' … und ' + (measures.length - 5) + ' weitere sind zu voll für ' + meter + '. Bitte kürze diese Takte zuerst.'
}

export function updateScoreSignature(xml: string, patch: ScoreSignaturePatch): string {
  const root = parse(xml)
  const score = children(root, 'score-partwise')
  const parts = score.filter(n => n.part)
  const allLanes = lanes(score, patch.track)
  const lane = allLanes.find(l => l.id === patch.track) ?? allLanes[0]
  if (!parts.length || !lane) throw Error('Stimme nicht gefunden.')

  const current = readScoreSignature(xml, lane.id)
  const changeKey = patch.fifths !== undefined && patch.fifths !== current.fifths
  const changeMeter = patch.meter !== undefined && patch.meter !== current.meter
  const changeClef = patch.clef !== undefined && patch.clef !== current.clef
  if (!changeKey && !changeMeter && !changeClef) return xml

  if (changeKey && (!Number.isInteger(patch.fifths) || Math.abs(patch.fifths!) > 7)) {
    throw Error('Ungültige Tonart.')
  }

  const parsedMeter = changeMeter ? parseMeter(patch.meter!) : undefined
  const oldQuarterSpan = current.beats * 4 / current.beatType

  // Validate meter shortening across all parts before mutating.
  const wholeRestMeasures = new Map<Node, Set<number>>()
  if (changeMeter && parsedMeter) {
    const overfull = new Set<number>()
    for (const part of parts) {
      const bars = partMeasures(part)
      const restSet = new Set<number>()
      wholeRestMeasures.set(part, restSet)
      let divisions = 1
      for (let m = 0; m < bars.length; m++) {
        const row = children([bars[m]!], 'measure')
        if (m > 0 && row.some(n => n.attributes && children([n], 'attributes').some(a => a.time))) break
        for (const node of row) {
          if (!node.attributes) continue
          const d = Number(text(children([node], 'attributes'), 'divisions'))
          if (d > 0) divisions = d
        }
        if (isWholeBarRestOnly(row, divisions, oldQuarterSpan)) {
          restSet.add(m)
          continue
        }
        const span = measureContentQuarterSpan(row, divisions)
        if (span > parsedMeter.quarterSpan + 1e-6) {
          overfull.add(m + 1)
        }
      }
    }
    if (overfull.size > 0) {
      throw Error(formatOverfullError([...overfull].sort((a, b) => a - b), patch.meter!))
    }
  }

  // Apply key signature change on all parts up to the next explicit key change.
  if (changeKey) {
    const nextFifths = patch.fifths!
    for (const part of parts) {
      const attrs = ensureMeasure1Attrs(part)
      const keyIdx = attrs.findIndex(n => n.key)
      if (keyIdx >= 0) {
        const existingKey = children([attrs[keyIdx]!], 'key')
        const modes = existingKey.filter(n => n.mode)
        attrs.splice(keyIdx, 1, { key: [field('fifths', nextFifths), ...modes] })
      } else {
        const before = attrs.findIndex(n => n.time || n.staves || n.clef)
        attrs.splice(before < 0 ? attrs.length : before, 0, { key: [field('fifths', nextFifths)] })
      }
      const bars = partMeasures(part)
      for (let m = 0; m < bars.length; m++) {
        const row = children([bars[m]!], 'measure')
        if (m > 0 && row.some(n => n.attributes && children([n], 'attributes').some(a => a.key))) break
        retargetMeasureAccidentals(row, nextFifths)
      }
    }
  }

  // Apply meter change on all parts up to the next explicit meter change.
  if (changeMeter && parsedMeter) {
    for (const part of parts) {
      const attrs = ensureMeasure1Attrs(part)
      if (!text(attrs, 'divisions')) attrs.unshift(field('divisions', 1))
      const timeNode: Node = { time: [field('beats', parsedMeter.beats), field('beat-type', parsedMeter.beatType)] }
      const timeIdx = attrs.findIndex(n => n.time)
      if (timeIdx >= 0) attrs.splice(timeIdx, 1, timeNode)
      else {
        const before = attrs.findIndex(n => n.staves || n.clef)
        attrs.splice(before < 0 ? attrs.length : before, 0, timeNode)
      }

      const bars = partMeasures(part)
      let divisions = Number(text(attrs, 'divisions')) || 1
      const factor = [1, 2, 4, 8].find(f => Number.isSafeInteger(parsedMeter.quarterSpan * divisions * f)) ?? 1
      if (factor > 1) {
        rescaleNodes([part], factor)
        divisions *= factor
      }

      const restSet = wholeRestMeasures.get(part) ?? new Set<number>()
      let currentDiv = divisions
      for (let m = 0; m < bars.length; m++) {
        const row = children([bars[m]!], 'measure')
        if (m > 0 && row.some(n => n.attributes && children([n], 'attributes').some(a => a.time))) break
        for (const node of row) {
          if (!node.attributes) continue
          const d = Number(text(children([node], 'attributes'), 'divisions'))
          if (d > 0) currentDiv = d
        }
        // Drop stale automatic filler rests so completeChoir regenerates them cleanly.
        for (let i = row.length - 1; i >= 0; i--) {
          if (automaticRest(row[i]!)) row.splice(i, 1)
        }
        if (restSet.has(m)) {
          const restIdx = row.findIndex(n => n.note)
          if (restIdx >= 0) {
            const oldBody = children([row[restIdx]!], 'note')
            const voice = text(oldBody, 'voice') || '1'
            const staff = text(oldBody, 'staff')
            const nextDuration = Math.round(parsedMeter.quarterSpan * currentDiv)
            const nextBody: Node[] = [
              { rest: [], ':@': { '@_measure': 'yes' } },
              field('duration', nextDuration),
              field('voice', voice),
              ...(staff ? [field('staff', staff)] : []),
            ]
            row.splice(restIdx, 1, { note: nextBody })
          }
        }
        beamMeasureRow(row, currentDiv, parsedMeter.beats, parsedMeter.beatType)
      }
    }
  }

  // Apply clef change ONLY on the active track's part/staff in measure 1.
  if (changeClef) {
    const part = parts[lane.partIndex]!
    const attrs = ensureMeasure1Attrs(part)
    const clefIdx = attrs.findIndex(n => {
      if (!n.clef) return false
      const staff = attr(n, 'number')
      return !staff || staff === lane.staff
    })
    const existingStaffAttr = clefIdx >= 0 ? attr(attrs[clefIdx], 'number') : undefined
    const nextClef = makeClefNode(patch.clef!, existingStaffAttr)
    if (clefIdx >= 0) attrs.splice(clefIdx, 1, nextClef)
    else attrs.push(nextClef)
  }

  return completeChoir(build(root))
}
