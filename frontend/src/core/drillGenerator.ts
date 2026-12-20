import { Note } from 'tonal'
import { cadence, type MajorKey } from './theoryHelpers'
import type { SingingVoice } from './pitchSmoothing'

export interface PracticeOptions {
  mode: 'warmup' | 'ensemble' | 'metronome'
  voice: SingingVoice
  key: MajorKey
  bpm: number
  prelude: boolean
  click: boolean
}

export interface PracticeBeat {
  piano: number[]
  length: number
  bass: number | null
  pad: number[]
  click: boolean
  pitch: number | null
  root?: number
  reference?: boolean
}

export interface PracticePlan {
  beats: PracticeBeat[]
  bpm: number
  leadBeats: number
}

const lowRoot = { bass: 41, tenor: 47, alto: 53, soprano: 60 }

export function createPractice(options: PracticeOptions): PracticePlan {
  const { mode, voice, key, bpm } = options
  // Four-BPM steps keep two minutes divisible into complete eight-beat phrases.
  if (bpm < 60 || bpm > 120 || bpm % 4 !== 0) throw new RangeError('Ungültiges Tempo')
  const chords = cadence(key)
  const low = lowRoot[voice]
  const tonic = low + (Note.chroma(key) - low % 12 + 12) % 12
  const leadBeats = mode === 'warmup' ? (options.prelude ? 8 : 4) : 0
  const count = bpm * 2
  const beats: PracticeBeat[] = []
  for (let i = -leadBeats; i < count; i++) {
    const beat: PracticeBeat = {
      piano: [], length: 1, bass: null, pad: [], pitch: null,
      click: mode === 'metronome' || options.click,
    }
    if (i < 0) {
      beat.root = tonic
      if (i < -4) beat.piano = chords[i + 8]!
      if (i === -4) {
        beat.piano = [tonic]
        beat.length = 2
      }
      if (i === -4 || i === -3) {
        beat.reference = true
        beat.pitch = tonic
      }
    } else if (mode === 'warmup') {
      // Beats 7 and 8 prepare the next downbeat. Leave the final pair at rest.
      const pos = i % 8
      const prepareNext = pos >= 6 && i < count - 2
      const phrase = Math.floor(i / 8) + (prepareNext ? 1 : 0)
      const distance = Math.min(phrase, count / 8 - 1 - phrase) % 10
      const root = tonic + Math.min(distance, 10 - distance)
      beat.root = root
      const interval = [0, 4, 7, 4, 0, 0][pos]
      if (prepareNext && pos === 6) {
        beat.reference = true
        beat.pitch = root
        beat.piano = [root]
      } else if (interval !== undefined) {
        beat.pitch = root + interval
        if (pos !== 5) beat.piano = [beat.pitch]
        if (pos === 4) beat.length = 2
        if (pos === 0 || pos === 4) beat.bass = 36 + root % 12
        if (pos === 0) {
          const padRoot = 48 + root % 12
          beat.pad = [padRoot, padRoot + 4, padRoot + 7]
        }
      }
    } else if (mode === 'ensemble') {
      const bar = Math.floor(i / 4) % 4
      const chord = chords[bar]!
      beat.piano = [chord[[0, 1, 2, 1][i % 4]!]!]
      if (i % 4 === 0) {
        beat.bass = 36 + (tonic + [0, 5, 7, 0][bar]!) % 12
        beat.pad = chord
      }
    }
    beats.push(beat)
  }
  return { beats, bpm, leadBeats }
}
