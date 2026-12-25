import { Sampler, SplendidGrandPiano, type Scheduler } from 'smplr'
import { Midi, Note } from 'tonal'
import type { PracticeBeat } from '../core/drillGenerator'
import type { MixerChannelState, VoiceTrack } from '../core/types'
import { audibleGain } from '../core/loopController'
import { ScoreClock } from '../core/reading'

export type Instrument = 'piano' | 'cello' | 'pad'
const pianoRoots = [43, 48, 52, 55, 60, 64, 67, 72, 76, 79, 83]
const celloRoots = [36, 40, 47, 50, 53, 57]

function channel(context: BaseAudioContext, level: number, position: number, output:AudioNode=context.destination) {
  const gain = context.createGain()
  const pan = context.createStereoPanner()
  gain.gain.value = level
  pan.pan.value = position
  gain.connect(pan).connect(output)
  return gain
}

// Two gently detuned fundamentals and a faint octave, sampled locally.
function padSample(context: BaseAudioContext, midi: number) {
  const rate = context.sampleRate
  const buffer = context.createBuffer(1, rate * 6, rate)
  const data = buffer.getChannelData(0)
  const radians = 2 * Math.PI * Midi.midiToFreq(midi) / rate
  for (let i = 0; i < data.length; i++) {
    const phase = radians * i
    const attack = Math.min(1, i / (rate * 0.14))
    data[i] = attack * (0.32 * Math.sin(phase) + 0.19 * Math.sin(phase * 1.002) + 0.07 * Math.sin(2 * phase))
  }
  return buffer
}

export function loadPiano(context: BaseAudioContext, output?:AudioNode, scheduler?:Scheduler) {
  return new SplendidGrandPiano(context, {
    baseUrl: import.meta.env.BASE_URL + 'sounds/piano', formats: ['m4a'], detune: -7, decayTime: 0.16,
    notesToLoad: { notes: pianoRoots, velocityRange: [76, 76], fallback: 'nearest' },
    destination: channel(context, 0.65, 0,output), volume: 115,
    ...(scheduler ? { scheduler } : {}),
  })
}

function loadInstrument(context:BaseAudioContext, kind:MixerChannelState['instrument'], output?:AudioNode, scheduler?:Scheduler) {
  if (kind==='piano') return loadPiano(context,output,scheduler)
  const cello = kind==='cello'
  const roots = cello ? celloRoots : [48,60,72]
  return new Sampler(context,{
    buffers:Object.fromEntries(roots.map(n=>[Note.fromMidi(n),cello ?
      import.meta.env.BASE_URL+'sounds/cello/'+n+'.mp3' : padSample(context,n)])),
    destination:channel(context,cello?2.4:.10,output?0:cello?-.24:.24,output),
    decayTime:cello?.18:.28,volume:cello?120:110,
    ...(scheduler ? { scheduler } : {}),
  })
}

export class ChoirMixer {
  private readonly channels
  private readonly context:BaseAudioContext
  private readonly focus:string
  private readonly offline:boolean
  private mix:MixerChannelState[]
  private guide?:number
  readonly ready:Promise<void>

  constructor(context:BaseAudioContext, tracks:VoiceTrack[], focus:string, mix:MixerChannelState[], scheduler?:Scheduler) {
    this.context=context
    this.focus=focus
    this.mix=mix
    this.offline=!!scheduler || 'startRendering' in context
    this.channels=tracks.map((track,i)=>{
      const state=mix[i]!
      const output=channel(context,0,state.pan)
      const expression=track.envelope?.length?context.createGain():undefined
      expression?.connect(output)
      const instrument=loadInstrument(context,state.instrument,expression??output,scheduler)
      return {track,output,expression,instrument,velocity:state.instrument==='piano'?76:96}
    })
    this.ready=Promise.all(this.channels.map(c=>c.instrument.ready)).then(()=>{})
  }

  update(mix:MixerChannelState[],guide=this.guide) {
    this.mix=mix
    this.channels.forEach(({output,track},i)=>{
      const level=track.id===this.focus && guide!==undefined ? guide : audibleGain(mix[i]!,mix)
      if (this.offline) output.gain.setValueAtTime(level,0)
      else output.gain.setTargetAtTime(level,this.context.currentTime,.012)
    })
  }

