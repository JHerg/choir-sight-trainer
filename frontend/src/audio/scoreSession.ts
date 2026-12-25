import type { TargetNote, VoiceTrack, MixerChannelState } from '../core/types'
import { ScoreClock, WaitCursor } from '../core/reading'
import { noteName, pitchDelaySeconds, singerProfile, type SingingVoice } from '../core/pitchSmoothing'
import { AudioEngine } from './audioEngine'
import { advance, guideLevel, type ChoirMode } from '../core/loopController'
import { TakeRecorder, type Recording } from './takeRecorder'
import { ChoirMixer, MultiTrackMixer } from './multiTrackMixer'
import { ClickClock, countGrid, type Bar } from '../core/counting'
import { evaluate, type Assessment, type Report, type Strictness } from '../core/scoringEngine'
import { VocalTake } from '../core/vocalTake'

interface SessionOptions {
  notes: TargetNote[]
  visual?:TargetNote[]
  bars: Bar[]
  assessment: Assessment | null
  strictness: Strictness
  latency: number
  tracks:VoiceTrack[]
  focus:string
  mix:MixerChannelState[]
  mode?:ChoirMode
  target?:number
  record:boolean
  stage:(preview:boolean,pass:number,bpm:number,last?:number)=>void
  click: boolean
  subdivision: boolean
  pulse: (number: number, total: number, lead: boolean) => void
  trace: (time: number, cents: number | null, boundary: boolean) => void
  voice: SingingVoice
  wait: boolean
  loop?: boolean
  live: boolean
  bpm: number
  move: (index: number) => void
  sing: (note: string) => void
  finish: (error?: string, report?: Report, recording?:Recording) => void
}

export class ScoreSession {
  private microphone?: AudioEngine
  private context?: AudioContext
  private mixer?:ChoirMixer
  private last?:{report:Report,recording?:Recording}
  private clicks?: MultiTrackMixer
  private stopped = false
  private timer?: number
  private frame?: number
  private readonly options: SessionOptions

  constructor(options: SessionOptions) { this.options = options }

  updateMix(mix:MixerChannelState[]) {
    this.options.mix=mix
    this.mixer?.update(mix)
  }

  finishPass() {
    this.end()
  }

