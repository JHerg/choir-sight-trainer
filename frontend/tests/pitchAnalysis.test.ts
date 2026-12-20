import { expect, it } from 'vitest'
import { PitchAnalysis, ClapDetector } from '../src/audio/pitchAnalysis'
import { noteName, PitchSmoother, singerProfile } from '../src/core/pitchSmoothing'

it.each([
  ['bass', 98, 'G2', 44100], ['bass', 130.81, 'C3', 96000],
  ['soprano', 523.25, 'C5', 44100], ['soprano', 784, 'G5', 88200],
] as const)('analysiert %s %s Hz (%s) mit %i Samples/s und überlappenden Fenstern', (voice, hz, name, rate) => {
  const profile = singerProfile(voice)
  const analysis = new PitchAnalysis(rate, profile.workletBufferSize)
  const filter = new PitchSmoother(profile)
  const block = new Float32Array(128)
  let lastTime = 0
  let count = 0
  for (let n = 0; n < rate * 3.2; n += block.length) {
    for (let i = 0; i < block.length; i++) {
      const phase = 2 * Math.PI * hz * (n + i) / rate
      block[i] = n >= rate * 3 ? 0 : 0.17 * Math.sin(phase) + 0.07 * Math.sin(phase * 2)
    }
    const reading = analysis.process(block, 7 + n / rate)
    if (!reading) continue
    if (lastTime) {
      expect(reading.audioTime - lastTime).toBeGreaterThanOrEqual(0.01)
      expect(reading.audioTime - lastTime).toBeLessThanOrEqual(0.015)
    } else {
      expect(reading.audioTime).toBeCloseTo(7 + profile.workletBufferSize / rate, 5)
    }
    lastTime = reading.audioTime
    const frame = filter.push(reading)
    if (count++ >= 2 && lastTime < 10) expect(noteName(frame!.midiFloat)).toBe(name)
    if (lastTime > 10.1) expect(frame).toBeNull()
  }
  expect(count).toBeGreaterThan(240)
})

it('erkennt vier kurze Klatscher ohne Doppelzählung bei Nachhall', () => {
  const detector = new ClapDetector()
  const onsets: number[] = []
  for (let i = 0; i < 800; i++) {
    const sample = i % 200
    const amplitude = sample === 80 ? 0.33 : sample === 90 ? 0.15 : 0.002
    if (detector.detect(new Float32Array(128).fill(amplitude), i / 400)) onsets.push(i / 400)
  }
  expect(onsets).toEqual([0.2, 0.7, 1.2, 1.7])
})
