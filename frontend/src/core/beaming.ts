import { automaticRest, musicTree, type XmlElement as Node } from './musicXmlParser'

const { children, text } = musicTree

export type BeamValue = 'begin' | 'continue' | 'end' | 'forward hook' | 'backward hook'

export interface FocusBeamItem {
  index: number
  levels: number
  hook?: 'forward' | 'backward'
}

export interface FocusBeamGroup {
  items: FocusBeamItem[]
  level2Spans: Array<{ from: number, to: number }>
  level2Hooks: Array<{ index: number, direction: 'forward' | 'backward' }>
}

const typeLevels: Record<string, number> = {
  eighth: 1,
  '16th': 2,
  '32nd': 3,
}

export function beamLevelsForType(noteType: string): number {
  return typeLevels[noteType] ?? 0
}

export function beamLevelsForBeats(beats: number, tripletBase?: number): number {
  const effective = tripletBase ?? beats
  if (effective >= 1 - 1e-6) return 0
  if (effective >= 0.5 - 1e-6) return 1 // eighth (0.5) or dotted eighth (0.75)
  if (effective >= 0.25 - 1e-6) return 2 // 16th (0.25) or dotted 16th (0.375)
  if (effective > 0) return 3
  return 0
}

// Compound eighth-note meters (6/8, 9/8, 12/8, 3/8) beam in dotted-quarter groups (1.5 quarters = 3 eighths).
// Simple meters (2/4, 3/4, 4/4, etc.) beam per quarter beat (1.0 quarter) for clear choral reading.
export function isCompoundEighthMeter(beats: number, beatType: number): boolean {
  return beatType === 8 && beats >= 3 && beats % 3 === 0
}

interface MeasureNoteSlot {
  note: Node[]
  startT: number
  endT: number
  levels: number
  dotted: boolean
  pitch: boolean
  chord: boolean
}

function chooseHookDirection(group: MeasureNoteSlot[], k: number): 'forward hook' | 'backward hook' {
  if (k === 0) return 'forward hook'
  if (k === group.length - 1) return 'backward hook'
  const left = group[k - 1]!
  const right = group[k + 1]!
  if (left.dotted && !right.dotted) return 'backward hook'
  if (right.dotted && !left.dotted) return 'forward hook'
  return 'backward hook'
}

function applyBeamsToGroup(group: MeasureNoteSlot[]) {
  if (group.length < 2) return
  for (let k = 0; k < group.length; k++) {
    const slot = group[k]!
    const beams: Node[] = []
    for (let lv = 1; lv <= slot.levels; lv++) {
      const prevHas = k > 0 && group[k - 1]!.levels >= lv
      const nextHas = k + 1 < group.length && group[k + 1]!.levels >= lv
      let value: BeamValue
      if (prevHas && nextHas) value = 'continue'
      else if (!prevHas && nextHas) value = 'begin'
      else if (prevHas && !nextHas) value = 'end'
      else value = chooseHookDirection(group, k)
      beams.push({ beam: [{ '#text': value }], ':@': { '@_number': String(lv) } })
    }
    const before = slot.note.findIndex(n => n.notations || n.lyric || n.play || n.listen)
    slot.note.splice(before < 0 ? slot.note.length : before, 0, ...beams)
  }
}

// Recompute <beam> tags for a single measure row (optionally scoped to one voice & staff).
// Rests never receive <beam> tags; existing <beam> tags in the targeted voice/staff are replaced cleanly.
export function beamMeasureRow(
  row: Node[],
  divisions: number,
  beats: number,
  beatType: number,
  targetVoice?: string,
  targetStaff?: string,
) {
  if (!Number.isFinite(divisions) || divisions <= 0) return
  const scale = 2
  const groupTicks = (isCompoundEighthMeter(beats, beatType) ? 3 : 2) * divisions

  // Track timing per voice+staff so multi-voice measures stay isolated.
  let pos = 0
  let lastDur = 0
  const lanes = new Map<string, MeasureNoteSlot[]>()

  for (const item of row) {
    if (item.backup) {
      const d = Number(text(children([item], 'backup'), 'duration')) || 0
      pos = Math.max(0, pos - d * scale)
      lastDur = 0
      continue
    }
    if (item.forward) {
      const d = Number(text(children([item], 'forward'), 'duration')) || 0
      pos += d * scale
      lastDur = 0
      continue
    }
    if (!item.note || automaticRest(item)) continue
    const note = children([item], 'note')
    if (note.some(n => n.grace)) continue
    const chord = note.some(n => n.chord)
    const dur = (Number(text(note, 'duration')) || 0) * scale
    const startT = chord ? Math.max(0, pos - lastDur) : pos
    if (!chord) {
      pos += dur
      lastDur = dur
    }
    const voice = text(note, 'voice') || '1'
    const staff = text(note, 'staff') || '1'
    if (targetVoice && voice !== targetVoice) continue
    if (targetStaff && staff !== targetStaff) continue

    // Always strip stale <beam> tags on targeted notes/rests.
    for (let i = note.length - 1; i >= 0; i--) {
      if (note[i]!.beam) note.splice(i, 1)
    }
    if (chord) continue

    const isRest = note.some(n => n.rest)
    const levels = isRest ? 0 : beamLevelsForType(text(note, 'type'))
    const dotted = note.some(n => n.dot)
    const key = voice + ':' + staff
    const list = lanes.get(key) ?? []
    list.push({ note, startT, endT: startT + dur, levels, dotted, pitch: !isRest, chord: false })
    lanes.set(key, list)
  }

  for (const slots of lanes.values()) {
    let group: MeasureNoteSlot[] = []
    let currentBeatGroup = -1
    const flush = () => {
      applyBeamsToGroup(group)
      group = []
      currentBeatGroup = -1
    }
    for (const slot of slots) {
      if (!slot.pitch || slot.levels < 1) {
        flush()
        continue
      }
      const beatGroup = Math.floor(slot.startT / groupTicks)
      const groupEnd = (beatGroup + 1) * groupTicks
      const crossesBoundary = slot.endT > groupEnd
      if (crossesBoundary) {
        flush()
        continue
      }
      if (
        group.length > 0 &&
        beatGroup === currentBeatGroup &&
        group.at(-1)!.endT === slot.startT
      ) {
        group.push(slot)
      } else {
        flush()
        group = [slot]
        currentBeatGroup = beatGroup
      }
    }
    flush()
  }
}

