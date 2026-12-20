import type { PracticePlan } from '../core/drillGenerator'
import { PracticeClock } from '../core/practiceClock'
import { MultiTrackMixer } from './multiTrackMixer'

interface PlaybackEvents {
  onBeat: (index: number) => void
  onEnd: () => void
  onError: () => void
}

export class PracticePlayer {
  private context?: AudioContext
  private mixer?: MultiTrackMixer
  private timer?: number
  private disposed = false
  private readonly events: PlaybackEvents

  constructor(events: PlaybackEvents) {
    this.events = events
  }

  // Enter synchronously from a user gesture. The voice check is off during playback.
  async start(plan: PracticePlan, subdivision = false) {
    try {
      const context = new AudioContext({ latencyHint: 'interactive' })
      this.context = context
      const unlocked = context.resume()
      const mixer = new MultiTrackMixer(context, !plan.beats.some(b => b.piano.length))
      this.mixer = mixer
      await Promise.all([unlocked, mixer.ready])
      if (this.disposed) return
      document.addEventListener('visibilitychange', this.resume)
      window.addEventListener('pageshow', this.resume)
      context.onstatechange = this.resume
      const clock = new PracticeClock(plan, context.currentTime + 0.08)
      let last = -2
      const poll = () => {
        if (this.disposed) return
        try {
          const now = context.currentTime
          const index = clock.indexAt(now)
          if (index >= plan.beats.length) {
            this.stop()
            this.events.onEnd()
            return
          }
          for (const event of clock.due(now)) {
            mixer.schedule(event.beat, event.time, 60 / plan.bpm, event.index)
            if (subdivision && event.beat.click) mixer.tick(event.time + 30 / plan.bpm, false, true)
          }
          if (last !== index) {
            last = index
            this.events.onBeat(index)
          }
          // The timer only refills the 100 ms queue. Web Audio plays at absolute times.
          if (!this.disposed) this.timer = window.setTimeout(poll, 20)
        } catch {
          this.fail()
        }
      }
      poll()
    } catch {
      this.fail()
    }
  }

  private resume = () => {
    const context = this.context
    if (this.disposed || !context || document.hidden || context.state === 'running') return
    void context.resume().catch(() => this.fail())
  }

  private fail() {
    if (this.disposed) return
    this.stop()
    this.events.onError()
  }

  stop() {
    if (this.disposed) return
    this.disposed = true
    window.clearTimeout(this.timer)
    document.removeEventListener('visibilitychange', this.resume)
    window.removeEventListener('pageshow', this.resume)
    this.mixer?.dispose()
    if (this.context) {
      this.context.onstatechange = null
      void this.context.close().catch(() => {})
    }
  }
}
