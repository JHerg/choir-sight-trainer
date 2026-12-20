import type { SingingVoice } from './pitchSmoothing'
import type { ClefType } from './types'

const clefs: Record<SingingVoice, ClefType> = {
  bass: 'bass',
  tenor: 'treble_8vb',
  alto: 'treble',
  soprano: 'treble',
}

// Diatonic steps from C0. The tenor's written E4 sounds as E3.
const bottomLine: Record<ClefType, number> = {
  bass: 2 * 7 + 4,       // G2
  treble: 4 * 7 + 2,     // E4
  treble_8vb: 3 * 7 + 2, // E3
}

export function staffPosition(note: string, voice: SingingVoice) {
  const clef = clefs[voice]
  const ledgerSteps: number[] = []
  const match = /^([CDEFGAH])(♯?)(\d)$/.exec(note)
  if (!match) return { clef, step: null, sharp: false, ledgerSteps }

  const [, letter, accidental, octave] = match
  const step = Number(octave) * 7 + 'CDEFGAH'.indexOf(letter!) - bottomLine[clef]

  // Only even steps are lines. Spaces immediately outside the staff need none.
  for (let line = -2; line >= step; line -= 2) ledgerSteps.push(line)
  for (let line = 10; line <= step; line += 2) ledgerSteps.push(line)
  return { clef, step, sharp: accidental === '♯', ledgerSteps }
}
