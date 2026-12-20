import type { Attack } from './scoringEngine'

// Only level and pitch observations are kept. Ta needs no stable fundamental.
export class VocalTake {
  readonly attacks: Attack[] = []
  private current?: Attack
  private since?: number
  private changed?: number
  private readonly legato: boolean
  private peak = 0
  private noise = .001

  constructor(legato: boolean) { this.legato = legato }

  push(time: number, volume: number, midi: number | null, nearTransition = true, pitchTime = time) {
    if (time < -.4) {
      this.noise += .03 * (Math.min(volume,.015) - this.noise)
      return
    }
    const threshold = Math.max(.004,this.noise*3,this.peak*.12)
    // The pitch filter has already checked clarity, range and minimum level.
    // Retain quiet voiced frames even immediately after a much louder vowel.
    const voiced = this.legato && midi !== null
    if (volume < threshold && !voiced) {
      this.since = undefined
      if (this.current && time-this.current.end > .03) {
        this.current = undefined
        this.peak = 0
        this.changed = undefined
      }
      return
    }
    // A residual pitch in the long analysis buffer must not extend the release.
    const observed = volume < threshold ? pitchTime : time
    this.since ??= observed
    if (!this.current) {
      if (!voiced && time-this.since < .024) return
      this.current = {start:this.since,end:time,pitch:[]}
      this.attacks.push(this.current)
    }
    this.peak = Math.max(volume,this.peak*.98)
    const sound = this.current
    sound.end = Math.max(sound.end,observed+.01)
    if (!this.legato || midi === null) return
    const previous = sound.pitch.at(-5)
    sound.pitch.push({time:pitchTime,midi})
    if (!nearTransition || !previous || pitchTime-sound.start < .13) {
      this.changed = undefined
      return
    }
    if (Math.abs(midi-previous.midi)<.72) {
      this.changed = undefined
      return
    }
    this.changed ??= pitchTime
    if (pitchTime-this.changed >= .033) {
      sound.end = this.changed
      this.current = {start:this.changed,end:time+.01,pitch:sound.pitch.splice(sound.pitch.findIndex(p=>p.time>=this.changed!))}
      this.attacks.push(this.current)
      this.changed = undefined
    }
  }
}
