import type { ChoirTrack, ReadingNote } from './musicXmlParser'
import { spellPitch } from './pitchPipe'
import type { VoiceRole } from './types'

// Pure choir-director helpers: ambitus/leap analysis, chord extraction, and tap-tempo.
// Strictly free of React, DOM, Audio, OSMD, or WebCrypto.

export const TRITONE_SEMITONES = 6
export const TRICKY_LEAP_MIN_SEMITONES = 8 // Ab kleiner Sexte aufwärts (+ Tritonus)

export const TAP_TEMPO_MIN_BPM = 30
export const TAP_TEMPO_MAX_BPM = 240
export const TAP_TEMPO_RESET_MS = 2500
export const TAP_TEMPO_MAX_TAPS = 8

export type ChoirVoiceRole = 'soprano' | 'alto' | 'tenor' | 'bass'

export interface VoiceComfortRange {
  role: ChoirVoiceRole
  label: string
  minMidi: number
  maxMidi: number
  rangeLabel: string
}

// Non-binding orientation ranges for amateur/church choirs (sounding pitch).
export const VOICE_COMFORT_RANGES: Record<ChoirVoiceRole, VoiceComfortRange> = {
  soprano: { role: 'soprano', label: 'Sopran', minMidi: 60, maxMidi: 79, rangeLabel: 'C4–G5' },
  alto: { role: 'alto', label: 'Alt', minMidi: 55, maxMidi: 74, rangeLabel: 'G3–D5' },
  tenor: { role: 'tenor', label: 'Tenor', minMidi: 48, maxMidi: 67, rangeLabel: 'C3–G4' },
  bass: { role: 'bass', label: 'Bass', minMidi: 43, maxMidi: 62, rangeLabel: 'G2–D4' },
}

export interface TrickyLeap {
  measure: number
  fromMeasure: number
  fromMidi: number
  toMidi: number
  fromLabel: string
  toLabel: string
  semitones: number
  direction: 'up' | 'down'
  interval: string
}

export interface AmbitusGuidance {
  status: 'comfortable' | 'high' | 'low' | 'wide'
  rangeLabel: string
  text: string
}

export interface TrackAmbitus {
  trackId: string
  label: string
  role: VoiceRole
  empty: boolean
  minMidi: number | null
  maxMidi: number | null
  minLabel: string | null
  maxLabel: string | null
  spanSemitones: number
  spanLabel: string
  guidance?: AmbitusGuidance
  leaps: TrickyLeap[]
}

export interface EnsembleAmbitus {
  tracks: TrackAmbitus[]
  overall: {
    empty: boolean
    minMidi: number | null
    maxMidi: number | null
    minLabel: string | null
    maxLabel: string | null
    spanSemitones: number
    spanLabel: string
    totalLeaps: number
  }
}

export interface ChordTone {
  midi: number
  noteLabel: string
  shortLabel: string
  labels: string[]
  trackIds: string[]
}

export interface ExtractedChord {
  measure: number | null
  empty: boolean
  tones: ChordTone[]
  uniqueMidis: number[]
}

export interface TapTempoState {
  taps: number[]
  bpm: number | null
  reset: boolean
}

const SIMPLE_INTERVAL_NAMES: Readonly<Record<number, string>> = {
  0: 'Prime',
  1: 'Kleine Sekunde',
  2: 'Große Sekunde',
  3: 'Kleine Terz',
  4: 'Große Terz',
  5: 'Quarte',
  6: 'Tritonus',
  7: 'Quinte',
  8: 'Kleine Sexte',
  9: 'Große Sexte',
  10: 'Kleine Septime',
  11: 'Große Septime',
  12: 'Oktave',
  13: 'Kleine None',
  14: 'Große None',
  15: 'Kleine Dezime',
  16: 'Große Dezime',
  17: 'Undezime',
  18: 'Übermäßige Undezime',
  19: 'Duodezime',
}

const SHORT_ROLE_LABELS: Record<VoiceRole, string> = {
  soprano: 'S',
  alto: 'A',
  tenor: 'T',
  bass: 'B',
  piano: 'Kl.',
  custom: 'St.',
}

