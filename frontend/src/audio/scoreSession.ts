import type { TargetNote } from '../core/types'
import { ScoreClock, WaitCursor } from '../core/reading'
import { noteName, pitchDelaySeconds, singerProfile, type SingingVoice } from '../core/pitchSmoothing'
import { AudioEngine } from './audioEngine'
import { loadPiano, MultiTrackMixer } from './multiTrackMixer'
import { ClickClock, countGrid, type Bar } from '../core/counting'
import { evaluate, type Assessment, type Report, type Strictness } from '../core/scoringEngine'
import { VocalTake } from '../core/vocalTake'

interface SessionOptions {
  notes: TargetNote[]
  bars: Bar[]
  assessment: Assessment | null
  strictness: Strictness
  latency: number
  piano: boolean
  click: boolean
  subdivision: boolean
  pulse: (number: number, total: number, lead: boolean) => void
  trace: (time: number, cents: number | null, boundary: boolean) => void
  voice: SingingVoice
  wait: boolean
  live: boolean
  bpm: number
  move: (index: number) => void
  sing: (note: string) => void
  finish: (error?: string, report?: Report) => void
}

export class ScoreSession {
  private microphone?: AudioEngine
  private context?: AudioContext
  private piano?: ReturnType<typeof loadPiano>
  private clicks?: MultiTrackMixer
  private stopped = false
  private timer?: number
  private frame?: number
  private readonly options: SessionOptions

  constructor(options: SessionOptions) { this.options = options }

  async start() {
    const { notes, wait, live, voice, bpm, move, sing } = this.options
    const { assessment, latency, bars, click, subdivision } = this.options
    const take = new VocalTake(assessment==='sing')
    let pitchDelay = 0
    let origin = Infinity
    let clock: ScoreClock | undefined
    const seconds = 60 / bpm
    const lead = assessment ? Math.ceil(bars[0]!.beats) : 0
    const pulses = countGrid([{start:-lead,beats:lead},...bars],'quarter')
    let pulse = -1, bar = 0
    let previousTarget = -1
    const cursor = wait ? new WaitCursor(notes.map(n => n.midi)) : undefined
    try {
      if (cursor || live || assessment) {
        const profile = singerProfile(voice)
        this.microphone = new AudioEngine(profile, {
          onClap: audioTime => {
            if (assessment !== 'clap' || !clock) return
            const start = audioTime-origin
            take.attacks.push({start,end:start,pitch:[]})
          },
          onReading: (pitch, reading, level) => {
            if (live) sing(pitch ? noteName(pitch.midiFloat) : '')
            cursor?.push(reading.audioTime, pitch?.midiFloat ?? null)
            if (!clock || !assessment || assessment==='clap') return
            const time = reading.audioTime-origin
            const adjusted = reading.audioTime-latency/1000
            const index = clock.indexAt(adjusted)
            const target = notes[index]
            const nearChange = index > 0 && !!target && adjusted-origin-target.beatStart*seconds < .17
            take.push(time,level,pitch?.midiFloat ?? null,nearChange,time-pitchDelay)
            if (assessment==='sing' && time>=-.4) {
              const cents = pitch && target?.midi != null ? (pitch.midiFloat-target.midi)*100 : null
              const sounding = adjusted >= origin ? index : -1
              this.options.trace(time,cents,sounding!==previousTarget)
              previousTarget = sounding
            }
          },
          onBeat() {}, onCalibration() {}, onError: message => this.end(message),
        })
        await this.microphone.start()
        if (this.stopped) return
        this.context = this.microphone.audioContext
        if (this.context && assessment==='sing') pitchDelay = pitchDelaySeconds(profile,this.context.sampleRate)
      } else {
        this.context = new AudioContext({latencyHint:'interactive'})
        await this.context.resume()
        if (this.stopped) return
        this.context.onstatechange = this.resume
        document.addEventListener('visibilitychange',this.resume)
        window.addEventListener('pageshow',this.resume)
      }
      const context = this.context!
      if (!cursor) {
        if (this.options.piano) {
          this.piano = loadPiano(context)
          await this.piano.ready
        }
        if (this.stopped) return
        origin = context.currentTime + 0.08 + lead*seconds
        const schedule = clock = new ScoreClock(notes,bpm,origin)
        const grid = subdivision ? countGrid([{start:-lead,beats:lead},...bars],'eighth') : pulses
        const ticks = new ClickClock(grid,bpm,origin)
        if (click) this.clicks = new MultiTrackMixer(context,true)
        const refill = () => {
          if (this.stopped) return
          try {
            for (const {midi,time,duration} of schedule.due(context.currentTime)) {
              this.piano?.start({note:midi,time,duration:duration * 0.92,velocity:76})
            }
            if (this.clicks) for (const tick of ticks.due(context.currentTime)) {
              this.clicks.tick(tick.time,tick.accent,tick.label==='+')
            }
            this.timer = window.setTimeout(refill,20)
          } catch { this.end('Das Klavier wurde unterbrochen. Bitte starte erneut.') }
        }
        refill()
      }
      let last = -1
      let previousFrame = context.currentTime
      const draw = () => {
        if (this.stopped) return
        const now = context.currentTime
        // Choose the closest display frame. Never anticipate a wait-mode hit or the audio end.
        const halfFrame = Math.min(0.01, (now - previousFrame) / 2)
        previousFrame = now
        if (cursor?.done) return this.end()
        if (clock) {
          // Keep the microphone open through the last release and the calibrated input delay.
          const tail = assessment ? latency/1000 + .28 : 0
          if (clock.indexAt(now-tail) >= notes.length) {
            const report = assessment ? evaluate(notes,take.attacks,bpm,latency,assessment,this.options.strictness) : undefined
            return this.end(undefined,report)
          }
          const beat = (now + halfFrame-origin)/seconds
          const previous = pulse
          while (pulse+1<pulses.length && pulses[pulse+1]!.beat<=beat) pulse++
          if (pulse!==previous) {
            while (bar+1<bars.length && bars[bar+1]!.start<=beat) bar++
            this.options.pulse(Number(pulses[pulse]!.label),beat<0 ? lead : Math.ceil(bars[bar]!.beats),beat<0)
          }
        }
        const index = cursor ? cursor.index : Math.min(notes.length - 1, clock!.indexAt(now + halfFrame))
        if (last !== index) move(last = index)
        this.frame = requestAnimationFrame(draw)
      }
      draw()
    } catch {
      this.end(this.microphone && !this.context
        ? 'Bitte erlaube den Mikrofonzugriff über HTTPS oder spiele im Takt ohne Live-Anzeige.'
        : 'Das Klavier konnte nicht starten. Bitte versuche es erneut.')
    }
  }

  private resume = () => {
    const ctx = this.context
    if (!ctx || document.hidden || this.stopped || ctx.state === 'running') return
    void ctx.resume().catch(() => this.end('Bitte starte nach der Pause erneut.'))
  }

  private end(error?: string, report?: Report) {
    if (this.stopped) return
    this.stop()
    this.options.finish(error,report)
  }

  stop() {
    if (this.stopped) return
    this.stopped = true
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    window.clearTimeout(this.timer)
    document.removeEventListener('visibilitychange',this.resume)
    window.removeEventListener('pageshow',this.resume)
    this.piano?.dispose()
    this.clicks?.dispose()
    if (this.microphone) this.microphone.stop()
    else if (this.context) {
      this.context.onstatechange = null
      void this.context.close().catch(() => {})
    }
  }
}
