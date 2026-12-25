import type { TargetNote, TrainingSessionConfig } from './types'

export type HintMode = TrainingSessionConfig['degreeHintMode']

export function hintForRun(mode: HintMode, run: number) {
  return mode === 'auto_fade_hints' ? (run === 1 ? 'numbers_1_7' : 'off') : mode
}

export class WaitCursor {
  index = 0
  private since?: number
  private previous = -Infinity
  private readonly pitches: (number | null)[]

  constructor(pitches: (number | null)[]) {
    this.pitches = pitches
    this.skipRests()
  }

  private skipRests() {
    while (this.pitches[this.index] === null) this.index++
  }

  get done() { return this.index >= this.pitches.length }

  push(audioTime: number, midi: number | null) {
    const target = this.pitches[this.index]
    if (target == null) return
    // A missing series of worklet frames (e.g. standby) cannot count as held pitch.
    if (audioTime - this.previous > 0.08 || audioTime < this.previous) this.since = undefined
    this.previous = audioTime
    if (midi === null || !(Math.abs(midi - target) <= 0.35)) {
      this.since = undefined
      return
    }
    this.since ??= audioTime
    if (audioTime - this.since + 1e-9 >= 0.3) {
      this.since = undefined
      this.index++
      this.skipRests()
    }
  }
}

// The piano queue and the animation frame use the same absolute note boundaries.
export class ScoreClock {
  private next = 0
  private readonly events
  private readonly end: number

  constructor(notes: TargetNote[], bpm: number, origin: number) {
    this.events = notes.map(n => ({
      time: origin + n.beatStart * 60 / bpm,
      duration: n.durationBeats * 60 / bpm,
      midi: n.midi,
      ...(('segments' in n && n.segments) || ('slurred' in n && n.slurred) ? {tied:true} : {}),
    }))
    const last = this.events.at(-1)!
    this.end = last.time + last.duration
  }

  due(now: number) {
    const result = []
    while (this.next < this.events.length) {
      const event = this.events[this.next]!
      if (event.time > now + 0.1) break
      if (event.midi !== null && event.time >= now) result.push({ ...event, midi: event.midi })
      this.next++
    }
    return result
  }

  indexAt(now: number) {
    if (now >= this.end) return this.events.length
    let low = 0, high = this.events.length
    while (low < high) {
      const mid = Math.floor((high + low) / 2)
      if (this.events[mid]!.time <= now) low = mid + 1
      else high = mid
    }
    return Math.max(0, low - 1)
  }
}
