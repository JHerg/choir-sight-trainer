export type CountMode = 'off' | 'quarter' | 'eighth'
export type VoltaNumber = 1 | 2
export interface TimeSignature {
  beats: number
  beatType: number
}
export interface BarEnding {
  number: VoltaNumber
  start?: boolean
  stop?: boolean
  discontinue?: boolean
}
export interface Bar {
  forward?:boolean
  backward?:boolean
  ending?:BarEnding
  complexEnding?:boolean
  pauses?:{at:number,extra:number}[]
  writtenBeats?:number
  time?:TimeSignature
  start: number
  beats: number
  entries: { beat: number, id: string }[]
  staff: number
}
export interface Pulse { beat: number, label: string, accent: boolean }

export function activeCounts(mode: CountMode, fade: boolean, run: number) {
  return fade && run > 1 ? 'off' : mode
}

export function hasCompoundSixEight(bars: readonly Pick<Bar, 'time'>[]): boolean {
  return bars.some(bar => bar.time?.beats === 6 && bar.time?.beatType === 8)
}

export function countGrid(bars: Pick<Bar,'start'|'beats'|'pauses'|'writtenBeats'|'time'>[], mode: CountMode) {
  const pulses: Pulse[] = []
  if (mode === 'off') return pulses
  for (const bar of bars) {
    const limit = bar.writtenBeats ?? bar.beats
    if (!(limit > 1e-6)) continue
    const num = bar.time?.beats ?? 4
    const den = bar.time?.beatType ?? 4
    const compoundEighth = den === 8 && num >= 3 && num % 3 === 0
    const isEighthDen = den === 8
    const isHalfDen = den === 2

    let step: number
    let labelAt: (idx: number) => string
    if (compoundEighth) {
      if (mode === 'quarter') {
        step = 1.5
        labelAt = idx => String(idx + 1)
      } else {
        step = 0.5
        labelAt = idx => String(idx + 1)
      }
    } else if (isEighthDen) {
      step = 0.5
      labelAt = idx => String(idx + 1)
    } else if (isHalfDen) {
      if (mode === 'quarter') {
        step = 2
        labelAt = idx => String(idx + 1)
      } else {
        step = 1
        labelAt = idx => (idx % 2 === 0 ? String(idx / 2 + 1) : '+')
      }
    } else {
      if (mode === 'quarter') {
        step = 1
        labelAt = idx => String(idx + 1)
      } else {
        step = 0.5
        labelAt = idx => (idx % 2 === 0 ? String(idx / 2 + 1) : '+')
      }
    }

    for (let idx = 0; ; idx++) {
      const b = idx * step
      if (b >= limit - 1e-6) break
      const delay = bar.pauses?.reduce((sum, h) => sum + (h.at <= b + 1e-7 ? h.extra : 0), 0) ?? 0
      pulses.push({ beat: bar.start + b + delay, label: labelAt(idx), accent: idx === 0 })
    }
  }
  return pulses
}

export class ClickClock {
  private next = 0
  private readonly events

  constructor(grid: Pulse[], bpm: number, origin: number) {
    this.events = grid.map(p => ({ ...p, time:origin + p.beat * 60 / bpm }))
  }

  due(now: number) {
    const result = []
    while (this.next < this.events.length && this.events[this.next]!.time <= now + 0.1) {
      const event = this.events[this.next++]!
      if (event.time >= now) result.push(event)
    }
    return result
  }
}
