import type { TargetNote } from '../core/types'
import { ScoreClock, WaitCursor } from '../core/reading'
import { noteName, singerProfile, type SingingVoice } from '../core/pitchSmoothing'
import { AudioEngine } from './audioEngine'
import { loadPiano } from './multiTrackMixer'

interface SessionOptions {
  notes: TargetNote[]
  voice: SingingVoice
  wait: boolean
  live: boolean
  bpm: number
  move: (index: number) => void
  sing: (note: string) => void
  finish: (error?: string) => void
}

export class ScoreSession {
  private microphone?: AudioEngine
  private context?: AudioContext
  private piano?: ReturnType<typeof loadPiano>
  private stopped = false
  private timer?: number
  private frame?: number
  private readonly options: SessionOptions

  constructor(options: SessionOptions) { this.options = options }

  async start() {
    const { notes, wait, live, voice, bpm, move, sing } = this.options
    const cursor = wait ? new WaitCursor(notes.map(n => n.midi)) : undefined
    try {
      if (cursor || live) {
        this.microphone = new AudioEngine(singerProfile(voice), {
          onReading: (pitch, reading) => {
            if (live) sing(pitch ? noteName(pitch.midiFloat) : '')
            cursor?.push(reading.audioTime, pitch?.midiFloat ?? null)
          },
          onBeat() {}, onCalibration() {}, onError: message => this.end(message),
        })
        await this.microphone.start()
        if (this.stopped) return
        this.context = this.microphone.audioContext
      } else {
        this.context = new AudioContext({latencyHint:'interactive'})
        await this.context.resume()
        if (this.stopped) return
        this.context.onstatechange = this.resume
        document.addEventListener('visibilitychange',this.resume)
        window.addEventListener('pageshow',this.resume)
      }
      const context = this.context!
      let clock: ScoreClock | undefined
      if (!cursor) {
        const piano = this.piano = loadPiano(context)
        await piano.ready
        if (this.stopped) return
        const schedule = clock = new ScoreClock(notes,bpm,context.currentTime + 0.08)
        const refill = () => {
          if (this.stopped) return
          try {
            for (const {midi,time,duration} of schedule.due(context.currentTime)) {
              piano.start({note:midi,time,duration:duration * 0.92,velocity:76})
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
        if (cursor ? cursor.done : clock!.indexAt(now) >= notes.length) return this.end()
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

  private end(error?: string) {
    if (this.stopped) return
    this.stop()
    this.options.finish(error)
  }

  stop() {
    if (this.stopped) return
    this.stopped = true
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    window.clearTimeout(this.timer)
    document.removeEventListener('visibilitychange',this.resume)
    window.removeEventListener('pageshow',this.resume)
    this.piano?.dispose()
    if (this.microphone) this.microphone.stop()
    else if (this.context) {
      this.context.onstatechange = null
      void this.context.close().catch(() => {})
    }
  }
}
