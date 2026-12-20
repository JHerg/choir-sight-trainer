import { expect, it } from 'vitest'
import { clickTimes, estimateLatency } from '../src/core/calibration'

const clicks = clickTimes(12)
it('plant vier Klicks innerhalb von drei Sekunden ab Audiostart', () => {
  expect(clicks).toHaveLength(4)
  expect(clicks[0]).toBeGreaterThan(12)
  expect(clicks[3]).toBeLessThan(14.6)
})

it('bestimmt den Median trotz Störgeräuschen und einem fehlenden Klatscher', () => {
  expect(estimateLatency(clicks, clicks.map(t => t + 0.084))).toBe(84)
  expect(estimateLatency(clicks, [11, clicks[0] + 0.08, clicks[1] + 0.085,
    clicks[2] + 0.3, clicks[3] + 0.09, 18])).toBe(85)
  expect(estimateLatency(clicks, [clicks[0] + 0.04, clicks[2] + 0.042, clicks[3] + 0.045])).toBe(42)
})

it('verlangt mindestens drei übereinstimmende, getrennte Einsätze', () => {
  expect(estimateLatency(clicks, [])).toBeNull()
  expect(estimateLatency(clicks, [clicks[0], clicks[0] + 0.01, clicks[1]])).toBeNull()
  expect(estimateLatency(clicks, [clicks[0], clicks[1] + 0.2, clicks[2] + 0.35])).toBeNull()
})
