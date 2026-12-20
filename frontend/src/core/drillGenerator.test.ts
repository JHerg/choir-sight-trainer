import { describe, expect, it } from 'vitest'
import { createPractice } from './drillGenerator'

describe('Grundton vor jeder Einsingstufe', () => {
  it.each([
    { voice: 'bass', first: 43 }, // G2 bis C3
    { voice: 'soprano', first: 67 }, // G4 bis C5, Dreiklang bis G5
  ] as const)('kündigt jede Stufe auf- und abwärts am Klavier an ($voice)', ({ voice, first }) => {
    for (const prelude of [true, false]) {
      for (let bpm = 60; bpm <= 120; bpm += 4) {
        const { beats, leadBeats } = createPractice({
          mode: 'warmup', key: 'G', bpm, voice, prelude, click: prelude,
        })
        expect(leadBeats).toBe(prelude ? 8 : 4)
        expect(beats.length - leadBeats).toBe(2 * bpm)
        expect(beats.filter(b => b.reference && b.piano.length)).toHaveLength(bpm / 4)
        const roots: number[] = []
        for (let start = leadBeats; start < beats.length; start += 8) {
          const root = beats[start]!.piano[0]!
          roots.push(root)
          const duration = start === leadBeats ? 2 : 1
          const cue = start - 2 * duration
          expect(beats[cue]).toMatchObject({
            piano: [root], pitch: root, length: duration, bass: null, pad: [], reference: true,
          })
          expect(beats.slice(cue, start + 6).every(b => b.root === root)).toBe(true)
          for (let i = cue + duration; i < start; i++) {
            expect(beats[i]).toMatchObject({ piano: [], bass: null, pad: [], pitch: null })
          }
          expect(beats.slice(start, start + 5).map(b => b.piano))
            .toEqual([[root], [root + 4], [root + 7], [root + 4], [root]])
        }
        expect(roots[0]).toBe(first)
        expect(Math.max(...roots)).toBe(first + 5)
        expect(roots.at(-1)).toBe(first)
        expect(beats.slice(-2).every(b => b.pitch === null && !b.piano.length)).toBe(true)
      }
    }
  })
})