export function intervalName(semitones: number): string {
  const abs = Math.abs(Math.round(semitones))
  const direct = SIMPLE_INTERVAL_NAMES[abs]
  if (direct) return direct
  const octaves = Math.floor(abs / 12)
  const rest = abs % 12
  if (rest === 0) return `${octaves} Oktaven`
  const restName = SIMPLE_INTERVAL_NAMES[rest]
  const octLabel = octaves === 1 ? '1 Oktave' : `${octaves} Oktaven`
  return restName ? `${octLabel} + ${restName}` : `${abs} Halbtöne`
}

export function isTrickyLeap(semitones: number): boolean {
  const abs = Math.abs(Math.round(semitones))
  return abs === TRITONE_SEMITONES || abs >= TRICKY_LEAP_MIN_SEMITONES
}

function isChoirVoiceRole(role: VoiceRole): role is ChoirVoiceRole {
  return role === 'soprano' || role === 'alto' || role === 'tenor' || role === 'bass'
}

function evaluateGuidance(role: VoiceRole, minMidi: number, maxMidi: number): AmbitusGuidance | undefined {
  if (!isChoirVoiceRole(role)) return undefined
  const ref = VOICE_COMFORT_RANGES[role]
  const tooLow = minMidi < ref.minMidi
  const tooHigh = maxMidi > ref.maxMidi
  if (tooLow && tooHigh) {
    return {
      status: 'wide',
      rangeLabel: ref.rangeLabel,
      text: `Richtwert ${ref.label} (${ref.rangeLabel}): oben & unten anspruchsvoll`,
    }
  }
  if (tooHigh) {
    return {
      status: 'high',
      rangeLabel: ref.rangeLabel,
      text: `Richtwert ${ref.label} (${ref.rangeLabel}): oben anspruchsvoll`,
    }
  }
  if (tooLow) {
    return {
      status: 'low',
      rangeLabel: ref.rangeLabel,
      text: `Richtwert ${ref.label} (${ref.rangeLabel}): unten tief`,
    }
  }
  return {
    status: 'comfortable',
    rangeLabel: ref.rangeLabel,
    text: `Richtwert ${ref.label} (${ref.rangeLabel}): gut singbar`,
  }
}

export function analyzeTrackAmbitus(track: ChoirTrack, transposeSemitones = 0): TrackAmbitus {
  const shift = Number.isFinite(transposeSemitones) ? Math.round(transposeSemitones) : 0
  let minMidi: number | null = null
  let maxMidi: number | null = null
  let prev: { midi: number; measure: number } | null = null
  const leaps: TrickyLeap[] = []

  for (const note of track.notes) {
    if (note.midi === null) {
      // Rest separates melodic phrases; do not fabricate leaps across rests.
      prev = null
      continue
    }
    const midi = note.midi + shift
    if (minMidi === null || midi < minMidi) minMidi = midi
    if (maxMidi === null || midi > maxMidi) maxMidi = midi

    // Unmerged tie continuation on same sounding pitch is not a fresh attack or leap.
    if (prev && note.tieStop && prev.midi === midi) {
      prev = { midi, measure: note.measure }
      continue
    }

    if (prev) {
      const diff = midi - prev.midi
      const absDiff = Math.abs(diff)
      if (isTrickyLeap(absDiff)) {
        leaps.push({
          measure: note.measure,
          fromMeasure: prev.measure,
          fromMidi: prev.midi,
          toMidi: midi,
          fromLabel: spellPitch(prev.midi).label,
          toLabel: spellPitch(midi).label,
          semitones: absDiff,
          direction: diff > 0 ? 'up' : 'down',
          interval: intervalName(absDiff),
        })
      }
    }
    prev = { midi, measure: note.measure }
  }

  if (minMidi === null || maxMidi === null) {
    return {
      trackId: track.id,
      label: track.label,
      role: track.role,
      empty: true,
      minMidi: null,
      maxMidi: null,
      minLabel: null,
      maxLabel: null,
      spanSemitones: 0,
      spanLabel: '–',
      leaps: [],
    }
  }

  const spanSemitones = maxMidi - minMidi
  return {
    trackId: track.id,
    label: track.label,
    role: track.role,
    empty: false,
    minMidi,
    maxMidi,
    minLabel: spellPitch(minMidi).label,
    maxLabel: spellPitch(maxMidi).label,
    spanSemitones,
    spanLabel: intervalName(spanSemitones),
    guidance: evaluateGuidance(track.role, minMidi, maxMidi),
    leaps,
  }
}