  private scheduleEnvelope(expression:GainNode|undefined,track:VoiceTrack,origin:number,bpm:number) {
    if (!expression || !track.envelope?.length) return
    const gain=expression.gain
    gain.cancelScheduledValues(origin)
    gain.setValueAtTime(1,origin)
    let level=1
    for (const point of track.envelope) {
      const time=origin+point.beat*60/bpm
      if (!point.ramp) gain.setValueAtTime(level,Math.max(origin,time-.012))
      gain.linearRampToValueAtTime(point.gain,time)
      level=point.gain
    }
  }

  queue(origin:number,bpm:number,guide?:number,preview=false,cue=false) {
    this.guide=guide
    this.update(this.mix)
    const voices=this.channels.filter(c=>!preview || c.track.id===this.focus)
      .filter(c=>c.track.notes.length>0)
      .map(c=>({...c,clock:new ScoreClock(c.track.notes,bpm,origin)}))
    for (const {expression,track} of voices) this.scheduleEnvelope(expression,track,origin,bpm)
    return (now:number)=>{
      for (const {clock,instrument,velocity} of voices) {
        for (const event of clock.due(now)) {
          instrument.start({note:event.midi,time:event.time,duration:cue?50/bpm:event.duration*(event.tied?1:.96),velocity})
        }
      }
    }
  }

  // Schedules every note synchronously onto an OfflineAudioContext (used with lookaheadMs: Infinity).
  scheduleAll(origin:number,bpm:number) {
    this.update(this.mix)
    for (const {expression,track,instrument,velocity} of this.channels) {
      this.scheduleEnvelope(expression,track,origin,bpm)
      for (const note of track.notes) {
        if (note.midi===null) continue
        const time=origin+note.beatStart*60/bpm
        const legato=('segments' in note && !!(note as {segments?:unknown[]}).segments) ||
          ('slurred' in note && !!(note as {slurred?:boolean}).slurred)
        const duration=note.durationBeats*60/bpm*(legato?1:.96)
        instrument.start({note:note.midi,time,duration,velocity})
      }
    }
  }

  dispose() {
    for (const c of this.channels) {
      c.instrument.dispose()
      c.expression?.disconnect()
      c.output.disconnect()
    }
  }
}

export class MultiTrackMixer {
  private readonly context: AudioContext
  private readonly click: GainNode
  private readonly instruments?: Record<Instrument, Sampler | SplendidGrandPiano>
  readonly ready: Promise<void>

  constructor(context: AudioContext, metronomeOnly: boolean) {
    this.context = context
    this.click = channel(context, 0.11, 0)
    if (metronomeOnly) {
      this.ready = Promise.resolve()
      return
    }
    this.instruments = {
      piano: loadPiano(context),
      cello: loadInstrument(context,'cello'),
      pad: loadInstrument(context,'soft_pad'),
    }
    this.ready = Promise.all(Object.values(this.instruments).map(i => i.ready)).then(() => {})
  }

  schedule(beat: PracticeBeat, time: number, seconds: number, index: number) {
    if (beat.click) this.tick(time, index % 4 === 0)
    if (!this.instruments) return
    const { piano, cello, pad } = this.instruments
    for (const note of beat.piano) {
      piano.start({ note, time, velocity: 76, duration: seconds * (beat.length - 0.12) })
    }
    if (beat.bass !== null) {
      cello.start({ note: beat.bass, time, velocity: 100, duration: 1.8 * seconds })
    }
    for (const note of beat.pad) {
      pad.start({ note, time, velocity: 91, duration: 3.6 * seconds })
    }
  }

  tick(time: number, accent: boolean, subdivision = false) {
    const tone = this.context.createOscillator()
    const envelope = this.context.createGain()
    tone.frequency.value = subdivision ? 660 : accent ? 1320 : 880
    envelope.gain.setValueAtTime(0, time)
    envelope.gain.linearRampToValueAtTime(subdivision ? 0.28 : accent ? 1 : 0.7, time + 0.002)
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + 0.04)
    tone.connect(envelope).connect(this.click)
    tone.start(time)
    tone.stop(time + 0.045)
  }

  dispose() {
    for (const instrument of Object.values(this.instruments ?? {})) instrument.dispose()
    this.click.disconnect()
  }
}
