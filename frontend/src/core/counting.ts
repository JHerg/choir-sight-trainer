export type CountMode = 'off' | 'quarter' | 'eighth'
export type VoltaNumber = 1 | 2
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
  start: number
  beats: number
  entries: { beat: number, id: string }[]
  staff: number
}
export interface Pulse { beat: number, label: string, accent: boolean }

export function activeCounts(mode: CountMode, fade: boolean, run: number) {
  return fade && run > 1 ? 'off' : mode
}

export function countGrid(bars: Pick<Bar,'start'|'beats'|'pauses'|'writtenBeats'>[], mode: CountMode) {
  const pulses: Pulse[] = []
  if (mode === 'off') return pulses
  for (const bar of bars) {
    for (let b = 0; b < (bar.writtenBeats??bar.beats) - 1e-6; b += mode === 'eighth' ? 0.5 : 1) {
      const delay=bar.pauses?.reduce((sum,h)=>sum+(h.at<=b+1e-7?h.extra:0),0)??0
      pulses.push({ beat:bar.start + b + delay, label:Number.isInteger(b) ? String(b+1) : '+', accent:b===0 })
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