// Recompute <beam> tags for one edited measure in a parsed MusicXML tree,
// reading the effective divisions and time signature up to that measure.
export function beamMeasureAt(
  root: Node[],
  partIndex: number,
  measureIndex: number,
  targetVoice?: string,
  targetStaff?: string,
) {
  const parts = children(root, 'score-partwise').filter(n => n.part)
  const part = parts[partIndex]
  if (!part) return
  const measures = children([part], 'part').filter(n => n.measure)
  if (!measures[measureIndex]) return

  let divisions = 1
  let beats = 4
  let beatType = 4
  for (let m = 0; m <= measureIndex; m++) {
    for (const item of children([measures[m]!], 'measure')) {
      if (!item.attributes) continue
      const attrs = children([item], 'attributes')
      const d = Number(text(attrs, 'divisions'))
      if (d > 0) divisions = d
      const time = children(attrs, 'time')
      if (time.length) {
        beatType = Number(text(time, 'beat-type')) || 4
        beats = text(time, 'beats').split('+').reduce((sum, s) => sum + Number(s), 0) || 4
      }
    }
  }
  beamMeasureRow(children([measures[measureIndex]!], 'measure'), divisions, beats, beatType, targetVoice, targetStaff)
}

export interface FocusBeamSourceItem {
  pitch: unknown
  beats: number
  start: number
  triplet?: { start: number, base: 0.5 | 1 }
}

// Pure beam grouping for FocusBar rendering (strictly within one visual row slice).
export function computeFocusBeams(
  items: ReadonlyArray<FocusBeamSourceItem | undefined>,
  expected: number,
  unit: number,
): FocusBeamGroup[] {
  const groupBeats = isCompoundEighthMeter(expected, unit) ? 1.5 : 1
  const eps = 1e-4

  interface Slot {
    index: number
    start: number
    end: number
    levels: number
    dotted: boolean
  }

  const rawGroups: Slot[][] = []
  let current: Slot[] = []
  let currentGroup = -1
  const flush = () => {
    if (current.length >= 2) rawGroups.push(current)
    current = []
    currentGroup = -1
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (!item || !item.pitch) {
      flush()
      continue
    }
    const levels = beamLevelsForBeats(item.beats, item.triplet?.base)
    if (levels < 1) {
      flush()
      continue
    }
    const start = item.start
    const end = item.start + item.beats
    const beatGroup = Math.floor((start + eps) / groupBeats)
    const groupEnd = (beatGroup + 1) * groupBeats
    if (end > groupEnd + eps) {
      flush()
      continue
    }
    const dotted = !item.triplet && (Math.abs(item.beats - 0.75) < eps || Math.abs(item.beats - 0.375) < eps)
    const slot: Slot = { index: i, start, end, levels, dotted }
    if (
      current.length > 0 &&
      beatGroup === currentGroup &&
      Math.abs(current.at(-1)!.end - start) < eps
    ) {
      current.push(slot)
    } else {
      flush()
      current = [slot]
      currentGroup = beatGroup
    }
  }
  flush()

  return rawGroups.map(group => {
    const level2Spans: Array<{ from: number, to: number }> = []
    const level2Hooks: Array<{ index: number, direction: 'forward' | 'backward' }> = []
    let runStart = -1
    const closeRun = (endIdx: number) => {
      if (runStart < 0) return
      if (endIdx > runStart) {
        level2Spans.push({ from: group[runStart]!.index, to: group[endIdx]!.index })
      } else {
        const k = runStart
        let direction: 'forward' | 'backward'
        if (k === 0) direction = 'forward'
        else if (k === group.length - 1) direction = 'backward'
        else if (group[k - 1]!.dotted && !group[k + 1]!.dotted) direction = 'backward'
        else if (group[k + 1]!.dotted && !group[k - 1]!.dotted) direction = 'forward'
        else direction = 'backward'
        level2Hooks.push({ index: group[k]!.index, direction })
      }
      runStart = -1
    }
    for (let k = 0; k < group.length; k++) {
      if (group[k]!.levels >= 2) {
        if (runStart < 0) runStart = k
      } else {
        closeRun(k - 1)
      }
    }
    closeRun(group.length - 1)
    return {
      items: group.map(s => ({ index: s.index, levels: s.levels })),
      level2Spans,
      level2Hooks,
    }
  })
}
