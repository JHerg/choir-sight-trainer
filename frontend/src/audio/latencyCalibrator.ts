import { calibrationSeconds, clickTimes, estimateLatency } from '../core/calibration'

export class LatencyCalibrator {
  private readonly clicks: ReturnType<typeof clickTimes>
  private readonly onsets: number[] = []
  private readonly end: number

  constructor(context: AudioContext) {
    const start = context.currentTime
    this.clicks = clickTimes(start)
    this.end = start + calibrationSeconds
    for (const time of this.clicks) {
      const tone = context.createOscillator()
      const envelope = context.createGain()
      tone.frequency.value = 1200
      envelope.gain.setValueAtTime(0, time)
      envelope.gain.linearRampToValueAtTime(0.16, time + 0.002)
      envelope.gain.exponentialRampToValueAtTime(0.0001, time + 0.045)
      tone.connect(envelope).connect(context.destination)
      tone.start(time)
      tone.stop(time + 0.05)
    }
  }

  clap(time: number) {
    if (time < this.end) this.onsets.push(time)
  }

  progress(time: number) {
    if (time >= this.end) return { done: true, offset: estimateLatency(this.clicks, this.onsets) } as const
    return { done: false, beat: this.clicks.filter(t => t <= time).length } as const
  }
}
