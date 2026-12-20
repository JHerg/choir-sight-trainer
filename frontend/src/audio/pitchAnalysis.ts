import { PitchDetector } from 'pitchy'
import { minimumVolume, type Reading } from '../core/pitchSmoothing'
import type { SingerProfile } from '../core/types'

export type BufferSize = SingerProfile['workletBufferSize']
export type ProcessorConfig = { sampleRate: number, size: BufferSize }
export type ProcessorEvent = { type: 'pitch', reading: Reading } | { type: 'clap', audioTime: number }

function rms(samples: Float32Array) {
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i]! ** 2
  return Math.sqrt(sum / samples.length)
}

export class PitchAnalysis {
  private readonly detector
  private readonly ring: Float32Array
  private readonly samples: Float32Array
  private readonly rate: number
  private readonly hop: number
  private cursor = 0
  private remaining: number

  constructor(rate: number, size: BufferSize) {
    this.rate = rate
    this.ring = new Float32Array(size)
    this.samples = new Float32Array(size)
    this.detector = PitchDetector.forFloat32Array(size)
    this.hop = Math.round(rate * 0.012)
    this.remaining = size
  }

  process(block: Float32Array, start: number): Reading | null {
    let reading: Reading | null = null
    for (let i = 0; i < block.length; i++) {
      this.ring[this.cursor] = block[i]!
      this.cursor = (this.cursor + 1) % this.ring.length
      if (--this.remaining > 0) continue
      this.remaining = this.hop
      // The write cursor now points to the oldest sample.
      this.samples.set(this.ring.subarray(this.cursor))
      this.samples.set(this.ring.subarray(0, this.cursor), this.ring.length - this.cursor)
      const rmsVolume = rms(this.samples)
      const [frequencyHz, clarity] = rmsVolume >= minimumVolume
        ? this.detector.findPitch(this.samples, this.rate) : [0, 0]
      reading = { audioTime: start + (i + 1) / this.rate, frequencyHz, clarity, rmsVolume }
    }
    return reading
  }
}

export class ClapDetector {
  private floor = 0
  private nextAllowed = 0

  detect(block: Float32Array, time: number) {
    const level = rms(block)
    const attack = level > Math.max(0.018, this.floor * 4)
    this.floor += 0.05 * (level - this.floor)
    if (!attack || time < this.nextAllowed) return false
    this.nextAllowed = time + 0.16
    return true
  }
}
