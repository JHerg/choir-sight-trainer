import { Chord, Key, Note } from 'tonal'

export const majorKeys = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'] as const
export type MajorKey = typeof majorKeys[number]

export function cadence(key: MajorKey) {
  const { triads } = Key.majorKey(key)
  const tonic = 55 + (Note.chroma(key) + 5) % 12
  const floor = tonic - 2
  // Keep the tonic in root position and invert IV and V around it.
  return [0, 3, 4, 0].map(degree =>
    Chord.get(triads[degree]!).notes.map(note =>
      floor + (Note.chroma(note) - floor % 12 + 12) % 12
    ).sort((a, b) => a - b)
  )
}
