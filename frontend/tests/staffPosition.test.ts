import { describe, expect, it } from 'vitest'
import { noteName } from '../src/core/pitchSmoothing'
import { staffPosition } from '../src/core/staffPosition'

describe('Mini-Notensystem im Stimm-Check', () => {
  // 0 is the bottom line, 8 the top line. Odd steps are spaces.
  it.each([
    ['bass', 43, 'G2', 'bass', 0, []],
    ['bass', 46, 'A♯2', 'bass', 1, []],
    ['bass', 47, 'H2', 'bass', 2, []],
    ['bass', 48, 'C3', 'bass', 3, []],
    ['bass', 53, 'F3', 'bass', 6, []],
    ['bass', 57, 'A3', 'bass', 8, []],
    ['bass', 60, 'C4', 'bass', 10, [10]],
    ['bass', 66, 'F♯4', 'bass', 13, [10, 12]],
    ['bass', 37, 'C♯2', 'bass', -4, [-2, -4]],
    ['alto', 52, 'E3', 'treble', -7, [-2, -4, -6]],
    ['alto', 61, 'C♯4', 'treble', -2, [-2]],
    ['alto', 62, 'D4', 'treble', -1, []],
    ['alto', 64, 'E4', 'treble', 0, []],
    ['soprano', 72, 'C5', 'treble', 5, []],
    ['soprano', 77, 'F5', 'treble', 8, []],
    ['soprano', 79, 'G5', 'treble', 9, []],
    ['soprano', 81, 'A5', 'treble', 10, [10]],
    ['soprano', 85, 'C♯6', 'treble', 12, [10, 12]],
    ['tenor', 48, 'C3', 'treble_8vb', -2, [-2]],
    ['tenor', 52, 'E3', 'treble_8vb', 0, []],
    ['tenor', 55, 'G3', 'treble_8vb', 2, []],
    ['tenor', 60, 'C4', 'treble_8vb', 5, []],
  ] as const)('%s · MIDI %i · %s', (voice, midi, name, clef, step, ledgerSteps) => {
    const note = noteName(midi)
    expect(note).toBe(name)
    expect(staffPosition(note, voice)).toEqual({ clef, step, sharp: name.includes('♯'), ledgerSteps })
  })

  it('setzt das Kreuz ohne Verschiebung des Notenkopfs', () => {
    const natural = staffPosition('A2', 'bass')
    expect(staffPosition('A♯2', 'bass')).toEqual({ ...natural, sharp: true })
  })

  it('lässt bei Stille nur den zum Profil passenden Schlüssel stehen', () => {
    expect(staffPosition('', 'tenor')).toEqual({
      clef: 'treble_8vb', step: null, sharp: false, ledgerSteps: [],
    })
  })
})
