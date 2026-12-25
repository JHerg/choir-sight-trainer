import type { SingingVoice } from './pitchSmoothing'
import type { ClefType } from './types'

export const PITCH_PIPE_MIN_MIDI = 36 // C2
export const PITCH_PIPE_MAX_MIDI = 84 // C6
export const PITCH_PIPE_MIN_OCTAVE = 2
export const PITCH_PIPE_MAX_OCTAVE = 5

export type PitchPipeMode = 'single' | 'major' | 'minor'
export type PitchPipeSound = 'piano' | 'pipe'

export interface PitchPipeSettings {
  clef?: ClefType
  midi?: number
  mode: PitchPipeMode
  sound: PitchPipeSound
}

export interface PitchSpelling {
  midi: number
  letter: string
  accidental: '' | '♯' | '♭'
  octave: number
  label: string
  diatonicIndex: number // 0=C .. 6=H
}

export interface StaffNotePlacement {
  midi: number
  label: string
  step: number // 0 = bottom staff line, 8 = top staff line
  accidental: '' | '♯' | '♭'
  ledgerSteps: number[]
  isRoot: boolean
}

export interface PitchMatchFeedback {
  status: 'hit' | 'low' | 'high'
  label: string
  sungNote: string
  cents: number
}

// German choral standard spelling: C, C♯, D, E♭, E, F, F♯, G, A♭, A, B (H♭ on staff), H.
const CHROMATIC: ReadonlyArray<{ letter: string, accidental: '' | '♯' | '♭', diatonicIndex: number, textName: string }> = [
  { letter: 'C', accidental: '', diatonicIndex: 0, textName: 'C' },
  { letter: 'C', accidental: '♯', diatonicIndex: 0, textName: 'C♯' },
  { letter: 'D', accidental: '', diatonicIndex: 1, textName: 'D' },
  { letter: 'E', accidental: '♭', diatonicIndex: 2, textName: 'E♭' },
  { letter: 'E', accidental: '', diatonicIndex: 2, textName: 'E' },
  { letter: 'F', accidental: '', diatonicIndex: 3, textName: 'F' },
  { letter: 'F', accidental: '♯', diatonicIndex: 3, textName: 'F♯' },
  { letter: 'G', accidental: '', diatonicIndex: 4, textName: 'G' },
  { letter: 'A', accidental: '♭', diatonicIndex: 5, textName: 'A♭' },
  { letter: 'A', accidental: '', diatonicIndex: 5, textName: 'A' },
  { letter: 'H', accidental: '♭', diatonicIndex: 6, textName: 'B' },
  { letter: 'H', accidental: '', diatonicIndex: 6, textName: 'H' },
]

// Sounding diatonic steps from C0 for each clef's bottom staff line.
const BOTTOM_LINE: Record<ClefType, number> = {
  bass: 2 * 7 + 4,       // G2
  treble: 4 * 7 + 2,     // E4
  treble_8vb: 3 * 7 + 2, // E3 sounding (written E4)
}

const NATURAL_SEMITONES = [0, 2, 4, 5, 7, 9, 11] as const

export function clampPitchPipeMidi(midi: number): number {
  return Math.max(PITCH_PIPE_MIN_MIDI, Math.min(PITCH_PIPE_MAX_MIDI, Math.round(midi)))
}

export function spellPitch(midi: number): PitchSpelling {
  const rounded = Math.round(midi)
  const pc = ((rounded % 12) + 12) % 12
  const octave = Math.floor(rounded / 12) - 1
  const entry = CHROMATIC[pc]!
  return {
    midi: rounded,
    letter: entry.letter,
    accidental: entry.accidental,
    octave,
    label: entry.textName + String(octave),
    diatonicIndex: entry.diatonicIndex,
  }
}

export function defaultPitchPipeForVoice(voice: SingingVoice): { clef: ClefType, midi: number } {
  switch (voice) {
    case 'bass': return { clef: 'bass', midi: 48 }        // C3
    case 'tenor': return { clef: 'treble_8vb', midi: 55 } // G3 (written G4)
    case 'alto': return { clef: 'treble', midi: 60 }      // C4
    case 'soprano': return { clef: 'treble', midi: 67 }   // G4
  }
}

export function triadMidis(rootMidi: number, mode: PitchPipeMode): number[] {
  const root = clampPitchPipeMidi(rootMidi)
  if (mode === 'major') return [root, root + 4, root + 7]
  if (mode === 'minor') return [root, root + 3, root + 7]
  return [root]
}

