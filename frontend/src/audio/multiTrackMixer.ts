import { Sampler, SplendidGrandPiano } from 'smplr'
import { Midi, Note } from 'tonal'
import type { PracticeBeat } from '../core/drillGenerator'

export type Instrument = 'piano' | 'cello' | 'pad'
const pianoRoots = [43, 48, 52, 55, 60, 64, 67, 72, 76, 79, 83]
const celloRoots = [36, 40, 47, 50, 53, 57]

function channel(context: AudioContext, level: number, position: number) {
  const gain = context.createGain()
  const pan = context.createStereoPanner()
  gain.gain.value = level
  pan.pan.value = position
  gain.connect(pan).connect(context.destination)
  return gain
}

// Two gently detuned fundamentals and a faint octave, sampled locally.
function padSample(context: AudioContext, midi: number) {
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

export function loadPiano(context: AudioContext) {
  return new SplendidGrandPiano(context, {
    baseUrl: import.meta.env.BASE_URL + 'sounds/piano', formats: ['m4a'], detune: -7, decayTime: 0.16,
    notesToLoad: { notes: pianoRoots, velocityRange: [76, 76], fallback: 'nearest' },
    destination: channel(context, 0.65, 0), volume: 115,
  })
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
    const base = import.meta.env.BASE_URL + 'sounds/'
    this.instruments = {
      piano: loadPiano(context),
      cello: new Sampler(context, {
        buffers: Object.fromEntries(celloRoots.map(n => [Note.fromMidi(n), base + 'cello/' + n + '.mp3'])),
        destination: channel(context, 2.4, -0.24), decayTime: 0.18, volume: 120,
      }),
      pad: new Sampler(context, {
        buffers: Object.fromEntries([48, 60, 72].map(n => [Note.fromMidi(n), padSample(context, n)])),
        destination: channel(context, 0.10, 0.24), decayTime: 0.28, volume: 110,
      }),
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