export function analyzeEnsembleAmbitus(
  tracks: readonly ChoirTrack[],
  transposeSemitones = 0,
): EnsembleAmbitus {
  const analyzed = tracks.map(track => analyzeTrackAmbitus(track, transposeSemitones))
  let minMidi: number | null = null
  let maxMidi: number | null = null
  let totalLeaps = 0
  for (const item of analyzed) {
    totalLeaps += item.leaps.length
    if (item.empty || item.minMidi === null || item.maxMidi === null) continue
    if (minMidi === null || item.minMidi < minMidi) minMidi = item.minMidi
    if (maxMidi === null || item.maxMidi > maxMidi) maxMidi = item.maxMidi
  }
  if (minMidi === null || maxMidi === null) {
    return {
      tracks: analyzed,
      overall: {
        empty: true,
        minMidi: null,
        maxMidi: null,
        minLabel: null,
        maxLabel: null,
        spanSemitones: 0,
        spanLabel: '–',
        totalLeaps,
      },
    }
  }
  const spanSemitones = maxMidi - minMidi
  return {
    tracks: analyzed,
    overall: {
      empty: false,
      minMidi,
      maxMidi,
      minLabel: spellPitch(minMidi).label,
      maxLabel: spellPitch(maxMidi).label,
      spanSemitones,
      spanLabel: intervalName(spanSemitones),
      totalLeaps,
    },
  }
}

function noteSegments(note: ReadingNote): ReadingNote[] {
  return note.segments?.length ? note.segments : [note]
}

function shortVoiceLabel(track: ChoirTrack, singleTrack: boolean): string {
  if (singleTrack && track.role === 'custom') return track.label
  const base = SHORT_ROLE_LABELS[track.role]
  if (track.role === 'custom' && track.label.trim()) {
    return track.label.trim().slice(0, 6)
  }
  return base
}

function collectChordAtBeat(
  tracks: readonly ChoirTrack[],
  targetBeat: number,
  measure: number,
  transposeSemitones: number,
): ExtractedChord {
  const shift = Number.isFinite(transposeSemitones) ? Math.round(transposeSemitones) : 0
  const singleTrack = tracks.length === 1
  const raw: Array<{ midi: number; trackId: string; label: string; shortLabel: string; order: number }> = []

  tracks.forEach((track, order) => {
    const sounding = track.notes.find(
      note => note.midi !== null
        && note.beatStart <= targetBeat + 1e-6
        && note.beatStart + note.durationBeats > targetBeat + 1e-6,
    )
    if (!sounding || sounding.midi === null) return
    raw.push({
      midi: sounding.midi + shift,
      trackId: track.id,
      label: track.label,
      shortLabel: shortVoiceLabel(track, singleTrack),
      order,
    })
  })

  if (!raw.length) {
    return { measure, empty: true, tones: [], uniqueMidis: [] }
  }

  raw.sort((a, b) => a.midi - b.midi || a.order - b.order)

  const tones: ChordTone[] = []
  for (const item of raw) {
    const last = tones.at(-1)
    if (last && last.midi === item.midi) {
      if (!last.labels.includes(item.label)) last.labels.push(item.label)
      if (!last.trackIds.includes(item.trackId)) last.trackIds.push(item.trackId)
      const shorts = last.shortLabel.split('/')
      if (!shorts.includes(item.shortLabel)) last.shortLabel = [...shorts, item.shortLabel].join('/')
    } else {
      tones.push({
        midi: item.midi,
        noteLabel: spellPitch(item.midi).label,
        shortLabel: item.shortLabel,
        labels: [item.label],
        trackIds: [item.trackId],
      })
    }
  }

  return {
    measure,
    empty: false,
    tones,
    uniqueMidis: tones.map(t => t.midi),
  }
}