  async start() {
    const { notes, wait, loop = false, live, voice, move, sing } = this.options
    const { assessment, latency, bars, click, subdivision } = this.options
    const {mode,tracks,focus,record}=this.options
    let bpm=this.options.bpm
    let pass=1
    let recorder:TakeRecorder|undefined
    let preview=false
    let take = new VocalTake(assessment==='sing')
    let pitchDelay = 0
    let origin = Infinity
    let clock: ScoreClock | undefined
    let display: ScoreClock | undefined
    let seconds = 60 / bpm
    const lead = assessment ? Math.ceil(bars[0]!.beats) : 0
    const pulses = countGrid([{start:-lead,beats:lead},...bars],'quarter')
    let pulse = -1, bar = 0
    let previousTarget = -1
    let cursor = wait ? new WaitCursor(notes.map(n => n.midi)) : undefined
    try {
      if (cursor || live || assessment) {
        const profile = singerProfile(voice)
        this.microphone = new AudioEngine(profile, {
          onSamples:(time,block)=>recorder?.write(time,block),
          onClap: audioTime => {
            if (assessment !== 'clap' || !clock) return
            const start = audioTime-origin
            take.attacks.push({start,end:start,pitch:[]})
          },
          onReading: (pitch, reading, level) => {
            if (live && !preview) sing(pitch ? noteName(pitch.midiFloat) : '')
            cursor?.push(reading.audioTime, pitch?.midiFloat ?? null)
            if (!clock || preview || !assessment || assessment==='clap') return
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
      const duration=bars.at(-1)!.start+bars.at(-1)!.beats
      let last=-1
      function needsPreview() { return mode==='phrase_loop' || mode==='friction_hold' }
      const begin=(listen:boolean, scheduledOrigin?:number)=>{
        preview=listen
        seconds=60/bpm
        last=-1
        pulse=-1
        previousTarget=-1
        bar=0
        take=new VocalTake(assessment==='sing')
        origin=scheduledOrigin ?? context.currentTime+.1+(preview?0:lead*seconds)
        clock=new ScoreClock(notes,bpm,origin)
        display=this.options.visual?new ScoreClock(this.options.visual,bpm,origin):clock
        const cue=preview && mode==='friction_hold'
        const play=this.mixer?.queue(origin,bpm,preview?1:guideLevel(mode,pass),preview,cue)
        const grid=subdivision ? countGrid([{start:-lead,beats:lead},...bars],'eighth') : pulses
        const ticks=new ClickClock(grid,bpm,origin)
        if (!listen && record && assessment==='sing') {
          const start=origin+latency/1000
          recorder=new TakeRecorder(context,start,duration*seconds)
          this.microphone?.record(start,start+duration*seconds)
        }
        this.options.stage(preview,pass,bpm,this.last?.report.rate)
        window.clearTimeout(this.timer)
        const refill=()=>{
          if (this.stopped) return
          try {
            const now=context.currentTime
            play?.(now)
            if (this.clicks && !preview) for (const tick of ticks.due(now)) {
              this.clicks.tick(tick.time,tick.accent,tick.label==='+')
            }
            this.timer=window.setTimeout(refill,20)
          } catch { this.end('Die Begleitung wurde unterbrochen. Bitte starte erneut.') }
        }
        refill()
      }
      if (!cursor) {
        if (tracks.length) {
          this.mixer=new ChoirMixer(context,tracks,focus,this.options.mix)
          await this.mixer.ready
        }
        if (this.stopped) return
        if (click) this.clicks=new MultiTrackMixer(context,true)
        begin(needsPreview())
      }
      let previousFrame = context.currentTime
      const draw = () => {
        if (this.stopped) return
        const now = context.currentTime
        // Choose the closest display frame. Never anticipate a wait-mode hit or the audio end.
        const halfFrame = Math.min(0.01, (now - previousFrame) / 2)
        previousFrame = now
        if (cursor?.done) {
          if (!loop) return this.end()
          cursor = new WaitCursor(notes.map(n => n.midi))
          last = 0
          move(0)
          this.frame = requestAnimationFrame(draw)
          return
        }
        if (clock) {
          // Keep the microphone open through the last release and the calibrated input delay.
          const tail = assessment && !preview ? latency/1000 + .28 : 0
          const length=preview && mode==='friction_hold'?1:duration
          const passEnd = origin + length * seconds
          const seamlessListenLoop = !preview && !assessment && loop
          if (now >= (seamlessListenLoop ? passEnd - 0.04 : passEnd + tail)) {
            if (preview) begin(false)
            else if (assessment) {
              const report=evaluate(notes,take.attacks,bpm,latency,assessment,this.options.strictness)
              const recording=recorder && {buffer:recorder.buffer,bpm,tracks,focus,mix:this.options.mix}
              this.last={report,recording}
              recorder=undefined
              if (!mode) {
                if (!loop) return this.end()
                pass++
                begin(false)
              } else {
                const next=advance(mode,pass,bpm,report.rate,this.options.target)
                if (!next.again) return this.end()
                bpm=next.bpm
                pass++
                begin(needsPreview())
              }
            } else if (loop) {
              pass++
              begin(false, Math.max(now, passEnd))
            } else return this.end()
            this.frame=requestAnimationFrame(draw)
            return
          }
          const beat = (now + halfFrame-origin)/seconds
          const previous = pulse
          while (pulse+1<pulses.length && pulses[pulse+1]!.beat<=beat) pulse++
          if (!preview && pulse!==previous) {
            while (bar+1<bars.length && bars[bar+1]!.start<=beat) bar++
            this.options.pulse(Number(pulses[pulse]!.label),beat<0 ? lead : Math.ceil(bars[bar]!.writtenBeats??bars[bar]!.beats),beat<0)
          }
        }
        const index = cursor ? cursor.index : Math.min((this.options.visual??notes).length - 1, display!.indexAt(now + halfFrame))
        if (last !== index) move(last = index)
        this.frame = requestAnimationFrame(draw)
      }
      draw()
    } catch {
      this.end(this.microphone && !this.context
        ? 'Bitte erlaube den Mikrofonzugriff über HTTPS oder nutze „Im Takt“ zum reinen Anhören.'
        : 'Die Wiedergabe konnte nicht starten. Bitte versuche es erneut.')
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
    this.options.finish(error,this.last?.report,this.last?.recording)
  }

  stop() {
    if (this.stopped) return
    this.stopped = true
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    window.clearTimeout(this.timer)
    document.removeEventListener('visibilitychange',this.resume)
    window.removeEventListener('pageshow',this.resume)
    this.mixer?.dispose()
    this.clicks?.dispose()
    if (this.microphone) this.microphone.stop()
    else if (this.context) {
      this.context.onstatechange = null
      void this.context.close().catch(() => {})
    }
  }
}