export function staffPlacement(midi: number, clef: ClefType, isRoot = true): StaffNotePlacement {
  const spelled = spellPitch(midi)
  const step = spelled.octave * 7 + spelled.diatonicIndex - BOTTOM_LINE[clef]
  const ledgerSteps: number[] = []
  for (let line = -2; line >= step; line -= 2) ledgerSteps.push(line)
  for (let line = 10; line <= step; line += 2) ledgerSteps.push(line)
  return {
    midi: spelled.midi,
    label: spelled.label,
    step,
    accidental: spelled.accidental,
    ledgerSteps,
    isRoot,
  }
}

export function staffPlacements(rootMidi: number, clef: ClefType, mode: PitchPipeMode): StaffNotePlacement[] {
  return triadMidis(rootMidi, mode).map((midi, i) => staffPlacement(midi, clef, i === 0))
}

export function midiFromStaffStep(step: number, clef: ClefType): number {
  const pos = BOTTOM_LINE[clef] + Math.round(step)
  const octave = Math.floor(pos / 7)
  const diatonicIdx = ((pos % 7) + 7) % 7
  const midi = (octave + 1) * 12 + NATURAL_SEMITONES[diatonicIdx]!
  return clampPitchPipeMidi(midi)
}

export function keyboardOctaveForMidi(midi: number, currentOctave?: number): number {
  const clamped = clampPitchPipeMidi(midi)
  if (currentOctave !== undefined) {
    const low = (currentOctave + 1) * 12
    const high = low + 12 // inclusive top C
    if (clamped >= low && clamped <= high) return currentOctave
  }
  const oct = Math.floor(clamped / 12) - 1
  return Math.max(PITCH_PIPE_MIN_OCTAVE, Math.min(PITCH_PIPE_MAX_OCTAVE, oct))
}

export interface KeyboardKey {
  midi: number
  label: string
  shortLabel: string
  black: boolean
  whiteIndex: number // 0..7 for white keys; left white neighbor index (0,1,3,4,5) for black keys
}

export function keyboardKeysForOctave(octave: number): KeyboardKey[] {
  const clampedOct = Math.max(PITCH_PIPE_MIN_OCTAVE, Math.min(PITCH_PIPE_MAX_OCTAVE, octave))
  const baseMidi = (clampedOct + 1) * 12
  const whiteOffsets = [0, 2, 4, 5, 7, 9, 11, 12]
  const blackDefs: ReadonlyArray<{ offset: number, whiteIndex: number, shortLabel: string }> = [
    { offset: 1, whiteIndex: 0, shortLabel: 'C♯' },
    { offset: 3, whiteIndex: 1, shortLabel: 'E♭' },
    { offset: 6, whiteIndex: 3, shortLabel: 'F♯' },
    { offset: 8, whiteIndex: 4, shortLabel: 'A♭' },
    { offset: 10, whiteIndex: 5, shortLabel: 'B' },
  ]
  const whiteLabels = ['C', 'D', 'E', 'F', 'G', 'A', 'H', 'C']
  const keys: KeyboardKey[] = []
  whiteOffsets.forEach((offset, i) => {
    const midi = baseMidi + offset
    const spelled = spellPitch(midi)
    keys.push({
      midi,
      label: spelled.label,
      shortLabel: i === 0 || i === 7 ? spelled.label : whiteLabels[i]!,
      black: false,
      whiteIndex: i,
    })
  })
  for (const b of blackDefs) {
    const midi = baseMidi + b.offset
    const spelled = spellPitch(midi)
    keys.push({
      midi,
      label: spelled.label,
      shortLabel: b.shortLabel,
      black: true,
      whiteIndex: b.whiteIndex,
    })
  }
  return keys
}

export function evaluatePitchMatch(sungMidiFloat: number, targetMidi: number): PitchMatchFeedback {
  const cents = Math.round((sungMidiFloat - targetMidi) * 100)
  const sungNote = spellPitch(Math.round(sungMidiFloat)).label
  if (Math.abs(cents) <= 35) {
    return { status: 'hit', label: 'Getroffen', sungNote, cents }
  }
  if (cents < 0) {
    return { status: 'low', label: 'Etwas höher ↑', sungNote, cents }
  }
  return { status: 'high', label: 'Etwas tiefer ↓', sungNote, cents }
}