export function extractChordAtMeasure(
  tracks: readonly ChoirTrack[],
  measure: number,
  transposeSemitones = 0,
): ExtractedChord {
  if (!Number.isSafeInteger(measure) || measure < 1) {
    return { measure: null, empty: true, tones: [], uniqueMidis: [] }
  }
  let earliestBeat = Number.POSITIVE_INFINITY
  for (const track of tracks) {
    for (const note of track.notes) {
      if (note.midi === null) continue
      for (const seg of noteSegments(note)) {
        if (seg.measure === measure && seg.beatStart < earliestBeat) {
          earliestBeat = seg.beatStart
        }
      }
    }
  }
  if (!Number.isFinite(earliestBeat)) {
    return { measure, empty: true, tones: [], uniqueMidis: [] }
  }
  return collectChordAtBeat(tracks, earliestBeat, measure, transposeSemitones)
}

export function extractChordAtStart(
  tracks: readonly ChoirTrack[],
  transposeSemitones = 0,
): ExtractedChord {
  let earliestBeat = Number.POSITIVE_INFINITY
  let earliestMeasure: number | null = null
  for (const track of tracks) {
    for (const note of track.notes) {
      if (note.midi === null) continue
      if (note.beatStart < earliestBeat) {
        earliestBeat = note.beatStart
        earliestMeasure = note.measure
      }
    }
  }
  if (!Number.isFinite(earliestBeat) || earliestMeasure === null) {
    return { measure: null, empty: true, tones: [], uniqueMidis: [] }
  }
  return collectChordAtBeat(tracks, earliestBeat, earliestMeasure, transposeSemitones)
}

export function calculateTapBpm(taps: readonly number[]): number | null {
  if (taps.length < 2) return null
  const intervals: number[] = []
  for (let i = 1; i < taps.length; i++) {
    const dt = taps[i]! - taps[i - 1]!
    if (Number.isFinite(dt) && dt > 0) intervals.push(dt)
  }
  if (!intervals.length) return null

  const sorted = [...intervals].sort((a, b) => a - b)
  let avgMs: number
  if (sorted.length >= 4) {
    // Trimmed mean (drop single fastest and single slowest interval) resists outliers smoothly.
    const trimmed = sorted.slice(1, -1)
    avgMs = trimmed.reduce((sum, v) => sum + v, 0) / trimmed.length
  } else if (sorted.length === 3) {
    // Median rejects a single outlier even with only 3 intervals.
    avgMs = sorted[1]!
  } else {
    avgMs = sorted.reduce((sum, v) => sum + v, 0) / sorted.length
  }
  if (!(avgMs > 0)) return null
  const raw = Math.round(60000 / avgMs)
  return Math.max(TAP_TEMPO_MIN_BPM, Math.min(TAP_TEMPO_MAX_BPM, raw))
}

export function recordTap(taps: readonly number[], nowMs: number): TapTempoState {
  if (!Number.isFinite(nowMs)) {
    return { taps: [...taps], bpm: calculateTapBpm(taps), reset: false }
  }
  const last = taps.at(-1)
  if (last !== undefined && nowMs <= last) {
    return { taps: [...taps], bpm: calculateTapBpm(taps), reset: false }
  }
  if (last !== undefined && nowMs - last > TAP_TEMPO_RESET_MS) {
    return { taps: [nowMs], bpm: null, reset: true }
  }
  const next = [...taps, nowMs].slice(-TAP_TEMPO_MAX_TAPS)
  return { taps: next, bpm: calculateTapBpm(next), reset: false }
}

export function clampReaderBpm(bpm: number): number {
  return Math.max(40, Math.min(160, Math.round(bpm)))
}
