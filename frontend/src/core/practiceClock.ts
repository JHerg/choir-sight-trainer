import type { PracticeBeat, PracticePlan } from './drillGenerator'

export class PracticeClock {
  private next = 0
  private readonly plan: PracticePlan
  private readonly start: number

  constructor(plan: PracticePlan, start: number) {
    this.plan = plan
    this.start = start
  }

  indexAt(now: number) {
    return Math.max(-1, Math.floor((now - this.start) * this.plan.bpm / 60))
  }

  due(now: number) {
    const events: { time: number, beat: PracticeBeat, index: number }[] = []
    while (this.next < this.plan.beats.length) {
      // Each time is derived from the same origin, even after a stalled UI.
      const time = this.start + this.next * 60 / this.plan.bpm
      if (time > now + 0.1) break
      const index = this.next++
      if (time >= now) events.push({ time, beat: this.plan.beats[index]!, index })
    }
    return events
  }
}
