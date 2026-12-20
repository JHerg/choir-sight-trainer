import { describe, expect, it } from 'vitest'
import { PitchSmoother, noteName, singerProfile } from '../src/core/pitchSmoothing'

function reading(frequencyHz: number, clarity = 0.98, rmsVolume = 0.1) {
  return { audioTime: 1.25, frequencyHz, clarity, rmsVolume }
}

describe('Stimmlagen und Tonhöhe', () => {
  it.each([
    ['bass', 70, 380, 4096],
    ['tenor', 115, 480, 2048],
    ['alto', 160, 740, 2048],
    ['soprano', 240, 1150, 2048],
  ] as const)('%s hält die Profilgrenzen ein', (role, min, max, size) => {
    const profile = singerProfile(role)
    expect(profile).toEqual({ voiceRole: role, minFreqHz: min, maxFreqHz: max,
      workletBufferSize: size, calibratedLatencyMs: 60 })
    const filter = new PitchSmoother(profile)
    for (const hz of [min, max]) {
      for (let i = 0; i < 5; i++) filter.push(reading(hz))
      expect(filter.push(reading(hz, 0.88))?.frequencyHz).toBe(hz)
    }
    for (const hz of [min - 1, max + 1, NaN, Infinity]) expect(filter.push(reading(hz))).toBeNull()
  })

  it.each([
    ['bass', 98, 'G2'], ['bass', 130.81, 'C3'],
    ['soprano', 523.25, 'C5'], ['soprano', 784, 'G5'],
  ] as const)('%s hält %s Hz (%s) über drei Sekunden', (role, hz, note) => {
    const filter = new PitchSmoother(singerProfile(role))
    for (let i = 0; i < 250; i++) {
      const octaveError = i % 23 === 10
      const input = octaveError ? hz * (role === 'bass' ? 2 : 0.5) : hz + Math.sin(i) * 0.3
      const frame = filter.push({ ...reading(input), audioTime: i * 0.012 })
      if (i < 2) continue
      expect(frame?.audioTime).toBe(i * 0.012)
      expect(noteName(frame!.midiFloat)).toBe(note)
    }
  })

  it('ignoriert zwei Bass-Ausreißer, übernimmt danach einen echten Oktavwechsel', () => {
    const filter = new PitchSmoother(singerProfile('bass'))
    const frames = [98, 98, 98, 196, 196, 196].map(hz => filter.push(reading(hz))?.frequencyHz)
    expect(frames).toEqual([undefined, undefined, 98, 98, 98, 196])
  })

  it('verwirft leise und unsichere Frames und startet nach Stille ohne alte Werte', () => {
    const filter = new PitchSmoother(singerProfile('bass', 81))
    for (let i = 0; i < 5; i++) filter.push(reading(98))
    expect(filter.push(reading(98, 1, 0))).toBeNull()
    expect(filter.push(reading(98, 0.879))).toBeNull()
    expect(filter.push(reading(98, NaN))).toBeNull()
    expect(filter.push(reading(98, 1, NaN))).toBeNull()
    expect(filter.push(reading(131))).toBeNull()
    expect(filter.push(reading(131))).toBeNull()
    expect(filter.push(reading(131))?.frequencyHz).toBe(131)
    expect(singerProfile('bass', 81).calibratedLatencyMs).toBe(81)
    expect(noteName(70)).toBe('A♯4')
    expect(noteName(71)).toBe('H4')
  })
})
